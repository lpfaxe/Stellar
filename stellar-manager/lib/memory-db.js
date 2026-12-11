/* 新记忆库（SQLite）：控制台的只读视图 + 三个写操作。
 *
 * 库文件与桥接共用一份：<DSH_HOME>/stellar/characters/<当前角色>/memory/memory.db（WAL）。
 * 边界：
 *   · 这里不做切分/打分判定，规则全在 stellar/src/memory-db.js 与 memory-worker.js；
 *   · 读一律 readOnly 打开，避免和桥接抢写锁；写只做「改 tier / 忘记一条 / 手动跑一次任务」；
 *   · 忘记 = 先导出到 memory-trash/forgot-<时间>.json 再删，误删可救。
 */
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { REPO, SURF, BRIDGE_CFG } from './paths.js'
import { contactIndex, labelForKey, relationFor } from './people.js'
import { pluginImport } from './plugin-root.js'

const coreMemoryDb = await pluginImport('src/memory-db.js')

// 库文件名跟桥接同源（2026-12-07 主人 m03840）：config.json 的 memory.dbFileName。
// 规则与 stellar/src/memory-db.js 的 pickDbFile 保持一致：配置名已存在才用；
// 配置名还没迁、旧 memory.db 在 → 继续用旧名；都不在 → 用配置名（新装）。
const DB_NAME = 'memory.db'
const DB_FILE_ENV = 'STELLAR_MEMORY_DB_NAME'
const DB_FILE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.db$/
let dbNameCache = { mtimeMs: -1, name: '' }
const MAX_LIMIT = 200
const TRASH_DIR = 'memory-trash'

function configuredDbName() {
  const env = String(process.env[DB_FILE_ENV] || '').trim()
  if (env && DB_FILE_RE.test(env)) return env
  try {
    const st = fs.statSync(BRIDGE_CFG)
    if (st.mtimeMs !== dbNameCache.mtimeMs) {
      let raw = fs.readFileSync(BRIDGE_CFG, 'utf8')
      if (raw.charCodeAt(0) === 0xFEFF) raw = raw.slice(1)
      const name = String(JSON.parse(raw)?.memory?.dbFileName || '').trim()
      dbNameCache = { mtimeMs: st.mtimeMs, name: DB_FILE_RE.test(name) ? name : '' }
    }
  } catch {
    dbNameCache = { mtimeMs: -1, name: '' }
  }
  return dbNameCache.name
}

/** 某个记忆目录里实际存在的库文件；没有就返回按配置该建的那个路径。 */
function dbInDir(dir) {
  const name = configuredDbName()
  const preferred = path.join(dir, name || DB_NAME)
  if (name && fs.existsSync(preferred)) return preferred
  const legacy = path.join(dir, DB_NAME)
  if (name && name !== DB_NAME && fs.existsSync(legacy)) return legacy
  return preferred
}

function pad(n) { return String(n).padStart(2, '0') }
export function dayOf(ms) {
  const d = new Date(Number(ms) || Date.now())
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
}

/** 当前角色目录：characters/current.json 的 id 优先，取不到再按 memory.db 的 mtime 挑最新的一个。 */
function characterDir() {
  const base = path.join(SURF, 'characters')
  try {
    const cur = JSON.parse(fs.readFileSync(path.join(base, 'current.json'), 'utf8'))
    if (cur && cur.id) {
      return { dir: path.join(base, String(cur.id), 'memory'), role: String(cur.id), name: String(cur.name || cur.id) }
    }
  } catch { /* 可忽略：原逻辑有意兜底 */ }
  let best = null
  try {
    for (const role of fs.readdirSync(base)) {
      const dir = path.join(base, role, 'memory')
      const file = dbInDir(dir)
      if (!fs.existsSync(file)) continue
      const mtime = fs.statSync(file).mtimeMs
      if (!best || mtime > best.mtime) best = { dir, role, name: role, mtime }
    }
  } catch { /* 可忽略但留证：读取失败保持原行为 */ console.error('[swallow] 读取失败，已按原行为继续:', '') }
  if (best) return { dir: best.dir, role: best.role, name: best.name }
  return { dir: path.join(base, 'deepseek', 'memory'), role: 'deepseek', name: 'deepseek' }
}

export function memoryDbInfo() {
  const who = characterDir()
  const file = dbInDir(who.dir)
  let bytes = 0
  let mtime = 0
  try { const st = fs.statSync(file); bytes = st.size; mtime = st.mtimeMs } catch { /* 可忽略但留证：读取失败保持原行为 */ console.error('[swallow] 读取失败，已按原行为继续:', '') }
  return { file, dir: who.dir, role: who.role, name: who.name, exists: bytes > 0, bytes, mtime }
}

function openRead(file) {
  const db = new DatabaseSync(file, { readOnly: true })
  try { db.exec('PRAGMA busy_timeout=2000') } catch { /* 可忽略但留证：子进程失败保持原行为 */ console.error('[swallow] 子进程失败，已按原行为继续:', '') }
  return db
}

function openWrite(file) {
  const db = new DatabaseSync(file)
  try { db.exec('PRAGMA busy_timeout=3000') } catch { /* 可忽略但留证：子进程失败保持原行为 */ console.error('[swallow] 子进程失败，已按原行为继续:', '') }
  return db
}

function safe(fn, dflt) { try { return fn() } catch { return dflt } }

function countOf(db, sql, ...args) {
  return safe(function () {
    const row = db.prepare(sql).get(...args)
    return row ? Number(Object.values(row)[0] || 0) : 0
  }, 0)
}

function readJobs(db) {
  const rows = safe(function () { return db.prepare('SELECT * FROM job_state').all() }, []) || []
  return rows.map(function (r) {
    let stats = {}
    try { stats = JSON.parse(r.stats || '{}') } catch { /* 可忽略但留证：解析失败保持原行为 */ console.error('[swallow] 解析失败，已按原行为继续:', '') }
    return {
      name: String(r.name || ''),
      day: String(r.day_key || ''),
      state: String(r.state || ''),
      lastRunAt: Number(r.last_run_at) || 0,
      lastError: String(r.last_error || ''),
      stats,
    }
  })
}

/** 做梦运维（P2）：还有多少原文等着做梦、上次做成什么样。
 *
 * 口径跟 worker 一致（2026-12-09 起）：队列不再只看最近三天，老话题也在队列里、
 * 只是排得靠后。所以 backlog = 全部未做梦 daily；atRisk = 其中超过 7 天、
 * 再不做梦就会被 pruneWindow 的兜底删掉的那部分（面板要用它提示紧急度）。
 */
function readDreamState(db, jobs) {
  const since = dayOf(Date.now() - 3 * 24 * 60 * 60 * 1000)
  const backlog = countOf(db, "SELECT COUNT(*) FROM topic WHERE tier = 'daily' AND dreamed_at = 0")
  const atRiskSince = dayOf(Date.now() - 7 * 24 * 60 * 60 * 1000)
  const atRisk = countOf(db, "SELECT COUNT(*) FROM topic WHERE tier = 'daily' AND dreamed_at = 0 AND day_key < ?", atRiskSince)
  const undreamed = backlog
  const totalDaily = countOf(db, "SELECT COUNT(*) FROM topic WHERE tier = 'daily'")
  const last = (jobs || []).filter(function (j) { return j.name === 'dream' })[0] || null
  return {
    backlog,
    atRisk,
    undreamed,
    totalDaily,
    since,
    last: last ? { day: last.day, state: last.state, lastRunAt: last.lastRunAt, lastError: last.lastError, stats: last.stats } : null,
  }
}

