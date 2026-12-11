// P1 工具目录生成器（2026-12-11）。
// 唯一来源是 src/tools/descriptors.js；生成物进 git，--check 有差异即失败。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOOL_DESCRIPTORS, TOOL_DESCRIPTOR_NAMES } from '../src/tools/descriptors.js';
import { declaredCapabilityForWrite, isWriteToolName } from '../src/tool-registry.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const catalogFile = path.join(root, 'src', 'tools', 'generated', 'catalog.json');
const markdownFile = path.join(root, 'docs', 'contracts', 'tool-catalog.md');

function buildCatalog() {
  const tools = TOOL_DESCRIPTOR_NAMES.map((name) => {
    const descriptor = TOOL_DESCRIPTORS[name];
    const write = isWriteToolName(name);
    const capability = write ? declaredCapabilityForWrite(name) : null;
    if (write && !capability) throw new Error('写工具没有声明 capability：' + name);
    return {
      name,
      description: descriptor.description,
      write,
      capability: capability || null,
      inputKeys: Object.keys(descriptor.input || {}),
    };
  });
  return {
    version: 1,
    generatedBy: 'scripts/gen-tools.mjs',
    source: 'src/tools/descriptors.js',
    count: tools.length,
    tools,
  };
}

function escapeCell(value) {
  return String(value == null ? '' : value).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function renderMarkdown(catalog) {
  const lines = [];
  lines.push('# 工具目录（生成物）');
  lines.push('');
  lines.push('> 由 scripts/gen-tools.mjs 从 src/tools/descriptors.js 生成，不要手改。');
  lines.push('');
  lines.push('工具共 ' + catalog.count + ' 个；写工具 ' + catalog.tools.filter((t) => t.write).length + ' 个。');
  lines.push('');
  lines.push('| 工具 | 写 | 能力 | 参数 | 说明 |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const tool of catalog.tools) {
    lines.push('| ' + escapeCell(tool.name) + ' | ' + (tool.write ? '是' : '') + ' | ' + escapeCell(tool.capability || '') + ' | ' + escapeCell(tool.inputKeys.join(', ')) + ' | ' + escapeCell(tool.description) + ' |');
  }
  lines.push('');
  return lines.join('\n');
}

function readIfExists(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch { return null; }
}

function main() {
  const check = process.argv.includes('--check');
  const catalog = buildCatalog();
  const catalogText = JSON.stringify(catalog, null, 2) + '\n';
  const markdownText = renderMarkdown(catalog);
  if (check) {
    const problems = [];
    if (readIfExists(catalogFile) !== catalogText) problems.push(path.relative(root, catalogFile));
    if (readIfExists(markdownFile) !== markdownText) problems.push(path.relative(root, markdownFile));
    if (problems.length) {
      console.error('工具目录不是最新：' + problems.join(' / '));
      console.error('跑 node scripts/gen-tools.mjs 重新生成并提交生成物。');
      process.exitCode = 1;
      return;
    }
    console.log('tool-catalog: 生成物一致（' + catalog.count + ' 个工具）');
    return;
  }
  fs.mkdirSync(path.dirname(catalogFile), { recursive: true });
  fs.mkdirSync(path.dirname(markdownFile), { recursive: true });
  fs.writeFileSync(catalogFile, catalogText);
  fs.writeFileSync(markdownFile, markdownText);
  console.log('tool-catalog: 已生成 ' + catalog.count + ' 个工具 → ' + path.relative(root, catalogFile));
}

main();
