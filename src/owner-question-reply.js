/**
 * 主人对「去问主人」的自然语言回答解析（纯函数，不读写文件）。
 *
 * 背景：原来只认「回答 qxxxx 答案」这一种格式。主人看完卡片直接回一句
 * 「根本就没给你装语音系统啊」，桥接不认，问题一直 pending，对方也收不到转达。
 * 这里把「显式前缀」和「只有一条在等、直接回一句」都收进来，同时留一个
 * 「不是回答」的逃生词，避免把主人的普通聊天误吞。
 */

const EXPLICIT_RE = /^回答\s*#?((?:q)[a-z0-9]{3,})(?:\s+([\s\S]+))?$/i;
const NOT_ANSWER_RE = /^(?:不是回答|不是答|不是这个|不算回答|别当回答|这不是回答|不是问你)/;
// 只挡真正的操作口令；「同意/拒绝/通过」可能是问题的答案，交给审批逻辑先判。
const CONTROL_RE = /^(?:\/|#|重启|重连|重连一下|状态|自检|清理|清理多开|停止|恢复|恢复运行|帮助|help|在吗|你好)[\s，,。.!！?？:：]?$/i;

function clean(value, max = 600) {
  return String(value ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

export function parseExplicitOwnerAnswer(text) {
  const t = clean(text);
  if (!t) return null;
  const m = t.match(EXPLICIT_RE);
  if (!m) return null;
  return { id: String(m[1]).toLowerCase(), answer: String(m[2] || '').trim() };
}

export function isNotAnswer(text) {
  return NOT_ANSWER_RE.test(clean(text));
}

function openQuestions(pending, now) {
  return (Array.isArray(pending) ? pending : []).filter((q) => q
    && q.status === 'pending'
    && Number(q.notifiedAt) > 0
    && Number(q.expiresAt || 0) > now);
}

/**
 * 解析主人私聊里的一句话。
 * @returns {null | {kind:'explicit', id:string, answer:string}
 *   | {kind:'implicit', question:object, answer:string}
 *   | {kind:'not-answer', question:object}}
 */
export function interpretOwnerQuestionReply(text, pending, { now = Date.now() } = {}) {
  const t = clean(text);
  if (!t) return null;
  const explicit = parseExplicitOwnerAnswer(t);
  if (explicit) return { kind: 'explicit', ...explicit };
  if (/^回答(?:\s|$)/.test(t)) return { kind: 'explicit', id: '', answer: '' };

  const nowMs = Number(now) || Date.now();
  const open = openQuestions(pending, nowMs);
  if (isNotAnswer(t) && open.length === 1) return { kind: 'not-answer', question: open[0] };

  if (open.length !== 1) return null;
  if (t.length < 2 || t.length > 600) return null;
  if (/^[/#]/.test(t)) return null;
  if (/[?？]\s*$/.test(t)) return null;
  if (CONTROL_RE.test(t)) return null;
  return { kind: 'implicit', question: open[0], answer: t };
}

export function buildOwnerQuestionCard(q) {
  const who = q?.requester?.nickname || q?.requester?.userId || q?.key || '';
  const group = q?.requester?.groupName || q?.requester?.groupId;
  return [
    '【有人想问你】#' + q.id,
    '谁：' + who + (group ? '（' + group + '）' : ''),
    '问：' + q.question,
    q.context ? '原话：' + q.context : '',
    '',
    '回「回答 ' + q.id + ' 你的答案」就行；只有这一条在等时，直接说一句答案也算。',
    '如果你说的是别的事，先回「不是回答」。'
  ].filter(Boolean).join('\n');
}
