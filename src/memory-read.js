/**
 * 记忆库的「读侧」薄封装（bridge 用）。
 *
 * 为什么单独一层（与 memory-cache.js 同一个理由）：
 *  · bridge.js 被 vm.runInNewContext 加载做审计；memory-db.js 顶层就 `import { DatabaseSync } from 'node:sqlite'`，
 *    静态 import 过来会把 sqlite 依赖一起带进沙箱，失败清单从「缺 normalizeHybridConfig」变成「缺 DatabaseSync」。
 *    所以这里只在**首次真的要用**时动态 import。
 *  · 唯一的静态 import 是 style-refs.js —— 纯函数、不碰 sqlite、不读文件，进沙箱无副作用。
 *  · buildWakePromptV2 是同步函数，不能 await 一个 import。于是做成 stale-while-revalidate：
 *    第一次读给空（唤醒里退回旧记忆卡），同时后台预热；之后每次读的都是上一次的缓存（默认 60 秒）。
 *    代价是「刚重启的第一条唤醒只有旧卡片」，换来的是唤醒路径永不阻塞、永不因为库坏而发不出消息。
 *
 * 边界：只读，不写。写入走 memory-cache.js（入站/出站双写）。
 * 开关：stellar/config.json 的 memory.engine === 'db' 才用；否则调用方根本不该调到这里。
 */
import * as STYLE from './style-refs.js';

let modPromise = null;
let loadedMod = null;
let lastErrorAt = 0;

function styleLogic() {
  return STYLE && typeof STYLE.pickStyleSlices === 'function' ? STYLE : null;
}

const CATALOG_TTL_MS = 60 * 1000;
const PERSONA_TTL_MS = 5 * 60 * 1000;
const STYLE_TTL_MS = 5 * 60 * 1000;
const catalogRecords = new Map();
// 重要事实（生日/忌口/约定）按「人 + 看的视角」缓存：同一份事实，私聊能给全三级、群聊只给 normal，
// 所以缓存键必须带 audience，否则群聊会读到上一轮私聊那份（会把 secret 念给群里）。
const factRecords = new Map();
const factInflight = new Map();
const FACT_TTL_MS = 60 * 1000;
const personaRecords = new Map();
const catalogInflight = new Map();
const personaInflight = new Map();
// 情景（scene）缓存：和目录同源同 TTL，但单独一份 —— 目录按 owner 拼，情景按 owner 取整包后再在内存里按当前消息打分。
// 只缓存「可检索的情景 + 边」，不缓存某条消息的命中结果；rankScenesForQuery 是纯函数，同步跑。
const sceneRecords = new Map();
const sceneInflight = new Map();
const SCENE_TTL_MS = 60 * 1000;
let sceneEngine = null;
// 参考库切片是全局的（不按 owner 分），一份就够：50 条约 6KB，选片在内存里做。
let styleRecord = null;
let styleInflight = null;

function load() {
  if (!modPromise) {
    modPromise = import('./memory-db.js')
      .then((mod) => {
        loadedMod = mod;
        return mod;
      })
      .catch((error) => {
        modPromise = null;
        throw error;
      });
  }
  return modPromise;
}

function noteError(error, log) {
  const now = Date.now();
  if (!log || now - lastErrorAt < 10 * 60 * 1000) return;
  lastErrorAt = now;
  try { log('记忆库读取失败（本轮回退旧记忆卡）：' + (error?.message ?? error)); } catch { /* 可忽略但留证：读取失败保持原行为 */ console.error('[swallow] 读取失败，已按原行为继续:', '') }
}

function keyOf(ownerId) {
  return String(ownerId ?? '').trim();
}

/** 测试用：清掉缓存（连接本身由 memory-db.js 管）。 */
export function resetMemoryReadCache() {
  catalogRecords.clear();
  factRecords.clear();
  factInflight.clear();
  personaRecords.clear();
  catalogInflight.clear();
  personaInflight.clear();
  sceneRecords.clear();
  sceneInflight.clear();
  sceneEngine = null;
  loadedMod = null;
  styleRecord = null;
  styleInflight = null;
}

/**
 * 后台预热目录（不等待）。同一 owner 并发只跑一次。
 * opts: { titles, maxChars, ttlMs, log }
 */
