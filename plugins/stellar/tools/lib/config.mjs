// 统一配置层 —— 一个文件承载所有"属于使用者"的东西。
//
// 为什么要有它（2026-10-14 外部评审指出的最大架构缺口）：
//   在此之前，"个人化的东西"散在四处、形态还不一样 ——
//     ① `~/.dsh/stellar/bili/quota.json`（额度/白名单，独立文件）
//     ② `~/.dsh/stellar/bili/whale-night.config.json`（作息，独立文件）
//     ③ `whale-diary.md` 的叙事段落（偏好被 feed.mjs 解析 Markdown 提取 ✗ 脆弱）
//     ④ 代码里硬编码（历史昵称 SELF_NAMES ✗）
//   使用者的体验是"我得读源码才知道要改哪" ✗ —— 这不是模板，是作者的自用件。
//   现在：**填一个 `bili.config.json` 就完成自定义** ✓，其余全是中性默认值。
//
// 查找顺序：$STELLAR_BILI_CONFIG → ~/.dsh/stellar/bili.config.json → 内置默认值（中性）
import fs from 'node:fs'
import path from 'node:path'
import { DEFAULT_BILI_FISH_GUARD } from './fish-guard.mjs'
import { DEFAULT_LIMITS } from './limits.mjs'
// 2026-11-11 主人要的三档运行模式（摸鱼）：数量目标要跟着模式变，
// 但**不能改用户配置文件**（那些数是主人手填的）——所以在读取时叠加，不落盘。
import { currentRunMode, modeLimits } from '../../lib/run-mode.js'

const HOME = process.env.USERPROFILE || process.env.HOME || '.'
// 与插件侧 paths.js 同一优先级：显式文件 > DSH_HOME > HOME/.dsh。
// 2026-11-01：这里以前只认 HOME/.dsh，和插件的 DSH_HOME 分叉；
// 自定义 DSH_HOME 的用户在设置页清空前缀，daily 仍读旧文件。
const DSH_HOME = process.env.DSH_HOME || path.join(HOME, '.dsh')
export const configPath = process.env.STELLAR_BILI_CONFIG || path.join(DSH_HOME, 'stellar', 'bili.config.json')

