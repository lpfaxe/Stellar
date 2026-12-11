// 工具描述符：name / description / input schema 的唯一来源。
// 由 2026-12-11 P1 迁移从 src/mcp-snowluma-safe.js 的 79 个 server.tool 注册抽取。
// 改工具说明或参数时改这里，再跑 `node scripts/gen-tools.mjs` 重新生成目录。
import { z } from 'zod';
import { EMOTION_LABELS } from '../sticker-semantics.js';

export const TOOL_DESCRIPTORS = {
  "qq_status": {
    name: "qq_status",
    description: "查询 QQ 机器人登录状态与账号信息（只读）。",
    input: {}
  },
  "qq_list_groups": {
    name: "qq_list_groups",
    description: "列出机器人所在的全部 QQ 群（只读）：群号、群名。",
    input: {}
  },
  "qq_get_group_members": {
    name: "qq_get_group_members",
    description: "列出指定群的成员列表（只读）：QQ 号、昵称、群名片。",
    input: { groupId: z.union([z.number(), z.string()]).describe('群号') }
  },
  "qq_get_group_history": {
    name: "qq_get_group_history",
    description: "获取指定群的最近消息历史（只读）。messageSeq 可选：从该消息序号往前取。注意：是否可用取决于 SnowLuma 是否实现 get_group_msg_history。",
    input: { groupId: z.union([z.number(), z.string()]).describe('群号'), messageSeq: z.number().optional().describe('起始消息序号（可选）') }
  },
  "qq_send_group_message": {
    name: "qq_send_group_message",
    description: "向指定 QQ 群发送一条纯文本消息；如需引用某条消息，可传 replyToMessageId（非零整数，可为负数），可先用 qq_get_message_detail 查询。二代模式（reserved2）下这是可用的发送工具之一，但优先使用 qq_send_message；reserved2 下调用时必须携带会话令牌 token，否则会被拒绝。不要在发送后输出“已发送”类汇报。目标群必须命中系统白名单（config.json 的 allow.groups），否则拒绝。",
    input: {
    groupId: z.union([z.number(), z.string()]).describe('群号（必须在白名单内）'),
    message: z.string().describe('消息文本，纯文本，不要用 Markdown 或 CQ 码'),
    replyToMessageId: z.union([z.number(), z.string()]).optional().describe('要引用/回复的消息 id（非零整数，可为负数，可选）'),
    token: z.string().optional().describe('二代会话令牌（reserved2 模式下必填；closed-agent 模式不需要）')
  }
  },
  "qq_send_private_message": {
    name: "qq_send_private_message",
    description: "向指定 QQ 好友发送一条私聊消息。若提供 replyToMessageId，会以 QQ 引用/回复形式发出（引用条 + 文本）。replyToMessageId 必须是非零整数消息 id（QQ 消息 id 可能为负数），可先用 qq_get_message_detail 查询。二代模式（reserved2）下这是可用的发送工具之一，但优先使用 qq_send_message；调用时必须携带会话令牌 token，否则会被拒绝。不要在发送后输出“已发送”类汇报。目标 QQ 必须命中系统白名单（config.json 的 allow.private），否则拒绝。",
    input: {
    userId: z.union([z.number(), z.string()]).describe('好友 QQ 号（必须在白名单内）'),
    message: z.string().describe('消息文本，纯文本，不要用 Markdown 或 CQ 码'),
    replyToMessageId: z.union([z.number(), z.string()]).optional().describe('要引用/回复的消息 id（非零整数，可为负数，可选）'),
    token: z.string().optional().describe('二代会话令牌（reserved2 模式下必填；closed-agent 模式不需要）')
  }
  },
  "qq_get_prompt": {
    name: "qq_get_prompt",
    description: "查看当前二代仿真模式的提示词/角色/推荐值/可用工具/当前唤醒配置（只读）。",
    input: {
    key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
    token: z.string().optional().describe('会话令牌（见唤醒提示中的【会话令牌】）；实在没有可不传，桥接会在该会话正在唤醒回合时按 key 兜底'),
    mode: z.enum(['tone', 'full']).optional().describe('默认群聊 tone（只语气/场景/日常），私聊 full；需要完整核心时显式传 full'),
    sections: z.array(z.enum(['role', 'wake', 'memory', 'stickers', 'slang', 'closure', 'voices'])).optional().describe('默认 role/wake/memory；需要表情/黑话/收尾/语音库时显式加'),
  }
  },
  "qq_get_context_snapshot": {
    name: "qq_get_context_snapshot",
    description: "一次读取会话上下文：未读 + 最近 + 会话状态 + 活跃成员。默认只返回最近少量摘要，带 truncated/refs；需要精确正文再用 qq_get_message_detail。避免连续调用 unread/recent/social/activeMembers。",
    input: {
    key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
    token: z.string().optional().describe('会话令牌（见唤醒提示中的【会话令牌】）；实在没有可不传，桥接会在该会话正在唤醒回合时按 key 兜底'),
    include: z.array(z.enum(['unread', 'recent', 'social', 'activeMembers'])).optional().describe('默认四类都取；只取需要的可减少结果'),
    unreadLimit: z.number().int().min(1).max(100).optional().describe('未读最多返回条数，默认 12'),
    recentLimit: z.number().int().min(1).max(100).optional().describe('最近消息最多返回条数，默认 10'),
    afterSeq: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional().describe('只取本地 seq 大于该水位的未读；用于补读'),
    textChars: z.number().int().min(40).max(2000).optional().describe('每条正文最多字符，默认 200'),
  }
  },
  "qq_reply_and_finish": {
    name: "qq_reply_and_finish",
    description: "一次做完「回话 + 收尾」（2026-11-04 复合工具）：发完消息顺手把这段对话收掉，省掉单独调 qq_close_conversation 的那一步（少一步就少付一遍上下文）。适合：你回完这句就该结束的情况（对方说完收尾语、话题闭环、道别）。还在聊、要等对方补充时不要用它，改用 qq_send_message。对方明确在提问/求助时先用 qq_send_message 回完，桥接也会拒绝这种收尾。",
    input: {
    key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
    token: z.string().optional().describe('会话令牌（见唤醒提示中的【会话令牌】）；实在没有可以不传，桥接会按 key 认「这个会话此刻正在跑的那一轮」，但只在它正醒着时有效'),
    messages: z.union([z.array(z.string()).min(1), z.string()]).describe('要发送的内容：字符串=一条，数组=多条（一次最多 8 条）'),
    summary: z.string().max(200).optional().describe('这次收在哪（一句话，给下次的自己看）'),
    nextOpening: z.string().max(120).optional().describe('下次可以怎么自然接（一句话，可选）'),
    throughSeq: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional().describe('已读水位，用已查看结果里的 readThroughSeq')
  }
  },
  "qq_social_state": {
    name: "qq_social_state",
    description: "查看指定会话的二代仿真状态：WakeConfig、未读数、上次唤醒原因、上次发言时间等（只读）。",
    input: { key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'), token: z.string().describe('会话令牌（见唤醒提示中的【会话令牌】）') }
  },
  "qq_mark_read": {
    name: "qq_mark_read",
    description: "将指定会话已查看的未读消息标记为已读。throughSeq 使用最近读取结果的 readThroughSeq，避免清除读取后才到达的新消息；省略 throughSeq 会按旧行为清空当前全部未读，因此推荐始终带上水位。注意：每次设置潜水/下一次唤醒前，桥接要求先用 qq_wait_for_messages(timeoutMs=300000) 完成一次沉睡前观察：5 分钟内没人说话可 mark_read 收尾沉睡；期间有人发新消息则先查看 newMessages，判断不需要你参与也可直接 mark_read 收尾；若你参与了回复，则下次想睡需重新等待观察窗口。",
    input: {
    key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
    token: z.string().describe('会话令牌（见唤醒提示中的【会话令牌】）'),
    throughSeq: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional().describe('本次确认已读的消息水位，使用已查看结果中的 readThroughSeq；不会清除更晚到达的消息')
  }
  },
  "qq_close_conversation": {
    name: "qq_close_conversation",
    description: "自然结束当前这段对话：不再发消息，只记下这次收在哪、下次可以怎么接。结束后仍保持唤醒（被 @/叫到/私聊/开新话题会照常醒），不是潜水，不需要沉睡前观察。适合：双方都已收尾、没有新内容、或你不想硬接一句。对方明确在提问/求助时不要用它逃避，先用 qq_send_message 回完；桥接也会直接拒绝。和 qq_mark_read 的区别：mark_read 只是划走消息，close 会留下结束点，让下次接得自然。不要每轮都收尾。这一轮如果还要再发最后一句话，改用 qq_reply_and_finish 一次做完（省一遍上下文），不要发了再单独 close。",
    input: {
    key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
    token: z.string().describe('会话令牌（见唤醒提示中的【会话令牌】）'),
    throughSeq: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional().describe('可同时确认已读水位：使用已查看结果中的 readThroughSeq；不传则只确认已经展示给你的那部分'),
    reason: z.enum(['natural', 'topic-done', 'explicit-end', 'busy', 'tired', 'other']).optional().describe('收尾原因：natural=自然收尾 / topic-done=话题聊完 / explicit-end=对方道别 / busy=各自去忙 / tired=聊累了 / other=其它'),
    summary: z.string().max(200).optional().describe('这次收在哪（一句话，给下次的自己看）'),
    nextOpening: z.string().max(120).optional().describe('下次可以怎么自然接（一句话，可选）')
  }
  },
  "qq_set_wake_config": {
    name: "qq_set_wake_config",
    description: "设置指定会话的二代唤醒配置：mode/无限期或有限时间/提前唤醒条件（@、名字、关键词、提问、拍一拍、概率、anyMessage、指定成员）。triggers.speakerIds 是可选的“指定群友发言唤醒”：填一个或多个群友 QQ 号后，只要其中任意一位在群里发言就会唤醒你；不设置则不启用。适合在等某个人回复、或某人反应慢怕错过时使用。triggers.poke 开启后，群里有人拍一拍（包括拍你或拍别人）会唤醒你。注意：每次设置潜水/下一次唤醒前需先用 qq_wait_for_messages(timeoutMs=300000) 完成一次沉睡前观察：5 分钟内没人说话可设置并沉睡；期间有人发新消息则先查看 newMessages，判断不需要你参与可直接设置并沉睡；若你参与了回复，则下次想睡需重新等待观察窗口。",
    input: {
    key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
    token: z.string().describe('会话令牌（见唤醒提示中的【会话令牌】）'),
    throughSeq: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional().describe('可同时确认已读：使用已查看结果中的 readThroughSeq，省去额外 qq_mark_read；不传则只设置唤醒配置。若 markRead 工具被关闭，该水位会被忽略，本工具只设置唤醒配置'),
    config: z.object({
      mode: z.enum(['diving', 'active']).optional().describe('diving=潜水，active=活跃（anyMessage 开启）'),
      infinite: z.boolean().optional().describe('true=无限期，只有条件命中才唤醒；false=有限时间'),
      sleepMs: z.number().optional().describe('有限潜水毫秒数（从当前时间起算）'),
      sleepUntil: z.string().optional().describe('有限潜水截止时间 ISO 字符串，优先级高于 sleepMs'),
      triggers: z.object({
        atMention: z.boolean().optional().describe('被 @ 或引用自己时唤醒'),
        nameMention: z.boolean().optional().describe('被叫名字/昵称时唤醒'),
        speakerIds: z.array(z.union([z.number(), z.string()])).max(20).optional().describe('指定群友 QQ 号数组：这些群友中任意一位发言时唤醒（可选，最多 20 个，不设置则不启用；私聊不适用，设置会被桥接清除；可从 qq_get_active_members / qq_get_group_members / qq_get_message_detail 的 userId/user_id 获取）'),
        keywords: z.array(z.string()).optional().describe('出现任意关键词时唤醒'),
        question: z.boolean().optional().describe('被直接提问/点名挑战时唤醒'),
        poke: z.boolean().optional().describe('有人拍一拍时唤醒（群聊包括拍你和拍别人，私聊为对方拍你）'),
        anyMessage: z.boolean().optional().describe('任意新消息都唤醒（活跃模式）'),
        probability: z.number().optional().describe('普通消息按该概率随机唤醒（0~1）')
      }).optional(),
      batchWindowMs: z.number().optional().describe('多条消息合并唤醒窗口（毫秒，>=1000）')
    }).describe('要设置的唤醒配置，缺省字段保留原值')
  }
  },
  "qq_send_message": {
    name: "qq_send_message",
    description: "统一发送工具：可发一条或多条，可引用某条消息，可自定义/按字数计算条间时间差。二代仿真模式专用。注意：字符串=一条消息，数组=多条消息；每个字符串内部不要用空格分隔中文短句，需要多条请用数组元素；每条消息要读起来完整，不要把同一句话拆到两条里。一次最多 8 条（数组按条数算，桥接硬拦）；内容太长先总结/挑重点，不要拆成 10 条刷屏。只有以下情况才需要传 replyToMessageId 引用：① 你这条消息指向的人或消息并非最新一条别人的消息（也就是你在回更早的某条）；② 你连续几句话里不同消息指代的是不同的消息或不同的人。其他情况（上下文唯一、刚在接同一条最新消息）不要引用，别让对方猜，也别为了用工具而用。说完这轮就结束时，优先用 qq_reply_and_finish 一步收掉（少一步少付一遍上下文）。",
    input: {
    key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
    token: z.string().optional().describe('会话令牌（见唤醒提示中的【会话令牌】）；实在没有可以不传，桥接会按 key 认「这个会话此刻正在跑的那一轮」，但只在它正醒着时有效'),
    messages: z.union([z.string(), z.array(z.string()).min(1)]).describe('要发送的内容：字符串=一条；数组=分多条'),
    replyToMessageId: z.union([z.number(), z.string()]).optional().describe('要引用/回复的消息 id（非零整数，可为负数，可选）'),
    atUserId: z.union([z.number(), z.string()]).optional().describe('要 @ 的群成员 QQ 号（群聊中用于点名某个人；与引用二选一即可，不要滥用）'),
    gapMode: z.enum(['auto', 'fixed', 'byLength']).optional().describe('auto=桥接随机；fixed=固定间隔；byLength=按字数计算'),
    gapMs: z.number().optional().describe('fixed 模式下的统一间隔（毫秒）'),
    gaps: z.array(z.number()).optional().describe('fixed 模式下逐条间隔（长度=条数-1）')
  }
  },
  "qq_send_image": {
    name: "qq_send_image",
    description: "在聊天里发一张图片（照片/画作/截图，不是表情包；表情包用 qq_send_sticker）。imagePath 可以是本地文件路径、http(s) 链接，或 base64://…；image_generate 生成后直接把它返回的路径原样传进来即可。可选 caption 会作为图片前面的一条文字气泡发出去（想配一句说明时用）；不传就只发图片。只支持 PNG/JPEG/GIF/WebP，单张默认上限 8MB。注意：发之前先确认这图是该发在聊天里的——纯文字用 qq_send_message，发 QQ 空间动态用 stellar_qzone_post。",
    input: {
      key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
      token: z.string().describe('会话令牌（见唤醒提示中的【会话令牌】）'),
      imagePath: z.string().describe('图片路径/URL/base64（image_generate 返回的路径可直接用）'),
      caption: z.string().optional().describe('可选配文：会作为图片前的一条文字气泡发出去'),
      replyToMessageId: z.union([z.number(), z.string()]).optional().describe('要引用/回复的消息 id（非零整数，可为负数，可选）')
    }
  },
  "qq_send_voice": {
    name: "qq_send_voice",
    description: "在聊天里发一条 QQ 语音（把 text 念出来，语音旁边会补一条同样文字的记录）。只在主人明确要听声音、或一句话更适合说出来时用；一次不超过 120 字（约 28 秒），别每条都发，别把路径/密钥/长段落念出来。失败就改用 qq_send_message 回文字，不要重试同一条。",
    input: {
      key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
      token: z.string().describe('会话令牌（见唤醒提示中的【会话令牌】）'),
      text: z.string().describe('要念出来的话，不超过 120 字；只写要说的话，不要写路径或说明'),
      replyToMessageId: z.union([z.number(), z.string()]).optional().describe('要引用/回复的消息 id（非零整数，可为负数，可选）')
    }
  },
  "qq_send_poke": {
    name: "qq_send_poke",
    description: "发送 QQ 拍一拍（群聊/私聊）。适合用“戳一下”代替一句废话、提醒对方、自然回应别人的拍一拍，或偶尔主动戳一下正在聊的人/熟人——这样更拟真；但别频繁，真人不会一直戳人。群聊必须传 targetUserId（要拍的群友 QQ 号，可从 qq_get_active_members / qq_get_message_detail 的 userId 获取）；私聊可不传 targetUserId（默认拍当前私聊对象）。reserved2 下必须携带会话令牌 token，发送会受桥接白名单与发送频率限制。",
    input: {
      key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
      token: z.string().describe('会话令牌（见唤醒提示中的【会话令牌】）'),
      targetUserId: z.union([z.number(), z.string()]).optional().describe('要拍的群友 QQ 号（群聊必填；私聊可选）')
    }
  },
  "qq_now": {
    name: "qq_now",
    description: "只读时钟：返回现在几点。没有参数。结果里有本地时间（北京时间）、日期、星期、昨天/前天是几号、UTC 偏移。拿不准「现在」或用户问几点/今天几号/星期几时用它；它只读，不发消息也不花钱。",
    input: {}
  },
  "qq_wait_for_messages": {
    name: "qq_wait_for_messages",
    description: "等待分两种用途。首答前已读消息、只想确认有没有补充：用 purpose=\"reply\"，按最后来信时间补足 quietMs 静默，已安静足够就立即返回；读取/思考时新到的消息（含本轮开始后、调用前到的）也会返回，新消息重算静默。timeoutMs 是最长预算，不要求等满；预算到但 quiet=false 不代表对方已说完。此用途绝不代替沉睡前观察。等对方继续说、等回复或睡前观察：用默认 purpose=\"messages\"；已有本轮没看过的消息会立即返回，没有才等新消息，收到后才按 quietMs 等静默，没有新消息会等到 timeoutMs，单传 quietMs 不会缩短总等待。静默下限由后台配置，默认 10000ms。直接看 newMessages、unreadCount 和 readThroughSeq，返回消息无需重复查询；仍有未展示未读才补读。决定潜水/收尾时才用默认用途加 timeoutMs=300000 完成沉睡前观察，不能把 5 分钟观察放在首答之前；短等待不能代替。全程无人说话返回 preSleepWaitSatisfied=true；观察期间来了新消息返回 preSleepWaitObserved=true，读后不需参与可收尾，参与回复则下次收尾重新观察。preSleepWaitRemainingMs 仅供准备收尾时参考。积压消息按配置有界交付（默认最多 20 条/4000 字）；超出部分用 foldedCount/foldedPreview 标记，不要要求一次性倒出全部历史。",
    input: {
    key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
    token: z.string().optional().describe('会话令牌（见唤醒提示中的【会话令牌】）；实在没有可不传，桥接会在该会话正在唤醒回合时按 key 兜底'),
    purpose: z.enum(['messages', 'reply']).optional().describe('默认 messages：等新消息/回复/睡前观察；reply：回复前短静默，计入最后来信后已过去的时间，绝不授予睡前观察资格'),
    timeoutMs: z.number().optional().describe('等待预算毫秒数，默认 30000、最大 600000；reply 达到静默即返回，不必等满；沉睡前观察用 messages 并传 300000'),
    minNewMessages: z.number().optional().describe('仅 messages 用途：至少等到多少条新消息才进入静默窗口，默认 1；reply 用途会忽略它'),
    quietMs: z.number().optional().describe('静默窗口毫秒数，建议 10000~12000；reply 从最后来信开始计时，messages 只在等到新消息后计时；后台默认至少 10000')
  }
  },
  "qq_report_feedback": {
    name: "qq_report_feedback",
    description: "向控制台/管理端反馈 AI 遇到的问题、困惑或需要管理员介入的情况。",
    input: {
    key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
    token: z.string().describe('会话令牌（见唤醒提示中的【会话令牌】）'),
    level: z.enum(['info', 'warning', 'error']).optional().describe('反馈级别，默认 info'),
    message: z.string().describe('反馈内容')
  }
  },
  "qq_get_my_recent_messages": {
    name: "qq_get_my_recent_messages",
    description: "查看自己最近发过的消息（只读），避免重复/保持人设。",
    input: {
    key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
    token: z.string().describe('会话令牌（见唤醒提示中的【会话令牌】）'),
    limit: z.number().optional().describe('最多返回条数，默认 10，最大 50')
  }
  },
  "qq_get_message_detail": {
    name: "qq_get_message_detail",
    description: "按 message_id / 本地 seq 查看单条消息的发送者、引用信息与正文（只读）。注意：正文最多返回 200 字符，textTruncated=true 表示被截断，这里不是读取长消息全文的入口。",
    input: {
    key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
    token: z.string().describe('会话令牌（见唤醒提示中的【会话令牌】）'),
    messageId: z.union([z.number(), z.string()]).describe('要查看的消息 id（QQ 消息 id 可能为负数）')
  }
  },
  "qq_get_active_members": {
    name: "qq_get_active_members",
    description: "查看最近活跃成员列表（只读），帮助判断话题参与者。",
    input: {
    key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
    token: z.string().describe('会话令牌（见唤醒提示中的【会话令牌】）'),
    limit: z.number().optional().describe('最多返回人数，默认 10，最大 20')
  }
  },
  "qq_memory_append": {
    name: "qq_memory_append",
    description: "记录一条轻量记忆：activeTopic=进行中的话题；pendingThought=你想说但还没说的话；memberImpression=对某位群友的印象。记忆会持久化，并在后续唤醒/qq_get_prompt 中自动出现。",
    input: {
    key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
    token: z.string().describe('会话令牌（见唤醒提示中的【会话令牌】）'),
    category: z.enum(['activeTopic', 'pendingThought', 'memberImpression']).describe('记忆类别'),
    content: z.string().describe('记忆内容，例如话题、想说的话、对某人的印象标签'),
    extra: z.object({
      target: z.string().optional().describe('memberImpression 时的群友名字/昵称'),
      participants: z.array(z.string()).optional().describe('activeTopic 的参与者列表'),
      pendingQuestion: z.string().optional().describe('activeTopic 里还没问出口的问题'),
      motivation: z.string().optional().describe('pendingThought 的动机，如 curiosity/sociability'),
      expiresAtMs: z.number().optional().describe('pendingThought 过期毫秒数，默认 2 小时')
    }).optional().describe('附加信息')
  }
  },
  "qq_memory_query": {
    name: "qq_memory_query",
    description: "查看当前会话的轻量记忆：进行中的话题、你想说但还没说的话、对群友的印象（只读）。",
    input: {
    key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
    token: z.string().describe('会话令牌（见唤醒提示中的【会话令牌】）'),
    category: z.enum(['activeTopic', 'pendingThought', 'memberImpression']).optional().describe('可选：只看某一类记忆')
  }
  },
  "qq_memory_remove": {
    name: "qq_memory_remove",
    description: "删除一条轻量记忆：activeTopic/pendingThought 用 content 匹配原文删除；memberImpression 用 target 参数指定群友名字删除。",
    input: {
    key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
    token: z.string().describe('会话令牌（见唤醒提示中的【会话令牌】）'),
    category: z.enum(['activeTopic', 'pendingThought', 'memberImpression']).describe('记忆类别'),
    content: z.string().optional().describe('要删除的话题/想法原文（memberImpression 不需要）'),
    target: z.string().optional().describe('memberImpression 时要删除的群友名字')
  }
  },
  "qq_memory_clear": {
    name: "qq_memory_clear",
    description: "清空轻量记忆：不传 category 清空全部；传 activeTopic/pendingThought/memberImpression 只清空对应类别。",
    input: {
    key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
    token: z.string().describe('会话令牌（见唤醒提示中的【会话令牌】）'),
    category: z.enum(['activeTopic', 'pendingThought', 'memberImpression']).optional().describe('要清空的类别，缺省清空全部')
  }
  },
  "qq_slang_query": {
    name: "qq_slang_query",
    description: "查看当前已确认的群聊黑话/梗/网络表达（只读）。返回已确认词条列表和格式化黑话表；遇到不熟悉的词可先查这里，再决定是否搜索/使用。",
    input: {
    key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
    token: z.string().min(1).describe('会话令牌（见唤醒提示中的【会话令牌】）'),
    q: z.string().optional().describe('可选搜索词，按词条/含义/用法/示例过滤')
  }
  },
  "qq_slang_submit": {
    name: "qq_slang_submit",
    description: "把你在群里经常看到但不确定含义/用法的陌生词、黑话、梗或网络表达提交给管理员筛选。提交后进入候选库，管理员确认后会被写入黑话提示词，成为你后续可查询和使用的记忆。",
    input: {
    key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
    token: z.string().describe('会话令牌（见唤醒提示中的【会话令牌】）'),
    content: z.string().describe('要提交的陌生词/黑话/梗（最多 50 字）'),
    context: z.string().optional().describe('可选：你是在什么语境/哪条消息里看到的，帮助管理员判断')
  }
  },
  "qq_get_message_images": {
    name: "qq_get_message_images",
    description: "获取指定 QQ 消息中的图片/表情，并直接以图像内容返回给模型（视觉模型可“看懂”）。当消息文本里出现 [图片]、[表情] 或 hasMedia=true 时调用。支持一条消息里的多张图片/表情；二代模式下必须携带会话令牌。看图时先认人再聊内容：图里如果出现你自己的账号、主页、资料卡、头像或动态，那就是你自己，先认出来再说，别当成别人的页面。",
    input: {
      key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
      messageId: z.union([z.number(), z.string()]).describe('要查看的消息 id（QQ 消息 id 可为负数；二代也可用本地 seq）'),
      token: z.string().optional().describe('二代会话令牌（reserved2 下必填，见唤醒提示中的【会话令牌】）')
    }
  },
  "qq_list_stickers": {
    name: "qq_list_stickers",
    description: "查看 QQ 账号上已收藏的表情包（自定义表情）列表：每条含编号 no（如 #03）、情绪分类 emotion/emotionLabel、内容描述 content、触发关键词 keywords，以及 emoji_id、备注 desc、本地笔记 localNote、标签 tags、使用次数。可用 query 按编号/情绪/内容/备注搜索（如 query=\"委屈\"）；缺情绪/内容的表情先用 qq_get_sticker_image 看图，再用 qq_sticker_note 补上。刚新增/删除表情后如需立即同步，请传 refresh=true。",
    input: {
      key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
      token: z.string().describe('会话令牌（见唤醒提示中的【会话令牌】）'),
      query: z.string().optional().describe('可选搜索词，按备注/本地笔记/标签/用法过滤'),
      count: z.number().optional().describe('最多返回条数，默认 48，受 socialV2.sticker.maxListCount 配置上限约束（当前通常 100）'),
      refresh: z.boolean().optional().describe('是否强制从 QQ 重新同步收藏表情，默认 false（走缓存）')
    }
  },
  "qq_get_sticker_image": {
    name: "qq_get_sticker_image",
    description: "获取指定收藏表情的图片内容并直接以图像返回给模型（视觉模型可“看懂”）。当 qq_list_stickers 返回的表情 desc/localNote 为空、或你想确认表情实际长什么样时调用。stickerId 可用 qq_list_stickers 返回的 id / md5 / url。",
    input: {
      key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
      token: z.string().describe('会话令牌（见唤醒提示中的【会话令牌】）'),
      stickerId: z.string().describe('表情标识：emoji_id / md5 / 图片 URL（来自 qq_list_stickers）')
    }
  },
  "qq_send_sticker": {
    name: "qq_send_sticker",
    description: "在指定会话发送一个 QQ 收藏表情包（自定义表情）。stickerId 直接写编号最省事（\"#03\" 或 \"3\"），也可以用 qq_list_stickers 返回的 id / md5 / url。按 id 发送时会原样重发收藏表情（动图仍是动图）；只有带 atUserId 时才退化成图片。注意：一条消息只能是一张表情，不能在同一气泡里附带文字；想说的话请先用 qq_send_message / qq_reply 作为单独气泡发送，再单独发这张表情。需要引用/点名时可用 replyToMessageId / atUserId（群聊）。真人偶尔用表情包很自然，但别刷屏。",
    input: {
      key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
      token: z.string().describe('会话令牌（见唤醒提示中的【会话令牌】）'),
      stickerId: z.string().describe('表情编号（"#03" / "3"，来自 qq_list_stickers 的 no），或 emoji_id / md5 / 图片 URL'),
      replyToMessageId: z.union([z.number(), z.string()]).optional().describe('要引用/回复的消息 id（非零整数，可为负数，可选）'),
      atUserId: z.union([z.number(), z.string()]).optional().describe('要 @ 的群成员 QQ 号（群聊中可选，私聊不可用）')
    }
  },
  "qq_collect_sticker": {
    name: "qq_collect_sticker",
    description: "收藏当前会话里别人发的一张表情/图片到你的 QQ 收藏表情，并可写一句简短备注（如“好图偷了，兄弟”）。收藏时**顺手标好情绪和内容**：emotion 选最接近的情绪类别，content 写一句图里是什么/什么时候用（如“抱着碗眼泪汪汪，委屈要饭”）。messageId 用 qq_get_message_detail / qq_get_my_recent_messages 返回的 messageId 或 seq。注意：不要频繁收藏，只在真的觉得有意思/好用/戳中你时才偷图；收藏后你可以在 qq_list_stickers 里看到并继续使用。",
    input: {
      key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
      token: z.string().describe('会话令牌（见唤醒提示中的【会话令牌】）'),
      messageId: z.string().describe('要收藏的那条消息的 messageId 或 seq（来自 qq_get_message_detail / qq_get_my_recent_messages）'),
      remark: z.string().optional().describe('简短备注，最多 20 字，例如“好图偷了，兄弟”'),
      emotion: z.enum(EMOTION_LABELS).optional().describe('情绪分类：看图判断最接近的一种（委屈/嘲讽/卖萌/摆烂/开心…）'),
      content: z.string().optional().describe('内容描述：一句话说清图里是什么、适合什么场景（最多 120 字）'),
      keywords: z.array(z.string()).optional().describe('触发关键词，如 ["抱碗","要饭","饿了"]，最多 8 个')
    }
  },
  "qq_get_self_image": {
    name: "qq_get_self_image",
    description: "查看你自己的默认 Q 版形象图片（DeepSeek 小鲸鱼形象）。当你被问“你长什么样/发张自拍/你是什么形象”时，可以调用这个工具看自己的样子；返回的图片会直接进入你的视觉上下文。",
    input: {
      key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
      token: z.string().describe('会话令牌（见唤醒提示中的【会话令牌】）')
    }
  },
  "qq_sticker_note": {
    name: "qq_sticker_note",
    description: "给一个收藏表情记录你自己的理解：情绪分类 emotion、内容描述 content、触发关键词 keywords、标签/用法。这是本地记忆，不会修改 QQ 账号的官方备注；适合看图后给没标注的表情补上语义，之后聊天时桥接会按情绪/内容相近自动推荐它。",
    input: {
      key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
      token: z.string().describe('会话令牌（见唤醒提示中的【会话令牌】）'),
      stickerId: z.string().describe('表情编号（"#03" / "3"）或 emoji_id / md5 / 图片 URL（来自 qq_list_stickers）'),
      note: z.string().optional().describe('你理解的表情含义/适合场景，最多 200 字'),
      tags: z.array(z.string()).optional().describe('可选标签，如 ["嘲讽","笑哭","怼人"]'),
      usage: z.string().optional().describe('可选用法说明，最多 200 字'),
      emotion: z.enum(EMOTION_LABELS).optional().describe('情绪分类（看图或看内容后选最接近的一种）'),
      content: z.string().optional().describe('内容描述：一句话说清图里是什么（最多 120 字）'),
      keywords: z.array(z.string()).optional().describe('触发关键词，最多 8 个')
    }
  },
  "qq_set_sticker_remark": {
    name: "qq_set_sticker_remark",
    description: "修改 QQ 账号里收藏表情的官方备注（desc）。这是写操作，会直接影响 QQ 账号的表情备注；仅在管理员明确允许（socialV2.tools.setStickerRemark=true）时可用。一般优先用 qq_sticker_note 记录自己的理解，不要随意改官方备注。",
    input: {
      key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
      token: z.string().describe('会话令牌（见唤醒提示中的【会话令牌】）'),
      stickerId: z.string().describe('表情标识：emoji_id / md5 / 图片 URL（来自 qq_list_stickers）'),
      remark: z.string().describe('新的表情备注，最多 50 字')
    }
  },
  "qq_get_forward_msg": {
    name: "qq_get_forward_msg",
    description: "查看当前会话中出现的合并转发消息/聊天记录内容（只读）。**这是 QQ 聊天记录，不是 B站/其他平台的内容**：返回里的 platform=QQ、source=forwarded-chat-record、notice 就是这个意思；里面可能是群友之间的旧对话，也可能包含你自己以前在别处说过的话，按聊天记录理解，不要当成「我在B站发过的东西」。当消息文本里出现 `[转发消息 id=...]`，或 `qq_get_unread_messages` / `qq_get_recent_messages` / `qq_get_message_detail` 返回的某条消息带 `forwardIds` / `hasForward: true` 时调用。只能查看当前会话确实收到过的转发消息 id，不能任意读取。返回内容会包含每条消息的 text、media（图片/表情元数据）与 nestedForwardIds；如果合并转发里有图片，工具会直接把最多 5 张图片以图像内容返回给视觉模型；如果里面有嵌套合并转发，会附带嵌套转发 id 和前几条预览，必要时可继续用本工具查看嵌套 id。",
    input: {
      key: z.string().describe('会话 key，格式 group:群号 或 private:QQ号'),
      token: z.string().describe('会话令牌（见唤醒提示中的【会话令牌】）'),
      id: z.string().describe('合并转发消息 id（来自消息里的 [转发消息 id=...] 或 forwardIds 数组）')
    }
  },
  "stellar_rules": {
    name: "stellar_rules",
    description: "查某一类工具的规矩（B 站/空间/生图/看图/抖音/日报/花钱/群聊/小镇）。不带 topic 返回目录。首次使用某类工具时规则会自动附在结果里，这里只是需要先看一眼或用完想复查时用。",
    input: {
    key: z.string().describe('当前会话 key，形如 private:<QQ> 或 group:<群号>；非主人只能读本会话转发里的文件'),
    token: z.string().optional().describe('会话令牌（唤醒提示/调度提示里【会话令牌】那一行的值原样传入；没有就不传）'),
    topic: z.string().optional().describe('bili / qzone / image / vision / douyin / report / cost / group / town')
  }
  },
  "stellar_qzone_post": {
    name: "stellar_qzone_post",
    description: "发一条 QQ 空间说说（机器人自己那个 QQ 号的空间）。主人私聊直接用；非主人带 go=true 时会自动转成「等主人审批」，不会立即发。用法：先不带 go 调一次（只演练，返回将要发送的正文/图片/权限），确认无误再带 go=true 真发。一天有条数上限。配图优先从「今天手边能用的图」里挑（stellar_image_pool action=list，B站封面/评论图都在池子里，跨天清空）—— 图真的贴合文案才配，没有就不配；也可以用 image_generate 刚生成的路径（相对路径会按工作区解析）。",
    input: {
    key: z.string().describe('当前会话 key，必须形如 private:<主人QQ>'),
    token: z.string().optional().describe('会话令牌（唤醒提示/调度提示里【会话令牌】那一行的值原样传入；没有就不传）'),
    text: z.string().describe('说说正文（不要写"AI生成"，不要贴主人隐私/地址/联系方式）'),
    imagePath: z.string().optional().describe('可选：配图路径（stellar_image_pool 里挑到的图路径 / image_generate 返回的路径 / generate/image 下的文件名）；没有贴合的图就别传'),
    right: z.union([z.number(), z.string()]).optional().describe('可见范围：1=所有人 4=好友（默认） 16=部分可见 64=仅自己 128=部分不可见'),
    go: z.boolean().optional().describe('不传或 false=只演练；true=真正发出去。确认要发才传 true')
  }
  },
  "stellar_bili_watch": {
    name: "stellar_bili_watch",
    description: "看 B 站视频链接（公开只读，主人和群友都能用，不进审批）。自动从任意分享文案/短链（b23.tv 会跟跳转）里抠出 BV 号，抓标题/简介/字幕/热评给她一份简报。主人发来 BV 号、b23.tv 或 bilibili.com 链接、或\"【标题】https://…\"整段文字时用它；默认不抽帧（快），要细看画面再传 frames=true（慢，会下载视频+ffmpeg 抽帧）。热评默认 8 条，主人说\"多看看评论\"就把 comments 调到 40~60（最多 80）；只想先扫评论区可以用更轻的 stellar_bili_comments。评论里的图（表情包/截图）默认不下载，传 images 才附上。注意：这是**只读分析**（抓标题/字幕/热评/抽帧），不会在 B 站观看历史里留下记录——B 站的历史要播放器真的报进度才算；主人问\"为什么看了没有历史\"就这么解释，别说接口坏了。返回值里带「5 分钟目录 + 字幕覆盖率」：**先看目录**，多数问题看目录就够了；真要问细节用 stellar_bili_find（只回 2~3 段带时间戳的原文），别为了一个数字重跑一遍 debrief，更别 read 字幕全文（那条动辄几千 token）。",
    input: {
    key: z.string().describe('当前会话 key（私聊 private:<QQ> 或群聊 group:<群号>）'),
    url: z.string().describe('B 站链接、b23.tv 短链、BV 号，或整段分享文案'),
    frames: z.boolean().optional().describe('是否抽帧看画面（默认 false，只读文字信息）'),
    comments: z.number().int().min(0).max(80).optional().describe('这次读几条热评：默认 8；主人说"多看看评论/多读几条"就给 40~60（最多 80，越多越费 token）'),
    images: z.number().int().min(0).max(6).optional().describe('热评里的图下载几张并附在结果里（默认 0=只看文字；想看她评论区那些表情包/截图就给 1~3，很费 token）'),
    sort: z.enum(['hot', 'new']).optional().describe('评论排序：hot=热度（默认），new=按时间最新')
  }
  },
  "stellar_bili_find": {
    name: "stellar_bili_find",
    description: "在**看过的** B 站视频字幕里按问题找答案（公开只读，不进审批）。先用 stellar_bili_watch 看过一次（它会建索引并打印 5 分钟目录），之后问细节就用这个：只回 2~3 段带时间戳的原文 + 「字幕覆盖到哪一段」，比重跑一遍 debrief 便宜一个数量级、比 read 字幕全文便宜两个数量级。带 q=问题；问「第几分钟讲了什么」用 at；只想要目录传 outline=true。返回值一定带覆盖率：没字幕的段就直说「这段没字幕，不能确定」，别拿弹幕/评论脑补成台词。只认 BV 号（b23.tv 短链先让 stellar_bili_watch 打开一次，它会给出 BV）。",
    input: {
    key: z.string().describe('当前会话 key（私聊 private:<QQ> 或群聊 group:<群号>）'),
    url: z.string().describe('BV 号，或含 BV 号的链接/分享文案'),
    q: z.string().optional().describe('要问的问题，例："这个快充头到底能充多快"'),
    at: z.string().optional().describe('看第几分钟那一段（"6:10" 或 "370"）'),
    limit: z.number().int().min(1).max(6).optional().describe('回几段，默认 3（越多越费 token）'),
    outline: z.boolean().optional().describe('只给目录（每 5 分钟一段的首句+末句），不要命中段')
  }
  },
  "stellar_douyin_watch": {
    name: "stellar_douyin_watch",
    description: "看抖音分享链接/文案（公开只读，主人和群友都能用，不进审批）。会开一个无头浏览器读抖音页面，抓文案/作者/粉丝数/发布时间/点赞评论数/热评，给她一份简报。主人发来「复制打开抖音…」那种分享文案、v.douyin.com 短链、douyin.com/video/… 链接时用它。**不下载视频、不抽帧**：只读文字，画面内容看不到——被问画面细节就直说没抽帧，只能按文案和评论判断。一次渲染约 40-60 秒，等它跑完再说话。",
    input: {
    key: z.string().describe('当前会话 key（私聊 private:<QQ> 或群聊 group:<群号>）'),
    url: z.string().describe('抖音链接或整段分享文案（含 https://v.douyin.com/… 即可）'),
    comments: z.number().int().min(0).max(20).optional().describe('要读几条热评，默认 5，0 = 不读评论')
  }
  },
  "stellar_bili_my": {
    name: "stellar_bili_my",
    description: "用主人自己的 B 站账号看（只读，只给主人用：key 必须是 private:<主人QQ>）。what 选看什么：account=账号概况、history=最近在看的视频、favorites=收藏夹、following=关注的人、updates=关注的人发了什么新视频、recommend=B站按这个号习惯推的首页。主人说\"用我的号看看B站\"\"我在看什么\"\"我的收藏\"\"我关注了谁\"\"首页给我推了啥\"时用它。",
    input: {
    key: z.string().describe('当前会话 key，必须形如 private:<主人QQ>'),
    token: z.string().optional().describe('会话令牌（唤醒提示/调度提示里【会话令牌】那一行的值原样传入；没有就不传）'),
    what: z.enum(['account', 'history', 'favorites', 'following', 'updates', 'recommend']).optional().describe('要看什么：account（默认）/history/favorites/following/updates/recommend'),
    limit: z.union([z.number(), z.string()]).optional().describe('条数，默认 10（following 20），最多 50')
  }
  },
  "stellar_bili_history": {
    name: "stellar_bili_history",
    description: "在主人自己的 B 站观看历史里找他看过的视频（只给主人用）。可以带关键词只找他看过的某个题材（q），也可以限定最近几天（days）。想看某个具体视频的正文内容，就把这里的 BV 号交给 stellar_bili_watch。",
    input: {
    key: z.string().describe('当前会话 key，必须形如 private:<主人QQ>'),
    token: z.string().optional().describe('会话令牌（唤醒提示/调度提示里【会话令牌】那一行的值原样传入；没有就不传）'),
    limit: z.union([z.number(), z.string()]).optional().describe('条数，默认 10，最多 30'),
    q: z.string().optional().describe('可选：只留标题/UP 名里含这个词的记录'),
    days: z.union([z.number(), z.string()]).optional().describe('可选：只看最近 N 天看过的')
  }
  },
  "stellar_bili_feed": {
    name: "stellar_bili_feed",
    description: "按**她自己的口味**选题：从 B 站的搜索/热门/排行/关注里挑几个她今天想看的视频（只读，不看她主人的号）。主人问\"你今天想看什么\"\"自己找点东西看\"时用它，挑好再用 stellar_bili_watch 看具体内容。",
    input: {
    key: z.string().describe('当前会话 key，必须形如 private:<主人QQ>'),
    token: z.string().optional().describe('会话令牌（唤醒提示/调度提示里【会话令牌】那一行的值原样传入；没有就不传）'),
    n: z.union([z.number(), z.string()]).optional().describe('要几个，默认 5，最多 15')
  }
  },
  "stellar_bili_post": {
    name: "stellar_bili_post",
    description: "在**她自己的 B 站号**上发一条动态。主人私聊直接用；非主人带 go=true 时转成「等主人审批」，不会立即发。带 imagePath 就是图文动态（jpg/png/gif），不带就是纯文字。默认只演练：先不带 go 调一次看正文/图片，确认无误再 go=true 真发。发动态有每日额度上限，被限额拦下就照脚本提示来，别换参数硬试。发完把动态 id 记下来，发错了可以用 stellar_bili_watch 那套脚本的 rm 撤（动态 id 见返回）。",
    input: {
    key: z.string().describe('当前会话 key，必须形如 private:<主人QQ>'),
    token: z.string().optional().describe('会话令牌（唤醒提示/调度提示里【会话令牌】那一行的值原样传入；没有就不传）'),
    text: z.string().describe('动态正文（她自己说话的语气；不要写"AI生成"，不要贴主人隐私）'),
    imagePath: z.string().optional().describe('可选：配图路径（image_generate 返回的路径原样传，或 generate/image 下的文件名）'),
    go: z.boolean().optional().describe('不传或 false=只演练；true=真正发出去')
  }
  },
  "stellar_bili_comment": {
    name: "stellar_bili_comment",
    description: "在 B 站视频下发一条评论。主人私聊直接用；非主人带 go=true 时转成「等主人审批」，不会立即发。默认只演练：先不带 go 调一次看正文和账号，确认无误再 go=true 真发。带 root+parent 就是回复那条评论的楼中楼（先用 stellar_bili_watch 拿热评里的评论 id）。有每日条数上限和「同一视频 60 分钟内不重复」的限制，被拦就照提示来，别换参数硬试。她用的是主人自己的 B 站号，话要像主人自己说，别自称 AI。主人关掉「发评论 / 回复」总闸时这个工具会直接拒绝，照提示去设置页开，不要换参数硬试。",
    input: {
    key: z.string().describe('当前会话 key，必须形如 private:<主人QQ>'),
    token: z.string().optional().describe('会话令牌（唤醒提示/调度提示里【会话令牌】那一行的值原样传入；没有就不传）'),
    bvid: z.string().optional().describe('视频 BV 号（推荐，aid 会自动查）'),
    oid: z.string().optional().describe('可选：稿件 aid（一般不用传，bvid 会自动查）'),
    message: z.string().describe('评论正文（不要写"AI生成"，不要贴主人隐私）'),
    root: z.string().optional().describe('回复楼中楼时：线程根评论 rpid'),
    parent: z.string().optional().describe('回复楼中楼时：要回复的那条评论 rpid'),
    go: z.boolean().optional().describe('不传或 false=只演练；true=真正发出去')
  }
  },
  "stellar_bili_comments": {
    name: "stellar_bili_comments",
    description: "只看一条 B 站视频的评论区（公开只读，主人和群友都能用，不进审批）。比 stellar_bili_watch 轻：不抓字幕/弹幕、不抽帧、不下载视频，几秒就能给她几十条评论，每条带点赞数/回复数/rpid；想连楼中楼一起看就传 replies。评论区里的图（表情包/截图）默认不下载，传 images 才会把图附在结果里让她看见 —— 想吐槽/接梗时先看两眼图。主人说\"多看几条评论\"\"评论区都在说什么\"\"再往下翻翻\"时用它（n 给 40~60）；要搞懂视频本身还是用 stellar_bili_watch。返回里的 rpid 就是评论 id，想搭话时交给 stellar_bili_comment 的 root/parent。",
    input: {
    key: z.string().describe('当前会话 key（私聊 private:<QQ> 或群聊 group:<群号>）'),
    url: z.string().describe('B 站链接、b23.tv 短链、BV 号或 av 号'),
    n: z.number().int().min(1).max(80).optional().describe('要读几条评论，默认 30，最多 80（越多越费 token，40~60 一般够）'),
    sort: z.enum(['hot', 'new']).optional().describe('hot=按热度（默认）/ new=按时间最新'),
    replies: z.number().int().min(0).max(5).optional().describe('每条主评论再带几条楼中楼回复，默认 0（想看清争论就给 2~3）'),
    images: z.number().int().min(0).max(6).optional().describe('评论里的图下载几张并附在结果里（默认 0=只看文字；想看图给 1~3，很费 token）')
  }
  },
  "stellar_spill_read": {
    name: "stellar_spill_read",
    description: "主人专用：分段读取被落盘的超长工具结果（网页/搜索结果）。只允许读 spill 目录里的文件；offset 是字符偏移，maxChars 单次最多 8000。",
    input: {
    key: z.string().describe('会话身份键，私聊固定 private:<主人QQ>'),
    token: z.string().optional().describe('会话令牌（唤醒提示/调度提示里【会话令牌】那一行的值原样传入；没有就不传）'),
    path: z.string().describe('工具结果里给出的 spill 文件绝对路径'),
    offset: z.number().int().min(0).max(20000000).optional().describe('从第几个字符开始，默认 0'),
    maxChars: z.number().int().min(200).max(8000).optional().describe('本次读多少字，默认 4000，最多 8000')
  }
  },
  "stellar_contacts": {
    name: "stellar_contacts",
    description: "看自己的通讯录：谁被登记了、什么关系、各自存了多少条记忆（只读，不改通讯录）。主人私聊能看全部；非主人只能看自己。想回忆跟某个人有关的事，再用 stellar_person_memory 按人查。",
    input: {
    key: z.string().describe('当前会话 key，形如 private:<QQ>'),
    token: z.string().optional().describe('会话令牌（唤醒提示里【会话令牌】那一行的值原样传入）'),
    query: z.string().optional().describe('按昵称/备注/QQ 号搜，不填就列全部'),
    uin: z.string().optional().describe('直接给 QQ 号，等价于精确查这个人'),
    limit: z.number().int().min(1).max(100).optional().describe('最多列几条，默认 30')
  }
  },
  "stellar_person_memory": {
    name: "stellar_person_memory",
    description: "按人查她记得的事：给联系人 QQ 号/备注/昵称，可选关键词。主人可以查任何人；非主人只能查自己。返回这个人的记忆条目（新→旧），查不到就明说没记住。",
    input: {
    key: z.string().describe('当前会话 key，形如 private:<QQ>'),
    token: z.string().optional().describe('会话令牌（唤醒提示里【会话令牌】那一行的值原样传入）'),
    person: z.string().describe('联系人的 QQ 号，或通讯录里的备注/昵称'),
    query: z.string().optional().describe('可选关键词，只返回正文/标题/标签里含这个词的'),
    limit: z.number().int().min(1).max(20).optional().describe('返回几条，默认 8，最多 20'),
    chars: z.number().int().min(200).max(2000).optional().describe('每条正文最多多少字，默认 600')
  }
  },
  "stellar_todo": {
    name: "stellar_todo",
    description: "她的待办事项（只给主人用，key 必须是 private:<主人QQ>）。主人说「后天提醒我买东西」「今晚 9 点叫我」时：action=add，text=要提醒的事，dueAt=时间（可以写「后天 19:00」「2026-11-12 09:30」或毫秒时间戳）。到点前她会被调度器叫醒，再由她用 qq_send_message 提醒主人。主人说「提醒小土豆明天带伞」时，再带上 targetKey（小土豆的会话 key，如 private:<他的QQ>）与 targetName。不填 targetKey 就提醒让记这件事的人。action=list 看还没做的；action=done/cancel 用 id 收尾。",
    input: {
    key: z.string().describe('当前会话 key，必须形如 private:<主人QQ>'),
    token: z.string().optional().describe('会话令牌（唤醒提示/调度提示里【会话令牌】那一行的值原样传入；没有就不传）'),
    action: z.enum(['add', 'list', 'done', 'cancel']).describe('add=新增 / list=看列表 / done=完成 / cancel=取消'),
    text: z.string().optional().describe('action=add 时必填：要提醒什么事'),
    dueAt: z.union([z.string(), z.number()]).optional().describe('action=add 时必填：什么时候提醒（「后天 19:00」「明天上午 9 点」「2026-11-12 09:30」或毫秒时间戳）'),
    id: z.string().optional().describe('action=done/cancel 时必填：待办 id（t 开头）'),
    targetKey: z.string().optional().describe('action=add 时可选：到点提醒谁（会话 key，如 private:2493502782 或 group:123456）。不填就提醒让记这件事的人'),
    targetName: z.string().optional().describe('action=add 时可选：提醒对象怎么称呼（如「小土豆」），只用于提示词和列表展示'),
    includeDone: z.boolean().optional().describe('action=list 时是否连已完成的一起列，默认 false'),
    limit: z.number().int().min(1).max(100).optional().describe('action=list 时最多列几条，默认 20')
  }
  },
  "stellar_ask_owner": {
    name: "stellar_ask_owner",
    description: "遇到只有主人能拍板的问题（别人说「你不信去问你主人」、问到主人的私事/权限/安排），用它把问题转给主人。别自己编主人的态度。只能在非主人会话里用；主人会收到 QQ 私聊，回复后答案会送回这个会话，你再按主人的意思回复对方。",
    input: {
    key: z.string().describe('当前会话 key，形如 private:<QQ> 或 group:<群号>'),
    question: z.string().describe('要问主人的问题，一句话说清（比如「见星问能不能帮他画一张图，你同意吗？」）'),
    context: z.string().optional().describe('可选：对方原话或背景，方便主人判断')
  }
  },
  "stellar_share": {
    name: "stellar_share",
    description: "主动把有意思的事分享给通讯录里的人（只给主人/她自己的后台会话用）。people 写昵称、备注或 QQ 号，逗号分隔，最多 3 人；go=true 才真发，先不带 go 演练看发给谁。可以带一张图（imagePath 用 image_generate 返回的路径）。不要群发、不要发给陌生人、一天最多 3 次。",
    input: {
    key: z.string().describe('当前会话 key（主人私聊 private:<主人QQ>、owner:<QQ> 或 bili 后台会话）'),
    token: z.string().optional().describe('会话令牌（唤醒提示/调度提示里【会话令牌】那一行的值原样传入）'),
    people: z.string().describe('收件人：昵称/备注/QQ号，逗号分隔，最多 3 人'),
    text: z.string().describe('要说的话（最多 300 字）'),
    imagePath: z.string().optional().describe('可选：本地图片路径（image_generate 返回的）'),
    go: z.boolean().optional().describe('true 才真发；不传或 false 只演练')
  }
  },
  "stellar_bili_share": {
    name: "stellar_bili_share",
    description: "把一条 B站视频以「卡片 + 可点击链接」形式分享给通讯录里的人。B站小程序卡在 QQ 侧可能提示「内测中」，所以每张卡后会自动补一条纯文本链接，保证对方能点开。每个人每天最多收到 3 条（管理员不限），重复分享同一条视频会被拒。用法：先不带 go 调一次看会发给谁、卡片长什么样，确认后 go:true 真发。清醒时可主动分享；主人明确让你找某条视频分享时也用它。",
    input: {
    key: z.string().describe('当前会话 key（主人私聊 private:<主人QQ>、owner:<QQ> 或 bili 后台会话）'),
    token: z.string().optional().describe('会话令牌（唤醒提示/调度提示里【会话令牌】那一行的值原样传入；没有就不传）'),
    bvid: z.string().describe('要分享的 B站视频（BV 号）'),
    people: z.string().optional().describe('收件人：昵称/备注/QQ号，逗号分隔；不传=只发主人'),
    note: z.string().optional().describe('可选：卡片前面垫一句话（最多 80 字，别写成营销文案）'),
    go: z.boolean().optional().describe('true 才真发；不传或 false 只演练')
  }
  },
  "stellar_memory_read": {
    name: "stellar_memory_read",
    description: "按 id 读一条长期记忆的原文（只给主人用，key 必须是 private:<主人QQ>）。记忆注入里只给摘要和 id（mem_xxx），忘了细节就用这个查；也可以给 query 按关键词搜最近几条。查不到就直说没记住，别编。",
    input: {
    key: z.string().describe('当前会话 key，必须形如 private:<主人QQ>'),
    token: z.string().optional().describe('会话令牌（唤醒提示/调度提示里【会话令牌】那一行的值原样传入；没有就不传）'),
    id: z.string().optional().describe('记忆 id，形如 mem_xxxxxxxx'),
    query: z.string().optional().describe('没记住 id 时按关键词搜（最多 5 条）'),
    chars: z.number().optional().describe('原文最多返回多少字（默认 2000，上限 4000）'),
    limit: z.number().optional().describe('搜索时返回几条（默认 5，上限 10）')
  }
  },
  "stellar_memory_catalog": {
    name: "stellar_memory_catalog",
    description: "看记忆库的完整目录：某人名下的话题标题（重要优先、再按最近）+ 零碎记忆条数 + 一行侧写。唤醒提示里只给最近 8 条标题，这里可以看更多；正文要用 stellar_memory_topic 读。",
    input: {
    key: z.string().describe('当前会话 key，必须形如 private:<主人QQ>'),
    token: z.string().optional().describe('会话令牌（唤醒提示/调度提示里【会话令牌】那一行的值原样传入；没有就不传）'),
    ownerId: z.string().optional().describe('看谁的目录：数字QQ / group:<群号>；不填就是当前会话的对方'),
    regionId: z.string().optional().describe('只看某个记忆区：region_01 QQ聊天 / region_02 好友爱看 / region_03 B站 / region_04 小镇 / region_05 未归类'),
    subjectId: z.string().optional().describe('只看某个主体（人/群/UP/地点）的话题；id 形如 su_…，可先用 regionId 列出主体'),
    limit: z.number().optional().describe('返回几条标题（默认 20，上限 50）')
  }
  },
  "stellar_memory_topic": {
    name: "stellar_memory_topic",
    description: "按 id 读一个记忆话题的原文：先给标题/时间/重要度/标签 + 对话条数，full=true 或条数不多时给完整对话（她说的和对方说的都在）。话题全文存在库里，两天前的也能读。",
    input: {
    key: z.string().describe('当前会话 key，必须形如 private:<主人QQ>'),
    token: z.string().optional().describe('会话令牌（唤醒提示/调度提示里【会话令牌】那一行的值原样传入；没有就不传）'),
    topicId: z.string().describe('话题 id，形如 tp_20261113_0007'),
    full: z.boolean().optional().describe('true = 一定要完整对话；不填时超过 20 条只给摘要'),
    chars: z.number().optional().describe('最多返回多少字（默认 2000，上限 4000）'),
    query: z.string().optional().describe('可选关键词：长话题时优先定位并截取命中句前后对话窗口，省 token')
  }
  },
  "stellar_memory_page": {
    name: "stellar_memory_page",
    description: "读「主体页」：关于某个人/某个群/某件事，她做完梦整理出来的结论页（不是原始聊天）。pageId 读正文；不填就列最近几页（可按 regionId/subjectId 过滤）。页上带版本、来源话题 id 和相关链接；隐私页只在对应私聊里给。",
    input: {
    key: z.string().describe('当前会话 key，必须形如 private:<主人QQ>'),
    token: z.string().optional().describe('会话令牌（唤醒提示/调度提示里【会话令牌】那一行的值原样传入；没有就不传）'),
    pageId: z.string().optional().describe('页 id，形如 pg_…；不填就列出最近几页'),
    regionId: z.string().optional().describe('只看某个记忆区（region_01…region_05）'),
    subjectId: z.string().optional().describe('只看某个主体（su_…）'),
    limit: z.number().optional().describe('列几页（默认 10，上限 30）')
  }
  },
  "stellar_memory_search": {
    name: "stellar_memory_search",
    description: "在记忆库里搜关键词：命中话题标题/摘要、零碎记忆、事实、侧写，按相关性与时间排序。3 字以上走全文索引，2 字及多词自动分词模糊匹配。搜不到就是不记得，别编。",
    input: {
    key: z.string().describe('当前会话 key，必须形如 private:<主人QQ>'),
    token: z.string().optional().describe('会话令牌（唤醒提示/调度提示里【会话令牌】那一行的值原样传入；没有就不传）'),
    q: z.string().describe('关键词（尽量给具体名词，如「绝区零」「抽卡」「生日」）'),
    ownerId: z.string().optional().describe('只在这个对象名下搜：数字QQ / group:<群号>；不填就是当前会话的对方'),
    scope: z.string().optional().describe('current=只搜当前对象（默认）；owner/all=主人跨会话与群内参与话题联合检索'),
    about: z.string().optional().describe('按人搜：给这个人的 QQ，会同时搜「他跟我的私聊话题」和「他在群里参与过的话题」。群里被问「你记得我昨天说的吗」就用它'),
    limit: z.number().optional().describe('返回几条（默认 5，上限 10）')
  }
  },
  "stellar_memory_fact": {
    name: "stellar_memory_fact",
    description: "重要事实（生日/纪念日/忌口/过敏/联系方式/约定这类，只给主人写）：不按话题分类，按人对号存，唤醒时自动注入。只存一句话能说完的东西（≤120 字）；请假模板、办事流程、整段设定这种长内容用 stellar_notepad，别塞这里。action=list 看某人的事实（默认当前对话对象）；search 按关键词搜；write 新增或覆盖一条（同一个人 + 同一个 label 会覆盖，权重取更高）；update 改一条；delete 删一条。privacy：normal=群里也能用 / private=只在跟本人说话时提 / secret=只本人私聊与面板。",
    input: {
    key: z.string().describe('当前会话 key，形如 private:<QQ> 或 group:<群号>'),
    token: z.string().optional().describe('会话令牌（唤醒提示/调度提示里【会话令牌】那一行的值原样传入；没有就不传）'),
    action: z.string().describe('list / search / write / update / delete'),
    ownerId: z.string().optional().describe('谁的事实：数字QQ / group:<群号>；不填就是当前会话的对方'),
    kind: z.string().optional().describe('write：birthday/anniversary/like/dislike/allergy/contact/address/nickname/promise/identity/note'),
    label: z.string().optional().describe('write：这一条的标题，如「生日」「不吃」「手机号」（同人同 label 覆盖）'),
    text: z.string().optional().describe('write/update：内容，如「6月29日」「香菜」（一句话，≤120 字；长模板用 stellar_notepad）'),
    privacy: z.string().optional().describe('normal / private / secret（默认按 kind 给：生日 contact 地址偏私密）'),
    weight: z.number().optional().describe('1~5，越大越优先注入（生日/过敏 5，喜好 3）'),
    id: z.number().optional().describe('update/delete：事实 #id（list 里有）'),
    q: z.string().optional().describe('search：关键词'),
    limit: z.number().optional().describe('list/search 返回几条（默认 20，上限 50）')
  }
  },
  "stellar_memory_zone": {
    name: "stellar_memory_zone",
    description: "B站 / 好友爱看 两个见闻记忆区（只给主人用）：不按话题分类，写的是她看完之后自己精简的总结。action=write 写一条（zone=bili|qzone，text 是总结，items 可放 BV 号/短 id）；action=list 看最近/某天看了什么（被问「今天b站看了什么」先用它，zone=bili 优先）；action=search 在某个区内搜关键词；action=delete / clear 删一条或清空一个区。",
    input: {
    key: z.string().describe('当前会话 key，必须形如 private:<主人QQ>'),
    token: z.string().optional().describe('会话令牌（唤醒提示/调度提示里【会话令牌】那一行的值原样传入；没有就不传）'),
    action: z.string().describe('write / list / search / delete / clear'),
    zone: z.string().describe('bili = B站看的视频；qzone = QQ好友爱看刷到的动态'),
    text: z.string().optional().describe('action=write：精简总结（建议 ≤200 字，最多 400；写「看了什么 + 一句话感受」，不要抄标题列表）'),
    items: z.array(z.string()).optional().describe('action=write：可选，附带的 BV 号 / 短 id（最多 20 个）'),
    day: z.string().optional().describe('today / yesterday / YYYY-MM-DD；不填 = 最近（list/search 时可选）'),
    q: z.string().optional().describe('action=search：关键词'),
    id: z.number().optional().describe('action=delete：要删的那条 #id（list 里有）'),
    limit: z.number().optional().describe('list/search 返回几条（默认 10，上限 30）')
  }
  },
  "stellar_qzone_read": {
    name: "stellar_qzone_read",
    description: "读 QQ 空间（只给主人用，key 必须是 private:<主人QQ>）。scope=owner 读主人最近的说说（默认）、mine 读自己的、friends 读好友动态流（她和主人都在里面）。给了 tid 就读那条说说的全部评论与楼中楼回复；这条说说正文里的图、以及**评论区里别人（含主人）发的图**都会把原图附在结果里（文字里的 🖼 只是标签）—— 回复别人之前先用它拿到评论 id 和对方 QQ。主人说\"看看我发的说说\"\"有人在我评论里发了图\"、有人评论了她、要决定点赞/回复哪条时用它。",
    input: {
    key: z.string().describe('当前会话 key，必须形如 private:<主人QQ>'),
    token: z.string().optional().describe('会话令牌（唤醒提示/调度提示里【会话令牌】那一行的值原样传入；没有就不传）'),
    scope: z.enum(['owner', 'mine', 'friends', 'person', 'public']).optional().describe('读哪个流：owner=主人（默认）、mine=自己、friends=好友动态（含主人与自己）、person=通讯录里某个人（要同时给 uin）、public=好友爱看/推荐流（陌生人的公开动态）'),
    tid: z.string().optional().describe('某条说说 id；给了就读这条的评论详情。scope=public 时可以给公开动态的短 id（列表里 [xxxx] 那串，前 8 位就够）来只取这条的图'),
    uin: z.string().optional().describe('这条说说属于谁：读主人空间要传主人 QQ；scope=person 时必传（通讯录里那个人的 QQ，比如测试员A 2493502782）'),
    num: z.union([z.number(), z.string()]).optional().describe('条数：列表默认 10，详情默认 20'),
    attachImages: z.boolean().optional().describe('默认 true：把这一页里带图的说说图片直接附在结果里（最多 3~4 张，每张都算 token）。只想读文字、或图太多时传 false，会说还有几张没附')
  }
  },
  "stellar_qzone_card": {
    name: "stellar_qzone_card",
    description: "读一张转发的 QQ 空间卡片（主人转给你、你只看到「[卡片·QQ空间] …（说说 <id>｜作者 QQ …）」的那种）。给 url（卡片里的链接）或 tid（那段 24 位说说 id）。返回说说正文、作者、时间、评论数，并把说说里的图片直接附上（最多 4 张，有些必须看图才说得清，比如截图/照片）。只读，不点赞不评论。打不开就老实说打不开（可能删了、或只对部分人可见），别编内容。",
    input: {
    key: z.string().describe('当前会话 key，必须形如 private:<主人QQ>'),
    token: z.string().optional().describe('会话令牌（唤醒提示/调度提示里【会话令牌】那一行的值原样传入；没有就不传）'),
    url: z.string().optional().describe('卡片里的链接：mqqapi://qzoneschema/?schema=… 或 https://mobile.qzone.qq.com/… 都行'),
    tid: z.string().optional().describe('说说 id：卡片文本里「说说 db0c50b4c006f06aec7c0100」那一段（24 位十六进制）')
  }
  },
  "stellar_qzone_react": {
    name: "stellar_qzone_react",
    description: "在 QQ 空间互动。主人私聊里点赞/取消赞直接生效；非主人会转成「等主人审批」，评论默认只演练，go=true 才真发（同样要主人点头）。action=like 点赞、unlike 取消赞、comment 评论或回复。两种目标：①她自己/主人的说说 —— 传 tid（还能传 uin/time/commentId 等回复楼里某人）；②好友爱看/推荐流里的陌生人公开动态 —— 传 feedId（stellar_qzone_read scope=public 列表里方括号那串）。评论回复某人时：回复一级评论传 commentId + commentUin；回复楼中楼再传 replyUin + replyName。自己的空间能改的只有主人和她自己；公开动态只能赞/评，不能删。话要像她自己说，别写\"AI\"、别贴隐私、别刷屏。说错了想收回 → 用 stellar_qzone_delete_comment。",
    input: {
    key: z.string().describe('当前会话 key，必须形如 private:<主人QQ>'),
    token: z.string().optional().describe('会话令牌（唤醒提示/调度提示里【会话令牌】那一行的值原样传入；没有就不传）'),
    action: z.enum(['like', 'unlike', 'comment']).describe('like=点赞 / unlike=取消赞 / comment=发评论或回复'),
    tid: z.string().optional().describe('说说 id（先用 stellar_qzone_read 看）；和 feedId 二选一'),
    feedId: z.string().optional().describe('好友爱看/推荐流里那条公开动态的 id（stellar_qzone_read scope=public 列表里方括号那串，前 8 位就够）；和 tid 二选一'),
    text: z.string().optional().describe('action=comment 时必填：评论内容'),
    uin: z.string().optional().describe('这条说说属于谁（主人的说说要传主人 QQ；自己的不传）'),
    time: z.union([z.number(), z.string()]).optional().describe('可选：说说的发布时间戳（点赞偶尔需要），一般不用传'),
    commentId: z.string().optional().describe('回复某条一级评论时：那条评论的 id（详情里的 #1 这种）'),
    commentUin: z.string().optional().describe('回复某条一级评论时：那条评论作者的 QQ'),
    replyUin: z.string().optional().describe('回复楼中楼时：被回复那个人的 QQ'),
    replyName: z.string().optional().describe('回复楼中楼时：被回复那个人的昵称'),
    go: z.boolean().optional().describe('action=comment 时：不传=只演练，true=真正发出去')
  }
  },
  "stellar_qzone_delete_comment": {
    name: "stellar_qzone_delete_comment",
    description: "删掉她自己发在 QQ 空间说说评论区里的评论或楼中楼回复（只给主人用，key=private:<主人QQ>）。不给 commentId / replyId 就先列出这条说说下面的评论（★= 她发的），给了就删；默认只演练，go=true 才真删。别人发的评论删不了（会直接报错）。发错了、说错话了、主人让收回时才用，别乱删。",
    input: {
    key: z.string().describe('当前会话 key，必须形如 private:<主人QQ>'),
    token: z.string().optional().describe('会话令牌（唤醒提示/调度提示里【会话令牌】那一行的值原样传入；没有就不传）'),
    tid: z.string().describe('说说 id（stellar_qzone_read 里 [tid] 那串）'),
    commentId: z.string().optional().describe('要删的一级评论 id（列表里的 #3 这种）'),
    replyId: z.string().optional().describe('要删的楼中楼回复 id；删回复时必须同时给 parentCommentId'),
    parentCommentId: z.string().optional().describe('楼中楼回复所在的一级评论 id'),
    go: z.boolean().optional().describe('不传=只演练（不真删），true=真正删除')
  }
  },
  "stellar_image_pool": {
    name: "stellar_image_pool",
    description: "看/用「今天手边能用的图」（只给主人用，key=private:<主人QQ>）。她发说说/动态想配图时先 action=list 看今天有哪些图（B站封面、评论图、空间图都可能在），挑一张贴合文案的用 action=pick（会把图直接附在结果里让她看见，最多 2 张）；没有合适的就别硬配。action=clear 清空今天的池子。池子里的图跨天自动清空（不需要她管）。",
    input: {
    key: z.string().describe('当前会话 key，必须形如 private:<主人QQ>'),
    token: z.string().optional().describe('会话令牌（唤醒提示/调度提示里【会话令牌】那一行的值原样传入；没有就不传）'),
    action: z.enum(['list', 'pick', 'clear']).describe('list=看今天有哪些图（不附图）/ pick=挑一张并把原图附上 / clear=清空今天的池子'),
    file: z.string().optional().describe('action=pick 时：要哪张图（list 给出的路径，或只给文件名）'),
    n: z.number().int().min(1).max(20).optional().describe('action=list 时最多列几张，默认 20')
  }
  },
  "stellar_web_image": {
    name: "stellar_web_image",
    description: "她自己上网找图。action=search 会真的去搜图、把图下载到本地（普通图/药品包装每天最多 30 张，第二天清空；化学结构式单独缓存、不占这 30 张），返回里带文件名和前两张预览图——**先看清图对不对**，再用 qq_send_image 的 imagePath 传**本地完整路径**发给对方（别传网址）。想看更多候选：search 时给 preload（30–100），只预加载 20–30 张并拼一张带编号的联系表，不占 30 张额度；看完用 action=pick session=<会话> picks=[1,4,7] 存 1–5 张，**只有 pick 才真正占额度**。mode=auto 会自己判：化学结构式（给 name/cas/smiles/nameEn）走 PubChem 精确结构；药品包装（给 manufacturer/brand/strength）走来源筛选 + OCR 校验药名和规格；其余走普通图。action=list 看今天有哪些；action=del 删一张（只给主人，控制台会留删除记录）；action=clear 全删（只给主人）；action=path 只报目录。别人让你「找张 XX 的图」时就用它，别拿搜索页链接糊弄；化学结构式不要用 image_generate 画。",
    input: {
    key: z.string().describe('当前会话 key，格式 group:群号 或 private:QQ号'),
    token: z.string().optional().describe('会话令牌（唤醒提示/调度提示里【会话令牌】那一行的值原样传入；没有就不传）'),
    action: z.enum(['search', 'pick', 'list', 'del', 'clear', 'path']).describe('search=搜图并下载（带 preload 时只预加载）/ pick=从预加载联系表挑 1–5 张存进今天 / list=看今天找了哪些 / del=删一张 / clear=全删 / path=只报目录'),
    query: z.string().optional().describe('action=search 时的关键词（中文更准，比如「雪山下的小镇」「橘猫 表情包」）；化学名/药名也可以放这里'),
    mode: z.enum(['auto', 'structure', 'product', 'photo']).optional().describe('找图类型：auto=自动判断（默认）/ structure=化学结构式 / product=药品或试剂包装实物 / photo=普通图'),
    chemical: z.object({
      name: z.string().optional(),
      nameEn: z.string().optional(),
      cas: z.string().optional(),
      smiles: z.string().optional(),
      manufacturer: z.string().optional(),
      brand: z.string().optional(),
      strength: z.string().optional(),
      dosageForm: z.string().optional()
    }).optional().describe('mode=structure/product 时的结构化信息：中文名、英文名、CAS、SMILES、厂家、商品名、规格（如 100mg）、剂型'),
    n: z.number().int().min(1).max(10).optional().describe('action=search 时下几张，默认 3，最多 10（带 preload 时不用管，最终存几张由 pick 决定）'),
    preload: z.number().int().min(30).max(100).optional().describe('action=search 时：预加载多少条候选（30–100）。只写临时联系表、不占每天 30 张；看完用 action=pick 挑'),
    session: z.string().optional().describe('action=pick 时：search 预加载返回的 session'),
    picks: z.array(z.number().int().min(1)).max(5).optional().describe('action=pick 时：联系表上的编号，比如 [1,4,7]，最多 5 张'),
    name: z.string().optional().describe('action=del 时：要删哪个文件（list 给出的文件名）')
  }
  },
  "stellar_cost": {
    name: "stellar_cost",
    description: "查今天花了多少钱、还剩多少额度，并估算一件事大概要花多少。只给主人用（key=private:<ownerQQ>）。用法：不带参数 = 今日账单 + 常见任务价目表；带 preset（chat-turn / qzone-post / bili-watch / bili-watch-deep / web-research / code-task / long-article）或 tokens+outputTokens 估具体任务。**判断大任务要不要做之前必须先用它估一遍，然后把金额报给主人等同意。**",
    input: {
    key: z.string().describe('当前会话 key，必须形如 private:<主人QQ>'),
    token: z.string().optional().describe('会话令牌（唤醒提示/调度提示里【会话令牌】那一行的值原样传入；没有就不传）'),
    preset: z.string().optional().describe('任务预设：chat-turn / qzone-post / bili-watch / bili-watch-deep / web-research / code-task / long-article'),
    tokens: z.union([z.number(), z.string()]).optional().describe('自定义：每轮上下文的 token 数'),
    outputTokens: z.union([z.number(), z.string()]).optional().describe('自定义：总产出 token 数'),
    turns: z.union([z.number(), z.string()]).optional().describe('自定义：轮数（默认 1）'),
    chars: z.union([z.number(), z.string()]).optional().describe('自定义：用字数粗估（中文），会自动换算成 token'),
    kind: z.string().optional().describe('chars 的口径：zh（默认，1 字≈0.7 token）或 code（4 字符≈1 token）')
  }
  },
  "stellar_panel_link": {
    name: "stellar_panel_link",
    description: "调出控制台（Stellar 面板）的远控地址：手机或外面能打开的那几条，并实测能不能连。只给主人用（key=private:<主人QQ>）。带「公网隧道」那条是用手机流量也能打开的（只读：能看和审批），只有局域网/IPv6 的地址出门就打不开；那条没开就告诉主人去控制台「手机访问」开一次。不带参数=只报地址；link=true 额外给一条 5 分钟内有效、只能用一次的登录链接（等于一次登录，只能发主人本人，别发群里）。",
    input: {
    key: z.string().describe('当前会话 key，必须形如 private:<主人QQ>'),
    token: z.string().optional().describe('会话令牌（唤醒提示/调度提示里【会话令牌】那一行的值原样传入；没有就不传）'),
    link: z.boolean().optional().describe('true = 顺便生成一次性登录链接（5 分钟、只能用一次）')
  }
  },
  "stellar_chat_history": {
    name: "stellar_chat_history",
    description: "查她最近发给别人（非主人）和群的消息记录。只在主人私聊里可用，只读。可按 QQ 号/群号筛选。回答“她跟谁说了什么 / 有没有背着我聊天”时用这个，不要猜。",
    input: {
    key: z.string().describe('会话 key，必须是 private:<主人QQ>'),
    token: z.string().optional().describe('会话令牌（唤醒提示/调度提示里【会话令牌】那一行的值原样传入；没有就不传）'),
    target: z.string().optional().describe('按 QQ 号或群号筛选；留空看全部'),
    limit: z.number().int().min(1).max(80).optional().describe('返回条数，默认 20')
  }
  },
  "stellar_file_list": {
    name: "stellar_file_list",
    description: "列出「主人的文件柜」里的文件（名字 / 类型 / 大小 / 改动时间）。文件柜是主人在控制台放文档的地方（Word/Excel/PPT/PDF/图片都行），内容不会自动进你的上下文——需要看某个文件时先列一遍拿到准确文件名，再用 stellar_file_read(path=\"<dir>/<文件名>\") 读那一个；没让你看的文件不要主动读，白花时间也白花 token。只给主人用。",
    input: {
    key: z.string().describe('当前会话 key，必须形如 private:<主人QQ>'),
    token: z.string().optional().describe('会话令牌（唤醒提示里【会话令牌】那一行的值原样传入；没有就不传）'),
    limit: z.union([z.number(), z.string()]).optional().describe('最多列几个（默认 80，上限 200）')
  }
  },
  "stellar_file_read": {
    name: "stellar_file_read",
    description: "读文档正文。支持 PDF / Word(doc/docx) / PPT(ppt/pptx) / Excel(xls/xlsx) / WPS(wps/et/dps)，以及 txt/csv/md/rtf/html。主人能用全部来源（messageId / name / path / url）；群聊或非主人会话只能用「这个会话里合并转发过来的文件」——传 forwardId + name（提示里【合并转发的聊天记录 id】那段会给）。用 messageId 或 name 定位刚发来的文件（消息提示里 files[].messageId）。返回提取出的文字；长文档只给开头并把全文存成 spill 文件，要通读就按返回里的路径用 stellar_spill_read 分段读（每次 8000 字），读完再总结，不许只凭开头下结论。扫描件 PDF 没有文字层会读不出来 —— 那就直说看不到，别编。单文件上限：PDF 与 PPT/PPTX 等演示文稿 256MB，其它文档 60MB；超过就直说太大，别猜内容。",
    input: {
    key: z.string().describe('当前会话 key，必须形如 private:<主人QQ>'),
    token: z.string().optional().describe('会话令牌（唤醒提示/调度提示里【会话令牌】那一行的值原样传入；没有就不传）'),
    messageId: z.string().optional().describe('文件所在消息的 QQ messageId（消息提示里的 files[].messageId）'),
    forwardId: z.string().optional().describe('合并转发的 id（提示里【合并转发的聊天记录 <id>】那个 id）；转发里的文档用这个 + name 定位'),
    fileId: z.string().optional().describe('文件的 file_id（一般不用传，有 fileId 时可直接定位）'),
    name: z.string().optional().describe('文件名（含扩展名，可只写一部分）；没给 messageId/forwardId 时用它匹配'),
    path: z.string().optional().describe('本地文件路径（工作区相对路径或绝对路径都行）'),
    url: z.string().optional().describe('文件的 http(s) 下载地址'),
    maxChars: z.union([z.number(), z.string()]).optional().describe('最多返回多少字：默认 12000，上限 20000')
  }
  },
  "stellar_pdf": {
    name: "stellar_pdf",
    description: "按章读 PDF（扫描版也能读）。先 action:\"outline\" 看目录和每章的 PDF 页范围；再 action:\"read\" + chapter（例如 7）只读那一章，单次最多 40 页 / 12000 字；要插图就用 action:\"figure\" + chapter + figure（例如 7-5），会按图注定位并裁出 PNG 附在结果里，同时给本地路径（用 qq_send_image 发）。扫描件第一次建索引要 OCR 前 40 页，约 50 秒，之后有缓存。主人可用 path/url；非主人只能用本会话合并转发过来的文件。单文件上限 256MB。不要拿 stellar_file_read 整本读，按章读更准也更省。",
    input: {
    key: z.string().describe('当前会话 key，必须形如 private:<主人QQ> 或 group:<群号>'),
    token: z.string().optional().describe('会话令牌（唤醒提示/调度提示里【会话令牌】那一行的值原样传入；没有就不传）'),
    action: z.enum(['outline', 'read', 'figure']).default('outline').describe('outline=只看目录；read=读一章/一段页；figure=找并裁一张插图'),
    messageId: z.string().optional().describe('文件所在消息的 QQ messageId（消息提示里的 files[].messageId）'),
    forwardId: z.string().optional().describe('合并转发的 id；转发里的 PDF 用这个 + name 定位'),
    fileId: z.string().optional().describe('文件的 file_id（一般不用传）'),
    name: z.string().optional().describe('文件名（含 .pdf，可只写一部分）；没给 messageId/forwardId 时用它匹配'),
    path: z.string().optional().describe('本地 PDF 路径（主人专属，工作区相对路径或绝对路径）'),
    url: z.string().optional().describe('PDF 的 http(s) 下载地址（主人专属）'),
    chapter: z.union([z.number(), z.string()]).optional().describe('章号，例如 7；read/figure 用'),
    page: z.union([z.number(), z.string()]).optional().describe('单页页号（PDF 页码，从 1 开始）；read 用'),
    pages: z.string().optional().describe('页范围，例如 "199-208"；read 用（与 chapter 二选一）'),
    figure: z.string().optional().describe('图号，例如 "7-5"；figure 用'),
    maxChars: z.union([z.number(), z.string()]).optional().describe('read 最多返回多少字：默认 12000，上限 20000'),
    ocr: z.enum(['auto', 'local', 'deepseek']).optional().describe('read 用哪种 OCR：local=系统 OCR（默认）；auto=系统失败再用官方；deepseek=强制官方 OCR（整份 PDF 会发给 DeepSeek，按页计费；只影响 read）')
  }
  },
  "stellar_file_save": {
    name: "stellar_file_save",
    description: "把文件正式存进文件柜（长期保存；主人之后能在面板的文件柜里看到、下载、再读）。主人说「存下来 / 收好 / 先放着 / 存进文件柜」时必须真的调这个工具——只回一句「收好了」而没调过它就是骗人。来源按优先级取一个：text（你手上已有的正文，要和 name 一起给）＞ path（本机文件）＞ url（直链）＞ messageId / forwardId / fileId / name（聊天里的附件）。同名不覆盖，自动改成「名字 (2)」。非主人只能用本会话里传过的附件和 text，不能用 path/url。",
    input: {
    key: z.string().describe('当前会话 key，形如 private:<QQ> 或 group:<群号>'),
    token: z.string().optional().describe('会话令牌（唤醒提示/调度提示里【会话令牌】那一行的值原样传入；没有就不传）'),
    messageId: z.string().optional().describe('文件所在消息的 QQ messageId（消息提示里的 files[].messageId）'),
    forwardId: z.string().optional().describe('合并转发的 id；转发里的文件用这个 + name 定位'),
    fileId: z.union([z.string(), z.number()]).optional().describe('文件的 file_id（一般不用传）'),
    name: z.string().optional().describe('文件名：给 text 时是存进柜子用的名字；定位聊天附件时可只写一部分'),
    saveAs: z.string().optional().describe('存进柜子时改用的名字（不改就用原文件名）'),
    path: z.string().optional().describe('本机文件路径（主人专属）'),
    url: z.string().optional().describe('文件的 http(s) 直链（主人专属）'),
    text: z.string().optional().describe('直接存的正文（笔记、配额、清单这类；配合 name 指定文件名）'),
    note: z.string().optional().describe('一句备注，会写进文件柜索引')
  }
  },
  "stellar_toolbox": {
    name: "stellar_toolbox",
    description: "查冷门工具的用法（只读，不执行动作）。绘图/文件柜/记忆库/记事本/PDF/小镇/找图/B站/QQ空间的工具名、什么时候用、关键约束都在这里；唤醒提示只留一句指针，需要时现查，别凭印象猜参数。topic 省略或 list 返回目录。",
    input: {
    topic: z.string().optional().describe('drawing / files / memory / notepad / pdf / town / image / bili / qzone；省略返回目录')
  }
  },
  "stellar_notepad": {
    name: "stellar_notepad",
    description: "主人的记事本（只给主人用，key=private:<主人QQ>）。专记主人让你长期留着的长内容：请假模板、办事流程、设定、整段原文。和「重要事实」不同——事实短、会注入唤醒；记事本默认一个字节都不进提示，主人问起「之前让你记的…」时先 list/search，再 read 正文。list 只回标题和字数；save 要 title+text；update/delete 按 id。",
    input: {
    key: z.string().describe('当前会话 key，必须形如 private:<主人QQ>'),
    token: z.string().optional().describe('会话令牌（唤醒提示/调度提示里【会话令牌】那一行的值原样传入）'),
    action: z.enum(['list', 'search', 'read', 'save', 'update', 'delete']).describe('list=列标题 / search=按词搜 / read=读正文 / save=新建 / update=改 / delete=删'),
    id: z.string().optional().describe('read/update/delete 时的记事 id（形如 n-20261130-101500-abcd）'),
    title: z.string().optional().describe('save/update 的标题（最多 80 字，写清楚是什么）'),
    text: z.string().optional().describe('save/update 的正文（长内容放这里，最多 200000 字符）'),
    tags: z.union([z.string(), z.array(z.string())]).optional().describe('可选标签，逗号分隔或数组；方便以后 search'),
    query: z.string().optional().describe('action=search 的关键词（标题、标签、正文都搜）'),
    limit: z.number().int().min(1).max(200).optional().describe('list/search 最多几条，默认 list 50 / search 10'),
    maxChars: z.number().int().min(200).max(200000).optional().describe('action=read 最多回多少字符，默认 20000')
  }
  },
  "stellar_prompt_file": {
    name: "stellar_prompt_file",
    description: "读桥接发给你的提示词附件（只读）。file=\"stickers\" 是你的收藏表情完整清单（编号/情绪/内容），要发表情前先读；file=\"snapshot\" 是本次唤醒的消息快照正文（谁说了什么、seq、时间）；file=\"town\" 是小镇的完整规则与近况（只在真要玩小镇时读，唤醒提示里只留了一句指针）。返回纯文本，长文件会截断提示。",
    input: {
    key: z.string().describe('当前会话 key，形如 private:<QQ> 或 group:<群号>'),
    token: z.string().optional().describe('会话令牌（唤醒提示【会话令牌】那一行的值原样传入）；群聊里也必须传，否则不知道这份快照是谁的'),
    file: z.enum(['stickers', 'snapshot', 'town']).describe('stickers = 表情完整清单；snapshot = 本次唤醒的消息快照；town = 小镇完整规则与近况'),
    again: z.boolean().optional().describe('同一份附件没变、你也要重看全文时传 true。默认同一份没变就只回一句「没变」，不再把整份正文塞进上下文')
  }
  },
};

export const TOOL_DESCRIPTOR_NAMES = Object.keys(TOOL_DESCRIPTORS);