/** 记忆区（2026-11-27 新记忆架构）：区域页不存正文，这里只实时统计。旧库没有这些表时返回空数组。 */
function readRegions(db) {
  const rows = safe(function () {
    return db.prepare(
      'SELECT r.code, r.name, r.description, r.sort,' +
      ' (SELECT COUNT(*) FROM topic t WHERE t.region_id = r.code) AS topics,' +
      ' (SELECT COUNT(*) FROM memory_subject s WHERE s.region_id = r.code) AS subjects,' +
      ' (SELECT COUNT(*) FROM memory_page p WHERE p.region_id = r.code) AS pages' +
      ' FROM memory_region r ORDER BY r.sort, r.code'
    ).all()
  }, []) || []
  return rows.map(function (r) {
    return {
      code: String(r.code || ''),
      name: String(r.name || r.code || ''),
      description: String(r.description || ''),
      topics: Number(r.topics) || 0,
      subjects: Number(r.subjects) || 0,
      pages: Number(r.pages) || 0,
    }
  })
}

function readPages(db, limit) {
  const rows = safe(function () {
    return db.prepare(
      'SELECT p.*, s.name AS subject_name, s.kind AS subject_kind, r.name AS region_name' +
      ' FROM memory_page p' +
      ' LEFT JOIN memory_subject s ON s.id = p.subject_id' +
      ' LEFT JOIN memory_region r ON r.code = p.region_id' +
      ' ORDER BY p.updated_at DESC LIMIT ?'
    ).all(Math.max(1, Math.min(MAX_LIMIT, Number(limit) || 20)))
  }, []) || []
  return rows.map(function (r) {
    let links = []
    let sources = []
    try { links = JSON.parse(r.links || '[]') } catch { /* 可忽略但留证：解析失败保持原行为 */ console.error('[swallow] 解析失败，已按原行为继续:', '') }
    try { sources = JSON.parse(r.sources || '[]') } catch { /* 可忽略但留证：解析失败保持原行为 */ console.error('[swallow] 解析失败，已按原行为继续:', '') }
    return {
      id: String(r.id || ''),
      regionId: String(r.region_id || ''),
      regionName: String(r.region_name || ''),
      subjectId: String(r.subject_id || ''),
      subjectName: String(r.subject_name || ''),
      subjectKind: String(r.subject_kind || ''),
      title: String(r.title || ''),
      body: String(r.body || ''),
      links: Array.isArray(links) ? links : [],
      sources: Array.isArray(sources) ? sources : [],
      privacy: String(r.privacy || 'normal'),
      version: Number(r.version) || 1,
      updatedAt: Number(r.updated_at) || 0,
      updatedBy: String(r.updated_by || 'dream'),
    }
  })
}

/** 情景（2026-11-29 schema v7）：只读列表。话题多对多只带计数；原话快照单独批量取，避免 N+1。 */
function readScenes(db, limit) {
  const rows = safe(function () {
    return db.prepare(
      'SELECT s.*, r.name AS region_name, su.name AS subject_name,' +
      ' (SELECT COUNT(*) FROM memory_topic_scene ts WHERE ts.scene_id = s.id) AS topic_count,' +
      ' (SELECT COUNT(*) FROM memory_scene_edge e WHERE e.from_scene_id = s.id OR e.to_scene_id = s.id) AS edge_count' +
      ' FROM memory_scene s' +
      ' LEFT JOIN memory_region r ON r.code = s.region_id' +
      ' LEFT JOIN memory_subject su ON su.id = s.subject_id' +
      ' ORDER BY s.activation DESC, s.importance DESC, s.updated_at DESC' +
      ' LIMIT ?'
    ).all(Math.max(1, Math.min(MAX_LIMIT, Number(limit) || 30)))
  }, []) || []
  const quotes = {}
  const ids = rows.map(function (r) { return String(r.id || '') }).filter(Boolean)
  if (ids.length) {
    const qRows = safe(function () {
      const ph = ids.map(function () { return '?' }).join(',')
      return db.prepare(
        'SELECT scene_id, topic_id, seq, role, speaker, text, score FROM memory_scene_quote' +
        ' WHERE scene_id IN (' + ph + ') ORDER BY scene_id, score DESC, created_at DESC'
      ).all(...ids)
    }, []) || []
    for (const q of qRows) {
      const sid = String(q.scene_id || '')
      if (!quotes[sid]) quotes[sid] = []
      if (quotes[sid].length >= 5) continue
      quotes[sid].push({
        topicId: String(q.topic_id || ''),
        seq: Number(q.seq) || 0,
        role: String(q.role || ''),
        speaker: String(q.speaker || ''),
        text: String(q.text || ''),
        score: Number(q.score) || 0,
      })
    }
  }
  return rows.map(function (r) {
    let cues = []
    try { cues = JSON.parse(r.cues || '[]') } catch { /* 可忽略但留证：解析失败保持原行为 */ console.error('[swallow] 解析失败，已按原行为继续:', '') }
    return {
      id: String(r.id || ''),
      regionId: String(r.region_id || ''),
      regionName: String(r.region_name || ''),
      subjectId: String(r.subject_id || ''),
      subjectName: String(r.subject_name || ''),
      title: String(r.title || ''),
      kind: String(r.kind || 'episode'),
      cues: Array.isArray(cues) ? cues : [],
      summary: String(r.summary || ''),
      pattern: String(r.pattern || ''),
      responseHint: String(r.response_hint || ''),
      privacy: String(r.privacy || 'normal'),
      status: String(r.status || 'candidate'),
      confidence: Number(r.confidence) || 0,
      activation: Number(r.activation) || 0,
      importance: Number(r.importance) || 0,
      connectivity: Number(r.connectivity) || 0,
      forgetLevel: Number(r.forget_level) || 0,
      hitCount: Number(r.hit_count) || 0,
      lastHitAt: Number(r.last_hit_at) || 0,
      updatedAt: Number(r.updated_at) || 0,
      updatedBy: String(r.updated_by || ''),
      topicCount: Number(r.topic_count) || 0,
      edgeCount: Number(r.edge_count) || 0,
      quotes: quotes[String(r.id || '')] || [],
    }
  })
}

function trashList(dir) {
  const out = []
  try {
    for (const name of fs.readdirSync(dir)) {
      if (!/\.json(i)?$/.test(name)) continue
      const st = fs.statSync(path.join(dir, name))
      out.push({ name, bytes: st.size, at: st.mtimeMs });
    }
  } catch { /* 可忽略但留证：读取失败保持原行为 */ console.error('[swallow] 读取失败，已按原行为继续:', '') }
  return out.sort(function (a, b) { return b.at - a.at }).slice(0, 8)
}

// contactIndex() 返回 { byUin, byGroup }（Map）+ updatedAt，**没有 people 数组**。
// labelForKey / relationFor 要吃 byUin/byGroup，所以这里保留原结构，另外补 people/groups 数组给面板用。
function peopleIndex() {
  const idx = safe(function () { return contactIndex() }, null)
  if (!idx) return { byUin: new Map(), byGroup: new Map(), people: [], groups: [] }
  const people = idx.byUin ? Array.from(idx.byUin.values()).map(function (p) {
    return { ownerId: p.uin, label: p.name || p.nickname || p.uin, relation: p.relation || '', type: p.type || '' }
  }) : []
  const groups = idx.byGroup ? Array.from(idx.byGroup.values()).map(function (g) {
    return { ownerId: 'group:' + g.gid, label: g.name || g.gid, relation: g.relation || '群' }
  }) : []
  return { byUin: idx.byUin, byGroup: idx.byGroup, updatedAt: idx.updatedAt || '', people: people, groups: groups }
}
function ownerView(index, ownerId) {
  const id = String(ownerId || '')
  const key = id.indexOf(':') >= 0 ? id : ('private:' + id)
  return { ownerId: id, label: labelForKey(index, key), relation: relationFor(index, key) }
}

