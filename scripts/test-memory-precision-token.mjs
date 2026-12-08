import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

// 隔离测试根目录：必须在动态 import memory-db / memory-read 之前设好 DSH_HOME，绝不触碰线上 ~/.dsh/stellar
const ISOLATED_DSH = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-mem-opt-'));
process.env.DSH_HOME = ISOLATED_DSH;
process.env.STELLAR_MEMORY_DB_NAME = 'memory-test-opt.db';

const dbMod = await import('../src/memory-db.js');
const workerMod = await import('../src/memory-worker.js');
const readMod = await import('../src/memory-read.js');

const {
  openDb,
  closeDb,
  upsertFact,
  searchFacts,
  insertTopic,
  readTopic,
  search,
  expandSearchTokens,
  tokenizeSearchQuery,
  isPureGreetingQuery,
  extractHitSnippet,
  ensureSubjectForOwner,
} = dbMod;
const { runDream } = workerMod;
const { resetMemoryReadCache, warmFacts, factBlockForQuery, quickRecallBlock, expandFollowupQuery } = readMod;

test.after(() => {
  try { resetMemoryReadCache(); } catch {}
  try { closeDb(); } catch {}
  fs.rmSync(ISOLATED_DSH, { recursive: true, force: true });
});

test('synonym expansion + literal outranks synonym + searchFacts rerank + dream keywords', async () => {
  const db = openDb();
  const owner = '2000000101';
  upsertFact({ ownerId: owner, kind: 'allergy', label: '过敏:甲壳类', text: '对甲壳类海鲜过敏', privacy: 'private', weight: 5, db });
  upsertFact({ ownerId: owner, kind: 'like', label: '喜欢:大闸蟹', text: '喜欢拍大闸蟹照片', privacy: 'normal', weight: 2, db });
  upsertFact({ ownerId: owner, kind: 'contact', label: '口令', text: '秘密口令7391', privacy: 'secret', weight: 5, db });

  const exp = expandSearchTokens(tokenizeSearchQuery('今晚吃大闸蟹吗'));
  assert.ok(exp.coreTokens.includes('大闸蟹'));
  assert.ok(exp.expandedTokens.includes('海鲜') || exp.expandedTokens.includes('甲壳类'));

  const fHits = searchFacts({ q: '今晚吃大闸蟹吗', ownerId: owner, scope: 'current', limit: 5, db });
  assert.equal(fHits[0].label, '喜欢:大闸蟹');
  assert.ok(fHits.some((f) => f.label === '过敏:甲壳类'));

  const t0 = Date.now() - 7200_000;
  const tp = insertTopic({
    topic: { ownerId: owner, conversationKey: `private:${owner}`, title: '老街买栗子', summary: '买炒栗子', importance: 60, tier: 'daily' },
    rows: [
      { id: 101, role: 'user', speaker_id: owner, speaker_name: '主人', text: '南门买了一包糖炒板栗', at: t0 },
      { id: 102, role: 'self', speaker_id: '0', speaker_name: '她', text: '好香', at: t0 + 1000 },
    ],
    db,
  });
  const sub = ensureSubjectForOwner(owner, { db });
  assert.ok(sub?.id);

  const dr = await runDream({
    db,
    force: true,
    ask: async ({ user }) => {
      if (user.includes('情景')) return JSON.stringify({ scenes: [], edges: [], reason: 'ok' });
      return JSON.stringify({
        topics: [{ id: tp.id, title: '南门买糖炒板栗', summary: '买了糖炒板栗', keywords: ['坚果零食', '秋冬甜点'] }],
        pages: [{ topic: tp.id, title: '甜食记忆', body: '喜欢板栗', links: [], keywords: ['秋季美食'] }],
        fragments: [],
        reason: 'ok',
      });
    },
  });
  assert.equal(dr.ok, true);

  const aliasTopic = search({ q: '坚果零食', ownerId: owner, scope: 'owner', audience: 'owner', db });
  assert.ok(aliasTopic.some((r) => r.ref_type === 'topic' && r.ref_id === tp.id));
  const aliasPage = search({ q: '秋季美食', ownerId: owner, scope: 'owner', audience: 'owner', db });
  assert.ok(aliasPage.some((r) => r.ref_type === 'page'));

  // 非主人/群聊禁止经 search_doc 泄漏 secret 事实或 private 页
  const blocked = search({ q: '秘密口令', ownerId: owner, scope: 'current', audience: 'other', db });
  assert.equal(blocked.some((r) => r.body.includes('7391')), false);

  // readTopic 关键词窗口切片
  const longRows = [];
  for (let i = 0; i < 24; i += 1) {
    longRows.push({
      id: 200 + i,
      role: i % 2 === 0 ? 'user' : 'self',
      speaker_id: i % 2 === 0 ? owner : '0',
      speaker_name: i % 2 === 0 ? '主人' : '她',
      text: i === 19 ? '记得周日去西湖博物馆看文物展' : `第${i}条日常对话占位文字用于验证窗口切片准确率`,
      at: t0 + i * 1000,
    });
  }
  const longTp = insertTopic({
    topic: { ownerId: owner, conversationKey: `private:${owner}`, title: '周末行程安排', summary: '周日看展', tier: 'daily' },
    rows: longRows,
    db,
  });
  const focused = readTopic(longTp.id, { maxChars: 500, query: '西湖博物馆', db });
  assert.equal(focused.focused, true);
  assert.ok(focused.rows.some((r) => r.text.includes('西湖博物馆')));
  assert.ok(focused.rows.length < 24);

  assert.equal(isPureGreetingQuery('早安呀'), true);
  assert.equal(extractHitSnippet('南门买板栗 【检索词】坚果零食', ['南门'], 20).includes('【检索词】'), false);
});