export function warmCatalog(ownerId, opts = {}) {
  const id = keyOf(ownerId);
  if (!id) return Promise.resolve(null);
  const ttl = Math.max(5000, Number(opts.ttlMs) || CATALOG_TTL_MS);
  const hit = catalogRecords.get(id);
  if (hit && hit.ready && Date.now() - hit.at < ttl) return Promise.resolve(hit);
  if (catalogInflight.has(id)) return catalogInflight.get(id);
  const titles = Math.max(1, Math.min(20, Number(opts.titles) || 8));
  const maxChars = Math.max(200, Math.min(1200, Number(opts.maxChars) || 600));
  const task = load()
    .then((mod) => {
      const data = mod.catalog({ ownerId: id, limit: 50 });
      // 侧写单独一行放最前（设计 §7.2），所以这里不把 persona 拼进目录块。
      const text = mod.formatCatalogForModel({ ...data, persona: '' }, {
        titles,
        maxChars,
        regionNames: true,
        // 名册里要标出「她」和「主人」：这两个身份不能靠猜名字（群里可能有人昵称就叫主人）。
        ownerQQ: String(opts.ownerQQ || ''),
        selfId: String(opts.selfId || ''),
      });
      const next = {
        ready: true,
        text: String(text || ''),
        fragments: Number(data.fragments) || 0,
        topics: Array.isArray(data.rows) ? data.rows.length : 0,
        persona: String(data.persona || ''),
        regionLine: String(data.regionLine || ''),
        pages: Array.isArray(data.pages) ? data.pages.map((p) => ({ id: p.id, title: p.title, version: p.version, subjectId: p.subject_id })) : [],
        subject: data.subject ? { id: data.subject.id, name: data.subject.name, kind: data.subject.kind } : null,
        at: Date.now(),
        error: '',
      };
      catalogRecords.set(id, next);
      return next;
    })
    .catch((error) => {
      noteError(error, opts.log);
      const prev = catalogRecords.get(id);
      // 失败保留上一次的好结果（stale 比空更安全），没有就记一条失败占位。
      const next = prev && prev.ready
        ? { ...prev, error: String(error?.message ?? error) }
        : { ready: false, text: '', fragments: 0, topics: 0, persona: '', at: Date.now(), error: String(error?.message ?? error) };
      catalogRecords.set(id, next);
      return next;
    })
    .finally(() => { catalogInflight.delete(id); });
  catalogInflight.set(id, task);
  return task;
}

/**
 * 等一次目录预热完成（异步，唤醒路径专用）。
 *
 * 为什么需要：warmCatalog 是 fire-and-forget，buildWakePromptV2 紧接着同步读快照，
 * 进程刚起/刚重启时那次读必然是空 → 退回旧记忆卡。实测 11-15 的 22 次群/私唤醒里
 * 仍有 8 次（36%）落在旧卡上。这里给唤醒路径一个有限等待的口子，
 * 调用方必须自己加超时（不能因为 sqlite 卡住就不回消息）。
 *
 * 返回快照对象（可能 ready=false，例如库打不开），永不抛错。
 */
export async function awaitCatalog(ownerId, opts = {}) {
  try {
    await warmCatalog(ownerId, opts);
  } catch (error) {
    noteError(error, opts.log);
  }
  return catalogSnapshot(ownerId);
}

/** 同步读目录快照：{ ready, text, fragments, topics, persona, at, error } 或 null。 */
export function catalogSnapshot(ownerId) {
  return catalogRecords.get(keyOf(ownerId)) || null;
}

/** 事实缓存键：ownerId + audience（'owner' 主人视角 / 'self' 群聊里的自己）。 */
function factKeyOf(ownerId, audience) {
  return keyOf(ownerId) + '|' + (audience === 'self' ? 'self' : 'owner');
}

/**
 * 后台预热某人的重要事实（不等待）。同一键并发只跑一次。
 * opts: { audience, maxChars, ttlMs, who, log }
 */
