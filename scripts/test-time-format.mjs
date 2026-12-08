// 时间表达单测（2026-12-08 甲+乙）。
// 覆盖：现在整行、快照头、消息时间、记忆时间、上下文前缀、nowInfo 字段，
// 以及接线是否还在（源码断言，防止以后有人把注入点删了）。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { nowLine, snapshotStamp, stamp, memoryTime, contextPrefix, dayLabel, nowInfo } from '../src/time-format.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = Date.UTC(2026, 11, 8, 2, 40, 45); // 北京时间 2026-12-08 10:40:45 星期二
let n = 0;
const ok = (label, fn) => { fn(); n += 1; console.log('  ✓ ' + label); };

ok('nowLine 本地时间/星期/昨天前天', () => {
  assert.equal(nowLine(T),
    '【现在】2026-12-08 星期二 10:40:45（北京时间 UTC+08:00）｜昨天=12-07 星期一，前天=12-06 星期日');
});
ok('snapshotStamp 不用 UTC', () => {
  assert.equal(snapshotStamp(T), '2026-12-08 10:40:45（星期二，北京时间 UTC+08:00）');
  assert.ok(!snapshotStamp(T).includes('T02:40'));
});
ok('stamp 今天/昨天/N 天前/跨年', () => {
  assert.equal(stamp(Date.UTC(2026, 11, 8, 2, 38, 45), T), '今天 10:38（2 分钟前）');
  assert.equal(stamp(Date.UTC(2026, 11, 7, 14, 10, 0), T), '昨天 22:10（12 小时前）');
  assert.equal(stamp(Date.UTC(2026, 11, 5, 1, 12, 0), T), '12-05 09:12（3 天前）');
  assert.equal(stamp(Date.UTC(2025, 11, 30, 1, 0, 0), T), '2025-12-30 09:00');
});
ok('memoryTime 带绝对日期', () => {
  assert.equal(memoryTime(Date.UTC(2026, 11, 7, 15, 10, 0), T), '昨天 23:10，11 小时前');
  assert.equal(memoryTime(Date.UTC(2026, 11, 1, 2, 0, 0), T), '12-01 10:00，7 天前');
});
ok('contextPrefix 短前缀', () => {
  assert.equal(contextPrefix(Date.UTC(2026, 11, 8, 2, 38, 0), T), '[今天 10:38] ');
  assert.equal(contextPrefix(Date.UTC(2026, 11, 7, 2, 38, 0), T), '[昨天 10:38] ');
});
ok('dayLabel 跨天', () => {
  assert.equal(dayLabel(Date.UTC(2026, 11, 8, 2, 0, 0), T), '今天');
  assert.equal(dayLabel(Date.UTC(2026, 11, 7, 2, 0, 0), T), '昨天');
  assert.equal(dayLabel(Date.UTC(2026, 11, 5, 2, 0, 0), T), '3 天前');
});
ok('nowInfo 字段', () => {
  const i = nowInfo(T);
  assert.equal(i.local, '2026-12-08 10:40:45');
  assert.equal(i.weekday, '星期二');
  assert.equal(i.timeZone, 'Asia/Shanghai');
  assert.equal(i.utcOffset, '+08:00');
  assert.equal(i.iso, '2026-12-08T02:40:45.000Z');
  assert.equal(i.yesterday, '12-07 星期一');
});
ok('非法入参回退当前时刻不抛错', () => {
  assert.ok(nowLine('not-a-time').startsWith('【现在】'));
});

const bridge = fs.readFileSync(path.join(ROOT, 'src/bridge.js'), 'utf8');
const snap = fs.readFileSync(path.join(ROOT, 'src/context-snapshot.js'), 'utf8');
const mcp = fs.readFileSync(path.join(ROOT, 'src/mcp-snowluma-safe.js'), 'utf8');
ok('桥接六处接线还在', () => {
  assert.ok(bridge.includes("nowLine(now.getTime())"), '唤醒头');
  assert.ok(bridge.includes("snapshotStamp()"), '快照头');
  assert.ok(bridge.includes("timeText = stamp(Number(msg.time))"), '快照消息 timeText');
  assert.ok(bridge.includes("memoryTime(at, now)"), '记忆话题');
  assert.ok(bridge.includes("contextPrefix(m.time)"), '上下文块');
  assert.ok(bridge.includes("stamp(lastAiAt)"), '上次发言');
});

ok('工具侧 now 字段与 qq_now', () => {
  assert.ok(snap.includes("timeText: at ? stamp(at, now) : ''"), '快照每条 timeText');
  assert.ok(snap.includes('now: nowInfo(now)'), '快照顶层 now');
  assert.ok(mcp.includes("'qq_now'"), 'qq_now 工具');
  assert.ok(mcp.includes('now: nowInfo()'), '等待结果附 now');
});

console.log('✅ 时间表达测试通过（' + n + '/' + n + '）');