export function buildMemoryDb() {
  const info = memoryDbInfo()
  const base = {
    ok: true,
    info,
    stats: { cache: 0, cacheNew: 0, topics: 0, important: 0, fragments: 0, profiles: 0, styleSlices: 0, dreamBacklog: 0 },
    jobs: [],
    dream: { backlog: 0, undreamed: 0, totalDaily: 0, since: dayOf(Date.now() - 3 * 24 * 60 * 60 * 1000), last: null },
    queued: pendingRequests(),
    owners: [],
    regions: [],
    pages: [],
    scenes: [],
    trash: [],
    at: new Date().toISOString(),
  }
  if (!info.exists) {
    base.empty = true
    base.queued = pendingRequests()
    base.zones = zoneStats()
    base.facts = factStats()
    base.message = '库还没有写入任何东西（创建于空表）'
    return base
  }
  let db = null
  try {
    db = openRead(info.file)
    base.stats = {
      cache: countOf(db, 'SELECT COUNT(*) FROM cache_msg'),
      cacheNew: countOf(db, "SELECT COUNT(*) FROM cache_msg WHERE process_state = 'new'"),
      topics: countOf(db, 'SELECT COUNT(*) FROM topic'),
      important: countOf(db, "SELECT COUNT(*) FROM topic WHERE tier = 'important'"),
      fragments: countOf(db, 'SELECT COUNT(*) FROM fragment'),
      profiles: countOf(db, 'SELECT COUNT(*) FROM profile'),
      styleSlices: countOf(db, 'SELECT COUNT(*) FROM style_slice WHERE enabled = 1'),
      todayCache: countOf(db, 'SELECT COUNT(*) FROM cache_msg WHERE day_key = ?', dayOf()),
      todayTopics: countOf(db, 'SELECT COUNT(*) FROM topic WHERE day_key = ?', dayOf()),
      subjects: countOf(db, 'SELECT COUNT(*) FROM memory_subject'),
      pages: countOf(db, 'SELECT COUNT(*) FROM memory_page'),
      scenes: countOf(db, 'SELECT COUNT(*) FROM memory_scene'),
      scenesActive: countOf(db, "SELECT COUNT(*) FROM memory_scene WHERE status = 'active'"),
      sceneEdges: countOf(db, 'SELECT COUNT(*) FROM memory_scene_edge'),
      sceneQuotes: countOf(db, 'SELECT COUNT(*) FROM memory_scene_quote'),
      retrievals: countOf(db, 'SELECT COUNT(*) FROM memory_retrieval_log'),
      retrievalsUsed: countOf(db, 'SELECT COUNT(*) FROM memory_retrieval_log WHERE used = 1'),
      retrievalCredit: Number(safe(function () {
        return db.prepare('SELECT COALESCE(SUM(credit), 0) AS s FROM memory_retrieval_log').get()?.s
      }, 0)) || 0,
    }
    base.jobs = readJobs(db)
    base.dream = readDreamState(db, base.jobs)
    base.stats.dreamBacklog = base.dream.backlog
    base.regions = readRegions(db)
    base.pages = readPages(db, 24)
    base.retrievals = readRetrievals(db, 30)
    base.scenes = readScenes(db, 30)
    const index = peopleIndex()
    const rows = safe(function () {
      return db.prepare('SELECT owner_id, COUNT(*) AS n FROM topic GROUP BY owner_id ORDER BY n DESC').all()
    }, []) || [];
    base.owners = rows.map(function (r) {
      const v = ownerView(index, r.owner_id)
      return { ownerId: v.ownerId, label: v.label, relation: v.relation, topics: Number(r.n) || 0 };
    });
    base.queued = pendingRequests()
    base.trash = trashList(path.join(info.dir, TRASH_DIR))
    base.trashDir = path.join(info.dir, TRASH_DIR)
    base.day = dayOf()
    base.zones = zoneStats()
    base.facts = factStats()
  } catch (e) {
    base.ok = false
    base.message = '读库失败：' + String(e && e.message || e)
  } finally {
    if (db) safe(function () { db.close() }, null)
  }
  return base
}

export function listTopics(opts = {}) {
  const info = memoryDbInfo()
  const limit = Math.max(1, Math.min(MAX_LIMIT, Number(opts.limit) || 20))
  const offset = Math.max(0, Number(opts.offset) || 0)
  const where = []
  const args = []
  if (opts.owner) { where.push('owner_id = ?'); args.push(String(opts.owner)) }
  if (opts.tier === 'important' || opts.tier === 'daily') { where.push('tier = ?'); args.push(opts.tier) }
  if (opts.region) { where.push('region_id = ?'); args.push(String(opts.region)) }
  if (opts.day) { where.push('day_key = ?'); args.push(String(opts.day)) }
  const q = String(opts.q || '').trim().slice(0, 40)
  if (q) { where.push('(title LIKE ? OR summary LIKE ?)'); args.push('%' + q + '%', '%' + q + '%') }
  if (!info.exists) return { ok: true, total: 0, offset, limit, items: [], q, empty: true }
  let db = null
  try {
    db = openRead(info.file)
    const clause = where.length ? (' WHERE ' + where.join(' AND ')) : ''
    const total = countOf(db, 'SELECT COUNT(*) FROM topic' + clause, ...args)
    const rows = db.prepare('SELECT * FROM topic' + clause + ' ORDER BY ended_at DESC LIMIT ? OFFSET ?').all(...args, limit, offset);
    const index = peopleIndex()
    const regionNames = new Map((safe(function () { return db.prepare('SELECT code, name FROM memory_region').all() }, []) || []).map(function (x) { return [String(x.code), String(x.name)] }))
    const items = rows.map(function (r) {
      const v = ownerView(index, r.owner_id)
      let facets = []
      try { facets = JSON.parse(r.facets || '[]') } catch { /* 可忽略但留证：解析失败保持原行为 */ console.error('[swallow] 解析失败，已按原行为继续:', '') }
      return {
        id: String(r.id),
        title: String(r.title || ''),
        summary: String(r.summary || ''),
        tier: String(r.tier || 'daily'),
        importance: Number(r.importance) || 0,
        facets: Array.isArray(facets) ? facets : [],
        sentiment: String(r.sentiment || ''),
        msgCount: Number(r.msg_count) || 0,
        startedAt: Number(r.started_at) || 0,
        endedAt: Number(r.ended_at) || 0,
        day: String(r.day_key || ''),
        regionId: String(r.region_id || ''),
        regionName: regionNames.get(String(r.region_id || '')) || '',
        titleSource: String(r.title_source || 'auto'),
        ownerId: v.ownerId,
        ownerLabel: v.label,
        relation: v.relation,
      }
    });
    return { ok: true, total, offset, limit, q, items, day: dayOf() }
  } catch (e) {
    return { ok: false, total: 0, offset, limit, items: [], message: '读库失败：' + String(e && e.message || e) }
  } finally {
    if (db) safe(function () { db.close() }, null)
  }
}

export function readTopicDetail(id) {
  const topicId = String(id || '').trim()
  if (!topicId) return { ok: false, message: '缺少话题 id' }
  const info = memoryDbInfo()
  if (!info.exists) return { ok: false, message: '库还是空的' }
  let db = null
  try {
    db = openRead(info.file)
    const t = db.prepare('SELECT * FROM topic WHERE id = ?').get(topicId)
    if (!t) return { ok: false, message: '这条话题已经不在了（可能被 2 天窗口清掉了）' }
    const msgs = db.prepare('SELECT role, speaker_id, speaker_name, text, at, seq FROM topic_msg WHERE topic_id = ? ORDER BY seq').all(topicId);
    const index = peopleIndex()
    const v = ownerView(index, t.owner_id)
    let facets = []
    try { facets = JSON.parse(t.facets || '[]') } catch { /* 可忽略但留证：解析失败保持原行为 */ console.error('[swallow] 解析失败，已按原行为继续:', '') }
    return {
      ok: true,
      topic: {
        id: String(t.id),
        title: String(t.title || ''),
        summary: String(t.summary || ''),
        tier: String(t.tier || 'daily'),
        importance: Number(t.importance) || 0,
        facets: Array.isArray(facets) ? facets : [],
        sentiment: String(t.sentiment || ''),
        day: String(t.day_key || ''),
        startedAt: Number(t.started_at) || 0,
        endedAt: Number(t.ended_at) || 0,
        promoteReason: String(t.promote_reason || ''),
        ownerId: v.ownerId,
        ownerLabel: v.label,
        relation: v.relation,
      },
      messages: msgs.map(function (m) {
        return {
          role: String(m.role || ''),
          name: String(m.speaker_name || ''),
          speakerId: String(m.speaker_id || ''),
          text: String(m.text || ''),
          at: Number(m.at) || 0,
        }
      }),
    }
  } catch (e) {
    return { ok: false, message: '读库失败：' + String(e && e.message || e) }
  } finally {
    if (db) safe(function () { db.close() }, null)
  }
}