export function warmFacts(ownerId, opts = {}) {
  const id = keyOf(ownerId);
  if (!id) return Promise.resolve(null);
  const audience = opts.audience === 'self' ? 'self' : 'owner';
  const cacheKey = factKeyOf(id, audience);
  const ttl = Math.max(5000, Number(opts.ttlMs) || FACT_TTL_MS);
  const hit = factRecords.get(cacheKey);
  if (hit && hit.ready && Date.now() - hit.at < ttl) return Promise.resolve(hit);
  if (factInflight.has(cacheKey)) return factInflight.get(cacheKey);
  const maxChars = Math.max(80, Math.min(1200, Number(opts.maxChars) || 360));
  const task = load()
    .then((mod) => {
      const rows = mod.listFacts({ ownerId: id, limit: 30 });
      const text = mod.formatFactsForModel(rows, { audience, maxChars, who: String(opts.who || '') });
      const next = {
        ready: true,
        text: String(text || ''),
        rows: Array.isArray(rows) ? rows : [],
        who: String(opts.who || ''),
        total: Array.isArray(rows) ? rows.length : 0,
        audience,
        at: Date.now(),
        error: '',
      };
      factRecords.set(cacheKey, next);
      return next;
    })
    .catch((error) => {
      noteError(error, opts.log);
      const prev = factRecords.get(cacheKey);
      const next = prev && prev.ready
        ? { ...prev, error: String(error?.message ?? error) }
        : { ready: false, text: '', total: 0, audience, at: Date.now(), error: String(error?.message ?? error) };
      factRecords.set(cacheKey, next);
      return next;
    })
    .finally(() => { factInflight.delete(cacheKey); });
  factInflight.set(cacheKey, task);
  return task;
}

/** 同步读事实快照：{ ready, text, total, audience, at, error } 或 null。 */
export function factSnapshot(ownerId, audience = 'owner') {
  return factRecords.get(factKeyOf(ownerId, audience)) || null;
}

const PURE_GREETING_FALLBACK_RE = /^(?:在吗|在不在|你好|哈喽|嗨|早|早安|午安|晚安|收到|好的|好哒|行|嗯+|哈哈+|嘿嘿+|呵呵+|哦+|啊+|ok|hello|hi|hey|谢谢|谢啦|辛苦了|忙吗|睡了吗|醒了吗)(?:啦|啊|呀|哦|嘛|呢|哈|哒)*[？?！!。.~～\s]*$/i;

/** 判断是否纯寒暄短句（同步，不依赖 sqlite 是否已加载）。 */
export function isPureGreetingText(text = '') {
  if (loadedMod && typeof loadedMod.isPureGreetingQuery === 'function') {
    return loadedMod.isPureGreetingQuery(text);
  }
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  return !clean || PURE_GREETING_FALLBACK_RE.test(clean);
}

/** 近 2 轮实体补全：当前话为代词追问或实词不足时，拼上最近 2 条非寒暄用户话语（纯内存）。 */
export function expandFollowupQuery(query = '', recentUserTexts = []) {
  const qText = String(query || '').replace(/\s+/g, ' ').trim();
  if (!qText || isPureGreetingText(qText)) return qText;
  const toks = (loadedMod && typeof loadedMod.tokenizeSearchQuery === 'function')
    ? loadedMod.tokenizeSearchQuery(qText)
    : qText.replace(/[\s，,。.!！?？~～]/g, '').match(/.{2,}/g) || [];
  const isVagueFollowup = qText.length <= 16 && (/(?:那个|这个|刚才|上面|前面|后来|之后|结果|那家|这家)/.test(qText) || toks.length < 2);
  if (!isVagueFollowup || !Array.isArray(recentUserTexts) || !recentUserTexts.length) return qText;
  const ctxExtra = recentUserTexts
    .map((t) => String(t || '').replace(/\s+/g, ' ').trim())
    .filter((t) => t && t !== qText && !isPureGreetingText(t))
    .slice(-2)
    .join(' ')
    .slice(0, 120);
  return ctxExtra ? `${qText} ${ctxExtra}`.trim() : qText;
}

/**
 * 人格锚点（2026-12-10）：全局一份，固定前缀里的「我是谁」。
 * 和侧写/事实不同，它不按 owner 分——锚点描述的是她这个人，换个人说话也不该断档。
 */
const anchorRecord = { ready: false, text: '', rows: [], at: 0, error: '' };
let anchorInflight = null;
const ANCHOR_TTL_MS = 5 * 60 * 1000;

