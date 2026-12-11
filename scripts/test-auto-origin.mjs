// 2026-12-10 S2-5：自主发言必须由调度器的服务端标记证明，不能由调用方自己写 --auto。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(here, '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-auto-origin-'))
const dsh = path.join(tmp, 'dsh')
const charDir = path.join(dsh, 'stellar', 'characters', 'alpha')
fs.mkdirSync(path.join(charDir, 'bili'), { recursive: true })
fs.writeFileSync(path.join(dsh, 'stellar', 'characters', 'current.json'), JSON.stringify({ id: 'alpha', name: 'A' }))
fs.writeFileSync(path.join(charDir, 'character.json'), JSON.stringify({ id: 'alpha', name: 'A' }))
const cfg = path.join(tmp, 'bili.config.json')
fs.writeFileSync(cfg, '{}\n')
const marker = path.join(charDir, 'bili', 'scheduler-auto.marker')
const quotaFile = path.join(charDir, 'bili', 'quota.json')

process.env.DSH_HOME = dsh
process.env.USERPROFILE = tmp
process.env.STELLAR_BILI_CONFIG = cfg
process.env.STELLAR_NO_MODE_LIMITS = '1'

const { autoMarkerFile, schedulerAutoActive } = await import(pathToFileURL(path.join(root, 'plugins', 'stellar', 'tools', 'lib', 'auto-origin.mjs')).href + '?t=' + Date.now())
const checks = []
const check = (name, fn) => { fn(); checks.push(name) }
const run = (...args) => spawnSync(process.execPath, [path.join(root, 'plugins', 'stellar', 'tools', 'commands', 'quota.mjs'), ...args], {
  cwd: root, encoding: 'utf8', timeout: 30000,
  env: { ...process.env, DSH_HOME: dsh, USERPROFILE: tmp, STELLAR_BILI_CONFIG: cfg, STELLAR_NO_MODE_LIMITS: '1' },
})
const runComment = (...args) => spawnSync(process.execPath, [path.join(root, 'plugins', 'stellar', 'tools', 'commands', 'comment.mjs'), ...args], {
  cwd: root, encoding: 'utf8', timeout: 30000,
  env: { ...process.env, DSH_HOME: dsh, USERPROFILE: tmp, STELLAR_BILI_CONFIG: cfg, STELLAR_NO_MODE_LIMITS: '1' },
})

check('没有标记：schedulerAutoActive=false', () => {
  assert.equal(autoMarkerFile(), marker)
  fs.rmSync(marker, { force: true })
  assert.equal(schedulerAutoActive(), false)
})
check('标记新鲜：schedulerAutoActive=true', () => {
  fs.writeFileSync(marker, new Date().toISOString() + '\n')
  assert.equal(schedulerAutoActive(), true)
})
check('标记过期 11 分钟：false', () => {
  const old = new Date(Date.now() - 11 * 60 * 1000)
  fs.utimesSync(marker, old, old)
  assert.equal(schedulerAutoActive(), false)
})
check('标记在 61 秒后：false（不允许未来时间伪造）', () => {
  const future = new Date(Date.now() + 61 * 1000)
  fs.utimesSync(marker, future, future)
  assert.equal(schedulerAutoActive(), false)
})
check('无标记：quota --auto 退出 4，并打印可行动提示', () => {
  fs.rmSync(marker, { force: true })
  const r = run('check', '--type', 'comment', '--auto')
  assert.equal(r.status, 4, r.stdout + r.stderr)
  assert.match(r.stdout + r.stderr, /自主发言标记已过期/)
  assert.match(r.stdout + r.stderr, /--owner/)
})
check('无标记：comment --auto 也在读凭据之前退出 4', () => {
  const r = runComment('--auto', '--dry')
  assert.equal(r.status, 4, r.stdout + r.stderr)
  assert.match(r.stdout + r.stderr, /自主发言标记已过期/)
})
check('未到额度也默认过闸：无标记、不写 --auto，仍按自主发言检查', () => {
  fs.rmSync(quotaFile, { force: true })
  const r = run('check', '--type', 'comment')
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /通过/)
})
check('静态：非主人授权一律按自主发言过闸（漏写 --auto 绕不过 free-gate）', () => {
  const src = fs.readFileSync(path.join(root, 'plugins', 'stellar', 'tools', 'commands', 'comment.mjs'), 'utf8')
  assert.match(src, /const AUTO = !OWNER_APPROVED/)
  assert.match(src, /const GATE = AUTO && !SHARE/)
})
check('--owner 才是主人授权：无标记也放行', () => {
  const r = run('check', '--type', 'comment', '--owner')
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /主人当场授权/)
})
check('--owner 与 --auto 同时传：拒绝', () => {
  const r = run('check', '--type', 'comment', '--owner', '--auto')
  assert.equal(r.status, 4, r.stdout + r.stderr)
})
check('标记新鲜：--auto 放行', () => {
  fs.rmSync(quotaFile, { force: true })
  fs.writeFileSync(marker, new Date().toISOString() + '\n')
  const r = run('check', '--type', 'comment', '--auto')
  assert.equal(r.status, 0, r.stdout + r.stderr)
})
check('记账：漏写 --auto 但调度器活着，也记成自主发言', () => {
  fs.rmSync(quotaFile, { force: true })
  fs.writeFileSync(marker, new Date().toISOString() + '\n')
  const r = run('record', '--type', 'comment', '--target', 'BV1test')
  assert.equal(r.status, 0, r.stdout + r.stderr)
  const log = JSON.parse(fs.readFileSync(quotaFile, 'utf8')).log
  assert.equal(log.length, 1)
  assert.equal(log[0].auto, true)
})
check('记账：--owner 记成主人授权，不算自主额度', () => {
  fs.rmSync(quotaFile, { force: true })
  const r = run('record', '--type', 'comment', '--owner')
  assert.equal(r.status, 0, r.stdout + r.stderr)
  const log = JSON.parse(fs.readFileSync(quotaFile, 'utf8')).log
  assert.equal(log[0].auto, false)
})
check('调度器接线：启动与每 tick 都刷新标记，坏配置写健康状态', () => {
  const src = fs.readFileSync(path.join(root, 'plugins', 'stellar', 'lib', 'scheduler.js'), 'utf8')
  assert.match(src, /const AUTO_MARKER = path\.join\(PLATFORM_DIR, 'scheduler-auto\.marker'\)/)
  assert.match(src, /touchAutoMarker\(\)\n/)
  assert.match(src, /writeSchedulerHealth\(\{ config: health \}\)/)
})
check('comment 接线：quota check/record 都带 --owner', () => {
  const src = fs.readFileSync(path.join(root, 'plugins', 'stellar', 'tools', 'commands', 'comment.mjs'), 'utf8')
  assert.ok((src.match(/OWNER_APPROVED \? \['--owner'\]/g) || []).length >= 2)
})

fs.rmSync(tmp, { recursive: true, force: true })
console.log('auto-origin: ' + checks.length + ' checks passed')
for (const c of checks) console.log('  ✓ ' + c)
