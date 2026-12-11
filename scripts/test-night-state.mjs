// 生物钟状态入口（P3）：调度器不再直接读写 whale-night.json。
// 这条钉子同时管两件事：① 调度器只经 night-state.js；② 该入口的读写/清空行为不变。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  NIGHT_STATE_FILE, nightStatePath, readNightState, writeNightState, clearNightState,
} from '../plugins/stellar/lib/night-state.js'

const root = fileURLToPath(new URL('..', import.meta.url))
const schedulerSource = fs.readFileSync(path.join(root, 'plugins/stellar/lib/scheduler.js'), 'utf8')

test('调度器不再直接读 whale-night.json', () => {
  assert.equal(schedulerSource.includes("'whale-night.json'"), false, '文件名只应出现在 night-state.js')
  assert.equal(schedulerSource.includes('readFileSync(STATE'), false, '调度器不应自己读状态文件')
  assert.match(schedulerSource, /nightStatePath\(PLATFORM_DIR\)/, '路径应来自 night-state.js')
  assert.match(schedulerSource, /readNightState\(STATE\)/, '读取应来自 night-state.js')
  assert.match(schedulerSource, /writeNightState\(STATE, o\)/, '写入应来自 night-state.js')
  assert.match(schedulerSource, /clearNightState\(STATE\)/, '清空应来自 night-state.js')
})

test('night-state 读写与清空', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-night-state-'))
  const file = nightStatePath(dir)
  try {
    assert.equal(NIGHT_STATE_FILE, 'whale-night.json')
    assert.equal(file, path.join(dir, 'whale-night.json'))
    assert.equal(readNightState(file), null, '文件不存在时返回 null')

    const value = { date: '2026-12-11', wakes: 2, slots: [{ id: 's1', at: 1230 }] }
    writeNightState(file, value)
    assert.deepEqual(readNightState(file), value)
    assert.equal(fs.readFileSync(file, 'utf8').endsWith('\n'), true, '写出的 JSON 以换行结尾')

    // 坏 JSON 也按「没记录过」处理，不能让一个半截文件把整晚叫醒停掉。
    fs.writeFileSync(file, '{"date":')
    assert.equal(readNightState(file), null)

    clearNightState(file)
    assert.equal(fs.existsSync(file), false)
    clearNightState(file) // 已不存在也不能抛
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
