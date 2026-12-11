/**
 * 生物钟状态的唯一读写入口（P3，2026-12-11）。
 *
 * 以前 scheduler.js 自己 readFileSync('whale-night.json') 并手写 withStateLock +
 * writeJsonAtomic；路径、解析和写锁散在调度器里，换存储/加字段时三处一起改。
 * 现在调度器只拿「路径 + 读/写/清空」，文件格式和并发写策略都收在这里。
 */
import fs from 'node:fs'
import path from 'node:path'
import { readJson, writeJsonAtomic, withStateLock } from '../../../src/core/state-store.js'

export const NIGHT_STATE_FILE = 'whale-night.json'

/** 角色行为目录下的鲸醒账路径（不读文件）。 */
export function nightStatePath(platformDir) {
  return path.join(platformDir, NIGHT_STATE_FILE)
}

/** 读不到/坏 JSON 都返回 null；调用方按「今天还没排过」处理。 */
export function readNightState(file) {
  return readJson(file, null)
}

/** 跨进程锁 + 原子替换；失败抛给调用方记日志，不在这里吞。 */
export function writeNightState(file, value) {
  return withStateLock(file, () => writeJsonAtomic(file, value))
}

/** 清掉计划（保留调用方要保留的字段时，请用 writeNightState 写回）。 */
export function clearNightState(file) {
  try {
    fs.unlinkSync(file)
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }
}
