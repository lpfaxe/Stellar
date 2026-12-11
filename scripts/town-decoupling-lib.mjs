// town-decoupling-lib.mjs —— 「小镇功能能不能整块删掉」的判据（2026-11-21）。
//
// 小镇迟早要剔除（用户 2026-11-21 的原话），所以核心文件里只允许出现**接线**，
// 逻辑一律住在 town 独占文件里。这里把「谁能提到 town」写成白名单：
//   · TOWN_OWNED_PATTERNS：这些文件整个属于小镇，删掉就没了；
//   · CORE_TOWN_ALLOW：核心文件里允许出现的那几行（按子串认，多一行就报错）；
//   · coreTownLines()/scan()：把工作区扫一遍，给出实际用到 town 的核心行。
// 测试 scripts/test-town-decoupling.mjs 用它做断言，scripts/town-remove.mjs 用它出拆除清单。
import fs from 'node:fs';
import path from 'node:path';

export const TOWN_OWNED_PATTERNS = [
  /^src\/town-[a-z-]+\.js$/,
  /^scripts\/test-town-[a-z-]+\.mjs$/,
  /^scripts\/town-remove\.mjs$/,
  /^scripts\/town-plugin-sync\.mjs$/,
  /^scripts\/town-decoupling-lib\.mjs$/,
  /^plugins\/stellar\/lib\/town-jobs\.js$/,
  /^plugins\/stellar\/tools\/rules\/town\.md$/,
  /^plugins\/stellar\/town-tool-restrict\.mjs$/,
  /^plugins\/stellar\/presets\/town-act\.patch\.yml$/,
  /^dsh\/agent-presets\/town-act\//,
  /^docs\/guides\/(?:subsystems\/)?SUBSYSTEM-TOWN\.md$/,
  // 控制台那一页：整页都是小镇的（面板在发布树里也有一份副本）
  /^stellar-manager\/lib\/town\.js$/,
  /^stellar-manager\/public\/js\/town\.js$/
];

