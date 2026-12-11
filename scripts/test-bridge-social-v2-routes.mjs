// 拆分后的 /api/socialV2/* 路由回归：契约 + VM 夹具真实 HTTP 派发 + 失败路径。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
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
  const consoleSrc = fs.readFileSync(path.join(ROOT, 'src', 'bridge', 'console-server.js'), 'utf8');
  const routeSrc = fs.readFileSync(path.join(ROOT, 'src', 'bridge', 'routes', 'social-v2.js'), 'utf8');
  assert.match(bridgeSrc, /from '\.\/bridge\/console-server\.js'/, 'bridge.js 必须导入控制台服务模块');
  assert.match(bridgeSrc, /from '\.\/bridge\/routes\/social-v2\.js'/, 'bridge.js 必须导入 social-v2 路由模块');
  assert.match(consoleSrc, /await handleSocialV2Routes\(req, res, url, socialV2RouteCtx\)/, 'console-server.js 必须委托 handleSocialV2Routes');
  assert.ok(!bridgeSrc.includes("if (req.method === 'GET' && url.pathname === '/api/socialV2/config')"), 'bridge.js 不得再保留重复的 /api/socialV2/* 内联处理块');
  assert.ok(!consoleSrc.includes("if (req.method === 'GET' && url.pathname === '/api/socialV2/config')"), 'console-server.js 不得再保留重复的 /api/socialV2/* 内联处理块');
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

} finally {
  await new Promise((resolve) => server.close(resolve));
  await h.close();
}

// 4) 发图配文必须能过「会话令牌」闸：拆分到 social-v2.js 后漏注入 KNOWN_AGENT_TOKENS
//    会直接 ReferenceError（2026-12-10 她发思维导图全部失败的真实原因）。
{
  const h2 = await bridgeHarness({ config: { consoleToken: 'fixture-console-token' } });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+k3ioAAAAASUVORK5CYII=', 'base64');
  const pngPath = path.join(os.tmpdir(), 'stellar-fixture-send-image-' + process.pid + '.png');
  fs.writeFileSync(pngPath, png);
  h2.setMode('reserved2');
  const st = h2.getSocialV2State('group:456');
  const s2 = h2.startConsoleServer();
  await new Promise((resolve) => s2.once('listening', resolve));
  const base2 = 'http://127.0.0.1:' + s2.address().port;
  const agentHeaders = { 'x-agent-token': st.agentToken, 'x-console-token': 'fixture-console-token', 'content-type': 'application/json' };
  try {
    const okRes = await fetch(base2 + '/api/socialV2/send-image', {
      method: 'POST', headers: agentHeaders,
      body: JSON.stringify({ key: 'group:456', imagePath: pngPath, caption: '思维导图通道自测' }),
    });
    const okData = await okRes.json();
    assert.equal(okRes.status, 200, '带配文发图应成功，实际 ' + okRes.status + ' ' + JSON.stringify(okData));
    assert.equal(okData.ok, true, '带配文发图应返回 ok:true');
    assert.ok(!/is not defined/.test(JSON.stringify(okData)), '不得出现作用域 ReferenceError');
    assert.ok(h2.calls.http.some((c) => String(c.url).endsWith('/send_group_msg')), '应真的走 OneBot send_group_msg');

    const blocked = await fetch(base2 + '/api/socialV2/send-image', {
      method: 'POST', headers: agentHeaders,
      body: JSON.stringify({ key: 'group:456', imagePath: pngPath, caption: '泄漏 ' + st.agentToken }),
    });
    const blockedData = await blocked.json();
    assert.equal(blocked.status, 403, '配文含会话令牌必须 403，实际 ' + blocked.status);
    assert.match(String(blockedData.error || ''), /会话令牌/, '403 文案要说明原因');
    console.log('✅ send-image 配文闸通过（含令牌被拦、正常配文可发）');
  } finally {
    try { fs.unlinkSync(pngPath); } catch {}
    await new Promise((resolve) => s2.close(resolve));
    await h2.close();
  }
}
console.log('✅ test-bridge-social-v2-routes 通过（契约 + HTTP 派发 + 失败路径 + 发图配文）');
