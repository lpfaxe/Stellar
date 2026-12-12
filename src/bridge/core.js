/**
 * 桥接公共层：配置/状态/锁/日志/语音/角色卡/媒体段工具等与主流程无关的函数。
 *
 * 从 src/bridge.js 机械拆分（P3 域拆分第一步），行为逐字保留；
 * 这里不持有任何主流程闭包状态，主流程通过 import 使用。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SnowLumaWebSocketClient, text } from '@snowluma/sdk';
import { execFileSync, spawn } from 'node:child_process';
import { extractForwardIds, forwardIdFromData, sanitizeForwardId, formatForwardResponse } from '../forward.js';
import fs from 'node:fs';
import os from 'node:os';
import {
  activeMemoryPaths, activePersonaFile, activePlatformStateDir, characterPaths, readCurrentCharacter,
  readPersonaLayerText,
} from '../character-persona.js';
import {
  appendMemoryInboxEvent, looksNoteworthyMessage, resolveMemoryCardPaths,
} from '../memory-card.js';
import crypto from 'node:crypto';
import { hardenDir, hardenSensitiveFile, manualDirCommand } from '../state-acl.mjs';
import { GEN1_ROLE_LINE_RE, parseRoleSections, roleCharStats, roleSectionReport, selectRoleText } from '../role-card.js';
import { extractPresetPrefix, presetPromptBlockers, presetPromptWarnings, renderPresetPromptYaml } from '../preset-prompt.js';
import { nowLine, snapshotStamp, stamp, memoryTime, contextPrefix } from '../time-format.js';
import { SENSITIVE_RE, SECRET_TOKEN_RE } from '../sensitive.js';
import { discoverDshBaseUrl, isLoopbackBaseUrl, probeDshBaseUrl } from '../dsh-port.js';
import { safeFetchBuffer, looksLikeImageBuffer } from '../safe-fetch.js';
import {
  DEFAULT_QQ_FISH_GUARD, appendFishGuardTrigger, assessFishDensity, fishGuardPromptLine, fishGuardReasonText,
  isFishName, normalizeQqFishGuard,
} from '../fish-guard.js';
import {
  assessConversationClosure, classifyMessage, closeGate, closurePromptBlock, closureStatus,
  closureSuppressesWake, makeClosureRecord, normalizeClosureConfig,
  normalizeClosureRecord, reopenClosure,
} from '../conversation-closure.js';
import {
  historyWatermark, normalizeHistoryConfig,
  selectMissedHistory, summarizeHistoryCatchup,
} from '../history-catchup.js';
import { NodeApiClient, unwrap, createTurnCollector, discoverDshLaunchToken } from '../dsh-client.js';
import {
  analyzePersona, applyPurposeOutcome, buildPurposePrompt, collectMaterials, deriveDrives,
  ensurePurposeDay, ensurePurposeSchedule, evaluatePurposeTick, formGoalHypotheses,
  markPurposeDelivered, markPurposeSkip, minePurposeSeeds, normalizePurposeConfig,
  normalizePurposeState, parsePurposeMemo, planNextFire, selectPurpose, summarizePurposeState,
} from '../purpose-engine.js';
import { createBiliCardSender, normalizeCardMode } from '../bili-card.js';
import { cardShape, cardTextFromSegmentData } from '../qq-card.js';
import { createOwnerAudit } from '../owner-audit.js';
import { sanitizeInboundText, UNTRUSTED_CHAT_NOTICE } from '../injection-guard.js';
import { mdToPlain, splitForQQ, truncateText, truncateTextTail } from '../md-to-plain.js';
import { auditAccessBlock as auditAccessBlockAt } from '../access-audit.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '..', '..');

// ── 抖音页面预读（桥接兜底）──────────────────────────────
// 主人发来抖音分享链接时，如果 MCP 工具还没装配（DSH 启动早于工具安装），
// 这里用无头 Edge 把页面读成文字贴进 prompt，省得模型去 web_fetch 抓回加密脚本。
export const DOUYIN_URL_RE = /https?:\/\/(?:v\.douyin\.com\/[A-Za-z0-9_-]+|(?:www\.)?douyin\.com\/video\/\d+|(?:www\.)?iesdouyin\.com\/share\/video\/\d+)/;
export const BILI_TOOL_PATH = path.join(ROOT, 'plugins', 'stellar', 'tools', 'bili.mjs');
export const douyinDigestCache = new Map();
export const douyinDigestInflight = new Map();

export function readDouyinDigest(url) {
  const hit = douyinDigestCache.get(url);
  if (hit && Date.now() - hit.at < 30 * 60 * 1000) return Promise.resolve(hit.text);
  const running = douyinDigestInflight.get(url);
  if (running) return running;
  const task = new Promise((resolve) => {
    let child;
    try {
      child = spawn(process.execPath, [BILI_TOOL_PATH, 'douyin', url, '--comments', '5'], {
        cwd: path.dirname(BILI_TOOL_PATH),
        windowsHide: true,
        env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' },
      });
    } catch {
      return resolve('');
    }
    let out = '';
    const timer = setTimeout(() => { try { child.kill(); } catch { /* 可忽略但留证：定时器失败保持原行为 */ console.error('[swallow] 定时器失败，已按原行为继续:', '') } resolve(''); }, 90000);
    child.stdout?.on('data', (chunk) => { out += chunk; if (out.length > 30000) out = out.slice(-30000); });
    child.stderr?.on('data', () => {});
    child.on('error', () => { clearTimeout(timer); resolve(''); });
    child.on('close', (code) => {
      clearTimeout(timer);
      const text = code === 0 ? out.trim() : '';
      if (text) douyinDigestCache.set(url, { at: Date.now(), text });
      resolve(text.slice(0, 3000));
    });
  });
  const tracked = task.finally(() => douyinDigestInflight.delete(url));
  douyinDigestInflight.set(url, tracked);
  return tracked;
}

// 未读/等待返回里带上「这条消息是合并转发」的显式字段：光有正文里的
// [转发消息 id=...] 标签不够 —— 模型不一定知道那是一个可读的 id，
// 于是会出现「只有壳、内容空的」（2026-11-09 11:17 的反馈）。
export function forwardIdsInMessages(messages) {
  const ids = [];
  for (const m of Array.isArray(messages) ? messages : []) {
    for (const raw of Array.isArray(m?.forwardIds) ? m.forwardIds : []) {
      const id = sanitizeForwardId(raw);
      if (id && !ids.includes(id)) ids.push(id);
    }
  }
  return ids.slice(0, 3);
}

export function douyinLinksIn(messages) {
  const urls = [];
  for (const m of Array.isArray(messages) ? messages : []) {
    const text = String((m && (m.text ?? m.plain ?? m.tail)) || '');
    const match = text.match(DOUYIN_URL_RE);
    if (match && !urls.includes(match[0])) urls.push(match[0]);
  }
  return urls.slice(0, 2);
}

export async function attachDouyinDigest(promptText) {
  if (typeof promptText !== 'string' || !promptText.includes('douyin.com')) return promptText;
  const match = promptText.match(DOUYIN_URL_RE);
  if (!match) return promptText;
  let digest = '';
  try { digest = await readDouyinDigest(match[0]); } catch { digest = ''; }
  if (digest) {
    return `${promptText}\n\n【抖音页面预读（桥接代读，直接当资料）】\n${digest}\n以上是这条抖音的页面文字（文案/作者/数据/热评），没有视频画面帧；主人问画面内容就直说看不到画面。不要再用 web_fetch 抓抖音链接，那只会拿到加密脚本。`;
  }
  return `${promptText}\n\n【抖音提示】主人给了抖音链接，这次页面没读出来；直接告诉主人抖音没读到，别猜内容，也别改用 web_fetch 硬试。`;
}

export const STATE_DIR = path.join(ROOT, 'state');
export const STATE_FILE = path.join(STATE_DIR, 'sessions.json');
export const ROLE_STATE_FILE = path.join(STATE_DIR, 'current-role.json');
export const GROUP_POLICY_FILE = path.join(STATE_DIR, 'group-policy.json');
export const LIMIT_MUTE_FILE = path.join(STATE_DIR, 'limit-mutes.json');
// 2026-11-16：提示词里的大块内容（表情库、消息快照）改成文件 —— 主人在控制台要能直接看
// 「她当时到底看到了什么」，也免得每轮把同样的清单重发一遍。她自己用 stellar_prompt_file 读。
export const PROMPT_DIR = path.join(STATE_DIR, 'prompt');
export function promptFileSlug(key) {
  return String(key || '').replace(/[^A-Za-z0-9:_-]/g, '_').replace(/:/g, '-');
}
/** 写提示词附属文件；内容没变就不落盘（避免每轮都动 mtime）。返回绝对路径或 ''。 */
export function writePromptFile(name, text) {
  try {
    fs.mkdirSync(PROMPT_DIR, { recursive: true });
    const file = path.join(PROMPT_DIR, name);
    const body = String(text ?? '');
    let prev = null;
    try { prev = fs.readFileSync(file, 'utf8'); } catch { /* 可忽略但留证：读取失败保持原行为 */ console.error('[swallow] 读取失败，已按原行为继续:', '') }
    if (prev !== body) {
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, body, 'utf8');
      fs.renameSync(tmp, file);
    }
    return file;
  } catch (error) {
    logThrottled('prompt-file:' + name, 60_000, '⚠️ 提示词附件写入失败 ' + name + '：' + (error?.message ?? error));
    return '';
  }
}
export function readLimitMutes() {
  try { return JSON.parse(fs.readFileSync(LIMIT_MUTE_FILE, 'utf8')) || {}; } catch { return {}; }
}
export function readBiliTimeoutMutes() {
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(STELLAR_DIR, 'bili.config.json'), 'utf8'));
    return Array.isArray(cfg?.notify?.timeoutMutes) ? cfg.notify.timeoutMutes.map(String) : [];
  } catch { return []; }
}
export const SLANG_FILE = path.join(STATE_DIR, 'slang.json');
export const SLANG_SESSION_FILE = path.join(STATE_DIR, 'slang-session.json');
export const SOCIAL_V2_FILE = path.join(STATE_DIR, 'social-v2.json');
// 操作者为每个会话预写的「初始提示词」（见 main() 里的 initialPrompts）。
// 单独一个文件：它属于操作者配置，不能随 social-v2.json 的会话状态一起被重置清掉。
export const INITIAL_PROMPTS_FILE = path.join(STATE_DIR, 'initial-prompts.json');
export const STICKER_FILE = path.join(STATE_DIR, 'stickers.json');
export const FEEDBACK_FILE = path.join(STATE_DIR, 'feedback.json');
export const TOOL_LOG_FILE = path.join(STATE_DIR, 'tool-calls.jsonl');
export const TOKEN_USAGE_FILE = path.join(STATE_DIR, 'token-usage.jsonl');
export const ACTIVITY_LOG = path.join(STATE_DIR, 'qq-activity.log');
export const BRIDGE_LOG = path.join(STATE_DIR, 'bridge.log');
// sendTimes 是每会话「发送时间戳」环形数组，用来判每分钟/每小时/每天上限。
// 保留窗口必须大于任何日上限，否则当天更早的记录被裁掉、日上限永远判不超：
// 2026-11-08 加了「每天最多发送条数」，窗口从 500 提到 4000。
export const SEND_TIMES_MAX = 4000;
// 合体插件（stellar）用的两个单向文件：
//   · qq-public-feed.jsonl：只追加“允许群里的公开消息”，供 QQ→B站 脱敏记忆用。
//     私信永远不会写进来（handleIncoming 里只处理 kind === 'group'）。
//   · alignment-brief.md：身份对齐提示块，由插件生成，桥接在投递前置顶注入。
//     对齐高于记忆同步开关，所以它不依赖 cfg.biliBridge.memory.enabled。
export const PUBLIC_FEED = path.join(STATE_DIR, 'qq-public-feed.jsonl');
export const ALIGNMENT_BRIEF = path.join(STATE_DIR, 'alignment-brief.md');
// 记忆卡：插件宿主（DSH）是唯一写卡的人；桥接只追加 inbox + 读现成的 QQ 注入块。
// 位置必须和插件 paths.js 的 MEMORY_DIR 一致，否则会出现「卡在写、桥接读不到」。
export const DSH_HOME = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
// 插件（Stellar 宿主）与桥接共享的额度目录。插件写 token-usage-daily.json，
// 桥接读它做「QQ 今日额度 / 总额度」闸门；插件没跑时回落到自己的 ledger。
// 路径用桥接自己的 DSH_HOME 拼，别在 VM 测试里落到真实 ~/.dsh。
export const STELLAR_DIR = path.join(DSH_HOME, 'stellar');
// 角色人格：桥接进程启动时解析一次当前角色。切换角色由插件完成「停桥接 → 换指针 → 启桥接」，
// 所以这里不需要在运行中动态换路径；任务开始后也只写自己捕获的这一份目录。
export const ACTIVE_CHARACTER = readCurrentCharacter();
export const CHARACTER_ID = ACTIVE_CHARACTER?.id ?? '';
export const CHARACTER_EPOCH = Number(ACTIVE_CHARACTER?.epoch ?? 0);
export const MEMORY_CARD_PATHS = resolveMemoryCardPaths(activeMemoryPaths().dir);
export const MEMORY_CARD_GROUP_PROMPTS = path.join(path.dirname(MEMORY_CARD_PATHS.promptQq), 'memory-card-prompt-qq-groups.json');
export const PLATFORM_STATE_DIR = activePlatformStateDir(STATE_DIR);
// 容量告警私聊节流（同一档 10 分钟内最多一条；插件侧还有 12 小时的同档节流）。
export const memoryCardNotifyAt = new Map();

/** 会话 key → owner 软标签（与新库 memory-db.js 同一口径：私聊=QQ，群=group:<号>）。 */
export function ownerIdForKey(conversationKey) {
  const k = String(conversationKey || '');
  if (k.startsWith('private:')) return k.slice(8);
  if (k.startsWith('group:')) return k;
  if (k.startsWith('owner:')) return k;
  return k || 'unknown';
}

/**
 * 是否记录到新记忆库（stellar/config.json 的 memory.cache，默认开）。
 *
 * 与 memory.engine 分开：engine 决定「唤醒时往里注入什么」，cache 决定「记不记」。
 * 这样即使注入还走旧卡片，新库也能先把对话攒起来；关掉它是一次热改配置、不用改代码。
 * 1 秒缓存，避免每条消息都读一遍 config.json。
 */
export let memoryCacheFlagAt = 0;
export let memoryCacheFlag = true;
export function memoryCacheEnabled() {
  const now = Date.now();
  if (now - memoryCacheFlagAt < 1000) return memoryCacheFlag;
  memoryCacheFlagAt = now;
  try {
    const mem = readConfigObject(path.join(ROOT, 'config.json'))?.memory;
    memoryCacheFlag = !(mem && mem.cache === false);
  } catch {
    memoryCacheFlag = true;
  }
  return memoryCacheFlag;
}

/**
 * 模式拼写的**唯一**归一入口（输入边界）。
 *
 * `simulation` 是规范名（QSH_PLAN.md §2.1：对用户只暴露 `closed-agent` / `simulation`），
 * `chat` / `reserved` / `reserved2` 是历史拼写 —— 必须继续被**接受**（线上桥接持久化的全局值
 * 就是 `reserved2`），但进程内部一律用历史拼写存储与比较：`currentMode === 'reserved2'` 这类
 * 判断遍布发送闸门、定时器与 preset 解析，把规范名直接塞进 `currentMode` 会让它们全部变成假。
 *
 * 旧写法是 `VALID_MODES = ['chat','closed-agent','reserved','reserved2']`，控制台那处还抄了
 * 一份同样的字面量数组。后果是：在 DSH 设置或 `state/mode.json` 里写 `simulation` 会被**静默
 * 忽略**，`currentMode` 保持上一次的值（进程刚起来时是 `chat`，即一代仿真 —— preset 与工具面
 * 都和二代不同，`v2ToolEnabled` 之类的闸门也不生效）。用户以为切到了仿真，实际跑的是另一套，
 * 而且没有任何日志。规范名与历史名必须在这里收敛成同一个内部值。
 */
export const MODE_INPUT_ALIASES = Object.freeze({
  chat: 'chat',
  reserved: 'reserved',
  reserved2: 'reserved2',
  simulation: 'reserved2',
  'closed-agent': 'closed-agent'
});
/** 内部合法模式集合（由别名表派生，避免"两份名单各自漂移"）。 */
export const VALID_MODES = Object.freeze([...new Set(Object.values(MODE_INPUT_ALIASES))]);

/** 输入侧归一：返回内部拼写；无法识别返回 null，由调用方 fail-closed。 */
export function normalizeModeInput(value) {
  if (typeof value !== 'string') return null;
  const key = value.trim();
  return Object.prototype.hasOwnProperty.call(MODE_INPUT_ALIASES, key) ? MODE_INPUT_ALIASES[key] : null;
}

/**
 * 从 DSH `settings.describe` 的一个命名空间里读某个键，**user 层优先、value 回退**。
 *
 * 为什么不能只读 `value`：DSH 0.2.0-rc.2 的 `settings/update` 写入的是 user 层
 * （profile patch 的显式 config），当次进程内 `describe().value`（取自插件 fiber 的
 * 运行配置）**不会更新**，要重启 DSH 才变。控制台切模式后 5 秒一次的 `refreshMode()`
 * 会读回旧 `value`，把刚选的模式改回去（issue #22，实测复现）。
 * 写哪读哪：`user` 里有显式值就用它，否则回退 `value`（从没写过时 `user` 是空对象，
 * 老行为不变；DSH 以后修好热更新也继续正确）。
 */