export function listFragments(opts = {}) {
  const info = memoryDbInfo()
  if (!info.exists) return { ok: true, total: 0, items: [], groups: [], empty: true }
  const limit = Math.max(1, Math.min(MAX_LIMIT, Number(opts.limit) || 60))
  const where = []
  const args = []
  if (opts.owner) { where.push('owner_id = ?'); args.push(String(opts.owner)) }
  if (opts.tier === 'important' || opts.tier === 'daily') { where.push('tier = ?'); args.push(opts.tier) }
  if (opts.day) { where.push('day_key = ?'); args.push(String(opts.day)) }
  let db = null
  try {
    db = openRead(info.file)
    const clause = where.length ? (' WHERE ' + where.join(' AND ')) : ''
    const total = countOf(db, 'SELECT COUNT(*) FROM fragment' + clause, ...args)
    const important = countOf(db, "SELECT COUNT(*) FROM fragment WHERE tier = 'important'" + (where.length ? ' AND ' + where.join(' AND ') : ''), ...args)
    const rows = db.prepare('SELECT * FROM fragment' + clause + ' ORDER BY at DESC LIMIT ?').all(...args, limit);
    const index = peopleIndex()
    const items = rows.map(function (r) {
      const v = ownerView(index, r.owner_id)
      return {
        id: Number(r.id),
        text: String(r.text || ''),
        facet: String(r.facet || ''),
        weight: Number(r.weight) || 0,
        tier: String(r.tier || 'daily'),
        day: String(r.day_key || ''),
        topicId: String(r.topic_id || ''),
        at: Number(r.at) || 0,
        ownerId: v.ownerId,
        ownerLabel: v.label,
      }
    });
    const byFacet = {}
    for (const it of items) byFacet[it.facet || '未分类'] = (byFacet[it.facet || '未分类'] || 0) + 1;
    return {
      ok: true, total, important,
      items,
      groups: Object.keys(byFacet).map(function (k) { return { facet: k, count: byFacet[k] } }),
    }
  } catch (e) {
    return { ok: false, total: 0, items: [], message: '读库失败：' + String(e && e.message || e) }
  } finally {
    if (db) safe(function () { db.close() }, null)
  }
}

/** 手动改 tier：topic 或 fragment。important 永不参与 2 天窗口删除，所以这是个「钉住」动作。 */
export function setMemoryTier({ type, id, tier } = {}) {
  const kind = String(type || '').trim()
  const next = String(tier || '').trim()
  if (kind !== 'topic' && kind !== 'fragment') return { ok: false, message: 'type 只能是 topic 或 fragment' }
  if (next !== 'important' && next !== 'daily') return { ok: false, message: 'tier 只能是 important 或 daily' }
  const info = memoryDbInfo()
  if (!info.exists) return { ok: false, message: '库还是空的' }
  let db = null
  try {
    db = openWrite(info.file)
    if (kind === 'topic') {
      const row = db.prepare('SELECT title FROM topic WHERE id = ?').get(String(id || ''))
      if (!row) return { ok: false, message: '没找到这条话题' }
      db.prepare('UPDATE topic SET tier = ?, promoted_at = ?, promote_reason = ? WHERE id = ?')
        .run(next, next === 'important' ? Date.now() : null, next === 'important' ? 'panel' : '', String(id));
      return { ok: true, type: 'topic', id: String(id), tier: next, title: String(row.title || '') }
    }
    const fragId = Number(id)
    if (!Number.isFinite(fragId)) return { ok: false, message: 'fragment 的 id 必须是数字' }
    const row = db.prepare('SELECT text FROM fragment WHERE id = ?').get(fragId)
    if (!row) return { ok: false, message: '没找到这条零碎记忆' }
    db.prepare('UPDATE fragment SET tier = ?, promoted_at = ? WHERE id = ?').run(next, next === 'important' ? Date.now() : null, fragId);
    return { ok: true, type: 'fragment', id: fragId, tier: next, text: String(row.text || '') }
  } catch (e) {
    return { ok: false, message: '改不动：' + String(e && e.message || e) }
  } finally {
    if (db) safe(function () { db.close() }, null)
  }
}

/** 忘记一条：先整条导出到 memory-trash/forgot-<时间>.json，再删正文/检索/主行。 */
export function forgetMemory({ type, id } = {}) {
  const kind = String(type || '').trim()
  if (kind !== 'topic' && kind !== 'fragment') return { ok: false, message: 'type 只能是 topic 或 fragment' }
  const info = memoryDbInfo()
  if (!info.exists) return { ok: false, message: '库还是空的' }
  let db = null
  try {
    db = openWrite(info.file)
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const dir = path.join(info.dir, TRASH_DIR)
    fs.mkdirSync(dir, { recursive: true })
    const out = path.join(dir, 'forgot-' + stamp + '.json');
    if (kind === 'topic') {
      const row = db.prepare('SELECT * FROM topic WHERE id = ?').get(String(id || ''));
      if (!row) return { ok: false, message: '没找到这条话题' }
      const msgs = db.prepare('SELECT * FROM topic_msg WHERE topic_id = ? ORDER BY seq').all(String(id));
      fs.writeFileSync(out, JSON.stringify({ kind: 'topic', at: Date.now(), row, messages: msgs }, null, 2), 'utf8');
      db.exec('BEGIN')
      try {
        db.prepare('DELETE FROM topic_msg WHERE topic_id = ?').run(String(id));
        db.prepare("DELETE FROM search_doc WHERE ref_type = 'topic' AND ref_id = ?").run(String(id));
        db.prepare('DELETE FROM topic WHERE id = ?').run(String(id));
        db.exec('COMMIT')
      } catch (e) { try { db.exec('ROLLBACK') } catch {} throw e }
      return { ok: true, type: 'topic', id: String(id), title: String(row.title || ''), exported: out }
    }
    const fragId = Number(id)
    if (!Number.isFinite(fragId)) return { ok: false, message: 'fragment 的 id 必须是数字' }
    const row = db.prepare('SELECT * FROM fragment WHERE id = ?').get(fragId)
    if (!row) return { ok: false, message: '没找到这条零碎记忆' }
    fs.writeFileSync(out, JSON.stringify({ kind: 'fragment', at: Date.now(), row }, null, 2), 'utf8');
    db.exec('BEGIN')
    try {
      db.prepare("DELETE FROM search_doc WHERE ref_type = 'fragment' AND ref_id = ?").run(String(fragId));
      db.prepare('DELETE FROM fragment WHERE id = ?').run(fragId);
      db.exec('COMMIT')
    } catch (e) { try { db.exec('ROLLBACK') } catch {} throw e }
    return { ok: true, type: 'fragment', id: fragId, text: String(row.text || ''), exported: out }
  } catch (e) {
    return { ok: false, message: '删不动：' + String(e && e.message || e) }
  } finally {
    if (db) safe(function () { db.close() }, null)
  }
}

