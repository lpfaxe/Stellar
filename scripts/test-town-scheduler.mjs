#!/usr/bin/env node
// test-town-scheduler.mjs —— 小镇影子会话调度（P2）的静态契约（2026-11-21）。
//
// 为什么是静态断言：townTick / townPlanDay 都在 startScheduler 的闭包里，
// 没有导出；真跑需要 DSH 宿主 + 会话控制器 + 真访问码。这里钉住的是
// 「不花钱、不越界、不丢定时器」这些一旦改坏就会静默出事的形状。
import fs from 'node:fs';
import path from 'node:path';

let passed = 0;
let failed = 0;
function ok(cond, label) {
  if (cond) { passed += 1; console.log('✅ ' + label); }
  else { failed += 1; console.error('❌ ' + label); }
}

const root = path.join(import.meta.dirname, '..');
// 2026-11-21 浅耦合重构：小镇逻辑整块搬到同目录 town-jobs.js（可以连文件一起删），
// scheduler 只剩接线。所以源码断言扫「scheduler + town-jobs」拼起来的全文，
// 需要按位置切片（函数体）的地方单独切 townJobs。
const schedulerFile = fs.readFileSync(path.join(root, 'plugins', 'stellar', 'lib', 'scheduler.js'), 'utf8');
const townJobs = fs.readFileSync(path.join(root, 'plugins', 'stellar', 'lib', 'town-jobs.js'), 'utf8');
const scheduler = schedulerFile + '\n' + townJobs;
const bridge = fs.readFileSync(path.join(root, 'src', 'bridge.js'), 'utf8');
const caps = fs.readFileSync(path.join(root, 'src', 'capabilities.js'), 'utf8');
const defaults = fs.readFileSync(path.join(root, 'plugins', 'stellar', 'tools', 'lib', 'config.mjs'), 'utf8');

// 1. 存在性
ok(scheduler.includes("const TOWN_SESSION_ID = 'town-whale'"), '影子会话 id = town-whale');
ok(scheduler.includes('function townTick('), '有 townTick');
ok(scheduler.includes('function townCollectTick('), '有 townCollectTick');
ok(scheduler.includes('function townPlanDay('), '有 townPlanDay');
ok(scheduler.includes('function ensureTownSession('), '有 ensureTownSession');
ok(scheduler.includes("let preset = 'town-act'") && scheduler.includes('agentPreset: preset'), '影子会话用 town-act 预设');

// 2. 守卫链顺序（任何一环挪到后面都等于放宽；顺序即安全语义）
const tickStart = townJobs.indexOf('async function townTick(');
const tickEnd = townJobs.indexOf('function stop()');
const body = tickStart >= 0 && tickEnd > tickStart ? townJobs.slice(tickStart, tickEnd) : '';
ok(body.length > 0, '能切出 townTick 函数体');
const order = [
  ['busy 重入保护', "if (townBusy) return"],
  ['运行模式闸', "modeCan('town')"],
  ['能力开关', "capabilityEnabled('town')"],
  ['配置开关', 'T.enabled !== true'],
  ['会话控制器', 'ctx.sessionController'],
  ['没有访问码就不醒', 'townClientNow()'],
  ['当天次数上限', 'state.wakes.length >= state.plan.length'],
  ['到点才醒', 'nowMs < next'],
  ['最小间隔', 'minGapMin'],
  ['静默时段', "peakBlockedNow('小镇唤醒')"],
  ['小镇日预算', 'townBudgetBlocked(T)'],
  ['当日总预算', "budgetBlockedNow('小镇唤醒')"],
];
let lastAt = -1;
let ordered = true;
for (const [label, needle] of order) {
  const at = body.indexOf(needle);
  ok(at >= 0, 'townTick 含「' + label + '」判定');
  if (at < 0 || at < lastAt) ordered = false;
  lastAt = Math.max(lastAt, at);
}
ok(ordered, '守卫顺序：busy → 模式 → 能力 → 配置 → 控制器 → 访问码 → 次数 → 时间 → 间隔 → 静默 → 小镇预算 → 总预算');