/** 中性默认值：不含任何作者的个人信息，换个人也能跑。 */
export const DEFAULTS = {
  persona: {
    name: '<角色名>',
    ownerTitle: '你',      // 助手怎么称呼使用者
    selfClaim: '我',       // 助手怎么自称
    diaryTitle: '今日摘要', // diary show 的标题（想用自己的口吻就改这里）
  },
  preferences: {
    like: ['AI 工具与插件', '鬼畜与怀旧向剪辑', '猫咪', 'Live2D/模型'],
    dislike: ['带货', '擦边', '标题党', '纯搬运'],
    // 每个偏好关键词的权重（0~5；0 = 停用，1 = 默认）。键名就是关键词本身。
    weights: {},
  },
  notify: { type: 'none', url: '', template: 'text', cmd: '', timeoutMutes: [] },   // none | desktop | qq | webhook | command（见 commands/notify.mjs）
  // 沉默逛：只看不说。enabled=false 时禁止评论/回复/搭话/动态/分享/私信，但仍可看/评分/写日记。
  interact: { enabled: true, maxCommentAgeDays: 14 },
  aliases: [],                  // 历史昵称（兜底用；当前昵称仍从 nav 动态读）
  // 使用者本人（分享型评论要 @ 的人）：mid 用于白名单/查询，name 用于正文里的 @昵称
  // （acc/info 查询会风控，所以 name 缓存一份；改过就用 thread 的 `@到:` 验一下）
  owner: { mid: '', name: '' },
  quota: { shareDaily: 3 },
  // 四本账的硬闸门（2026-10-22 从代码搬到配置；设置页可改）。默认值与旧行为一致。
  //   普通评论 / 回找我的人 / 主动搭话 / 动态回复 / 各冷却。
  limits: { ...DEFAULT_LIMITS },
  // 四类动态（2026-10-22 可编辑）：总开关、两条之间的最小间隔、每类的时段/长度/开头。
  //   kinds 里只存"被改过的字段"；缺省值在 tools/lib/kinds.mjs 的 DEFAULT_KINDS。
  dynamics: { enabled: true, gapMin: 30, kinds: {} },
  // QQ 空间说说（2026-11-08 加）：每天 time 点提醒；发过一条就不再提，但「欠账追不平」时
  // 允许当天第二次（见 lib/scheduler.js 的 qzMaxToday）——2026-11-22 主人把目标提到每周 7 条
  // watch/watchMin/watchMaxPerDay（2026-11-08 晚加）：空间互动监看 —— 主人发新说说、
  // 有人评论她的说说时叫醒她（间隔与每日上限），见 lib/scheduler.js 的 qzoneWatchTick
  qzone: { enabled: true, time: '21:30', dailyLimit: 2, weekly: { enabled: true, min: 7 }, watch: true, watchMin: 10, watchMaxPerDay: 6 },
  // 每天一条给主人看的日报（2026-11-08 加）：enabled=true 时到 time 提醒她写，写在控制台里看（commands/report.mjs）
  report: { enabled: true, time: '23:30' },
  // 每日三连（2026-11-10 主人要：每天只对当天评分最高的那一个视频三连）：
  //   到 time 由调度器直接跑 `bili.mjs triple --go`，不唤醒她（固定动作，省 token、更可靠）；
  //   一天只做一条，做过的记在 state/triple.json（见 commands/triple.mjs）。
  triple: { enabled: true, time: '22:30', coin: 1 },
  // 鱼缸小镇（2026-11-21 主人要：每天 3 次影子观察）：
  //   enabled=false 就完全不醒；fishId 留空 = 用 settings.json 里第一条启用的鱼；
  //   访问码只在 %DSH_HOME%/fishbowl-town/settings.json（这里不存 fbo_*）。
  //   actions=false 时影子会话只读（status/bonds/lobby/recall），visit/play/goto 一律拒。
  //   dailyBudgetCNY 是硬上限，softBudgetCNY 是「省着花」的软目标（提示词里提醒她别花满）。
  town: { enabled: true, fishId: '', wakesPerDay: 3, window: { start: '09:00', end: '23:00' }, minGapMin: 45, collectMin: 10,
    // 动作（2026-11-21 M 主人要：她自己决定去不去）：串门/坐下玩一局/去码头电玩城。
    // 每次动作过三道闸（日预算 dailyBudgetCNY / actionDailyMax / actionMinGapMin）；
    // 座位费一局 ¥0.02 在开局时扣，串门免费。开发树默认开，发布版默认关。
    actions: true, actionDailyMax: 3, actionMinGapMin: 15, dailyBudgetCNY: 1, softBudgetCNY: 0.3,
    // 进镇的长轮询（2026-11-21 真机确认）：不挂 /turns 就永远 not_connected，来访/牌局这些事件根本不会产生。
    // wake=true 时有人来找她最多再叫醒 maxWakesPerDay 次（和定时的 3 次分开算）；动作仍然没开。
    turns: { enabled: true, wait: 45, wake: true, maxWakesPerDay: 2, minGapMin: 30 } },
  // 每日 vlog（2026-11-10 主人要：谷期看片后自己做一条 1–10 分钟的视频，配乐+解说，
  //   发主人 B站号，先过控制台审核；花费每日 5 元上限；可整体关掉）。
  //   生成在本机做（SVG+ffmpeg+合成音），钱只来自她写脚本那几轮对话。
  vlog: { enabled: true, window: '12:00-14:00', dailyCostCNY: 5, minSeconds: 60, maxSeconds: 600, tid: 21, autoPublish: false },
  // 2026-10-23 用户定：默认发自己的动态（视频卡片），不再默认评论区 @ 主人。
  share: { enabled: true, via: 'dynamic', minScore: 13, silentAfterDays: 3, decayPerDay: 1 },  // 分享型开关与评分阈值
  // 倾听（2026-10-18 补默认值，与设置页对齐）：评论区 + 直播间
  listen: { comment: true, commentIntervalSec: 300, scope: 'both', oncePerPerson: false, allDay: false, dm: false, live: false, liveRoom: '', liveScope: 'owner' },
  // B站 的「醒来账」（2026-11-24 主人批的方案 A；实测两天 27 趟、394 次调用、¥2.06）：
  //   mergeGapMin      上一趟收工后多少分钟内不新开趟（0 = 关掉合并）。次生叫醒（监听命中 /
  //                    空间互动 / 直播间 / 轻醒 / 找人聊 / vlog）会被压到窗口之后；主人本人的回复、
  //                    待办到点、驳回返工**不受限**（urgent）。
  //   maxCallsPerTurn  一趟最多几次工具调用（0 = 不限）。软预算：写进提示词，靠她自己收工。
  //   两项都是「少开趟、每趟少绕」——钱不是花在产出上，是花在每趟重铺桌子（底价 ¥0.0083/趟）。
  wake: { mergeGapMin: 20, maxCallsPerTurn: 12 },
  // 每日金额闸（2026-11-24）：读 token-usage-daily.json 的 bili.cost，到上限今天不再醒。
  //   为什么单独一道：token 额度按 token 算，主人要的是「一天最多花多少钱」。
  //   鱼缸小镇那边早就有这道闸，B站 侧参照同一套做法。0 = 不限（不推荐）。
  budget: { dailyCNY: 0.8 },
  // 作息：windows[] = 每天允许醒来的时段（每个窗口 = 一次机会）；maxWakesPerDay 缺省 = 窗口数（硬上限 3）
  night: { enabled: true, windows: [{ start: '06:00', end: '09:00', wakes: 1 }, { start: '12:00', end: '14:00', wakes: 1 }, { start: '18:00', end: '21:00', wakes: 2 }, { start: '21:00', end: '00:30', wakes: 2 }], skipChance: 0.3, maxVideos: 5, minGapMin: 20, maxWakesPerDay: 6, videoTargetPerDay: 40, weeklyMax: 140, frames: 'none' },
  // 每日前沿 AI / DSH 插件（2026-12-03 主人要）：每天挑 3 条、至少看 3 条、发主人一张 B站卡片。
  //   enabled=false 只关这个专题，不影响 night 的日常刷视频。
  focus: { enabled: true, perDay: 3, needPerTopic: 1, aiMaxAgeDays: 60, dshMaxAgeDays: 120 },
  // 2026-11-10 控制台「她的能力」：新增能力的开关都放这里。
  // 缺省/缺失一律按开处理，升级后行为不变；关掉由调度器、桥接、MCP 各自读。
  capabilities: { todo: true, askOwner: true, shareToFriends: true, qzoneReact: true },
  // 评论区鱼群保护：鱼太多不发新楼层；优先回鱼；给鱼点赞（设置页可改）。
  fishGuard: DEFAULT_BILI_FISH_GUARD,
  // B站 自己的 DSH 会话权限（2026-10-23）：
  //   %USERPROFILE% 在 workspace-write 下会因 WRITE_OWNER 起不了命令，
  //   定时醒来的 she 一条 bili.mjs 都跑不了。默认只给这一个会话完全访问；
  //   想收紧就改成 workspace-write，下一次 tick 生效。
  agent: { sandbox: 'danger-full-access' },
  // B站视频缓存（watch-video / debrief / subtitles 共用）：
  // dir 留空 = <DSH_HOME>/shots；retentionDays=0 不按天清；maxMB=0 不限总大小。
  shots: { dir: '', retentionDays: 7, maxMB: 0 },
}

