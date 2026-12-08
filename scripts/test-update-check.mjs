/**
 * 更新检查（P2，2026-11-30）：只读展示 GitHub 最新 Release，不自动下载。
 *
 * 钉住：
 *  1. 版本比较容忍 v 前缀、预发布后缀；
 *  2. 6 小时缓存命中不联网；过期/force 才重新请求；
 *  3. 联网失败保留旧缓存 + 错误，不把已有结果清空；
 *  4. 面板只读版本文件，不依赖 dev 树。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-update-check-'));
process.env.DSH_HOME = tmp;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = await import(pathToFileURL(path.join(ROOT, '..', 'stellar-manager', 'lib', 'update-check.js')).href);
const { compareVersions, summarizeRelease, checkForUpdate, readCurrentVersion, fetchLatestRelease } = mod;

const repo = path.join(tmp, 'repo');
const stateDir = path.join(tmp, 'state');
fs.mkdirSync(repo, { recursive: true });
fs.writeFileSync(path.join(repo, 'package.json'), JSON.stringify({ name: 'stellar', version: '1.4.0' }) + '\n', 'utf8');

let payload = {
  tag_name: 'v1.4.1',
  name: 'Stellar v1.4.1',
  html_url: 'https://github.com/lpfaxe/Stellar/releases/tag/v1.4.1',
  published_at: '2026-11-30T12:00:00Z',
  body: 'P2：做梦运维、轻量关联检索、更新检查。',
  prerelease: false,
};
let hits = 0;
const server = http.createServer((req, res) => {
  hits += 1;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const url = 'http://127.0.0.1:' + port + '/latest';

test.after(() => {
  server.close();
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
});

test('版本比较：v 前缀、数字段、预发布', () => {
  assert.equal(compareVersions('v1.4.1', '1.4.0'), 1);
  assert.equal(compareVersions('1.4.0', 'v1.4.0'), 0);
  assert.equal(compareVersions('1.4.1-beta.1', '1.4.1'), -1);
  assert.equal(compareVersions('1.4.1-beta.10', '1.4.1-beta.2'), 1);
  assert.equal(compareVersions('1.10.0', '1.9.9'), 1);
  assert.equal(compareVersions('', '0.0.1'), -1);
});

test('Release 摘要：缺 tag 返回 null，正文截断', () => {
  assert.equal(summarizeRelease({}), null);
  assert.equal(summarizeRelease(null), null);
  const one = summarizeRelease({ ...payload, body: 'x'.repeat(900) });
  assert.equal(one.tag, 'v1.4.1');
  assert.equal(one.version, '1.4.1');
  assert.equal(one.notes.length, 600);
  assert.equal(one.prerelease, false);
});

test('读当前版本：坏了返回空，不抛', () => {
  assert.equal(readCurrentVersion(repo).version, '1.4.0');
  assert.equal(readCurrentVersion(path.join(tmp, 'nope')).version, '');
});

test('第一次联网，第二次吃 6 小时缓存', async () => {
  const first = await checkForUpdate({ repoRoot: repo, stateDir, url, timeoutMs: 1500 });
  assert.equal(first.ok, true);
  assert.equal(first.cached, false);
  assert.equal(first.current, '1.4.0');
  assert.equal(first.latest, '1.4.1');
  assert.equal(first.outdated, true);
  assert.equal(first.ahead, false);
  assert.equal(first.release.url, 'https://github.com/lpfaxe/Stellar/releases/tag/v1.4.1');
  assert.equal(hits, 1);
  assert.ok(fs.existsSync(path.join(stateDir, 'update-check.json')));

  const second = await checkForUpdate({ repoRoot: repo, stateDir, url, timeoutMs: 1500 });
  assert.equal(second.ok, true);
  assert.equal(second.cached, true);
  assert.equal(second.latest, '1.4.1');
  assert.equal(hits, 1, '缓存命中不应该再请求');
});

test('缓存命中时按本地版本重算 current/outdated', async () => {
  const repo2 = path.join(tmp, 'repo-bumped');
  fs.mkdirSync(repo2, { recursive: true });
  fs.writeFileSync(path.join(repo2, 'package.json'), JSON.stringify({ name: 'stellar', version: '1.4.1' }) + '\n', 'utf8');
  const bumped = await checkForUpdate({ repoRoot: repo2, stateDir, url, timeoutMs: 1500 });
  assert.equal(bumped.cached, true);
  assert.equal(bumped.current, '1.4.1', '缓存里的旧 current 不能盖住本地版本');
  assert.equal(bumped.latest, '1.4.1');
  assert.equal(bumped.outdated, false);
  assert.equal(bumped.ahead, false);
  assert.equal(hits, 1, '仍然吃缓存');
});

test('缓存过期会重新请求；force 越过缓存', async () => {
  await checkForUpdate({ repoRoot: repo, stateDir, url, timeoutMs: 1500, ttlMs: 0 });
  assert.equal(hits, 2);
  payload = { ...payload, tag_name: 'v1.4.0', name: 'Stellar v1.4.0' };
  const forced = await checkForUpdate({ repoRoot: repo, stateDir, url, timeoutMs: 1500, force: true });
  assert.equal(forced.cached, false);
  assert.equal(forced.latest, '1.4.0');
  assert.equal(forced.outdated, false);
  assert.equal(forced.ahead, false);
  assert.equal(hits, 3);
});

test('联网失败保留旧缓存并带错误', async () => {
  await new Promise((resolve) => server.close(resolve));
  const failed = await checkForUpdate({ repoRoot: repo, stateDir, url, timeoutMs: 300, force: true });
  assert.equal(failed.ok, false);
  assert.equal(failed.cached, true);
  assert.equal(failed.stale, true);
  assert.equal(failed.latest, '1.4.0');
  assert.ok(String(failed.error || '').length > 0);
  const onDisk = JSON.parse(fs.readFileSync(path.join(stateDir, 'update-check.json'), 'utf8'));
  assert.equal(onDisk.latest, '1.4.0');
});

test('非法协议不发请求', async () => {
  const bad = await fetchLatestRelease({ url: 'ftp://127.0.0.1/latest', timeoutMs: 200 });
  assert.equal(bad.ok, false);
});
