/**
 * 她的心情 · 影子模式（2026-12-10 主人要求）
 *
 * 目标：让「记忆 / 情绪」轻微影响她的表达，但绝不性情大变。
 * 这一版**只算、只记、只在面板画曲线，不往提示词里注入任何字**（影子模式）——
 * 先跑几天看曲线合不合理，再决定要不要开注入。
 *
 * 状态文件：<DSH_HOME>/stellar/state/mood.json
 *   { v, e, w, label, since, updatedAt, dayKey, negCount,
 *     history: [{ t, v, e, w }], cfg: {...}, stats: {...} }
 *
 * 为什么放 state/ 而不是 memory.db：
 *   1) 心情是「瞬时状态」不是记忆，删文件即回滚，不用迁移；
 *   2) 面板直接读文件就能画曲线，不用起桥接；
 *   3) 万一哪天不想玩了，rm 一个文件就干净了。
 *
 * 数值模型（借 Sentipolis 的指数衰减 + lacuna 的回归基线）：
 *   s(t+Δt) = base + (s(t) − base) · 2^(−Δt / T½)
 *   负面半衰期短（约 38 分钟）、正面长（约 3.5 小时）、跨夜回基线；
 *   每天负向事件最多计 2 次（第 3 次只记账不生效）——主人要的是「大多数时候积极向上」。
 *
 * **硬边界**：情绪只影响「怎么说」，不影响「说什么」。这一版连注入都没有，
 * 所以对回答内容零影响；开注入时也只能追加一句语气提示，不许改事实判断。
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export const MOOD_DEFAULTS = {
  enabled: true,            // 影子模式默认开：只计算、不注入
  inject: false,            // 注入开关（本版尚未实现注入，仅占位，面板显示为「未开启」）
  baseline: { v: 0.55, e: 0.6, w: 0.6 },
  gain: 0.12,               // 单个事件的基准幅度
  negWeight: 0.35,          // 负面事件权重（主人要求：别把低落攒起来）
  posHalfLifeMin: 210,      // 正面半衰期 3.5h
  negHalfLifeMin: 38,       // 负面半衰期 38min
  negCapPerDay: 2,          // 每天最多计 2 次负向
  noise: 0.03,              // 1/f 感觉的微抖动幅度
  sampleMs: 5 * 60_000,     // 曲线采样间隔
  historyMax: 288           // 24h × 12 点/小时
};

const STATE_DIR = () => path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'stellar', 'state');
export function moodFile() { return path.join(STATE_DIR(), 'mood.json'); }

function pad2(n) { return String(n).padStart(2, '0'); }
export function localDayKey(now = Date.now()) {
  const d = new Date(now);
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

function num(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}
export function clamp(n, lo, hi, fallback) {
  const v = num(n, fallback);
  return v < lo ? lo : v > hi ? hi : v;
}
function round3(n) { return Math.round(n * 1000) / 1000; }

/** 配置归一化：面板传什么都不能把参数写成非法值。 */
export function normalizeConfig(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const base = src.baseline && typeof src.baseline === 'object' ? src.baseline : {};
  const d = MOOD_DEFAULTS;
  return {
    enabled: src.enabled !== false,
    inject: src.inject === true,
    baseline: {
      v: clamp(base.v, 0.2, 0.9, d.baseline.v),
      e: clamp(base.e, 0.2, 1, d.baseline.e),
      w: clamp(base.w, 0.2, 1, d.baseline.w)
    },
    gain: clamp(src.gain, 0.02, 0.4, d.gain),
    negWeight: clamp(src.negWeight, 0.1, 1, d.negWeight),
    posHalfLifeMin: clamp(src.posHalfLifeMin, 30, 720, d.posHalfLifeMin),
    negHalfLifeMin: clamp(src.negHalfLifeMin, 10, 240, d.negHalfLifeMin),
    negCapPerDay: Math.round(clamp(src.negCapPerDay, 0, 8, d.negCapPerDay)),
    noise: clamp(src.noise, 0, 0.1, d.noise),
    sampleMs: clamp(src.sampleMs, 60_000, 3_600_000, d.sampleMs),
    historyMax: Math.round(clamp(src.historyMax, 24, 2880, d.historyMax))
  };
}