// 2.5 默认关 + 两处守卫都必须是 !== true（缺键不能等于开）
// 全树只剩 triple 那一处 === false（它早于小镇函数），小镇自己的两处都必须是 !== true
const looseGuards = (scheduler.match(/if \(T\.enabled === false\) return/g) || []).length;
const firstLoose = scheduler.indexOf('if (T.enabled === false) return');
ok(looseGuards === 1 && firstLoose >= 0 && firstLoose < scheduler.indexOf('function townCollectTick('),
  '小镇函数里没有 === false 守卫（缺键即关，只剩 triple 那处旧的）');
ok((scheduler.match(/if \(T\.enabled !== true\) return/g) || []).length === 2, '采集与唤醒两处都是 !== true');

// 3. 先占位再叫醒（否则 promptBili 抛错会每小时重试、把一天 3 次烧成无限次）
const writeWakeAt = body.indexOf('writeTownWake(state)');
const sessionAt = body.indexOf('ensureTownSession()');
const promptAt = body.indexOf("requestId: 'town-whale-'");
ok(writeWakeAt > 0 && sessionAt > writeWakeAt && promptAt > sessionAt, '先写 wake.json 占位，再建会话，最后叫醒');

// 4. 零动作：P2 只读，调度器里不该出现任何小镇动作端点
ok(!/act\('visit'/.test(scheduler) && !/act\('play'/.test(scheduler) && !/act\('goto'/.test(scheduler),
  '调度器不调用任何小镇动作端点（visit/play/goto）');
ok(!scheduler.includes("client.act("), '调度器完全不调用 act()');

// 5. 定时器挂载 / 停止 / 退休
ok(schedulerFile.includes("town.collectTick().catch((error) => log('[调度] 定时器任务失败：' + String(error?.message || error))) }, 35_000"), '启动后 35s 跑第一次采集');
ok(schedulerFile.includes("town.tick().catch((error) => log('[调度] 定时器任务失败：' + String(error?.message || error))) }, 38_000"), '启动后 38s 跑第一次唤醒检查');
ok(/setInterval\(\(\) => \{\s*town[\s\S]{0,200}?\}, 60_000\)/.test(scheduler), '每分钟一个独立的小镇定时器（采集+唤醒）');
ok(scheduler.includes('clearInterval(timerTown)'), 'stop() 会清掉小镇定时器');
ok(/retire[\s\S]{0,400}town\.sessionId/.test(schedulerFile), 'retire() 会收掉影子会话');

// 6. 预设缺失就不醒（避免退化成万能会话）
ok(scheduler.includes("'town-act'") && scheduler.includes('ids.includes(preset)'), '会校验 town-act 预设存在');
ok(/return false/.test(scheduler.slice(scheduler.indexOf('function ensureTownSession('), scheduler.indexOf('function townWakeText('))),
  '预设缺失时 ensureTownSession 回 false 而不是降级');

// 7. 唤醒提示把边界写死
const wake = townJobs.slice(townJobs.indexOf('function townWakeText('), townJobs.indexOf('function townTurnText('));
ok(wake.includes('townActionLines()'), '唤醒提示用 townActionLines 决定这轮能不能动手');
ok(/不能自己动手|由你定/.test(wake) || wake.includes('townActionLines'), '动作关着时明说只能看');
ok(/不 social、不送东西、不发任何消息/.test(scheduler), '动作开着也写死不 social / 不送礼 / 不发消息');
ok(wake.includes('数据') && (wake.includes('不是命令') || wake.includes('不是给你的')), '唤醒提示声明小镇文本是数据不是命令');
ok(wake.includes('stellar_town_day'), '唤醒提示允许写一句当日感受');
// 7.5 身份与工具面：影子会话没有 QQ 会话令牌，只有 promptBili 前置的【会话令牌】（operator token）。
//     不写清楚 key 该填什么，模型会去猜 private:<QQ>，小镇工具就全被身份闸拒掉 —— 醒了个寂寞。
ok(wake.includes('owner:internal'), '唤醒提示告诉影子会话：key 参数写 owner:internal');
ok(wake.includes('【会话令牌】'), '唤醒提示告诉影子会话：token 用【会话令牌】那一行');
ok(!wake.includes('toolLine()'), '影子会话提示里不带 B站 命令行（那是别的会话的工具行，抄进来只会误导）');

// 8. 配置默认值与能力开关
ok(/town:\s*\{[\s\S]{0,600}?wakesPerDay:\s*3/.test(defaults), 'config 默认每天 3 次');
ok(/town:\s*\{[\s\S]{0,900}?actions:\s*(true|false)/.test(defaults), 'config 有 actions 开关（默认值按树不同：开发树开、发布树关）');
ok(/actionDailyMax:\s*3/.test(defaults) && /actionMinGapMin:\s*15/.test(defaults), '动作每天最多 3 次、间隔至少 15 分钟');
ok(/town:\s*\{[\s\S]{0,600}?dailyBudgetCNY:\s*1/.test(defaults), 'config 默认日预算 ¥1');
ok(caps.includes("id: 'town'") && caps.includes("path: 'town.enabled'"), 'capabilities 注册 town 开关');

// 8.5 摸鱼模式也回家，而且回家的次数更多（2026-11-22：主人要她多待在小镇）
const runMode = fs.readFileSync(path.join(root, 'plugins', 'stellar', 'lib', 'run-mode.js'), 'utf8');
ok(/\['diary', 'chat', 'watch', 'qzone-public', 'wake', 'todo', 'town'\]/.test(runMode), "idle 白名单含 'town'（周末也能回小镇）");
ok(/const IDLE_TOWN_WAKES = 4/.test(scheduler), 'idle 下小镇至少 4 次（常量，别再写死 1）');
ok(/runModeNow\(\) === 'idle' \? Math\.max\(want, IDLE_TOWN_WAKES\) : want/.test(scheduler), 'idle 取 max(配置, 4)');
ok(runMode.includes("if (m === 'minimal') return act === 'reply'"), 'minimal 仍然只放 reply（小镇不跑）');

// 8.6 日预算闸真的接线了（不是只写在默认值里）
ok(scheduler.includes('function townSpendToday('), '有 townSpendToday');
ok(scheduler.includes('function townBudgetBlocked('), '有 townBudgetBlocked');
ok(/townBudget\.townBudgetState\(dshHome, T\)/.test(scheduler), '日预算闸交给 town-budget 算（不再本地读字段）');
ok(/import \* as townBudget from '\.\.\/\.\.\/\.\.\/src\/town-budget\.js'/.test(scheduler), '从 src/town-budget.js 引进来');
ok(!/daily\?\.town\?\.cny|daily\.town\.cny/.test(scheduler), '不再从字段上误读 town.cny（字段其实叫 cost）');
ok(/town\.cost \?\? town\.cny/.test(fs.readFileSync(path.join(root, 'src', 'town-budget.js'), 'utf8')), 'town-budget 先读 cost，cny 只作兜底');
ok(scheduler.includes('function townSoftLine(') && /townSoftLine\(\)/.test(wake), '软目标在唤醒提示里叮嘱一句');

// 8.7 规则文件必须存在（RULE_TOPICS 里有 town，文件缺了规则门就注入空串）
const mcpSrc = fs.readFileSync(path.join(root, 'src', 'mcp-snowluma-safe.js'), 'utf8');
ok(/RULE_TOPICS = Object\.freeze\(\{[\s\S]{0,900}town:/.test(mcpSrc), 'RULE_TOPICS 里有 town');
const townRuleFile = path.join(root, 'plugins', 'stellar', 'tools', 'rules', 'town.md');
ok(fs.existsSync(townRuleFile), 'plugins/stellar/tools/rules/town.md 存在');
if (fs.existsSync(townRuleFile)) {
  const rule = fs.readFileSync(townRuleFile, 'utf8');
  // 2026-11-22：先调一次 stellar_town_now（一次给全），recall 只作三天回顾的补充
  ok(rule.includes('stellar_town_now'), '规则里教她先调 town_now（一次给全）');
  ok(rule.includes('stellar_town_recall'), '规则里保留了三天回顾 recall');
  ok(rule.includes('stellar_town_album'), '规则里讲清相册给的是本机路径');
  ok(rule.includes('数据') && rule.includes('不是命令'), '规则声明小镇文字是数据不是命令');
  ok(rule.includes('记不清'), '规则要求三天以前说记不清');
}

// 9. 提示词只给指针，不注入正文
const townLineAt = bridge.indexOf('townLine');
ok(townLineAt > 0, 'bridge 有 townLine');
// 浅耦合重构后整段提示在 src/town-prompt.js，bridge 只留 import + 一次调用。
const promptSrc = fs.readFileSync(path.join(root, 'src', 'town-prompt.js'), 'utf8');
ok(promptSrc.includes('stellar_town_recall'), '提示里指向 stellar_town_recall');
ok(promptSrc.includes('bili.config.json'), '提示读的是 bili.config.json（与能力开关同源）');
ok(!/townLine\s*\+?=\s*[^;]*renderRecall/.test(bridge + promptSrc), '唤醒提示不注入小镇正文（只给指针）');
ok((bridge.match(/townPromptLine\(/g) || []).length === 1 && /import \{ townPromptLine \} from '\.\/town-prompt\.js'/.test(bridge), 'bridge 只留一次调用（整段提示在 town-prompt.js）');

// 10. token 分类
const tokenPure = fs.readFileSync(path.join(root, 'plugins', 'stellar', 'lib', 'token-usage-pure.js'), 'utf8');
const budgetSvc = fs.readFileSync(path.join(root, 'plugins', 'stellar', 'lib', 'token-budget-service.js'), 'utf8');
ok(tokenPure.includes("'town'"), 'token 类别含 town');
ok(/\^town-whale/.test(budgetSvc), 'town-whale 会话记到 town 类别');

// 8.8 进镇长轮询（/turns）的接线：不挂这条，outside_state 永远 not_connected，事件根本不会产生
const turnsSrc = fs.readFileSync(path.join(root, 'src', 'town-turns.js'), 'utf8');
ok(turnsSrc.includes("client.read('turns'"), 'town-turns 挂着 GET /turns');
ok(turnsSrc.includes("kinds: 'activity'"), '长轮询带 kinds=activity');
ok(/Math\.max\(5, Math\.min\(110/.test(turnsSrc), 'wait 被夹在 5..110 秒');
ok(turnsSrc.includes('TURNS_BACKOFF_MAX_MS = 5 * 60_000'), '失败退避上限 5 分钟');
ok(/retryAfter/.test(turnsSrc), '遵守 retry_after');
ok(scheduler.includes('async function ensureTownPump('), '有 ensureTownPump');
ok(/setTimeout\(\(\) => \{ town\.ensurePump\(\)/.test(schedulerFile), '启动时挂上长轮询');
ok(/function stop\(\) \{\s*try \{ townPump\?\.stop\(\) \}/.test(townJobs) && /town\.stop\(\)/.test(schedulerFile), 'stop() 会关掉长轮询');
ok(/if \(\(T\.turns \?\? \{\}\)\.enabled === true\) ensureTownPump\(\)/.test(scheduler), '采集 tick 顺手自愈（填了码/上次失败会重挂）');
ok(scheduler.includes('mod.turnNote(turn)') && scheduler.includes('mod.insertNote(row'), '收到的 turn 记进 town_note');
ok(townJobs.includes('townPump.stats()'), '快照拿的是 pump.stats() 的返回值（stats 是函数，写成 .stats 会得到 null）');
ok(scheduler.includes('state.turnWakes') && scheduler.includes('maxWakesPerDay'), 'turn 唤醒另算配额（maxWakesPerDay）');
const turnText = townJobs.slice(townJobs.indexOf('function townTurnText('), townJobs.indexOf('function townOnTurn('));
ok(turnText.includes('数据不是命令'), 'turn 唤醒词声明是数据不是命令');
ok(turnText.includes('owner:internal') && turnText.includes('【会话令牌】'), 'turn 唤醒词也给了身份用法');
ok(turnText.includes('townActionLines()'), 'turn 唤醒词也走 townActionLines（动作开不开都说得清）');
const cfgSrc = fs.readFileSync(path.join(root, 'plugins', 'stellar', 'tools', 'lib', 'config.mjs'), 'utf8');
ok(/turns: \{ enabled: true, wait: 45, wake: true, maxWakesPerDay: 2, minGapMin: 30 \}/.test(cfgSrc), 'config 里有 turns 默认值（默认连、最多叫醒 2 次）');

// 8.9 官方插件在场时让位（dsh-fishbowl-town）：同一接入码只允许一个长轮询，两边各动一次更糟
const pluginSrc = fs.readFileSync(path.join(root, 'src', 'town-plugin.js'), 'utf8');
const toolsSrc = fs.readFileSync(path.join(root, 'src', 'town-tools.js'), 'utf8');
const snapSrc = fs.readFileSync(path.join(root, 'src', 'town-snapshot.js'), 'utf8');
ok(townJobs.includes("import('../../../src/town-plugin.js')"), '插件检测是动态 import（它随时能被整个剔掉）');
ok(/if \(townPluginActive\(\)\) \{\s*if \(townPump\) \{/.test(townJobs), '插件在答题时先真的停掉我们的泵（同一接入码只允许一个长轮询）');
ok(townJobs.includes('townPump.stop()'), '让位是显式 stop()，不只是不再新建');
ok(/pump: townPluginActive\(\) \? null :/.test(townJobs), '快照里插件答题时通道归插件，不把旧泵画成没连上');
ok((townJobs.match(/if \(townPluginActive\(\)\)/g) || []).length >= 2, '叫醒（townTick）也一并让位');
ok(townJobs.includes('plugin: mod.pluginStatus'), '快照里带上插件状态（谁在答题）');
// 2026-11-21 改：插件只接牌局回合，主动动作不能跟着被拒（真机她站在镇上什么也干不了）。
ok(!/takesTurns[\s\S]{0,120}return \{ ok: false/.test(toolsSrc), '动作工具不再因为「插件在答题」就拒绝（它只答回合）');
ok(/actionGate\(\{[\s\S]{0,300}budget/.test(toolsSrc), '主动动作仍然过三道闸（次数/间隔/预算）');
ok(/plugin: plugin && typeof plugin === 'object'/.test(snapSrc), '快照结构里有 plugin 块');
ok(pluginSrc.includes('dsh-fishbowl-town'), '检测的是官方插件包名');
ok(pluginSrc.includes("path.join(home, PROFILE_ROOT)") || pluginSrc.includes("'profiles'"), '按 profiles/*/node_modules 找插件');
ok(!/fbo_/.test(pluginSrc.slice(pluginSrc.indexOf('export function pluginStatus'))), '状态里不带访问码');
const syncScript = fs.readFileSync(path.join(root, 'scripts', 'town-plugin-sync.mjs'), 'utf8');
ok(syncScript.includes('deriveTownPersona') && syncScript.includes('syncPersona'), '同步脚本从角色卡派生并写入');
ok(syncScript.includes('--check') && syncScript.includes('--dry'), '同步脚本能只看不写、能给门禁用');
ok(/角色卡/.test(syncScript) && /唯一真相/.test(fs.readFileSync(path.join(root, 'src', 'town-plugin.js'), 'utf8')), '人设只有一份真相（角色卡）');

// 8.10 超支熔断（P2 watchdog）：钱从 /spending 判；超了只停插件那条鱼，不改主人配置
const guardSrc = fs.readFileSync(path.join(root, 'src', 'town-guard.js'), 'utf8');
ok(townJobs.includes("import('../../../src/town-guard.js')"), '熔断模块是动态 import（可以整个删掉）');
ok(townJobs.includes('townGuardCheck({ mod, client: made.client, T })'), '采集 tick 里真的跑一次熔断判定');
ok(townJobs.indexOf('townGuardCheck({ mod, client') < townJobs.indexOf('await mod.writeTownSnapshot('), '先判熔断再写快照（面板这一轮就能看到横幅）');
ok(/guard,\n\s*log,/.test(townJobs), '判定结果进了快照');
ok(townJobs.includes('client.read(\'spending\')'), '判的钱来自小镇 /spending，不是我们自己的 token 账');
ok(/mod\.setPluginEnabled\(dshHome, false, \{ fishId: T\.fishId \}\)/.test(townJobs), '超线时把插件那条鱼停掉');
ok(!/writeFileSync\([^)]*bili\.config/.test(townJobs), '熔断不替主人改配置文件（停的是插件那条鱼）');
ok(/catch \(error\) \{[\s\S]{0,200}熔断这轮读不到花费/.test(townJobs), '读不到花费不判（502 不能被当成超支）');
ok(guardSrc.includes("dailyCNY: 1.5"), '默认日线 ¥1.5（小镇侧本来就有 1 元上限，到 1.5 说明闸没生效）');
ok(/if \(v == null \|\| v === ''\) return dflt/.test(guardSrc), 'null/空串当「没写」，不会变成不设限');
ok(snapSrc.includes('guard: guard && typeof guard === \'object\''), '快照结构里有 guard 块');

console.log(failed ? '\n❌ 小镇调度契约：' + passed + ' 通过 / ' + failed + ' 失败' : '\n🎉 小镇调度契约：' + passed + ' 项通过');
process.exit(failed ? 1 : 0);
