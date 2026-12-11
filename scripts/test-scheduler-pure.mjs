/**
 * scheduler 纯函数首批单测（P2-2）。
 * 钉住：该不该醒的顺序、错窗/已投递的判定、提示词固定前缀的必备段与顺序。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { wakeGate, slotOutcome, renderWakeShell } from '../plugins/stellar/lib/scheduler-pure.js';

const NORMAL = {
  waking: false, modeCanWake: true, biliNightEnabled: true,
  hasSessionController: true, peakBlocked: false,
};

test('wakeGate：正常时交给额度检查', () => {
  assert.deepEqual(wakeGate(NORMAL), { action: 'check-budget', reason: '' });
});

test('wakeGate：正在醒且看门狗未超时 → busy', () => {
  assert.deepEqual(wakeGate({ ...NORMAL, waking: true, wakingSince: 1000, now: 2000, watchdogExpired: false }), { action: 'busy', reason: 'waking' });
});

test('wakeGate：看门狗超时 → 复位并给出至少 1 分钟', () => {
  const r = wakeGate({ ...NORMAL, waking: true, wakingSince: 0, now: 61 * 60 * 1000, watchdogExpired: true });
  assert.equal(r.action, 'watchdog-reset');
  assert.equal(r.reason, 'watchdog');
  assert.ok(r.stuckMinutes >= 1);
  const tiny = wakeGate({ ...NORMAL, waking: true, wakingSince: 0, now: 1, watchdogExpired: true });
  assert.equal(tiny.stuckMinutes, 1);
});

test('wakeGate：模式/能力/会话/峰时按原顺序拦截', () => {
  assert.deepEqual(wakeGate({ ...NORMAL, modeCanWake: false }), { action: 'skip', reason: 'mode' });
  assert.deepEqual(wakeGate({ ...NORMAL, biliNightEnabled: false }), { action: 'skip', reason: 'capability' });
  assert.deepEqual(wakeGate({ ...NORMAL, hasSessionController: false }), { action: 'skip', reason: 'session' });
  assert.deepEqual(wakeGate({ ...NORMAL, peakBlocked: true }), { action: 'skip', reason: 'peak' });
  // 顺序：模式优先于能力，能力优先于会话
  assert.equal(wakeGate({ ...NORMAL, modeCanWake: false, biliNightEnabled: false }).reason, 'mode');
  assert.equal(wakeGate({ ...NORMAL, biliNightEnabled: false, hasSessionController: false }).reason, 'capability');
});

test('slotOutcome：无 slot / 已投递 / 非 pending / 坏时间都不动', () => {
  assert.equal(slotOutcome({}).action, 'none');
  assert.equal(slotOutcome({ slot: { status: 'pending', end: 10 }, fired: true, nowMin: 20 }).action, 'none');
  assert.equal(slotOutcome({ slot: { status: 'done', end: 10 }, fired: false, nowMin: 20 }).action, 'none');
  assert.equal(slotOutcome({ slot: { status: 'pending', end: 'x' }, fired: false, nowMin: 20 }).action, 'none');
});

test('slotOutcome：未到点就等，到点且未投递就记 missed', () => {
  assert.deepEqual(slotOutcome({ slot: { status: 'pending', end: 30 }, fired: false, nowMin: 20 }), { action: 'wait', reason: 'not-due' });
  assert.deepEqual(slotOutcome({ slot: { status: 'pending', end: 20 }, fired: false, nowMin: 20 }), { action: 'missed', reason: 'window-ended' });
});

test('renderWakeShell：必备段按 头部→身份→工具→任务→硬规则 出现', () => {
  const lines = renderWakeShell({
    atText: '23:10', window: '23:00–23:40', withinWindow: '',
    identity: ['【身份】你是 Vela'],
    tools: 'node bili.mjs',
    silence: ['【冷】三天没说话'],
  });
  const text = lines.join('\n');
  const at = (needle) => text.indexOf(needle);
  assert.ok(at('【生物钟】你醒了') === 0);
  assert.ok(at('【身份】你是 Vela') > at('【生物钟】'));
  assert.ok(at('［工具］所有命令都用这一条') > at('【身份】'));
  assert.ok(at('［省 token］') > at('［工具］'));
  assert.ok(at('按 AGENTS.md 的「看的那晚」流程走一遍') > at('［省 token］'));
  assert.ok(at('本轮硬规则') > at('按 AGENTS.md'));
  assert.equal(text.match(/本轮硬规则/g).length, 1);
});

test('renderWakeShell：静默模式只出现沉默规则，不出现评论硬规则', () => {
  const text = renderWakeShell({ silent: true, commentOff: true, silence: [] }).join('\n');
  assert.match(text, /沉默逛 B 站已开启/);
  assert.doesNotMatch(text, /至少发一条主动评论/);
  assert.doesNotMatch(text, /发评论\/回复总闸已关闭/);
});

test('renderWakeShell：评论总闸关但不静默时，出现总闸提示与“跳过评论”规则', () => {
  const text = renderWakeShell({ commentOff: true, silent: false }).join('\n');
  assert.match(text, /发评论\/回复总闸已关闭/);
  assert.match(text, /本轮照常刷视频/);
  assert.doesNotMatch(text, /本轮硬规则/);
});

test('renderWakeShell：启动测试与随机分享只在对应条件出现', () => {
  const none = renderWakeShell({ selftestPending: false, shareChance: false }).join('\n');
  assert.doesNotMatch(none, /还没跑启动测试/);
  assert.doesNotMatch(none, /🎲/);
  const both = renderWakeShell({ selftestPending: true, shareChance: true }).join('\n');
  assert.match(both, /还没跑启动测试/);
  assert.match(both, /🎲/);
});

test('接线：scheduler 真的调用了这三个纯函数，而不是只新增文件', () => {
  const here = fileURLToPath(new URL('../plugins/stellar/lib/scheduler.js', import.meta.url));
  const src = fs.readFileSync(here, 'utf8');
  assert.match(src, /from '\.\/scheduler-pure\.js'/);
  assert.match(src, /wakeGate\(/);
  assert.match(src, /slotOutcome\(/);
  assert.match(src, /renderWakeShell\(/);
});
