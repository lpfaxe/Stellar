/**
 * 情景层（schema v6，2026-11-29）：episode/schema 分开、topic 多对多、带类型边、四维权重、遗忘阶梯。
 * 红过的点：把「一次经历」和「跨经历模式」塞进一张表会一起衰减；把情景当成 topic 的父节点会让
 * 一条话题只能挂一个情景；用单标量权重会让误召回自我强化。这里钉住数据层的边界。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-scenes-'));
process.env.DSH_HOME = root;
const mod = await import('../src/memory-db.js');
const {
  openDb, closeDb, dayKey, insertTopic, ensureSubjectForOwner, subjectForOwner,
  upsertScene, getScene, listScenes, scenesForTopics, linkTopicScene, unlinkTopicScene,
  upsertSceneEdge, listSceneEdges, sceneStats, formatSceneForModel, touchSceneHit,
  logSceneRetrieval, applySceneCredit, setSceneForgetLevel, SCHEMA_VERSION,
  SCENE_EDGE_KINDS,
} = mod;
const charDir = path.join(root, 'stellar', 'characters', 'deepseek');
fs.mkdirSync(path.join(charDir, 'memory'), { recursive: true });
fs.writeFileSync(path.join(root, 'stellar', 'characters', 'current.json'), JSON.stringify({ id: 'deepseek' }), 'utf8');
const db = openDb({});
const NOW = Date.now();
const DAY = dayKey(NOW);
const OWNER = '1000000007';
const rows = (text) => [
  { id: 1, conversation_key: 'private:' + OWNER, owner_id: OWNER, speaker_id: OWNER, speaker_name: '主人', role: 'user', kind: 'text', text, at: NOW - 60000, day_key: DAY },
  { id: 2, conversation_key: 'private:' + OWNER, owner_id: OWNER, speaker_id: '2601728971', speaker_name: '她', role: 'self', kind: 'text', text: '嗯', at: NOW - 30000, day_key: DAY },
];
const topic = (title) => insertTopic({ db, rows: rows(title), topic: { ownerId: OWNER, conversationKey: 'private:' + OWNER, dayKey: DAY, title, summary: title, importance: 20 } });

test.after(() => {
  try { closeDb({}); } catch {}
  try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
});

test('schema v7 建好情景表与原话快照表', () => {
  assert.equal(SCHEMA_VERSION, 7);
  assert.equal(String(db.prepare("SELECT v FROM meta WHERE k = 'schema_version'").get().v), '7');
  for (const t of ['memory_scene', 'memory_topic_scene', 'memory_scene_edge', 'memory_retrieval_log', 'memory_scene_quote']) {
    assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(t), t);
  }
  assert.equal(SCENE_EDGE_KINDS.includes('contrast'), true);
});

test('episode/schema 分开写，线索去重，重复写不堆行', () => {
  const sub = ensureSubjectForOwner(OWNER, { db });
  const ep = upsertScene({
    regionId: 'region_01', subjectId: sub.id, title: '高数第七章画图', kind: 'episode',
    cues: ['思维导图', '高数', '思维导图', ' 第七章 '], summary: '她要一张第七章的思维导图。',
    source: 'backfill', updatedBy: 'backfill', sources: [],
    db,
  });
  assert.equal(ep.ok, true);
  const got = getScene(ep.id, { db });
  assert.deepEqual(got.cues, ['思维导图', '高数', '第七章']);
  assert.equal(got.kind, 'episode');
  const again = upsertScene({ regionId: 'region_01', subjectId: sub.id, title: '高数第七章画图', summary: '改过的摘要', source: 'dream', updatedBy: 'dream', db });
  assert.equal(again.created, false);
  assert.equal(listScenes({ subjectId: sub.id, db }).length, 1);
  const schema = upsertScene({ regionId: 'region_01', subjectId: sub.id, title: '她压力大时会先要清单', kind: 'schema', summary: '先给步骤再展开。', source: 'dream', updatedBy: 'dream', db });
  assert.equal(schema.ok, true);
  assert.notEqual(schema.id, ep.id, '同名但 kind 不同不能撞 id');
});

test('manual 情景不被 dream/live 覆盖', () => {
  const sub = subjectForOwner(OWNER, { db });
  const one = upsertScene({ regionId: 'region_01', subjectId: sub.id, title: '手动锁', summary: '原话', updatedBy: 'manual', db });
  const bad = upsertScene({ regionId: 'region_01', subjectId: sub.id, title: '手动锁', summary: '模型改的', updatedBy: 'dream', db });
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, 'manual-locked');
  const good = upsertScene({ regionId: 'region_01', subjectId: sub.id, title: '手动锁', summary: '人改的', updatedBy: 'manual', db });
  assert.equal(good.ok, true);
  assert.equal(getScene(one.id, { db }).summary, '人改的');
});

test('一条话题可属多个情景，一个情景可收多条话题', () => {
  const sub = subjectForOwner(OWNER, { db });
  const t1 = topic('话题一');
  const t2 = topic('话题二');
  const a = upsertScene({ regionId: 'region_01', subjectId: sub.id, title: '情景 A', summary: 'A', updatedBy: 'manual', sources: [t1.id], db });
  const b = upsertScene({ regionId: 'region_01', subjectId: sub.id, title: '情景 B', summary: 'B', updatedBy: 'manual', db });
  assert.equal(a.linked, 1);
  assert.equal(linkTopicScene({ topicId: t1.id, sceneId: b.id, db }).ok, true);
  assert.equal(linkTopicScene({ topicId: t2.id, sceneId: b.id, weight: 0.6, db }).ok, true);
  const forA = scenesForTopics([t1.id], { db });
  assert.equal(forA.length, 2, '同一话题要能召回两个情景');
  const full = getScene(b.id, { db });
  assert.equal(full.topic_ids.length, 2);
  const listed = listScenes({ subjectId: sub.id, db }).find((s) => s.id === b.id);
  assert.equal(listed.topic_count, 2);
  assert.equal(unlinkTopicScene({ topicId: t2.id, sceneId: b.id, db }).removed, 1);
  assert.equal(getScene(b.id, { db }).topic_ids.length, 1);
});

test('边只收白名单类型，自环拒绝，connectivity 跟着变', () => {
  const sub = subjectForOwner(OWNER, { db });
  const a = upsertScene({ regionId: 'region_01', subjectId: sub.id, title: '边 A', summary: 'A', updatedBy: 'manual', db });
  const b = upsertScene({ regionId: 'region_01', subjectId: sub.id, title: '边 B', summary: 'B', updatedBy: 'manual', db });
  assert.equal(upsertSceneEdge({ fromSceneId: a.id, toSceneId: b.id, kind: 'nope', db }).ok, false);
  assert.equal(upsertSceneEdge({ fromSceneId: a.id, toSceneId: a.id, kind: 'same_cue', db }).ok, false);
  const e = upsertSceneEdge({ fromSceneId: a.id, toSceneId: b.id, kind: 'contrast', weight: 0.8, evidenceTopicIds: ['t1'], db });
  assert.equal(e.ok, true);
  assert.equal(listSceneEdges({ sceneId: a.id, db }).length, 1);
  assert.equal(getScene(a.id, { db }).connectivity, 1);
  assert.equal(getScene(b.id, { db }).connectivity, 1);
});

test('命中只小幅抬 activation，credit 可正可负，检索台账可查', () => {
  const sub = subjectForOwner(OWNER, { db });
  const s = upsertScene({ regionId: 'region_01', subjectId: sub.id, title: '命中测试', summary: 'x', activation: 1, updatedBy: 'manual', db });
  const h = touchSceneHit({ sceneId: s.id, amount: 0.5, db });
  assert.equal(h.activation, 1.2, '单次最多抬 0.2，防止自己刷自己');
  assert.equal(logSceneRetrieval({ scenes: [{ id: s.id, rank: 1, score: 0.9 }], ownerId: OWNER, db }).logged, 1);
  const c = applySceneCredit({ sceneId: s.id, credit: -0.2, used: true, db });
  assert.ok(c.activation < h.activation);
  assert.equal(Number(db.prepare('SELECT COUNT(*) AS n FROM memory_retrieval_log').get().n), 1);
  assert.equal(Number(db.prepare('SELECT used FROM memory_retrieval_log LIMIT 1').get().used), 1);
});

test('遗忘阶梯 0→4 不真删，4 = 墓碑并归档', () => {
  const sub = subjectForOwner(OWNER, { db });
  const s = upsertScene({ regionId: 'region_01', subjectId: sub.id, title: '遗忘测试', summary: 'x', status: 'active', updatedBy: 'manual', db });
  assert.equal(setSceneForgetLevel({ sceneId: s.id, level: 2, db }).level, 2);
  assert.equal(getScene(s.id, { db }).status, 'active');
  const tomb = setSceneForgetLevel({ sceneId: s.id, level: 4, db });
  assert.equal(tomb.status, 'archived');
  assert.equal(getScene(s.id, { db }).forget_level, 4);
  assert.ok(getScene(s.id, { db }));
  assert.equal(sceneStats({ db }).total >= 1, true);
});

test('注入文本给线索/模式/接法，且带来源话题', () => {
  const sub = subjectForOwner(OWNER, { db });
  const t = topic('注入来源');
  const s = upsertScene({ regionId: 'region_01', subjectId: sub.id, title: '注入情景', kind: 'schema', cues: ['累', '安静'], summary: '他累的时候不想被追问。', pattern: '先安静一会儿再问。', responseHint: '少说两句。', updatedBy: 'manual', sources: [t.id], db });
  const text = formatSceneForModel(getScene(s.id, { db }));
  assert.match(text, /模式·注入情景/);
  assert.match(text, /线索：累 \/ 安静/);
  assert.match(text, /少说两句/);
  assert.match(text, /来源话题/);
});
