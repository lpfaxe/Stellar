#!/usr/bin/env node
// 测试控制台「今日开发会话花费」只读汇总：去重、排除运行时会话、计价与缺文件降级。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const costCandidates = [
  path.join(ROOT, 'stellar-manager', 'lib', 'cost.js'),
  path.resolve(ROOT, '..', 'stellar-manager', 'lib', 'cost.js'),
];
const costFile = costCandidates.find((p) => fs.existsSync(p));
assert.ok(costFile, '找不到 stellar-manager/lib/cost.js');
const { readDevSpendToday } = await import(pathToFileURL(costFile).href);

// 1. 缺文件安全降级
{
  const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dev-spend-empty-'));
  try {
    const r = await readDevSpendToday({ surfDir: emptyDir, repoDir: ROOT });
    assert.equal(r.available, false);
    assert.equal(r.calls, 0);
    assert.equal(r.cost, 0);
  } finally {
    fs.rmSync(emptyDir, { recursive: true, force: true });
  }
}

// 2. 夹具校验：去重（message 覆盖 attempt）、排除运行时 preset/标题、忽略昨日记录
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dev-spend-data-'));
  try {
    const now = Date.now();
    const dayStart = new Date(new Date(now).getFullYear(), new Date(now).getMonth(), new Date(now).getDate()).getTime();
    const tsToday = dayStart + 3600 * 1000;
    const tsYesterday = dayStart - 3600 * 1000;
    const lines = [
      // 昨日开发调用（排除）
      JSON.stringify({ v: 1, ts: tsYesterday, kind: 'model_call', sessionId: 'dev-old', agentPreset: 'dev-slim', turn: 1, step: 1, retry: 0, phase: 'message', model: 'deepseek-flash', usage: { cacheHit: 100000, cacheMiss: 1000, output: 500 } }),
      // 今日运行时调用（排除：qq-chat-v2 与 bili-whale-）
      JSON.stringify({ v: 1, ts: tsToday, kind: 'model_call', sessionId: 'qq-1', agentPreset: 'qq-chat-v2', turn: 1, step: 1, retry: 0, phase: 'message', model: 'deepseek-flash', usage: { cacheHit: 100000, cacheMiss: 1000, output: 500 } }),
      JSON.stringify({ v: 1, ts: tsToday, kind: 'model_call', sessionId: 'bili-1', agentPreset: 'bili-slim', title: 'bili-whale-1', turn: 1, step: 1, retry: 0, phase: 'message', model: 'deepseek-flash', usage: { cacheHit: 100000, cacheMiss: 1000, output: 500 } }),
      // 今日开发调用同一步 attempt + message（去重只计 message）
      JSON.stringify({ v: 1, ts: tsToday, kind: 'model_call', sessionId: 'dev-1', agentPreset: 'dev-slim', turn: 1, step: 1, retry: 0, phase: 'attempt', model: 'deepseek-flash', usage: { cacheHit: 500000, cacheMiss: 5000, output: 100 } }),
      JSON.stringify({ v: 1, ts: tsToday + 10, kind: 'model_call', sessionId: 'dev-1', agentPreset: 'dev-slim', turn: 1, step: 1, retry: 0, phase: 'message', model: 'deepseek-flash', usage: { cacheHit: 1000000, cacheMiss: 0, output: 0 } }),
      // 非 model_call 行（忽略）
      JSON.stringify({ v: 1, ts: tsToday, kind: 'tool_call', sessionId: 'dev-1', tool: 'read' }),
      'not-json-line',
    ];
    fs.writeFileSync(path.join(dir, 'context-telemetry-plugin.jsonl'), lines.join('\n') + '\n', 'utf8');

    const r = await readDevSpendToday({ surfDir: dir, dayStart, repoDir: ROOT });
    assert.equal(r.available, true);
    assert.equal(r.priced, true);
    assert.equal(r.calls, 1, 'attempt+message 必须去重为 1');
    assert.equal(r.sessions, 1);
    assert.equal(r.tokens, 1000000);
    assert.ok(r.cost > 0, '必须折算出正金额');
    assert.equal(r.hitRate, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

console.log('✅ test-panel-dev-spend 通过');
