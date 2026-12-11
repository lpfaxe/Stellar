/**
 * 发评论/回复总闸回归（2026-12-10 主人要求关闭 B站 评论）。
 * 跑法：node scripts/test-bili-comment-gate.mjs
 *
 * 为什么这么测：这条闸门的意义是"用主人的号不发言"，
 * 所以既要钉住"默认关"，也要钉住真正的写入口（CLI / MCP / 面板审批）都有硬拦，
 * 而不是只改了提示词。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-comment-gate-'));
process.env.DSH_HOME = tmp;
const cfgPath = path.join(tmp, 'stellar', 'bili.config.json');
fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
fs.writeFileSync(cfgPath, JSON.stringify({ interact: { enabled: true } }, null, 2));
process.env.STELLAR_BILI_CONFIG = cfgPath;

const interact = await import('../plugins/stellar/tools/lib/interact.mjs');

test.after(() => {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
});

test('默认关：配置里没写 commentWrite 时不发评论', () => {
  assert.equal(interact.commentEnabled({}), false);
  assert.equal(interact.commentEnabled({ interact: {} }), false);
  assert.equal(interact.commentEnabled({ interact: { enabled: true } }), false);
  // 只认真正的 true；"true"/1 之类的手写值不算
  assert.equal(interact.commentEnabled({ interact: { commentWrite: 'true' } }), false);
  assert.equal(interact.commentEnabled({ interact: { commentWrite: 1 } }), false);
});

test('显式打开才放行，且不影响沉默逛', () => {
  const on = { interact: { commentWrite: true } };
  assert.equal(interact.commentEnabled(on), true);
  assert.equal(interact.interactEnabled(on), true);
  // 总闸开着、沉默逛关着 → 评论仍被沉默逛拦（两个闸各自独立）
  assert.equal(interact.commentEnabled({ interact: { enabled: false, commentWrite: true } }), true);
});

test('assertCommentEnabled 失败时写清 code 与下一步', () => {
  const old = console.error;
  let out = '';
  console.error = (s) => { out += String(s) + '\n'; };
  try {
    assert.equal(interact.assertCommentEnabled('评论'), false);
  } finally {
    console.error = old;
  }
  assert.match(out, /BILI_COMMENT_DISABLED/);
  assert.match(out, /她的能力/);
  assert.match(out, /不受影响/);
});

test('能力表：biliCommentWrite 默认关，写的是 interact.commentWrite', async () => {
  const caps = await import('../src/capabilities.js');
  const def = caps.CAPABILITY_BY_ID.get('biliCommentWrite');
  assert.ok(def, '缺少 biliCommentWrite 能力定义');
  assert.equal(def.path, 'interact.commentWrite');
  assert.equal(def.defaultEnabled, false);
  // 当前（隔离）配置里没有这个键 → 关
  assert.equal(caps.capabilityEnabled('biliCommentWrite'), false);
  // 打开后为真
  const cfg = {};
  caps.setCapabilityPath(cfg, 'biliCommentWrite', true);
  assert.deepEqual(cfg, { interact: { commentWrite: true } });
});

test('CLI 硬拦：--dry 也拒绝，退出码 3，stderr 带 code', () => {
  const run = (flag) => spawnSync(process.execPath, [
    path.join(root, 'plugins', 'stellar', 'tools', 'commands', 'comment.mjs'),
    '--oid', '1', '--bvid', 'BV1xx411c7mD', '--message', '测试评论', flag,
  ], { cwd: root, encoding: 'utf8', env: { ...process.env, STELLAR_BILI_CONFIG: cfgPath } });
  for (const flag of ['--dry', '--go']) {
    const r = run(flag);
    assert.equal(r.status, 3, flag + ' 应被拒绝（退出码 3），实际 ' + r.status + '：' + r.stderr);
    assert.match(r.stderr, /BILI_COMMENT_DISABLED/, flag + ' 的 stderr 要有 code');
    assert.match(r.stderr, /她的能力/, flag + ' 的 stderr 要指下一步');
  }
});

test('写入口都接了闸（静态接线）', () => {
  const comment = fs.readFileSync(path.join(root, 'plugins/stellar/tools/commands/comment.mjs'), 'utf8');
  const gateAt = comment.indexOf('assertCommentEnabled(');
  const interactAt = comment.indexOf('assertInteractEnabled(');
  assert.ok(gateAt > 0, 'comment.mjs 没有接 assertCommentEnabled');
  assert.ok(gateAt < interactAt, '评论总闸必须在沉默逛闸之前判断');

  const mcp = fs.readFileSync(path.join(root, 'src/mcp-snowluma-safe.js'), 'utf8');
  assert.match(mcp, /BILI_COMMENT_DISABLED/);
  assert.match(mcp, /capabilityEnabled\('biliCommentWrite'\)/);

  const sched = fs.readFileSync(path.join(root, 'plugins/stellar/lib/scheduler.js'), 'utf8');
  assert.match(sched, /commentEnabled/);
  assert.match(sched, /renderWakeShell\(/);
  assert.match(sched, /commentOff: COMMENT_OFF/);
  const pure = fs.readFileSync(path.join(root, 'plugins/stellar/lib/scheduler-pure.js'), 'utf8');
  assert.match(pure, /发评论\/回复总闸已关闭/);

  const panel = fs.readFileSync(path.join(root, 'plugins/stellar/lib/index.js'), 'utf8');
  assert.match(panel, /code: 'BILI_COMMENT_DISABLED'/);
});
