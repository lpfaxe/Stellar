/**
 * 叫醒超时 + waking 看门狗（2026-12-10 S1-3）。
 *
 * 为什么单独成模块：调度器（plugins/stellar/lib/scheduler.js）里的 `waking` 只要有一处
 * await 永不返回就永久为 true，之后每分钟 tick 都在第一行 return —— 生物钟、空间监看、
 * 小镇、三连、私信全部静默停摆，面板还显示「在线」。这里把「超时」与「看门狗」做成纯函数，
 * 调度器只接线，测试可以直接钉死失败路径。
 *
 * 约定：`withPromptTimeout` 超时抛出的错误带 `code='PROMPT_TIMEOUT'`（调度器按 code 日志）。
 */

export const DEFAULT_PROMPT_TIMEOUT_MS = 10 * 60 * 1000   // 一轮唤醒最多 10 分钟
export const DEFAULT_WATCHDOG_MS = 15 * 60 * 1000         // 超过 15 分钟还在 waking → 判定卡死

/**
 * 给 ctx.sessionController.prompt 套一层超时。
 * @param {(signal: AbortSignal) => Promise<any>} factory 真正发起 prompt 的函数（拿 aborted signal 用）
 * @param {{timeoutMs?:number, signal?:AbortSignal, label?:string, controller?:AbortController}} opts
 * @returns {Promise<any>}
 */
export function withPromptTimeout(factory, opts = {}) {
  const {
    timeoutMs = DEFAULT_PROMPT_TIMEOUT_MS,
    signal,
    label = '叫醒',
    controller = new AbortController(),
  } = opts
  let timer = null
  const abort = () => { try { controller.abort() } catch { /* 可忽略：原逻辑有意兜底 */ } }
  const onAbort = () => abort()
  if (signal) {
    if (signal.aborted) abort()
    else signal.addEventListener('abort', onAbort, { once: true })
  }
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      abort()
      const error = new Error(`${label}超时：${Math.max(1, Math.round(timeoutMs / 60000))} 分钟内没有接这一轮`)
      error.code = 'PROMPT_TIMEOUT'
      reject(error)
    }, timeoutMs)
    if (timer && typeof timer.unref === 'function') timer.unref()
  })
  return Promise.race([Promise.resolve().then(() => factory(controller.signal)), timeout])
    .finally(() => {
      if (timer) clearTimeout(timer)
      if (signal) signal.removeEventListener('abort', onAbort)
    })
}

/** waking 是否已经卡太久。0 / 空值一律不算（还没开始叫醒）。 */
export function watchdogExpired(wakingSince, now, thresholdMs = DEFAULT_WATCHDOG_MS) {
  const since = Number(wakingSince) || 0
  if (!since) return false
  const threshold = Number(thresholdMs) > 0 ? Number(thresholdMs) : DEFAULT_WATCHDOG_MS
  return Number(now) - since > threshold
}
