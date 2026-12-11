// 能力闸（工具层）—— 控制台上的开关必须在真正写之前硬拦。
//
// 为什么单独一个文件：qzone / triple 这些命令是「她」直接跑的，MCP 层的检查挡不住它们；
// 关掉的能力必须在这里也拒绝，否则面板上的开关就是装饰。
// 失败按 AGENTS.md §1.7：stderr 同时给人读的一行和机器读的 JSON，进程退出码 4（和旧 qzone.enabled 拒绝一致）。
import { CAPABILITY_BY_ID, capabilityEnabled } from '../../../../src/capabilities.js'

/** 查一次：开着返回 {ok:true}，关着返回结构化拒绝（不退出，方便单测）。 */
export function checkCapability(id, { action = '' } = {}) {
  const def = CAPABILITY_BY_ID.get(String(id))
  if (!def) {
    return {
      ok: false,
      code: 'UNKNOWN_CAPABILITY',
      capability: String(id),
      error: '内部错误：能力表里没有「' + id + '」，这次写操作没有做。',
      hint: '把这条错误发给开发者（工具层 gate 的 id 写错）；先用控制台「她的能力」确认开关状态。',
    }
  }
  if (capabilityEnabled(id)) return { ok: true, capability: id }
  const what = action ? action + '被拒绝' : '这一步被拒绝'
  return {
    ok: false,
    code: 'CAPABILITY_DISABLED',
    capability: id,
    name: def.name,
    group: def.group,
    error: '「' + def.name + '」已被主人在控制台关掉，' + what + '。',
    hint: '去 控制台 → 设置 → 她的能力 → ' + def.group + ' 打开「' + def.name + '」，再重试。',
  }
}

/** 写操作前调用：关着就打印结构化拒绝并退出 4。 */
export function assertCapability(id, opts = {}) {
  const r = checkCapability(id, opts)
  if (r.ok) return r
  console.error('✗ [' + r.code + '] ' + r.error)
  console.error('  下一步：' + r.hint)
  console.error('  ' + JSON.stringify({ ok: false, code: r.code, capability: r.capability, error: r.error, hint: r.hint }))
  process.exit(4)
}
