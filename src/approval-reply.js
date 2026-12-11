/**
 * 主人对审批的回复分类（2026-12-10 S1-5）。
 *
 * 只认整句短命令：「通过」「同意」「批准 apr_xxx」「行吧」「OK！」。
 * 旧实现第二条正则 /(通过|同意|批准|准了)/ 没有锚点：主人随口一句
 * 「他要是说必须通过才给钱」也会被当成批准，直接放行一条对外写动作。
 *
 * 返回 { kind: 'approve' | 'reject' | 'none', id }：
 *  - reject 优先：句子里出现否定词就是拒绝（「不行」里面虽然有「行」）。
 *  - id 是句子里带的 apr_ 编号（可能为空）；调用方据此挑目标。
 */
const REJECT = /(拒绝|驳回|不行|不要|别发|别画|作废|不同意|不通过|不批准|未通过|没通过|不准|算了|否|^no$)/i
const APPROVE = /^(?:那|那就|就|嗯[，,]?\s*|好[，,]\s*)?(?:通过|同意|批准|准了|准|可以|行|好的?|ok|okay)(?:吧|了|呀|啦)?\s*(?:apr_[a-z0-9]+_[0-9a-f]{8})?\s*[。！!~～.]*$/i

export function classifyApprovalReply(text) {
  const t = String(text || '').trim()
  if (!t || t.length > 80) return { kind: 'none', id: '' }
  const id = (t.match(/apr_[a-z0-9]+_[0-9a-f]{8}/i) || [''])[0]
  if (REJECT.test(t)) return { kind: 'reject', id }
  if (APPROVE.test(t)) return { kind: 'approve', id }
  return { kind: 'none', id: '' }
}
