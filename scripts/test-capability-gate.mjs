// S1-2 回归：控制台关掉的能力必须在工具层硬拦，dry 预览不受影响。
//
// 注意：这里不靠子进程 stdout 判结果（某些宿主会把子进程 console.log 换成空行），
// gate 用同进程动态 import + 改配置文件验证；qzone.mjs 端到端只认退出码。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
const REPO = path.resolve(here, '..')
const GATE = path.join(REPO, 'plugins/stellar/tools/lib/gate.mjs')
const BILI = path.join(REPO, 'plugins/stellar/tools/bili.mjs')
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-gate-'))
const CFG = path.join(TMP, 'bili.config.json')

// 必须在 import gate 之前设好：config.mjs 的路径在模块加载时就定下了。
process.env.STELLAR_BILI_CONFIG = CFG
const { checkCapability } = await import(pathToFileURL(GATE).href)

let failures = 0
const check = (name, fn) => {
  try { fn(); console.log('PASS ' + name) } catch (e) { failures++; console.error('FAIL ' + name + ': ' + e.message) }
}
// config() 按 mtime+size 缓存：每次换内容都让大小不同，保证真的重读。
const setCfg = (obj, pad = 0) => fs.writeFileSync(CFG, JSON.stringify(obj) + ' '.repeat(pad), 'utf8')
const runBili = (args) => spawnSync(process.execPath, [BILI, ...args], {
  encoding: 'utf8',
  cwd: path.join(REPO, 'plugins/stellar/tools'),
  env: { ...process.env, STELLAR_BILI_CONFIG: CFG, NO_COLOR: '1', FORCE_COLOR: '0' },
})
const outOf = (r) => (r.stdout || '') + (r.stderr || '')

check('关掉 qzoneReact：结构化拒绝，带 code / error / hint', () => {
  setCfg({ capabilities: { qzoneReact: false } })
  const r = checkCapability('qzoneReact', { action: '空间点赞' })
  assert.equal(r.ok, false)
  assert.equal(r.code, 'CAPABILITY_DISABLED')
  assert.equal(r.capability, 'qzoneReact')
  assert.match(r.error, /自动点赞 \/ 评论/)
  assert.match(r.hint, /她的能力/)
  assert.match(r.hint, /QQ空间/)
})
check('开着 / 没写这个键：放行（升级不改变行为）', () => {
  setCfg({ capabilities: { qzoneReact: true } }, 1)
  assert.equal(checkCapability('qzoneReact').ok, true)
  setCfg({}, 2)
  assert.equal(checkCapability('qzoneReact').ok, true)
})
check('未知能力 id 失败闭合（写错 id 不会静默放行）', () => {
  setCfg({}, 3)
  const r = checkCapability('noSuchCapability')
  assert.equal(r.ok, false)
  assert.equal(r.code, 'UNKNOWN_CAPABILITY')
  assert.match(r.error, /没有/)
})
check('qzone like --go：进网之前就被拒（退出码 4）', () => {
  setCfg({ capabilities: { qzoneReact: false } }, 4)
  const r = runBili(['qzone', 'like', '--tid', '123', '--go'])
  assert.equal(r.status, 4)
  assert.match(outOf(r), /CAPABILITY_DISABLED/)
})
check('qzone post --go：qzonePost 关着同样被拒', () => {
  setCfg({ qzone: { enabled: false } }, 5)
  const r = runBili(['qzone', 'post', '--text', 'hi', '--go'])
  assert.equal(r.status, 4)
  assert.match(outOf(r), /CAPABILITY_DISABLED/)
  assert.match(outOf(r), /qzonePost/)
})
check('--dry 仍然放行：关掉的是写，不是预览', () => {
  setCfg({ capabilities: { qzoneReact: false } }, 6)
  const r = runBili(['qzone', 'like', '--tid', '123', '--dry'])
  assert.equal(r.status, 0)
})

const qzoneSrc = fs.readFileSync(path.join(REPO, 'plugins/stellar/tools/commands/qzone.mjs'), 'utf8')
const tripleSrc = fs.readFileSync(path.join(REPO, 'plugins/stellar/tools/commands/triple.mjs'), 'utf8')
const mcpSrc = fs.readFileSync(path.join(REPO, 'src/mcp-snowluma-safe.js'), 'utf8')
const gateSrc = fs.readFileSync(GATE, 'utf8')
check('qzone 每个写入口都在真正写之前过闸', () => {
  const pairs = [
    ["assertCapability('qzoneReact', { action: kind === 'like'", "await call(action, body)"],
    ["assertCapability('qzoneReact', { action: '空间评论' })", "await call('comment_qzone', body)"],
    ["assertCapability('qzoneReact', { action: like ? '公开动态点赞'", "await call('set_qzone_public_like'"],
    ["assertCapability('qzoneReact', { action: '公开动态评论' })", "await call('comment_qzone_public_feed'"],
    ["assertCapability('qzoneReact', { action: '公开动态批量点赞/评论' })", "const failed = []"],
    ["assertCapability('qzonePost', { action: '发说说' })", "await call('send_qzone_msg'"],
  ]
  for (const [gate, write] of pairs) {
    const g = qzoneSrc.indexOf(gate)
    const w = qzoneSrc.indexOf(write)
    assert.ok(g > -1, '缺少闸：' + gate)
    assert.ok(w > -1, '缺少写调用：' + write)
    assert.ok(g < w, '闸在写之后：' + gate)
  }
  assert.equal(qzoneSrc.includes('qzone.enabled=false（config.json）'), false, '旧 qz.enabled 判断没删')
})
check('triple --go 在凭据/预检之前过闸，--dry 不受影响', () => {
  const g = tripleSrc.indexOf("if (GO) assertCapability('biliTriple'")
  const c = tripleSrc.indexOf('readCredentialsStrict(')
  assert.ok(g > -1, '缺少 triple 闸')
  assert.ok(g < c, '闸在凭据读取之后（会先联网预检）')
  assert.match(tripleSrc, /if \(GO\) assertCapability/)
})
check('MCP 空间互动拒绝也返回结构化 JSON（不再是纯文本）', () => {
  const at = mcpSrc.indexOf("capabilityEnabled('qzoneReact')")
  const seg = mcpSrc.slice(at, at + 700)
  assert.match(seg, /code: 'CAPABILITY_DISABLED'/)
  assert.match(seg, /hint:/)
  assert.match(seg, /她的能力/)
})
check('拒绝文案不带具体号码 / token', () => {
  assert.equal(/\d{10,}/.test(gateSrc), false)
  assert.equal(/token|cookie|密码/i.test(gateSrc), false)
})

fs.rmSync(TMP, { recursive: true, force: true })
console.log(failures ? ('\nFAILED: ' + failures) : '\ncapability gate: all checks passed')
process.exitCode = failures ? 1 : 0
