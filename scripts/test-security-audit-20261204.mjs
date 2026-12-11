#!/usr/bin/env node
/**
 * 2026-12-04 全项目安全审计修复回归测试。
 * 覆盖：
 *  1) stellar-manager 控制台鉴权、防爆破、路径穿越、配置脱敏、子进程传参、前端转义；
 *  2) stellar/src 桥接、MCP 身份校验、文件读取与 SSRF 防护、出站隐私与密钥闸、SQL 优先级；
 *  3) plugins/stellar PowerShell/VBS 注入消除、COM 宏禁用、Zip 炸弹上限、SSRF 域名白名单、出站身份闸、紧急停止。
 */
import assert from 'node:assert/strict';
import { readBridgeSource } from './bridge-source.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptsDir, '..');
const panelRoot = ['../stellar-manager', '../../stellar-manager']
  .map((rel) => path.resolve(scriptsDir, rel))
  .find((dir) => fs.existsSync(path.join(dir, 'server.mjs'))) || '';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-sec-20261204-'));
process.env.DSH_HOME = tmpRoot;
process.env.STELLAR_DATA_DIR = path.join(tmpRoot, 'stellar');
test.after(() => { try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {} });

function readText(absPath) {
  return fs.readFileSync(absPath, 'utf8');
}

// ── 1. file-read-guard & safe-fetch ──────────────────────────────────────────
test('file-read-guard: 敏感文件名与 stellar/state 目录均被阻断', async () => {
  const mod = await import(pathToFileURL(path.join(repoRoot, 'src', 'file-read-guard.js')).href);
  const ws = path.join(tmpRoot, 'ws');
  const st = path.join(ws, 'stellar');
  const stState = path.join(st, 'state');
  const dsh = path.join(tmpRoot, 'dsh');
  fs.mkdirSync(stState, { recursive: true });
  fs.mkdirSync(path.join(dsh, 'stellar'), { recursive: true });
  const opts = { workspaceRoot: ws, stellarRoot: st, dshHome: dsh };

  for (const name of [
    'config.json', 'bili.config.json', 'console-token', 'panel-sessions.json',
    'cloudflare-tunnel-token.txt', 'settings.json', 'local-state.db', 'memory.db',
    'social-v2.json', 'sessions.json', 'owner-credentials.json',
  ]) {
    const f = path.join(ws, name);
    fs.writeFileSync(f, 'x', 'utf8');
    assert.throws(() => mod.assertReadableLocalPath(f, opts), /密钥|凭据/, `${name} 应被拒绝`);
  }

  const stateFile = path.join(stState, 'custom-note.txt');
  fs.writeFileSync(stateFile, 'x', 'utf8');
  assert.throws(() => mod.assertReadableLocalPath(stateFile, opts), /运行期密钥\/状态目录/, 'stellar/state 内文件应被拒绝');
});

test('file-read-guard & safe-fetch: IPv6-mapped hex / 6to4 零压缩 / DNS 失败均失败关闭', async () => {
  const guard = await import(pathToFileURL(path.join(repoRoot, 'src', 'file-read-guard.js')).href);
  const sf = await import(pathToFileURL(path.join(repoRoot, 'src', 'safe-fetch.js')).href);
  for (const addr of ['::ffff:7f00:1', '::ffff:127.0.0.1', '2002:7f00::1', '2002:0a00::1', 'fe80::1', 'febf::1']) {
    assert.equal(sf.isPrivateIp(addr), true, `safe-fetch 应拦截 ${addr}`);
    assert.equal(guard.isPrivateAddress(addr), true, `file-read-guard 应拦截 ${addr}`);
  }
  await assert.rejects(() => guard.assertPublicHttpUrl('http://[::ffff:127.0.0.1]:3300/'), /内网|本机/);
  await assert.rejects(() => guard.assertPublicHttpUrl('http://[2002:7f00::1]:3300/'), /内网|本机/);
  await assert.rejects(() => guard.assertPublicHttpUrl('https://nonexistent.invalid.stellar-test/a.pdf'), /解析失败|有效地址|内网/);
});

