/* 更新检查（P2，2026-11-30）：只读展示 GitHub 上最新 Release，不自动下载、不自动更新。
 *
 * 面板和 DSH 是两个进程；这里只发一个 GET（api.github.com），结果缓存 6 小时。
 * Node 24 在这台机器上直接 fetch api.github.com 会 UNABLE_TO_VERIFY_LEAF_SIGNATURE，
 * 所以 https 模块失败后回退 curl.exe --ssl-no-revoke。两条路都失败时返回旧缓存 + 错误，
 * 绝不让路由挂掉。
 */
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import https from 'node:https'
import { execFile } from 'node:child_process'
import { REPO, SURF } from './paths.js'

export const DEFAULT_RELEASE_URL = 'https://api.github.com/repos/lpfaxe/Stellar/releases/latest'
const CACHE_NAME = 'update-check.json'
const DEFAULT_TTL_MS = 6 * 60 * 60 * 1000
const DEFAULT_TIMEOUT_MS = 7000

function stateDirOf(dir) {
  return dir || path.join(SURF, 'state')
}

/** 版本文件的查找顺序：和插件侧 plugins/stellar/lib/updates.js 的 readInstalledVersion 一致。 */
const VERSION_FILES = ['package.json', 'version.json', '.installed-meta.json']

export function readCurrentVersion(repoRoot) {
  const root = repoRoot || REPO
  // 2026-12-10：原来只读 package.json，缺文件就显示「—」。语音包/构建产物没有 package.json，
  // 只认 package.json 会把已装版本报成空；按插件同一套顺序退，才和「更新到 vX」的说法对上。
  for (const name of VERSION_FILES) {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'))
      const version = String((raw && raw.version) || '').trim().replace(/^v/i, '')
      if (version) return { version, name: String((raw && raw.name) || ''), source: name }
    } catch {
      // 读不到或不是 JSON：继续看下一个来源
    
  /* 可忽略但留证：解析失败保持原行为 */ console.error('[swallow] 解析失败，已按原行为继续:', '')
}
  }
  return { version: '', name: '', source: '' }
}

/** 语义化版本比较：v 前缀、数字段、预发布后缀都容忍；返回 -1/0/1。 */
export function compareVersions(a, b) {
  const norm = (v) => String(v || '').trim().replace(/^v/i, '').split('+')[0]
  const split = (v) => {
    const [core, pre = ''] = norm(v).split('-')
    const nums = core.split('.').map((x) => {
      const n = parseInt(String(x).replace(/[^0-9].*$/, ''), 10)
      return Number.isFinite(n) ? n : 0
    })
    while (nums.length < 3) nums.push(0)
    return { nums, pre: pre ? pre.split('.') : [] }
  }
  const x = split(a)
  const y = split(b)
  for (let i = 0; i < 3; i += 1) {
    if (x.nums[i] !== y.nums[i]) return x.nums[i] > y.nums[i] ? 1 : -1
  }
  if (!x.pre.length && !y.pre.length) return 0
  if (!x.pre.length) return 1
  if (!y.pre.length) return -1
  const len = Math.max(x.pre.length, y.pre.length)
  for (let i = 0; i < len; i += 1) {
    const p = x.pre[i]
    const q = y.pre[i]
    if (p === undefined) return -1
    if (q === undefined) return 1
    const pn = /^\d+$/.test(p) ? Number(p) : null
    const qn = /^\d+$/.test(q) ? Number(q) : null
    if (pn !== null && qn !== null) {
      if (pn !== qn) return pn > qn ? 1 : -1
    } else if (pn !== null) {
      return -1
    } else if (qn !== null) {
      return 1
    } else if (p !== q) {
      return p > q ? 1 : -1
    }
  }
  return 0
}

export function summarizeRelease(raw) {
  if (!raw || typeof raw !== 'object') return null
  const tag = String(raw.tag_name || raw.tag || '').trim()
  if (!tag) return null
  return {
    tag,
    version: tag.replace(/^v/i, ''),
    name: String(raw.name || tag || ''),
    url: String(raw.html_url || raw.url || ''),
    publishedAt: String(raw.published_at || ''),
    notes: String(raw.body || '').replace(/\r/g, '').trim().slice(0, 600),
    prerelease: Boolean(raw.prerelease),
  }
}

