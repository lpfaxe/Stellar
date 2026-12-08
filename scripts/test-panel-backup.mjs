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
  .run('tp_backup', '3025145051', 'private:3025145051', day, '备份前的话题', '摘要', 'daily', 0, '[]', '', 1, now, now, now, 'direct');
db.prepare("INSERT INTO search_doc(ref_type,ref_id,owner_id,body,bigrams,at) VALUES('topic','tp_backup','3025145051','备份前的话题','备份',?)").run(now);
db.close();
fs.writeFileSync(path.join(surf, 'notepad', 'index.json'), JSON.stringify({ version: 1, notes: [{ id: 'n1', title: '旧模板', file: 'n1.md', chars: 3, createdAt: now, updatedAt: now, tags: [] }] }), 'utf8');
fs.writeFileSync(path.join(noteDir, 'n1.md'), '旧模板', 'utf8');

const mod = await import(pathToFileURL(path.join(ROOT, '..', 'stellar-manager', 'lib', 'backup.js')).href);
const cryptoMod = await import(pathToFileURL(path.join(ROOT, '..', 'stellar-manager', 'lib', 'backup-crypto.js')).href);

function unpackBackup(name) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-backup-view-'));
  cryptoMod.extractArchive({ archive: cryptoMod.archivePath(path.join(surf, 'backups', name)), outDir: out, password: cryptoMod.backupPassword() });
  return out;
}

let bad = 0;
function ok(cond, name, extra = '') {
  if (cond) console.log('  OK   ' + name + (extra ? ' — ' + extra : ''));
  else { bad++; console.log('  FAIL ' + name + (extra ? ' — ' + extra : '')); }
}

const made = mod.createBackup({ by: 'test', keep: 10 });
ok(made.ok === true && made.bytes > 0, '备份成功且体积大于 0', JSON.stringify(made));
ok(made.ok && made.encrypted === true && fs.existsSync(cryptoMod.archivePath(path.join(surf, 'backups', made.name))), '备份是加密包');
ok(made.ok && !fs.existsSync(path.join(surf, 'backups', made.name, 'memory.db')), '备份目录不留明文 memory.db');
const view = made.ok ? unpackBackup(made.name) : '';
ok(Boolean(view) && fs.existsSync(path.join(view, 'memory.db')), '加密包里有 memory.db');
ok(Boolean(view) && fs.existsSync(path.join(view, 'notepad', 'notes', 'n1.md')), '加密包里有记事本');
if (view) fs.rmSync(view, { recursive: true, force: true });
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
// 加密包不能原地改：解出来改 schema，再重新打回去。
const bakDir = unpackBackup(made.name);
const bakDb = path.join(bakDir, 'memory.db');
let b = new DatabaseSync(bakDb);
b.prepare("UPDATE meta SET v = '6' WHERE k = 'schema_version'").run();
b.close();
fs.rmSync(cryptoMod.archivePath(path.join(surf, 'backups', made.name)), { force: true });
cryptoMod.archiveFiles({ cwd: bakDir, files: ['memory.db', 'notepad'], archive: cryptoMod.archivePath(path.join(surf, 'backups', made.name)), password: cryptoMod.backupPassword() });
fs.rmSync(bakDir, { recursive: true, force: true });
const refused = mod.restoreBackup({ name: made.name, by: 'test' });
ok(refused.ok === false && /schema/.test(String(refused.message || '')), 'schema 不一致拒绝恢复', JSON.stringify(refused));
check = new DatabaseSync(live, { readOnly: true });
const still = check.prepare("SELECT title FROM topic WHERE id = 'tp_backup'").get().title;
check.close();
ok(still === '备份前的话题', '拒绝后当前库原样', still);

const badName = mod.restoreBackup({ name: '../' + made.name, by: 'test' });
ok(badName.ok === false, '备份名不能穿目录', JSON.stringify(badName));

// 每日自动备份：开启后到点做一份，当天只做一次；关掉后下一次不再做。
const autoOn = mod.setAutoBackup({ enabled: true, at: '00:00', by: 'test' });
ok(autoOn.enabled === true && autoOn.nextAt, '自动备份能开启', JSON.stringify(autoOn));
const autoMade = mod.runAutoBackupIfDue({ now: new Date() });
ok(autoMade.created === true && String(autoMade.name).indexOf('memory-auto-') === 0, '到点自动备份一份', JSON.stringify(autoMade));
ok(fs.existsSync(path.join(surf, 'backups', autoMade.name, 'meta.json')), '自动备份有 meta.json');
const autoMeta = JSON.parse(fs.readFileSync(path.join(surf, 'backups', autoMade.name, 'meta.json'), 'utf8'));
ok(autoMeta.auto === true && autoMeta.by === 'auto', '自动备份在 meta 里标了 auto');
const autoAgain = mod.runAutoBackupIfDue({ now: new Date() });
ok(autoAgain.skipped === 'done', '同一天第二次跳过', JSON.stringify(autoAgain));

