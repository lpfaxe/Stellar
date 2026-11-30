/**
 * 备份 / 恢复契约（P0，2026-11-30）。
 *
 * 钉住：
 *  1. 备份是 memory.db 的一致性快照 + notepad 整目录；
 *  2. 恢复是逻辑恢复（不换主文件），备份里的话题/页/记事本要回来；
 *  3. schema 版本不一致必须拒绝，且当前库不能被改；
 *  4. 备份名不能穿目录。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-panel-backup-'));
const surf = path.join(tmp, 'stellar');
const memDir = path.join(surf, 'characters', 'deepseek', 'memory');
const noteDir = path.join(surf, 'notepad', 'notes');
fs.mkdirSync(memDir, { recursive: true });
fs.mkdirSync(noteDir, { recursive: true });
fs.mkdirSync(path.join(surf, 'state'), { recursive: true });
fs.writeFileSync(path.join(surf, 'characters', 'current.json'), JSON.stringify({ id: 'deepseek', name: '测试角色' }), 'utf8');
process.env.DSH_HOME = tmp;
process.env.USERPROFILE = tmp;
process.env.STELLAR_DATA_DIR = surf;

const schema = fs.readFileSync(path.join(ROOT, 'src', 'memory-db-schema.sql'), 'utf8');
const live = path.join(memDir, 'memory.db');
const db = new DatabaseSync(live);
db.exec(schema);
db.prepare("INSERT INTO meta(k,v) VALUES('schema_version','7')").run();
db.prepare("INSERT INTO meta(k,v) VALUES('probe','before')").run();
const now = Date.now();
const day = new Date(now).toISOString().slice(0, 10);
db.prepare("INSERT INTO topic(id,owner_id,conversation_key,day_key,title,summary,tier,importance,facets,sentiment,msg_count,started_at,ended_at,created_at,scope) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
  .run('tp_backup', '1000000007', 'private:1000000007', day, '备份前的话题', '摘要', 'daily', 0, '[]', '', 1, now, now, now, 'direct');
db.prepare("INSERT INTO search_doc(ref_type,ref_id,owner_id,body,bigrams,at) VALUES('topic','tp_backup','1000000007','备份前的话题','备份',?)").run(now);
db.close();
fs.writeFileSync(path.join(surf, 'notepad', 'index.json'), JSON.stringify({ version: 1, notes: [{ id: 'n1', title: '旧模板', file: 'n1.md', chars: 3, createdAt: now, updatedAt: now, tags: [] }] }), 'utf8');
fs.writeFileSync(path.join(noteDir, 'n1.md'), '旧模板', 'utf8');

const mod = await import(pathToFileURL(path.join(ROOT, '..', 'stellar-manager', 'lib', 'backup.js')).href);

let bad = 0;
function ok(cond, name, extra = '') {
  if (cond) console.log('  OK   ' + name + (extra ? ' — ' + extra : ''));
  else { bad++; console.log('  FAIL ' + name + (extra ? ' — ' + extra : '')); }
}

const made = mod.createBackup({ by: 'test', keep: 10 });
ok(made.ok === true && made.bytes > 0, '备份成功且体积大于 0', JSON.stringify(made));
ok(fs.existsSync(path.join(surf, 'backups', made.name, 'memory.db')), '备份里有一致性 memory.db');
ok(fs.existsSync(path.join(surf, 'backups', made.name, 'notepad', 'notes', 'n1.md')), '备份里有记事本');
const list = mod.listBackups();
ok(list.ok === true && list.count === 1 && list.items[0].name === made.name, '列表能看到这份备份', JSON.stringify(list.items.map((x) => x.name)));

// 改掉当前库和记事本，再从备份恢复。
let mut = new DatabaseSync(live);
mut.prepare("UPDATE topic SET title = '被改坏的话题' WHERE id = 'tp_backup'").run();
mut.close();
fs.writeFileSync(path.join(noteDir, 'n1.md'), '被改坏', 'utf8');

const restored = mod.restoreBackup({ name: made.name, by: 'test' });
ok(restored.ok === true, '恢复成功', JSON.stringify(restored));
let check = new DatabaseSync(live, { readOnly: true });
const title = check.prepare("SELECT title FROM topic WHERE id = 'tp_backup'").get().title;
const metaProbe = check.prepare("SELECT v FROM meta WHERE k = 'probe'").get().v;
check.close();
ok(title === '备份前的话题', '记忆库回到备份时刻', title);
ok(metaProbe === 'before', 'meta 一起恢复', metaProbe);
ok(fs.readFileSync(path.join(noteDir, 'n1.md'), 'utf8') === '旧模板', '记事本回到备份时刻');
const before = fs.readdirSync(surf).filter((x) => x.startsWith('notepad.before-restore-'));
ok(before.length === 1, '恢复前旧记事本留了底', before.join(','));

// schema 不一致：把备份库改成 v6，恢复必须拒绝，当前话题不能被清空。
const bakDb = path.join(surf, 'backups', made.name, 'memory.db');
let b = new DatabaseSync(bakDb);
b.prepare("UPDATE meta SET v = '6' WHERE k = 'schema_version'").run();
b.close();
const refused = mod.restoreBackup({ name: made.name, by: 'test' });
ok(refused.ok === false && /schema/.test(String(refused.message || '')), 'schema 不一致拒绝恢复', JSON.stringify(refused));
check = new DatabaseSync(live, { readOnly: true });
const still = check.prepare("SELECT title FROM topic WHERE id = 'tp_backup'").get().title;
check.close();
ok(still === '备份前的话题', '拒绝后当前库原样', still);

const badName = mod.restoreBackup({ name: '../' + made.name, by: 'test' });
ok(badName.ok === false, '备份名不能穿目录', JSON.stringify(badName));

fs.rmSync(tmp, { recursive: true, force: true });
console.log(bad ? '\n' + bad + ' FAILED' : '\n0 FAILED');
process.exitCode = bad ? 1 : 0;
