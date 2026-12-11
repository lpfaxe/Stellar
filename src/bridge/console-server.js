// 控制台 HTTP 服务（P3 第二刀）。
// 从 src/bridge.js 的 startConsoleServer() 原样搬出；行为不变。
// 依赖注入：稳定依赖解构一次；可变依赖通过 __ctx 的 getter/setter 读写。
export function createConsoleServer(__ctx) {
  const {
    ACTIVE_WAIT_LEASE_MS, ACTIVITY_LOG, CONVERSATION_TOKENS, DSH_CONTROL_TIMEOUT_MS, FEEDBACK_FILE, GROUP_LINK_HINT, GROUP_POLICY_FILE, KNOWN_AGENT_TOKENS, LIMIT_MUTE_FILE,
    MAX_MEDIA_BYTES, MAX_MEDIA_PIXELS, OPERATOR_TOKEN_TTL_MS, PRESET_BACKUP_DIR, PRESET_NAMES, REASONING_EFFORT_DEFAULT, REASONING_EFFORT_OPTIONS, ROLE_CONTENT_MAX_BYTES,
    ROLE_NAME_MAX, ROOT, SEND_TIMEOUT_MS, SEND_TIMES_MAX, SENSITIVE_RE, SLANG_STATUS, STATE_DIR, TOOL_LOG_FILE, VALID_MODES, WAIT_STREAK_LIMIT, WAIT_STREAK_RESET_MS,
    acknowledgeMessagesV2, activeWaits, adminIdentity, agentState, allowSlangSubmit, allowed, api, appendActivity, appendFeedbackEntry, appendMemoryV2, appendOutbound,
    applyGroupLinkGuard, applyRoleInjectLimit, applyStickerNoteV2, assertGroupMember, assessClosureV2, atomicWriteJson, atomicWriteText, auditOwner, backupPresetFile, biliMemory, bot,
    bridgeBudgetLimits, bridgeDailyUsage, buildContextSnapshot, buildSlangContext, buildStickerContext, buildStickerFile, buildStickerStrategyHint, buildWakeSnapshotV2,
    cancelAllSocialTimers, cancelPendingEntry, cancelReplyCheckV2, cancelSocialTimers, canonicalV2Key, captureSendGuard, catalogChoices, cfg, cleanupSocialForModeChange,
    clearAllPendingWakeLeases, clearAllSocialV2Timers, clearSocialV2Timers, closeConversationV2, closureConfigV2, closureStatus, collectSnapshotFilesV2, collectStickerV2, collectors,
    computeGapsV2, computeWakeSafetyV2, confirmedSlangListV2, createSlangEntry, crypto, currentOperatorToken, currentRoleHint, currentRoleHintV2, deliverPrompt, douyinLinksIn,
    drainAllPromptQueues, drainPromptQueue, effectiveChatModel, ensureGroupMeta, ensurePurposeDay, ensureSession, ensureWakeableV2, enterActive, escapeCqText, evaluateBudget,
    extractPresetPrefix, feedbackTimes, fetchMediaData, fetchModelCatalog, findCatalogModel, findCjkSpaceWarning, findMessageMedia, findSplitBoundaryWarning, fireMorningGreeting,
    fishGuardSendBlock, flushSummaries, followsDefaultModel, forgetAgentToken, formatForwardResponse, formatMemoryV2, formatParticipationV2, formatStickerList, forwardDigestForResult,
    forwardIdsInMessages, fs, gateEvents, getImageDimensions, getSocialV2State, getStickerImageData, groupLinkPolicyOn, groupProfile, handleIncoming, handleSocialV2Routes,
    hardenStateDirAcl, historyCatchUpConfig, http, initialPromptMaxChars, initialPrompts, installedPresetYaml, invalidateDefaultModel, invalidateSlangLearnerSession, isDirectedAtAi,
    isSessionAllowedInCurrentMode, isSleepingConfigV2, issueOperatorToken, knownPresetName, leaveActive, listPresetBackups, loadOrCreateConsoleToken, loadOutboundImage, localDayStart,
    log, logThrottled, looksLikeUnfinished, manualDirCommand, markReadCalledKeys, mediaFallbackText, memoryCardNotifyAt, memoryCardPromptBlock, memoryDbEngine, memoryMode,
    memoryModeHint, mergeEvidence, messageMediaStore, mimeFromBuffer, mimeFromUrl, modeAllowed, modelAppliedKeys, modelAppliedSessions, modelCatalogErrorLogged, normalizeAllowlist,
    normalizeGroupPolicy, normalizeHistoryConfig, normalizeIdList, normalizeLocalFilter, normalizeModeInput, normalizeOwnerQQ, normalizeReasoningEffort, normalizeSpeakerIdsV2,
    noteModelMessagesV2, onebotSendSegments, operatorTokenEq, outbox, ownerAudit, path, pending, pendingSendToolCalls, pendingWakeKeys, personaInjectionMode, pickWakeTriggersV2,
    preSleepWaitBlockedV2, presetPromptBlockers, presetPromptWarnings, presetSourceYaml, presetStatus, priceTable, probeVoiceDurationMs, promptFileSlug, publicSlangEntry,
    purposeOwnerId, queueSlangTask, queued, queuedHintAt, readActivityTail, readBiliTimeoutMutes, readConfigObject, readFeedbackEntries, readGroupPolicy, readJsonSafe, readLimitMutes,
    readPresetPromptText, readRoleContent, readRoleState, readThroughSeqV2, readToolLog, reconcileSessionPolicies, recordModelRequested, recordSentMessagesV2, redactKnownTokensOnly,
    refreshAllDefaultWakeConfigsV2, releaseLock, rememberForwardFiles, renderPresetPromptYaml, replyTimingV2, reportLimitEvent, requestedReadThroughSeqV2, resolveDefaultModel,
    resolvePriceTable, resolveReplyInfo, resolveReplyTargetV2, retireSession, reverse, roleCharStats, roleFilePath, roleSectionReport, roleSummaries, roleWarnings, runHistoryCatchUp,
    runPurpose, runSlangExtraction, runSlangResearch, safeFetchBuffer, sanitizeRoleName, saveSlangStore, saveSocialV2State, saveState, scheduleProactiveCheckV2, scheduleReplyCheckV2,
    seenForwardIds, seenForwardMedia, selectWaitBatch, selfIdentityTextV2, sendMessagesV2, sendRateLimitInfo, sendStickerV2, sendToolSucceededSessions, sendWakePromptV2,
    sessionModels, sessionPromises, setInitialPrompt, setModelCatalogInFlight, setModelSelectionEpoch, setRoleInjectMaxChars, setStickerRemarkV2, setupSleepTimerV2,
    shouldBlockSilentReply, slangExtractionCooldowns, slangResearchingIds, slangSubmitTimes, slangWindows, sleep, snowlumaHealth, snowlumaHealthSnapshot, social, socialV2,
    stickerEnabled, stickerMatchDueV2, stickerMatchFor, stopRetiredSessionWork, suggestQuietMsV2, summarizePurposeState, syncStickerLibrary, synthesizeVoiceMp3, text,
    tokenGuardSendBlock, tokenLedger, tokenlessTurnDecision, toolCallNames, truncateText, turnLeaseNoted, typingSummaryV2, unquoteJsonString, unreadNoticeV2, unwrap, v2ToolEnabled,
    v2TurnStartAt, validateRoleContent, validateRoleName, voiceBudgetBlock, voiceSettings, voiceTargetAllowed, waitStreaks, wakeConfigMissCount, wakeConfigUpdatedKeys,
    wakeGuardSnapshot, withTimeout, writePromptFile, writeRoleContent, writeRoleState, writesGlobalDefault
  } = __ctx;
  return function startConsoleServer() {
    const port = cfg.consolePort ?? 3100;
    // 控制台鉴权：优先用 config.consoleToken，未配置则自动生成并持久化，不再默认无鉴权。
    // 使用 let 以便控制台内手动修改令牌后热更新。
    const configuredToken = String(cfg.consoleToken ?? '').trim();
    const tokenValid = configuredToken.length >= 16 && configuredToken.length <= 128 && /^[A-Za-z0-9_-]+$/.test(configuredToken);
    let consoleToken = tokenValid ? configuredToken : loadOrCreateConsoleToken();
    // 令牌必须非空才继续。下面鉴权处原来的写法是「令牌为空 ⇒ return true（放行）」，
    // 注释写着"启动时已自动生成并持久化"—— 等于承认那一行不可达，可它是一条**失败开放**的分支：
    // 一旦真的空了（写盘异常被吞、以后新增"关闭鉴权"之类的配置），控制台上那些
    // 改配置 / 发消息 / 读聊天记录的接口会变成完全免鉴权，而 Host 白名单只挡跨机访问、
    // 挡不住本机进程。这里改成失败关闭：宁可启动时报错，也不要静默开着一个无鉴权的管理 API。
    if (!consoleToken) throw new Error('控制台令牌为空：拒绝以无鉴权方式启动控制台 API');
    if (!tokenValid && configuredToken) log(`控制台 config.consoleToken 长度/字符不合法，已忽略并回退到自动生成令牌`);
    if (!configuredToken) log(`控制台未配置 consoleToken，已自动生成：${String(consoleToken).slice(0, 6)}…（完整值保存在 state/console-token）`);
    // 二代会话级隔离：MCP 工具调用时若带 x-agent-token，则必须匹配该会话的 agentToken。
    // 控制台/管理端请求不带此头，仍走 consoleToken 管理通道。
    //
    // 定长比较：会话令牌同样是凭据，`===` 会在首个不同字符处短路，本机进程理论上
    // 可用响应时延逐字节试探。与控制台令牌（见下方 timingSafeEqual）保持一致。
    const tokenEq = (a, b) => {
      if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
      const x = Buffer.from(a, 'utf8');
      const y = Buffer.from(b, 'utf8');
      return x.length === y.length && crypto.timingSafeEqual(x, y);
    };
    /**
     * 这个令牌能不能动 `key` 这个会话。
     *
     * 正常路径：令牌必须等于该会话当前代的 agentToken。
     *
     * 例外（2026-11-11 P0 方案 2）：**内部调度令牌**（operator token）在 owner 作用域内等价于
     * 主人私聊。为什么必须给这个例外：待办到点、B站监看、私信/评论区 tick 由插件 scheduler.js
     * prompt 一个**没有任何 QQ 会话令牌**的 DSH 会话去调 qq_send_message / stellar_todo done；
     * 身份闸改成只认令牌后，若这里不认 operator 令牌，这些 tick 会全部 403，提醒发不出去、
     * 待办永远收不了尾（重试 6 次后放弃）。放行范围刻意卡死在 owner 作用域：
     * 群会话（group:*）与别人的私聊（private:<非主人>）一律不放行，避免它变成万能令牌。
     */
    const agentTokenOk = (key, token) => {
      const canonical = canonicalV2Key(key);
      const st = socialV2.conversations.get(canonical ?? key);
      if (st && st.agentToken && tokenEq(token, st.agentToken)) return true;
      if (!operatorTokenEq(token)) return false;
      const k = String(canonical ?? key ?? '');
      const ownerQQ = String(cfg.ownerQQ ?? '').trim();
      return Boolean(ownerQQ) && (k === 'private:' + ownerQQ || k.startsWith('owner:'));
    };
    /**
     * 这个 token 是不是「主人自己那一侧」的会话令牌（主人私聊 / owner: 后台会话）。
     *
     * 为什么需要它：主动去联系通讯录里的其他人时，她手里只有当前这轮对话的令牌。
     * 以前 send-message 只认「token 必须属于目标会话」，于是主动私聊必然 403（agent token 无效），
     * 她在 QQ 里只能说「那边窗口没分给我，得等他先来敲我」。
     * 放行范围仍然很小：只有主人侧令牌 + 目标是白名单会话 + 白名单模式可达，才允许跨会话发一次。
     */
    const ownerScopedKeyOf = (token) => {
      if (typeof token !== 'string' || !token) return '';
      const ownerQQ = String(cfg.ownerQQ ?? '').trim();
      for (const [k, st] of socialV2.conversations) {
        if (!st?.agentToken || !tokenEq(token, st.agentToken)) continue;
        if (ownerQQ && k === 'private:' + ownerQQ) return k;
        if (String(k).startsWith('owner:')) return k;
      }
      return '';
    };
    /**
     * 令牌是否匹配**任意**一个活跃二代会话。
     *
     * 用途是集中式纵深防御（见下方 x-agent-call 关卡）：各端点自己那套
     * `if (x-agent-token && !agentTokenOk(key, token))` 把关的是「这个令牌能不能动这个
     * 会话」；这里把关的是「这到底是不是一次智能体调用」。两层都需要，因为前者在
     * 端点漏写时会整个失效。
     */
    const isLiveAgentToken = (token) => {
      if (typeof token !== 'string' || !token) return false;
      // 内部调度令牌也是「一次真实的智能体调用」：插件 scheduler.js 拿它 prompt 出来的会话
      // 要调 qq_send_message 等工具。不认它，中央关卡会先把这些调用挡成 403，
      // 而端点级的 agentTokenOk 根本没机会判定（见 agentTokenOk 上方的说明）。
      if (operatorTokenEq(token)) return true;
      for (const st of socialV2.conversations.values()) {
        if (st?.agentToken && tokenEq(token, st.agentToken)) return true;
      }
      return false;
    };
    /**
     * 兜底判定：这次请求没带会话令牌，但能不能算成「这个 key 自己那一轮」发的？
     *
     * 背景（2026-11-22 主人批准）：模型偶尔漏传 token，MCP 的 zod 会直接拒（请求根本没到
     * 桥接），到了这一层的无令牌调用又一律 403 —— 两条路都表现为「她说的话丢了」，
     * 且她自己也收不到失败（工具报错只进上下文）。实测 2026-11-21~22 有 16 次这种丢失。
     *
     * 三个条件缺一不可，作用是把「无令牌」从**提权**变成**受限降级**：
     *   1. 请求声明了 x-agent-call（管理端/网页不走这条，避免把它们也降级）；
     *   2. 外层关卡已经验过控制台令牌（只可能是本机 MCP 进程）；
     *   3. 这个 key 此刻正有唤醒回合在跑（pendingWakeKeys）—— 否则连「她正在说话」都不成立。
     * 它只能落到这一个 key：调用方自己给的 key 命中不了，就 403，不跨会话冒充。
     */
    // 判定逻辑在 src/tokenless-guard.js（可单测），这里只把当前 pendingWakeKeys 递进去。
    // 三条同时成立才放行：没有令牌 + 声明了 x-agent-call + 这个 key 此刻正在唤醒回合里。
    const tokenlessTurnForKey = (req, key) =>
      tokenlessTurnDecision({ headers: req.headers, key, pendingKeys: pendingWakeKeys }).allowed;
    // 二代会话工具必须仍命中当前模式的白名单/准入；避免白名单移除后旧 agentToken 继续读状态。
    const v2SessionAllowed = isSessionAllowedInCurrentMode;

    const server = http.createServer(async (req, res) => {
      let url;
      try { url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`); }
      catch {
        res.writeHead(400, { 'content-type': 'application/json; charset=utf-8', 'Connection': 'close' });
        res.end(JSON.stringify({ ok: false, error: '无效的请求地址' }));
        return;
      }
      const SECURITY_HEADERS = {
        'X-Frame-Options': 'DENY',
        'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'",
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer'
      };
      const sendJson = (obj, status = 200) => {
        res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...SECURITY_HEADERS });
        res.end(JSON.stringify(obj, null, 2));
      };
      const readBody = () => new Promise((resolve, reject) => {
        const MAX_BODY_BYTES = 1_000_000;
        const chunks = [];
        let total = 0;
        let settled = false;
        let bodyTimer = null;
        const fail = (status, message) => {
          if (settled) return;
          settled = true;
          if (bodyTimer) clearTimeout(bodyTimer);
          const err = new Error(message);
          err.statusCode = status;
          reject(err);
        };
        const done = (val) => {
          if (settled) return;
          settled = true;
          if (bodyTimer) clearTimeout(bodyTimer);
          resolve(val);
        };
        // 提前按 Content-Length 拒绝超限请求体
        const declared = Number(req.headers['content-length']);
        if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
          fail(413, '请求体过大（超过 1MB）');
          return;
        }
        bodyTimer = setTimeout(() => fail(400, '请求体读取超时'), 30000);
        req.on('data', (c) => {
          if (settled) return;
          const buf = Buffer.isBuffer(c) ? c : Buffer.from(c);
          total += buf.length;
          if (total > MAX_BODY_BYTES) {
            req.pause();
            fail(413, '请求体过大（超过 1MB）');
            return;
          }
          chunks.push(buf);
        });
        req.on('end', () => {
          if (settled) return;
          const data = Buffer.concat(chunks).toString('utf8');
          if (!data.trim()) { done({}); return; }
          let parsed;
          try { parsed = JSON.parse(data); } catch { fail(400, '请求体必须是合法 JSON'); return; }
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            fail(400, '请求体必须是 JSON 对象');
            return;
          }
          done(parsed);
        });
        // 请求体超限/连接异常时也要结束等待，避免 handler 悬挂
        req.on('error', () => fail(400, '请求体读取失败'));
        req.on('aborted', () => fail(400, '请求体读取中断'));
      });
      // 浏览器会自动请求 /favicon.ico，且**不带控制台令牌**。若让它落到下面的鉴权分支，
      // 每次打开控制台都会在 DevTools 里留一条 401 噪音（离线预览 fixture 早已用 204 处理，
      // 真实服务端此前与自己的 fixture 行为不一致）。这里在任何鉴权之前直接 204 收掉。
      if (req.method === 'GET' && (url.pathname === '/favicon.ico' || url.pathname === '/apple-touch-icon.png')) {
        res.writeHead(204, SECURITY_HEADERS);
        res.end();
        return;
      }
      // Host 头校验（DNS rebinding 硬化）：控制台只监听 127.0.0.1，因此合法请求的 Host
      // 只可能是 127.0.0.1 / localhost / [::1] 加本端口。攻击者用一个 TTL=0 的域名解析到
      // 127.0.0.1 时，浏览器会把 evil.com:3100 当作同源，Origin 校验随之失效；卡住 Host
      // 这一层后，这类请求在进入任何业务分支之前就被拒掉。
      // 反代/端口转发场景会被一并拒绝——这是有意的（要远程访问请用 SSH 隧道并自行承担）。
      const hostHeader = String(req.headers.host ?? '');
      // 用**实际绑定端口**而不是配置值：测试夹具用 consolePort: 0 让系统分配端口，
      // 配置里那个 0 不是请求里的 Host 端口。请求必然发生在 listen 之后，所以这里拿得到。
      const boundPort = server.address()?.port ?? port;
      const allowedHosts = [`127.0.0.1:${boundPort}`, `localhost:${boundPort}`, `[::1]:${boundPort}`];
      if (!allowedHosts.includes(hostHeader.toLowerCase())) {
        sendJson({ ok: false, error: `Host 头不被允许（${hostHeader || '缺失'}）：控制台只接受本机回环访问` }, 403);
        return;
      }
      // 控制台鉴权：所有请求需带 x-console-token 或 ?token=
      // 定长比较：`!==` 会在第一个不同的字符处短路，理论上可被本机进程用响应时延逐字节试探。
      // 令牌是 192 bit 随机值且只监听回环，所以这是纵深防御而非在野漏洞。
      const suppliedToken = String(url.searchParams.get('token') ?? req.headers['x-console-token'] ?? '');
      const tokenMatches = (() => {
        if (!consoleToken) return false; // 上面已拒绝空令牌；真出现也只许失败关闭，绝不 return true
        const a = Buffer.from(suppliedToken, 'utf8');
        const b = Buffer.from(consoleToken, 'utf8');
        if (a.length !== b.length) return false;
        return crypto.timingSafeEqual(a, b);
      })();
      if (consoleToken && !tokenMatches) {
        if (req.method === 'GET' && url.pathname === '/') {
          res.writeHead(401, { 'content-type': 'text/html; charset=utf-8', ...SECURITY_HEADERS });
          res.end('<!doctype html><meta charset="utf-8"><title>需要令牌</title><script>const t=prompt(\'请输入控制台访问令牌\');if(t)location.href=\'/?token=\'+encodeURIComponent(t);</script>');
        } else {
          sendJson({ ok: false, error: '未授权：请提供控制台访问令牌' }, 401);
        }
        return;
      }
      // 智能体调用隔离（集中关卡）。
      //
      // 背景：控制台令牌是「管理端全权」，会话令牌是「只能动自己这个会话」。MCP 工具进程
      // 两者都持有，所以「这次请求到底是智能体发的还是管理端发的」必须由请求自己声明。
      // 各端点用 `if (x-agent-token && !agentTokenOk(...))` 做会话绑定校验，但那个写法在
      // **头缺失时整条跳过** —— 而头缺失恰恰是模型没传 token 时的自然结果
      // （旧版 mcp-snowluma-safe.js 用 `...(token ? {...} : {})` 直接省略了这个头）。
      // 于是「漏传令牌」不是被拒绝，而是**升级成控制台全权**：典型的 confused deputy。
      //
      // 现在 MCP 端一律带上 x-agent-call: 1；带了令牌就必须命中某个活跃会话，
      // 端点自己漏写校验也不会退回管理端。
      //
      // 但「没带令牌」的智能体调用不能一律拒绝：closed-agent（管理员私聊）模式下模型
      // 本来就**没有**会话令牌（令牌只在 reserved2 的唤醒提示里下发），而 qq_send_group_message
      // / qq_list_groups 等工具必须在这个模式里可用（工具描述写的也是"closed-agent 模式不需要"）。
      // 这些端点各自按模式判定（/api/send/* 只在 closed-agent 放行；/api/images/* 在 reserved2
      // 强制要令牌；/api/status 对智能体调用只回最小对象），所以这里把「无令牌智能体调用」
      // 限制到这条非 v2 会话面；整个 /api/socialV2/ 前缀一概不放——那里的 token 校验全是
      // `if (x-agent-token && …)`，放进来就等于退化成管理端全权（confused deputy）。
      if (req.headers['x-agent-call'] !== undefined) {
        const agentToken = req.headers['x-agent-token'];
        const hasToken = typeof agentToken === 'string' && agentToken !== '';
        if (hasToken && !isLiveAgentToken(agentToken)) {
          sendJson({ ok: false, error: '未授权：智能体调用携带的会话令牌无效' }, 403);
          return;
        }
        if (!hasToken) {
          const tokenlessAgentAllowed = url.pathname === '/api/status'
            || url.pathname.startsWith('/api/send/')
            || url.pathname.startsWith('/api/images/')
            // 2026-11-22 主人批准「桥接兜底」：模型漏传会话令牌时不再整条丢掉，改成
            // 「按 key 认这个 key 此刻正在跑的那一轮」（见 tokenlessTurnForKey）。
            // 2026-12-07 扩展至只读/等待三接口与唤醒核验：无令牌且不在唤醒回合内仍返回 403。
            || url.pathname === '/api/socialV2/send-message'
            || url.pathname === '/api/socialV2/send-burst'
            || url.pathname === '/api/socialV2/close'
            || url.pathname === '/api/socialV2/prompt'
            || url.pathname === '/api/socialV2/snapshot'
            || url.pathname === '/api/socialV2/wait'
            || url.pathname === '/api/socialV2/waking-check';
          if (!tokenlessAgentAllowed) {
            sendJson({ ok: false, error: '未授权：该接口的智能体调用必须携带有效的会话令牌' }, 403);
            return;
          }
        }
      }
      // CSRF 防护：所有写操作必须是 application/json，且（若带 Origin）必须来自本机页面。
      // 默认未配 consoleToken 时，这可阻止任意网页用表单/跨站请求触发
      // /api/restart、/api/workspace/reset、/api/role 等破坏性接口。
      if (req.method !== 'GET') {
        const ctype = String(req.headers['content-type'] ?? '');
        if (!ctype.toLowerCase().includes('application/json')) {
          sendJson({ ok: false, error: '请求必须是 application/json' }, 415);
          return;
        }
        const origin = req.headers['origin'];
        if (origin) {
          let originHost = '';
          try { originHost = new URL(String(origin)).host; } catch { /* 留证：网络请求兜底失败 */ console.error('[bridge] 网络请求兜底失败（已忽略，不影响主流程）'); }
          if (![`127.0.0.1:${boundPort}`, `localhost:${boundPort}`, `[::1]:${boundPort}`].includes(originHost)) {
            sendJson({ ok: false, error: '跨站请求被拒绝' }, 403);
            return;
          }
        }
      }
      try {
        // 空 agent token 一律拒绝，防止 MCP 传入空字符串时被当作“管理端/无 token”绕过校验
        if (req.headers['x-agent-token'] === '') {
          sendJson({ ok: false, error: 'agent token 不能为空' }, 403);
          return;
        }
        const isAgentCall = Boolean(req.headers['x-agent-token'] || req.headers['x-agent-call'] !== undefined);
        // 暂停二代 AI 时，所有 agent 调用（含无令牌兜底）的 v2 工具一律拒绝
        if (socialV2.paused && isAgentCall && (url.pathname.startsWith('/api/socialV2/') || url.pathname.startsWith('/api/send/') || url.pathname.startsWith('/api/images/'))) {
          sendJson({ ok: false, error: 'AI 已暂停，当前不允许执行 v2 工具' }, 403);
          return;
        }
        // 二代模式总开关：关闭后 agent 调用（含无令牌兜底）的 v2 工具全部拒绝（控制台仍可管理）
        if (cfg.socialV2?.enabled === false && isAgentCall && (url.pathname.startsWith('/api/socialV2/') || url.pathname.startsWith('/api/send/') || url.pathname.startsWith('/api/images/'))) {
          sendJson({ ok: false, error: '二代模式已关闭，当前不允许执行 v2 工具' }, 403);
          return;
        }
        // 模式隔离：agent 调用的 v2 接口只允许在 reserved2 模式下使用
        if (isAgentCall && url.pathname.startsWith('/api/socialV2/') && __ctx.currentMode !== 'reserved2') {
          sendJson({ ok: false, error: '该接口仅 reserved2 模式可用' }, 403);
          return;
        }
        // 管理端专用 v2 接口：带 agent token 或 agent-call 的请求一律拒绝，防止 MCP 工具越权访问控制台功能
        // /api/socialV2/initial-prompt 也在这里：它是操作者写给 AI 的"环境背景"，
        // 让 AI 自己读/改等于把控制台的管理输入（以及未来可能写入的其它群信息）交给会话主体。
        // 本地判断统计：跨会话汇总（哪个群被拦了多少），属于管理信息，agent token 一律拒绝。
        // 不加这条的话它落在 /api/socialV2/ 前缀里，QQ 侧的模型能读到别的群的拦截统计。
        const adminOnlyV2Paths = ['/api/socialV2/config', '/api/socialV2/activity', '/api/socialV2/reset', '/api/socialV2/states', '/api/socialV2/wake', '/api/socialV2/inject-owner', '/api/socialV2/initial-prompt', '/api/socialV2/history-catchup', '/api/socialV2/group-policy', '/api/socialV2/limit-mute', '/api/socialV2/local-filter'];
        if (isAgentCall && (adminOnlyV2Paths.includes(url.pathname) || (url.pathname === '/api/socialV2/feedback' && req.method === 'GET') || (url.pathname === '/api/socialV2/tool-log' && req.method === 'GET'))) {
          sendJson({ ok: false, error: '该接口仅控制台可用' }, 403);
          return;
        }
        // 表情库管理接口只允许控制台（带 agent token 的 v2 工具一律拒绝，防止越权改库）
        if (req.headers['x-agent-token'] && (url.pathname === '/api/stickers' || url.pathname.startsWith('/api/stickers/'))) {
          sendJson({ ok: false, error: '该接口仅控制台可用' }, 403);
          return;
        }
        // agent token 默认拒绝：MCP 的 v2 工具同时携带 x-console-token 与 x-agent-token，
        // 因此仅靠控制台令牌挡不住 AI。这里改成白名单：只有 AI 真正需要的面放行，
        // 其余（人格/提示词/思考强度/白名单/重启…）一律 403——避免以后新增管理端点时忘记拉黑。
        if (req.headers['x-agent-token']) {
          // 审计读取只给控制台：agent token 明确拒绝（即使以后白名单改宽也不放行）。
          if (url.pathname === '/api/owner-audit') {
            sendJson({ ok: false, error: '该接口仅控制台可用' }, 403);
            return;
          }
          const agentAllowed = url.pathname === '/api/status'
            || url.pathname.startsWith('/api/socialV2/')
            || url.pathname.startsWith('/api/send/')
            || url.pathname.startsWith('/api/images/')
            || url.pathname === '/api/authorize/read'
            // 放行到端点内判断：返回 NOTIFY_CONSOLE_ONLY / TIMEOUT_NOTICE_CONSOLE_ONLY（带 code+hint），
            // 不能用外层通用 403 把结构化错误吞掉（2026-11-01 验收报告 A）。
            || url.pathname === '/api/notify/owner'
            || url.pathname === '/api/notice/timeout';
          if (!agentAllowed) {
            sendJson({ ok: false, code: 'CONSOLE_ONLY', error: '该接口仅控制台可用', hint: '请用设置页/控制台（x-console-token）；AI 请走对应的 v2 工具面' }, 403);
            return;
          }
        }
        // 只读降级：黑话库/表情库在启动时加载失败时，写接口必须**明确失败**。
        // 旧行为是 save 函数里只打一行日志就 return，而接口照样回 {ok:true}：
        // 控制台显示"✅ 已保存"，实际只改在内存里，重启后全部消失。
        if (req.method !== 'GET') {
          const readonlyStore = (!__ctx.slangStoreWritable && (url.pathname === '/api/slang'
            || url.pathname === '/api/slang/clear'
            || url.pathname === '/api/slang/extract'
            || url.pathname === '/api/slang/research'
            || url.pathname.startsWith('/api/slang/batch-')
            || url.pathname === '/api/socialV2/slang/submit')) ? '黑话库'
            : (!__ctx.stickerStoreWritable && (url.pathname === '/api/stickers/sync'
              || url.pathname === '/api/stickers/note'
              || url.pathname === '/api/stickers/remark'
              || url.pathname === '/api/socialV2/sticker-note'
              || url.pathname === '/api/socialV2/sticker-remark'
              || url.pathname === '/api/socialV2/collect-sticker')) ? '表情库'
              : '';
          if (readonlyStore) {
            sendJson({ ok: false, error: `${readonlyStore}处于只读降级状态（启动时加载失败，未覆盖原文件），本次修改不会落盘；请修复 state/ 下的对应文件后重启桥接` }, 503);
            return;
          }
        }
        // 身份解析（智能体身份闸的权威来源）：MCP 收到模型传来的会话令牌后，拿它到这里
        // 换成「这个令牌属于哪个会话、是不是主人」。身份从此**只认令牌**，不认模型自报的 key：
        // 主人在 15 分钟内说过话时，任何会话都能写 key=private:<主人QQ> 伪装成主人（2026-11-11 P0）。
        //
        // 只接受**控制台令牌**调用（不带 x-agent-call / x-agent-token）：把它开到模型面上，
        // 等于让任何会话都能枚举别人的令牌。
        if (req.method === 'POST' && url.pathname === '/api/agent/identity') {
          if (req.headers['x-agent-token'] || req.headers['x-agent-call'] !== undefined) {
            sendJson({ ok: false, error: '该接口仅控制台可用' }, 403);
            return;
          }
          let body = {};
          try {
            body = await readBody();
          } catch (error) {
            sendJson({ ok: false, error: error?.message ?? String(error) }, error?.statusCode || 400);
            return;
          }
          const presented = String(body?.token ?? '').trim();
          if (!presented) {
            sendJson({ ok: false, error: 'token 不能为空' }, 400);
            return;
          }
          const ownerQQ = String(cfg.ownerQQ ?? '').trim();
          // 先认内部调度令牌（插件 scheduler.js 申请的那种）：它绑定 key='owner:internal'，
          // 等价于主人自己那一侧，但不是任何一条 QQ 会话 —— 所以 kind 单独给 'internal'。
          if (operatorTokenEq(presented)) {
            sendJson({ ok: true, key: 'owner:internal', kind: 'internal', isOwner: true, ownerQQ });
            return;
          }
          let matchedKey = '';
          for (const [k, st] of socialV2.conversations) {
            if (!st?.agentToken || !tokenEq(presented, st.agentToken)) continue;
            matchedKey = k;
            break;
          }
          if (!matchedKey) {
            // 令牌轮换 / 会话重置后旧令牌立刻失效，这里如实拒绝，让 MCP 回到「不是主人」。
            sendJson({ ok: false, error: '会话令牌无效或已轮换' }, 403);
            return;
          }
          const isOwnerKey = Boolean(ownerQQ) && (matchedKey === 'private:' + ownerQQ || String(matchedKey).startsWith('owner:'));
          sendJson({
            ok: true,
            key: matchedKey,
            kind: String(matchedKey).startsWith('group:') ? 'group' : (String(matchedKey).startsWith('owner:') ? 'owner' : 'private'),
            isOwner: isOwnerKey,
            ownerQQ
          });
          return;
        }
        // 内部调度令牌（operator token）的申请入口。
        //
        // 谁会用：插件 scheduler.js —— B站监看、待办到点、私信/评论区 tick 都由它 prompt 一个
        // DSH 会话去调 qq_* / stellar_* 工具，而那个会话**没有**任何 QQ 会话令牌（令牌只在
        // reserved2 唤醒提示里下发）。身份闸改成只认令牌后，没有这条路就是「待办到点提醒完
        // 收不了尾」的硬回归。
        //
        // 为什么不是「让插件读主人的会话令牌」：那是会话主体凭据，且在会话重置/退役时会轮换，
        // 插件缓存必然失效；operator 令牌是独立代际，轮换只影响它自己。
        //
        // 边界：只允许**控制台令牌**调用（与 /api/agent/identity 同一口径）。模型侧拿不到，
        // 因为它调不到只有 consoleToken 才能过的闸 —— 而且它经由提示词看到的那个值同样进了
        // KNOWN_AGENT_TOKENS 的脱敏集合。
        if (req.method === 'POST' && url.pathname === '/api/agent/operator-token') {
          if (req.headers['x-agent-token'] || req.headers['x-agent-call'] !== undefined) {
            sendJson({ ok: false, error: '该接口仅控制台可用' }, 403);
            return;
          }
          // 还剩不到 2 分钟就换一代：留足余量给「取令牌 → 写提示词 → 模型调用工具」这段
          // 链路，避免插件拿到一个马上过期的值。剩余时间充足时复用，避免并发 tick 互相
          // 把对方的令牌顶掉（B站监看与待办 tick 会同时跑）。
          const live = currentOperatorToken();
          const remaining = live ? __ctx.operatorToken.expiresAt - Date.now() : 0;
          const issued = (live && remaining > 2 * 60 * 1000) ? { token: live, expiresAt: __ctx.operatorToken.expiresAt, key: 'owner:internal' } : issueOperatorToken();
          // 不进 log()：令牌是密钥，日志会被贴到 issue/交接里。
          sendJson({ ok: true, token: issued.token, expiresAt: issued.expiresAt, ttlMs: OPERATOR_TOKEN_TTL_MS, key: issued.key });
          return;
        }
        if (req.method === 'GET' && url.pathname === '/') {
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...SECURITY_HEADERS });
          try {
            res.end(fs.readFileSync(path.join(ROOT, 'public', 'console.html'), 'utf8'));
          } catch {
            res.end('控制台页面缺失：qq-bridge/public/console.html');
          }
          return;
        }
        if (req.method === 'GET' && url.pathname === '/api/owner-audit') {
          const limit = Math.max(1, Math.min(200, Number(url.searchParams.get('limit')) || 50));
          sendJson({ ok: true, entries: ownerAudit.readTail(limit), health: ownerAudit.health, path: ownerAudit.path });
          return;
        }
        if (req.method === 'GET' && url.pathname === '/api/status') {
          const rs = readRoleState();
          // 带 agent token 的调用来自 QQ 群里的 AI：只能拿到它自己该知道的运行状态。
          // activity 是**全局**收发摘要（含其它群的发言片段与告警），ownerQQ/白名单属于管理信息，
          // 都不能给到会话级主体，否则 A 群的 AI 能读到 B 群的内容。
          // 判定「是不是智能体调用」必须同时看 x-agent-call：无令牌的智能体调用
          // （旧只读工具的模式探测）不带 x-agent-token，但它同样**绝不能**拿到管理端字段
          // —— ownerQQ / 白名单 / activity（含其它群的发言片段）是跨群管理信息。
          // 只认 token 会让这类请求落到下面的完整对象上，等于把 A 群的 AI 变成管理端。
          if (req.headers['x-agent-token'] || req.headers['x-agent-call'] !== undefined) {
            sendJson({
              mode: __ctx.currentMode,
              role: rs.role ?? null,
              roleMode: rs.mode ?? 'active',
              dshReady: __ctx.dshReady,
              socialV2Paused: socialV2.paused,
            });
            return;
          }
          sendJson({
            mode: __ctx.currentMode,
            root: ROOT,
            dshBaseUrl: cfg.dsh.baseUrl,
            closedAgentPreset: __ctx.closedAgentPreset,
            role: rs.role ?? null,
            roleMode: rs.mode ?? 'active',
            dshReady: __ctx.dshReady,
            ownerQQ: cfg.ownerQQ ?? null,
            ownerAudit: ownerAudit.health,
            allowGroups: cfg.allow?.groups ?? [],
            allowPrivate: cfg.allow?.private ?? [],
            socialV2Paused: socialV2.paused,
            purpose: {
              enabled: cfg.purpose?.enabled !== false,
              ...summarizePurposeState(__ctx.purposeState, { config: cfg.purpose }),
            },
            // 对话收尾：给设置页卡片看「最近一次收在哪 / 下次怎么接 / 当前判断」。
            // 只放管理端状态（含会话 key），不进 agent 的受限视图。
            closure: (() => {
              const config = closureConfigV2();
              let latest = null;
              for (const [key, st] of socialV2.conversations) {
                if (!st?.closure?.at) continue;
                if (!latest || Number(st.closure.at) > Number(latest.record.at)) {
                  latest = { key, record: st.closure };
                }
              }
              const assessment = latest ? assessClosureV2(latest.key, getSocialV2State(latest.key)) : null;
              return {
                enabled: config.enabled,
                config,
                active: latest ? {
                  key: latest.key,
                  ...closureStatus(latest.record, Date.now()),
                  verdict: assessment?.verdict ?? null,
                  score: assessment?.score ?? null,
                  reasons: assessment?.reasons ?? [],
                } : null,
                recentlyClosed: [...socialV2.conversations.entries()]
                  .filter(([, st]) => st?.closure?.at)
                  .sort((a, b) => Number(b[1].closure.at) - Number(a[1].closure.at))
                  .slice(0, 3)
                  .map(([key, st]) => ({ key, ...closureStatus(st.closure, Date.now()) })),
              };
            })(),
            // 上游健康只给操作者看：它包含网关诊断信息（good/hint），
            // 属于管理侧观测，不该进 QQ 会话里那个受限的智能体视图。
            snowluma: snowlumaHealthSnapshot(),
            // 今日唤醒额度：设置页靠它显示「今天还能叫醒它几次」，体检靠它给出可执行提示。
            wakeGuard: wakeGuardSnapshot(),
            // 状态机（LISTEN/ACTIVE/COOLDOWN/SLEEP）与幂等表大小，只读。
            agent: agentState.status(),
            // 「正在输入」观测（2026-11-25）：控制台「她」页一张只读卡，7 天滚动。
            typing: typingSummaryV2(),
            activity: readActivityTail(100)
          });
          return;
        }
        // ── B站记忆 / 动态 / 分享（管理端只读状态 + 手动触发，供排查）─────────
        if (req.method === 'GET' && url.pathname === '/api/bili/status') {
          sendJson({
            enabled: cfg.biliBridge?.enabled !== false,
            memory: biliMemory.status(),
            dynamics: __ctx.biliDynamics?.status() ?? { enabled: false },
            share: __ctx.biliShare?.status() ?? { enabled: false },
            groups: {
              allow: cfg.allow?.groups ?? [],
              dynamics: cfg.biliBridge?.dynamics?.groups ?? [],
              share: cfg.biliBridge?.share?.groups ?? [],
            },
          });
          return;
        }
        if (req.method === 'GET' && url.pathname === '/api/bili/prompt-preview') {
          // 只读排查：看看群友提到「B站那个号」时，实际会注入什么。
          const text = String(url.searchParams.get('text') ?? '').slice(0, 500);
          const roleHint = currentRoleHint();
          sendJson({
            ok: true,
            text,
            briefChars: (biliMemory.briefBlock() ?? '').length,
            recall: biliMemory.recallBlock(text),
            roleHint,
          });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/bili/memory/refresh') {
          const stats = await biliMemory.refresh({ force: true });
          sendJson({ ok: stats?.ok !== false, stats });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/bili/share-now') {
          if (!__ctx.biliShare) { sendJson({ ok: false, error: '分享调度未启用（检查 biliBridge.share / 白名单群）' }, 400); return; }
          const result = await __ctx.biliShare.fireNow();
          sendJson({ ok: result?.ok !== false, result });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/bili/dynamics/poll') {
          if (!__ctx.biliDynamics) { sendJson({ ok: false, error: '动态同步未启用（检查 biliBridge.dynamics / 白名单群）' }, 400); return; }
          const result = await __ctx.biliDynamics.pollOnce();
          sendJson({ ok: result?.ok !== false, result });
          return;
        }
        if (req.method === 'GET' && url.pathname === '/api/presets') {
          let presets = [];
          try {
            const { presets: list } = unwrap(await api.agentPresets.list({}), 'agentPreset.list');
            presets = list.map((p) => ({ id: p.id, trust: p.trust ?? 'system' }));
          } catch { /* 可忽略：兜底失败不影响主流程 */ }
          sendJson({ presets });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/mode') {
          const body = await readBody();
          // 规范名与历史名都接受，落盘的始终是内部拼写（见 MODE_INPUT_ALIASES）。
          const requestedMode = normalizeModeInput(body.mode);
          if (!requestedMode) {
            sendJson({ ok: false, error: `mode 必须是 ${VALID_MODES.join(' / ')}（simulation 为 reserved2 的规范名）` }, 400);
            return;
          }
          const existing = readJsonSafe(path.join(STATE_DIR, 'mode.json'), {});
          const next = {
            mode: requestedMode,
            // 未显式传 preset 时保留原值；原值也没有就留空（= 用 DSH 默认 preset）。
            ...(body.closedAgentPreset !== undefined
              ? { closedAgentPreset: String(body.closedAgentPreset ?? '') }
              : { closedAgentPreset: String(existing.closedAgentPreset ?? '') })
          };
          atomicWriteJson(path.join(STATE_DIR, 'mode.json'), next);
          // 用字符串判断而非真值判断：空串是「显式清空 preset」，也要生效。
          closedAgentPreset = next.closedAgentPreset;
          // 写穿到 DSH 设置。refreshMode() 每 5 秒跑一次且以 DSH 的值为准（插件的 base 保证
          // 该命名空间永远有值），所以只写本地 state/mode.json 会在下一次轮询时被静默回滚。
          // 写穿的是**内部拼写**（`simulation` 会写成 `reserved2`）：DSH 里那份值会被 refreshMode
          // 读回来当 `currentMode` 用，存规范名会让下游那些 `=== 'reserved2'` 判断失效。
          let dshSynced = false;
          try {
            // unwrap() 在 result.ok 为 false 时直接抛错，所以能执行到下一行即代表写穿已成功
            // （不要在这里再判断 updated?.ok —— 解包后的值恒为真，那样的分支是死代码）。
            unwrap(await api.settings.update({ ns: 'qq-mode', patch: { mode: requestedMode } }), 'settings.update');
            dshSynced = true;
          } catch (error) {
            log(`控制台：模式写穿 DSH 设置失败（${error?.message ?? error}）；本次仅写本地，下次 DSH 轮询会覆盖回滚`);
          }
          // 下面这两个判断比较的是「模式真的变了吗」。必须用归一后的值：拿 `body.mode` 比，
          // 把 `simulation` 与 `reserved2` 当成两种模式，会在模式其实没变时清掉二代定时器与排队投递。
          if (__ctx.currentMode === 'reserved' && requestedMode !== 'reserved') {
            cleanupSocialForModeChange();
            log('控制台：模式离开一代仿真模式，清理社交状态');
          }
          if (__ctx.currentMode === 'reserved2' && requestedMode !== 'reserved2') {
            clearAllSocialV2Timers();
            drainAllPromptQueues('模式切换，已取消排队中的投递');
            log('控制台：模式离开二代仿真模式，清理 reserved2 定时器与排队投递');
          }
          currentMode = requestedMode;
          lastMode = requestedMode;
          reconcileSessionPolicies();
          if (requestedMode === 'reserved2') {
            for (const key of socialV2.conversations.keys()) {
              setupSleepTimerV2(key);
              scheduleProactiveCheckV2(key);
            }
            log('控制台：模式进入二代仿真模式，重建有限睡眠定时器');
          }
          log(`控制台：模式已设置为 ${requestedMode}${next.closedAgentPreset ? `（closed-agent preset: ${next.closedAgentPreset}）` : ''}${dshSynced ? '' : ' [仅本地，DSH 未同步]'}`);
          sendJson({ ok: true, mode: requestedMode, closedAgentPreset: next.closedAgentPreset, dshSynced });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/role') {
          const body = await readBody();
          const rs = readRoleState();
          if (body.role && typeof body.role === 'string') {
            const name = sanitizeRoleName(body.role);
            if (!fs.existsSync(path.join(ROOT, 'roles', name + '.md'))) {
              sendJson({ ok: false, error: `角色「${name}」不存在（roles/${name}.md）` }, 400);
              return;
            }
            writeRoleState(name, rs.mode);
            log(`控制台：角色已设置为 ${name}`);
            sendJson({ ok: true, role: name });
          } else {
            writeRoleState(null, rs.mode);
            log('控制台：角色已清除');
            sendJson({ ok: true, role: null });
          }
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/role-mode') {
          const body = await readBody();
          const rs = readRoleState();
          const mode = body.mode === 'silent' ? 'silent' : 'active';
          writeRoleState(rs.role, mode);
          log(`控制台：静默模式 ${mode === 'silent' ? '开启' : '关闭'}`);
          sendJson({ ok: true, roleMode: mode });
          return;
        }
        // ── 人格管理 ──────────────────────────────────────────────────────────
        if (req.method === 'GET' && url.pathname === '/api/roles') {
          const rs = readRoleState();
          const summaries = roleSummaries();
          sendJson({
            // roles 保持「人格名字符串数组」的既有契约（scripts/test-console.mjs 等调用方依赖它）；
            // 富信息放在 summaries 里，新老调用方互不影响。
            roles: summaries.map((role) => role.name),
            summaries,
            current: rs.role ?? null,
            limits: { nameMax: ROLE_NAME_MAX, contentMaxBytes: ROLE_CONTENT_MAX_BYTES, injectMaxChars: __ctx.roleInjectMaxChars },
          });
          return;
        }
        if (req.method === 'GET' && url.pathname === '/api/roles/content') {
          let name;
          try { name = validateRoleName(url.searchParams.get('name')); } catch (error) { sendJson({ ok: false, error: error.message }, 400); return; }
          if (!fs.existsSync(roleFilePath(name))) { sendJson({ ok: false, error: `人格「${name}」不存在` }, 404); return; }
          const content = readRoleContent(name);
          sendJson({
            ok: true,
            name,
            content,
            chars: content.length,
            bytes: Buffer.byteLength(content, 'utf8'),
            warnings: roleWarnings(content),
            limits: { injectMaxChars: __ctx.roleInjectMaxChars },
            stats: roleCharStats(content),
            // 每个小节在各模式下是否会被注入，供控制台预览「这条规则到底生不生效」
            sections: { v1: roleSectionReport(content, 'v1'), v2: roleSectionReport(content, 'v2') },
          });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/roles/limit') {
          const body = await readBody();
          const next = applyRoleInjectLimit(body.maxInjectChars);
          const configFile = path.join(ROOT, 'config.json');
          const file = readConfigObject(configFile);
          file.role = { ...(file.role ?? {}), maxInjectChars: next };
          atomicWriteJson(configFile, file);
          cfg.role = { ...(cfg.role ?? {}), maxInjectChars: next };
          setRoleInjectMaxChars(next);
          log(`控制台：人格注入上限已设为 ${next} 字符（下一条消息生效）`);
          sendJson({ ok: true, maxInjectChars: next, limits: { injectMaxChars: next } });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/roles/create') {
          const body = await readBody();
          let name; let content;
          try { name = validateRoleName(body.name); content = validateRoleContent(body.content); }
          catch (error) { sendJson({ ok: false, error: error.message }, 400); return; }
          if (fs.existsSync(roleFilePath(name))) { sendJson({ ok: false, error: `人格「${name}」已存在` }, 400); return; }
          writeRoleContent(name, content);
          log(`控制台：创建人格「${name}」（${content.length} 字符）`);
          sendJson({ ok: true, role: name, warnings: roleWarnings(content) });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/roles/update') {
          const body = await readBody();
          let name; let content;
          try { name = validateRoleName(body.name); content = validateRoleContent(body.content); }
          catch (error) { sendJson({ ok: false, error: error.message }, 400); return; }
          if (!fs.existsSync(roleFilePath(name))) { sendJson({ ok: false, error: `人格「${name}」不存在` }, 404); return; }
          writeRoleContent(name, content);
          log(`控制台：更新人格「${name}」（${content.length} 字符）`);
          sendJson({ ok: true, role: name, chars: content.length, warnings: roleWarnings(content) });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/roles/rename') {
          const body = await readBody();
          let from; let to;
          try { from = validateRoleName(body.from); to = validateRoleName(body.to); }
          catch (error) { sendJson({ ok: false, error: error.message }, 400); return; }
          if (from === to) { sendJson({ ok: true, role: to, renamed: false }); return; }
          if (!fs.existsSync(roleFilePath(from))) { sendJson({ ok: false, error: `人格「${from}」不存在` }, 404); return; }
          if (fs.existsSync(roleFilePath(to))) { sendJson({ ok: false, error: `人格「${to}」已存在` }, 400); return; }
          fs.renameSync(roleFilePath(from), roleFilePath(to));
          const rs = readRoleState();
          const switched = rs.role === from;
          if (switched) writeRoleState(to, rs.mode);
          log(`控制台：人格重命名「${from}」→「${to}」${switched ? '（当前启用中，已跟随切换）' : ''}`);
          sendJson({ ok: true, role: to, renamed: true, currentFollowed: switched });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/roles/delete') {
          const body = await readBody();
          let name;
          try { name = validateRoleName(body.name); } catch (error) { sendJson({ ok: false, error: error.message }, 400); return; }
          if (!fs.existsSync(roleFilePath(name))) { sendJson({ ok: false, error: `人格「${name}」不存在` }, 404); return; }
          // 删改必隔离：人格卡是用户手写的唯一副本，直接 rm 不可逆（2026-10-22 审计 P1）。
          // 移进 state/role-trash/ 而不是删除；控制台/文件管理器都能找回。
          const trashDir = path.join(STATE_DIR, 'role-trash');
          fs.mkdirSync(trashDir, { recursive: true });
          const trash = path.join(trashDir, `${name}.${new Date().toISOString().replace(/[:.]/g, '-')}.md`);
          fs.renameSync(roleFilePath(name), trash);
          const rs = readRoleState();
          const cleared = rs.role === name;
          if (cleared) writeRoleState(null, rs.mode);
          log(`控制台：删除人格「${name}」（已移到回收站 ${trash}）${cleared ? '，已同时清除当前人格' : ''}`);
          sendJson({ ok: true, deleted: name, clearedCurrent: cleared, trash });
          return;
          return;
        }

        // ── 仿真提示词（一代 / 二代各自的预设内置提示词）──────────────────────
        if (req.method === 'GET' && url.pathname === '/api/preset/sim-prompt') {
          const preset = knownPresetName(url.searchParams.get('preset'));
          if (!preset) { sendJson({ ok: false, error: `未知预设（只支持 ${Object.values(PRESET_NAMES).join(' / ')}）` }, 400); return; }
          try {
            const { prefix } = readPresetPromptText(preset);
            sendJson({
              ok: true,
              content: prefix,
              chars: prefix.length,
              bytes: Buffer.byteLength(prefix, 'utf8'),
              warnings: presetPromptWarnings(prefix),
              status: presetStatus(preset),
              presets: Object.values(PRESET_NAMES).map((n) => presetStatus(n)),
            });
          } catch (error) {
            sendJson({ ok: false, error: error?.message ?? '读取预设失败', status: presetStatus(preset) }, 500);
          }
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/preset/sim-prompt') {
          const body = await readBody();
          const preset = knownPresetName(body.preset);
          if (!preset) { sendJson({ ok: false, error: `未知预设（只支持 ${Object.values(PRESET_NAMES).join(' / ')}）` }, 400); return; }
          let nextText;
          try {
            const { text, prefix } = readPresetPromptText(preset);
            // 内容没变就不要写：写回会把折叠块规整成字面量块（值不变但排版变化），
            // 让一次"打开又保存"把整个提示词块变成全删全加的 diff，失去可复审性。
            const normalized = String(body.content ?? '').replace(/\r\n/g, '\n').replace(/\n+$/, '');
            if (normalized === prefix) {
              sendJson({ ok: true, unchanged: true, chars: prefix.length, warnings: presetPromptWarnings(prefix), synced: fs.existsSync(installedPresetYaml(preset)), requiresRestart: false, status: presetStatus(preset) });
              return;
            }
            nextText = renderPresetPromptYaml(text, body.content, preset === PRESET_NAMES.v1 ? 'v1' : 'v2');
          } catch (error) {
            sendJson({ ok: false, error: error?.message ?? '校验失败' }, 400);
            return;
          }
          const warnings = presetPromptWarnings(body.content);
          let sourceBackup = null;
          try {
            sourceBackup = backupPresetFile(preset);
            atomicWriteText(presetSourceYaml(preset), nextText);
            // 同步到 DSH 实际读取的安装目录。
            // 注意：安装副本**不做仓库内备份**——它的内容与刚写好的源文件一致，
            // 备份它等于把含本机绝对路径的快照塞进仓库工作区，没有额外价值。
            const installed = installedPresetYaml(preset);
            if (fs.existsSync(installed)) {
              fs.copyFileSync(presetSourceYaml(preset), installed);
            }
          } catch (error) {
            // 尽力回滚源文件，避免留下半截状态
            if (sourceBackup && fs.existsSync(sourceBackup)) {
              try { fs.copyFileSync(sourceBackup, presetSourceYaml(preset)); } catch {}
            }
            sendJson({ ok: false, error: `写入失败：${error?.message ?? error}` }, 500);
            return;
          }
          log(`控制台：${preset} 仿真提示词已更新（${String(body.content ?? '').length} 字符）${warnings.length ? `，${warnings.length} 条警告` : ''}；需重启 DSH 生效`);
          sendJson({
            ok: true,
            chars: String(body.content ?? '').length,
            warnings,
            synced: fs.existsSync(installedPresetYaml(preset)),
            requiresRestart: true,
            status: presetStatus(preset),
          });
          return;
        }
        if (req.method === 'GET' && url.pathname === '/api/preset/sim-prompt/backups') {
          const preset = knownPresetName(url.searchParams.get('preset'));
          if (!preset) { sendJson({ ok: false, error: `未知预设（只支持 ${Object.values(PRESET_NAMES).join(' / ')}）` }, 400); return; }
          try {
            sendJson({ ok: true, backups: listPresetBackups(preset) });
          } catch (error) {
            sendJson({ ok: false, error: error?.message ?? '读取备份失败' }, 500);
          }
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/preset/sim-prompt/restore') {
          const body = await readBody();
          const preset = knownPresetName(body.preset);
          if (!preset) { sendJson({ ok: false, error: `未知预设（只支持 ${Object.values(PRESET_NAMES).join(' / ')}）` }, 400); return; }
          try {
            const requested = String(body.file ?? '').trim();
            const candidates = listPresetBackups(preset).map((b) => b.file);
            const target = requested || candidates[0];
            // 只允许还原本预设目录下的备份文件，拒绝任何路径穿越
            if (!target || !candidates.includes(target)) { sendJson({ ok: false, error: '没有可用的备份' }, 400); return; }
            const backupPath = path.join(PRESET_BACKUP_DIR, target);
            const restored = fs.readFileSync(backupPath, 'utf8');
            const restoredPrefix = extractPresetPrefix(restored);
            if (restoredPrefix === null) { sendJson({ ok: false, error: '备份内容不是有效的预设文件' }, 400); return; }
            // 还原路径必须与保存路径同样严格：旧备份可能来自安全基线加入之前，
            // 直接还原会把弱化版提示词（缺「你没有本地工具」等不变量）写回去。
            // 不变量清单**按预设取**：一代本来就没有「你没有本地工具」这类工具面表述。
            const blockers = presetPromptBlockers(restoredPrefix, preset === PRESET_NAMES.v1 ? 'v1' : 'v2');
            if (blockers.length) {
              sendJson({ ok: false, error: `该备份不满足当前的安全不变量，拒绝还原：${blockers.join('；')}` }, 400);
              return;
            }
            backupPresetFile(preset);
            atomicWriteText(presetSourceYaml(preset), restored);
            const installed = installedPresetYaml(preset);
            if (fs.existsSync(installed)) fs.copyFileSync(presetSourceYaml(preset), installed);
            log(`控制台：${preset} 仿真提示词已还原自备份 ${target}；需重启 DSH 生效`);
            sendJson({ ok: true, restoredFrom: target, requiresRestart: true });
          } catch (error) {
            sendJson({ ok: false, error: error?.message ?? '还原失败' }, 500);
          }
          return;
        }

        // ── 黑话库管理 ──────────────────────────────────────────────────────
        if (req.method === 'GET' && url.pathname === '/api/slang') {
          const status = url.searchParams.get('status') || '';
          const list = status ? __ctx.slangEntries.filter((e) => e.status === status) : __ctx.slangEntries;
          sendJson({ entries: list, config: cfg.slang, writable: __ctx.slangStoreWritable });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/slang') {
          const body = await readBody();
          const content = String(body.content ?? '').trim();
          if (!content) { sendJson({ ok: false, error: '黑话内容不能为空' }, 400); return; }
          if (__ctx.slangEntries.some((e) => e.content === content)) { sendJson({ ok: false, error: `黑话「${content}」已存在` }, 400); return; }
          const entry = createSlangEntry({
            content,
            meaning: String(body.meaning ?? '').trim(),
            usage: String(body.usage ?? '').trim(),
            example: String(body.example ?? '').trim(),
            risk: String(body.risk ?? '').trim(),
            sources: Array.isArray(body.sources) ? body.sources.map(String).filter(Boolean) : [],
            status: body.status === SLANG_STATUS.CANDIDATE ? SLANG_STATUS.CANDIDATE : SLANG_STATUS.CONFIRMED,
            source: 'manual',
            evidence: Array.isArray(body.evidence) ? body.evidence : []
          });
          __ctx.slangEntries.push(entry);
          saveSlangStore();
          log(`控制台：新增黑话「${content}」`);
          sendJson({ ok: true, entry });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/slang/clear') {
          const body = await readBody();
          const status = String(body.status ?? '').trim();
          if (status && ![SLANG_STATUS.CANDIDATE, SLANG_STATUS.CONFIRMED, SLANG_STATUS.REJECTED].includes(status)) {
            sendJson({ ok: false, error: `无效的 status：${status}，仅支持 candidate/confirmed/rejected 或留空全部删除` }, 400);
            return;
          }
          let removedCount = 0;
          if (status) {
            removedCount = __ctx.slangEntries.filter((e) => e.status === status).length;
            slangEntries = __ctx.slangEntries.filter((e) => e.status !== status);
          } else {
            removedCount = __ctx.slangEntries.length;
            slangEntries = [];
            // 清空所有时同步清掉待提取窗口和冷却，避免“删了又回来”
            slangWindows.clear();
            slangExtractionCooldowns.clear();
            slangSubmitTimes.clear();
            slangResearchingIds.clear();
          }
          saveSlangStore();
          log(`控制台：清空黑话 ${removedCount} 条${status ? `（${status}）` : ''}`);
          sendJson({ ok: true, removedCount });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/slang/batch-delete') {
          const body = await readBody();
          const ids = Array.isArray(body.ids) ? body.ids.map(String).filter(Boolean) : [];
          const status = String(body.status ?? '').trim();
          if (ids.length) {
            const idSet = new Set(ids);
            const before = __ctx.slangEntries.length;
            slangEntries = __ctx.slangEntries.filter((e) => !idSet.has(e.id));
            const removedCount = before - __ctx.slangEntries.length;
            if (!removedCount) { sendJson({ ok: false, error: '没有匹配到要删除的黑话' }, 404); return; }
            saveSlangStore();
            log(`控制台：批量删除黑话 ${removedCount} 条`);
            sendJson({ ok: true, removedCount });
            return;
          }
          if (status && ![SLANG_STATUS.CANDIDATE, SLANG_STATUS.CONFIRMED, SLANG_STATUS.REJECTED].includes(status)) {
            sendJson({ ok: false, error: `无效的 status：${status}` }, 400);
            return;
          }
          if (!status) { sendJson({ ok: false, error: '请提供 ids 或 status' }, 400); return; }
          const removedCount = __ctx.slangEntries.filter((e) => e.status === status).length;
          slangEntries = __ctx.slangEntries.filter((e) => e.status !== status);
          saveSlangStore();
          log(`控制台：批量删除黑话 ${removedCount} 条（${status}）`);
          sendJson({ ok: true, removedCount });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/slang/batch-confirm') {
          const body = await readBody();
          const ids = Array.isArray(body.ids) ? body.ids.map(String).filter(Boolean) : [];
          if (!ids.length) { sendJson({ ok: false, error: '请选择要确认的黑话' }, 400); return; }
          let confirmedCount = 0;
          let skippedCount = 0;
          const skipped = [];
          for (const id of ids) {
            const idx = __ctx.slangEntries.findIndex((e) => e.id === id);
            if (idx < 0) { skippedCount++; skipped.push({ id, reason: '不存在' }); continue; }
            const entry = __ctx.slangEntries[idx];
            if (entry.status !== SLANG_STATUS.CANDIDATE) { skippedCount++; skipped.push({ id, content: entry.content, reason: '不是候选' }); continue; }
            if (!entry.meaning || !String(entry.meaning).trim()) { skippedCount++; skipped.push({ id, content: entry.content, reason: '缺少含义' }); continue; }
            entry.status = SLANG_STATUS.CONFIRMED;
            entry.updatedAt = new Date().toISOString();
            confirmedCount++;
          }
          if (confirmedCount) saveSlangStore();
          log(`控制台：批量确认黑话 ${confirmedCount} 条，跳过 ${skippedCount} 条`);
          sendJson({ ok: true, confirmedCount, skippedCount, skipped: skipped.slice(0, 20) });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/slang/batch-reject') {
          const body = await readBody();
          const ids = Array.isArray(body.ids) ? body.ids.map(String).filter(Boolean) : [];
          if (!ids.length) { sendJson({ ok: false, error: '请选择要拒绝的黑话' }, 400); return; }
          let rejectedCount = 0;
          for (const id of ids) {
            const idx = __ctx.slangEntries.findIndex((e) => e.id === id);
            if (idx < 0) continue;
            const entry = __ctx.slangEntries[idx];
            if (entry.status === SLANG_STATUS.REJECTED) continue;
            entry.status = SLANG_STATUS.REJECTED;
            entry.updatedAt = new Date().toISOString();
            rejectedCount++;
          }
          if (rejectedCount) saveSlangStore();
          log(`控制台：批量拒绝黑话 ${rejectedCount} 条`);
          sendJson({ ok: true, rejectedCount });
          return;
        }
        const slangMatch = url.pathname.match(/^\/api\/slang\/([^/]+)(?:\/(confirm|reject))?$/);
        if (req.method === 'PATCH' && slangMatch && !slangMatch[2]) {
          const id = slangMatch[1];
          const idx = __ctx.slangEntries.findIndex((e) => e.id === id);
          if (idx < 0) { sendJson({ ok: false, error: '黑话不存在' }, 404); return; }
          const body = await readBody();
          const entry = { ...__ctx.slangEntries[idx] };
          if (body.content !== undefined) entry.content = String(body.content ?? '').trim();
          if (body.content !== undefined && __ctx.slangEntries.some((e) => e.id !== id && e.content === entry.content)) {
            sendJson({ ok: false, error: `黑话「${entry.content}」已存在` }, 400);
            return;
          }
          if (body.meaning !== undefined) entry.meaning = String(body.meaning ?? '').trim();
          if (body.usage !== undefined) entry.usage = String(body.usage ?? '').trim();
          if (body.example !== undefined) entry.example = String(body.example ?? '').trim();
          if (body.risk !== undefined) entry.risk = String(body.risk ?? '').trim();
          if (body.sources !== undefined) entry.sources = Array.isArray(body.sources) ? body.sources.map(String).filter(Boolean).slice(0, 10) : [];
          if (body.status !== undefined && [SLANG_STATUS.CANDIDATE, SLANG_STATUS.CONFIRMED, SLANG_STATUS.REJECTED].includes(body.status)) entry.status = body.status;
          if (!entry.content) { sendJson({ ok: false, error: '黑话内容不能为空' }, 400); return; }
          entry.updatedAt = new Date().toISOString();
          __ctx.slangEntries[idx] = entry;
          saveSlangStore();
          log(`控制台：更新黑话「${entry.content}」`);
          sendJson({ ok: true, entry });
          return;
        }
        if (req.method === 'POST' && slangMatch && slangMatch[2] === 'confirm') {
          const id = slangMatch[1];
          const idx = __ctx.slangEntries.findIndex((e) => e.id === id);
          if (idx < 0) { sendJson({ ok: false, error: '黑话不存在' }, 404); return; }
          const body = await readBody();
          const entry = __ctx.slangEntries[idx];
          if (body.meaning !== undefined) entry.meaning = String(body.meaning ?? '').trim();
          if (body.usage !== undefined) entry.usage = String(body.usage ?? '').trim();
          if (body.example !== undefined) entry.example = String(body.example ?? '').trim();
          if (body.risk !== undefined) entry.risk = String(body.risk ?? '').trim();
          if (body.sources !== undefined) entry.sources = Array.isArray(body.sources) ? body.sources.map(String).filter(Boolean).slice(0, 10) : [];
          if (!entry.meaning) {
            sendJson({ ok: false, error: '请先填写含义再确认，否则不会注入 AI 上下文' }, 400);
            return;
          }
          entry.status = SLANG_STATUS.CONFIRMED;
          entry.updatedAt = new Date().toISOString();
          saveSlangStore();
          log(`控制台：确认黑话「${entry.content}」`);
          sendJson({ ok: true, entry });
          return;
        }
        if (req.method === 'POST' && slangMatch && slangMatch[2] === 'reject') {
          const id = slangMatch[1];
          const idx = __ctx.slangEntries.findIndex((e) => e.id === id);
          if (idx < 0) { sendJson({ ok: false, error: '黑话不存在' }, 404); return; }
          const entry = __ctx.slangEntries[idx];
          entry.status = SLANG_STATUS.REJECTED;
          entry.updatedAt = new Date().toISOString();
          saveSlangStore();
          log(`控制台：拒绝黑话「${entry.content}」`);
          sendJson({ ok: true, entry });
          return;
        }
        if (req.method === 'DELETE' && slangMatch && !slangMatch[2]) {
          const id = slangMatch[1];
          const idx = __ctx.slangEntries.findIndex((e) => e.id === id);
          if (idx < 0) { sendJson({ ok: false, error: '黑话不存在' }, 404); return; }
          const [removed] = __ctx.slangEntries.splice(idx, 1);
          saveSlangStore();
          log(`控制台：删除黑话「${removed.content}」`);
          sendJson({ ok: true, removed });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/slang/extract') {
          if (cfg.slang?.enabled === false) { sendJson({ ok: false, error: '黑话学习已关闭（slang.enabled=false）' }, 400); return; }
          const body = await readBody();
          const key = String(body.key ?? '').trim();
          if (key && slangWindows.has(key)) {
            queueSlangTask(() => runSlangExtraction(key));
            sendJson({ ok: true, key });
          } else {
            const firstKey = slangWindows.keys().next().value;
            if (!firstKey) { sendJson({ ok: false, error: '当前没有可学习消息窗口' }, 400); return; }
            queueSlangTask(() => runSlangExtraction(firstKey));
            sendJson({ ok: true, key: firstKey });
          }
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/slang/research') {
          if (cfg.slang?.enabled === false) { sendJson({ ok: false, error: '黑话学习已关闭（slang.enabled=false）' }, 400); return; }
          const body = await readBody();
          const ids = Array.isArray(body.ids) ? body.ids.map(String) : [];
          const candidates = ids.length
            ? __ctx.slangEntries.filter((e) => ids.includes(e.id) && e.status === SLANG_STATUS.CANDIDATE)
            : __ctx.slangEntries.filter((e) => e.status === SLANG_STATUS.CANDIDATE);
          if (!candidates.length) { sendJson({ ok: false, error: '没有可研究的候选黑话' }, 400); return; }
          queueSlangTask(() => runSlangResearch(candidates));
          sendJson({ ok: true, count: candidates.length });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/slang/config') {
          const body = await readBody();
          const oldPreset = cfg.slang?.learnerPreset;
          const oldWorkspaceTitle = cfg.slang?.workspaceTitle;
          const configFile = path.join(ROOT, 'config.json');
          const file = readConfigObject(configFile);
          const merged = { ...(file.slang ?? {}), ...body };
          if (typeof merged.enabled === 'boolean') merged.enabled = merged.enabled;
          else if (merged.enabled !== undefined) merged.enabled = merged.enabled === true;
          if (merged.extractMinMessages !== undefined) merged.extractMinMessages = Math.max(1, Math.round(Number(merged.extractMinMessages) || 1));
          if (merged.extractCooldownMs !== undefined) merged.extractCooldownMs = Math.max(0, Math.round(Number(merged.extractCooldownMs) || 0));
          if (merged.injectMax !== undefined) merged.injectMax = Math.min(30, Math.max(1, Math.round(Number(merged.injectMax) || 1)));
          if (merged.autoResearch !== undefined) merged.autoResearch = merged.autoResearch === true;
          if (merged.learnerPreset !== undefined) merged.learnerPreset = String(merged.learnerPreset ?? '').trim();
          if (merged.workspaceTitle !== undefined) merged.workspaceTitle = String(merged.workspaceTitle ?? '').trim() || 'QQ 黑话学习';
          if (body.inferenceThresholds !== undefined) {
            const raw = Array.isArray(body.inferenceThresholds)
              ? body.inferenceThresholds
              : String(body.inferenceThresholds).split(/[,，\s]+/);
            merged.inferenceThresholds = [...new Set(raw.map((n) => Math.max(1, Math.round(Number(n) || 1))))].sort((a, b) => a - b);
            if (!merged.inferenceThresholds.length) merged.inferenceThresholds = [2, 4, 8];
          }
          file.slang = merged;
          atomicWriteJson(configFile, file);
          cfg.slang = { ...cfg.slang, ...merged };
          if (body.learnerPreset !== undefined && String(body.learnerPreset ?? '').trim() !== String(oldPreset ?? '')) {
            invalidateSlangLearnerSession();
            log('黑话学习 preset 已变更，已重置学习会话');
          } else if (body.workspaceTitle !== undefined && String(body.workspaceTitle ?? '').trim() !== String(oldWorkspaceTitle ?? '')) {
            invalidateSlangLearnerSession();
            log('黑话学习工作区名已变更，已重置学习会话');
          }
          log('控制台：黑话系统配置已更新');
          sendJson({ ok: true, config: cfg.slang });
          return;
        }
        // ── 会话查看 ──────────────────────────────────────────────────────────
        if (req.method === 'GET' && url.pathname === '/api/sessions') {
          const list = [];
          for (const [key, sessionId] of Object.entries(__ctx.state.sessions)) {
            list.push({ key, sessionId, owner: key === `private:${String(cfg.ownerQQ ?? '')}` });
          }
          sendJson({ sessions: list });
          return;
        }
        // ── 挂起审批 / 提问 ───────────────────────────────────────────────────
        if (req.method === 'GET' && url.pathname === '/api/pending') {
          const list = [];
          for (const [key, p] of pending.entries()) {
            list.push({
              key,
              kind: p.kind,
              sessionId: p.sessionId,
              ...(p.kind === 'approval' ? { toolName: p.toolName, reason: p.reason, approvalId: p.approvalId } : {}),
              ...(p.kind === 'question' ? { questions: p.questions } : {})
            });
          }
          sendJson({ pending: list });
          return;
        }
        // ── 白名单可视化编辑（写 config.json + 热更新内存） ───────────────────
        if (req.method === 'GET' && url.pathname === '/api/whitelist') {
          sendJson({ allow: cfg.allow ?? { private: [], groups: [] }, deny: cfg.deny ?? { users: [], private: [], groups: [] }, ownerQQ: cfg.ownerQQ ?? null });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/whitelist') {
          const body = await readBody();
          const toNum = (arr) => Array.isArray(arr) ? [...new Set(arr.map((x) => Number(String(x).trim())).filter((n) => Number.isFinite(n)))] : undefined;
          const configFile = path.join(ROOT, 'config.json');
          // fail-fast：配置文件损坏时直接 500，绝不回写，避免把整个配置清成只剩 allow/deny/ownerQQ
          const file = readConfigObject(configFile);
          const allow = {
            private: toNum(body.allow?.private) ?? (file.allow?.private ?? []),
            groups: toNum(body.allow?.groups) ?? (file.allow?.groups ?? [])
          };
          const deny = {
            // 人的黑名单也要能在这个接口里保存；请求里没带 users 时**保留原值**而不是清空——
            // 旧控制台（public/console.html 的白名单表单）只提交 private/groups，
            // 直接覆盖会让「在设置页拉黑的人」被一次旧页面保存悄悄抹掉。
            users: toNum(body.deny?.users) ?? (file.deny?.users ?? []),
            private: toNum(body.deny?.private) ?? (file.deny?.private ?? []),
            groups: toNum(body.deny?.groups) ?? (file.deny?.groups ?? [])
          };
          // 管理员 QQ 可在控制台输入；空值=清除管理员（fail-closed），非法值拒绝写入。
          let ownerQQ = cfg.ownerQQ ?? null;
          if (body.ownerQQ !== undefined) {
            try {
              ownerQQ = normalizeOwnerQQ(body.ownerQQ);
            } catch (error) {
              sendJson({ ok: false, error: error?.message ?? 'ownerQQ 无效' }, 400);
              return;
            }
          }
          // 主人 2026-11-09 要求：管理员 QQ 进拒绝名单必须**报错拦下**，不能只是警告。
          // 否则审批、私聊、管理命令全部失效，而且页面看起来「保存成功」。
          if (ownerQQ && deny.users.map(String).includes(String(ownerQQ))) {
            sendJson({ ok: false, error: `管理员 QQ ${ownerQQ} 不能放进「拒绝名单（deny.users）」——那样审批、私聊、管理命令都会失效。先从拒绝名单移除，再保存。` }, 400);
            return;
          }
          // 归一化：去掉机器人自己、确保主人在私聊白名单里、去重（与启动自愈同一套规则）
          const normalized = normalizeAllowlist({ allow, ownerQQ, selfUserId: __ctx.selfUserId });
          allow.private = normalized.allow.private;
          allow.groups = normalized.allow.groups;
          file.allow = allow;
          file.deny = deny;
          file.ownerQQ = ownerQQ;
          atomicWriteJson(configFile, file);
          cfg.allow = { private: allow.private, groups: allow.groups };
          cfg.deny = { users: deny.users, private: deny.private, groups: deny.groups };
          cfg.ownerQQ = ownerQQ;
          reconcileSessionPolicies();
          log(`控制台：白名单已更新（群: ${allow.groups.join(',') || '无'}，私聊: ${allow.private.join(',') || '无'}，黑名单人: ${deny.users.join(',') || '无'}，管理员: ${ownerQQ ?? '未设置'}）`);
          sendJson({ ok: true, allow, deny, ownerQQ, warnings: normalized.warnings });
          return;
        }

        // ── DSH 模型与思考强度 ───────────────────────────────────────────────
        if (req.method === 'GET' && url.pathname === '/api/dsh/model') {
          // 先算「现在到底用哪个模型」：跟随 DSH 默认时以默认模型为准，
          // config.json 的 provider/model 只是关掉跟随后（或读不到默认时）的兜底。
          const followDefault = followsDefaultModel();
          const followed = followDefault ? await resolveDefaultModel() : null;
          const chosen = effectiveChatModel({
            followDefault,
            config: cfg.dsh,
            defaultSelection: followed,
            defaultError: __ctx.defaultModelCache.error,
          });
          const provider = chosen.provider || 'deepseek-official';
          const model = chosen.model || 'deepseek-flash';
          const effectiveEffort = String(chosen.reasoningEffort || REASONING_EFFORT_DEFAULT);
          // 档位优先取 DSH 实际公布的能力（DSH 换档位词汇或换 provider 时自动跟随），失败退回内置白名单。
          let options = REASONING_EFFORT_OPTIONS.slice();
          let labels = {};
          let providerDefault = null;
          let catalogSource = 'fallback';
          let catalog = null;
          let choices = { models: [], providers: [] };
          try {
            if (!__ctx.modelCatalogInFlight) {
              setModelCatalogInFlight(withTimeout(fetchModelCatalog(), 3000, 'session/modelCatalog')
                .finally(() => { setModelCatalogInFlight(null); }));
            }
            catalog = unwrap(await __ctx.modelCatalogInFlight, 'session.modelCatalog');
            choices = catalogChoices(catalog, { priceTable: resolvePriceTable(cfg.pricing) });
            if (!findCatalogModel(choices.models, provider, model)) {
              choices.models.unshift({
                provider, model, name: model, imageInput: null, efforts: [],
                effortLabels: {}, defaultEffort: null,
                price: { tier: 'unknown', label: '价目表未登记' },
              });
              if (!choices.providers.includes(provider)) choices.providers.unshift(provider);
            }
            const group = (catalog?.groups ?? []).find((g) => g?.id === provider);
            const entry = (group?.models ?? []).find((m) => m?.id === model);
            const efforts = entry?.reasoning?.efforts ?? [];
            const advertised = efforts.map((e) => String(e?.id ?? '')).filter((id) => REASONING_EFFORT_OPTIONS.includes(id));
            if (advertised.length) {
              options = advertised;
              labels = Object.fromEntries(efforts.map((e) => [String(e.id), { name: e.name ?? '', description: e.description ?? '' }]));
              providerDefault = entry.reasoning.defaultEffort ?? null;
              catalogSource = 'dsh';
            }
          } catch (error) {
            // 同一条失败原因只记一次：控制台每次刷新都会打这条接口，否则日志会被刷爆。
            const reason = String(error?.message ?? error);
            if (!modelCatalogErrorLogged.has(reason)) {
              modelCatalogErrorLogged.add(reason);
              log(`读取 DSH 模型能力失败，思考强度暂用内置清单：${reason}`);
            }
          }
          sendJson({
            provider,
            model,
            reasoningEffort: effectiveEffort,
            options,
            labels,
            default: REASONING_EFFORT_DEFAULT,
            providerDefault,
            catalogSource,
            // 跟随 DSH 默认模型的状态：控制台据此解释“模型从哪来 / 为什么改 config 没反应”。
            followDefault,
            modelSource: chosen.source,
            effectiveReasoningEffort: effectiveEffort,
            configProvider: String(cfg.dsh?.provider || ''),
            configModel: String(cfg.dsh?.model || ''),
            configReasoningEffort: String(cfg.dsh?.reasoningEffort || ''),
            defaultModel: followed ?? null,
            defaultModelError: chosen.defaultError ?? '',
            // 目录不可用时只回当前模型，前端不要凭旧缓存瞎给选项。
            models: choices.models,
            providers: choices.providers,
            // selectModel 会同时写会话级与 DSH 全局默认；跟随成功且值相同时等于没改。
            globalSideEffect: writesGlobalDefault({
              followed,
              provider,
              model,
              reasoningEffort: effectiveEffort,
            }),
            modelStatus: __ctx.modelStatusState,
            requested: __ctx.modelStatusState.requested ?? null,
            lastApply: __ctx.modelStatusState.lastApply ?? null,
            lastUsed: __ctx.modelStatusState.lastUsed ?? null,
            lastApplyStale: Boolean(__ctx.modelStatusState.lastApply?.at
              && __ctx.modelStatusState.bootAt
              && Date.parse(__ctx.modelStatusState.lastApply.at) < Date.parse(__ctx.modelStatusState.bootAt)),
            bootAt: __ctx.modelStatusState.bootAt ?? null,
            pending: __ctx.modelStatusState.pending === true,
            lastError: __ctx.modelStatusState.lastError ?? null,
          });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/dsh/model') {
          const body = await readBody();
          const provider = String(body.provider ?? '').trim();
          const model = String(body.model ?? '').trim();
          if (!provider || !model) {
            sendJson({ ok: false, code: 'MODEL_REQUIRED', error: 'provider 和 model 不能为空', hint: '从 DSH 模型目录下拉里选择' }, 400);
            return;
          }
          let catalog;
          try {
            catalog = unwrap(await withTimeout(fetchModelCatalog(), 3000, 'session/modelCatalog'), 'session.modelCatalog');
          } catch (error) {
            sendJson({
              ok: false, code: 'MODEL_CATALOG_UNAVAILABLE',
              error: `读取 DSH 模型目录失败：${String(error?.message ?? error).slice(0, 180)}`,
              hint: '稍后重试；目录不可用时只保留当前模型，避免选到不可用的模型',
            }, 503);
            return;
          }
          const choices = catalogChoices(catalog, { priceTable: resolvePriceTable(cfg.pricing) });
          let picked = findCatalogModel(choices.models, provider, model);
          // 目录临时不列当前模型时，允许“保持当前模型”，但不能借此切到陌生模型。
          const currentProvider = String(cfg.dsh?.provider || 'deepseek-official');
          const currentModel = String(cfg.dsh?.model || 'deepseek-flash');
          if (!picked && provider === currentProvider && model === currentModel) {
            picked = { provider, model, name: model, efforts: [], effortLabels: {}, defaultEffort: null, imageInput: null, price: { tier: 'unknown', label: '价目表未登记' } };
          }
          if (!picked) {
            sendJson({
              ok: false, code: 'MODEL_NOT_FOUND',
              error: `DSH 模型目录里没有 ${provider}/${model}`,
              hint: '刷新模型列表后重选；不要手填目录外的模型',
            }, 400);
            return;
          }
          const allowedEfforts = (picked.efforts ?? []).filter((e) => REASONING_EFFORT_OPTIONS.includes(e));
          const requestedEffort = String(body.reasoningEffort ?? cfg.dsh?.reasoningEffort ?? REASONING_EFFORT_DEFAULT).trim().toLowerCase();
          let effort;
          try { effort = normalizeReasoningEffort(requestedEffort); }
          catch (error) {
            sendJson({ ok: false, code: 'MODEL_EFFORT_INVALID', error: error?.message ?? '思考强度无效', hint: '可选 low / high / max' }, 400);
            return;
          }
          if (allowedEfforts.length && !allowedEfforts.includes(effort)) {
            sendJson({
              ok: false, code: 'MODEL_EFFORT_UNSUPPORTED',
              error: `${picked.name || model} 不支持 ${effort}`,
              hint: `这个模型可选：${allowedEfforts.join(' / ')}`,
            }, 400);
            return;
          }
          const configFile = path.join(ROOT, 'config.json');
          const file = readConfigObject(configFile);
          file.dsh = { ...(file.dsh ?? {}), provider, model, reasoningEffort: effort };
          atomicWriteJson(configFile, file);
          cfg.dsh = { ...(cfg.dsh ?? {}), provider, model, reasoningEffort: effort };
          setModelSelectionEpoch(__ctx.modelSelectionEpoch + 1);
          imageInputSupport = null;
          recordModelRequested({ provider, model, reasoningEffort: effort, source: 'settings' });
          const warnings = [];
          if (picked.imageInput === false) warnings.push('这个模型未声明图片输入：QQ 图片/表情将只发文字标签，不会发 image block');
          if (picked.imageInput == null) warnings.push('模型目录没有声明图片能力：未知，按文字兜底更安全');
          if (picked.price?.tier === 'expensive') warnings.push('这个模型比默认 flash 贵不少，请留意 token 花费');
          log(`控制台：DSH 模型已设为 ${provider}/${model}，思考强度 ${effort}（对已有会话于下一条消息生效）`);
          sendJson({
            ok: true,
            saved: true,
            applied: false,
            pending: true,
            provider,
            model,
            reasoningEffort: effort,
            requested: { provider, model, reasoningEffort: effort },
            imageInput: picked.imageInput,
            price: picked.price ?? null,
            globalSideEffect: true,
            nextMessage: true,
            warnings,
          });
          return;
        }

        if (req.method === 'POST' && url.pathname === '/api/dsh/effort') {
          const body = await readBody();
          let effort;
          try { effort = normalizeReasoningEffort(body.reasoningEffort); }
          catch (error) { sendJson({ ok: false, error: error?.message ?? '思考强度无效' }, 400); return; }
          const configFile = path.join(ROOT, 'config.json');
          // fail-fast：配置损坏时直接 500，绝不回写（与白名单接口同语义）
          const file = readConfigObject(configFile);
          file.dsh = { ...(file.dsh ?? {}), reasoningEffort: effort };
          atomicWriteJson(configFile, file);
          cfg.dsh = { ...(cfg.dsh ?? {}), reasoningEffort: effort };
          // 递增代号：已在运行的会话在下一条消息会重新 selectModel（无需重启桥接或 DSH）
          setModelSelectionEpoch(__ctx.modelSelectionEpoch + 1);
          recordModelRequested({
            provider: String(cfg.dsh?.provider || ''),
            model: String(cfg.dsh?.model || ''),
            reasoningEffort: effort,
            source: 'settings-effort',
          });
          log(`控制台：DSH 思考强度已设为 ${effort}（对已有会话于下一条消息生效）`);
          sendJson({ ok: true, saved: true, applied: false, pending: true, reasoningEffort: effort });
          return;
        }
        // 开关「QQ 工作区跟随 DSH 默认模型」。默认开；关掉就退回 config.json 的 provider/model。
        if (req.method === 'POST' && url.pathname === '/api/dsh/follow-default') {
          const body = await readBody();
          const follow = body?.follow !== false;
          const configFile = path.join(ROOT, 'config.json');
          try {
            // fail-fast：配置损坏时直接报错，绝不覆盖写（与白名单/强度接口同语义）。
            const file = readConfigObject(configFile);
            file.dsh = { ...(file.dsh ?? {}), followDefaultModel: follow };
            atomicWriteJson(configFile, file);
          } catch (error) {
            sendJson({
              ok: false,
              code: 'config-write-failed',
              error: `保存失败：${error?.message ?? error}`,
              hint: `手动把 ${configFile} 里的 dsh.followDefaultModel 改成 ${follow}，或检查该文件是否只读`,
            }, 500);
            return;
          }
          cfg.dsh = { ...(cfg.dsh ?? {}), followDefaultModel: follow };
          // 立刻丢掉缓存的默认模型：改完开关，下一条消息就该按新语义走。
          invalidateDefaultModel();
          setModelSelectionEpoch(__ctx.modelSelectionEpoch + 1);
          log(`控制台：QQ 工作区${follow ? '跟随' : '不再跟随'} DSH 默认模型（下一条消息生效）`);
          sendJson({ ok: true, followDefaultModel: follow });
          return;
        }

        // ── 安全拦截通知设置 ─────────────────────────────────────────────────
        if (req.method === 'GET' && url.pathname === '/api/security') {
          sendJson({
            security: cfg.security ?? { interceptNotify: true },
            // state/ 的 ACL 收紧结果：Windows 上改 ACL 需要管理员权限，未提权时会失败。
            // 控制台据此显示警告与可复制的命令（而不是让用户以为已经安全）。
            // 命令必须取自 state-acl 的**安全**版本：把 (OI)(CI) 授权和 /T 混在一句里
            // 会把子文件 DACL 清空，用户照抄就会把自己的 state/ 弄坏。
            stateDir: {
              hardened: __ctx.stateDirHardened,
              path: STATE_DIR,
              manualCommand: process.platform === 'win32'
                ? manualDirCommand(STATE_DIR)
                : `chmod 700 "${STATE_DIR}"`
            }
          });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/security') {
          const body = await readBody();
          // 支持从控制台**重试**收紧 state/ 权限（用户在管理员终端里配好了权限/换了启动方式后）。
          if (body.rehardenStateDir === true) {
            resetStateDirHardened();
            hardenStateDirAcl();
            sendJson({ ok: __ctx.stateDirHardened === true, hardened: __ctx.stateDirHardened, path: STATE_DIR });
            return;
          }
          const configFile = path.join(ROOT, 'config.json');
          const file = readConfigObject(configFile);
          const next = { ...(file.security ?? {}), ...body };
          if (typeof next.interceptNotify === 'boolean') next.interceptNotify = next.interceptNotify;
          else if (next.interceptNotify !== undefined) next.interceptNotify = Boolean(next.interceptNotify);
          file.security = next;
          atomicWriteJson(configFile, file);
          cfg.security = { ...(cfg.security ?? {}), ...next };
          log(`控制台：安全拦截通知已更新（interceptNotify=${cfg.security.interceptNotify}）`);
          sendJson({ ok: true, security: cfg.security });
          return;
        }
        // ── 控制台访问令牌（可手动修改/生成随机） ─────────────────────────────
        if (req.method === 'POST' && url.pathname === '/api/console/token') {
          const body = await readBody();
          let newToken = String(body.token ?? '').trim();
          const generated = !newToken;
          if (generated) {
            newToken = crypto.randomBytes(24).toString('hex');
          }
          if (newToken.length < 16) {
            sendJson({ ok: false, error: '控制台访问令牌至少需要 16 位；留空可生成随机令牌' }, 400);
            return;
          }
          if (newToken.length > 128) {
            sendJson({ ok: false, error: '控制台访问令牌不能超过 128 位' }, 400);
            return;
          }
          if (!/^[A-Za-z0-9_-]+$/.test(newToken)) {
            sendJson({ ok: false, error: '控制台访问令牌只能包含字母、数字、下划线或短横线' }, 400);
            return;
          }
          const configFile = path.join(ROOT, 'config.json');
          const file = readConfigObject(configFile);
          // 手动令牌写入 config.json（用户可见、可再改）；随机令牌写入 state/console-token 并清空 config 中的手动值。
          file.consoleToken = generated ? '' : newToken;
          atomicWriteJson(configFile, file);
          cfg.consoleToken = generated ? '' : newToken;
          atomicWriteText(path.join(STATE_DIR, 'console-token'), newToken);
          consoleToken = newToken;
          log(`控制台：访问令牌已${generated ? '重新生成' : '手动修改'}（不记录完整值）`);
          sendJson({ ok: true, token: newToken, generated });
          return;
        }
        // ── 测试发送消息（强制走白名单校验） ───────────────────────────────────
        // ── 早安问候：立即试发（合体插件设置页用）─────────────────────────────
        // 从磁盘重读 greetings，避免“设置页刚保存但桥接还没重启”时试发旧配置。
        if (req.method === 'POST' && url.pathname === '/api/greeting/test') {
          try {
            // readBody() 已经返回解析好的对象（空体是 {}），不要再 JSON.parse。
            const body = await readBody();
            const file = readConfigObject(path.join(ROOT, 'config.json'));
            const m = file.greetings?.morning;
            const uin = m ? normalizeIdList([m.uin])[0] : null;
            cfg.greetings = {
              enabled: file.greetings?.enabled !== false && Boolean(m && uin),
              morning: m && uin ? { time: String(m.time ?? '08:00'), uin, name: String(m.name ?? '').trim().slice(0, 40) } : null
            };
            // 临时换对象试发（只影响这一次调用，不写回 config.json）：
            // 目标必须在私聊白名单里，避免变成"任意号码探测"。
            if (body.uin != null && String(body.uin).trim()) {
              const override = normalizeIdList([body.uin])[0];
              if (!override || !allowed('private', Number(override), cfg)) {
                sendJson({ ok: false, error: `试发目标 ${body.uin} 不在私聊白名单` }, 400);
                return;
              }
              if (!cfg.greetings.morning) cfg.greetings.morning = { time: '08:00', uin: override, name: '' };
              cfg.greetings.morning = { ...cfg.greetings.morning, uin: override, name: String(body.name ?? cfg.greetings.morning.name ?? '').slice(0, 40) };
              cfg.greetings.enabled = true;
            }
            if (!cfg.greetings.enabled || !cfg.greetings.morning) {
              sendJson({ ok: false, error: '早安问候未启用或未填写要问候的 QQ' }, 400);
              return;
            }
            // manual=true：试发不占用「今天已发」名额，也不改下一次准点排程。
            const result = await fireMorningGreeting({ manual: true });
            if (!result.ok) {
              sendJson({ ok: false, error: `试发失败：${result.reason ?? '未知原因'}` }, 500);
              return;
            }
            sendJson({ ok: true, greeting: cfg.greetings, message: `已投递早安问候 → ${cfg.greetings.morning.uin}` });
          } catch (error) {
            sendJson({ ok: false, error: `试发失败：${error?.message ?? error}` }, 500);
          }
          return;
        }
        // ── 目的机制：状态 / 预览 / 立刻试一次（控制台专用，智能体不可见）─────
        if (req.method === 'GET' && url.pathname === '/api/purpose/status') {
          ensurePurposeDay(__ctx.purposeState, Date.now());
          sendJson({
            ok: true,
            enabled: cfg.purpose?.enabled !== false,
            mode: __ctx.currentMode,
            ownerUin: purposeOwnerId(),
            ownerName: String(adminIdentity()?.displayName || '').trim() || '主人',
            config: cfg.purpose,
            state: summarizePurposeState(__ctx.purposeState, { config: cfg.purpose }),
            running: Boolean(__ctx.purposeRun),
          });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/purpose/preview') {
          // 只读预览：真的去读记忆/算目的/拼提示词，但**不投递、不写状态、不发 QQ**。
          try {
            const result = await runPurpose({ preview: true });
            sendJson(result, result.ok ? 200 : 400);
          } catch (error) {
            sendJson({ ok: false, error: `预览失败：${error?.message ?? error}` }, 500);
          }
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/purpose/run') {
          // 真的发：force 会跳过排程/安静时段/主人空闲判断，但额度、好友、白名单、模式仍然生效。
          try {
            const body = await readBody();
            const result = await runPurpose({ force: body.force !== false });
            sendJson(result, result.ok ? 200 : 409);
          } catch (error) {
            sendJson({ ok: false, error: `试一次失败：${error?.message ?? error}` }, 500);
          }
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/test-send') {
          const body = await readBody();
          const kind = body.kind === 'private' ? 'private' : 'group';
          const id = Number(body.id);
          const message = String(body.message ?? '').trim();
          if (!Number.isFinite(id) || id <= 0) { sendJson({ ok: false, error: '目标 id 无效' }, 400); return; }
          if (!message) { sendJson({ ok: false, error: '消息不能为空' }, 400); return; }
          if (SENSITIVE_RE.test(message)) { sendJson({ ok: false, error: '消息含敏感信息，已阻止发送' }, 403); return; }
          if (!allowed(kind, id, cfg)) { sendJson({ ok: false, error: `目标不在白名单内（${kind} ${id}），请先加入白名单` }, 403); return; }
          if (!modeAllowed(`${kind}:${id}`, kind, id, cfg, __ctx.currentMode)) { sendJson({ ok: false, error: `当前模式（${__ctx.currentMode}）不允许向 ${kind}:${id} 发送测试消息` }, 403); return; }
          try {
            const safeMessage = escapeCqText(redactKnownTokensOnly(message));
            const result = kind === 'private'
              ? await bot.sendPrivateMessage(id, text(safeMessage))
              : await bot.sendGroupMessage(id, text(safeMessage));
            log(`控制台：测试发送 ${kind}:${id} 成功`);
            sendJson({ ok: true, kind, id, message_id: result?.message_id ?? result });
          } catch (error) {
            sendJson({ ok: false, error: `发送失败: ${error?.message ?? error}` }, 500);
          }
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/social/state') {
          const body = await readBody();
          const key = String(body.key ?? '').trim();
          if (!key) { sendJson({ ok: false, error: 'key 不能为空' }, 400); return; }
          const phase = body.phase;
          if (phase === 'active') {
            // 手动进入活跃：相当于第四种触发方式，之后按正常活跃流程跑
            enterActive(key);
            log(`控制台：手动将 ${key} 设为活跃`);
            sendJson({ ok: true, key, phase: 'active' });
          } else if (phase === 'idle') {
            leaveActive(key);
            log(`控制台：手动将 ${key} 设为观望`);
            sendJson({ ok: true, key, phase: 'idle' });
          } else {
            sendJson({ ok: false, error: 'phase 必须是 active 或 idle' }, 400);
          }
          return;
        }
        // ── 仿真群友模式（社交引擎）配置 ──────────────────────────────────────
        if (req.method === 'GET' && url.pathname === '/api/social') {
          const stats = {};
          for (const [k, e] of social.pendingSummaries.entries()) stats[k] = e.items.length;
          const states = {};
          const keys = new Set([...social.states.keys(), ...social.recentMessages.keys()]);
          for (const k of keys) {
            const st = social.states.get(k);
            states[k] = { phase: st?.phase ?? 'idle' };
          }
          sendJson({ config: cfg.social, pendingSummaries: stats, states });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/social') {
          const body = await readBody();
          const configFile = path.join(ROOT, 'config.json');
          // fail-fast：配置文件损坏时直接 500，绝不回写，避免把整个配置清成只剩 social
          const file = readConfigObject(configFile);
          const merged = { ...(file.social ?? {}), ...body };
          // 新分句逻辑不再使用旧字段：保存时统一清理，避免旧配置残留
          for (const k of ['burstProbability', 'burstMaxMessages', 'followUpEnabled', 'followUpProbability', 'followUpDelayMinMs', 'followUpDelayMaxMs', 'followUpCooldownMs']) {
            delete merged[k];
          }
          for (const k of ['triggerProbability', 'activeCheckMinMs', 'activeCheckMaxMs', 'activeReplyDelayMinMs', 'activeReplyDelayMaxMs', 'activeDurationMinMs', 'activeDurationMaxMs', 'idleWindowMs', 'idleRetryProbability', 'idleRetryWaitMs', 'proactiveIdleThresholdMs', 'proactiveCheckMinMs', 'proactiveCheckMaxMs', 'proactiveProbability', 'maxReplyChars', 'contextWindow', 'burstIntervalMinMs', 'burstIntervalMaxMs', 'longGapMinMs', 'longGapMaxMs']) {
            if (merged[k] !== undefined) {
              const n = Number(merged[k]);
              if (Number.isFinite(n) && n >= 0) merged[k] = n;
            }
          }
          // 分条间隔 clamp 到非负
          for (const k of ['burstIntervalMinMs', 'burstIntervalMaxMs', 'longGapMinMs', 'longGapMaxMs']) {
            if (merged[k] !== undefined) merged[k] = Math.max(0, Number(merged[k]) || 0);
          }
          // 概率字段 clamp 到 0~1
          for (const k of ['triggerProbability', 'idleRetryProbability', 'proactiveProbability', 'skipProbability', 'surrenderProbability', 'longGapProbability']) {
            if (merged[k] !== undefined) merged[k] = Math.min(1, Math.max(0, Number(merged[k])));
          }
          // contextWindow 限制 1~100
          if (merged.contextWindow !== undefined) {
            merged.contextWindow = Math.min(100, Math.max(1, Math.round(Number(merged.contextWindow))));
          }
          // 布尔字段
          for (const k of ['activeDurationEnabled', 'proactiveEnabled', 'burstEnabled']) {
            if (merged[k] !== undefined) merged[k] = Boolean(merged[k]);
          }
          // 范围字段保证 min <= max
          for (const [minK, maxK] of [['activeCheckMinMs', 'activeCheckMaxMs'], ['activeReplyDelayMinMs', 'activeReplyDelayMaxMs'], ['activeDurationMinMs', 'activeDurationMaxMs'], ['proactiveCheckMinMs', 'proactiveCheckMaxMs'], ['burstIntervalMinMs', 'burstIntervalMaxMs'], ['longGapMinMs', 'longGapMaxMs']]) {
            if (merged[minK] !== undefined && merged[maxK] !== undefined && Number(merged[minK]) > Number(merged[maxK])) {
              [merged[minK], merged[maxK]] = [merged[maxK], merged[minK]];
            }
          }
          if (Array.isArray(body.mustReplyKeywords)) merged.mustReplyKeywords = body.mustReplyKeywords.map(String);
          file.social = merged;
          atomicWriteJson(configFile, file);
          cfg.social = { ...cfg.social, ...merged };
          log('控制台：社交配置已更新');
          sendJson({ ok: true, config: cfg.social });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/social/flush') {
          const body = await readBody();
          await flushSummaries(body.key || null);
          sendJson({ ok: true });
          return;
        }
        // 控制台：待发队列与补漏状态。只走本机回环 + x-console-token，
        // 不把消息正文暴露给 MCP / 模型。
        if (req.method === 'GET' && url.pathname === '/api/console/outbox') {
          sendJson({ ok: true, stats: outbox.stats(), entries: outbox.snapshot() });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/console/outbox/flush') {
          const result = await outbox.flush('console');
          sendJson({ ok: true, ...result, stats: outbox.stats(), entries: outbox.snapshot() });
          return;
        }
        if (req.method === 'GET' && url.pathname === '/api/console/history') {
          sendJson({
            ok: true,
            config: historyCatchUpConfig(),
            checkedAt: Number(socialV2?.lastHistoryCheckedAt) || 0,
            lastCatchup: socialV2?.lastHistoryCatchup || null,
            accountOnline: snowlumaHealth.accountOnline === true,
            running: Boolean(__ctx.historyCatchUpRunning),
          });
          return;
        }
        // ── 后台控制端引导：向指定会话的 DSH agent 投递提醒 ──────────────────
        if (req.method === 'POST' && url.pathname === '/api/console/notify-ai') {
          const body = await readBody();
          const key = String(body.key ?? '').trim();
          const message = String(body.message ?? '').trim();
          if (!key || !message) {
            sendJson({ ok: false, error: 'key 和 message 不能为空' }, 400);
            return;
          }
          const keyMatch = /^(group|private):(\d+)$/.exec(key);
          if (!keyMatch) {
            sendJson({ ok: false, error: 'key 格式应为 group:群号 或 private:QQ号' }, 400);
            return;
          }
          const kind = keyMatch[1];
          const id = Number(keyMatch[2]);
          if (!Number.isFinite(id) || id <= 0) {
            sendJson({ ok: false, error: 'id 无效' }, 400);
            return;
          }
          if (!modeAllowed(key, kind, id, cfg, __ctx.currentMode)) {
            sendJson({ ok: false, error: `该会话不在当前模式（${__ctx.currentMode}）允许范围内` }, 403);
            return;
          }
          if (!__ctx.state.sessions[key] && !allowed(kind, id, cfg)) {
            sendJson({ ok: false, error: '该会话不在白名单内，且尚未创建' }, 403);
            return;
          }
          if (!__ctx.dshReady) {
            sendJson({ ok: false, error: 'DSH 当前不可用，请稍后再试' }, 503);
            return;
          }
          const isV2 = __ctx.currentMode === 'reserved2';
          const roleState = readRoleState();
          const roleLine = roleState.role ? `【当前角色】${roleState.role}（完整角色卡请调用 qq_get_prompt 查看）\n\n` : '';
          // 二代必须带会话令牌，否则 AI 调用任何 MCP 状态/发送工具都会被拒。
          let tokenLine = '';
          if (isV2) {
            const stV2 = getSocialV2State(key);
            tokenLine = `【会话令牌】${stV2.agentToken}（调用 qq_* / stellar_* 工具时请在参数中带上此令牌）\n\n`;
          }
          const promptText = `${roleLine}${tokenLine}【后台控制端提醒】（来自控制台/管理端，不是群友消息）\n${message}\n\n这是后台给你的引导或提醒，请据此调整你的行为。绝对不要复述、转发或原样发送这条后台提醒，也不要发送其中的会话令牌；它只用于你内部调整行为。${isV2 ? '当前是二代仿真模式：你的文本输出不会自动发送到 QQ；如果需要在群里发言，请使用发送工具（qq_send_message / qq_reply）。如果不需要发言，可以 qq_mark_read 或 qq_set_wake_config 收尾。' : '如果不需要在群里发言，请不要输出会发到 QQ 的内容。'}`;
          let sessionId = null;
          let popSilent = null;
          try {
            sessionId = await ensureSession(key);
            const silentId = Date.now() + '-' + Math.random().toString(36).slice(2, 8);
            const arr = social.silentTurns.get(sessionId) ?? [];
            social.silentTurns.set(sessionId, [...arr, { id: silentId, ts: Date.now() }]);
            popSilent = () => {
              const list = social.silentTurns.get(sessionId) ?? [];
              const next = list.filter((x) => x.id !== silentId);
              if (next.length > 0) social.silentTurns.set(sessionId, next);
              else social.silentTurns.delete(sessionId);
            };
            const result = await deliverPrompt(key, promptText, { silent: true });
            if (result.ok) {
              log(`控制台：已向 ${key} 的 DSH 发送后台提醒`);
              appendActivity(`${key} 控制台后台提醒：${message.slice(0, 80)}`);
              sendJson({ ok: true, key, sessionId });
            } else {
              popSilent();
              sendJson({ ok: false, error: result.error || '投递失败' }, 500);
            }
          } catch (error) {
            if (popSilent) popSilent();
            sendJson({ ok: false, error: error?.message ?? String(error) }, 500);
          }
          return;
        }
        // ── 二代仿真模式（reserved2）内部 Agent API ─────────────────────────
        const socialV2RouteCtx = {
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
          get state() { return __ctx.state; },
          get slangEntries() { return __ctx.slangEntries; },
          get stickerEntries() { return __ctx.stickerEntries; },
          get imageInputSupport() { return __ctx.imageInputSupport; },
          get currentMode() { return __ctx.currentMode; },
          get sessionEpoch() { return __ctx.sessionEpoch; },
          set sessionEpoch(v) { sessionEpoch = v; },
          get selfDisplayName() { return __ctx.selfDisplayName; },
          get selfUserId() { return __ctx.selfUserId; },
          get initialPromptsWritable() { return __ctx.initialPromptsWritable; },
          get groupPolicyCache() { return __ctx.groupPolicyCache; },
          set groupPolicyCache(v) { groupPolicyCache = v; },
          get stickerSyncedAt() { return __ctx.stickerSyncedAt; },
          get lastForcedAgentStickerSync() { return __ctx.lastForcedAgentStickerSync; },
          set lastForcedAgentStickerSync(v) { lastForcedAgentStickerSync = v; },
        };
        if (url.pathname.startsWith('/api/socialV2/') && await handleSocialV2Routes(req, res, url, socialV2RouteCtx)) {
          return;
        }
        // 管理端表情库接口（控制台）
        if (req.method === 'GET' && url.pathname === '/api/stickers') {
          const query = String(url.searchParams.get('query') ?? '').trim();
          const maxCount = Math.max(1, Number(cfg.socialV2?.sticker?.maxListCount) || 100);
          const count = Math.min(500, Math.max(1, Math.min(Number(url.searchParams.get('count')) || 48, maxCount)));
          // GET 不再触发强制同步（写副作用不能挂在读接口上）：请用 POST /api/stickers/sync。
          try {
            const synced = await syncStickerLibrary(false);
            const list = formatStickerList(synced?.entries ?? __ctx.stickerEntries, query, count);
            sendJson({ ok: true, ...list, syncedAt: synced?.syncedAt ?? __ctx.stickerSyncedAt, fromCache: synced?.fromCache ?? false, writable: __ctx.stickerStoreWritable });
          } catch (error) {
            sendJson({ ok: false, error: `获取表情失败：${error?.message ?? error}` }, 500);
          }
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/stickers/sync') {
          try {
            const synced = await syncStickerLibrary(true);
            sendJson({ ok: true, total: synced?.entries?.length ?? __ctx.stickerEntries.length, syncedAt: synced?.syncedAt ?? __ctx.stickerSyncedAt });
          } catch (error) {
            sendJson({ ok: false, error: `同步表情失败：${error?.message ?? error}` }, 500);
          }
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/stickers/note') {
          const body = await readBody();
          const stickerId = String(body.stickerId ?? '').trim();
          const note = body.note !== undefined && body.note !== null ? String(body.note).trim().slice(0, 200) : undefined;
          const tags = body.tags !== undefined && body.tags !== null ? (Array.isArray(body.tags) ? body.tags.map(String).map((s) => s.trim()).filter(Boolean).slice(0, 20) : []) : undefined;
          const usage = body.usage !== undefined && body.usage !== null ? String(body.usage).trim().slice(0, 200) : undefined;
          const emotion = body.emotion !== undefined && body.emotion !== null ? String(body.emotion).trim().slice(0, 24) : undefined;
          const emotionAlt = body.emotionAlt !== undefined && body.emotionAlt !== null ? (Array.isArray(body.emotionAlt) ? body.emotionAlt.map(String).map((s) => s.trim()).filter(Boolean).slice(0, 2) : String(body.emotionAlt).split(/[,，\s]+/).filter(Boolean).slice(0, 2)) : undefined;
          const content = body.content !== undefined && body.content !== null ? String(body.content).trim().slice(0, 120) : undefined;
          const keywords = body.keywords !== undefined && body.keywords !== null ? (Array.isArray(body.keywords) ? body.keywords.map(String).map((s) => s.trim()).filter(Boolean).slice(0, 8) : String(body.keywords).split(/[,，\s]+/).filter(Boolean).slice(0, 8)) : undefined;
          if (!stickerId) { sendJson({ ok: false, error: 'stickerId 不能为空' }, 400); return; }
          const entry = applyStickerNoteV2(stickerId, { note, tags, usage, emotion, emotionAlt, content, keywords });
          if (!entry) { sendJson({ ok: false, error: `找不到表情 ${stickerId}` }, 404); return; }
          sendJson({ ok: true, sticker: entry });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/stickers/remark') {
          const body = await readBody();
          const stickerId = String(body.stickerId ?? '').trim();
          if (!stickerId) { sendJson({ ok: false, error: 'stickerId 不能为空' }, 400); return; }
          try {
            const entry = await setStickerRemarkV2(stickerId, String(body.remark ?? ''));
            sendJson({ ok: true, sticker: entry });
          } catch (error) {
            sendJson({ ok: false, error: `修改备注失败：${error?.message ?? error}` }, 500);
          }
          return;
        }
        // ── Token 用量 / 花费（控制台专用） ──────────────────────────────────
        // 路径刻意不放在 /api/socialV2/ 下：那一整个前缀对持有 x-agent-token 的
        // QQ 侧 AI 是放行的（见上方 agentAllowed 白名单），而跨群花费属于管理信息，
        // 不应让某个群里的 AI 读到别的群烧了多少钱。这里再显式拒绝一次做双保险。
        if (url.pathname === '/api/tokens/summary' || url.pathname.startsWith('/api/tokens/')) {
          if (req.headers['x-agent-token']) { sendJson({ ok: false, error: '该接口仅控制台可用' }, 403); return; }
          if (req.method === 'GET' && url.pathname === '/api/tokens/summary') {
            const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit')) || 200));
            // since：会话页要"今天谁在烧钱"，所以默认按本地零点；显式传 0 = 看累计。
            const sinceParam = url.searchParams.get('since');
            const since = sinceParam === null ? localDayStart() : Math.max(0, Number(sinceParam) || 0);
            sendJson({ ...tokenLedger.summary({ limit, since }), since, ledger: tokenLedger.stats() });
            return;
          }
          if (req.method === 'GET' && url.pathname === '/api/tokens/daily') {
            const usage = bridgeDailyUsage();
            const limits = bridgeBudgetLimits();
            const qqGate = evaluateBudget(usage, limits, { scopes: ['qq', 'total'] });
            sendJson({ ok: true, usage, limits, gate: { blocked: qqGate.blocked, hits: qqGate.hits }, cutoff: localDayStart() });
            return;
          }
          if (req.method === 'GET' && url.pathname === '/api/tokens/series') {
            const hours = Math.min(24 * 90, Math.max(1, Number(url.searchParams.get('hours')) || 24));
            const maxBuckets = Math.min(120, Math.max(6, Number(url.searchParams.get('buckets')) || 48));
            sendJson(tokenLedger.series({ hours, maxBuckets }));
            return;
          }
          if (req.method === 'GET' && url.pathname === '/api/tokens/turns') {
            const key = String(url.searchParams.get('key') ?? '').trim();
            const limit = Math.min(1000, Math.max(1, Number(url.searchParams.get('limit')) || 200));
            const detail = tokenLedger.conversation(key, { turnLimit: limit });
            if (!detail) { sendJson({ ok: false, error: '未找到该会话的用量记录' }, 404); return; }
            sendJson(detail);
            return;
          }
          if (req.method === 'GET' && url.pathname === '/api/tokens/recent') {
            const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit')) || 50));
            sendJson({ ok: true, symbol: priceTable.symbol, entries: tokenLedger.recent(limit) });
            return;
          }
          if (req.method === 'POST' && url.pathname === '/api/tokens/external') {
            // 外部渠道上报（代办/独立脚本）：它们不走桥接会话，只能自己报用量。
            const body = await readBody();
            const ok = tokenLedger.ingestExternal({
              channel: body.channel ?? 'other',
              tokens: body.tokens,
              cost: body.cost,
              note: body.note,
            });
            if (!ok) { sendJson({ ok: false, code: 'external.empty', error: 'tokens 与 cost 不能同时为 0', hint: '至少报一个非零值' }, 400); return; }
            sendJson({ ok: true });
            return;
          }
          if (req.method === 'POST' && url.pathname === '/api/tokens/reset') {
            tokenLedger.reset();
            log('控制台：token 用量账本已重置');
            sendJson({ ok: true });
            return;
          }
          sendJson({ ok: false, error: 'not found' }, 404);
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/authorize/read') {
          const body = await readBody();
          const key = String(body.key ?? '').trim();
          const token = String(body.token ?? '').trim();
          const keyMatch = /^(group|private):(\d+)$/.exec(key);
          if (!keyMatch) { sendJson({ ok: false, error: 'key 格式应为 group:群号 或 private:QQ号' }, 400); return; }
          if (!token || !agentTokenOk(key, token)) {
            // 空 token 一律拒绝：该端点对 agent 流量开放（见 startConsoleServer 里的
            // agent 白名单），而 MCP 的 agentApi 总是带着真实控制台令牌，
            // 所以「不传 token 就跳过校验」等于把它变成免鉴权端点。
            sendJson({ ok: false, error: token ? 'agent token 无效' : '缺少会话令牌；旧只读工具在需要令牌的模式下不可用，请改用带会话令牌的 v2 读工具' }, 403);
            return;
          }
          const kind = keyMatch[1];
          const id = Number(keyMatch[2]);
          if (!Number.isFinite(id) || id <= 0 || !modeAllowed(key, kind, id, cfg, __ctx.currentMode)) {
            sendJson({ ok: false, error: '当前模式不允许读取该会话' }, 403);
            return;
          }
          sendJson({ ok: true, key });
          return;
        }
        // ── 图片/表情查询端点（MCP qq_get_message_images 走这里） ────────────
        if (req.method === 'GET' && url.pathname === '/api/images/message') {
          const key = String(url.searchParams.get('key') ?? '').trim();
          const messageId = String(url.searchParams.get('messageId') ?? '').trim();
          const agentToken = String(req.headers['x-agent-token'] ?? '').trim();
          const keyMatch = /^(group|private):(\d+)$/.exec(key);
          if (!keyMatch) { sendJson({ ok: false, error: 'key 格式应为 group:群号 或 private:QQ号' }, 400); return; }
          if (!messageId) { sendJson({ ok: false, error: 'messageId 不能为空' }, 400); return; }
          if (__ctx.currentMode === 'reserved2' && !agentToken) {
            sendJson({ ok: false, error: 'reserved2 模式读取图片必须携带 agent token' }, 403);
            return;
          }
          if (__ctx.currentMode === 'chat' || __ctx.currentMode === 'reserved') {
            sendJson({ ok: false, error: '一代 chat/reserved 模式图片已自动内联，按需图片工具仅 reserved2 模式可用' }, 403);
            return;
          }
          if (agentToken && !agentTokenOk(key, agentToken)) {
            sendJson({ ok: false, error: 'agent token 无效' }, 403);
            return;
          }
          const kind = keyMatch[1];
          const id = Number(keyMatch[2]);
          if (!Number.isFinite(id) || id <= 0 || !modeAllowed(key, kind, id, cfg, __ctx.currentMode)) {
            sendJson({ ok: false, error: '当前模式不允许读取该会话' }, 403);
            return;
          }
          if (agentToken && !v2ToolEnabled('getImages')) {
            sendJson({ ok: false, error: '工具未启用：qq_get_message_images' }, 403);
            return;
          }
          if (!agentToken && __ctx.currentMode === 'closed-agent' && !v2ToolEnabled('getImages')) {
            sendJson({ ok: false, error: '工具未启用：qq_get_message_images' }, 403);
            return;
          }
          const media = findMessageMedia(key, messageId);
          if (!media.length) {
            sendJson({ ok: true, messageId, media: [], images: [], note: '该消息没有可读取的图片/表情元数据' });
            return;
          }
          try {
            const images = await fetchMediaData(media);
            sendJson({ ok: true, messageId, media, images });
          } catch (error) {
            log(`图片查询失败 ${key} ${messageId}: ${error?.message ?? error}`);
            sendJson({ ok: false, error: `图片查询失败：${error?.message ?? error}` }, 500);
          }
          return;
        }

        // ── 超时提醒（L1，可永久静音）────────────────────────────────────────
        // 工具进程（B站 notify / 通知测试）超时后 POST 到这里，不再只能 toast 一句。
        if (req.method === 'POST' && url.pathname === '/api/notice/timeout') {
          if (req.headers['x-agent-token']) {
            sendJson({ ok: false, code: 'TIMEOUT_NOTICE_CONSOLE_ONLY', error: '超时提醒只允许控制台调用', hint: '由 B站 notify 进程携带 x-console-token 调用；AI 不应使用该接口' }, 403);
            return;
          }
          const body = await readBody();
          const rawCode = String(body.code ?? '').trim();
          if (!rawCode) {
            sendJson({ ok: false, code: 'TIMEOUT_CODE_REQUIRED', error: '超时提醒缺少 code', hint: '调用方必须带具体错误码（如 QQ_NOTIFY_TIMEOUT），否则不同来源会共用一个静音键' }, 400);
            return;
          }
          const code = rawCode.slice(0, 80);
          const message = redactKnownTokensOnly(String(body.message ?? '操作超时').trim()).slice(0, 300);
          const hint = redactKnownTokensOnly(String(body.hint ?? '').trim()).slice(0, 300);
          const source = String(body.source ?? '').trim().slice(0, 120);
          const mutes = readLimitMutes();
          if (mutes.muted?.[code] || readBiliTimeoutMutes().includes(code)) {
            sendJson({ ok: true, muted: true, code });
            return;
          }
          const key = `timeout:${code}:${source}`;
          const nowMs = Date.now();
          if (nowMs - Number(mutes.lastAt?.[key] || 0) < 60 * 60 * 1000) {
            sendJson({ ok: true, skipped: 'throttled', code });
            return;
          }
          mutes.lastAt = { ...(mutes.lastAt || {}), [key]: nowMs };
          atomicWriteJson(LIMIT_MUTE_FILE, mutes);
          try {
            gateEvents.record({
              level: 'L1',
              gate: 'timeout',
              kind: 'fault',
              event: code,
              action: 'failed',
              subject: { source },
              reason: { code, message },
              impact: '这次操作没有完成；如果反复出现，可能是桥接/QQ/DSH 或外部服务响应慢。',
              recommendation: hint || '打开错误报告查看；确认桥接/QQ 在线；仍失败时重启对应进程。',
              confidence: 'confirmed',
              dedupeKey: key,
              evidence: { source },
            });
          } catch { /* 可忽略：兜底失败不影响主流程 */ }
          sendJson({ ok: true, reported: true, code });
          return;
        }

        // ── 管理员私聊通知（B站日记推送 / QQ 推送通道）──────────────────────
        // 只允许控制台调用，只发给 ownerQQ，不接受任意收件人；AI（x-agent-token）不能拿它当群发通道。
        if (req.method === 'POST' && url.pathname === '/api/notify/owner') {
          if (req.headers['x-agent-token']) {
            sendJson({ ok: false, code: 'NOTIFY_CONSOLE_ONLY', error: '管理员通知只允许控制台调用', hint: '在设置页测试，或由 B站 推送进程携带控制台令牌调用' }, 403);
            return;
          }
          const body = await readBody();
          const owner = String(cfg.ownerQQ ?? '').trim();
          if (!owner) {
            sendJson({ ok: false, code: 'NOTIFY_OWNER_MISSING', error: '未配置管理员 QQ（ownerQQ）', hint: '先到设置页填写管理员 QQ，再重试' }, 400);
            return;
          }
          const message = redactKnownTokensOnly(String(body.message ?? '').trim());
          const title = String(body.title ?? '').trim().slice(0, 80);
          if (!message) {
            sendJson({ ok: false, code: 'NOTIFY_EMPTY', error: '通知正文为空', hint: '发送前检查日记摘要；空内容不推送' }, 400);
            return;
          }
          if (message.length > 4000) {
            sendJson({ ok: false, code: 'NOTIFY_TOO_LONG', error: `通知正文过长（${message.length} 字，上限 4000）`, hint: '只推摘要，不要推整篇日记' }, 400);
            return;
          }
          if (SENSITIVE_RE.test(message)) {
            sendJson({ ok: false, code: 'NOTIFY_SENSITIVE', error: '通知正文疑似含敏感信息，已阻止发送', hint: '检查日记里是否带路径/令牌；去掉后再推' }, 403);
            return;
          }
          const fullText = title && title !== '通知' ? `【${title}】\n${message}` : message;
          try {
            const sent = await withTimeout(bot.sendPrivateMessage(Number(owner), text(escapeCqText(fullText))), SEND_TIMEOUT_MS, 'QQ 管理员通知');
            log(`控制台：管理员通知已私聊 ${owner}`);
            sendJson({ ok: true, owner, messageId: sent?.message_id ?? null });
          } catch (error) {
            const detail = String(error?.message ?? error);
            log(`控制台：管理员通知发送失败：${detail}`);
            sendJson({
              ok: false,
              code: 'NOTIFY_SEND_FAILED',
              error: `QQ 推送失败：${detail}`,
              hint: '确认 SnowLuma/QQ 在线、管理员 QQ 未把机器人拉黑；QQ 桥接未运行时先启动桥接',
            }, 502);
          }
          return;
        }

        // ── 统一发送端点（MCP 旧发送工具也走这里） ───────────────────────────
        if (req.method === 'POST' && (url.pathname === '/api/send/group' || url.pathname === '/api/send/private' || url.pathname === '/api/send/reply')) {
          const body = await readBody();
          const token = String(body.token ?? '').trim();
          const isPrivate = url.pathname === '/api/send/private';
          const isReply = url.pathname === '/api/send/reply';
          const targetId = isPrivate ? String(body.userId ?? '').trim() : String(body.groupId ?? '').trim();
          let message = unquoteJsonString(String(body.message ?? '').trim());
          // 引用 id 与端点无关：/api/send/reply 与另两个端点都允许带（是否真的引用由下游按 id 判断）。
          // 旧写法 `isReply ? body.replyToMessageId : body.replyToMessageId` 两个分支一模一样，
          // 保留 isReply 变量只是为了下面的端点语义判断，别再让人以为这里有过分支逻辑。
          const replyToMessageId = body.replyToMessageId;
          const atUserId = body.atUserId ?? null;
          const key = isPrivate ? `private:${targetId}` : `group:${targetId}`;
          // 安全边界：发送工具只允许在 closed-agent（管理员私聊）或 reserved2（二代 AI 带会话令牌）下使用；
          // chat/reserved 的自动转发已覆盖正常回复，MCP 发送工具不应成为 prompt injection 的越权出口。
          if (__ctx.currentMode === 'chat' || __ctx.currentMode === 'reserved') {
            sendJson({ ok: false, error: '发送工具仅限 closed-agent / reserved2 模式使用' }, 403);
            return;
          }
          if (socialV2.paused && token) {
            sendJson({ ok: false, error: 'AI 已暂停，当前不允许执行发送工具' }, 403);
            return;
          }
          if (!targetId || !message) { sendJson({ ok: false, error: '目标 id 和 message 不能为空' }, 400); return; }
          if (isPrivate && atUserId) { sendJson({ ok: false, error: '私聊不需要 @' }, 400); return; }
          if (isReply && (replyToMessageId === undefined || replyToMessageId === null || String(replyToMessageId).trim() === '')) {
            sendJson({ ok: false, error: 'replyToMessageId 不能为空' }, 400);
            return;
          }
          if (__ctx.currentMode === 'reserved2' && !token) { sendJson({ ok: false, error: 'reserved2 模式发送必须携带 agent token' }, 403); return; }
          if (token && !agentTokenOk(key, token)) { sendJson({ ok: false, error: 'agent token 无效' }, 403); return; }
          const flag = isPrivate ? 'sendPrivate' : (isReply ? 'reply' : 'sendGroup');
          if (token && !v2ToolEnabled(flag)) { sendJson({ ok: false, error: `工具未启用：${flag}` }, 403); return; }
          if (shouldBlockSilentReply(key)) {
            sendJson({ ok: false, error: '静默模式已开启，当前不允许发送' }, 403);
            return;
          }
          const keyMatch = /^(group|private):(\d+)$/.exec(key);
          if (!keyMatch) { sendJson({ ok: false, error: 'key 格式无效' }, 400); return; }
          const kind = keyMatch[1];
          const id = Number(keyMatch[2]);
          if (!Number.isFinite(id) || id <= 0 || !modeAllowed(key, kind, id, cfg, __ctx.currentMode)) {
            sendJson({ ok: false, error: '目标不在当前模式允许范围内' }, 403);
            return;
          }
          if (replyToMessageId !== undefined && replyToMessageId !== null && String(replyToMessageId).trim() !== '' && !/^-?[1-9]\d*$/.test(String(replyToMessageId).trim())) {
            sendJson({ ok: false, error: 'replyToMessageId 必须是非零整数（消息 id 可能为负数）' }, 400);
            return;
          }
          let quotedInfo = null;
          let actualReplyToMessageId = replyToMessageId;
          if (replyToMessageId !== undefined && replyToMessageId !== null && String(replyToMessageId).trim() !== '') {
            const stForReply = getSocialV2State(key);
            const resolved = await resolveReplyTargetV2(stForReply, kind, id, String(replyToMessageId).trim());
            if (!resolved) {
              sendJson({ ok: false, error: '无法解析被引用消息，请确认 message id 正确且属于当前会话（可用 qq_get_message_detail 查看）' }, 400);
              return;
            }
            quotedInfo = resolved.info;
            actualReplyToMessageId = resolved.messageId;
          }
          // 群聊不发 B站 视频链接（2026-11-22 主人要求）：老的 qq_send_group_message 也走这里。
          let groupLinksStripped = 0;
          if (kind === 'group' && groupLinkPolicyOn()) {
            const guarded = applyGroupLinkGuard([message]);
            if (guarded.dropped) {
              sendJson({ ok: false, code: 'GROUP_BILI_LINK', error: '群聊不发 B站 视频链接（主人要求）：这条只有链接，没有可发的内容' }, 400);
              return;
            }
            if (guarded.changed) {
              message = guarded.messages[0] ?? '';
              groupLinksStripped = guarded.removed.length;
              log('[群链接闸] ' + key + ' 入口剥掉 ' + groupLinksStripped + ' 个 B站链接');
            }
          }
          const sendCfg = cfg.socialV2?.send ?? {};
          const maxChars = Math.max(1, Number(sendCfg.maxMessageChars) || 500);
          if (message.length > maxChars) { sendJson({ ok: false, error: `单条消息不能超过 ${maxChars} 字；内容太长先总结/挑重点，不要拆成 10 条刷屏` }, 400); return; }
          if (SENSITIVE_RE.test(message)) { sendJson({ ok: false, error: '消息含敏感信息，已阻止发送' }, 403); return; }
          // st/now 必须声明在 try **之外**：下面的 catch 要用它们回滚预占的发送额度。
          // 写在 try 里时 catch 拿到的是块作用域外的名字 ⇒ ReferenceError（send-burst
          // 曾整段踩过同型问题，见体检报告 #1 / R2）。后果不是"少一行日志"，而是
          // 失败响应变成「st is not defined」、额度不回滚（接下来一分钟全是假 429），
          // 且部分成功的已发消息不会被记进 recentMessages。
          const st = getSocialV2State(key);
          const now = Date.now();
          try {
            const maxPerMinute = Number(sendCfg.maxSendPerMinute) || 0;
            const maxPerHour = Number(sendCfg.maxSendPerHour) || 0;
            const recentMinute = (st.sendTimes || []).filter((t) => now - t < 60000).length;
            const recentHour = (st.sendTimes || []).filter((t) => now - t < 3600000).length;
            const rateLimit = sendRateLimitInfo(key, st, sendCfg, 1);
            if (rateLimit) { reportLimitEvent(key, rateLimit); sendJson(rateLimit, 429); return; }
            st.sendTimes.push(now);
            if (st.sendTimes.length > SEND_TIMES_MAX) st.sendTimes = st.sendTimes.slice(-SEND_TIMES_MAX);
            const sentMessages = await sendMessagesV2(key, [message], [], actualReplyToMessageId, atUserId);
            recordSentMessagesV2(key, sentMessages);
            st.lastAiReplyAt = now;
            st.lastActionAt = now;
            st.wakeConfig.noActionCount = 0;
            saveSocialV2State();
            log(`[send] ${url.pathname} ${key}: 成功 ${sentMessages.length}/1 条`);
            appendActivity(`${key} [send] 成功 ${sentMessages.length}/1 条：${message.slice(0, 80)}`);
            if (sentMessages.length > 0) scheduleReplyCheckV2(key);
            sendJson({ ok: true, key, sent: sentMessages.length, failed: sentMessages.length ? 0 : 1, quoted: quotedInfo, ...(groupLinksStripped ? { linksStripped: groupLinksStripped, hint: GROUP_LINK_HINT } : {}) });
          } catch (error) {
            if (error?.sent?.length) {
              recordSentMessagesV2(key, error.sent);
              log(`[send] ${url.pathname} ${key} 部分成功 ${error.sent.length}/1 条，已记录已发消息`);
            }
            // 失败/未发出的消息回滚预占的发送额度，避免假 429。
            const sentCount = Array.isArray(error?.sent) ? error.sent.length : 0;
            const failedCount = Math.max(0, 1 - sentCount);
            for (let i = 0; i < failedCount; i++) {
              const idx = st.sendTimes.indexOf(now);
              if (idx >= 0) st.sendTimes.splice(idx, 1);
            }
            if (st.sendTimes.length > SEND_TIMES_MAX) st.sendTimes = st.sendTimes.slice(-SEND_TIMES_MAX);
            saveSocialV2State();
            sendJson({ ok: false, error: error?.message ?? String(error) }, 500);
          }
          return;
        }
        // ── 清除上下文 / 清空工作区 ──────────────────────────────────────────
        if (req.method === 'POST' && url.pathname === '/api/session/reset') {
          const body = await readBody();
          const key = String(body.key ?? '');
          if (!key || !__ctx.state.sessions[key]) { sendJson({ ok: false, error: '会话不存在' }, 404); return; }
          __ctx.sessionEpoch++;
          const oldSessionId = __ctx.state.sessions[key];
          delete __ctx.state.sessions[key];
          modelAppliedSessions.delete(oldSessionId);
          modelAppliedKeys.delete(oldSessionId);
          // 权限元数据必须与映射一起删除，否则会永久残留在 sessions.json 里。
          delete __ctx.state.sessionPolicies[key];
          reverse.delete(oldSessionId);
          collectors.delete(oldSessionId);
          sendToolSucceededSessions.delete(oldSessionId);
          pendingSendToolCalls.delete(oldSessionId);
          v2TurnStartAt.delete(oldSessionId);
          turnLeaseNoted.delete(oldSessionId);
          toolCallNames.delete(oldSessionId);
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
          social.silentTurns.delete(oldSessionId);
          social.exitingSessions.delete(oldSessionId);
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
          // 归档只隐藏会话，不终止 DSH 侧排队的工作；先清队列并取消当前回合。
          try { await withTimeout(api.stopSessionWork(oldSessionId), DSH_CONTROL_TIMEOUT_MS, 'stopSessionWork'); }
          catch (error) { log(`⚠️ 停止旧会话失败 ${key}：${error?.message ?? error}；请在 DSH 检查旧任务`); }
          try { await withTimeout(api.workspace.archiveSession({ sessionId: oldSessionId }), DSH_CONTROL_TIMEOUT_MS, 'archiveSession'); } catch { /* 可忽略：清理失败不影响主流程 */ }
          log(`控制台：已清除会话上下文 ${key}（旧会话 ${oldSessionId} 已停止并归档）`);
          sendJson({ ok: true, key, archived: oldSessionId });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/workspace/reset') {
          __ctx.sessionEpoch++;
          let archivedCount = 0;
          let stoppedCount = 0;
          try {
            // 新版 DSH 不再提供 workspace.list；改为扫描本桥接创建的会话目录并归档。
            // 只处理 cwd 位于 qq-bridge state/ 下的根会话；子代理会话由父会话管理，不能误归档。
            const list = unwrap(await withTimeout(api.sessions.list({}), DSH_CONTROL_TIMEOUT_MS, 'sessions.list'), 'session.list');
            const stateDir = path.resolve(STATE_DIR);
            const statePrefix = path.normalize(stateDir + path.sep);
            const normPath = (p) => path.normalize(String(p ?? '').replace(/\//g, path.sep));
            const isUnderState = (cwd) => process.platform === 'win32'
              ? cwd.toLowerCase().startsWith(statePrefix.toLowerCase())
              : cwd.startsWith(statePrefix);
            for (const item of list.items ?? []) {
              if (item.origin === 'subagent' || item.parentSessionId) continue;
              const cwd = normPath(item.cwd);
              if (isUnderState(cwd)) {
                // 归档只隐藏会话；必须先把 DSH 侧排队的工作清掉并取消当前回合。
                try { await withTimeout(api.stopSessionWork(item.sessionId), DSH_CONTROL_TIMEOUT_MS, 'stopSessionWork'); stoppedCount += 1; }
                catch (error) { log(`⚠️ 停止旧会话失败 ${item.sessionId}：${error?.message ?? error}；请在 DSH 检查旧任务`); }
                try { await withTimeout(api.workspace.archiveSession({ sessionId: item.sessionId }), DSH_CONTROL_TIMEOUT_MS, 'archiveSession'); archivedCount += 1; } catch { /* 可忽略：兜底失败不影响主流程 */ }
              }
            }
          } catch { /* 可忽略：兜底失败不影响主流程 */ }
          for (const entry of pending.values()) {
            clearTimeout(entry.timer);
            cancelPendingEntry(entry).catch(() => {});
          }
          pending.clear();
          queued.clear();
          queuedHintAt.clear();
          sessionPromises.clear();
          drainAllPromptQueues('工作区已清空');
          social.states.clear();
          social.recentMessages.clear();
          messageMediaStore.clear();
          seenForwardIds.clear();
          social.pendingSummaries.clear();
          social.silentContext.clear();
          social.silentTurns.clear();
          social.exitingSessions.clear();
          slangWindows.clear();
          slangExtractionCooldowns.clear();
          slangSubmitTimes.clear();
          cancelAllSocialTimers();
          clearAllSocialV2Timers();
          // 清空工作区 = 所有会话连同 token 一起作废，两张表整体清掉（比逐会话摘除更不容易漏）。
          socialV2.conversations.clear();
          CONVERSATION_TOKENS.clear();
          KNOWN_AGENT_TOKENS.clear();
          // 内部调度令牌不属于任何 QQ 会话，清空工作区**不吊销**它（插件可能正拿着它给待办
          // 收尾）；但它必须回到脱敏集合，否则模型把这段提示词复述到 QQ 时就不再被抹掉。
          if (currentOperatorToken()) KNOWN_AGENT_TOKENS.add(__ctx.operatorToken.value);
          saveSocialV2State();
          __ctx.state.sessions = {};
          __ctx.state.sessionPolicies = {};
          reverse.clear();
          collectors.clear();
          sendToolSucceededSessions.clear();
          pendingSendToolCalls.clear();
          v2TurnStartAt.clear();
          toolCallNames.clear();
          saveState();
          try { fs.writeFileSync(ACTIVITY_LOG, ''); } catch { /* 留证：写入兜底失败 */ console.error('[bridge] 写入兜底失败（已忽略，不影响主流程）'); }
          log(`控制台：已清空 QQ 聊天工作区（停止 ${stoppedCount} 个、归档 ${archivedCount} 个会话，映射与活动日志已清空）`);
          sendJson({ ok: true, archivedCount, stoppedCount });
          return;
        }
        // ── 重启桥接（守护模式下 5 秒后自动拉起） ──────────────────────────────
        if (req.method === 'POST' && url.pathname === '/api/restart') {
          sendJson({ ok: true, message: '正在重启桥接（若由守护窗口启动，5 秒后自动恢复）…' });
          setTimeout(() => {
            log('控制台：重启桥接');
            // 退出前落盘：SIGINT/SIGTERM 的收尾路径会 saveState()/saveSocialV2State()，
            // 而重启这条路径以前直接 process.exit，500ms 窗口内改动的唤醒配置/计数器会丢。
            try { saveState(); } catch (error) { log('重启前保存会话映射失败:', error?.message ?? error); }
            try { saveSocialV2State(); } catch (error) { log('重启前保存二代会话状态失败:', error?.message ?? error); }
            releaseLock();
            process.exit(0);
          }, 500);
          return;
        }
        // ── 记忆卡容量告警：只私聊管理员本人，不发群、不接受任意收件人 ──────────
        if (req.method === 'POST' && url.pathname === '/api/memory-card/notify') {
          const body = JSON.parse(await readBody() || '{}');
          if (!cfg.ownerQQ) { sendJson({ ok: false, error: '未配置管理员 QQ（ownerQQ）' }, 400); return; }
          const level = Math.max(1, Math.min(3, Number(body.level) || 1));
          const now = Date.now();
          if ((memoryCardNotifyAt.get(level) ?? 0) + 10 * 60 * 1000 > now) {
            sendJson({ ok: true, skipped: 'cooldown' });
            return;
          }
          const percent = Math.max(0, Math.min(999, Number(body.percent) || 0));
          const chars = Math.max(0, Math.min(10_000_000, Number(body.chars) || 0));
          const maxChars = Math.max(0, Math.min(10_000_000, Number(body.maxChars) || 0));
          const message = `【记忆卡】容量已到 ${percent}%（${chars}/${maxChars} 字）。该压缩了：打开 DSH → 设置 → Stellar → 记忆。`;
          try {
            await withTimeout(bot.sendPrivateMessage(Number(cfg.ownerQQ), text(escapeCqText(message))), SEND_TIMEOUT_MS, '记忆卡告警私聊');
            memoryCardNotifyAt.set(level, now);
            log(`已私聊管理员记忆卡容量告警（${percent}%）`);
            auditOwner('memory.alert', {
              actor: { id: String(cfg.ownerQQ), isOwner: true },
              rule: 'ownerQQ',
              decision: 'allow',
              ref: { level, percent },
            });
            sendJson({ ok: true });
          } catch (error) {
            sendJson({ ok: false, error: `发送失败：${error?.message ?? error}` }, 502);
          }
          return;
        }
        sendJson({ ok: false, error: 'not found' }, 404);
      } catch (error) {
        const status = Number(error?.statusCode) || 500;
        sendJson({ ok: false, error: error?.message ?? String(error) }, status);
      }
    });
    server.listen(port, '127.0.0.1', () => {
      log(`本地控制台已启动：http://127.0.0.1:${port}`);
      // ACL 收紧要跑 icacls，可能被系统策略拖到几十秒；必须等控制台端口先监听，
      // 否则 startBridge 的「等端口」会在硬化完成前超时，用户看到假失败。
      Promise.resolve().then(() => {
        try { hardenStateDirAcl(); } catch (error) { log(`state/ 权限收紧异常：${error?.message ?? error}`); }
      });
    });
    // 端口被占用说明已有实例在跑：以 exit 2 退出，守护脚本会识别为"已有实例"而不是无限重启
    server.on('error', (error) => {
      log(`控制台服务错误: ${error?.message ?? error}`);
      if (error?.code === 'EADDRINUSE') {
        console.error(`[bridge] 控制台端口 ${port} 已被占用（可能已有实例在运行），退出。`);
        process.exit(2);
      }
      process.exit(1);
    });
    return server;
  }
}
