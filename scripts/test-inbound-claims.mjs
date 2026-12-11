// S2-10 回归：入站认领三态（处理中 / 完成 / 死信）、TTL 重投、同会话串行接线。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-inbound-'))
const stateFile = path.join(dir, 'agent-state.json')
const logs = []
let clock = Date.parse('2026-12-10T23:00:00Z')

const { createAgentState } = await import('../src/agent-state.js')
const make = (extra = {}) => createAgentState({
  file: stateFile,
  claimTtlMs: 1000,
  maxAttempts: 3,
  log: (line) => logs.push(line),
  now: () => clock,
  ...extra,
})

let failures = 0
const check = (name, fn) => {
  try { fn(); console.log('PASS ' + name) } catch (e) { failures++; console.error('FAIL ' + name + ': ' + e.message) }
}

check('第一次认领成功，处理中的重复投递被忽略', () => {
  const st = make()
  assert.equal(st.claim('private:1', '1001'), true)
  assert.equal(st.claim('private:1', '1001'), false)
  const seen = JSON.parse(fs.readFileSync(stateFile, 'utf8')).seen['private:1|1001']
  assert.equal(seen.status, 'processing')
  assert.equal(seen.attempts, 1)
})

check('处理成功后永久忽略；没有认领记录时 markClaimDone 不伪造记录', () => {
  const st = make()
  assert.equal(st.markClaimDone('private:1', '1001'), true)
  assert.equal(st.claim('private:1', '1001'), false)
  assert.equal(st.markClaimDone('private:9', '9999'), false)
  assert.equal(JSON.parse(fs.readFileSync(stateFile, 'utf8')).seen['private:9|9999'], undefined)
})

check('处理失败进死信：状态 dead、死信文件有行、正文不落盘', () => {
  const st = make()
  assert.equal(st.claim('group:2', '2002'), true)
  assert.equal(st.markClaimFailed('group:2', '2002', new Error('DSH 投递超时')), true)
  const saved = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
  assert.equal(saved.seen['group:2|2002'].status, 'dead')
  assert.match(saved.seen['group:2|2002'].error, /DSH 投递超时/)
  const deadFile = path.join(dir, 'inbound-dead-letter.jsonl')
  const rows = fs.readFileSync(deadFile, 'utf8').trim().split('\n').map(JSON.parse)
  const row = rows.find((r) => r.messageId === '2002')
  assert.ok(row, '死信文件里应有这条')
  assert.deepEqual(Object.keys(row).sort(), ['at', 'attempts', 'error', 'key', 'messageId'])
  assert.equal(row.key, 'group:2')
  assert.equal(row.attempts, 1)
  assert.match(row.error, /DSH 投递超时/)
  assert.equal(st.status().inbound.dead >= 1, true)
})

check('死信未到上限可重投，到第 3 次后不再认领', () => {
  const st = make()
  assert.equal(st.claim('group:3', '3003'), true)
  st.markClaimFailed('group:3', '3003', '第 1 次失败')
  assert.equal(st.claim('group:3', '3003'), true, '第 1 次失败后应可重投')
  st.markClaimFailed('group:3', '3003', '第 2 次失败')
  assert.equal(st.claim('group:3', '3003'), true, '第 2 次失败后应可重投')
  st.markClaimFailed('group:3', '3003', '第 3 次失败')
  assert.equal(st.claim('group:3', '3003'), false, '到上限后必须停在死信')
  assert.ok(logs.some((line) => line.includes('死信已达重试上限')))
})

check('处理中超过 TTL 视为崩溃残留，允许重投', () => {
  const st = make()
  assert.equal(st.claim('private:4', '4004'), true)
  clock += 1001
  assert.equal(st.claim('private:4', '4004'), true, 'TTL 过期后应放行')
  assert.equal(JSON.parse(fs.readFileSync(stateFile, 'utf8')).seen['private:4|4004'].attempts, 2)
})

check('旧版数字 seen 视为已完成，不会被重投', () => {
  const legacy = path.join(dir, 'legacy-state.json')
  fs.writeFileSync(legacy, JSON.stringify({ version: 1, conversations: {}, seen: { 'private:5|5005': 123 } }))
  const st = make({ file: legacy })
  assert.equal(st.claim('private:5', '5005'), false)
  assert.equal(st.claim('private:5', '5006'), true)
  const counts = st.status().inbound
  assert.ok(counts.done >= 1 && counts.processing >= 1)
})

check('桥接接线：两个回调走 processInbound，且存在串行队列与成功/失败收口', () => {
  const src = fs.readFileSync(path.join(root, 'src/bridge.js'), 'utf8')
  assert.match(src, /function serialInbound\(key, task\)/)
  assert.match(src, /const run = prev\.then\(task, task\)/)
  assert.match(src, /await serialInbound\(key, \(\) => handleIncoming\(kind, id, event, cfg\)\)/)
  assert.match(src, /agentState\.markClaimDone\(key, dedupeId\)/)
  assert.match(src, /agentState\.markClaimFailed\(key, dedupeId, error\)/)
  assert.match(src, /await processInbound\('private', event\.user_id, event, cfg\)/)
  assert.match(src, /await processInbound\('group', event\.group_id, event, cfg\)/)
  assert.doesNotMatch(src, /await handleIncoming\('private', event\.user_id, event, cfg\)/)
})

if (failures) {
  console.error('\n' + failures + ' check(s) failed')
  process.exitCode = 1
} else {
  console.log('\nAll inbound claim checks passed.')
}
fs.rmSync(dir, { recursive: true, force: true })
