// 主人回答「去问主人」的自然语言解析（纯函数 + 桥接接线契约）。
// 背景：2026-11-29 主人看完提问卡片直接回「根本就没给你装语音系统啊」，
// 旧逻辑只认「回答 qxxxx 答案」，问题一直 pending，对方收不到转达。
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  parseExplicitOwnerAnswer, interpretOwnerQuestionReply, buildOwnerQuestionCard,
} from '../src/owner-question-reply.js';

let failures = 0;
const ok = (cond, label) => {
  if (cond) console.log('✅ ' + label);
  else { failures += 1; console.error('❌ ' + label); }
};

const now = Date.now();
const q = (over = {}) => ({
  id: 'qabc123', key: 'private:1000000027', question: '他问有没有语音系统',
  context: '你没装语音吧', status: 'pending', createdAt: now - 5000,
  expiresAt: now + 3600_000, notifiedAt: now - 3000, requester: { nickname: '示例好友' },
  ...over,
});

console.log('## 1. 显式前缀');
{
  const hit = parseExplicitOwnerAnswer('回答 qabc123 没有装，让他别等');
  ok(hit?.id === 'qabc123' && hit.answer === '没有装，让他别等', '标准格式');
  ok(parseExplicitOwnerAnswer('回答#QABC123 好')?.id === 'qabc123', '井号 + 大写也认，id 归一化');
  ok(parseExplicitOwnerAnswer('回答 qabc123')?.answer === '', '只有 id 没有答案 → 空答案，交给桥接提示');
  ok(interpretOwnerQuestionReply('回答 qabc123', [q()], { now })?.kind === 'explicit', '空答案仍走显式分支');
  ok(interpretOwnerQuestionReply('回答 你好', [q()], { now })?.id === '', '缺 id → 显式提示，不猜');
  ok(parseExplicitOwnerAnswer('我回答 qabc123 好') === null, '前缀不在开头不认');
}

console.log('## 2. 只有一条在等时，直接回一句也算答案');
{
  const hit = interpretOwnerQuestionReply('根本就没给你装语音系统啊', [q()], { now });
  ok(hit?.kind === 'implicit' && hit.question.id === 'qabc123', '自然语言命中唯一 pending');
  ok(hit?.answer === '根本就没给你装语音系统啊', '答案保留原话');
  ok(interpretOwnerQuestionReply('小土豆', [q()], { now })?.kind === 'implicit', '短澄清也收（模型能看懂）');
  ok(interpretOwnerQuestionReply('你回复他吧', [q()], { now })?.kind === 'implicit', '转达指令也收（按答案处理）');
  ok(interpretOwnerQuestionReply('没有', [q()], { now })?.kind === 'implicit', '两字答案也收');
  ok(interpretOwnerQuestionReply('不', [q()], { now }) === null, '一个字太短，不猜');
}

console.log('## 3. 不该吞的普通消息');
{
  ok(interpretOwnerQuestionReply('在吗', [q()], { now }) === null, '招呼不吞');
  ok(interpretOwnerQuestionReply('重启', [q()], { now }) === null, '操作口令不吞');
  ok(interpretOwnerQuestionReply('/status', [q()], { now }) === null, '斜杠命令不吞');
  ok(interpretOwnerQuestionReply('你确定吗？', [q()], { now }) === null, '反问不吞');
  ok(interpretOwnerQuestionReply('你确定吗?', [q()], { now }) === null, '英文问号反问不吞');
  ok(interpretOwnerQuestionReply('没有', [q({ notifiedAt: 0 })], { now }) === null, '还没通知过主人，不猜');
  ok(interpretOwnerQuestionReply('没有', [q({ expiresAt: now - 1 })], { now }) === null, '过期不猜');
  ok(interpretOwnerQuestionReply('没有', [], { now }) === null, '没有 pending 不猜');
  ok(interpretOwnerQuestionReply('没有', [q(), q({ id: 'qdef456' })], { now }) === null,
    '两条 pending 不猜（宁可让她用显式格式）');
  ok(interpretOwnerQuestionReply('回答 qabc123 好', [q(), q({ id: 'qdef456' })], { now })?.kind === 'explicit',
    '多条 pending 时显式格式仍可用');
}

