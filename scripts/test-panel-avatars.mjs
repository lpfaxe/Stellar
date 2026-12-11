/**
 * 控制台头像同源代理的契约（2026-12-10）。
 *
 * 钉住四件事：
 *  1. qlogo 地址能换成 /api/avatar?uin=|?gid=，已经同源的地址原样返回，外站地址不乱改；
 *  2. 只有 5–12 位数字的号才接受（这里的接口不能变成任意 URL 代理）；
 *  3. 命中磁盘缓存时不再回源，直接吐图片 + 一週缓存头；
 *  4. 坏号返回 400 { ok:false, code:'INVALID_ID', hint } —— 失败路径有结构化 code 与 hint。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-panel-avatar-'));
const surf = path.join(tmp, 'stellar');
fs.mkdirSync(path.join(surf, 'state'), { recursive: true });
process.env.DSH_HOME = tmp;
process.env.USERPROFILE = tmp;
process.env.STELLAR_DATA_DIR = surf;

// 本文件在 stellar/scripts/，仓库根在两级之上（发布树同样成立，别写死盘符）
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lib = path.join(REPO, 'stellar-manager', 'lib', 'avatars.js');
const { panelAvatarUrl, sameOriginAvatar, serveAvatar } = await import(pathToFileURL(lib).href);

let n = 0;
const ok = (name) => { n++; console.log('  ✓ ' + name); };

// 1) 地址构造与识别
assert.equal(panelAvatarUrl('friend', '2474013276'), '/api/avatar?uin=2474013276');
assert.equal(panelAvatarUrl('group', 1139485270), '/api/avatar?gid=1139485270');
assert.equal(panelAvatarUrl('friend', 'abc'), '');
assert.equal(panelAvatarUrl('friend', ''), '');
ok('panelAvatarUrl：好友/群/坏号');

assert.equal(sameOriginAvatar('https://q1.qlogo.cn/g?b=qq&nk=2474013276&s=100'), '/api/avatar?uin=2474013276');
assert.equal(sameOriginAvatar('https://q1.qlogo.cn/g?b=qq&nk=10001&s=100&x=1'), '/api/avatar?uin=10001');
assert.equal(sameOriginAvatar('https://p.qlogo.cn/gh/1139485270/1139485270/100'), '/api/avatar?gid=1139485270');
assert.equal(sameOriginAvatar('/api/avatar?uin=12345'), '/api/avatar?uin=12345');
assert.equal(sameOriginAvatar('https://example.com/a.png'), 'https://example.com/a.png');
assert.equal(sameOriginAvatar(''), '');
ok('sameOriginAvatar：qlogo→同源、同源透传、外站不改');

// 2) 命中缓存：不回源，直接给图
const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const cacheDir = path.join(surf, 'state', 'avatar-cache');
fs.mkdirSync(cacheDir, { recursive: true });
fs.writeFileSync(path.join(cacheDir, 'friend-2474013276'), png);
fs.writeFileSync(path.join(cacheDir, 'friend-2474013276.type'), 'image/png');
const req = {};
let head = null;
let body = null;
const res = { writeHead: (code, h) => { head = { code, h }; }, end: (b) => { body = b; } };
await serveAvatar(req, res, { searchParams: new URLSearchParams('uin=2474013276') });
assert.equal(head.code, 200);
assert.equal(head.h['content-type'], 'image/png');
assert.equal(head.h['content-length'], png.length);
assert.match(head.h['cache-control'], /^public, max-age=\d+/);
assert.deepEqual(body, png);
ok('缓存命中：200 image/png + max-age，不再回源');

// 3) 坏号：400 + 机器可读 code + 人读 hint（失败必须可行动）
head = null; body = null;
await serveAvatar(req, res, { searchParams: new URLSearchParams('uin=not-a-number') });
assert.equal(head.code, 400);
const j = JSON.parse(String(body));
assert.equal(j.ok, false);
assert.equal(j.code, 'INVALID_ID');
assert.ok(j.hint && j.hint.length > 5);
ok('坏号：400 { code: INVALID_ID, hint 非空 }');

console.log('头像同源代理契约通过（' + n + ' 组）');
fs.rmSync(tmp, { recursive: true, force: true });