export function settingFromDshNamespace(ns, key) {
  if (!ns || typeof ns !== 'object') return undefined;
  for (const layer of [ns.user, ns.value]) {
    if (!layer || typeof layer !== 'object' || Array.isArray(layer)) continue;
    if (Object.prototype.hasOwnProperty.call(layer, key) && layer[key] !== undefined) {
      const value = layer[key];
      return value && typeof value === 'object' && typeof value.get === 'function' ? value.get() : value;
    }
  }
  return undefined;
}

// 读取 JSON 文件并容错：Windows 下常见 UTF-8 BOM（\uFEFF）会令 JSON.parse 失败。
// required=true 时文件缺失或解析失败直接抛错（用于启动必需配置，fail-fast）。
export function readJsonSafe(file, fallback, required = false) {
  try {
    let text = fs.readFileSync(file, 'utf8');
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    return JSON.parse(text);
  } catch (error) {
    if (required) throw new Error(`配置文件读取/解析失败：${file}（${error?.message ?? error}）`);
    return fallback;
  }
}

/**
 * 读取 config.json，并保证拿到一个**可安全改写的普通对象**。
 *
 * 为什么不是 `readJsonSafe(file, null, true) ?? {}`：控制台这些端点都是
 * 「读整份 config → 改一个字段 → 原子写回」。JSON.parse 对字面量 `null` 是**成功**的，
 * 于是 `file` 可能是 null：`file.socialV2` 直接 TypeError（保存接口 500，且错误信息
 * 完全指不出"配置文件顶层是 null"）；而用 `?? {}` 兜底更糟 —— 回写会把整份配置替换成
 * 只含本次提交字段的新对象，用户的白名单、令牌、模式全被抹掉。
 * 所以：不是普通对象就抛错，让调用方的 try/catch 返回 500（与各端点注释里
 * "配置文件损坏时直接 500，绝不回写" 的既有约定一致）。
 */
export function readConfigObject(file) {
  const parsed = readJsonSafe(file, null, true);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    const kind = parsed === null ? 'null' : Array.isArray(parsed) ? '数组' : typeof parsed;
    throw new Error(`config.json 顶层不是对象（实际是 ${kind}），已拒绝改写以免覆盖整份配置：${file}`);
  }
  return parsed;
}

/**
 * 原子替换：`fs.renameSync` 覆盖一个「正被别人打开」的目标，在 Windows 上会抛 EPERM
 * （Defender / 编辑器 / 资源管理器预览 / 云同步都可能在这个窗口里碰它）。
 * 实测本机可复现。这里退避重试几次；实在不行才抛，让调用方决定怎么提示。
 */
export function renameWithRetry(from, to, attempts = 4) {
  let lastError;
  for (let i = 0; i < attempts; i += 1) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (error) {
      lastError = error;
      if (error?.code !== 'EPERM' && error?.code !== 'EBUSY' && error?.code !== 'EACCES') throw error;
      // 同步忙等一小会儿：调用点大多在启动/收尾路径，不值得为它改成异步。
      try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 40 * (i + 1)); } catch {}
    }
  }
  throw lastError;
}

// 原子写 JSON 文件：先写唯一临时文件再 rename，避免进程中断写坏配置，也避免固定临时名被并发/符号链接攻击利用。
export function atomicWriteJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
    renameWithRetry(tmp, file);
    // rename 出来的是**新文件**，DACL 从父目录继承（stellar/ 的继承项含 Authenticated Users:M）。
    // 不立刻收紧的话，手工加固过的 config.json 会在这行之后悄悄变回宽松版（2026-11-13 实测：
    // 桥接回写 DSH 端口 → 十分钟内 ACL 就退化）。只对白名单文件跑，state/ 下的普通写不受影响。
    const hardened = hardenSensitiveFile(file);
    if (!hardened.ok) log(`⚠️ 收紧 ${path.basename(file)} 的 ACL 失败（文件仍可读，权限可能比预期宽）：${hardened.detail}`);
  } catch (error) {
    // 失败时别把随机名临时文件留在 state/ 里当垃圾。
    try { fs.unlinkSync(tmp); } catch {}
    throw error;
  }
}

// 原子写文本文件。
export function atomicWriteText(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmp, text, { encoding: 'utf8', mode: 0o600 });
    renameWithRetry(tmp, file);
    // 同 atomicWriteJson：rename 后是新文件，敏感文件的 ACL 要重新收紧。
    const hardened = hardenSensitiveFile(file);
    if (!hardened.ok) log(`⚠️ 收紧 ${path.basename(file)} 的 ACL 失败（文件仍可读，权限可能比预期宽）：${hardened.detail}`);
  } catch (error) {
    try { fs.unlinkSync(tmp); } catch {}
    throw error;
  }
}

// 控制台鉴权 token：未配置时自动生成并持久化到 state/console-token，避免默认无鉴权。
export function loadOrCreateConsoleToken() {
  const tokenFile = path.join(STATE_DIR, 'console-token');
  try {
    const existing = fs.readFileSync(tokenFile, 'utf8').trim();
    if (existing) return existing;
  } catch { /* 可忽略但留证：读取失败保持原行为 */ console.error('[swallow] 读取失败，已按原行为继续:', '') }
  const token = crypto.randomBytes(24).toString('hex');
  atomicWriteText(tokenFile, token);
  return token;
}

/**
 * 收紧 state/ 的访问权限。
 *
 * **Windows 上 `mode: 0o600` 是空操作**（实测：chmod 之后 ACL 不变），文件继承父目录 ACL ——
 * 本机 state/console-token 实测为 `NT AUTHORITY\Authenticated Users:(M)`，也就是任何能登录
 * 这台机器的用户都能读走控制台令牌、Snowluma accessToken、各会话 agentToken 和全部 QQ 聊天记录。
 * 这里用 icacls 切断 state/ 的继承链，只保留「当前用户 + SYSTEM + Administrators」。
 *
 * ⚠️ 具体实现已抽到 `src/state-acl.mjs`（与 scripts/harden-state-acl.mjs 共用同一份）。
 * 这里原本自带一份**会破坏数据**的实现：
 *   · `icacls DIR /inheritance:r /grant:r "u:(OI)(CI)F" /T` —— (OI)(CI) 是目录专用标志，
 *     套到 /T 展开的文件上会失败，而 /inheritance:r 已摘掉文件的继承 ACE，净结果是
 *     **子文件 DACL 被清空、连属主都读不了**（实测 state/ 下 50 个文件变空，桥接读不到
 *     自己的控制台令牌）；启动日志只报「未能收紧」，看不出已经造成破坏。
 *   · 回读自检用 `/\(I\)/` 扫全文，而 DSH 沙箱的 Low 完整性标签行永远带 (I) ——
 *     于是「已收紧」被误判成「未收紧」，**每次启动都重跑一遍那个破坏性命令**。
 * 两处逻辑各写一份正是漂移的根源，故合并。失败时不能只说"可能可读"就完事，
 * 要给出一条**安全**的可复制命令，并把结果回报到控制台（/api/security 的 stateDirHardened）。
 * 宁可明确报"没做成"，也不要假装已经安全。
 */
export function hardenStateDirAcl() {
  const result = hardenDir(STATE_DIR);
  if (result.ok) {
    stateDirHardened = true;
    return;
  }
  stateDirHardened = false;
  if (process.platform !== 'win32') {
    log(`⚠️ 收紧 state/ 权限失败（chmod 700）：${result.detail}`);
    return;
  }
  log('⚠️ 未能收紧 state/ 目录权限：本机任何已登录用户都可能读到控制台令牌与 QQ 聊天记录。');
  log(`   原因：${String(result.detail).slice(0, 300)}`);
  log('   改 ACL 需要管理员权限。请用**管理员身份**打开终端后执行下面这几条命令（或在控制台「访问与安全」页点按钮）：');
  log(`   ${manualDirCommand(STATE_DIR)}`);
}

export let flushSocialV2Hook = () => {};

export function readTailText(file, maxBytes = 256 * 1024) {
  let fd;
  try {
    const st = fs.statSync(file);
    if (!st.size) return '';
    const len = Math.min(st.size, Math.max(4096, Number(maxBytes) || 256 * 1024));
    const start = st.size - len;
    const buf = Buffer.allocUnsafe(len);
    fd = fs.openSync(file, 'r');
    const n = fs.readSync(fd, buf, 0, len, start);
    let text = buf.subarray(0, n).toString('utf8');
    if (start > 0) {
      const nl = text.indexOf('\n');
      text = nl >= 0 ? text.slice(nl + 1) : '';
    }
    return text;
  } catch {
    return '';
  } finally {
    if (fd !== undefined) { try { fs.closeSync(fd); } catch { /* 可忽略：清理/关闭失败不影响主流程 */ } }
  }
}

export function readActivityTail(n) {
  try {
    const raw = readTailText(ACTIVITY_LOG, 256 * 1024);
    const lines = raw.split('\n').filter(Boolean);
    return lines.slice(-n).join('\n');
  } catch {
    return '';
  }
}

export function listRoles() {
  try {
    return fs.readdirSync(path.join(ROOT, 'roles'))
      .filter((f) => f.endsWith('.md') && f !== 'README.md')
      .map((f) => f.slice(0, -3))
      .sort((a, b) => a.localeCompare(b, 'zh-CN'));
  } catch {
    return [];
  }
}

// ── 人格文件读写 ────────────────────────────────────────────────────────────
// 人格提示词 = roles/<名称>.md，由桥接在每条消息前注入（热生效，无需重启 DSH）。
export const ROLES_DIR = path.join(ROOT, 'roles');
export const ROLE_NAME_MAX = 40;
export const ROLE_CONTENT_MAX_BYTES = 64 * 1024;
// 注入上限：**按模式筛完小节之后**再截断，避免另一模式的专属内容白白占掉预算。
// 默认 6000（沿用历史值，是每条约 4~6k token 的成本护栏），可用 config.json 的
// role.maxInjectChars 调整（1000~20000）；启动时由 applyRoleInjectLimit() 写入。
export const ROLE_INJECT_MAX_CHARS_DEFAULT = 6000;
export let roleInjectMaxChars = ROLE_INJECT_MAX_CHARS_DEFAULT;
export function applyRoleInjectLimit(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return ROLE_INJECT_MAX_CHARS_DEFAULT;
  return Math.min(20000, Math.max(1000, Math.round(n)));
}
export const ROLE_RESERVED_NAMES = new Set(['README']);
// Windows 保留设备名：roles/CON.md 这类路径会被系统当成设备而不是文件，
// 写入会失败甚至挂起，因此在人格名层面直接拒绝。
export const WINDOWS_RESERVED_NAMES = new Set([
  'CON', 'PRN', 'AUX', 'NUL',
  ...Array.from({ length: 9 }, (_, i) => `COM${i + 1}`),
  ...Array.from({ length: 9 }, (_, i) => `LPT${i + 1}`),
]);

export function roleFilePath(name) {
  return path.join(ROLES_DIR, name + '.md');
}