// 核心文件里允许提到 town 的行（子串白名单）。任何新出现的写法都要先想清楚：
// 这是接线还是逻辑？逻辑请搬进 town 独占文件。
export const CORE_TOWN_ALLOW = {
  'src/bridge.js': [
    "import { townPromptLine } from './town-prompt.js'",
    'snapshot.town',
    'town: town ?? { cost: 0, tokens: 0 }',
    '(town?.cost ?? 0)',
    '(town?.tokens ?? 0)',
    '整段在 src/town-prompt.js',
    'townPromptLine({ stellarDir: STELLAR_DIR, mode: townMode, promptDir: PROMPT_DIR })',
    // 2026-11-22 摸鱼日多一句「时间给小镇」：模式要在桥接里求一次再传进去
    '摸鱼日多给一句「时间给小镇」',
    "let townMode = 'normal'",
    'townMode = currentRunMode({',
    // 拆了小镇之后这三行的正确写法就是回到 townPromptLine({ stellarDir: STELLAR_DIR })
    '回到 townPromptLine(',
    'biliLine + townLine',
    '小镇（2026-11-21）：整段提示在 src/town-prompt.js',
    '拆除：删 town-prompt.js',
    // 2026-11-22 QQ 私聊会话会滚动，插件里静态绑的 alsoSids 几小时就失效：
    // 投递前对一眼、换了会话才去改插件设置。逻辑整块在 src/town-chat-sync.js，这里只是接线。
    "import { isOwnerPrivateKey, syncTownChatBinding } from './town-chat-sync.js'",
    '（见 src/town-chat-sync.js）',
    'cfg.socialV2?.town?.chatSync !== false'
  ],
  'src/mcp-snowluma-safe.js': [
    "import { registerTownTools } from './town-tools.js'",
    "town: '小镇：这三天在小镇做了什么、碰见过谁'",
    "stellar_town_recall: 'town'",
    // 2026-11-22 按需取信息：一次给全的小镇现状 + 相册（两条也进 GATED_TOPICS）
    "stellar_town_now: 'town',",
    "stellar_town_album: 'town'",
    // 2026-11-22 token 账：stellar_cost 里多打一行小镇（模型 token 的钱，别和游戏里的钱混了）
    "'；小镇 ' + formatCny(snap.remaining.town.usedCny)",
    "'小镇那栏是模型 token 的钱",
    '整块在 src/town-tools.js 里',
    'scripts/town-remove.mjs 会列全',
    'registerTownTools(server, { dshHome, z, ownerOnlyError })',
    'group / town',
    // 2026-11-30 小镇规则改成按需文件：attachment 工具多一个 town 枚举
    'drawing / files / memory / notepad / pdf / town',
    'file="town" 是',
    "z.enum(['stickers', 'snapshot', 'town'])",
    "wanted !== 'town'",
    "wanted === 'town'",
    "'town.md'",
    'town.enabled',
    "if (!['stickers', 'snapshot', 'town'].includes(wanted))",
    "file 只能是 stickers、snapshot 或 town。"
  ],
  // 2026-12-11 P1：工具描述符从 MCP 抽出来后，小镇相关的说明/枚举搬到了 descriptors。
  // 这里只允许这几条说明性文本；小镇逻辑仍然只经 registerTownTools 接线。
  'src/tools/descriptors.js': [
    'group / town',
    'drawing / files / memory / notepad / pdf / town',
    '小镇的完整规则与近况',
    "z.enum(['stickers', 'snapshot', 'town'])"
  ],
  // 2026-12-11 P2：扩展卡片的页签名里有 town，它不是小镇逻辑；扩展仍由 ExtensionHost 管。
  'plugins/stellar/lib/extensions.js': [
    "const EXT_CARD_TABS = new Set(['overview', 'her', 'people', 'memory', 'town', 'settings', 'developer'])"
  ],
  'src/toolbox.js': [
    "town: '鱼缸小镇：规则与近况文件、此刻/大厅/回顾/相册'",
    'town: [',
    'stellar_prompt_file(file="town")',
    'stellar_town_now',
    'fishbowl_town_go'
  ],
  'scripts/test-prompt-files.mjs': [
    'town', 'town.md', 'townSrc', 'townGuideText', 'writeTownGuide'
  ],
  // 2026-12-11 P1 S2-1：配置坏掉时兜底必须把小镇的自动行为一起关掉，测试要读两行 town 开关。
  'scripts/test-config-failsafe.mjs': [
    'assert.equal(c.town.enabled, false)',
    'assert.equal(c.town.turns.wake, false)'
  ],
  'scripts/test-toolbox.mjs': [
    'town: /stellar_prompt_file'
  ],
  'plugins/stellar/lib/scheduler.js': [
    "import { createTownJobs } from './town-jobs.js'",
    '实现整块在 ./town-jobs.js',
    '拆除：删 town-jobs.js + 这三行',
    'const town = createTownJobs({',
    "town.collectTick().catch((error) => log('[调度] 定时器任务失败：' + String(error?.message || error))) }, 35_000)",
    "town.tick().catch((error) => log('[调度] 定时器任务失败：' + String(error?.message || error))) }, 38_000)",
    "town.ensurePump().catch((error) => log('[调度] 定时器任务失败：' + String(error?.message || error))) }, 44_000)",
    '鱼缸小镇：每分钟看一眼',
    'const timerTown = setInterval(',
    'stop() { town.stop();',
    'sessionId: town.sessionId'
  ],
  'plugins/stellar/lib/run-mode.js': [
    "加 'town'：小镇是她自己的日子",
    // 2026-11-22：摸鱼日不再「一天只醒 1 次」，改成至少 4 次（常量在 town-jobs.js）
    '省下来的时间给小镇（见 town-jobs.js 的 townPlanDay 与动作上限）',
    '次数由 town-jobs.js 的 townPlanDay 决定',
    "'town'（鱼缸小镇）也放行",
    // 老断言 '次数由 townPlanDay 在 idle 下压成 1' 已作废：次数现在只由 town-jobs.js 决定
    "return ['diary', 'chat', 'watch', 'qzone-public', 'wake', 'todo', 'town'].includes(act)"
  ],
  'plugins/stellar/lib/client.js': [
    // 设置页模式说明里点名「小镇次数写在 town-jobs.js」——这是注释，不是逻辑
    '这里**不写小镇次数**'
  ],
  // idle 模式的测试也钉着小镇那几句提示；拆小镇时删掉提到 town 的那几行即可
  'scripts/test-idle-mode.mjs': [
    "'town'", 'town-jobs.js', 'townPromptLine',
    'townJobs', 'townPlanDay', 'town-prompt.js', '{ town: { enabled: false } }',
    'townGuideText'
  ],
  // 记忆分区（2026-11-27）：区映射要认 town: 前缀与 zone='town'，只把来源归到 region_04，
  // 不读小镇数据、不引小镇模块；真正的小镇逻辑仍在 town-* 文件里。
  'src/memory-db.js': ["if (k.startsWith('town:')) return 'region_04';", "if (z === 'town') return 'region_04';"],
  'scripts/test-memory-regions.mjs': ["regionForKey('town:plaza')"],
  'src/capabilities.js': ["id: 'town',", "path: 'town.enabled',"],
  'plugins/stellar/tools/lib/config.mjs': ['fishbowl-town/settings.json', 'town: { enabled:', '把 actions 改成 true'],
  // 素材包（2026-11-25）：日报/说说要读小镇存档与相册。读取逻辑在 src/town-kit.js（独占文件），
  // 这里只剩 import + 调用 + 「相册」这个来源名，所以逐行认领。
  'plugins/stellar/tools/lib/material-kit.mjs': [
    'src/town-kit.js',
    'collectTownKit, listTownAlbum, townAlbumRoot',
    'townAlbum',
    'townAlbumRoot(dshHome)',
    'collectTownKit(',
    'albumRoot: town',
    'town,',
    'town.warnings',
    'k.town'
  ],
  // 素材包的测试要断言「相册目录长什么样」「来源名是谁」，它读到的 town 就是被测对象。
  'scripts/test-material-kit.mjs': [
    "'town', 'album'",
    "'townAlbum'",
    'IMAGE_SOURCE_WEIGHTS.townAlbum',
    'town: {'
  ],
  // 控制台 v2 契约测试只是把页签顺序写进断言，不碰小镇逻辑。
  'scripts/test-panel-console-v2.mjs': [
    "['overview', 'her', 'people', 'memory', 'town', 'settings', 'developer']"
  ],
  'scripts/test-audit.mjs': [
    '鱼缸小镇（2026-11-21）',
    "'test-town-memory-pure.mjs', 'test-town-client.mjs', 'test-town-store.mjs',",
    "'test-town-collector.mjs', 'test-town-scheduler.mjs', 'test-town-tools.mjs', 'test-town-turns.mjs',",
    "'test-town-actions.mjs', 'test-town-snapshot.mjs',",
    "'test-town-guard.mjs',",
    // 官方插件（dsh-fishbowl-town）那一层：让位 + 人设同步
    '官方插件（dsh-fishbowl-town）',
    "'test-town-plugin.mjs',",
    // 解耦契约自己也要在 tests[] 里（它守着这份清单）
    "'test-town-decoupling.mjs',",
    // 相册镜像（2026-11-22）
    "'test-town-album.mjs',",
    // 近况一行 + 同步回插件（2026-11-22）
    "'test-town-prompt-digest.mjs',",
    "'test-town-chat-sync.mjs',",
    // 发布树的 tests[] 是每行一条（历史原因），逐条认领
    "'test-town-memory-pure.mjs',", "'test-town-client.mjs',", "'test-town-store.mjs',",
    "'test-town-collector.mjs',", "'test-town-scheduler.mjs',", "'test-town-tools.mjs',", "'test-town-turns.mjs',",
    "'test-town-actions.mjs',", "'test-town-snapshot.mjs',", "'test-town-decoupling.mjs',",
    "'test-town-plugin.mjs',", '官方插件（dsh-fishbowl-town）',
    '鱼缸小镇（2026-11-21）'
  ]
};

