import fs from 'node:fs'

/**
 * 把文件流式发给响应，并保证读流出错不会让控制台进程退出（2026-12-10 S1-1）。
 *
 * 背景：面板原有 8 处 `fs.createReadStream(file).pipe(res)` 都没有 error 监听。
 * stat 通过之后文件被删 / 改名 / 被杀软占用（截图轮换、vlog 清理都是这种时序）时，
 * 读流异步抛出的 'error' 没有监听器 → Node 抛未处理事件 → 整个控制台 exit 1，
 * 连登录页一起打不开，而且退出前没有一条错误日志。
 *
 * 约定：调用方先 writeHead（决定状态码 / 长度 / 类型），再 pipeFile(res, file[, { start, end }])。
 * 出错时：还没发头 → 500 JSON（带 code/hint）；已经发头 → destroy 连接（长度已对不上，不能假装完整）。
 * 返回读流，调用方一般直接 return。
 */
export function pipeFile(res, file, options = {}) {
  const stream = options.start === undefined
    ? fs.createReadStream(file)
    : fs.createReadStream(file, { start: options.start, end: options.end })
  let settled = false
  const bail = (error) => {
    if (settled) return
    settled = true
    console.error('[panel] 读文件失败 ' + file + ': ' + String((error && (error.code || error.message)) || error))
    try {
      if (res.writableEnded) return
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
        res.end(JSON.stringify({
          ok: false,
          code: 'FILE_READ_FAILED',
          message: '文件读不出来，可能刚被移动或删除。刷新页面再试一次。',
          hint: '如果一直这样，去「开发者面板 → 诊断」看日志，或直接重启控制台。',
        }))
      } else {
        res.destroy(error)
      }
    } catch { /* 可忽略：清理/关闭失败不影响主流程 */ }
  }
  stream.on('error', bail)
  // 客户端提前断开时把读流也关掉，别让句柄一直挂着（大视频下载最容易撞上）。
  res.on('close', () => {
    if (settled) return
    settled = true
    if (!stream.destroyed) stream.destroy()
  })
  stream.pipe(res)
  return stream
}
