// 每日前沿 AI / DSH 插件选题器。只读网络，只写 focus-picks.json。
//
// 用法:
//   node focus.mjs                 今天已有选题就复用；没有就搜 3 条
//   node focus.mjs --n 3           指定条数（1-5）
//   node focus.mjs --refresh       重新搜、重新选
//   node focus.mjs --status        只读本地：今天看了几条、发给主人没有
//   node focus.mjs --json          最后一段输出 JSON（给程序看）
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { accountBili, biliState } from '../lib/state-paths.mjs'
import { config } from '../lib/config.mjs'
import { readWatchHistory } from '../lib/watch-history.mjs'
import { readCredentialsStrict } from '../../../../src/bili-credentials.js'
import {
  FOCUS_TOPICS, focusStatus, localDay, normalizeFocusConfig,
  parseSearchItem, selectFocusPicks,
} from '../lib/focus-core.mjs'

const argv = process.argv.slice(2)
const opt = {}
for (let i = 0; i < argv.length; i += 1) {
  if (!argv[i].startsWith('--')) continue
  const key = argv[i].slice(2)
  const next = argv[i + 1]
  if (next === undefined || next.startsWith('--')) opt[key] = true
  else { opt[key] = next; i += 1 }
}
const JSON_OUT = opt.json === true
const STATUS_ONLY = opt.status === true
const REFRESH = opt.refresh === true
const cfg = config()
const focus = normalizeFocusConfig(cfg.focus || {})
const N = Math.max(1, Math.min(5, Number(opt.n ?? focus.perDay) || focus.perDay))
const picksFile = biliState('focus-picks.json')
const now = new Date()
const today = localDay(now)
const say = (line = '') => { if (!JSON_OUT) console.log(line); else console.error(line) }

function readJson(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return fallback }
}

function readSaved() {
  const saved = readJson(picksFile, null)
  if (!saved || saved.version !== 1 || saved.day !== today || !Array.isArray(saved.picks)) return null
  return saved
}

function readOwnerQQ() {
  const here = path.dirname(fileURLToPath(import.meta.url))
  const repo = path.resolve(here, '../../../..')
  const candidates = [
    process.env.STELLAR_BRIDGE_CONFIG,
    path.join(repo, 'config.json'),
    path.join(process.cwd(), 'config.json'),
  ].filter(Boolean)
  for (const file of candidates) {
    const j = readJson(file, null)
    const u = Number(j?.ownerQQ ?? j?.admin?.qq ?? 0)
    if (u > 0) return String(u)
  }
  return ''
}

function readShares() {
  const home = process.env.DSH_HOME || path.join(process.env.USERPROFILE || process.env.HOME || '.', '.dsh')
  const j = readJson(path.join(home, 'stellar', 'state', 'bili-share.json'), null)
  return Array.isArray(j?.items) ? j.items : []
}

function readHistory() {
  try { return readWatchHistory({ limit: 2000 }).items } catch { return [] }
}

