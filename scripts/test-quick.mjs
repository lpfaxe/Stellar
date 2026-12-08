// Fast core regression suite (<30s): fixtures and mocks only, never touches live QQ/DSH.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('..', import.meta.url));
const tests = [
  'test-audit-bridge.mjs',
  'test-bridge-social-v2-routes.mjs',
  'test-audit-protocol.mjs',
  'test-audit-security.mjs',
  'test-audit-security-mcp.mjs',
  'test-owner-identity-token.mjs',
  'test-file-read-guards.mjs',
  'test-preset-local-tools.mjs',
  'test-memory-db.mjs',
  'test-memory-facts.mjs',
  'test-memory-inject.mjs',
  'test-panel-memory.mjs',
  'test-token-budget.mjs',
  'test-chat-guard.mjs',
  'test-doc-anchors.mjs',
];

const t0 = Date.now();
let failed = 0;
for (const test of tests) {
  const start = Date.now();
  const result = spawnSync(process.execPath, [path.join(root, 'scripts', test)], {
    cwd: root,
    stdio: 'pipe',
    encoding: 'utf8',
    timeout: 20000,
    env: { ...process.env, QQ_BRIDGE_TEST_LIVE: '0' },
  });
  const ms = Date.now() - start;
  if (result.status !== 0 || result.error) {
    failed++;
    console.error(`FAIL ${test} (${ms}ms): ${result.error?.message || `exit ${result.status}`}`);
    if (result.stdout) process.stderr.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
  } else {
    console.log(`PASS ${test} (${ms}ms)`);
  }
}

const totalMs = Date.now() - t0;
console.log(`\nQuick suite: ${tests.length - failed}/${tests.length} scripts passed in ${(totalMs / 1000).toFixed(2)}s.`);
process.exitCode = failed ? 1 : 0;