export function firstMeaningfulLine(content) {
  for (const line of String(content ?? '').split('\n')) {
    const t = line.replace(/^#+\s*/, '').replace(/^[-*]\s*/, '').trim();
    if (t) return t.slice(0, 80);
  }
  return '';
}

export function roleWarnings(content, mode = 'v2') {
  const text = String(content ?? '');
  const warnings = [];
  const stats = roleCharStats(text);
  const injected = mode === 'v1' ? stats.v1 : stats.v2;
  if (injected > roleInjectMaxChars) {
    warnings.push(`超出注入上限：当前模式实际注入 ${injected} 字符，只有前 ${roleInjectMaxChars} 字符会进入提示词（可在配置里调 role.maxInjectChars）`);
  }
  // 只在「没有用模式标记分开」的小节上提示兜底过滤，避免对已正确标记的卡片误报。
  const untagged = parseRoleSections(text)
    .filter((section) => section.mode === 'all')
    .map((section) => section.lines.join('\n'))
    .join('\n');
  if (GEN1_ROLE_LINE_RE.test(untagged)) {
    warnings.push('未标记的小节里含一代仿真专用指令（[SILENT] / 空格分句 / 自动转发…），二代下这些行会被兜底过滤——建议把它们移到带 〔一代〕 标记的小节里');
  }
  if (/回复示例/.test(untagged) && /[\u4e00-\u9fff]\s+[\u4e00-\u9fff]/.test(untagged)) {
    warnings.push('“回复示例”节里的中文空格会被自动改写成逗号（二代不用空格分条），建议直接写逗号，或把该节标记为 〔一代〕');
  }
  return warnings;
}

export function roleSummaries() {
  return listRoles().map((name) => {
    const file = roleFilePath(name);
    try {
      const stat = fs.statSync(file);
      const content = fs.readFileSync(file, 'utf8');
      const stats = roleCharStats(content);
      return {
        name,
        bytes: stat.size,
        chars: content.length,
        lines: content.split('\n').length,
        mtime: stat.mtimeMs,
        excerpt: firstMeaningfulLine(content),
        // 两种模式各自实际会注入多少（已按 〔一代〕/〔二代〕 标记筛过）
        injectedV1: Math.min(stats.v1, roleInjectMaxChars),
        injectedV2: Math.min(stats.v2, roleInjectMaxChars),
        charsV1: stats.v1,
        charsV2: stats.v2,
        hasModeTags: stats.v1Only > 0 || stats.v2Only > 0,
        truncated: stats.v1 > roleInjectMaxChars || stats.v2 > roleInjectMaxChars,
        warnings: roleWarnings(content).length,
      };
    } catch {
      return { name, bytes: 0, chars: 0, lines: 0, mtime: 0, excerpt: '', injectedV1: 0, injectedV2: 0, charsV1: 0, charsV2: 0, hasModeTags: false, truncated: false, warnings: 0 };
    }
  });
}

export function validateRoleName(raw) {
  const name = sanitizeRoleName(raw);
  if (!name) throw new Error('人格名不能为空（仅限中文 / 字母 / 数字 / 横线）');
  if (name.length > ROLE_NAME_MAX) throw new Error(`人格名过长（最多 ${ROLE_NAME_MAX} 字）`);
  if (ROLE_RESERVED_NAMES.has(name)) throw new Error(`「${name}」是保留名称`);
  if (WINDOWS_RESERVED_NAMES.has(name.toUpperCase())) throw new Error(`「${name}」是系统保留名称（Windows 设备名），请换一个`);
  return name;
}

export function validateRoleContent(raw) {
  const content = String(raw ?? '').replace(/\r\n/g, '\n').trim();
  if (!content) throw new Error('人格内容不能为空');
  const bytes = Buffer.byteLength(content, 'utf8');
  if (bytes > ROLE_CONTENT_MAX_BYTES) {
    throw new Error(`人格内容过长（${(bytes / 1024).toFixed(1)} KB，上限 ${ROLE_CONTENT_MAX_BYTES / 1024} KB）`);
  }
  return content;
}

export function readRoleContent(name) {
  return fs.readFileSync(roleFilePath(name), 'utf8');
}

export function writeRoleContent(name, content) {
  fs.mkdirSync(ROLES_DIR, { recursive: true });
  atomicWriteText(roleFilePath(name), content + (content.endsWith('\n') ? '' : '\n'));
}

// ── 二代仿真预设提示词（「仿真」层）────────────────────────────────────────
// 与「人格」层的边界：
//   仿真提示词 = 预设内置，规定 AI 怎么调工具、怎么参与群聊（行为与协议）
//   人格提示词 = roles/<名称>.md，规定 AI 是谁、什么性格（人设与语气）
// 仿真层改完需要重启 DSH 才生效（preset 由 DSH 在会话创建时装配）；
// 人格层由桥接每条消息注入，保存即生效。
// 两代仿真各自有独立的预设提示词：一代 qq-chat（空格分条 / [SILENT]），
// 二代 qq-chat-v2（一切皆工具）。控制台可分别查看与修改。
export const PRESET_NAMES = { v1: 'qq-chat', v2: 'qq-chat-v2' };
export const PRESET_BACKUP_DIR = path.join(STATE_DIR, 'preset-backups');
export const PRESET_BACKUP_KEEP = 10;

/**
 * 控制台的 preset 参数校验：只接受本项目这两个预置名（缺省 = 二代）。
 *
 * 为什么必须在拼路径**之前**校验：main() 里的 resolvePresetName() 在「DSH preset 清单为空」
 * （DSH 还没连上 / 正在启动）时会把调用方给的字符串**原样返回**。那四个 preset 控制台路由
 * 都拿它去 path.join(ROOT, 'dsh', 'agent-presets', name, 'agent.cordis.yml')，
 * 于是 `preset=..\..\..\x` 会读写/备份 <x>/agent.cordis.yml，越出仓库。
 * 返回 null 由调用方回 400。
 */
export function knownPresetName(raw) {
  const name = String(raw ?? '').trim();
  if (!name) return PRESET_NAMES.v2;
  return Object.values(PRESET_NAMES).includes(name) ? name : null;
}

export function presetSourceYaml(name) {
  return path.join(ROOT, 'dsh', 'agent-presets', name, 'agent.cordis.yml');
}

export function dshHomeDir() {
  return process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
}

export function installedPresetYaml(name) {
  return path.join(dshHomeDir(), '.agent-presets', name, 'agent.cordis.yml');
}

// 这里**没有**模块级的 resolvePresetName —— 曾经有一个，但它被 main() 内部同名函数完全遮蔽
// （函数声明提升到 main 作用域，main 里所有调用点都落到内部那个），是纯死代码。
// 而且它的语义是错的：未知名字静默回退到 qq-chat-v2，等于 fail-OPEN —— 一旦哪天有人把它
// "复活"成真正生效的实现，群聊会话就会在 preset 清单校验失败时照样建起来。
// 真正在用的那个（main() 内，带 strict 开关）在名字不可用时返回 '' 让调用方拒绝建会话。
// 同理不再保留 PRESET_NAME_SET：它只服务于那个死函数，留着只会诱惑下一个人去用它。

export function readPresetPromptText(name) {
  const file = presetSourceYaml(name);
  if (!fs.existsSync(file)) throw new Error(`找不到预设文件 ${path.relative(ROOT, file)}`);
  const text = fs.readFileSync(file, 'utf8');
  const prefix = extractPresetPrefix(text);
  if (prefix === null) throw new Error('预设里找不到 persona.prefix（结构可能已变化）');
  return { text, prefix };
}

// 备份文件名带上预设名：两个预设的主文件名都叫 agent.cordis.yml，
// 不加前缀会让「还原」列到另一个预设的备份。
export function presetBackupPrefix(name) {
  return `${name}.${path.basename(presetSourceYaml(name))}`;
}

export function backupPresetFile(name) {
  const file = presetSourceYaml(name);
  if (!fs.existsSync(file)) return null;
  fs.mkdirSync(PRESET_BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dest = path.join(PRESET_BACKUP_DIR, `${presetBackupPrefix(name)}.${stamp}`);
  fs.copyFileSync(file, dest);
  const prefix = presetBackupPrefix(name) + '.';
  const backups = fs.readdirSync(PRESET_BACKUP_DIR).filter((f) => f.startsWith(prefix)).sort();
  for (const stale of backups.slice(0, Math.max(0, backups.length - PRESET_BACKUP_KEEP))) {
    try { fs.rmSync(path.join(PRESET_BACKUP_DIR, stale)); } catch { /* 可忽略但留证：读取失败保持原行为 */ console.error('[swallow] 读取失败，已按原行为继续:', '') }
  }
  return dest;
}

export function listPresetBackups(name) {
  try {
    const prefix = presetBackupPrefix(name) + '.';
    return fs.readdirSync(PRESET_BACKUP_DIR)
      .filter((f) => f.startsWith(prefix))
      .sort().reverse()
      .map((f) => ({ file: f, mtime: fs.statSync(path.join(PRESET_BACKUP_DIR, f)).mtimeMs }));
  } catch {
    return [];
  }
}

export function presetStatus(name) {
  // 只回传控制台需要的信息：不回传 DSH_HOME / 安装副本的绝对路径，减少无谓的信息暴露
  // （路径已经写在服务端日志里，排查时看日志即可）。
  return {
    preset: name,
    label: name === PRESET_NAMES.v1 ? '一代仿真（reserved）' : '二代仿真（reserved2）',
    sourceFile: path.relative(ROOT, presetSourceYaml(name)),
    installed: fs.existsSync(installedPresetYaml(name)),
    requiresRestart: true,
  };
}

// 回复审计：agent 回复若命中以下特征（本机路径/凭据），硬性拦截不发送。
// 宁可误拦，不可泄露。
// 社交模式“静默标记”：模型输出该标记时，桥接不把内容发到 QQ。
// 用于让 AI 在“不想接话/潜水”时有合法沉默出口，而不是写“（内心戏）”被当成消息发出去。
export const SILENT_MARKER = '[SILENT]';
export function isSilentMarker(text) {
  return /^\s*\[SILENT\]\s*$/i.test(String(text ?? '').trim());
}

// DSH MCP 发送类工具：一旦 AI 在回合里调用过这些工具，说明消息已经由工具发出，
// 桥接应跳过该回合的自动转发，避免“工具发一条 + 自动转发一条”的重复。
export const SEND_TOOL_RE = /^mcp__snowluma__qq_(send_group_message|send_private_message|reply|send_burst|send_message)$/;
export function isSendToolName(name) {
  return SEND_TOOL_RE.test(String(name ?? ''));
}

// 分句规则提示：真人聊天不会主动用空格，因此空格被桥接当作“分条信号”。
// 中英文/数字之间的空格同样会分条，所以不想分条就不要加空格。
export const SPACE_SPLIT_HINT = '想分多条消息时用空格分隔；不想分条就不要加空格，用标点连接。注意：中英文/数字之间的空格也会被当作分条信号。';
// 群聊指向性提示：引用/回复段表示“这句话是在对被引用的人说”，避免 AI 把群友之间的对话误当成指向自己。
export const DIRECTION_HINT = '注意：消息里的 [引用 某人：...] 表示这句话是在回应被引用的人；引用的是你的消息才是在找你，引用别人时别默认是在找你。';

// 已知的二代 agent token 集合：日志/活动/出站文本统一脱敏，防止令牌被模型泄露到 QQ。
export const KNOWN_AGENT_TOKENS = new Set();

// 会话 → 该会话「当前代 + 上一代」agentToken 的索引（见 rememberAgentToken）。
//
// 为什么必须有这份索引：retireSession() 每次轮换 token 都会把**新** token 塞进
// KNOWN_AGENT_TOKENS，而 reconcileSessionPolicies() 在**任何**策略变化（切模式、改白名单、
// preset 清单变动）时都会退役全部会话 —— 于是每切一次模式，每个会话就在集合里永久多留一个
// token，且只有 /reset、/api/session/reset、/api/socialV2/reset 会删。集合只增不减，而
// redactSensitiveText()（每写一行日志）和 redactKnownTokensOnly()/onebotSend()（每条出站消息）
// 都要先复制整个集合再线性扫，长期运行后这两条热路径会被拖垮。
//
// 选择「按会话替换」而不是硬性 LRU 上限：硬上限在会话多的时候会淘汰掉**仍然有效**的 token，
// 那等于把活令牌漏到 QQ，属于削弱安全边界。按会话记账时集合大小 ≈ 会话数 × 2，且每个会话
// 一定保留当前代（活令牌必然可脱敏）与上一代（模型上下文里最可能残留的那一个）；会话被删除
// 时用 forgetAgentToken() 整体摘除。第三代已经在两次轮换之前，不可能还在上下文里，直接丢弃。
export const CONVERSATION_TOKENS = new Map();
export const MAX_KNOWN_AGENT_TOKENS = 512;

/**
 * 内部调度令牌（2026-11-11 P0 修复的配套通道）。
 *
 * 为什么必须有它：插件 scheduler.js 用 key=private:<主人QQ> 直接 prompt 一个 DSH 会话
 * （B站监看 / 待办到点）去调 stellar_todo、qq_send_message 等工具。它属于「主人自己
 * 那一侧」，但**没有**任何 QQ 会话令牌 —— 令牌只在 reserved2 的唤醒提示里下发。
 *
 * 身份闸改成「只认令牌」之后，这些内部调度没有令牌就会被拒（real regression：待办
 * 到点提醒后收不了尾）。这里给一个「只由控制台令牌申请、绑定主人、短 TTL、不落盘」
 * 的令牌：插件进程本来就持有 consoleToken，能申请到；模型拿到的提示词里会带上它。
 *
 * 边界（很重要）：
 *   · 等价于「主人私聊会话」，不是管理端全权 —— 它拿不到 adminOnlyV2Paths / 审计 /
 *     人格 / 白名单这些控制台面（那些分支按 x-agent-token 一律 403）。
 *   · 只存内存，桥接重启即失效；插件会让它过期前重新申请。
 *   · 必须进 KNOWN_AGENT_TOKENS：模型会在上下文里看到它，复述到 QQ 时要被脱敏/拦截。
 */
export const OPERATOR_TOKEN_TTL_MS = 10 * 60 * 1000;
export let operatorToken = { value: '', expiresAt: 0 };

export function issueOperatorToken() {
  // 32 字节 = 256 bit；与会话令牌（24 字节）不同长度，便于日志里一眼分辨来源。
  const value = crypto.randomBytes(32).toString('hex');
  const previous = operatorToken.value;
  operatorToken = { value, expiresAt: Date.now() + OPERATOR_TOKEN_TTL_MS };
  // 记进脱敏集合：轮换时把上一代摘掉，避免集合随签发次数无界增长。
  // （上一代必须从 KNOWN_AGENT_TOKENS 摘除，但它仍在 rememberAgentToken 的两代
  //   索引里 —— 那个索引由 rememberAgentToken 自己按「当前代 + 上一代」维护。）
  if (previous) KNOWN_AGENT_TOKENS.delete(previous);
  KNOWN_AGENT_TOKENS.add(value);
  rememberAgentToken('owner:internal', value);
  return { token: value, expiresAt: operatorToken.expiresAt, key: 'owner:internal' };
}

export function currentOperatorToken() {
  if (!operatorToken.value || Date.now() >= operatorToken.expiresAt) return '';
  return operatorToken.value;
}

/** 这个令牌是不是当前有效的内部调度令牌（定长比较，与会话令牌同一口径）。 */
export function operatorTokenEq(token) {
  const live = currentOperatorToken();
  if (!live || typeof token !== 'string' || !token) return false;
  const a = Buffer.from(token, 'utf8');
  const b = Buffer.from(live, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * 记录某会话的当前 agentToken：丢掉它两代之前的旧 token，避免集合无界增长。
 * 另加一层上限兜底（防止异常路径下会话 key 无界增多），淘汰顺序是「先扔非活代」。
 */
export function rememberAgentToken(key, token) {
  const tk = String(token ?? '');
  if (!tk) return;
  const prev = CONVERSATION_TOKENS.get(key);
  if (prev && prev[0] === tk) return;
  const next = prev ? [tk, prev[0]] : [tk];
  if (prev && prev[1]) KNOWN_AGENT_TOKENS.delete(prev[1]);
  CONVERSATION_TOKENS.set(key, next);
  KNOWN_AGENT_TOKENS.add(tk);
  if (KNOWN_AGENT_TOKENS.size > MAX_KNOWN_AGENT_TOKENS) {
    // 只淘汰已经不属于任何会话**当前代**的 token（即更早的旧代）。
    // 当前代一个都不能丢：脱敏漏掉活令牌就是把令牌发到 QQ，比内存占用严重得多。
    const live = new Set([...CONVERSATION_TOKENS.values()].map((pair) => pair[0]));
    for (const old of [...KNOWN_AGENT_TOKENS]) {
      if (KNOWN_AGENT_TOKENS.size <= MAX_KNOWN_AGENT_TOKENS) break;
      if (!live.has(old)) KNOWN_AGENT_TOKENS.delete(old);
    }
  }
}

/** 会话被彻底移除（重置/清空工作区/退订）时，连同它的 token 一起从脱敏集合摘掉。 */
export function forgetAgentToken(key) {
  const prev = CONVERSATION_TOKENS.get(key);
  if (!prev) return;
  for (const tk of prev) KNOWN_AGENT_TOKENS.delete(tk);
  CONVERSATION_TOKENS.delete(key);
}

// 读取 DSH 模型能力的在途 Promise：withTimeout 只做 Promise.race，不会取消底层 RPC，
// 因此并发刷新会各自留下一个不可取消的请求。这里做去重，同一时刻只发一个。
export let modelCatalogInFlight = null;
// DSH 思考强度（reasoningEffort）热切换代号。
// 控制台改强度后递增它，让已在运行的会话在下一条消息重新 selectModel；
// 放在模块级是为了不依赖 main() 内部声明的执行顺序（避免 TDZ）。
export let modelSelectionEpoch = 0;
// DeepSeek provider 明确支持的取值（见 dsh-llm-deepseek：其它值会抛 UNSUPPORTED_REASONING_EFFORT）。
// 'off' 虽然合法（关闭思考），但 QQ 聊天助手依赖思考，控制台不提供该档。
export const REASONING_EFFORT_OPTIONS = ['low', 'high', 'max'];
export const REASONING_EFFORT_DEFAULT = 'max';
export function normalizeReasoningEffort(value) {
  const v = String(value ?? '').trim().toLowerCase();
  if (!REASONING_EFFORT_OPTIONS.includes(v)) {
    throw new Error(`思考强度只能是 ${REASONING_EFFORT_OPTIONS.join(' / ')}`);
  }
  return v;
}

// 模型选择证据链：requested（配置已保存）→ lastApply（DSH selectModel 回执）→ lastUsed（model/selection 事件）。
// 只有 selectModel 返回 selected 才算“DSH 已接受”，不能把配置回显当成已加载。
export const MODEL_STATUS_FILE = path.join(STATE_DIR, 'model-status.json');
export function readModelStatus() {
  try {
    const raw = JSON.parse(fs.readFileSync(MODEL_STATUS_FILE, 'utf8'));
    return raw && typeof raw === 'object' ? raw : {};
  } catch { return {}; }
}
export let modelStatusState = { ...readModelStatus(), bootAt: new Date().toISOString() };
export function patchModelStatus(patch = {}) {
  modelStatusState = {
    ...modelStatusState,
    ...patch,
    sessions: { ...(modelStatusState.sessions ?? {}), ...(patch.sessions ?? {}) },
    updatedAt: new Date().toISOString(),
  };
  try { atomicWriteJson(MODEL_STATUS_FILE, modelStatusState); } catch { /* 可忽略但留证：读取失败保持原行为 */ console.error('[swallow] 读取失败，已按原行为继续:', '') }
  return modelStatusState;
}
export function recordModelRequested(requested = {}) {
  return patchModelStatus({
    requested: { ...requested, at: new Date().toISOString() },
    pending: true,
    lastError: null,
  });
}
export function recordModelApplied({ ok, sessionId, selected = null, error = '', code = '', requested = null } = {}) {
  const apply = {
    ok: ok === true,
    sessionId: String(sessionId ?? ''),
    selected: selected && typeof selected === 'object' ? selected : null,
    error: String(error ?? ''),
    code: String(code ?? ''),
    at: new Date().toISOString(),
    evidence: 'session.selectModel',
  };
  const sessions = {};
  if (apply.sessionId) sessions[apply.sessionId] = { ...(modelStatusState.sessions?.[apply.sessionId] ?? {}), lastApply: apply };
  return patchModelStatus({
    lastApply: apply,
    lastError: apply.ok ? null : (apply.error || '模型应用失败'),
    pending: false,
    requested: requested ?? modelStatusState.requested,
    sessions,
  });
}
export function recordModelUsed(sessionId, data = {}) {
  const used = {
    sessionId: String(sessionId ?? ''),
    provider: String(data?.provider ?? ''),
    model: String(data?.model ?? data?.usage?.model ?? ''),
    reasoningEffort: String(data?.reasoningEffort ?? data?.effort ?? ''),
    at: new Date().toISOString(),
    evidence: 'model/selection',
  };
  if (!used.model) return modelStatusState;
  const sessions = {};
  if (used.sessionId) sessions[used.sessionId] = { ...(modelStatusState.sessions?.[used.sessionId] ?? {}), lastUsed: used };
  return patchModelStatus({ lastUsed: used, sessions });
}

// 敏感文本脱敏：把 SENSITIVE_RE 命中的片段替换为 ***，供日志/反馈/活动记录写入前使用。
// SENSITIVE_RE 未带 g 标志，这里动态补 g 以替换所有命中片段。
export function redactSensitiveText(text) {
  let raw = String(text ?? '');
  try {
    const flags = SENSITIVE_RE.flags.includes('g') ? SENSITIVE_RE.flags : SENSITIVE_RE.flags + 'g';
    raw = raw.replace(new RegExp(SENSITIVE_RE.source, flags), '***');
    raw = raw.replace(new RegExp(SECRET_TOKEN_RE.source, 'g'), '***');
  } catch { /* 可忽略：原逻辑有意兜底 */ }
  for (const token of KNOWN_AGENT_TOKENS) {
    if (token && raw.includes(token)) raw = raw.split(token).join('***');
  }
  return raw;
}

// 防止底层网关把文本中的 [CQ: 当作 CQ 码解析：替换为全角冒号。
export function escapeCqText(text) {
  return String(text ?? '').replace(/\[CQ:/gi, '[CQ：');
}

// 兼容模型把单条消息序列化成 JSON 字符串的情况，例如 "\"你好\"" → "你好"。
export function unquoteJsonString(value) {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  if (t.startsWith('"')) {
    try {
      const parsed = JSON.parse(t);
      if (typeof parsed === 'string') return parsed;
    } catch { /* 可忽略但留证：解析失败保持原行为 */ console.error('[swallow] 解析失败，已按原行为继续:', '') }
  }
  return value;
}

// QQ 活动日志：每次收发都追加一行，供 WebUI 侧 agent 汇报 QQ 动态。
export const appendActivityLog = createCappedLogger(ACTIVITY_LOG, 500);
export function appendActivity(line) {
  // 本地时间：此前用 toISOString() 写的是 UTC，日志时间与本地时间差 8 小时，排查时对不上。
  appendActivityLog(`[${localClock()}] ${redactSensitiveText(String(line).replace(/[\r\n]+/g, ' '))}\n`);
}


// 发件箱（面板「她发出去的消息」）：追加到 %USERPROFILE%\.dsh\stellar\state\outbound-messages.jsonl。
// 只记已经成功发出的内容；文本先脱敏，图片只记路径，不复制字节。
export const OUTBOUND_FILE = path.join(STELLAR_DIR, 'state', 'outbound-messages.jsonl');
export function appendOutbound(entry) {
  try {
    const m = /^(private|group):(\d+)$/.exec(String(entry?.key ?? ''));
    if (!m) return;
    const text = redactSensitiveText(String(entry?.text ?? '').replace(/[\r\n]+/g, ' ').trim()).slice(0, 2000);
    const image = String(entry?.image ?? '').trim().slice(0, 500);
    if (!text && !image) return;
    fs.mkdirSync(path.dirname(OUTBOUND_FILE), { recursive: true });
    fs.appendFileSync(OUTBOUND_FILE, JSON.stringify({
      id: 'out:' + Date.now() + ':' + Math.random().toString(36).slice(2, 8),
      at: new Date().toISOString(),
      kind: m[1],
      target: m[2],
      text,
      image,
      messageId: entry?.messageId == null ? '' : String(entry.messageId),
      source: String(entry?.source || 'bridge')
    }) + '\n', { encoding: 'utf8', mode: 0o600 });
  } catch (error) {
    log('发件箱写入失败:', error?.message ?? error);
  }
}


export function outboundSummary(message) {
  if (typeof message === 'string') return { text: message, image: '' };
  if (!Array.isArray(message)) return { text: '', image: '' };
  const texts = [];
  let image = '';
  for (const seg of message) {
    if (!seg || typeof seg !== 'object') continue;
    if (seg.type === 'text' && seg.data && seg.data.text) texts.push(String(seg.data.text));
    // 语音段在发件箱/自缓存里只留一个标记：本机路径和音频本体不该进上下文。
    if (seg.type === 'record') texts.push('[语音]');
    if (!image && seg.type === 'image' && seg.data) image = String(seg.data.file || seg.data.url || seg.data.path || '');
    if (!image && seg.type === 'mface' && seg.data) image = String(seg.data.url || seg.data.emoji_id || '');
  }
  return { text: texts.join(''), image };
}

// ── QQ 语音发送（2026-12-07 主人拍板 A 案）────────────────────────────────
// 分工：dsh-plugin-tts 负责合成（Edge TTS，0 元），桥接负责额度、落盘、发送与回执核对。
// 音频先落 state/voice-out，再交给 SnowLuma 的 record 段（网关自己转 SILK），
// 所以不依赖本机 SILK 编码器，也不把 mp3 塞进 base64 消息段。
// 只收 text 不收路径：她能发的永远是「自己说的一句话」，不是本机任意文件。
export const VOICE_OUT_DIR = path.join(STATE_DIR, 'voice-out');
export const VOICE_OUT_KEEP = 60;
export const VOICE_DEFAULTS = {
  enabled: false,
  provider: 'dsh-plugin-tts',
  tts: { baseUrl: '', voice: 'zh-CN-XiaoxuanNeural', maxChars: 120, timeoutMs: 45000 },
  maxSeconds: 60,
  maxBytes: 2 * 1024 * 1024,
  maxPerMinute: 2,
  maxPerHour: 6,
  maxPerDay: 20,
  autoReadback: true,
  trigger: { who: 'owner', members: [] }
};

export function voiceSettings() {
  const cfg = loadConfig();
  const raw = (cfg.socialV2 && cfg.socialV2.voice) || {};
  const num = (value, fallback, min, max) => {
    const n = Number(value);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  };
  const ttsRaw = raw.tts && typeof raw.tts === 'object' ? raw.tts : {};
  const rvcRaw = raw.rvc && typeof raw.rvc === 'object' ? raw.rvc : {};
  const triggerRaw = raw.trigger && typeof raw.trigger === 'object' ? raw.trigger : {};
  const who = String(triggerRaw.who || '');
  return {
    enabled: raw.enabled === true,
    provider: String(raw.provider || VOICE_DEFAULTS.provider),
    // engine: 'edge'（插件默认 Edge TTS）或 'rvc'（本地 RVC 变声，音色包在 rvc 块里）。
    engine: ['edge', 'rvc'].includes(String(raw.engine || '').trim()) ? String(raw.engine).trim() : 'edge',
    rvc: {
      baseUrl: String(rvcRaw.baseUrl == null ? '' : rvcRaw.baseUrl).trim().replace(/\/+$/, ''),
      model: String(rvcRaw.model == null ? '' : rvcRaw.model).trim(),
      index: String(rvcRaw.index == null ? '' : rvcRaw.index).trim(),
      baseVoice: String(rvcRaw.baseVoice == null ? '' : rvcRaw.baseVoice).trim(),
      // 服务没起来时桥接自己拉起（启动脚本由 rvc-portable 提供）；autoStart=false 只探测不拉起。
      launcher: String(rvcRaw.launcher == null ? '' : rvcRaw.launcher).trim(),
      autoStart: rvcRaw.autoStart !== false,
      // 冷启动要 import torch + 读模型（实测热缓存 19.5s，首次更久）；没在跑时桥接最多等这么久。
      startTimeoutMs: num(rvcRaw.startTimeoutMs, 120000, 5000, 600000),
      // 变声参数（可选，透传给插件 rvcConfig）：f0UpKey 每 +1 = 升高 1 个半音，
      // 想更「可爱」先动它；indexRate 越接近 1 越贴音色包，protect 抬到 0.5 保辅音。
      params: {
        f0UpKey: num(rvcRaw.f0UpKey, 0, -24, 24),
        indexRate: num(rvcRaw.indexRate, 0.75, 0, 1),
        protect: num(rvcRaw.protect, 0.33, 0, 0.5),
        rmsMixRate: num(rvcRaw.rmsMixRate, 0.25, 0, 1),
        f0Method: String(rvcRaw.f0Method || 'rmvpe').trim() || 'rmvpe'
      }
    },
    tts: {
      baseUrl: String(ttsRaw.baseUrl == null ? '' : ttsRaw.baseUrl).trim(),
      voice: String(ttsRaw.voice || VOICE_DEFAULTS.tts.voice).trim() || VOICE_DEFAULTS.tts.voice,
      maxChars: num(ttsRaw.maxChars, VOICE_DEFAULTS.tts.maxChars, 1, 300),
      timeoutMs: num(ttsRaw.timeoutMs, VOICE_DEFAULTS.tts.timeoutMs, 3000, 180000)
    },
    maxSeconds: num(raw.maxSeconds, VOICE_DEFAULTS.maxSeconds, 1, 300),
    maxBytes: num(raw.maxBytes, VOICE_DEFAULTS.maxBytes, 64 * 1024, 8 * 1024 * 1024),
    maxPerMinute: num(raw.maxPerMinute, VOICE_DEFAULTS.maxPerMinute, 0, 1000),
    maxPerHour: num(raw.maxPerHour, VOICE_DEFAULTS.maxPerHour, 0, 1000),
    maxPerDay: num(raw.maxPerDay, VOICE_DEFAULTS.maxPerDay, 0, 1000),
    autoReadback: raw.autoReadback !== false,
    trigger: {
      who: ['owner', 'members', 'anyone'].includes(who) ? who : 'owner',
      members: Array.isArray(triggerRaw.members)
        ? triggerRaw.members.map((x) => String(x).trim()).filter((x) => /^\d+$/.test(x))
        : []
    }
  };
}

export function voiceTargetAllowed(key, settings) {
  const cfg = loadConfig();
  const m = /^(group|private):(\d+)$/.exec(String(key || ''));
  if (!m) return { ok: false, code: 'VOICE_BAD_TARGET', error: '会话 key 格式应为 group:群号 或 private:QQ号', hint: '检查 key 后重发' };
  const id = m[2];
  if (settings.trigger.who === 'anyone') return { ok: true };
  if (settings.trigger.who === 'owner') {
    if (m[1] === 'private' && String(cfg.ownerQQ || '') === id) return { ok: true };
    return {
      ok: false,
      code: 'VOICE_TRIGGER_DENIED',
      error: '配置只允许给主人发语音（voice.trigger.who=owner）',
      hint: '这条改用文字回复；要放开就给 config.json 的 voice.trigger.who 改成 anyone/members'
    };
  }
  if (settings.trigger.members.includes(id)) return { ok: true };
  return {
    ok: false,
    code: 'VOICE_TRIGGER_DENIED',
    error: '这个会话不在 voice.trigger.members 名单里',
    hint: '这条改用文字回复；要给她发语音就先把对方 QQ 加进名单'
  };
}

export function voiceBudgetBlock(st, settings) {
  const now = Date.now();
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const floor = midnight.getTime() - 24 * 3600 * 1000;
  const times = (Array.isArray(st.voiceTimes) ? st.voiceTimes : [])
    .filter((t) => Number.isFinite(t) && t > floor);
  st.voiceTimes = times.slice(-200);
  const count = (since) => st.voiceTimes.filter((t) => t >= since).length;
  const checks = [
    ['分钟', count(now - 60_000) - 0, settings.maxPerMinute],
    ['小时', count(now - 3_600_000), settings.maxPerHour],
    ['今天', count(midnight.getTime()), settings.maxPerDay]
  ];
  for (const item of checks) {
    const label = item[0];
    const used = item[1];
    const limit = item[2];
    if (limit > 0 && used >= limit) {
      return {
        ok: false,
        code: 'VOICE_BUDGET',
        error: '语音额度用完：' + label + '最多 ' + limit + ' 条',
        hint: '这条改用文字回复；额度按窗口自动恢复，不要重试'
      };
    }
  }
  return null;
}

export function voiceSplitText(text, limit) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  const out = [];
  const punct = '。！？；…，,.!?;';
  let rest = clean;
  while (rest.length > limit) {
    let cut = -1;
    for (let i = limit; i >= Math.ceil(limit / 2); i--) {
      if (punct.includes(rest.charAt(i - 1))) { cut = i; break; }
    }
    if (cut < 0) cut = limit;
    const piece = rest.slice(0, cut).trim();
    if (piece) out.push(piece);
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

export function runVoiceBinary(bin, args, timeoutMs) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    } catch (error) {
      resolve({ ok: false, error: error && error.message ? error.message : String(error) });
      return;
    }
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* 可忽略但留证：定时器失败保持原行为 */ console.error('[swallow] 定时器失败，已按原行为继续:', '') }
      finish({ ok: false, error: '命令超时（' + timeoutMs + 'ms）' });
    }, timeoutMs);
    if (child.stdout) child.stdout.on('data', (b) => { if (stdout.length < 4000) stdout += b.toString(); });
    if (child.stderr) child.stderr.on('data', (b) => { if (stderr.length < 4000) stderr += b.toString(); });
    child.on('error', (error) => finish({ ok: false, error: error && error.message ? error.message : String(error) }));
    child.on('close', (code) => finish({ ok: code === 0, code, stdout, stderr }));
  });
}

