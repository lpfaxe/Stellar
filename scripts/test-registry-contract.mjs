// P0 注册表契约（2026-12-11）：工具名、能力 id、面板卡 id 的单一快照。
// 任何一边新增/改名而没更新快照，这里直接红；写工具漏声明 capability 也红。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CAPABILITY_DEFS } from '../src/capabilities.js'
import { CORE_CAPABILITY, WRITE_TOOL_CAPABILITIES, isWriteToolName, declaredCapabilityForWrite } from '../src/tool-registry.js'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const toolsFile = path.join(root, 'src', 'mcp-snowluma-safe.js')
const panelFile = path.join(root, '..', 'stellar-manager', 'public', 'index.html')
const snapshotFile = path.join(root, 'docs', 'contracts', 'registry-snapshot.json')
const PRIVATE_CARD_IDS = new Set(['netCard'])

function read(file) { return fs.readFileSync(file, 'utf8') }
function parseTools(source) {
  const re = /(?:server\.tool\(\s*['"]|registerDescriptor\(server,\s*['"])([^'"]+)/g
  return [...source.matchAll(re)].map((m) => m[1]).sort()
}
function parseCards(html) {
  const ids = []
  const re = /<section\b[^>]*>/g
  for (const m of html.matchAll(re)) {
    const tag = m[0]
    const id = tag.match(/\bid="([^"]+)"/)
    const cls = tag.match(/\bclass="([^"]*)"/)
    if (!id || !cls || !/\bcard\b/.test(cls[1])) continue
    if (PRIVATE_CARD_IDS.has(id[1])) continue
    ids.push(id[1])
  }
  return ids.sort()
}

const snapshot = JSON.parse(read(snapshotFile))
const tools = parseTools(read(toolsFile))
const cards = parseCards(read(panelFile))
const capabilityIds = CAPABILITY_DEFS.map((d) => d.id).sort()

assert.equal(new Set(tools).size, tools.length, '工具名有重复')
assert.equal(new Set(cards).size, cards.length, '面板卡 id 有重复')
assert.deepEqual(tools, snapshot.tools, '工具名与快照不一致：新增/改名后跑 node scripts/gen-registry-snapshot.mjs 并提交')
assert.deepEqual(capabilityIds, snapshot.capabilities, '能力 id 与快照不一致')
assert.deepEqual(cards, snapshot.cards, '面板卡 id 与快照不一致')
assert.equal(snapshot.counts.tools, 79, '工具数应为实测 79（审计报告 67 是旧口径）')
assert.equal(snapshot.counts.capabilities, 18, '能力数应为 18')
assert.equal(snapshot.counts.cards, 41, '公开面板卡应为 41（不含本机 netCard）')

const writeNames = tools.filter(isWriteToolName)
assert.deepEqual(Object.keys(snapshot.writeTools).sort(), writeNames, '写工具清单与快照不一致')
for (const name of writeNames) {
  const cap = declaredCapabilityForWrite(name)
  assert.ok(cap, '写工具没有声明 capability：' + name)
  assert.ok(cap === CORE_CAPABILITY || capabilityIds.includes(cap), '写工具声明了未知能力：' + name + ' → ' + cap)
}
for (const [name, cap] of Object.entries(snapshot.writeTools)) {
  assert.ok(WRITE_TOOL_CAPABILITIES[name] === cap, '快照与注册表声明不一致：' + name)
}
assert.equal(Object.keys(snapshot.writeTools).length, 34, '写工具声明数应为 34')

console.log('registry-contract: all checks passed (' + tools.length + ' tools / ' + capabilityIds.length + ' capabilities / ' + cards.length + ' cards / ' + writeNames.length + ' write tools)')
