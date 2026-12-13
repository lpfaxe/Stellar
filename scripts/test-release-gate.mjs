#!/usr/bin/env node
// test-release-gate：用 fake run 验证门禁顺序和每种失败的结构化 code。
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'scripts', 'release-gate.mjs');
let pass = 0, fail = 0;
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.error('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}
function base() {
  return {
    gitStatus: { status: 0, stdout: '', stderr: '' },
    gitLsFiles: { status: 0, stdout: 'package.json\0README.md\0', stderr: '' },
    manifest: { status: 0, stdout: '清单 10 个，跟踪文件 10 个，问题 0 个', stderr: '' },
    privacy: { status: 0, stdout: '扫描 10 文件，未发现敏感信息', stderr: '' },
    boot: { status: 0, stdout: 'boot-smoke: OK', stderr: '' },
    artifact: { status: 0, stdout: '清单 10 个，不符 0 个，缺失 0 个', stderr: '' },
    test: { status: 0, stdout: 'PASS', stderr: '' }
  };
}
function makeRun(overrides = {}) {
  const res = { ...base(), ...overrides };
  const calls = [];
  const run = ({ cmd, args, cwd }) => {
    calls.push({ cmd, args: [...args], cwd });
    if (cmd === 'git') {
      if (args[0] === 'ls-files') return res.gitLsFiles;
      return res.gitStatus;
    }
    if (args[0] === 'scripts/release-manifest.mjs') {
      if (args.includes('--verify-ref')) return res.manifest;
      if (args.includes('--verify')) return res.artifact;
    }
    if (args[0] === 'scripts/privacy-scan.mjs') return res.privacy;
    if (args[0] === 'scripts/check-boot-smoke.mjs') return res.boot;
    return res.test;
  };
  return { run, calls, res };
}
const { runReleaseGate } = await import(pathToFileURL(SCRIPT).href);

// 1. 全过
{
  const { run, calls } = makeRun();
  const r = runReleaseGate({ root: ROOT, run });
  check('全过 ok', r.ok === true && r.code === undefined, JSON.stringify(r));
  check(
    '全过五步顺序',
    calls.map((c) => c.cmd === 'git' ? `git:${c.args[0]}` : c.args[0]).join(',') ===
      'git:status,scripts/release-manifest.mjs,scripts/privacy-scan.mjs,scripts/check-boot-smoke.mjs,git:ls-files',
    calls.map((c) => c.cmd + ' ' + c.args.join(' ')).join(' | ')
  );
  check('全过 steps 五项都 ok', r.steps.length === 5 && r.steps.every((s) => s.ok), JSON.stringify(r.steps));
}

// 2. 非 git
{
  const { run } = makeRun({ gitStatus: { status: 128, stdout: '', stderr: 'fatal: not a git repository' } });
  const r = runReleaseGate({ root: ROOT, run });
  check('非 git code=GATE_NO_GIT', r.ok === false && r.code === 'GATE_NO_GIT', JSON.stringify(r));
  check('非 git 有 hint', typeof r.hint === 'string' && r.hint.length > 0);
}

// 3. 脏工作区
{
  const { run, calls } = makeRun({ gitStatus: { status: 0, stdout: ' M src/bridge.js\n?? tmp.md\n', stderr: '' } });
  const r = runReleaseGate({ root: ROOT, run });
  check('脏工作区 code=GATE_DIRTY_TREE', r.ok === false && r.code === 'GATE_DIRTY_TREE', JSON.stringify(r));
  check('脏工作区不往下跑', calls.length === 1, 'calls=' + calls.length);
  check('脏工作区 steps 只记 clean', r.steps.length === 1 && r.steps[0].ok === false);
}

// 4. 清单不一致
{
  const { run, calls } = makeRun({ manifest: { status: 0, stdout: '清单 10 个，跟踪文件 10 个，问题 2 个', stderr: '' } });
  const r = runReleaseGate({ root: ROOT, run });
  check('清单失败 code=GATE_MANIFEST', r.ok === false && r.code === 'GATE_MANIFEST', JSON.stringify(r));
  check('清单失败后不跑隐私', calls.length === 2, 'calls=' + calls.length);
  check('清单失败 hint 指向重生成', /release-manifest/.test(r.hint), r.hint);
}

// 5. 隐私扫描失败
{
  const { run } = makeRun({ privacy: { status: 1, stdout: '发现 1 处敏感信息', stderr: '' } });
  const r = runReleaseGate({ root: ROOT, run });
  check('隐私失败 code=GATE_PRIVACY', r.ok === false && r.code === 'GATE_PRIVACY', JSON.stringify(r));
  check('隐私失败 hint 非空', /隐私|命中/.test(r.hint), r.hint);
}

// 6. 启动冒烟失败
{
  const { run } = makeRun({ boot: { status: 1, stdout: '', stderr: 'SyntaxError: missing export' } });
  const r = runReleaseGate({ root: ROOT, run });
  check('启动冒烟失败 code=GATE_BOOT_SMOKE', r.ok === false && r.code === 'GATE_BOOT_SMOKE', JSON.stringify(r));
  check('启动冒烟失败 hint 非空', /check-boot-smoke/.test(r.hint), r.hint);
}

// 7. 排除文件误入公开树
{
  const { run } = makeRun({ gitLsFiles: { status: 0, stdout: 'package.json\0src/net-autoconnect.js\0', stderr: '' } });
  const r = runReleaseGate({ root: ROOT, run });
  check('排除文件泄漏 code=GATE_EXCLUDED_FILE', r.ok === false && r.code === 'GATE_EXCLUDED_FILE', JSON.stringify(r));
  check('排除文件泄漏指出文件名', /net-autoconnect\.js/.test(r.error), r.error);
  const { run: runMgr } = makeRun({ gitLsFiles: { status: 0, stdout: 'package.json\0stellar-manager/lib/net-autoconnect.js\0', stderr: '' } });
  const rMgr = runReleaseGate({ root: ROOT, run: runMgr });
  check('manager排除文件泄漏 code=GATE_EXCLUDED_FILE', rMgr.ok === false && rMgr.code === 'GATE_EXCLUDED_FILE', JSON.stringify(rMgr));
}

// 8. 制品不一致
{
  const { run, calls } = makeRun({ artifact: { status: 0, stdout: '清单 10 个，不符 2 个，缺失 0 个', stderr: '' } });
  const r = runReleaseGate({ root: ROOT, artifact: 'C:/tmp/unpacked', run });
  check('制品失败 code=GATE_ARTIFACT', r.ok === false && r.code === 'GATE_ARTIFACT', JSON.stringify(r));
  check('制品检查确实跑了', calls.some((c) => c.args.includes('--verify') && c.args.includes('C:/tmp/unpacked')), JSON.stringify(calls));
}

// 9. 可选测试失败
{
  const { run } = makeRun({ test: { status: 1, stdout: 'FAIL', stderr: 'boom' } });
  const r = runReleaseGate({ root: ROOT, withTests: true, run });
  check('测试失败 code=GATE_TEST', r.ok === false && r.code === 'GATE_TEST', JSON.stringify(r));
  check('测试失败 step 是 test-release-manifest', (r.step || '').includes('test-release-manifest'), r.step);
}

// 10. 全过且带测试
{
  const { run } = makeRun();
  const r = runReleaseGate({ root: ROOT, withTests: true, run });
  check('带测试全过', r.ok === true && r.steps.length === 7, JSON.stringify(r.steps));
}

// 11. 每个失败都同时有 code 和 hint（失败路径契约）
for (const [name, overrides] of [
  ['no-git', { gitStatus: { status: 128, stdout: '', stderr: 'fatal' } }],
  ['dirty', { gitStatus: { status: 0, stdout: ' M x', stderr: '' } }],
  ['manifest', { manifest: { status: 1, stdout: '', stderr: 'bad' } }],
  ['privacy', { privacy: { status: 1, stdout: '', stderr: 'bad' } }],
  ['boot', { boot: { status: 1, stdout: '', stderr: 'bad' } }],
  ['exclude', { gitLsFiles: { status: 0, stdout: 'src/net-autoconnect.js\0', stderr: '' } }],
  ['artifact', { artifact: { status: 1, stdout: '', stderr: 'bad' } }],
  ['test', { test: { status: 1, stdout: '', stderr: 'bad' } }]
]) {
  const { run } = makeRun(overrides);
  const r = runReleaseGate({ root: ROOT, artifact: 'x', withTests: true, run });
  check('失败契约 ' + name + ' 有 code+hint', r.ok === false && typeof r.code === 'string' && r.code.length > 0 && typeof r.hint === 'string' && r.hint.length > 0, JSON.stringify(r));
}

console.log('\n' + (fail === 0 ? 'PASS release-gate suite: ' + pass + '/' + pass : 'FAIL release-gate suite: ' + pass + ' passed, ' + fail + ' failed'));
process.exitCode = fail === 0 ? 0 : 1;
