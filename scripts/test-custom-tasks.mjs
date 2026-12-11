/**
 * 自定义任务回归：时间匹配、到点判定、一次性收尾、暂停/改计划、失败分支。
 * 跑法：node scripts/test-custom-tasks.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-custom-tasks-'));
process.env.DSH_HOME = root;

const mod = await import('../src/custom-tasks.js');

test.after(() => {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
});

function at(day, hhmm) {
  const [y, mo, d] = day.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  return new Date(y, mo - 1, d, h, mi, 0, 0).getTime();
}
const DAY = '2026-12-10';

test('每天 20:00：到点才触发，触发后当天不再触发，隔天恢复', () => {
  const t = mod.upsertCustomTask({ text: '读 30 分钟论文', kind: 'daily', time: '20:00' });
  assert.equal(t.schedule.kind, 'daily');
  assert.equal(t.scheduleText, '每天 20:00');
  assert.equal(mod.dueCustomTasks(at(DAY, '19:59')).length, 0);
  const due = mod.dueCustomTasks(at(DAY, '20:00'));
  assert.equal(due.length, 1);
  assert.equal(due[0].id, t.id);
  mod.markCustomTaskFired(t.id, at(DAY, '20:00'));
  assert.equal(mod.dueCustomTasks(at(DAY, '20:01')).length, 0);
  assert.equal(mod.dueCustomTasks(at('2026-12-11', '20:00')).length, 1);
});

test('错过 3 小时内补叫，超过就不补', () => {
  mod.upsertCustomTask({ text: '补叫窗口', kind: 'daily', time: '09:00' });
  const day = '2026-12-12';
  assert.equal(mod.dueCustomTasks(at(day, '09:30')).length, 1);
  assert.equal(mod.dueCustomTasks(at(day, '11:59')).length, 1);
  assert.equal(mod.dueCustomTasks(at(day, '12:01')).length, 0);
});

test('每周几：只在选中的星期触发', () => {
  // 2026-12-10 是周四（4）
  const t = mod.upsertCustomTask({ text: '周四复盘', kind: 'weekly', time: '21:00', days: [4] });
  assert.equal(t.scheduleText, '每周四 21:00');
  assert.equal(mod.matchesDay(t, at('2026-12-10', '08:00')), true);
  assert.equal(mod.matchesDay(t, at('2026-12-11', '08:00')), false);
  assert.equal(mod.dueCustomTasks(at('2026-12-10', '21:00')).some((x) => x.id === t.id), true);
  assert.equal(mod.dueCustomTasks(at('2026-12-11', '21:00')).some((x) => x.id === t.id), false);
});

test('一次性：触发后自动收尾，之后不再触发', () => {
  const t = mod.upsertCustomTask({ text: '交一次周报', kind: 'once', date: '2099-01-02', time: '10:00' });
  assert.equal(t.schedule.kind, 'once');
  assert.equal(mod.dueCustomTasks(at('2099-01-02', '09:59')).some((x) => x.id === t.id), false);
  assert.equal(mod.dueCustomTasks(at('2099-01-02', '10:00')).some((x) => x.id === t.id), true);
  const fired = mod.markCustomTaskFired(t.id, at('2099-01-02', '10:00'));
  assert.ok(fired.doneAt > 0);
  assert.equal(mod.dueCustomTasks(at('2099-01-02', '10:00')).some((x) => x.id === t.id), false);
  assert.equal(mod.dueCustomTasks(at('2099-01-03', '10:00')).some((x) => x.id === t.id), false);
});

test('暂停后不触发；再启用恢复', () => {
  const t = mod.upsertCustomTask({ text: '暂停测试', kind: 'daily', time: '18:00' });
  mod.setCustomTaskEnabled(t.id, false);
  assert.equal(mod.dueCustomTasks(at('2026-12-13', '18:00')).some((x) => x.id === t.id), false);
  mod.setCustomTaskEnabled(t.id, true);
  assert.equal(mod.dueCustomTasks(at('2026-12-13', '18:00')).some((x) => x.id === t.id), true);
});

test('改时间会清掉当天已触发标记；改文字不会', () => {
  const t = mod.upsertCustomTask({ text: '澄清', kind: 'daily', time: '07:00' });
  mod.markCustomTaskFired(t.id, at('2026-12-14', '07:00'));
  assert.equal(mod.dueCustomTasks(at('2026-12-14', '07:01')).some((x) => x.id === t.id), false);
  const renamed = mod.upsertCustomTask({ id: t.id, text: '澄清（改文字）' });
  assert.equal(renamed.lastFiredDay, '2026-12-14');
  const moved = mod.upsertCustomTask({ id: t.id, time: '07:30' });
  assert.equal(moved.lastFiredDay, '');
  assert.equal(mod.dueCustomTasks(at('2026-12-14', '07:30')).some((x) => x.id === t.id), true);
});

test('生效区间：区间外不做', () => {
  const t = mod.upsertCustomTask({ text: '区间', kind: 'daily', time: '12:00', from: '2099-03-01', until: '2099-03-05' });
  assert.equal(mod.matchesDay(t, at('2099-02-28', '12:00')), false);
  assert.equal(mod.matchesDay(t, at('2099-03-03', '12:00')), true);
  assert.equal(mod.matchesDay(t, at('2099-03-06', '12:00')), false);
});

test('失败分支：文案/时间/每周/一次性/区间/未知 id 都给可行动的错误', () => {
  assert.throws(() => mod.upsertCustomTask({ text: '  ' }), /要写清楚让她做什么/);
  assert.throws(() => mod.upsertCustomTask({ text: 'x', kind: 'daily', time: '25:00' }), /HH:MM/);
  assert.throws(() => mod.upsertCustomTask({ text: 'x', kind: 'weekly', days: [] }), /至少要选一天/);
  assert.throws(() => mod.upsertCustomTask({ text: 'x', kind: 'once', date: '2020-01-01' }), /已经过去了/);
  assert.throws(() => mod.upsertCustomTask({ text: 'x', kind: 'daily', from: '2099-05-02', until: '2099-05-01' }), /不能早于/);
  assert.throws(() => mod.upsertCustomTask({ id: 'nope', text: 'x' }), /没找到这条任务/);
  assert.throws(() => mod.removeCustomTask('nope'), /没找到这条任务/);
  assert.throws(() => mod.markCustomTaskFired('nope'), /没找到这条任务/);
});

test('列表排序：启用的在前，按下一次时间；已完成沉底', () => {
  const list = mod.listCustomTasks();
  assert.ok(list.length > 0);
  const firstPaused = list.findIndex((x) => !x.enabled);
  if (firstPaused >= 0) {
    assert.equal(list.slice(firstPaused).every((x) => !x.enabled), true);
  }
  for (const it of list) {
    assert.ok(it.scheduleText && it.scheduleText.length > 0);
  }
});

test('能力表登记了 customTasks（控制台开关与运行期判断必须同名）', async () => {
  const caps = await import('../src/capabilities.js');
  const hit = caps.CAPABILITY_DEFS.find((c) => c.id === 'customTasks');
  assert.ok(hit);
  assert.equal(hit.path, 'capabilities.customTasks');
});
