// P1 工具描述符契约（2026-12-11）：名称/说明/schema 只在 descriptors.js 维护。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { TOOL_DESCRIPTORS, TOOL_DESCRIPTOR_NAMES } from '../src/tools/descriptors.js';
import { isWriteToolName, declaredCapabilityForWrite } from '../src/tool-registry.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const mcpFile = path.join(root, 'src', 'mcp-snowluma-safe.js');
const catalogFile = path.join(root, 'src', 'tools', 'generated', 'catalog.json');
const mcp = fs.readFileSync(mcpFile, 'utf8');

assert.equal(TOOL_DESCRIPTOR_NAMES.length, 79, '描述符应为 79 个（P0 实测直接注册数）');
assert.equal(new Set(TOOL_DESCRIPTOR_NAMES).size, TOOL_DESCRIPTOR_NAMES.length, '描述符名称有重复');
for (const name of TOOL_DESCRIPTOR_NAMES) {
  const d = TOOL_DESCRIPTORS[name];
  assert.equal(d.name, name, '描述符 name 字段不一致：' + name);
  assert.ok(d.description && d.description.trim(), '描述符说明为空：' + name);
  assert.ok(d.input && typeof d.input === 'object', '描述符参数不是对象：' + name);
  if (isWriteToolName(name)) assert.ok(declaredCapabilityForWrite(name), '写工具没有声明 capability：' + name);
}

const called = [...mcp.matchAll(/registerDescriptor\(server,\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
assert.equal(called.length, 79, 'MCP 里 registerDescriptor 调用应为 79 个，实际 ' + called.length);
assert.equal(new Set(called).size, called.length, 'MCP 里 registerDescriptor 调用有重复');
assert.deepEqual([...called].sort(), [...TOOL_DESCRIPTOR_NAMES].sort(), 'MCP 注册的工具与描述符不一致');

const direct = [...mcp.matchAll(/server\.tool\(\s*['"]/g)];
assert.equal(direct.length, 0, 'MCP 里仍有直接 server.tool(名称...) 注册：' + direct.length);

const catalog = JSON.parse(fs.readFileSync(catalogFile, 'utf8'));
assert.equal(catalog.count, 79, '目录工具数应为 79');
assert.equal(catalog.tools.length, 79, '目录 tools 长度应为 79');
assert.deepEqual(catalog.tools.map((t) => t.name), TOOL_DESCRIPTOR_NAMES, '目录顺序/名称与描述符不一致');
for (const tool of catalog.tools) {
  assert.equal(tool.description, TOOL_DESCRIPTORS[tool.name].description, '目录说明与描述符不一致：' + tool.name);
  assert.deepEqual(tool.inputKeys, Object.keys(TOOL_DESCRIPTORS[tool.name].input || {}), '目录参数键与描述符不一致：' + tool.name);
}

const check = spawnSync(process.execPath, [path.join(root, 'scripts', 'gen-tools.mjs'), '--check'], { cwd: root, encoding: 'utf8' });
assert.equal(check.status, 0, 'gen-tools --check 失败：' + (check.stderr || check.stdout));
console.log('tool-descriptors: all checks passed (' + called.length + ' descriptors, ' + catalog.count + ' catalog entries)');
