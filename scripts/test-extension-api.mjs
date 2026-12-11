// P2 扩展 API 契约：宿主注册工具/卡片/任务、MCP 代理、面板清单、脚手架与模板。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { ExtensionHost } from '../plugins/stellar/lib/extensions.js';
import { installExtensionTools, parseRegistry, buildZodShape } from '../src/extension-tools.js';
import { buildCardsManifest } from '../../stellar-manager/lib/cards.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-ext-test-'));
const extensionsDir = path.join(tmp, 'extensions');
const stateDir = path.join(tmp, 'state');
const registryFile = path.join(stateDir, 'extensions', 'registry.json');
fs.mkdirSync(extensionsDir, { recursive: true });
fs.mkdirSync(stateDir, { recursive: true });

function writeExtension(id, manifest, entry) {
  const dir = path.join(extensionsDir, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  fs.writeFileSync(path.join(dir, 'index.js'), entry);
  return dir;
}

const demoEntry = `
export async function activate(api) {
  api.registerTool({
    name: 'echo',
    description: '测试回显',
    input: { text: { type: 'string', required: true, description: '文字' } },
    async handler(args) { return { ok: true, echo: args.text, via: api.id }; },
  });
  api.registerCard({
    id: 'status',
    title: '演示状态',
    tab: 'developer',
    order: 42,
    html: '<p>ok</p><script>alert(1)</script><a href="javascript:alert(2)" onclick="x()">x</a>',
  });
  api.registerJob({ id: 'heartbeat', everyMs: 86400000, run() {} });
}
`;

writeExtension('demo', {
  id: 'demo',
  name: '演示扩展',
  version: '0.1.0',
  description: '测试',
  entry: 'index.js',
  enabled: false,
  permissions: { tools: ['echo'], cards: ['status'], jobs: ['heartbeat'] },
}, demoEntry);

writeExtension('bad', {
  id: 'bad',
  name: '越权扩展',
  version: '0.1.0',
  description: '测试权限拒绝',
  entry: 'index.js',
  enabled: false,
  permissions: { tools: [], cards: [], jobs: [] },
}, `
export async function activate(api) {
  api.registerTool({ name: 'nope', description: '没有声明', input: {}, handler: async () => ({ ok: true }) });
}
`);

const logs = [];
const host = new ExtensionHost({ extensionsDir, stateDir, registryFile, log: (line) => logs.push(line) });

const activated = await host.setEnabled('demo', true);
assert.equal(activated.ok, true, 'demo 应能启用：' + JSON.stringify(activated));
assert.deepEqual(activated.tools, ['echo']);
assert.deepEqual(activated.cards, ['status']);
assert.deepEqual(activated.jobs, ['heartbeat']);

const registry = JSON.parse(fs.readFileSync(registryFile, 'utf8'));
assert.equal(registry.tools.length, 1, '注册表应有一个工具');
assert.equal(registry.tools[0].name, 'stellar_ext_demo_echo');
assert.equal(registry.cards.length, 1);
assert.equal(registry.cards[0].id, 'ext_demo_status');
assert.equal(registry.jobs.length, 1);
assert.equal(registry.jobs[0].id, 'heartbeat');
assert.ok(registry.port > 0 && registry.token.length >= 32, '工具服务应监听并带令牌');
assert.ok(!/script|javascript:|onclick/i.test(registry.cards[0].html), '卡片 HTML 必须去掉脚本与事件属性：' + registry.cards[0].html);

const post = (token, body) => fetch('http://127.0.0.1:' + registry.port + '/tool', {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-ext-token': token },
  body: JSON.stringify(body),
});
const okRes = await post(registry.token, { extId: 'demo', name: 'echo', args: { text: '你好' } });
assert.equal(okRes.status, 200);
const okBody = await okRes.json();
assert.ok(Array.isArray(okBody.content) && okBody.content[0] && okBody.content[0].type === 'text', '工具结果应包成 MCP content');
const inner = JSON.parse(okBody.content[0].text);
assert.equal(inner.echo, '你好');
assert.equal(inner.via, 'demo');

const noToken = await post('', { extId: 'demo', name: 'echo', args: { text: 'x' } });
assert.equal(noToken.status, 401);
assert.equal((await noToken.json()).code, 'EXT_UNAUTHORIZED');

const missing = await post(registry.token, { extId: 'demo', name: 'nope', args: {} });
assert.equal(missing.status, 404);
assert.equal((await missing.json()).code, 'EXT_TOOL_NOT_FOUND');

const bad = await host.setEnabled('bad', true);
assert.equal(bad.ok, false);
assert.match(String(bad.error), /没有在 manifest\.permissions\.tools 里声明/);

await host.setEnabled('demo', false);
const empty = JSON.parse(fs.readFileSync(registryFile, 'utf8'));
assert.deepEqual(empty.tools, []);
assert.deepEqual(empty.cards, []);
assert.deepEqual(empty.jobs, []);

// --- MCP 侧：读注册表、zod 形状、动态装卸 ---
const mcpRegistryFile = path.join(tmp, 'mcp-registry.json');
fs.writeFileSync(mcpRegistryFile, JSON.stringify({
  version: 1,
  port: 34567,
  token: 'a'.repeat(32),
  tools: [{
    name: 'stellar_ext_demo_echo',
    extId: 'demo',
    tool: 'echo',
    description: '回显',
    input: { text: { type: 'string', required: true } },
  }],
  cards: [],
  jobs: [],
  updatedAt: Date.now(),
}));
const parsed = parseRegistry(JSON.parse(fs.readFileSync(mcpRegistryFile, 'utf8')));
assert.equal(parsed.tools.length, 1);
assert.equal(parsed.tools[0].extId, 'demo');
assert.throws(() => parseRegistry({ tools: [{ name: 'bad', extId: 'bad', tool: 'bad', input: {} }] }), /不合法/);
const shape = buildZodShape({ text: { type: 'string', required: true }, count: { type: 'integer', required: false } }, z);
assert.equal(shape.text.safeParse('x').success, true);
assert.equal(shape.text.safeParse(1).success, false);
assert.equal(shape.count.isOptional(), true);

const fakeRegistered = new Map();
let listChanged = 0;
const fakeServer = {
  tool(name, description, inputShape, handler) {
    fakeRegistered.set(name, { name, description, inputShape, handler });
    return { remove() { fakeRegistered.delete(name); } };
  },
  sendToolListChanged() { listChanged += 1; },
};
const installer = installExtensionTools(fakeServer, {
  registryFile: mcpRegistryFile,
  z,
  log: (line) => logs.push(line),
  watchIntervalMs: 60000,
});
await installer.ready;
assert.deepEqual(installer.names(), ['stellar_ext_demo_echo']);
assert.equal(shape.count.safeParse(undefined).success, true, '可选参数应 optional');
fs.writeFileSync(mcpRegistryFile, JSON.stringify({ version: 1, port: 0, token: '', tools: [], cards: [], jobs: [], updatedAt: Date.now() }));
await installer.sync();
assert.deepEqual(installer.names(), []);
assert.ok(listChanged >= 1, '工具列表变化应通知 MCP');
installer.stop();

// --- 面板清单：内置 + 扩展卡片 ---
const htmlFile = path.join(tmp, 'index.html');
fs.writeFileSync(htmlFile, '<main><section class="card" id="aCard" data-tab="overview"><h2>A 卡</h2></section><section class="card" id="bCard" data-tab="her" data-card-module="/js/cards/b.js"><h2>B 卡</h2></section></main>');
const panelRegistry = path.join(tmp, 'panel-registry.json');
fs.writeFileSync(panelRegistry, JSON.stringify({
  version: 1,
  tools: [],
  cards: [{ id: 'ext_demo_status', extId: 'demo', title: '演示状态', tab: 'developer', order: 42, html: '<p>ok</p><script>alert(1)</script>' }],
  jobs: [],
}));
const manifest = buildCardsManifest({ htmlFile, registryFile: panelRegistry });
assert.equal(manifest.ok, true);
assert.equal(manifest.builtinCount, 2);
assert.equal(manifest.extensionCount, 1);
const builtinB = manifest.cards.find((card) => card.id === 'bCard');
assert.equal(builtinB.module, '/js/cards/b.js');
const extCard = manifest.cards.find((card) => card.id === 'ext_demo_status');
assert.equal(extCard.source, 'extension');
assert.ok(!/<script/i.test(extCard.html), '面板侧也要去掉脚本');

// --- 模板与脚手架存在，且模板不会被宿主当成扩展 ---
const templateDir = path.join(root, 'plugins', 'stellar', 'extensions', '_template');
assert.ok(fs.existsSync(path.join(templateDir, 'manifest.json')), '模板 manifest 必须存在');
assert.ok(fs.existsSync(path.join(templateDir, 'index.js')), '模板入口必须存在');
assert.ok(fs.existsSync(path.join(templateDir, 'tools', 'echo.js')), '模板工具必须存在');
const templateManifest = JSON.parse(fs.readFileSync(path.join(templateDir, 'manifest.json'), 'utf8'));
assert.equal(templateManifest.enabled, false, '模板默认关闭');
assert.deepEqual(templateManifest.permissions.tools, ['echo']);
assert.ok(fs.existsSync(path.join(root, 'scripts', 'scaffold-extension.mjs')), '脚手架必须存在');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
assert.equal(pkg.scripts['new:extension'], 'node scripts/scaffold-extension.mjs extension');
const realHost = new ExtensionHost({ extensionsDir: path.join(root, 'plugins', 'stellar', 'extensions'), stateDir, registryFile: path.join(tmp, 'unused.json') });
assert.ok(!realHost.discover().some((item) => item.id.startsWith('_')), '下划线模板不能被 discover');

await host.publishRegistry();
host.toolServer?.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('extension-api: all checks passed (host tools/cards/jobs, MCP proxy, panel manifest, template/scaffold)');