/** 她最近用到了哪些情景：唤醒时写入 memory_retrieval_log，面板只读。 */
export function readRetrievals(opts = {}) {
  const info = memoryDbInfo()
  const limit = Math.max(1, Math.min(MAX_LIMIT, Number(opts.limit) || 30))
  const offset = Math.max(0, Number(opts.offset) || 0)
  if (!info.exists) return { ok: true, total: 0, used: 0, credit: 0, offset, limit, items: [] }
  let db = null
  try {
    db = openRead(info.file)
    const total = countOf(db, 'SELECT COUNT(*) FROM memory_retrieval_log')
    const used = countOf(db, 'SELECT COUNT(*) FROM memory_retrieval_log WHERE used = 1')
    const credit = Number(safe(function () {
      return db.prepare('SELECT COALESCE(SUM(credit), 0) AS s FROM memory_retrieval_log').get()?.s
    }, 0)) || 0
    const rows = safe(function () {
      return db.prepare(
        'SELECT r.id, r.scene_id, r.conversation_key, r.owner_id, r.day_key, r.rank, r.score, r.source, ' +
        'COALESCE(r.used, 0) AS used, COALESCE(r.credit, 0) AS credit, r.at, ' +
        'COALESCE(s.title, \'\') AS title, COALESCE(s.status, \'\') AS status, ' +
        'COALESCE(s.activation, 0) AS activation ' +
        'FROM memory_retrieval_log r LEFT JOIN memory_scene s ON s.id = r.scene_id ' +
        'ORDER BY r.at DESC, r.id DESC LIMIT ? OFFSET ?'
      ).all(limit, offset)
    }, []) || []
    const index = peopleIndex()
    const items = rows.map(function (r) {
      const owner = ownerView(index, r.owner_id)
      return {
        id: Number(r.id) || 0,
        sceneId: String(r.scene_id || ''),
        title: String(r.title || '（情景已删）'),
        sceneStatus: String(r.status || ''),
        activation: Number(r.activation) || 0,
        key: String(r.conversation_key || ''),
        ownerId: String(r.owner_id || ''),
        ownerLabel: owner.label,
        day: String(r.day_key || ''),
        rank: Number(r.rank) || 0,
        score: Number(r.score) || 0,
        source: String(r.source || ''),
        used: Number(r.used) === 1,
        credit: Number(r.credit) || 0,
        at: Number(r.at) || 0
      }
    })
    return { ok: true, total, used, credit, offset, limit, items }
  } catch (e) {
    return { ok: false, message: '读召回台账失败：' + String(e && e.message || e), total: 0, used: 0, credit: 0, offset, limit, items: [] }
  } finally {
    if (db) safe(function () { db.close() }, null)
  }
}

/** 人工确认「这次她真的用上了」：只改这条台账与对应情景的激活度。 */
export function feedbackRetrieval({ id, used } = {}) {
  const rowId = Number(id)
  if (!Number.isInteger(rowId) || rowId <= 0) return { ok: false, message: '缺少台账 id' }
  if (typeof used !== 'boolean') return { ok: false, message: 'used 必须是 true/false' }
  const info = memoryDbInfo()
  if (!info.exists) return { ok: false, message: '库还是空的' }
  let db = null
  try {
    db = openWrite(info.file)
    const row = db.prepare('SELECT * FROM memory_retrieval_log WHERE id = ?').get(rowId)
    if (!row) return { ok: false, message: '找不到这条召回记录' }
    const sceneId = String(row.scene_id || '')
    const oldCredit = Number(row.credit) || 0
    const nextCredit = used ? 0.04 : 0
    const delta = nextCredit - oldCredit
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare('UPDATE memory_retrieval_log SET used = ?, credit = ? WHERE id = ?').run(used ? 1 : 0, nextCredit, rowId)
      if (sceneId && delta !== 0) {
        const scene = db.prepare('SELECT activation FROM memory_scene WHERE id = ?').get(sceneId)
        if (scene) {
          const next = Math.max(0, Math.min(3, (Number(scene.activation) || 0) + delta))
          db.prepare('UPDATE memory_scene SET activation = ?, last_hit_at = ? WHERE id = ?').run(next, Date.now(), sceneId)
        }
      }
      db.exec('COMMIT')
    } catch (e) {
      try { db.exec('ROLLBACK') } catch {}
      throw e
    }
    return { ok: true, id: rowId, used, credit: nextCredit, delta, sceneId }
  } catch (e) {
    return { ok: false, message: '写召回反馈失败：' + String(e && e.message || e) }
  } finally {
    if (db) safe(function () { db.close() }, null)
  }
}

/** 手动编辑一条情景：判定/改名搬引用全在 stellar/src/memory-db.js 的 updateSceneManual，面板只传 patch。 */
export async function saveScene({ id, patch } = {}) {
  const sceneId = String(id || '').trim()
  if (!sceneId) return { ok: false, message: '缺少情景 id' }
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return { ok: false, message: 'patch 必须是对象' }
  const info = memoryDbInfo()
  if (!info.exists) return { ok: false, message: '库还是空的' }
  // schema v6 没有 memory_scene_quote：改名时搬原话会直接报「no such table」。
  // 升级由 DSH 下次启动的 openDb 自动做，面板只负责说清楚现在为什么不能改。
  const schemaVersion = safe(function () {
    const probe = openRead(info.file)
    try { return Number(probe.prepare("SELECT v FROM meta WHERE k = 'schema_version'").get()?.v) || 0 } finally { safe(function () { probe.close() }, null) }
  }, 0)
  if (schemaVersion < 7) return { ok: false, message: '记忆库还是 schema v' + schemaVersion + '：等 DSH 下次重启自动升到 v7 后再改情景（原话表和改名都依赖新表）' }
  const dbFile = path.join(REPO, 'src', 'memory-db.js')
  if (!fs.existsSync(dbFile)) return { ok: false, message: '找不到 memory-db.js：' + dbFile }
  const { pathToFileURL } = await import('node:url')
  let db = null
  try {
    const mod = await import(pathToFileURL(dbFile).href)
    db = openWrite(info.file)
    const r = mod.updateSceneManual({ sceneId, patch, db })
    return r && r.ok ? { ...r, message: r.renamed ? '已保存（标题变了，引用已跟着搬）' : '已保存' } : r
  } catch (e) {
    return { ok: false, message: '存不动：' + String(e && e.message || e) }
  } finally {
    if (db) safe(function () { db.close() }, null)
  }
}

/** 手动跑一次后台作业。复用 stellar 那边的 worker，不在面板里重写判定。
 *
 *  split 是纯 SQLite，面板能当场跑；
 *  review（含原来的 window 清理）与 profile 要调模型，模型通道只在 DSH 插件里，
 *  所以这两个**只写请求文件排队**，由插件的定时器下一跳取走 —— 面板不假装已跑完。
 */
export async function runMemoryJob({ job } = {}) {
  const name = String(job || 'split').trim()
  const info = memoryDbInfo();
  if (name === 'dream') {
    const queued = requestMemoryJob({ job: 'dream' })
    return { ...queued, job: 'dream', note: '只跑做梦，不跟着复核；成功后会写记忆页并标 dreamed_at' }
  }
  if (name === 'review' || name === 'window') {
    const queued = requestMemoryJob({ job: 'review' })
    return { ...queued, job: 'review', note: '复核会先晋升重要的，再删前天的日常条目' }
  }
  if (name === 'profile') {
    const queued = requestMemoryJob({ job: 'profile' })
    return { ...queued, job: 'profile' }
  }
  if (name !== 'split') {
    return { ok: false, message: 'job 只能是 split / dream / review / profile' }
  }
  const workerFile = path.join(REPO, 'src', 'memory-worker.js');
  if (!fs.existsSync(workerFile)) return { ok: false, message: '找不到 memory-worker.js：' + workerFile };
  const { pathToFileURL } = await import('node:url');
  let db = null;
  try {
    const worker = await import(pathToFileURL(workerFile).href);
    db = openWrite(info.file);
    const log = function () {};
    if (name === 'split') {
      const r = await worker.runSplit({ db, log });
      return { ok: true, job: 'split', result: r };
    }
    // 走到这里只剩 split 之外的历史分支；window 现在统一走排队（复核后清理）
    const r = await worker.runWindow({ db, log });
    return { ok: true, job: 'window', result: r, note: '未经复核的清理，只在手动传 window 时走到' };
  } catch (e) {
    return { ok: false, message: '跑失败了：' + String(e && e.message || e) };
  } finally {
    if (db) safe(function () { db.close() }, null);
  }
}

