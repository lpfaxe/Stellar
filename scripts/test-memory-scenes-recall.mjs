/**
 * 情景检索（P1，2026-11-29）：按当前消息从本人情景包里同步打分、沿边扩展一跳、渲染成可注入的几行。
 * 红过的点：唤醒路径是同步的，不能临时查库/await；群聊不能拿私聊情景去念；没有命中必须返回空串（不占 token）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-scenes-recall-'));
process.env.DSH_HOME = root;
const mod = await import('../src/memory-db.js');
const read = await import('../src/memory-read.js');
const {
  openDb, closeDb, dayKey, insertTopic, ensureSubjectForOwner, upsertScene, upsertSceneEdge,
  listScenesForOwner, rankScenesForQuery, formatSceneRecallForModel, setSceneForgetLevel,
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
const sub = ensureSubjectForOwner(OWNER, { db });
const tChem = topic('无机化学期中考要挂了，先要骨架');
const tMap = topic('第七章晶体结构思维导图');
const scChem = upsertScene({
  regionId: 'region_01', subjectId: sub.id, title: '无机化学期中复习', kind: 'episode',
  cues: ['无机化学', '期中', 'MO图'], summary: '他担心中期，先从整学期八块骨架开始，重点卡在分子轨道图。',
  pattern: '先给课程骨架，再问最慌的一块。', responseHint: '别一次灌完整章。',
  sources: [tChem.id], updatedBy: 'manual', db,
});
const scMap = upsertScene({
  regionId: 'region_01', subjectId: sub.id, title: '第七章思维导图与 PDF', kind: 'episode',
  cues: ['第七章', '思维导图', 'PDF', '氧化还原'], summary: '他要用文件柜里的教材画第七章导图。',
  sources: [tMap.id], updatedBy: 'manual', db,
});
const scSchema = upsertScene({
  regionId: 'region_01', subjectId: sub.id, title: '他焦虑时先要骨架和步骤', kind: 'schema',
  cues: ['担心中期', '读稿', 'PPT'], summary: '遇到考试和当众读稿，他先需要整体框架，逐条讲会更慌。',
  updatedBy: 'manual', db,
});
upsertSceneEdge({ fromSceneId: scChem.id, toSceneId: scSchema.id, kind: 'same_cue', weight: 0.8, db });
// 另一个人的情景：不能出现在主人的检索包里。
const other = ensureSubjectForOwner('1000000027', { db });
upsertScene({ regionId: 'region_01', subjectId: other.id, title: '别人的秘密情景', cues: ['无机化学'], summary: '不该被读到', updatedBy: 'manual', db });

test.after(() => {
  read.resetMemoryReadCache();
  try { closeDb({}); } catch {}
  try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
});

test('只取本人主体，不跨人', () => {
  const pack = listScenesForOwner({ ownerId: OWNER, db });
  assert.equal(pack.subject.kind, 'user');
  assert.equal(pack.scenes.length, 3);
  assert.equal(pack.scenes.some((s) => s.title === '别人的秘密情景'), false);
});

test('命中直接 cue，top1 是本条情景', () => {
  const pack = listScenesForOwner({ ownerId: OWNER, db });
  const r = rankScenesForQuery('第七章的思维导图再给我看看', pack);
  assert.equal(r.hits[0].title, '第七章思维导图与 PDF');
  assert.ok(r.hits[0].score >= 0.3);
});

test('没有信息量的消息不召回', () => {
  const pack = listScenesForOwner({ ownerId: OWNER, db });
  const r = rankScenesForQuery('今晚吃什么', pack);
  assert.equal(r.hits.length, 0);
  assert.equal(r.related.length, 0);
});

test('沿带类型的边扩展一跳，并说明怎么连上的', () => {
  const pack = listScenesForOwner({ ownerId: OWNER, db });
  const r = rankScenesForQuery('无机化学期中要挂了', pack);
  assert.equal(r.hits[0].title, '无机化学期中复习');
  const rel = r.related.find((x) => x.title === '他焦虑时先要骨架和步骤');
  assert.ok(rel, '应沿 same_cue 带出模式情景');
  assert.equal(rel.via.kind, 'same_cue');
});

test('遗忘墓碑不再参与检索', () => {
  setSceneForgetLevel({ sceneId: scMap.id, level: 4, db });
  const pack = listScenesForOwner({ ownerId: OWNER, db });
  assert.equal(pack.scenes.some((s) => s.id === scMap.id), false);
  const r = rankScenesForQuery('第七章的思维导图再给我看看', pack);
  assert.notEqual(r.hits[0]?.title, '第七章思维导图与 PDF');
});

test('渲染成短块且有上限', () => {
  const pack = listScenesForOwner({ ownerId: OWNER, db });
  const r = rankScenesForQuery('无机化学期中要挂了，先给骨架', pack);
  const text = formatSceneRecallForModel(r, { maxChars: 200 });
  assert.match(text, /无机化学/);
  assert.match(text, /不是事实断言/);
  assert.ok(text.length <= 201);
  assert.equal(formatSceneRecallForModel({ hits: [], related: [] }), '');
});

test('读侧预热后同步取到情景块（唤醒路径不 await）', async () => {
  read.resetMemoryReadCache();
  assert.equal(read.sceneRecallBlock(OWNER, '无机化学期中要挂了'), '');
  const snap = await read.warmScenes(OWNER);
  assert.equal(snap.ready, true);
  assert.ok(read.sceneSnapshot(OWNER).count >= 2);
  const block = read.sceneRecallBlock(OWNER, '无机化学期中要挂了，先给骨架');
  assert.match(block, /无机化学期中复习/);
  assert.equal(read.sceneRecallBlock(OWNER, '今晚吃什么'), '');
});

// P2 轻量关联检索：没有显式边的两条经历，只要标题/线索有足够稀有的词重合，
// 也能被带成「相近的」；但只重合一个泛词不算，宁可不给。
test('没有显式边时按标题/线索补一跳隐式近邻', () => {
  const tTrip = topic('杭州西湖出差行程');
  const scTrip = upsertScene({
    regionId: 'region_01', subjectId: sub.id, title: '杭州西湖出差行程', kind: 'episode',
    cues: ['杭州', '西湖', '出差', '报销'],
    summary: '去杭州开会，顺路走西湖。', updatedBy: 'manual', db,
  });
  const scClaim = upsertScene({
    regionId: 'region_01', subjectId: sub.id, title: '出差报销和发票', kind: 'episode',
    cues: ['出差', '报销', '发票'],
    summary: '他出差回来要贴发票报销。', updatedBy: 'manual', db,
  });
  assert.notEqual(scTrip.id, scClaim.id);
  const pack = listScenesForOwner({ ownerId: OWNER, db });
  const r = rankScenesForQuery('西湖怎么走', pack);
  assert.equal(r.hits[0].title, '杭州西湖出差行程');
  const rel = r.related.find((x) => x.title === '出差报销和发票');
  assert.ok(rel, '应带出共享出差/报销的报销情景');
  assert.equal(rel.via.kind, 'implicit');
  assert.ok(rel.via.shared.includes('报销') || rel.via.shared.includes('出差'));
  assert.ok(rel.score > 0 && rel.score < r.hits[0].score, '关联分必须低于直接命中');
});

test('只重合一个泛词不硬凑近邻', () => {
  const pack = listScenesForOwner({ ownerId: OWNER, db });
  const r = rankScenesForQuery('文档写完了吗', pack);
  // 没有命中本身就不该有任何 related；即使有命中，也不能拉出只沾一个词的情景。
  assert.equal(r.hits.length, 0);
  assert.equal(r.related.length, 0);
});
