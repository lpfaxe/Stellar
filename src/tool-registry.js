/**
 * 工具注册表（P0 护栏，2026-12-11）。
 *
 * P1 会把它升级成「描述符 + 生成器」。现在先做一件事：所有写工具都必须在这里
 * 明确声明自己受哪个能力开关管；读工具默认 core，不进表。新增写工具却忘了声明时，
 * scripts/test-registry-contract.mjs 会直接失败。
 *
 * core 不是能力开关，表示「这条写入由调用方/协议本身约束」（比如 qq_send_message）。
 */
export const CORE_CAPABILITY = 'core'

/** 写工具 → 能力 id（CAPABILITY_DEFS 里的 id），或 core。 */
export const WRITE_TOOL_CAPABILITIES = Object.freeze({
  qq_send_group_message: CORE_CAPABILITY,
  qq_send_private_message: CORE_CAPABILITY,
  qq_reply_and_finish: CORE_CAPABILITY,
  qq_mark_read: CORE_CAPABILITY,
  qq_close_conversation: CORE_CAPABILITY,
  qq_set_wake_config: CORE_CAPABILITY,
  qq_send_message: CORE_CAPABILITY,
  qq_send_image: CORE_CAPABILITY,
  qq_send_voice: CORE_CAPABILITY,
  qq_send_poke: CORE_CAPABILITY,
  qq_send_sticker: CORE_CAPABILITY,
  qq_report_feedback: CORE_CAPABILITY,
  qq_memory_append: CORE_CAPABILITY,
  qq_memory_remove: CORE_CAPABILITY,
  qq_memory_clear: CORE_CAPABILITY,
  qq_slang_submit: CORE_CAPABILITY,
  qq_collect_sticker: CORE_CAPABILITY,
  qq_sticker_note: CORE_CAPABILITY,
  qq_set_sticker_remark: CORE_CAPABILITY,
  stellar_todo: 'todo',
  stellar_ask_owner: 'askOwner',
  stellar_share: 'shareToFriends',
  stellar_bili_post: 'biliDynamic',
  stellar_bili_comment: 'biliCommentWrite',
  stellar_bili_share: 'shareToFriends',
  stellar_qzone_post: 'qzonePost',
  stellar_qzone_react: 'qzoneReact',
  stellar_qzone_delete_comment: 'qzoneReact',
  stellar_file_save: CORE_CAPABILITY,
  stellar_notepad: CORE_CAPABILITY,
  stellar_memory_fact: CORE_CAPABILITY,
  stellar_memory_zone: CORE_CAPABILITY,
  stellar_image_pool: CORE_CAPABILITY,
  stellar_web_image: CORE_CAPABILITY,
})

/**
 * 写工具命名规则。新增 qq_send_* / qq_set_* / stellar_* 写入型工具会命中这里，
 * 必须在 WRITE_TOOL_CAPABILITIES 里声明；否则契约测试红。
 */
export const WRITE_TOOL_NAME_RE = /^(?:qq_(?:send_.*|reply_and_finish|mark_read|close_conversation|set_.*|collect_sticker|sticker_note|memory_(?:append|remove|clear)|slang_submit|report_feedback)|stellar_(?:todo|ask_owner|share|bili_(?:post|comment|share)|qzone_(?:post|react|delete_comment)|file_save|notepad|memory_(?:fact|zone)|image_pool|web_image))$/

export function isWriteToolName(name) {
  return WRITE_TOOL_NAME_RE.test(String(name || ''))
}

/** 返回声明的能力；没声明返回 null（测试据此报红）。 */
export function declaredCapabilityForWrite(name) {
  return Object.prototype.hasOwnProperty.call(WRITE_TOOL_CAPABILITIES, name)
    ? WRITE_TOOL_CAPABILITIES[name]
    : null
}
