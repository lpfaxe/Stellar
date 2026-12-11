// 2026-12-10 P1 第1波：审批健康/写权限、MCP 超时杀进程树、解密凭据不落明文临时文件。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(here, '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-p1-misc-'))
const stateDir = path.join(tmp, 'state')
fs.mkdirSync(stateDir, { recursive: true })
const approvalsFile = path.join(stateDir, 'approvals.json')
process.env.STELLAR_APPROVALS_FILE = approvalsFile
process.env.STELLAR_CONFIG_FILE = path.join(tmp, 'config.json')
fs.writeFileSync(process.env.STELLAR_CONFIG_FILE, '{}\n')

const mod = await import(pathToFileURL(path.join(root, 'src', 'approvals.js')).href + '?t=' + Date.now())
const checks = []
const check = (name, fn) => { try { fn(); checks.push(name) } catch (e) { console.error('FAIL: ' + name); throw e } }

check('健康：没有审批文件时 ok 且 exists=false', () => {
  const h = mod.storeHealth()
  assert.equal(h.ok, true)
  assert.equal(h.exists, false)
  assert.equal(h.corruptBackups.length, 0)
})
check('坏 JSON：读取时隔离为 .corrupt-*，并出现在健康状态里', () => {
  fs.writeFileSync(approvalsFile, '{"requestId": broken')
  const list = mod.listApprovals({})
  assert.deepEqual(list, [])
  const backups = fs.readdirSync(stateDir).filter((n) => n.startsWith('approvals.json.corrupt-'))
  assert.equal(backups.length, 1)
  const h = mod.storeHealth()
  assert.equal(h.ok, false)
  assert.equal(h.code, 'APPROVALS_STORE_CORRUPT')
  assert.ok(h.error.length > 0)
  assert.ok(h.hint.length > 0)
  assert.equal(h.corruptBackups.length, 1)
})
check('健康：隔离文件只列最近 5 个，不把目录读崩', () => {
  for (let i = 0; i < 8; i += 1) fs.writeFileSync(path.join(stateDir, 'approvals.json.corrupt-100' + i), '{}')
  const h = mod.storeHealth()
  assert.equal(h.corruptBackups.length, 5)
})
check('代码：/api/approvals/action 在 readBody 之前 requireWrite', () => {
  const src = fs.readFileSync(path.join(root, '..', 'stellar-manager', 'server.mjs'), 'utf8')
  const start = src.indexOf("url.pathname === '/api/approvals/action'")
  assert.ok(start > 0)
  const chunk = src.slice(start, start + 400)
  assert.ok(chunk.indexOf('requireWrite(req, res)') > 0)
  assert.ok(chunk.indexOf('requireWrite(req, res)') < chunk.indexOf('readBody(req)'))
})
check('代码：MCP 超时杀进程树，且不再只 child.kill()', () => {
  const src = fs.readFileSync(path.join(root, 'src', 'mcp-snowluma-safe.js'), 'utf8')
  assert.match(src, /taskkill/)
  assert.match(src, /killChildTree\(child\)/)
  assert.ok(!/try \{ child\.kill\(\); \} catch/.test(src))
})
check('代码：凭据兼容层已删除，不再往 %TEMP% 写明文', () => {
  const src = fs.readFileSync(path.join(root, 'src', 'bili-credentials.js'), 'utf8')
  assert.ok(!src.includes('materializeCredentials'))
  assert.ok(!src.includes('stellar-cred'))
  assert.ok(!src.includes('os.tmpdir'))
})
check('界面：审批卡与脚本已接线，控制台契约能找到新 id', () => {
  const html = fs.readFileSync(path.join(root, '..', 'stellar-manager', 'public', 'index.html'), 'utf8')
  assert.match(html, /id="approvalsCard"/)
  assert.match(html, /id="approvalsList"/)
  assert.match(html, /approvals-panel\.js/)
  const js = fs.readFileSync(path.join(root, '..', 'stellar-manager', 'public', 'js', 'approvals-panel.js'), 'utf8')
  assert.match(js, /\/api\/approvals\/action/)
  assert.match(js, /health\.ok === false/)
})

fs.rmSync(tmp, { recursive: true, force: true })
console.log('p1 misc: ' + checks.length + ' checks passed')
for (const c of checks) console.log('  ✓ ' + c)
