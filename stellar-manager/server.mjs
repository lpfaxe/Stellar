/* Stellar 控制台入口：路由 + 启动。业务逻辑都在 lib/ 里。 */
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { pipeFile } from './lib/pipe-file.js'
import { BRIDGE_CFG, CFG_FILE, HOST, PORT } from './lib/paths.js'
import { appendAudit, atomicWriteJson, clampNum, logLine, maskText, readBody, readJson, sendJson } from './lib/util.js'
import { applySecurity, clientIp, crossSite, currentToken, gate, handleLogin, handleLogout, isAuthed, isLoopback, issueLoginCode, lanAddresses, publicV6Addresses, requestScope, requireWrite, rotateToken, securitySnapshot, sessionInfo, setPassphrase, validConsoleToken } from './lib/auth.js'
import { addPrefix, clearPrefixes, isAllowedRemote, readAllow, removePrefix } from './lib/remote-allow.js'
import { actionCleanSnowluma, actionKeepalive, actionQzone, actionReplan, actionStartBridge, actionStartSnowluma, actionStop, applyPatch, buildJsonlLog, buildStatus, invalidateStatus, readLog, statusCacheStats, summarizeConfig } from './lib/status.js'
import { buildCost, buildUsageRanges } from './lib/cost.js'
import { buildCardsManifest } from './lib/cards.js'
import { addMemoryItem, buildLexicon, buildMemory, buildMemoryTiers, buildStickers, clearMemoryTier, memoryItem, queueMemoryForget, updateMemoryItem } from './lib/memory.js'
import { buildAgentState } from './lib/her.js'
import { actionReportRequest, readReports } from './lib/report.js'
import { readTodos, addTodoFromPanel, removeTodoFromPanel } from './lib/todos.js'
import { customTasksSnapshot, saveCustomTask, deleteCustomTask, setCustomTaskEnabled } from './lib/custom-tasks.js'
import { buildDynamics } from './lib/dynamics.js'
import { buildQzonePublic, clearQzoneShots, qzoneShotFile } from './lib/qzone-public.js'
import { biliCoverFile, buildBiliVideos, clearBiliCovers, deleteBiliVideo } from './lib/bili-videos.js'
import { biliLoginSnapshot, cancelBiliLogin, pollBiliLogin, startBiliLogin, verifyBiliLogin } from './lib/bili-login.js'
import { buildDailyTasks } from './lib/daily-tasks.js'
import { buildDailyPlan, saveDailyPlan } from './lib/daily-plan.js'
import { buildVlog, vlogAction, vlogMedia, vlogScript } from './lib/vlog.js'
import { readAccess, saveAccess } from './lib/access.js'
import { buildRemoteLink } from './lib/access-link.js'
import { actOnApproval, readApprovals } from './lib/approvals.js'
import { capabilitiesSnapshot, saveCapabilities } from './lib/capabilities.js'
import { buildTown, townPluginStatus, setTownPluginEnabled, listTownAlbum, townAlbumFile, townAlbumThumb } from './lib/town.js'
import { clearNamedTunnel, ensureTunnel, resumeTunnel, setNamedTunnel, startTunnel, stopTunnel } from './lib/tunnel.js'
import { restartDsh, resumeRestartPolling, reconcileRestartState } from './lib/dsh.js'
import { noteRemoteWrite, remoteWriteDecision } from './lib/remote-restart.js'
import { displayBook } from './lib/contacts.js'
import { ensureContacts, loadAllowPrivate, loadContacts, saveContacts, setContactAllow, syncContacts } from './lib/contacts.js'
import { serveAvatar } from './lib/avatars.js'
import { readChatAudit, readOutbox, readPendingOutbox, seedOutboxFromToolCalls } from './lib/outbox.js'
import { contactIndex, nameForKey, relationFor } from './lib/people.js'
import { flushBridgeOutbox, readTaskState, sendOwnerCommand, setPaused, wakeOwner } from './lib/task.js'
import { readRunMode, saveRunMode } from './lib/run-mode.js'
import { powerStatus, savePowerPlan, sleepNow } from './lib/power-plan.js'
import { moodPanelSnapshot, resetMoodNow, saveMoodPanelConfig } from './lib/mood.js'
import { buildWebImages, clearWebImages, deleteWebImage, webImageFile } from './lib/web-images.js'
import { deleteFile as deleteCabinetFile, filePath as cabinetFilePath, listFiles as listCabinetFiles, saveFile as saveCabinetFile, saveStream as saveCabinetStream } from './lib/files.js'
import { readVoicePanel, restoreVoicePanel, saveVoicePanel } from './lib/voice-style.js'
import { readTypingWatch, typingHeadline } from './lib/typing-watch.js'
import { buildMemoryDb, clearZoneNotes, deleteFact, deleteZoneNote, feedbackRetrieval, forgetMemory, listFacts, listFragments, listProfiles, listStyleRefs, listTopics, listZoneNotes, readRetrievals, readTopicDetail, requestMemoryJob, runMemoryJob, saveFact, saveProfile, saveScene, setMemoryTier, setStyleRefEnabled } from './lib/memory-db.js'
import { autoBackupStatus, backupInfo, createBackup, deleteBackup, listBackups, restoreBackup, runAutoBackupIfDue, setAutoBackup } from './lib/backup.js'
import { buildContextBudget } from './lib/context-budget.js'
import { listNotes, readNote } from './lib/notepad.js'
import { buildToolHealth } from './lib/tool-health.js'
import { checkForUpdate } from './lib/update-check.js'
import { MANIFEST, servePublic } from './lib/static.js'
import { logEvent, metricsSnapshot, recordRequest } from './lib/metrics.js'

