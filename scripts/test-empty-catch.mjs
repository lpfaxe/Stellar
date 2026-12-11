/**
 * 空 catch 扫描（P2-3）：运行时里不允许出现「没有任何注释/日志」的空 catch。
 * 允许明确标注的兜底：注释里必须写「可忽略」或「留证」；写了「留证」的风险类还必须带 console.error。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { findEmptyCatches, classifyCatch } from './empty-catch-lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TARGETS = [
  path.join(ROOT, 'src'),
  path.join(ROOT, 'plugins', 'stellar'),
  path.join(ROOT, '..', 'stellar-manager', 'lib'),
  path.join(ROOT, '..', 'stellar-manager', 'public', 'js'),
];
function walk(dir, out = []) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (e.name === 'node_modules' || e.name === '.git' || e.name === '_backups' || e.name === 'docs') continue;
    if (e.name === 'scripts' && dir.endsWith(path.join('plugins', 'stellar'))) continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) walk(abs, out);
    else if (/\.(js|mjs|cjs)$/.test(e.name)) out.push(abs);
  }
  return out;
}

test('运行时没有未标注的空 catch', () => {
  const bad = [];
  let total = 0;
  for (const file of TARGETS.flatMap((d) => walk(d))) {
    const text = fs.readFileSync(file, 'utf8');
    for (const row of findEmptyCatches(text)) {
      total += 1;
      if (!/可忽略|留证/.test(row.body)) {
        bad.push(path.relative(ROOT, file) + ':' + row.line);
        continue;
      }
      const c = classifyCatch(row.context);
      if (c.kind === 'risky' && /留证/.test(row.body) && !/console\.error/.test(row.body)) {
        bad.push(path.relative(ROOT, file) + ':' + row.line + '（风险类缺 console.error）');
      }
    }
  }
  assert.equal(bad.length, 0, '未标注/风险类缺日志的空 catch：\n' + bad.slice(0, 30).join('\n'));
  assert.ok(total >= 0);
});

test('scheduler 的定时器不再静默吞错', () => {
  const src = fs.readFileSync(path.join(ROOT, 'plugins', 'stellar', 'lib', 'scheduler.js'), 'utf8');
  assert.doesNotMatch(src, /\.catch\(\(\) => \{\}\)/);
  assert.match(src, /\.catch\(\(error\) => log\('\[调度\] 定时器任务失败/);
});
