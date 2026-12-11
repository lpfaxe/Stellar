/**
 * /api/socialV2/* 桥接路由处理器（从 src/bridge.js 机械拆分）。
 *
 * 边界：
 * - 所有前序鉴权、模式隔离（reserved2）、暂停/关闭总闸、adminOnlyV2Paths 与 CSRF 检查
 *   均仍在 src/bridge.js 的 startConsoleServer() 中完成；
 * - 所有跨领域状态与运行时依赖（含 VM 测试桩与可变 let 的 getter/setter）均通过 ctx 注入，
 *   不直接读取外部全局状态，以保证 audit-bridge-harness VM 沙箱与生产环境行为逐字一致。
 */
export async function handleSocialV2Routes(req, res, url, ctx) {
  const {
    ACTIVE_WAIT_LEASE_MS, AbortSignal, FEEDBACK_FILE, GROUP_LINK_HINT, GROUP_POLICY_FILE, LIMIT_MUTE_FILE, MAX_MEDIA_BYTES, MAX_MEDIA_PIXELS,
    ROOT, SEND_TIMES_MAX, SENSITIVE_RE, SLANG_STATUS, TOOL_LOG_FILE, WAIT_STREAK_LIMIT, WAIT_STREAK_RESET_MS, acknowledgeMessagesV2,
    activeWaits, agentTokenOk, allowSlangSubmit, api, appendActivity, appendFeedbackEntry, appendMemoryV2, appendOutbound,
    applyGroupLinkGuard, applyStickerNoteV2, assertGroupMember, assessClosureV2, atomicWriteJson, bot, buildContextSnapshot, buildSlangContext,
    buildStickerContext, buildStickerFile, buildStickerStrategyHint, buildWakeSnapshotV2, cancelReplyCheckV2, canonicalV2Key, captureSendGuard,
    cfg, clearAllPendingWakeLeases, clearAllSocialV2Timers, clearTimeout, closeConversationV2, closureConfigV2, closureStatus, collectSnapshotFilesV2,
    collectStickerV2, collectors, computeGapsV2, computeWakeSafetyV2, confirmedSlangListV2, createSlangEntry, currentRoleHint, currentRoleHintV2,
    douyinLinksIn, drainAllPromptQueues, ensureGroupMeta, ensureWakeableV2, escapeCqText, feedbackTimes, fetch, fetchMediaData,
    findCjkSpaceWarning, findSplitBoundaryWarning, fishGuardSendBlock, forgetAgentToken, formatForwardResponse, formatMemoryV2, formatParticipationV2, formatStickerList,
    forwardDigestForResult, forwardIdsInMessages, fs, gateEvents, getImageDimensions, getSocialV2State, getStickerImageData, groupLinkPolicyOn,
    groupProfile, handleIncoming, initialPromptMaxChars, initialPrompts, isDirectedAtAi, isSleepingConfigV2,
    KNOWN_AGENT_TOKENS, loadOutboundImage, log, logThrottled, looksLikeUnfinished, markReadCalledKeys, mediaFallbackText, memoryCardPromptBlock, memoryDbEngine,
    memoryMode, memoryModeHint, mergeEvidence, mimeFromBuffer, mimeFromUrl, modeAllowed, modelAppliedKeys, modelAppliedSessions,
    normalizeGroupPolicy, normalizeHistoryConfig, normalizeLocalFilter, normalizeSpeakerIdsV2, noteModelMessagesV2, onebotSendSegments, ownerScopedKeyOf, path,
    pendingSendToolCalls, pendingWakeKeys, personaInjectionMode, pickWakeTriggersV2, preSleepWaitBlockedV2, probeVoiceDurationMs, promptFileSlug, publicSlangEntry,
    queueSlangTask, readBody, readConfigObject, readFeedbackEntries, readGroupPolicy, readLimitMutes, readRoleState, readThroughSeqV2,
    readToolLog, recordSentMessagesV2, redactKnownTokensOnly, refreshAllDefaultWakeConfigsV2, rememberForwardFiles, replyTimingV2, reportLimitEvent, requestedReadThroughSeqV2,
    resolveReplyInfo, resolveReplyTargetV2, retireSession, reverse, runHistoryCatchUp, runSlangResearch, safeFetchBuffer, saveSlangStore,
    saveSocialV2State, saveState, scheduleProactiveCheckV2, scheduleReplyCheckV2, seenForwardIds, seenForwardMedia, selectWaitBatch, selfIdentityTextV2,
    sendJson, sendMessagesV2, sendRateLimitInfo, sendStickerV2, sendToolSucceededSessions, sendWakePromptV2, sessionModels, sessionPromises,
    setInitialPrompt, setStickerRemarkV2, setupSleepTimerV2, shouldBlockSilentReply, sleep, socialV2, stickerEnabled,
    stickerMatchDueV2, stickerMatchFor, stopRetiredSessionWork, suggestQuietMsV2, syncStickerLibrary, synthesizeVoiceMp3, text,
    tokenGuardSendBlock, tokenlessTurnForKey, toolCallNames, truncateText, turnLeaseNoted, unreadNoticeV2, v2SessionAllowed, v2ToolEnabled,
    v2TurnStartAt, voiceBudgetBlock, voiceSettings, voiceTargetAllowed, waitStreaks, wakeConfigMissCount, wakeConfigUpdatedKeys, wakeGuardSnapshot,
    writePromptFile,
  } = ctx;

  if (req.method === 'GET' && url.pathname === '/api/socialV2/config') {
    sendJson({ ok: true, config: cfg.socialV2 ?? {} });
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/socialV2/config') {
    const body = await readBody();
    const configFile = path.join(ROOT, 'config.json');
    const file = readConfigObject(configFile);
    // current 必须是「当前**生效**的 socialV2」，而不是文件里恰好写着的那一份。
    //
    // config.json 里没有 socialV2 段（或该段不是普通对象）时，旧写法 current={} 会让下面所有
    // `current.xxx ?? 默认` 的兜底全部落空，并把只剩本次提交字段的段落盘。最危险的一处是工具开关
    // 归一化：`typeof merged.tools[k] !== 'boolean'` 时写的是 `current.tools?.[k] !== false` ——
    // current 为空 → undefined !== false → true，于是**一次控制台保存就把默认关闭的
    // setStickerRemark 静默打开**（它默认 false 是有意的：那是个风险操作）。cfg.socialV2 是「文件 + 默认值」深度合并后的运行时配置，
    // 用它兜底才和真正生效的设置一致（也就不会再出现"文件里没有 → 保存一次就变了"）。
    const fileV2 = (file.socialV2 && typeof file.socialV2 === 'object' && !Array.isArray(file.socialV2))
      ? file.socialV2
      : null;
    const current = fileV2 ?? ((cfg.socialV2 && typeof cfg.socialV2 === 'object') ? cfg.socialV2 : {});
    const merged = { ...current, ...body };
    // 子对象必须是非 null 对象；null/数组/基本类型会覆盖默认值导致工具开关被绕过，这里直接保留当前值。
    for (const sub of ['tools', 'wake', 'send', 'wait', 'proactive', 'sticker', 'feedback', 'context', 'tokenGuard', 'history']) {
      if (body[sub] !== undefined && (body[sub] === null || typeof body[sub] !== 'object' || Array.isArray(body[sub]))) {
        merged[sub] = current[sub] ?? {};
      }
    }
    if (merged.autoReplyCheckMs !== undefined) {
      const n = Number(merged.autoReplyCheckMs);
      merged.autoReplyCheckMs = Number.isFinite(n) ? Math.max(1000, Math.round(n)) : (current.autoReplyCheckMs ?? 30000);
    }
    // tools：只接受布尔开关
    const toolFlags = ['getPrompt', 'getUnread', 'getRecent', 'socialState', 'sendGroup', 'sendPrivate', 'reply', 'sendBurst', 'sendMessage', 'sendImage', 'waitMessages', 'feedback', 'getMyRecent', 'getMessageDetail', 'getActiveMembers', 'setWakeConfig', 'markRead', 'memory', 'slangQuery', 'slangSubmit', 'getImages', 'getForwardMsg', 'sendPoke', 'listStickers', 'getStickerImage', 'sendSticker', 'setStickerRemark', 'stickerNote', 'collectSticker', 'getSelfImage'];
    if (body.tools && typeof body.tools === 'object') {
      merged.tools = { ...(current.tools ?? {}), ...body.tools };
      for (const k of toolFlags) {
        if (typeof merged.tools[k] !== 'boolean') merged.tools[k] = current.tools?.[k] !== false;
      }
    }
    // wake：数值与字符串数组归一化
    if (body.wake && typeof body.wake === 'object') {
      merged.wake = { ...(current.wake ?? {}), ...body.wake };
      for (const k of ['sleepMinMs', 'sleepMaxMs', 'recommendedSleepMinMs', 'recommendedSleepMaxMs', 'recommendedProbability', 'batchWindowMs', 'batchWindowPrivateMs', 'batchWindowDirectMs', 'maxWakePerMinute', 'maxWakePerHour', 'noActionLimit', 'backlogMaxSessions', 'maxWakeConfigReminders', 'preSleepWaitMs', 'groupFollowupWindowMs', 'groupChimeMinGapMs', 'smallGroupMaxMembers']) {
        if (merged.wake[k] !== undefined) {
          const n = Number(merged.wake[k]);
          merged.wake[k] = Number.isFinite(n) ? n : current.wake?.[k] ?? 0;
          // 毫秒/次数类字段统一非负取整；概率字段单独 clamp。
          if (k !== 'recommendedProbability') merged.wake[k] = Math.max(0, Math.round(merged.wake[k]));
        }
      }
      if (merged.wake.recommendedProbability !== undefined) merged.wake.recommendedProbability = Math.min(1, Math.max(0, Number(merged.wake.recommendedProbability) || 0));
      // 群聊续聊/插话两个概率也要夹到 [0,1]：写 2 不该变成「每条必醒」，写负数也不该变成关闭。
      for (const k of ['groupFollowupProbability', 'groupChimeProbability']) {
        if (merged.wake[k] !== undefined) merged.wake[k] = Math.min(1, Math.max(0, Number(merged.wake[k]) || 0));
      }
      if (merged.wake.preSleepWaitEnabled !== undefined) merged.wake.preSleepWaitEnabled = merged.wake.preSleepWaitEnabled === true;
      if (merged.wake.recommendedDefaultInfinite !== undefined) merged.wake.recommendedDefaultInfinite = merged.wake.recommendedDefaultInfinite === true;
      if (merged.wake.recommendedPoke !== undefined) merged.wake.recommendedPoke = merged.wake.recommendedPoke === true;
      if (merged.wake.recommendedKeywords !== undefined) {
        merged.wake.recommendedKeywords = (Array.isArray(merged.wake.recommendedKeywords) ? merged.wake.recommendedKeywords : String(merged.wake.recommendedKeywords).split(/[,，\s]+/)).map(String).filter(Boolean);
      }
      if (merged.wake.defaultMode !== 'active') merged.wake.defaultMode = 'diving';
      if (merged.wake.recommendedHint !== undefined) merged.wake.recommendedHint = String(merged.wake.recommendedHint ?? '');
    }
    // send：数值归一化
    if (body.send && typeof body.send === 'object') {
      merged.send = { ...(current.send ?? {}), ...body.send };
      for (const k of ['burstMaxMessages', 'burstIntervalMinMs', 'burstIntervalMaxMs', 'longGapProbability', 'longGapMinMs', 'longGapMaxMs', 'maxSendPerMinute', 'maxSendPerHour', 'maxSendPerDay', 'maxMessageChars', 'maxGapMs', 'gapBaseMs', 'gapPerCharMs']) {
        if (merged.send[k] !== undefined) {
          const n = Number(merged.send[k]);
          merged.send[k] = Number.isFinite(n) ? n : current.send?.[k] ?? 0;
          // 次数/毫秒/字符数统一非负取整；概率字段单独 clamp。
          if (k !== 'longGapProbability') merged.send[k] = Math.max(0, Math.round(merged.send[k]));
        }
      }
      if (merged.send.longGapProbability !== undefined) merged.send.longGapProbability = Math.min(1, Math.max(0, Number(merged.send.longGapProbability) || 0));
      if (merged.send.burstEnabled !== undefined) merged.send.burstEnabled = merged.send.burstEnabled === true;
      if (merged.send.recommendedHint !== undefined) merged.send.recommendedHint = String(merged.send.recommendedHint ?? '');
    }
    // tokenGuard：Token 防爆破数值归一化
    if (body.tokenGuard && typeof body.tokenGuard === 'object') {
      merged.tokenGuard = { ...(current.tokenGuard ?? {}), ...body.tokenGuard };
      if (merged.tokenGuard.enabled !== undefined) merged.tokenGuard.enabled = merged.tokenGuard.enabled === true;
      if (merged.tokenGuard.directBypassGap !== undefined) merged.tokenGuard.directBypassGap = merged.tokenGuard.directBypassGap === true;
      for (const k of ['maxWakesPerDay', 'privateMaxWakesPerDay', 'minWakeGapMs', 'maxOutboundPerTurn', 'maxDailyCostCNY']) {
        if (merged.tokenGuard[k] !== undefined) {
          const n = Number(merged.tokenGuard[k]);
          merged.tokenGuard[k] = Number.isFinite(n) ? Math.max(0, n) : current.tokenGuard?.[k] ?? 0;
          if (k !== 'maxDailyCostCNY') merged.tokenGuard[k] = Math.round(merged.tokenGuard[k]);
        }
      }
    }
    // wait：数值归一化
    if (body.wait && typeof body.wait === 'object') {
      merged.wait = { ...(current.wait ?? {}), ...body.wait };
      for (const k of ['defaultMs', 'minMs', 'maxMs', 'defaultQuietMs', 'minQuietAfterNewMs', 'maxBatchMessages', 'maxBatchChars']) {
        if (merged.wait[k] !== undefined) {
          const n = Number(merged.wait[k]);
          merged.wait[k] = Number.isFinite(n) ? Math.max(0, Math.round(n)) : current.wait?.[k] ?? 5000;
        }
      }
    }
    // proactive：主动机会参数
    if (body.proactive && typeof body.proactive === 'object') {
      merged.proactive = { ...(current.proactive ?? {}), ...body.proactive };
      for (const k of ['checkIntervalMinMs', 'checkIntervalMaxMs', 'idleThresholdMs', 'probability']) {
        if (merged.proactive[k] !== undefined) {
          const n = Number(merged.proactive[k]);
          merged.proactive[k] = Number.isFinite(n) ? n : current.proactive?.[k] ?? 0;
          // 毫秒类字段统一非负取整；概率字段单独 clamp。
          if (k !== 'probability') merged.proactive[k] = Math.max(0, Math.round(merged.proactive[k]));
        }
      }
      if (merged.proactive.enabled !== undefined) merged.proactive.enabled = merged.proactive.enabled === true;
      if (merged.proactive.probability !== undefined) merged.proactive.probability = Math.min(1, Math.max(0, Number(merged.proactive.probability) || 0));
    }
    // sticker：表情包体系参数归一化
    if (body.sticker && typeof body.sticker === 'object') {
      merged.sticker = { ...(current.sticker ?? {}), ...body.sticker };
      if (merged.sticker.enabled !== undefined) merged.sticker.enabled = merged.sticker.enabled === true;
      for (const k of ['syncTtlMs', 'maxListCount', 'promptMaxStickers']) {
        if (merged.sticker[k] !== undefined) {
          const n = Number(merged.sticker[k]);
          merged.sticker[k] = Number.isFinite(n) ? Math.max(0, Math.round(n)) : current.sticker?.[k] ?? 0;
        }
      }
      if (merged.sticker.maxListCount !== undefined) merged.sticker.maxListCount = Math.min(500, Math.max(1, merged.sticker.maxListCount));
      if (merged.sticker.promptMaxStickers !== undefined) merged.sticker.promptMaxStickers = Math.min(30, Math.max(1, merged.sticker.promptMaxStickers));
      if (merged.sticker.includeInPrompt !== undefined) merged.sticker.includeInPrompt = merged.sticker.includeInPrompt === true;
      if (body.sticker.collect && typeof body.sticker.collect === 'object') {
        merged.sticker.collect = { ...(current.sticker?.collect ?? {}), ...body.sticker.collect };
        if (merged.sticker.collect.enabled !== undefined) merged.sticker.collect.enabled = merged.sticker.collect.enabled === true;
        for (const k of ['maxPerMinute', 'maxPerHour', 'maxRemarkChars']) {
          if (merged.sticker.collect[k] !== undefined) {
            const n = Number(merged.sticker.collect[k]);
            merged.sticker.collect[k] = Number.isFinite(n) ? Math.max(0, Math.round(n)) : current.sticker?.collect?.[k] ?? 0;
          }
        }
      }
    }
    // vision：图片能力 auto / true / false
    if (body.vision && typeof body.vision === 'object') {
      merged.vision = { ...(current.vision ?? {}), ...body.vision };
      const mode = String(merged.vision.imageInput ?? 'auto').toLowerCase();
      merged.vision.imageInput = ['auto', 'true', 'false'].includes(mode) ? mode : 'auto';
    }
    // feedback：数值/布尔归一化
    if (body.feedback && typeof body.feedback === 'object') {
      merged.feedback = { ...(current.feedback ?? {}), ...body.feedback };
      if (merged.feedback.maxLength !== undefined) {
        const n = Number(merged.feedback.maxLength);
        merged.feedback.maxLength = Number.isFinite(n) ? Math.max(1, Math.round(n)) : current.feedback?.maxLength ?? 500;
      }
      if (merged.feedback.notifyOwnerOnError !== undefined) merged.feedback.notifyOwnerOnError = merged.feedback.notifyOwnerOnError === true;
    }
    // context：数值归一化
    if (body.context && typeof body.context === 'object') {
      merged.context = { ...(current.context ?? {}), ...body.context };
      for (const k of ['recentLimit', 'unreadLimit', 'contextWindow']) {
        if (merged.context[k] !== undefined) {
          const n = Number(merged.context[k]);
          merged.context[k] = Number.isFinite(n) ? Math.max(1, Math.round(n)) : current.context?.[k] ?? 20;
        }
      }
      for (const [name, fallback, min, max] of [['wakeMessageLimit', 12, 1, 100], ['wakeRecentLimit', 4, 0, 20], ['wakeMaxChars', 6000, 500, 20000]]) {
        const n = Number(merged.context[name] ?? fallback);
        merged.context[name] = Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
      }
      // 会话滚动（2026-11-04）：阈值必须收敛到安全区间——0 = 该维度不启用，
      // 但 0 也是"每次都换"的危险值，所以 token/轮数阈值允许 0，其余有下限。
      for (const [name, fallback, min, max] of [
        ['rolloverContextTokens', 500000, 0, 2_000_000],
        ['rolloverTurns', 0, 0, 100_000],
        ['rolloverKeepRecent', 24, 4, 200],
        ['rolloverSummaryMaxChars', 700, 120, 4000],
        ['rolloverMinTurns', 2, 0, 1000]
      ]) {
        const n = Number(merged.context[name] ?? fallback);
        merged.context[name] = Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
      }
      if (merged.context.rolloverEnabled !== undefined) merged.context.rolloverEnabled = merged.context.rolloverEnabled !== false;
      if (merged.context.rolloverSummary !== undefined) merged.context.rolloverSummary = merged.context.rolloverSummary !== false;
      if (merged.context.inlineWakeMessages !== undefined) merged.context.inlineWakeMessages = merged.context.inlineWakeMessages === true;
      // 2026-10-26：唤醒快照默认"从最近往回看"（更早的未读折叠）；显式 false 可恢复旧行为。
      if (merged.context.wakeFoldOld !== undefined) merged.context.wakeFoldOld = merged.context.wakeFoldOld !== false;
    }
    // history：上线补历史消息。只接受完整归一化后的对象，避免旧控制台/半套字段把默认值冲掉。
    if (body.history && typeof body.history === 'object') {
      merged.history = normalizeHistoryConfig({ ...(current.history ?? {}), ...body.history });
    }
    if (merged.enabled !== undefined) merged.enabled = merged.enabled === true;
    if (merged.provideRecommendations !== undefined) merged.provideRecommendations = merged.provideRecommendations === true;
    if (merged.agentPreset !== undefined) merged.agentPreset = String(merged.agentPreset ?? '');
    file.socialV2 = merged;
    atomicWriteJson(configFile, file);
    cfg.socialV2 = { ...(cfg.socialV2 ?? {}), ...merged };
    // 仅当“会影响默认唤醒配置”的字段变化时，才同步到仍使用默认配置的现有会话。
    // 避免只改发送/等待/工具开关时，意外重置正在等待的潜水/唤醒计划。
    const WAKE_DEFAULT_KEYS = [
      'defaultMode', 'recommendedDefaultInfinite',
      'recommendedSleepMinMs', 'recommendedSleepMaxMs',
      'recommendedProbability', 'recommendedKeywords',
      'recommendedAtMention', 'recommendedNameMention', 'recommendedQuestion', 'recommendedPoke',
      'sleepMinMs', 'sleepMaxMs', 'batchWindowMs',
      'batchWindowPrivateMs', 'batchWindowDirectMs'
    ];
    const wakeDefaultChanged = body.wake && typeof body.wake === 'object' &&
      WAKE_DEFAULT_KEYS.some((k) => Object.prototype.hasOwnProperty.call(body.wake, k));
    if (wakeDefaultChanged) refreshAllDefaultWakeConfigsV2();
    // 工具面变了必须换会话（2026-11-04）：工具定义是缓存前缀的一部分，
    // 中途增删会让整段前缀失效；而 MCP 工具表在 DSH 启动时就已固化，
    // 只有新建出来的会话才会拿到新工具面。
    if (body.tools && typeof body.tools === 'object') {
      const keys = Object.keys(ctx.state.sessions);
      for (const k of keys) retireSession(k);
      if (keys.length) log(`控制台：工具开关变化，已退役 ${keys.length} 个会话（下次唤醒按新工具面新建）`);
    }
    log('控制台：二代仿真配置已更新');
    sendJson({ ok: true, config: cfg.socialV2 });
    return true;
  }
  if (req.method === 'GET' && url.pathname === '/api/socialV2/activity') {
    sendJson({ ok: true, paused: socialV2.paused });
    return true;
  }
  // 本地判断（免费漏斗）统计：设置页要在开真拦之前先看"会拦掉多少"。
  if (req.method === 'GET' && url.pathname === '/api/socialV2/local-filter') {
    const config = normalizeLocalFilter(cfg.socialV2?.wake ?? {});
    const totals = { blocked: 0, byReason: {} };
    const conversations = [];
    for (const [key, st] of socialV2.conversations.entries()) {
      const s = st?.localFilterStats;
      if (!s || !Number(s.blocked)) continue;
      totals.blocked += Number(s.blocked) || 0;
      for (const [r, n] of Object.entries(s.byReason ?? {})) {
        totals.byReason[r] = (Number(totals.byReason[r]) || 0) + (Number(n) || 0);
      }
      conversations.push({ key, blocked: Number(s.blocked) || 0, byReason: s.byReason ?? {}, lastAt: s.lastAt ?? 0, lastLabel: s.lastLabel ?? '' });
    }
    conversations.sort((a, b) => b.blocked - a.blocked);
    sendJson({ ok: true, config, totals, conversations: conversations.slice(0, 50) });
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/socialV2/activity') {
    const body = await readBody();
    const paused = body.paused === true;
    socialV2.paused = paused;
    if (paused) {
      clearAllSocialV2Timers();
      log('控制台：二代 AI 已暂停（唤醒/等待任务已停止）');
    } else {
      log('控制台：二代 AI 已恢复');
      for (const key of socialV2.conversations.keys()) {
      setupSleepTimerV2(key);
      scheduleProactiveCheckV2(key);
    }
    }
    saveSocialV2State();
    sendJson({ ok: true, paused: socialV2.paused });
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/socialV2/reset') {
    ctx.sessionEpoch++;
    sessionPromises.clear();
    clearAllSocialV2Timers();
    drainAllPromptQueues('二代状态已重置');
    for (const key of [...socialV2.conversations.keys()]) {
      const sid = ctx.state.sessions[key];
      if (sid) {
        delete ctx.state.sessions[key];
        // 与 retireSession / session-reset / workspace-reset 一致：先让 DSH 停下这个会话的活。
        // 少了这一步，DSH 会继续跑完在途/排队的 turn（token 照烧、副作用照做），
        // 而桥接这边已经把所有映射删掉 —— 输出被静默丢弃，agentToken 也已轮换（它的 MCP 发送全部 403）。
        stopRetiredSessionWork(sid, key);
        sessionModels.delete(sid);
        modelAppliedSessions.delete(sid);
        modelAppliedKeys.delete(sid);
        reverse.delete(sid);
        collectors.delete(sid);
        v2TurnStartAt.delete(sid);
        turnLeaseNoted.delete(sid);
        toolCallNames.delete(sid);
        pendingSendToolCalls.delete(sid);
        sendToolSucceededSessions.delete(sid);
        // 订阅也要退掉，否则它会在每次重连时被重新 follow 并重发整份快照。
        api.events.forget?.(sid);
      }
      delete ctx.state.sessionPolicies[key];
      forgetAgentToken(key);
      socialV2.conversations.delete(key);
      seenForwardIds.delete(key);
    }
    saveState();
    pendingWakeKeys.clear();
    clearAllPendingWakeLeases();
    wakeConfigUpdatedKeys.clear();
    markReadCalledKeys.clear();
    wakeConfigMissCount.clear();
    socialV2.paused = false;
    try { atomicWriteJson(SOCIAL_V2_FILE, { conversations: {} }); } catch (error) { log('重置二代状态：写空状态文件失败:', error?.message ?? error); }
    log('控制台：二代 AI 状态已重置（会话、定时器、唤醒配置已清空，工具日志保留）');
    sendJson({ ok: true });
    return true;
  }
  if (req.method === 'GET' && url.pathname === '/api/socialV2/state') {
    const key = String(url.searchParams.get('key') ?? '').trim();
    if (!key) { sendJson({ ok: false, error: 'key 不能为空' }, 400); return true; }
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2ToolEnabled('socialState')) { sendJson({ ok: false, error: '工具未启用：qq_social_state' }, 403); return true; }
    const st = getSocialV2State(key);
    sendJson({
      ok: true,
      key,
      wakeConfig: st.wakeConfig,
      wakeSafety: computeWakeSafetyV2(st.wakeConfig),
      unreadCount: st.unread.length,
      recentCount: st.recentMessages.length,
      lastWakeReason: st.lastWakeReason,
      lastAiReplyAt: st.lastAiReplyAt,
      ...(unreadNoticeV2(st) || {}),
      // 对话收尾：最近一次自然结束的位置 + 下次接法 + 是否还在冷却。
      closure: closureStatus(st.closure, Date.now()),
      closureAssessment: (() => {
        const a = assessClosureV2(key, st);
        return { verdict: a.verdict, score: a.score, reasons: a.reasons };
      })()
    });
    return true;
  }
  if (req.method === 'GET' && url.pathname === '/api/socialV2/waking-check') {
    const key = String(url.searchParams.get('key') ?? '').trim();
    if (!key) { sendJson({ ok: false, error: 'key 不能为空' }, 400); return true; }
    const waking = tokenlessTurnForKey(req, key) && v2SessionAllowed(key);
    sendJson({ ok: true, key, waking });
    return true;
  }
  if (req.method === 'GET' && url.pathname === '/api/socialV2/prompt') {
    const key = String(url.searchParams.get('key') ?? '').trim();
    if (!key) { sendJson({ ok: false, error: 'key 不能为空' }, 400); return true; }
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    const tokenlessPrompt = tokenlessTurnForKey(req, key);
    if (req.headers['x-agent-call'] !== undefined && !req.headers['x-agent-token'] && !tokenlessPrompt) {
      sendJson({ ok: false, error: '未授权：智能体调用必须携带 agent token（或让这个会话正处于唤醒回合中，由桥接按 key 兜底）' }, 403);
      return true;
    }
    if ((tokenlessPrompt || req.headers['x-agent-token']) && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if ((tokenlessPrompt || req.headers['x-agent-token']) && !v2ToolEnabled('getPrompt')) { sendJson({ ok: false, error: '工具未启用：qq_get_prompt' }, 403); return true; }
    const st = getSocialV2State(key);
    // 让 prompt 里的表情摘要尽量新鲜：按 TTL 同步一次 QQ 收藏表情（失败不阻塞）。
    if (cfg.socialV2?.sticker?.enabled !== false) {
      try { await syncStickerLibrary(false); } catch { /* 可忽略：原逻辑有意兜底 */ }
    }
    const roleState = readRoleState();
    const toolMap = {
      getPrompt: 'qq_get_prompt',
      socialState: 'qq_social_state',
      sendGroup: 'qq_send_group_message',
      sendPrivate: 'qq_send_private_message',
      sendMessage: 'qq_send_message',
      sendImage: 'qq_send_image',
      waitMessages: 'qq_wait_for_messages',
      feedback: 'qq_report_feedback',
      getMyRecent: 'qq_get_my_recent_messages',
      getMessageDetail: 'qq_get_message_detail',
      getActiveMembers: 'qq_get_active_members',
      setWakeConfig: 'qq_set_wake_config',
      markRead: 'qq_mark_read',
      closeConversation: 'qq_close_conversation',
      memory: 'qq_memory_append / qq_memory_query / qq_memory_remove / qq_memory_clear',
      slangQuery: 'qq_slang_query',
      slangSubmit: 'qq_slang_submit',
      getImages: 'qq_get_message_images',
      getForwardMsg: 'qq_get_forward_msg',
      sendPoke: 'qq_send_poke',
      listStickers: 'qq_list_stickers',
      getStickerImage: 'qq_get_sticker_image',
      sendSticker: 'qq_send_sticker',
      setStickerRemark: 'qq_set_sticker_remark',
      stickerNote: 'qq_sticker_note',
      collectSticker: 'qq_collect_sticker',
      getSelfImage: 'qq_get_self_image'
    };
    const tools = cfg.socialV2?.tools ?? {};
    const stickerToolFlags = new Set(['listStickers', 'getStickerImage', 'sendSticker', 'setStickerRemark', 'stickerNote', 'collectSticker']);
    const enabledTools = [];
    for (const [flag, name] of Object.entries(toolMap)) {
      if (tools[flag] !== false && !(stickerToolFlags.has(flag) && !stickerEnabled())) enabledTools.push(name);
    }
    // 精确绘图走 DSH 的模型侧 MCP（mcp-diagram），不在 toolMap 里。
    // 不补进来的话 qq_get_prompt 会让模型以为没有绘图工具（2026-11-26 她因此误调已下线的 diagram_apply）。
    const DIAGRAM_TOOLS = ['mcp__diagram__plot_function', 'mcp__diagram__plot_curve', 'mcp__diagram__draw_mindmap'];
    enabledTools.push(...DIAGRAM_TOOLS);
    // 2026-11-30：工具箱/记事本/提示词附件也在模型侧 MCP 里，不在 toolMap；
    // 不补进来她会以为没这些工具（和 11-26 绘图那次同一个坑）。
    enabledTools.push(
      'mcp__snowluma__stellar_prompt_file',
      'mcp__snowluma__stellar_toolbox',
      'mcp__snowluma__stellar_notepad'
    );
    sendJson({
      ok: true,
      key,
      time: new Date().toISOString(),
      // 机器人自己的身份：agent 需要它才能把「@樰」对到自己身上（issue #29）。
      self: {
        nickname: ctx.selfDisplayName || null,
        userId: ctx.selfUserId || null,
        line: selfIdentityTextV2().trim() || null
      },
      conversation: (() => {
        const m = /^group:(\d+)$/.exec(String(key));
        if (!m) return { key, kind: 'private', name: '', memberCount: 0 };
        const profile = groupProfile(key, getSocialV2State(key));
        return { key, kind: 'group', name: profile.name || '', memberCount: Number(profile.memberCount) || 0 };
      })(),
      role: (() => {
        const personaMode = url.searchParams.get('mode') === 'full'
          ? 'full'
          : (personaInjectionMode() === 'split' ? 'tone' : 'full');
        return { name: roleState.role ?? null, mode: personaMode, hint: ctx.currentMode === 'reserved2' ? currentRoleHintV2(key, personaMode) : currentRoleHint(key, personaMode) };
      })(),
      // engine='db' 之后旧卡不进任何提示词（含这个调试接口）；memoryDb 告诉调用方现在是哪套。
      memoryCard: memoryDbEngine() ? '' : (memoryMode() === 'vector' ? '' : memoryCardPromptBlock(key)),
      memoryDb: memoryDbEngine(),
      memoryMode: memoryDbEngine() ? 'db' : memoryMode(),
      memoryHint: memoryDbEngine() ? '新记忆库（memory.db）：目录 + 重要事实 + 侧写' : memoryModeHint(memoryMode()),
      recommended: cfg.socialV2?.provideRecommendations === false ? null : {
        wake: cfg.socialV2?.wake ?? {},
        send: cfg.socialV2?.send ?? {},
        wait: cfg.socialV2?.wait ?? {},
        proactive: cfg.socialV2?.proactive ?? {}
      },
      enabledTools,
      // 显式点名 + 提示，避免模型把「enabledTools 里没有」当成「没有这个工具」。
      drawing: {
        available: true,
        tools: DIAGRAM_TOOLS,
        hint: '精确函数图用 mcp__diagram__plot_function，参数/极坐标曲线用 mcp__diagram__plot_curve，思维导图用 mcp__diagram__draw_mindmap；生成 PNG 后用 qq_send_image 发送。不要用 image_generate 或 diagram_apply。'
      },
      replyTiming: replyTimingV2(st),
      unreadCount: st.unread.length,
      recentCount: st.recentMessages.length,
      currentWakeConfig: st.wakeConfig,
      wakeSafety: computeWakeSafetyV2(st.wakeConfig),
      memory: formatMemoryV2(st),
      participation: formatParticipationV2(st),
      slang: {
        enabled: cfg.slang?.enabled !== false,
        entries: confirmedSlangListV2(),
        block: buildSlangContext(ctx.slangEntries, cfg.slang?.injectMax ?? 8)
      },
      stickers: {
        enabled: cfg.socialV2?.sticker?.enabled !== false,
        total: ctx.stickerEntries.length,
        context: cfg.socialV2?.sticker?.includeInPrompt !== false ? buildStickerContext(ctx.stickerEntries, cfg.socialV2?.sticker?.promptMaxStickers ?? 8) : '',
        // 风格与唤醒提示同口径（eager 默认）；这里不带风格的话 qq_get_prompt 会显示旧口径。
        strategy: cfg.socialV2?.sticker?.includeInPrompt !== false
          ? buildStickerStrategyHint(cfg.socialV2?.sticker?.style === 'normal' ? 'normal' : 'eager')
          : ''
      },
      // 2026-11-16：这两个文件是「她下一轮真正会读到的附件」。预览时顺手刷新一遍，
      // 主人不唤醒她也能在 state/prompt/ 下直接看她当时的上下文（内容是同一份）。
      promptFiles: (() => {
        try {
          const out = {};
          if (cfg.socialV2?.sticker?.enabled !== false && Array.isArray(ctx.stickerEntries) && ctx.stickerEntries.length) {
            const f = writePromptFile('stickers.md', buildStickerFile(ctx.stickerEntries));
            if (f) out.stickers = path.relative(ROOT, f).replace(/\\/g, '/');
          }
          const snap = buildWakeSnapshotV2(key);
          if (snap) {
            const name = 'snapshot-' + promptFileSlug(key) + '.md';
            const f = writePromptFile(name, [
              '# 本次消息快照（预览）', '',
              '- 会话：' + key,
              '- 生成时间：' + new Date().toISOString(),
              '- 未读总数：' + (snap.unreadCount ?? 0) + '，本次带出：' + (snap.includedUnreadCount ?? 0),
              '- readThroughSeq：' + String(snap.readThroughSeq ?? ''),
              '- partial：' + String(snap.partial === true), '',
              '> 这是控制台「看上下文」触发的预览版；真正唤醒时会用同一份结构覆盖它。', '',
              '\u0060\u0060\u0060json',
              JSON.stringify(snap, null, 2),
              '\u0060\u0060\u0060', ''
            ].join('\n'));
            if (f) out.snapshot = path.relative(ROOT, f).replace(/\\/g, '/');
          }
          return out;
        } catch (error) {
          logThrottled('prompt-files:preview', 60_000, '预览提示词附件失败：' + (error?.message ?? error));
          return {};
        }
      })(),
      // 对话收尾：给模型的当前判断参数 + 上次结束点；收不收由模型决定。
      closure: {
        config: closureConfigV2(),
        assessment: (() => {
          const a = assessClosureV2(key, st);
          return { verdict: a.verdict, score: a.score, reasons: a.reasons, signals: a.signals };
        })(),
        last: closureStatus(st.closure, Date.now())
      },
    });
    return true;
  }
  if (req.method === 'GET' && url.pathname === '/api/socialV2/snapshot') {
    const key = String(url.searchParams.get('key') ?? '').trim();
    if (!key) { sendJson({ ok: false, error: 'key 不能为空' }, 400); return true; }
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    const tokenlessSnap = tokenlessTurnForKey(req, key);
    if (req.headers['x-agent-call'] !== undefined && !req.headers['x-agent-token'] && !tokenlessSnap) {
      sendJson({ ok: false, error: '未授权：智能体调用必须携带 agent token（或让这个会话正处于唤醒回合中，由桥接按 key 兜底）' }, 403);
      return true;
    }
    if ((tokenlessSnap || req.headers['x-agent-token']) && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if ((tokenlessSnap || req.headers['x-agent-token']) && !v2ToolEnabled('getSnapshot')) { sendJson({ ok: false, error: '工具未启用：qq_get_context_snapshot' }, 403); return true; }
    const include = String(url.searchParams.get('include') ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    const st = getSocialV2State(key);
    const configured = cfg.socialV2?.snapshot ?? {};
    const caps = {
      unread: url.searchParams.get('unreadLimit') ?? configured.unread,
      recent: url.searchParams.get('recentLimit') ?? configured.recent,
      activeMembers: url.searchParams.get('activeLimit') ?? configured.activeMembers,
      textChars: url.searchParams.get('textChars') ?? configured.textChars,
    };
    const snapshot = buildContextSnapshot({
      key,
      st,
      groupName: groupProfile(key, st).name || '',
      include,
      caps,
      afterSeq: Number(url.searchParams.get('afterSeq') ?? 0) || 0,
    });
    sendJson({ ...snapshot, ...(unreadNoticeV2(st) || {}) });
    return true;
  }
  if (req.method === 'GET' && url.pathname === '/api/socialV2/unread') {
    const key = String(url.searchParams.get('key') ?? '').trim();
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 30));
    if (!key) { sendJson({ ok: false, error: 'key 不能为空' }, 400); return true; }
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2ToolEnabled('getUnread')) { sendJson({ ok: false, error: '工具未启用：qq_get_unread_messages' }, 403); return true; }
    const afterRaw = url.searchParams.get('afterSeq');
    const afterSeq = afterRaw === null ? null : Number(afterRaw);
    if (afterRaw !== null && (!/^\d+$/.test(afterRaw) || !Number.isSafeInteger(afterSeq) || afterSeq < 0)) {
      sendJson({ ok: false, error: 'afterSeq 必须是非负安全整数；从最早未读开始请传 0' }, 400);
      return true;
    }
    const st = getSocialV2State(key);
    // Preserve the old tail read by default; cursor paging lets a backlog
    // larger than one response be read completely, even outside recent.
    const messages = afterSeq === null ? st.unread.slice(-limit)
      : st.unread.filter((m) => Number.isSafeInteger(m.seq) && m.seq > afterSeq).slice(0, limit);
    const readThroughSeq = req.headers['x-agent-token'] ? noteModelMessagesV2(st, messages) : readThroughSeqV2(st);
    // 翻未读是最常见的新消息入口，同样带上表情推荐
    const stickerMatch = stickerMatchDueV2(key) ? stickerMatchFor(messages) : null;
    const douyinLinks = douyinLinksIn(messages);
    const forwardIds = forwardIdsInMessages(messages);
    const snapshotFiles = collectSnapshotFilesV2({ messages });
    // 有合并转发就顺手把正文读出来（她手里只有 id 标签，不替她读就是「只有壳」）。
    const forwardBlock = await forwardDigestForResult(key, forwardIds);
    sendJson({ ok: true, key, unreadCount: st.unread.length, ...(snapshotFiles.length ? { files: snapshotFiles, filesHint: '这里有文件（文档）。读正文调 stellar_file_read：key 用本会话的，messageId 用 files[0].messageId（没有就传 name）；PDF/Word/PPT/Excel/WPS 都能读。别猜文件里写了什么。主人说「存下来/收好/放进文件柜」就调 stellar_file_save（key、messageId 同上），真存了再说存好，没存别说。' } : {}), ...(forwardBlock ? { forwardDigest: forwardBlock.text, forwardHint: '合并转发的正文在 forwardDigest 里，已经按聊天记录展开过；直接理解内容，不用再调 qq_get_forward_msg，也别再说「看不到内容」。' } : {}), ...(stickerMatch ? { stickerMatch } : {}), ...(douyinLinks.length ? { douyinLinks, douyinHint: '这里有抖音链接：工具列表里有 stellar_douyin_watch 就用它读（url 用 douyinLinks[0]，comments=5），文案和热评都在返回里；没有就直说要重启 DSH，别用 web_fetch。' } : {}), ...(forwardIds.length && !forwardBlock ? { forwardIds, forwardHint: '这里有合并转发（QQ 聊天记录）。正文用 qq_get_forward_msg 读：key/token 用本会话的，id 用 forwardIds[0]；唤醒时桥接也会自动贴一次正文。别猜内容，也别当成 B站 的东西。' } : (forwardIds.length ? { forwardIds } : {})), messages, readThroughSeq, ...(unreadNoticeV2(st) || {}) });
    return true;
  }
  if (req.method === 'GET' && url.pathname === '/api/socialV2/recent') {
    const key = String(url.searchParams.get('key') ?? '').trim();
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 20));
    const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
    if (!key) { sendJson({ ok: false, error: 'key 不能为空' }, 400); return true; }
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2ToolEnabled('getRecent')) { sendJson({ ok: false, error: '工具未启用：qq_get_recent_messages' }, 403); return true; }
    const st = getSocialV2State(key);
    const start = Math.max(0, st.recentMessages.length - offset - limit);
    const end = Math.max(0, st.recentMessages.length - offset);
    const messages = st.recentMessages.slice(start, end);
    const readThroughSeq = req.headers['x-agent-token'] ? noteModelMessagesV2(st, messages) : readThroughSeqV2(st);
    sendJson({ ok: true, key, messages, readThroughSeq, ...(unreadNoticeV2(st) || {}) });
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/socialV2/mark-read') {
    const body = await readBody();
    const key = String(body.key ?? '').trim();
    if (!key) { sendJson({ ok: false, error: 'key 不能为空' }, 400); return true; }
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2ToolEnabled('markRead')) { sendJson({ ok: false, error: '工具未启用：qq_mark_read' }, 403); return true; }
    const st = getSocialV2State(key);
    // 注意：不带 throughSeq 的调用会清空全部未读，这是**有意保留的兼容语义**
    // （旧 preset 与「没有水位」的收尾调用；见 acknowledgeMessagesV2 的注释与
    // test-token-economy 的 legacy 用例）。当前 preset 会明确要求带上 readThroughSeq 水位。
    const throughSeq = requestedReadThroughSeqV2(st, body, !!req.headers['x-agent-token']);
    // 如果当前已经是“潜水”唤醒配置，且最近还有对话/刚被唤醒，不允许用 mark_read 直接回到潜水；
    // 必须先等够沉睡前观察窗口，避免“聊两句又去潜水”。
    if (isSleepingConfigV2(st.wakeConfig) && preSleepWaitBlockedV2(st)) {
      const preSleepMs = Math.max(0, Number(cfg.socialV2?.wake?.preSleepWaitMs) || 300000);
      const remaining = Math.max(0, preSleepMs - ((st.lastIncomingAt || 0) ? Date.now() - st.lastIncomingAt : 0));
      const remainMin = Math.ceil(remaining / 60000);
      sendJson({
        ok: false,
        code: 'PRE_SLEEP_WAIT_REQUIRED',
        error: `还不能通过 qq_mark_read 直接回到潜水：还需等待约 ${remainMin} 分钟无新消息，或调用 qq_wait_for_messages(timeoutMs=${preSleepMs}) 完成一次沉睡前观察。如果等待期间有人发新消息，请先查看返回的 newMessages；判断不需要你参与就可以直接收尾沉睡，若你参与了则需下次再等观察窗口。`,
        hint: '不要重复 mark_read；先 wait，等返回 shouldSleep=true 后再设置唤醒/收尾。',
        nextStep: 'qq_wait_for_messages',
        preSleepWaitMs: preSleepMs,
        preSleepWaitRemainingMs: remaining,
        retryAfterMs: remaining
      }, 400);
      return true;
    }
    const markedCount = acknowledgeMessagesV2(st, throughSeq);
    st.lastActionAt = Date.now();
    st.wakeConfig.noActionCount = 0;
    // 防止“有限潜水被 timeout 唤醒后 sleepUntil 被清空、又 mark_read 收尾”导致无定时器无触发条件的静默态。
    if (!st.wakeConfig.infinite && !st.wakeConfig.sleepUntil) {
      st.wakeConfig.infinite = true;
    }
    ensureWakeableV2(st, { key });
    st.wakeConfig.confirmedAt = Date.now();
    st.wakeConfig.confirmedBy = 'mark_read';
    markReadCalledKeys.add(key);
    saveSocialV2State();
    log(`[reserved2] 控制台/工具标记 ${key} 未读已读：${markedCount} 条，已确认下一次唤醒配置`);
    sendJson({ ok: true, key, markedCount, unreadCount: st.unread.length, readThroughSeq: readThroughSeqV2(st), wakeGuaranteed: computeWakeSafetyV2(st.wakeConfig).guaranteed, wakeSafety: computeWakeSafetyV2(st.wakeConfig), wakeConfig: st.wakeConfig });
    return true;
  }
  // 对话自然收尾：不发消息，只记「收在哪 / 下次怎么接」。
  // 不是潜水：不改 wakeConfig，也不要求沉睡前观察；对方再找你仍会醒。
  if (req.method === 'POST' && url.pathname === '/api/socialV2/close') {
    const body = await readBody();
    const key = String(body.key ?? '').trim();
    if (!key) { sendJson({ ok: false, error: 'key 不能为空' }, 400); return true; }
    const tokenlessClose = tokenlessTurnForKey(req, key);
    if (!req.headers['x-agent-token'] && !tokenlessClose) {
      sendJson({ ok: false, error: '收尾必须携带 agent token（或让这个会话正处于唤醒回合中，由桥接按 key 兜底）' }, 403);
      return true;
    }
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    if ((tokenlessClose || req.headers['x-agent-token']) && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if ((tokenlessClose || req.headers['x-agent-token']) && !v2ToolEnabled('closeConversation')) { sendJson({ ok: false, error: '工具未启用：qq_close_conversation' }, 403); return true; }
    try {
      const result = closeConversationV2(key, body);
      sendJson(result);
    } catch (error) {
      sendJson({
        ok: false,
        error: error?.message ?? String(error),
        code: error?.code,
        assessment: error?.assessment,
      }, Number(error?.statusCode) || 400);
    }
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/socialV2/wake-config') {
    const body = await readBody();
    const key = String(body.key ?? '').trim();
    if (!key) { sendJson({ ok: false, error: 'key 不能为空' }, 400); return true; }
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2ToolEnabled('setWakeConfig')) { sendJson({ ok: false, error: '工具未启用：qq_set_wake_config' }, 403); return true; }
    const st = getSocialV2State(key);
    const throughSeq = requestedReadThroughSeqV2(st, body, !!req.headers['x-agent-token']);
    // Preserve the deployed behavior: with markRead disabled, update wake configuration only.
    const acknowledgeOnClose = throughSeq !== null && v2ToolEnabled('markRead');
    const input = body.config && typeof body.config === 'object' && !Array.isArray(body.config) ? body.config : {};
    const current = st.wakeConfig;
    const inputTriggers = input.triggers && typeof input.triggers === 'object' && !Array.isArray(input.triggers) ? input.triggers : {};
    const normalizeTriggerBool = (name, fallback) => {
      if (name in inputTriggers) return inputTriggers[name] === true;
      return fallback;
    };
    const rawKeywords = inputTriggers.keywords;
    const nextKeywords = rawKeywords !== undefined
      ? (Array.isArray(rawKeywords)
          ? rawKeywords.map((k) => String(k ?? '').trim()).filter(Boolean).slice(0, 50).map((k) => k.slice(0, 100))
          : [])
      : (Array.isArray(current.triggers.keywords) ? current.triggers.keywords.slice(0, 50).map((k) => String(k).slice(0, 100)) : []);
    const next = {
      ...current,
      mode: input.mode === 'active' ? 'active' : input.mode === 'diving' ? 'diving' : current.mode,
      infinite: typeof input.infinite === 'boolean' ? input.infinite : current.infinite,
      sleepUntil: current.sleepUntil,
      triggers: {
        // 只带已知字段（见 WAKE_TRIGGER_KEYS 的说明）；未知键一律丢弃。
        ...pickWakeTriggersV2(inputTriggers, current.triggers),
        atMention: normalizeTriggerBool('atMention', current.triggers.atMention === true),
        nameMention: normalizeTriggerBool('nameMention', current.triggers.nameMention === true),
        question: normalizeTriggerBool('question', current.triggers.question === true),
        anyMessage: normalizeTriggerBool('anyMessage', current.triggers.anyMessage === true),
        poke: normalizeTriggerBool('poke', current.triggers.poke === true),
        keywords: nextKeywords
      },
      batchWindowMs: Number.isFinite(Number(input.batchWindowMs)) && Number(input.batchWindowMs) >= 1000
        ? Math.min(3600000, Math.round(Number(input.batchWindowMs)))
        : current.batchWindowMs
    };
    // 从 active 切回 diving 时，若 AI 没显式保留 anyMessage，则清除，避免“潜水=每条都唤醒”的语义矛盾。
    if (next.mode === 'diving' && !('anyMessage' in inputTriggers)) {
      next.triggers.anyMessage = false;
    }
    if (next.mode === 'active') {
      next.infinite = true;
      next.sleepUntil = null;
      next.triggers.anyMessage = true;
    }
    if (typeof input.infinite === 'boolean' && next.mode !== 'active') next.infinite = input.infinite;
    if (next.infinite) {
      next.sleepUntil = null;
    } else if (input.sleepUntil) {
      const d = new Date(String(input.sleepUntil));
      if (!Number.isNaN(d.getTime())) next.sleepUntil = d.toISOString();
    } else if (Number.isFinite(Number(input.sleepMs))) {
      let ms = Math.max(0, Math.round(Number(input.sleepMs)));
      const minMs = Math.max(0, Number(cfg.socialV2?.wake?.sleepMinMs) || 0);
      const maxMs = Number(cfg.socialV2?.wake?.sleepMaxMs) || 0;
      if (ms < minMs) ms = minMs;
      if (maxMs > 0 && ms > maxMs) ms = maxMs;
      next.sleepUntil = new Date(Date.now() + ms).toISOString();
    } else if (!next.sleepUntil && !next.infinite) {
      // 既没有无限也没有时间：使用推荐默认有限时长
      const recMin = Number(cfg.socialV2?.wake?.recommendedSleepMinMs) || 300000;
      const recMax = Number(cfg.socialV2?.wake?.recommendedSleepMaxMs) || 7200000;
      const ms = recMin + Math.random() * Math.max(0, recMax - recMin);
      next.sleepUntil = new Date(Date.now() + Math.round(ms)).toISOString();
    }
    // 对有限 sleepUntil 也做 min/max clamp，防止绕过 sleepMaxMs
    if (!next.infinite && next.sleepUntil) {
      const maxMs = Number(cfg.socialV2?.wake?.sleepMaxMs) || 0;
      const minMs = Math.max(0, Number(cfg.socialV2?.wake?.sleepMinMs) || 0);
      let until = Date.parse(next.sleepUntil);
      if (Number.isFinite(until)) {
        if (minMs > 0 && until < Date.now() + minMs) until = Date.now() + minMs;
        if (maxMs > 0 && until > Date.now() + maxMs) until = Date.now() + maxMs;
        next.sleepUntil = new Date(until).toISOString();
      }
    }
    // 归一化概率
    if (next.triggers.probability !== undefined) {
      next.triggers.probability = Math.min(1, Math.max(0, Number(next.triggers.probability) || 0));
    }
    // 归一化拍一拍触发（只接受布尔，防脏字符串被当成 true）
    if (input.triggers && typeof input.triggers === 'object' && 'poke' in input.triggers) {
      next.triggers.poke = input.triggers.poke === true;
    }
    // 归一化“指定成员”触发：只保留正整数 QQ 号，去重，限制数量；
    // null/undefined/非法值统一清空，避免“null”被当成有效唤醒条件绕过防永眠。
    next.triggers.speakerIds = normalizeSpeakerIdsV2(next.triggers.speakerIds);
    // 私聊不适用“指定成员发言醒来”：清除以免误导/脏数据（私聊仍按原有逻辑每次消息都唤醒）。
    if (key.startsWith('private:')) {
      next.triggers.speakerIds = [];
    }
    // 防止 AI 永眠：无限期潜水必须至少有一个可触发条件
    if (next.infinite) {
      const tr = next.triggers ?? {};
      const hasTrigger = tr.atMention || tr.nameMention || tr.poke || (Array.isArray(tr.keywords) && tr.keywords.length > 0) || tr.question || tr.anyMessage || (Number(tr.probability) > 0) || (Array.isArray(tr.speakerIds) && tr.speakerIds.length > 0);
      if (!hasTrigger) {
        sendJson({ ok: false, error: '无限期潜水必须至少保留一个唤醒条件（@/名字/拍一拍/关键词/提问/anyMessage/概率>0），否则 AI 可能永眠' }, 400);
        return true;
      }
    }
    // 沉睡前强制观察窗口：除非对方明确结束、或已经安静/等待足够时间，否则不允许 AI 聊两句就设置潜水。
    if (isSleepingConfigV2(next) && preSleepWaitBlockedV2(st)) {
      const preSleepMs = Math.max(0, Number(cfg.socialV2?.wake?.preSleepWaitMs) || 300000);
      const remaining = Math.max(0, preSleepMs - ((st.lastIncomingAt || 0) ? Date.now() - st.lastIncomingAt : 0));
      const remainMin = Math.ceil(remaining / 60000);
      sendJson({
        ok: false,
        error: `还不能立刻设置潜水/下一次唤醒：还需等待约 ${remainMin} 分钟无新消息，或调用 qq_wait_for_messages(timeoutMs=${preSleepMs}) 完成一次沉睡前观察。如果等待期间有人发新消息，请先查看返回的 newMessages；判断不需要你参与就可以直接设置并沉睡，若你参与了则需下次再等观察窗口。`,
        preSleepWaitMs: preSleepMs,
        preSleepWaitRemainingMs: remaining
      }, 400);
      return true;
    }
    const markedCount = acknowledgeOnClose ? acknowledgeMessagesV2(st, throughSeq) : 0;
    st.wakeConfig = next;
    st.wakeConfig.lastWakeAt = st.wakeConfig.lastWakeAt || 0;
    st.wakeConfig.wakeCount = st.wakeConfig.wakeCount || 0;
    st.wakeConfig.noActionCount = 0;
    st.wakeConfig.confirmedAt = Date.now();
    st.wakeConfig.confirmedBy = 'set_wake_config';
    st.lastActionAt = Date.now();
    // 已成功设置下一次唤醒：本轮沉睡前观察标记作废，下次想再睡需重新走 5 分钟观察。
    st.preSleepWaitSatisfiedAt = 0;
    st.preSleepWaitObservedAt = 0;
    st.preSleepWaitAccumMs = 0;
    saveSocialV2State();
    wakeConfigUpdatedKeys.add(key);
    wakeConfigMissCount.delete(key);
    if (st.pendingWakeTimer) {
      clearTimeout(st.pendingWakeTimer);
      st.pendingWakeTimer = null;
    }
    cancelReplyCheckV2(key); // AI 已主动设置新的唤醒配置，取消回复检查
    setupSleepTimerV2(key);
    log(`[reserved2] 更新唤醒配置 ${key}: mode=${next.mode} infinite=${next.infinite} sleepUntil=${next.sleepUntil ?? 'null'}`);
    sendJson({ ok: true, key, markedCount, unreadCount: st.unread.length, readThroughSeq: readThroughSeqV2(st), wakeConfig: next, wakeSafety: computeWakeSafetyV2(next) });
    return true;
  }
  if (url.pathname === '/api/socialV2/group-policy') {
    if (req.headers['x-agent-token'] || req.headers['x-agent-call'] !== undefined) {
      sendJson({ ok: false, error: '该接口仅控制台可用' }, 403);
      return true;
    }
    if (req.method === 'GET') {
      const policy = readGroupPolicy();
      const groups = [];
      for (const [key, st] of socialV2.conversations) {
        if (!String(key).startsWith('group:')) continue;
        const id = String(key).split(':')[1];
        await ensureGroupMeta(id);
        const profile = groupProfile(key, st);
        groups.push({
          key,
          name: profile.name || '',
          memberCount: profile.memberCount || 0,
          activityCount: profile.activityCount || 0,
          tier: profile.tier,
          source: profile.source,
          override: policy.overrides[key] || 'auto',
        });
      }
      groups.sort((a, b) => (b.memberCount || 0) - (a.memberCount || 0));
      sendJson({ ok: true, policy, groups });
      return true;
    }
    if (req.method === 'POST') {
      const rawBody = await readBody();
      const body = typeof rawBody === 'string' ? JSON.parse(rawBody || '{}') : (rawBody || {});
      const next = normalizeGroupPolicy({
        ...readGroupPolicy(),
        ...(body && typeof body === 'object' ? body : {}),
        overrides: body?.overrides && typeof body.overrides === 'object' ? body.overrides : readGroupPolicy().overrides,
      });
      atomicWriteJson(GROUP_POLICY_FILE, next);
      ctx.groupPolicyCache = { key: '', value: next };
      sendJson({ ok: true, policy: next });
      return true;
    }
    sendJson({ ok: false, code: 'GROUP_POLICY_METHOD', error: '只支持 GET/POST', hint: '刷新设置页后重试' }, 405);
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/socialV2/limit-mute') {
    if (req.headers['x-agent-token'] || req.headers['x-agent-call'] !== undefined) {
      sendJson({ ok: false, error: '该接口仅控制台可用' }, 403);
      return true;
    }
    const raw = await readBody();
    const body = typeof raw === 'string' ? JSON.parse(raw || '{}') : (raw || {});
    const code = String(body.code || '').trim();
    if (!code) { sendJson({ ok: false, code: 'LIMIT_MUTE_CODE_REQUIRED', error: 'code 不能为空', hint: '刷新错误报告后再点永久不再显示' }, 400); return true; }
    const mutes = readLimitMutes();
    mutes.muted = { ...(mutes.muted || {}), [code]: { at: Date.now(), setting: String(body.setting || '') } };
    atomicWriteJson(LIMIT_MUTE_FILE, mutes);
    try {
      const rows = gateEvents.list({ limit: 500, includeAcked: false }).events
        .filter((ev) => (ev.gate === 'limit' || ev.gate === 'timeout') && ev.reason?.code === code)
        .map((ev) => ev.id);
      if (rows.length) gateEvents.ack(rows);
    } catch { /* 可忽略：原逻辑有意兜底 */ }
    sendJson({ ok: true, code, muted: true });
    return true;
  }
  if (req.method === 'GET' && url.pathname === '/api/socialV2/states') {
    const list = [];
    const guard = wakeGuardSnapshot();
    for (const [key, st] of socialV2.conversations) {
      list.push({
        key,
        wakeConfig: st.wakeConfig,
        unreadCount: st.unread.length,
        recentCount: st.recentMessages.length,
        lastWakeReason: st.lastWakeReason,
        lastAiReplyAt: st.lastAiReplyAt,
        noActionCount: st.wakeConfig.noActionCount || 0,
        // 今日额度：控制台「查看唤醒状态」直接渲染，不用自己数 wakeTimes。
        wakeGuard: guard.conversations.find((row) => row.key === key) ?? null,
      });
    }
    sendJson({ ok: true, day: guard.day, conversations: list });
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/socialV2/wake') {
    const body = await readBody();
    const key = String(body.key ?? '').trim();
    const reason = String(body.reason ?? 'admin').trim() || 'admin';
    if (!key) { sendJson({ ok: false, error: 'key 不能为空' }, 400); return true; }
    if (ctx.currentMode !== 'reserved2') { sendJson({ ok: false, error: '该接口仅 reserved2 模式可用' }, 403); return true; }
    const keyMatch = /^(group|private):(\d+)$/.exec(key);
    if (!keyMatch) { sendJson({ ok: false, error: 'key 格式应为 group:群号 或 private:QQ号' }, 400); return true; }
    const kind = keyMatch[1];
    const id = Number(keyMatch[2]);
    if (!Number.isFinite(id) || id <= 0 || !modeAllowed(key, kind, id, cfg, ctx.currentMode)) {
      sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403);
      return true;
    }
    const st = getSocialV2State(key);
    if (st.pendingWakeTimer) {
      clearTimeout(st.pendingWakeTimer);
      st.pendingWakeTimer = null;
    }
    // 第一次唤醒必须走 bootstrap：那条 prompt 里带着「二代协议说明 + 操作者为这个会话
    // 预写的初始提示词（群环境/氛围）」。若用手动唤醒的 admin 文案顶掉它，这个会话就
    // 永远拿不到引导 —— 而 bootstrapSent 一旦置真，后续再也不会补发。
    const firstWake = !st.bootstrapSent;
    if (firstWake) st.bootstrapSent = true;
    const effectiveReason = firstWake ? 'bootstrap' : reason;
    saveSocialV2State();
    // 和其它唤醒入口保持一致：sendWakePromptV2 是异步的，这里不 await（不能让 HTTP 回复
    // 等一个可能卡几十秒的模型回合），但必须挂 catch。裸调用一旦 reject 就是
    // unhandledRejection：Node 会打警告甚至按配置退出进程，而 HTTP 那边已经回了 {ok:true}，
    // 表面上"唤醒成功"，实际上谁也不知道它失败了。
    void sendWakePromptV2(key, effectiveReason).catch((error) => log(`[reserved2] 手动唤醒异常 ${key}:`, error?.message ?? error));
    log(`控制台：手动唤醒 ${key}（${effectiveReason}${firstWake && reason !== effectiveReason ? `，首次唤醒，请求原因 ${reason} 已升级为 bootstrap` : ''}）`);
    sendJson({ ok: true, key, reason: effectiveReason, requestedReason: reason, firstWake });
    return true;
  }
  // 控制台「快捷指令」：以主人身份注入一条私聊/群消息给她（不经过 QQ，不会出现在主人手机上）。
  // 仅本机控制台可调（adminOnlyV2Paths 已包含 /api/socialV2/wake 一类，这里单独加白名单项）。
  if (req.method === 'POST' && url.pathname === '/api/socialV2/inject-owner') {
    const body = await readBody();
    const text = String(body.text ?? '').trim().slice(0, 1500);
    const owner = String(cfg.ownerQQ ?? '').trim();
    const key = String(body.key ?? (owner ? 'private:' + owner : '')).trim();
    const m = /^(private|group):(\d+)$/.exec(key);
    if (!text) { sendJson({ ok: false, error: 'text 不能为空' }, 400); return true; }
    if (!m) { sendJson({ ok: false, error: 'key 格式应为 private:QQ号 或 group:群号' }, 400); return true; }
    const kind = m[1];
    const id = Number(m[2]);
    if (kind === 'private' && String(id) !== owner) { sendJson({ ok: false, error: '只允许注入主人私聊' }, 403); return true; }
    if (kind === 'group' && !(cfg.allow?.groups ?? []).map(String).includes(String(id))) { sendJson({ ok: false, error: '群不在白名单' }, 403); return true; }
    const event = {
      post_type: 'message',
      message_type: kind,
      self_id: ctx.selfUserId ? Number(ctx.selfUserId) : undefined,
      user_id: Number(owner),
      group_id: kind === 'group' ? id : undefined,
      message_id: -Date.now(),
      time: Math.floor(Date.now() / 1000),
      raw_message: text,
      message: [{ type: 'text', data: { text } }],
      sender: { user_id: Number(owner), nickname: '主人（控制台）', card: '主人（控制台）' }
    };
    log('控制台：以主人身份注入 ' + kind + ':' + id + ' → ' + text.slice(0, 60));
    void handleIncoming(kind, id, event, cfg).catch((error) => log('控制台注入处理失败:', error?.message ?? error));
    sendJson({ ok: true, key, accepted: true });
    return true;
  }
  // 上线补历史：控制台手动触发一次（与启动/账号上线走同一条路径）。
  // 只读 QQ 历史 + 写本地状态，不直接发消息；是否唤醒由 socialV2.history.wake 决定。
  if (req.method === 'POST' && url.pathname === '/api/socialV2/history-catchup') {
    const body = await readBody();
    try {
      const result = await runHistoryCatchUp('manual', { force: body.force === true });
      sendJson(result);
    } catch (error) {
      sendJson({ ok: false, error: error?.message ?? String(error) }, 500);
    }
    return true;
  }
  // 操作者预写的「会话初始提示词」：控制台专用（AI 既读不到也改不了 —— adminOnlyV2Paths）。
  // 内容只在该会话**首次唤醒**（bootstrap）时注入一次，见 buildWakePromptV2。
  if (url.pathname === '/api/socialV2/initial-prompt' && (req.method === 'GET' || req.method === 'POST')) {
    if (req.method === 'GET') {
      const key = String(url.searchParams.get('key') ?? '').trim();
      if (!key) {
        const entries = [...initialPrompts.entries()]
          .map(([entryKey, entry]) => ({
            key: entryKey,
            chars: entry.text.length,
            createdAt: entry.createdAt || 0,
            updatedAt: entry.updatedAt || 0,
            preview: entry.text.replace(/\s+/g, ' ').slice(0, 80)
          }))
          .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        sendJson({ ok: true, entries, maxChars: initialPromptMaxChars(), writable: ctx.initialPromptsWritable });
        return true;
      }
      const canonical = canonicalV2Key(key);
      if (!canonical) { sendJson({ ok: false, error: 'key 格式应为 group:群号 或 private:QQ号' }, 400); return true; }
      const entry = initialPrompts.get(canonical) ?? null;
      sendJson({
        ok: true,
        key: canonical,
        exists: !!entry,
        text: entry?.text ?? '',
        createdAt: entry?.createdAt || 0,
        updatedAt: entry?.updatedAt || 0,
        maxChars: initialPromptMaxChars(),
        writable: ctx.initialPromptsWritable
      });
      return true;
    }
    const body = await readBody();
    const key = String(body.key ?? '').trim();
    const explicitDelete = body.delete === true;
    // 只接受 { key, text: string } 或 { key, delete: true }：
    // 缺 text 时不当作"清空"（否则一次漏字段的调用就把操作者写的内容删了）。
    if (!explicitDelete && typeof body.text !== 'string') {
      sendJson({ ok: false, error: 'text 必须是字符串（留空表示删除），或用 delete:true 显式删除' }, 400);
      return true;
    }
    const result = setInitialPrompt(key, explicitDelete ? '' : body.text);
    if (!result.ok) { sendJson({ ok: false, error: result.error }, result.statusCode ?? 400); return true; }
    log(`控制台：${result.deleted ? '已删除' : '已保存'}会话初始提示词 ${result.key}${result.deleted ? '' : `（${result.chars} 字符，仅首次唤醒注入）`}`);
    sendJson({
      ok: true,
      key: result.key,
      deleted: result.deleted,
      chars: result.chars,
      exists: !!result.entry,
      updatedAt: result.entry?.updatedAt || 0,
      maxChars: initialPromptMaxChars()
    });
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/socialV2/send-burst') {
    const body = await readBody();
    const key = String(body.key ?? '').trim();
    let rawMessages = body.messages;
    if (typeof rawMessages === 'string') {
      const trimmed = rawMessages.trim();
      if (trimmed.startsWith('[')) {
        try {
          const parsed = JSON.parse(trimmed);
          if (Array.isArray(parsed)) rawMessages = parsed.map(String);
        } catch { /* 可忽略但留证：解析失败保持原行为 */ console.error('[swallow] 解析失败，已按原行为继续:', '') }
      } else if (trimmed.startsWith('"')) {
        // 兼容模型把单条消息序列化成 JSON 字符串的情况，例如 "\"你好\"" → "你好"。
        try {
          const parsed = JSON.parse(trimmed);
          if (typeof parsed === 'string') rawMessages = parsed;
          else if (Array.isArray(parsed)) rawMessages = parsed.map(String);
        } catch { /* 可忽略但留证：解析失败保持原行为 */ console.error('[swallow] 解析失败，已按原行为继续:', '') }
      }
    }
    const messages = Array.isArray(rawMessages)
      ? rawMessages.map((m) => String(m ?? '').trim()).filter(Boolean)
      : (typeof rawMessages === 'string' ? [String(rawMessages).trim()].filter(Boolean) : []);
    const replyToMessageId = body.replyToMessageId;
    if (replyToMessageId !== undefined && replyToMessageId !== null && String(replyToMessageId).trim() !== '') {
      sendJson({ ok: false, error: 'qq_send_burst 暂不支持引用，请使用 qq_reply' }, 400);
      return true;
    }
    if (!key || !messages.length) {
      sendJson({ ok: false, error: 'key 和 messages 不能为空' }, 400);
      return true;
    }
    const sendCfgBurst = cfg.socialV2?.send ?? {};
    if (sendCfgBurst.burstEnabled === false && messages.length > 1) {
      sendJson({ ok: false, error: '已禁用多条发送，请合并为一条消息' }, 403);
      return true;
    }
    const tokenlessBurst = tokenlessTurnForKey(req, key);
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    if ((tokenlessBurst || req.headers['x-agent-token']) && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if ((tokenlessBurst || req.headers['x-agent-token']) && !v2ToolEnabled('sendBurst')) { sendJson({ ok: false, error: '工具未启用：qq_send_burst' }, 403); return true; }
    if (ctx.currentMode !== 'reserved2') {
      sendJson({ ok: false, error: '该接口仅 reserved2 模式可用' }, 403);
      return true;
    }
    if (!req.headers['x-agent-token'] && !tokenlessBurst) {
      sendJson({ ok: false, error: 'reserved2 模式发送必须携带 agent token（或让这个会话正处于唤醒回合中，由桥接按 key 兜底）' }, 403);
      return true;
    }
    const keyMatch = /^(group|private):(\d+)$/.exec(key);
    if (!keyMatch) {
      sendJson({ ok: false, error: 'key 格式应为 group:群号 或 private:QQ号' }, 400);
      return true;
    }
    const kind = keyMatch[1];
    const id = Number(keyMatch[2]);
    if (!Number.isFinite(id) || id <= 0 || !modeAllowed(key, kind, id, cfg, ctx.currentMode)) {
      sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403);
      return true;
    }
    if (shouldBlockSilentReply(key)) {
      sendJson({ ok: false, error: '静默模式已开启，当前不允许发送' }, 403);
      return true;
    }
    // 群聊不发 B站 视频链接（2026-11-22 主人要求）：入口先剥，别等发出去再撤回。
    // 全被剥空说明这条只有链接 —— 直接拒绝，让她知道要改说法，而不是替她丢一条空消息。
    let groupLinksStripped = 0;
    if (kind === 'group' && groupLinkPolicyOn()) {
      const guarded = applyGroupLinkGuard(messages);
      if (guarded.dropped) {
        sendJson({ ok: false, code: 'GROUP_BILI_LINK', error: '群聊不发 B站 视频链接（主人要求）：这条只有链接，没有可发的内容' }, 400);
        return true;
      }
      if (guarded.changed) {
        messages.length = 0;
        for (const m of guarded.messages) messages.push(m);
        groupLinksStripped = guarded.removed.length;
        log('[群链接闸] ' + key + ' 入口剥掉 ' + groupLinksStripped + ' 个 B站链接');
      }
    }
    const sendCfg = cfg.socialV2?.send ?? {};
    const maxMsgs = Math.max(1, Number(sendCfg.burstMaxMessages) || 8);
    const maxChars = Math.max(1, Number(sendCfg.maxMessageChars) || 500);
    if (messages.length > maxMsgs) {
      sendJson({ ok: false, error: `最多发送 ${maxMsgs} 条` }, 400);
      return true;
    }
    for (const msg of messages) {
      if (msg.length > maxChars) {
        sendJson({ ok: false, error: `单条消息不能超过 ${maxChars} 字；内容太长先总结/挑重点，不要拆成 10 条刷屏` }, 400);
        return true;
      }
      if (SENSITIVE_RE.test(msg)) {
        sendJson({ ok: false, error: '消息含敏感信息，已阻止发送' }, 403);
        return true;
      }
    }
    const st = getSocialV2State(key);
    const fishBlock = fishGuardSendBlock(key, st);
    if (fishBlock) { sendJson({ ok: false, ...fishBlock }, 403); return true; }
    const tokenBlock = tokenGuardSendBlock(key, st, messages.length);
    if (tokenBlock) { sendJson({ ok: false, ...tokenBlock }, 429); return true; }
    const now = Date.now();
    try {
      const maxPerMinute = Number(sendCfg.maxSendPerMinute) || 0;
      const maxPerHour = Number(sendCfg.maxSendPerHour) || 0;
      const recentMinute = (st.sendTimes || []).filter((t) => now - t < 60000).length;
      const recentHour = (st.sendTimes || []).filter((t) => now - t < 3600000).length;
      const rateLimit = sendRateLimitInfo(key, st, sendCfg, messages.length);
      if (rateLimit) { reportLimitEvent(key, rateLimit); sendJson(rateLimit, 429); return true; }
      // 先预占发送额度，避免并发绕过限频
      for (let i = 0; i < messages.length; i++) st.sendTimes.push(now);
      if (st.sendTimes.length > SEND_TIMES_MAX) st.sendTimes = st.sendTimes.slice(-SEND_TIMES_MAX);
      const delays = computeGapsV2(messages, 'auto', undefined, undefined, sendCfg);
      const sentMessages = await sendMessagesV2(key, messages, delays);
      recordSentMessagesV2(key, sentMessages);
      st.lastAiReplyAt = now;
      st.lastActionAt = now;
      st.wakeConfig.noActionCount = 0;
      saveSocialV2State();
      log(`[reserved2] 工具分条发送 ${key}: 成功 ${sentMessages.length}/${messages.length} 条`);
      appendActivity(`${key} [reserved2] 工具分条发送：成功 ${sentMessages.length}/${messages.length} 条`);
      if (sentMessages.length > 0) scheduleReplyCheckV2(key);
      const burstHint = messages.length >= 3 ? '你已经连发了多条，确认是必要的吗？真人很少一口气补完。' : undefined;
      const spaceWarn = findCjkSpaceWarning(messages);
      const splitWarn = findSplitBoundaryWarning(messages);
      sendJson({ ok: true, key, sent: sentMessages.length, failed: messages.length - sentMessages.length, ...(burstHint ? { hint: burstHint } : {}), ...(spaceWarn ? { warn: spaceWarn } : {}), ...(groupLinksStripped ? { linksStripped: groupLinksStripped, hint: GROUP_LINK_HINT } : {}), ...(splitWarn ? { splitWarn } : {}) });
    } catch (error) {
      if (error?.sent?.length) {
        recordSentMessagesV2(key, error.sent);
        log(`[reserved2] 工具分条发送部分成功 ${error.sent.length}/${messages.length} 条，已记录已发消息`);
      }
      // 失败/未发出的消息回滚预占的发送额度，避免假 429。
      const sentCount = Array.isArray(error?.sent) ? error.sent.length : 0;
      const failedCount = Math.max(0, messages.length - sentCount);
      for (let i = 0; i < failedCount; i++) {
        const idx = st.sendTimes.indexOf(now);
        if (idx >= 0) st.sendTimes.splice(idx, 1);
      }
      if (st.sendTimes.length > SEND_TIMES_MAX) st.sendTimes = st.sendTimes.slice(-SEND_TIMES_MAX);
      saveSocialV2State();
      sendJson({ ok: false, error: error?.message ?? String(error) }, 500);
    }
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/socialV2/send-message') {
    const body = await readBody();
    const key = String(body.key ?? '').trim();
    let rawMessages = body.messages;
    if (typeof rawMessages === 'string') {
      const trimmed = rawMessages.trim();
      // 兼容模型把数组序列化成 JSON 字符串传入的情况，例如 "[...]"。
      if (trimmed.startsWith('[')) {
        try {
          const parsed = JSON.parse(trimmed);
          if (Array.isArray(parsed)) rawMessages = parsed.map(String);
        } catch { /* 可忽略但留证：解析失败保持原行为 */ console.error('[swallow] 解析失败，已按原行为继续:', '') }
      } else if (trimmed.startsWith('"')) {
        // 兼容模型把单条消息序列化成 JSON 字符串的情况，例如 "\"你好\"" → "你好"。
        try {
          const parsed = JSON.parse(trimmed);
          if (typeof parsed === 'string') rawMessages = parsed;
          else if (Array.isArray(parsed)) rawMessages = parsed.map(String);
        } catch { /* 可忽略但留证：解析失败保持原行为 */ console.error('[swallow] 解析失败，已按原行为继续:', '') }
      }
    }
    const isRawString = typeof rawMessages === 'string';
    const messages = Array.isArray(rawMessages)
      ? rawMessages.map((m) => String(m ?? '').trim()).filter(Boolean)
      : (isRawString ? [String(rawMessages).trim()].filter(Boolean) : []);
    const replyToMessageId = body.replyToMessageId;
    const atUserId = body.atUserId ?? null;
    // 二代不再按空格自动分条：字符串就是一条消息，数组模式原样使用调用方间隔。
    // 旧写法是 `(isRawString && messages.length > 1) ? 'auto' : ...` —— 上面 messages 的构造
    // 保证 isRawString 为真时 length 恒为 1，这个分支永远不可达，留着只会让人以为
    // "字符串多段时有特殊间隔策略"。
    const gapMode = (body.gapMode === 'fixed' || body.gapMode === 'byLength') ? body.gapMode : 'auto';
    const gapMs = Number(body.gapMs);
    const gaps = Array.isArray(body.gaps) ? body.gaps.map(Number) : [];
    if (!key || !messages.length) {
      sendJson({ ok: false, error: 'key 和 messages 不能为空' }, 400);
      return true;
    }
    const sendCfgBurst = cfg.socialV2?.send ?? {};
    if (sendCfgBurst.burstEnabled === false && messages.length > 1) {
      sendJson({ ok: false, error: '已禁用多条发送，请合并为一条消息' }, 403);
      return true;
    }
    // 主人侧令牌可以代表她主动联系通讯录里的人（跨会话发送）；其他令牌仍必须与目标会话一致。
    let crossFrom = '';
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) {
      crossFrom = ownerScopedKeyOf(req.headers['x-agent-token']);
      if (!crossFrom) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    }
    const tokenlessSend = tokenlessTurnForKey(req, key);
    if ((tokenlessSend || req.headers['x-agent-token']) && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if ((tokenlessSend || req.headers['x-agent-token']) && !v2ToolEnabled('sendMessage')) { sendJson({ ok: false, error: '工具未启用：qq_send_message' }, 403); return true; }
    if (ctx.currentMode !== 'reserved2') { sendJson({ ok: false, error: '该接口仅 reserved2 模式可用' }, 403); return true; }
    if (!req.headers['x-agent-token'] && !tokenlessSend) {
      sendJson({ ok: false, error: 'reserved2 模式发送必须携带 agent token（或让这个会话正处于唤醒回合中，由桥接按 key 兜底）' }, 403);
      return true;
    }
    const keyMatch = /^(group|private):(\d+)$/.exec(key);
    if (!keyMatch) { sendJson({ ok: false, error: 'key 格式应为 group:群号 或 private:QQ号' }, 400); return true; }
    const kind = keyMatch[1];
    const id = Number(keyMatch[2]);
    if (!Number.isFinite(id) || id <= 0 || !modeAllowed(key, kind, id, cfg, ctx.currentMode)) {
      sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403);
      return true;
    }
    if (kind === 'private' && atUserId) {
      sendJson({ ok: false, error: '私聊不需要 @' }, 400);
      return true;
    }
    if (shouldBlockSilentReply(key)) {
      sendJson({ ok: false, error: '静默模式已开启，当前不允许发送' }, 403);
      return true;
    }
    if (replyToMessageId !== undefined && replyToMessageId !== null && String(replyToMessageId).trim() !== '' && !/^-?[1-9]\d*$/.test(String(replyToMessageId).trim())) {
      sendJson({ ok: false, error: 'replyToMessageId 必须是非零整数（消息 id 可能为负数）' }, 400);
      return true;
    }
    // 群聊不发 B站 视频链接（2026-11-22 主人要求）：入口先剥，别等发出去再撤回。
    // 全被剥空说明这条只有链接 —— 直接拒绝，让她知道要改说法，而不是替她丢一条空消息。
    let groupLinksStripped = 0;
    if (kind === 'group' && groupLinkPolicyOn()) {
      const guarded = applyGroupLinkGuard(messages);
      if (guarded.dropped) {
        sendJson({ ok: false, code: 'GROUP_BILI_LINK', error: '群聊不发 B站 视频链接（主人要求）：这条只有链接，没有可发的内容' }, 400);
        return true;
      }
      if (guarded.changed) {
        messages.length = 0;
        for (const m of guarded.messages) messages.push(m);
        groupLinksStripped = guarded.removed.length;
        log('[群链接闸] ' + key + ' 入口剥掉 ' + groupLinksStripped + ' 个 B站链接');
      }
    }
    const sendCfg = cfg.socialV2?.send ?? {};
    const maxMsgs = Math.max(1, Number(sendCfg.burstMaxMessages) || 8);
    const maxChars = Math.max(1, Number(sendCfg.maxMessageChars) || 500);
    if (messages.length > maxMsgs) {
      sendJson({ ok: false, error: `最多发送 ${maxMsgs} 条` }, 400);
      return true;
    }
    for (const msg of messages) {
      if (msg.length > maxChars) {
        sendJson({ ok: false, error: `单条消息不能超过 ${maxChars} 字；内容太长先总结/挑重点，不要拆成 10 条刷屏` }, 400);
        return true;
      }
      if (SENSITIVE_RE.test(msg)) {
        sendJson({ ok: false, error: '消息含敏感信息，已阻止发送' }, 403);
        return true;
      }
    }
    const delays = computeGapsV2(messages, gapMode, gapMs, gaps, sendCfg);
    // 先做发送频率检查并预占额度，再解析引用目标，避免未限流的引用查询打爆 OneBot。
    const st = getSocialV2State(key);
    const fishBlock = fishGuardSendBlock(key, st);
    if (fishBlock) { sendJson({ ok: false, ...fishBlock }, 403); return true; }
    const tokenBlock = tokenGuardSendBlock(key, st, messages.length);
    if (tokenBlock) { sendJson({ ok: false, ...tokenBlock }, 429); return true; }
    const now = Date.now();
    const maxPerMinute = Number(sendCfg.maxSendPerMinute) || 0;
    const maxPerHour = Number(sendCfg.maxSendPerHour) || 0;
    const recentMinute = (st.sendTimes || []).filter((t) => now - t < 60000).length;
    const recentHour = (st.sendTimes || []).filter((t) => now - t < 3600000).length;
    const rateLimit = sendRateLimitInfo(key, st, sendCfg, messages.length);
    if (rateLimit) { reportLimitEvent(key, rateLimit); sendJson(rateLimit, 429); return true; }
    // 先预占发送额度，避免并发绕过限频
    for (let i = 0; i < messages.length; i++) st.sendTimes.push(now);
    if (st.sendTimes.length > SEND_TIMES_MAX) st.sendTimes = st.sendTimes.slice(-SEND_TIMES_MAX);
    let quotedInfo = null;
    let actualReplyToMessageId = replyToMessageId;
    if (replyToMessageId !== undefined && replyToMessageId !== null && String(replyToMessageId).trim() !== '') {
      const resolved = await resolveReplyTargetV2(st, kind, id, String(replyToMessageId).trim());
      if (!resolved) {
        // 引用解析失败：回滚已预占的发送额度
        for (let i = 0; i < messages.length; i++) {
          const idx = st.sendTimes.indexOf(now);
          if (idx >= 0) st.sendTimes.splice(idx, 1);
        }
        saveSocialV2State();
        sendJson({ ok: false, error: '无法解析被引用消息，请确认 message id 正确且属于当前会话（可用 qq_get_message_detail 查看）' }, 400);
        return true;
      }
      quotedInfo = resolved.info;
      actualReplyToMessageId = resolved.messageId;
    }
    try {
      const sentMessages = await sendMessagesV2(key, messages, delays, actualReplyToMessageId, atUserId);
      recordSentMessagesV2(key, sentMessages);
      st.lastAiReplyAt = now;
      st.lastActionAt = now;
      st.wakeConfig.noActionCount = 0;
      saveSocialV2State();
      if (crossFrom) { log(`[reserved2] 跨会话主动发送 ${crossFrom} -> ${key}：${sentMessages.length} 条`); appendActivity(`${crossFrom} 主动发了 ${sentMessages.length} 条给 ${key}`); }
      log(`[reserved2] 工具统一发送 ${key}: 成功 ${sentMessages.length}/${messages.length} 条`);
      appendActivity(`${key} [reserved2] 工具统一发送：成功 ${sentMessages.length}/${messages.length} 条`);
      if (sentMessages.length > 0) scheduleReplyCheckV2(key);
      const burstHint = messages.length >= 3 ? '你已经连发了多条，确认是必要的吗？真人很少一口气补完。' : undefined;
      const spaceWarn = findCjkSpaceWarning(messages);
      const splitWarn = findSplitBoundaryWarning(messages);
      sendJson({ ok: true, key, sent: sentMessages.length, failed: messages.length - sentMessages.length, delays, quoted: quotedInfo, ...(burstHint ? { hint: burstHint } : {}), ...(spaceWarn ? { warn: spaceWarn } : {}), ...(groupLinksStripped ? { linksStripped: groupLinksStripped, hint: GROUP_LINK_HINT } : {}), ...(splitWarn ? { splitWarn } : {}) });
    } catch (error) {
      if (error?.sent?.length) {
        recordSentMessagesV2(key, error.sent);
        log(`[reserved2] 工具统一发送部分成功 ${error.sent.length}/${messages.length} 条，已记录已发消息`);
      }
      // 失败/未发出的消息回滚预占的发送额度，避免假 429。
      const sentCount = Array.isArray(error?.sent) ? error.sent.length : 0;
      const failedCount = Math.max(0, messages.length - sentCount);
      for (let i = 0; i < failedCount; i++) {
        const idx = st.sendTimes.indexOf(now);
        if (idx >= 0) st.sendTimes.splice(idx, 1);
      }
      if (st.sendTimes.length > SEND_TIMES_MAX) st.sendTimes = st.sendTimes.slice(-SEND_TIMES_MAX);
      saveSocialV2State();
      sendJson({ ok: false, error: error?.message ?? String(error) }, 500);
    }
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/socialV2/send-poke') {
    const body = await readBody();
    const key = String(body.key ?? '').trim();
    const targetUserId = String(body.targetUserId ?? body.userId ?? '').trim();
    if (!key) { sendJson({ ok: false, error: 'key 不能为空' }, 400); return true; }
    if (ctx.currentMode !== 'reserved2') { sendJson({ ok: false, error: '该接口仅 reserved2 模式可用' }, 403); return true; }
    if (!req.headers['x-agent-token']) { sendJson({ ok: false, error: 'reserved2 模式发送拍一拍必须携带 agent token' }, 403); return true; }
    if (!agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    if (!v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if (!v2ToolEnabled('sendPoke')) { sendJson({ ok: false, error: '工具未启用：qq_send_poke' }, 403); return true; }
    if (socialV2.paused) { sendJson({ ok: false, error: '二代 AI 已暂停，不能发送拍一拍' }, 403); return true; }
    const keyMatch = /^(group|private):(\d+)$/.exec(key);
    if (!keyMatch) { sendJson({ ok: false, error: 'key 格式应为 group:群号 或 private:QQ号' }, 400); return true; }
    const kind = keyMatch[1];
    const id = Number(keyMatch[2]);
    if (!Number.isFinite(id) || id <= 0 || !modeAllowed(key, kind, id, cfg, ctx.currentMode)) {
      sendJson({ ok: false, error: '当前模式不允许操作该会话' }, 403);
      return true;
    }
    if (shouldBlockSilentReply(key)) { sendJson({ ok: false, error: '静默模式已开启，当前不允许拍一拍' }, 403); return true; }
    if (kind === 'group' && !targetUserId) {
      sendJson({ ok: false, error: '群聊拍一拍必须指定 targetUserId（要拍的群友 QQ 号）' }, 400);
      return true;
    }
    if (targetUserId && !/^[1-9]\d*$/.test(targetUserId)) {
      sendJson({ ok: false, error: 'targetUserId 必须是正整数 QQ 号' }, 400);
      return true;
    }
    // 群聊必须确认目标确实是本群成员（私聊天然只有双方，无需校验）。
    if (kind === 'group') {
      const memberError = await assertGroupMember(id, targetUserId);
      if (memberError) { sendJson({ ok: false, error: memberError }, 403); return true; }
    }
    const st = getSocialV2State(key);
    const fishBlock = fishGuardSendBlock(key, st);
    if (fishBlock) { sendJson({ ok: false, ...fishBlock }, 403); return true; }
    const tokenBlock = tokenGuardSendBlock(key, st, 1);
    if (tokenBlock) { sendJson({ ok: false, ...tokenBlock }, 429); return true; }
    const sendCfg = cfg.socialV2?.send ?? {};
    const now = Date.now();
    const maxPerMinute = Number(sendCfg.maxSendPerMinute) || 0;
    const maxPerHour = Number(sendCfg.maxSendPerHour) || 0;
    const recentMinute = (st.sendTimes || []).filter((t) => now - t < 60000).length;
    const recentHour = (st.sendTimes || []).filter((t) => now - t < 3600000).length;
    const rateLimit = sendRateLimitInfo(key, st, sendCfg, 1);
    if (rateLimit) { reportLimitEvent(key, rateLimit); sendJson(rateLimit, 429); return true; }
    st.sendTimes.push(now);
    if (st.sendTimes.length > SEND_TIMES_MAX) st.sendTimes = st.sendTimes.slice(-SEND_TIMES_MAX);
    // 成员校验是异步的（要问 OneBot）；期间操作者可能切模式/改白名单/开静默。
    // 拍一拍此前完全没有发送守卫，这里补上：真正发之前再确认一次。
    const sendGuard = captureSendGuard(key);
    try {
      sendGuard();
      if (shouldBlockSilentReply(key)) {
        const blocked = new Error('静默模式已开启，当前不允许拍一拍');
        blocked.statusCode = 403;
        throw blocked;
      }
      if (kind === 'group') {
        await bot.raw('group_poke', { group_id: id, user_id: Number(targetUserId) });
      } else {
        // 私聊拍一拍：send_poke 自动路由到当前私聊对象
        await bot.raw('send_poke', { user_id: id });
      }
      st.lastActionAt = now;
      st.lastAiReplyAt = now;
      st.wakeConfig.noActionCount = 0;
      const pokeText = kind === 'group'
        ? `[拍一拍] 我拍了拍 ${targetUserId}`
        : '[拍一拍] 我拍了拍你';
      st.recentMessages.push({
        messageId: null,
        sender: '我',
        text: pokeText,
        plain: pokeText,
        tail: pokeText,
        kind: 'poke',
        quoteTargetIsSelf: false,
        isOwner: true,
        ownerLabel: '我',
        isSelf: true,
        media: [],
        hasMedia: false,
        forwardIds: [],
        hasForward: false,
        poke: { targetId: targetUserId || String(id), targetIsSelf: false, groupId: kind === 'group' ? String(id) : null },
        time: Date.now()
      });
      const recentLimit = Number(cfg.socialV2?.context?.recentLimit) || 100;
      if (st.recentMessages.length > recentLimit) st.recentMessages.splice(0, st.recentMessages.length - recentLimit);
      st.preSleepWaitSatisfiedAt = 0;
      st.preSleepWaitObservedAt = 0;
      st.preSleepWaitAccumMs = 0;
      saveSocialV2State();
      log(`[reserved2] 工具拍一拍 ${key}${kind === 'group' ? ' -> ' + targetUserId : ''}`);
      appendActivity(`${key} [reserved2] 工具拍一拍${kind === 'group' ? ' -> ' + targetUserId : ''}`);
      sendJson({ ok: true, key, kind, targetUserId: targetUserId || String(id) });
    } catch (error) {
      const idx = st.sendTimes.indexOf(now);
      if (idx >= 0) st.sendTimes.splice(idx, 1);
      if (st.sendTimes.length > SEND_TIMES_MAX) st.sendTimes = st.sendTimes.slice(-SEND_TIMES_MAX);
      log(`[reserved2] 工具拍一拍失败 ${key}:`, error?.message ?? error);
      sendJson({ ok: false, error: `拍一拍失败：${error?.message ?? error}` }, error?.statusCode ?? 500);
    }
    return true;
  }
  // ── 表情包体系（reserved2） ──────────────────────────────────────
  if (req.method === 'GET' && url.pathname === '/api/socialV2/sticker-image') {
    if (!stickerEnabled()) { sendJson({ ok: false, error: '表情包体系已关闭' }, 403); return true; }
    const key = String(url.searchParams.get('key') ?? '').trim();
    const stickerId = String(url.searchParams.get('stickerId') ?? '').trim();
    if (!key || !stickerId) { sendJson({ ok: false, error: 'key 和 stickerId 不能为空' }, 400); return true; }
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2ToolEnabled('getStickerImage')) { sendJson({ ok: false, error: '工具未启用：qq_get_sticker_image' }, 403); return true; }
    try {
      const entry = await getStickerImageData(stickerId);
      if (ctx.imageInputSupport === false) {
        sendJson({
          ok: true,
          key,
          sticker: { id: entry.id, desc: entry.desc || '', localNote: entry.localNote || '', tags: entry.tags || [], url: entry.url, md5: entry.md5 },
          image: null,
          text: mediaFallbackText({ emojiId: entry.id, desc: entry.desc, localNote: entry.localNote }, '表情', { textOnly: true }),
        });
        return true;
      }
      const fetched = await safeFetchBuffer(entry.url, MAX_MEDIA_BYTES);
      const dims = getImageDimensions(fetched.buffer);
      if (dims && dims.width * dims.height > MAX_MEDIA_PIXELS) {
        sendJson({ ok: false, error: `表情图片像素超限（${dims.width}x${dims.height}），已拒绝` }, 400);
        return true;
      }
      const mimeType = mimeFromBuffer(fetched.buffer) || mimeFromUrl(entry.url);
      sendJson({
        ok: true,
        key,
        sticker: {
          id: entry.id,
          desc: entry.desc || '',
          localNote: entry.localNote || '',
          tags: entry.tags || [],
          url: entry.url,
          md5: entry.md5
        },
        image: { mimeType, data: fetched.buffer.toString('base64') }
      });
    } catch (error) {
      sendJson({ ok: false, error: `获取表情图片失败：${error?.message ?? error}` }, 500);
    }
    return true;
  }
  if (req.method === 'GET' && url.pathname === '/api/socialV2/self-image') {
    const key = String(url.searchParams.get('key') ?? '').trim();
    if (!key) { sendJson({ ok: false, error: 'key 不能为空' }, 400); return true; }
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2ToolEnabled('getSelfImage')) { sendJson({ ok: false, error: '工具未启用：qq_get_self_image' }, 403); return true; }
    const selfPath = path.join(ROOT, 'assets', 'deepseek娘.png');
    try {
      if (ctx.imageInputSupport === false) {
        sendJson({ ok: true, key, image: null, text: '当前模型不支持图片输入，无法查看 Q 版形象；可以用角色卡/设定里的文字描述自己。' });
        return true;
      }
      if (!fs.existsSync(selfPath)) { sendJson({ ok: false, error: '未找到 AI 形象图片 assets/deepseek娘.png' }, 404); return true; }
      const buf = fs.readFileSync(selfPath);
      const mimeType = mimeFromBuffer(buf) || 'image/png';
      sendJson({ ok: true, key, image: { mimeType, data: buf.toString('base64') } });
    } catch (error) {
      sendJson({ ok: false, error: `读取 AI 形象图片失败：${error?.message ?? error}` }, 500);
    }
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/socialV2/sticker-note') {
    if (!stickerEnabled()) { sendJson({ ok: false, error: '表情包体系已关闭' }, 403); return true; }
    const body = await readBody();
    const key = String(body.key ?? '').trim();
    const stickerId = String(body.stickerId ?? '').trim();
    if (!key || !stickerId) { sendJson({ ok: false, error: 'key 和 stickerId 不能为空' }, 400); return true; }
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2ToolEnabled('stickerNote')) { sendJson({ ok: false, error: '工具未启用：qq_sticker_note' }, 403); return true; }
    const note = body.note !== undefined && body.note !== null ? String(body.note).trim().slice(0, 200) : undefined;
    const tags = body.tags !== undefined && body.tags !== null ? (Array.isArray(body.tags) ? body.tags.map(String).map((s) => s.trim()).filter(Boolean).slice(0, 20) : []) : undefined;
    const usage = body.usage !== undefined && body.usage !== null ? String(body.usage).trim().slice(0, 200) : undefined;
    const emotion = body.emotion !== undefined && body.emotion !== null ? String(body.emotion).trim().slice(0, 24) : undefined;
    // 副情绪：漏了它 → 写入时只更新主情绪，emotionAlt 会被 ensureStickerIndex 用词表反推
    // （2026-10-24 实测 #05 因此拿到「赞同」：localNote 里「就是 wo 自己」命中了 agree）。
    const emotionAlt = body.emotionAlt !== undefined && body.emotionAlt !== null ? (Array.isArray(body.emotionAlt) ? body.emotionAlt.map(String).map((s) => s.trim()).filter(Boolean).slice(0, 2) : String(body.emotionAlt).split(/[,，\s]+/).filter(Boolean).slice(0, 2)) : undefined;
    const content = body.content !== undefined && body.content !== null ? String(body.content).trim().slice(0, 120) : undefined;
    const keywords = body.keywords !== undefined && body.keywords !== null ? (Array.isArray(body.keywords) ? body.keywords.map(String).map((s) => s.trim()).filter(Boolean).slice(0, 8) : String(body.keywords).split(/[,，\s]+/).filter(Boolean).slice(0, 8)) : undefined;
    const entry = applyStickerNoteV2(stickerId, { note, tags, usage, emotion, emotionAlt, content, keywords });
    if (!entry) { sendJson({ ok: false, error: `找不到表情 ${stickerId}` }, 404); return true; }
    log(`[sticker] 更新表情本地认知 ${key}: ${entry.id}`);
    sendJson({ ok: true, key, sticker: entry });
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/socialV2/sticker-remark') {
    if (!stickerEnabled()) { sendJson({ ok: false, error: '表情包体系已关闭' }, 403); return true; }
    const body = await readBody();
    const key = String(body.key ?? '').trim();
    const stickerId = String(body.stickerId ?? '').trim();
    if (!key || !stickerId) { sendJson({ ok: false, error: 'key 和 stickerId 不能为空' }, 400); return true; }
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2ToolEnabled('setStickerRemark')) { sendJson({ ok: false, error: '工具未启用：qq_set_sticker_remark' }, 403); return true; }
    try {
      const entry = await setStickerRemarkV2(stickerId, String(body.remark ?? ''));
      log(`[sticker] 修改 QQ 收藏表情备注 ${key}: ${entry.id} -> ${entry.desc}`);
      sendJson({ ok: true, key, sticker: entry });
    } catch (error) {
      sendJson({ ok: false, error: `修改备注失败：${error?.message ?? error}` }, 500);
    }
    return true;
  }

  if (req.method === 'POST' && url.pathname === '/api/socialV2/send-sticker') {
    if (!stickerEnabled()) { sendJson({ ok: false, error: '表情包体系已关闭' }, 403); return true; }
    const body = await readBody();
    const key = String(body.key ?? '').trim();
    const stickerId = String(body.stickerId ?? '').trim();
    const caption = String(body.message ?? body.caption ?? '').trim();
    const replyToMessageId = body.replyToMessageId;
    const atUserId = body.atUserId ?? null;
    if (!key || !stickerId) { sendJson({ ok: false, error: 'key 和 stickerId 不能为空' }, 400); return true; }
    // 仿真常识：表情消息只能是一张表情，不能在同一气泡里附带文字说明。
    if (caption) {
      sendJson({ ok: false, error: '表情消息不能附带文字；请先用 qq_send_message 把想说的话作为单独气泡发送，再单独 qq_send_sticker 发表情' }, 400);
      return true;
    }
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2ToolEnabled('sendSticker')) { sendJson({ ok: false, error: '工具未启用：qq_send_sticker' }, 403); return true; }
    if (ctx.currentMode !== 'reserved2') { sendJson({ ok: false, error: '该接口仅 reserved2 模式可用' }, 403); return true; }
    if (!req.headers['x-agent-token']) { sendJson({ ok: false, error: 'reserved2 模式发送必须携带 agent token' }, 403); return true; }
    const keyMatch = /^(group|private):(\d+)$/.exec(key);
    if (!keyMatch) { sendJson({ ok: false, error: 'key 格式应为 group:群号 或 private:QQ号' }, 400); return true; }
    const kind = keyMatch[1];
    const id = Number(keyMatch[2]);
    if (!Number.isFinite(id) || id <= 0 || !modeAllowed(key, kind, id, cfg, ctx.currentMode)) {
      sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403);
      return true;
    }
    if (kind === 'private' && atUserId) { sendJson({ ok: false, error: '私聊不需要 @' }, 400); return true; }
    if (shouldBlockSilentReply(key)) { sendJson({ ok: false, error: '静默模式已开启，当前不允许发送' }, 403); return true; }
    if (replyToMessageId !== undefined && replyToMessageId !== null && String(replyToMessageId).trim() !== '' && !/^-?[1-9]\d*$/.test(String(replyToMessageId).trim())) {
      sendJson({ ok: false, error: 'replyToMessageId 必须是非零整数（消息 id 可能为负数）' }, 400);
      return true;
    }
    let quotedInfo = null;
    let actualReplyToMessageId = replyToMessageId;
    if (replyToMessageId !== undefined && replyToMessageId !== null && String(replyToMessageId).trim() !== '') {
      const stForReply = getSocialV2State(key);
      const resolved = await resolveReplyTargetV2(stForReply, kind, id, String(replyToMessageId).trim());
      if (!resolved) {
        sendJson({ ok: false, error: '无法解析被引用消息，请确认 message id 正确且属于当前会话（可用 qq_get_message_detail 查看）' }, 400);
        return true;
      }
      quotedInfo = resolved.info;
      actualReplyToMessageId = resolved.messageId;
    }
    const sendCfg = cfg.socialV2?.send ?? {};
    const now = Date.now();
    try {
      const st = getSocialV2State(key);
      const fishBlock = fishGuardSendBlock(key, st);
      if (fishBlock) { sendJson({ ok: false, ...fishBlock }, 403); return true; }
      const tokenBlock = tokenGuardSendBlock(key, st, 1);
      if (tokenBlock) { sendJson({ ok: false, ...tokenBlock }, 429); return true; }
      const maxPerMinute = Number(sendCfg.maxSendPerMinute) || 0;
      const maxPerHour = Number(sendCfg.maxSendPerHour) || 0;
      const recentMinute = (st.sendTimes || []).filter((t) => now - t < 60000).length;
      const recentHour = (st.sendTimes || []).filter((t) => now - t < 3600000).length;
      const rateLimit = sendRateLimitInfo(key, st, sendCfg, 1);
      if (rateLimit) { reportLimitEvent(key, rateLimit); sendJson(rateLimit, 429); return true; }
      st.sendTimes.push(now);
      if (st.sendTimes.length > SEND_TIMES_MAX) st.sendTimes = st.sendTimes.slice(-SEND_TIMES_MAX);
      const sent = await sendStickerV2(key, stickerId, {
        replyToMessageId: actualReplyToMessageId,
        atUserId
      });
      // 记录到二代会话的 recentMessages，让 AI 知道自己发过这个表情
      const label = sent.entry?.desc || sent.entry?.localNote || '表情包';
      const text = `[表情包:${label}]`;
      st.recentMessages.push({
        messageId: sent.messageId ? String(sent.messageId) : null,
        sender: '我',
        text: truncateText(text, 200),
        plain: truncateText(text, 200),
        quoteTargetIsSelf: false,
        isOwner: true,
        ownerLabel: '我',
        isSelf: true,
        media: [],
        hasMedia: false,
        forwardIds: [],
        hasForward: false,
        sticker: { id: sent.entry?.id || stickerId, desc: sent.entry?.desc || '', localNote: sent.entry?.localNote || '' },
        time: Date.now()
      });
      const recentLimit = Number(cfg.socialV2?.context?.recentLimit) || 100;
      if (st.recentMessages.length > recentLimit) st.recentMessages.splice(0, st.recentMessages.length - recentLimit);
      st.lastAiReplyAt = now;
      st.lastActionAt = now;
      st.wakeConfig.noActionCount = 0;
      st.preSleepWaitSatisfiedAt = 0;
      st.preSleepWaitObservedAt = 0;
      st.preSleepWaitAccumMs = 0;
      saveSocialV2State();
      scheduleReplyCheckV2(key);
      log(`[sticker] 工具发送表情 ${key}: ${sent.entry?.id || stickerId}`);
      appendActivity(`${key} [sticker] 工具发送表情：${label}`);
      sendJson({ ok: true, key, sticker: sent.entry, sent: 1, failed: 0, quoted: quotedInfo });
    } catch (error) {
      const st = getSocialV2State(key);
      const idx = st.sendTimes.indexOf(now);
      if (idx >= 0) st.sendTimes.splice(idx, 1);
      if (st.sendTimes.length > SEND_TIMES_MAX) st.sendTimes = st.sendTimes.slice(-SEND_TIMES_MAX);
      saveSocialV2State();
      log(`[sticker] 工具发送表情失败 ${key}: ${error?.message ?? error}`);
      sendJson({ ok: false, error: `发送表情失败：${error?.message ?? error}` }, 500);
    }
    return true;
  }
  // 聊天里发一张图片（2026-11-08 用户要求「画出来的图可以发聊天」）。
  // 纯文本走 qq_send_message、表情走 qq_send_sticker，图片气泡原来没有出口。
  // 图片本体用 base64:// 段发出：SnowLuma 的 send_group_msg/send_private_msg 都接受，
  // 不依赖网关能否读到本机文件；单张上限见 socialV2.media.maxBytes（默认 8MB）。
  if (req.method === 'POST' && url.pathname === '/api/socialV2/send-image') {
    const body = await readBody();
    const key = String(body.key ?? '').trim();
    const imageSource = String(body.imagePath ?? body.image ?? body.url ?? body.imageUrl ?? '').trim();
    let caption = String(body.caption ?? body.message ?? '').trim();
    const replyToMessageId = body.replyToMessageId;
    const atUserId = body.atUserId ?? null;
    if (!key || !imageSource) { sendJson({ ok: false, error: 'key 和 imagePath 不能为空' }, 400); return true; }
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2ToolEnabled('sendImage')) { sendJson({ ok: false, error: '工具未启用：qq_send_image' }, 403); return true; }
    if (ctx.currentMode !== 'reserved2') { sendJson({ ok: false, error: '该接口仅 reserved2 模式可用' }, 403); return true; }
    if (!req.headers['x-agent-token']) { sendJson({ ok: false, error: 'reserved2 模式发送必须携带 agent token' }, 403); return true; }
    const keyMatch = /^(group|private):(\d+)$/.exec(key);
    if (!keyMatch) { sendJson({ ok: false, error: 'key 格式应为 group:群号 或 private:QQ号' }, 400); return true; }
    const kind = keyMatch[1];
    const id = Number(keyMatch[2]);
    if (!Number.isFinite(id) || id <= 0 || !modeAllowed(key, kind, id, cfg, ctx.currentMode)) {
      sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403);
      return true;
    }
    if (kind === 'private' && atUserId) { sendJson({ ok: false, error: '私聊不需要 @' }, 400); return true; }
    if (shouldBlockSilentReply(key)) { sendJson({ ok: false, error: '静默模式已开启，当前不允许发送' }, 403); return true; }
    const sendCfg = cfg.socialV2?.send ?? {};
    const maxChars = Math.max(1, Number(sendCfg.maxMessageChars) || 500);
    // 群聊不发 B站 视频链接（2026-11-22 主人要求）：图片的配文也要过同一道闸。
    // 配文被剥空不拦图片本身 —— 图还是可以发，只是不再替她贴链接。
    let groupLinksStripped = 0;
    if (kind === 'group' && groupLinkPolicyOn() && caption) {
      const guarded = applyGroupLinkGuard([caption]);
      if (guarded.changed) {
        caption = guarded.messages[0] ?? '';
        groupLinksStripped = guarded.removed.length;
        log('[群链接闸] ' + key + ' 配文剥掉 ' + groupLinksStripped + ' 个 B站链接');
      }
    }
    if (caption.length > maxChars) { sendJson({ ok: false, error: '配文不能超过 ' + maxChars + ' 字' }, 400); return true; }
    if (caption && SENSITIVE_RE.test(caption)) { sendJson({ ok: false, error: '配文含敏感信息，已阻止发送' }, 403); return true; }
    if (caption && [...KNOWN_AGENT_TOKENS].some((t) => t && caption.includes(t))) { sendJson({ ok: false, error: '配文包含会话令牌，已阻止发送' }, 403); return true; }
    if (replyToMessageId !== undefined && replyToMessageId !== null && String(replyToMessageId).trim() !== '' && !/^-?[1-9]\d*$/.test(String(replyToMessageId).trim())) {
      sendJson({ ok: false, error: 'replyToMessageId 必须是非零整数（消息 id 可能为负数）' }, 400);
      return true;
    }
    const now = Date.now();
    try {
      const image = await loadOutboundImage(imageSource);
      const st = getSocialV2State(key);
      const fishBlock = fishGuardSendBlock(key, st);
      if (fishBlock) { sendJson({ ok: false, ...fishBlock }, 403); return true; }
      const tokenBlock = tokenGuardSendBlock(key, st, 1);
      if (tokenBlock) { sendJson({ ok: false, ...tokenBlock }, 429); return true; }
      const rateLimit = sendRateLimitInfo(key, st, sendCfg, 1);
      if (rateLimit) { reportLimitEvent(key, rateLimit); sendJson(rateLimit, 429); return true; }
      let quotedInfo = null;
      let actualReplyToMessageId = replyToMessageId;
      if (replyToMessageId !== undefined && replyToMessageId !== null && String(replyToMessageId).trim() !== '') {
        const resolved = await resolveReplyTargetV2(st, kind, id, String(replyToMessageId).trim());
        if (!resolved) { sendJson({ ok: false, error: '无法解析被引用消息，请确认 message id 正确且属于当前会话（可用 qq_get_message_detail 查看）' }, 400); return true; }
        quotedInfo = resolved.info;
        actualReplyToMessageId = resolved.messageId;
      }
      st.sendTimes.push(now);
      if (st.sendTimes.length > SEND_TIMES_MAX) st.sendTimes = st.sendTimes.slice(-SEND_TIMES_MAX);
      const segments = [];
      if (actualReplyToMessageId !== undefined && actualReplyToMessageId !== null && String(actualReplyToMessageId).trim() !== '') {
        segments.push({ type: 'reply', data: { id: String(actualReplyToMessageId).trim() } });
      }
      if (atUserId !== undefined && atUserId !== null && String(atUserId).trim() !== '') {
        const at = String(atUserId).trim();
        if (!/^\d+$/.test(at)) throw new Error('atUserId 必须是正整数 QQ 号，且不能为 all');
        segments.push({ type: 'at', data: { qq: at } });
      }
      if (caption) segments.push({ type: 'text', data: { text: escapeCqText(caption) } });
      segments.push({ type: 'image', data: { file: 'base64://' + image.buffer.toString('base64') } });
      const sent = await onebotSendSegments(kind, id, segments);
      const messageId = sent && sent.message_id ? String(sent.message_id) : null;
      const shown = '[图片]' + (caption ? ' ' + caption : '');
      st.recentMessages.push({
        messageId,
        sender: '我',
        text: truncateText(shown, 200),
        plain: truncateText(shown, 200),
        quoteTargetIsSelf: false,
        isOwner: true,
        ownerLabel: '我',
        isSelf: true,
        media: [],
        hasMedia: true,
        forwardIds: [],
        hasForward: false,
        time: Date.now()
      });
      const recentLimit = Number(cfg.socialV2?.context?.recentLimit) || 100;
      if (st.recentMessages.length > recentLimit) st.recentMessages.splice(0, st.recentMessages.length - recentLimit);
      st.lastAiReplyAt = now;
      st.lastActionAt = now;
      st.wakeConfig.noActionCount = 0;
      st.preSleepWaitSatisfiedAt = 0;
      st.preSleepWaitObservedAt = 0;
      st.preSleepWaitAccumMs = 0;
      saveSocialV2State();
      scheduleReplyCheckV2(key);
      log('[image] 工具发送图片 ' + key + ': ' + image.from + ' ' + Math.round(image.buffer.length / 1024) + 'KB');
      appendActivity(key + ' [image] 工具发送图片');
      appendOutbound({ key, image: image.from, messageId, source: 'send-image' });
      sendJson({ ok: true, key, messageId, bytes: image.buffer.length, from: image.from, quoted: quotedInfo, ...(groupLinksStripped ? { linksStripped: groupLinksStripped, hint: GROUP_LINK_HINT } : {}) });
    } catch (error) {
      const st = getSocialV2State(key);
      const idx = st.sendTimes.indexOf(now);
      if (idx >= 0) st.sendTimes.splice(idx, 1);
      if (st.sendTimes.length > SEND_TIMES_MAX) st.sendTimes = st.sendTimes.slice(-SEND_TIMES_MAX);
      saveSocialV2State();
      log('[image] 工具发送图片失败 ' + key + ': ' + (error?.message ?? error));
      sendJson({ ok: false, error: '发送图片失败：' + (error?.message ?? error) }, 500);
    }
    return true;
  }
  // 发一条 QQ 语音（2026-12-07 主人拍板 A 案）：
  // dsh-plugin-tts 合成 → 桥接落盘 → SnowLuma record 段（网关转 SILK）。
  // 只收 text，不收路径：她能发的永远是「自己说的一句话」，不是本机任意文件。
  if (req.method === 'POST' && url.pathname === '/api/socialV2/send-voice') {
    const body = await readBody();
    const key = String(body.key ?? '').trim();
    const text = String(body.text ?? '').trim();
    const replyToMessageId = body.replyToMessageId;
    const dryRun = body.dryRun === true;
    const fail = (status, code, error, hint) => sendJson({ ok: false, code, error, hint }, status);
    if (!key || !text) { fail(400, 'VOICE_BAD_REQUEST', 'key 和 text 不能为空', '把要说的话写进 text，会话 key 写完整'); return true; }
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { fail(403, 'VOICE_BAD_TOKEN', 'agent token 无效', '用唤醒提示里的【会话令牌】重填 token'); return true; }
    if (req.headers['x-agent-token'] && !v2SessionAllowed(key)) { fail(403, 'VOICE_TARGET_DENIED', '目标不在当前模式允许范围内', '这个会话现在不能发消息；改用文字或换会话'); return true; }
    if (req.headers['x-agent-token'] && !v2ToolEnabled('sendVoice')) { fail(403, 'VOICE_TOOL_DISABLED', '工具未启用：qq_send_voice', '到控制台「QQ 工具」里打开 sendVoice，或改用文字'); return true; }
    if (ctx.currentMode !== 'reserved2') { fail(403, 'VOICE_MODE_DENIED', '该接口仅 reserved2 模式可用', '当前模式不发语音；改用文字'); return true; }
    if (!req.headers['x-agent-token']) { fail(403, 'VOICE_BAD_TOKEN', 'reserved2 模式发送必须携带 agent token', '用唤醒提示里的【会话令牌】重填 token'); return true; }
    const keyMatch = /^(group|private):(\d+)$/.exec(key);
    if (!keyMatch) { fail(400, 'VOICE_BAD_TARGET', 'key 格式应为 group:群号 或 private:QQ号', '检查 key 后重发'); return true; }
    const kind = keyMatch[1];
    const id = Number(keyMatch[2]);
    if (!Number.isFinite(id) || id <= 0 || !modeAllowed(key, kind, id, cfg, ctx.currentMode)) { fail(403, 'VOICE_TARGET_DENIED', '目标不在当前模式允许范围内', '这个会话现在不能发语音；改用文字'); return true; }
    if (shouldBlockSilentReply(key)) { fail(403, 'VOICE_SILENT', '静默模式已开启，当前不允许发送', '等静默结束再发，或改用文字'); return true; }
    const settings = voiceSettings();
    if (!settings.enabled) { fail(403, 'VOICE_DISABLED', '语音发送未启用（socialV2.voice.enabled=false）', '到 config.json 打开 voice.enabled 并重启桥接'); return true; }
    if (text.length > settings.tts.maxChars) { fail(400, 'VOICE_TEXT_TOO_LONG', '语音文字超过 ' + settings.tts.maxChars + ' 字（当前 ' + text.length + ' 字）', '缩到一两句话再说；长内容用文字'); return true; }
    const trigger = voiceTargetAllowed(key, settings);
    if (!trigger.ok) { fail(403, trigger.code, trigger.error, trigger.hint); return true; }
    if (replyToMessageId !== undefined && replyToMessageId !== null && String(replyToMessageId).trim() !== '' && !/^-?[1-9]\d*$/.test(String(replyToMessageId).trim())) {
      fail(400, 'VOICE_BAD_REPLY', 'replyToMessageId 必须是非零整数', '填消息 id，或干脆不引用');
      return true;
    }
    const st = getSocialV2State(key);
    const fishBlock = fishGuardSendBlock(key, st);
    if (fishBlock) { fail(403, fishBlock.code || 'VOICE_FISH_BLOCK', fishBlock.error || '鱼群保护中，暂时不能发', fishBlock.hint || '等保护窗口过去再发'); return true; }
    const tokenBlock = tokenGuardSendBlock(key, st, 1);
    if (tokenBlock) { fail(429, tokenBlock.code || 'VOICE_TOKEN_GUARD', tokenBlock.error || 'token 用量保护中', tokenBlock.hint || '改用文字'); return true; }
    const budget = voiceBudgetBlock(st, settings);
    if (budget) { fail(429, budget.code, budget.error, budget.hint); return true; }
    const sendCfg = cfg.socialV2?.send ?? {};
    const rateLimit = sendRateLimitInfo(key, st, sendCfg, 1);
    if (rateLimit) { reportLimitEvent(key, rateLimit); fail(429, rateLimit.code, rateLimit.error, rateLimit.hint); return true; }
    let made;
    try {
      made = await synthesizeVoiceMp3(text, settings);
    } catch (error) {
      log('[voice] 合成失败 ' + key + ': ' + (error && error.message ? error.message : error));
      fail(502, (error && error.code) || 'VOICE_TTS_UNAVAILABLE', (error && error.message) || '语音合成失败', (error && error.hint) || '这条改用文字回复；不要重试同一条');
      return true;
    }
    const durationMs = await probeVoiceDurationMs(made.file);
    if (durationMs && durationMs > settings.maxSeconds * 1000) {
      try { fs.unlinkSync(made.file); } catch { /* 可忽略：清理/关闭失败不影响主流程 */ }
      fail(400, 'VOICE_TOO_LONG', '语音时长 ' + Math.round(durationMs / 1000) + ' 秒，超过上限 ' + settings.maxSeconds + ' 秒', '把话缩短再说；长内容用文字');
      return true;
    }
    if (dryRun) {
      sendJson({ ok: true, dryRun: true, key, bytes: made.bytes, durationMs, voice: settings.tts.voice, parts: made.parts });
      return true;
    }
    let quotedInfo = null;
    const sentAt = Date.now();
    try {
      let actualReplyToMessageId = replyToMessageId;
      if (replyToMessageId !== undefined && replyToMessageId !== null && String(replyToMessageId).trim() !== '') {
        const resolved = await resolveReplyTargetV2(st, kind, id, String(replyToMessageId).trim());
        if (!resolved) {
          try { fs.unlinkSync(made.file); } catch { /* 可忽略：清理/关闭失败不影响主流程 */ }
          fail(400, 'VOICE_BAD_REPLY', '无法解析被引用消息', '确认 message id 属于当前会话，或不要引用');
          return true;
        }
        quotedInfo = resolved.info;
        actualReplyToMessageId = resolved.messageId;
      }
      const segments = [];
      if (actualReplyToMessageId !== undefined && actualReplyToMessageId !== null && String(actualReplyToMessageId).trim() !== '') {
        segments.push({ type: 'reply', data: { id: String(actualReplyToMessageId).trim() } });
      }
      // 回读：语音旁边补一条同样的文字，方便翻记录（voice.autoReadback=false 可关）。
      if (settings.autoReadback) segments.push({ type: 'text', data: { text: escapeCqText(text) } });
      segments.push({ type: 'record', data: { file: 'file:///' + made.file.replace(/\\/g, '/') } });
      st.voiceTimes.push(sentAt);
      const sent = await onebotSendSegments(kind, id, segments);
      st.sendTimes.push(sentAt);
      if (st.sendTimes.length > SEND_TIMES_MAX) st.sendTimes = st.sendTimes.slice(-SEND_TIMES_MAX);
      const messageId = sent && sent.message_id ? String(sent.message_id) : null;
      const shown = '[语音]' + (settings.autoReadback ? ' ' + text : '');
      st.recentMessages.push({
        messageId,
        sender: '我',
        text: truncateText(shown, 200),
        plain: truncateText(shown, 200),
        quoteTargetIsSelf: false,
        isOwner: true,
        ownerLabel: '我',
        isSelf: true,
        media: [],
        hasMedia: true,
        forwardIds: [],
        hasForward: false,
        time: Date.now()
      });
      const recentLimit = Number(cfg.socialV2?.context?.recentLimit) || 100;
      if (st.recentMessages.length > recentLimit) st.recentMessages.splice(0, st.recentMessages.length - recentLimit);
      st.lastAiReplyAt = sentAt;
      st.lastActionAt = sentAt;
      st.wakeConfig.noActionCount = 0;
      st.preSleepWaitSatisfiedAt = 0;
      st.preSleepWaitObservedAt = 0;
      st.preSleepWaitAccumMs = 0;
      saveSocialV2State();
      scheduleReplyCheckV2(key);
      log('[voice] 发送语音 ' + key + ': ' + Math.round(made.bytes / 1024) + 'KB / ' + (durationMs || '?') + 'ms / ' + made.parts + ' 段');
      appendActivity(key + ' [voice] 发送语音（' + text.length + ' 字）');
      appendOutbound({ key, text: shown, messageId, source: 'send-voice' });
      // 发后回读：确认网关真的把它当 record 收了；不回传 file/url，防本机路径进上下文。
      let verified = false;
      try {
        const httpUrl = String(cfg.snowluma?.httpUrl || 'http://127.0.0.1:3000').replace(/\/+$/, '');
        const back = await fetch(httpUrl + '/get_msg', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(cfg.snowluma?.accessToken ? { authorization: 'Bearer ' + cfg.snowluma.accessToken } : {})
          },
          body: JSON.stringify({ message_id: messageId }),
          signal: AbortSignal.timeout(8000)
        });
        const backBody = await back.json().catch(() => ({}));
        const segs = backBody && backBody.data ? backBody.data.message : null;
        verified = Array.isArray(segs) && segs.some((s) => s && s.type === 'record');
      } catch { /* 可忽略：原逻辑有意兜底 */ }
      sendJson({ ok: true, key, messageId, bytes: made.bytes, durationMs, verified, voice: settings.tts.voice, parts: made.parts, quoted: quotedInfo });
    } catch (error) {
      const idx = st.voiceTimes.indexOf(sentAt);
      if (idx >= 0) st.voiceTimes.splice(idx, 1);
      const idx2 = st.sendTimes.indexOf(sentAt);
      if (idx2 >= 0) st.sendTimes.splice(idx2, 1);
      saveSocialV2State();
      try { fs.unlinkSync(made.file); } catch {}
      log('[voice] 发送语音失败 ' + key + ': ' + (error?.message ?? error));
      fail(500, 'VOICE_SEND_FAILED', '发送语音失败：' + (error?.message ?? error), '这条改用文字回复；不要重试同一条');
    }
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/socialV2/collect-sticker') {
    if (!stickerEnabled()) { sendJson({ ok: false, error: '表情包体系已关闭' }, 403); return true; }
    const body = await readBody();
    const key = String(body.key ?? '').trim();
    const messageRef = String(body.messageId ?? body.seq ?? '').trim();
    const remark = String(body.remark ?? '').trim();
    if (!key || !messageRef) { sendJson({ ok: false, error: 'key 和 messageId/seq 不能为空' }, 400); return true; }
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2ToolEnabled('collectSticker')) { sendJson({ ok: false, error: '工具未启用：qq_collect_sticker' }, 403); return true; }
    const keyMatch = /^(group|private):(\d+)$/.exec(key);
    if (!keyMatch) { sendJson({ ok: false, error: 'key 格式应为 group:群号 或 private:QQ号' }, 400); return true; }
    const st = getSocialV2State(key);
    const collectCfg = cfg.socialV2?.sticker?.collect ?? {};
    if (collectCfg.enabled === false) { sendJson({ ok: false, error: 'AI 收藏表情功能已关闭' }, 403); return true; }
    const now = Date.now();
    const maxPerMinute = Math.max(0, Number(collectCfg.maxPerMinute) || 0);
    const maxPerHour = Math.max(0, Number(collectCfg.maxPerHour) || 0);
    const recentMinute = (st.stickerCollectTimes || []).filter((t) => now - t < 60000).length;
    const recentHour = (st.stickerCollectTimes || []).filter((t) => now - t < 3600000).length;
    if ((maxPerMinute > 0 && recentMinute + 1 > maxPerMinute) || (maxPerHour > 0 && recentHour + 1 > maxPerHour)) {
      sendJson({
        ok: false,
        code: 'STICKER_COLLECT_RATE_LIMIT',
        error: `表情收藏频率超限：这个会话每分钟 ${recentMinute} 条 / 每小时 ${recentHour} 条，已到上限。`,
        setting: maxPerMinute > 0 && recentMinute + 1 > maxPerMinute ? 'socialV2.sticker.collect.maxPerMinute' : 'socialV2.sticker.collect.maxPerHour',
        hint: '去 QQ → 高级设置 → 表情包 → 调整「每分钟最多收藏 / 每小时最多收藏」。',
      }, 429);
      return true;
    }
    // 先预占收藏次数，避免并发调用绕过限频；失败时回滚。
    st.stickerCollectTimes = st.stickerCollectTimes || [];
    st.stickerCollectTimes.push(now);
    if (st.stickerCollectTimes.length > 500) st.stickerCollectTimes = st.stickerCollectTimes.slice(-500);
    try {
      const result = await collectStickerV2(key, messageRef, remark, {
        emotion: body.emotion,
        content: body.content,
        keywords: body.keywords
      });
      saveSocialV2State();
      log(`[sticker] AI 收藏表情 ${key}: ${result.emojiId}${result.remark ? '（备注：' + result.remark + '）' : ''}`);
      appendActivity(`${key} [sticker] AI 收藏表情：${result.remark || result.emojiId}`);
      sendJson({ ok: true, key, sticker: result.entry, emojiId: result.emojiId, remark: result.remark });
    } catch (error) {
      const idx = st.stickerCollectTimes.indexOf(now);
      if (idx >= 0) st.stickerCollectTimes.splice(idx, 1);
      if (st.stickerCollectTimes.length > 500) st.stickerCollectTimes = st.stickerCollectTimes.slice(-500);
      saveSocialV2State();
      log(`[sticker] AI 收藏表情失败 ${key}: ${error?.message ?? error}`);
      sendJson({ ok: false, error: `收藏表情失败：${error?.message ?? error}` }, 500);
    }
    return true;
  }

  if (req.method === 'GET' && url.pathname === '/api/socialV2/sticker-list') {
    if (!stickerEnabled()) { sendJson({ ok: false, error: '表情包体系已关闭' }, 403); return true; }
    const key = String(url.searchParams.get('key') ?? '').trim();
    const query = String(url.searchParams.get('query') ?? '').trim();
    const maxCount = Math.max(1, Number(cfg.socialV2?.sticker?.maxListCount) || 100);
    const count = Math.min(500, Math.max(1, Math.min(Number(url.searchParams.get('count')) || 48, maxCount)));
    // GET 上**不再支持** refresh：强制同步是有副作用的写操作（拉 OneBot 收藏表情并落盘），
    // 挂在 GET 上会绕开「非 GET 必须 application/json + 同源 Origin」的 CSRF 防护。
    // 需要强制同步时请用同一路径的 POST，或控制台的 POST /api/stickers/sync。
    const force = false;
    if (!key) { sendJson({ ok: false, error: 'key 不能为空' }, 400); return true; }
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2ToolEnabled('listStickers')) { sendJson({ ok: false, error: '工具未启用：qq_list_stickers' }, 403); return true; }
    try {
      const synced = await syncStickerLibrary(force);
      const list = formatStickerList(synced?.entries ?? ctx.stickerEntries, query, count);
      sendJson({ ok: true, key, ...list, syncedAt: synced?.syncedAt ?? ctx.stickerSyncedAt, fromCache: synced?.fromCache ?? false });
    } catch (error) {
      sendJson({ ok: false, error: `获取表情列表失败：${error?.message ?? error}` }, 500);
    }
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/socialV2/sticker-list') {
    if (!stickerEnabled()) { sendJson({ ok: false, error: '表情包体系已关闭' }, 403); return true; }
    const body = await readBody();
    const key = String(body.key ?? '').trim();
    const query = String(body.query ?? '').trim();
    const maxCount = Math.max(1, Number(cfg.socialV2?.sticker?.maxListCount) || 100);
    const count = Math.min(500, Math.max(1, Math.min(Number(body.count) || 48, maxCount)));
    let force = body.refresh === true;
    if (!key) { sendJson({ ok: false, error: 'key 不能为空' }, 400); return true; }
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2ToolEnabled('listStickers')) { sendJson({ ok: false, error: '工具未启用：qq_list_stickers' }, 403); return true; }
    // AI 强制刷新加最小间隔，避免反复调用 OneBot 表情接口造成限频/负载。
    if (req.headers['x-agent-token'] && force) {
      const now = Date.now();
      if (now - ctx.lastForcedAgentStickerSync < 10000) force = false;
      else ctx.lastForcedAgentStickerSync = now;
    }
    try {
      const synced = await syncStickerLibrary(force);
      const list = formatStickerList(synced?.entries ?? ctx.stickerEntries, query, count);
      sendJson({ ok: true, key, ...list, syncedAt: synced?.syncedAt ?? ctx.stickerSyncedAt, fromCache: synced?.fromCache ?? false });
    } catch (error) {
      sendJson({ ok: false, error: `获取表情列表失败：${error?.message ?? error}` }, 500);
    }
    return true;
  }

  if (req.method === 'POST' && url.pathname === '/api/socialV2/wait') {
    const body = await readBody();
    const key = String(body.key ?? '').trim();
    if (!key) { sendJson({ ok: false, error: 'key 不能为空' }, 400); return true; }
    if (body.purpose !== undefined && !['messages', 'reply'].includes(body.purpose)) {
      sendJson({ ok: false, error: 'purpose 必须是 messages（等后续消息）或 reply（回复前短静默）' }, 400);
      return true;
    }
    const replyWait = body.purpose === 'reply';
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    const tokenlessWait = tokenlessTurnForKey(req, key);
    if (req.headers['x-agent-call'] !== undefined && !req.headers['x-agent-token'] && !tokenlessWait) {
      sendJson({ ok: false, error: '未授权：智能体调用必须携带 agent token（或让这个会话正处于唤醒回合中，由桥接按 key 兜底）' }, 403);
      return true;
    }
    if ((tokenlessWait || req.headers['x-agent-token']) && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if ((tokenlessWait || req.headers['x-agent-token']) && !v2ToolEnabled('waitMessages')) { sendJson({ ok: false, error: '工具未启用：qq_wait_for_messages' }, 403); return true; }
    if (socialV2.paused) {
      const st = getSocialV2State(key);
      sendJson({ ok: true, key, paused: true, arrived: false, timeout: false, waitedMs: 0, newMessages: [], readThroughSeq: readThroughSeqV2(st), unreadCount: st.unread.length });
      return true;
    }
    const waitCfg = cfg.socialV2?.wait ?? {};
    const minNew = Math.max(1, Math.round(Number(body.minNewMessages) || 1));
    const defaultMs = Number(waitCfg.defaultMs) || 30000;
    const minMs = Math.max(100, Number(waitCfg.minMs) || 5000);
    const maxMs = Math.max(minMs, Number(waitCfg.maxMs) || 600000);
    const timeoutMs = Math.min(maxMs, Math.max(minMs, Math.round(Number(body.timeoutMs) || defaultMs)));
    const st = getSocialV2State(key);
    // 同一会话只允许一个长轮询等待，避免并发挂起耗尽 HTTP handler。
    // 租约按**归一后的** key 记账：`group:0123` 与 `group:123` 是同一个会话，
    // 用原始 key 会给出两个租约槽（同一会话并发多个 5~10 分钟等待、互相踩水位）。
    // 租约过期则视为残留（handler 异常退出没清干净），允许接管而不是永久 429。
    const leaseKey = canonicalV2Key(key) ?? key;
    // 连续等待上限：第三次直接回一条「别等了，收尾」，不进入长轮询。
    {
      const now = Date.now();
      const prev = waitStreaks.get(leaseKey);
      const count = prev && now - prev.lastAt < WAIT_STREAK_RESET_MS ? prev.count : 0;
      // 只拦「长轮询」型等待；短等待（<5s，测试/探针常用）不参与计数，
      // 否则会把「等待中权限被撤销」这类用例的 403 语义挡掉。
      if (timeoutMs >= 5000 && count >= WAIT_STREAK_LIMIT) {
        sendJson({
          ok: true,
          key,
          purpose: replyWait ? 'reply' : 'messages',
          arrived: false,
          quiet: false,
          timeout: false,
          waitedMs: 0,
          stopped: true,
          reason: 'consecutive-wait-limit',
          message: `本回合已经连续等待 ${WAIT_STREAK_LIMIT} 次，不要再调用 qq_wait_for_messages；请设置下一次唤醒（或结束本回合）。`,
          shouldSleep: true,
          newMessages: [],
          readThroughSeq: readThroughSeqV2(st),
          unreadCount: st.unread.length,
        });
        return true;
      }
      waitStreaks.set(leaseKey, { count: count + 1, lastAt: now });
    }
    if (activeWaits.has(leaseKey) && Date.now() - activeWaits.get(leaseKey) < ACTIVE_WAIT_LEASE_MS) {
      sendJson({ ok: false, error: '该会话已有一个等待中的 qq_wait_for_messages，请等待它结束' }, 429);
      return true;
    }
    const leaseStamp = Date.now();
    activeWaits.set(leaseKey, leaseStamp);
    // 只由「自己那一份租约」负责删除：超时接管后，旧等待结束时不能把新租约删掉。
    const finishWait = () => { if (activeWaits.get(leaseKey) === leaseStamp) activeWaits.delete(leaseKey); };
    req.on('close', finishWait);
    // 响应关闭也兜底清租约：handler 中途抛错时由外层 catch 回一个 JSON，
    // 那条路径不会经过下面的 finishWait()，会留下 15 分钟的假 429。
    res.on('close', finishWait);
    const minQuietAfterNewMs = Number.isFinite(Number(waitCfg.minQuietAfterNewMs)) ? Math.max(0, Number(waitCfg.minQuietAfterNewMs)) : 10000;
    const suggestedQuietMs = Math.max(suggestQuietMsV2(st), minQuietAfterNewMs);
    const rawQuietMs = body.quietMs != null ? Number(body.quietMs) : suggestedQuietMs;
    // 收到新消息后至少再等 minQuietAfterNewMs（默认 10 秒），防止抢话；
    // 即使 AI 传了 quietMs=0，也会被抬升到最小静默窗口。
    // 同时给 quietMs 加上限，避免被模型/群友诱导导致 HTTP handler 长时间挂起。
    const maxQuietMs = Math.max(minQuietAfterNewMs, Math.min(120000, Number(waitCfg.maxMs) || 600000));
    const quietMs = Math.min(maxQuietMs, Math.max(minQuietAfterNewMs, Math.round(rawQuietMs) || 0));
    const maxBatchMessages = Math.max(1, Math.min(50, Number(waitCfg.maxBatchMessages) || 20));
    const maxBatchChars = Math.max(500, Math.min(20000, Number(waitCfg.maxBatchChars) || 4000));
    if (st.pendingWakeTimer) {
      clearTimeout(st.pendingWakeTimer);
      st.pendingWakeTimer = null;
    }
    cancelReplyCheckV2(key); // AI 正在主动等待，取消回复检查定时器避免重复唤醒
    // 基线必须是「模型已经看过的水位」，不是「请求这一刻的 lastUnreadSeq」：
    // 模型开始本轮 → 思考 → 才调 wait，这期间到的消息已经进了 unread，
    // 旧写法会把它们算进基线，于是 wait 永远看不到、要等本轮结束再被重新投一遍
    // （2026-10-31 用户反馈：收消息到 wait 之间的信息丢了）。
    // 只有「本回合正在进行」时才把基线降到模型已看水位：
    // 回合外调用 wait 时仍按旧语义（只等请求之后的新消息），
    // 避免把历史未读一次性倒给一个还没开始处理它们的回合。
    const turnSid = ctx.state.sessions[key];
    const turnActive = Boolean(turnSid) && Number(v2TurnStartAt.get(turnSid)) > 0;
    const canReadHistory = v2ToolEnabled('getUnread') || v2ToolEnabled('getRecent');
    const agentWait = Boolean(req.headers['x-agent-token']);
    const readThroughAtStart = readThroughSeqV2(st);
    const historyAtStart = [
      ...(v2ToolEnabled('getUnread') ? st.unread : []),
      ...(v2ToolEnabled('getRecent') && Array.isArray(st.recentMessages) ? st.recentMessages : []),
    ];
    const backlogAtStart = [...new Map(historyAtStart
      .filter((m) => m && !m.isSelf && (m.seq || 0) > readThroughAtStart)
      .map((m) => [m.seq, m])).values()].sort((a, b) => a.seq - b.seq);
    // turnActive 依赖 turn/start 事件；事件晚到/丢失时，不能把已经进 unread 的
    // 积压算成 baseline，否则 wait 会一直等“下一条”。agent 的 wait 只要看到
    // 本轮未读，就把基线降到模型已读水位；控制台/旧调用仍保持旧语义。
    const baseline = (replyWait || turnActive || (agentWait && backlogAtStart.length))
      && canReadHistory
      ? readThroughAtStart
      : (st.lastUnreadSeq || 0);
    const start = Date.now();
    let arrived = false;
    let lastNewAt = 0;
    let aborted = false;
    let backlogImmediate = false;
    req.on('close', () => { aborted = true; });
    // 工具契约：已有本轮没看过的消息应立即返回，不应再从“现在”重新等静默。
    // 把静默起点设为最后一条积压消息的到达时间；若它已经足够旧，quiet 直接成立。
    if (!replyWait && agentWait && backlogAtStart.length >= minNew) {
      const latest = backlogAtStart[backlogAtStart.length - 1];
      const latestAt = Number(latest?.time) || Number(st.lastIncomingAt) || Date.now();
      arrived = true;
      lastNewAt = Math.min(latestAt, Date.now());
      backlogImmediate = true;
    }
    if (!backlogImmediate && replyWait) {
      const incomingAt = () => {
        const value = Number(st.lastIncomingAt);
        return Number.isFinite(value) && value > 0 ? Math.min(value, Date.now()) : start;
      };
      lastNewAt = incomingAt();
      let observedSeq = st.lastUnreadSeq || 0;
      // Batch delay and model reading time already count towards quiet.
      // New arrivals restart quiet, but timeoutMs remains a hard budget.
      while (!aborted && Date.now() - start < timeoutMs) {
        if ((st.lastUnreadSeq || 0) !== observedSeq) {
          observedSeq = st.lastUnreadSeq || 0;
          lastNewAt = incomingAt();
        }
        const remaining = quietMs - (Date.now() - lastNewAt);
        if (remaining <= 0) break;
        await sleep(Math.max(1, Math.min(100, remaining, timeoutMs - (Date.now() - start))));
      }
      // A message may arrive during the final sleep, exactly at timeout.
      // Its timestamp must still invalidate the previous quiet window.
      lastNewAt = incomingAt();
      arrived = (st.lastUnreadSeq || 0) > baseline;
    } else if (!backlogImmediate) while (Date.now() - start < timeoutMs && !aborted) {
      let nowSeq = st.lastUnreadSeq || 0;
      if (nowSeq - baseline >= minNew) {
        arrived = true;
        lastNewAt = Date.now();
        // 已等到新消息：继续等到“最后一条新消息之后 quietMs 内不再有新消息”再返回。
        // 这里不再受原始 timeoutMs 限制，确保对方可能连续发消息时不会抢话。
        while (Date.now() - lastNewAt < quietMs && Date.now() - start < timeoutMs + maxQuietMs + 5000 && !aborted) {
          if ((st.lastUnreadSeq || 0) > nowSeq) {
            nowSeq = st.lastUnreadSeq || 0;
            lastNewAt = Date.now();
          }
          await sleep(200);
        }
        break;
      }
      await sleep(300);
    }
    const waitedMs = Date.now() - start;
    if (socialV2.conversations.get(canonicalV2Key(key)) !== st ||
        (req.headers['x-agent-token'] && (ctx.currentMode !== 'reserved2' || socialV2.paused || cfg.socialV2?.enabled === false
          || !agentTokenOk(key, req.headers['x-agent-token']) || !v2SessionAllowed(key) || !v2ToolEnabled('waitMessages')))) {
      finishWait();
      sendJson({ ok: false, error: '等待期间会话已重置或权限已变化，请重新读取会话' }, 403);
      return true;
    }
    const preSleepWaitMs = Math.max(0, Number(cfg.socialV2?.wake?.preSleepWaitMs) || 300000);
    const preSleepRemainingMs = preSleepWaitBlockedV2(st)
      ? Math.max(0, preSleepWaitMs - ((st.lastIncomingAt || 0) ? Date.now() - st.lastIncomingAt : 0))
      : 0;
    const quiet = (replyWait || (arrived && quietMs > 0)) && (Date.now() - lastNewAt >= quietMs);
    // 判断这次等待是否是“沉睡前观察尝试”：AI 明确请求等满观察窗口（默认 5 分钟）。
    // 只有这种尝试里等到新消息，才会把“已观察并看到新消息”标记下来，允许 AI 看过新消息后直接决定不参与并沉睡。
    const preSleepAttempt = !replyWait && timeoutMs >= preSleepWaitMs;
    // 只有“没等到新消息且总时长达到观察窗口”或“最后一条新消息之后安静满了观察窗口”才算满足沉睡前等待；
    // 不能因为总时长到了但最后一条消息才刚过 10 秒就误判满足。
    const preSleepSatisfiedNow = !replyWait && (!arrived
      ? waitedMs >= preSleepWaitMs
      : (quiet && (Date.now() - lastNewAt) >= preSleepWaitMs));
    if (preSleepSatisfiedNow) {
      st.preSleepWaitSatisfiedAt = Date.now();
      st.preSleepWaitObservedAt = 0;
      st.preSleepWaitAccumMs = 0;
    } else if (!replyWait && !arrived) {
      // 短等待不累计：必须单次等满观察窗口（或实际安静时间已足够时由 preSleepWaitBlockedV2 放行）
      st.preSleepWaitAccumMs = 0;
    } else if (!replyWait) {
      // 等待期间有新消息：
      // - 如果这是一次 5 分钟沉睡前观察尝试，则标记“已观察”，AI 看过 newMessages 后可自行决定是否参与；
      // - 否则只清空累计，不算完成沉睡前观察。
      if (preSleepAttempt) {
        st.preSleepWaitObservedAt = Date.now();
      }
      st.preSleepWaitAccumMs = 0;
    }
    if (!replyWait) saveSocialV2State();
    // Each buffer is governed by its own tool switch: the unread buffer by
    // getUnread, the recent buffer by getRecent. A disabled switch must not leak
    // through either newMessages or the watermark, so the buffer is dropped
    // before arrival is judged -- not filtered afterwards.
    // unread 也要能交给 wait：模型跑本轮时到的消息先落在 unread 里，
    // 只读 recent 会漏掉它们（同上）。
    const history = [
      ...(v2ToolEnabled('getUnread') ? st.unread : []),
      ...(v2ToolEnabled('getRecent') && Array.isArray(st.recentMessages) ? st.recentMessages : []),
    ];
    const pending = [...new Map(history
      .filter((m) => m && !m.isSelf && (m.seq || 0) > baseline)
      .map((m) => [m.seq, m])).values()].sort((a, b) => a.seq - b.seq);
    const batch = selectWaitBatch(pending, {
      maxMessages: maxBatchMessages,
      maxChars: maxBatchChars,
      isImportant: (m) => Boolean(m && (
        m.isOwner === true
        || m.quoteTargetIsSelf === true
        || (m.kind === 'poke' && m.poke?.targetIsSelf === true)
        || isDirectedAtAi(String(m.plain || m.text || ''))
      )),
    });
    // 群聊积压才折叠旧消息；私聊保留在 unread（recent 也仍在），宁可下次再给，
    // 不静默丢掉用户私聊。群聊折叠后仍可从 recent 回看。
    if (!replyWait && batch.folded.length && String(key).startsWith('group:')) {
      const cutoff = Math.max(...batch.folded.map((m) => Number(m.seq) || 0).filter(Boolean));
      if (cutoff > 0) {
        try { acknowledgeMessagesV2(st, cutoff); } catch { /* 可忽略：原逻辑有意兜底 */ }
      }
    }
    // `arrived` is recomputed against what this request may actually hand over,
    // so a suppressed buffer cannot report an arrival it is not allowed to show.
    const newMessages = replyWait ? batch.selected : (arrived ? batch.selected : []);
    const readThroughSeq = req.headers['x-agent-token'] ? noteModelMessagesV2(st, newMessages) : readThroughSeqV2(st);
    const unreadNotice = unreadNoticeV2(st);
    const foldedPreview = batch.folded.length
      ? batch.folded.slice(-2).map((m) => `${m.sender || '未知'}：${String(m.plain || m.text || '').slice(0, 40)}`).join(' / ')
      : '';
    const lastNew = newMessages.length ? newMessages[newMessages.length - 1]
      : replyWait ? [...st.recentMessages].reverse().find((m) => m && !m.isSelf) : null;
    const lastMessageUnfinished = lastNew ? looksLikeUnfinished(String(lastNew.tail || lastNew.plain || lastNew.text || '')) : false;
    // 等待期间到的新消息也带表情推荐（没有唤醒提示可依赖，见 stickerMatchFor 注释）
    const stickerMatch = newMessages.length && stickerMatchDueV2(key) ? stickerMatchFor(newMessages) : null;
    // 主人在这轮里甩来的抖音链接：wait 返回不会重新构建唤醒提示，这里至少把链接点名，
    // 让她去调 stellar_douyin_watch（评论/热评都在那个工具的输出里）。
    const douyinLinks = newMessages.length ? douyinLinksIn(newMessages) : [];
    // 合并转发同理：wait 的返回里点名 forwardIds，别让她只看到正文里的标签。
    const forwardIds = newMessages.length ? forwardIdsInMessages(newMessages) : [];
    // 文件同理：wait 的返回点到具体文件，别让她只看到「[文件 xxx]」标签。
    const waitFiles = newMessages.length ? collectSnapshotFilesV2({ messages: newMessages }) : [];
    // 转发正文同样在这里展开：她这轮已经醒了，拿不到下一轮 prompt 的预读。
    const forwardBlock = await forwardDigestForResult(key, forwardIds);
    // 等到消息 → 这是正常工作，不是空转，清零连续等待计数。
    if (arrived) waitStreaks.delete(leaseKey);
    finishWait();
    sendJson({
      ok: true,
      key,
      purpose: replyWait ? 'reply' : 'messages',
      arrived,
      quiet,
      quietMs,
      suggestedQuietMs,
      speakerLikelyDone: quiet,
      lastMessageUnfinished,
      timeout: replyWait ? !quiet : !arrived || (quietMs > 0 && !quiet && Date.now() - start >= timeoutMs),
      waitedMs,
      preSleepWaitSatisfied: preSleepSatisfiedNow,
      // 观察已经满足 → 明确告诉模型「可以睡了」：请设置唤醒并结束回合，不要再调一次 wait。
      shouldSleep: !replyWait && preSleepSatisfiedNow,
      nextStep: !replyWait && preSleepSatisfiedNow ? '调用 qq_set_wake_config 设置下一次唤醒，然后结束本回合，不要再次调用 qq_wait_for_messages' : undefined,
      preSleepWaitObserved: !replyWait && !!st.preSleepWaitObservedAt,
      // A reply check has no sleep countdown; showing one here suggests
      // the model should complete sleep observation before its first reply.
      ...(!replyWait ? { preSleepWaitMs, preSleepWaitRemainingMs: preSleepRemainingMs } : {}),
      ...(stickerMatch ? { stickerMatch } : {}),
      ...(waitFiles.length ? { files: waitFiles, filesHint: '这段消息里有文件（文档）。读正文调 stellar_file_read：key 用本会话的，messageId 用 files[0].messageId（没有就传 name）；PDF/Word/PPT/Excel/WPS 都能读。别猜文件里写了什么。主人说「存下来/收好/放进文件柜」就调 stellar_file_save（key、messageId 同上），真存了再说存好，没存别说。' } : {}),
      ...(douyinLinks.length ? { douyinLinks, douyinHint: '主人发了抖音链接。工具列表里有 stellar_douyin_watch 就先调它（url 用 douyinLinks[0]，comments=5），文案和评论区热评都在它的返回里，跑 40-60 秒，拿到再回答；没有这个工具就直说「抖音工具还没装上，要重启 DSH 才能读」，别假装看过，也别用 web_fetch（只能抓到加密脚本）。' } : {}),
      ...(forwardBlock ? { forwardDigest: forwardBlock.text, forwardHint: '这段消息里的合并转发正文在 forwardDigest 里，已经按聊天记录展开过；直接理解内容，不用再调 qq_get_forward_msg，也别再说「看不到内容」。' } : (forwardIds.length ? { forwardIds, forwardHint: '这段消息里有合并转发（QQ 聊天记录）。正文用 qq_get_forward_msg 读：key/token 用本会话的，id 用 forwardIds[0]；别猜内容，也别当成 B站 的东西。' } : {})),
      ...(unreadNotice || {}),
      batchTruncated: batch.folded.length > 0,
      foldedCount: batch.folded.length,
      ...(foldedPreview ? { foldedPreview } : {}),
      newMessages,
      readThroughSeq,
      unreadCount: st.unread.length
    });
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/socialV2/check-send') {
    const body = await readBody();
    const key = String(body.key ?? '').trim();
    const tool = String(body.tool ?? '').trim();
    const token = String(body.token ?? '').trim();
    if (!key || !tool || !token) {
      sendJson({ ok: false, error: 'key/tool/token 不能为空' }, 400);
      return true;
    }
    if (!agentTokenOk(key, token)) {
      sendJson({ ok: false, error: 'agent token 无效' }, 403);
      return true;
    }
    if (!v2SessionAllowed(key)) {
      sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403);
      return true;
    }
    const flagMap = { sendGroup: 'sendGroup', sendPrivate: 'sendPrivate', reply: 'reply' };
    const flag = flagMap[tool];
    if (!flag) {
      sendJson({ ok: false, error: 'tool 必须是 sendGroup/sendPrivate/reply' }, 400);
      return true;
    }
    if (!v2ToolEnabled(flag)) {
      sendJson({ ok: false, error: `工具未启用：qq_${tool === 'sendGroup' ? 'send_group_message' : tool === 'sendPrivate' ? 'send_private_message' : 'reply'}` }, 403);
      return true;
    }
    sendJson({ ok: true, key, tool });
    return true;
  }

  // ── 工具调用日志 ─────────────────────────────────────────────────────
  if (req.method === 'GET' && url.pathname === '/api/socialV2/tool-log') {
    const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit')) || 200));
    sendJson({ ok: true, entries: readToolLog(limit) });
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/socialV2/tool-log/clear') {
    if (req.headers['x-agent-token']) { sendJson({ ok: false, error: '该接口仅控制台可用' }, 403); return true; }
    try { fs.writeFileSync(TOOL_LOG_FILE, '', 'utf8'); } catch { /* 可忽略但留证：写入失败保持原行为 */ console.error('[swallow] 写入失败，已按原行为继续:', '') }
    log('控制台：工具调用日志已清空');
    sendJson({ ok: true });
    return true;
  }
  // ── 反馈 / 自己消息 / 消息详情 / 活跃成员 ────────────────────────────
  if (req.method === 'GET' && url.pathname === '/api/socialV2/feedback') {
    sendJson({ ok: true, entries: readFeedbackEntries() });
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/socialV2/feedback-clear') {
    if (req.headers['x-agent-token']) { sendJson({ ok: false, error: '该接口仅控制台可用' }, 403); return true; }
    atomicWriteJson(FEEDBACK_FILE, []);
    log('控制台：清空 AI 反馈');
    sendJson({ ok: true });
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/socialV2/feedback') {
    const body = await readBody();
    const key = String(body.key ?? '').trim();
    const level = body.level === 'warning' || body.level === 'error' ? body.level : 'info';
    const rawMessage = String(body.message ?? '').trim();
    if (!key || !rawMessage) { sendJson({ ok: false, error: 'key 和 message 不能为空' }, 400); return true; }
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2ToolEnabled('feedback')) { sendJson({ ok: false, error: '工具未启用：qq_report_feedback' }, 403); return true; }
    // 反馈限频：防止持有会话 token 的调用方刷磁盘/日志。
    const fNow = Date.now();
    const fTimes = feedbackTimes.get(key) || [];
    const fRecentMinute = fTimes.filter((t) => fNow - t < 60000).length;
    const fRecentHour = fTimes.filter((t) => fNow - t < 3600000).length;
    if (fRecentMinute >= 5 || fRecentHour >= 20) {
      sendJson({ ok: false, error: '反馈过于频繁，请稍后再试' }, 429);
      return true;
    }
    fTimes.push(fNow);
    feedbackTimes.set(key, fTimes.slice(-100));
    const maxLength = Math.max(1, Number(cfg.socialV2?.feedback?.maxLength) || 500);
    const message = truncateText(rawMessage, maxLength);
    appendFeedbackEntry({ id: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8), key, level, message, time: new Date().toISOString() });
    log(`[reserved2] AI 反馈 (${key}) [${level}]: ${message.slice(0, 80)}`);
    appendActivity(`${key} [reserved2] AI 反馈 [${level}]：${message.slice(0, 80)}`);
    if (cfg.socialV2?.feedback?.notifyOwnerOnError && level === 'error' && cfg.ownerQQ) {
      log(`[reserved2] 错误级反馈，可通知 owner ${cfg.ownerQQ}（当前仅记录日志）`);
    }
    sendJson({ ok: true, key, level, message });
    return true;
  }
  if (req.method === 'GET' && url.pathname === '/api/socialV2/my-recent') {
    const key = String(url.searchParams.get('key') ?? '').trim();
    const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit')) || 10));
    if (!key) { sendJson({ ok: false, error: 'key 不能为空' }, 400); return true; }
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2ToolEnabled('getMyRecent')) { sendJson({ ok: false, error: '工具未启用：qq_get_my_recent_messages' }, 403); return true; }
    const st = getSocialV2State(key);
    const mine = st.recentMessages.filter((m) => m.isSelf).slice(-limit);
    sendJson({ ok: true, key, messages: mine, readThroughSeq: readThroughSeqV2(st) });
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/socialV2/record-sent') {
    // 内部接口不对外开放：防止持有会话 token 的调用方伪造“我说过…”的历史记录。
    sendJson({ ok: false, error: '该接口仅桥接内部使用，不接受外部调用' }, 403);
    return true;
  }
  if (req.method === 'GET' && url.pathname === '/api/socialV2/message-detail') {
    const key = String(url.searchParams.get('key') ?? '').trim();
    const messageId = String(url.searchParams.get('messageId') ?? '').trim();
    if (!key || !messageId) { sendJson({ ok: false, error: 'key 和 messageId 不能为空' }, 400); return true; }
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2ToolEnabled('getMessageDetail')) { sendJson({ ok: false, error: '工具未启用：qq_get_message_detail' }, 403); return true; }
    const keyMatch = /^(group|private):(\d+)$/.exec(key);
    if (!keyMatch) { sendJson({ ok: false, error: 'key 格式应为 group:群号 或 private:QQ号' }, 400); return true; }
    const kind = keyMatch[1];
    const id = Number(keyMatch[2]);
    try {
      const st = getSocialV2State(key);
      const found = (st.recentMessages || []).find((m) => m && (String(m.seq) === messageId || (m.messageId && String(m.messageId) === messageId)));
      const forwardFields = found ? {
        forwardIds: Array.isArray(found.forwardIds) ? found.forwardIds : [],
        hasForward: !!found.hasForward
      } : {};
      let info = null;
      // 如果入参命中本地 seq 且本地存有真实 messageId，优先按 seq 展示，避免与真实 id 冲突。
      if (found && found.messageId && String(found.messageId) !== messageId) {
        info = {
          sender: String(found.sender || ''),
          text: String(found.text || found.plain || '').slice(0, 200),
          userId: found.userId ? String(found.userId) : null,
          messageId: String(found.messageId),
          seq: found.seq
        };
      } else {
        info = await resolveReplyInfo(kind, id, messageId);
        if (!info && found) {
          info = {
            sender: String(found.sender || ''),
            text: String(found.text || found.plain || '').slice(0, 200),
            userId: found.userId ? String(found.userId) : null,
            messageId: found.messageId ? String(found.messageId) : null,
            seq: found.seq
          };
        }
      }
      // 无论 info 来自本地还是 OneBot，只要本地有 found 就补充转发字段，避免提示词与实现不一致。
      if (info && found) Object.assign(info, forwardFields);
      // 正文本就是 200 字符预览；显式告知截断，避免模型把预览当成全文。
      if (info) info.textTruncated = String(info.text ?? '').length >= 200;
      sendJson({ ok: true, key, messageId, info });
    } catch (error) {
      sendJson({ ok: false, error: `获取消息详情失败：${error?.message ?? error}` }, 500);
    }
    return true;
  }
  // ── 合并转发消息查询端点（MCP qq_get_forward_msg 走这里） ────────────
  if (req.method === 'GET' && url.pathname === '/api/socialV2/forward-message') {
    const key = String(url.searchParams.get('key') ?? '').trim();
    const id = String(url.searchParams.get('id') ?? '').trim();
    const agentToken = String(req.headers['x-agent-token'] ?? '').trim();
    const keyMatch = /^(group|private):(\d+)$/.exec(key);
    if (!keyMatch) { sendJson({ ok: false, error: 'key 格式应为 group:群号 或 private:QQ号' }, 400); return true; }
    if (!id) { sendJson({ ok: false, error: 'id 不能为空' }, 400); return true; }
    if (ctx.currentMode !== 'reserved2') {
      sendJson({ ok: false, error: '合并转发查看仅 reserved2 模式可用' }, 403);
      return true;
    }
    if (!agentToken) {
      sendJson({ ok: false, error: 'reserved2 模式读取合并转发必须携带 agent token' }, 403);
      return true;
    }
    if (!agentTokenOk(key, agentToken)) {
      sendJson({ ok: false, error: 'agent token 无效' }, 403);
      return true;
    }
    const kind = keyMatch[1];
    const num = Number(keyMatch[2]);
    if (!Number.isFinite(num) || num <= 0 || !modeAllowed(key, kind, num, cfg, ctx.currentMode)) {
      sendJson({ ok: false, error: '当前模式不允许读取该会话' }, 403);
      return true;
    }
    if (!v2ToolEnabled('getForwardMsg')) {
      sendJson({ ok: false, error: '工具未启用：qq_get_forward_msg' }, 403);
      return true;
    }
    // 安全边界：只允许读取本会话确实收到过的 forward id，防止 AI 任意探测/跨会话读取
    const st = getSocialV2State(key);
    const seenInRecent = (st?.recentMessages || []).some((m) => Array.isArray(m?.forwardIds) && m.forwardIds.includes(id));
    const seenInUnread = (st?.unread || []).some((m) => Array.isArray(m?.forwardIds) && m.forwardIds.includes(id));
    const seenInMemory = seenForwardIds.get(key)?.has(id) === true;
    if (!seenInRecent && !seenInUnread && !seenInMemory) {
      sendJson({ ok: false, error: '该转发消息 id 不在当前会话可见范围内，拒绝读取' }, 404);
      return true;
    }
    try {
      const data = await bot.raw('get_forward_msg', { id });
      const formatted = formatForwardResponse(data);
      const remember = (fid) => {
        if (!fid) return;
        let set = seenForwardIds.get(key);
        if (!set) {
          set = new Set();
          seenForwardIds.set(key, set);
        }
        set.add(fid);
        if (set.size > 1000) {
          for (const old of set) {
            set.delete(old);
            if (set.size <= 1000) break;
          }
        }
      };
      // 把本层出现的嵌套 forward id 与媒体指纹登记为“本会话已见过”，防止 forward-media 越权抓取任意外部或跨会话媒体。
      const rememberMedia = (items) => {
        if (!Array.isArray(items) || !items.length) return;
        let set = seenForwardMedia.get(key);
        if (!set) {
          set = new Set();
          seenForwardMedia.set(key, set);
        }
        for (const it of items) {
          if (!it || typeof it !== 'object') continue;
          const fp = `${String(it.url ?? '')}|${String(it.file ?? '')}|${String(it.faceId ?? '')}`;
          if (fp === '||') continue;
          set.add(fp);
        }
        if (set.size > 1000) {
          for (const old of set) {
            set.delete(old);
            if (set.size <= 1000) break;
          }
        }
      };
      for (const m of formatted.messages || []) {
        for (const fid of m.nestedForwardIds || []) remember(fid);
        rememberMedia(m.media);
      }
      // 这条转发里的文件也登记一份：她显式调 qq_get_forward_msg 时同样要能用
      // stellar_file_read(forwardId=..., name=...) 读到里面的 Word/PDF（2026-11-20）。
      {
        const flat = [];
        for (const m of formatted.messages || []) {
          for (const f of Array.isArray(m.files) ? m.files : []) {
            flat.push({ ...f, sender: m.sender || '' });
          }
        }
        rememberForwardFiles(key, id, flat);
      }
      // 抓取嵌套转发的前几条作为预览，让 AI 不需要二次调用也能先看到内容。
      const nestedPreviews = [];
      const nestedIds = [];
      const seenNested = new Set();
      for (const m of formatted.messages || []) {
        for (const fid of m.nestedForwardIds || []) {
          if (!seenNested.has(fid) && nestedIds.length < 5) {
            seenNested.add(fid);
            nestedIds.push(fid);
          }
        }
      }
      for (const fid of nestedIds) {
        try {
          const ndata = await bot.raw('get_forward_msg', { id: fid });
          const nfmt = formatForwardResponse(ndata, { maxMessages: 3, maxCharsPerMessage: 120 });
          for (const nm of nfmt.messages || []) {
            for (const nfid of nm.nestedForwardIds || []) remember(nfid);
            rememberMedia(nm.media);
          }
          // 嵌套那层里的文件也登记（forwardId 用嵌套 id）
          {
            const nflat = [];
            for (const nm of nfmt.messages || []) {
              for (const f of Array.isArray(nm.files) ? nm.files : []) nflat.push({ ...f, sender: nm.sender || '' });
            }
            rememberForwardFiles(key, fid, nflat);
          }
          nestedPreviews.push({ id: fid, ...nfmt });
        } catch (error) {
          log(`嵌套转发预览失败 ${key} ${fid}:`, error?.message ?? error);
          nestedPreviews.push({ id: fid, error: error?.message ?? '嵌套转发读取失败' });
        }
      }
      sendJson({ ok: true, key, id, ...formatted, nestedPreviews });
    } catch (error) {
      log(`合并转发查询失败 ${key} ${id}: ${error?.message ?? error}`);
      sendJson({ ok: false, error: `合并转发查询失败：${error?.message ?? error}` }, 500);
    }
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/socialV2/forward-media') {
    const body = await readBody();
    const key = String(body.key ?? '').trim();
    const media = Array.isArray(body.media) ? body.media : [];
    if (!key) { sendJson({ ok: false, error: 'key 不能为空' }, 400); return true; }
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if (req.headers['x-agent-token'] && (!v2ToolEnabled('getForwardMsg') || !v2ToolEnabled('getImages'))) { sendJson({ ok: false, error: '工具未启用：qq_get_forward_msg / qq_get_images' }, 403); return true; }
    if (ctx.currentMode !== 'reserved2') { sendJson({ ok: false, error: '转发媒体读取仅 reserved2 模式可用' }, 403); return true; }
    if (!media.length) { sendJson({ ok: true, key, media: [], images: [] }); return true; }
    if (req.headers['x-agent-token'] || req.headers['x-agent-call'] !== undefined) {
      const seenSet = seenForwardMedia.get(key);
      const allObserved = Boolean(seenSet) && media.every((it) => {
        if (!it || typeof it !== 'object') return false;
        const fp = `${String(it.url ?? '')}|${String(it.file ?? '')}|${String(it.faceId ?? '')}`;
        return fp !== '||' && seenSet.has(fp);
      });
      if (!allObserved) {
        sendJson({ ok: false, error: '请求的转发媒体不在当前会话已展开的转发消息范围内，已拒绝' }, 403);
        return true;
      }
    }
    try {
      const images = await fetchMediaData(media);
      sendJson({ ok: true, key, media, images });
    } catch (error) {
      log(`转发媒体读取失败 ${key}:`, error?.message ?? error);
      sendJson({ ok: false, error: `转发媒体读取失败：${error?.message ?? error}` }, 500);
    }
    return true;
  }
  if (req.method === 'GET' && url.pathname === '/api/socialV2/active-members') {
    const key = String(url.searchParams.get('key') ?? '').trim();
    const limit = Math.min(20, Math.max(1, Number(url.searchParams.get('limit')) || 10));
    if (!key) { sendJson({ ok: false, error: 'key 不能为空' }, 400); return true; }
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2ToolEnabled('getActiveMembers')) { sendJson({ ok: false, error: '工具未启用：qq_get_active_members' }, 403); return true; }
    const st = getSocialV2State(key);
    const map = new Map();
    for (const m of st.recentMessages) {
      if (!m || m.isSelf) continue;
      const uid = m.userId ? String(m.userId) : '';
      const key2 = uid || String(m.sender || '未知');
      const cur = map.get(key2) || { sender: m.sender || key2, userId: uid || undefined, count: 0, lastTime: 0, isOwner: !!m.isOwner };
      if (!cur.userId && uid) cur.userId = uid;
      cur.count += 1;
      if (m.time > cur.lastTime) cur.lastTime = m.time;
      if (m.isOwner) cur.isOwner = true;
      map.set(key2, cur);
    }
    const members = [...map.values()].sort((a, b) => b.count - a.count || b.lastTime - a.lastTime).slice(0, limit);
    sendJson({ ok: true, key, members });
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/socialV2/memory-append') {
    const body = await readBody();
    const key = String(body.key ?? '').trim();
    const category = String(body.category ?? '').trim();
    const content = String(body.content ?? '').trim();
    const extra = body.extra && typeof body.extra === 'object' ? body.extra : {};
    if (!key || !category || !content) { sendJson({ ok: false, error: 'key/category/content 不能为空' }, 400); return true; }
    if (!['activeTopic', 'pendingThought', 'memberImpression'].includes(category)) { sendJson({ ok: false, error: 'category 必须是 activeTopic / pendingThought / memberImpression' }, 400); return true; }
    if (category === 'memberImpression' && !String(extra.target || '').trim()) { sendJson({ ok: false, error: 'memberImpression 需要 extra.target 指定群友名字' }, 400); return true; }
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2ToolEnabled('memory')) { sendJson({ ok: false, error: '工具未启用：qq_memory_append' }, 403); return true; }
    const st = getSocialV2State(key);
    appendMemoryV2(st, category, content, extra);
    sendJson({ ok: true, key, category, content, memory: formatMemoryV2(st) });
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/socialV2/memory-update') {
    const body = await readBody();
    const key = String(body.key ?? '').trim();
    const category = String(body.category ?? '').trim();
    const oldContent = String(body.oldContent ?? '').trim();
    const target = redactKnownTokensOnly(String(body.target ?? '').trim());
    const newContent = body.newContent !== undefined && body.newContent !== null ? redactKnownTokensOnly(String(body.newContent).trim()) : undefined;
    const newExtra = body.newExtra && typeof body.newExtra === 'object' && !Array.isArray(body.newExtra) ? body.newExtra : {};
    const redactExtra = (v) => redactKnownTokensOnly(String(v ?? '')).trim();
    const cleanNewExtra = {
      ...newExtra,
      pendingQuestion: newExtra.pendingQuestion !== undefined ? redactExtra(newExtra.pendingQuestion) : undefined,
      participants: Array.isArray(newExtra.participants) ? newExtra.participants.map((p) => redactExtra(p)) : undefined,
      motivation: newExtra.motivation !== undefined ? redactExtra(newExtra.motivation) : undefined,
      target: newExtra.target !== undefined ? redactExtra(newExtra.target) : undefined
    };
    if (!key || !category) { sendJson({ ok: false, error: 'key/category 不能为空' }, 400); return true; }
    if (!['activeTopic', 'pendingThought', 'memberImpression'].includes(category)) { sendJson({ ok: false, error: 'category 必须是 activeTopic / pendingThought / memberImpression' }, 400); return true; }
    if (category === 'memberImpression' && !target) { sendJson({ ok: false, error: 'memberImpression 需要 target 指定原群友名字' }, 400); return true; }
    if (category !== 'memberImpression' && !oldContent) { sendJson({ ok: false, error: '该类别需要 oldContent 指定要编辑的记忆内容' }, 400); return true; }
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2ToolEnabled('memory')) { sendJson({ ok: false, error: '工具未启用：qq_memory_*' }, 403); return true; }
    const st = getSocialV2State(key);
    if (category === 'activeTopic' && Array.isArray(st.activeTopics)) {
      const idx = st.activeTopics.findIndex((t) => String(t?.text ?? '') === oldContent);
      if (idx < 0) { sendJson({ ok: false, error: '找不到要编辑的 activeTopic' }, 404); return true; }
      if (newContent !== undefined) st.activeTopics[idx].text = newContent.slice(0, 200);
      if (cleanNewExtra.pendingQuestion !== undefined) st.activeTopics[idx].pendingQuestion = String(cleanNewExtra.pendingQuestion).slice(0, 200);
      if (Array.isArray(cleanNewExtra.participants)) st.activeTopics[idx].participants = cleanNewExtra.participants.map(String).slice(0, 10);
    } else if (category === 'pendingThought' && Array.isArray(st.pendingThoughts)) {
      const idx = st.pendingThoughts.findIndex((t) => String(t?.text ?? '') === oldContent);
      if (idx < 0) { sendJson({ ok: false, error: '找不到要编辑的 pendingThought' }, 404); return true; }
      if (newContent !== undefined) st.pendingThoughts[idx].text = newContent.slice(0, 200);
      if (cleanNewExtra.motivation !== undefined) st.pendingThoughts[idx].motivation = String(cleanNewExtra.motivation).slice(0, 50);
      if (cleanNewExtra.expiresAtMs !== undefined) st.pendingThoughts[idx].expiresAt = Date.now() + Math.max(0, Number(cleanNewExtra.expiresAtMs) || 0);
    } else if (category === 'memberImpression' && st.memberImpressions && typeof st.memberImpressions === 'object') {
      const oldTarget = target;
      if (['__proto__', 'constructor', 'prototype'].includes(oldTarget)) { sendJson({ ok: false, error: '非法的群友名字' }, 400); return true; }
      // 必须命中**已有**条目（own property）：否则任意 target 都能凭空建一条，
      // 而 'toString'/'valueOf' 这类名字会从 Object.prototype 上取到继承来的函数，
      // 往函数对象上写 traits —— JSON.stringify 又会把它整个丢掉（静默数据丢失）。
      if (!Object.prototype.hasOwnProperty.call(st.memberImpressions, oldTarget)) {
        sendJson({ ok: false, error: '找不到要编辑的群友印象（新印象请用 qq_memory_append 添加）' }, 404);
        return true;
      }
      const im = st.memberImpressions[oldTarget];
      const newTarget = String(cleanNewExtra.target || oldTarget).trim().slice(0, 64);
      if (!newTarget || ['__proto__', 'constructor', 'prototype'].includes(newTarget)) { sendJson({ ok: false, error: '非法的群友名字' }, 400); return true; }
      if (newContent !== undefined) {
        im.traits = newContent.split(/[,，、]/).map((s) => s.trim()).filter(Boolean).slice(0, 20);
      }
      if (cleanNewExtra.interactionCount !== undefined) im.interactionCount = Math.max(0, Number(cleanNewExtra.interactionCount) || 0);
      if (newTarget !== oldTarget) delete st.memberImpressions[oldTarget];
      st.memberImpressions[newTarget] = im;
      // 与控制台/AI 的 append 路径保持一致：条目数上限 50，超了按 lastSeenAt 淘汰最旧，
      // 否则 memory-update 能无限塞名字（每次 1MB 请求 → 状态文件与每轮 prompt 一起膨胀）。
      const impressionEntries = Object.entries(st.memberImpressions);
      if (impressionEntries.length > 50) {
        impressionEntries.sort((a, b) => (Number(a[1]?.lastSeenAt) || 0) - (Number(b[1]?.lastSeenAt) || 0));
        for (let i = 0; i < impressionEntries.length - 50; i += 1) delete st.memberImpressions[impressionEntries[i][0]];
      }
    }
    saveSocialV2State();
    sendJson({ ok: true, key, category, memory: formatMemoryV2(st) });
    return true;
  }
  if (req.method === 'GET' && url.pathname === '/api/socialV2/memory') {
    const key = String(url.searchParams.get('key') ?? '').trim();
    const category = String(url.searchParams.get('category') ?? '').trim();
    if (!key) { sendJson({ ok: false, error: 'key 不能为空' }, 400); return true; }
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2ToolEnabled('memory')) { sendJson({ ok: false, error: '工具未启用：qq_memory_query' }, 403); return true; }
    const st = getSocialV2State(key);
    const raw = {
      activeTopics: Array.isArray(st.activeTopics) ? st.activeTopics.slice(-20) : [],
      pendingThoughts: Array.isArray(st.pendingThoughts) ? st.pendingThoughts.filter((t) => !t.expiresAt || Date.now() < t.expiresAt).slice(-20) : [],
      memberImpressions: st.memberImpressions && typeof st.memberImpressions === 'object' ? st.memberImpressions : {}
    };
    if (category === 'activeTopic') {
      raw.pendingThoughts = [];
      raw.memberImpressions = {};
    } else if (category === 'pendingThought') {
      raw.activeTopics = [];
      raw.memberImpressions = {};
    } else if (category === 'memberImpression') {
      raw.activeTopics = [];
      raw.pendingThoughts = [];
    }
    sendJson({ ok: true, key, category, formatted: formatMemoryV2({ ...st, ...raw }), raw });
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/socialV2/memory-remove') {
    const body = await readBody();
    const key = String(body.key ?? '').trim();
    const category = String(body.category ?? '').trim();
    const content = String(body.content ?? '').trim();
    const target = String(body.target ?? '').trim();
    if (!key || !category) { sendJson({ ok: false, error: 'key/category 不能为空' }, 400); return true; }
    if (!['activeTopic', 'pendingThought', 'memberImpression'].includes(category)) { sendJson({ ok: false, error: 'category 必须是 activeTopic / pendingThought / memberImpression' }, 400); return true; }
    if (category === 'memberImpression' && !target) { sendJson({ ok: false, error: 'memberImpression 需要 target 指定群友名字' }, 400); return true; }
    if (category === 'memberImpression' && ['__proto__', 'constructor', 'prototype'].includes(target)) { sendJson({ ok: false, error: '非法的群友名字' }, 400); return true; }
    if (category !== 'memberImpression' && !content) { sendJson({ ok: false, error: '该类别需要 content 指定要删除的记忆内容' }, 400); return true; }
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2ToolEnabled('memory')) { sendJson({ ok: false, error: '工具未启用：qq_memory_remove' }, 403); return true; }
    const st = getSocialV2State(key);
    if (category === 'activeTopic' && Array.isArray(st.activeTopics)) {
      st.activeTopics = st.activeTopics.filter((t) => String(t?.text ?? '') !== content);
    } else if (category === 'pendingThought' && Array.isArray(st.pendingThoughts)) {
      st.pendingThoughts = st.pendingThoughts.filter((t) => String(t?.text ?? '') !== content);
    } else if (category === 'memberImpression' && st.memberImpressions && typeof st.memberImpressions === 'object') {
      delete st.memberImpressions[target];
    }
    saveSocialV2State();
    sendJson({ ok: true, key, category, memory: formatMemoryV2(st) });
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/socialV2/memory-clear') {
    const body = await readBody();
    const key = String(body.key ?? '').trim();
    const category = String(body.category ?? '').trim();
    if (!key) { sendJson({ ok: false, error: 'key 不能为空' }, 400); return true; }
    if (category && !['activeTopic', 'pendingThought', 'memberImpression'].includes(category)) { sendJson({ ok: false, error: 'category 必须是 activeTopic / pendingThought / memberImpression' }, 400); return true; }
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2ToolEnabled('memory')) { sendJson({ ok: false, error: '工具未启用：qq_memory_clear' }, 403); return true; }
    const st = getSocialV2State(key);
    if (!category || category === 'activeTopic') st.activeTopics = [];
    if (!category || category === 'pendingThought') st.pendingThoughts = [];
    if (!category || category === 'memberImpression') st.memberImpressions = {};
    saveSocialV2State();
    sendJson({ ok: true, key, category: category || 'all', memory: formatMemoryV2(st) });
    return true;
  }
  // ── 二代黑话学习（reserved2）：AI 查询/提交黑话候选 ─────────────────
  if (req.method === 'GET' && url.pathname === '/api/socialV2/slang/query') {
    const key = String(url.searchParams.get('key') ?? '').trim();
    const q = String(url.searchParams.get('q') ?? '').trim().toLowerCase();
    if (!key) { sendJson({ ok: false, error: 'key 不能为空' }, 400); return true; }
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2ToolEnabled('slangQuery')) { sendJson({ ok: false, error: '工具未启用：qq_slang_query' }, 403); return true; }
    const list = confirmedSlangListV2().filter((e) => {
      if (!q) return true;
      return e.content.toLowerCase().includes(q)
        || e.meaning.toLowerCase().includes(q)
        || e.usage.toLowerCase().includes(q)
        || e.example.toLowerCase().includes(q);
    });
    sendJson({
      ok: true,
      key,
      total: list.length,
      entries: list,
      block: buildSlangContext(ctx.slangEntries, cfg.slang?.injectMax ?? 8)
    });
    return true;
  }
  if (req.method === 'POST' && url.pathname === '/api/socialV2/slang/submit') {
    const body = await readBody();
    const key = String(body.key ?? '').trim();
    const token = String(body.token ?? '').trim();
    const content = redactKnownTokensOnly(String(body.content ?? '')).trim();
    const context = redactKnownTokensOnly(String(body.context ?? '')).trim();
    if (!key) { sendJson({ ok: false, error: 'key 不能为空' }, 400); return true; }
    if (req.headers['x-agent-token'] && !agentTokenOk(key, req.headers['x-agent-token'])) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2SessionAllowed(key)) { sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403); return true; }
    if (req.headers['x-agent-token'] && !v2ToolEnabled('slangSubmit')) { sendJson({ ok: false, error: '工具未启用：qq_slang_submit' }, 403); return true; }
    if (cfg.slang?.enabled === false) { sendJson({ ok: false, error: '黑话学习已关闭（slang.enabled=false）' }, 403); return true; }
    if (!content) { sendJson({ ok: false, error: 'content 不能为空' }, 400); return true; }
    if (content.length > 50) { sendJson({ ok: false, error: '黑话词条过长（最多 50 字）' }, 400); return true; }
    if (!allowSlangSubmit(key)) { sendJson({ ok: false, error: '黑话提交过于频繁，请稍后再试' }, 429); return true; }
    const existing = ctx.slangEntries.find((e) => e.content === content);
    if (existing) {
      if (existing.status === SLANG_STATUS.CONFIRMED) {
        sendJson({ ok: true, duplicate: true, status: 'confirmed', entry: publicSlangEntry(existing) });
        return true;
      }
      if (existing.status === SLANG_STATUS.REJECTED) {
        sendJson({ ok: false, error: '该词已被管理员拒绝，如需重新收录请联系管理员' }, 403);
        return true;
      }
      // candidate：累计出现次数并追加语境证据
      existing.count = (Number(existing.count) || 0) + 1;
      if (context) {
        existing.evidence = mergeEvidence(existing.evidence, [{ key, sender: 'AI提交', text: context.slice(0, 200), time: Date.now() }]);
      }
      existing.updatedAt = new Date().toISOString();
      saveSlangStore();
      if (cfg.slang?.autoResearch !== false) {
        const thresholds = Array.isArray(cfg.slang?.inferenceThresholds) ? cfg.slang.inferenceThresholds.map(Number).filter(Boolean) : [2, 4, 8];
        if (thresholds.includes(existing.count) && existing.count > (Number(existing.lastInferenceCount) || 0)) {
          queueSlangTask(() => runSlangResearch([existing]));
        }
      }
      log(`[reserved2] AI 再次提交黑话候选「${content}」(${key})，累计 ${existing.count} 次`);
      sendJson({ ok: true, duplicate: true, status: 'candidate', entry: publicSlangEntry(existing) });
      return true;
    }
    const entry = createSlangEntry({
      content,
      source: 'ai',
      status: SLANG_STATUS.CANDIDATE,
      evidence: context ? [{ key, sender: 'AI提交', text: context.slice(0, 200), time: Date.now() }] : []
    });
    ctx.slangEntries.push(entry);
    saveSlangStore();
    if (cfg.slang?.autoResearch !== false) {
      queueSlangTask(() => runSlangResearch([entry]));
    }
    log(`[reserved2] AI 提交黑话候选「${content}」(${key})`);
    appendActivity(`${key} [reserved2] AI 提交黑话候选：${content}${context ? '（附语境）' : ''}`);
    sendJson({ ok: true, entry: publicSlangEntry(entry) });
    return true;
  }
  return false;
}
