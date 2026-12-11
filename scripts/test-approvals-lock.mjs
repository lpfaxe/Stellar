// S1-6 回归：审批锁只释放自己的那一把；坏掉的审批文件要留痕。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-approvals-'))
const file = path.join(dir, 'approvals.json')
const cfg = path.join(dir, 'config.json')
fs.writeFileSync(cfg, '{}')
process.env.STELLAR_APPROVALS_FILE = file
process.env.STELLAR_CONFIG_FILE = cfg
process.env.STELLAR_APPROVALS_ENABLED = '1'

const mod = await import('../src/approvals.js')
const LOCK = file + '.lock'
const AUDIT = file.replace(/\.json$/i, '-audit.jsonl')
let failures = 0
const check = (name, fn) => {
  try { fn(); console.log('PASS ' + name) } catch (e) { failures++; console.error('FAIL ' + name + ': ' + e.message) }
}

check('正常进出：返回结果且不留锁', () => {
  const out = mod.withLock(() => 42)
  assert.equal(out, 42)
  assert.equal(fs.existsSync(LOCK), false)
})

check('锁被别人换掉后，释放时不删别人的锁（旧版会删）', () => {
  mod.withLock(() => {
    fs.writeFileSync(LOCK, 'other-process-token')
  })
  assert.equal(fs.existsSync(LOCK), true, '别人的锁不能被删')
  assert.equal(fs.readFileSync(LOCK, 'utf8'), 'other-process-token')
  const audit = fs.readFileSync(AUDIT, 'utf8')
  assert.match(audit, /lock-mismatch/)
  fs.unlinkSync(LOCK)
})

check('15 秒前的死锁可以被清掉，清完照常释放', () => {
  fs.writeFileSync(LOCK, 'dead-holder')
  const old = new Date(Date.now() - 20000)
  fs.utimesSync(LOCK, old, old)
  const out = mod.withLock(() => 'ok')
  assert.equal(out, 'ok')
  assert.equal(fs.existsSync(LOCK), false)
})

check('刚被占住的锁不抢、也不删（4 秒后报忙）', () => {
  fs.writeFileSync(LOCK, 'alive-holder')
  const t0 = Date.now()
  assert.throws(() => mod.withLock(() => 'never'), /审批队列正忙/)
  const ms = Date.now() - t0
  assert.ok(ms >= 3500 && ms < 6000, '等待时间 ' + ms)
  assert.equal(fs.existsSync(LOCK), true)
  assert.equal(fs.readFileSync(LOCK, 'utf8'), 'alive-holder')
  fs.unlinkSync(LOCK)
})

check('审批文件损坏：隔离 + 审计 + 控制台一行', () => {
  fs.writeFileSync(file, '{not-json')
  const list = mod.listApprovals({ status: 'pending' })
  assert.deepEqual(list, [])
  const backups = fs.readdirSync(dir).filter((f) => /approvals\.json\.corrupt-\d+/.test(f))
  assert.equal(backups.length, 1)
  const audit = fs.readFileSync(AUDIT, 'utf8')
  assert.match(audit, /store-corrupt/)
})

fs.rmSync(dir, { recursive: true, force: true })
console.log(failures ? ('\nFAILED: ' + failures) : '\napprovals lock: all checks passed')
process.exitCode = failures ? 1 : 0
