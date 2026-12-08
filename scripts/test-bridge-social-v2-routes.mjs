// 拆分后的 /api/socialV2/* 路由回归：契约 + VM 夹具真实 HTTP 派发 + 失败路径。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleSocialV2Routes } from '../src/bridge/routes/social-v2.js';
import { bridgeHarness } from './audit-bridge-harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 1) 模块导出与未命中兜底
{
  assert.equal(typeof handleSocialV2Routes, 'function', 'handleSocialV2Routes 必须导出');
  const handled = await handleSocialV2Routes(
    { method: 'GET', headers: {} },
    {},
    new URL('http://127.0.0.1:3100/api/not-social-v2'),
    {},
  );
  assert.equal(handled, false, '非 /api/socialV2/* 路由必须返回 false');
}

// 2) 源码拆分契约：路由已迁入 src/bridge/routes/social-v2.js，bridge.js 走派发
{
  const bridgeSrc = fs.readFileSync(path.join(ROOT, 'src', 'bridge.js'), 'utf8');
  const routeSrc = fs.readFileSync(path.join(ROOT, 'src', 'bridge', 'routes', 'social-v2.js'), 'utf8');
  assert.match(bridgeSrc, /from '\.\/bridge\/routes\/social-v2\.js'/, 'bridge.js 必须导入 social-v2 路由模块');
  assert.match(bridgeSrc, /await handleSocialV2Routes\(req, res, url, socialV2RouteCtx\)/, 'bridge.js 必须委托 handleSocialV2Routes');
  assert.ok(!bridgeSrc.includes("if (req.method === 'GET' && url.pathname === '/api/socialV2/config')"), 'bridge.js 不得再保留重复的 /api/socialV2/* 内联处理块');
  for (const p of ['/api/socialV2/config', '/api/socialV2/activity', '/api/socialV2/wait', '/api/socialV2/send-message', '/api/socialV2/slang/submit']) {
    assert.ok(routeSrc.includes(p), `social-v2.js 必须包含 ${p}`);
  }
}

// 3) 真实 HTTP 派发与失败路径（VM 夹具，不连真 QQ/DSH）
const h = await bridgeHarness({ config: { consoleToken: 'fixture-console-token' } });
const server = h.startConsoleServer();
await new Promise((resolve) => server.once('listening', resolve));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;
const adminHeaders = { 'x-console-token': 'fixture-console-token', 'content-type': 'application/json' };

try {
  for (const p of [
    '/api/socialV2/config',
    '/api/socialV2/activity',
    '/api/socialV2/states',
    '/api/socialV2/group-policy',
    '/api/socialV2/local-filter',
    '/api/socialV2/waking-check?key=private:123',
  ]) {
    const res = await fetch(base + p, { headers: adminHeaders });
    const data = await res.json();
    assert.equal(res.status, 200, `${p} 应返回 200（实际 ${res.status}）`);
    assert.equal(data.ok, true, `${p} 应返回 ok:true`);
  }

  // 失败路径 1：agent-call 访问管理端路径应被前序守卫拦截返回 403
  const forbidden = await fetch(base + '/api/socialV2/config', {
    headers: { 'x-console-token': 'fixture-console-token', 'x-agent-call': '1', 'x-agent-token': 'bad-token' },
  });
  const forbiddenData = await forbidden.json();
  assert.equal(forbidden.status, 403);
  assert.equal(forbiddenData.ok, false);
  assert.ok(String(forbiddenData.error || '').length > 0, '403 失败必须带明确错误文案');

  // 失败路径 2：缺 key 调 send-message 应由拆分后的路由返回 400
  const badSend = await fetch(base + '/api/socialV2/send-message', {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({}),
  });
  const badSendData = await badSend.json();
  assert.equal(badSend.status, 400);
  assert.equal(badSendData.ok, false);
  assert.match(String(badSendData.error || ''), /key/);

  console.log('✅ test-bridge-social-v2-routes 通过（契约 + HTTP 派发 + 失败路径）');
} finally {
  await new Promise((resolve) => server.close(resolve));
  await h.close();
}
