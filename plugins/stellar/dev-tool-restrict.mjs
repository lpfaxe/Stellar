// 开发/运维会话的工具面精简（dev-slim，2026-12-13）
//
// 与 qq-tool-restrict 的区别：
//   · qq-tool-restrict 是安全硬边界（隐藏本地工具 + 执行期白名单 guard）；
//   · 本文件只是省钱（仿 whale-tool-restrict）：保留完整编码/Shell/文件/子代理/工作流工具，
//     仅把开发会话用不到的运行时工具（univer / remote / 宿主网页工具 / QQ&B站&空间&绘图 MCP）
//     从 schema 隐藏，降低每次模型调用的固定工具声明开销（Token 评估报告第 2 项）。
//
// 一键恢复全量：stellar/config.json 设 tools.slimDev = false，或切回 DSH standard preset。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export const name = 'dev-tool-restrict'

export const inject = ['tools']

/** 开发会话不需要的运行时工具（只藏 schema，不挂执行期 guard）。 */
export const SLIM_DEV_TOOL_NAMES = Object.freeze([
  // univer 文档/表格/幻灯片全家桶（14）
  'univer_api', 'univer_compile_svg', 'univer_execute', 'univer_export', 'univer_import',
  'univer_inspect', 'univer_lint', 'univer_new', 'univer_print_pdf', 'univer_resources',
  'univer_screenshot', 'univer_status', 'univer_unit', 'univer_worktree',
  // 远程主机/远程会话（11）
  'remote_create_session', 'remote_download_file', 'remote_get_operation', 'remote_interrupt_session',
  'remote_list_hosts', 'remote_list_sessions', 'remote_list_workspaces', 'remote_read_session',
  'remote_send_message', 'remote_upload_file', 'remote_wait_sessions',
  // 宿主自带多余网页工具（开发走 tool-web 的 web_search/web_fetch）
  'read_page', 'x_search',
  // 运行时 MCP：snowluma-host / web-search-safe / diagram（6）
  'mcp__snowluma-host__snowluma_status',
  'mcp__web-search-safe__web_search',
  'mcp__web-search-safe__web_fetch',
  'mcp__diagram__plot_function',
  'mcp__diagram__plot_curve',
  'mcp__diagram__draw_mindmap',
  // 运行时 MCP：snowluma QQ / B站 / 空间 / 记忆 / 文件柜（79）
  'mcp__snowluma__qq_close_conversation',
  'mcp__snowluma__qq_collect_sticker',
  'mcp__snowluma__qq_get_active_members',
  'mcp__snowluma__qq_get_context_snapshot',
  'mcp__snowluma__qq_get_forward_msg',
  'mcp__snowluma__qq_get_group_history',
  'mcp__snowluma__qq_get_group_members',
  'mcp__snowluma__qq_get_message_detail',
  'mcp__snowluma__qq_get_message_images',
  'mcp__snowluma__qq_get_my_recent_messages',
  'mcp__snowluma__qq_get_prompt',
  'mcp__snowluma__qq_get_self_image',
  'mcp__snowluma__qq_get_sticker_image',
  'mcp__snowluma__qq_list_groups',
  'mcp__snowluma__qq_list_stickers',
  'mcp__snowluma__qq_mark_read',
  'mcp__snowluma__qq_memory_append',
  'mcp__snowluma__qq_memory_clear',
  'mcp__snowluma__qq_memory_query',
  'mcp__snowluma__qq_memory_remove',
  'mcp__snowluma__qq_now',
  'mcp__snowluma__qq_reply_and_finish',
  'mcp__snowluma__qq_report_feedback',
  'mcp__snowluma__qq_send_group_message',
  'mcp__snowluma__qq_send_image',
  'mcp__snowluma__qq_send_message',
  'mcp__snowluma__qq_send_poke',
  'mcp__snowluma__qq_send_private_message',
  'mcp__snowluma__qq_send_sticker',
  'mcp__snowluma__qq_send_voice',
  'mcp__snowluma__qq_set_sticker_remark',
  'mcp__snowluma__qq_set_wake_config',
  'mcp__snowluma__qq_slang_query',
  'mcp__snowluma__qq_slang_submit',
  'mcp__snowluma__qq_social_state',
  'mcp__snowluma__qq_status',
  'mcp__snowluma__qq_sticker_note',
  'mcp__snowluma__qq_wait_for_messages',
  'mcp__snowluma__stellar_ask_owner',
  'mcp__snowluma__stellar_bili_comment',
  'mcp__snowluma__stellar_bili_comments',
  'mcp__snowluma__stellar_bili_feed',
  'mcp__snowluma__stellar_bili_find',
  'mcp__snowluma__stellar_bili_history',
  'mcp__snowluma__stellar_bili_my',
  'mcp__snowluma__stellar_bili_post',
  'mcp__snowluma__stellar_bili_share',
  'mcp__snowluma__stellar_bili_watch',
  'mcp__snowluma__stellar_chat_history',
  'mcp__snowluma__stellar_contacts',
  'mcp__snowluma__stellar_cost',
  'mcp__snowluma__stellar_douyin_watch',
  'mcp__snowluma__stellar_file_list',
  'mcp__snowluma__stellar_file_read',
  'mcp__snowluma__stellar_file_save',
  'mcp__snowluma__stellar_image_pool',
  'mcp__snowluma__stellar_memory_catalog',
  'mcp__snowluma__stellar_memory_fact',
  'mcp__snowluma__stellar_memory_page',
  'mcp__snowluma__stellar_memory_read',
  'mcp__snowluma__stellar_memory_search',
  'mcp__snowluma__stellar_memory_topic',
  'mcp__snowluma__stellar_memory_zone',
  'mcp__snowluma__stellar_notepad',
  'mcp__snowluma__stellar_panel_link',
  'mcp__snowluma__stellar_pdf',
  'mcp__snowluma__stellar_person_memory',
  'mcp__snowluma__stellar_prompt_file',
  'mcp__snowluma__stellar_qzone_card',
  'mcp__snowluma__stellar_qzone_delete_comment',
  'mcp__snowluma__stellar_qzone_post',
  'mcp__snowluma__stellar_qzone_react',
  'mcp__snowluma__stellar_qzone_read',
  'mcp__snowluma__stellar_rules',
  'mcp__snowluma__stellar_share',
  'mcp__snowluma__stellar_spill_read',
  'mcp__snowluma__stellar_todo',
  'mcp__snowluma__stellar_toolbox',
  'mcp__snowluma__stellar_web_image',
])

