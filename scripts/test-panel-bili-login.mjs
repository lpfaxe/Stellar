/**
 * 控制台 B站 扫码登录契约（2026-12-02）。
 *
 * 钉住：
 *  1. 面板快照只返回「谁登录了」，绝不回显 sessdata / bili_jct；
 *  2. 没有凭据时核查返回 bili.no-credentials，不联网；
 *  3. 非法扫码 id 直接拒绝，不启动 Edge、不打 B站；
 *  4. server / index / boot / css 的接线都在，避免只写模块没挂上。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.resolve(ROOT, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-panel-bili-login-'));
process.env.DSH_HOME = tmp;
process.env.USERPROFILE = tmp;
process.env.STELLAR_DATA_DIR = path.join(tmp, 'stellar');

const stateDir = path.join(tmp, 'stellar');
const biliDir = path.join(stateDir, 'bili');
fs.mkdirSync(biliDir, { recursive: true });
fs.writeFileSync(path.join(stateDir, 'bili.config.json'), JSON.stringify({
  self: { mid: '1442101234', name: '小肥鱼' },
  owner: { mid: '3025145051', name: '主人' },
}), 'utf8');

const mod = await import(pathToFileURL(path.join(REPO, 'stellar-manager', 'lib', 'bili-login.js')).href);

let bad = 0;
function ok(cond, name, extra = '') {
  if (cond) console.log('  OK   ' + name + (extra ? ' — ' + extra : ''));
  else { bad++; console.log('  FAIL ' + name + (extra ? ' — ' + extra : '')); }
}

// 1. 没有凭据：快照不报错，核查直接说没登录（不能去联网）。
const empty = mod.biliLoginSnapshot();
ok(empty.ok === true, '空凭据也能取快照');
ok(empty.fish.configured === false, '空凭据 configured=false', JSON.stringify(empty.fish));
ok(empty.expected.self.mid === '1442101234' && empty.expected.owner.mid === '3025145051', '带出 self/owner 期望');
const noCred = await mod.verifyBiliLogin({ force: true });
ok(noCred.ok === false && noCred.code === 'bili.no-credentials', '没有凭据时给出 bili.no-credentials', JSON.stringify(noCred));

// 2. 写入假凭据：快照要认出登录过，但不能带出 cookie。
const fake = {
  sessdata: 'FAKE_SESSDATA_SHOULD_NOT_LEAK',
  bili_jct: 'FAKE_JCT_SHOULD_NOT_LEAK',
  mid: '1442101234',
  name: '柳畔微风LiuP',
  savedAt: '2026-12-01T05:42:57.548Z',
};
fs.writeFileSync(path.join(biliDir, 'credentials.json'), JSON.stringify(fake), 'utf8');
const snap = mod.biliLoginSnapshot();
const text = JSON.stringify(snap);
ok(snap.fish.configured === true, '有凭据 configured=true');
ok(snap.fish.mid === '1442101234' && snap.fish.name === '柳畔微风LiuP', '带出 mid/昵称', JSON.stringify(snap.fish));
ok(!/FAKE_SESSDATA|FAKE_JCT|sessdata|bili_jct/i.test(text), '快照绝不回显 cookie');
ok(snap.verify === null, '没核查过 verify=null', JSON.stringify(snap.verify));

// 3. 非法扫码 id：不启动 Edge、不打 B站。
const badPoll = await mod.pollBiliLogin('not-a-qr-id');
ok(badPoll.ok === false && badPoll.status === 'failed', '非法 poll id 被拒绝', JSON.stringify(badPoll));
const badCancel = mod.cancelBiliLogin('../../etc/passwd');
ok(badCancel.ok === false, '非法 cancel id 被拒绝', JSON.stringify(badCancel));

// 4. 接线：改了 server / html / boot / css 才算接进控制台。
const server = fs.readFileSync(path.join(REPO, 'stellar-manager', 'server.mjs'), 'utf8');
const html = fs.readFileSync(path.join(REPO, 'stellar-manager', 'public', 'index.html'), 'utf8');
const boot = fs.readFileSync(path.join(REPO, 'stellar-manager', 'public', 'js', 'boot.js'), 'utf8');
const css = fs.readFileSync(path.join(REPO, 'stellar-manager', 'public', 'style.css'), 'utf8');
const js = fs.readFileSync(path.join(REPO, 'stellar-manager', 'public', 'js', 'bili-login.js'), 'utf8');
ok(server.includes("from './lib/bili-login.js'"), 'server 引入 bili-login');
for (const route of ['/api/bili-login', '/api/bili-login/verify', '/api/bili-login/start', '/api/bili-login/poll', '/api/bili-login/cancel']) {
  ok(server.includes("'" + route), 'server 有路由 ' + route);
}
ok(/\/api\/bili-login\/start[\s\S]{0,200}requireWrite/.test(server), '扫码 start 要 requireWrite');
ok(/\/api\/bili-login\/verify[\s\S]{0,200}requireWrite/.test(server), '核查 verify 要 requireWrite');
ok(html.includes('id="biliLoginCard"') && html.includes('id="biliQrImg"'), 'index 有 B站账号卡和二维码位');
ok(html.includes('src="/js/bili-login.js"'), 'index 引入前端脚本');
ok(boot.includes('loadBiliLogin'), 'boot 首轮加载 B站账号');
ok(boot.includes("state.tab === 'her'"), 'boot 只在「她」页轮询');
ok(boot.indexOf('bili-login.js') < 0, 'boot 不重复引脚本（由 index 引）');
ok(css.includes('.bili-login-dot.on') && css.includes('#biliQrImg'), 'css 有状态灯和二维码样式');
ok(js.includes('/api/bili-login/poll') && js.includes('biliQrImg'), '前端脚本会轮询并显示二维码');

console.log('\n' + (bad ? 'FAILED ' + bad : 'PASS') + ' 面板 B站 扫码登录');
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
process.exit(bad ? 1 : 0);
