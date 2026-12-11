/**
 * 2026-12-10 S2-3：DSH 数据目录的唯一推导入口。
 *
 * 以前同一件事在 5 个文件里各写一遍：tools/lib/state-paths.mjs 用
 * `USERPROFILE || HOME || '.'`（环境变量缺失就落到 CWD，真的把 state 写进过代码树），
 * stellar-manager/lib/paths.js 用 os.homedir()，插件 paths.js 又是第三种。
 *
 * 现在：显式 DSH_HOME > OS home/.dsh；STELLAR_DATA_DIR 可再覆盖 stellar 数据目录。
 * home 推不出来就直接抛错——宁可启动失败，也不要往当前工作目录里写用户数据。
 */
import os from 'node:os'
import path from 'node:path'

export function resolveHome(env = process.env) {
  const raw = String(env.USERPROFILE || env.HOME || '').trim()
  if (raw) return path.resolve(raw)
  let fallback = ''
  try { fallback = os.homedir() } catch { /* 可忽略：原逻辑有意兜底 */ }
  fallback = String(fallback || '').trim()
  if (!fallback || fallback === '.') {
    const error = new Error('找不到用户主目录（USERPROFILE / HOME / os.homedir() 都为空）——设置 DSH_HOME 后重试')
    error.code = 'DSH_HOME_UNRESOLVED'
    throw error
  }
  return path.resolve(fallback)
}

export function resolveDshHome(env = process.env) {
  const explicit = String(env.DSH_HOME || '').trim()
  if (explicit) return path.resolve(explicit)
  return path.join(resolveHome(env), '.dsh')
}

export function resolveStellarDir(env = process.env) {
  const explicit = String(env.STELLAR_DATA_DIR || '').trim()
  if (explicit) return path.resolve(explicit)
  return path.join(resolveDshHome(env), 'stellar')
}

export const HOME = resolveHome()
export const DSH_HOME = resolveDshHome()
export const STELLAR_DIR = resolveStellarDir()
export const STATE_DIR = path.join(STELLAR_DIR, 'state')
