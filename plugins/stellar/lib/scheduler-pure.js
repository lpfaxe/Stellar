/**
 * 调度器纯函数（2026-12-11 P2-2）。
 *
 * 为什么单独拆出来：scheduler.js 有 2500+ 行、每个 tick 都在跑，但「该不该醒」和
 * 「提示词固定前缀」这两段以前只能靠读源码确认。这里只收普通值，不读配置、不碰 fs、
 * 不发请求，单测可以直接覆盖正常/最低模式/能力关闭/错窗/空数据。
 */

/**
 * 一次 tick 的同步闸门。按 scheduler.js 原来的顺序：
 * waking 看门狗 → 运行模式 → B站生物钟能力 → 会话控制器 → 峰时 → 交给额度检查。
 * 额度检查是 async，留在调用方，避免纯函数被 Promise 污染。
 *
 * @returns {{action:'busy'|'watchdog-reset'|'skip'|'check-budget', reason:string, stuckMinutes?:number}}
 */
export function wakeGate(input = {}) {
  const {
    waking, wakingSince, now, watchdogExpired,
    modeCanWake, biliNightEnabled, hasSessionController, peakBlocked,
  } = input
  if (waking) {
    if (!watchdogExpired) return { action: 'busy', reason: 'waking' }
    const elapsed = Number(now) - Number(wakingSince)
    const minutes = Number.isFinite(elapsed) ? Math.max(1, Math.round(elapsed / 60000)) : 1
    return { action: 'watchdog-reset', reason: 'watchdog', stuckMinutes: minutes }
  }
  if (!modeCanWake) return { action: 'skip', reason: 'mode' }
  if (!biliNightEnabled) return { action: 'skip', reason: 'capability' }
  if (!hasSessionController) return { action: 'skip', reason: 'session' }
  if (peakBlocked) return { action: 'skip', reason: 'peak' }
  return { action: 'check-budget', reason: '' }
}

/**
 * 当前 slot 该等、该记 missed，还是没它的事。
 * 只认 pending + 未 fired + end 已到；end 坏掉时宁可不动（与原逻辑的 NaN 比较一致）。
 *
 * @returns {{action:'none'|'wait'|'missed', reason:string}}
 */
export function slotOutcome(input = {}) {
  const { slot, fired, nowMin } = input
  if (!slot) return { action: 'none', reason: 'no-slot' }
  if (fired) return { action: 'none', reason: 'fired' }
  if (slot.status !== 'pending') return { action: 'none', reason: 'not-pending' }
  const end = Number(slot.end)
  const now = Number(nowMin)
  if (!Number.isFinite(end) || !Number.isFinite(now)) return { action: 'none', reason: 'bad-time' }
  if (end > now) return { action: 'wait', reason: 'not-due' }
  return { action: 'missed', reason: 'window-ended' }
}

/**
 * 唤醒提示词的固定前缀：身份 → 工具路径 → 启动测试提醒 → 沉默/分享 → 评论总闸 →
 * 「按 AGENTS 流程」与这一轮的硬规则。后续 1)~9) 步骤仍由 wakePrompt 拼。
 *
 * 输入全部是已算好的值（silence 也传进来），所以同一输入一定得到同一前缀；
 * 测试就能钉住「谁在前、谁在后、静默时不能出现评论硬规则」。
 */
export function renderWakeShell(input = {}) {
  const {
    atText = '', window: win = '', withinWindow = '',
    identity = [], tools = '',
    selftestPending = false, silence = [], shareChance = false,
    silent = false, commentOff = false,
  } = input
  const lines = [
    `【生物钟】你醒了 —— ${atText}${win ? `（窗口 ${win}${withinWindow ? ' · ' + withinWindow : ''}）` : ''}。`,
    '',
  ]
  if (identity.length) lines.push(...identity, '')
  if (tools) {
    lines.push(`［工具］所有命令都用这一条：\`${tools}\`（下面写 "bili.mjs" 的都指它）—— 别去别处找 ✗`, '')
  }
  lines.push(
    '［省 token］**只读命令用 `;` 串成一条 pwsh 一次跑完**：deps / status / feed / debrief / find / diary tail / comment-digest / quota status / watch-history / likes / fish-guard status 都算，',
    '   例：`node bili.mjs deps; node bili.mjs status`。写操作（--go 的评论、动态、收藏、分享、搭话）一次只跑一条，看完结果再决定下一条 ✗',
  )
  if (selftestPending) {
    lines.push(
      '',
      '【还没跑启动测试】先提醒主人跑一次：`node ~/.dsh/plugins/stellar/tools/bili.mjs selftest`',
      '  并告诉他两件事：① 你的会话在 工作区 → 未分组 里（不点开看不见）② 要给那个会话「完全访问」权限',
      '',
    )
  }
  lines.push(...silence)
  if (shareChance) {
    lines.push('🎲 这一趟可以留意一下：如果刷到特别好的视频，值得让人也瞧瞧 → 用 `stellar_bili_share` 发张卡片给熟人（每人每天 3 条）', '')
  }
  if (commentOff && !silent) {
    lines.push('⛔ **发评论/回复总闸已关闭（主人 2026-12-10 要求）：这一趟和以后都不要调用 comment / stellar_bili_comment，也不要“分享到评论区”。** 原本写评论的两步直接跳过；看评论、看视频、点赞、三连、发动态照常按下面流程做，别找绕过办法。')
  }
  lines.push('按 AGENTS.md 的「看的那晚」流程走一遍（不要等我说话，直接做）：')
  if (silent) {
    lines.push('⛔ **沉默逛 B 站已开启：本轮只看不说。** 只做 deps / feed / debrief / score / 日记；禁止评论、回复、搭话、发动态、分享、私信、弹幕；不要调用 comment / daily / share-dynamic / dynamic / dm / danmaku 的 --go。')
  } else if (commentOff) {
    lines.push('⭐ 本轮照常刷视频、三连、发动态，但**不发评论/回复**（总闸关着，评论那两步跳过就是对的）。')
  } else {
    lines.push('⭐ **本轮硬规则（2026-10-23 主人定）：至少发一条主动评论（见 4.7）；鱼群泛滥时强制聚拢，不许以“没有可聚拢鱼群”跳过；额度/冷却满了除外。**')
  }
  return lines
}
