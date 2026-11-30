/* 唤醒上下文预算：只读 bridge 写的 context-telemetry-bridge.jsonl。
 *
 * 每次唤醒有一行 kind=wake，layers 是各段字符数（profile/role/identity/.../base/prompt）。
 * 控制台只回答三个问题：最近一次多少、平均花在哪、最近有没有变大。
 * 不重新计算提示词，也不改桥接。 */
import fs from 'node:fs'
import path from 'node:path'
import { REPO } from './paths.js'

const FILE = path.join(REPO, 'state', 'context-telemetry-bridge.jsonl')
const MAX_READ = 4 * 1024 * 1024
const PROMPT_LAYERS = [
  'profile', 'role', 'identity', 'conversation', 'groupPeople', 'provenance', 'admin', 'styleRef',
  'bili', 'memory', 'catalog', 'fact', 'scene', 'memoryDetail', 'token', 'toolbox', 'initialPrompt',
  'antiAi', 'proactive', 'closure', 'sticker', 'stickerMatch', 'reply', 'status', 'wake', 'memoryStatus',
  'participation', 'fishGuard', 'tokenGuard', 'preSleep', 'base', 'snapshot'
]
const LAYER_LABEL = {
  profile: '人物侧写', role: '角色设定', identity: '身份', conversation: '会话', groupPeople: '群成员',
  provenance: '来源', admin: '管理员', styleRef: '参考库', bili: 'B站', memory: '记忆', catalog: '记忆目录',
  fact: '重要事实', scene: '情景召回', memoryDetail: '记忆细节', token: '口令', toolbox: '工具箱',
  initialPrompt: '初始提示', antiAi: '反 AI 腔', proactive: '主动', closure: '收尾', sticker: '表情包',
  stickerMatch: '表情匹配', reply: '回复引用', status: '状态', wake: '唤醒说明', memoryStatus: '记忆状态',
  participation: '参与度', fishGuard: '小镇守卫', tokenGuard: '口令守卫', preSleep: '睡前',
  base: '基础提示', snapshot: '消息快照'
}

function readTail(file, maxBytes = MAX_READ) {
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

function num(v) { return Number.isFinite(Number(v)) ? Number(v) : 0 }

export function buildContextBudget({ limit = 120 } = {}) {
  const cap = Math.max(1, Math.min(500, Number(limit) || 120))
  const FILE2 = FILE
  const wakes = []
  for (const line of readTail(FILE2)) {
    if (!line || line.charAt(0) !== '{') continue
    let e
    try { e = JSON.parse(line) } catch { continue }
    if (e.kind !== 'wake') continue
    if (!e.layers || typeof e.layers !== 'object') continue
    wakes.push(e)
  }
  const recent = wakes.slice(-cap).map((e) => {
    const layers = {}
    for (const k of PROMPT_LAYERS) {
      const v = num(e.layers[k])
      if (v > 0) layers[k] = v
    }
    return {
      ts: num(e.ts),
      wakeId: e.wakeId || '',
      key: e.key || '',
      reason: e.reason || '',
      promptChars: num(e.promptChars) || num(e.layers.prompt) || num(e.layers.base),
      layers,
      snapshot: num(e.layers.snapshot),
      unread: num(e.layers.unreadCount)
    }
  })
  const latest = recent[recent.length - 1] || null
  const avg = {}
  if (recent.length) {
    for (const k of PROMPT_LAYERS) {
      let sum = 0
      for (const r of recent) sum += num(r.layers[k])
      if (sum > 0) avg[k] = Math.round(sum / recent.length)
    }
  }
  const layers = Object.keys(avg).map((k) => ({ key: k, label: LAYER_LABEL[k] || k, chars: avg[k] }))
    .sort((a, b) => b.chars - a.chars)
  const last10 = recent.slice(-10)
  const prev10 = recent.slice(-20, -10)
  const mean = (arr) => arr.length ? Math.round(arr.reduce((s, r) => s + r.promptChars, 0) / arr.length) : 0
  const byReason = {}
  for (const r of recent) byReason[r.reason || 'unknown'] = (byReason[r.reason || 'unknown'] || 0) + 1
  return {
    ok: true,
    file: FILE2,
    count: recent.length,
    latest,
    averageChars: mean(recent),
    last10Chars: mean(last10),
    prev10Chars: mean(prev10),
    layers,
    byReason,
    recent: recent.slice(-12).reverse()
  }
}

export function contextBudgetInfo() {
  return { ok: true, file: FILE, maxRead: MAX_READ }
}
