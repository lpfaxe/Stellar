/**
 * 控制台「记忆」工作区（2026-11-27 重组）的数据契约。
 *
 * 钉住四件事：
 *  1. 概览必须带 regions/pages —— 旧版只读统计，面板拿不到记忆区和主体页；
 *  2. 记忆区按区统计话题/主体/页，数字来自实时 SQL，不是前端猜的；
 *  3. 主体页读取要带 subject/region 名，坏 JSON 的 links/sources 不能抛；
 *  4. 话题列表支持 region 过滤，切区不会把别的区混进来。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-panel-memory-'));
const memDir = path.join(tmp, 'stellar', 'characters', 'deepseek', 'memory');
fs.mkdirSync(memDir, { recursive: true });
fs.mkdirSync(path.join(tmp, 'stellar', 'state'), { recursive: true });
fs.writeFileSync(path.join(tmp, 'stellar', 'characters', 'current.json'), JSON.stringify({ id: 'deepseek', name: '测试角色' }), 'utf8');
process.env.DSH_HOME = tmp;
process.env.USERPROFILE = tmp;
process.env.STELLAR_DATA_DIR = path.join(tmp, 'stellar');

const schema = fs.readFileSync(path.join(ROOT, 'src', 'memory-db-schema.sql'), 'utf8');
const file = path.join(memDir, 'memory.db');
const db = new DatabaseSync(file);
db.exec(schema);
db.prepare("INSERT INTO meta(k,v) VALUES('schema_version','7')").run();
const now = Date.now();
const day = new Date(now).toISOString().slice(0, 10);
for (const [code, name, desc, sort] of [
  ['region_01', 'QQ聊天', 'QQ 私聊与群聊里发生过的事', 10],
  ['region_02', '好友爱看', 'QQ 空间好友爱看里刷到的内容', 20],
  ['region_03', 'B站', 'B站视频、评论、动态里看到的内容', 30],
  ['region_04', '小镇', '鱼缸小镇里发生的事', 40],
  ['region_05', '未归类', '暂时推不出属于哪个区的旧记忆', 90],
]) db.prepare('INSERT INTO memory_region(code,name,description,sort,enabled,created_at) VALUES(?,?,?,?,1,?)').run(code, name, desc, sort, now);
db.prepare('INSERT INTO memory_subject(id,region_id,kind,external_id,name,aliases,privacy,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)')
  .run('su_test', 'region_01', 'user', 'owner:3025145099', '柳畔微风', '["主人"]', 'private', now, now);
db.prepare('INSERT INTO topic(id,owner_id,conversation_key,day_key,title,summary,tier,importance,facets,sentiment,msg_count,started_at,ended_at,created_at,scope,region_id,subject_id,title_source,dreamed_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
  .run('tp_test', '3025145099', 'private:3025145099', day, '记忆页测试话题', '摘要', 'daily', 0, '[]', '', 2, now - 1000, now, now, 'direct', 'region_01', 'su_test', 'dream', now);
db.prepare('INSERT INTO memory_page(id,region_id,subject_id,title,body,links,sources,privacy,version,created_at,updated_at,updated_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
  .run('pg_test', 'region_01', 'su_test', '关于主人的记忆页', '她现在更愿意先看结论。', '["另一个页面"]', '[{"kind":"topic","id":"tp_test"}]', 'private', 2, now, now, 'dream');
db.prepare('INSERT INTO memory_scene(id,region_id,subject_id,title,kind,cues,summary,pattern,response_hint,privacy,status,confidence,activation,importance,connectivity,source,forget_level,created_at,updated_at,updated_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
  .run('sc_test', 'region_01', 'su_test', '情景测试', 'episode', '["记忆页","测试"]', '一次关于记忆页的经历。', '', '先给结论', 'private', 'active', 0.8, 1.2, 0.3, 1, 'manual', 0, now, now, 'manual');
db.prepare('INSERT INTO memory_scene(id,region_id,subject_id,title,kind,cues,summary,pattern,response_hint,privacy,status,confidence,activation,importance,connectivity,source,forget_level,created_at,updated_at,updated_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
  .run('sc_schema', 'region_01', 'su_test', '跨经历的模式', 'schema', '["先结论"]', '他焦虑时先要骨架。', '先问最担心什么', '', 'private', 'active', 0.7, 0.8, 0.5, 1, 'manual', 0, now, now, 'manual');
db.prepare('INSERT INTO memory_topic_scene(topic_id,scene_id,role,weight,created_at) VALUES(?,?,?,?,?)').run('tp_test', 'sc_test', 'member', 1, now);
db.prepare('INSERT INTO memory_scene_edge(id,from_scene_id,to_scene_id,kind,weight,evidence_topic_ids,note,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)')
  .run('se_test', 'sc_test', 'sc_schema', 'part_of', 0.6, '["tp_test"]', '', now, now);
db.prepare('INSERT INTO memory_scene_quote(scene_id,topic_id,seq,role,speaker,text,score,created_at) VALUES(?,?,?,?,?,?,?,?)')
  .run('sc_test', 'tp_test', 2, 'user', '柳畔微风', '以后记忆页先给我看结论。', 8.5, now);
db.prepare('INSERT INTO memory_retrieval_log(scene_id,conversation_key,owner_id,day_key,rank,score,source,used,credit,at) VALUES(?,?,?,?,?,?,?,?,?,?)')
  .run('sc_test', 'private:3025145099', '3025145099', day, 1, 0.91, 'wake', 0, 0, now);
db.prepare('INSERT INTO profile(owner_id, persona, detail, tags, source, confidence, msg_count, updated_at, edited_by) VALUES(?,?,?,?,?,?,?,?,?)')
  .run('3025145099', '喜欢先看结论', '沟通风格', '["直白"]', 'manual', 100, 3, now, 'panel');
db.prepare('INSERT INTO zone_note(zone, owner_id, day_key, text, items, source, at, region_id) VALUES(?,?,?,?,?,?,?,?)')
  .run('bili', 'self', day, '看了一个性能调优视频', '["BV1xx"]', 'tool', now, 'region_03');
db.prepare('INSERT INTO zone_note(zone, owner_id, day_key, text, items, source, at, region_id) VALUES(?,?,?,?,?,?,?,?)')
  .run('qzone', 'self', day, '好友发了一张猫咪照片', '[]', 'tool', now - 100, 'region_02');
db.prepare('INSERT INTO fact(owner_id, kind, label, text, privacy, weight, source, day_key, at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
  .run('3025145099', 'birthday', '生日', '10月1日', 'secret', 5, 'manual', day, now, now);
const fact2 = db.prepare('INSERT INTO fact(owner_id, kind, label, text, privacy, weight, source, day_key, at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
  .run('2493502782', 'like', '喜欢', '喜欢冰美式', 'normal', 3, 'manual', day, now - 50, now - 50);
db.prepare('INSERT INTO search_doc(ref_type, ref_id, owner_id, body, bigrams, at) VALUES(?,?,?,?,?,?)')
  .run('fact', String(fact2.lastInsertRowid), '2493502782', '喜欢：喜欢冰美式', '喜欢 欢： ：喜 冰美 美式', now - 50);
db.close();

const mod = await import(pathToFileURL(path.join(ROOT, '..', 'stellar-manager', 'lib', 'memory-db.js')).href);

let bad = 0;
function ok(cond, name, extra = '') {
  if (cond) console.log('  OK   ' + name + (extra ? ' — ' + extra : ''));
  else { bad++; console.log('  FAIL ' + name + (extra ? ' — ' + extra : '')); }
}

const ov = mod.buildMemoryDb();
ok(ov.ok === true, '概览读取成功');
ok(ov.stats.pages === 1, '概览带记忆页计数', String(ov.stats.pages));
ok(ov.stats.subjects === 1, '概览带主体计数', String(ov.stats.subjects));
ok(Array.isArray(ov.regions) && ov.regions.length === 5, '五个记忆区', String(ov.regions.length));
const r1 = ov.regions.find((r) => r.code === 'region_01');
ok(r1 && r1.name === 'QQ聊天' && r1.topics === 1 && r1.subjects === 1 && r1.pages === 1, 'QQ 区实时统计', r1 ? JSON.stringify(r1) : 'missing');
ok(ov.pages.length === 1 && ov.pages[0].title === '关于主人的记忆页', '主体页标题');
ok(ov.pages[0].subjectName === '柳畔微风' && ov.pages[0].regionName === 'QQ聊天', '主体页带人和区');
ok(Array.isArray(ov.pages[0].links) && ov.pages[0].links[0] === '另一个页面', 'links JSON 已解析');
ok(Array.isArray(ov.pages[0].sources) && ov.pages[0].sources[0].id === 'tp_test', 'sources JSON 已解析');
ok(ov.stats.scenes === 2 && ov.stats.sceneEdges === 1, '概览带情景与关联计数', JSON.stringify({ scenes: ov.stats.scenes, edges: ov.stats.sceneEdges }));
const sc = ov.scenes.find((x) => x.id === 'sc_test');
ok(sc && sc.kind === 'episode' && Array.isArray(sc.cues) && sc.cues[0] === '记忆页', '情景卡片带类型与线索');
ok(sc && sc.subjectName === '柳畔微风' && sc.regionName === 'QQ聊天' && sc.topicCount === 1 && sc.edgeCount === 1, '情景带人/区/话题/关联计数', sc ? JSON.stringify(sc) : 'missing');
ok(ov.scenes.some((x) => x.kind === 'schema' && x.title === '跨经历的模式'), '规律类情景单独可见');
ok(sc && sc.quotes.length === 1 && sc.quotes[0].text === '以后记忆页先给我看结论。' && sc.quotes[0].role === 'user', '情景卡片带原话快照', sc ? JSON.stringify(sc.quotes) : 'missing');
ok(ov.stats.sceneQuotes === 1, '概览带原话计数', String(ov.stats.sceneQuotes));
ok(ov.stats.retrievals === 1 && ov.stats.retrievalsUsed === 0, '概览带召回计数', JSON.stringify({ n: ov.stats.retrievals, used: ov.stats.retrievalsUsed }));
ok(ov.dream && ov.dream.backlog === 0 && ov.dream.undreamed === 0 && ov.dream.totalDaily === 1, '做梦积压：已整理的不算', JSON.stringify(ov.dream));
ok(ov.stats.dreamBacklog === 0, '概览带做梦积压计数', String(ov.stats.dreamBacklog));
ok(ov.retrievals && ov.retrievals.total === 1 && ov.retrievals.items[0].title === '情景测试', '召回台账带情景标题', JSON.stringify(ov.retrievals && ov.retrievals.items));
const fb = mod.feedbackRetrieval({ id: ov.retrievals.items[0].id, used: true });
ok(fb.ok === true && fb.credit === 0.04 && fb.delta === 0.04, '标记用上写 0.04 正反馈', JSON.stringify(fb));
const afterFb = mod.buildMemoryDb();
ok(afterFb.stats.retrievalsUsed === 1, '用上计数跟着变', String(afterFb.stats.retrievalsUsed));
ok(Math.abs(afterFb.scenes.find((x) => x.id === 'sc_test').activation - 1.24) < 1e-9, '正反馈加激活度', String(afterFb.scenes.find((x) => x.id === 'sc_test').activation));
const fb2 = mod.feedbackRetrieval({ id: ov.retrievals.items[0].id, used: false });
ok(fb2.ok === true && fb2.credit === 0 && fb2.delta === -0.04, '撤销把正反馈扣回', JSON.stringify(fb2));
const saved = await mod.saveScene({ id: 'sc_test', patch: { summary: '改过的摘要。' } });
ok(saved.ok === true, '面板可保存情景摘要', JSON.stringify(saved));
const after = mod.buildMemoryDb().scenes.find((x) => x.title === '情景测试');
ok(after && after.summary === '改过的摘要。' && after.updatedBy === 'manual', '保存后摘要与来源落库', after ? after.summary + '/' + after.updatedBy : 'missing');
// 真库重启前还是 v6：面板不能撞 no such table，要先给人话。
const raw = new DatabaseSync(file);
raw.prepare("UPDATE meta SET v = '6' WHERE k = 'schema_version'").run();
raw.close();
const blocked = await mod.saveScene({ id: after.id, patch: { summary: '不该写进去' } });
ok(blocked.ok === false && /重启/.test(String(blocked.message || '')), 'schema 6 时保存只提示重启', JSON.stringify(blocked));

const inRegion = mod.listTopics({ region: 'region_01', limit: 10 });
ok(inRegion.total === 1 && inRegion.items[0].regionName === 'QQ聊天', '按区过滤命中');
ok(inRegion.items[0].titleSource === 'dream', '标题来源透出');
const other = mod.listTopics({ region: 'region_03', limit: 10 });
ok(other.total === 0 && other.items.length === 0, '别的区不串');

const dq = await mod.runMemoryJob({ job: 'dream' });
ok(dq.ok === true && dq.queued === true && dq.job === 'dream' && /只跑做梦/.test(String(dq.note || '')), '立即做梦只排队、不顺手复核', JSON.stringify(dq));
ok(mod.pendingRequests().some((x) => x.job === 'dream'), '做梦请求落在队列里');
const unknown = await mod.runMemoryJob({ job: 'nope' });
ok(unknown.ok === false && /split \/ dream \/ review \/ profile/.test(String(unknown.message || '')), '未知作业给出可用清单');

const raw2 = new DatabaseSync(file);
raw2.prepare('INSERT INTO topic(id,owner_id,conversation_key,day_key,title,summary,tier,importance,facets,sentiment,msg_count,started_at,ended_at,created_at,scope,region_id,subject_id,title_source,dreamed_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
  .run('tp_undreamed', '3025145099', 'private:3025145099', day, '还没做梦的话题', '摘要', 'daily', 0, '[]', '', 2, now - 500, now, now, 'direct', 'region_01', 'su_test', 'auto', 0);
raw2.close();
const withBacklog = mod.buildMemoryDb();
ok(withBacklog.dream.backlog === 1 && withBacklog.dream.undreamed === 1 && withBacklog.dream.totalDaily === 2, '面板能看见等着做梦的原话', JSON.stringify(withBacklog.dream));
ok(withBacklog.stats.dreamBacklog === 1, '积压计数进概览统计');

// 2026-12-09：超过 7 天的未做梦原文会被 pruneWindow 兜底删掉，面板要单独报出来（atRisk）
const oldDay = new Date(now - 10 * 86400000).toISOString().slice(0, 10);
const rawRisk = new DatabaseSync(file);
rawRisk.prepare('INSERT INTO topic(id,owner_id,conversation_key,day_key,title,summary,tier,importance,facets,sentiment,msg_count,started_at,ended_at,created_at,scope,region_id,subject_id,title_source,dreamed_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
  .run('tp_atrisk', '3025145099', 'private:3025145099', oldDay, '十天前还没做梦的话题', '摘要', 'daily', 0, '[]', '', 2, now - 9 * 86400000, now - 9 * 86400000, now, 'direct', 'region_01', 'su_test', 'auto', 0);
rawRisk.close();
const withRisk = mod.buildMemoryDb();
ok(withRisk.dream.backlog === 2 && withRisk.dream.atRisk === 1, '面板能看见超过 7 天、快被兜底删掉的原文', JSON.stringify(withRisk.dream));

// 11 个与 stellar/src/memory-db.js 统一后的导出：契约、过滤、trash 导出与失败路径
ok(mod.ZONE_LABELS && mod.ZONE_LABELS.bili === 'B站' && mod.ZONE_LABELS.qzone === '好友爱看', 'ZONE_LABELS 统一导出');
ok(mod.FACT_KINDS && mod.FACT_KINDS.birthday === '生日' && mod.FACT_KINDS.note === '其他', 'FACT_KINDS 统一导出');
ok(mod.FACT_PRIVACY && mod.FACT_PRIVACY.normal === '公开' && mod.FACT_PRIVACY.secret === '机密', 'FACT_PRIVACY 统一导出');

const prof = mod.listProfiles();
ok(prof.ok === true && prof.items.length === 1 && prof.items[0].persona === '喜欢先看结论' && prof.items[0].tags[0] === '直白', 'listProfiles 委托核心并保留结构');

const zs = mod.zoneStats();
ok(zs.bili.total === 1 && zs.qzone.total === 1, 'zoneStats 委托核心统计', JSON.stringify(zs));
const znBili = mod.listZoneNotes({ zone: 'bili', limit: 10 });
ok(znBili.ok === true && znBili.total === 1 && znBili.rows[0].items[0] === 'BV1xx', 'listZoneNotes 委托核心并映射字段');
ok(mod.deleteZoneNote({ id: -1 }).ok === false, 'deleteZoneNote 非法 id 拒绝');
const dz = mod.deleteZoneNote({ id: znBili.rows[0].id });
ok(dz.ok === true && dz.exported && fs.existsSync(dz.exported), 'deleteZoneNote 导出 trash 并删除');
ok(mod.clearZoneNotes({ zone: 'invalid' }).ok === false, 'clearZoneNotes 非法 zone 拒绝');
const cz = mod.clearZoneNotes({ zone: 'qzone' });
ok(cz.ok === true && cz.deleted === 1 && cz.exported && fs.existsSync(cz.exported), 'clearZoneNotes 导出 trash 并清空');

const fsStats = mod.factStats();
ok(fsStats.total === 2 && fsStats.secret === 1 && fsStats.owners === 2, 'factStats 委托核心并保留统计口径', JSON.stringify(fsStats));
const secretFacts = mod.listFacts({ privacy: 'secret', limit: 10 });
ok(secretFacts.ok === true && secretFacts.total === 1 && secretFacts.rows[0].kindLabel === '生日', 'listFacts 仅按 privacy 过滤有效');
const allFacts = mod.listFacts({ limit: 10 });
ok(allFacts.ok === true && allFacts.total === 2, 'listFacts 全量读取');
const targetFact = allFacts.rows.find((f) => f.ownerId === '2493502782');
ok(mod.deleteFact({ id: 0 }).ok === false, 'deleteFact 非法 id 拒绝');
const df = mod.deleteFact({ id: targetFact.id });
ok(df.ok === true && df.exported && fs.existsSync(df.exported), 'deleteFact 导出 trash 并删除');
const raw3 = new DatabaseSync(file);
const orphanDoc = raw3.prepare("SELECT COUNT(*) AS n FROM search_doc WHERE ref_type = 'fact' AND ref_id = ?").get(String(targetFact.id));
raw3.close();
ok(Number(orphanDoc && orphanDoc.n) === 0, 'deleteFact 同步清理 search_doc 索引');

fs.rmSync(tmp, { recursive: true, force: true });
console.log(bad ? '\n' + bad + ' FAILED' : '\n0 FAILED');
process.exitCode = bad ? 1 : 0;
