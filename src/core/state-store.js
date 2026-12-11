/**
 * 2026-12-10 S2-2：状态文件的统一写入口。
 *
 * 以前 230 处直接 writeFileSync：调度器/CLI/控制台三个进程同时读改写，
 * 崩溃或并发时留下半截 JSON，读侧 catch {} 当「没记录过」→ 额度/状态静默丢失。
 *
 * 这里只做两件最小的事：
 *   1) writeFileAtomic / writeJsonAtomic：同目录 tmp + fsync + rename，读者永远看到完整文件；
 *   2) withStateLock：跨进程短锁（lock 文件带 token，只删自己的；过期锁可回收）。
 * 需要「读-改-写」不丢更新时用 updateJson()，一次锁内完成三步。
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export function sleepSync(ms) {
  const wait = Math.max(0, Number(ms) || 0)
  if (!wait) return
  const sab = new SharedArrayBuffer(4)
  Atomics.wait(new Int32Array(sab), 0, 0, wait)
}

// ⚠️ 本机 Node 24.12 在 D:/桌面 这类工作区里 fs.rmSync() 会“返回成功但文件还在”
// （同样路径 unlinkSync 正常；AppData/Local/Temp 下 rmSync 也正常）。
// 状态文件的清理一律用 unlinkSync，避免锁文件删不掉。
function unlinkQuiet(file) {
  try { fs.unlinkSync(file) } catch (e) { if (e?.code !== 'ENOENT') throw e }
}

function renameWithRetry(from, to) {
  let last = null
  for (let i = 0; i < 5; i += 1) {
    try { fs.renameSync(from, to); return } catch (e) {
      last = e
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(e?.code)) break
      sleepSync(20 * (i + 1))
    }
  }
  throw last
}

export function writeFileAtomic(file, data, { mode = 0o600 } = {}) {
  const dir = path.dirname(file)
  fs.mkdirSync(dir, { recursive: true })
  const tmp = path.join(dir, '.' + path.basename(file) + '.tmp-' + process.pid + '-' + crypto.randomBytes(4).toString('hex'))
  let fd = null
  try {
    fd = fs.openSync(tmp, 'wx', mode)
    fs.writeFileSync(fd, data)
    try { fs.fsyncSync(fd) } catch { /* 可忽略但留证：写入失败保持原行为 */ console.error('[swallow] 写入失败，已按原行为继续:', '') }
    fs.closeSync(fd)
    fd = null
    renameWithRetry(tmp, file)
  } catch (e) {
    if (fd != null) { try { fs.closeSync(fd) } catch {} }
    try { unlinkQuiet(tmp) } catch {}
    throw e
  }
}

export function writeJsonAtomic(file, value, opts = {}) {
  writeFileAtomic(file, JSON.stringify(value, null, 2) + '\n', opts)
}

export function readJson(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return fallback }
}

function lockPathFor(file) {
  return file + '.write.lock'
}

function tryAcquire(lock, token, staleMs) {
  try {
    const fd = fs.openSync(lock, 'wx', 0o600)
    try { fs.writeFileSync(fd, token + '\n') } finally { fs.closeSync(fd) }
    return true
  } catch (e) {
    // Windows 上「A 刚 unlink、B 同时 open wx」会短暂 EPERM/EACCES（删除挂起）。
    // 当作抢锁失败，下一轮再试；不能直接抛，否则并发写会随机失败。
    if (['EPERM', 'EACCES', 'EBUSY'].includes(e?.code)) return false
    if (e?.code !== 'EEXIST') throw e
    // 过期锁：持有者崩了/被杀，锁文件会一直留着。超过 staleMs 才回收。
    try {
      const st = fs.statSync(lock)
      if (Date.now() - st.mtimeMs > staleMs) {
        unlinkQuiet(lock)
        return false
      }
    } catch {}
    return false
  }
}

/**
 * 同步跨进程锁（调度器/CLI 都是同步代码）。
 * fn 抛错也会释放锁；只删内容仍等于自己 token 的锁，避免误删别人的。
 */
export function withStateLock(file, fn, { timeoutMs = 5000, staleMs = 30000, pollMs = 25 } = {}) {
  const lock = lockPathFor(file)
  const token = String(process.pid) + '-' + crypto.randomBytes(8).toString('hex')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const deadline = Date.now() + timeoutMs
  for (;;) {
    if (tryAcquire(lock, token, staleMs)) break
    if (Date.now() >= deadline) {
      const error = new Error('状态文件被另一个进程占用，等锁超时：' + path.basename(file))
      error.code = 'STATE_LOCK_TIMEOUT'
      error.hint = '另一个 Stellar 进程正在写这个文件；稍后重试。若确认没有进程在跑，删除 ' + lock + ' 后重试。'
      throw error
    }
    sleepSync(pollMs)
  }
  try {
    return fn()
  } finally {
    for (let i = 0; i < 5; i += 1) {
      try {
        const holder = fs.readFileSync(lock, 'utf8').trim()
        if (holder !== token) break
        unlinkQuiet(lock)
        break
      } catch { sleepSync(10 * (i + 1)) }
    }
  }
}

/** 读-改-写一次锁内完成；mutator 返回 undefined 表示不写。 */
export function updateJson(file, mutator, { fallback = null, timeoutMs, staleMs, mode } = {}) {
  return withStateLock(file, () => {
    const current = readJson(file, fallback)
    const next = mutator(current)
    if (next !== undefined) writeJsonAtomic(file, next, mode ? { mode } : {})
    return next
  }, { timeoutMs, staleMs })
}
