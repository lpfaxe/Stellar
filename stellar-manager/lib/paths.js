/* 路径与常量：本面板用到的所有文件位置、端口、外部程序 */
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

// 两种仓库布局都认：发布树里面板与 src 同级（../src），dev 树里面板在
// <repo>/stellar-manager、源码在 <repo>/stellar/src（../../stellar/src）。
// 静态 import 只能写死一条，所以这里按顺序动态尝试；两条都不在就直接报错。
let centralPaths = null
let centralError = null
for (const rel of ['../../src/core/paths.js', '../../stellar/src/core/paths.js', '../../src/dsh-paths.js', '../../stellar/src/dsh-paths.js']) {
  try { centralPaths = await import(new URL(rel, import.meta.url)); break } catch (error) { centralError = error }
}
if (!centralPaths) {
  throw new Error('找不到 src/core/paths.js（面板与源码目录布局不对）：' + String((centralError && centralError.message) || centralError))
}
const CENTRAL_HOME = centralPaths.HOME
const CENTRAL_DSH_HOME = centralPaths.DSH_HOME
const CENTRAL_STELLAR_DIR = centralPaths.STELLAR_DIR

// lib/ 的上一级才是面板根目录（public、panel-token.txt 都在那儿）
export const PANEL_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
export const __dirname = PANEL_ROOT
export const PORT = Number(process.env.STELLAR_PANEL_PORT || process.env.SURFCORE_PANEL_PORT || 3300)
// 2026-12-10 S2-3：统一走 src/core/paths.js（面板与工具链不再各推一份）。
export const HOME = CENTRAL_HOME
export const DSH_HOME = CENTRAL_DSH_HOME
export const SURF = CENTRAL_STELLAR_DIR
// 默认只听本机回环（127.0.0.1）。面板对外只走隧道 —— 那条会被判成 public、默认只读。
// 为什么不再默认 '::'：绑 '::' 等于把面板直接挂到公网 IPv6 上，谁能扫到端口谁就能进登录页，
// 而本机是非管理员、加不了防火墙规则，只能靠口令硬扛。要让同一 WiFi 的手机直连，
// 显式设 STELLAR_PANEL_HOST=0.0.0.0（或 '::'）再开。
// 口令与会话仍是硬门：LAN 来源被判成 lan，写操作要会话，公网来源一律只读。
// 例外：数据目录里放一个 state/panel-lan.flag（空文件即可），本机就默认绑 0.0.0.0（同 WiFi 手机直连），
// 这样「要不要开 LAN」是每台机器自己的事，发布出去的代码默认仍是回环。
export const HOST = process.env.STELLAR_PANEL_HOST || process.env.SURFCORE_PANEL_HOST || (lanEnabled() ? '0.0.0.0' : '127.0.0.1')
function lanEnabled() { try { return fs.existsSync(path.join(SURF, 'state', 'panel-lan.flag')) } catch { return false } }
export const CFG_FILE = path.join(SURF, 'bili.config.json')
// 仓库自带的面板放在 <仓库根>/stellar-manager（桥接源码在仓库根），
// 完整部署里面板与桥接是同级目录（stellar-manager 与 stellar 并列），两种布局都认。
export const REPO = process.env.STELLAR_ROOT || findRepo()
function findRepo() {
  const parent = path.dirname(PANEL_ROOT)
  const looks = (d) => { try { return fs.existsSync(path.join(d, 'src', 'bridge.js')) } catch { return false } }
  for (const d of [parent, path.join(parent, 'stellar'), path.join(PANEL_ROOT, 'stellar')]) {
    if (looks(d)) return d
  }
  return parent
}
export const BILI = path.join(REPO, 'plugins', 'stellar', 'tools', 'bili.mjs')
// 桥接自己的配置（allow / deny / ownerQQ / consoleToken 都在这里，不是 bili.config.json）
export const BRIDGE_CFG = path.join(REPO, 'config.json')
// 黑名单/未授权拦截审计：桥接只追加，面板只读最后几行
export const ACCESS_AUDIT = path.join(REPO, 'state', 'access-audit.jsonl')
export const BRIDGE = path.join(REPO, 'src', 'bridge.js')
export const KEEPALIVE = path.join(SURF, 'keepalive.ps1')
export const PANEL_LOG = path.join(SURF, 'panel.log')
export const REPORTS_FILE = path.join(SURF, 'state', 'reports.jsonl')
export const REPORT_REQ = path.join(SURF, 'state', 'report-request.json')
export const TODOS_FILE = path.join(SURF, 'state', 'todos.json')
export const TUNNEL_FILE = path.join(SURF, 'state', 'panel-tunnel.json')
export const CLOUDFLARED = path.join(SURF, 'bin', 'cloudflared.exe')
export const TUNNEL_LOG = path.join(SURF, 'state', 'cloudflared.log')
export const LOGS = {
  keepalive: path.join(SURF, 'keepalive.log'),
  bridge: path.join(REPO, 'state', 'bridge.log'),
  panel: PANEL_LOG
}
// SnowLuma 的安装位置各家不同：优先环境变量，其次常见路径，最后留空（相关按钮会提示没找到）。
export const SNOW = process.env.STELLAR_SNOWLUMA_DIR || (['D:/SnowLuma', 'C:/SnowLuma', path.join(HOME, 'SnowLuma'), path.join(HOME, 'AppData', 'Local', 'Programs', 'SnowLuma')].find((d) => { try { return fs.existsSync(d) } catch { return false } }) || '')
export const NODE = process.execPath
export const DSH_EXE = process.env.STELLAR_DSH_EXE || process.env.SURFCORE_DSH_EXE || findDshExe()
function findDshExe() {
  const guess = ['D:/dsh/DeepSeek Harness.exe', 'C:/Program Files/DeepSeek Harness/DeepSeek Harness.exe', path.join(HOME, 'AppData', 'Local', 'Programs', 'DeepSeek Harness', 'DeepSeek Harness.exe')]
  for (const f of guess) { try { if (fs.existsSync(f)) return f } catch { /* 可忽略：原逻辑有意兜底 */ } }
  return ''
}
export const AGENT_STATE_FILE = path.join(REPO, 'state', 'agent-state.json')
export const AUDIT_FILE = path.join(__dirname, 'audit.jsonl')
export const SLANG_FILE = path.join(REPO, 'state', 'slang.json')
export const STICKER_FILE = path.join(REPO, 'state', 'stickers.json')
export const MEMORY_REQUEST = path.join(SURF, 'state', 'memory-request.json')
// 通讯录（对象侧写）、发件箱（她发出去的消息）与查岗审计
export const FRIENDS_FILE = path.join(SURF, 'state', 'friends.json')
export const OUTBOUND_FILE = path.join(SURF, 'state', 'outbound-messages.jsonl')
// 桥接待发队列（连接失败后暂存，按 nextTryAt 退避补发）
export const OUTBOX_FILE = path.join(REPO, 'state', 'outbox.json')
export const CHAT_AUDIT = path.join(SURF, 'state', 'chat-history-audit.jsonl')
// 桥接 control console（本机回环 + x-console-token）
export const BRIDGE_CONSOLE = 'http://127.0.0.1:3100'