export function resolveVoiceFfmpegBin() {
  const cfg = loadConfig();
  const candidates = [process.env.DSH_FFMPEG_PATH];
  const raw = cfg.socialV2 && cfg.socialV2.voice ? cfg.socialV2.voice.ffmpegPath : '';
  candidates.push(raw, 'ffmpeg');
  for (const candidate of candidates) {
    const s = String(candidate == null ? '' : candidate).trim();
    if (!s) continue;
    if (s === 'ffmpeg' || fs.existsSync(s)) return s;
  }
  const fallback = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Python', 'Python311', 'Scripts', 'ffmpeg.exe');
  return fs.existsSync(fallback) ? fallback : 'ffmpeg';
}

export function resolveVoiceFfprobeBin() {
  for (const candidate of [process.env.DSH_FFMPEG_PATH, resolveVoiceFfmpegBin()]) {
    const m = /^(.*)ffmpeg(\.exe)?$/i.exec(String(candidate || ''));
    if (!m) continue;
    const probe = m[1] + 'ffprobe' + (m[2] || '');
    if (fs.existsSync(probe)) return probe;
  }
  return 'ffprobe';
}

export async function probeVoiceDurationMs(file) {
  const result = await runVoiceBinary(resolveVoiceFfprobeBin(), [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file
  ], 15000);
  const seconds = Number(String(result.stdout || '').trim());
  return Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : null;
}

export function cleanupVoiceOutDir() {
  try {
    if (!fs.existsSync(VOICE_OUT_DIR)) return;
    const names = fs.readdirSync(VOICE_OUT_DIR).filter((n) => /^(tts|part|list)-/.test(n));
    if (names.length <= VOICE_OUT_KEEP) return;
    const items = names.map((n) => {
      try { return { n, m: fs.statSync(path.join(VOICE_OUT_DIR, n)).mtimeMs }; } catch { return { n, m: 0 }; }
    }).sort((a, b) => b.m - a.m);
    for (const item of items.slice(VOICE_OUT_KEEP)) {
      try { fs.unlinkSync(path.join(VOICE_OUT_DIR, item.n)); } catch { /* 可忽略但留证：读取失败保持原行为 */ console.error('[swallow] 读取失败，已按原行为继续:', '') }
    }
  } catch { /* 可忽略：清理/关闭失败不影响主流程 */ }
}

// RVC 服务（rvc-server.py，本机 4892）没起来时：先探 /health，再按配置的启动脚本
// 拉一个独立进程（detached，不随桥接退出），最多等 30 秒模型加载完。
export async function probeRvcHealth(baseUrl, timeoutMs = 1500) {
  try {
    const res = await fetch(String(baseUrl).replace(/\/+$/, '') + '/health', { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return false;
    const body = await res.json().catch(() => null);
    return !!(body && body.ok);
  } catch {
    return false;
  }
}

// 2026-12-09 实测：RVC 冷启动要 import torch + 读模型，热缓存 19.5s、首次更久。原来固定等
// 30s，于是「服务其实已经在起」也会被判 VOICE_RVC_DOWN（00:50 那次就是这样：桥接 00:50:48
// 放弃，4892 随后才 listen）。现在：等待时长可配（默认 120s）、并发语音共用同一次启动、
// 每 15s 落一条进度日志，失败时日志能看出「等过多久」。
export let rvcStarting = null;
export async function ensureRvcServer(settings) {
  const rvc = (settings && settings.rvc) || {};
  if (!rvc.baseUrl) return false;
  if (await probeRvcHealth(rvc.baseUrl)) return true;
  if (!rvc.autoStart || !rvc.launcher || !fs.existsSync(rvc.launcher)) return false;
  if (rvcStarting) return rvcStarting;
  const waitMs = Number(rvc.startTimeoutMs) > 0 ? Number(rvc.startTimeoutMs) : 120000;
  rvcStarting = (async () => {
    try {
      try {
        const child = spawn('cmd.exe', ['/c', rvc.launcher], { detached: true, stdio: 'ignore', windowsHide: true });
        child.unref();
        log('[voice] RVC 服务没在跑，已拉起启动脚本 ' + path.basename(String(rvc.launcher)));
      } catch (error) {
        log('[voice] RVC 启动脚本执行失败：' + (error && error.message ? error.message : error));
        return false;
      }
      const startedAt = Date.now();
      let lastLogAt = 0;
      while (Date.now() - startedAt < waitMs) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        if (await probeRvcHealth(rvc.baseUrl)) {
          log('[voice] RVC 服务就绪（等了 ' + ((Date.now() - startedAt) / 1000).toFixed(1) + 's）');
          return true;
        }
        const waited = Date.now() - startedAt;
        if (waited - lastLogAt >= 15000) {
          lastLogAt = waited;
          log('[voice] 等 RVC 加载模型… 已 ' + Math.round(waited / 1000) + 's / 最多 ' + Math.round(waitMs / 1000) + 's');
        }
      }
      log('[voice] RVC 服务 ' + Math.round(waitMs / 1000) + 's 内没就绪，放弃等待');
      return false;
    } finally {
      rvcStarting = null;
    }
  })();
  return rvcStarting;
}

// 合成请求体：默认走插件自带 Edge TTS；engine=rvc 时显式指定 provider + 音色包，
// 由插件把音频转发给本机 RVC 服务（rvc-server.py，默认 127.0.0.1:4892）。
export function buildVoiceRequestBody(text, settings) {
  const payload = { text, voice: (settings.rvc && settings.rvc.baseVoice) || settings.tts.voice };
  if (settings.engine === 'rvc' && settings.rvc && settings.rvc.baseUrl && settings.rvc.model) {
    payload.provider = 'rvc';
    payload.custom = {
      baseUrl: settings.rvc.baseUrl,
      model: settings.rvc.model,
      index: settings.rvc.index || '',
      baseVoice: payload.voice
    };
    // 变声参数显式透传（插件端 rvcConfig 会 Number() 收敛；缺省用插件默认值）。
    if (settings.rvc.params) Object.assign(payload.custom, settings.rvc.params);
  }
  return payload;
}

export async function synthesizeVoiceAttempt(text, settings) {
  const cfg = loadConfig();
  let base = String(settings.tts.baseUrl || (cfg.dsh && cfg.dsh.baseUrl) || '').replace(/\/+$/, '');
  // DSH 每次启动会换回环端口；桥接的端口探测可能还没跑到，语音这边先自己兜一次，
  // 免得「DSH 明明开着」却因为配置里是上一个端口而合成失败（2026-12-07 重启后实测）。
  if (base && isLoopbackBaseUrl(base) && !(await probeDshBaseUrl(base).catch(() => false))) {
    try {
      const found = await discoverDshBaseUrl();
      if (found) base = String(found).replace(/\/+$/, '');
    } catch { /* 可忽略：原逻辑有意兜底 */ }
  }
  if (!base) {
    throw Object.assign(new Error('没有可用的合成服务地址'), {
      code: 'VOICE_TTS_UNAVAILABLE',
      hint: '在 config.json 填 voice.tts.baseUrl，或确认 DSH 正在运行'
    });
  }
  if (settings.engine === 'rvc') {
    const up = await ensureRvcServer(settings);
    if (!up) {
      throw Object.assign(new Error('RVC 变声服务没起来（' + (settings.rvc.baseUrl || '未配置地址') + '）'), {
        code: 'VOICE_RVC_DOWN',
        hint: '冷启动要加载模型，最多等 ' + Math.round((settings.rvc.startTimeoutMs || 120000) / 1000) + ' 秒；这条先换成文字，过半分钟再要一次语音。持续失败就双击 rvc-portable/start-rvc-server.bat 看窗口里的报错'
      });
    }
  }
  let res;
  try {
    res = await fetch(base + '/dsh-tts-api/speak', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(buildVoiceRequestBody(text, settings)),
      signal: AbortSignal.timeout(settings.tts.timeoutMs)
    });
  } catch (error) {
    throw Object.assign(new Error('合成服务连不上：' + (error && error.message ? error.message : error)), {
      code: 'VOICE_TTS_UNAVAILABLE',
      hint: settings.engine === 'rvc'
        ? '确认 RVC 服务在跑（rvc-portable 的启动脚本），且 config.json 里 voice.rvc.baseUrl 与它一致'
        : '确认 dsh-plugin-tts 已装好并重启过 DSH'
    });
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.error || !body.url) {
    const detail = String(body.error || ('HTTP ' + res.status));
    // Edge 底音偶发 websocket 1006（2026-12-07 实测：同一条第一次失败、隔 1.8 秒重试成功）。
    // 这种失败与 RVC 无关，别让 hint 把人引到变声服务上去。
    const baseFlaky = /TTS worker|msedgeservices|websocket/i.test(detail);
    throw Object.assign(new Error('合成失败：' + detail), {
      code: 'VOICE_TTS_UNAVAILABLE',
      hint: baseFlaky
        ? '底音（Edge TTS）网络抖动，隔十几秒重试一次通常就好；别连着重试，也别去查 RVC 服务'
        : (settings.engine === 'rvc'
          ? '这条改用文字回复；若持续失败，看 RVC 服务是否还活着（/health 应返回 ok:true）'
          : '这条改用文字回复；若持续失败，检查 DSH 设置里的 TTS 是否可用')
    });
  }
  const fetchUrl = /^https?:/i.test(body.url) ? body.url : base + body.url;
  // 插件把音频放在 DSH 自己那个回环端口上；safeFetchBuffer 是 SSRF 闸，会拦回环地址，
  // 所以同一来源（base 下）的音频直接取，只有跨来源才交给 safeFetchBuffer 把关。
  let fetched = null;
  if (fetchUrl.startsWith(base + '/')) {
    try {
      const audioRes = await fetch(fetchUrl, { signal: AbortSignal.timeout(settings.tts.timeoutMs) });
      if (!audioRes.ok) throw new Error('HTTP ' + audioRes.status);
      const buf = Buffer.from(await audioRes.arrayBuffer());
      fetched = { buffer: buf };
    } catch (error) {
      throw Object.assign(new Error('取回合成音频失败：' + (error && error.message ? error.message : error)), {
        code: 'VOICE_TTS_UNAVAILABLE',
        hint: '这条改用文字回复；确认 DSH 仍在运行'
      });
    }
  } else {
    fetched = await safeFetchBuffer(fetchUrl, settings.maxBytes, {
      allowNonImage: true,
      timeoutMs: settings.tts.timeoutMs
    });
  }
  if (!fetched || !fetched.buffer || !fetched.buffer.length) {
    throw Object.assign(new Error('合成服务返回了空音频'), {
      code: 'VOICE_TTS_UNAVAILABLE',
      hint: '这条改用文字回复；不要重试同一条'
    });
  }
  return fetched.buffer;
}

