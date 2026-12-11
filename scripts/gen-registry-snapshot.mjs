// P0 注册表快照生成器（2026-12-11）。
// 只读源码，不改任何运行态；生成物进 git，契约测试按它比对。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CAPABILITY_DEFS } from '../src/capabilities.js'
import { WRITE_TOOL_CAPABILITIES, isWriteToolName } from '../src/tool-registry.js'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const toolsFile = path.join(root, 'src', 'mcp-snowluma-safe.js')
const panelFile = path.join(root, '..', 'stellar-manager', 'public', 'index.html')
const outFile = path.join(root, 'docs', 'contracts', 'registry-snapshot.json')

// 不发布的本机功能卡（自动联网），公开树里没有；快照两边共用，所以排除。
const PRIVATE_CARD_IDS = new Set(['netCard'])

function read(file) { return fs.readFileSync(file, 'utf8') }

export function parseTools(source) {
  const re = /(?:server\.tool\(\s*['"]|registerDescriptor\(server,\s*['"])([^'"]+)/g
  return [...source.matchAll(re)].map((m) => m[1]).sort()
}

export function parseCards(html) {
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

const tools = parseTools(read(toolsFile))
const cards = parseCards(read(panelFile))
const capabilities = CAPABILITY_DEFS.map((d) => d.id).sort()
const writeTools = {}
for (const name of tools.filter(isWriteToolName)) {
  if (!Object.prototype.hasOwnProperty.call(WRITE_TOOL_CAPABILITIES, name)) {
    throw new Error('写工具没有声明 capability：' + name)
  }
  writeTools[name] = WRITE_TOOL_CAPABILITIES[name]
}
const snapshot = {
  version: 1,
  generatedBy: 'scripts/gen-registry-snapshot.mjs',
  source: {
    tools: 'src/mcp-snowluma-safe.js',
    capabilities: 'src/capabilities.js',
    cards: '../stellar-manager/public/index.html',
    writeTools: 'src/tool-registry.js'
  },
  counts: {
    tools: tools.length,
    capabilities: capabilities.length,
    cards: cards.length,
    writeTools: Object.keys(writeTools).length
  },
  tools,
  capabilities,
  cards,
  writeTools
}
fs.mkdirSync(path.dirname(outFile), { recursive: true })
fs.writeFileSync(outFile, JSON.stringify(snapshot, null, 2) + '\n')
console.log('registry snapshot: ' + tools.length + ' tools / ' + capabilities.length + ' capabilities / ' + cards.length + ' cards / ' + Object.keys(writeTools).length + ' write tools')
