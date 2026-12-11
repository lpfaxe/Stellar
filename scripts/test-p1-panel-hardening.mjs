/**
 * P1 第3/4波：控制台启动不再硬依赖插件源码、通讯录读改写加锁、上传/请求体结构化失败、
 * 忘记记忆真的生效、token 账本合并落盘。
 *
 * 全部在临时 DSH_HOME 里跑，不碰真实记忆卡/联系人/账本。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-p1-panel-'));
const surf = path.join(tmp, 'stellar');
const roleDir = path.join(surf, 'characters', 'deepseek', 'memory');
fs.mkdirSync(roleDir, { recursive: true });
fs.mkdirSync(path.join(surf, 'state'), { recursive: true });
fs.writeFileSync(path.join(surf, 'characters', 'current.json'), JSON.stringify({ id: 'deepseek', name: '测试角色' }), 'utf8');
fs.writeFileSync(path.join(roleDir, 'memory-card.json'), JSON.stringify({
  records: [
    { id: 'm1', text: '主人喜欢先看结论。', title: '偏好', importance: 70, createdAt: new Date().toISOString() },
    { id: 'm2', text: '主人今天提到要早睡。', title: '近况', importance: 30, createdAt: new Date().toISOString() }
  ],
  stats: {},
  meta: {},
  alerts: {}
}), 'utf8');
process.env.DSH_HOME = tmp;
process.env.USERPROFILE = tmp;
process.env.HOME = tmp;
process.env.STELLAR_DATA_DIR = surf;

let bad = 0;
function ok(cond, name, extra = '') {
  if (cond) console.log('  OK   ' + name + (extra ? ' — ' + extra : ''));
  else { bad++; console.log('  FAIL ' + name + (extra ? ' — ' + extra : '')); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── 1. 启动不再硬依赖插件源码：util/status/memory 都是惰性加载 ──────────────
const utilSrc = fs.readFileSync(path.join(ROOT, '..', 'stellar-manager', 'lib', 'util.js'), 'utf8');
const statusSrc = fs.readFileSync(path.join(ROOT, '..', 'stellar-manager', 'lib', 'status.js'), 'utf8');
const memorySrc = fs.readFileSync(path.join(ROOT, '..', 'stellar-manager', 'lib', 'memory.js'), 'utf8');
ok(!/await pluginImport\(/.test(utilSrc), 'util.js 没有顶层 await pluginImport');
ok(!/await pluginImport\(/.test(statusSrc), 'status.js 没有顶层 await pluginImport');
ok(!/await pluginImport\(/.test(memorySrc), 'memory.js 没有顶层 await pluginImport');
ok(/from ['"]\.\/state-acl\.js['"]/.test(utilSrc), 'util.js 走可降级的 state-acl 包装');
ok(/PLUGIN_SOURCE_UNAVAILABLE/.test(statusSrc), '急停读不到源码时给结构化错误');

const acl = await import(pathToFileURL(path.join(ROOT, '..', 'stellar-manager', 'lib', 'state-acl.js')).href);
const aclFile = path.join(tmp, 'acl-test.txt');
fs.writeFileSync(aclFile, 'x', 'utf8');
const first = acl.hardenSensitiveFile(aclFile);
ok(first && first.ok === true, 'state-acl 未就绪也不抛', JSON.stringify(first));
let st = acl.stateAclStatus();
ok(st.loading === true || st.ready === true, 'state-acl 状态可读', JSON.stringify(st));
for (let i = 0; i < 50 && !acl.stateAclStatus().ready; i++) await sleep(20);
st = acl.stateAclStatus();
ok(st.ready === true && !st.error, '插件源码可读时 state-acl 自动就绪', JSON.stringify(st));
await sleep(30);
ok(acl.stateAclStatus().pending === 0, '排队中的文件在就绪后补收紧', JSON.stringify(acl.stateAclStatus()));

// ── 2. 跨进程写锁（面板自实现，协议与 state-store 一致）────────────────────
const util = await import(pathToFileURL(path.join(ROOT, '..', 'stellar-manager', 'lib', 'util.js')).href);
const lockTarget = path.join(tmp, 'friends.json');
const lockPath = lockTarget + '.write.lock';
let release;
const held = util.withWriteLock(lockTarget, async () => {
  await new Promise((resolve) => { release = resolve; });
  return 'held';
});
await sleep(40);
await assert.rejects(
  () => util.withWriteLock(lockTarget, () => 'second', { timeoutMs: 120 }),
  (err) => err && err.code === 'STATE_LOCK_TIMEOUT' && /删掉同目录/.test(String(err.hint || '')),
  '并发写锁超时给出 STATE_LOCK_TIMEOUT 与 hint'
);
release();
ok(await held === 'held', '锁内异步函数正常返回');
ok(!fs.existsSync(lockPath), '正常释放后锁文件消失');

const staleAt = new Date(Date.now() - 120000);
fs.writeFileSync(lockPath, 'stale-token', 'utf8');
fs.utimesSync(lockPath, staleAt, staleAt);
const recovered = await util.withWriteLock(lockTarget, () => 'recovered', { timeoutMs: 300, staleMs: 30000 });
ok(recovered === 'recovered', '过期锁能被回收（不会永久卡住）');
ok(!fs.existsSync(lockPath), '回收后锁文件清理');

const replaced = await util.withWriteLock(lockTarget, () => {
  fs.writeFileSync(lockPath, 'other-process-token', 'utf8');
  return 'replaced';
});
ok(replaced === 'replaced', '锁内正常返回');
ok(fs.existsSync(lockPath) && fs.readFileSync(lockPath, 'utf8') === 'other-process-token', '别人换上的锁不会被误删');

// 通讯录三个写入口都必须加锁（静态钉住，防止回退）
const contactsSrc = fs.readFileSync(path.join(ROOT, '..', 'stellar-manager', 'lib', 'contacts.js'), 'utf8');
ok((contactsSrc.match(/withWriteLock\(FRIENDS_FILE/g) || []).length >= 3, '同步/保存/白名单三处都走 withWriteLock');
const serverSrc = fs.readFileSync(path.join(ROOT, '..', 'stellar-manager', 'server.mjs'), 'utf8');
ok(/await saveContacts\(/.test(serverSrc), '面板保存通讯录等待落盘结果');
ok(/api\/memory\/forget[\s\S]{0,1200}PLUGIN_SOURCE_UNAVAILABLE/.test(serverSrc), '忘记记忆源码缺失时返回结构化错误，不是挂住请求');

// ── 3. 上传：超限 413、无半截文件、请求体坏 JSON 不再当空对象 ────────────────
const files = await import(pathToFileURL(path.join(ROOT, '..', 'stellar-manager', 'lib', 'files.js')).href);
const declared = Readable.from([Buffer.alloc(20, 1)]);
declared.headers = { 'content-length': '20' };
const tooBig = await files.saveStream('toolarge.txt', declared, { maxBytes: 10 });
ok(tooBig.ok === false && tooBig.code === 'FILE_TOO_LARGE' && tooBig.status === 413 && /上限/.test(tooBig.message), '声明长度超限直接 413 + 结构化 code', JSON.stringify(tooBig));

const streamed = Readable.from([Buffer.alloc(8, 1), Buffer.alloc(8, 2)]);
streamed.headers = {};
const overflow = await files.saveStream('overflow.txt', streamed, { maxBytes: 10 });
ok(overflow.ok === false && overflow.code === 'FILE_TOO_LARGE' && overflow.status === 413, '未知长度流式超限也 413，不会存半截', JSON.stringify(overflow));

const good = Readable.from([Buffer.from('hello')]);
good.headers = { 'content-length': '5' };
const saved = await files.saveStream('hello.txt', good, { maxBytes: 1024 });
ok(saved.ok === true && saved.bytes === 5, '正常小文件仍能保存', JSON.stringify(saved));
ok(/REQUEST_TOO_LARGE/.test(serverSrc) && /INVALID_JSON/.test(serverSrc), 'readJsonBody 对超限/坏 JSON 给出结构化错误');
ok(/Number\(r\.status\) \|\| 400/.test(serverSrc), '上传路由保留 413 而不是一律 400');

// ── 4. 忘记记忆：真的从记忆卡移除（不再写无人消费的请求文件）─────────────────
const mem = await import(pathToFileURL(path.join(ROOT, '..', 'stellar-manager', 'lib', 'memory.js')).href);
ok(!/MEMORY_REQUEST/.test(memorySrc) && !/atomicWriteJson\(MEMORY_REQUEST/.test(memorySrc), 'queueMemoryForget 不再写无人消费的 memory-request.json');
const forget = await mem.queueMemoryForget('m1');
ok(forget.ok === true && forget.removed === true, '忘记一条记忆成功', JSON.stringify(forget));
const cardAfter = JSON.parse(fs.readFileSync(path.join(roleDir, 'memory-card.json'), 'utf8'));
ok(!cardAfter.records.some((r) => String(r.id) === 'm1'), '记忆卡里这条已经没了');
ok(cardAfter.records.some((r) => String(r.id) === 'm2'), '别的记忆没被动');
ok(Number(cardAfter.stats.forgotten) >= 1, '遗忘计数 +1', String(cardAfter.stats.forgotten));
const missing = await mem.queueMemoryForget('m1');
ok(missing.ok === false && missing.code === 'MEMORY_NOT_FOUND' && /刷新/.test(String(missing.hint || '')), '重复忘记给结构化失败与下一步', JSON.stringify(missing));

// ── 5. token 账本：合并落盘、flush/compact/reset 都不丢数据 ──────────────────
const { createTokenLedger } = await import(pathToFileURL(path.join(ROOT, 'src', 'token-ledger.js')).href);
const ledgerFile = path.join(tmp, 'token-usage.jsonl');
const ledger = createTokenLedger({ file: ledgerFile });
const ev = (seq, turn) => ({ type: 'assistant/message', seq, time: Date.now(), data: { turn, step: 1, usage: { inputTokens: 10, outputTokens: 1 } } });
for (let i = 1; i <= 3; i++) ledger.ingestEvent({ sessionId: 's1', event: ev(i, i) });
ok(typeof ledger.flush === 'function', '账本暴露 flush');
ok(ledger.flush() === true, 'flush 成功');
const linesAfterFlush = fs.readFileSync(ledgerFile, 'utf8').split('\n').filter(Boolean).length;
ok(linesAfterFlush === 3, '三条采样合并写入三行', String(linesAfterFlush));
ok(ledger.stats().journalLines === 3, 'journalLines 按实际落盘行数计', String(ledger.stats().journalLines));

ledger.ingestEvent({ sessionId: 's1', event: ev(4, 4) });
ok(ledger.compact() === true, 'compact 先把待写队列刷盘再重写');
const reloaded = createTokenLedger({ file: ledgerFile });
ok(reloaded.stats().samples === 4, 'compact 没丢掉还没到定时器的采样', String(reloaded.stats().samples));

ledger.reset();
ok(fs.readFileSync(ledgerFile, 'utf8') === '' && ledger.stats().journalLines === 0, 'reset 清空磁盘与行数');
ledger.ingestEvent({ sessionId: 's1', event: ev(5, 5) });
ledger.flush();
ok(createTokenLedger({ file: ledgerFile }).stats().samples === 1, 'reset 后还能继续记账');

// 真进程退出：最后一条还没到 200ms 定时器，也必须靠 exit 钩子写进去。
const exitFile = path.join(tmp, 'token-exit.jsonl');
const script = [
  "import('" + pathToFileURL(path.join(ROOT, 'src', 'token-ledger.js')).href + "').then(({ createTokenLedger }) => {",
  "  const l = createTokenLedger({ file: " + JSON.stringify(exitFile) + " });",
  "  l.ingestEvent({ sessionId: 'exit', event: { type: 'assistant/message', seq: 1, time: Date.now(), data: { turn: 1, step: 1, usage: { inputTokens: 7, outputTokens: 1 } } } });",
  "  process.exit(0);",
  "});"
].join('\n');
const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', timeout: 10000 });
ok(child.status === 0, '子进程正常退出', String(child.stderr || '').slice(0, 200));
ok(fs.existsSync(exitFile) && fs.readFileSync(exitFile, 'utf8').trim().split('\n').length === 1, '进程退出前把队列刷盘');

fs.rmSync(tmp, { recursive: true, force: true });
console.log(bad ? '\n' + bad + ' FAILED' : '\nP1 panel hardening: all checks passed');
process.exitCode = bad ? 1 : 0;
