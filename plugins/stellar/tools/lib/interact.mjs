/**
 * B站互动闸门：沉默逛 + 评论新鲜度。
 *
 * 设计原则：工具层必须硬拦，不能只靠提示词。每个拒绝都带 code / error / hint，
 * 让 agent 和用户都能知道“为什么没发、去哪改”。
 */
import { config } from './config.mjs'

const DAY = 86400_000

export function interactEnabled(cfg = config()) {
  return cfg?.interact?.enabled !== false
}

/**
 * 发评论/回复的总闸（2026-12-10 主人要求关闭）。
 * 默认关：配置里没写这个键时也不许发 —— 用主人的号在 B站 发言有封号风险，
 * 宁可不发，要发必须显式打开。
 */
export function commentEnabled(cfg = config()) {
  return cfg?.interact?.commentWrite === true
}

/** 结构化拒绝：返回 false，并把可读原因写到 stderr；调用方负责 process.exit(3)。 */
export function assertCommentEnabled(action = '评论') {
  if (commentEnabled()) return true
  console.error(`✗ [BILI_COMMENT_DISABLED] 发评论/回复总闸已关闭：${action}被禁止（--dry 也不放行）。`)
  console.error('  建议：去 控制台 → 设置 → 她的能力 →「发评论 / 回复（总闸）」打开；看评论、发动态、点赞不受影响。')
  return false
}

export function maxCommentAgeDays(cfg = config()) {
  const n = Number(cfg?.interact?.maxCommentAgeDays)
  return Number.isFinite(n) && n >= 0 ? Math.min(365, Math.round(n)) : 14
}

/** 结构化拒绝：返回 false，并把可读原因写到 stderr；调用方负责 process.exit(3)。 */
export function assertInteractEnabled(action = '互动') {
  if (interactEnabled()) return true
  console.error(`✗ [BILI_INTERACT_DISABLED] 沉默逛 B 站已开启：${action}被禁止。`)
  console.error('  建议：去 设置 → B站 → 互动与静默，打开「正常互动」；或保留沉默逛，只看不说。')
  return false
}

/**
 * ctime（毫秒）是否太旧。0/未知时间不拦（无法判断时不要误杀），
 * 但如果目标明确太旧，返回结构化原因。
 */
export function checkCommentAge(ctime, cfg = config()) {
  const limit = maxCommentAgeDays(cfg)
  if (!limit || !Number.isFinite(Number(ctime)) || Number(ctime) <= 0) {
    return { ok: true, code: '', ageDays: null, limit }
  }
  const ageDays = Math.floor((Date.now() - Number(ctime)) / DAY)
  if (ageDays <= limit) return { ok: true, code: '', ageDays, limit }
  return {
    ok: false,
    code: 'BILI_COMMENT_TOO_OLD',
    ageDays,
    limit,
    error: `目标评论是 ${ageDays} 天前的，超过「只回复多少天内的评论」上限 ${limit} 天。`,
    hint: `去 设置 → B站 → 互动与静默 调整「只回复多少天内的评论」；或改回一条更新的评论。`,
  }
}

export function printAgeBlock(result) {
  if (!result || result.ok) return
  console.error(`✗ [${result.code}] ${result.error}`)
  console.error(`  建议：${result.hint}`)
}
