/**
 * 导入/更新情景（P0 回填用）。输入是 JSON，不把私人话题写进仓库：
 *   { "scenes": [ { title, kind, subjectId, cues[], summary, pattern, responseHint,
 *                   status, confidence, importance, topicIds[] } ] }
 * 话题 id 必须已存在；主体必须已存在。默认只演练，--write 才写库。
 * 可选的 edges：{ fromTitle, toTitle, kind, weight, note, topicIds[] }，按标题连边。
 * 重复跑是幂等的（schema 里 region+subject+kind+title 唯一）；写进去按 manual 锁，
 * 以后做梦不会覆盖人工整理的情景。
 */
import fs from 'node:fs';
import path from 'node:path';
import { openDb, closeDb, listScenes, sceneStats, upsertScene, upsertSceneEdge, getSubject } from '../src/memory-db.js';

const args = process.argv.slice(2);
const fileArg = args.find((a) => a.startsWith('--file='));
const file = fileArg ? fileArg.slice('--file='.length) : '';
const write = args.includes('--write');
if (!file) {
  console.error('用法：node scripts/import-memory-scenes.mjs --file=<seeds.json> [--write]');
  process.exit(2);
}
const abs = path.resolve(file);
if (!fs.existsSync(abs)) {
  console.error('找不到文件：' + abs);
  process.exit(2);
}
let payload;
try { payload = JSON.parse(fs.readFileSync(abs, 'utf8')); } catch (error) {
  console.error('JSON 解析失败：' + String(error && error.message ? error.message : error));
  process.exit(2);
}
const scenes = Array.isArray(payload && payload.scenes) ? payload.scenes : [];
if (!scenes.length) {
  console.error('没有 scenes。');
  process.exit(2);
}
const db = openDb({});
const knownTopics = new Set(db.prepare('SELECT id FROM topic').all().map((r) => String(r.id)));
const edges = Array.isArray(payload && payload.edges) ? payload.edges : [];
let ok = 0;
let skip = 0;
let links = 0;
let edgeCount = 0;
const errors = [];
for (const one of scenes) {
  const title = String(one && one.title ? one.title : '').trim();
  if (!title) { errors.push('空标题'); continue; }
  if (one.subjectId && !getSubject(one.subjectId, { db })) { errors.push(title + '：主体不存在 ' + one.subjectId); continue; }
  const topicIds = (Array.isArray(one.topicIds) ? one.topicIds : []).map((x) => String(x));
  const missing = topicIds.filter((id) => !knownTopics.has(id));
  if (missing.length) { errors.push(title + '：话题不存在 ' + missing.join(',')); continue; }
  if (!write) { ok += 1; console.log('· 可写 ' + title + '（' + (one.kind || 'episode') + '，' + topicIds.length + ' 条话题）'); continue; }
  const r = upsertScene({
    regionId: one.regionId || 'region_01', subjectId: one.subjectId || '', title,
    kind: one.kind || 'episode', cues: one.cues || [], summary: one.summary || '',
    pattern: one.pattern || '', responseHint: one.responseHint || '',
    status: one.status || 'active', confidence: one.confidence === undefined ? 0.8 : one.confidence,
    importance: one.importance || 0, source: 'backfill', updatedBy: 'manual',
    sources: topicIds, db,
  });
  if (!r.ok) { errors.push(title + '：' + r.reason); continue; }
  ok += 1;
  links += r.linked || 0;
  console.log('· ' + (r.created ? '新建' : '更新') + ' ' + title + '（关联 ' + (r.linked || 0) + '）');
}
if (write && edges.length) {
  const byTitle = new Map(listScenes({ limit: 200, db }).map((s) => [String(s.title), String(s.id)]));
  for (const one of edges) {
    const from = byTitle.get(String(one && one.fromTitle ? one.fromTitle : ''));
    const to = byTitle.get(String(one && one.toTitle ? one.toTitle : ''));
    if (!from || !to) { errors.push('边：找不到情景 ' + (one && one.fromTitle) + ' → ' + (one && one.toTitle)); continue; }
    const r = upsertSceneEdge({ fromSceneId: from, toSceneId: to, kind: one.kind, weight: one.weight, evidenceTopicIds: one.topicIds || [], note: one.note || '', db });
    if (!r.ok) { errors.push('边 ' + one.fromTitle + ' → ' + one.toTitle + '：' + r.reason); continue; }
    edgeCount += 1;
    console.log('· 边 ' + one.fromTitle + ' —' + (one.kind || 'same_cue') + '→ ' + one.toTitle);
  }
}
console.log(JSON.stringify({ ok, skip, links, edges: edgeCount, errors, write, stats: sceneStats({ db }) }, null, 2));
if (!write) console.log('演练结束；加 --write 才写库。');
try { closeDb({}); } catch {}
if (errors.length) process.exitCode = 1;
