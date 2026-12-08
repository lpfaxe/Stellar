// QQ scoped 工具限制：晚注册的全局危险工具也要补装 Schema 限制。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { apply } from '../plugins/stellar/qq-tool-restrict.mjs';

const available = new Set(['bash']);
const installed = new Map();
let listener;
let guard;
let calls = 0;
const originalError = console.error;
try {
  console.error = () => {};
  apply({
    on(event, callback) {
      assert.equal(event, 'tools/change');
      listener = callback;
    },
    tools: {
      restrict({ deny: [name] }) {
        calls += 1;
        if (!available.has(name)) throw new Error('unknown global tool');
        installed.set(name, (installed.get(name) ?? 0) + 1);
        listener?.(); // restrict 同步触发 tools/change，验证重入不会重复安装
      },
      guard(callback) { guard = callback; },
    },
  });
} finally {
  console.error = originalError;
}

assert.equal(installed.get('bash'), 1, '启动时已存在的危险工具要限制一次');
assert.equal(installed.has('pwsh'), false, '尚不存在的工具先跳过');
available.add('pwsh');
listener();
assert.equal(installed.get('pwsh'), 1, '晚注册的全局危险工具要补装限制');
for (let i = 0; i < 3; i += 1) listener();
assert.equal(installed.get('bash'), 1, '成功的限制保持幂等');
assert.equal(installed.get('pwsh'), 1, '重入的 tools/change 不能重复安装');
assert.ok(calls < 1000, '事件重试必须有界');
assert.match(guard({ name: 'future_untrusted_tool' }), /白名单/);
assert.equal(guard({ name: 'todo_write' }), undefined);
assert.equal(guard({ name: 'mcp__web-search-safe__fixture' }), undefined);
// 2026-12-06 A 案：QQ 只开语音转写（audio_speech/audio_status），
// 且 audio_speech 只能读桥接落盘的 state/voice 文件（失败必须给可行动提示）。
assert.equal(guard({ name: 'audio_status' }), undefined, 'audio_status 只读状态，应放行');
assert.match(String(guard({ name: 'audio_read' })), /白名单/, 'audio_read 不属于 QQ 允许范围');
const audioEscape = guard({ name: 'audio_speech', arguments: { file: 'C:/Windows/win.ini' } });
assert.ok(typeof audioEscape === 'string' && audioEscape.length > 0, '越界路径必须被拒并给出提示');
assert.match(audioEscape, /只允许转写|找不到/, '拒绝理由要说清只能转写 QQ 语音');
assert.match(String(guard({ name: 'audio_speech' })), /file 参数/, '缺 file 也要给下一步');
// 正向：桥接落盘的 state/voice 文件必须放行（否则她拿到路径也转写不了）。
const voiceDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'state', 'voice');
let positiveChecked = false;
try {
  fs.mkdirSync(voiceDir, { recursive: true });
  const voiceFile = path.join(voiceDir, '__unit-test-voice.wav');
  fs.writeFileSync(voiceFile, 'RIFF');
  try {
    assert.equal(guard({ name: 'audio_speech', arguments: { file: voiceFile } }), undefined, 'state/voice 下的文件应放行');
    positiveChecked = true;
  } finally {
    fs.rmSync(voiceFile, { force: true });
    try { fs.rmdirSync(voiceDir); } catch {}
  }
} catch (error) {
  // 本机 state/ 在沙箱里不可写（EPERM），正向用例只能跳过；拒绝分支上面已经钉住。
  if (error?.code !== 'EPERM' && error?.code !== 'EACCES') throw error;
}
if (!positiveChecked) console.log('（沙箱不允许写 state/voice，正向放行用例已跳过）');
console.log('✅ QQ 工具晚注册限制测试通过');