// ── 2. stellar-manager 控制台安全 ────────────────────────────────────────────
if (panelRoot) {
  test('stellar-manager/auth: clientIp 不轻信非回环代理头、requestScope 回环非本机 Host 降为 public、?code= 防爆破、长口令不被降级', async () => {
    const auth = await import(pathToFileURL(path.join(panelRoot, 'lib', 'auth.js')).href);
    const { loginPageHtml } = await import(pathToFileURL(path.join(panelRoot, 'lib', 'login-page.js')).href);

    // 非回环直连忽略伪造代理头
    const lanSpoof = { socket: { remoteAddress: '192.168.1.50' }, headers: { 'cf-connecting-ip': '127.0.0.1', 'x-forwarded-for': '10.0.0.1', host: '192.168.1.10:3300' } };
    assert.equal(auth.clientIp(lanSpoof), '192.168.1.50');

    // 回环隧道才认代理头
    const tunnelReq = { socket: { remoteAddress: '127.0.0.1' }, headers: { 'cf-connecting-ip': '203.0.113.9', host: 'demo.trycloudflare.com' } };
    assert.equal(auth.clientIp(tunnelReq), '203.0.113.9');

    // 回环 socket 但非回环 Host（无 proxy 头）必须 fail-closed 成 public
    const rebindReq = { socket: { remoteAddress: '127.0.0.1' }, headers: { host: 'evil.example:3300' } };
    assert.equal(auth.requestScope(rebindReq), 'public');
    assert.equal(auth.canWrite(rebindReq), false);

    // ?code= 连续错 5 次触发 429 锁定
    const fakeRes = () => ({ statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k] = v; }, writeHead(c, h) { this.statusCode = c; Object.assign(this.headers, h || {}); }, end(b) { this.body = String(b || ''); } });
    for (let i = 0; i < 5; i += 1) {
      const req = { socket: { remoteAddress: '198.51.100.77' }, headers: { host: '198.51.100.1:3300' }, method: 'GET' };
      const res = fakeRes();
      auth.gate(req, res, new URL('http://198.51.100.1:3300/api/status?code=wrongcode123'));
      assert.equal(res.statusCode, 401);
    }
    {
      const req = { socket: { remoteAddress: '198.51.100.77' }, headers: { host: '198.51.100.1:3300' }, method: 'GET' };
      const res = fakeRes();
      auth.gate(req, res, new URL('http://198.51.100.1:3300/api/status?code=wrongcode123'));
      assert.equal(res.statusCode, 429, '连续 5 次错误 ?code= 后必须 429 锁定');
    }

    // 口令页支持 64 位自定义口令且 loadToken 正则匹配
    assert.match(loginPageHtml(), /maxlength="64"/);
    const authSrc = readText(path.join(panelRoot, 'lib', 'auth.js'));
    assert.match(authSrc, /\/\^\[a-z0-9\]\[a-z0-9\._-\]\{5,63\}\$\//);
  });

  test('stellar-manager/vlog & files & status & server: 路径穿越、index.jsonl、remote-link 鉴权、配置与隧道 token', async () => {
    const vlog = await import(pathToFileURL(path.join(panelRoot, 'lib', 'vlog.js')).href);
    const files = await import(pathToFileURL(path.join(panelRoot, 'lib', 'files.js')).href);
    const status = await import(pathToFileURL(path.join(panelRoot, 'lib', 'status.js')).href);

    assert.equal(vlog.vlogScript('../../state/panel-sessions'), null);
    assert.equal(vlog.vlogScript('2026-12-04/../../x'), null);

    // index.jsonl 不能通过 filePath 访问或删除
    const fdir = files.filesDir();
    fs.writeFileSync(path.join(fdir, 'index.jsonl'), '{"test":1}\n', 'utf8');
    assert.equal(files.filePath('index.jsonl'), null);

    // actionQzone 拦截非法 right 与目录外图片
    const rBadRight = await status.actionQzone({ text: 'hello', right: '--go' });
    assert.equal(rBadRight.ok, false);
    const outsideImg = path.join(tmpRoot, 'outside.png');
    fs.writeFileSync(outsideImg, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]));
    const rBadImg = await status.actionQzone({ text: 'hello', right: 4, image: outsideImg });
    assert.equal(rBadImg.ok, false);

    // server.mjs 与 tunnel.js 静态契约
    const srvSrc = readText(path.join(panelRoot, 'server.mjs'));
    assert.match(srvSrc, /!isAuthed\(req\)\s*&&\s*!validConsoleToken\(req\)/, '/api/remote-link 必须要求会话或 x-console-token');
    assert.match(srvSrc, /url\.pathname === '\/api\/config' && req\.method === 'GET'\) return sendJson\(res, 200, summarizeConfig\(/);
    assert.ok(!srvSrc.includes("'••••'"), '/api/status 不应向非本机暴露部分主口令');
    const tunSrc = readText(path.join(panelRoot, 'lib', 'tunnel.js'));
    assert.ok(!tunSrc.includes("'--token', tunnel.token"), 'cloudflared 不能通过命令行 --token 传密钥');
    assert.match(tunSrc, /TUNNEL_TOKEN:\s*tunnel\.token/);
  });
}