/** 面板保存时用：把「传进来但被夹住」的字段列出来，别静默改数。 */
const CLAMP_SPEC = [
  ['baseline.v', 0.2, 0.9],
  ['baseline.e', 0.2, 1],
  ['baseline.w', 0.2, 1],
  ['gain', 0.02, 0.4],
  ['negWeight', 0.1, 1],
  ['posHalfLifeMin', 30, 720],
  ['negHalfLifeMin', 10, 240],
  ['negCapPerDay', 0, 8],
  ['noise', 0, 0.1]
];

function pickPath(obj, key) {
  return key.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), obj);
}

export function describeClamps(patch = {}, cfg = normalizeConfig(patch)) {
  const notes = [];
  for (const [key, lo, hi] of CLAMP_SPEC) {
    const raw = pickPath(patch, key);
    if (raw === undefined || raw === null || raw === '') continue;
    const to = pickPath(cfg, key);
    const n = Number(raw);
    if (!Number.isFinite(n)) {
      notes.push({ field: key, from: String(raw), to, reason: '不是数字，已用默认值' });
      continue;
    }
    if (Math.abs(n - Number(to)) > 1e-9) {
      notes.push({ field: key, from: n, to, reason: '超出 ' + lo + '–' + hi + '，已夹到边界' });
    }
  }
  return notes;
}

export function defaultState(now = Date.now(), cfg = MOOD_DEFAULTS) {
  const c = normalizeConfig(cfg);
  return {
    v: c.baseline.v,
    e: c.baseline.e,
    w: c.baseline.w,
    since: now,
    updatedAt: now,
    dayKey: localDayKey(now),
    negCount: 0,
    history: [{ t: now, v: round3(c.baseline.v), e: round3(c.baseline.e), w: round3(c.baseline.w) }],
    cfg: c,
    stats: { inbound: 0, positive: 0, negative: 0, capped: 0 }
  };
}

/** 读状态；文件不存在/坏掉就返回默认值（不写盘，交给下次 tick 落盘）。 */
export function readMood(now = Date.now()) {
  try {
    const raw = JSON.parse(fs.readFileSync(moodFile(), 'utf8'));
    const cfg = normalizeConfig(raw?.cfg || {});
    const st = {
      v: clamp(raw?.v, 0, 1, cfg.baseline.v),
      e: clamp(raw?.e, 0, 1, cfg.baseline.e),
      w: clamp(raw?.w, 0, 1, cfg.baseline.w),
      since: num(raw?.since, now),
      updatedAt: num(raw?.updatedAt, now),
      dayKey: String(raw?.dayKey || localDayKey(now)),
      negCount: Math.max(0, Math.round(num(raw?.negCount, 0))),
      history: Array.isArray(raw?.history) ? raw.history.filter((p) => p && Number.isFinite(Number(p.t))).slice(-cfg.historyMax) : [],
      cfg,
      stats: {
        inbound: Math.max(0, Math.round(num(raw?.stats?.inbound, 0))),
        positive: Math.max(0, Math.round(num(raw?.stats?.positive, 0))),
        negative: Math.max(0, Math.round(num(raw?.stats?.negative, 0))),
        capped: Math.max(0, Math.round(num(raw?.stats?.capped, 0)))
      }
    };
    if (!st.history.length) st.history.push({ t: now, v: st.v, e: st.e, w: st.w });
    return st;
  } catch {
    return defaultState(now);
  }
}

/** 原子写（先写临时文件再 rename），失败只返回 false，绝不抛给消息链路。 */
export function writeMood(state) {
  try {
    fs.mkdirSync(STATE_DIR(), { recursive: true });
    const file = moodFile();
    const tmp = file + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
    fs.renameSync(tmp, file);
    return true;
  } catch {
    return false;
  }
}

/** 往基线回归：负面/正面半衰期不同（负面退得快）。 */
export function decayToward(state, now, cfg = state?.cfg) {
  const c = normalizeConfig(cfg);
  const dtMin = Math.max(0, (now - num(state.updatedAt, now)) / 60_000);
  if (!dtMin) return state;
  const b = c.baseline;
  const dv = state.v - b.v;
  const half = dv < 0 ? c.negHalfLifeMin : c.posHalfLifeMin;
  const k = Math.pow(2, -dtMin / half);
  state.v = b.v + dv * k;
  state.e = b.e + (state.e - b.e) * Math.pow(2, -dtMin / c.posHalfLifeMin);
  state.w = b.w + (state.w - b.w) * Math.pow(2, -dtMin / c.posHalfLifeMin);
  state.updatedAt = now;
  return state;
}

