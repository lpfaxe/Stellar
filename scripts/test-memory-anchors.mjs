/**
 * 人格锚点 / 新旧结论降级 / 写入侧定级（2026-12-10，主人 m05742 的三件事）。
 * 钉住四件事：
 * ①锚点没有原文背书不许进固定前缀（认知闸门）；
 * ②新结论推翻旧结论时旧条降一级、连 superseded 边、两条都留；
 * ③retrievable=0 只留档（目录/情景召回拿不到，显式查还在）；
 * ④锚点注入渲染有 500 字上限，且真的接进了唤醒前缀。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-anchor-'));
process.env.DSH_HOME = root;
const charDir = path.join(root, 'stellar', 'characters', 'deepseek');
fs.mkdirSync(path.join(charDir, 'memory'), { recursive: true });
fs.writeFileSync(path.join(root, 'stellar', 'characters', 'current.json'), JSON.stringify({ id: 'deepseek' }), 'utf8');

const dbmod = await import('../src/memory-db.js');
const worker = await import('../src/memory-worker.js');
const db = dbmod.openDb({});
const NOW = Date.now();
const DAY = dbmod.dayKey(NOW);
const OWNER = '3025145099';
let seq = 0;

function makeTopic(title, text) {
  seq += 1;
  const rows = [
    { id: 200 + seq * 2, conversation_key: 'private:' + OWNER, owner_id: OWNER, speaker_id: OWNER, speaker_name: '主人', role: 'user', kind: 'text', text, at: NOW - 120000 + seq * 1000, day_key: DAY },
    { id: 201 + seq * 2, conversation_key: 'private:' + OWNER, owner_id: OWNER, speaker_id: '2601728971', speaker_name: '她', role: 'self', kind: 'text', text: '好，我记下了', at: NOW - 60000 + seq * 1000, day_key: DAY },
  ];
  return dbmod.insertTopic({ db, rows, topic: { ownerId: OWNER, conversationKey: 'private:' + OWNER, dayKey: DAY, title, summary: '', importance: 10 } });
}

test.after(() => {
  try { dbmod.closeDb({}); } catch {}
  try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
});

test('锚点：没有页也没有已整理话题 → 空转，不打模型', async () => {
  let asked = 0;
  const res = await worker.runDreamAnchors({ db, ask: async () => { asked += 1; return '{}'; } });
  assert.equal(res.ok, true);
  assert.equal(res.empty, true);
  assert.equal(asked, 0, '没有材料时不许白花一次模型调用');
});

test('锚点：三段缺一 / 没有 sources / sources 对不上原文，都不许写', () => {
  assert.equal(dbmod.upsertAnchor({ title: '没依据', event: 'e', insight: 'i', db }).reason, 'no-sources');
  assert.equal(dbmod.upsertAnchor({ title: '缺结论', event: 'e', insight: '', sources: ['tp_x'], db }).reason, 'empty-parts');
  assert.equal(dbmod.upsertAnchor({ title: '查无此话题', event: 'e', insight: 'i', sources: ['tp_missing'], db }).reason, 'sources-missing');
  assert.equal(dbmod.listAnchors({ db }).length, 0, '闸门拦下的不许落库');
});

test('锚点：同一标题覆盖更新，不产生第二条', () => {
  const t = makeTopic('她坚持先给依据', '他说随便写就行，她还是先查了原文才下结论。');
  const a = dbmod.upsertAnchor({ title: '先有依据再下结论', event: '他把结论直接发过来，她还是先查了原文', insight: '她宁可慢一点，也要落到能验证的原文上', why: '这是她的底线', sources: [t.id], db });
  assert.equal(a.ok, true);
  assert.equal(a.updated, false);
  const b = dbmod.upsertAnchor({ title: '先有依据再下结论', event: '他把结论直接发过来，她还是先查了原文', insight: '她宁可慢一点，也要落到能验证的原文上', why: '否则宁可不说', sources: [t.id], db });
  assert.equal(b.ok, true);
  assert.equal(b.updated, true);
  assert.equal(b.id, a.id);
  const rows = dbmod.listAnchors({ db });
  assert.equal(rows.length, 1);
  assert.match(rows[0].why, /宁可不说/);
  assert.deepEqual(rows[0].sources, [t.id]);
});

test('锚点注入：渲染成固定前缀，且有 500 字上限', () => {
  const t = db.prepare('SELECT id FROM topic LIMIT 1').get();
  for (let i = 0; i < 12; i += 1) {
    dbmod.upsertAnchor({
      title: '锚点' + i,
      event: '第 ' + i + ' 件事的具体经过，长到足以把渲染撑满，用来验证上限真的生效',
      insight: '由此得到的稳定结论第 ' + i + ' 条，也是第一人称的立场与边界',
      why: '值得记住',
      sources: [t.id],
      db,
    });
  }
  const text = dbmod.formatAnchorsForModel(dbmod.listAnchors({ limit: 24, db }), { maxChars: 500 });
  assert.match(text, /^［人格锚点］/);
  assert.ok(text.length <= 500, '实际 ' + text.length + ' 字');
  const lines = text.split('\n');
  assert.ok(lines.length > 3, '至少渲染几条，别只渲染标题');
  assert.ok(lines.length < 13, '12 条全塞进去就说明上限没生效：' + lines.length);
});

test('做梦 P4：模型给的锚点逐条过闸门；drop 只能归档本轮候选里的', async () => {
  const t = db.prepare('SELECT id FROM topic ORDER BY id LIMIT 1').get();
  db.prepare('UPDATE topic SET dreamed_at = ?, summary = ? WHERE id = ?').run(NOW, '她先查原文再下结论。', t.id);
  const before = dbmod.listAnchors({ db });
  const keepId = before[0].id;
  const res = await worker.runDreamAnchors({
    db,
    ask: async () => JSON.stringify({
      anchors: [
        { title: '先查再答', event: '他把结论发过来，她先查了原文', insight: '她习惯先验证再开口', why: '避免说错', sources: [t.id], weight: 1.2 },
        { title: '编的锚点', event: '没有原文的事', insight: '凭空的结论', why: 'x', sources: ['tp_nope'] },
      ],
      drop: [keepId, 'an_not_exist'],
      reason: '整理',
    }),
  });
  assert.equal(res.anchors, 1, JSON.stringify(res));
  assert.equal(res.dropped, 1, '只许归档候选里真有的那条');
  assert.equal(res.ok, false, '被闸门拦下的条目要记进 errors，不能假装成功');
  assert.ok(res.errors.some((e) => /编的锚点/.test(e)));
  const rows = dbmod.listAnchors({ db });
  assert.ok(rows.some((x) => x.title === '先查再答'));
  assert.ok(!rows.some((x) => x.id === keepId), '被 drop 的那条应已归档');
});

test('新旧结论：旧条降一级、连 superseded 边、两条都留', async () => {
  const t = makeTopic('她改了判断', '上次说这家店 8 点关门，今天发现其实 9 点。');
  db.prepare('UPDATE topic SET dreamed_at = ?, summary = ? WHERE id = ?').run(NOW, '营业时间判断被新证据推翻。', t.id);
  const row = db.prepare('SELECT subject_id FROM topic WHERE id = ?').get(t.id);
  assert.ok(row.subject_id, '话题必须挂在主体上，否则情景候选是空的');
  const oldScene = dbmod.upsertScene({
    subjectId: row.subject_id, title: '结论A', summary: '这家店 8 点关门', pattern: '问到营业时间先说 8 点',
    status: 'active', source: 'dream', updatedBy: 'dream', db,
  });
  assert.equal(oldScene.ok, true, JSON.stringify(oldScene));
  const prompt = worker.buildSceneDreamPrompt({ topics: [{ id: t.id, title: '她改了判断', summary: '' }], existing: [{ id: oldScene.id, title: '结论A', kind: 'episode', cues: [] }] });
  assert.match(prompt, /supersedes/, '提示词必须要求给出推翻关系');
  const res = await worker.runDreamScenes({
    cand: { topics: [{ id: t.id }] },
    db,
    ask: async () => JSON.stringify({
      scenes: [{ title: '结论B', topicIds: [t.id], summary: '这家店其实 9 点关门', pattern: '说到营业时间先确认是不是周末', confidence: 0.8 }],
      edges: [],
      supersedes: [{ old: '结论A', by: '结论B', reason: '新证据' }],
      reason: '时间判断更新',
    }),
  });
  assert.equal(res.superseded, 1, JSON.stringify(res));
  const oldRow = db.prepare('SELECT status, forget_level FROM memory_scene WHERE id = ?').get(oldScene.id);
  assert.equal(Number(oldRow.forget_level), 1, '旧结论降一级但不清零');
  assert.equal(oldRow.status, 'active', '旧结论不删、仍可被显式查到');
  const edge = db.prepare("SELECT * FROM memory_scene_edge WHERE kind = 'superseded'").get();
  assert.ok(edge, '必须连一条 superseded 边');
  assert.equal(String(edge.to_scene_id), String(oldScene.id));
  const all = db.prepare('SELECT COUNT(*) AS n FROM memory_scene').get();
  assert.equal(Number(all.n), 2, '两条都要留');
});

test('写入侧定级：retrievable=false 的话题不进目录，原文仍在库里', () => {
  const t = makeTopic('纯寒暄', '嗯嗯好的，收到。');
  const r = dbmod.updateTopicTitle({ topicId: t.id, title: '纯寒暄', summary: '没有信息量', source: 'dream', retrievable: false, db });
  assert.equal(r.ok, true);
  const stored = db.prepare('SELECT retrievable FROM topic WHERE id = ?').get(t.id);
  assert.equal(Number(stored.retrievable), 0);
  const cat = dbmod.catalog({ ownerId: OWNER, limit: 50, db });
  assert.ok(!cat.rows.some((x) => x.id === t.id), '只留档的话题不许进目录');
  assert.equal(dbmod.isRetrievable('topic', t.id, { db }), false);
  const other = db.prepare('SELECT id FROM topic WHERE id != ? LIMIT 1').get(t.id);
  assert.equal(dbmod.isRetrievable('topic', other.id, { db }), true);
  assert.ok(db.prepare('SELECT 1 AS x FROM topic WHERE id = ?').get(t.id), '显式按 id 仍查得到原文');
});

test('写入侧定级：retrievable=false 的情景不进情景召回', () => {
  const t = db.prepare('SELECT subject_id FROM topic LIMIT 1').get();
  const s = dbmod.upsertScene({
    subjectId: t.subject_id, title: '不该被主动想起的', summary: '一次误判', status: 'active',
    source: 'dream', updatedBy: 'dream', retrievable: false, db,
  });
  assert.equal(s.ok, true);
  assert.equal(dbmod.isRetrievable('scene', s.id, { db }), false);
  const pack = dbmod.listScenesForOwner({ ownerId: OWNER, db });
  assert.ok(!pack.scenes.some((x) => x.id === s.id), '只留档情景不许进情景召回');
  assert.ok(pack.scenes.length >= 1, '其它情景照常召回，别一刀切');
});

test('接线：快召回过滤低值话题，唤醒前缀注入锚点', () => {
  const read = fs.readFileSync(new URL('../src/memory-read.js', import.meta.url), 'utf8');
  assert.match(read, /isRetrievable\('topic'/, '快召回必须过滤只留档话题');
  const bridge = fs.readFileSync(new URL('../src/bridge.js', import.meta.url), 'utf8');
  assert.match(bridge, /anchorBlock\(\{ maxChars: 500 \}\)/);
  assert.match(bridge, /memoryAnchorLine \+ profileLineText/, '锚点必须排在侧写之前');
  assert.match(bridge, /warmAnchors\(\{ log \}\)/);
});
