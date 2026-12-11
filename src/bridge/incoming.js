// 入站消息处理（P3 第三刀）。
// 从 src/bridge.js 的 handleIncoming() 原样搬出；行为不变。
// 依赖注入：稳定依赖解构一次；可变依赖通过 __ctx 的 getter/setter 读写。
export function createHandleIncoming(__ctx) {
  const {
    DIRECTION_HINT, DSH_CONTROL_TIMEOUT_MS, MAX_MEDIA_STORE_PER_KEY, QUEUE_HINT_COOLDOWN_MS, QUEUE_MAX, QUOTA_FAREWELL_MARK, ROOT, SENSITIVE_RE, SILENT_MARKER, SPACE_SPLIT_HINT,
    agentState, allowed, api, appendActivity, appendPublicFeed, appendRecentMessage, appendSocialV2Message, appendSummary, atInfo, auditAccessBlock, auditActor, auditAndSend,
    auditOnce, auditOwner, biliMemory, buildContextBlock, buildRecentChatBlock, canConsumePending, cancelPendingEntry, cancelSocialTimers, clearSocialV2Timers, closureSuppressesWake,
    collectors, commitQuotaFarewell, convKey, currentRoleHint, deliverPrompt, drainPromptQueue, enqueueForRetry, ensureFishGroupName, ensureGroupMeta, ensureSession, enterActive,
    evaluateConversationFishGuard, evaluateLocalWakeFilterV2, evaluateWakeTriggerV2, extractFilesFromSegments, extractForwardIds, extractMediaFromSegments, feedSlangWindow,
    filesHintForPromptV2, fishChatWindows, fishGuardReasonText, forgetAgentToken, fs, getSocialV2State, groupNameForMemory, handlePendingAnswer, identityConfigLive, isCurrentSession,
    isDirectAddress, isFishName, isQuoteTargetSelf, isSessionAllowedInCurrentMode, isSocialEnabled, isSpamCommandText, log, logThrottled, markQuotaFlag, markReadCalledKeys,
    maybeApproveImageRequest, maybeHandleApprovalReply, maybeHandleOwnerQuestionReply, mdToPlain, mediaHintFor, messageMediaStore, modeAllowed, modelAppliedKeys, modelAppliedSessions,
    noteClosureReopenV2, noteQuotaFarewell, noteSecretInInbound, ownerMessageTag, path, peerAliasTagV2, peerBotName, pending, pendingSendToolCalls, pendingWakeKeys, persistQueue,
    presenceState, queued, queuedHintAt, quotaFarewellPending, quotaFlags, readRoleState, recordFishWindow, recordMemoryInboxEvent, recordRecentChat, resolveGroupMemberName,
    resolveMediaList, resolveReplyInfo, reverse, sanitizeRoleName, saveAudioFile, saveSocialV2State, saveState, saveVoiceSegment, scheduleSocialReply, scheduleWakeV2, seenForwardIds,
    segmentsToText, sendToQQ, sendToolSucceededSessions, senderBlocked, sessionPromises, shouldAuditKey, slangExtractionCooldowns, slangSubmitTimes, slangWindows, social, socialState,
    socialV2, speakerLabel, spentToday, toolCallNames, triggerActiveDurationExit, turnLeaseNoted, v2TurnStartAt, wakeConfigMissCount, wakeConfigUpdatedKeys, wakePresence,
    withAlignmentContext, withContactContext, withSlangContext, withTimeout, writeRoleState, writeTurnContext
  } = __ctx;
  return async function handleIncoming(kind, id, event, cfg) {
    // 硬隔离：私聊 key 只能用消息发送者本人的 QQ，群 key 只能用群号。
    // 上游若把 id 传错（例如复用了主人会话），这里直接拒绝，绝不落库/唤醒，
    // 避免非主人消息挂到主人会话上（2026-11-09 多对象串台）。
    if (kind === 'private' && String(event?.user_id ?? '') !== String(id)) {
      log(`[隔离] 私聊 key 与发送者不一致：id=${id} user_id=${event?.user_id}，已丢弃`);
      return;
    }
    if (kind === 'group' && String(event?.group_id ?? '') !== String(id)) {
      log(`[隔离] 群 key 与 group_id 不一致：id=${id} group_id=${event?.group_id}，已丢弃`);
      return;
    }
    const key = convKey(kind, id);
    // 群画像：成员数缓存用于小群/大群分层；失败不影响消息处理。
    if (kind === 'group') void ensureGroupMeta(id);
    if (!modeAllowed(key, kind, id, cfg, __ctx.currentMode)) {
      const denyHit = (cfg.deny?.[kind] ?? cfg.deny?.[kind + 's'] ?? []).map(String).includes(String(id));
      auditAccessBlock(denyHit ? `deny.${kind}` : 'not-allowlisted', { key, userId: event.user_id, kind, id });
      logThrottled(`unauth:${key}`, 10 * 60_000, `忽略未授权会话 ${key}（当前模式 ${__ctx.currentMode}，来自 ${event.user_id}；同类日志 10 分钟内只记一次）`);
      return;
    }
    // 人的黑名单（deny.users）：**在一切副作用之前**返回 —— 不入库、不进上下文、
    // 不写记忆卡、不计鱼群、不触发唤醒。放在后面任何一处都等于「他还能叫醒你」。
    if (senderBlocked(event.user_id, cfg.deny?.users)) {
      auditAccessBlock('deny.users', { key, userId: event.user_id, kind, id });
      appendActivity(`${key} [黑名单] 忽略 ${String(event.user_id)} 的消息（deny.users）`);
      log(`[黑名单] 忽略 ${key} 来自 ${event.user_id} 的消息（deny.users）`);
      return;
    }
    // 非管理员每人每天聊天额度（默认 ¥1）：快用完时让她自己用大白话收个尾，用满后不再理会。
    // 不再发固定系统文案（「额度用完了」这种话一出戏就没了），改为把提示拼进她这一轮的 prompt，
    // 由她自己解释；标记按天记在 user-spend.json 里，桥接重启也不会重复解释。
    // 群里不做告别解释（不在群里公开算账），用满直接静默跳过。
    let quotaHint = '';
    try {
      const ownerUin = String(cfg.ownerQQ ?? '');
      const senderUin = String(event?.user_id ?? '');
      const dailyLimit = Number(cfg.socialV2?.tokenGuard?.nonAdminDailyCostCNY ?? cfg.tokenGuard?.nonAdminDailyCostCNY ?? 1);
      const warnRatio = Number(cfg.socialV2?.tokenGuard?.nonAdminWarnRatio ?? cfg.tokenGuard?.nonAdminWarnRatio ?? 0.85);
      if (senderUin && senderUin !== ownerUin && dailyLimit > 0) {
        const used = spentToday(senderUin);
        const flags = quotaFlags(senderUin);
        const farewellPending = quotaFarewellPending.has(key);
        if (used >= dailyLimit) {
          if (flags.farewelled || farewellPending || kind !== 'private') {
            // 已经告别过（或群里）：这条不回了。只记一笔，方便控制台解释她为什么没说话。
            // 注意：群里不打 farewell 标记 —— 公共场合不解释额度，等对方私聊时再当面收尾。
            appendActivity(key + ' [额度] 静默跳过 ' + senderUin + ' 的消息（今日 ¥' + used.toFixed(3) + ' / 上限 ¥' + dailyLimit + '）');
            logThrottled('quota:' + senderUin, 10 * 60_000, '[额度] ' + key + ' 今日已花 ¥' + used.toFixed(3) + '，超过非管理员上限 ¥' + dailyLimit + '，本条不唤醒');
            return;
          }
          noteQuotaFarewell(key, senderUin);
          quotaHint = QUOTA_FAREWELL_MARK + '这是今天跟这个人说的最后一句了。先用你自己的话简短解释一下'
            + '（比如今天说得太多、脑子有点空、要歇一会儿、明天再聊），把这一条回完就行。'
            + '绝对不要提金额、额度、预算、上限、系统限制这类词，也不要道歉或说「以后再说」。'
            + '这条发完，今天就不再回他的消息了。';
          appendActivity(key + ' [额度] 放行最后一条 ' + senderUin + '（今日 ¥' + used.toFixed(3) + ' / 上限 ¥' + dailyLimit + '）');
          log('[额度] ' + key + ' 今日已花 ¥' + used.toFixed(3) + '，达上限 ¥' + dailyLimit + '，本轮作为最后一条并让她自己解释');
        } else if (kind === 'private' && warnRatio > 0 && used >= dailyLimit * warnRatio && !flags.warned) {
          markQuotaFlag(senderUin, 'warn');
          quotaHint = '【快聊不动了】今天跟这个人聊得有点久，接下来剩不下几句。'
            + '可以自然地带一句「今天话说太多了，脑子有点糊」之类的，但别每句都提，也绝对不要提金额、额度、预算、上限这类词。';
          log('[额度] ' + key + ' 今日已花 ¥' + used.toFixed(3) + '，到预警线（上限 ¥' + dailyLimit + ' 的 ' + Math.round(warnRatio * 100) + '%），本轮给她一句提示');
        }
      }
    } catch (error) {
      logThrottled('quota-check', 60_000, '[额度] 检查失败（放行）：' + (error?.message ?? error));
    }

    // 幂等：同一条 QQ 消息只处理一次（重连/补看/双路径都可能重复投递）。
    // 只认 message_id：seq 在网关重启后可能复用，不能作为跨进程去重键。
    const dedupeId = String(event?.message_id ?? event?.msg_id ?? '').trim();
    if (!agentState.claim(key, dedupeId)) {
      logThrottled(`dup:${key}:${dedupeId}`, 5 * 60_000, `[幂等] 重复消息 ${key} #${dedupeId}，已忽略`);
      return;
    }
    agentState.touch(key, 'incoming');
    const resolveAtName = async (qq) => {
      // 只有群聊才需要把 @QQ号 解析成群名片/昵称；私聊没有群成员概念
      if (kind !== 'group') return null;
      return resolveGroupMemberName(event.group_id, qq);
    };
    const resolveReply = (messageId) => resolveReplyInfo(kind, id, messageId, event.self_id);
    // textContent 带引用对象信息，供 DSH 判断“这句话在对谁说”；
    // plainContent 只保留当前消息自己的文字，用于命令/指向性判断，避免被引用原文干扰。
    const textContent = await segmentsToText(event.message ?? [], {
      resolveAtName, resolveReply, resolveRecord: saveVoiceSegment,
      resolveFile: (d) => saveAudioFile(d, { kind, id }),
    });
    const plainContent = await segmentsToText(event.message ?? [], { resolveAtName, includeReply: false });
    const mediaList = extractMediaFromSegments(event.message ?? []);
    const fileList = extractFilesFromSegments(event.message ?? []);
    const messageRef = String(event.message_id ?? event.msg_id ?? event.message_seq ?? '');
    const seqRef = event.message_seq != null ? String(event.message_seq) : '';
    const refsToStore = [...new Set([messageRef, seqRef].filter(Boolean))];
    if (refsToStore.length > 0 && mediaList.length > 0) {
      let mediaByRef = messageMediaStore.get(key);
      if (!mediaByRef) {
        mediaByRef = new Map();
        messageMediaStore.set(key, mediaByRef);
      }
      for (const ref of refsToStore) mediaByRef.set(ref, mediaList);
      // 防止无限增长：超过上限时删除最旧一条（Map 保持插入序）
      while (mediaByRef.size > MAX_MEDIA_STORE_PER_KEY) {
        const oldestKey = mediaByRef.keys().next().value;
        if (oldestKey === undefined) break;
        mediaByRef.delete(oldestKey);
      }
    }
    // 引用对象是机器人自己时，视为直接对 AI 说（即使当前文字没有 @/关键词）。
    // 因此必须先解析 quoteTargetIsSelf 再做空文本过滤，避免“只引用不附文”被漏掉。
    const quoteTargetIsSelf = await isQuoteTargetSelf(event.message ?? [], kind, id, event.self_id ?? __ctx.selfUserId);
    if (!isSessionAllowedInCurrentMode(key)) {
      // 封闭模式只放行主人私聊；拒绝也要留审计（按会话限频，避免群消息刷屏）。
      if (__ctx.currentMode === 'closed-agent' && auditOnce('closed-agent-deny', key, 60_000)) {
        auditOwner('closed-agent.access', {
          actor: auditActor(event.user_id, String(event.user_id) === String(cfg.ownerQQ ?? '')),
          rule: 'closed-agent',
          decision: 'deny',
          ok: false,
          errorCode: 'not-owner-private',
          ref: { session: key },
        });
      }
      return;
    }
    if (!plainContent && !quoteTargetIsSelf) return;
    const isOwner = String(event.user_id) === String(cfg.ownerQQ ?? '');
    // 私聊也优先用昵称：记忆、上下文、审批记录里只写「私聊」时，多个人看下来分不清是谁。
    // 拿不到昵称才退回「私聊」（旧行为），不影响任何依赖这个词的判断。
    const senderNick = String(event.sender?.card || event.sender?.nickname || '').trim();
    const displayName = kind === 'group'
      ? (senderNick || String(event.user_id))
      : (senderNick || '私聊');
    // 身份快照：MCP 只有看到这份「这条消息来自哪个会话、是不是主人」才敢判审批。
    writeTurnContext({
      key,
      kind,
      isOwner,
      userId: String(event.user_id ?? ''),
      nickname: displayName,
      groupId: kind === 'group' ? String(id) : '',
      groupName: kind === 'group' ? groupNameForMemory(key) : '',
      messageId: String(event.message_id ?? event.msg_id ?? ''),
      at: Date.now(),
    });
    // 通用审批：主人私聊回「通过/拒绝」，处理完就吞掉，不再叫醒她。
    if (isOwner && kind === 'private' && maybeHandleApprovalReply(plainContent, key)) return;
    // 替别人问主人的问题：主人回「回答 <id> <答案>」→ 送回原会话
    if (isOwner && kind === 'private' && await maybeHandleOwnerQuestionReply(plainContent, key)) return;
    // 生图超额审批：主人私聊里的一句「同意」= 放行一条。
    if (isOwner && kind === 'private') maybeApproveImageRequest(plainContent, key);
    // 记忆卡原料：在静默/审批/命令等分支之前记录，避免「主人说的话没进记忆」。
    noteSecretInInbound(key, plainContent || textContent, isOwner);
    recordMemoryInboxEvent({ key, kind, event, plainContent, textContent, isOwner, quoteTargetIsSelf });
    if (kind === 'group') {
      recordFishWindow(key, displayName, event.user_id, { isOwner });
    }
    const senderIsFish = Boolean(!isOwner && (isFishName(displayName, cfg.fishGuard)
      || cfg.fishGuard?.fishIds?.includes(String(event.user_id))));
    const roleState = readRoleState();

    // 若该会话有挂起的提问/审批，先当作回答处理（用当前消息自己的文字，不含引用原文）。
    // 审批只有管理员消息会被消费；群友消息不能因为“审批挂起”而被吞掉，应继续走正常处理。
    const p = pending.get(key);
    if (canConsumePending(p, isOwner)) {
      await handlePendingAnswer(p, plainContent, key, isOwner, String(event.user_id ?? ''), displayName);
      return;
    }
    // 带 [仅主人] 的提问 + 非主人：不消费、不回传答案、不吞消息，继续走正常群聊。
    if (p && p.kind === 'question' && p.ownerOnly === true && !isOwner && auditOnce('question-deny', key, 60_000)) {
      auditOwner('question.answer', {
        actor: auditActor(event.user_id, false),
        rule: 'ownerOnly',
        decision: 'deny',
        ok: false,
        errorCode: 'not-owner',
        ref: { session: key },
      });
    }

    // 静默模式：群友消息不投递给 agent（只记录）；管理员消息照常
    // 群里被刷屏的 # 短指令（#sl 等）：非主人、非 @/引用，直接不唤醒/不回复。
    // 不拦 owner，也不拦带明确指代的消息；普通话题标签（#B站#）不匹配。
    if (kind === 'group' && !isOwner && cfg.socialV2?.ignoreSpamCommands !== false
        && !quoteTargetIsSelf && !isDirectAddress(plainContent, event, kind)
        && isSpamCommandText(plainContent)) {
      if (logThrottled(`ignore-command:${key}`, 10 * 60_000, `[command-spam] 忽略 ${key} 的短指令：${plainContent.slice(0, 40)}`)) {
        appendActivity(`${key} [忽略指令] ${displayName}：${plainContent.slice(0, 80)}（同类 10 分钟内只记一次）`);
      }
      return;
    }

    if (roleState.mode === 'silent' && !isOwner) {
      appendActivity(`${key}（静默模式）群友 ${event.user_id}：${textContent.slice(0, 80)}`);
      log(`静默模式，忽略群友消息 ${key}`);
      return;
    }

    // 控制类话语：仅管理员（ownerQQ）可下达；群友触发直接拦截
    if (!isOwner && /进入角色扮演|退出角色扮演|切换角色|设置角色|改角色|换角色|关闭角色扮演|开启角色扮演/.test(plainContent)) {
      await sendToQQ(key, '角色切换仅管理员可在管理端操作，群内不支持。');
      return;
    }

    // 管理命令：仅管理员（ownerQQ）可用，且由桥接直接执行（硬性，不经过模型）
    if (plainContent.startsWith('/')) {
      if (!isOwner) {
        if (/^\/role\b/.test(plainContent)) {
          auditOwner('role.switch', {
            actor: auditActor(event.user_id, false),
            rule: 'ownerQQ',
            decision: 'deny',
            ok: false,
            errorCode: 'not-owner',
            ref: { session: key },
          });
        }
        await sendToQQ(key, '管理命令仅管理员可用。');
        return;
      }
      if (plainContent === '/reset' || plainContent === '/new') {
        const old = __ctx.state.sessions[key];
        if (old) {
          __ctx.sessionEpoch++;
          delete __ctx.state.sessions[key];
          modelAppliedSessions.delete(old);
          modelAppliedKeys.delete(old);
          delete __ctx.state.sessionPolicies[key];
          reverse.delete(old);
          collectors.delete(old);
          sendToolSucceededSessions.delete(old);
          pendingSendToolCalls.delete(old);
          v2TurnStartAt.delete(old);
          turnLeaseNoted.delete(old);
          toolCallNames.delete(old);
          social.silentTurns.delete(old);
          social.exitingSessions.delete(old);
          const pe = pending.get(key);
          if (pe) {
            clearTimeout(pe.timer);
            cancelPendingEntry(pe).catch(() => {});
          }
          pending.delete(key);
          queued.delete(key);
          queuedHintAt.delete(key);
          sessionPromises.delete(key);
          drainPromptQueue(key, '会话已重置');
          social.recentMessages.delete(key);
          messageMediaStore.delete(key);
          social.pendingSummaries.delete(key);
          social.states.delete(key);
          social.silentContext.delete(key);
          slangWindows.delete(key);
          slangExtractionCooldowns.delete(key);
          slangSubmitTimes.delete(key);
          cancelSocialTimers(key);
          clearSocialV2Timers(key);
          pendingWakeKeys.delete(key);
          wakeConfigUpdatedKeys.delete(key);
          markReadCalledKeys.delete(key);
          wakeConfigMissCount.delete(key);
          forgetAgentToken(key);
          socialV2.conversations.delete(key);
          seenForwardIds.delete(key);
          saveSocialV2State();
          saveState();
          // 与 retireSession 一致：先终止 DSH 侧排队的工作，再归档（归档只隐藏会话）。
          try { await withTimeout(api.stopSessionWork(old), DSH_CONTROL_TIMEOUT_MS, 'stopSessionWork'); }
          catch (error) { log(`⚠️ 停止旧会话失败 ${key}：${error?.message ?? error}；请在 DSH 检查旧任务`); }
          try { await withTimeout(api.workspace.archiveSession({ sessionId: old }), DSH_CONTROL_TIMEOUT_MS, 'archiveSession'); } catch { /* 可忽略：归档失败只影响控制台列表，旧会话已经停止 */ }
          await sendToQQ(key, '已重置会话，下次消息将开新上下文');
        }
        return;
      }
      if (plainContent === '/status') {
        const rs = readRoleState();
        await sendToQQ(key, `会话 ${__ctx.state.sessions[key] ?? '未创建'}；白名单 ${allowed(kind, id, cfg) ? '通过' : '拦截'}；角色 ${rs.role ?? '无'}；模式 ${rs.mode}`);
        return;
      }
      if (plainContent === '/role' || plainContent.startsWith('/role ')) {
        const name = sanitizeRoleName(plainContent.slice(5).trim());
        if (!name || name === 'off' || name === 'clear') {
          writeRoleState(null, roleState.mode);
          auditOwner('role.switch', {
            actor: auditActor(event.user_id, true),
            rule: 'ownerQQ',
            decision: 'allow',
            ref: { session: key, role: '(clear)' },
          });
          await sendToQQ(key, '已清除角色，恢复正常人格。');
        } else {
          const roleFile = path.join(ROOT, 'roles', name + '.md');
          if (!fs.existsSync(roleFile)) {
            await sendToQQ(key, `角色「${name}」不存在。角色文件放 qq-bridge/roles/ 目录。`);
          } else {
            writeRoleState(name, roleState.mode);
            auditOwner('role.switch', {
              actor: auditActor(event.user_id, true),
              rule: 'ownerQQ',
              decision: 'allow',
              ref: { session: key, role: name },
            });
            await sendToQQ(key, `已切换角色：${name}。`);
          }
        }
        return;
      }
      if (plainContent === '/silent' || plainContent === '/quiet') {
        writeRoleState(roleState.role, 'silent');
        await sendToQQ(key, '已进入静默模式：群友消息不再回复，仅管理员可对话。');
        return;
      }
      if (plainContent === '/active' || plainContent === '/speak') {
        writeRoleState(roleState.role, 'active');
        await sendToQQ(key, '已退出静默模式，恢复正常回复。');
        return;
      }
      // 其余 / 开头内容照常发给 DSH（DSH 的斜杠命令原样执行，如 /model）
    }

    // 二代仿真模式（reserved2）：唤醒调度
    if (__ctx.currentMode === 'reserved2') {
      if (kind === 'group' && cfg.fishGuard?.enabled !== false) {
        await ensureFishGroupName(id);
      }
      const sender = displayName;
      appendSocialV2Message(key, sender, textContent, plainContent, quoteTargetIsSelf, isOwner, event.message_id ?? event.msg_id ?? null, mediaList, event.user_id ?? null, extractForwardIds(event.message ?? []), fileList);
      // 二代同样收集群聊黑话学习素材（AI 自主提交之外，桥接仍自动提取高频陌生词）
      if (kind === 'group') feedSlangWindow(key, sender, plainContent);
      if (socialV2.paused) {
        appendActivity(`${key} [reserved2] AI 已暂停，消息仅入库不唤醒：${textContent.slice(0, 80)}`);
        return;
      }
      const st = getSocialV2State(key);
      const directed = !senderIsFish && (quoteTargetIsSelf || isDirectAddress(textContent, event, kind));
      // 鱼群保护：同一批 bot 同群时先闭嘴。只影响“自动参与群聊”，
      // 被直接叫到/管理员说话仍可回一句（规则可关）。
      const fish = evaluateConversationFishGuard(key, st, {
        directAddress: directed,
        isOwner,
      });
      if (fish.blocked) {
        appendActivity(`${key} [鱼群保护] 本轮不参与：${fishGuardReasonText(fish) || '保护冷却中'}`);
        log(`[鱼群保护] 跳过唤醒 ${key}：${fishGuardReasonText(fish) || '保护冷却中'}`);
        return;
      }
      if (fish.rawBlocked && fish.bypass) {
        st.fishGuardBypass = { at: Date.now(), until: fish.until, reason: fish.reason, direct: !isOwner, owner: isOwner };
        try { saveSocialV2State(); } catch (error) { console.error('[incoming] 保存 fishGuardBypass 失败：', error?.message ?? error); }
        if (isOwner && auditOnce('fish-bypass', key, 60_000)) {
          auditOwner('fish.bypass', {
            actor: auditActor(event.user_id, true),
            rule: 'ownerQQ',
            decision: 'allow',
            ref: { session: key },
          });
        }
      }
      // 对方又开口：上次的收尾记录保留，但标记为「已重开」（下次提示词会说是新的开始）。
      noteClosureReopenV2(key, st, {
        plain: plainContent, text: textContent,
        quoteSelf: quoteTargetIsSelf, directAddress: directed, media: mediaList,
      });
      if (!st.bootstrapSent) {
        // 首次接入也会被「@的是别人」挡住：调换会话、换新会话（retireSession 会把
        // bootstrapSent 置回 false）之后的第一条消息，不能因为 @ 的是 Cetus 就叫醒她。
        // 只跳过这一次唤醒，bootstrapSent 保持 false：下一条真正叫到她的消息仍会带首次接入提示。
        const atStateBoot = atInfo(event?.message, [event?.self_id, __ctx.selfUserId]);
        const idcBoot = identityConfigLive();
        const guardBoot = Boolean(atStateBoot.atOther && !atStateBoot.atSelf && idcBoot.atOtherGuard !== false);
        const otherName = atStateBoot.targets.map((qq) => peerBotName(idcBoot, qq)).find(Boolean);
        if (!guardBoot) {
          st.bootstrapSent = true;
          saveSocialV2State();
          scheduleWakeV2(key, 'bootstrap');
        } else {
          st.lastAtOtherSkipAt = Date.now();
          saveSocialV2State();
          log(`[唤醒] 跳过 ${key}（首次接入）：这条 @ 的是 ${otherName || '别人'}，没有叫你的名字/关键词`);
          appendActivity(`${key} [唤醒] 跳过首次接入：这条 @ 的是 ${otherName || '别人'}`);
        }
      } else {
        const reason = evaluateWakeTriggerV2(key, st, event, kind, textContent, plainContent, quoteTargetIsSelf);
        if (reason) {
          // 收尾后的软冷却只压普通概率唤醒；@/名字/提问/关键词/指定成员/私聊照常醒。
          if (closureSuppressesWake(st.closure, reason, Date.now())) {
            appendActivity(`${key} [收尾] 冷却中，跳过 ${reason} 唤醒：${textContent.slice(0, 60)}`);
            log(`[收尾] ${key} 冷却中，跳过 ${reason} 唤醒`);
          } else {
            // 本地判断（免费漏斗）：命中也不一定值一轮模型。硬触发不拦，dryRun 只统计。
            const gate = evaluateLocalWakeFilterV2(key, st, reason, plainContent, directed, kind === 'private');
            if (gate.blocked && !gate.dryRun) {
              appendActivity(`${key} [本地判断] 拦下 ${reason}：${gate.label || gate.reason}`);
            } else {
              scheduleWakeV2(key, reason);
            }
          }
        }
      }
      appendActivity(`${key} [reserved2] 消息已入未读：${textContent.slice(0, 80)}`);
      return;
    }

    // 黑话学习素材：只从群聊普通消息进入滚动窗口（命令/角色控制语不学；只学当前消息自己的文字，不学引用原文）
    if (kind === 'group') {
      feedSlangWindow(key, event.sender?.card || event.sender?.nickname || String(event.user_id), plainContent);
    }

    // 鱼群保护：chat / reserved 模式也走同一套判定（reserved2 在下面的分支里单独拦）。
    if (kind === 'group' && !isOwner && cfg.fishGuard?.enabled !== false
        && (__ctx.currentMode === 'chat' || __ctx.currentMode === 'reserved')) {
      await ensureFishGroupName(id);
      const directed = !senderIsFish && (quoteTargetIsSelf || isDirectAddress(textContent, event, kind));
      const st = getSocialV2State(key);
      const fish = evaluateConversationFishGuard(key, st, {
        messages: fishChatWindows.get(key) ?? [],
        directAddress: directed,
        isOwner: false,
      });
      if (fish.blocked) {
        appendActivity(`${key} [鱼群保护] 本轮不参与：${fishGuardReasonText(fish) || '保护中'}`);
        log(`[鱼群保护] 跳过群聊回复 ${key}：${fishGuardReasonText(fish) || '保护中'}`);
        return;
      }
      // 2026-10-23 修：以前这里只放行“接收”，发送时 fishGuardSendBlock 会重新判一次；
      // chat / reserved 模式的 unread 可能已被读掉，直呼证据消失 → 又被硬拦。
      // 和 reserved2 一样落一个 10 分钟 bypass，发送时才能真的回那一句。
      if (fish.rawBlocked && fish.bypass) {
        st.fishGuardBypass = { at: Date.now(), until: fish.until, reason: fish.reason, direct: directed, owner: false };
        try { saveSocialV2State(); } catch (error) { console.error('[incoming] 保存 fishGuardBypass 失败：', error?.message ?? error); }
      }
    }

    // 角色扮演提示注入（仅注入给 agent，不影响群友之间的正常对话语义）
    const roleHint = currentRoleHint(key);

    // 最近聊天上下文：先取「当前消息之前」的窗口，再把当前消息记进窗口。
    const recentBlock = __ctx.currentMode === 'chat' ? buildRecentChatBlock(key) : '';
    recordRecentChat(
      key,
      `${event.sender?.card || event.sender?.nickname || String(event.user_id)}(${String(event.user_id)})`,
      textContent
    );

    // 生物钟（chat 模式）：离线时只回应「明确叫它」的消息，其余只记录不接话。
    // 在线时行为和以前一样，照常回消息。
    if (__ctx.currentMode === 'chat' && kind === 'group' && !isOwner && cfg.chat?.presence?.enabled !== false) {
      const st = presenceState(key);
      // 只要这条消息 @ 的是别人，就不算「叫醒我」——但**同时 @ 我**时仍然算。
      // self_id 缺失时回退 selfUserId，避免 SnowLuma 事件字段差异把 @ 全丢掉。
      const atState = atInfo(event?.message, [event?.self_id, __ctx.selfUserId]);
      const called = atState.atSelf || (!atState.atOther && (quoteTargetIsSelf || isDirectAddress(textContent, event, kind)));
      if (called) {
        if (!st.online) log(`[生物钟] 被叫醒 ${key}`);
        wakePresence(key);
      } else if (!st.online) {
        appendActivity(`${key} [生物钟] 离线中，未接话：${textContent.slice(0, 50)}`);
        log(`[生物钟] 离线，跳过 ${key}（${plainContent.slice(0, 40)}）`);
        return;
      }
    }

    // 群聊「别人之间的对话」判定（chat 模式）：
    // 只有**明确指向别人**才算——@ 了别人，或者引用回复的是别人的消息。
    // 其余消息（包括普通闲聊、没叫名字的发言）一律正常回复，保持参与度。
    // 判定为「在跟别人说话」时，默认不插话，仅按概率附和；附和时提示它可以只输出 [SILENT]。
    // 关闭方式：config.json → chat.addressFilter.enabled = false
    let chimeInHint = '';
    if (__ctx.currentMode === 'chat' && kind === 'group' && !isOwner && cfg.chat?.addressFilter?.enabled !== false) {
      const segs = Array.isArray(event?.message) ? event.message : [];
      const selfId = String(event?.self_id ?? '');
      const atOther = segs.some((seg) => {
        if (seg?.type !== 'at') return false;
        const qq = String(seg.data?.qq ?? '');
        return qq !== '' && qq !== 'all' && qq !== selfId;
      });
      const quotesOther = !quoteTargetIsSelf && String(textContent ?? '').includes('[引用');
      if (atOther || quotesOther) {
        const silenceP = Math.max(0, Math.min(1, Number(cfg.chat?.addressFilter?.silenceWhenAddressedToOther ?? 0.4)));
        const senderName = event.sender?.card || event.sender?.nickname || String(event.user_id);
        if (Math.random() < silenceP) {
          appendActivity(`${key} 别人之间在聊（@或引用别人），未接话：${textContent.slice(0, 60)}`);
          log(`群聊在叫别人，跳过 ${key}（${senderName}：${plainContent.slice(0, 40)}）`);
          return;
        }
        chimeInHint = '【注意：这条消息像是在跟另一个人说话（@ 或引用的是别人）。但如果结合上面的记录看，它其实是在说你（比如用「她」指你、或者在议论你），那就当成在跟你说话，正常回应。真没什么想附和的话，就只输出 [SILENT]，别抢话。】\n';
        log(`群聊在叫别人，随机附和 ${key}（${senderName}：${plainContent.slice(0, 40)}）`);
      }
    }

    // 合体插件：只把“真正进入正常处理的群消息”写进公开 feed。
    // 私信、命令、静默模式、审批回答都不会到这里；后续的隐私过滤在插件侧完成。
    if (kind === 'group' && plainContent && !plainContent.startsWith('/')) {
      appendPublicFeed({
        groupId: String(event.group_id ?? id),
        senderId: String(event.user_id ?? ''),
        senderName: String(event.sender?.card || event.sender?.nickname || event.user_id || ''),
        text: plainContent,
        isOwner,
      });
    }

    // 群聊里带发送者信息，私聊不用；角色提示注入到消息开头（agent 可见）；
    // 管理员消息带身份标记（供 agent 识别，但其权限仍受工具面硬限制）
    // 发送者后面必须带 QQ 号：人格卡里的「称呼表」是按 QQ 号映射的，
    // 只给昵称的话模型根本对不上号（曾出现「表里写 omm，实际却叫阿零」）。
    const senderLabel = `${event.sender?.card || event.sender?.nickname || String(event.user_id)}(${String(event.user_id)})`;
    // 群友提到 B 站 / 视频 / 某次看片时，按关键词从完整记忆里捞几条相关细节，
    // 和常驻的「B站记忆简报」互补：简报给身份和最近见闻，检索给具体那次。
    const biliRecall = cfg.biliBridge?.enabled && cfg.biliBridge?.memory?.enabled !== false
      ? biliMemory.recallBlock(textContent)
      : '';
    const promptText = (quotaHint ? quotaHint + '\n\n' : '') + recentBlock + (roleHint ? roleHint + '\n\n' : '') + (biliRecall ? biliRecall + '\n\n' : '') + chimeInHint
      + (isOwner ? ownerMessageTag() : '')
      + peerAliasTagV2(key, isOwner)
      + senderLabel + '：' + textContent
      + mediaHintFor(key, messageRef, mediaList);

    appendActivity(`${key} ${isOwner ? '管理员' : '群友'} ${event.sender?.nickname || event.user_id}：${textContent.slice(0, 80)}`);

    // 仿真群友模式：reserved 走状态机（观望/活跃/试探/退场）
    if (isSocialEnabled()) {
      const sender = kind === 'group' ? (event.sender?.card || event.sender?.nickname || String(event.user_id)) : (String(event.sender?.card || event.sender?.nickname || '').trim() || '私聊');
      appendRecentMessage(key, sender, textContent, plainContent, quoteTargetIsSelf, isOwner, mediaList, messageRef, String(event.user_id ?? '')); // AI 始终感知
      const st = socialState(key);

      // 退场中：收尾发言发出前不再接话，新消息进入摘要
      if (st.phase === 'exiting') {
        appendSummary(key, sender, textContent, plainContent, isOwner, mediaList, messageRef);
        log(`社交模式：${key} 退场中，新消息转入摘要`);
        return;
      }

      // 活跃超时：即使群里一直有人说话，到达随机上限后也主动收尾退场
      if (st.phase === 'active' && triggerActiveDurationExit(key, st, Date.now())) {
        appendSummary(key, sender, textContent, plainContent, isOwner, mediaList, messageRef);
        log(`社交模式：${key} 活跃超时退场中，新消息转入摘要`);
        return;
      }

      // 活跃 / 试探中：有新消息 → 保持活跃（或从试探回到活跃）
      if (st.phase === 'active' || st.phase === 'probing') {
        st.phase = 'active';
        st.lastActiveMessageAt = Date.now();
        st.probeDeadline = 0;
        // 私聊：发给你就是叫你，直接即时投递，不等轮询、不参与沉默
        if (kind === 'private') {
          const biliRecall = cfg.biliBridge?.enabled && cfg.biliBridge?.memory?.enabled !== false
            ? biliMemory.recallBlock(textContent)
            : '';
          const promptText = `${quotaHint ? quotaHint + '\n\n' : ''}${roleHint ? roleHint + '\n\n' : ''}${biliRecall ? biliRecall + '\n\n' : ''}${isOwner ? ownerMessageTag() : ''}${peerAliasTagV2(key, isOwner)}${textContent}${mediaHintFor(key, messageRef, mediaList)}${kind === 'private' ? filesHintForPromptV2(fileList, event.message_id ?? event.msg_id ?? null) : ''}`;
          scheduleSocialReply(
            key, promptText,
            Number(cfg.social?.activeReplyDelayMinMs ?? 2000),
            Number(cfg.social?.activeReplyDelayMaxMs ?? 8000),
            '私聊即时回应',
            false,
            mediaList
          );
          log(`社交模式：${key} 私聊活跃中收到消息，即时投递`);
          return;
        }
        log(`社交模式：${key} 活跃中收到消息，等待批量检测`);
        return;
      }

      // 启动阶段（观望）：触发条件 ① 明确对 AI 说（含引用机器人自己） ② 普通消息小概率
      // 指向性判断只基于当前消息自己的文字，不把引用原文算作“在叫 AI”
      const direct = isDirectAddress(plainContent, event, kind) || quoteTargetIsSelf;
      const randomTrigger = Math.random() < Number(cfg.social?.triggerProbability ?? 0.15);
      if (!direct && !randomTrigger) {
        appendSummary(key, sender, textContent, plainContent, isOwner, mediaList, messageRef);
        log(`社交模式：观望中未触发 ${key}（${sender}：${plainContent.slice(0, 40)}）`);
        return;
      }

      // 触发成功：进入活跃，贴最近上下文 + 当前消息 + 人格（仅此一次），让 AI 回复
      enterActive(key);
      const roleHint = currentRoleHint(key);
      const currentLine = (isOwner && kind === 'private')
        ? `${ownerMessageTag()}${sender}：${textContent}`
        : `${speakerLabel(key, sender, String(event.user_id ?? ''))}：${textContent}`;
      const directionHint = textContent.includes('[引用') ? DIRECTION_HINT + '\n' : '';
      const replyInstruction = direct
        ? `请回复消息。\n${directionHint}${SPACE_SPLIT_HINT}`
        : `请根据情况决定是否回复。如果不需要回应、想潜水/不接话，请只输出 ${SILENT_MARKER}；否则正常回复。\n${directionHint}${SPACE_SPLIT_HINT}`;
      const biliRecall = cfg.biliBridge?.enabled && cfg.biliBridge?.memory?.enabled !== false
        ? biliMemory.recallBlock(textContent)
        : '';
      const promptText = `${quotaHint ? quotaHint + '\n\n' : ''}${roleHint ? roleHint + '\n\n' : ''}${biliRecall ? biliRecall + '\n\n' : ''}【群聊上下文】\n${buildContextBlock(key)}\n【当前消息】${currentLine}${mediaHintFor(key, messageRef, mediaList)}${kind === 'private' ? filesHintForPromptV2(fileList, event.message_id ?? event.msg_id ?? null) : ''}\n\n${replyInstruction}`;
      if (isOwner && kind === 'private') {
        log(`社交模式：管理员私聊触发，立即投递 ${key}`);
        await deliverPrompt(key, promptText, { media: mediaList });
      } else {
        scheduleSocialReply(
          key, promptText,
          Number(cfg.social?.activeReplyDelayMinMs ?? 2000),
          Number(cfg.social?.activeReplyDelayMaxMs ?? 8000),
          '触发进入活跃',
          false,
          mediaList
        );
      }
      return;
    }

    // DSH 重启容错：DSH 不可用时消息入队（不丢），恢复后自动补投
    if (!__ctx.dshReady) {
      const items = queued.get(key) ?? [];
      if (items.length >= QUEUE_MAX) {
        items.shift();
        log(`队列满（${QUEUE_MAX}），丢弃最旧消息 (${key})`);
      }
      items.push({ promptText, media: mediaList });
      queued.set(key, items);
      persistQueue();
      const now = Date.now();
      if ((queuedHintAt.get(key) ?? 0) + QUEUE_HINT_COOLDOWN_MS < now) {
        queuedHintAt.set(key, now);
        await sendToQQ(key, '⏳ 系统服务重启中，消息已排队，恢复后自动处理。');
      }
      log(`DSH 不可用，消息入队 (${key})`);
      return;
    }

    let sessionId;
    try {
      sessionId = await ensureSession(key);
    } catch (error) {
      if (String(error?.message ?? error).includes('会话创建期间已重置')) {
        enqueueForRetry(key, promptText, { media: mediaList });
        return;
      }
      throw error;
    }
    let content = [{ type: 'text', text: withAlignmentContext(key, withContactContext(key, withSlangContext(promptText))) }];
    if (Array.isArray(mediaList) && mediaList.length > 0) {
      const imageParts = await resolveMediaList(mediaList);
      content = [{ type: 'text', text: withAlignmentContext(key, withContactContext(key, withSlangContext(promptText))) }, ...imageParts];
    }
    if (!isCurrentSession(key, sessionId)) throw new Error('投递前会话已重置或权限已变化');
    const accepted = await api.sessions.prompt({
      sessionId,
      mode: 'queue',
      content
    });
    if (!accepted.result.ok) {
      const errText = `${accepted.result.error.code}: ${accepted.result.error.message}`;
      const safeErrText = shouldAuditKey(key) && SENSITIVE_RE.test(errText) ? '（含敏感信息，已隐藏）' : errText;
      await sendToQQ(key, `⚠️ 消息未被接受：${safeErrText}`);
      return;
    }
    commitQuotaFarewell(key, promptText);
    if (accepted.result.value.command) {
      // 斜杠命令直接有结果，不走模型
      if (accepted.result.value.command.text) await auditAndSend(key, mdToPlain(accepted.result.value.command.text));
      return;
    }
    if (cfg.ackMessage && __ctx.currentMode !== 'reserved2') await sendToQQ(key, cfg.ackMessage);
    log(`已投递 ${key}: ${promptText.slice(0, 80)}${promptText.length > 80 ? '…' : ''}`);
  }
}