// Edge 底音（api.msedgeservices.com）的 websocket 偶发 1006：实测同一条隔 1.8 秒重试就过
// （2026-12-07 10:41 与 12:21 各一次）。语音是"发出去就完"的动作，不该让一次抖动把整条
// 消息降级成文字，所以在桥接侧自动重试 3 次（1.2s / 2.4s 退避）；RVC 服务没起来不重试。
export const VOICE_RETRY_RE = /TTS worker|msedgeservices|websocket|fetch failed|ECONNRESET|ETIMEDOUT|socket hang up/i;
export async function synthesizeVoiceOnce(text, settings) {
  const attempts = 3;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await synthesizeVoiceAttempt(text, settings);
    } catch (error) {
      const msg = String(error?.message || '');
      const retryable = error?.code === 'VOICE_TTS_UNAVAILABLE' && VOICE_RETRY_RE.test(msg);
      if (!retryable || i === attempts) throw error;
      // 第一次隔 1.5 秒（多半是插件 worker 重启），第二次隔 5 秒（Edge 侧的短时抖动）。
      const waitMs = i === 1 ? 1500 : 5000;
      log(`[voice] 合成第 ${i} 次失败（${msg.slice(0, 100)}），${waitMs}ms 后重试`);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
  throw Object.assign(new Error('合成失败：重试未成功'), { code: 'VOICE_TTS_UNAVAILABLE', hint: '这条改用文字回复；隔十几秒再让我发一次' });
}

