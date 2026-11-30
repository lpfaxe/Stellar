/**
 * 诊断三件套（P1，2026-11-30）：唤醒上下文 / 记事本只读 / 工具健康。
 *
 * 钉住：
 *  1. 上下文预算只读 kind=wake，层按平均字符排序，最近一次取最后一条；
 *  2. 记事本只列 id + 读正文，未知 id 拒绝，正文不能读到 notes 目录外；
 *  3. 工具健康把「白名单/等待/重复」这类守卫单独计数，别混成真实故障。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-panel-diag-'));
const surf = path.join(tmp, 'stellar');
const repo = path.join(tmp, 'repo');
const state = path.join(repo, 'state');
const notes = path.join(surf, 'notepad', 'notes');
fs.mkdirSync(state, { recursive: true });
fs.mkdirSync(notes, { recursive: true });
process.env.DSH_HOME = tmp;
process.env.USERPROFILE = tmp;
process.env.STELLAR_DATA_DIR = surf;
process.env.STELLAR_ROOT = repo;

const now = Date.now();
const wake = (ts, prompt, layers) => JSON.stringify({ v: 1, ts, source: 'bridge', kind: 'wake', wakeId: 'w_' + ts, key: 'private:1', reason: 'private', promptChars: prompt, layers });
fs.writeFileSync(path.join(state, 'context-telemetry-bridge.jsonl'), [
  wake(now - 5000, 3000, { base: 2000, role: 500, catalog: 300, snapshot: 200, prompt: 3000 }),
  wake(now - 3000, 4000, { base: 2400, role: 700, catalog: 500, snapshot: 400, prompt: 4000 }),
  JSON.stringify({ kind: 'turn_end', ts: now, durationMs: 1 }),
].join('\n') + '\n', 'utf8');

fs.writeFileSync(path.join(surf, 'notepad', 'index.json'), JSON.stringify({
  version: 1,
  notes: [{ id: 'n1', title: '模板', tags: ['迁移'], file: 'n1.md', chars: 4, createdAt: now, updatedAt: now }],
}), 'utf8');
fs.writeFileSync(path.join(notes, 'n1.md'), '模板正文', 'utf8');

const call = (ok, tool, error) => JSON.stringify({ type: 'result', time: new Date(now - 1000).toISOString(), key: 'private:1', tool, ok, error: error || null });
fs.writeFileSync(path.join(state, 'tool-calls.jsonl'), [
  call(true, 'good_tool'),
  call(false, 'guard_tool', 'Error: 不在 QQ 桥接白名单内，已拒绝'),
  call(false, 'real_tool', 'Error: ECONNRESET socket hang up'),
  JSON.stringify({ type: 'call', time: new Date(now).toISOString(), key: 'private:1', tool: 'real_tool', args: '{}' }),
].join('\n') + '\n', 'utf8');

const budget = await import(pathToFileURL(path.join(ROOT, '..', 'stellar-manager', 'lib', 'context-budget.js')).href);
const notepad = await import(pathToFileURL(path.join(ROOT, '..', 'stellar-manager', 'lib', 'notepad.js')).href);
const health = await import(pathToFileURL(path.join(ROOT, '..', 'stellar-manager', 'lib', 'tool-health.js')).href);

let bad = 0;
function ok(cond, name, extra = '') {
  if (cond) console.log('  OK   ' + name + (extra ? ' — ' + extra : ''));
  else { bad++; console.log('  FAIL ' + name + (extra ? ' — ' + extra : '')); }
}

const b = budget.buildContextBudget({ limit: 10 });
ok(b.ok === true && b.count === 2, '只统计 wake 行', JSON.stringify({ count: b.count }));
ok(b.latest && b.latest.promptChars === 4000 && b.latest.layers.catalog === 500, '最近一次与分层字段', JSON.stringify(b.latest));
ok(b.averageChars === 3500 && b.last10Chars === 3500, '平均字符数', String(b.averageChars));
ok(b.layers[0].key === 'base' && b.layers[0].chars === 2200, '层按平均字符排序', JSON.stringify(b.layers.slice(0, 3)));

const list = notepad.listNotes();
ok(list.ok === true && list.count === 1 && list.items[0].title === '模板', '记事本列表', JSON.stringify(list.items));
const one = notepad.readNote('n1');
ok(one.ok === true && one.note.body === '模板正文' && one.note.tags[0] === '迁移', '记事本正文', JSON.stringify(one.note));
ok(notepad.readNote('nope').ok === false, '未知 id 拒绝');
ok(notepad.readNote('../index').ok === false, '路径不合法拒绝');

const h = health.buildToolHealth({ days: 7 });
ok(h.ok === true && h.total === 3, '工具健康只数 result', String(h.total));
ok(h.failed === 2 && h.expectedFailed === 1 && h.realFailed === 1, '守卫与真实失败分开', JSON.stringify({ failed: h.failed, expected: h.expectedFailed, real: h.realFailed }));
ok(h.realOkRate === 66.7, '真实成功率', String(h.realOkRate));
const guard = h.tools.find((t) => t.tool === 'guard_tool');
ok(guard && guard.failed === 1 && guard.expected === 1, '守卫工具带 expected', JSON.stringify(guard));
const real = h.tools.find((t) => t.tool === 'real_tool');
ok(real && real.failed === 1 && (real.expected || 0) === 0, '真实失败不标守卫', JSON.stringify(real));

fs.rmSync(tmp, { recursive: true, force: true });
console.log(bad ? '\n' + bad + ' FAILED' : '\n0 FAILED');
process.exitCode = bad ? 1 : 0;