function printPicks(picks, status, extra = '') {
  if (!picks.length) {
    say('今天还没有选题。')
    if (extra) say(extra)
    return
  }
  say('【今日前沿 AI / DSH】' + today + ' · ' + picks.length + ' 条')
  picks.forEach((p, i) => {
    say('')
    say((i + 1) + '. [' + p.topicLabel + '] ' + p.title)
    say('   ' + (p.up || 'UP 未知') + ' · ' + p.reason + ' · 播放 ' + (p.play || 0))
    say('   ' + p.url)
    say('   debrief: node bili.mjs debrief ' + p.bv + ' --no-frames')
  })
  if (status) {
    say('')
    say('进度：看 ' + status.watched + '/' + status.need + ' 条' + (status.shared ? '，已发主人卡片 ' + status.shared + ' 条' : '，还没发主人卡片'))
    if (status.state !== 'done') say('下一步：先 debrief 没看的，再用 stellar_bili_share 发一张卡（people 不填 = 主人）。')
  }
  if (extra) say(extra)
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const MIXIN_TAB = [46,47,18,2,53,8,23,32,15,50,10,31,58,3,45,35,27,43,5,49,33,9,42,19,29,28,14,39,12,38,41,13,37,48,7,16,24,55,40,61,26,17,0,1,60,51,30,4,22,25,54,21,56,59,6,63,57,62,11,36,20,34,44,52]
const keyOf = (u) => String(u || '').slice(String(u || '').lastIndexOf('/') + 1, String(u || '').lastIndexOf('.'))

function makeClient(cred) {
  const cookie = 'SESSDATA=' + (cred.sessdata || '') + '; bili_jct=' + (cred.bili_jct || '') + '; buvid3=' + (cred.buvid3 || '')
  const H = { 'user-agent': UA, referer: 'https://search.bilibili.com/', cookie }
  const jget = async (url) => {
    const res = await fetch(url, { headers: H, signal: AbortSignal.timeout(20000) })
    const text = await res.text()
    try { return JSON.parse(text) } catch { throw new Error('B站 返回不是 JSON（HTTP ' + res.status + '）') }
  }
  let mixin = ''
  return {
    H,
    jget,
    async init() {
      const nav = await jget('https://api.bilibili.com/x/web-interface/nav')
      if (!nav?.data?.wbi_img?.img_url) throw new Error('NO_COOKIE：B站 没认出登录态，请先扫码登录')
      const raw = keyOf(nav.data.wbi_img.img_url) + keyOf(nav.data.wbi_img.sub_url)
      mixin = MIXIN_TAB.map((i) => raw[i] || '').join('').slice(0, 32)
      return nav.data
    },
    wbi(params) {
      const wts = Math.round(Date.now() / 1000)
      const all = { ...params, wts }
      const q = Object.keys(all).sort().map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(String(all[k]).replace(/[!'()*]/g, ''))).join('&')
      return q + '&w_rid=' + crypto.createHash('md5').update(q + mixin).digest('hex')
    },
    async search(keyword, order, page) {
      const qs = this.wbi({ search_type: 'video', keyword, order, page })
      const j = await jget('https://api.bilibili.com/x/web-interface/wbi/search/type?' + qs)
      if (j?.code !== 0) throw new Error('搜索失败 code=' + j?.code + ' ' + (j?.message || ''))
      return Array.isArray(j?.data?.result) ? j.data.result : []
    },
  }
}

async function collectPicks({ saved, n, configNow }) {
  const credFile = accountBili('credentials.json')
  if (!fs.existsSync(credFile)) throw new Error('NO_COOKIE：没有 credentials.json，先扫码登录 B站')
  let cred
  try { cred = readCredentialsStrict(credFile) } catch { throw new Error('NO_COOKIE：credentials.json 读不出来') }
  if (!cred?.sessdata) throw new Error('NO_COOKIE：credentials.json 里没有 sessdata')

  const client = makeClient(cred)
  const nav = await client.init()
  say('B站 登录：' + (nav.uname || nav.mid || '已登录'))

  const history = readHistory()
  const seen = new Set(history.map((h) => h.bvid).filter(Boolean))
  const recent = saved?.recent && typeof saved.recent === 'object' ? saved.recent : {}
  const cutoff = Date.now() - 21 * 86400000
  for (const [bv, at] of Object.entries(recent)) {
    if (Date.parse(at) >= cutoff) seen.add(bv)
  }

  const ages = { ai: configNow.aiMaxAgeDays, dsh: configNow.dshMaxAgeDays }
  const pool = []
  const errors = []
  let requests = 0
  for (const topic of FOCUS_TOPICS) {
    for (const query of topic.queries) {
      try {
        const list = await client.search(query, topic.order, 1)
        requests += 1
        let added = 0
        for (const raw of list) {
          const item = parseSearchItem(raw, topic, now)
          if (!item || seen.has(item.bv)) continue
          if (item.ageDays != null && item.ageDays > Number(ages[topic.id] || topic.maxAgeDays)) continue
          pool.push({ ...item, query })
          seen.add(item.bv)
          added += 1
        }
        say('  [' + topic.label + '] ' + query + ' → ' + list.length + ' 条，新 ' + added + ' 条')
      } catch (e) {
        errors.push(topic.label + ' / ' + query + ': ' + String(e.message || e).slice(0, 90))
      }
      await new Promise((r) => setTimeout(r, 260))
    }
  }
  if (!requests) throw new Error('搜索全失败：' + (errors[0] || '未知原因'))

  const picks = selectFocusPicks(pool, { n, perTopic: configNow.needPerTopic, now })
  if (!picks.length) {
    throw new Error('没有搜到符合条件的新视频（候选 ' + pool.length + ' 条）' + (errors.length ? '；失败 ' + errors.length + ' 个词' : ''))
  }
  const nextRecent = {}
  for (const [bv, at] of Object.entries(recent)) {
    if (Date.parse(at) >= cutoff) nextRecent[bv] = at
  }
  for (const p of picks) nextRecent[p.bv] = now.toISOString()
  const payload = { version: 1, day: today, at: now.toISOString(), picks, recent: nextRecent }
  fs.writeFileSync(picksFile, JSON.stringify(payload, null, 2), 'utf8')
  return payload
}

async function main() {
  if (!focus.enabled) {
    const out = { day: today, enabled: false, state: 'off', picks: [] }
    if (JSON_OUT) console.log(JSON.stringify(out, null, 2))
    else say('focus 已在配置里关掉（focus.enabled=false）。')
    return
  }

  let saved = readSaved()
  let source = 'none'
  if (!saved || REFRESH) {
    if (STATUS_ONLY) {
      saved = null
    } else {
      say('正在搜今天的选题（前沿 AI + DSH 插件）…')
      saved = await collectPicks({ saved, n: N, configNow: focus })
      source = 'fresh'
      say('已选 ' + saved.picks.length + ' 条，写入 ' + picksFile)
    }
  } else {
    source = 'saved'
    if (!STATUS_ONLY) say('今天已有选题，直接复用（--refresh 可重选）。')
  }

  const picks = Array.isArray(saved?.picks) ? saved.picks : []
  const ownerUin = readOwnerQQ()
  const status = picks.length
    ? focusStatus({ picks, history: readHistory(), shares: readShares(), need: N, ownerUin, now })
    : { day: today, state: 'pending', need: N, watched: 0, shared: 0, sharedToOwner: ownerUin ? false : null, watchedBvs: [], sharedBvs: [], missing: N }

  if (JSON_OUT) {
    console.log(JSON.stringify({ day: today, source, ownerUin: ownerUin || null, picks, status }, null, 2))
    return
  }
  printPicks(picks, status, picks.length < N ? '（今天符合条件的只有 ' + picks.length + ' 条，先看这些。）' : '')
  if (!picks.length) say('下一步：node bili.mjs focus（联网搜今天的选题）')
}

main().catch((e) => {
  const msg = String(e?.message || e)
  console.error('focus 失败：' + msg)
  if (JSON_OUT) console.log(JSON.stringify({ day: today, error: msg, picks: [] }, null, 2))
  process.exit(2)
})
