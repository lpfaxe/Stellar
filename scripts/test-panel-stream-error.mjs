// S1-1 回归：面板读文件流出错不能带走整个进程（2026-12-10）。
// 覆盖：8 处读流改走 pipeFile + 进程级兜底存在 + 真 HTTP 场景「stat 通过、读时没了」后服务仍活着。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'
import { pipeFile } from '../../stellar-manager/lib/pipe-file.js'

const here = fileURLToPath(new URL('.', import.meta.url))
const panel = path.join(here, '..', '..', 'stellar-manager')
let failures = 0
const check = async (name, fn) => {
  try { await fn(); console.log('PASS ' + name) } catch (e) { failures++; console.error('FAIL ' + name + ': ' + e.message) }
}
const delay = (ms) => new Promise((r) => setTimeout(r, ms))

const serverSrc = fs.readFileSync(path.join(panel, 'server.mjs'), 'utf8')
const staticSrc = fs.readFileSync(path.join(panel, 'lib/static.js'), 'utf8')

await check('server.mjs 不再有裸 createReadStream().pipe(res)', () => {
  assert.equal(/createReadStream\([^\n]*\)\.pipe\(res\)/.test(serverSrc), false)
  assert.match(serverSrc, /pipeFile\(res, hit\)/)
  assert.match(serverSrc, /pipeFile\(res, hit\.file, \{ start, end \}\)/)
  assert.match(serverSrc, /pipeFile\(res, file\)/)
})

await check('static.js 不再有裸读流', () => {
  assert.equal(/createReadStream\([^\n]*\)\.pipe\(res\)/.test(staticSrc), false)
  assert.match(staticSrc, /pipeFile\(res, file\)/)
})

await check('进程级兜底存在（不退出，只记录）', () => {
  assert.match(serverSrc, /process\.on\('uncaughtException'/)
  assert.match(serverSrc, /process\.on\('unhandledRejection'/)
  assert.match(serverSrc, /panel-crash-guard/)
})

await check('还没发头时出错 → 500 结构化错误', async () => {
  const fake = {
    headersSent: false, writableEnded: false, status: 0, body: '', destroyed: false,
    writeHead(code) { this.status = code; this.headersSent = true },
    end(body) { this.body = String(body || ''); this.writableEnded = true },
    destroy() { this.destroyed = true },
    on() { return this },
    once() { return this },
    emit() { return false },
    removeListener() { return this },
    write() { return true },
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-pipe-'))
  pipeFile(fake, path.join(tmp, 'nope.bin'))
  await delay(150)
  assert.equal(fake.status, 500)
  assert.match(fake.body, /FILE_READ_FAILED/)
  assert.match(fake.body, /hint/)
  fs.rmSync(tmp, { recursive: true, force: true })
})

await check('stat 通过、读时文件没了 → 连接断开但服务还活着', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-pipe-'))
  const good = path.join(tmp, 'good.txt')
  fs.writeFileSync(good, 'hello-panel-' + 'x'.repeat(200))
  const gone = path.join(tmp, 'gone.txt')
  const server = http.createServer((req, res) => {
    if (req.url === '/ok') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('ok') }
    if (req.url === '/race') {
      fs.statSync(good) // 模拟「stat 已经通过」
      res.writeHead(200, { 'content-type': 'text/plain', 'content-length': '10' })
      return pipeFile(res, gone) // 但读的时候文件已经没了
    }
    if (req.url === '/good') {
      const st = fs.statSync(good)
      res.writeHead(200, { 'content-type': 'text/plain', 'content-length': String(st.size) })
      return pipeFile(res, good)
    }
    res.writeHead(404); res.end()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = server.address().port
  const get = (p) => new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: p, timeout: 3000 }, (res) => {
      let body = ''
      res.on('data', (d) => { body += d })
      res.on('end', () => resolve({ status: res.statusCode, body }))
      res.on('error', () => resolve({ status: res.statusCode, body, aborted: true }))
    })
    req.on('error', (e) => resolve({ error: e.code || e.message }))
    req.on('timeout', () => { req.destroy(); resolve({ error: 'timeout' }) })
  })
  const g = await get('/good')
  assert.equal(g.status, 200)
  assert.match(g.body, /hello-panel-/)
  const race = await get('/race')
  assert.ok(race.error || race.aborted, '读失败应表现为连接中断，而不是完整的 200 响应')
  const after = await get('/ok')
  assert.equal(after.status, 200, '读流失败后服务必须还活着')
  assert.equal(after.body, 'ok')
  server.close()
  fs.rmSync(tmp, { recursive: true, force: true })
})

console.log(failures ? ('\nFAILED: ' + failures) : '\npanel stream error: all checks passed')
process.exitCode = failures ? 1 : 0
