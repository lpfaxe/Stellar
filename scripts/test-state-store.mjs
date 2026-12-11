// 2026-12-10 S2-2：状态文件原子写 + 跨进程锁。
// 重点不是“函数能跑”，而是并发下不丢更新、不读到半截 JSON、锁不误删别人的。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import * as shimStore from '../src/state-store.js'
import {
  readJson, writeJsonAtomic, withStateLock, updateJson, sleepSync,
} from '../src/core/state-store.js'

const store = new URL('../src/core/state-store.js', import.meta.url)
assert.equal(shimStore.writeJsonAtomic, writeJsonAtomic, '兼容入口必须指向 core 实现')
assert.equal(shimStore.updateJson, updateJson, '兼容入口必须指向 core 实现')

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-state-'))
const file = path.join(dir, 'ledger.json')

function clean(filePath) { try { fs.unlinkSync(filePath) } catch {} }
function run(cmd, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = '', err = ''
    child.stdout.on('data', (d) => { out += d })
    child.stderr.on('data', (d) => { err += d })
    child.on('error', reject)
    child.on('close', (code) => resolve({ code, out, err }))
  })
}

try {
  // 1) 原子写 + 读回
  writeJsonAtomic(file, { hello: '世界', n: 0 })
  assert.deepEqual(readJson(file), { hello: '世界', n: 0 })
  assert.equal(fs.existsSync(file + '.write.lock'), false, '写完不应该留下锁文件')

  // 2) 别人的锁：超时报结构化错误，且绝不删别人的锁
  const lock = file + '.write.lock'
  const foreign = '99999999-deadbeef'
  fs.writeFileSync(lock, foreign + '\n')
  let lockErr = null
  try { withStateLock(file, () => { throw new Error('不该进到这里') }, { timeoutMs: 150, staleMs: 60000 }) } catch (e) { lockErr = e }
  assert.equal(lockErr?.code, 'STATE_LOCK_TIMEOUT')
  assert.match(lockErr?.hint || '', /删除 .*write\.lock/)
  assert.equal(fs.readFileSync(lock, 'utf8').trim(), foreign, '不能删别人的锁')
  clean(lock)

  // 3) 过期锁（持有者死了）能回收
  fs.writeFileSync(lock, '99999999-deadbeef\n')
  const old = new Date(Date.now() - 120000)
  fs.utimesSync(lock, old, old)
  let ran = false
  withStateLock(file, () => { ran = true }, { timeoutMs: 1000, staleMs: 30000 })
  assert.equal(ran, true, '过期锁应该能回收')
  assert.equal(fs.existsSync(lock), false)

  // 4) 6 个进程各 +30：锁内读改写，最终必须正好 180（丢一次就红）
  writeJsonAtomic(file, { n: 0 })
  const worker = path.join(dir, 'worker.mjs')
  fs.writeFileSync(worker, [
    'import { updateJson } from ' + JSON.stringify(store.href),
    'for (let i = 0; i < 30; i += 1) updateJson(process.env.LEDGER, (c) => ({ n: (c?.n || 0) + 1 }))',
  ].join('\n'))
  const kids = Array.from({ length: 6 }, () => run(process.execPath, [worker], { ...process.env, LEDGER: file }))
  const results = await Promise.all(kids)
  for (const r of results) assert.equal(r.code, 0, 'worker 失败：' + r.err)
  assert.equal(readJson(file)?.n, 180, '并发读改写丢更新：实际 ' + readJson(file)?.n)

  // 5) 写的同时读：只允许读到完整 JSON（rename 是原子的）
  writeJsonAtomic(file, { blob: '', i: 0 })
  const bigWorker = path.join(dir, 'big-worker.mjs')
  fs.writeFileSync(bigWorker, [
    'import { writeJsonAtomic } from ' + JSON.stringify(store.href),
    'for (let i = 0; i < 120; i += 1) writeJsonAtomic(process.env.LEDGER, { blob: "x".repeat(100000), i })',
  ].join('\n'))
  let writerDone = false
  const writer = run(process.execPath, [bigWorker], { ...process.env, LEDGER: file }).then((res) => { writerDone = true; return res })
  let reads = 0
  // 注意：不能只用 await Promise.race 轮询——那不会让出宏任务，子进程 close 永远收不到。
  while (!writerDone) {
    let raw = null
    try { raw = fs.readFileSync(file, 'utf8') } catch {}
    if (raw) { JSON.parse(raw); reads += 1 } // 半截会在这里抛
    await new Promise((resolve) => setImmediate(resolve))
  }
  await writer
  assert.ok(reads > 50, '并发读取次数太少：' + reads)

  // 6) mutator 返回 undefined 不写文件
  const before = fs.statSync(file).mtimeMs
  sleepSync(10)
  updateJson(file, () => undefined)
  assert.equal(fs.statSync(file).mtimeMs, before)

  console.log('state-store: all checks passed')
} finally {
  for (const f of [file, file + '.write.lock', path.join(dir, 'worker.mjs'), path.join(dir, 'big-worker.mjs')]) clean(f)
  try { fs.rmdirSync(dir) } catch {}
}