const server = http.createServer(async (req, res) => {
  try {
    applySecurity(res)
    const url = new URL(req.url, 'http://127.0.0.1')
    const mutating = req.method !== 'GET' && req.method !== 'HEAD'
    // 指标只统计到「写回响应」为止：res.finish 在 sendJson 之后触发，不会拖慢请求。
    // 参数缺失时要用默认值：clampNum(Number(null)=0) 会把「没传」压成最小值，
    // 之前 /api/memory-db/topics 不带 limit 会返回 1 条。这里显式区分「没传」。
    // 注意：必须定义在所有路由之前——原先它在文件后半段，前半段 /api/memory/tiers、
    // /api/lexicon、/api/stickers 先用到它，直接 TDZ 崩（2026-11-14 修）。
    const numParam = (u, key, min, max, dflt) => {
      const raw = u.searchParams.get(key)
      if (raw === null || raw === '') return dflt
      const n = Number(raw)
      if (!Number.isFinite(n)) return dflt
      return Math.max(min, Math.min(max, Math.round(n)))
    }
    const startedHr = process.hrtime.bigint()
    res.on('finish', () => {
      try { recordRequest(url.pathname, res.statusCode, Number(process.hrtime.bigint() - startedHr) / 1e6) } catch {}
    })

    if (url.pathname === '/api/login' && req.method === 'POST') {
      const badLogin = crossSite(req)
      if (badLogin) return sendJson(res, 403, { ok: false, message: badLogin })
      return handleLogin(req, res)
    }
    if (url.pathname === '/api/logout' && req.method === 'POST') {
      const badLogout = crossSite(req)
      if (badLogout) return sendJson(res, 403, { ok: false, message: badLogout })
      return handleLogout(req, res)
    }
    if (url.pathname === '/manifest.webmanifest') {
      res.writeHead(200, { 'content-type': 'application/manifest+json; charset=utf-8', 'cache-control': 'no-store' })
      return res.end(JSON.stringify(MANIFEST))
    }
    // 远控地址：只给「本机上的她」或已登录会话问（MCP 进程走回环并携带 ACL 加固的 x-console-token，见 src/panel-link.js）。
    // 回环 + 同源 + 共享令牌/会话三重校验，防止本机低权限进程或其他账户借此签发一次性码并窃取主口令。
    if (url.pathname === '/api/remote-link' && req.method === 'POST') {
      if (requestScope(req) !== 'local') return sendJson(res, 403, { ok: false, code: 'local-only', message: '远控地址只能在本机上取（她跑在同一台电脑上）' })
      const badCross = crossSite(req)
      if (badCross) return sendJson(res, 403, { ok: false, message: badCross })
      if (!isAuthed(req) && !validConsoleToken(req)) {
        return sendJson(res, 401, { ok: false, code: 'unauthorized', message: '需要本机凭据（会话或 x-console-token）才能取远控地址' })
      }
      const body = await readBody(req)
      // 隧道状态也一起带过去：她在外面能不能开，取决于 cloudflared 那条通不通
      // （ensureTunnel 顺手处理「进程没了」「快速隧道被回收」，30 秒节流，不会把这里拖慢）。
      const info = await buildRemoteLink({ code: body && body.code === true, tunnel: ensureTunnel() })
      appendAudit('remote-link', { withCode: Boolean(info && info.login), ip: clientIp(req) })
      return sendJson(res, 200, { ok: true, ...info })
    }
    if (!gate(req, res, url)) return

    // 改数据必须同源；所有 /api/ POST 都过这一关（登录除外，它本来就没凭据）
    if (mutating && url.pathname.startsWith('/api/')) {
      const bad = crossSite(req)
      if (bad) return sendJson(res, 403, { ok: false, message: bad })
      // 写操作可能改配置/停止状态：让缓存立刻失效，前端紧接着的 loadStatus 看到的是新值。
      invalidateStatus()
    }

    if (url.pathname === '/api/status') {
      const s = await buildStatus()
      // 当前这次请求能不能写（公网 IPv6 默认只读，白名单命中才可写）
      const scopeNow2 = requestScope(req)
      s.access = {
        ...s.access,
        scope: scopeNow2,
        remoteAllowed: isAllowedRemote(clientIp(req)),
        // 「重启 DSH」是所有 scope 都能做的唯一写动作（lib/remote-restart.js）；
        // 前端据此决定按钮是可用还是只留一句解释，而不是点了才发现 403。
        canRestartDsh: true,
        remoteActions: ['restart-dsh']
      }
      if (s.access && !isLoopback(req)) {
        // 不能就地改缓存对象，否则下一个本机请求会拿到被清空的 token；非本机一律不泄露主口令任何字符。
        return sendJson(res, 200, { ...s, access: { ...s.access, token: '', localOnly: true } })
      }
      return sendJson(res, 200, s)
    }
    if (url.pathname === '/api/login-code' && req.method === 'POST') {
      if (!isAuthed(req)) return sendJson(res, 401, { ok: false, message: '需要先登录面板才能生成登录链接' })
      const r = issueLoginCode()
      logEvent('login-code', { ip: clientIp(req) })
      appendAudit('login-code', { ip: clientIp(req) })
      return sendJson(res, 200, { ok: true, code: r.code, expiresAt: r.expiresAt, ttlSec: 300 })
    }
    if (url.pathname === '/api/remote-allow') {
      if (req.method === 'GET') {
        return sendJson(res, 200, {
          ok: true,
          prefixes: readAllow().prefixes,
          canManage: isLoopback(req),
          v6: publicV6Addresses().map((a) => ({ name: a.name, address: a.address, block: a.address.split(':').slice(0, 4).join(':') + '::/64' })),
        })
      }
      // 改白名单只能在跑面板的这台电脑上做：远程端就算拿到口令也改不了自己的权限
      if (!isLoopback(req)) return sendJson(res, 403, { ok: false, message: '改远程白名单只能在这台电脑上做' })
      if (!requireWrite(req, res)) return true
      const body = await readBody(req)
      const action = String(body && body.action || 'add')
      let r
      if (action === 'add') r = addPrefix({ cidr: body && body.cidr, label: body && body.label })
      else if (action === 'remove') r = removePrefix(body && body.cidr)
      else if (action === 'clear') r = clearPrefixes()
      else r = { ok: false, message: 'action 只能是 add / remove / clear' }
      logLine('remote-allow ' + action + ' ' + String(body && body.cidr || '') + ' -> ' + (r.ok ? 'ok' : r.message))
      appendAudit('remote-allow-' + action, { cidr: String(body && body.cidr || ''), ok: Boolean(r.ok) })
      return sendJson(res, r.ok ? 200 : 400, r.ok ? { ...r, canManage: true } : r)
    }
    // 2026-12-10 S2-9：公网隧道里的只读会话不该看到本机会话 IP/UA 和爆破失败记录。
    if ((url.pathname === '/api/security' || url.pathname === '/api/metrics') && requestScope(req) === 'public') {
      return sendJson(res, 403, {
        ok: false,
        code: 'readonly-public',
        message: '公网隧道不提供会话明细与登录审计',
        hint: '在本机或同一 WiFi 下打开控制台查看。',
      })
    }
    if (url.pathname === '/api/security') {
      return sendJson(res, 200, {
        loopback: isLoopback(req),
        token: isLoopback(req) ? currentToken() : '',
        sessions: sessionInfo(),
        login: securitySnapshot(),
        rotateSupported: true,
      })
    }
    if (url.pathname === '/api/metrics') {
      return sendJson(res, 200, {
        ...metricsSnapshot(),
        statusCache: statusCacheStats(),
        sessions: sessionInfo(),
        tunnel: process.env.STELLAR_NO_TUNNEL !== '1' && process.env.SURFCORE_NO_TUNNEL !== '1',
      })
    }
    if (url.pathname === '/api/cost') {
      const cost = await buildCost()
      cost.ranges = buildUsageRanges()
      return sendJson(res, 200, cost)
    }
    if (url.pathname === '/api/cards') {
      try {
        return sendJson(res, 200, buildCardsManifest())
      } catch (error) {
        return sendJson(res, 500, {
          ok: false,
          code: 'CARDS_MANIFEST_FAILED',
          error: '卡片清单读取失败：' + String(error?.message ?? error),
          hint: '检查 stellar-manager/public/index.html 与 ~/.dsh/stellar/extensions/registry.json；改完点「重试」',
        })
      }
    }
    if (url.pathname === '/api/agent') return sendJson(res, 200, buildAgentState())
    if (url.pathname === '/api/memory/tiers') return sendJson(res, 200, buildMemoryTiers({
      tier: String(url.searchParams.get('tier') || '').toUpperCase(),
      object: String(url.searchParams.get('object') || ''),
      q: url.searchParams.get('q') || '',
      limit: numParam(url, 'limit', 1, 100, 20),
      offset: numParam(url, 'offset', 0, 100000, 0),
    }))
    if (url.pathname === '/api/memory/item') return sendJson(res, 200, memoryItem(url.searchParams.get('id') || ''))
    if (url.pathname === '/api/memory/forget' && req.method === 'POST') {
      // 删记忆是写操作：公网隧道不给删（审计实测它能排进删除队列）
      if (!requireWrite(req, res)) return
      const body = await readBody(req)
      if (body.confirm !== true) return sendJson(res, 400, { ok: false, code: 'CONFIRM_REQUIRED', message: '要删记忆必须带 confirm:true（二次确认）', error: '要删记忆必须带 confirm:true（二次确认）', hint: '在记忆页点「忘记」会带上确认；不要直接调接口。' })
      if (!body.id) return sendJson(res, 400, { ok: false, code: 'MEMORY_ID_REQUIRED', message: '缺少 id', error: '缺少 id', hint: '刷新记忆页后重试。' })
      try {
        return sendJson(res, 200, await queueMemoryForget(body.id))
      } catch (e) {
        const code = (e && e.code) || 'MEMORY_FORGET_FAILED'
        appendAudit('memory-forget-rejected', { id: String(body.id || ''), by: clientIp(req), code, error: String(e && e.message || e) })
        return sendJson(res, code === 'PLUGIN_SOURCE_UNAVAILABLE' ? 503 : 400, {
          ok: false,
          code,
          message: String(e && e.message || e),
          error: String(e && e.message || e),
          hint: (e && e.hint) || '刷新记忆页后重试；如果一直失败，把控制台日志发主人。'
        })
      }
    }
    if (url.pathname === '/api/lexicon') return sendJson(res, 200, buildLexicon({
      q: url.searchParams.get('q') || '',
      limit: numParam(url, 'limit', 1, 100, 20),
      offset: numParam(url, 'offset', 0, 100000, 0),
    }))
    if (url.pathname === '/api/stickers') return sendJson(res, 200, buildStickers({
      q: url.searchParams.get('q') || '',
      limit: clampNum(url.searchParams.get('limit'), 1, 200, 24),
      offset: numParam(url, 'offset', 0, 100000, 0),
    }))
    if (url.pathname === '/api/logs/jsonl') return sendJson(res, 200, buildJsonlLog({
      name: url.searchParams.get('name') || 'toolcalls',
      type: url.searchParams.get('type') || '',
      q: url.searchParams.get('q') || '',
      limit: clampNum(url.searchParams.get('limit'), 1, 200, 50),
      offset: numParam(url, 'offset', 0, 100000, 0),
    }))
    if (url.pathname === '/api/memory') return sendJson(res, 200, buildMemory())
    if (url.pathname === '/api/reports') return sendJson(res, 200, { items: readReports(clampNum(url.searchParams.get('days'), 1, 365, 30)) })
    if (url.pathname === '/api/todos') return sendJson(res, 200, { ...readTodos(), canWrite: requestScope(req) !== 'public' })
    // 「对方正在输入」观测（2026-11-25）：只读桥接写的 state/typing-log.jsonl，7 天滚动。
    // 她没有任何工具能写这个文件；面板也不写，因此没有第二份真相。
    if (url.pathname === '/api/typing-watch') {
      try {
        const data = await readTypingWatch()
        return sendJson(res, 200, { ...data, headline: typingHeadline(data) })
      } catch (e) {
        return sendJson(res, 200, { ok: false, message: '读观测日志失败：' + (e && e.message ? e.message : String(e)) })
      }
    }
    // 控制台代她加 / 删待办：写的是她调度器正在读的那份 todos.json，下一分钟就按新表跑
    if (url.pathname === '/api/todo-add' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      try {
        const body = await readBody(req)
        const row = addTodoFromPanel(body)
        appendAudit('todo-add', { id: row?.id, dueAt: row?.dueAt, targetKey: row?.targetKey, by: clientIp(req) })
        logLine('todo add #' + (row?.id || '?') + ' ' + String(row?.text || '').slice(0, 40))
        return sendJson(res, 200, { ok: true, item: row, todos: readTodos() })
      } catch (e) {
        const message = String(e && e.message || e)
        appendAudit('todo-add-rejected', { by: clientIp(req), error: message })
        return sendJson(res, 400, { ok: false, message })
      }
    }
    if (url.pathname === '/api/todo-delete' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      try {
        const body = await readBody(req)
        const row = removeTodoFromPanel(body.id)
        appendAudit('todo-delete', { id: row?.id, text: String(row?.text || '').slice(0, 60), by: clientIp(req) })
        logLine('todo delete #' + (row?.id || '?'))
        return sendJson(res, 200, { ok: true, item: row, todos: readTodos() })
      } catch (e) {
        const message = String(e && e.message || e)
        appendAudit('todo-delete-rejected', { by: clientIp(req), error: message })
        return sendJson(res, 400, { ok: false, message })
      }
    }
    // 自定义任务：主人排「每天/每周几/一次性的某件事」，写 state/custom-tasks.json，
    // 调度器下一分钟按新表跑；到点叫醒她去做（不是提醒谁）。
    if (url.pathname === '/api/custom-tasks') return sendJson(res, 200, { ...customTasksSnapshot(), canWrite: requestScope(req) !== 'public' })
    if (url.pathname === '/api/custom-task-save' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      try {
        const body = await readBody(req)
        const out = saveCustomTask(body)
        appendAudit('custom-task-save', { id: out.item?.id, kind: out.item?.schedule?.kind, time: out.item?.schedule?.time, by: clientIp(req) })
        logLine('custom-task save #' + (out.item?.id || '?') + ' ' + String(out.item?.text || '').slice(0, 40))
        return sendJson(res, 200, { ok: true, item: out.item, tasks: out.tasks })
      } catch (e) {
        const message = String(e && e.message || e)
        appendAudit('custom-task-save-rejected', { by: clientIp(req), error: message })
        return sendJson(res, 400, { ok: false, code: 'INVALID_ARGUMENT', message, hint: '检查写法：时间用 HH:MM；每周任务至少选一天；一次性任务要选未来的日期。' })
      }
    }
    if (url.pathname === '/api/custom-task-delete' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      try {
        const body = await readBody(req)
        const out = deleteCustomTask(body.id)
        appendAudit('custom-task-delete', { id: String(body.id || ''), by: clientIp(req) })
        logLine('custom-task delete #' + String(body.id || '?'))
        return sendJson(res, 200, { ok: true, tasks: out.tasks })
      } catch (e) {
        const message = String(e && e.message || e)
        appendAudit('custom-task-delete-rejected', { by: clientIp(req), error: message })
        return sendJson(res, 400, { ok: false, code: 'NOT_FOUND', message, hint: '刷新列表后确认这条任务还在不在。' })
      }
    }
    if (url.pathname === '/api/custom-task-toggle' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      try {
        const body = await readBody(req)
        const out = setCustomTaskEnabled(body.id, body.enabled === true)
        appendAudit('custom-task-toggle', { id: String(body.id || ''), enabled: body.enabled === true, by: clientIp(req) })
        return sendJson(res, 200, { ok: true, tasks: out.tasks })
      } catch (e) {
        const message = String(e && e.message || e)
        appendAudit('custom-task-toggle-rejected', { by: clientIp(req), error: message })
        return sendJson(res, 400, { ok: false, code: 'INVALID_ARGUMENT', message, hint: '刷新列表后重试；任务可能已经被删掉了。' })
      }
    }
    if (url.pathname === '/api/dynamics') return sendJson(res, 200, buildDynamics(clampNum(url.searchParams.get('limit'), 1, 50, 12)))
    // 她今天的任务清单：只读汇总（看视频/刷动态/说说/三连/日报/搭话/记忆……）
    if (url.pathname === '/api/daily-tasks') return sendJson(res, 200, buildDailyTasks())
    // 她每天做什么：可改的每日任务开关与数量（写 bili.config.json / 仓库 config.json）
    if (url.pathname === '/api/daily-plan' && req.method === 'GET') return sendJson(res, 200, buildDailyPlan())
    // 她的心情（影子模式）：只读 state/mood.json，画曲线；不注入提示词。
    if (url.pathname === '/api/mood' && req.method === 'GET') {
      const snap = moodPanelSnapshot()
      return sendJson(res, 200, { ...snap, canWrite: requestScope(req) !== 'public' })
    }
    if (url.pathname === '/api/mood-save' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      try {
        const body = await readBody(req)
        const out = saveMoodPanelConfig(body)
        appendAudit('mood-save', { by: clientIp(req), keys: Object.keys(body || {}).slice(0, 8) })
        logLine('mood save: ' + Object.keys(body || {}).slice(0, 8).join(','))
        return sendJson(res, 200, out)
      } catch (e) {
        const message = String((e && e.message) || e)
        appendAudit('mood-save-rejected', { by: clientIp(req), error: message })
        return sendJson(res, 400, {
          ok: false,
          code: 'INVALID_ARGUMENT',
          message,
          hint: '检查数值范围：基线 0.2–0.9，负面半衰期 10–240 分钟，每日负面上限 0–8。'
        })
      }
    }
    if (url.pathname === '/api/mood-reset' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      try {
        const out = resetMoodNow()
        appendAudit('mood-reset', { by: clientIp(req) })
        return sendJson(res, 200, out)
      } catch (e) {
        return sendJson(res, 400, {
          ok: false,
          code: 'WRITE_FAILED',
          message: String((e && e.message) || e),
          hint: '确认 %USERPROFILE%\\.dsh\\stellar\\state 可写，再点一次。'
        })
      }
    }
    // 今天刷的公开动态（好友爱看）：数据来自 qzone.mjs 写的 state/qzone-public-day.json
    if (url.pathname === '/api/qzone-public') return sendJson(res, 200, buildQzonePublic())
    // 头像同源代理：/api/avatar?uin=<QQ>|?gid=<群号>（lib/avatars.js）。
    // 为什么不让浏览器直连 qlogo：广告拦截/代理/证书会把 <img> 静默拦掉，只剩一个黑圈。
    if (url.pathname === '/api/avatar' && req.method === 'GET') return serveAvatar(req, res, url)
    // 她看动态时截下来的图（只服务 state/qzone-public-shots/<今天>/ 里真实存在的文件）
    if (url.pathname === '/api/qzone-public/shot') {
      const hit = qzoneShotFile(new Date().toLocaleDateString('sv-SE'), url.searchParams.get('name') || '')
      if (!hit) return sendJson(res, 404, { ok: false, message: '这张截图已经不在了（每天清空）' })
      const type = /\.png$/i.test(hit) ? 'image/png' : (/\.webp$/i.test(hit) ? 'image/webp' : (/\.gif$/i.test(hit) ? 'image/gif' : 'image/jpeg'))
      const stat = fs.statSync(hit)
      res.writeHead(200, { 'content-type': type, 'content-length': stat.size, 'cache-control': 'no-store' })
      return pipeFile(res, hit)
    }
    // 今天刷的 B站视频：观看历史（文字）+ 今日图片池里的封面
    if (url.pathname === '/api/bili-videos') return sendJson(res, 200, buildBiliVideos({ day: url.searchParams.get('day') || undefined }))
    if (url.pathname === '/api/bili-videos/cover') {
      const hit = biliCoverFile(new Date().toLocaleDateString('sv-SE'), url.searchParams.get('name') || '')
      if (!hit) return sendJson(res, 404, { ok: false, message: '封面已经清掉了（每天清空，文字还在）' })
      const type = /\.png$/i.test(hit) ? 'image/png' : (/\.webp$/i.test(hit) ? 'image/webp' : (/\.gif$/i.test(hit) ? 'image/gif' : 'image/jpeg'))
      const stat = fs.statSync(hit)
      res.writeHead(200, { 'content-type': type, 'content-length': stat.size, 'cache-control': 'no-store' })
      return pipeFile(res, hit)
    }
    // ── B站 登录：控制台扫码，账号状态常显（2026-12-02）─────────────────────
    // 不代理 DSH 的 /dsh-stellar/api（那条要 DSH 鉴权）；面板进程直接复用插件模块。
    if (url.pathname === '/api/bili-login' && req.method === 'GET') {
      return sendJson(res, 200, { ...biliLoginSnapshot(), canWrite: requestScope(req) !== 'public' })
    }
    if (url.pathname === '/api/bili-login/verify' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      try {
        const verify = await verifyBiliLogin({ force: true })
        appendAudit('bili-login-verify', { ok: verify.ok === true, code: verify.code || '', by: clientIp(req) })
        return sendJson(res, 200, { ...biliLoginSnapshot(), verify })
      } catch (e) {
        appendAudit('bili-login-verify-rejected', { by: clientIp(req), ok: false })
        return sendJson(res, 503, { ok: false, message: '核查失败：' + String(e && e.message || e).slice(0, 160) })
      }
    }
    if (url.pathname === '/api/bili-login/start' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      try {
        const qr = await startBiliLogin()
        appendAudit('bili-login-start', { by: clientIp(req), ok: true })
        logLine('bili-login start ok')
        return sendJson(res, 200, qr)
      } catch (e) {
        appendAudit('bili-login-start-rejected', { by: clientIp(req), ok: false })
        logLine('bili-login start failed')
        return sendJson(res, 503, { ok: false, message: '二维码还没出来：' + String(e && e.message || e).slice(0, 160) })
      }
    }
    if (url.pathname === '/api/bili-login/poll' && req.method === 'GET') {
      try {
        return sendJson(res, 200, await pollBiliLogin(url.searchParams.get('id') || ''))
      } catch (e) {
        return sendJson(res, 200, { ok: false, status: 'failed', error: String(e && e.message || e).slice(0, 160) })
      }
    }
    if (url.pathname === '/api/bili-login/cancel' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      try {
        const body = await readBody(req)
        return sendJson(res, 200, cancelBiliLogin(body.id))
      } catch (e) {
        return sendJson(res, 400, { ok: false, message: String(e && e.message || e).slice(0, 160) })
      }
    }
    // ── 每日 vlog（2026-11-10）：队列 + 花费 + 成片预览 ────────────────────
    if (url.pathname === '/api/vlog') return sendJson(res, 200, { ...buildVlog({ limit: clampNum(url.searchParams.get('limit'), 1, 50, 20) }), scope: requestScope(req) })
    if (url.pathname === '/api/vlog/script') return sendJson(res, 200, { ok: true, script: vlogScript(url.searchParams.get('date') || '') })
    if (url.pathname === '/api/vlog/media' || url.pathname === '/api/vlog/cover') {
      const kind = url.pathname.endsWith('/cover') ? 'cover' : 'video'
      const hit = vlogMedia(url.searchParams.get('id') || '', kind)
      if (!hit) return sendJson(res, 404, { ok: false, message: '找不到这个文件（可能还没渲染完）' })
      const type = kind === 'cover' ? (/.png$/i.test(hit.file) ? 'image/png' : 'image/jpeg') : 'video/mp4'
      const stat = fs.statSync(hit.file)
      const range = String(req.headers.range || '')
      // 支持 Range：手机上的 <video> 拖动进度条会带 Range，不回 206 就只能从头播
      const m = /^bytes=(\d*)-(\d*)$/.exec(range)
      if (m) {
        const start = m[1] ? Number(m[1]) : 0
        const end = m[2] ? Math.min(Number(m[2]), stat.size - 1) : stat.size - 1
        if (start >= stat.size || end < start) { res.writeHead(416, { 'content-range': 'bytes */' + stat.size }); return res.end() }
        res.writeHead(206, { 'content-type': type, 'content-length': end - start + 1, 'content-range': 'bytes ' + start + '-' + end + '/' + stat.size, 'accept-ranges': 'bytes', 'cache-control': 'no-store' })
        return pipeFile(res, hit.file, { start, end })
      }
      res.writeHead(200, { 'content-type': type, 'content-length': stat.size, 'accept-ranges': 'bytes', 'cache-control': 'no-store' })
      return pipeFile(res, hit.file)
    }
    if (url.pathname === '/api/vlog/action' && req.method === 'POST') {
      const body = await readBody(req)
      const action = String(body.action || '')
      // 公网隧道只放行审批类动作（发布/驳回/重试/叫她处理）；改文案、标完成属于写数据，必须本机或局域网
      if (!['publish', 'reject', 'retry', 'manual', 'fix-request'].includes(action) && !requireWrite(req, res)) return
      try {
        const r = await vlogAction(body)
        appendAudit('vlog-action', { action, id: String(body.id || ''), by: clientIp(req), ok: r.ok })
        logEvent('vlog-' + action, { id: String(body.id || ''), ok: r.ok })
        logLine('vlog ' + action + ' ' + String(body.id || '') + ' -> ' + (r.ok ? 'ok' : 'fail'))
        invalidateStatus()
        return sendJson(res, r.ok ? 200 : 400, r)
      } catch (e) {
        appendAudit('vlog-action-rejected', { action, by: clientIp(req), error: String(e && e.message || e) })
        return sendJson(res, 400, { ok: false, message: String(e && e.message || e) })
      }
    }
    if (url.pathname === '/api/logs') return sendJson(res, 200, { name: url.searchParams.get('name') || 'keepalive', text: readLog(url.searchParams.get('name') || 'keepalive', clampNum(url.searchParams.get('lines'), 20, 2000, 200)) })
    if (url.pathname === '/api/config' && req.method === 'GET') return sendJson(res, 200, summarizeConfig(readJson(CFG_FILE, {})))
    if (url.pathname === '/api/config' && req.method === 'POST') {
      // 公网隧道只读：配置写入必须本机或同一 WiFi（owner 2026-11-10 审计发现）
      if (!requireWrite(req, res)) return
      const body = await readBody(req)
      // 并发保护（owner 2026-11-09 选择「刷新」）：页面读到的 mtime 和磁盘不一致就不写，让主人刷新重来。
      const baseMtime = Number(body && body.__baseMtime) || 0
      const force = body && body.__force === true
      let currentMtime = 0
      try { currentMtime = fs.statSync(CFG_FILE).mtimeMs } catch {}
      if (baseMtime && currentMtime && !force && Math.abs(currentMtime - baseMtime) > 50) {
        appendAudit('config-conflict', { at: currentMtime, base: baseMtime })
        return sendJson(res, 409, {
          ok: false,
          code: 'config-conflict',
          message: '配置刚被别处改过（可能是桥接或另一个页面），这次没有写入。刷新页面再保存即可。',
          mtime: currentMtime,
        })
      }
      const patch = { ...(body || {}) }
      delete patch.__baseMtime
      delete patch.__force
      const cfg = applyPatch(readJson(CFG_FILE, {}), patch)
      atomicWriteJson(CFG_FILE, cfg)
      let nextMtime = 0
      try { nextMtime = fs.statSync(CFG_FILE).mtimeMs } catch {}
      logLine('config patched')
      appendAudit('config-patch', { keys: Object.keys(patch || {}) })
      return sendJson(res, 200, { ok: true, config: summarizeConfig(cfg), mtime: nextMtime })
    }
    // ── 说话方式（「鱼八股」，2026-11-22）：她每轮唤醒都会看到的那段话，由主人在这里改 ──
    //    数据落 <DSH_HOME>/stellar/state/voice-style.json，桥接每轮读一次（改完下一轮生效，不用重启）。
    //    写盘只能走这里：她没有任何写配置的工具，群友诱导不了她改自己的说话方式。
    if (url.pathname === '/api/voice-style' && req.method === 'GET') {
      return sendJson(res, 200, await readVoicePanel())
    }
    if (url.pathname === '/api/voice-style' && req.method === 'POST') {
      // 公网隧道只读：改她说话的方式算改配置，必须本机或同一 WiFi
      if (!requireWrite(req, res)) return
      const bad = crossSite(req)
      if (bad) return sendJson(res, 403, { ok: false, message: bad })
      const body = await readBody(req)
      const r = await saveVoicePanel(body || {})
      const st = r.style || (body && typeof body === 'object' ? body : {}) || {}
      appendAudit('voice-style-save', {
        ok: r.ok,
        enabled: st.enabled !== false,
        stats: st.stats !== false,
        principles: Array.isArray(st.principles) ? st.principles.length : 0,
        entries: Array.isArray(st.entries) ? st.entries.length : 0,
      })
      logLine('voice-style save ' + (r.ok ? 'ok' : 'rejected'))
      return sendJson(res, r.ok ? 200 : 400, r)
    }
    if (url.pathname === '/api/voice-style/restore' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const bad = crossSite(req)
      if (bad) return sendJson(res, 403, { ok: false, message: bad })
      const r = await restoreVoicePanel()
      appendAudit('voice-style-restore', { ok: r.ok, restored: String(r.restored || '') })
      logLine('voice-style restore ' + (r.ok ? 'ok' : 'rejected'))
      return sendJson(res, r.ok ? 200 : 400, r)
    }
    // ── 鱼缸小镇：只读看她的日子（在线状态/三天事件/印象/每天一句/今天动过几次）──
    //    写操作不在这里：进不进镇是能力开关 town.enabled，走 /api/capabilities。
    if (url.pathname === '/api/town' && req.method === 'GET') {
      const scope = requestScope(req)
      // 「进不进镇」就是能力开关 town.enabled：这里只把它的当前值和 mtime 带回去，
      // 真正写盘仍走 /api/capabilities（那边有 baseMtime 冲突检测与审计）。
      const caps = capabilitiesSnapshot()
      let townCap = null
      for (const g of caps.groups || []) for (const it of g.items || []) if (it.id === 'town') townCap = it
      const data = buildTown()
      // 现场探一次（读文件，几毫秒）：快照里的那份是采集那会儿的，可能已经过时。
      const plugin = (await townPluginStatus()) || (data.snapshot && data.snapshot.plugin) || null
      return sendJson(res, 200, {
        ...data,
        plugin,
        // 开关显示的是「她到底进不进镇」：我们这一半开着，或者插件那条鱼正挂着长轮询，都算进。
        cap: {
          enabled: (townCap ? townCap.enabled !== false : false) || Boolean(plugin && plugin.takesTurns),
          mtime: caps.mtime,
          ours: townCap ? townCap.enabled !== false : false,
          plugin: Boolean(plugin && plugin.takesTurns),
        },
        scope,
        canWrite: scope !== 'public',
      })
    }

    // ── 小镇相册（2026-11-22）：她拍的照片/请人画的画，调度器镜像到 state/town/album/ ──
    //    可见性：本机 → 原图；局域网 → 只能拿缩略图；公网 → 一律不给（她的照片，不在隧道上摊）。
    if (url.pathname === '/api/town/album' && req.method === 'GET') {
      const scope = requestScope(req)
      if (scope === 'public') {
        return sendJson(res, 403, { ok: false, code: 'readonly-public', message: '小镇相册只在本机或同一 WiFi 下看' })
      }
      const data = listTownAlbum()
      return sendJson(res, 200, {
        ...data,
        scope,
        canSeeOriginal: scope === 'local',
        canWrite: scope !== 'public',
      })
    }
    if (url.pathname === '/api/town/album/file') {
      const scope = requestScope(req)
      if (scope === 'public') return sendJson(res, 403, { ok: false, code: 'readonly-public', message: '小镇相册只在本机或同一 WiFi 下看' })
      const name = String(url.searchParams.get('name') || '')
      const wantThumb = String(url.searchParams.get('thumb') || '') === '1'
      const file = scope === 'local' && !wantThumb ? townAlbumFile(name) : townAlbumThumb(name)
      if (!file) return sendJson(res, 404, { ok: false, message: scope === 'local' ? '这张照片已经不在了（相册按 60 张 / 120MB 轮换）' : '这张还没有缩略图，原图只在本机看' })
      const type = /\.png$/i.test(file) ? 'image/png' : (/\.webp$/i.test(file) ? 'image/webp' : (/\.gif$/i.test(file) ? 'image/gif' : 'image/jpeg'))
      const stat = fs.statSync(file)
      res.writeHead(200, { 'content-type': type, 'content-length': stat.size, 'cache-control': 'no-store' })
      return pipeFile(res, file)
    }

    // ── 她的能力：一组真实生效的开关（写 bili.config.json，调度器/MCP 下轮就生效）──
    if (url.pathname === '/api/capabilities' && req.method === 'GET') {
      const scope = requestScope(req)
      return sendJson(res, 200, { ...capabilitiesSnapshot(), scope, canWrite: scope !== 'public' })
    }
    if (url.pathname === '/api/capabilities' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const body = await readBody(req)
      const baseMtime = Number(body && body.__baseMtime) || 0
      const force = body && body.__force === true
      let currentMtime = 0
      try { currentMtime = fs.statSync(CFG_FILE).mtimeMs } catch {}
      if (baseMtime && currentMtime && !force && Math.abs(currentMtime - baseMtime) > 50) {
        appendAudit('capability-conflict', { at: currentMtime, base: baseMtime })
        return sendJson(res, 409, {
          ok: false,
          code: 'config-conflict',
          message: '配置刚被别处改过，这次没有写入。刷新页面再保存即可。',
          mtime: currentMtime,
        })
      }
      try {
        const r = saveCapabilities(body.updates)
        appendAudit('capability-save', { by: clientIp(req), updated: r.updated })
        logEvent('capability-save', { by: clientIp(req), count: r.updated.length })
        logLine('capabilities updated: ' + r.updated.map((x) => x.id + '=' + x.enabled).join(','))
        // 「进镇」这个开关要写两处：我们的 town.enabled + 官方插件那条鱼的 enabled。
        // 只写一半没用 —— 插件开着就会自己进镇，我们的关着它照样在里头。
        let plugin = null
        if (body && body.updates && Object.prototype.hasOwnProperty.call(body.updates, 'town')) {
          plugin = await setTownPluginEnabled(Boolean(body.updates.town))
          appendAudit('town-plugin-switch', { on: Boolean(body.updates.town), result: plugin && (plugin.ok ? (plugin.changed ? 'written' : 'same') : 'failed') })
          logLine('town plugin switch -> ' + (plugin && plugin.ok ? (plugin.changed ? 'written' : 'same') : 'skipped/failed'))
        }
        invalidateStatus()
        return sendJson(res, 200, { ...capabilitiesSnapshot(), ...r, ...(plugin ? { plugin } : {}) })
      } catch (e) {
        appendAudit('capability-save-rejected', { by: clientIp(req), error: String(e && e.message || e) })
        return sendJson(res, 400, { ok: false, message: String(e && e.message || e) })
      }
    }
    if (url.pathname === '/api/approvals' && req.method === 'GET') {
      return sendJson(res, 200, readApprovals({ status: url.searchParams.get('status') || '', limit: clampNum(url.searchParams.get('limit'), 1, 100, 30) }))
    }
    // ── 她每天做什么：开关 + 数量（白名单字段，冲突用 409）──
    if (url.pathname === '/api/daily-plan' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const body = await readBody(req)
      const baseMtime = Number(body && body.__baseMtime) || 0
      try {
        const r = saveDailyPlan(body && body.values, baseMtime)
        appendAudit('daily-plan-save', { by: clientIp(req), updated: r.updated, wrote: r.wrote })
        logEvent('daily-plan-save', { by: clientIp(req), count: r.updated })
        logLine('daily plan updated: ' + r.updated + ' fields, wrote ' + r.wrote.join('+'))
        invalidateStatus()
        return sendJson(res, 200, { ...buildDailyPlan(), saved: r })
      } catch (e) {
        const conflict = Boolean(e && e.code === 'plan-conflict')
        appendAudit('daily-plan-save-rejected', { by: clientIp(req), error: String(e && e.message || e) })
        return sendJson(res, conflict ? 409 : 400, { ok: false, code: (e && e.code) || 'plan-invalid', message: String(e && e.message || e) })
      }
    }
    if (url.pathname === '/api/approvals/action' && req.method === 'POST') {
      // 2026-12-10 S2-9：这是批准别人替她执行的写动作，公网只读来源不能点。
      if (!requireWrite(req, res)) return
      const body = await readBody(req)
      const by = 'panel:' + clientIp(req)
      const r = actOnApproval(body.id, body.action, by)
      appendAudit('approval-action', { id: String(body.id || ''), action: String(body.action || ''), by, ok: r.ok, code: r.code || '' })
      logEvent('approval-action', { action: String(body.action || ''), by, ok: r.ok })
      logLine('approval ' + String(body.action || '') + ' ' + String(body.id || '') + ' -> ' + (r.ok ? 'ok' : r.message))
      invalidateStatus()
      return sendJson(res, r.ok ? 200 : 400, r)
    }
    // ── 通讯录（谁能跟她说话 · 人物档案）────────────────────────────────────
    if (url.pathname === '/api/contacts' && req.method === 'GET') {
      await ensureContacts()
      const book = displayBook(loadContacts())
      const scope = requestScope(req)
      return sendJson(res, 200, {
        ok: true,
        ...book,
        scope,
        canWrite: scope !== 'public',
        allowPrivate: loadAllowPrivate(),
        ownerQQ: book.people.find((p) => p.type === 'owner')?.uin || null,
        roles: ['owner', 'friend', 'stranger', 'group']
      })
    }
    if (url.pathname === '/api/contacts/sync' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const r = await syncContacts({ force: true })
      appendAudit('contact-sync', { by: clientIp(req), people: (r.people || []).length, groups: (r.groups || []).length })
      logLine('contacts synced from OneBot')
      return sendJson(res, 200, { ok: true, ...r })
    }
    // 2026-11-11 主人要求：私聊白名单改成从通讯录里点（不再手填 QQ 号）
    if (url.pathname === '/api/contacts/allow' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const body = await readBody(req)
      try {
        const r = await setContactAllow({ uin: body?.uin, allow: body?.allow !== false }, { by: 'panel:' + clientIp(req), source: 'contacts' })
        logEvent('contact-allow', { by: clientIp(req), uin: r.uin, allow: r.allow, changed: r.changed })
        logLine('contacts whitelist ' + (r.allow ? 'add ' : 'remove ') + r.uin + ' (changed=' + r.changed + ')')
        invalidateStatus()
        return sendJson(res, 200, r)
      } catch (e) {
        appendAudit('contact-allow-rejected', { by: clientIp(req), error: String(e && e.message || e) })
        return sendJson(res, e && e.code === 'STATE_LOCK_TIMEOUT' ? 409 : 400, {
          ok: false,
          code: (e && e.code) || 'CONTACT_ALLOW_FAILED',
          message: String(e && e.message || e),
          error: String(e && e.message || e),
          hint: (e && e.hint) || '再点一次；如果一直失败，看控制台日志。'
        })
      }
    }
    if (url.pathname === '/api/contacts' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const body = await readBody(req)
      try {
        const r = await saveContacts(body || {}, { by: 'panel:' + clientIp(req), source: 'panel' })
        logEvent('contact-save', { by: clientIp(req), count: r.diff.length })
        logLine('contacts updated by panel')
        invalidateStatus()
        return sendJson(res, 200, { ...r, book: displayBook(r.book) })
      } catch (e) {
        appendAudit('contact-save-rejected', { by: clientIp(req), error: String(e && e.message || e) })
        return sendJson(res, e && e.code === 'STATE_LOCK_TIMEOUT' ? 409 : 400, {
          ok: false,
          code: (e && e.code) || 'CONTACT_SAVE_FAILED',
          message: String(e && e.message || e),
          error: String(e && e.message || e),
          hint: (e && e.hint) || '再点一次；如果一直失败，看控制台日志。'
        })
      }
    }

    // ── 发件箱 / 查岗审计 ──────────────────────────────────────────────────
    if (url.pathname === '/api/outbox' && req.method === 'GET') {
      seedOutboxFromToolCalls()
      const target = String(url.searchParams.get('target') || '').trim()
      const limit = clampNum(url.searchParams.get('limit'), 1, 200, 50)
      const offset = clampNum(url.searchParams.get('offset'), 0, 100000, 0)
      const owner = String((readJson(BRIDGE_CFG, {}) || {}).ownerQQ || '')
      const data = readOutbox({ target, limit, offset, excludeTarget: target ? '' : owner })
      const index = contactIndex()
      const decorate = (e) => {
        const k = (e.kind === 'group' ? 'group:' : 'private:') + e.target
        return { ...e, name: nameForKey(index, k), relation: relationFor(index, k) }
      }
      return sendJson(res, 200, {
        ok: true,
        ...data,
        items: data.items.map(decorate),
        targets: data.targets.map(decorate),
        pending: readPendingOutbox(),
        audit: readChatAudit({ limit: 30 })
      })
    }
    if (url.pathname === '/api/outbox/flush' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      try {
        const r = await flushBridgeOutbox()
        appendAudit('outbox-flush', { by: clientIp(req), sent: r.sent, left: r.left })
        logLine(`outbox flush: sent=${r.sent} left=${r.left}`)
        return sendJson(res, 200, { ...r, pending: readPendingOutbox() })
      } catch (e) {
        return sendJson(res, 502, { ok: false, message: String(e && e.message || e) })
      }
    }

    // ── 状态控制：强制休眠 / 立即唤醒 / 主人快捷指令 ────────────────────────
    if (url.pathname === '/api/task' && req.method === 'GET') {
      const t = await readTaskState()
      const scope = requestScope(req)
      return sendJson(res, 200, { ...t, ok: true, bridgeOk: t.ok === true, canWrite: scope !== 'public', scope })
    }
    // ── 夜间电源：睡眠 / 唤醒计划（owner 2026-11-27）──────────────────────
    // 只做「整台电脑」的电源计划；停机器人仍走 /api/task/action 的 pause。
    if (url.pathname === '/api/power' && req.method === 'GET') {
      const scope = requestScope(req)
      const data = await powerStatus()
      return sendJson(res, 200, { ...data, canWrite: scope !== 'public', scope })
    }

    // ── 她自己上网找的图：列表 / 原图 / 删一张 / 清空（owner 2026-11-11）──
    // 与 B站封面分开放（状态在 ~/.dsh/stellar/web-images/<日期>/），每天清空但索引留着，
    // 所以控制台能看到「今天她找了什么、删了哪几张」。
    if (url.pathname === '/api/web-images' && req.method === 'GET') {
      const scope = requestScope(req)
      return sendJson(res, 200, { ...buildWebImages(), canWrite: scope !== 'public' })
    }
    if (url.pathname === '/api/web-images/file') {
      const name = String(url.searchParams.get('name') || '')
      const file = webImageFile(name)
      if (!file) return sendJson(res, 404, { ok: false, message: '这张图已经不在了（每天清空）' })
      const type = /\.png$/i.test(file) ? 'image/png' : (/\.webp$/i.test(file) ? 'image/webp' : (/\.gif$/i.test(file) ? 'image/gif' : 'image/jpeg'))
      const stat = fs.statSync(file)
      res.writeHead(200, { 'content-type': type, 'content-length': stat.size, 'cache-control': 'no-store' })
      return pipeFile(res, file)
    }
    if (url.pathname === '/api/web-images/delete' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const body = await readBody(req)
      const by = 'panel:' + clientIp(req)
      try {
        const r = deleteWebImage(String(body.name || ''), { by })
        if (!r.ok) return sendJson(res, 404, r)
        appendAudit('web-image-delete', { name: String(body.name || ''), by })
        logLine('web-image delete ' + String(body.name || ''))
        return sendJson(res, 200, r)
      } catch (e) {
        return sendJson(res, 400, { ok: false, message: String(e && e.message || e) })
      }
    }
    if (url.pathname === '/api/web-images/clear' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const by = 'panel:' + clientIp(req)
      try {
        const r = clearWebImages({ by })
        appendAudit('web-image-clear', { removed: r.removed, by })
        logLine('web-image clear removed=' + r.removed)
        return sendJson(res, 200, r)
      } catch (e) {
        return sendJson(res, 400, { ok: false, message: String(e && e.message || e) })
      }
    }

    // ── 主人的文件柜：她和我聊天要用的文档/图片放一处（owner 2026-11-20）──
    // 目录 ~/.dsh/stellar/files/，跨天保留。她不主动读；需要时用 stellar_file_list 现查、
    // 用 stellar_file_read(path=...) 读单个文件，所以这里不需要往提示词里灌清单。
    if (url.pathname === '/api/files' && req.method === 'GET') {
      const scope = requestScope(req)
      try {
        return sendJson(res, 200, { ...listCabinetFiles(), canWrite: scope !== 'public' })
      } catch (e) {
        return sendJson(res, 500, { ok: false, message: '读取文件柜失败：' + String(e && e.message || e) })
      }
    }
    if (url.pathname === '/api/files/download') {
      const file = cabinetFilePath(url.searchParams.get('name') || '')
      if (!file) return sendJson(res, 404, { ok: false, message: '这个文件已经不在了' })
      const ext = path.extname(file).toLowerCase()
      const TYPE = {
        '.pdf': 'application/pdf',
        '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
        '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8',
        '.zip': 'application/zip',
      }
      const type = TYPE[ext] || 'application/octet-stream'
      const stat = fs.statSync(file)
      const inline = /^image\//.test(type) || /^text\//.test(type) || type === 'application/pdf'
      res.writeHead(200, {
        'content-type': type,
        'content-length': stat.size,
        'cache-control': 'no-store',
        'content-disposition': (inline ? 'inline' : 'attachment') + '; filename*=UTF-8\'\'' + encodeURIComponent(path.basename(file)),
      })
      return pipeFile(res, file)
    }
    if (url.pathname === '/api/files/upload' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const by = 'panel:' + clientIp(req)
      // 大文件走原始字节体（2026-11-20，上限提到 512 MB）：base64 JSON 会把内存翻一倍多，
      // 几百 MB 的文件在面板进程里直接吃满。非 JSON 请求一律按流式收。
      const isJson = /application\/json/i.test(String(req.headers['content-type'] || ''))
      if (!isJson) {
        const name = String(url.searchParams.get('name') || req.headers['x-file-name'] || '')
        try {
          const r = await saveCabinetStream(name, req, { by })
          // 413 不能降级成 400：前端靠状态码决定是「换文件」还是「重试」。
          if (!r.ok) return sendJson(res, Number(r.status) || 400, r)
          appendAudit('file-upload', { name: r.name, bytes: r.bytes, by })
          logLine('file upload ' + r.name + ' (' + r.bytes + ' B)')
          return sendJson(res, 200, r)
        } catch (e) {
          return sendJson(res, Number(e && e.status) || 400, {
            ok: false,
            code: (e && e.code) || 'UPLOAD_FAILED',
            message: String(e && e.message || e),
            error: String(e && e.message || e),
            hint: (e && e.hint) || '重新上传一次；如果一直失败，看控制台日志里的 file upload 段落。'
          })
        }
      }
      try {
        const body = await readJsonBody(req)
        const r = saveCabinetFile(String(body.name || ''), String(body.base64 || ''), { by })
        if (!r.ok) return sendJson(res, Number(r.status) || 400, r)
        appendAudit('file-upload', { name: r.name, bytes: r.bytes, by })
        logLine('file upload ' + r.name + ' (' + r.bytes + ' B)')
        return sendJson(res, 200, r)
      } catch (e) {
        return sendJson(res, Number(e && e.status) || 400, {
          ok: false,
          code: (e && e.code) || 'UPLOAD_FAILED',
          message: String(e && e.message || e),
          error: String(e && e.message || e),
          hint: (e && e.hint) || '重新上传一次；如果一直失败，看控制台日志里的 file upload 段落。'
        })
      }
    }
    if (url.pathname === '/api/files/delete' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const by = 'panel:' + clientIp(req)
      const body = await readBody(req)
      try {
        const r = deleteCabinetFile(String(body.name || ''), { by })
        if (!r.ok) return sendJson(res, 404, r)
        appendAudit('file-delete', { name: r.name, by })
        logLine('file delete ' + r.name)
        return sendJson(res, 200, r)
      } catch (e) {
        return sendJson(res, 400, { ok: false, message: String(e && e.message || e) })
      }
    }
    // ── 新记忆库（SQLite）：概览 / 话题 / 零碎 / 侧写 / 参考库（owner 2026-11-13）──
    // 库文件与桥接共用一份（characters/<角色>/memory/memory.db）；这里只读 + 三个写操作，
    // 判定逻辑全在 stellar/src/memory-db.js 与 memory-worker.js，面板不重写规则。
    if (url.pathname === '/api/memory-db' && req.method === 'GET') {
      const scope = requestScope(req)
      return sendJson(res, 200, { ...buildMemoryDb(), canWrite: scope !== 'public' })
    }
    if (url.pathname === '/api/memory-db/retrievals' && req.method === 'GET') {
      return sendJson(res, 200, readRetrievals({
        limit: numParam(url, 'limit', 1, 200, 30),
        offset: numParam(url, 'offset', 0, 100000, 0),
      }))
    }
    if (url.pathname === '/api/memory-db/retrieval-feedback' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      try {
        const body = await readBody(req)
        const r = feedbackRetrieval({ id: body.id, used: body.used === true })
        if (r.ok) {
          appendAudit('memory-retrieval-feedback', { id: r.id, used: r.used, by: clientIp(req) })
          logLine('memory retrieval feedback #' + r.id + ' used=' + r.used)
        }
        return sendJson(res, r.ok ? 200 : 400, r)
      } catch (e) {
        return sendJson(res, 400, { ok: false, message: String(e && e.message || e) })
      }
    }
    // ── 诊断：唤醒上下文预算 / 记事本只读 / 工具健康（P1）────────────────
    if (url.pathname === '/api/context-budget' && req.method === 'GET') {
      return sendJson(res, 200, buildContextBudget({ limit: numParam(url, 'limit', 5, 500, 120) }))
    }
    if (url.pathname === '/api/notepad' && req.method === 'GET') {
      return sendJson(res, 200, listNotes())
    }
    if (url.pathname === '/api/notepad/note' && req.method === 'GET') {
      return sendJson(res, 200, readNote(url.searchParams.get('id') || ''))
    }
    if (url.pathname === '/api/tool-health' && req.method === 'GET') {
      return sendJson(res, 200, buildToolHealth({ days: numParam(url, 'days', 1, 30, 7), limit: numParam(url, 'limit', 5, 200, 60) }))
    }
    // ── 更新检查（P2，2026-11-30）：只读 GitHub Release，缓存 6 小时；不自动更新 ──
    if (url.pathname === '/api/update-check' && req.method === 'GET') {
      const scope = requestScope(req)
      const force = url.searchParams.get('force') === '1' && scope !== 'public'
      if (force && !requireWrite(req, res)) return
      try {
        const r = await checkForUpdate({ force })
        return sendJson(res, 200, { ...r, canWrite: scope !== 'public' })
      } catch (e) {
        return sendJson(res, 200, { ok: false, current: '', latest: null, outdated: false, error: String(e && e.message || e), canWrite: scope !== 'public' })
      }
    }

    // ── 备份 / 恢复（P0，2026-11-30）────────────────────────────────────
    // 备份是 memory.db 的 VACUUM INTO + notepad 目录复制；恢复是逻辑恢复（不换文件），
    // 因为桥接可能还开着库。恢复必须带 confirm=<备份名>，避免误点。
    if (url.pathname === '/api/backup' && req.method === 'GET') {
      const scope = requestScope(req)
      return sendJson(res, 200, { ...backupInfo(), ...listBackups(), canWrite: scope !== 'public' })
    }
    if (url.pathname === '/api/backup/create' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const body = await readBody(req)
      try {
        const r = createBackup({ by: 'panel:' + clientIp(req), keep: 20 })
        if (!r.ok) return sendJson(res, 400, r)
        appendAudit('backup-create', { name: r.name, bytes: r.bytes, by: clientIp(req) })
        logLine('backup create ' + r.name + ' (' + r.bytes + ' B)')
        return sendJson(res, 200, { ...r, ...backupInfo(), ...listBackups(), canWrite: true })
      } catch (e) {
        return sendJson(res, 500, { ok: false, message: String(e && e.message || e) })
      }
    }
    if (url.pathname === '/api/backup/restore' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const body = await readBody(req)
      const name = String(body.name || '').trim()
      if (!name) return sendJson(res, 400, { ok: false, message: '缺少备份名' })
      if (String(body.confirm || '') !== name) {
        return sendJson(res, 400, { ok: false, message: '要恢复得先确认：confirm 必须等于备份名' })
      }
      try {
        const r = restoreBackup({ name, by: 'panel:' + clientIp(req) })
        if (!r.ok) return sendJson(res, 400, r)
        appendAudit('backup-restore', { name, by: clientIp(req) })
        logLine('backup restore ' + name)
        return sendJson(res, 200, r)
      } catch (e) {
        return sendJson(res, 500, { ok: false, message: String(e && e.message || e) })
      }
    }
    if (url.pathname === '/api/backup/delete' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const body = await readBody(req)
      const name = String(body.name || '').trim()
      if (!name) return sendJson(res, 400, { ok: false, message: '缺少备份名' })
      if (String(body.confirm || '') !== name) {
        return sendJson(res, 400, { ok: false, message: '要删除得先确认：confirm 必须等于备份名' })
      }
      try {
        const r = deleteBackup({ name, by: 'panel:' + clientIp(req) })
        if (!r.ok) return sendJson(res, 400, r)
        appendAudit('backup-delete', { name, by: clientIp(req) })
        logLine('backup delete ' + name)
        return sendJson(res, 200, { ...r, ...backupInfo(), ...listBackups(), canWrite: true })
      } catch (e) {
        return sendJson(res, 500, { ok: false, message: String(e && e.message || e) })
      }
    }
    if (url.pathname === '/api/backup/auto' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const body = await readBody(req)
      if (typeof body.enabled !== 'boolean') {
        return sendJson(res, 400, { ok: false, message: 'enabled 必须是 true 或 false' })
      }
      try {
        setAutoBackup({ enabled: body.enabled, by: 'panel:' + clientIp(req) })
        if (body.enabled) {
          try { runAutoBackupIfDue() } catch (e) { logLine('backup auto tick failed: ' + String(e && e.message || e)) }
        }
        appendAudit('backup-auto', { enabled: body.enabled, by: clientIp(req) })
        logLine('backup auto ' + (body.enabled ? 'enabled' : 'disabled'))
        const auto = autoBackupStatus()
        return sendJson(res, 200, { ...auto, auto, ...listBackups(), canWrite: true })
      } catch (e) {
        return sendJson(res, 500, { ok: false, message: String(e && e.message || e) })
      }
    }

    if (url.pathname === '/api/memory-db/topics') return sendJson(res, 200, listTopics({
      owner: url.searchParams.get('owner') || '',
      tier: url.searchParams.get('tier') || '',
      region: url.searchParams.get('region') || '',
      day: url.searchParams.get('day') || '',
      q: url.searchParams.get('q') || '',
      offset: numParam(url, 'offset', 0, 100000, 0),
      limit: numParam(url, 'limit', 1, 100, 20),
    }))
    if (url.pathname === '/api/memory-db/topic') return sendJson(res, 200, readTopicDetail(url.searchParams.get('id') || ''))
    if (url.pathname === '/api/memory-db/fragments') return sendJson(res, 200, listFragments({
      owner: url.searchParams.get('owner') || '',
      tier: url.searchParams.get('tier') || '',
      day: url.searchParams.get('day') || '',
      limit: numParam(url, 'limit', 1, 200, 60),
    }))
    if (url.pathname === '/api/memory-db/tier' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const body = await readBody(req)
      const by = clientIp(req)
      try {
        const r = setMemoryTier({ type: body.type, id: body.id, tier: body.tier })
        if (!r.ok) return sendJson(res, 400, r)
        appendAudit('memory-tier', { type: r.type, id: String(r.id), tier: r.tier, by })
        logLine('memory-tier ' + r.type + ' ' + r.id + ' -> ' + r.tier)
        return sendJson(res, 200, r)
      } catch (e) {
        return sendJson(res, 400, { ok: false, message: String(e && e.message || e) })
      }
    }
    if (url.pathname === '/api/memory-db/forget' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const body = await readBody(req)
      const by = clientIp(req)
      try {
        const r = forgetMemory({ type: body.type, id: body.id })
        if (!r.ok) return sendJson(res, 400, r)
        appendAudit('memory-forget', { type: r.type, id: String(r.id), by, exported: r.exported })
        logLine('memory-forget ' + r.type + ' ' + r.id)
        return sendJson(res, 200, r)
      } catch (e) {
        return sendJson(res, 400, { ok: false, message: String(e && e.message || e) })
      }
    }
    if (url.pathname === '/api/memory-db/scene-save' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const body = await readBody(req)
      const by = clientIp(req)
      try {
        const r = await saveScene({ id: body.id, patch: body.patch })
        if (!r.ok) return sendJson(res, 400, r)
        appendAudit('memory-scene-save', { id: String(r.id), renamed: !!r.renamed, by })
        logLine('memory-scene-save ' + r.id + (r.renamed ? ' renamed=' + r.previousId + '->' + r.id : ''))
        return sendJson(res, 200, r)
      } catch (e) {
        return sendJson(res, 400, { ok: false, message: String(e && e.message || e) })
      }
    }
    if (url.pathname === '/api/memory-db/run' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const body = await readBody(req)
      const by = clientIp(req)
      try {
        const r = await runMemoryJob({ job: body.job })
        appendAudit('memory-job', { job: String(body.job || 'split'), by, ok: r.ok })
        logLine('memory-job ' + String(body.job || 'split') + ' ok=' + r.ok)
        return sendJson(res, r.ok ? 200 : 400, r)
      } catch (e) {
        return sendJson(res, 400, { ok: false, message: String(e && e.message || e) })
      }
    }
    // ── 见闻区：B站 / 好友爱看（owner 2026-11-13）：她自己写、控制台只看和删 ──
    if (url.pathname === '/api/memory-db/zones' && req.method === 'GET') {
      const scope = requestScope(req)
      const zone = url.searchParams.get('zone') || 'bili'
      return sendJson(res, 200, { ...listZoneNotes({
        zone,
        day: url.searchParams.get('day') || '',
        limit: numParam(url, 'limit', 1, 200, 20),
      }), canWrite: scope !== 'public' })
    }
    if (url.pathname === '/api/memory-db/zone-delete' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const body = await readBody(req)
      const by = clientIp(req)
      try {
        const r = deleteZoneNote({ id: body.id })
        if (!r.ok) return sendJson(res, 400, r)
        appendAudit('memory-zone-delete', { id: r.id, zone: r.zone, by, exported: r.exported })
        logLine('memory-zone-delete ' + r.zone + ' #' + r.id)
        return sendJson(res, 200, r)
      } catch (e) {
        return sendJson(res, 400, { ok: false, message: String(e && e.message || e) })
      }
    }
    if (url.pathname === '/api/memory-db/zone-clear' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const body = await readBody(req)
      const by = clientIp(req)
      try {
        const r = clearZoneNotes({ zone: body.zone, day: body.day })
        if (!r.ok) return sendJson(res, 400, r)
        appendAudit('memory-zone-clear', { zone: r.zone, deleted: r.deleted, by, exported: r.exported })
        logLine('memory-zone-clear ' + r.zone + ' deleted=' + r.deleted)
        return sendJson(res, 200, r)
      } catch (e) {
        return sendJson(res, 400, { ok: false, message: String(e && e.message || e) })
      }
    }
    // ── 重要事实（主人 2026-11-13）：生日/忌口/联系方式按人对号存，面板可注入、可改、可删 ──
    if (url.pathname === '/api/memory-db/facts' && req.method === 'GET') {
      const scope = requestScope(req)
      return sendJson(res, 200, { ...listFacts({
        owner: url.searchParams.get('owner') || '',
        privacy: url.searchParams.get('privacy') || '',
        limit: numParam(url, 'limit', 1, 200, 50),
      }), canWrite: scope !== 'public' })
    }
    if (url.pathname === '/api/memory-db/fact-save' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const body = await readBody(req)
      const by = clientIp(req)
      try {
        const r = saveFact({ id: body.id, ownerId: body.ownerId, kind: body.kind, label: body.label, text: body.text, privacy: body.privacy, weight: body.weight })
        if (!r.ok) return sendJson(res, 400, r)
        appendAudit('memory-fact-save', { id: r.id, ownerId: String(body.ownerId || ''), kind: String(body.kind || ''), privacy: String(body.privacy || ''), by, created: !!r.created, merged: !!r.merged })
        logLine('memory-fact-save ' + String(body.ownerId || '') + ' ' + String(body.kind || '') + ' #' + r.id)
        return sendJson(res, 200, r)
      } catch (e) {
        return sendJson(res, 400, { ok: false, message: String(e && e.message || e) })
      }
    }
    if (url.pathname === '/api/memory-db/fact-delete' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const body = await readBody(req)
      const by = clientIp(req)
      try {
        const r = deleteFact({ id: body.id })
        if (!r.ok) return sendJson(res, 400, r)
        appendAudit('memory-fact-delete', { id: r.id, by, exported: r.exported })
        logLine('memory-fact-delete #' + r.id)
        return sendJson(res, 200, r)
      } catch (e) {
        return sendJson(res, 400, { ok: false, message: String(e && e.message || e) })
      }
    }
    if (url.pathname === '/api/profiles' && req.method === 'GET') return sendJson(res, 200, listProfiles())
    if (url.pathname === '/api/profiles' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const body = await readBody(req)
      const by = clientIp(req)
      try {
        const r = saveProfile({ ownerId: body.ownerId, persona: body.persona, detail: body.detail, tags: body.tags })
        if (!r.ok) return sendJson(res, 400, r)
        appendAudit('profile-save', { ownerId: r.ownerId, before: maskText(r.before, 50), after: maskText(r.after, 50), by })
        logLine('profile-save ' + r.ownerId)
        return sendJson(res, 200, r)
      } catch (e) {
        return sendJson(res, 400, { ok: false, message: String(e && e.message || e) })
      }
    }
    if (url.pathname === '/api/profiles/generate' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const by = clientIp(req)
      try {
        const r = requestMemoryJob({ job: 'profile' })
        appendAudit('profile-generate', { by, queued: r.ok })
        logLine('profile-generate queued=' + r.ok)
        return sendJson(res, r.ok ? 200 : 400, r)
      } catch (e) {
        return sendJson(res, 400, { ok: false, message: String(e && e.message || e) })
      }
    }
    if (url.pathname === '/api/style-refs' && req.method === 'GET') return sendJson(res, 200, listStyleRefs())
    if (url.pathname === '/api/style-refs' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const body = await readBody(req)
      const by = clientIp(req)
      try {
        const r = setStyleRefEnabled({ id: body.id, source: body.source, enabled: Boolean(body.enabled) })
        if (!r.ok) return sendJson(res, 400, r)
        appendAudit('style-ref-toggle', { id: r.id === undefined ? null : r.id, source: r.source || String(body.source || ''), part: r.part || '', enabled: r.enabled, changed: r.changed, by })
        return sendJson(res, 200, r)
      } catch (e) {
        return sendJson(res, 400, { ok: false, message: String(e && e.message || e) })
      }
    }
    // ── 运行模式：正常 / 摸鱼 / 最低限度（owner 2026-11-11 22:25）──────────
    if (url.pathname === '/api/run-mode' && req.method === 'GET') {
      const scope = requestScope(req)
      return sendJson(res, 200, { ...readRunMode(), ok: true, canWrite: scope !== 'public' })
    }
    if (url.pathname === '/api/run-mode' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const body = await readBody(req)
      const mode = String(body.mode || '')
      const by = 'panel:' + clientIp(req)
      try {
        const r = saveRunMode(mode, { by })
        appendAudit('run-mode', { mode, by })
        logEvent('run-mode', { mode, by })
        logLine('run-mode ' + mode + ' by ' + by)
        invalidateStatus()
        return sendJson(res, 200, { ok: true, ...r })
      } catch (e) {
        return sendJson(res, 400, { ok: false, message: String(e && e.message || e) })
      }
    }
    if (url.pathname === '/api/task/action' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const body = await readBody(req)
      const action = String(body.action || '')
      const by = 'panel:' + clientIp(req)
      try {
        let r
        if (action === 'pause') r = await setPaused(true)
        else if (action === 'resume') r = await setPaused(false)
        else if (action === 'wake') r = await wakeOwner()
        else if (action === 'command') r = await sendOwnerCommand(String(body.text || ''))
        else return sendJson(res, 400, { ok: false, message: '未知操作' })
        appendAudit('task-action', { action, by, text: maskText(body.text || '', 60) })
        logEvent('task-action', { action, by })
        logLine('task ' + action + ' by ' + by)
        invalidateStatus()
        return sendJson(res, 200, { ok: true, action, ...r })
      } catch (e) {
        appendAudit('task-action-rejected', { action, by, text: maskText(body.text || '', 60), error: String(e && e.message || e) })
        logLine('task ' + action + ' failed: ' + String(e && e.message || e))
        return sendJson(res, 400, { ok: false, action, message: String(e && e.message || e) })
      }
    }

    // ── 夜间电源：保存计划 / 立刻睡（owner 2026-11-27）──────────────────────
    if (url.pathname === '/api/power' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const body = await readBody(req)
      const by = 'panel:' + clientIp(req)
      try {
        const data = await savePowerPlan({
          enabled: body.enabled === true,
          sleepAt: String(body.sleepAt || ''),
          wakeAt: String(body.wakeAt || ''),
          mode: String(body.mode || 'sleep')
        }, { by })
        appendAudit('power-plan', { enabled: data.plan.enabled, sleepAt: data.plan.sleepAt, wakeAt: data.plan.wakeAt, mode: data.plan.mode, by })
        logEvent('power-plan', { enabled: data.plan.enabled, sleepAt: data.plan.sleepAt, wakeAt: data.plan.wakeAt, mode: data.plan.mode, by })
        invalidateStatus()
        return sendJson(res, 200, { ...data, canWrite: true })
      } catch (e) {
        appendAudit('power-plan-rejected', { by, error: String(e && e.message || e) })
        logLine('power-plan failed: ' + String(e && e.message || e))
        return sendJson(res, 400, { ok: false, message: String(e && e.message || e) })
      }
    }
    if (url.pathname === '/api/power/now' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const body = await readBody(req)
      const by = 'panel:' + clientIp(req)
      try {
        const data = await sleepNow({ mode: String(body.mode || 'sleep'), by })
        appendAudit('power-now', { mode: data.mode, by })
        logEvent('power-now', { mode: data.mode, by })
        logLine('power-now ' + data.mode + ' by ' + by)
        return sendJson(res, 200, { ...data, message: '3 秒后进入' + (data.mode === 'hibernate' ? '休眠' : '睡眠') + '；早上会按唤醒时间自动醒来' })
      } catch (e) {
        appendAudit('power-now-rejected', { by, error: String(e && e.message || e) })
        return sendJson(res, 400, { ok: false, message: String(e && e.message || e) })
      }
    }

    // ── 记忆热修改（同时更新 card 和 full）────────────────────────────────
    if (url.pathname === '/api/memory/save' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const body = await readBody(req)
      try {
        const r = await updateMemoryItem(String(body.id || ''), body.patch || {})
        if (r.changed) appendAudit('memory-save', { id: r.id, before: r.before, after: r.after, by: clientIp(req) })
        logLine('memory ' + r.id + ' saved by panel' + (r.changed ? '' : ' (no change)'))
        invalidateStatus()
        return sendJson(res, 200, { ok: true, ...r })
      } catch (e) {
        appendAudit('memory-save-rejected', { id: String(body.id || ''), by: clientIp(req), error: String(e && e.message || e) })
        return sendJson(res, 400, { ok: false, message: String(e && e.message || e) })
      }
    }
    if (url.pathname === '/api/memory/add' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const body = await readBody(req)
      try {
        const r = await addMemoryItem(body || {})
        appendAudit('memory-add', { id: r.record.id, text: maskText(r.record.text || '', 80), importance: r.record.importance, by: clientIp(req) })
        logLine('memory added ' + r.record.id + ' by panel')
        invalidateStatus()
        return sendJson(res, 200, { ok: true, ...r })
      } catch (e) {
        appendAudit('memory-add-rejected', { by: clientIp(req), error: String(e && e.message || e) })
        return sendJson(res, 400, { ok: false, message: String(e && e.message || e) })
      }
    }
    // 手动清空分层记忆（2026-11-11）：写操作 + 二次确认；隧道里也拦（同 /api/memory/forget）。
    if (url.pathname === '/api/memory/tier-clear' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const body = await readBody(req)
      try {
        const r = await clearMemoryTier({ tier: body.tier || 'L3', confirm: body.confirm === true })
        if (!r.ok) return sendJson(res, 400, r)
        appendAudit('memory-tier-clear', { tier: r.tier, cleared: r.cleared.length, promoted: r.promoted.length, by: clientIp(req) })
        logLine('memory tier ' + r.tier + ' cleared by panel: ' + r.cleared.length + ' records')
        invalidateStatus()
        return sendJson(res, 200, r)
      } catch (e) {
        appendAudit('memory-tier-clear-rejected', { by: clientIp(req), error: String(e && e.message || e) })
        return sendJson(res, 400, { ok: false, message: String(e && e.message || e) })
      }
    }

    // 清空今天的截图（文字账本不动）—— 主人要的是「图没了字还在」
    if (url.pathname === '/api/qzone-public/shots-clear' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const r = clearQzoneShots({})
      appendAudit('qzone-shots-clear', { removed: r.removed, by: clientIp(req) })
      logLine('qzone scan shots cleared: ' + r.removed)
      invalidateStatus()
      return sendJson(res, 200, r)
    }
    // B站视频模块：删一条记录 / 清空今天的封面（文字保留）
    if (url.pathname === '/api/bili-videos/delete' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const body = await readBody(req)
      const r = deleteBiliVideo({ bvid: body.bvid })
      appendAudit('bili-videos-delete', { bvid: String(body.bvid || ''), ok: r.ok, removed: r.removed || 0, by: clientIp(req) })
      if (!r.ok) return sendJson(res, 400, r)
      logLine('bili video record deleted by panel: ' + String(body.bvid || ''))
      invalidateStatus()
      return sendJson(res, 200, r)
    }
    if (url.pathname === '/api/bili-videos/covers-clear' && req.method === 'POST') {
      if (!requireWrite(req, res)) return
      const r = clearBiliCovers({})
      appendAudit('bili-covers-clear', { removed: r.removed, by: clientIp(req) })
      logLine('bili covers cleared: ' + r.removed)
      invalidateStatus()
      return sendJson(res, 200, r)
    }

    if (url.pathname === '/api/access' && req.method === 'GET') return sendJson(res, 200, await readAccess())
    if (url.pathname === '/api/access' && req.method === 'POST') {
      // 能否跟她说上话决定她被谁唤醒，属于写操作，公网隧道不给改
      if (!requireWrite(req, res)) return
      const body = await readBody(req)
      try {
        const r = await saveAccess(body || {})
        appendAudit('access-save', {
          by: clientIp(req),
          ownerQQ: r.ownerQQ,
          allow: r.allow,
          deny: r.deny,
        })
        logEvent('access-save', { by: clientIp(req), allow: r.allow, deny: r.deny })
        logLine('access updated (bridge hot reload)')
        invalidateStatus()
        return sendJson(res, 200, r)
      } catch (e) {
        appendAudit('access-save-rejected', { by: clientIp(req), error: String(e?.message || e) })
        return sendJson(res, 400, { ok: false, message: String(e?.message || e) })
      }
    }
    if (url.pathname === '/api/action' && req.method === 'POST') {
      // 快捷操作会重启 DSH、停机器人、改写生物钟计划 —— 公网隧道只读，审批请走 /api/approvals/action。
      // 唯一的例外是「重启 DSH」：人在外面时它是唯一必须立刻能做的操作，而且不读写任何用户数据
      // （见 lib/remote-restart.js）。先读 body 再判定，是因为放行与否取决于 action 本身。
      const body = await readBody(req)
      const scopeNow = requestScope(req)
      if (scopeNow === 'public') {
        const decision = remoteWriteDecision({ action: String(body.action || ''), scope: scopeNow, ip: clientIp(req) })
        if (!decision.ok) {
          appendAudit('action-rejected', { action: String(body.action || ''), code: decision.code, scope: scopeNow, ip: clientIp(req) })
          return sendJson(res, 403, { ok: false, code: decision.code, message: decision.message })
        }
      }
      const action = String(body.action || '')
      appendAudit('action', { action, text: maskText(body.text || '', 60) })
      logEvent('action', { action, by: clientIp(req) })
      if (action === 'keepalive') return sendJson(res, 200, await actionKeepalive())
      if (action === 'start-snowluma') return sendJson(res, 200, await actionStartSnowluma())
      if (action === 'clean-snowluma') return sendJson(res, 200, await actionCleanSnowluma())
      if (action === 'start-bridge') return sendJson(res, 200, await actionStartBridge())
      if (action === 'restart-dsh') {
        const result = await restartDsh('panel:' + clientIp(req), { delayMs: Number(body.delaySeconds || 0) * 1000 })
        // 公网来源的重启单独留痕：谁在什么 scope 下点过、成没成（成功才计入下一次冷却）
        noteRemoteWrite({ action, scope: scopeNow, ip: clientIp(req), by: 'panel', ok: Boolean(result && result.ok) })
        return sendJson(res, result.ok ? 200 : 400, result)
      }
      if (action === 'qzone') return sendJson(res, 200, await actionQzone(body))
      if (action === 'stop') return sendJson(res, 200, actionStop({ active: true, by: 'panel:' + clientIp(req), reason: String(body.reason || '') }))
      if (action === 'resume') return sendJson(res, 200, actionStop({ active: false, by: 'panel:' + clientIp(req) }))
      if (action === 'set-passphrase') {
        if (!isLoopback(req)) return sendJson(res, 403, { ok: false, message: '换口令只能在这台电脑上做' })
        const r = setPassphrase(String(body.passphrase || ''))
        return sendJson(res, r.ok ? 200 : 400, r)
      }
      if (action === 'replan') return sendJson(res, 200, await actionReplan())
      if (action === 'report-request') return sendJson(res, 200, await actionReportRequest())
      if (action === 'tunnel-start') return sendJson(res, 200, startTunnel())
      if (action === 'tunnel-stop') return sendJson(res, 200, stopTunnel())
      // 命名隧道（固定域名）：token 只有本机能填，公网进来的人不能改这条通道。
      if (action === 'tunnel-named') {
        if (!isLoopback(req)) return sendJson(res, 403, { ok: false, message: '改远程通道只能在跑面板的这台电脑上做' })
        const r = setNamedTunnel({ token: String(body.token || ''), hostname: String(body.hostname || '') })
        if (r.ok) appendAudit('tunnel-named', { hostname: String(body.hostname || '').slice(0, 80), token: body.token ? 'set' : 'kept' })
        return sendJson(res, r.ok ? 200 : 400, r)
      }
      if (action === 'tunnel-quick') {
        if (!isLoopback(req)) return sendJson(res, 403, { ok: false, message: '改远程通道只能在跑面板的这台电脑上做' })
        appendAudit('tunnel-quick', {})
        return sendJson(res, 200, clearNamedTunnel())
      }
      if (action === 'rotate-token') {
        if (!isLoopback(req)) return sendJson(res, 403, { ok: false, message: '换口令只能在这台电脑上做' })
        const next = rotateToken()
        return sendJson(res, 200, { ok: true, message: '新口令：' + next + '（其他设备需要重新输入）', token: next })
      }
      return sendJson(res, 400, { ok: false, message: 'unknown action' })
    }
    if (servePublic(res, url.pathname)) return
    sendJson(res, 404, { ok: false, message: 'not found' })
  } catch (error) {
    logLine('error ' + (error && error.stack ? error.stack : error))
    // 只记路径，不记 query：旧版 ?token= 链接里的口令不能落到日志里。
    logEvent('server-error', { path: String(req.url || '').split('?')[0], message: String(error && error.message || error) })
    if (!res.headersSent) sendJson(res, 500, { ok: false, message: String(error && error.message || error) })
    else try { res.end() } catch {}
  }
})