export function listProfiles() {
  const info = memoryDbInfo();
  const index = peopleIndex();
  if (!info.exists) return { ok: true, items: [], people: index.people || [] };
  let db = null;
  try {
    db = openRead(info.file);
    const rows = coreMemoryDb.listProfiles({ db });
    const items = rows.map(function (r) {
      const v = ownerView(index, r.owner_id);
      let tags = [];
      try { tags = JSON.parse(r.tags || '[]') } catch { /* 可忽略但留证：解析失败保持原行为 */ console.error('[swallow] 解析失败，已按原行为继续:', '') }
      return {
        ownerId: v.ownerId,
        label: v.label,
        relation: v.relation,
        persona: String(r.persona || ''),
        detail: String(r.detail || ''),
        tags: Array.isArray(tags) ? tags : [],
        source: String(r.source || 'auto'),
        confidence: Number(r.confidence) || 0,
        msgCount: Number(r.msg_count) || 0,
        updatedAt: Number(r.updated_at) || 0,
        editedBy: String(r.edited_by || ''),
      };
    });
    return { ok: true, items, people: index.people || [] };
  } catch (e) {
    return { ok: false, items: [], message: '读库失败：' + String(e && e.message || e) };
  } finally {
    if (db) safe(function () { db.close() }, null);
  }
}

/** 手改侧写：source 记 manual，下面的自动复核不会再覆盖它（worker 侧按 source 判断）。 */
export function saveProfile({ ownerId, persona, detail, tags } = {}) {
  const id = String(ownerId || '').trim();
  if (!id) return { ok: false, message: '缺少 ownerId' };
  const who = String(persona || '').trim().slice(0, 50);
  if (!who) return { ok: false, message: '侧写不能是空的（最多 50 字）' };
  const info = memoryDbInfo();
  let db = null;
  try {
    db = openWrite(info.file);
    const old = safe(function () { return db.prepare('SELECT persona FROM profile WHERE owner_id = ?').get(id) }, null);
    const list = Array.isArray(tags) ? tags.slice(0, 8) : String(tags || '').split(/[\s,，、]+/).filter(Boolean).slice(0, 8);
    db.prepare('INSERT INTO profile(owner_id, persona, detail, tags, source, confidence, msg_count, updated_at, edited_by) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(owner_id) DO UPDATE SET persona=excluded.persona, detail=excluded.detail, tags=excluded.tags, source=excluded.source, updated_at=excluded.updated_at, edited_by=excluded.edited_by')
      .run(id, who, String(detail || '').trim().slice(0, 200), JSON.stringify(list), 'manual', 100, 0, Date.now(), 'panel');
    return { ok: true, ownerId: id, before: String(old && old.persona || ''), after: who };
  } catch (e) {
    return { ok: false, message: '存不进去：' + String(e && e.message || e) };
  } finally {
    if (db) safe(function () { db.close() }, null);
  }
}

export function listStyleRefs() {
  const info = memoryDbInfo();
  if (!info.exists) return { ok: true, sources: [], total: 0 };
  let db = null;
  try {
    db = openRead(info.file);
    const rows = db.prepare('SELECT * FROM style_slice ORDER BY source, part, id').all();
    const bySource = {};
    for (const r of rows) {
      const source = String(r.source || '参考库');
      bySource[source] = bySource[source] || { source, enabled: 0, total: 0, slices: [] };
      let tags = [];
      try { tags = JSON.parse(r.tags || '[]') } catch { /* 可忽略但留证：解析失败保持原行为 */ console.error('[swallow] 解析失败，已按原行为继续:', '') }
      const item = {
        id: Number(r.id),
        part: String(r.part || ''),
        kind: String(r.kind || ''),
        tags: Array.isArray(tags) ? tags : [],
        mood: String(r.mood || ''),
        chars: Number(r.chars) || 0,
        enabled: Number(r.enabled) === 1,
        preview: String(r.text || '').replace(/\s+/g, ' ').slice(0, 60),
      };
      bySource[source].slices.push(item);
      bySource[source].total += 1;
      if (item.enabled) bySource[source].enabled += 1;
    }
    const list = Object.keys(bySource).map(function (k) { return bySource[k] });
    return { ok: true, sources: list, total: rows.length };
  } catch (e) {
    return { ok: false, sources: [], message: '读库失败：' + String(e && e.message || e) };
  } finally {
    if (db) safe(function () { db.close() }, null);
  }
}

export function setStyleRefEnabled({ id, source, enabled } = {}) {
  const flag = enabled ? 1 : 0;
  const info = memoryDbInfo();
  let db = null;
  try {
    db = openWrite(info.file);
    if (id !== undefined && id !== null && String(id) !== '') {
      const num = Number(id);
      if (!Number.isFinite(num)) return { ok: false, message: 'id 必须是数字' };
      const row = db.prepare('SELECT id, source, part, kind FROM style_slice WHERE id = ?').get(num);
      const r = db.prepare('UPDATE style_slice SET enabled = ? WHERE id = ?').run(flag, num);
      return { ok: true, changed: Number(r.changes || 0), id: num, source: row ? row.source : '', part: row ? row.part : '', kind: row ? row.kind : '', enabled: Boolean(flag) };
    }
    const src = String(source || '').trim();
    if (!src) return { ok: false, message: '要么给 id，要么给 source' };
    const r = db.prepare('UPDATE style_slice SET enabled = ? WHERE source = ?').run(flag, src);
    return { ok: true, changed: Number(r.changes || 0), source: src, enabled: Boolean(flag) };
  } catch (e) {
    return { ok: false, message: '改不动：' + String(e && e.message || e) };
  } finally {
    if (db) safe(function () { db.close() }, null);
  }
}

/**
 * 复核与侧写要调模型，而模型通道只在 DSH 插件里（ctx.get('llm')）。
 * 面板不假装「已经跑完」，只写一个请求文件，插件的定时器下一跳（≤10 分钟）取走执行。
 * 请求文件在 <SURF>/state/ 下，超过 40 分钟视为过期、直接丢弃。
 */
const REQUEST_NAMES = {
  review: 'memory-review-request.json',
  dream: 'memory-dream-request.json',
  profile: 'memory-profile-request.json',
}

export function requestMemoryJob({ job } = {}) {
  const key = String(job || '').trim()
  const name = REQUEST_NAMES[key]
  if (!name) return { ok: false, code: 'UNKNOWN_JOB', message: '只有 dream / review / profile 需要排队（split、window 能立即跑）' }
  const dir = path.join(SURF, 'state')
  const file = path.join(dir, name)
  try {
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(file, JSON.stringify({ job: key, at: Date.now(), by: 'panel' }) + '\n', 'utf8')
    return {
      ok: true, queued: true, job: key, file,
      message: '已排进队列：她那边每 10 分钟检查一次，成功后会写进「记忆库」卡的作业状态里。',
    }
  } catch (e) {
    return { ok: false, code: 'QUEUE_FAILED', message: '排队失败：' + String((e && e.message) || e) }
  }
}