export async function synthesizeVoiceMp3(text, settings) {
  const parts = voiceSplitText(text, 45);
  fs.mkdirSync(VOICE_OUT_DIR, { recursive: true, mode: 0o700 });
  const stamp = Date.now().toString(36) + '-' + crypto.randomBytes(3).toString('hex');
  const finalFile = path.join(VOICE_OUT_DIR, 'tts-' + stamp + '.mp3');
  if (parts.length <= 1) {
    const buffer = await synthesizeVoiceOnce(parts[0] || text, settings);
    fs.writeFileSync(finalFile, buffer, { mode: 0o600 });
    cleanupVoiceOutDir();
    return { file: finalFile, bytes: buffer.length, parts: 1 };
  }
  const tempFiles = [];
  try {
    for (let i = 0; i < parts.length; i++) {
      const buffer = await synthesizeVoiceOnce(parts[i], settings);
      const partFile = path.join(VOICE_OUT_DIR, 'part-' + stamp + '-' + i + '.mp3');
      fs.writeFileSync(partFile, buffer, { mode: 0o600 });
      tempFiles.push(partFile);
    }
    const listFile = path.join(VOICE_OUT_DIR, 'list-' + stamp + '.txt');
    fs.writeFileSync(listFile, tempFiles.map((f) => "file '" + f.replace(/'/g, "'\\''") + "'").join('\n'), 'utf8');
    const merged = await runVoiceBinary(resolveVoiceFfmpegBin(), [
      '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', listFile,
      '-c:a', 'libmp3lame', '-ar', '24000', '-ac', '1', finalFile
    ], 60000);
    if (!merged.ok) {
      throw Object.assign(new Error('分段音频合并失败：' + (merged.error || (merged.stderr || '').trim().split('\n').pop() || 'ffmpeg 退出 ' + merged.code)), {
        code: 'VOICE_TTS_UNAVAILABLE',
        hint: '这条改用文字回复；把问题记下来，别重试'
      });
    }
    const size = fs.statSync(finalFile).size;
    cleanupVoiceOutDir();
    return { file: finalFile, bytes: size, parts: parts.length };
  } finally {
    for (const f of tempFiles) { try { fs.unlinkSync(f); } catch {} }
    try { fs.unlinkSync(path.join(VOICE_OUT_DIR, 'list-' + stamp + '.txt')); } catch {}
  }
}

// ── 合体插件：公开群消息单向日志（QQ → B站 记忆的唯一来源）────────────────────
// 只记录「已经通过白名单/模式闸门、且不是私信」的群消息。合体插件的隐私闸门再从这里
// 做二次过滤（密钥/手机号/地址/私信话题/QQ号一律剔除）。桥接本身不做语义判断，只守住
// “绝不写私信”这条结构性边界。
export const appendPublicFeedLog = createCappedLogger(PUBLIC_FEED, 5000);
export function appendPublicFeed(entry) {
  try {
    const text = redactSensitiveText(String(entry?.text ?? '').replace(/[\r\n]+/g, ' ').trim()).slice(0, 1200);
    if (!text) return;
    appendPublicFeedLog(`${JSON.stringify({
      at: new Date().toISOString(),
      groupId: String(entry.groupId ?? ''),
      senderId: String(entry.senderId ?? ''),
      senderName: String(entry.senderName ?? '').slice(0, 60),
      isOwner: entry.isOwner === true,
      text,
    })}\n`);
  } catch {}
}

// 身份对齐提示块：文件由合体插件写，桥接只读。缓存按 mtime 失效，每轮不重复读盘。
export let alignmentBriefCache = { mtime: -1, text: '' };
export function alignmentBriefBlock() {
  try {
    const stat = fs.statSync(ALIGNMENT_BRIEF);
    if (stat.mtimeMs === alignmentBriefCache.mtime) return alignmentBriefCache.text;
    const text = fs.readFileSync(ALIGNMENT_BRIEF, 'utf8').trim();
    const capped = text.length > 8000 ? `${text.slice(0, 8000)}\n（后略：对齐表过长）` : text;
    alignmentBriefCache = { mtime: stat.mtimeMs, text: capped };
    return capped;
  } catch {
    return '';
  }
}

// 读取角色/模式状态：{"role": "傲娇助手", "mode": "active"|"silent"}
// 角色人格系统激活时，角色名以当前角色为准；mode 仍由这里保存（与角色无关）。
export function readRoleState() {
  const base = readJsonSafe(ROLE_STATE_FILE, { role: null, mode: 'active' });
  const cur = readCurrentCharacter();
  if (cur) return { ...base, role: cur.name, characterId: cur.id, epoch: cur.epoch };
  return base;
}
export function writeRoleState(role, mode) {
  atomicWriteJson(ROLE_STATE_FILE, { role: role ?? null, mode: mode ?? 'active' });
}
export function sanitizeRoleName(name) {
  return String(name ?? '').replace(/[^\w\u4e00-\u9fff-]/g, '');
}

// 管理员 QQ（ownerQQ）规范化：空值=未设置；必须是正整数 QQ 号。
export function normalizeOwnerQQ(value) {
  if (value === undefined || value === null) return null;
  const s = String(value).trim();
  if (!s) return null;
  if (!/^\d+$/.test(s)) throw new Error('ownerQQ 必须是 QQ 号（正整数）');
  const n = Number(s);
  if (!Number.isSafeInteger(n) || n <= 0) throw new Error('ownerQQ 必须是 QQ 号（正整数）');
  return n;
}

// 白名单/黑名单值规范化：只接受字符串或数字数组，非数组按空列表处理（fail-closed 语义由调用方决定）。
export function normalizeIdList(value) {
  if (!Array.isArray(value)) return [];
  return value.map((v) => String(v).trim()).filter((v) => /^\d+$/.test(v));
}

// ── 配置 ────────────────────────────────────────────────────────────────────
// 2026-12-08 群聊认错自己：把 socialV2.identity 收敛成安全形状。
// 名字来自群名片（攻击者可控），这里只留单行、限长；peerBots 只从本地 config 读。
// 定义在模块级，loadConfig（早于 login）与 main 里的 identityConfigLive 都用它。
export function normalizeIdentityConfig(raw, selfId = '') {
  const out = { atOtherGuard: true, peerBots: [] };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  out.atOtherGuard = raw.atOtherGuard !== false;
  const list = Array.isArray(raw.peerBots) ? raw.peerBots : [];
  const seen = new Set();
  for (const one of list) {
    if (!one || typeof one !== 'object') continue;
    const qq = String(one.qq ?? one.userId ?? '').replace(/[^0-9]/g, '').slice(0, 20);
    if (!qq || seen.has(qq) || qq === String(selfId || '')) continue;
    seen.add(qq);
    const name = String(one.name ?? '').replace(/[\r\n\t]/g, ' ').trim().slice(0, 40) || ('QQ' + qq);
    const note = String(one.note ?? '').replace(/[\r\n\t]/g, ' ').trim().slice(0, 60);
    out.peerBots.push({ qq, name, note });
    if (out.peerBots.length >= 20) break;
  }
  return out;
}

export function loadConfig() {
  const p = path.join(ROOT, 'config.json');
  const file = readJsonSafe(p, null, true);
  if (!file || typeof file !== 'object' || Array.isArray(file)) throw new Error(`配置格式错误：${p}`);
  const cfg = {
    dsh: {
      baseUrl: 'http://127.0.0.1:3080',
      provider: 'deepseek-official',
      // 多模态模型：DeepSeek-V41-Flash（DSH 模型目录里 inputModalities 含 image）。
      // 旧默认 deepseek-v4-flash-vision-exp 已被取代；config.json 未配置时用此兜底。
      model: 'deepseek-flash',
      reasoningEffort: 'max',
      // 跟随 DSH 的默认模型（session.modelCatalog.default，也就是 agentDefaultModel 的当前值）。
      // 开着的话 QQ 聊天 / QQ 黑话学习都用这份默认；关掉则用下面的 provider/model 写死。
      followDefaultModel: true,
      // 兼容新版 DSH 的 API 鉴权：如果 DSH 升级后要求非浏览器客户端带 token，
      // 在这里配置 token；默认走 Authorization: Bearer <token>。
      authToken: '',
      authHeader: 'authorization',
      authPrefix: 'Bearer',
      // 是否允许把 DSH launch token 发往非回环地址（默认 false：那是进程启动凭据）
      allowRemote: false,
      ...(file.dsh ?? {})
    },
    snowluma: { wsUrl: 'ws://127.0.0.1:3001', accessToken: '', ...(file.snowluma ?? {}) },
    // 空 => 每个会话在 state/agents/<key> 下建独立工作目录
    sessionCwd: file.sessionCwd ?? '',
    agentPreset: file.agentPreset ?? 'qq-chat',
    workspaceTitle: file.workspaceTitle ?? 'QQ 聊天',
    ownerQQ: normalizeOwnerQQ(file.ownerQQ),
    // 管理员身份（QQ ⇄ B站 同一个人）的投影：由合体插件在保存时写入；
    // 旧配置没有这一段时 adminFromQqConfig 会回退到 ownerQQ。
    admin: file.admin && typeof file.admin === 'object' && !Array.isArray(file.admin) ? file.admin : null,
    allow: {
      private: normalizeIdList(file.allow?.private ?? file.allow?.privates ?? []),
      groups: normalizeIdList(file.allow?.groups ?? file.allow?.group ?? [])
    },
    deny: {
      // 人的黑名单（2026-10-23）：无论私聊还是哪个群，这个 QQ 号发来的消息一律不响应。
      // 与 private / groups 的区别：那两条按「会话」拦（会话本身进不来），这条按「人」拦
      // （会话仍在白名单里，只是这个人不触发、不进上下文）。见 senderBlocked()。
      users: [...new Set(normalizeIdList(file.deny?.users ?? file.deny?.people ?? file.deny?.persons ?? []))],
      private: normalizeIdList(file.deny?.private ?? file.deny?.privates ?? []),
      groups: normalizeIdList(file.deny?.groups ?? file.deny?.group ?? [])
    },
    // 私聊/群聊均未配置白名单时是否放行所有（true 时启动会打警告）
    allowAllWhenEmpty: file.allowAllWhenEmpty === true,
    ackMessage: file.ackMessage ?? '🤔 收到，正在思考…',
    sendDelayMs: file.sendDelayMs ?? 300,
    questionTimeoutMs: file.questionTimeoutMs ?? 5 * 60 * 1000,
    consolePort: file.consolePort ?? 3100,
    consoleToken: file.consoleToken ?? '',
    // 价目表覆盖项（可选）。留空即用 src/model-prices.js 的官方默认价。
    pricing: file.pricing ?? null,
    security: {
      interceptNotify: true,
      ...(file.security ?? {})
    },
    // QQ 群「鱼群保护」：多个同类 bot 同群时避免集体刷屏（设置页可关）。
    fishGuard: normalizeQqFishGuard(file.fishGuard),
    slang: {
      enabled: true,
      extractMinMessages: 10,
      extractCooldownMs: 5 * 60 * 1000,
      inferenceThresholds: [2, 4, 8],
      injectMax: 8,
      learnerPreset: 'qq-chat',
      workspaceTitle: 'QQ 黑话学习',
      autoResearch: true,
      ...(file.slang ?? {})
    },
    social: {
      enabled: true,
      // 启动阶段（观望）
      triggerProbability: 0.1,        // 普通消息触发进入活跃的概率
      contextWindow: 20,              // 触发/活跃回复时附带的上下文条数
      // 活跃阶段（对话进行中）
      activeCheckMinMs: 10 * 1000,    // 活跃期检测间隔范围（当前控制台保存值）
      activeCheckMaxMs: 30 * 1000,
      activeReplyDelayMinMs: 2 * 1000, // 活跃期回复延迟范围（当前控制台保存值）
      activeReplyDelayMaxMs: 8 * 1000,
      // 活跃超时主动退出（防止活跃群中一直保持活跃）
      activeDurationEnabled: true,     // 总开关：是否启用“活跃超过时长后主动收尾退场”
      activeDurationMinMs: 15 * 60 * 1000, // 活跃状态最长持续时间下限（进入活跃那一刻起算，分钟）
      activeDurationMaxMs: 30 * 60 * 1000, // 活跃状态最长持续时间上限（分钟）
      // 冷场处理
      idleWindowMs: 6 * 60 * 1000,    // 活跃期多久没人说话算冷场
      idleRetryProbability: 0.25,     // 冷场时 AI 继续说一句（试探群友意愿）的概率
      idleRetryWaitMs: 2 * 60 * 1000, // 试探后等待回应的窗口，仍无人说话则 100% 回观望
      // 二期：观望阶段主动开话题（第三种触发）
      proactiveEnabled: true,         // 总开关
      proactiveIdleThresholdMs: 30 * 60 * 1000, // 群安静多久才进入可判定状态
      proactiveCheckMinMs: 45 * 60 * 1000,      // 判定间隔范围
      proactiveCheckMaxMs: 90 * 60 * 1000,
      proactiveProbability: 0.2,      // 每次判定的成功概率（小概率开口）
      // 选择性沉默/退让
      skipProbability: 0.15,          // 普通闲聊沉默概率（当前控制台保存值）
      surrenderProbability: 0,        // 已弃用：桥接不再直接生成退让短句（避免割裂），保留字段兼容旧配置
      // 摘要与展示
      maxReplyChars: 500,             // 单条 QQ 消息安全长度上限（防 AI 出 bug；分句交给 AI 用空格控制）
      mustReplyKeywords: ['deepseek', '小鲸鱼', '大肥鱼', '鲸鱼', 'd指导', '在吗'],
      // 真人式多消息分条发送：按空格分句，AI 用空格表示“这里要分成下一条”
      burstEnabled: true,             // 总开关：是否允许按空格拆成多条 QQ 消息
      burstIntervalMinMs: 1000,       // 条间随机间隔下限（毫秒）
      burstIntervalMaxMs: 3000,       // 条间随机间隔上限（毫秒）
      longGapProbability: 0.1,        // 长间隔概率（当前控制台保存值）
      longGapMinMs: 2500,             // 长间隔下限（当前控制台保存值）
      longGapMaxMs: 5000,             // 长间隔上限（当前控制台保存值）
      ...(file.social ?? {})
    },
    socialV2: {
      enabled: true,
      // 群里非主人发的 #sl 这类短指令不唤醒 AI；@/引用/主人不受影响（2026-11-03 用户要求）。
      ignoreSpamCommands: true,
      autoReplyCheckMs: 30000,
      agentPreset: 'qq-chat-v2',
      provideRecommendations: true,
      tools: {
        getPrompt: true,

        getSnapshot: true,
        getUnread: true,
        getRecent: true,
        socialState: true,
        sendGroup: true,
        sendPrivate: true,
        reply: true,
        sendBurst: true,
        sendMessage: true,
        waitMessages: true,
        feedback: true,
        getMyRecent: true,
        getMessageDetail: true,
        getActiveMembers: true,
        setWakeConfig: true,
        markRead: true,
        memory: true,
        getImages: true,
        getForwardMsg: true,
        sendPoke: true,
        listStickers: true,
        getStickerImage: true,
        sendSticker: true,
        setStickerRemark: false,
        stickerNote: true,
        collectSticker: true,
        getSelfImage: true,
        sendImage: true,
        // QQ 语音（2026-12-07 主人拍板 A 案）：默认关，配置里显式打开才注册工具。
        sendVoice: false,
        closeConversation: true
      },
      // QQ 语音发送（2026-12-07 主人拍板 A 案）。合成由 dsh-plugin-tts 提供，
      // 桥接只做额度/触发/落盘/发送。who=owner 只许主人私聊；members 是白名单 QQ；
      // anyone = 她在任何有会话令牌的会话里自己决定（主人 2026-12-07 选的就是这个）。
      voice: {
        enabled: false,
        provider: 'dsh-plugin-tts',
        tts: {
          baseUrl: '',                  // 空 = 用 cfg.dsh.baseUrl（DSH 端口漂移由已有探测处理）
          voice: 'zh-CN-XiaoxuanNeural',
          maxChars: 120,
          timeoutMs: 45000
        },
        maxSeconds: 60,                 // QQ 语音常识上限；超过就让她改短
        maxBytes: 2 * 1024 * 1024,
        maxPerMinute: 2,
        maxPerHour: 6,
        maxPerDay: 20,
        autoReadback: true,             // 语音旁边补一条文字，方便翻记录
        trigger: { who: 'owner', members: [] }
      },
      wake: {
        defaultMode: 'diving',
        preSleepWaitEnabled: true,      // 沉睡前强制观察窗口开关：防止 AI 聊两句就潜水
        preSleepWaitMs: 300000,          // 默认沉睡前至少等待/观察 5 分钟（后台可调）
        recommendedDefaultInfinite: true, // 默认下一次唤醒是否无限期（true=永久潜水等条件；false=有限时长）
        sleepMinMs: 60000,
        sleepMaxMs: 0,
        recommendedSleepMinMs: 300000,
        recommendedSleepMaxMs: 7200000,
        recommendedProbability: 0.05,
        recommendedKeywords: ['小鲸鱼', 'DeepSeek', 'deepseek', 'DS', 'D老师', 'd老师', 'D指导', 'd指导', 'D师傅', 'd师傅', '深度求索', '大肥鱼', '鲸鱼', 'DeepSeek V3', 'DeepSeek R1', 'R1'],
        recommendedAtMention: true,
        recommendedNameMention: true,
        recommendedQuestion: true,
        recommendedPoke: true,
        recommendedHint: '如果你要潜水，推荐先调用 qq_wait_for_messages(timeoutMs=300000) 完成一次沉睡前观察：5 分钟内没人说话就可以设置下一次唤醒并沉睡；若期间有人发新消息，先查看 newMessages，判断不需要你参与可直接沉睡，若参与了则下次想睡需再等观察窗口。潜水时长推荐 5~120 分钟，普通消息概率 0.05；@/名字/关键词/提问唤醒建议保持开启。需要等特定某人/某几人时，可额外设置 triggers.speakerIds。',
        batchWindowMs: 6000,             // 群聊合并窗口（2026-11-04 用户定 6 秒；原 8 秒）
        batchWindowPrivateMs: 2000,      // 私聊合并窗口（2026-11-25 用户定 2 秒；滑动窗口的基准值）
        batchWindowDirectMs: 3000,       // @/叫名字/拍一拍：被点名就立刻应
        // 私聊滑动窗口 + 「对方正在输入」（2026-11-25）：逻辑在 src/typing-watch.js。
        // enabled=false 就退回固定窗口；logEnabled=false 就不再记账（控制台那张卡会空）。
        typing: {
          enabled: true,
          logEnabled: true,
          logKeepDays: 7,
          extendMs: 2000,                // 对方还在打字时，每次再等 2 秒
          maxWindowMs: 15000,            // 普通连发的绝对上限（从第一条算起）
          maxTypingMs: 60000             // 对方一直在打字时的绝对上限
        },
        // ── 本地判断（免费漏斗，2026-11-04）────────────────────────────────
        // 默认关闭；打开后先 dry-run 统计，看见效果再切真拦。硬触发（@/名字/拍一拍/私聊）永不拦。
        localFilterEnabled: false,
        localFilterDryRun: true,
        localFilterJunk: true,
        localFilterRecentReplyMs: 0,     // 0 = 不看"刚刚才回过"
        localFilterRateWindowMs: 0,      // 0 = 不看"这个群醒太勤"
        localFilterRateMax: 0,
        maxWakePerMinute: 1,
        maxWakePerHour: 12,
        noActionLimit: 3,
        // 重启补唤醒最多叫醒几个会话。默认从 5 降到 3：backlog 冷启动最贵，
        // 先处理最积压的 3 个，其余留到下一轮/自然唤醒，不一次开五个冷会话。
        backlogMaxSessions: 3,
        maxWakeConfigReminders: 2
      },
      send: {
        burstEnabled: true,
        burstMaxMessages: 8,
        burstIntervalMinMs: 1000,
        burstIntervalMaxMs: 3000,
        longGapProbability: 0.2,
        longGapMinMs: 5000,
        longGapMaxMs: 10000,
        maxSendPerMinute: 8,
        maxSendPerHour: 60,
        // 每会话每天最多发送条数（自然日 0 点清零，跨天自动恢复）；0 = 不限
        maxSendPerDay: 0,
        maxMessageChars: 500,
        maxGapMs: 10000,
        gapBaseMs: 800,
        gapPerCharMs: 20,
        recommendedHint: '普通闲聊建议一次 1~3 条，条间 1~3 秒；讲故事/回忆可以 5~10 秒间隔；不要连续刷屏。'
      },
      // 2026-10-23 用户定：Token 防爆破。鱼群守则管“鱼多不多”，这里管“这次醒来的开销”。
      // 回合形态与成本策略（2026-11-04）
      engine: {
        mode: 'human',            // human = 常驻 agent；machine = 一次唤醒一次请求（AstrBot 式）
        machinePreset: 'qq-chat'  // 机器模式用的预设：文本自动转发、禁止调用发送工具
      },
      cost: {
        peakOffload: true         // 峰时（价格 ×2）把后台任务顺延到谷时
      },
      tokenGuard: {
        enabled: true,
        maxWakesPerDay: 20,          // 单会话每天最多真实唤醒次数（群）
        privateMaxWakesPerDay: 10,   // 私聊单独更紧
        minWakeGapMs: 120000,        // 同一会话两次苏醒至少隔 2 分钟
        directBypassGap: true,        // 被 @/叫到/引用时越过这个最小间隔（每日/花费上限仍生效）
        directBypassDay: true,        // @/叫名字/提问/拍一拍 也不受每日自动唤醒次数限制
        replyCheckFree: true,         // 回复后回访不占每日次数（仍受间隔/限频/花费约束）
        maxOutboundPerTurn: 8,       // 一次醒来最多发 8 条（burst/单发/表情/拍一拍都算）
        maxDailyCostCNY: 8,          // 近 24h 全局花费上限；0 = 不限
        perGroupEnabled: false,      // 每会话额度（按群/按私聊单独计当日花费）
        perGroupDailyCostCNY: 0,     // 每会话每日上限；0 = 不限
        // 全账号每天最多真实唤醒几次（2026-11-21 加）：防「极端一天」。到顶只停主动唤醒，
        // 被 @/叫到/私聊提问的 direct 唤醒不受影响；0 = 不限。
        globalMaxWakesPerDay: 25,
      },
      wait: {
        mode: 'model',            // model = 模型在回合里等；bridge = 桥接等（模型说完就散）
        defaultMs: 30000,
        minMs: 5000,
        maxMs: 600000,
        defaultQuietMs: 8000,
        minQuietAfterNewMs: 10000,  // 收到新消息后至少再等这么久（默认 10 秒），防止抢话
        maxBatchMessages: 20,        // 单次 wait 最多交付多少条；群聊积压时不整段倒给模型
        maxBatchChars: 4000          // 单次 wait 交付正文的软上限（超出折叠旧消息）
      },
      sticker: {
        enabled: true,             // 表情包体系总开关
        style: 'eager',            // eager=能用表情先发表情（主人 2026-12-10 要求）；normal=旧口径（3~5 轮一张、≥0.62 才发）
        syncTtlMs: 60000,          // QQ 收藏表情刷新缓存 TTL（毫秒）
        maxListCount: 100,         // qq_list_stickers 单次最大返回数
        includeInPrompt: true,     // 是否在 qq_get_prompt / 唤醒提示里附带表情摘要与策略
        promptMaxStickers: 8,      // 提示里最多列出的常用表情数
        matchEveryNWakes: 1,       // 每几次读取/唤醒才带表情推荐（1=每次；调大省 token）
        collect: {
          enabled: true,           // AI 收藏他人表情总开关
          maxPerMinute: 2,         // 每分钟最多收藏次数
          maxPerHour: 10,          // 每小时最多收藏次数
          maxRemarkChars: 20       // 收藏时备注最大长度
        }
      },
      // 图片能力：auto=查 DSH 模型目录；true/false=操作者强制。
      // 非多模态模型设为 false 后，媒体工具只回文字标签，不再把 image block 交给 ACP。
      vision: { imageInput: 'auto' },
      proactive: {
        enabled: true,
        checkIntervalMinMs: 30 * 60 * 1000,
        checkIntervalMaxMs: 90 * 60 * 1000,
        idleThresholdMs: 15 * 60 * 1000,
        probability: 0.3
      },
      feedback: {
        maxLength: 500,
        notifyOwnerOnError: false
      },
      context: {
        recentLimit: 100,
        unreadLimit: 30,
        contextWindow: 20,
        inlineWakeMessages: true,
        wakeMessageLimit: 12,
        wakeRecentLimit: 4,
        wakeMaxChars: 6000,
        // 唤醒快照从"最近"往回取：更早的未读折叠成一条计数（PITFALLS #76）。
        // false = 恢复旧行为（从最早未读开始塞，积压时会先回老消息）。
        wakeFoldOld: true,
        // ── 会话滚动（2026-11-04）────────────────────────────────────────────
        // 一条 DSH 会话聊太久，每一步都要把整段历史重发一遍：实测 19.5 小时能到 43.5 万
        // token/步。到阈值就退役会话 + 留一段交接，下一段从这里接着聊。
        rolloverEnabled: false,
        rolloverContextTokens: 500000,   // 当前这一轮上下文超过多少 token 就换（0 = 不按 token）
        rolloverTurns: 0,                // 或聊够多少轮就换（0 = 不按轮数）
        rolloverSummary: true,           // 换会话时给下一段留交接块
        rolloverKeepRecent: 24,          // 交接块里带最近几句
        rolloverSummaryMaxChars: 700,    // 交接块字数上限
        rolloverMinTurns: 2,             // 刚建的会话不滚（避免和空气交接）
      },
      // 上线补历史消息（2026-10-24 用户要求：默认勾选打开）：
      // 桥接启动 / QQ 账号重新上线时，用 OneBot 历史接口补看掉线期间错过的白名单会话。
      history: {
        enabled: true,
        limit: 30,          // 每个会话最多补几条（历史接口按最新 N 条返回）
        maxAgeMinutes: 720, // 只补最近 12 小时，避免把隔夜旧账翻出来
        wake: true,         // 真补到消息时主动唤醒一次，让 AI 知道掉线期间发生了什么
        includePrivate: true // 私聊也补（白名单内）
      },
      // 操作者在控制台为单个会话预写的「初始提示词」的字数上限（只在首次唤醒时注入一次）。
      // 它不是安全边界，只是防止误粘贴一篇长文把首次唤醒的 prompt 撑爆。
      initialPromptMaxChars: 2000,
      // 图片/表情（含动图）的数量与体积上限。QQ 的动图表情常见 1~4MB，
      // 旧的 4MB 单条总上限会误伤；这里默认 8MB，仍受 DSH 的 20MB/64MP 限制约束。
      media: {
        maxBytes: 8 * 1024 * 1024,
        maxPixels: 64_000_000,
        maxCount: 5
      },
      ...(file.socialV2 ?? {})
    }
  };

  // socialV2.tools 需要与默认值深度合并：旧 config.json 若缺少新增工具开关，
  // 不能因为外层 spread 覆盖而丢失默认开关。
  cfg.socialV2.tools = {
    getPrompt: true,

    getSnapshot: true,
    getUnread: true,
    getRecent: true,
    socialState: true,
    sendGroup: true,
    sendPrivate: true,
    reply: true,
    sendBurst: true,
    sendMessage: true,
    waitMessages: true,
    feedback: true,
    getMyRecent: true,
    getMessageDetail: true,
    getActiveMembers: true,
    setWakeConfig: true,
    markRead: true,
    memory: true,
    slangQuery: true,
    slangSubmit: true,
    getImages: true,
    getForwardMsg: true,
    sendPoke: true,
    listStickers: true,
    getStickerImage: true,
    sendSticker: true,
    setStickerRemark: false,
    stickerNote: true,
    collectSticker: true,
    getSelfImage: true,
    sendImage: true,
    closeConversation: true,
    ...(cfg.socialV2.tools ?? {})
  };

  // ── 对话收尾判断（2026-10-24）────────────────────────────────────────────
  // 用户要求：「一次对话总是有结束的，结束不是终止，而是一段信息输出的合理结束，
  // 和下次更好的开始」。这里只保存策略参数；判断本身在 conversation-closure.js，
  // 最终「收不收」由模型调用 qq_close_conversation 决定。
  // 默认开、旧 config 没有这一块也生效。
  cfg.socialV2.closure = normalizeClosureConfig(cfg.socialV2.closure ?? {});


  // socialV2.sticker.collect 也需要深度合并，避免旧配置缺失 collect 子项时丢默认值。
  cfg.socialV2.sticker = {
    enabled: true,
    style: 'eager',
    syncTtlMs: 60000,
    maxListCount: 100,
    includeInPrompt: true,
    promptMaxStickers: 8,
    collect: {
      enabled: true,
      maxPerMinute: 2,
      maxPerHour: 10,
      maxRemarkChars: 20,
      ...((cfg.socialV2?.sticker?.collect) ?? {})
    },
    ...(cfg.socialV2?.sticker ?? {}),
    collect: {
      enabled: true,
      maxPerMinute: 2,
      maxPerHour: 10,
      maxRemarkChars: 20,
      ...((cfg.socialV2?.sticker?.collect) ?? {})
    }
  };

  cfg.socialV2.vision = {
    imageInput: 'auto',
    ...(cfg.socialV2?.vision ?? {}),
  };
  cfg.socialV2.vision.imageInput = ['auto', 'true', 'false'].includes(String(cfg.socialV2.vision.imageInput).toLowerCase())
    ? String(cfg.socialV2.vision.imageInput).toLowerCase()
    : 'auto';

  // socialV2.media：图片/表情的数量与体积上限。旧配置没有这一段，必须深度合并出默认值，
  // 否则 `{...defaults, ...file.socialV2}` 里缺失的 media 会取到 undefined（等于无上限判断）。
  cfg.socialV2.media = {
    maxBytes: 8 * 1024 * 1024,
    maxPixels: 64_000_000,
    maxCount: 5,
    ...((cfg.socialV2?.media && typeof cfg.socialV2.media === 'object' && !Array.isArray(cfg.socialV2.media)) ? cfg.socialV2.media : {})
  };

  // socialV2.identity：群聊里「这条 @ 的是不是她」的判定开关与同伴 AI 名单。
  // 旧配置没有这一段时落默认（守卫开、无同伴），不能把「没配」解释成「不设防」。
  cfg.socialV2.identity = normalizeIdentityConfig(cfg.socialV2?.identity);

  // socialV2.history：上线补历史消息。旧 config.json 没有这一段时必须落默认值（默认开启），
  // 手写坏值（字符串/负数）也要收敛，不能把「没配」解释成「关闭」。
  cfg.socialV2.history = normalizeHistoryConfig(cfg.socialV2?.history);

  // socialV2.initialPromptMaxChars：会话「初始提示词」的字数上限。config.json 是用户可编辑的，
  // 手工写进字符串/负数/超大值时要收敛到安全区间，否则要么保存接口永远报"过长"，要么等于没上限。
  {
    const raw = Number(cfg.socialV2?.initialPromptMaxChars);
    cfg.socialV2.initialPromptMaxChars = Number.isFinite(raw) && raw > 0
      ? Math.min(8000, Math.max(100, Math.round(raw)))
      : 2000;
  }

  // DSH 0.1.7 起 launch token 是**每进程现生成的 32 字节随机数，只存在内存里**，
  // 不落盘、不可推导；只有启动器把 `dsh web` 的 stdout 重定向到文件时才能从日志读到。
  // 所以这里发现的 token 只是兜底，主路径是客户端用 ~/.dsh 里持久化的签名密钥
  // 离线铸造会话 Cookie（见 dsh-client 的 mintBrowserSessionCookie）。
  // authTokenExplicit 记录「token 是用户填的还是这里猜的」，客户端据此排优先级。
  cfg.dsh.authTokenExplicit = Boolean(cfg.dsh.authToken);
  if (!cfg.dsh.authToken) cfg.dsh.authToken = discoverDshLaunchToken();

  // 思考强度可能被手工改成非法值（config.json 是用户可编辑的）。DeepSeek 适配器对非法值
  // 会硬拒绝，若直接透传会让每个会话的 selectModel 每次都失败；这里统一规范化并告警。
  try {
    cfg.dsh.reasoningEffort = normalizeReasoningEffort(cfg.dsh.reasoningEffort ?? REASONING_EFFORT_DEFAULT);
  } catch (error) {
    log(`⚠️ config.json 的 dsh.reasoningEffort「${cfg.dsh.reasoningEffort}」非法，已回退 ${REASONING_EFFORT_DEFAULT}（${error?.message ?? error}）`);
    cfg.dsh.reasoningEffort = REASONING_EFFORT_DEFAULT;
  }

  // 人格卡注入上限（字符）。历史硬编码 6000，现在可配：每条约 4~6k token 的成本护栏。
  cfg.role = { maxInjectChars: ROLE_INJECT_MAX_CHARS_DEFAULT, ...(file.role ?? {}) };
  roleInjectMaxChars = applyRoleInjectLimit(cfg.role.maxInjectChars);
  if (roleInjectMaxChars !== cfg.role.maxInjectChars) {
    log(`人格注入上限已按范围校正为 ${roleInjectMaxChars} 字符（配置值 ${cfg.role.maxInjectChars}，允许 1000~20000）`);
  }

  // chat 模式：上下文窗口 / 别人之间说话过滤 / 群聊生物钟 / 主动搭话
  cfg.chat = {
    contextMessages: Math.min(100, Math.max(0, Math.round(Number(file.chat?.contextMessages ?? 10)))),
    // 按群覆盖上下文条数：{ "群号": 条数 }，没配的群用 contextMessages
    groupContextMessages: Object.fromEntries(
      Object.entries(file.chat?.groupContextMessages ?? {})
        .map(([k, v]) => [String(k).trim(), Math.min(100, Math.max(0, Math.round(Number(v))))])
        .filter(([k, v]) => /^\d+$/.test(k) && Number.isFinite(v))
    ),
    addressFilter: {
      enabled: file.chat?.addressFilter?.enabled !== false,
      silenceWhenAddressedToOther: Math.max(0, Math.min(1, Number(file.chat?.addressFilter?.silenceWhenAddressedToOther ?? 0.4)))
    },
    // 生物钟：每小时内约 40% 的时长在线（自己分配成 1~2 段）；离线时只回应 @（含引用/点名）。
    presence: {
      enabled: file.chat?.presence?.enabled !== false,
      onlineShare: Math.max(0, Math.min(1, Number(file.chat?.presence?.onlineShare ?? file.chat?.presence?.onlineProbability ?? 0.4))),
      offlineMinMs: Math.max(60_000, Number(file.chat?.presence?.offlineMinMs ?? 600_000)),
      wakeWindowMs: Math.max(30_000, Number(file.chat?.presence?.wakeWindowMs ?? 180_000))
    },
    // 主动搭话：在线时结合最近消息自己找乐子 @ 一个人，每群每小时最多一次。
    proactive: {
      enabled: file.chat?.proactive?.enabled !== false,
      minIntervalMs: Math.max(600_000, Number(file.chat?.proactive?.minIntervalMs ?? 3_600_000)),
      minMessages: Math.max(3, Math.round(Number(file.chat?.proactive?.minMessages ?? 10)))
    }
  };

  // 每天定时问候（config.json → greetings.morning）
  {
    const m = file.greetings?.morning;
    const uin = m ? normalizeIdList([m.uin])[0] : null;
    cfg.greetings = {
      enabled: file.greetings?.enabled !== false && Boolean(m && uin),
      morning: m && uin ? { time: String(m.time ?? '08:00'), uin, name: String(m.name ?? '').trim().slice(0, 40) } : null
    };
  }

  // 目的机制（2026-10-24 用户要求）：从近期 QQ + B站 记忆里提炼「目的」，
  // 定期主动私聊主人，分享所想（🧀）或提出索取。默认开，但受安静时段/每日上限/token 额度约束。
  cfg.purpose = normalizePurposeConfig(file.purpose, { ownerQQ: cfg.ownerQQ });

  // B站记忆 / 动态同步 / 每日分享（config.json → biliBridge，全部可选，默认开启）。
  {
    const b = file.biliBridge && typeof file.biliBridge === 'object' && !Array.isArray(file.biliBridge) ? file.biliBridge : {};
    const clampMs = (value, fallback, min, max) => {
      const n = Number(value);
      return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
    };
    const rawTimes = Array.isArray(b.share?.times) ? b.share.times : null;
    const times = (rawTimes && rawTimes.length ? rawTimes : ['07:00', '11:00', '13:00', '15:00', '17:00', '19:00', '21:00', '23:00'])
      .map((t) => {
        const m = /^(\d{1,2}):(\d{2})$/.exec(String(t ?? '').trim());
        if (!m) return '';
        return `${String(Math.min(23, Number(m[1]))).padStart(2, '0')}:${String(Math.min(59, Number(m[2]))).padStart(2, '0')}`;
      })
      .filter(Boolean);
    // 卡片样式：link（默认，普通分享卡）/ miniapp（B站小程序已下架，opt-in）/ off。
    // 旧配置只有 card:boolean，normalizeCardMode 会把它收敛掉。
    const shareCardMode = normalizeCardMode(b.share ?? {});
    cfg.biliBridge = {
      enabled: b.enabled !== false,
      memory: {
        enabled: b.memory?.enabled !== false,
        refreshIntervalMs: clampMs(b.memory?.refreshIntervalMs, 10 * 60 * 1000, 60 * 1000, 60 * 60 * 1000)
      },
      dynamics: {
        enabled: b.dynamics?.enabled !== false,
        pollIntervalMs: clampMs(b.dynamics?.pollIntervalMs, 3 * 60 * 1000, 60 * 1000, 60 * 60 * 1000),
        groups: normalizeIdList(b.dynamics?.groups)
      },
      share: {
        enabled: b.share?.enabled !== false && times.length > 0,
        times,
        groups: normalizeIdList(b.share?.groups),
        gapMs: clampMs(b.share?.gapMs, 4000, 0, 60_000),
        cardMode: shareCardMode,
        card: shareCardMode !== 'off'
      }
    };
  }

  // DSH 每次重启可能换 Web 端口（GUI URL 是动态的）。DSH 启动的子进程会带
  // DSH_WEB_URL；优先用它，避免桥接还指着上一次的端口。手动从 Explorer 启动时
  // 没有这个环境变量，就回退 config.json。
  const dshWebUrl = String(process.env.DSH_WEB_URL ?? '').trim();
  if (dshWebUrl) cfg.dsh.baseUrl = dshWebUrl;

  return cfg;
}

// ── 状态持久化（QQ 会话 ↔ DSH 会话映射） ─────────────────────────────────────
export let state = { sessions: {} };
// sessions.json 读不动/读坏时必须**大声失败**，不能静默回落成空映射：
// 那会让每个 QQ 会话都拿到一个全新的 DSH 会话（上下文全丢），而紧接着的
// saveState() 会把这份空映射原子写回磁盘 —— 一次截断/占用/写满就变成永久丢失。
// 与表情库、黑话库一样走「只读不写」降级：保留原文件，等人来处理。
export let stateWritable = true;
export function loadState() {
  let raw;
  try {
    raw = fs.readFileSync(STATE_FILE, 'utf8');
  } catch (error) {
    state = { sessions: {}, sessionPolicies: {} };
    if (error?.code !== 'ENOENT') {
      stateWritable = false;
      log(`⚠️ sessions.json 读取失败，已降级为「只读不写」（不会覆盖原文件）：${error?.message ?? error}`);
    }
    return;
  }
  let loaded = null;
  if (raw.trim() !== '') {
    try {
      const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
      loaded = JSON.parse(text);
    } catch (error) {
      state = { sessions: {}, sessionPolicies: {} };
      stateWritable = false;
      log(`⚠️ sessions.json 内容损坏，已降级为「只读不写」（不会覆盖原文件，请先备份再修复）：${error?.message ?? error}`);
      return;
    }
  }
  if (loaded && loaded.sessions && typeof loaded.sessions === 'object') state = loaded;
  else state = { sessions: {} };
  if (!state.sessionPolicies || typeof state.sessionPolicies !== 'object' || Array.isArray(state.sessionPolicies)) state.sessionPolicies = {};
  // 策略签名在磁盘上一直是 JSON 字符串（见 sessionPolicy()），isCurrentSession 用严格相等比较它。
  // 万一文件被手工改成数组形态，比较会永远不相等 → 所有会话被判「权限变了」而退役重建、上下文全丢。
  // 这里只把数组归一化成同一个字符串，其余形态原样保留（读不懂的就不动，别自作主张）。
  for (const [key, value] of Object.entries(state.sessionPolicies)) {
    if (Array.isArray(value)) state.sessionPolicies[key] = JSON.stringify(value);
  }
}
export function saveState() {
  // 统一走原子写：固定 `.tmp` 名 + 无 mode 的手写版本会在外部进程（杀软/备份）
  // 占住 sessions.json.tmp 时抛 EPERM，且写出的文件权限与其它 state 文件不一致。
  if (!stateWritable) return; // 见 loadState：读失败/损坏时绝不回写，避免把丢失变成永久
  atomicWriteJson(STATE_FILE, state);
}

// ── 单实例锁 ─────────────────────────────────────────────────────────────────
// 防止多个桥接进程同时运行（双实例会抢消息、互相覆盖映射）。
// 锁文件存 PID；启动时若该 PID 仍存活则退出（exit 2 = 已有实例），
// 否则接管。进程退出/崩溃后锁自动失效（PID 校验）。
export const LOCK_FILE = path.join(STATE_DIR, 'bridge.lock');

/**
 * 控制台端口是否已被占用 —— 用来判断「是不是真的还有一个桥接在跑」。
 *
 * 为什么需要它：锁文件只存了 PID，而 Windows 会回收 PID。`process.kill(pid, 0)` 成功
 * 只能证明「有进程占着这个号」，EPERM 更是连这一点都证明不了（受保护进程）。
 * 但桥接一定绑定控制台端口（绑不上会自己 exit 2），所以端口占用是一个可靠的判据。
 * 同步探测一次，只在启动期的可疑分支里跑，不影响正常运行。
 */
export function consolePortInUse() {
  try {
    const cfg = readJsonSafe(path.join(ROOT, 'config.json'), {});
    const port = Number(cfg?.consolePort) || 3100;
    if (process.platform === 'win32') {
      const out = execFileSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });
      return new RegExp(`[:.]${port}\\s+\\S+\\s+LISTENING`, 'i').test(out);
    }
    const out = execFileSync('sh', ['-c', 'ss -ltn 2>/dev/null || netstat -ltn 2>/dev/null || true'], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });
    return new RegExp(`[:.]${port}\\s`).test(out);
  } catch {
    // 探测不出来时保守认为「有人在跑」，宁可让用户手动删锁，也不要冒双实例的风险。
    return true;
  }
}

