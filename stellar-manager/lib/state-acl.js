/* 面板侧的敏感文件权限收紧：**不能在模块加载期硬等插件源码**。
 *
 * 2026-12-11（P1 S2-8）：原先 lib/util.js、auth.js、tunnel.js 都在模块顶层
 * `await pluginImport('src/state-acl.mjs')`。插件树改名/语法错时，面板 import 直接抛栈退出，
 * 连登录页都打不开，而且和「桥接坏了」分不清。
 *
 * 现在的语义：
 *   · 先返回 { ok: true, pending: true }，让调用方（atomicWriteJson / auth / tunnel）继续工作；
 *   · 插件源码就绪后，把排队过的文件补收紧一次；
 *   · 插件源码一直不可用也不影响面板启动，只记一条警告。
 */
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { PANEL_LOG } from './paths.js'
import { pluginImport, pluginPath } from './plugin-root.js'

let mod = null
let loading = false
let lastError = ''
let nextRetryAt = 0
const pending = new Set()

// 该模块自己没有顶层 await，Node 22+ 可以同步 require 进来。
// 为什么还要这一手：命名隧道保存 token 是同步接口，调用完立刻就要断言 ACL 已收紧
// （scripts/test-tunnel-named.mjs）。纯异步加载会让第一次收紧被排在下一个微任务里。
// 源码缺失/Node 不支持 require(ESM) 时静默退回异步加载，面板启动不受影响。
try {
  const req = createRequire(import.meta.url)
  mod = req(pluginPath('src', 'state-acl.mjs'))
} catch (error) {
  lastError = String((error && error.message) || error)
}

function log(msg) {
  try {
    fs.mkdirSync(path.dirname(PANEL_LOG), { recursive: true })
    fs.appendFileSync(PANEL_LOG, '[' + new Date().toISOString() + '] ' + msg + '\n')
  } catch { /* 可忽略但留证：写入失败保持原行为 */ console.error('[swallow] 写入失败，已按原行为继续:', '') }
}

function callNow(file) {
  if (!mod || typeof mod.hardenSensitiveFile !== 'function') {
    return { ok: false, pending: true, detail: 'state-acl 尚未就绪' }
  }
  try { return mod.hardenSensitiveFile(file) } catch (error) {
    return { ok: false, detail: String((error && error.message) || error) }
  }
}

function drain() {
  for (const file of pending) {
    const r = callNow(file)
    if (r && r.ok === false) log('warn: 收紧 ' + path.basename(file) + ' ACL 失败：' + (r.detail || ''))
  }
  pending.clear()
}

function ensureLoaded() {
  if (mod || loading || Date.now() < nextRetryAt) return
  loading = true
  pluginImport('src/state-acl.mjs').then((m) => {
    mod = m
    lastError = ''
    drain()
  }).catch((error) => {
    lastError = String((error && error.message) || error)
    nextRetryAt = Date.now() + 60 * 1000
    log('warn: 读不到插件源码 state-acl.mjs（面板继续运行，权限收紧稍后重试）：' + lastError)
  }).finally(() => { loading = false })
}

/**
 * 收紧一个敏感文件的 ACL。
 * @param {string} file
 * @returns {{ok:boolean, pending?:boolean, detail?:string}}
 */
export function hardenSensitiveFile(file) {
  const name = String(file || '')
  if (!name) return { ok: false, detail: 'file required' }
  if (mod) return callNow(name)
  pending.add(name)
  ensureLoaded()
  return { ok: true, pending: true, detail: 'state-acl 尚未就绪，已排队' }
}

/** 给 /api/security 之类的地方看：源码到底加载上没有。 */
export function stateAclStatus() {
  return { ready: Boolean(mod), loading, pending: pending.size, error: lastError, nextRetryAt }
}
