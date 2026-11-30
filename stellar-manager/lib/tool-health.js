/* 工具健康：最近 7 天工具调用失败统计（state/tool-calls.jsonl）。
 * 只统计 result 行（call 行没有 ok），按工具 + 错误首行聚类；不读参数正文。
 * 这是「坏了没人知道」的兜底：常见失败（白名单拒绝、超时、余额/额度）一眼能看到。 */
import fs from 'node:fs'
import path from 'node:path'
import { REPO } from './paths.js'

const FILE = path.join(REPO, 'state', 'tool-calls.jsonl')
const DAY = 86400000
const MAX_BYTES = 3 * 1024 * 1024

function readTail(file, maxBytes = MAX_BYTES) {
  let st
  try { st = fs.statSync(file) } catch { return [] }
  const start = Math.max(0, st.size - maxBytes)
  const fd = fs.openSync(file, 'r')
  try {
    const buf = Buffer.alloc(st.size - start)
    fs.readSync(fd, buf, 0, buf.length, start)
    return buf.toString('utf8').split('\n')
  } finally { fs.closeSync(fd) }
}

function isExpected(err) {
  return /白名单|等待约|重复收尾|还没回答|还没答|需要主人|只能.*主人|不在白名单|已拒绝|拒绝|需要口令|不支持|未配置|没有配置|not configured|not allowed|owner/i.test(String(err || ''))
}

function cleanError(v) {
  let s = String(v || '').replace(/\s+/g, ' ').trim()
  if (s.length > 160) s = s.slice(0, 157) + '...'
  return s || '（没有错误文本）'
}

export function buildToolHealth({ days = 7, limit = 60 } = {}) {
  const span = Math.max(1, Math.min(30, Number(days) || 7))
  const since = Date.now() - span * DAY
  const tools = new Map()
  const errors = new Map()
  let total = 0
  let failed = 0
  let expectedFailed = 0
  let lastAt = 0
  for (const line of readTail(FILE)) {
    if (!line || line.charAt(0) !== '{') continue
    let e
    try { e = JSON.parse(line) } catch { continue }
    if (e.type !== 'result') continue
    const at = Date.parse(e.time || '')
    if (!at || at < since) continue
    total += 1
    if (at > lastAt) lastAt = at
    const tool = String(e.tool || '(unknown)')
    const row = tools.get(tool) || { tool, total: 0, failed: 0, lastError: '', lastAt: 0 }
    row.total += 1
    row.lastAt = Math.max(row.lastAt, at)
    if (e.ok === false) {
      failed += 1
      row.failed += 1
      const err = cleanError(e.error)
      const expected = isExpected(e.error)
      if (expected) expectedFailed += 1
      row.expected = (row.expected || 0) + (expected ? 1 : 0)
      row.lastError = err
      const key = tool + ' :: ' + err
      const item = errors.get(key) || { tool, error: err, count: 0, expected: 0, lastAt: 0 }
      if (expected) item.expected += 1
      item.count += 1
      item.lastAt = Math.max(item.lastAt, at)
      errors.set(key, item)
    }
    tools.set(tool, row)
  }
  const toolRows = [...tools.values()].sort((a, b) => (b.failed - a.failed) || (b.total - a.total))
  return {
    ok: true,
    file: FILE,
    days: span,
    since,
    total,
    failed,
    okRate: total ? Math.round((total - failed) / total * 1000) / 10 : 100,
    expectedFailed,
    realFailed: failed - expectedFailed,
    realOkRate: total ? Math.round((total - expectedFailed) / total * 1000) / 10 : 100,
    lastAt,
    tools: toolRows.slice(0, limit),
    errors: [...errors.values()].sort((a, b) => (b.count - a.count) || (b.lastAt - a.lastAt)).slice(0, limit)
  }
}

export function toolHealthInfo() {
  return { ok: true, file: FILE, days: 7 }
}
