#!/usr/bin/env node
// 联网搜索出题自测：你写题目 + 标准答案，脚本跑出「逐题命中 / 耗时」表。
//
// 用法：
//   node scripts/search-bench.mjs                     读 ./search-quiz.json（当前目录）
//   node scripts/search-bench.mjs my-quiz.json        指定题目文件
//   node scripts/search-bench.mjs my-quiz.json --source=auto
//   node scripts/search-bench.mjs my-quiz.json --json 机器可读输出
//   node scripts/search-bench.mjs my-quiz.json --root=C:/Users/<你>/.dsh/stellar
//
// 题目文件（JSON）：
//   {
//     "name": "我的 5 题",
//     "cases": [
//       { "q": "原神当前版本是多少", "answer": "7.2" },
//       { "q": "丝之歌现在打几折", "answer": "25%", "pattern": "25 ?%" }
//     ]
//   }
//   · answer 必填：判分用它的「字面量」做正则（会自动转义）；
//   · pattern 可选：想放宽匹配（比如 25%/7.5折/−25%）时自己写正则；
//   · 命中 = 检索结果的 title / snippet / content 里出现该正则（证据层判定，不代表最终答复一定对）。
//
// 判分口径：这是「检索层」评测 —— 只问「搜到的东西里有没有答案」，不问模型怎么组织语言。
// 想测端到端答复质量，得另外让人/模型判卷（本脚本不做）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { clearSearchCache, webSearch } from '../src/web-search.js';

const SOURCES = ['auto', 'deepseek-api', 'anysearch'];

/** 把答案字面量转成正则（默认口径）。 */
export function answerPattern(item) {
  if (item && typeof item.pattern === 'string' && item.pattern.trim()) return new RegExp(item.pattern, 'i');
  const literal = String(item?.answer ?? '').trim();
  if (!literal) throw new Error('题目缺少 answer（标准答案）');
  return new RegExp(literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
}

/** 命中判定：返回命中的第几条（1 起）+ 命中字段；没中返回 null。 */
export function judgeHit(item, results) {
  const re = answerPattern(item);
  const list = Array.isArray(results) ? results : [];
  for (let i = 0; i < list.length; i++) {
    const r = list[i] || {};
    for (const field of ['title', 'snippet', 'content']) {
      const text = typeof r[field] === 'string' ? r[field] : '';
      if (text && re.test(text)) return { rank: i + 1, field };
    }
  }
  return null;
}

function parseArgs(argv) {
  const args = { file: '', json: false, sources: [], root: path.join(os.homedir(), '.dsh', 'stellar') };
  for (const a of argv) {
    if (a === '--json') args.json = true;
    else if (a.startsWith('--source=')) args.sources = a.slice('--source='.length).split(',').map((s) => s.trim()).filter(Boolean);
    else if (a.startsWith('--root=')) args.root = a.slice('--root='.length);
    else if (!a.startsWith('--')) args.file = a;
  }
  if (!args.sources.length) args.sources = SOURCES;
  for (const s of args.sources) if (!SOURCES.includes(s)) throw new Error(`未知的 source：${s}（可选 ${SOURCES.join(' / ')}）`);
  return args;
}

export function loadQuiz(file) {
  const target = path.resolve(file || 'search-quiz.json');
  if (!fs.existsSync(target)) {
    throw new Error(`找不到题目文件：${target}\n先写一份 JSON（格式见 docs/guides/SEARCH-BENCH.md 或本文件头注释），再跑：node scripts/search-bench.mjs 路径`);
  }
  const text = fs.readFileSync(target, 'utf8');
  const data = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  const cases = Array.isArray(data) ? data : data?.cases;
  if (!Array.isArray(cases) || !cases.length) throw new Error('题目文件里没有 cases 数组（或为空）');
  cases.forEach((c, i) => {
    if (!c || typeof c.q !== 'string' || !c.q.trim()) throw new Error(`第 ${i + 1} 题缺少 q（问题）`);
    answerPattern(c); // 提前校验 answer/pattern，别跑到一半才炸
  });
  return { name: data?.name || path.basename(target), cases };
}

async function runOne(item, source, root) {
  const t0 = Date.now();
  clearSearchCache(); // 不走 5 分钟缓存，测的是真实一次搜索的耗时
  try {
    const res = await webSearch(item.q, { root, provider: source });
    const hit = judgeHit(item, res.results);
    return {
      source,
      ok: true,
      ms: Date.now() - t0,
      hit: Boolean(hit),
      rank: hit?.rank ?? null,
      field: hit?.field ?? '',
      provider: res.provider,
      fallbackFrom: res.fallbackFrom || '',
      n: res.results.length,
      top: res.results[0]?.title ? String(res.results[0].title).slice(0, 48) : '',
      note: res.note || ''
    };
  } catch (error) {
    return { source, ok: false, ms: Date.now() - t0, hit: false, error: String(error?.message || error) };
  }
}

export async function runBench(quiz, sources, root) {
  const rows = [];
  for (const item of quiz.cases) {
    for (const source of sources) rows.push({ q: item.q, answer: item.answer, ...(await runOne(item, source, root)) });
  }
  const summary = sources.map((source) => {
    const mine = rows.filter((r) => r.source === source);
    const hit = mine.filter((r) => r.hit);
    const times = mine.filter((r) => r.ok).map((r) => r.ms);
    return {
      source,
      hits: hit.length,
      total: mine.length,
      avgMs: times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : 0,
      errors: mine.filter((r) => !r.ok).length
    };
  });
  return { quiz: quiz.name, rows, summary };
}

/** 终端里的显示宽度：CJK/全角算 2 格，避免中文表格错位。 */
function dispWidth(s) {
  let w = 0;
  for (const ch of String(s)) w += /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/.test(ch) ? 2 : 1;
  return w;
}
function padTo(s, width) {
  const text = String(s);
  return text + ' '.repeat(Math.max(0, width - dispWidth(text)));
}

function printHuman(report) {
  console.log(`\n题目集：${report.quiz}\n`);
  const heads = ['#', '题目', '源', '命中', '位置', 'ms', '首条标题'];
  const table = report.rows.map((r, i) => {
    const hit = r.ok ? (r.hit ? '✅' : '—') : '💥';
    const where = r.ok ? (r.hit ? `第${r.rank}条·${r.field}` : (r.n ? `0/${r.n}` : '0')) : (r.error || '').slice(0, 26);
    return [String(i + 1), `${r.q}（${r.answer}）`.slice(0, 30), r.source, hit, where, String(r.ms), r.top];
  });
  const widths = heads.map((h, i) => Math.max(2, ...[dispWidth(h), ...table.map((row) => dispWidth(row[i]))]));
  const line = (cells) => cells.map((c, i) => padTo(c, widths[i])).join('  ');
  console.log(line(heads));
  console.log(widths.map((w) => '-'.repeat(w)).join('  '));
  for (const row of table) console.log(line(row));
  console.log('\n汇总：');
  for (const s of report.summary) {
    console.log(`  ${s.source.padEnd(12)} 命中 ${s.hits}/${s.total}  平均 ${s.avgMs}ms${s.errors ? `  失败 ${s.errors}` : ''}`);
  }
  console.log('\n注：命中=检索结果里出现答案（证据层）；auto 会走真实回退链，fallbackFrom 见 --json 输出。\n');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const quiz = loadQuiz(args.file);
  const report = await runBench(quiz, args.sources, args.root);
  if (args.json) console.log(JSON.stringify(report, null, 2));
  else printHuman(report);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(`出题自测失败：${error?.message || error}`);
    process.exitCode = 1;
  });
}
