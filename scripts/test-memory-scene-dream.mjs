/**
 * 情景的做梦聚类 + 遗忘维护（P2，2026-11-29）。
 * 红过的点：把两个主体的话题拼进一个情景（隐私）；做梦重复堆同义情景；遗忘把天天用的情景忘掉；
 * 只降不删的阶梯不能一上来就墓碑。这里都钉住。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-scene-dream-'));
process.env.DSH_HOME = root;
const charDir = path.join(root, 'stellar', 'characters', 'deepseek');
fs.mkdirSync(path.join(charDir, 'memory'), { recursive: true });
fs.writeFileSync(path.join(root, 'stellar', 'characters', 'current.json'), JSON.stringify({ id: 'deepseek' }), 'utf8');

const dbmod = await import('../src/memory-db.js');
const work = await import('../src/memory-worker.js');
const {
  openDb, closeDb, dayKey, insertTopic, ensureSubjectForOwner, subjectForOwner, upsertScene, getScene,
  listScenes, listSceneEdges, logSceneRetrieval, formatSceneForModel, linkTopicToMatchingScenes,
} = dbmod;
const db = openDb({});
const NOW = Date.now();
const DAY = dayKey(NOW);
const OWNER = '3025145051';
const OTHER = '3909220047';

const rows = (owner, text) => [
  { id: 1, conversation_key: 'private:' + owner, owner_id: owner, speaker_id: owner, speaker_name: '主人', role: 'user', kind: 'text', text, at: NOW - 60000, day_key: DAY },
  { id: 2, conversation_key: 'private:' + owner, owner_id: owner, speaker_id: '2601728971', speaker_name: '她', role: 'self', kind: 'text', text: '嗯', at: NOW - 30000, day_key: DAY },
];
function topic(owner, title) {
  return insertTopic({ db, rows: rows(owner, title), topic: { ownerId: owner, conversationKey: 'private:' + owner, dayKey: DAY, title, summary: title, importance: 20 } });
}

test.after(() => {
  try { closeDb({}); } catch {}
  try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
});

test('做梦把同一主体的话题聚成情景并连边；重复跑不堆重复行', async () => {
  const sub = ensureSubjectForOwner(OWNER, { db });
  const t1 = topic(OWNER, '第七章的思维导图');
  const t2 = topic(OWNER, '无机化学期中复习');
  assert.ok(sub && t1 && t2);
  const cand = work.dreamCandidates({ now: NOW, db, days: 3 });
  let calls = 0;
  const ask = async () => {
    calls += 1;
    return JSON.stringify({
      scenes: [{
        title: '无机化学第七章复习', kind: 'episode', cues: ['无机化学', '第七章', '思维导图'],
        summary: '他要第七章的思维导图，也在准备期中。', pattern: '先搭骨架再补细节。',
        responseHint: '先给层级，再问哪块最慌。', topicIds: [t1.id, t2.id], confidence: 0.8, importance: 55,
      }],
      edges: [],
      reason: '同一段复习',
    });
  };
  const first = await work.runDreamScenes({ cand, ask, db, now: NOW });
  assert.equal(first.ok, true);
  assert.equal(first.scenes, 1);
  assert.equal(first.links, 2);
  const list = listScenes({ subjectId: sub.id, db });
  assert.equal(list.length, 1);
  const scene = getScene(list[0].id, { db });
  assert.deepEqual(scene.topic_ids.sort(), [t1.id, t2.id].sort());
  assert.equal(scene.updated_by, 'dream');
  const again = await work.runDreamScenes({ cand, ask, db, now: NOW });
  assert.equal(again.ok, true);
  assert.equal(listScenes({ subjectId: sub.id, db }).length, 1, '同名同 kind 必须是更新，不是新行');
  assert.equal(calls, 2);
});

test('跨主体的话题不并进一个情景（隐私边界）', async () => {
  const t1 = topic(OWNER, '我的私事');
  const t3 = topic(OTHER, '别人的私事');
  assert.ok(t1 && t3);
  const cand = work.dreamCandidates({ now: NOW, db, days: 3 });
  const ask = async () => JSON.stringify({
    scenes: [{ title: '混在一起', kind: 'episode', cues: ['私事'], summary: '不该写进去', topicIds: [t1.id, t3.id] }],
    edges: [], reason: 'bad',
  });
  const res = await work.runDreamScenes({ cand, ask, db, now: NOW });
  assert.equal(res.scenes, 0);
  assert.ok(res.errors.some((x) => x.includes('cross-subject')));
});

test('manual 锁的情景不被做梦改写', async () => {
  const sub = subjectForOwner(OWNER, { db });
  const manual = upsertScene({ regionId: 'region_01', subjectId: sub.id, title: '人工锁住的情景', summary: '人写的', updatedBy: 'manual', db });
  assert.equal(manual.ok, true);
  const t = topic(OWNER, '人工锁话题');
  const cand = work.dreamCandidates({ now: NOW, db, days: 3 });
  const ask = async () => JSON.stringify({
    scenes: [{ title: '人工锁住的情景', kind: 'episode', cues: ['人工锁'], summary: '模型写的', topicIds: [t.id] }],
    edges: [], reason: 'locked',
  });
  const res = await work.runDreamScenes({ cand, ask, db, now: NOW });
  assert.equal(res.scenes, 0);
  assert.equal(getScene(manual.id, { db }).summary, '人写的');
});

test('实时挂载只按 cue 挂到已有情景，不为每条话题新建情景', () => {
  const sub = subjectForOwner(OWNER, { db });
  const scene = upsertScene({ regionId: 'region_01', subjectId: sub.id, title: '只此一条的情景', cues: ['独特线索词'], summary: '已有的', updatedBy: 'manual', db });
  const t = topic(OWNER, '今天又说到了独特线索词');
  const res = linkTopicToMatchingScenes({ topicId: t.id, db });
  assert.equal(res.ok, true);
  assert.deepEqual(res.linked.map((x) => x.sceneId), [scene.id]);
  assert.deepEqual(getScene(scene.id, { db }).topic_ids, [t.id]);
  const before = listScenes({ subjectId: sub.id, db }).length;
  const t2 = topic(OWNER, '完全无关的一条新话题');
  const none = linkTopicToMatchingScenes({ topicId: t2.id, db });
  assert.equal(none.linked.length, 0);
  assert.equal(listScenes({ subjectId: sub.id, db }).length, before, '不能凭空造情景');
});

test('遗忘维护：长期没活动才降级；近期被检索过的不动；重要的封顶 2 级', () => {
  const sub = subjectForOwner(OWNER, { db });
  const old = upsertScene({ regionId: 'region_01', subjectId: sub.id, title: '很久没提的事', summary: '一段很长的摘要'.repeat(20), updatedBy: 'backfill', db });
  const used = upsertScene({ regionId: 'region_01', subjectId: sub.id, title: '昨天还提过的事', summary: '近期还用到', updatedBy: 'backfill', db });
  const important = upsertScene({ regionId: 'region_01', subjectId: sub.id, title: '很重要的事', summary: '不能忘', updatedBy: 'backfill', importance: 90, db });
  const back = NOW - 100 * 86400000;
  db.prepare('UPDATE memory_scene SET created_at = ?, updated_at = ? WHERE id IN (?, ?, ?)').run(back, back, old.id, used.id, important.id);
  logSceneRetrieval({ scenes: [{ id: used.id, rank: 1, score: 0.8 }], ownerId: OWNER, db });
  const res = work.runSceneMaintenance({ now: NOW, db, force: true });
  assert.equal(res.ok, true);
  assert.equal(getScene(old.id, { db }).forget_level, 3, '100 天没活动 → 3 级');
  assert.equal(getScene(used.id, { db }).forget_level, 0, '近期被检索过 → 不降');
  assert.equal(getScene(important.id, { db }).forget_level, 2, '重要情景封顶 2 级');
  assert.ok(getScene(old.id, { db }).activation < 1, '激活也要衰减');
  const formatted = formatSceneForModel(getScene(old.id, { db }));
  assert.match(formatted, /只记得标题和线索/);
  const again = work.runSceneMaintenance({ now: NOW, db });
  assert.equal(again.skipped, 'done-today');
});
