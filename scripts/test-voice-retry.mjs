// 语音合成重试（2026-12-07）：直接对 bridge.js 里的重试包装做源码级测试。
// 背景：Edge 底音偶发 websocket 1006，桥接要自动重试，而不是把整条语音降级成文字。
import fs from 'node:fs';
import { readBridgeSource } from './bridge-source.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = readBridgeSource(path.join(ROOT, 'src', 'bridge.js'));
const start = src.indexOf('const VOICE_RETRY_RE');
const end = src.indexOf('async function synthesizeVoiceMp3', start);
if (start < 0 || end < 0) {
  console.error('❌ 找不到重试包装（VOICE_RETRY_RE / synthesizeVoiceMp3）');
  process.exit(1);
}
const body = src.slice(start, end);
const make = (attempt) => new Function('synthesizeVoiceAttempt', 'log', 'setTimeout', body.replace(/^export /gm, '') + '\nreturn synthesizeVoiceOnce;')(attempt, () => {}, (fn) => { fn(); return 0; });

let pass = 0;
let fail = 0;
const ok = (cond, name, extra = '') => {
  if (cond) { pass += 1; console.log('  ✅ ' + name + (extra ? ' — ' + extra : '')); }
  else { fail += 1; console.error('  ❌ ' + name + (extra ? ' — ' + extra : '')); }
};
const ttsErr = (msg = 'TTS worker exited 1: ERR websocket error closed code=1006') => Object.assign(new Error('合成失败：' + msg), { code: 'VOICE_TTS_UNAVAILABLE', hint: '底音网络抖动，隔十几秒重试一次' });

console.log('## 语音合成重试');
{
  let calls = 0;
  const fn = make(async () => { calls += 1; if (calls < 3) throw ttsErr(); return Buffer.from('ok'); });
  const buf = await fn('测试', {});
  ok(calls === 3, '抖动两次后第三次成功', '调用 ' + calls + ' 次');
  ok(buf.toString() === 'ok', '返回第三次的音频');
}
{
  let calls = 0;
  const fn = make(async () => { calls += 1; throw Object.assign(new Error('RVC 变声服务没起来'), { code: 'VOICE_RVC_DOWN' }); });
  let err = null;
  try { await fn('测试', {}); } catch (e) { err = e; }
  ok(calls === 1 && err?.code === 'VOICE_RVC_DOWN', 'RVC 没起来不重试（不是抖动）', '调用 ' + calls + ' 次');
}
{
  let calls = 0;
  const fn = make(async () => { calls += 1; throw ttsErr(); });
  let err = null;
  try { await fn('测试', {}); } catch (e) { err = e; }
  ok(calls === 3 && err?.code === 'VOICE_TTS_UNAVAILABLE', '连续失败 3 次后把错误抛出去', '调用 ' + calls + ' 次');
  ok(Boolean(err?.hint), '失败仍带 hint（可见可行动）', String(err?.hint || '').slice(0, 30));
}
console.log('\n结果：' + pass + ' 通过，' + fail + ' 失败');
if (fail) process.exit(1);