// 控制台（发布树里的 stellar-manager 副本）：只允许路由挂载与开关那几行
// 白名单本身就是「谁能用这份插件」的声明，前缀必须原样写在这里；只允许这两行。
// 2026-11-21 安全审计 S1 之后，这里从「整前缀放行」变成「逐名放行只读五件 + 其余 fail-closed」，
// 所以白名单本身也要认领新写的那些行（工具名清单、守卫分支、注释）。
CORE_TOWN_ALLOW['plugins/stellar/qq-tool-restrict.mjs'] = [
  'FISHBOWL_READONLY_TOOLS',
  'FISHBOWL_BLOCKED_TOOLS',
  'FISHBOWL_READONLY',
  'FISHBOWL_BLOCKED',
  "name.startsWith('fishbowl_town_')",
  'fishbowl_town_)/i',
  'fishbowl_town_',
  'fishbowl-town',
  'stellar_town_',   // 拒绝时提示「改用我们自己的动作工具」
  '小镇'
];
CORE_TOWN_ALLOW['scripts/test-preset-local-tools.mjs'] = [
  'FISHBOWL_READONLY',
  'fishbowl_town_',
  '小镇'
];
// 敏感文件白名单里多了两项（插件设置含 fbo_、town.db 是她的私事）：只认领这两行与注释。
CORE_TOWN_ALLOW['src/state-acl.mjs'] = [
  "'settings.json',",
  "'town.db',",
  '小镇插件设置',
  '小镇记忆库'
];