// 2026-12-10 S2-1：配置文件坏了不能静默按「全开」跑。
// 旧实现 catch 后 user={}，再 merge(DEFAULTS) —— 自动醒、自动评论、发说说、三连、vlog
// 全部回到默认开启，主人以为关了的能力反而开了。现在坏配置走 FAILSAFE：
// 所有会自己对外动作的开关一律关，只保留读/展示类能力，并把原因暴露给调用方。
const merge = (base, over) => {
  const out = { ...base }
  for (const [k, v] of Object.entries(over || {})) {
    out[k] = (v && typeof v === 'object' && !Array.isArray(v)) ? merge(base[k] ?? {}, v) : v
  }
  return out
}

// 2026-12-10 S2-1：配置坏掉时的失败闭合形态。
// 只关「会自动对外做事」的开关，不碰额度/数字；修好文件后下一轮自动恢复。
const FAILSAFE = merge(DEFAULTS, {
  interact: { enabled: false },
  night: { enabled: false },
  qzone: { enabled: false, watch: false },
  report: { enabled: false },
  triple: { enabled: false },
  vlog: { enabled: false },
  town: { enabled: false, actions: false, turns: { enabled: false, wake: false } },
  dynamics: { enabled: false },
  listen: { comment: false, dm: false, live: false },
  share: { enabled: false },
  focus: { enabled: false },
  wake: { mergeGapMin: 0, maxCallsPerTurn: 0 },
})

let warnedParseError = ''

/**
 * 配置文件的健康状态（给调度器/面板/CLI 的失败可见入口）。
 * 不读缓存：主人刚修好文件时下一次调用就要变绿。
 */