const RUNTIME_MCP_PREFIXES = [
  'mcp__snowluma__',
  'mcp__snowluma-host__',
  'mcp__web-search-safe__',
  'mcp__diagram__',
]

function readConfig() {
  const candidates = [
    path.join(os.homedir(), '.dsh', 'stellar', 'config.json'),
    path.resolve(__dirname, '..', '..', 'config.json'),
  ]
  for (const file of candidates) {
    try {
      let text = fs.readFileSync(file, 'utf8')
      if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1)
      const parsed = JSON.parse(text)
      if (parsed && typeof parsed === 'object') return parsed
    } catch { /* 可忽略：配置文件缺失或不可读时按默认启用处理 */ }
  }
  return {}
}

/** 默认开；显式 false 或 'false'/'0'/'off'/'no' 时关闭。 */
export function slimDevEnabled(cfg = readConfig()) {
  const value = cfg?.tools?.slimDev
  if (value === false) return false
  if (typeof value === 'string' && /^(false|0|off|no)$/i.test(value.trim())) return false
  return true
}

const RETRY_DELAYS_MS = [2000, 8000, 20000]

export function apply(ctx) {
  if (!slimDevEnabled()) {
    console.log('[dev-tool-restrict] 已关闭（config.json tools.slimDev=false），保持全量工具面')
    return
  }

  const denied = new Set()
  const hidden = (toolName) => {
    try {
      ctx.tools.restrict({ deny: [toolName] })
      denied.add(toolName)
      return true
    } catch {
      return false
    }
  }

  const collectDynamicNames = () => {
    if (typeof ctx?.tools?.list !== 'function') return []
    try {
      const entries = ctx.tools.list()
      if (!Array.isArray(entries)) return []
      return entries
        .map((e) => (typeof e === 'string' ? e : e?.name))
        .filter((n) => typeof n === 'string' && RUNTIME_MCP_PREFIXES.some((p) => n.startsWith(p)))
    } catch {
      return []
    }
  }

  const targetNames = () => [...new Set([...SLIM_DEV_TOOL_NAMES, ...collectDynamicNames()])]

  let skipped = targetNames().filter((toolName) => !hidden(toolName))
  const detail = skipped.length ? `（稍后重试 ${skipped.length} 项）` : ''
  console.log(`[dev-tool-restrict] 已从开发会话隐藏 ${denied.size}/${targetNames().length} 个工具${detail}`)

  if (skipped.length === 0) return
  RETRY_DELAYS_MS.forEach((delayMs, index) => {
    const timer = setTimeout(() => {
      const candidates = new Set([...skipped, ...collectDynamicNames().filter((n) => !denied.has(n))])
      skipped = [...candidates].filter((toolName) => !hidden(toolName))
      const isLast = index === RETRY_DELAYS_MS.length - 1
      if (skipped.length === 0) {
        console.log(`[dev-tool-restrict] 延迟注册的工具已补隐藏，合计 ${denied.size} 个`)
      } else if (isLast) {
        console.log(`[dev-tool-restrict] 仍有 ${skipped.length} 个未注册工具跳过隐藏`)
      }
    }, delayMs)
    timer?.unref?.()
  })
}