// 敏感文件白名单的测试：town.db 只是被测的路径样本，不是小镇逻辑
CORE_TOWN_ALLOW['scripts/test-sensitive-acl-hardening.mjs'] = [
  'town.db 是她在镇上的私事',
  "'town.db'",
  "state/town/town.db"
];

CORE_TOWN_ALLOW['stellar-manager/server.mjs'] = [
  "import { buildTown, townPluginStatus, setTownPluginEnabled, listTownAlbum, townAlbumFile, townAlbumThumb } from './lib/town.js'",
  '进不进镇是能力开关',
  '这里只把它的当前值和 mtime 带回去',
  'let townCap = null',
  "it.id === 'town'",
  'enabled: (townCap ? townCap.enabled !== false : false)',
  'ours: townCap ? townCap.enabled !== false : false',
  '小镇相册（2026-11-22）',
  "url.pathname === '/api/town/album/file'",
  'townAlbumFile(name) : townAlbumThumb(name)',
  'await townPluginStatus()',
  'hasOwnProperty.call(body.updates, \'town\')',
  'plugin = await setTownPluginEnabled(Boolean(body.updates.town))',
  "appendAudit('town-plugin-switch'",
  "logLine('town plugin switch -> '",
  '「进镇」这个开关要写两处',
  "鱼缸小镇：她自己的日子（只读快照",
  "'/api/town'",
  "'/api/town/album'",
  'listTownAlbum, townAlbumFile, townAlbumThumb',
  '小镇相册只在本机或同一 WiFi 下看',
  '这张照片已经不在了（相册按 60 张 / 120MB 轮换）',
  "x.id === 'town'"
];
CORE_TOWN_ALLOW['stellar-manager/lib/cards.js'] = ["const TABS = new Set(['overview', 'her', 'people', 'memory', 'town', 'settings', 'developer'])"];
CORE_TOWN_ALLOW['stellar-manager/public/js/core.js'] = ["'town'", 'memory', 'TABS'];
CORE_TOWN_ALLOW['stellar-manager/public/js/boot.js'] = ["state.tab === 'town'", 'loadTown'];
CORE_TOWN_ALLOW['stellar-manager/public/style.css'] = ['#townHeadCard', '.town-album', '小镇相册（2026-11-22）'];