export function acquireLock() {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  // 原子创建锁文件：把 PID 一次性写入（flag 'wx'），避免“先建空文件再写 PID”的窗口被第二个进程当作过期锁偷走。
  const tryCreate = () => {
    try {
      fs.writeFileSync(LOCK_FILE, String(process.pid), { flag: 'wx', mode: 0o600 });
      return true;
    } catch (error) {
      if (error?.code === 'EEXIST') return false;
      throw error;
    }
  };
  if (tryCreate()) return;
  // 锁文件已存在：检查 PID 是否仍存活；内容为空视为过期锁（仅兼容旧版本遗留），删除后重试一次。
  let stale = false;
  try {
    const content = fs.readFileSync(LOCK_FILE, 'utf8').trim();
    if (!content) {
      stale = true;
    } else {
      const pid = Number(content);
      if (!Number.isInteger(pid) || pid <= 0) {
        stale = true;
      } else {
        try {
          process.kill(pid, 0);
          // 没抛异常只说明「存在某个持有该 PID 的进程」，不能证明那就是桥接
          // （PID 被回收给别的程序时会误判），所以再加一道端口探测。
          if (!consolePortInUse()) stale = true;
        } catch (error) {
          if (error.code === 'ESRCH') {
            stale = true;
          } else if (error.code === 'EPERM') {
            // EPERM = 该 PID 属于受保护/系统进程（权限不足，无法发信号）。
            // 这**不能**证明桥接还在跑，但旧逻辑把它当成「已有实例」直接 exit(2)：
            // 一旦锁文件里的 PID 被系统回收给一个受保护进程，桥接就永久起不来，
            // 而且提示信息把人引向「已有实例在运行」这个错误方向。
            // 这里改成按「疑似过期」处理，但要先确认控制台端口没有被占用。
            if (consolePortInUse()) {
              console.error(`[bridge] 控制台端口已被占用，判定已有实例在运行（锁文件 PID ${pid} 无权限探测）。`);
              process.exit(2);
            }
            console.error(`[bridge] 锁文件 PID ${pid} 无权限探测（EPERM）且控制台端口空闲，按过期锁处理。`);
            stale = true;
          } else {
            console.error(`[bridge] 已有实例在运行（PID ${pid}，锁文件 ${LOCK_FILE}）。若确认其已死，删除该文件后重试。`);
            process.exit(2);
          }
        }
      }
    }
  } catch (readError) {
    console.error(`[bridge] 无法读取锁文件 ${LOCK_FILE}：${readError?.message ?? readError}`);
    process.exit(1);
  }
  if (stale) {
    console.error(`[bridge] 检测到过期锁文件（PID 不存在或为空），删除后重试…`);
    try { fs.unlinkSync(LOCK_FILE); } catch {}
    if (tryCreate()) return;
  }
  console.error(`[bridge] 已有实例在运行（锁文件 ${LOCK_FILE}）。若确认其已死，删除该文件后重试。`);
  process.exit(2);
}
export function releaseLock() {
  try {
    if (fs.existsSync(LOCK_FILE) && Number(fs.readFileSync(LOCK_FILE, 'utf8').trim()) === process.pid) {
      fs.unlinkSync(LOCK_FILE);
    }
  } catch {}
}

// ── 工具 ────────────────────────────────────────────────────────────────────
// 日志同时输出到 stdout 与 state/bridge.log（守护窗口不可见时也能排查）

/** 单条日志的最大长度：一条异常巨大的错误对象不能把整个日志文件变成 5MB。 */
export const LOG_LINE_MAX = 1000;

/**
 * 带行数上限的追加写日志。
 *
 * 为什么不能「append 之后再读回整个文件数行数」：那样每写一行都要同步读一遍整个文件，
 * 到上限后还要整文件重写一次。实测 bridge.log 到了 2000 行（约 200KB）时，
 * 单次 log() 要 17ms 左右，而每条 QQ 消息会打 2~4 条日志 —— 每条消息白扔几十毫秒的
 * 事件循环。这里改成**内存计数器**：只在启动时数一次，之后 O(1) 追加，
 * 到上限才轮转，轮转用 rename 到 `.1`（不是整文件重写，也不会写坏）。
 */
export function createCappedLogger(file, maxLines) {
  let lines = -1; // -1 = 还没数过
  return function append(text) {
    try {
      fs.mkdirSync(STATE_DIR, { recursive: true });
      if (lines < 0) {
        try {
          lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).length;
        } catch {
          lines = 0;
        }
      }
      fs.appendFileSync(file, text, 'utf8');
      lines += 1;
      if (lines > maxLines) {
        // 轮转：当前文件改名为 .1（覆盖上一个备份），新文件从零开始。
        try {
          fs.renameSync(file, `${file}.1`);
        } catch {
          // 改名失败（被占用等）就退化成截断，保证文件不会无限增长。
          fs.writeFileSync(file, '', 'utf8');
        }
        lines = 0;
      }
    } catch {}
  };
}

