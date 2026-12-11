// 2026-12-10 S2-5：自主发言的「服务端标记」。
//
// 以前限额闸相信调用方自己写的 --auto：模型忘写、外部脚本漏写、提示词注入都能绕过
// 唯一一处 checkFree。现在调度器每 60 秒刷新一个只属于本机当前角色的标记文件，
// comment/quota 用它判断「这次是不是调度器在跑的自主发言」；标记过期 = 调度器停摆，
// 就不再把任何发言当成自主（同时也不允许调用方用 --auto 自证）。
import fs from 'node:fs'
import { biliState } from './state-paths.mjs'

const MAX_AGE_MS = 10 * 60 * 1000

export function autoMarkerFile() {
  return biliState('scheduler-auto.marker')
}

export function schedulerAutoActive(now = Date.now()) {
  try {
    const st = fs.statSync(autoMarkerFile())
    const age = now - st.mtimeMs
    return age >= -60_000 && age <= MAX_AGE_MS
  } catch {
    return false
  }
}

export function autoOriginHint() {
  return '自主发言标记已过期（调度器停止刷新）。--auto 不能再自证：等调度器恢复，或让主人当场授权（--owner）。'
}
