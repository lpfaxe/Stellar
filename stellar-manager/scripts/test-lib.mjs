/* 面板 lib 的纯函数单测：node --test scripts/test-lib.mjs
 * 只测不碰外部进程/网络的函数，回归时几秒钟跑完；不引第三方依赖。 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { clampNum, maskText, readTail, todayKey, localDay } from '../lib/util.js'
import { normalizePath, recordRequest, resetMetrics, metricsSnapshot, SLOW_MS } from '../lib/metrics.js'
import { applyPatch, describeEvent } from '../lib/status.js'
import { ZONE_LABELS, FACT_KINDS, FACT_PRIVACY } from '../lib/memory-db.js'
import * as coreMemoryDb from '../../stellar/src/memory-db.js'

test('clampNum 夹紧数字，坏值回默认', () => {
  assert.equal(clampNum(5, 0, 10, 1), 5)
  assert.equal(clampNum(-3, 0, 10, 1), 0)
  assert.equal(clampNum(99, 0, 10, 1), 10)
  assert.equal(clampNum('7', 0, 10, 1), 7)
  assert.equal(clampNum('abc', 0, 10, 42), 42)
  assert.equal(clampNum(undefined, 0, 10, 42), 42)
  assert.equal(clampNum(NaN, 0, 10, 42), 42)
  assert.equal(clampNum(null, 0, 10, 42), 0, 'null 按 0 算，是既有语义')
})

test('maskText 超长截断且遮数字串', () => {
  assert.equal(maskText('hello', 80), 'hello')
  assert.equal(maskText('a'.repeat(10), 4), 'aaaa…')
  assert.equal(maskText('qq=3025145051', 80), 'qq=30***51')
})

test('readTail 从文件中间读时丢掉半截首行', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'panel-lib-'))
  try {
    const file = path.join(dir, 'a.log')
    fs.writeFileSync(file, 'first-line-long\nsecond\nthird\n')
    const tail = readTail(file, 8) // 从中间开始，首行是 'cond\n'
    assert.equal(tail, 'third\n')
    assert.equal(readTail(file), 'first-line-long\nsecond\nthird\n')
    assert.equal(readTail(path.join(dir, 'nope.log')), '')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('todayKey / localDay 用本地日期', () => {
  assert.equal(todayKey(new Date(2026, 10, 9, 23, 30)), '2026-11-09')
  assert.equal(todayKey(new Date(2026, 0, 1, 0, 0)), '2026-01-01')
  const ms = new Date(2026, 10, 9, 13, 5).getTime()
  assert.equal(localDay(ms), '2026-11-09')
  assert.equal(localDay('not-a-date'), '')
})

function seedCfg() {
  return {
    night: { windows: [{ start: '06:00', end: '10:00', wakes: 1 }], maxWakesPerDay: 6, videoTargetPerDay: 40, maxVideos: 5, minGapMin: 30, skipChance: 0.05, frames: 'none' },
    qzone: { enabled: true, time: '21:30', dailyLimit: 2 },
    dynamics: { enabled: true },
    interact: { enabled: true },
    share: { enabled: false },
    fishGuard: { enabled: true },
  }
}

test('applyPatch 只改白名单字段并夹紧范围', () => {
  const cfg = applyPatch(seedCfg(), {
    night: {
      windows: [{ start: '09:00', end: '12:00', wakes: 9 }],
      maxWakesPerDay: 99,
      videoTargetPerDay: 999,
      minGapMin: -5,
      skipChance: 3,
      frames: 'auto',
    },
    qzone: { dailyLimit: 99, weekly: { min: 99 }, time: 'bad' },
    toggles: { share: 1, dynamics: 0 },
  })
  assert.deepEqual(cfg.night.windows, [{ start: '09:00', end: '12:00', wakes: 4 }])
  assert.equal(cfg.night.maxWakesPerDay, 12)
  assert.equal(cfg.night.videoTargetPerDay, 200)
  assert.equal(cfg.night.minGapMin, 0)
  assert.equal(cfg.night.skipChance, 1)
  assert.equal(cfg.night.frames, 'auto')
  assert.equal(cfg.qzone.dailyLimit, 10)
  assert.deepEqual(cfg.qzone.weekly, { enabled: true, min: 21 })
  assert.equal(cfg.qzone.time, '21:30', '非法时间保持原值')
  assert.equal(cfg.share.enabled, true)
  assert.equal(cfg.dynamics.enabled, false)
})

test('applyPatch 窗口最多 8 条，缺 start/end 的丢掉', () => {
  const windows = []
  for (let i = 0; i < 10; i += 1) windows.push({ start: `0${i}:00`, end: `0${i}:30` })
  windows.push({ start: '', end: '' })
  const cfg = applyPatch(seedCfg(), { night: { windows } })
  assert.equal(cfg.night.windows.length, 8)
  assert.equal(cfg.night.windows[0].start, '00:00')
})

test('describeEvent 把各种事件压成一行', () => {
  assert.equal(describeEvent({ tool: 'qq_send_message', args: { key: 1, text: 2 }, ok: false }), 'qq_send_message (key,text) [失败]')
  assert.equal(describeEvent({ text: 'hello' }), 'hello')
  assert.equal(describeEvent({ payload: { a: 1 } }), '{"a":1}')
  assert.equal(describeEvent({ at: 't', kind: 'k', action: 'stop' }), '{"action":"stop"}')
})

test('metrics 计数、错误与分位', () => {
  resetMetrics()
  recordRequest('/api/status?x=1', 200, 10)
  recordRequest('/api/status', 200, 20)
  recordRequest('/api/metrics', 500, 30)
  recordRequest('/js/app.js', 200, 40)
  const m = metricsSnapshot()
  assert.equal(m.requests.total, 4)
  assert.equal(m.requests.errors, 1)
  assert.equal(m.requests.slow, 0)
  assert.equal(m.requests.byStatus['200'], 3)
  assert.deepEqual(m.requests.topPaths[0], { path: '/api/status', count: 2 })
  assert.equal(m.latencyMs.samples, 4)
  assert.equal(m.latencyMs.p50, 20)
  assert.equal(m.latencyMs.max, 40)
  assert.equal(normalizePath('/api/memory?x=1'), '/api/memory')
  assert.equal(normalizePath('/style.css'), 'static')
  assert.equal(SLOW_MS, 1200)
  resetMetrics()
})

test('memory-db 常量与 stellar 核心同源无漂移', () => {
  assert.strictEqual(ZONE_LABELS, coreMemoryDb.ZONE_LABELS)
  assert.deepEqual(Object.keys(FACT_KINDS), coreMemoryDb.FACT_KINDS)
  assert.deepEqual(Object.keys(FACT_PRIVACY), coreMemoryDb.FACT_PRIVACY)
})
