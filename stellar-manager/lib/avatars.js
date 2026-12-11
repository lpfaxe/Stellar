/* 头像同源代理
 *
 * 现象（2026-12-10）：控制台「通讯录」「花费」里的 QQ 头像是个深色黑圈——图片没加载出来。
 * 根因不在面板代码：<img> 直连 q1.qlogo.cn，浏览器侧被广告拦截扩展、系统代理、证书或
 * 混合内容策略拦掉时，onerror 只把图隐藏，留下 CSS 里的 #222a38 圆底。
 * 面板自己的请求走 Node 的 https 栈，不受浏览器扩展影响，还能落盘缓存。
 *
 * 契约：
 *   GET /api/avatar?uin=<QQ号>       好友头像
 *   GET /api/avatar?gid=<群号>       群头像
 *   命中缓存 → image/*（cache-control 一週）；缓存过期 → 先回源，回源失败回退旧图；
 *   回源成功 → 原子替换缓存；彻底取不到 → 502 { ok:false, code, message, hint }。
 * 只有纯数字 5–12 位才接受，避免这里变成任意 URL 代理。
 */
import fs from 'node:fs'
import path from 'node:path'
import { SURF } from './paths.js'

const CACHE_DIR = path.join(SURF, 'state', 'avatar-cache')
const TTL_MS = 7 * 24 * 60 * 60 * 1000
const MAX_BYTES = 2 * 1024 * 1024
const ID_RE = /^\d{5,12}$/
// 缓存目录里同时存 <kind>-<id> 和 <kind>-<id>.type；.tmp 是写一半的残片。
const TYPE_SUFFIX = '.type'

export function panelAvatarUrl(kind, id) {
  const key = kind === 'group' ? 'gid' : 'uin'
  const v = String(id == null ? '' : id).trim()
  if (!ID_RE.test(v)) return ''
  return '/api/avatar?' + key + '=' + encodeURIComponent(v)
}

// friends.json 里存的是整套 qlogo 地址（q1.qlogo.cn/g?b=qq&nk=123&s=100 / p.qlogo.cn/gh/123/123/100）。
// 转成同源地址；认不出来的（比如用户手填了别的图床）原样保留，不擅自改写。
export function sameOriginAvatar(stored) {
  const s = String(stored == null ? '' : stored).trim()
  if (!s) return ''
  if (s.startsWith('/api/avatar?')) return s
  let m = s.match(/[?&]nk=(\d{5,12})(?:&|$)/)
  if (m) return panelAvatarUrl('friend', m[1])
  m = s.match(/^https?:\/\/p\.qlogo\.cn\/gh\/(\d{5,12})\//)
  if (m) return panelAvatarUrl('group', m[1])
  return s
}

function upstreamUrl(kind, id) {
  return kind === 'group'
    ? 'https://p.qlogo.cn/gh/' + id + '/' + id + '/100'
    : 'https://q1.qlogo.cn/g?b=qq&nk=' + id + '&s=100'
}

function cachePaths(kind, id) {
  const base = path.join(CACHE_DIR, kind + '-' + id)
  return { file: base, type: base + TYPE_SUFFIX }
}

function sniffType(buf) {
  if (!buf || buf.length < 12) return ''
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png'
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg'
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return 'image/gif'
  if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') return 'image/webp'
  return ''
}

function readCache(kind, id) {
  const { file, type } = cachePaths(kind, id)
  try {
    const st = fs.statSync(file)
    if (!st.isFile() || st.size === 0 || st.size > MAX_BYTES) return null
    const buf = fs.readFileSync(file)
    let t = ''
    try { t = fs.readFileSync(type, 'utf8').trim() } catch { /* 类型文件丢了就靠魔数嗅探 */  /* 可忽略但留证：读取失败保持原行为 */ console.error('[swallow] 读取失败，已按原行为继续:', '') }
    return { buf, type: (/^image\//.test(t) ? t : '') || sniffType(buf) || 'image/jpeg', mtimeMs: st.mtimeMs }
  } catch { return null }
}

async function fetchUpstream(kind, id) {
  const r = await fetch(upstreamUrl(kind, id), {
    signal: AbortSignal.timeout(8000),
    headers: {
      // 有的 CDN 对没有 UA 的请求直接 403；referer 用 QQ 空间，避免被判成盗链。
      'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122 Safari/537.36',
      referer: 'https://qzone.qq.com/',
      accept: 'image/avif,image/webp,image/png,image/jpeg,*/*;q=0.8',
    },
  })
  if (!r.ok) throw new Error('头像源 HTTP ' + r.status)
  const declared = String(r.headers.get('content-type') || '').toLowerCase()
  const buf = Buffer.from(await r.arrayBuffer())
  if (!buf.length) throw new Error('头像源返回空内容')
  if (buf.length > MAX_BYTES) throw new Error('头像超过 ' + MAX_BYTES + ' 字节，拒绝缓存')
  const type = sniffType(buf) || (/^image\//.test(declared) ? declared.split(';')[0] : '')
  if (!type) throw new Error('头像源返回的不是图片（' + (declared || '无 content-type') + '）')
  return { buf, type }
}

function writeCache(kind, id, buf, type) {
  const { file, type: typeFile } = cachePaths(kind, id)
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true })
    const tmp = file + '.tmp-' + process.pid
    fs.writeFileSync(tmp, buf)
    fs.renameSync(tmp, file)
    fs.writeFileSync(typeFile, type)
  } catch { /* 缓存写不进去不影响这次请求，下次再试 */  /* 可忽略但留证：写入失败保持原行为 */ console.error('[swallow] 写入失败，已按原行为继续:', '') }
}

function sendImage(res, type, buf, cacheSeconds) {
  res.writeHead(200, {
    'content-type': type,
    'content-length': buf.length,
    'cache-control': cacheSeconds > 0 ? 'public, max-age=' + cacheSeconds : 'no-store',
    'x-content-type-options': 'nosniff',
  })
  res.end(buf)
}

function sendFail(res, status, code, message, hint) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify({ ok: false, code, message, hint }))
}

export async function serveAvatar(req, res, url) {
  const uin = String(url.searchParams.get('uin') || '').trim()
  const gid = String(url.searchParams.get('gid') || '').trim()
  const kind = gid ? 'group' : 'friend'
  const id = gid || uin
  if (!ID_RE.test(id)) {
    return sendFail(res, 400, 'INVALID_ID', '头像只接受 5–12 位数字的 QQ 号或群号', '通讯录里头像地址坏了的话，点「从 QQ 同步好友/群」重新抓一次')
  }
  const cached = readCache(kind, id)
  if (cached && Date.now() - cached.mtimeMs < TTL_MS) {
    return sendImage(res, cached.type, cached.buf, Math.max(60, Math.floor((TTL_MS - (Date.now() - cached.mtimeMs)) / 1000)))
  }
  try {
    const fresh = await fetchUpstream(kind, id)
    writeCache(kind, id, fresh.buf, fresh.type)
    return sendImage(res, fresh.type, fresh.buf, Math.floor(TTL_MS / 1000))
  } catch (e) {
    // 回源失败但手里有旧图：先用旧图顶住（头像过期比黑圈好），下一次请求再试。
    if (cached) return sendImage(res, cached.type, cached.buf, 300)
    return sendFail(res, 502, 'AVATAR_UPSTREAM', '头像取不到：' + String(e && e.message || e), '网络恢复后刷新页面即可；一直黑圈请把这句话发给主人')
  }
}

