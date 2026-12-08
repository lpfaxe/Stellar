import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-opt-'));
const prevDshHome = process.env.DSH_HOME;
process.env.DSH_HOME = root;

const facts = await import('../src/memory-facts.js');
const dbMod = await import('../src/memory-db.js');
const worker = await import('../src/memory-worker.js');
const safeFetch = await import('../src/safe-fetch.js');
const { createBillingService } = await import('../plugins/stellar/lib/billing.js');
const { servePublic } = await import('../../stellar-manager/lib/static.js');

const dbFile = path.join(root, 'mem', 'memory.db');
const db = dbMod.openDb({ file: dbFile });

test.after(() => {
  try { dbMod.closeDb({ file: dbFile }); } catch {}
  if (prevDshHome === undefined) delete process.env.DSH_HOME;
  else process.env.DSH_HOME = prevDshHome;
  try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
});

test('extractFacts: 亲属防误抽 / 过去时反转 / 多槽位 / 农历 / 噪声过滤', () => {
  assert.deepEqual(facts.extractFacts('我妈对海鲜过敏'), []);
  assert.deepEqual(facts.extractFacts('室友住在杭州西湖区'), []);
  assert.deepEqual(facts.extractFacts('以前很喜欢喝奶茶，现在早就戒了'), []);
  assert.deepEqual(facts.extractFacts('爱死你了哈哈哈哈'), []);

  const allergy = facts.extractFacts('我对花粉和海鲜都过敏');
  assert.equal(allergy.length, 2);
  assert.deepEqual(allergy.map((f) => f.label), ['过敏:花粉', '过敏:海鲜']);

  const lunar = facts.extractFacts('我生日是农历五月十五');
  assert.equal(lunar.length, 1);
  assert.equal(lunar[0].kind, 'birthday');
  assert.equal(lunar[0].text, '生日是农历五月十五');

  const mix = facts.extractFacts('我不吃香菜，但吃亏就算了');
  assert.equal(mix.length, 1);
  assert.equal(mix[0].kind, 'dislike');
  assert.equal(mix[0].text, '不吃香菜');
});

test('记忆库: 群聊按 speaker_id 归属 / search_doc 防隐私泄漏 / 两字多词命中 / 空清理不写 1B / 虚拟设备过滤', () => {
  const now = Date.now();
  const groupKey = 'group:999000111';
  dbMod.append({ db: dbFile, conversationKey: groupKey, ownerId: groupKey, speakerId: '10001', speakerName: '甲', role: 'user', text: '我生日是3月9日，不喜欢折腾', at: now });
  dbMod.append({ db: dbFile, conversationKey: groupKey, ownerId: groupKey, speakerId: '10002', speakerName: '乙', role: 'user', text: '我最喜欢猫咪和咖啡', at: now + 1000 });
  const ext = worker.backfillFacts({ db });
  assert.equal(ext.ok, true);
  assert.equal(dbMod.listFacts({ ownerId: groupKey, db }).length, 0, '群号本身不能挂任何个人事实');
  const f10001 = dbMod.listFacts({ ownerId: '10001', db });
  assert.ok(f10001.some((f) => f.kind === 'birthday' && f.text.includes('3月9日')));
  assert.ok(dbMod.listFacts({ ownerId: '10002', db }).some((f) => f.kind === 'like' && f.text.includes('猫咪')));

  // privacy enforcement on search_doc when audience='other'
  const normalFact = dbMod.upsertFact({ db, ownerId: '10001', kind: 'like', label: '喜欢:羽毛球', text: '喜欢打羽毛球', privacy: 'normal', weight: 3 });
  assert.ok(normalFact.ok);
  const pubHits = dbMod.search({ q: '羽毛球', ownerId: '10001', scope: 'all', audience: 'other', db });
  assert.ok(pubHits.some((r) => r.ref_type === 'fact' && r.body.includes('羽毛球')));
  const privHits = dbMod.search({ q: '3月9日', ownerId: '10001', scope: 'all', audience: 'other', db });
  assert.equal(privHits.some((r) => r.ref_type === 'fact'), false, 'non-owner 视图不得经 search_doc 泄漏 private 事实');
  const ownerHits = dbMod.search({ q: '3月9日', ownerId: '10001', scope: 'owner', ownerQQ: '10001', audience: 'owner', db });
  assert.ok(ownerHits.some((r) => r.ref_type === 'fact' && r.body.includes('3月9日')));

  // 2-char multi-word Chinese search
  dbMod.insertFragment({ ownerId: '10001', day: '2026-12-07', text: '晚上改完论文准备投稿期刊', facet: '学习', weight: 3, at: now, db });
  const hit2x2 = dbMod.search({ q: '论文 投稿？', ownerId: '10001', audience: 'owner', db });
  assert.ok(hit2x2.some((r) => r.body.includes('论文') && r.body.includes('投稿')));

  // empty pruneWindow must NOT write empty trash file
  const trashDir = path.join(root, 'empty-trash-check');
  const pr = dbMod.pruneWindow({ targetDay: '2020-01-01', trashDir, db });
  assert.equal(pr.ok, true);
  assert.equal(pr.exported, '');
  assert.equal(fs.existsSync(trashDir), false);

  // syncFriendFacts excludes virtual devices and selfId and cleans stale rows
  dbMod.upsertFact({ db, ownerId: '88888888', kind: 'nickname', label: '备注名', text: '你平时叫他「我的手机」', privacy: 'normal', weight: 4, source: 'friends' });
  const syncRes = dbMod.syncFriendFacts({
    db,
    selfId: '2601728971',
    people: [
      { uin: '2601728971', remark: '自己', nickname: 'Vela' },
      { uin: '88888888', remark: '我的手机', nickname: '我的手机' },
      { uin: '99999999', remark: '文件传输助手', nickname: '文件传输助手' },
      { uin: '77777777', remark: '小搭档', nickname: 'A' },
    ],
  });
  assert.equal(syncRes.written, 1);
  assert.equal(syncRes.skipped, 3);
  assert.equal(dbMod.listFacts({ ownerId: '88888888', db }).length, 0);
  assert.equal(dbMod.listFacts({ ownerId: '77777777', db }).length, 1);
});