server.on('error', (error) => {
  if (error && error.code === 'EADDRINUSE') {
    console.log('面板已经在运行: http://' + HOST + ':' + PORT)
    process.exit(0)
  }
  console.log('panel error: ' + (error && error.message || error))
  process.exit(1)
})

// 进程级兜底（2026-12-10 S1-1）：单个异步异常不再带走整个控制台。
// 只记录、不退出：面板是本地工具，进程一没连登录页都打不开，代价远大于继续运行；
// 真正的原因在 panel.log（logLine）与审计（logEvent）里能查到。
process.on('uncaughtException', (error) => {
  try { logLine('uncaughtException: ' + (error && error.stack ? error.stack : error)) } catch {}
  try { logEvent('panel-crash-guard', { kind: 'uncaughtException', message: String((error && error.message) || error).slice(0, 300) }) } catch {}
})
process.on('unhandledRejection', (reason) => {
  try { logLine('unhandledRejection: ' + (reason && reason.stack ? reason.stack : reason)) } catch {}
})

if (process.argv.includes('--check-boot')) {
  console.log('panel-boot-smoke: OK')
  process.exit(0)
}

server.listen(PORT, HOST, () => {
  const local = 'http://127.0.0.1:' + PORT
  const lan = lanAddresses().map((a) => 'http://' + a.address + ':' + PORT)
  console.log('')
  console.log('  ✦ Stellar 控制台')
  console.log('    她的世界 · QQ / B站 / 空间 / 守护')
  console.log('')
  console.log('Stellar 控制台: ' + local)
  // 口令一律不打印（2026-11-21 安全审计 S10）：console 会被重定向进 panel.log，
  // 而 panel.log 的 ACL 不由本程序控制，同机别的账户可能读得到（PITFALLS #208）。
  // 需要口令时读 panel-token.txt，或在面板「手机访问」里点复制链接生成一次性登录码。
  for (const u of lan) console.log('手机访问: ' + u + '（口令见 panel-token.txt，或在面板里点复制登录链接）')
  console.log('本机入口: ' + local + '（快捷方式里带 ?code=<panel-token.txt 里的口令>）')
  // 不要把口令写进日志：panel.log 的 ACL 不受这里控制，同机别的账户可能读得到（PITFALLS #208）
  logLine('panel started on ' + PORT + ' host=' + HOST + ' lan=' + lan.join(','))
  // 每日自动备份：启动 8 秒后先补一次，之后每 10 分钟看一次到没到点。
  const tickBackupAuto = () => {
    try {
      const r = runAutoBackupIfDue()
      if (r && r.created) {
        appendAudit('backup-auto', { name: r.name, bytes: r.bytes })
        logLine('backup auto create ' + r.name + ' (' + r.bytes + ' B)')
      } else if (r && r.ok === false) {
        appendAudit('backup-auto-fail', { message: String(r.message || '').slice(0, 300) })
        logLine('backup auto failed: ' + String(r.message || ''))
      }
    } catch (e) {
      logLine('backup auto tick failed: ' + String(e && e.message || e))
    }
  }
  setTimeout(tickBackupAuto, 8000).unref()
  setInterval(tickBackupAuto, 10 * 60 * 1000).unref()
  resumeRestartPolling()
  reconcileRestartState()
  if (process.env.STELLAR_NO_TUNNEL !== '1' && process.env.SURFCORE_NO_TUNNEL !== '1') {
    resumeTunnel()
    setInterval(ensureTunnel, 20000).unref()
  } else {
    logLine('tunnel disabled by STELLAR_NO_TUNNEL=1')
  }
})
// 上传文件走 base64 JSON，2 MB 的 readBody 装不下；只给 /api/files/upload 用。
async function readJsonBody(req, maxBytes = 60 * 1024 * 1024) {
  // 以前溢出/坏 JSON 都静默 resolve({})，调用方会把空对象当请求继续走（例如上传空文件）。
  // 现在一律 reject 带 code/status/hint，由路由转成结构化失败。
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let settled = false
    const fail = (code, status, message, hint) => {
      if (settled) return
      settled = true
      const err = new Error(message)
      err.code = code
      err.status = status
      err.hint = hint
      reject(err)
    }
    req.on('data', (c) => {
      if (settled) return
      size += c.length
      if (size > maxBytes) {
        chunks.length = 0
        try { req.resume() } catch {}
        return fail('REQUEST_TOO_LARGE', 413, '请求体太大（超过 ' + Math.round(maxBytes / 1024 / 1024) + ' MB），没处理', '大文件请用原始字节上传（Content-Type 不是 application/json），或先把文件压小。')
      }
      chunks.push(c)
    })
    req.on('end', () => {
      if (settled) return
      try {
        const raw = Buffer.concat(chunks).toString('utf8') || '{}'
        resolve(JSON.parse(raw))
      } catch {
        fail('INVALID_JSON', 400, '请求体不是合法 JSON，没处理', '刷新页面重新操作；如果一直这样，把控制台日志发主人。')
      }
    })
    req.on('aborted', () => fail('REQUEST_ABORTED', 400, '请求中断了，没处理', '检查网络后重试。'))
    req.on('error', () => fail('REQUEST_ABORTED', 400, '请求读取失败，没处理', '检查网络后重试。'))
  })
}