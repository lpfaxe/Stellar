#!/usr/bin/env node
// 验证真实扩展示例 mood-digest 的完整闭环：启用、注册表、HTTP 工具调用（含空态与真数据）、卡片与停用清理。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXT_DIR = path.join(ROOT, 'plugins', 'stellar', 'extensions');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-ext-mood-'));
process.env.DSH_HOME = tmp;

const { ExtensionHost } = await import('../plugins/stellar/lib/extensions.js');

try {
  const stateDir = path.join(tmp, 'stellar');
  const registryFile = path.join(stateDir, 'extensions', 'registry.json');
  fs.mkdirSync(path.join(stateDir, 'state'), { recursive: true });

  const logs = [];
  const host = new ExtensionHost({
    extensionsDir: EXT_DIR,
    stateDir,
    registryFile,
    log: (line) => logs.push(line),
  });

  // 默认关闭校验
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT_DIR, 'mood-digest', 'manifest.json'), 'utf8'));
  assert.equal(manifest.enabled, false, '真实扩展默认必须关闭');
  assert.equal(host.isEnabled('mood-digest'), false);

  // 1. 启用并校验注册表
  const act = await host.setEnabled('mood-digest', true);
  assert.equal(act.ok, true, 'mood-digest 启用失败: ' + JSON.stringify(act));
  assert.deepEqual(act.tools, ['summary']);
  assert.deepEqual(act.cards, ['status']);
  assert.deepEqual(act.jobs, ['refresh']);

  const reg = JSON.parse(fs.readFileSync(registryFile, 'utf8'));
  assert.equal(reg.tools[0]?.name, 'stellar_ext_mood-digest_summary');
  assert.equal(reg.cards[0]?.id, 'ext_mood-digest_status');

  const callSummary = async (args = {}) => {
    const res = await fetch(`http://127.0.0.1:${reg.port}/tool`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-ext-token': reg.token },
      body: JSON.stringify({ extId: 'mood-digest', name: 'summary', args }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    return JSON.parse(body.content[0].text);
  };

  // 2. 无 mood.json 时的结构化空态
  const emptyRes = await callSummary();
  assert.equal(emptyRes.ok, true);
  assert.equal(emptyRes.available, false);
  assert.ok(typeof emptyRes.hint === 'string' && emptyRes.hint.length > 0);

  // 3. 写入 mood.json 后汇总真实均值
  const moodFile = path.join(stateDir, 'state', 'mood.json');
  fs.writeFileSync(moodFile, JSON.stringify({
    v: 0.72,
    e: 0.65,
    w: 0.68,
    label: '开心',
    dayKey: '2026-12-13',
    negCount: 1,
    updatedAt: 1765610000000,
    history: [
      { t: 1765600000000, v: 0.6, e: 0.6, w: 0.6 },
      { t: 1765600000000, v: 0.8, e: 0.7, w: 0.7 },
    ],
  }), 'utf8');

  const dataRes = await callSummary({ verbose: true });
  assert.equal(dataRes.ok, true);
  assert.equal(dataRes.available, true);
  assert.equal(dataRes.label, '开心');
  assert.equal(dataRes.samples, 2);
  assert.equal(dataRes.avg.v, 0.7);
  assert.match(dataRes.summaryText, /开心/);

  // 4. 停用后注册表彻底清空
  await host.setEnabled('mood-digest', false);
  const after = JSON.parse(fs.readFileSync(registryFile, 'utf8'));
  assert.deepEqual(after.tools, []);
  assert.deepEqual(after.cards, []);
  assert.deepEqual(after.jobs, []);
  host.toolServer?.close();
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log('✅ test-ext-mood-digest 通过');
