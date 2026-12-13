#!/usr/bin/env node
// 启动级链接冒烟检查（零副作用：不占锁、不连网、不写状态、不启端口）。
// 覆盖：1) 静态相对导入/导出检查；2) bridge.js --check-boot；3) plugin/lib/index.js ESM 链接；
//       4) 可选 stellar-manager/server.mjs --check-boot。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

function fail(step, code, error, hint, steps) {
  return { ok: false, step, code, error, hint, steps };
}

export function runBootSmoke({ root, skipManager = false } = {}) {
  const cwd = path.resolve(root || path.join(HERE, '..'));
  const steps = [];
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-boot-smoke-'));
  const env = {
    ...process.env,
    DSH_HOME: tmpHome,
    STELLAR_NO_TUNNEL: '1',
    SURFCORE_NO_TUNNEL: '1',
  };

  const runNode = (args, runCwd = cwd) => spawnSync(process.execPath, args, {
    cwd: runCwd,
    env,
    encoding: 'utf8',
    timeout: 30000,
    maxBuffer: 16 * 1024 * 1024,
  });

  try {
    // 1. 静态模块导出检查
    const exportsScript = path.join(cwd, 'scripts', 'check-module-exports.mjs');
    if (fs.existsSync(exportsScript)) {
      const r = runNode([exportsScript, cwd]);
      const out = ((r.stdout || '') + (r.stderr || '')).trim();
      const ok = r.status === 0;
      steps.push({ id: 'module-exports', ok, output: out.slice(0, 600) });
      if (!ok) {
        return fail('module-exports', 'BOOT_MODULE_EXPORTS', out.split('\n')[0] || '相对导入存在缺失导出', '跑 node scripts/check-module-exports.mjs 修复缺失 export', steps);
      }
    }

    // 2. bridge.js ESM 链接启动冒烟
    const bridgeFile = path.join(cwd, 'src', 'bridge.js');
    if (fs.existsSync(bridgeFile)) {
      const r = runNode([bridgeFile, '--check-boot']);
      const out = ((r.stdout || '') + (r.stderr || '')).trim();
      const ok = r.status === 0 && /bridge-boot-smoke:\s*OK/.test(out);
      steps.push({ id: 'bridge-boot', ok, output: out.slice(0, 600) });
      if (!ok) {
        return fail('bridge-boot', 'BOOT_BRIDGE_LINK', out.split('\n').slice(0, 4).join(' | ') || 'bridge.js 启动链接失败', '跑 node src/bridge.js --check-boot 排查 SyntaxError 或缺失导出', steps);
      }
    }

    // 3. stellar 插件入口 ESM 链接冒烟
    const pluginIndex = path.join(cwd, 'plugins', 'stellar', 'lib', 'index.js');
    if (fs.existsSync(pluginIndex)) {
      const url = pathToFileURL(pluginIndex).href;
      const r = runNode(['--input-type=module', '-e', `await import(${JSON.stringify(url)}); console.log('plugin-boot-smoke: OK');`]);
      const out = ((r.stdout || '') + (r.stderr || '')).trim();
      const ok = r.status === 0 && /plugin-boot-smoke:\s*OK/.test(out);
      steps.push({ id: 'plugin-boot', ok, output: out.slice(0, 600) });
      if (!ok) {
        return fail('plugin-boot', 'BOOT_PLUGIN_LINK', out.split('\n').slice(0, 4).join(' | ') || 'plugins/stellar/lib/index.js 链接失败', '检查 plugins/stellar/lib/index.js 及其相对导入模块', steps);
      }
    }

    // 4. stellar-manager 控制台启动链接冒烟（优先 publish 树内副本，再回退上级兄弟目录）
    const managerCandidates = [
      path.join(cwd, 'stellar-manager', 'server.mjs'),
      path.resolve(cwd, '..', 'stellar-manager', 'server.mjs'),
    ];
    const managerServer = managerCandidates.find((p) => fs.existsSync(p));
    if (!skipManager && managerServer) {
      const r = runNode([managerServer, '--check-boot'], path.dirname(managerServer));
      const out = ((r.stdout || '') + (r.stderr || '')).trim();
      const ok = r.status === 0 && /panel-boot-smoke:\s*OK/.test(out);
      steps.push({ id: 'panel-boot', ok, output: out.slice(0, 600) });
      if (!ok) {
        return fail('panel-boot', 'BOOT_PANEL_LINK', out.split('\n').slice(0, 4).join(' | ') || 'stellar-manager/server.mjs 链接失败', '跑 node ../stellar-manager/server.mjs --check-boot 排查报错', steps);
      }
    }

    return { ok: true, root: cwd, steps };
  } finally {
    try { fs.rmSync(tmpHome, { recursive: true, force: true }); } catch { /* 可忽略：临时目录清理 */ }
  }
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log('用法：node scripts/check-boot-smoke.mjs [--root <dir>] [--skip-manager] [--json]');
    return;
  }
  const arg = (name, fallback) => {
    const i = argv.indexOf(name);
    return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
  };
  const res = runBootSmoke({
    root: arg('--root', path.join(HERE, '..')),
    skipManager: argv.includes('--skip-manager'),
  });
  if (argv.includes('--json')) {
    console.log(JSON.stringify(res, null, 2));
  } else if (res.ok) {
    console.log('boot-smoke: OK（' + res.steps.map((s) => s.id).join(' / ') + '）');
  } else {
    console.error('boot-smoke: FAIL [' + res.code + '] ' + res.error);
    console.error('hint: ' + res.hint);
  }
  process.exitCode = res.ok ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) main();
