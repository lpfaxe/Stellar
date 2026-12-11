/* B站 扫码登录（面板侧）
 *
 * 为什么不重写一套二维码：
 *   bili-qr-login.mjs 已经用本机 Edge headless 打开 B站 官方登录页、取二维码、
 *   轮询 cookie，并在扫码后写 ~/.dsh/stellar/bili/credentials.json。
 *   面板直接复用它，保证「控制台扫的号」和「她刷 B站 用的号」是同一份凭据。
 *
 * 这里只做三件事：
 *   1. 把账号状态压成不含 cookie 的安全快照；
 *   2. 代理 start / poll / cancel / verify；
 *   3. 缓存主动核查结果，避免每开一次页面都去问 B站。
 */
import { pluginImport } from './plugin-root.js'

const {
  cancelQrLogin,
  pollQrLogin,
  readFishAccount,
  startQrLogin,
  verifyStoredCredentials,
} = await pluginImport('plugins/stellar/lib/bili-qr-login.mjs')
const { readBiliConfig } = await pluginImport('plugins/stellar/lib/store.js')

const TARGET = 'fish'
const VERIFY_TTL_MS = 60_000
let verifyCache = { at: 0, result: null }
let verifying = null

function expectedAccounts() {
  try {
    const cfg = readBiliConfig().config || {}
    return {
      self: { mid: String(cfg.self?.mid ?? ''), name: String(cfg.self?.name ?? '') },
      owner: { mid: String(cfg.owner?.mid ?? ''), name: String(cfg.owner?.name ?? '') },
    }
  } catch {
    return { self: { mid: '', name: '' }, owner: { mid: '', name: '' } }
  }
}

/** 只返回「谁登录了」和文件里的非秘密字段，绝不回显 SESSDATA / bili_jct。 */
function safeFish() {
  let fish = null
  try { fish = readFishAccount() } catch { fish = null }
  const exp = expectedAccounts()
  const out = {
    configured: fish?.configured === true,
    mid: String(fish?.mid ?? ''),
    name: String(fish?.name ?? ''),
    savedAt: String(fish?.savedAt ?? ''),
  }
  // 旧 credentials.json 可能只有 cookie，没有 mid/昵称；用 bili.config.json 里的 self 补上。
  if (out.configured && !out.mid && exp.self.mid) {
    out.mid = exp.self.mid
    out.name = exp.self.name
  }
  return out
}

function safeVerify(result) {
  if (!result || typeof result !== 'object') return null
  const out = { ok: result.ok === true }
  for (const key of ['code', 'error', 'hint', 'savedAt']) {
    if (result[key]) out[key] = String(result[key])
  }
  if (result.account) {
    out.account = {
      mid: String(result.account.mid ?? ''),
      name: String(result.account.name ?? ''),
    }
  }
  return out
}

export function biliLoginSnapshot() {
  const fish = safeFish()
  // 凭据文件被换掉/清掉后，旧的核查结果就过期了：
  // 否则「刚扫码成功」或「刚清掉 cookie」的头 60 秒还会显示上一次的结论。
  const v = verifyCache.result
  if (v) {
    const stale = (!fish.configured && v.ok)
      || (fish.configured && v.code === 'bili.no-credentials')
      || (v.ok && fish.savedAt && v.savedAt && v.savedAt !== fish.savedAt)
    if (stale) verifyCache = { at: 0, result: null }
  }
  return {
    ok: true,
    target: TARGET,
    fish,
    expected: expectedAccounts(),
    verify: verifyCache.result ? { at: verifyCache.at, ...verifyCache.result } : null,
  }
}

/**
 * 主动核查：读凭据 → 问 B站 nav → 核对 mid。
 * force=false 时 60 秒内复用上次结果；force=true 用于用户点「核查」。
 */
export async function verifyBiliLogin({ force = false } = {}) {
  if (!force && verifyCache.result && Date.now() - verifyCache.at < VERIFY_TTL_MS) {
    return { ...verifyCache.result, cached: true }
  }
  if (verifying) return verifying
  verifying = (async () => {
    let result
    try {
      result = safeVerify(await verifyStoredCredentials(TARGET))
    } catch (error) {
      result = {
        ok: false,
        code: 'bili.verify-failed',
        error: '核查失败：' + String(error?.message ?? error).slice(0, 160),
        hint: '确认网络能访问 api.bilibili.com 后重试；持续失败请重新扫码',
      }
    }
    verifyCache = { at: Date.now(), result }
    return { ...result, cached: false }
  })().finally(() => { verifying = null })
  return verifying
}

/** 打开 B站 登录页取二维码。启动 Edge 可能要几秒，调用方要给足超时。 */
export async function startBiliLogin() {
  const exp = expectedAccounts().self
  const fish = safeFish()
  // 配置里没写 self 时用凭据里的 mid/昵称兜底，否则扫码校验会退化成「谁扫都行」。
  const expectedMid = exp.mid || fish.mid
  const expectedName = exp.name || fish.name
  const qr = await startQrLogin({
    target: TARGET,
    expectedMid,
    expectedName,
  })
  return {
    ok: true,
    id: qr.id,
    image: qr.image,
    expiresAt: qr.expiresAt,
    target: qr.target,
    expected: qr.expected,
  }
}

/** 轮询扫码结果；confirmed 时顺手把核查缓存改成「已连上」。 */
export async function pollBiliLogin(id) {
  const key = String(id || '').trim()
  if (!/^qr_[0-9a-f-]{36}$/i.test(key)) {
    return { ok: false, status: 'failed', error: '扫码会话 id 不合法' }
  }
  let result
  try {
    result = await pollQrLogin(key)
  } catch (error) {
    return { ok: false, status: 'failed', error: String(error?.message ?? error).slice(0, 200) }
  }
  const safe = { ok: result?.ok !== false, status: String(result?.status ?? 'failed') }
  if (result?.error) safe.error = String(result.error)
  if (result?.account) {
    safe.account = {
      mid: String(result.account.mid ?? ''),
      name: String(result.account.name ?? ''),
    }
  }
  if (result?.status === 'confirmed' && result?.ok !== false && result.account) {
    verifyCache = {
      at: Date.now(),
      result: {
        ok: true,
        account: { ...safe.account },
        savedAt: String(result.account.savedAt ?? ''),
      },
    }
    safe.fish = safeFish()
  }
  return safe
}

export function cancelBiliLogin(id) {
  const key = String(id || '').trim()
  if (!/^qr_[0-9a-f-]{36}$/i.test(key)) return { ok: false, message: '扫码会话 id 不合法' }
  try { cancelQrLogin(key) } catch { /* 可忽略：原逻辑有意兜底 */ }
  return { ok: true }
}