console.log('## 4. 「不是回答」逃生词');
{
  const hit = interpretOwnerQuestionReply('不是回答，我是说另一件事', [q()], { now });
  ok(hit?.kind === 'not-answer' && hit.question.id === 'qabc123', '逃生词命中且不消费问题');
  ok(interpretOwnerQuestionReply('不是回答', [q(), q({ id: 'qdef456' })], { now }) === null,
    '多条 pending 时逃生词不猜');
  ok(interpretOwnerQuestionReply('不是回答', [], { now }) === null, '没有 pending 时按普通聊天走');
}

console.log('## 5. 卡片文案');
{
  const card = buildOwnerQuestionCard(q());
  ok(card.includes('#qabc123'), '卡片带 id');
  ok(card.includes('直接说一句答案也算'), '卡片告诉主人可以直接回');
  ok(card.includes('不是回答'), '卡片给了逃生词');
  ok(card.includes('示例好友'), '卡片带提问者');
}

console.log('## 6. 桥接接线契约');
{
  const source = fs.readFileSync(fileURLToPath(new URL('../src/bridge.js', import.meta.url)), 'utf8');
  ok(source.includes("from './owner-question-reply.js'"), 'bridge 引入解析模块');
  ok(source.includes('interpretOwnerQuestionReply(t, pending)'), '入站走统一解析');
  ok(source.includes('deliverOwnerQuestionAnswer(row'), '显式/隐式共用送达函数');
  ok(source.includes('buildOwnerQuestionCard(q)'), '通知卡片用共享构造');
  ok(!source.includes("t.match(/^回答\\s*#?((?:q)"), '旧的内联正则已移除');
}

console.log('## 7. 端到端：主人直接回一句，桥上真的唤回原会话');
{
  const { bridgeHarness } = await import('./audit-bridge-harness.mjs');
  const answered = [];
  const pendingQ = q({ key: 'private:456', question: '他问有没有语音系统', context: '你没装语音吧' });
  const h = await bridgeHarness({
    // 原会话是非主人 456；消息从主人 123 私聊进来。
    config: { allow: { private: ['123', '456'], groups: ['456'] } },
    globals: {
      listQuestions: () => [pendingQ],
      markQuestionNotified: () => pendingQ,
      answerQuestion: (id, answer) => {
        answered.push({ id, answer });
        return { ...pendingQ, id, answer, status: 'answered' };
      },
    },
  });
  try {
    await h.handleIncoming('private', 123, {
      user_id: 123, self_id: 1000000001, message_id: 9001,
      message: [{ type: 'text', data: { text: '根本就没给你装语音系统啊' } }],
      sender: { nickname: '主人' },
    }, h.cfg);
    await new Promise((resolve) => setTimeout(resolve, 300));
    ok(answered.length === 1 && answered[0].id === pendingQ.id, 'answerQuestion 被调用一次');
    ok(answered[0]?.answer === '根本就没给你装语音系统啊', '原话作为答案落库');
    const promptText = h.calls.prompts
      .flatMap((p) => p.content ?? [])
      .map((c) => c.text || '')
      .join('\n');
    ok(promptText.includes('【主人回答了你替对方问的事】'), '真的投递到原会话');
    ok(promptText.includes('主人回答：根本就没给你装语音系统啊'), '投递内容带主人回答');
    ok(promptText.includes('没有加「回答」前缀'), '标明这是隐式回答');
    const ack = h.calls.http
      .filter((x) => String(x.url).includes('/send_private_msg'))
      .map((x) => JSON.stringify(x.body))
      .join('\n');
    ok(ack.includes('已把你的回答转给'), '主人收到回执');
  } finally {
    await h.close();
  }
}

if (failures) {
  console.error('\n' + failures + ' FAILED');
  process.exit(1);
}
console.log('\nall passed');