/** 跨夜：负向额度清零，情绪 70% 拉回基线（不硬清零，避免每天早上一模一样）。 */
export function crossDay(state, now, cfg = state?.cfg) {
  const c = normalizeConfig(cfg);
  const day = localDayKey(now);
  if (state.dayKey === day) return false;
  state.dayKey = day;
  state.negCount = 0;
  state.v = c.baseline.v + (state.v - c.baseline.v) * 0.3;
  state.e = c.baseline.e + (state.e - c.baseline.e) * 0.3;
  state.w = c.baseline.w + (state.w - c.baseline.w) * 0.3;
  return true;
}

const PRAISE_RE = /真棒|好棒|厉害|聪明|机灵|可爱|喜欢你|谢谢|感谢|辛苦|做得好|夸夸|抱抱|贴贴|🥰|😘|😍/;
const WARM_RE = /想你|晚安|早点睡|注意身体|别太累|担心你|陪你|慢慢来|没事的/;
const INSULT_RE = /笨蛋|傻子|废物|闭嘴|滚开|真烦|讨厌你|垃圾|没用|蠢货|你懂什么/;
const STRESS_RE = /快点|赶紧的|你怎么回事|又错|你确定\?|你确定？|搞什么/;

/**
 * 从一条入站消息里判一个事件（保守：只认明确措辞，宁可不判也不乱判）。
 * 主人在 QQ 的普通闲聊不该让她的情绪上下起伏。
 */
export function classifyInbound(text, opts = {}) {
  const s = String(text ?? '').trim();
  if (s.length < 2) return null;
  if (INSULT_RE.test(s)) return { kind: 'insult', weight: opts.isOwner ? 0.8 : 1 };
  if (STRESS_RE.test(s)) return { kind: 'stress', weight: 0.6 };
  if (PRAISE_RE.test(s)) return { kind: 'praise', weight: opts.isOwner ? 1.1 : 1 };
  if (WARM_RE.test(s)) return { kind: 'warm', weight: 1 };
  return null;
}

const EVENT_VECTORS = {
  praise: { v: 1, e: 0.3, w: 0.6 },
  warm: { v: 0.7, e: 0.2, w: 0.8 },
  insult: { v: -1, e: -0.2, w: -0.4 },
  stress: { v: -0.6, e: -0.5, w: -0.1 },
  ignored: { v: -0.3, e: -0.2, w: -0.1 },
  success: { v: 0.5, e: 0.4, w: 0.1 },
  failure: { v: -0.4, e: -0.3, w: 0 }
};

/**
 * 应用一个事件。负面事件先过「今日额度」闸：超了只记账不生效。
 * 返回 { applied:boolean, reason?:'cap'|'disabled' }。
 */
export function applyEvent(state, event, now = Date.now(), opts = {}) {
  if (!event || !EVENT_VECTORS[event.kind]) return { applied: false, reason: 'unknown' };
  const cfg = normalizeConfig(state.cfg);
  if (!cfg.enabled) return { applied: false, reason: 'disabled' };
  crossDay(state, now, cfg);
  const vec = EVENT_VECTORS[event.kind];
  const negative = Number(vec.v) < 0;
  if (negative) {
    if (state.negCount >= cfg.negCapPerDay) {
      state.stats.capped += 1;
      return { applied: false, reason: 'cap' };
    }
    state.negCount += 1;
    state.stats.negative += 1;
  } else {
    state.stats.positive += 1;
  }
  const gain = cfg.gain * num(event.weight, 1) * (negative ? cfg.negWeight : 1);
  const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;
  const jitter = 1 + (rng() * 2 - 1) * (cfg.noise / Math.max(0.001, cfg.gain));
  state.v = clamp(state.v + vec.v * gain * (negative ? 1 : jitter), 0, 1, state.v);
  state.e = clamp(state.e + vec.e * gain, 0, 1, state.e);
  state.w = clamp(state.w + vec.w * gain, 0, 1, state.w);
  state.updatedAt = now;
  if (negative || vec.v > 0.5) state.since = now;
  return { applied: true };
}

/** 标签：给面板和（将来的）注入行用。阈值刻意宽松，避免天天「低落」。 */
export function labelFor(state, cfg = state?.cfg) {
  const c = normalizeConfig(cfg);
  const b = c.baseline;
  const v = num(state?.v, b.v);
  const e = num(state?.e, b.e);
  const w = num(state?.w, b.w);
  // 阈值对齐基线 0.55：基线就是「平稳」，别让默认状态看起来像出事了。
  if (v >= 0.72 && e >= 0.55) return { key: 'bright', text: '轻快' };
  if (v >= 0.52) return { key: 'steady', text: '平稳' };
  if (v >= 0.42 && e >= 0.4) return { key: 'low-key', text: '有点提不起劲' };
  if (v >= 0.3) return { key: 'quiet', text: '安静' };
  return { key: 'down', text: '低落' };
}

