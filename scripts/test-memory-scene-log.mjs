/**
 * 情景台账队列（2026-11-29）：唤醒路径只入队，不 await 开库；刷盘成功才清队列。
 * 这个队列坏掉的症状很隐蔽：检索一直有，遗忘维护却以为没人用，把常用情景降级。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-scene-log-'));
process.env.DSH_HOME = root;
const charDir = path.join(root, 'stellar', 'characters', 'deepseek');
fs.mkdirSync(path.join(charDir, 'memory'), { recursive: true });
fs.writeFileSync(path.join(root, 'stellar', 'characters', 'current.json'), JSON.stringify({ id: 'deepseek' }), 'utf8');

const dbmod = await import('../src/memory-db.js');
const log = await import('../src/memory-scene-log.js');
const db = dbmod.openDb({});

test.after(() => {
  try { dbmod.closeDb({}); } catch {}
  try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
});

test('入队不写库；flush 后按 rank 落台账', async () => {
  log.resetSceneLog();
  const before = Number(db.prepare('SELECT COUNT(*) AS n FROM memory_retrieval_log').get().n);
  log.logSceneRecall({ ownerId: '3025145051', conversationKey: 'private:3025145051', hits: [{ id: 'sc_a', score: 0.8 }, { id: 'sc_b', score: 0.5 }] });
  assert.equal(Number(db.prepare('SELECT COUNT(*) AS n FROM memory_retrieval_log').get().n), before, '入队阶段不能碰库');
  const res = await log.flushSceneLog({ db });
  assert.equal(res.logged, 2);
  const rows = db.prepare('SELECT scene_id, rank, score, source, conversation_key FROM memory_retrieval_log ORDER BY rank').all();
  assert.deepEqual(rows.map((x) => x.scene_id), ['sc_a', 'sc_b']);
  assert.deepEqual(rows.map((x) => Number(x.rank)), [1, 2]);
  assert.equal(rows[0].source, 'wake');
  assert.equal(rows[0].conversation_key, 'private:3025145051');
  const again = await log.flushSceneLog({ db });
  assert.equal(again.logged, 0, '刷完就清空');
});

test('空命中不入队；队列上限不无限长', async () => {
  log.resetSceneLog();
  assert.equal(log.logSceneRecall({ hits: [] }).queued, 0);
  for (let i = 0; i < 260; i += 1) log.logSceneRecall({ hits: [{ id: 'sc_' + i, score: 0.4 }] });
  const res = await log.flushSceneLog({ db });
  assert.equal(res.logged, 200, '最多保留 200 条，不能无限膨胀');
  log.resetSceneLog();
});