export function warmAnchors(opts = {}) {
  if (anchorRecord.ready && Date.now() - anchorRecord.at < ANCHOR_TTL_MS) return Promise.resolve(anchorRecord);
  if (anchorInflight) return anchorInflight;
  const task = load()
    .then((mod) => {
      const rows = typeof mod.listAnchors === 'function' ? mod.listAnchors({ limit: 24 }) : [];
      const text = typeof mod.formatAnchorsForModel === 'function'
        ? mod.formatAnchorsForModel(rows, { maxChars: Math.max(160, Math.min(800, Number(opts.maxChars) || 500)) })
        : '';
      anchorRecord.ready = true;
      anchorRecord.rows = rows;
      anchorRecord.text = String(text || '');
      anchorRecord.at = Date.now();
      anchorRecord.error = '';
      return anchorRecord;
    })
    .catch((error) => {
      noteError(error, opts.log);
      // 失败保留上一份好结果：锚点是固定前缀，突然消失会让她「忘了自己是谁」。
      anchorRecord.error = String(error?.message ?? error);
      anchorRecord.at = Date.now();
      return anchorRecord;
    })
    .finally(() => { anchorInflight = null; });
  anchorInflight = task;
  return task;
}

export function anchorSnapshot() {
  return anchorRecord.ready ? anchorRecord : null;
}

/** 同步取渲染好的锚点块（没预热到就是空串，不阻塞唤醒）。 */
export function anchorBlock(opts = {}) {
  if (!anchorRecord.ready && !anchorInflight) { warmAnchors(opts).catch(() => {}); }
  return String(anchorRecord.text || '');
}

/** 按当前对话 query 动态置顶命中的硬事实，避免事实条数多后被 maxChars 截掉最相关那一条。 */
export function factBlockForQuery(ownerId, audience = 'owner', query = '', opts = {}) {
  const rec = factRecords.get(factKeyOf(ownerId, audience));
  if (!rec || !rec.ready) return '';
  if (!Array.isArray(rec.rows) || !rec.rows.length || !query || isPureGreetingText(query) || !loadedMod || typeof loadedMod.tokenizeSearchQuery !== 'function') {
    return String(rec.text || '');
  }
  const tokens = loadedMod.tokenizeSearchQuery(query);
  const { coreTokens, expandedTokens } = typeof loadedMod.expandSearchTokens === 'function'
    ? loadedMod.expandSearchTokens(tokens, { limit: 6 })
    : { coreTokens: tokens, expandedTokens: [] };
  if (!coreTokens.length && !expandedTokens.length) return String(rec.text || '');
  const qLow = String(query).toLowerCase();
  const ranked = rec.rows.map((r, idx) => {
    const hay = (String(r.label || '') + ' ' + String(r.text || '')).toLowerCase();
    const coreHits = coreTokens.filter((t) => hay.includes(t)).length;
    const synHits = expandedTokens.filter((t) => hay.includes(t)).length;
    const bonus = (hay.includes(qLow) ? 10 : 0) + coreHits * 3 + synHits * 1.5;
    return { r, bonus, idx };
  });
  if (!ranked.some((x) => x.bonus > 0)) return String(rec.text || '');
  ranked.sort((a, b) => b.bonus - a.bonus || a.idx - b.idx);
  return String(loadedMod.formatFactsForModel(ranked.map((x) => x.r), {
    audience: rec.audience,
    maxChars: Math.max(80, Math.min(1200, Number(opts.maxChars) || 360)),
    who: String(opts.who || rec.who || ''),
  }) || '');
}

/** 同步高分关键词预召回（最多 2 条、<=180 字）：只用已加载模块，不阻塞唤醒；未命中占 0 字。 */
export function quickRecallBlock(ownerId, query = '', opts = {}) {
  if (!loadedMod || typeof loadedMod.search !== 'function') return '';
  const id = keyOf(ownerId);
  const qText = String(query || '').trim();
  if (!id || !qText || isPureGreetingText(qText)) return '';
  const tokens = loadedMod.tokenizeSearchQuery(qText);
  const { coreTokens, expandedTokens } = typeof loadedMod.expandSearchTokens === 'function'
    ? loadedMod.expandSearchTokens(tokens, { limit: 4 })
    : { coreTokens: tokens, expandedTokens: [] };
  if (!coreTokens.length && !expandedTokens.length) return '';
  try {
    const hits = loadedMod.search({
      q: qText,
      ownerId: id,
      scope: opts.scope || 'current',
      ownerQQ: String(opts.ownerQQ || ''),
      audience: opts.audience || 'other',
      limit: Math.max(1, Math.min(3, Number(opts.limit) || 2)),
    });
    const picked = (Array.isArray(hits) ? hits : [])
      .filter((r) => (r.ref_type === 'topic' || r.ref_type === 'page') && (Number(r.score) || 0) >= 1.8)
      // 写入侧定为「只留档」的话题不进快召回（显式按关键词查仍能命中，见 memory-db.search）。
      .filter((x) => x.ref_type !== 'topic' || typeof loadedMod.isRetrievable !== 'function' || loadedMod.isRetrievable('topic', x.ref_id))
      .slice(0, Math.max(1, Math.min(2, Number(opts.limit) || 2)));
    if (!picked.length) return '';
    const items = picked.map((r) => {
      const dt = r.at ? new Date(Number(r.at)).toISOString().slice(5, 10) : '';
      const snip = r.snippet || (typeof loadedMod.extractHitSnippet === 'function' ? loadedMod.extractHitSnippet(r.body, [...coreTokens, ...expandedTokens], 22) : String(r.body || '').slice(0, 42));
      return `${r.ref_type === 'page' ? 'page:' : ''}${r.ref_id}${dt ? `(${dt})` : ''} ${String(snip || '').slice(0, 42)}`.trim();
    });
    const cap = Math.max(80, Math.min(300, Number(opts.maxChars) || 180));
    const line = `［相关记忆索引］${items.join('；')}（细节调 stellar_memory_topic/page）`;
    return line.length > cap ? line.slice(0, cap - 1) + '…' : line;
  } catch {
    return '';
  }
}

