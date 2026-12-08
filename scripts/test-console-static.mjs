// 控制台轻量引导页静态契约：2026-12-08 原 5,464 行旧控制台已精简为跳转 :3300 新版面板的轻页，
// 这里校验页面体量、唯一元素 ID、:3300 入口、脚本语法与不主动拉取接口契约。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const htmlPath = path.join(ROOT, 'public', 'console.html');
const html = fs.readFileSync(htmlPath, 'utf8');
const lines = html.split(/\r?\n/).length;
const bytes = Buffer.byteLength(html, 'utf8');

let bad = 0;
const ok = (cond, name, extra = '') => {
  if (cond) console.log(`  OK   ${name}${extra ? ' — ' + extra : ''}`);
  else { bad++; console.log(`  FAIL ${name}${extra ? ' — ' + extra : ''}`); }
};

console.log('## 轻量页体量与元素 ID');
ok(lines <= 200 && bytes <= 10240, '引导页保持轻量', `${lines} 行 / ${bytes} B`);
const ids = [...html.matchAll(/\sid="([A-Za-z0-9_-]+)"/g)].map((m) => m[1]);
const dups = [...new Set(ids.filter((v, i) => ids.indexOf(v) !== i))];
ok(dups.length === 0, 'ID 唯一', dups.length ? `重复：${dups.join(', ')}` : `共 ${ids.length} 个`);
ok(ids.includes('goPanelBtn'), '包含 :3300 面板跳转按钮 goPanelBtn');

console.log('## :3300 面板引导契约');
ok(html.includes(':3300'), '包含 :3300 端口入口');
ok(html.includes('stellar-manager'), '指明新面板所在目录 stellar-manager');
ok(!/fetch\(|XMLHttpRequest/.test(html), '静态引导页不在加载时主动请求后端接口');

console.log('## JS 语法');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
ok(scripts.length >= 1, '包含内联引导脚本', `${scripts.length} 段`);
const big = scripts.sort((a, b) => b.length - a.length)[0] || '';
try { new Function(big); ok(true, '引导 script 语法可解析', `${big.length} 字符`); }
catch (e) { ok(false, '引导 script 语法', e.message); }

console.log(bad === 0 ? '\n全部通过' : `\n${bad} 项失败`);
if (bad > 0) process.exit(1);
