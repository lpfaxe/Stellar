import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  withPromptTimeout, watchdogExpired, DEFAULT_PROMPT_TIMEOUT_MS, DEFAULT_WATCHDOG_MS,
} from '../src/wake-guard.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const SCHED = path.join(here, '..', 'plugins', 'stellar', 'lib', 'scheduler.js');

test('叫醒超时：正常返回不触发 abort', async () => {
  const ctl = new AbortController();
  const v = await withPromptTimeout(async () => 42, { timeoutMs: 200, controller: ctl });
  assert.equal(v, 42);
  assert.equal(ctl.signal.aborted, false);
});

test('叫醒超时：永不返回 → PROMPT_TIMEOUT，并且真的 abort', async () => {
  const ctl = new AbortController();
  const t0 = Date.now();
  await assert.rejects(
    withPromptTimeout(() => new Promise(() => {}), { timeoutMs: 40, controller: ctl, label: '生物钟叫醒' }),
    (e) => e && e.code === 'PROMPT_TIMEOUT' && /生物钟叫醒超时/.test(e.message),
  );
  assert.ok(Date.now() - t0 < 2000, '要在超时附近返回，不能等真的挂住');
  assert.equal(ctl.signal.aborted, true, '超时必须 abort 底层 prompt');
});

test('叫醒超时：外部 signal 先 abort → 立刻结束，不误报超时', async () => {
  const outer = new AbortController();
  const p = withPromptTimeout((signal) => new Promise((_, reject) => {
    const bail = () => reject(Object.assign(new Error('aborted'), { code: 'ABORT_ERR' }));
    if (signal.aborted) return bail();
    signal.addEventListener('abort', bail, { once: true });
  }), { timeoutMs: 60000, signal: outer.signal });
  await new Promise((r) => setTimeout(r, 10));   // 让 factory 先拿到 signal
  outer.abort();
  await assert.rejects(p, (e) => e.code === 'ABORT_ERR');
});

test('看门狗：只有真的超过阈值才算卡死', () => {
  assert.equal(watchdogExpired(0, Date.now()), false, '没开始叫醒不算');
  assert.equal(watchdogExpired(undefined, Date.now()), false);
  const now = Date.now();
  assert.equal(watchdogExpired(now - 60_000, now), false, '一分钟不算');
  assert.equal(watchdogExpired(now - DEFAULT_WATCHDOG_MS - 1, now), true);
  assert.equal(watchdogExpired(now - 5000, now, 1000), true, '自定义阈值要生效');
});

test('默认值：10 分钟超时 / 15 分钟看门狗', () => {
  assert.equal(DEFAULT_PROMPT_TIMEOUT_MS, 600_000);
  assert.equal(DEFAULT_WATCHDOG_MS, 900_000);
});

test('scheduler 接线：超时 + 看门狗 + 健康文件 + 旧 finally 不会清掉新 guard', () => {
  const src = fs.readFileSync(SCHED, 'utf8');
  assert.match(src, /from '..\/..\/..\/src\/wake-guard\.js'/);
  assert.match(src, /return withPromptTimeout\(\(ctlSignal\) => ctx\.sessionController\.prompt\(args, ctlSignal\)/);
  assert.match(src, /night\?\.promptTimeoutSec/);
  assert.match(src, /night\?\.wakeWatchdogSec/);
  assert.match(src, /watchdogExpired\(wakingSince, nowMs, WAKE_WATCHDOG_MS\)/);
  assert.match(src, /if \(gate\.action === 'watchdog-reset'\)/, '看门狗复位必须走纯函数结果');
  assert.match(src, /scheduler-health\.json/);
  assert.match(src, /writeSchedulerHealth\(\{ code: 'wake-watchdog'/);
  assert.equal((src.match(/if \(wakeSeq === mySeq\) \{ waking = false; wakingSince = 0 \}/g) || []).length, 2, '两处叫醒都要按序号复位');
  assert.equal((src.match(/if \(waking\) return/g) || []).length, 0, '不能再有裸 return 的旧写法');
  assert.equal((src.match(/ctx\.sessionController\.prompt\(args, signal\)/g) || []).length, 0, '不能在 promptBili 里再直接把永不 abort 的 signal 交下去');
  assert.equal((src.match(/withPromptTimeout\(/g) || []).length, 1, 'promptBili 只包一层');
});