/** 队列里有没有待办（卡片上要显示「复核已排队」）。 */
export function pendingRequests() {
  const dir = path.join(SURF, 'state')
  const out = []
  for (const [job, name] of Object.entries(REQUEST_NAMES)) {
    const file = path.join(dir, name)
    try {
      if (!fs.existsSync(file)) continue
      const st = fs.statSync(file)
      if (Date.now() - Number(st.mtimeMs || 0) > 40 * 60 * 1000) continue
      out.push({ job, at: Number(st.mtimeMs || 0) })
    } catch { /* 可忽略但留证：读取失败保持原行为 */ console.error('[swallow] 读取失败，已按原行为继续:', '') }
  }
  return out
}

/* ── 见闻区（2026-11-13 主人加的）：B站 / QQ好友爱看 ───────────────────────────
 *
 * 这两个区不按话题切分：她自己看完写一段总结，一行一条（zone_note 表，由
 * stellar/src/memory-db.js 建表、写入与查询）。面板这边统一委托给 coreMemoryDb，
 * 删之前导出到 memory-trash/，误删能救回来。
 */
export const ZONE_LABELS = coreMemoryDb.ZONE_LABELS

/** 两个区的条数/今天条数；表还没建（老库）就回 0，不报错。 */
export function zoneStats() {
  const info = memoryDbInfo()
  const out = { bili: { total: 0, today: 0, lastAt: 0 }, qzone: { total: 0, today: 0, lastAt: 0 } }
  if (!info.exists) return out
  let db = null
  try {
    db = openRead(info.file)
    return coreMemoryDb.zoneStats({ day: dayOf(), db })
  } catch { /* 表不存在就当空 */  /* 可忽略：清理/关闭失败不影响主流程 */ } finally {
    if (db) safe(function () { db.close() }, null)
  }
  return out
}

/** 某个区的条目（新→旧）。day 不传 = 最近 limit 条。 */
export function listZoneNotes(opts = {}) {
  const zone = coreMemoryDb.normalizeZone(opts.zone)
  if (!zone) return { ok: false, message: 'zone 只能是 bili 或 qzone', rows: [] }
  const info = memoryDbInfo()
  if (!info.exists) return { ok: true, zone, label: ZONE_LABELS[zone], rows: [], total: 0 }
  const limit = Math.max(1, Math.min(MAX_LIMIT, Number(opts.limit) || 20))
  const day = String(opts.day || '').trim()
  let db = null
  try {
    db = openRead(info.file)
    const hasTable = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'zone_note'").get()
    if (!hasTable) return { ok: true, zone, label: ZONE_LABELS[zone], rows: [], total: 0, missing: true }
    const rows = coreMemoryDb.listZoneNotes({ zone, day, limit, db })
    const stats = coreMemoryDb.zoneStats({ day: dayOf(), db })
    const total = Number(stats && stats[zone] && stats[zone].total) || 0
    return {
      ok: true,
      zone,
      label: ZONE_LABELS[zone],
      day,
      total,
      rows: rows.map(function (r) {
        return {
          id: Number(r.id) || 0,
          zone: String(r.zone || zone),
          day: String(r.day_key || ''),
          text: String(r.text || ''),
          items: Array.isArray(r.items) ? r.items.slice(0, 20) : [],
          source: String(r.source || ''),
          at: Number(r.at) || 0
        }
      })
    }
  } catch (e) {
    // 老库还没有这张表：不算错误，返回空列表（前端会显示「还没有」）。
    const msg = String(e && e.message || e)
    if (/no such table/i.test(msg)) return { ok: true, zone, label: ZONE_LABELS[zone], rows: [], total: 0, missing: true }
    return { ok: false, message: '读见闻失败：' + msg, rows: [] }
  } finally {
    if (db) safe(function () { db.close() }, null)
  }
}

/** 删一条见闻（先导出去 trash）。她自己在聊天里也能删，那条会留一条 source=tool 的记录。 */
export function deleteZoneNote({ id } = {}) {
  const target = Number(id)
  if (!Number.isFinite(target) || target <= 0) return { ok: false, message: 'id 不对' }
  const info = memoryDbInfo()
  if (!info.exists) return { ok: false, message: '库还是空的' }
  let db = null
  try {
    db = openWrite(info.file)
    const row = safe(function () { return db.prepare('SELECT * FROM zone_note WHERE id = ?').get(target) }, null)
    if (!row) return { ok: false, message: '没找到这条见闻' }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const dir = path.join(info.dir, TRASH_DIR)
    fs.mkdirSync(dir, { recursive: true })
    const out = path.join(dir, 'zone-' + stamp + '.json')
    fs.writeFileSync(out, JSON.stringify({ kind: 'zone_note', at: Date.now(), row }, null, 2), 'utf8')
    db.exec('BEGIN')
    try { coreMemoryDb.deleteZoneNote(target, { db }); db.exec('COMMIT') }
    catch (e) { try { db.exec('ROLLBACK') } catch {} throw e }
    return { ok: true, id: target, zone: String(row.zone || ''), exported: out }
  } catch (e) {
    return { ok: false, message: '删不动：' + String(e && e.message || e) }
  } finally {
    if (db) safe(function () { db.close() }, null)
  }
}

/** 清空一个区（可只清某天）。整区清空前把剩下的都导出去 trash。 */
export function clearZoneNotes({ zone, day } = {}) {
  const z = coreMemoryDb.normalizeZone(zone)
  if (!z) return { ok: false, message: 'zone 只能是 bili 或 qzone' }
  const info = memoryDbInfo()
  if (!info.exists) return { ok: false, message: '库还是空的' }
  const d = String(day || '').trim()
  let db = null
  try {
    db = openWrite(info.file)
    const rows = safe(function () {
      if (d) return db.prepare('SELECT * FROM zone_note WHERE zone = ? AND day_key = ?').all(z, d)
      return db.prepare('SELECT * FROM zone_note WHERE zone = ?').all(z)
    }, []) || []
    if (!rows.length) return { ok: true, zone: z, deleted: 0 }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const dir = path.join(info.dir, TRASH_DIR)
    fs.mkdirSync(dir, { recursive: true })
    const out = path.join(dir, 'zone-clear-' + stamp + '.json')
    fs.writeFileSync(out, JSON.stringify({ kind: 'zone_note_clear', at: Date.now(), zone: z, day: d, rows }, null, 2), 'utf8')
    db.exec('BEGIN')
    let res
    try {
      res = coreMemoryDb.clearZoneNotes({ zone: z, day: d, db })
      db.exec('COMMIT')
    } catch (e) { try { db.exec('ROLLBACK') } catch {} throw e }
    return { ok: true, zone: z, deleted: Number(res && res.deleted) || rows.length, exported: out }
  } catch (e) {
    return { ok: false, message: '清不动：' + String(e && e.message || e) }
  } finally {
    if (db) safe(function () { db.close() }, null)
  }
}

/* ── 重要事实（2026-11-13 主人加的）：生日/忌口/联系方式这类按人对号存 ───────────
 *
 * 表 fact 由 stellar/src/memory-db.js 建（SCHEMA_VERSION 3）。读/删/常量直接复用 coreMemoryDb，
 * 面板这边补充 ownerView 映射与写删前 memory-trash 导出。
 */
const PANEL_FACT_KIND_LABELS = { ...coreMemoryDb.FACT_KIND_LABELS, dislike: '不喜欢', allergy: '忌口/过敏', note: '其他' }
export const FACT_KINDS = Object.fromEntries(
  coreMemoryDb.FACT_KINDS.map(function (k) { return [k, PANEL_FACT_KIND_LABELS[k] || k] })
)
const PANEL_FACT_PRIVACY_LABELS = { normal: '公开', private: '私密', secret: '机密' }
export const FACT_PRIVACY = Object.fromEntries(
  coreMemoryDb.FACT_PRIVACY.map(function (p) { return [p, PANEL_FACT_PRIVACY_LABELS[p] || p] })
)
const FACT_PRIVACY_RANK = { normal: 1, private: 2, secret: 3 }