/** 后台预热某人的侧写（persona）。opts: { ttlMs, log } */
export function warmPersona(ownerId, opts = {}) {
  const id = keyOf(ownerId);
  if (!id) return Promise.resolve(null);
  const ttl = Math.max(10000, Number(opts.ttlMs) || PERSONA_TTL_MS);
  const hit = personaRecords.get(id);
  if (hit && hit.ready && Date.now() - hit.at < ttl) return Promise.resolve(hit);
  if (personaInflight.has(id)) return personaInflight.get(id);
  const task = load()
    .then((mod) => {
      const row = mod.getProfile(id);
      const next = {
        ready: true,
        persona: String(row?.persona || '').trim(),
        detail: String(row?.detail || '').trim(),
        source: String(row?.source || ''),
        at: Date.now(),
        error: '',
      };
      personaRecords.set(id, next);
      return next;
    })
    .catch((error) => {
      noteError(error, opts.log);
      const prev = personaRecords.get(id);
      const next = prev && prev.ready
        ? { ...prev, error: String(error?.message ?? error) }
        : { ready: false, persona: '', detail: '', source: '', at: Date.now(), error: String(error?.message ?? error) };
      personaRecords.set(id, next);
      return next;
    })
    .finally(() => { personaInflight.delete(id); });
  personaInflight.set(id, task);
  return task;
}

/** 同步读侧写快照：{ ready, persona, detail, source, at, error } 或 null。 */
export function personaSnapshot(ownerId) {
  return personaRecords.get(keyOf(ownerId)) || null;
}

/**
 * 后台预热某人的情景包（不等待）。同一 owner 并发只跑一次。
 * opts: { ttlMs, limit, log }
 */
export function warmScenes(ownerId, opts = {}) {
  const id = keyOf(ownerId);
  if (!id) return Promise.resolve(null);
  const ttl = Math.max(5000, Number(opts.ttlMs) || SCENE_TTL_MS);
  const hit = sceneRecords.get(id);
  if (hit && hit.ready && Date.now() - hit.at < ttl) return Promise.resolve(hit);
  if (sceneInflight.has(id)) return sceneInflight.get(id);
  const task = load()
    .then((mod) => {
      sceneEngine = mod;
      const payload = mod.listScenesForOwner({ ownerId: id, limit: Math.max(1, Math.min(120, Number(opts.limit) || 60)) });
      const next = {
        ready: true,
        payload,
        count: Array.isArray(payload.scenes) ? payload.scenes.length : 0,
        subject: payload.subject || null,
        at: Date.now(),
        error: '',
      };
      sceneRecords.set(id, next);
      return next;
    })
    .catch((error) => {
      noteError(error, opts.log);
      const prev = sceneRecords.get(id);
      // 坏一次不把上一份好快照扔掉：宁可慢一拍，也别在唤醒里突然「想不起来」。
      const next = prev && prev.ready
        ? { ...prev, error: String(error?.message ?? error) }
        : { ready: false, payload: { scenes: [], edges: [] }, count: 0, subject: null, at: Date.now(), error: String(error?.message ?? error) };
      sceneRecords.set(id, next);
      return next;
    })
    .finally(() => { sceneInflight.delete(id); });
  sceneInflight.set(id, task);
  return task;
}