test('memory-read dynamic factBlockForQuery, quickRecallBlock, and expandFollowupQuery', async () => {
  const db = openDb();
  const owner = '2000000202';
  upsertFact({ ownerId: owner, kind: 'allergy', label: '过敏:甲壳类', text: '对甲壳类海鲜过敏', privacy: 'private', weight: 5, db });
  for (let i = 0; i < 8; i += 1) {
    upsertFact({ ownerId: owner, kind: 'note', label: `长笔记${i}`, text: `占位重要偏好记录第${i}条用来把默认展示列表撑满测试动态置顶`, privacy: 'normal', weight: 5, db });
  }
  upsertFact({ ownerId: owner, kind: 'like', label: '喜欢:乌龙茶', text: '特别喜欢凤凰单丛乌龙茶', privacy: 'normal', weight: 1, db });
  const t0 = Date.now() - 10_000;
  insertTopic({
    topic: { ownerId: owner, conversationKey: `private:${owner}`, title: '阳澄湖大闸蟹推荐', summary: '聊了苏州老字号大闸蟹店', importance: 75, tier: 'daily' },
    rows: [
      { id: 301, role: 'user', speaker_id: owner, speaker_name: '主人', text: '苏州观前街那家阳澄湖大闸蟹店好正宗', at: t0 },
      { id: 302, role: 'self', speaker_id: '0', speaker_name: '她', text: '记好啦', at: t0 + 1000 },
    ],
    db,
  });

  await warmFacts(owner, { audience: 'owner', maxChars: 160 });
  const dynFact = factBlockForQuery(owner, 'owner', '单丛乌龙茶', { maxChars: 160 });
  assert.ok(dynFact.includes('乌龙茶'), '低权重但强相关的事实应被动态置顶到小字数窗口前排');

  const qExpanded = expandFollowupQuery('那个后来怎么样', ['我在找观前街阳澄湖大闸蟹']);
  assert.ok(qExpanded.includes('大闸蟹'));

  const qrOwner = quickRecallBlock(owner, qExpanded, { scope: 'owner', audience: 'owner', ownerQQ: owner, limit: 2, maxChars: 180 });
  assert.ok(qrOwner.includes('［相关记忆索引］'));
  assert.ok(qrOwner.includes('大闸蟹'));

  const qrGreet = quickRecallBlock(owner, '晚安', { scope: 'owner', audience: 'owner', ownerQQ: owner });
  assert.equal(qrGreet, '');
});
