/**
 * P3（2026-11-29）：高亮原话 / 逐句 credit / 人工改名搬引用 / 墓碑 90 天真删。
 * 这些点都不该依赖模型：原话是 SQL 挑的，credit 是本地字符串命中，墓碑是时间判定。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-memory-p3-'));
process.env.DSH_HOME = root;
const dbmod = await import('../src/memory-db.js');
const worker = await import('../src/memory-worker.js');
const slog = await import('../src/memory-scene-log.js');
const {
  openDb, closeDb, dayKey, insertTopic, ensureSubjectForOwner, upsertScene, getScene,
  updateSceneManual, refreshSceneQuotes, setSceneForgetLevel, logSceneRetrieval, creditSceneRetrieval,
  collectSceneTombstones, listSceneQuotes,
} = dbmod;
const charDir = path.join(root, 'stellar', 'characters', 'deepseek');
fs.mkdirSync(path.join(charDir, 'memory'), { recursive: true });
fs.writeFileSync(path.join(root, 'stellar', 'characters', 'current.json'), JSON.stringify({ id: 'deepseek' }), 'utf8');
const db = openDb({});
const NOW = Date.now();
const DAY = dayKey(NOW);
const OWNER = '3025145051';
const KEY = 'private:' + OWNER;
const sub = ensureSubjectForOwner(OWNER, { db });

function topicWith(title, lines) {
  const rows = lines.map((line, i) => ({
    id: i + 1, conversation_key: KEY, owner_id: OWNER, speaker_id: line.role === 'self' ? '2601728971' : OWNER,
    speaker_name: line.role === 'self' ? '她' : '主人', role: line.role, kind: 'text', text: line.text,
    at: NOW - (lines.length - i) * 60000, day_key: DAY,
  }));
  return insertTopic({ db, rows, topic: { ownerId: OWNER, conversationKey: KEY, dayKey: DAY, title, summary: title, importance: 20 } });
}

const longUser = '我无机化学期中真的有点慌，分子轨道图看不懂，你先给我整学期骨架，再挑最该补的一块讲。';
const tChem = topicWith('无机化学期中复习', [
  { role: 'user', text: longUser },
  { role: 'self', text: '先别急着刷题，我把八块按考试比重排一下，分子轨道单独留到最后。' },
  { role: 'user', text: '行，那就先骨架。以后复习都按这个顺序来吧。' },
]);
const sc = upsertScene({
  regionId: 'region_01', subjectId: sub.id, title: '无机化学期中复习', kind: 'episode',
  cues: ['无机化学', '期中', '分子轨道'], summary: '他担心中期，先要整学期骨架。',
  pattern: '先给骨架，再补最慌的一块。', responseHint: '别一次灌完整章。',
  sources: [tChem.id], updatedBy: 'manual', db,
});

test.after(() => {
  slog.resetSceneLog();
  try { closeDb({}); } catch {}
  try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
});

test('做梦后能挑出带线索、像人话的原话快照', () => {
  const r = refreshSceneQuotes({ sceneId: sc.id, max: 3, db });
  assert.equal(r.ok, true);
  assert.ok(r.quotes.length >= 1 && r.quotes.length <= 3);
  assert.ok(r.quotes.some((q) => q.text.includes('无机化学')));
  const q = listSceneQuotes(sc.id, { db, limit: 5 });
  assert.equal(q.length, r.quotes.length);
  assert.ok(q.every((x) => x.text.length >= 8));
  assert.ok(getScene(sc.id, { db }).quotes.length >= 1);
});

test('回复提到标题/线索才算用上，credit 只抬命中那条', () => {
  slog.resetSceneLog();
  const hits = [{ id: sc.id, title: sc.title, cues: ['无机化学', '期中', '分子轨道'], score: 1.2 }];
  slog.logSceneRecall({ conversationKey: KEY, ownerId: OWNER, hits });
  const yes = slog.matchRecallForReply({ conversationKey: KEY, text: '无机化学先按骨架来，分子轨道放最后。' });
  assert.equal(yes.items[0].used, true);
  assert.ok(yes.items[0].credit > 0);
  const no = slog.matchRecallForReply({ conversationKey: KEY, text: '今晚吃点什么好呢。' });
  assert.equal(no.items[0].used, false);
  assert.equal(no.items[0].credit, 0);
});

test('队列先落台账再结算 credit，没命中记 used=0 不加权', async () => {
  slog.resetSceneLog();
  logSceneRetrieval({ scenes: [{ id: sc.id, rank: 1, score: 1 }], conversationKey: KEY, ownerId: OWNER, source: 'wake', db });
  const before = Number(db.prepare('SELECT activation FROM memory_scene WHERE id = ?').get(sc.id).activation) || 0;
  creditSceneRetrieval({ conversationKey: KEY, items: [{ id: sc.id, used: true, credit: 0.05 }], db });
  const after = Number(db.prepare('SELECT activation FROM memory_scene WHERE id = ?').get(sc.id).activation) || 0;
  assert.ok(after > before);
  const row = db.prepare('SELECT used, credit FROM memory_retrieval_log WHERE scene_id = ? ORDER BY at DESC, id DESC LIMIT 1').get(sc.id);
  assert.equal(row.used, 1);
  assert.equal(Number(row.credit), 0.05);

  // 同一轮召回里先命中、后寒暄：后面的未命中不能把已经记下的 used/credit 抹掉。
  const kept = Number(db.prepare('SELECT activation FROM memory_scene WHERE id = ?').get(sc.id).activation) || 0;
  creditSceneRetrieval({ conversationKey: KEY, items: [{ id: sc.id, used: false, credit: 0 }], db });
  const rowKept = db.prepare('SELECT used, credit FROM memory_retrieval_log WHERE scene_id = ? ORDER BY at DESC, id DESC LIMIT 1').get(sc.id);
  assert.equal(rowKept.used, 1);
  assert.equal(Number(rowKept.credit), 0.05);
  assert.equal(Number(db.prepare('SELECT activation FROM memory_scene WHERE id = ?').get(sc.id).activation), kept);

  logSceneRetrieval({ scenes: [{ id: sc.id, rank: 1, score: 1 }], conversationKey: KEY, ownerId: OWNER, source: 'wake', db });
  const mid = Number(db.prepare('SELECT activation FROM memory_scene WHERE id = ?').get(sc.id).activation) || 0;
  creditSceneRetrieval({ conversationKey: KEY, items: [{ id: sc.id, used: false, credit: 0.05 }], db });
  const row2 = db.prepare('SELECT used, credit FROM memory_retrieval_log WHERE scene_id = ? ORDER BY at DESC, id DESC LIMIT 1').get(sc.id);
  assert.equal(row2.used, 0);
  assert.equal(Number(row2.credit), 0);
  const end = Number(db.prepare('SELECT activation FROM memory_scene WHERE id = ?').get(sc.id).activation) || 0;
  assert.ok(Math.abs(end - mid) < 1e-9);
});

test('人工改标题会重建 id，并把关联/原话一起搬过去', () => {
  const oldId = sc.id;
  const r = updateSceneManual({ sceneId: oldId, patch: { title: '无机化学期中：先骨架' }, db });
  assert.equal(r.ok, true);
  assert.equal(r.renamed, true);
  assert.notEqual(r.id, oldId);
  assert.equal(getScene(oldId, { db }), null);
  const links = db.prepare('SELECT COUNT(*) AS n FROM memory_topic_scene WHERE scene_id = ?').get(r.id).n;
  assert.ok(links >= 1);
  const quotes = db.prepare('SELECT COUNT(*) AS n FROM memory_scene_quote WHERE scene_id = ?').get(r.id).n;
  assert.ok(quotes >= 1);
  assert.equal(getScene(r.id, { db }).title, '无机化学期中：先骨架');
});

test('墓碑满 90 天才进候选，真删前先写 memory-trash', () => {
  const oldScene = upsertScene({
    regionId: 'region_01', subjectId: sub.id, title: '早已不再提的旧事', kind: 'episode',
    cues: ['旧事'], summary: '测试墓碑', updatedBy: 'manual', db,
  });
  setSceneForgetLevel({ sceneId: oldScene.id, level: 4, reason: 'test', db });
  db.prepare('UPDATE memory_scene SET forgotten_at = ? WHERE id = ?').run(NOW - 91 * 86400000, oldScene.id);

  const fresh = upsertScene({
    regionId: 'region_01', subjectId: sub.id, title: '刚到墓碑的旧事', kind: 'episode',
    cues: ['新墓碑'], summary: '不足 90 天', updatedBy: 'manual', db,
  });
  setSceneForgetLevel({ sceneId: fresh.id, level: 4, reason: 'test', db });

  const plan = collectSceneTombstones({ now: NOW, olderThanDays: 90, db });
  assert.ok(plan.some((x) => x.id === oldScene.id));
  assert.equal(plan.some((x) => x.id === fresh.id), false);

  const dry = worker.purgeSceneTombstones({ now: NOW, olderThanDays: 90, dryRun: true, db });
  assert.equal(dry.purged, 0);
  assert.ok(dry.candidates >= 1);
  assert.ok(db.prepare('SELECT id FROM memory_scene WHERE id = ?').get(oldScene.id));

  const run = worker.purgeSceneTombstones({ now: NOW, olderThanDays: 90, db });
  assert.equal(run.purged, 1);
  assert.equal(db.prepare('SELECT id FROM memory_scene WHERE id = ?').get(oldScene.id), undefined);
  assert.ok(db.prepare('SELECT id FROM memory_scene WHERE id = ?').get(fresh.id), '不到 90 天不能删');
  assert.ok(fs.existsSync(run.trash));
  const lines = fs.readFileSync(run.trash, 'utf8').trim().split('\n');
  assert.equal(JSON.parse(lines[0]).kind, 'scene');
});
