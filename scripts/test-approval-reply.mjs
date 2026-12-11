// S1-5 回归：审批回复必须整句锚定，转述里出现「通过」不算批准。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { classifyApprovalReply } from '../src/approval-reply.js'

const here = fileURLToPath(new URL('.', import.meta.url))
const ID = 'apr_m3k2abcd_1234abcd'
let failures = 0
const check = (name, fn) => {
  try { fn(); console.log('PASS ' + name) } catch (e) { failures++; console.error('FAIL ' + name + ': ' + e.message) }
}
const kind = (text) => classifyApprovalReply(text).kind

check('短命令算批准', () => {
  for (const t of ['通过', '同意', '批准', '准了', '可以', '行', '好的', '好', 'OK', 'okay', '通过吧', '同意！', '那就通过']) {
    assert.equal(kind(t), 'approve', t)
  }
})
check('带编号算批准并带回编号', () => {
  const v = classifyApprovalReply('通过 ' + ID)
  assert.equal(v.kind, 'approve')
  assert.equal(v.id, ID)
  assert.equal(classifyApprovalReply('同意' + ID).id, ID)
})
check('否定优先（「不行」不能被「行」吃掉）', () => {
  for (const t of ['不行', '不通过', '不同意', '不批准', '未通过', '没通过', '不准', '别发', '拒绝', '驳回', '算了', '作废', 'no']) {
    assert.equal(kind(t), 'reject', t)
  }
})
check('转述 / 长句不再误批（旧版漏洞）', () => {
  for (const t of [
    '他要是说必须通过才给钱',
    '这个方案需要你通过一下',
    '我刚才说过要通过了吗',
    '先别通过，我再看看',
    '通过了这个测试再说',
    '你通过这个接口查一下',
  ]) {
    assert.equal(kind(t), 'none', t)
  }
})
check('超过 80 字不处理', () => {
  assert.equal(kind('通过'.padEnd(120, '啊')), 'none')
})
check('bridge.js 已接线且不再有裸正则', () => {
  const src = fs.readFileSync(path.join(here, '..', 'src', 'bridge.js'), 'utf8')
  assert.match(src, /import \{ classifyApprovalReply \} from '\.\/approval-reply\.js'/)
  assert.match(src, /const verdict = classifyApprovalReply\(t\)/)
  assert.equal(/\(通过\|同意\|批准\|准了\)\/\.test\(t\)/.test(src), false)
})

console.log(failures ? ('\nFAILED: ' + failures) : '\napproval reply: all checks passed')
process.exitCode = failures ? 1 : 0