// 这几个文件整个属于「小镇作为一类账 / 一个预设」的接线面，town 出现在哪一行都不算耦合：
// 账目分类是多处枚举 + 面板色板，预设构建器是 town-act 的 patch 生成器。
export const CORE_TOWN_ALLOW_ANY = [
  'package.json',                       // 只挂一个 npm script（town:plugin:sync）
  'plugins/stellar/package.json',
  'plugins/stellar/lib/token-budget-service.js',
  'plugins/stellar/lib/token-usage-pure.js',
  'src/token-budget.js',
  'src/cost-estimate.js',
  'scripts/build-agent-preset-patches.mjs',
  'scripts/test-agent-preset-patches.mjs',
  'scripts/test-token-budget.mjs',
  // 控制台那一页的挂点：整块页面属于小镇（删页时一起删）
  'stellar-manager/public/index.html',
  // 面板展示层（发布树里的控制台副本）：她的活动/账/状态/回合标签要认得出小镇回合。
  // 这些只是读展示字段（kind==='town'、townPresence、账目分类），小镇逻辑仍在 lib/town.js；
  // 删小镇时这些分支会变成死代码，但不会让核心插件跟着烂。
  'stellar-manager/lib/activity.js',
  'stellar-manager/lib/cost.js',
  'stellar-manager/lib/status.js',
  'stellar-manager/lib/turns.js',
  'stellar-manager/public/js/cost.js',
  'stellar-manager/public/js/status.js'
];

/** 提到 town 的判断：t 前不能是字母（否则 auditOwner / currentOwner / firstOwnerAt 全成假阳性）。 */
export function mentionsTown(line) {
  return /(?:^|[^A-Za-z])town/i.test(String(line));
}

/** 扫一遍工作区，返回 { owned:[rel], core:[{file,line,no,text}], unknown:[{file,line,no,text}] }。 */
export function scan({ root, files }) {
  const owned = [];
  const core = [];
  const unknown = [];
  for (const rel of files) {
    const normalized = rel.split(path.sep).join('/');
    if (TOWN_OWNED_PATTERNS.some((re) => re.test(normalized))) { owned.push(normalized); continue; }
    if (!/\.(?:js|mjs|cjs|json|yml|yaml)$/.test(normalized)) continue;
    if (normalized.startsWith('node_modules/') || normalized.includes('/node_modules/')) continue;
    if (normalized === 'package-lock.json' || normalized.endsWith('/package-lock.json')) continue;
    if (normalized === 'release/install-manifest.json') continue;   // 生成物：清单里出现文件名是正常的
    if (normalized.startsWith('examples/')) continue;               // 示例角色不带任何小镇接线
    const allow = CORE_TOWN_ALLOW[normalized];
    let text = '';
    try { text = fs.readFileSync(path.join(root, rel), 'utf8'); } catch { continue; }
    if (!mentionsTown(text)) continue;
    text.split('\n').forEach((line, index) => {
      if (!mentionsTown(line)) return;
      const item = { file: normalized, line: index + 1, text: line.trim() };
      if (CORE_TOWN_ALLOW_ANY.includes(normalized)) { core.push(item); return; }
      if (CORE_TOWN_ALLOW_ANY.includes(normalized)) { core.push(item); return; }
      if (!allow) { unknown.push(item); return; }
      if (allow.some((needle) => line.includes(needle))) core.push(item);
      else unknown.push(item);
    });
  }
  return { owned: owned.sort(), core, unknown };
}

/** 拆除时要手工改的核心挂点（人读的说明）。 */
export const REMOVAL_NOTES = [
  'src/bridge.js：删 import { townPromptLine } + townLine 那一行',
  'src/town-kit.js：删文件（素材包的 import 与调用一并删，见 plugins/stellar/tools/lib/material-kit.mjs）',
  'src/mcp-snowluma-safe.js：删 import { registerTownTools } + registerTownTools(...) 一行 + GATED_TOPICS 的 stellar_town_recall + RULE_TOPICS 的 town',
  'plugins/stellar/lib/scheduler.js：删 import + const town = createTownJobs({...}) + 三个 setTimeout + timerTown + stop() 里的 town.stop() + retire 里的 town.sessionId',
  'plugins/stellar/lib/run-mode.js：idle 白名单去掉 town',
  'src/capabilities.js：删 town 能力项',
  'plugins/stellar/tools/lib/config.mjs：删 town 默认值',
  'scripts/test-audit.mjs：删 tests[] 里的 test-town-*.mjs',
  '面板 stellar-manager：删 lib/town.js、public/js/town.js、/api/town 路由、town 页与 nav 按钮、boot.js 里的 loadTown',
  '数据：%DSH_HOME%/stellar/state/town/（town.db、wake.json、actions.json、status.json）想留就留（她自己的记忆），删也不影响运行'
];
