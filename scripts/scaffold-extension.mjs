#!/usr/bin/env node
/**
 * 扩展脚手架（P2）：
 *   node scripts/scaffold-extension.mjs extension <id> [显示名]
 *   node scripts/scaffold-extension.mjs tool <扩展id> <工具名>
 *   node scripts/scaffold-extension.mjs card <扩展id> <卡片id> [标题]
 *
 * 只写 plugins/stellar/extensions/ 下的文件；不动运行态数据，不启用扩展。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXT_DIR = path.join(ROOT, 'plugins', 'stellar', 'extensions');
const TEMPLATE = path.join(EXT_DIR, '_template');
const ID_RE = /^[a-z][a-z0-9_-]{1,31}$/;
const NAME_RE = /^[a-z][a-z0-9_]{0,31}$/;

function fail(message, hint) {
  console.error('错误：' + message);
  if (hint) console.error('下一步：' + hint);
  process.exit(1);
}

function assertId(id, what) {
  if (!ID_RE.test(String(id || ''))) fail(what + ' 只能用小写字母开头，后面跟小写字母/数字/_/-，长度 2-32：' + id, '例：node scripts/scaffold-extension.mjs extension demo-ext');
  if (id.startsWith('_') || id.startsWith('.')) fail(what + ' 不能以下划线或点开头（宿主会跳过）：' + id);
}

function assertName(name, what) {
  if (!NAME_RE.test(String(name || ''))) fail(what + ' 只能用小写字母开头，后面跟小写字母/数字/_，长度 1-32：' + name);
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    fail('读不懂 ' + file + '：' + (error && error.message ? error.message : error), '检查 JSON 是否合法后重试');
  }
}

function writeJson(file, value) {
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
}

function ensureExtension(extId) {
  assertId(extId, '扩展 id');
  const dir = path.join(EXT_DIR, extId);
  if (!fs.existsSync(dir)) fail('扩展不存在：' + dir, '先 node scripts/scaffold-extension.mjs extension ' + extId + ' 建一个');
  const manifestFile = path.join(dir, 'manifest.json');
  if (!fs.existsSync(manifestFile)) fail('扩展缺 manifest.json：' + dir, '补一个 manifest.json 再试');
  return { dir, manifestFile, manifest: readJson(manifestFile) };
}

function addPermission(manifest, key, value) {
  manifest.permissions = manifest.permissions && typeof manifest.permissions === 'object' ? manifest.permissions : {};
  const list = Array.isArray(manifest.permissions[key]) ? manifest.permissions[key] : [];
  if (!list.includes(value)) list.push(value);
  manifest.permissions[key] = list;
}

function scaffoldExtension(id, name) {
  assertId(id, '扩展 id');
  const display = String(name || id).trim() || id;
  const target = path.join(EXT_DIR, id);
  if (fs.existsSync(target)) fail('目标已存在：' + target, '换一个 id，或直接改已有扩展');
  if (!fs.existsSync(TEMPLATE)) fail('模板目录不存在：' + TEMPLATE, '从 git 恢复 plugins/stellar/extensions/_template');
  fs.cpSync(TEMPLATE, target, { recursive: true });
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!/\.(js|json|md)$/.test(entry.name)) continue;
      const text = fs.readFileSync(full, 'utf8');
      const replaced = text.split('__ID__').join(id).split('__NAME__').join(display);
      if (replaced !== text) fs.writeFileSync(full, replaced);
    }
  };
  walk(target);
  const manifest = readJson(path.join(target, 'manifest.json'));
  manifest.id = id;
  manifest.name = display;
  writeJson(path.join(target, 'manifest.json'), manifest);
  console.log('已创建扩展：' + path.relative(ROOT, target));
  console.log('下一步：改 manifest.json 的 permissions，再补 tools/ 或 cards/；开启在控制台「扩展」页。');
}

function scaffoldTool(extId, toolName) {
  assertName(toolName, '工具名');
  const { dir, manifestFile, manifest } = ensureExtension(extId);
  const file = path.join(dir, 'tools', toolName + '.js');
  if (fs.existsSync(file)) fail('工具文件已存在：' + path.relative(ROOT, file), '换一个名字，或直接编辑现有文件');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `export const tool = {
  name: '${toolName}',
  description: '示例扩展工具：把 text 原样回显（请改成真实用途）。',
  input: {
    text: { type: 'string', required: true, description: '要回显的文字' },
  },
  async handler(args) {
    return { ok: true, echo: String(args && args.text != null ? args.text : '') };
  },
};
`);
  addPermission(manifest, 'tools', toolName);
  writeJson(manifestFile, manifest);
  console.log('已创建工具：' + path.relative(ROOT, file));
  console.log('工具名：stellar_ext_' + extId + '_' + toolName + '（重启 DSH 后出现在工具列表）');
}

function scaffoldCard(extId, cardId, title) {
  assertName(cardId, '卡片 id');
  const { dir, manifestFile, manifest } = ensureExtension(extId);
  const file = path.join(dir, 'cards', cardId + '.js');
  if (fs.existsSync(file)) fail('卡片文件已存在：' + path.relative(ROOT, file), '换一个名字，或直接编辑现有文件');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const display = String(title || cardId).trim() || cardId;
  fs.writeFileSync(file, `export const card = {
  id: '${cardId}',
  title: '${display.replace(/'/g, "\\'")}',
  tab: 'developer',
  order: 900,
  html: '<p>这张卡由扩展 ${extId} 注册。</p>',
};
`);
  addPermission(manifest, 'cards', cardId);
  writeJson(manifestFile, manifest);
  console.log('已创建卡片：' + path.relative(ROOT, file));
  console.log('卡片 id：ext_' + extId + '_' + cardId + '（控制台 15 秒内刷新出来）');
}

const [command, ...args] = process.argv.slice(2);
try {
  if (command === 'extension') scaffoldExtension(args[0], args[1]);
  else if (command === 'tool') scaffoldTool(args[0], args[1]);
  else if (command === 'card') scaffoldCard(args[0], args[1], args[2]);
  else fail('用法：node scripts/scaffold-extension.mjs extension|tool|card ...', '看 docs/guides/EXTENDING.md');
} catch (error) {
  fail(error && error.message ? error.message : String(error), '看 docs/guides/EXTENDING.md 的「脚手架」一节');
}