/** 同步读情景快照：{ ready, payload, count, subject, at, error } 或 null。 */
export function sceneSnapshot(ownerId) {
  return sceneRecords.get(keyOf(ownerId)) || null;
}

/**
 * 按当前这条消息同步算一次情景命中并渲染成几行。
 * 纯内存：不查库、不 await、不写库 —— 唤醒路径永不因为它卡住。
 * 返回 { text, hits, related }；没有命中时 text=''，hits=[]。
 */
export function sceneRecall(ownerId, query, opts = {}) {
  const empty = { text: '', hits: [], related: [] };
  const rec = sceneRecords.get(keyOf(ownerId));
  if (!rec || !rec.ready || !rec.payload) return empty;
  const mod = sceneEngine;
  if (!mod || typeof mod.rankScenesForQuery !== 'function') return empty;
  const text = String(query || '').trim();
  if (!text) return empty;
  const recall = mod.rankScenesForQuery(text, rec.payload, {
    limit: Math.max(1, Math.min(5, Number(opts.limit) || 3)),
    related: Math.max(0, Math.min(3, Number(opts.related) || 2)),
  });
  if (!recall || (!recall.hits.length && !recall.related.length)) return empty;
  return {
    text: mod.formatSceneRecallForModel(recall, { maxChars: Math.max(120, Math.min(800, Number(opts.maxChars) || 380)) }),
    hits: Array.isArray(recall.hits) ? recall.hits : [],
    related: Array.isArray(recall.related) ? recall.related : [],
  };
}

/** 只要渲染文本（后台/测试用）；桥接要记台账时走 sceneRecall 拿 hits。 */
export function sceneRecallBlock(ownerId, query, opts = {}) {
  return sceneRecall(ownerId, query, opts).text;
}

/**
 * 后台预热参考库切片（不等待）。切片是全局的，只拉一次，TTL 5 分钟。
 * opts: { ttlMs, log }
 */
export function warmStyleSlices(opts = {}) {
  const ttl = Math.max(30000, Number(opts.ttlMs) || STYLE_TTL_MS);
  if (styleRecord && styleRecord.ready && Date.now() - styleRecord.at < ttl) return Promise.resolve(styleRecord);
  if (styleInflight) return styleInflight;
  styleInflight = load()
    .then((mod) => {
      const rows = typeof mod.listStyleSlicesAll === 'function' ? mod.listStyleSlicesAll() : [];
      const list = (Array.isArray(rows) ? rows : []).map((r) => ({
        id: Number(r.id),
        source: String(r.source || ''),
        part: String(r.part || ''),
        kind: String(r.kind || ''),
        tags: (() => { try { const v = JSON.parse(r.tags || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } })(),
        mood: String(r.mood || ''),
        text: String(r.text || ''),
        chars: Number(r.chars) || String(r.text || '').length,
      }));
      styleRecord = { ready: true, slices: list, at: Date.now(), error: '' };
      return styleRecord;
    })
    .catch((error) => {
      noteError(error, opts.log);
      // 失败保留上一次的好结果（stale 比空更安全）。
      styleRecord = styleRecord && styleRecord.ready
        ? { ...styleRecord, error: String(error?.message ?? error) }
        : { ready: false, slices: [], at: Date.now(), error: String(error?.message ?? error) };
      return styleRecord;
    })
    .finally(() => { styleInflight = null; });
  return styleInflight;
}

/** 同步读参考库快照：{ ready, slices, at, error } 或 null。 */
export function styleSliceSnapshot() {
  return styleRecord;
}

/**
 * 按情境标签挑片并渲染（同步）。没有片返回空串 —— 调用方据此「不注入」。
 * 依赖 style-refs.js 是纯逻辑，没有库也能跑；但片来自 styleSliceSnapshot()。
 */
export function styleRefBlockFor(tags, opts = {}) {
  const rec = styleRecord;
  if (!rec || !rec.ready || !Array.isArray(rec.slices) || !rec.slices.length) return '';
  const mod = styleLogic();
  if (!mod) return '';
  const picks = mod.pickStyleSlices(rec.slices, { tags, maxSlices: opts.maxSlices || 2, maxChars: opts.maxChars || 900 });
  if (!picks.length) return '';
  return mod.renderStyleRefBlock(picks, { personaName: opts.personaName || '' });
}