export function listFacts(opts = {}) {
  const info = memoryDbInfo()
  const owner = String(opts.owner || '').trim()
  const privacy = String(opts.privacy || '').trim()
  const limit = Math.max(1, Math.min(MAX_LIMIT, Number(opts.limit) || 50))
  const emptyStats = { total: 0, secret: 0, today: 0, owners: 0 }
  if (!info.exists) return { ok: true, rows: [], total: 0, empty: true, stats: emptyStats }
  let db = null
  try {
    db = openRead(info.file)
    const hasTable = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'fact'").get()
    if (!hasTable) return { ok: true, rows: [], total: 0, missing: true, stats: emptyStats }
    const wantPrivacy = FACT_PRIVACY_RANK[privacy] ? privacy : ''
    const where = []
    const args = []
    if (owner) { where.push('owner_id = ?'); args.push(owner) }
    if (wantPrivacy) { where.push('privacy = ?'); args.push(wantPrivacy) }
    const clause = where.length ? (' WHERE ' + where.join(' AND ')) : ''
    const rows = coreMemoryDb.listFacts({ ownerId: owner, privacy: wantPrivacy, limit, sort: 'weight', db })
    const total = countOf(db, 'SELECT COUNT(*) FROM fact' + clause, ...args)
    const index = peopleIndex()
    const s = coreMemoryDb.factStats({ day: dayOf(), db })
    return {
      ok: true,
      total: total,
      rows: rows.map(function (r) {
        const v = ownerView(index, r.ownerId)
        return {
          id: Number(r.id) || 0,
          ownerId: String(r.ownerId || ''),
          ownerLabel: v.label,
          relation: v.relation,
          kind: r.kind,
          kindLabel: FACT_KINDS[r.kind] || '其他',
          label: String(r.label || ''),
          text: String(r.text || ''),
          privacy: r.privacy,
          privacyLabel: FACT_PRIVACY[r.privacy] || '私密',
          weight: Number(r.weight) || 0,
          source: String(r.source || 'manual'),
          day: String(r.day || ''),
          at: Number(r.at) || 0,
          updatedAt: Number(r.updatedAt) || 0
        }
      }),
      stats: { total: s.total, secret: s.secret, today: s.today, owners: s.owners }
    }
  } catch (e) {
    const msg = String(e && e.message || e)
    if (/no such table/i.test(msg)) return { ok: true, rows: [], total: 0, missing: true, stats: emptyStats }
    return { ok: false, message: '读事实失败：' + msg, rows: [] }
  } finally {
    if (db) safe(function () { db.close() }, null)
  }
}

export function factStats() {
  const info = memoryDbInfo()
  const out = { total: 0, secret: 0, today: 0, owners: 0 }
  if (!info.exists) return out
  let db = null
  try {
    db = openRead(info.file)
    const s = coreMemoryDb.factStats({ day: dayOf(), db })
    return { total: s.total, secret: s.secret, today: s.today, owners: s.owners }
  } catch { /* 可忽略：清理/关闭失败不影响主流程 */ } finally {
    if (db) safe(function () { db.close() }, null)
  }
  return out
}

export function saveFact(input = {}) {
  const info = memoryDbInfo()
  if (!info.exists) return { ok: false, message: '库还是空的' }
  const id = Number(input.id) || 0
  const text = String(input.text || '').trim().slice(0, 400)
  if (!text) return { ok: false, message: '内容不能为空' }
  const kind = FACT_KINDS[String(input.kind || 'note')] ? String(input.kind || 'note') : 'note'
  const privacy = FACT_PRIVACY_RANK[String(input.privacy || '')] ? String(input.privacy) : 'private'
  const weight = Math.max(1, Math.min(9, Number(input.weight) || (privacy === 'secret' ? 5 : 3)))
  let db = null
  try {
    db = openWrite(info.file)
    const now = Date.now()
    const dir = path.join(info.dir, TRASH_DIR)
    fs.mkdirSync(dir, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    if (id) {
      const row = safe(function () { return db.prepare('SELECT * FROM fact WHERE id = ?').get(id) }, null)
      if (!row) return { ok: false, message: '没找到这条事实' }
      const label = String(input.label || row.label || '').trim().slice(0, 40)
      const owner = String(input.ownerId || row.owner_id || '').trim()
      fs.writeFileSync(path.join(dir, 'fact-edit-' + stamp + '.json'), JSON.stringify({ kind: 'fact_edit', at: now, before: row }, null, 2), 'utf8')
      db.exec('BEGIN')
      try {
        db.prepare('UPDATE fact SET owner_id = ?, kind = ?, label = ?, text = ?, privacy = ?, weight = ?, source = ?, updated_at = ? WHERE id = ?')
          .run(owner, kind, label, text, privacy, weight, 'manual', now, id)
        db.exec('COMMIT')
      } catch (e) { try { db.exec('ROLLBACK') } catch {} throw e }
      return { ok: true, id: id, updated: true }
    }
    const owner = String(input.ownerId || '').trim()
    if (!owner) return { ok: false, message: '得说这是谁的（数字 QQ 或 group:群号）' }
    const label = String(input.label || '').trim().slice(0, 40) || (FACT_KINDS[kind] + '-' + dayOf())
    const exist = safe(function () { return db.prepare('SELECT * FROM fact WHERE owner_id = ? AND kind = ? AND label = ?').get(owner, kind, label) }, null)
    if (exist) {
      db.exec('BEGIN')
      try {
        db.prepare('UPDATE fact SET text = ?, privacy = ?, weight = MAX(weight, ?), source = ?, updated_at = ? WHERE id = ?')
          .run(text, privacy, weight, 'manual', now, exist.id)
        db.exec('COMMIT')
      } catch (e) { try { db.exec('ROLLBACK') } catch {} throw e }
      return { ok: true, id: Number(exist.id), updated: true, merged: true }
    }
    db.exec('BEGIN')
    let newId = 0
    try {
      const r = db.prepare('INSERT INTO fact (owner_id, kind, label, text, privacy, weight, source, day_key, at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
        .run(owner, kind, label, text, privacy, weight, 'manual', dayOf(), now, now)
      newId = Number(r.lastInsertRowid) || 0
      db.exec('COMMIT')
    } catch (e) { try { db.exec('ROLLBACK') } catch {} throw e }
    return { ok: true, id: newId, created: true }
  } catch (e) {
    const msg = String(e && e.message || e)
    if (/no such table/i.test(msg)) return { ok: false, message: '库还没有 fact 表：重启一次桥接就会建好' }
    if (/UNIQUE/i.test(msg)) return { ok: false, message: '跟上一条撞了：同一个人 + 同一个 label 只能有一条' }
    return { ok: false, message: '存不动：' + msg }
  } finally {
    if (db) safe(function () { db.close() }, null)
  }
}

export function deleteFact({ id } = {}) {
  const target = Number(id)
  if (!Number.isFinite(target) || target <= 0) return { ok: false, message: 'id 不对' }
  const info = memoryDbInfo()
  if (!info.exists) return { ok: false, message: '库还是空的' }
  let db = null
  try {
    db = openWrite(info.file)
    const row = safe(function () { return db.prepare('SELECT * FROM fact WHERE id = ?').get(target) }, null)
    if (!row) return { ok: false, message: '没找到这条事实' }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const dir = path.join(info.dir, TRASH_DIR)
    fs.mkdirSync(dir, { recursive: true })
    const out = path.join(dir, 'fact-' + stamp + '.json')
    fs.writeFileSync(out, JSON.stringify({ kind: 'fact', at: Date.now(), row: row }, null, 2), 'utf8')
    db.exec('BEGIN')
    try { coreMemoryDb.deleteFact(target, { db }); db.exec('COMMIT') }
    catch (e) { try { db.exec('ROLLBACK') } catch {} throw e }
    return { ok: true, id: target, exported: out }
  } catch (e) {
    return { ok: false, message: '删不动：' + String(e && e.message || e) }
  } finally {
    if (db) safe(function () { db.close() }, null)
  }
}
