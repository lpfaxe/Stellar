#!/usr/bin/env node
// 发布门禁：把 AGENTS.md §1.8 的检查压成一条命令。
// 只读，不生成清单、不改版本、不推送。失败时输出可行动的 code / error / hint。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = path.dirname(fileURLToPath(import.meta.url));

function defaultRun({ cmd, args, cwd }) {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', timeout: 180000, maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '', error: r.error ? String(r.error.message || r.error) : '' };
}

function fail(step, code, error, hint) {
  return { ok: false, step, code, error, hint };
}

export function runReleaseGate({ root, artifact = '', withTests = false, run = defaultRun } = {}) {
  const cwd = path.resolve(root || path.join(HERE, '..'));
  const steps = [];
  const record = (id, label, ok, extra = {}) => steps.push({ id, label, ok, ...extra });

  const git = run({ cmd: 'git', args: ['status', '--porcelain'], cwd });
  if (git.status !== 0) {
    record('clean', '工作区干净', false, { error: (git.stderr || git.error || '').trim().slice(0, 400) });
    return { ...fail('clean', 'GATE_NO_GIT', '读不到 git 状态：' + (git.stderr || git.error || 'git status 失败').trim().slice(0, 300), '在 stellar-publish 的 git 工作树里跑；dev 树没有 .git'), steps };
  }
  if (git.stdout.trim()) {
    record('clean', '工作区干净', false, { error: git.stdout.trim().split('\n').slice(0, 10).join('\n') });
    return { ...fail('clean', 'GATE_DIRTY_TREE', '工作区有未提交文件，不能发布', '先提交或还原；不要用 git add -A，只 add 自己改过的路径'), steps };
  }
  record('clean', '工作区干净', true);

  const manifest = run({ cmd: process.execPath, args: ['scripts/release-manifest.mjs', '--verify-ref', 'HEAD'], cwd });
  const manifestOut = (manifest.stdout || '') + (manifest.stderr || '');
  const manifestOk = manifest.status === 0 && /问题\s*0\s*个/.test(manifestOut);
  record('manifest', '清单 verify-ref HEAD', manifestOk, { output: manifestOut.trim().slice(0, 1200) });
  if (!manifestOk) {
    return { ...fail('manifest', 'GATE_MANIFEST', '安装清单与 HEAD 不一致（' + manifestOut.trim().split('\n').slice(-1)[0] + '）', '先跑 node scripts/release-manifest.mjs，提交清单，再重跑本门禁'), steps };
  }

  const privacy = run({ cmd: process.execPath, args: ['scripts/privacy-scan.mjs', '--strict'], cwd });
  const privacyOut = (privacy.stdout || '') + (privacy.stderr || '');
  const privacyOk = privacy.status === 0;
  record('privacy', '隐私扫描 --strict', privacyOk, { output: privacyOut.trim().slice(0, 1200) });
  if (!privacyOk) {
    return { ...fail('privacy', 'GATE_PRIVACY', '隐私扫描失败或扫描不完整', '按输出处理命中项；不要用 --strict 以外的宽松模式发版'), steps };
  }

  // 启动级冒烟：防止核心导出缺失导致发布后桥接/插件启动即死（2026-12-12 事故）。
  if (fs.existsSync(path.join(cwd, 'scripts', 'check-boot-smoke.mjs'))) {
    const boot = run({ cmd: process.execPath, args: ['scripts/check-boot-smoke.mjs', '--skip-manager', '--root', cwd], cwd });
    const bootOut = ((boot.stdout || '') + (boot.stderr || '')).trim();
    const bootOk = boot.status === 0;
    record('boot', '启动链接冒烟', bootOk, { output: bootOut.slice(0, 1200) });
    if (!bootOk) {
      return { ...fail('boot', 'GATE_BOOT_SMOKE', '启动链接冒烟失败：' + (bootOut.split('\n')[0] || 'exit ' + boot.status), '跑 node scripts/check-boot-smoke.mjs --skip-manager 排查缺失导出或链接错误'), steps };
    }
  }

  // 排除清单检查：本机独占文件不得进公开仓库跟踪列表。
  const excludeFile = path.join(cwd, 'scripts', 'sync-exclude.json');
  if (fs.existsSync(excludeFile)) {
    let excluded = [];
    try {
      const parsed = JSON.parse(fs.readFileSync(excludeFile, 'utf8'));
      const stellarFiles = Array.isArray(parsed?.stellarFiles) ? parsed.stellarFiles.map(String) : [];
      const managerFiles = Array.isArray(parsed?.managerFiles) ? parsed.managerFiles.map((f) => 'stellar-manager/' + String(f)) : [];
      excluded = [...stellarFiles, ...managerFiles];
    } catch (error) {
      record('exclude', '本机文件排除校验', false, { error: String(error?.message || error) });
      return { ...fail('exclude', 'GATE_EXCLUDED_FILE', 'sync-exclude.json 解析失败', '检查 scripts/sync-exclude.json 格式'), steps };
    }
    const ls = run({ cmd: 'git', args: ['ls-files', '-z'], cwd });
    const tracked = new Set((ls.stdout || '').split('\0').filter(Boolean));
    const leaked = excluded.filter((f) => tracked.has(f));
    const excludeOk = ls.status === 0 && leaked.length === 0;
    record('exclude', '本机文件排除校验', excludeOk, { leaked });
    if (!excludeOk) {
      return { ...fail('exclude', 'GATE_EXCLUDED_FILE', '公开仓库误包含了本机独占文件：' + leaked.join('、'), '从 git 跟踪列表移除这些文件（git rm --cached），并更新安装清单'), steps };
    }
  }

  if (artifact) {
    const verify = run({ cmd: process.execPath, args: ['scripts/release-manifest.mjs', '--verify', artifact], cwd });
    const out = (verify.stdout || '') + (verify.stderr || '');
    const ok = verify.status === 0 && /不符\s*0/.test(out) && /缺失\s*0/.test(out);
    record('artifact', '真实制品核对', ok, { output: out.trim().slice(0, 1200) });
    if (!ok) {
      return { ...fail('artifact', 'GATE_ARTIFACT', '制品与清单不一致（' + out.trim().split('\n').slice(-1)[0] + '）', '重新解压 Release 包后跑 --artifact；不要用工作区字节代替制品'), steps };
    }
  }

  if (withTests) {
    for (const test of ['test-release-manifest.mjs', 'test-version.mjs']) {
      const r = run({ cmd: process.execPath, args: ['scripts/' + test], cwd });
      const out = ((r.stdout || '') + (r.stderr || '')).trim();
      record(test, test, r.status === 0, { output: out.slice(0, 800) });
      if (r.status !== 0) return { ...fail(test, 'GATE_TEST', test + ' 失败', '先修测试；这是发布门禁的一部分'), steps };
    }
  }

  return { ok: true, root: cwd, artifact: artifact || null, steps };
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log('用法：node scripts/release-gate.mjs [--root <dir>] [--artifact <解压目录>] [--with-tests] [--json]');
    console.log('检查：工作区干净 → 清单 verify-ref HEAD → 隐私扫描 --strict → 启动冒烟 → 排除清单；--artifact 再加真实制品核对。');
    return;
  }
  const arg = (name, fallback) => {
    const i = argv.indexOf(name);
    return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
  };
  const root = arg('--root', path.join(HERE, '..'));
  const result = runReleaseGate({ root, artifact: arg('--artifact', ''), withTests: argv.includes('--with-tests') });
  if (argv.includes('--json')) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log('Release gate: ' + result.root);
    for (const s of result.steps || []) console.log('  ' + (s.ok ? '✓' : '✗') + ' ' + s.id + (s.error ? ' — ' + s.error.split('\n')[0] : ''));
    if (!result.ok) {
      console.log('\nFAIL [' + result.code + '] ' + result.error);
      console.log('hint: ' + result.hint);
    } else {
      console.log('\nPASS：发布门禁全部通过' + (result.artifact ? '（含制品核对）' : ''));
    }
  }
  process.exitCode = result.ok ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) main();