/** 先把 URL 读到内存；本地测试可以用 http://127.0.0.1:<port>/payload.json（不联网）。 */
function requestJson(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    let parsed
    try { parsed = new URL(url) } catch (e) { reject(e); return }
    const lib = parsed.protocol === 'http:' ? http : parsed.protocol === 'https:' ? https : null
    if (!lib) { reject(new Error('只支持 http(s) URL')); return }
    const req = lib.get(parsed, {
      headers: {
        'user-agent': 'Stellar-Panel/update-check',
        accept: 'application/vnd.github+json',
      },
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume()
        requestJson(new URL(res.headers.location, parsed).toString(), timeoutMs).then(resolve, reject)
        return
      }
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (chunk) => { body += chunk; if (body.length > 512 * 1024) req.destroy(new Error('响应太大')) })
      res.on('end', () => {
        if (res.statusCode < 200 || res.statusCode >= 300) { reject(new Error('HTTP ' + res.statusCode)); return }
        try { resolve(JSON.parse(body)) } catch (e) { reject(new Error('返回不是 JSON：' + e.message)) }
      })
    })
    req.setTimeout(timeoutMs, () => req.destroy(new Error('超时 ' + timeoutMs + 'ms')))
    req.on('error', reject)
  })
}

function curlJson(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    const args = ['--ssl-no-revoke', '-sS', '-L', '--max-time', String(Math.max(3, Math.ceil(timeoutMs / 1000))),
      '-H', 'User-Agent: Stellar-Panel/update-check', '-H', 'Accept: application/vnd.github+json', url]
    execFile('curl.exe', args, { timeout: timeoutMs + 3000, maxBuffer: 1024 * 1024, windowsHide: true }, (error, stdout, stderr) => {
      if (error) { reject(new Error(String(stderr || error.message || error).trim().slice(0, 200))); return }
      try { resolve(JSON.parse(stdout)) } catch (e) { reject(new Error('curl 返回不是 JSON：' + e.message)) }
    })
  })
}

export async function fetchLatestRelease({ url = DEFAULT_RELEASE_URL, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  try {
    const raw = await requestJson(url, timeoutMs)
    const release = summarizeRelease(raw)
    if (!release) throw new Error('Release 里没有 tag_name')
    return { ok: true, source: 'https', release, url }
  } catch (first) {
    if (process.platform !== 'win32') return { ok: false, error: String(first && first.message || first), url }
    try {
      const raw = await curlJson(url, timeoutMs)
      const release = summarizeRelease(raw)
      if (!release) throw new Error('Release 里没有 tag_name')
      return { ok: true, source: 'curl', release, url }
    } catch (second) {
      return { ok: false, error: String(first && first.message || first) + ' / curl: ' + String(second && second.message || second), url }
    }
  }
}

export function readCache({ stateDir } = {}) {
  const file = path.join(stateDirOf(stateDir), CACHE_NAME)
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
    return { file, data: raw && typeof raw === 'object' ? raw : null }
  } catch {
    return { file, data: null }
  }
}

function writeCache(file, data) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = file + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8')
    fs.renameSync(tmp, file)
  } catch { /* 可忽略但留证：写入失败保持原行为 */ console.error('[swallow] 写入失败，已按原行为继续:', '') }
}

/** 读缓存；过期或 force 才联网。联网失败时保留旧结果，只把 error 带回去。 */
export async function checkForUpdate({ repoRoot, stateDir, url, ttlMs = DEFAULT_TTL_MS, force = false, timeoutMs } = {}) {
  const current = readCurrentVersion(repoRoot)
  const cache = readCache({ stateDir })
  const cached = cache.data
  const fresh = cached && cached.checkedAt && (Date.now() - Number(cached.checkedAt) < ttlMs)
  if (!force && fresh) {
    // 缓存里也存了 current；本地版本改动后不能拿旧 current 覆盖（否则刚发版仍显示旧版本）。
    const cmp = current.version && cached.latest ? compareVersions(cached.latest, current.version) : 0
    return { ...cached, ok: true, cached: true, stale: false, current: current.version, outdated: cmp > 0, ahead: cmp < 0 }
  }
  const fetched = await fetchLatestRelease({ url, timeoutMs })
  if (!fetched.ok) {
    return {
      ok: false,
      cached: Boolean(cached),
      stale: Boolean(cached),
      current: current.version,
      latest: cached ? cached.latest : null,
      outdated: cached ? Boolean(cached.outdated) : false,
      release: cached ? cached.release : null,
      checkedAt: cached ? cached.checkedAt : 0,
      error: fetched.error,
      url: fetched.url,
    }
  }
  const latest = fetched.release.version
  const cmp = current.version ? compareVersions(latest, current.version) : 0
  const data = {
    checkedAt: Date.now(),
    current: current.version,
    latest,
    outdated: cmp > 0,
    ahead: cmp < 0,
    release: fetched.release,
    source: fetched.source,
    url: fetched.url,
  }
  writeCache(cache.file, data)
  return { ok: true, cached: false, stale: false, ...data }
}