// ── 3. bridge.js / mcp-snowluma-safe.js / memory-db.js ───────────────────────
test('bridge / MCP / memory-db 安全契约', () => {
const bridgeSrc = readBridgeSource(path.join(repoRoot, 'src', 'bridge.js'));
  assert.ok(bridgeSrc.includes("'/api/socialV2/group-policy'"), 'group-policy 必须进入 adminOnlyV2Paths');
  assert.ok(bridgeSrc.includes("'/api/socialV2/limit-mute'"), 'limit-mute 必须进入 adminOnlyV2Paths');
  assert.match(bridgeSrc, /const isAgentCall = Boolean\(req\.headers\['x-agent-token'\] \|\| req\.headers\['x-agent-call'\] !== undefined\)/);
  assert.match(bridgeSrc, /zlib\.inflateRawSync\(raw,\s*\{\s*maxOutputLength:\s*MAX_MEDIA_BYTES\s*\}\)/);
  assert.match(bridgeSrc, /const seenForwardMedia = new Map\(\)/);
  assert.match(bridgeSrc, /SECRET_TOKEN_RE\.test\(rawMessage\)/);
  assert.match(bridgeSrc, /SECRET_TOKEN_RE\.test\(segTexts\)/);

  const mcpSrc = readText(path.join(repoRoot, 'src', 'mcp-snowluma-safe.js'));
  assert.match(mcpSrc, /if \(presentedToken\) \{\s*const identity = await resolveAgentIdentity\(presentedToken\);\s*if \(!identity \|\| !identity\.isOwner\) return false;/);
  assert.match(mcpSrc, /const fetched = await safeFetchBuffer\(url, cap, \{ allowNonImage: true, timeoutMs \}\)/);
  assert.match(mcpSrc, /insideAllowedRoot\(real, allowed\)/);
  assert.match(mcpSrc, /looksLikeImageBuffer\(buf\)/);
  assert.match(mcpSrc, /consoleToken:\s*readConsoleToken\(\)/);

  const memDbSrc = readText(path.join(repoRoot, 'src', 'memory-db.js'));
  assert.ok(memDbSrc.includes('WHERE (owner_id = ?" + soloSql + ")" + extraSql'), 'memory-db OR 条件必须带括号');
});

// ── 4. plugins/stellar 安全契约 ──────────────────────────────────────────────
test('plugins/stellar: 消除 PowerShell/VBS 注入、宏禁用、Zip 上限、SSRF 域名限制、出站身份闸、store 脱敏', async () => {
  const indexSrc = readText(path.join(repoRoot, 'plugins', 'stellar', 'lib', 'index.js'));
  assert.ok(!indexSrc.includes('const psQuote ='), 'handleBrowse 不得做 PowerShell 字符串插值');
  assert.ok(indexSrc.includes('$env:STELLAR_BROWSE_TITLE'));
  assert.ok(indexSrc.includes('esc(text).replace(/\\r?\\n/g'));

  const embSrc = readText(path.join(repoRoot, 'plugins', 'stellar', 'lib', 'embedding-packs.js'));
  assert.ok(embSrc.includes('$env:STELLAR_ZIP_SRC'));
  assert.ok(!embSrc.includes('shell: true'), 'embedding-packs 不得使用 shell: true');

  const updSrc = readText(path.join(repoRoot, 'plugins', 'stellar', 'lib', 'updates.js'));
  assert.ok(updSrc.includes('$env:STELLAR_ZIP_SRC'));

  const store = await import(pathToFileURL(path.join(repoRoot, 'plugins', 'stellar', 'lib', 'store.js')).href);
  assert.ok(store.SECRET_PATHS.has('ocr.apiKey'));
  assert.ok(store.SECRET_PATHS.has('updates.githubToken'));
  const target = {};
  store.setPath(target, ['__proto__', 'polluted'], 'yes');
  assert.equal(({}).polluted, undefined, 'setPath 不得发生原型污染');

  const officePs1 = readText(path.join(repoRoot, 'plugins', 'stellar', 'tools', 'lib', 'office-convert.ps1'));
  assert.match(officePs1, /AutomationSecurity\s*=\s*3/);

  const docExtractSrc = readText(path.join(repoRoot, 'plugins', 'stellar', 'tools', 'lib', 'doc-extract.mjs'));
  assert.match(docExtractSrc, /maxOutputLength:\s*MAX_ZIP_ENTRY_BYTES/);

  const pvSrc = readText(path.join(repoRoot, 'plugins', 'stellar', 'tools', 'lib', 'privacy-guard.mjs'));
  assert.ok(pvSrc.includes('sc.source'));

  const douyinSrc = readText(path.join(repoRoot, 'plugins', 'stellar', 'tools', 'commands', 'douyin.mjs'));
  assert.ok(!douyinSrc.includes('--no-sandbox'), 'douyin 不得使用 --no-sandbox');
  assert.ok(douyinSrc.includes('isAllowedDouyinHost') && douyinSrc.includes('assertPublicHttpUrl'));

  const linkSrc = readText(path.join(repoRoot, 'plugins', 'stellar', 'tools', 'commands', 'link.mjs'));
  assert.ok(linkSrc.includes('isAllowedBiliHost') && linkSrc.includes('assertPublicHttpUrl'));

  const commentsSrc = readText(path.join(repoRoot, 'plugins', 'stellar', 'tools', 'commands', 'comments.mjs'));
  assert.ok(commentsSrc.includes('isAllowedBiliHost') && commentsSrc.includes('assertPublicHttpUrl'));

  for (const rel of [
    'tools/commands/vlog.mjs',
    'tools/commands/dynamic-image.mjs',
    'tools/commands/edit-dynamic.mjs',
    'tools/commands/danmaku.mjs',
    'tools/commands/qq-say.mjs',
    'tools/commands/qzone.mjs',
    'tools/lib/forward.mjs',
  ]) {
    const src = readText(path.join(repoRoot, 'plugins', 'stellar', rel));
    assert.ok(src.includes('assertOutboundIdentitySafe'), `${rel} 必须接入 assertOutboundIdentitySafe`);
  }

  const restrictSrc = readText(path.join(repoRoot, 'plugins', 'stellar', 'qq-tool-restrict.mjs'));
  assert.ok(restrictSrc.includes('FISHBOWL_PLAY_TOOLS.includes(name) && stopActive()'));
  assert.ok(restrictSrc.includes('stellar_bili_share') && restrictSrc.includes('qq_collect_sticker'));
});