// 自动备份只留最新一份：新的一份做成后，旧的 auto 删掉；手动备份不受影响。
const manualKept = mod.createBackup({ by: 'test', keep: 10 });
ok(manualKept.ok === true, '手动备份能另存一份', JSON.stringify(manualKept));
const auto2 = mod.createBackup({ by: 'auto' });
ok(auto2.ok === true && auto2.name !== autoMade.name, '新自动备份不会和旧备份撞名', JSON.stringify(auto2));
const autoNames = mod.listBackups().items.filter((x) => x.auto).map((x) => x.name);
ok(autoNames.length === 1 && autoNames[0] === auto2.name, '自动备份只剩最新一份', autoNames.join(','));
ok(!fs.existsSync(path.join(surf, 'backups', autoMade.name)), '前一天的自动备份已删除');
ok(fs.existsSync(path.join(surf, 'backups', manualKept.name)), '手动备份没有被自动轮转删掉');

const autoOff = mod.setAutoBackup({ enabled: false, by: 'test' });
ok(autoOff.enabled === false, '自动备份能关掉', JSON.stringify(autoOff));
const autoOffRun = mod.runAutoBackupIfDue({ now: new Date(Date.now() + 86400000) });
ok(autoOffRun.skipped === 'disabled', '关掉后到点也不做', JSON.stringify(autoOffRun));

// 删除：正常删、重复删、穿目录、没有 meta 的目录都要挡住。
const del = mod.deleteBackup({ name: made.name, by: 'test' });
ok(del.ok === true && del.name === made.name, '删除备份成功', JSON.stringify(del));
ok(!fs.existsSync(path.join(surf, 'backups', made.name)), '删除后目录真的没了');
const delAgain = mod.deleteBackup({ name: made.name, by: 'test' });
ok(delAgain.ok === false, '重复删除失败');
const delBad = mod.deleteBackup({ name: '../' + autoMade.name, by: 'test' });
ok(delBad.ok === false, '删除也要挡住穿目录');
const delColon = mod.deleteBackup({ name: 'C:memory-auto', by: 'test' });
ok(delColon.ok === false, '删除也要挡住盘符名');
fs.mkdirSync(path.join(surf, 'backups', 'not-a-backup'), { recursive: true });
const delNoMeta = mod.deleteBackup({ name: 'not-a-backup', by: 'test' });
ok(delNoMeta.ok === false, '没有 meta.json 的目录不删');
fs.rmSync(path.join(surf, 'backups', 'not-a-backup'), { recursive: true, force: true });

// 面板接线：开关、删除按钮、两个新接口、自动检查定时器都要真的在。
const panelRoot = path.join(ROOT, '..', 'stellar-manager');
const htmlSrc = fs.readFileSync(path.join(panelRoot, 'public', 'index.html'), 'utf8');
const bkSrc = fs.readFileSync(path.join(panelRoot, 'public', 'js', 'backup.js'), 'utf8');
const cssSrc = fs.readFileSync(path.join(panelRoot, 'public', 'style.css'), 'utf8');
const serverSrc = fs.readFileSync(path.join(panelRoot, 'server.mjs'), 'utf8');
ok(htmlSrc.includes('id="backupAutoEnabled"') && htmlSrc.includes('id="backupAutoHint"'), '面板有自动备份开关');
ok(htmlSrc.includes('保存今天的备份') && htmlSrc.includes('只留最新一份'), '面板写明手动当天备份 + 自动只留一份');
ok(bkSrc.includes('/api/backup/delete') && bkSrc.includes('bkDelete'), '面板删除按钮接了接口');
ok(bkSrc.includes('bkDelCheck') && bkSrc.includes('bkConfirmDelete') && bkSrc.includes('startedAt'), '删除是 3 秒倒计时 + 勾选确认');
ok(!bkSrc.includes('要删除请输入备份名'), '删除不再要求输入备份名');
ok(bkSrc.includes('/api/backup/auto') && bkSrc.includes('bkSetAuto'), '面板开关接了接口');
ok(cssSrc.includes('.backup-actions') && cssSrc.includes('.backup-badge') && cssSrc.includes('.backup-del-confirm'), '面板有删除/自动标记/行内确认样式');
ok(serverSrc.includes("url.pathname === '/api/backup/delete'") && serverSrc.includes("url.pathname === '/api/backup/auto'"), '服务端有两个新接口');
ok(serverSrc.includes('tickBackupAuto') && serverSrc.includes('runAutoBackupIfDue'), '服务端有自动备份定时检查');

fs.rmSync(tmp, { recursive: true, force: true });
console.log(bad ? '\n' + bad + ' FAILED' : '\n0 FAILED');
process.exitCode = bad ? 1 : 0;