/** 将来的注入行（≤45 字）。这一版只在面板「文案预览」里出现，不进提示词。 */
export function renderMoodLine(state, cfg = state?.cfg) {
  const c = normalizeConfig(cfg);
  const lab = labelFor(state, c);
  const w = num(state?.w, c.baseline.w);
  const tail = {
    bright: w >= 0.7 ? '，想黏你一会儿' : '，想多说两句',
    steady: w >= 0.7 ? '，照常陪你' : '，正常聊天',
    'low-key': '，但不会敷衍你',
    quiet: '，别硬找话题',
    down: '，先听着'
  }[lab.key];
  const line = '【此刻心情】' + lab.text + tail;
  return line.length > 45 ? line.slice(0, 44) + '…' : line;
}

/** 记录一次入站（桥接每收到一条消息调一次）。 */
export function noteInbound(msg = {}, log = null) {
  const now = Number(msg.at) || Date.now();
  const st = readMood(now);
  if (!st.cfg.enabled) return { ok: false, skipped: 'disabled' };
  decayToward(st, now, st.cfg);
  st.stats.inbound += 1;
  let out = { ok: true, event: null };
  const event = classifyInbound(msg.text, { isOwner: msg.isOwner });
  if (event) {
    out.event = event.kind;
    out.applied = applyEvent(st, event, now, {}).applied;
  }
  sampleHistory(st, now, st.cfg);
  if (!writeMood(st) && log) log('[mood] 状态写盘失败（不影响消息链路）');
  return out;
}

/** 曲线采样：按 sampleMs 打点，最多 historyMax 个点。 */
export function sampleHistory(state, now, cfg = state?.cfg) {
  const c = normalizeConfig(cfg);
  const last = state.history[state.history.length - 1];
  if (last && now - Number(last.t) < c.sampleMs) return false;
  state.history.push({ t: now, v: round3(state.v), e: round3(state.e), w: round3(state.w) });
  if (state.history.length > c.historyMax) state.history.splice(0, state.history.length - c.historyMax);
  return true;
}

/** 5 分钟一跳：衰减 + 跨夜 + 采样 + 落盘。桥接的定时器调它。 */
export function moodTick(now = Date.now(), log = null) {
  const st = readMood(now);
  if (!st.cfg.enabled) return { ok: true, skipped: 'disabled' };
  const before = JSON.stringify([st.v, st.e, st.w, st.dayKey]);
  const histBefore = st.history.length;
  crossDay(st, now, st.cfg);
  decayToward(st, now, st.cfg);
  sampleHistory(st, now, st.cfg);
  const changed = before !== JSON.stringify([st.v, st.e, st.w, st.dayKey]);
  // 只比 v/e/w 不够：基线上一动不动时三值不变，但曲线该长点（2026-12-10 实测踩到）。
  const grew = st.history.length > histBefore;
  if (changed || grew || st.history.length === 1) {
    if (!writeMood(st) && log) log('[mood] 定时写盘失败');
  }
  return { ok: true, changed };
}

/** 面板用快照：状态 + 标签 + 预览行 + 配置 + 统计。 */
export function moodSnapshot(now = Date.now()) {
  const st = readMood(now);
  crossDay(st, now, st.cfg);
  decayToward(st, now, st.cfg);
  const lab = labelFor(st, st.cfg);
  return {
    v: round3(st.v),
    e: round3(st.e),
    w: round3(st.w),
    label: lab.text,
    labelKey: lab.key,
    since: st.since,
    updatedAt: st.updatedAt,
    history: st.history,
    cfg: st.cfg,
    stats: st.stats,
    preview: renderMoodLine(st, st.cfg),
    negLeftToday: Math.max(0, st.cfg.negCapPerDay - st.negCount)
  };
}

/** 面板改配置：只动 cfg，不改当前数值（改完下一次 tick 生效衰减参数）。 */
export function saveMoodConfig(patch = {}, now = Date.now()) {
  const st = readMood(now);
  st.cfg = normalizeConfig({ ...st.cfg, ...(patch && typeof patch === 'object' ? patch : {}) });
  if (!writeMood(st)) return { ok: false };
  return { ok: true, cfg: st.cfg };
}