export function configHealth() {
  let raw
  try {
    raw = fs.readFileSync(configPath, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return { ok: true, exists: false, file: configPath, error: '', code: '', hint: '' }
    }
    return {
      ok: false, exists: true, file: configPath, code: 'CONFIG_READ_FAILED',
      error: String(error?.message || error).slice(0, 300),
      hint: '读不了配置文件，已按「全部自动行为关闭」运行；检查文件权限/占用，或先在控制台设置页保存一次。',
    }
  }
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        ok: false, exists: true, file: configPath, code: 'CONFIG_NOT_OBJECT',
        error: '配置文件顶层不是对象',
        hint: '把 bili.config.json 改回 { ... } 的对象；已按「全部自动行为关闭」运行。',
      }
    }
    return { ok: true, exists: true, file: configPath, error: '', code: '', hint: '' }
  } catch (error) {
    return {
      ok: false, exists: true, file: configPath, code: 'CONFIG_PARSE_FAILED',
      error: String(error?.message || error).slice(0, 300),
      hint: '配置文件 JSON 解析失败，已按「全部自动行为关闭」运行；修好 JSON（或删掉该文件用默认值）后下一轮自动恢复。',
    }
  }
}

let cache = null
let cacheKey = ''
/**
 * 读取合并后的配置（按文件 mtime/size 缓存）。
 *
 * ⚠️ 2026-10-22：以前是"进程内永久缓存"，长驻的插件宿主改了设置也读不到新值。
 *   现在每次调用先 stat 一下（很便宜）；文件不变就用缓存，变了就重读。
 *   这样调度器/提示词里的额度、四类动态、分享上限都能"改完下一轮生效"。
 */
export function config() {
  let key = 'none'
  try {
    const stat = fs.statSync(configPath)
    key = `${stat.mtimeMs}:${stat.size}`
  } catch { /* 没有用户配置 */  /* 可忽略但留证：读取失败保持原行为 */ console.error('[swallow] 读取失败，已按原行为继续:', '') }
  if (cache && key === cacheKey) return cache
  const health = configHealth()
  let user = {}
  if (health.ok) {
    try { user = JSON.parse(fs.readFileSync(configPath, 'utf8')) } catch { /* 已由 configHealth 判过；这里保持默认 */  /* 可忽略但留证：解析失败保持原行为 */ console.error('[swallow] 解析失败，已按原行为继续:', '') }
  }
  if (!health.ok) {
    cache = { ...FAILSAFE }
    cache.__hasUserFile = true
    cache.__configError = health.error
    cache.__configCode = health.code
    cache.__configHint = health.hint
    cache.__configFailsafe = true
    cache.__configFile = configPath
    if (warnedParseError !== health.error) {
      warnedParseError = health.error
      try { console.error('[config] ' + health.code + '：' + health.error + ' —— ' + health.hint) } catch { /* 可忽略：原逻辑有意兜底 */ }
    }
  } else {
    cache = merge(DEFAULTS, user)
    cache.__hasUserFile = Object.keys(user).length > 0
    cache.__configError = ''
    cache.__configCode = ''
    cache.__configHint = ''
    cache.__configFailsafe = false
    cache.__configFile = configPath
    warnedParseError = ''
  }
  // 模式叠加：摸鱼模式要「醒几次」临时抬上去。写法上是覆盖读取结果，
  // 磁盘上的 bili.config.json 一个字都不动（面板的“她每天做什么”看到的仍是原值）。
  // 2026-11-22 主人：视频目标 / 好友爱看恢复平常值 → 这两个键不再出现在 idle 的覆盖里。
  // ★只把**有值**的键并进去：写成 `{ videoTargetPerDay: lim.videoTargetPerDay }` 时
  //   lim 里没有这个键，merge 会拿 undefined 盖掉配置值（PITFALLS #314）。
  let mode = 'normal'
  try { mode = currentRunMode({ config: user }).mode } catch { /* 读不到状态就按正常模式 */  /* 可忽略：原逻辑有意兜底 */ }
  if (mode !== 'normal' && !process.env.STELLAR_NO_MODE_LIMITS) {
    const lim = modeLimits(mode)
    const over = {}
    const night = {}
    if (lim.videoTargetPerDay != null) night.videoTargetPerDay = lim.videoTargetPerDay
    if (lim.maxWakesPerDay != null) night.maxWakesPerDay = lim.maxWakesPerDay
    if (lim.minGapMin != null) night.minGapMin = lim.minGapMin
    if (Object.keys(night).length) over.night = night
    if (lim.qzonePublicSeen != null) over.qzone = { public: { seenTarget: lim.qzonePublicSeen } }
    if (Object.keys(over).length) cache = merge(cache, over)
  }
  cache.__runMode = mode
  cacheKey = key + '|' + mode
  return cache
}
