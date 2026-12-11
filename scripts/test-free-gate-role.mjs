// S2-4 回归：额度账本按「当前角色」实时解析，长驻进程切角色后不串账。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-quota-role-'))
const chars = path.join(tmp, 'stellar', 'characters')
function role(id, name, log) {
  const dir = path.join(chars, id, 'bili')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(chars, id, 'character.json'), JSON.stringify({ id, name }))
  fs.writeFileSync(path.join(dir, 'quota.json'), JSON.stringify({ log }))
}
function use(id) {
  fs.writeFileSync(path.join(chars, 'current.json'), JSON.stringify({ id, name: id.toUpperCase(), epoch: 1 }))
}
const now = new Date().toISOString()
role('alpha', '甲', [{ at: now, type: 'comment', auto: true, target: 'A' }])
role('beta', '乙', [
  { at: now, type: 'comment', auto: true, target: 'B1' },
  { at: now, type: 'comment', auto: true, target: 'B2' },
])
use('alpha')
process.env.DSH_HOME = tmp
process.env.USERPROFILE = tmp
process.env.HOME = tmp

import { fileURLToPath } from 'node:url'
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const gate = await import(pathToFileURL(path.join(ROOT, 'plugins/stellar/tools/lib/free-gate.mjs')).href)
assert.equal(gate.usageToday().comment, 1, '角色 alpha 应只看到自己 1 条')

// 同一个进程内切角色：旧实现 FILE 在 import 时已定死，这里会继续读 alpha。
use('beta')
assert.equal(gate.usageToday().comment, 2, '切到 beta 后必须读 beta 的账本')

// 再切回去，确认不是一次性的缓存。
use('alpha')
assert.equal(gate.usageToday().comment, 1, '切回 alpha 应重新读 alpha')

const src = fs.readFileSync(path.join(ROOT, 'plugins/stellar/tools/lib/free-gate.mjs'), 'utf8')
assert.equal(/const\s+FILE\s*=\s*biliState\(/.test(src), false, '不允许在模块加载时定死账本路径')
assert.match(src, /function\s+quotaFile\(\)/, '应有 quotaFile() 惰性解析')

fs.rmSync(tmp, { recursive: true, force: true })
console.log('free-gate role: all checks passed')
