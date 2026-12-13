/* 今天的花费：桥接账本 + 官方价目表折算 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { CFG_FILE, REPO, SURF } from './paths.js'
import { readJson, todayKey, weekStartLocal } from './util.js'
import { sameOriginAvatar } from './avatars.js'
import { contactIndex, labelForKey, nameForKey, relationFor, personOf } from './people.js'

// ── 今天的花费 ────────────────────────────────────────────────────────────────
// 数据来源分两层，缺一层也能降级显示：
//   1. 桥接控制台 API（127.0.0.1:3100，需 x-console-token）：QQ 会话的逐轮明细、分时、
//      峰谷档位与价目表；它只覆盖桥接自己投递的模型回合。
//   2. 插件按天落盘的分类账（~/.dsh/stellar/token-usage-{state,daily}.json）：把花费
//      分成 qq / bili / other 三类，B站会话（刷视频、发动态、写日报）只在这里有数。
// 金额口径与桥接一致：按 DeepSeek 官方价目表折算，高峰时段单价 ×2。
export const COST_CATEGORIES = [
  { key: 'qq', label: 'QQ 聊天', hint: '跟你说话、发图、看空间' },
  { key: 'bili', label: 'B站', hint: '刷视频 / 发动态 / 写日报' },
  // 2026-11-20：好友爱看（QQ 空间公开推荐流）以前跑在 B站 会话里，花费混进 bili，
  // 控制台上等于看不见。现在它有自己的会话（feed-whale-*）和自己的账。
  { key: 'feed', label: '好友爱看', hint: '刷 QQ 空间公开动态、点赞评论' },
  // 2026-11-21：鱼缸小镇有自己的影子会话（town-whale-*），每天 3 次只读观察，
  // 花费必须单独可见——否则会混进 other，等于看不见。
  { key: 'town', label: '鱼缸小镇', hint: '影子会话看看自己的日子（只读）' },
  { key: 'other', label: '其他', hint: '人格卡拆分等杂项' }
]

export function localMidnight() {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
}

export async function bridgeApi(pathname, timeoutMs = 8000) {
  const cfg = readJson(path.join(REPO, 'config.json'), {})
  const token = String(cfg.consoleToken || readJson(CFG_FILE, {}).consoleToken || '')
  try {
    const res = await fetch('http://127.0.0.1:3100' + pathname, {
      headers: token ? { 'x-console-token': token } : {},
      signal: AbortSignal.timeout(timeoutMs)
    })
    if (!res.ok) return { ok: false, error: 'HTTP ' + res.status }
    return await res.json()
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) }
  }
}

export function bucketsSum(a, b) {
  const get = (o, k) => Number(o && o[k]) || 0
  return {
    cacheMiss: get(a, 'cacheMiss') + get(b, 'cacheMiss'),
    cacheHit: get(a, 'cacheHit') + get(b, 'cacheHit'),
    cacheWrite: get(a, 'cacheWrite') + get(b, 'cacheWrite'),
    output: get(a, 'output') + get(b, 'output'),
    reasoning: get(a, 'reasoning') + get(b, 'reasoning')
  }
}
export function bucketsTotal(b) {
  const x = b || {}
  return (x.cacheMiss || 0) + (x.cacheHit || 0) + (x.cacheWrite || 0) + (x.output || 0)
}
export function bucketHitRate(b) {
  const x = b || {}
  const input = (x.cacheHit || 0) + (x.cacheMiss || 0) + (x.cacheWrite || 0)
  return input > 0 ? (x.cacheHit || 0) / input : 0
}

export function costAmount(v) { return Number(v) || 0 }

const RUNTIME_TELEMETRY_PRESETS = new Set(['qq-chat', 'qq-chat-v2', 'bili-slim', 'town-act'])
const RUNTIME_TELEMETRY_TITLE_RE = /^(?:bili-whale|feed-whale|town-whale)-/

/** 只读汇总今天开发会话在插件遥测里的开销（不计入她的每日预算，失败安全降级）。 */
export async function readDevSpendToday({
  surfDir = SURF,
  dayStart = localMidnight(),
  repoDir = REPO,
  priceUsageFn = null,
} = {}) {
  const empty = { available: false, priced: false, cost: 0, tokens: 0, calls: 0, sessions: 0, hitRate: 0 }
  try {
    const files = [
      path.join(surfDir, 'context-telemetry-plugin.jsonl.1'),
      path.join(surfDir, 'context-telemetry-plugin.jsonl'),
    ]
    const existing = files.filter((f) => fs.existsSync(f))
    if (!existing.length) return empty

    const dedup = new Map()
    for (const file of existing) {
      let text = ''
      try { text = fs.readFileSync(file, 'utf8') } catch { continue }
      for (const line of text.split('\n')) {
        if (!line || !line.includes('"model_call"')) continue
        let rec
        try { rec = JSON.parse(line) } catch { continue }
        if (!rec || rec.kind !== 'model_call') continue
        const ts = Number(rec.ts)
        if (!Number.isFinite(ts) || ts < dayStart) continue
        const preset = String(rec.agentPreset || '')
        const title = String(rec.title || '')
        if (RUNTIME_TELEMETRY_PRESETS.has(preset) || RUNTIME_TELEMETRY_TITLE_RE.test(title)) continue
        const key = `${rec.sessionId || ''}|${rec.turn ?? ''}|${rec.step ?? ''}|${rec.retry ?? 0}`
        const prev = dedup.get(key)
        if (!prev || rec.phase === 'message' || prev.phase !== 'message') dedup.set(key, rec)
      }
    }

    let priceFn = priceUsageFn
    if (typeof priceFn !== 'function') {
      try {
        const mod = await import(pathToFileURL(path.join(repoDir, 'src', 'model-prices.js')).href)
        if (typeof mod?.priceUsage === 'function') priceFn = mod.priceUsage
      } catch { priceFn = null }
    }

    let cost = 0
    let tokens = 0
    let hit = 0
    let miss = 0
    let write = 0
    const sessionIds = new Set()
    for (const rec of dedup.values()) {
      const u = rec.usage || {}
      const cHit = Number(u.cacheHit ?? u.cacheReadTokens) || 0
      const cMiss = Number(u.cacheMiss ?? u.inputTokens) || 0
      const cWrite = Number(u.cacheWrite ?? u.cacheWriteTokens) || 0
      const cOut = Number(u.output ?? u.outputTokens) || 0
      hit += cHit
      miss += cMiss
      write += cWrite
      tokens += (Number(rec.totalTokens) || (cHit + cMiss + cWrite + cOut))
      if (rec.sessionId) sessionIds.add(String(rec.sessionId))
      if (typeof priceFn === 'function') {
        const priced = priceFn({ cacheHit: cHit, cacheMiss: cMiss, cacheWrite: cWrite, output: cOut }, { model: rec.model, at: Number(rec.ts) })
        cost += Number(priced?.cost?.total) || 0
      }
    }
    const inputTotal = hit + miss + write
    return {
      available: true,
      priced: typeof priceFn === 'function',
      cost,
      tokens,
      calls: dedup.size,
      sessions: sessionIds.size,
      hitRate: inputTotal > 0 ? hit / inputTotal : 0,
    }
  } catch {
    return empty
  }
}

