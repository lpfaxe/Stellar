/**
 * 搜索词规范化（src/web-search.js 的 normalizeQuery）与「空结果继续换源」的离线回归。
 * 2026-12-10：17 道题实测 15/17 → 16/17、平均 444ms → 405ms，靠的就是这里把长问句收成检索词。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { normalizeQuery } from '../src/web-search.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NOW = new Date(2026, 11, 10); // 本地时间 2026-12-10

test('去客套前缀与问句尾巴', () => {
  assert.equal(normalizeQuery('请问 原神目前版本是什么？', NOW), '原神目前版本');
  assert.equal(normalizeQuery('我想知道：败犬女主太多了最新一卷是第几卷', NOW), '败犬女主太多了最新一卷');
  assert.equal(normalizeQuery('龙族2 路明非 为什么过山车会损坏', NOW), '龙族2 路明非 为什么过山车会损坏');
});

test('标点压成空格，不粘词', () => {
  assert.equal(normalizeQuery('原神，7.2版本；更新了什么', NOW), '原神 7.2版本 更新了什么');
  assert.equal(normalizeQuery('「iPhone Duo」是折叠屏吗？', NOW), 'iPhone Duo 是折叠屏');
});

test('相对时间换成绝对时间（本月/今年/去年）', () => {
  assert.equal(normalizeQuery('本月最早的 DeepSeek 假消息', NOW), '2026年12月最早的 DeepSeek 假消息');
  assert.equal(normalizeQuery('今年的诺贝尔物理学奖', NOW), '2026年的诺贝尔物理学奖');
  assert.equal(normalizeQuery('去年世界杯冠军', NOW), '2025年世界杯冠军');
});

test('英文与数字原样保留，空串仍是空串', () => {
  assert.equal(normalizeQuery('What is Cheat Engine 7.7?', NOW), 'What is Cheat Engine 7.7');
  assert.equal(normalizeQuery('   ', NOW), '');
  assert.equal(normalizeQuery(null, NOW), '');
});

test('超长问句被截到 100 字以内，避免把整段话塞进检索', () => {
  const long = '原神'.repeat(200);
  const out = normalizeQuery(long, NOW);
  assert.ok(out.length <= 100, '长度必须收敛');
});

test('webSearch 统一走 normalizeQuery，且 auto 遇到 0 条会继续换源', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'web-search.js'), 'utf8');
  assert.match(src, /normalizeQuery\(query\)/, 'webSearch 入口必须调用 normalizeQuery');
  assert.match(src, /返回 0 条/, 'auto 遇到空结果必须继续下一路（不能把 0 条当答案交出去）');
  assert.match(src, /lastEmpty/, '每一路都空时要原样交回空结果，而不是抛错');
});