/** 本地时间 HH:MM:SS。此前用的是 toISOString()，写进日志的是 UTC，和本地时间差 8 小时。 */
export function localClock(atMs = Date.now()) {
  const d = new Date(atMs);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export const appendBridgeLog = createCappedLogger(BRIDGE_LOG, 2000);

// 卡片解析不出来时留一行形状日志（app / bizsrc / meta 的键名，**不含 config/token/正文**）。
// 2026-11-24：这种情况以前完全静默，只能靠主人再转一次才发现解析器漏了一种形状（PITFALLS #326）。
export function logCardMiss(raw) {
  try { log('[卡片] 认不出的卡片形状：' + JSON.stringify(cardShape(raw))); } catch {}
}

export function log(...args) {
  let line;
  try {
    const body = args
      .map((a) => redactSensitiveText(typeof a === 'string' ? a : JSON.stringify(a)))
      .join(' ')
      .replace(/[\r\n]+/g, ' ');
    line = `${localClock()} [bridge] ${body.length > LOG_LINE_MAX ? `${body.slice(0, LOG_LINE_MAX)}…[截断]` : body}`;
  } catch {
    line = `${localClock()} [bridge] (日志参数无法序列化)`;
  }
  // console.log 必须自成一个 try：stdout 的读者（守护窗口）消失时会抛 EPIPE，
  // 而 log() 是从 socket 事件回调里被调用的 —— 一旦抛出就会变成未捕获异常把进程带走。
  try { console.log(line); } catch {}
  appendBridgeLog(`${line}\n`);
}

// 主人特权操作审计（单写者：桥接；插件只读）。写入失败不阻塞业务，health 由 /api/status 暴露。
export const ownerAudit = createOwnerAudit({ dir: STATE_DIR, log: (...args) => log(...args) });
export const auditOnceAt = new Map();
export function auditOnce(scope, key, ms = 60_000) {
  const id = `${scope}|${key}`;
  const last = auditOnceAt.get(id) ?? 0;
  if (Date.now() - last < ms) return false;
  auditOnceAt.set(id, Date.now());
  return true;
}
export function auditOwner(event, { actor, rule = '', decision = '', ok = true, errorCode = '', ref = null } = {}) {
  ownerAudit.append(event, {
    actor: actor ? { platform: 'qq', ...actor } : null,
    auth: { rule, decision },
    result: { ok: ok !== false, ...(errorCode ? { errorCode } : {}) },
    ref,
  });
}
export function auditActor(userId, isOwner) {
  return { id: String(userId ?? ''), isOwner: isOwner === true };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const convKey = (kind, id) => `${kind}:${id}`;
export const SEND_TIMEOUT_MS = 15000;
// DSH 控制类调用（停任务/归档会话）的超时。这些 await 以前是裸的：DSH 接受了连接但
// 不返回响应时，HTTP handler 永不返回，控制台与群消息一起失去响应（issue #32）。
// 超时后走各自的 catch 记日志，最坏情况只是「这一次重置没做成」，而不是整体挂死。
export const DSH_CONTROL_TIMEOUT_MS = 15000;
export function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`操作超时(${ms}ms)：${label}`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * QQ 卡片在这里只是薄包装：真正的解析与渲染在 src/qq-card.js（普通消息和合并转发共用一份）。
 * 2026-11-24：主人转发的 QQ 空间卡片她读不出来 —— 转发那条路（src/forward.js）以前把 json 段
 * 拍平成「[卡片消息]」，而这里的 parseArkCard 只认小程序卡的 meta.detail_1，Qzone 卡的正文在
 * meta.news 上，于是标题/链接/说说 id 全丢。现在两处都走 qq-card.js。
 * 卡片里的 token/icon/preview 一律不进上下文。
 */
export async function segmentsToText(segments, options = {}) {
  const { resolveAtName, resolveReply, includeReply = true, resolveRecord, resolveFile } = options ?? {};
  // 有些 OneBot 实现直接把纯文本消息放在 message 字段里（string）
  if (typeof segments === 'string') return sanitizeInboundText(segments).trim();
  const out = [];
  for (const seg of segments ?? []) {
    const d = seg?.data ?? {};
    switch (seg?.type) {
      case 'text': out.push(d.text ?? ''); break;
      case 'at': {
        if (d.qq === 'all') {
          out.push('@全体成员');
        } else {
          // 优先把 @ 对象解析成群名片/昵称，解析不到再回退成 QQ 号
          let name = null;
          try { name = resolveAtName ? await resolveAtName(String(d.qq)) : null; } catch { name = null; }
          out.push(name ? `@${name}` : `@${d.qq}`);
        }
        break;
      }
      case 'face': out.push(`[表情${d.id ?? ''}]`); break;
      // 市场表情（mface）在部分网关实现里出现：有 summary 就用它，别让模型只看到 "[mface]"。
      case 'mface': out.push(`[表情${d.summary ? `:${d.summary}` : ''}]`); break;
      case 'image': out.push('[图片]'); break;
      // 2026-12-06 A 案：给了 resolveRecord 就落盘并写路径（她能用 audio_speech 转写），
      // 没给就沿用老样子；失败也返回一句可见的原因，不静默丢。
      case 'record': out.push(resolveRecord ? await resolveRecord(d) : '[语音]'); break;
      case 'video': out.push('[视频]'); break;
      case 'file': {
        const landed = resolveFile ? await resolveFile(d) : null;
        out.push(landed || `[文件${d.name ?? ''}]`);
        break;
      }
      case 'reply': {
        // 引用/回复段：默认解析成「被引用人 + 原文」，让 AI 能判断这句话是对谁说的；
        // includeReply=false 时跳过该段，得到“当前消息自己的文字”（用于指令/指向性判断）。
        if (!includeReply) break;
        let replyText = '';
        if (resolveReply) {
          try {
            const info = await resolveReply(String(d.id));
            if (info?.sender || info?.text) {
              const parts = [];
              if (info.sender) parts.push(info.sender);
              if (info.text) parts.push(info.text);
              replyText = `[引用 ${parts.join('：')}]`;
            }
          } catch {}
        }
        out.push(replyText || '[引用消息]');
        break;
      }
      case 'json': {
        // 2026-11-24：普通消息里的卡片跟合并转发共用 src/qq-card.js（B站卡取 BV、空间卡取说说 id）。
        const cardText = cardTextFromSegmentData(d.data ?? d.json ?? d);
        if (cardText === '[卡片消息]') logCardMiss(d.data ?? d.json ?? d);
        out.push(cardText);
        break;
      }
      case 'xml': out.push(cardTextFromSegmentData(d.data ?? d.xml ?? d)); break;
      // markdown：SnowLuma 1.14.9 的线上段落是 `{type:'markdown',data:{content}}`。
      // 上游 1.14.17+（commit 1934e4e7「include text alongside received markdown」）
      // 起还会带上 `data.text`。两个形状都读，这样将来升级 SnowLuma 运行时不会退化成
      // 字面量 `[markdown]` 被喂给模型。SDK 的 KnownMessageSegment 联合里没有 markdown，
      // 所以段类型是运行时多出来的 —— 这正是 default 分支原来会命中的情况。
      case 'markdown': out.push(String(d.text ?? d.content ?? '[Markdown]')); break;
      case 'forward': {
        const fid = forwardIdFromData(d);
        out.push(fid ? `[转发消息 id=${fid}]` : '[转发消息]');
        break;
      }
      default: out.push(`[${seg?.type ?? '未知'}]`); break;
    }
  }
  // 2026-12-08 乙案：所有进模型的人写内容统一消毒（【】→〖〗、去控制/零宽字符）。
  // 放在最后一次性做，@ 昵称、卡片标题、引用原文这些人可控字段也一起覆盖。
  return sanitizeInboundText(out.join('')).trim();
}

/**
 * 媒体摘要（QQ 表情的 `summary`）会进入模型上下文、也会被拼进「[表情:…]」这类单行标注。
 * 压掉换行/控制字符并限长：否则一条群消息可以用摘要里的换行伪造出新的提示词段落。
 */
export function sanitizeMediaSummary(value, max = 60) {
  const s = String(value ?? '').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim();
  return s ? truncateText(s, max) : '';
}

// 从 OneBot 消息段中提取图片/表情元数据（不下载字节，仅记录定位信息）。
// 供一代自动内联、二代按需工具、控制台/日志使用。
//
// 字段必须尽量保留：SnowLuma 收到的 QQ 表情包（收藏/市场表情）是 **image 段 +
// emoji_id/emoji_package_id/key/url**（实测：sub_type 可能是 0，靠 emoji_id 区分），
// 部分网关实现则用 mface 段。以前只留 file/url/subType/summary，emoji 字段被丢掉，
// 一旦 get_image 取不到（市场表情不在网关缓存里），就再也没有其它可用的兜底地址。
export function extractMediaFromSegments(segments) {
  const media = [];
  for (const seg of segments ?? []) {
    if (!seg || typeof seg !== 'object') continue;
    const d = seg.data ?? {};
    const emojiFields = {
      emojiId: String(d.emoji_id ?? d.emojiId ?? ''),
      emojiPackageId: String(d.emoji_package_id ?? d.emojiPackageId ?? ''),
      emojiKey: String(d.key ?? ''),
      uin: String(d.uin ?? d.uin_str ?? d.uinStr ?? ''),
      resId: String(d.res_id ?? d.resId ?? '')
    };
    if (seg.type === 'image') {
      media.push({
        kind: 'image',
        file: String(d.file ?? ''),
        url: String(d.url ?? ''),
        // 线上段落字段是 snake_case 的 `sub_type`（SnowLuma 运行时源码里就这么发）；
        // 而 SDK 的类型描述的是**内部元素**、拼作 `subType`。两个都读，别只认一个
        // —— 只读 camelCase 的话这里会永远是空串，而且不会有任何报错。
        subType: (d.sub_type ?? d.subType) != null ? String(d.sub_type ?? d.subType) : '',
        summary: sanitizeMediaSummary(d.summary),
        ...emojiFields
      });
    } else if (seg.type === 'mface') {
      // 市场表情（mface）：没有 image 段可用，emoji_id/url 是唯一来源。
      media.push({
        kind: 'sticker',
        file: String(d.file ?? ''),
        url: String(d.url ?? ''),
        subType: '1',
        summary: sanitizeMediaSummary(d.summary),
        ...emojiFields
      });
    } else if (seg.type === 'face') {
      media.push({
        kind: 'face',
        faceId: String(d.id ?? ''),
        url: String(d.url ?? ''),
        summary: sanitizeMediaSummary(d.summary)
      });
    }
  }
  return media;
}

/**
 * 文件段（QQ 里发来的文档）。SnowLuma 的 file 段带 file_id / url / 名字，
 * 但 bridge 以前只把它渲染成「[文件 xxx]」就完了 —— 正文读不到，模型只能瞎猜。
 * 这里把可用的定位信息原样留下来，交给 MCP 工具（stellar_file_read）去下载/解析。
 */
export function extractFilesFromSegments(segments) {
  const files = [];
  for (const seg of segments ?? []) {
    if (!seg || typeof seg !== 'object' || seg.type !== 'file') continue;
    const d = seg.data ?? {};
    const name = String(d.name ?? d.file ?? d.file_name ?? d.fileName ?? '').trim();
    const fileId = String(d.file_id ?? d.fileId ?? d.id ?? '').trim();
    const url = String(d.url ?? d.file_url ?? d.fileUrl ?? '').trim();
    const fileHash = String(d.file_hash ?? d.fileHash ?? '').trim();
    const size = Number(d.size ?? d.file_size ?? d.fileSize ?? 0) || 0;
    if (!name && !fileId && !url) continue;
    files.push({ name: name.slice(0, 120), fileId, fileHash, url, size });
  }
  return files;
}

/** 快照里出现过的文件（去重、最多 5 个），给唤醒提示点名用。 */
export function collectSnapshotFilesV2(snapshot) {
  const out = [];
  const seen = new Set();
  for (const m of [...(snapshot?.messages ?? []), ...(snapshot?.recent ?? [])]) {
    for (const f of Array.isArray(m?.files) ? m.files : []) {
      const sig = `${f?.name ?? ''}|${f?.fileId ?? ''}|${f?.url ?? ''}`;
      if (!sig || seen.has(sig)) continue;
      seen.add(sig);
      out.push({ name: f.name || '未命名文件', size: Number(f.size) || 0, messageId: m?.messageId ?? null, seq: m?.seq ?? null });
    }
  }
  return out.slice(0, 5);
}

export function filesNoteTextV2(files) {
  const lines = files.map((f) => {
    const size = f.size ? `，约 ${(f.size / 1024 / 1024).toFixed(f.size > 1024 * 1024 ? 1 : 2)} MB` : '';
    const ref = f.messageId ? `messageId=${f.messageId}` : `seq=${f.seq}`;
    return `- ${f.name}${size}（${ref}）`;
  });
  return [
    '【这轮有文件】主人发来的文档，正文我还没替你读：',
    ...lines,
    '要看内容就调 stellar_file_read（key 用本会话的，messageId 用上面的；没有 messageId 就传 name），PDF/Word/PPT/Excel/WPS 都能读。工具不在这轮的工具列表里，就直说「文件工具还没装上，要重启 DSH」，别猜文件里写了什么。',
    '主人说「存下来 / 收好 / 放进文件柜」时调 stellar_file_save（key 一样，messageId 用上面的）：真存进去才说存好了，没调工具就说「收好了」是骗人。'
  ].join('\n');
}

/** 直投/唤醒提示里的「这轮有文件」段：带上这条消息的 messageId，她才定位得到。 */
export function filesHintForPromptV2(files, messageId) {
  if (!Array.isArray(files) || !files.length) return '';
  const list = files.map((f) => ({ name: f?.name || '未命名文件', size: Number(f?.size) || 0, messageId: messageId ?? null, seq: null }));
  return '\n' + filesNoteTextV2(list);
}

export function allowed(kind, id, cfg) {
  // OneBot 事件里的 id 可能是数字也可能是字符串（int64 序列化差异），统一转字符串比较。
  // 配置字段兼容单数（group/private）与复数（groups/privates）两种写法。
  const s = String(id);
  const denyList = cfg.deny[kind] ?? cfg.deny[kind + 's'] ?? [];
  if (denyList.map(String).includes(s)) return false;
  const allowList = cfg.allow[kind] ?? cfg.allow[kind + 's'] ?? [];
  if (allowList.length > 0) return allowList.map(String).includes(s);
  return cfg.allowAllWhenEmpty;
}

/**
 * 人的黑名单（`deny.users`）：这个人说的话，无论在哪个群、还是私聊，都不响应。
 *
 * ⚠️ 只往 `allowed()` 里加是不够的 —— 它判的是**会话**（群号 / 私聊对象），
 * 群本身还在白名单里时，同群的黑名单用户照样能把消息送进上下文、触发唤醒、
 * 甚至被 AI 回应（群友看到的就是"拉黑了还在回他"）。所以必须按**发送者**单独判一次，
 * 并且放在 `handleIncoming()` 的**最前面**：不入库、不进上下文、不写记忆、不触发唤醒。
 *
 * 归一化放到这里再做一遍：`cfg.deny.users` 来自启动时的配置，但控制台热更新 /
 * 手工改文件后类型可能不一致（数字 / 带空格的字符串），比较前统一转字符串。
 */
export function senderBlocked(userId, denyUsers) {
  const s = String(userId ?? '').trim();
  if (!s) return false; // 没发送者（网关字段缺失）不在这里拦，交给上游的其它校验
  const list = Array.isArray(denyUsers) ? denyUsers : [];
  return list.some((v) => String(v ?? '').trim() === s);
}

/**
 * 黑名单/未授权拦截审计（只记，不回复）。
 *
 * 主人 2026-11-09 明确要求：黑名单拦截必须**绝对静默** —— 不给她任何唤起、
 * 不发「你被拉黑了」之类的提示；但控制台要能看见「谁在什么时候被拦了」。
 * 实现放在 ./access-audit.js（可单测），这里只绑定 STATE_DIR。
 */
export const auditAccessBlock = (reason, info = {}) => auditAccessBlockAt(STATE_DIR, reason, info);

// 二代会话 key 规范化：只接受 group:正整数 / private:正整数，并去掉前导零，避免同一会话出现多个别名。
export function canonicalV2Key(key) {
  const m = /^(group|private):(\d+)$/.exec(String(key ?? '').trim());
  if (!m) return null;
  const id = Number(m[2]);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  return `${m[1]}:${id}`;
}

export const APPROVE_WORDS = new Set(['通过', '同意', '允许', '批准', 'yes', 'y', 'approve', 'ok']);
export const REJECT_WORDS = new Set(['拒绝', '不同意', '不允许', '驳回', 'no', 'n', 'reject', 'deny']);

// state/ 的 ACL 是否已收紧（hardenStateDirAcl 的结果；控制台「访问与安全」页会显示，
// 未收紧时给出可复制的提权命令）。null = 还没跑/平台不适用。
export let stateDirHardened = null;

// ── 主流程 ──────────────────────────────────────────────────────────────────
/** 控制台路由重试收紧状态目录权限时使用；stateDirHardened 是本模块的模块级状态。 */
export function resetStateDirHardened() {
  stateDirHardened = null;
}
export function setFlushSocialV2Hook(value) { flushSocialV2Hook = value; }
export function setRoleInjectMaxChars(value) { roleInjectMaxChars = value; }
export function setModelCatalogInFlight(value) { modelCatalogInFlight = value; }
export function setModelSelectionEpoch(value) { modelSelectionEpoch = value; }