export async function buildCost() {
  const today = todayKey()
  const dayStart = localMidnight()
  const state = readJson(path.join(SURF, 'state', 'token-usage-state.json'), null)
    || readJson(path.join(SURF, 'token-usage-state.json'), {}) || {}
  const [dailyRaw, summaryRaw, seriesRaw] = await Promise.all([
    bridgeApi('/api/tokens/daily'),
    bridgeApi('/api/tokens/summary?limit=50'),
    bridgeApi('/api/tokens/series?hours=24')
  ])
  const errors = []
  if (!dailyRaw.ok) errors.push('桥接接口不可用（' + (dailyRaw.error || '未知错误') + '）')
  // 分类账以插件落盘文件为准（桥接在插件账本过期时会退回自己的账本，只剩 qq/bili 两类）。
  const pluginDaily = readJson(path.join(SURF, 'token-usage-daily.json'), null)
    || readJson(path.join(SURF, 'state', 'token-usage-daily.json'), null)
  // 2026-11-11 修：这里原来只要快照的 day 是今天就直接用它，不看 at —— 插件采集器被剥掉后
  // 快照冻结在 08:47，面板就把「QQ 今天的 67 万 token」显示成 0，6.27M 全算进 B站。
  // 现在按新鲜度排优先级：桥接接口已经做过合并（QQ 走它自己的账本、B站走插件快照），
  // 所以桥接可用时以它为准；桥接挂了再看插件快照新不新鲜，最后才用冻结快照兜底并标 stale。
  const pluginAt = Number(pluginDaily && pluginDaily.at) || 0
  const pluginFresh = !!(pluginDaily && pluginDaily.day === today && pluginAt > 0 && Date.now() - pluginAt < 10 * 60 * 1000)
  const bridgeUsage = (dailyRaw.ok && dailyRaw.usage && dailyRaw.usage.day === today) ? dailyRaw.usage : null
  const usageSrc = bridgeUsage
    || (pluginFresh ? pluginDaily : null)
    || (pluginDaily && pluginDaily.day === today ? { ...pluginDaily, stale: true } : null)
  const daily = usageSrc ? {
    day: usageSrc.day || '',
    at: Number(usageSrc.at) || 0,
    source: usageSrc.source || '',
    stale: !!usageSrc.stale,
    sessions: usageSrc.sessions || {},
    qq: { cost: costAmount(usageSrc.qq && usageSrc.qq.cost), tokens: Number(usageSrc.qq && usageSrc.qq.tokens) || 0 },
    bili: { cost: costAmount(usageSrc.bili && usageSrc.bili.cost), tokens: Number(usageSrc.bili && usageSrc.bili.tokens) || 0 },
    feed: { cost: costAmount(usageSrc.feed && usageSrc.feed.cost), tokens: Number(usageSrc.feed && usageSrc.feed.tokens) || 0 },
    town: { cost: costAmount(usageSrc.town && usageSrc.town.cost), tokens: Number(usageSrc.town && usageSrc.town.tokens) || 0 },
    other: { cost: costAmount(usageSrc.other && usageSrc.other.cost), tokens: Number(usageSrc.other && usageSrc.other.tokens) || 0 }
  } : null

  const cats = COST_CATEGORIES.map((c) => {
    const v = (daily && daily[c.key]) || (state.categories && state.categories[c.key]) || { cost: 0, tokens: 0 }
    return { key: c.key, label: c.label, hint: c.hint, cost: costAmount(v.cost), tokens: Number(v.tokens) || 0 }
  })
  const totalCost = cats.reduce((sum, c) => sum + c.cost, 0)
  const totalTokens = cats.reduce((sum, c) => sum + c.tokens, 0)
  for (const c of cats) c.share = totalCost > 0 ? c.cost / totalCost : 0

  const limits = (dailyRaw.ok && dailyRaw.limits) || readJson(path.join(SURF, 'token-budget.json'), {}).limits || {}
  const limitCny = Number(limits.total && limits.total.cny)
  const budget = {
    limitCny: Number.isFinite(limitCny) && limitCny > 0 ? limitCny : null,
    gateBlocked: !!(dailyRaw.ok && dailyRaw.gate && dailyRaw.gate.blocked),
    gateHits: (dailyRaw.ok && dailyRaw.gate && dailyRaw.gate.hits) || []
  }
  budget.share = budget.limitCny ? totalCost / budget.limitCny : 0
  budget.remaining = budget.limitCny ? Math.max(0, budget.limitCny - totalCost) : null

  // 会话明细：QQ 走桥接账本（有轮数、步数），B站 / 其他走插件分类账。
  const summary = summaryRaw.ok ? summaryRaw : null
  const index = contactIndex()
  const sessions = []
  for (const conv of (summary && Array.isArray(summary.conversations) ? summary.conversations : [])) {
    const b = conv.todayBuckets || conv.buckets || {}
    const ck = String(conv.key || '')
    const person = ck.startsWith('private:') ? personOf(index, ck.slice(8)) : null
    sessions.push({
      id: conv.key,
      kind: 'qq',
      category: 'qq',
      label: ck.startsWith('private:') || ck.startsWith('group:') ? 'QQ 聊天 · ' + labelForKey(index, ck) : 'QQ 聊天 · ' + ck,
      hint: person && person.relation ? person.relation : '你跟她说话、她发图、看空间',
      cost: costAmount(conv.todayCost === undefined ? conv.cost : conv.todayCost),
      tokens: Number(conv.todayTokens) || bucketsTotal(b),
      turns: Number(conv.turns) || 0,
      steps: Number(conv.steps) || 0,
      cacheHitRate: bucketHitRate(b),
      models: Array.isArray(conv.models) ? conv.models : [],
      lastAt: Number(conv.lastAt) || 0
    })
  }
  const stSessions = state.sessions && typeof state.sessions === 'object' ? state.sessions : {}
  for (const [sid, s] of Object.entries(stSessions)) {
    if (!s || s.category === 'qq') continue
    const cat = COST_CATEGORIES.some((c) => c.key === s.category) ? s.category : 'other'
    const isBili = cat === 'bili'
    const isFeed = cat === 'feed'
    const isTown = cat === 'town'
    sessions.push({
      id: sid,
      kind: cat,
      category: cat,
      label: isBili
        ? 'B站 · ' + (s.preset || '鲸鱼会话')
        : (isFeed ? '好友爱看 · ' + (s.title || '刷空间动态') : (isTown ? '鱼缸小镇 · 影子观察' : (s.title || sid))),
      hint: isBili
        ? '看视频、发动态、写日报都在这个会话里'
        : (isFeed ? '刷 QQ 空间公开推荐流、点赞评论' : (isTown ? '每天 3 次只读看看自己的日子，不花钱' : '人格卡拆分等后台任务')),
      cost: costAmount(s.dayCost),
      tokens: Number(s.dayTokens) || bucketsTotal(s.seen),
      turns: 0,
      steps: 0,
      cacheHitRate: bucketHitRate(s.seen),
      models: s.model ? [s.model] : [],
      lastAt: Number(s.lastSeenAt) || 0
    })
  }
  sessions.sort((a, b) => b.cost - a.cost)
  for (const s of sessions) s.share = totalCost > 0 ? s.cost / totalCost : 0

  // 和谁聊的：把 QQ 会话按联系人聚成一行，给控制台直接看「钱花在谁身上」。
  const peers = sessions
    .filter((s) => s.category === 'qq' && /^(private|group):/.test(String(s.id || '')))
    .map((s) => {
      const key = String(s.id)
      const uin = key.startsWith('private:') ? key.slice(8) : ''
      const p = uin ? personOf(index, uin) : null
      return {
        key,
        name: nameForKey(index, key),
        relation: relationFor(index, key),
        // 同源代理：浏览器别直连 qlogo（会被拦成空圆）
        avatar: p ? sameOriginAvatar(p.avatar) : '',
        cost: s.cost,
        tokens: s.tokens,
        turns: s.turns,
        steps: s.steps,
        cacheHitRate: s.cacheHitRate,
        lastAt: s.lastAt,
      }
    })
    .sort((a, b) => b.cost - a.cost)
  const peerQqCost = peers.reduce((sum, p) => sum + p.cost, 0)
  for (const p of peers) p.share = peerQqCost > 0 ? p.cost / peerQqCost : 0
  const peerTotal = {
    count: peers.length,
    cost: peerQqCost,
    tokens: peers.reduce((sum, p) => sum + p.tokens, 0),
    turns: peers.reduce((sum, p) => sum + p.turns, 0),
  }

  // 钱的构成：只拆桥接能给出「今日桶」的 QQ 部分。
  // 不能再回落到累计 buckets / state.sessions[].seen：那是历史累计，会把今天 ¥1 的账
  // 画成 7.8 亿 token、¥783「省下」（2026-11-30 修）。
  let buckets = { cacheMiss: 0, cacheHit: 0, cacheWrite: 0, output: 0, reasoning: 0 }
  const todayBuckets = (summary && summary.totals && summary.totals.todayBuckets) || null
  if (todayBuckets) buckets = bucketsSum(buckets, todayBuckets)
  const bucketsScope = todayBuckets ? 'qq' : 'unavailable'
  // 价目表**只有**一个来源：桥接 /api/tokens/summary 的 nowTier（由 src/model-prices.js 算）。
  // 拿不到就不猜：金额留 null，前端显示「—」。以前这里抄了一份 flash 价当兜底，桥接没起来时
  // 面板会拿旧价算出一个「看着合理」的错数（2026-11-25 规整价目表时删掉）。
  const rates = (summary && summary.nowTier) || null
  const priced = !!(rates && Number.isFinite(Number(rates.cacheMiss)))
  const unit = Number(rates && rates.unit) || 1000000
  const money = (tokens, price) => (priced && Number.isFinite(Number(price)) ? (tokens / unit) * Number(price) : null)
  const bucketRows = [
    { key: 'cacheHit', label: '输入 · 缓存命中', tokens: buckets.cacheHit, cost: money(buckets.cacheHit, rates && rates.cacheHit) },
    { key: 'cacheMiss', label: '输入 · 缓存未命中', tokens: buckets.cacheMiss, cost: money(buckets.cacheMiss, rates && rates.cacheMiss) }
  ]
  if (buckets.cacheWrite > 0) bucketRows.push({ key: 'cacheWrite', label: '输入 · 缓存写入', tokens: buckets.cacheWrite, cost: money(buckets.cacheWrite, rates && rates.cacheWrite) })
  bucketRows.push({ key: 'output', label: '输出 · 她打的字', tokens: buckets.output, cost: money(buckets.output, rates && rates.output) })
  const pricedSum = bucketRows.reduce((sum, r) => sum + (Number(r.cost) || 0), 0)
  // 校准到「QQ 今日花费」而不是总花费：小镇/后台没有可拆的今日桶，硬按总花费放大
  // 会让 QQ 的缓存行分摊到别人的钱。缓存「省下」也按同一比例折算，
  // 所以它是同一峰谷价下的反事实对比，不是账单上的钱。
  const qqTodayCost = (summary && summary.totals && costAmount(summary.totals.todayCost)) || 0
  const scale = pricedSum > 0 && qqTodayCost > 0 ? qqTodayCost / pricedSum : 1
  const bucketCost = bucketRows.reduce((sum, r) => sum + (Number(r.cost) || 0), 0) * scale
  const tokenSum = bucketsTotal(buckets)
  for (const r of bucketRows) {
    if (r.cost !== null) r.cost = r.cost * scale
    r.share = bucketCost > 0 && r.cost !== null ? r.cost / bucketCost : (tokenSum > 0 ? r.tokens / tokenSum : 0)
  }
  const hitRow = bucketRows[0]
  const cache = {
    scope: bucketsScope,
    hitTokens: buckets.cacheHit || 0,
    hitRate: bucketHitRate(buckets),
    actualCost: hitRow.cost,
    missCost: money(buckets.cacheHit || 0, rates && rates.cacheMiss)
  }
  if (cache.missCost !== null) cache.missCost *= scale
  cache.saved = (cache.missCost !== null && cache.actualCost !== null) ? Math.max(0, cache.missCost - cache.actualCost) : null

  // 分时：桥接账本按 30 分钟一格，只覆盖 QQ 会话；B站花费没有分时明细。
  const hourly = Array.from({ length: 24 }, (_, h) => ({ h, cost: 0, tokens: 0 }))
  const seriesBuckets = seriesRaw.ok && Array.isArray(seriesRaw.buckets) ? seriesRaw.buckets : []
  let seriesCost = 0
  for (const b of seriesBuckets) {
    const t = Number(b.t)
    if (!Number.isFinite(t) || t < dayStart) continue
    const h = new Date(t).getHours()
    hourly[h].cost += costAmount(b.cost)
    hourly[h].tokens += Number(b.tokens) || 0
    seriesCost += costAmount(b.cost)
  }
  const busiest = hourly.reduce((best, cur) => (cur.cost > (best ? best.cost : -1) ? cur : best), null)
  const totals = (summary && summary.totals) || null

  const devSpend = await readDevSpendToday()

  return {
    ok: true,
    date: today,
    updatedAt: new Date().toISOString(),
    devSpend,
    ledger: {
      day: daily ? daily.day : (state.day || ''),
      at: daily ? daily.at : Number(state.updatedAt) || 0,
      source: (daily && daily.source) || '',
      stale: !!(daily && daily.stale),
      stateDay: state.day || '',
      pluginAt,
      pluginFresh,
      pluginDay: (pluginDaily && pluginDaily.day) || ''
    },
    totals: { cost: totalCost, tokens: totalTokens },
    categories: cats,
    budget,
    sessions,
    peers,
    peerTotal,
    buckets: bucketRows,
    bucketsScope,
    bucketsCost: bucketCost,
    cache,
    hourly,
    busiest: busiest && busiest.cost > 0 ? busiest : null,
    seriesCost,
    perf: totals ? {
      turns: Number(totals.turns) || 0,
      steps: Number(totals.steps) || 0,
      avgCostPerTurn: costAmount(totals.avgCostPerTurn),
      avgCostPerStep: costAmount(totals.avgCostPerStep)
    } : null,
    prices: {
      // 拿不到就明说「未计价」，不做任何默认值推断（旧版在这里默认 2 倍 + 默认窗口）
      priced,
      reason: priced ? '' : '桥接没有返回价目表（/api/tokens/summary 缺 nowTier）',
      version: (summary && summary.priceVersion) || '',
      tierLabel: (rates && rates.tierLabel) || '',
      symbol: (rates && rates.symbol) || '¥',
      note: (summary && summary.priceTable && summary.priceTable.note) || '',
      peakMultiplier: (summary && summary.priceTable && Number(summary.priceTable.peakMultiplier)) || null,
      peakWindows: (summary && summary.priceTable && summary.priceTable.peakWindows) || null,
      rates
    },
    errors
  }
}


/** 账本时间窗（今天 / 本周 / 本月，本地时区）：给 /api/cost 附上，方便前端以后做切换。
 *  注：这里只给窗口边界，不重复求和 —— 金额口径统一走 buildCost()。 */
export function buildUsageRanges() {
  const today = todayKey()
  return [
    { key: 'today', label: '今天', from: today, to: today },
    { key: 'week', label: '本周', from: weekStartLocal(), to: today },
    { key: 'month', label: '本月', from: today.slice(0, 8) + '01', to: today },
  ]
}
