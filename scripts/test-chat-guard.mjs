// 聊天限制纯逻辑的钉子测试。跑法：node scripts/test-chat-guard.mjs
import assert from 'node:assert/strict';
import { DEFAULT_CHAT_GUARD, normalizeChatGuard, evaluateChatGuard, chatGuardSummary } from '../src/chat-guard.js';

const H = 3600000;
const now = new Date(2026, 11, 5, 23, 0, 0).getTime();
let pass = 0;
function ok(name, fn) { fn(); pass += 1; console.log('✅ ' + name); }

ok('缺省配置来自 DEFAULT，并且数字有上下限', () => {
  const g = normalizeChatGuard(undefined);
  assert.equal(g.enabled, DEFAULT_CHAT_GUARD.enabled);
  assert.equal(g.botMaxRepliesPerHour, 3);
  assert.equal(g.botMinGapMs, 120000);
  const bad = normalizeChatGuard({ maxRepliesPerHour: 0, maxRepliesPerDay: -5, botPeers: [2700564690, ' 2601728971 ', ''] });
  assert.equal(bad.maxRepliesPerHour, 1);
  assert.equal(bad.maxRepliesPerDay, 1);
  assert.deepEqual(bad.botPeers, ['2700564690', '2601728971']);
});

ok('主人会话永远放行', () => {
  const r = evaluateChatGuard({ key: 'private:3025145051', times: [now - 1000, now - 2000, now - 3000, now - 4000], now, exempt: true });
  assert.equal(r.allowed, true);
});

ok('AI 账号：一小时第 4 次被拦，错误与 hint 可直接展示', () => {
  const guard = { botPeers: ['2700564690'], botMaxRepliesPerHour: 3, botMinGapMs: 0 };
  const times = [now - 50 * 60000, now - 40 * 60000, now - 30 * 60000];
  const r = evaluateChatGuard({ key: 'private:2700564690', times, now, guard });
  assert.equal(r.allowed, false);
  assert.equal(r.code, 'chat_guard.bot_hour_limit');
  assert.ok(r.error.includes('2700564690'));
  assert.ok(r.hint.length > 0);
  assert.ok(r.retryAfterMs > 0);
});

ok('AI 账号：最小间隔内第二条被拦（互呛在第二句掐断）', () => {
  const guard = { botPeers: ['2700564690'], botMaxRepliesPerHour: 3, botMinGapMs: 120000 };
  const r = evaluateChatGuard({ key: 'private:2700564690', times: [now - 5000], now, guard });
  assert.equal(r.allowed, false);
  assert.equal(r.code, 'chat_guard.bot_min_gap');
  assert.ok(r.retryAfterMs >= 110000);
});

ok('普通会话：每小时/每天上限生效，且不受 bot 规则影响', () => {
  const guard = { maxRepliesPerHour: 5, maxRepliesPerDay: 8, botPeers: ['2700564690'] };
  const hour = evaluateChatGuard({ key: 'group:1132808329', uin: '3909220047', times: [now - 1, now - 2, now - 3, now - 4, now - 5], now, guard });
  assert.equal(hour.allowed, false);
  assert.equal(hour.code, 'chat_guard.hour_limit');
  const dayGuard = { maxRepliesPerHour: 100, maxRepliesPerDay: 8 };
  const day = evaluateChatGuard({ key: 'group:1132808329', uin: '3909220047', times: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => now - i * 2.5 * H), now, guard: dayGuard });
  assert.equal(day.allowed, false);
  assert.equal(day.code, 'chat_guard.day_limit');
});

ok('未到上限、已关开关、空时间线都放行', () => {
  assert.equal(evaluateChatGuard({ key: 'private:2700564690', times: [], now, guard: { botPeers: ['2700564690'] } }).allowed, true);
  assert.equal(evaluateChatGuard({ key: 'private:2700564690', times: [now - 1000], now, guard: { enabled: false } }).allowed, true);
  assert.equal(evaluateChatGuard({ key: 'private:2700564690', times: [now - 1000], now, guard: { botPeers: ['2700564690'], botMinGapMs: 0 } }).allowed, true);
});

ok('摘要能读出 AI 限速', () => {
  const s = chatGuardSummary({ botPeers: [2700564690], botMaxRepliesPerHour: 3, botMinGapMs: 120000 });
  assert.ok(s.includes('每小时最多 3 次'));
  assert.ok(s.includes('2700564690'));
});

console.log('\nSummary: ' + pass + '/' + pass + ' passed');
