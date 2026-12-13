#!/usr/bin/env node
// test-boot-smoke：验证真实仓库启动链接冒烟通过，且缺失 export 时必被拦下并带结构化 code/hint。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runBootSmoke } from './check-boot-smoke.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 1. 真实仓库（跳过 manager 与含 manager）
{
  const r = runBootSmoke({ root: ROOT, skipManager: true });
  assert.equal(r.ok, true, 'real repo skipManager boot smoke failed: ' + JSON.stringify(r));
  assert.ok(r.steps.some((s) => s.id === 'bridge-boot' && s.ok), 'bridge-boot should run and pass');
  assert.ok(r.steps.some((s) => s.id === 'plugin-boot' && s.ok), 'plugin-boot should run and pass');

  const managerExists = fs.existsSync(path.resolve(ROOT, '..', 'stellar-manager', 'server.mjs'));
  if (managerExists) {
    const full = runBootSmoke({ root: ROOT, skipManager: false });
    assert.equal(full.ok, true, 'full boot smoke with stellar-manager failed: ' + JSON.stringify(full));
    assert.ok(full.steps.some((s) => s.id === 'panel-boot' && s.ok), 'panel-boot should pass');
  }
}

// 2. 负向对照：bridge 导入缺失导出时必须失败且带 code/hint
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'boot-smoke-neg-'));
  try {
    fs.mkdirSync(path.join(tmp, 'src', 'bridge'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'src', 'bridge', 'core.js'), 'const MISSING_CONST = 1;\n', 'utf8');
    fs.writeFileSync(path.join(tmp, 'src', 'bridge.js'), "import { MISSING_CONST } from './bridge/core.js';\nif (process.argv.includes('--check-boot')) process.exit(0);\n", 'utf8');
    const r = runBootSmoke({ root: tmp, skipManager: true });
    assert.equal(r.ok, false, 'broken export must fail');
    assert.equal(r.code, 'BOOT_BRIDGE_LINK');
    assert.ok(typeof r.hint === 'string' && r.hint.length > 0, 'failure must carry hint');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

console.log('✅ test-boot-smoke 通过');