test('safe-fetch: TUN Fake-IP 工具判定与裸 IP 依然拦截', async () => {
  assert.equal(safeFetch.isTunFakeIp('198.18.0.1'), true);
  assert.equal(safeFetch.isTunFakeIp('198.19.255.254'), true);
  assert.equal(safeFetch.isTunFakeIp('2001:2::1'), true);
  assert.equal(safeFetch.isTunFakeIp('192.168.1.1'), false);
  assert.equal(safeFetch.isLikelyPublicDomain('api.example.com'), true);
  assert.equal(safeFetch.isLikelyPublicDomain('localhost'), false);
  assert.equal(safeFetch.isLikelyPublicDomain('printer.local'), false);
  assert.equal(safeFetch.isLikelyPublicDomain('198.18.0.1'), false);
  await assert.rejects(safeFetch.resolveSafeAddresses('198.18.0.1'), /禁止访问内网\/本机地址/);
});

test('billing: 增量读取与无变化跳过写盘', async () => {
  const bRoot = path.join(root, 'billing-test');
  const stateDir = path.join(bRoot, 'dsh');
  const qqRoot = path.join(bRoot, 'qq');
  fs.mkdirSync(path.join(qqRoot, 'state'), { recursive: true });
  fs.mkdirSync(path.join(stateDir, 'characters'), { recursive: true });
  fs.writeFileSync(path.join(stateDir, 'characters', 'index.json'), JSON.stringify({ characters: [{ id: 'c1', name: 'C1' }] }), 'utf8');
  const ledger = path.join(qqRoot, 'state', 'token-usage.jsonl');
  const row1 = JSON.stringify({ k: 'turn', t: Date.now(), sid: 's1', key: 'private:1', turn: 1, step: 1, seq: 1, model: 'deepseek-flash', b: { cacheHit: 1000, cacheMiss: 100, cacheWrite: 0, output: 50 } });
  fs.writeFileSync(ledger, row1 + '\n', 'utf8');
  const svc = createBillingService({ stateDir, qqRoot, intervalMs: 0 });
  const r1 = svc.generate();
  assert.equal(r1.ok, true);
  assert.equal(r1.conversations, 1);
  const idxFile = path.join(stateDir, 'billing', 'index.md');
  const mtime1 = fs.statSync(idxFile).mtimeMs;
  await new Promise((r) => setTimeout(r, 25));
  const r2 = svc.generate();
  assert.equal(r2.ok, true);
  assert.equal(fs.statSync(idxFile).mtimeMs, mtime1, '无变化不应重写 index.md');
  const row2 = JSON.stringify({ k: 'turn', t: Date.now(), sid: 's2', key: 'private:2', turn: 1, step: 1, seq: 1, model: 'deepseek-flash', b: { cacheHit: 2000, cacheMiss: 200, cacheWrite: 0, output: 80 } });
  fs.appendFileSync(ledger, row2 + '\n', 'utf8');
  const r3 = svc.generate();
  assert.equal(r3.ok, true);
  assert.equal(r3.conversations, 2, '增量追加行必须立即生效');
  svc.dispose();
});

test('stellar-manager static: ETag / 304 / gzip 压缩', () => {
  const runStatic = (pathname, headers = {}) => new Promise((resolve) => {
    const chunks = [];
    let statusCode = 0;
    let resHeaders = {};
    const res = {
      req: { headers },
      writeHead(code, hdrs) { statusCode = code; resHeaders = hdrs || {}; },
      write(chunk) { if (chunk) chunks.push(Buffer.from(chunk)); },
      end(chunk) { if (chunk) chunks.push(Buffer.from(chunk)); resolve({ statusCode, resHeaders, body: Buffer.concat(chunks) }); },
      on() { return this; },
      once() { return this; },
      emit() { return false; },
    };
    const handled = servePublic(res, pathname, { headers });
    assert.equal(handled, true);
  });

  return (async () => {
    const first = await runStatic('/index.html', { 'accept-encoding': 'gzip' });
    assert.equal(first.statusCode, 200);
    assert.ok(first.resHeaders.etag);
    if (first.resHeaders['content-encoding'] === 'gzip') {
      const plain = zlib.gunzipSync(first.body).toString('utf8');
      assert.ok(plain.length > 500);
    }
    const notMod = await runStatic('/index.html', { 'if-none-match': first.resHeaders.etag, 'accept-encoding': 'gzip' });
    assert.equal(notMod.statusCode, 304);
  })();
});
