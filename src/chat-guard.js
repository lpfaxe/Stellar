// 聊天限制（socialV2.chatGuard）的纯逻辑：不碰网络、不读写文件，方便单测。
//
// 背景（2026-12-05）：主人临时把 Cetus（2700564690）放进白名单做测试，
// 两个 bot 开始互相秒回，30 条消息、每条几秒内回一条，直到主人手动停用。
// 原有限频只拦群聊：私聊 reason=private 属于 directWake，
// tokenGuard.directBypassGap/directBypassDay 一开就绕过了 maxWakePerMinute/Hour，
// 只剩每日花费兜底（¥1/人/天），拦不住这种「一条几厘钱、几十条」的循环。
//
// 这个模块只回答一件事：这条新消息现在该不该叫醒她。规则：
//   · 主人会话永不放行拦截（exempt）；
//   · botPeers 里的账号（另一只 AI）每小时最多 botMaxRepliesPerHour 次，
//     且两次之间至少隔 botMinGapMs（快速互呛在第二句就被掐断）；
//   · 其它会话每小时 maxRepliesPerHour、每天 maxRepliesPerDay（本地自然日）。
// 被拦时消息仍留在未读里，不会丢；下一条被允许的消息会带着它们一起醒。

export const DEFAULT_CHAT_GUARD = Object.freeze({
  enabled: true,
  maxRepliesPerHour: 40,
  maxRepliesPerDay: 200,
  botPeers: [],
  botMaxRepliesPerHour: 3,
  botMinGapMs: 120000,
});

function clampInt(value, fallback, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function boolOr(value, fallback) {
  return typeof value === 'boolean' ? value : fallback;
}

/** config.json 是手改的，字段可能缺失/写错类型；统一收敛成完整配置。 */
export function normalizeChatGuard(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const peers = Array.isArray(source.botPeers) ? source.botPeers : [];
  return {
    enabled: boolOr(source.enabled, DEFAULT_CHAT_GUARD.enabled),
    maxRepliesPerHour: clampInt(source.maxRepliesPerHour, DEFAULT_CHAT_GUARD.maxRepliesPerHour, 1, 1000),
    maxRepliesPerDay: clampInt(source.maxRepliesPerDay, DEFAULT_CHAT_GUARD.maxRepliesPerDay, 1, 10000),
    // QQ 号按字符串比，避免 2700564690 与 "2700564690" 被当成两个账号。
    botPeers: peers.map((v) => String(v || '').trim()).filter(Boolean),
    botMaxRepliesPerHour: clampInt(source.botMaxRepliesPerHour, DEFAULT_CHAT_GUARD.botMaxRepliesPerHour, 1, 100),
    botMinGapMs: clampInt(source.botMinGapMs, DEFAULT_CHAT_GUARD.botMinGapMs, 0, 3600000),
  };
}

function localDayStart(now) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/**
 * 判断一次唤醒是否被聊天限制拦住。
 *
 * @param {object} opts
 * @param {string} [opts.key]     会话 key（private:<uin> / group:<gid>），仅用于日志
 * @param {string} [opts.uin]     对方 QQ 号；缺省时从 private: key 里取
 * @param {number[]} [opts.times] 最近唤醒时间线（桥接用 st.wakeTimes）
 * @param {number} [opts.now]
 * @param {object} [opts.guard]   原始 chatGuard 配置
 * @param {boolean} [opts.exempt] 主人会话传 true，直接放行
 * @returns {{allowed:boolean, code?:string, error?:string, hint?:string,
 *            hourCount:number, dayCount:number, retryAfterMs?:number}}
 */
export function evaluateChatGuard(opts = {}) {
  const now = Number(opts.now) || Date.now();
  const guard = normalizeChatGuard(opts.guard);
  const key = String(opts.key || '');
  const uin = String(opts.uin || (key.startsWith('private:') ? key.slice('private:'.length) : ''));
  const times = (Array.isArray(opts.times) ? opts.times : [])
    .map((t) => Number(t))
    .filter((t) => Number.isFinite(t) && t > 0);
  const dayStart = localDayStart(now);
  const dayTimes = times.filter((t) => t >= dayStart && t <= now);
  const hourTimes = times.filter((t) => t > now - 3600000 && t <= now);
  const base = { allowed: true, hourCount: hourTimes.length, dayCount: dayTimes.length };

  if (opts.exempt === true || guard.enabled === false) return base;

  const botPeer = guard.botPeers.includes(uin);
  if (botPeer) {
    if (hourTimes.length >= guard.botMaxRepliesPerHour) {
      const oldest = hourTimes[hourTimes.length - guard.botMaxRepliesPerHour];
      return Object.assign({}, base, {
        allowed: false,
        code: 'chat_guard.bot_hour_limit',
        error: '对方是 AI 账号 ' + uin + '：本小时已自动回应 ' + hourTimes.length + ' 次（上限 ' + guard.botMaxRepliesPerHour + ' 次）',
        hint: '消息已保留在未读；等额度恢复后随下一条消息一起处理。要立刻对话，请主人用自己的账号发。',
        retryAfterMs: Math.max(1000, oldest + 3600000 - now),
      });
    }
    if (guard.botMinGapMs > 0 && hourTimes.length > 0) {
      const last = Math.max.apply(null, hourTimes);
      if (now - last < guard.botMinGapMs) {
        return Object.assign({}, base, {
          allowed: false,
          code: 'chat_guard.bot_min_gap',
          error: '对方是 AI 账号 ' + uin + '：距上次回应不足 ' + Math.round(guard.botMinGapMs / 1000) + ' 秒，先不接',
          hint: '这条消息已保留在未读；两条 AI 秒回会无限互呛，至少隔开后再接。主人找她用主人自己的账号即可。',
          retryAfterMs: Math.max(1000, last + guard.botMinGapMs - now),
        });
      }
    }
  }

  if (hourTimes.length >= guard.maxRepliesPerHour) {
    const oldest = hourTimes[hourTimes.length - guard.maxRepliesPerHour];
    return Object.assign({}, base, {
      allowed: false,
      code: 'chat_guard.hour_limit',
      error: '本会话一小时已醒 ' + hourTimes.length + ' 次（上限 ' + guard.maxRepliesPerHour + ' 次）',
      hint: '消息留在未读，不会丢；等这一小时过去后再处理。确实急事请主人直接找她。',
      retryAfterMs: Math.max(1000, oldest + 3600000 - now),
    });
  }
  if (dayTimes.length >= guard.maxRepliesPerDay) {
    return Object.assign({}, base, {
      allowed: false,
      code: 'chat_guard.day_limit',
      error: '本会话今天已醒 ' + dayTimes.length + ' 次（上限 ' + guard.maxRepliesPerDay + ' 次）',
      hint: '今天这个会话先停；消息留在未读。明天额度恢复后再接。',
      retryAfterMs: Math.max(1000, dayStart + 86400000 - now),
    });
  }
  return base;
}

/** 一句话描述当前限制，给控制台/日志用。 */
export function chatGuardSummary(raw) {
  const g = normalizeChatGuard(raw);
  if (!g.enabled) return '聊天限制：已关闭';
  const bots = g.botPeers.length
    ? '；AI 账号 ' + g.botPeers.join('/') + ' 每小时最多 ' + g.botMaxRepliesPerHour + ' 次、间隔 ≥' + Math.round(g.botMinGapMs / 1000) + 's'
    : '';
  return '聊天限制：每会话 ' + g.maxRepliesPerHour + ' 次/小时、' + g.maxRepliesPerDay + ' 次/天' + bots;
}
