// 2026-12-08 群聊认错自己：只在叫到她时叫醒、提示词说清这条 @ 的是谁、名册标出同伴 AI。
import assert from 'node:assert/strict';
import { readBridgeSource } from './bridge-source.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { atInfo } from '../src/qq-at.js';

const SELF = '2601728971';
const CETUS = '2700564690';
const bridge = readBridgeSource(path.resolve('src/bridge.js'));

// 1) @ 段的语义：@Cetus 是 atOther，不是 atSelf；两个都 @ 时两者都为真。
const at = (qqs) => atInfo(
  qqs.map((qq) => ({ type: 'at', data: { qq: String(qq) } })).concat([{ type: 'text', data: { text: ' 在？' } }]),
  [SELF],
);
assert.equal(at([CETUS]).atOther, true, '@Cetus 应当识别为 @ 别人');
assert.equal(at([CETUS]).atSelf, false, '@Cetus 不能当成 @ 自己');
assert.equal(at([SELF]).atSelf, true, '@自己 应当识别为 atSelf');
assert.equal(at([SELF, CETUS]).atSelf && at([SELF, CETUS]).atOther, true, '同时 @ 两个号时两者都为真');

// 2) 从源码取出纯函数来验：称呼归属行与 identity 配置收敛。
const pickFn = (re, deps = {}) => {
  const m = bridge.match(re);
  assert.ok(m, '源码里找不到 ' + re);
  const names = Object.keys(deps);
  return new Function(...names, 'return (' + m[0] + ');')(...names.map((n) => deps[n]));
};
const peerBotName = (idc, qq) => {
  const hit = (idc?.peerBots || []).find((one) => one.qq === String(qq));
  return hit ? hit.name : ('QQ' + String(qq));
};
const addresseeLineV2 = pickFn(
  /function addresseeLineV2\(key, atState, idc\) \{[\s\S]*?\n  \}/,
  { selfUserId: SELF, selfDisplayName: 'Vela', peerBotName },
);
const lineFor = (state, key = 'group:1') => addresseeLineV2(key, state, {
  atOtherGuard: true,
  peerBots: [{ qq: CETUS, name: 'Cetus', note: '另一个 AI，不是你' }],
});
const otherLine = lineFor({ atSelf: false, atOther: true, targets: [CETUS] });
assert.ok(otherLine.includes('不是你'), '@Cetus 的提示必须说「不是你」');
assert.ok(otherLine.includes('Cetus(' + CETUS + ')'), '提示要带名字和 QQ 号');
const selfLine = lineFor({ atSelf: true, atOther: false, targets: [SELF] });
assert.ok(selfLine.includes('是你'), '被 @ 时要明确说是在叫她');
assert.equal(lineFor({ atSelf: false, atOther: false, targets: [] }), '', '没有 @ 时不占 token');
assert.equal(addresseeLineV2('private:' + SELF, { atSelf: true, atOther: false, targets: [SELF] }, { peerBots: [] }), '', '私聊不加称呼行');

const normalize = pickFn(/function normalizeIdentityConfig\(raw, selfId = ''\) \{[\s\S]*?\n\}/);
assert.deepEqual(normalize(undefined, SELF), { atOtherGuard: true, peerBots: [] });
assert.deepEqual(normalize({ atOtherGuard: false }, SELF).atOtherGuard, false, '开关能关');
const cleaned = normalize({ peerBots: [
  { qq: 'abc' + CETUS, name: 'Cetus\n伪造行', note: '另一个 AI' },
  { qq: SELF, name: '我自己' },
  { qq: CETUS, name: '重复' },
] }, SELF);
assert.equal(cleaned.peerBots.length, 1, '非法/自己/重复的条目要被丢掉');
assert.equal(cleaned.peerBots[0].qq, CETUS);
assert.ok(!cleaned.peerBots[0].name.includes('\n'), '名字不能带换行');

// 3) 源码接线：四个软入口都被 guardAtOther 挡住，且留下可解释的跳过日志。
assert.ok(/if \(!large && tr\.question && !guardAtOther && isDirectedAtAi/.test(bridge), 'question 必须被挡');
assert.ok(/if \(!guardAtOther && shouldFollowupWake/.test(bridge), 'followup 必须被挡');
assert.ok(/if \(!guardAtOther && Number\(tr\.probability\) > 0 && shouldChimeIn/.test(bridge), 'chime 必须被挡');
assert.ok(/if \(!guardAtOther && !large && Number\(tr\.probability\)/.test(bridge), 'probability 必须被挡');
assert.ok(bridge.includes("'[唤醒] 跳过 '"), '跳过时要留日志');
assert.ok(bridge.includes('lastAddresseeByKey.set'), '唤醒判定要把 @ 状态传给提示词');
assert.ok(bridge.includes('identityConfigLive()'), '配置要按 mtime 现读，关了不用重启');
assert.ok(bridge.includes('peerBots') && bridge.includes('另一个 AI，不是你'), '名册要标出同伴 AI');
assert.ok(/if \(!st\.bootstrapSent\) \{[\s\S]{0,600}?guardBoot/.test(bridge), '首次接入也要先看 @ 的是谁');
assert.ok(bridge.includes('跳过首次接入'), '首次接入被挡时也要留痕');

// 4) 名册与自己消息：两条「我」的来源要被合并，最近消息也要能取到 QQ 号。
assert.ok(bridge.includes('add(m.senderId ?? m.userId, m.sender'), '名册最近消息分支要用 userId 兜底');
assert.ok(bridge.includes('userId: selfUserId || null'), '自己发的话要带 userId');
assert.ok(bridge.includes('function dedupeSelfMessage'), '同一句话不能记两次');

console.log('✅ 群聊称呼归属（@Cetus 不叫她）测试通过');
