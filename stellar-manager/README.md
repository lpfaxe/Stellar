# Stellar 控制台（本地管理面板）

> Stellar 是那个「她」的控制台：看她在做什么、管她的记忆和通讯录、花多少钱、什么时候醒。本地运行，只连这台电脑。

打开：双击桌面「Stellar 控制台」，或运行 `open-panel.bat`，或直接访问 http://127.0.0.1:3300 。

## 界面 v2（2026-12-08）

- 主导航改为 7 组：概览 / 她 / 关系 / 记忆 / 小镇 / 设置 / **开发者**。
- 开发者面板再分：运行控制、访问与权限、数据与备份、诊断；权限/危险/低频卡片默认收在这里。
- 旧 `ops` 页签和旧 `localStorage` 会自动迁移到「开发者」。
- 概览保留「她此刻在做什么 / 需要你处理的事 / 今天的花费」；页签切换、卡片悬停和移动端子导航带动效，`prefers-reduced-motion` 下关闭。
- 手机端默认把所有长卡收成标题（概览的「此刻/需要你处理」除外），单列排列；点开才展开。页头吸顶，长内容不用先滚很久。
- 2026-12-08：v3 回退后保留 v2 深色界面，并新增概览小组件、每日任务简洁面板、通讯录侧写合并列表。参考 Stellar Lite 后，手机导航为 4 个日常页 + 更多抽屉；手机顶部状态单行、页头只留两个按钮；通讯录按好友/群聊分页（5 条/页），PC 同样合并。配色中性黑 + 蓝 accent。

## 功能
- 状态灯：SnowLuma（5099）、OneBot（3000/3001）、桥接（3100）、DSH 进程、守护任务上次运行结果。
- 生物钟：编辑醒来窗口（起止 + 每窗口醒来次数）、每天看视频总数、每天最多醒几次、跳过概率、最小间隔、是否抽帧。
- 今日计划：列出今天的 slot（时间 / 醒来或跳过 / 状态），已完成/待执行一目了然。
- QQ空间说说：本周进度（默认每周至少 3 条）、今日条数、最近一条内容；可手动演练/发布（支持配图路径与可见范围）。
- 她的 B 站动态：「她」页新增「她的 B 站动态」卡，倒序列出四类动态（游戏区/动画区/游戏实况/最高分视频）与分享型，带时间、BV 号、字数、是否带视频卡片、正文，右侧「打开」直链 t.bilibili.com；数据来自角色目录 `bili/daily-dynamic.json`，正文在发布时写入 `text` 字段（2026-11-10 之前的 5 条已用动态详情接口回填）。接口 `GET /api/dynamics?limit=12`，每 60 秒刷新。
- 她的能力：13 个真实开关（待办提醒、替人问主人、主动分享、说说提醒、空间监看、自动点赞评论、刷视频、发动态、看后日报、自动评论、视频分享、鱼群保护、评论区倾听），按四组展示，保存后运行期立即按新值判断。
- 快捷操作：立即自检并拉起全套（keepalive.ps1 -Force）、启动 SnowLuma、启动桥接、重排今日计划。
- 夜间电源：在「停 / 唤醒 / 传话」卡片里，设定每晚睡眠/休眠与早上唤醒（默认 23:50 → 06:05）；保存即注册 `Stellar Night Sleep` / `Stellar Night Wake` 两条计划任务，关闭只删这两条，不碰原有 06:00 保活任务；公网只读。
- 日志：守护 / 桥接 / 面板 三份日志实时查看。
- 她的待办：「她」页新增「她的事项」卡，列出待办 / 过期 / 已完成（最近 20 条），显示委托人、到点时间；每 30 秒自动刷新。数据来自 `~/.dsh/surfcore/state/todos.json`。

## 她能做的事（2026-11-10 新增）
- **主动分享**：空间互动监看发现有意思的评论/主人新说说时，可挑 1~2 个熟人用 `surfcore_share` 发过去；先演练再发，一天最多 3 次，不会群发、不发给陌生人。
- **待办提醒**：主人在 QQ 里说「后天提醒我买东西」，她调 `surfcore_todo` 记下时间；调度器每分钟检查，到点先叫醒她，她再用 QQ 提醒委托人，最后标记完成。
- **替人问主人**：别人说「你不信去问你主人」时，她用 `surfcore_ask_owner` 把问题转给主人；主人在 QQ 回「回答 #id 答案」，她按主人原话回复原会话。
- **非管理员额度**：非主人每人每天聊天上限 1 元（`socialV2.tokenGuard.nonAdminDailyCostCNY`），按触发这一轮的人记账；用完后私聊提示一次、群里静默。
- **更像真人**：表情包从「每 3~5 轮一张」提高到「每 2~3 轮一张」，强匹配阈值 0.72→0.62。
- **空闲 5 分钟自动休眠**：正在处理任务时暂停计时（`agent-state.js` 的 `beginTask/endTask`），任务结束继续；休眠后收到消息仍会被叫醒。

## 她的能力（2026-11-10）

「设置」页的「她的能力」不是展示清单，每一项都对应一处运行期判断，关掉就真的不做：

| 分组 | 能力 | 配置键 | 关掉后 |
| --- | --- | --- | --- |
| 聊天助手 | 待办提醒 | `capabilities.todo` | 到点不再叫醒她 |
| 聊天助手 | 替人问主人 | `capabilities.askOwner` | 不再把问题转给主人 |
| 聊天助手 | 主动分享给好友 | `capabilities.shareToFriends` | `surfcore_share` 直接拒绝 |
| QQ空间 | 发说说提醒 | `qzone.enabled` | 不再提醒（仍可手动发） |
| QQ空间 | 空间互动监看 | `qzone.watch` | 不再主动看空间动静 |
| QQ空间 | 自动点赞 / 评论 | `capabilities.qzoneReact` | 点赞/评论工具拒绝，读取不受影响 |
| B站 · 刷与发 | 刷视频（生物钟） | `night.enabled` | 调度器不再自动醒来 |
| B站 · 刷与发 | 发 B站动态 | `dynamics.enabled` | 不再提醒发动态 |
| B站 · 刷与发 | 看后日报 | `report.enabled` | 不再提醒写日报 |
| B站 · 互动 | 自动评论 / 回复 | `interact.enabled` | 自动评论/回复/搭话暂停 |
| B站 · 互动 | 视频分享 | `share.enabled` | 不再自动分享视频 |
| B站 · 互动 | 鱼群保护 | `fishGuard.enabled` | 按普通评论策略处理 |
| B站 · 互动 | 每日三连 | `triple.enabled` | 不再自动三连（仍可手动跑命令） |
| B站 · 互动 | 评论区倾听 | `listen.comment` | 不再扫评论区消息 |

- 定义在 `surfcore/src/capabilities.js`，控制台、调度器、桥接、MCP 共用同一份；配置仍是 `~/.dsh/surfcore/bili.config.json`，不另建一套。
- 缺省/缺失一律按开处理（升级后行为不变），只有显式 `false` 才算关。
- 保存接口 `POST /api/capabilities` 带 `__baseMtime` 并发保护（409 冲突）、写 `audit.jsonl` 的 `capability-save`；公网隧道来源只读（403）。
- 代码改动后需要重启一次 DSH/bridge 才会加载新的运行期判断；**之后改开关是热生效**，下一轮判断就用新值。

## 每日三连
- 每天 **22:30** 挑「当天评分最高的那一条视频」做三连：**点赞 + 投 1 枚币 + 收藏**，一天只做这一个。
- 由调度器直接跑 `node bili.mjs triple --go`，**不唤醒模型**（固定动作，省一次请求，也不必她记得）。
- 记账在角色目录的 `bili/triple.json`（`{ days: { 'YYYY-MM-DD': { bv, like, coin, fav, done } } }`），已经 `done` 就绝不重复消耗硬币；失败最多重试 3 次，间隔 30 分钟。
- 配置键 `triple: { enabled, time, coin }`（默认 `true / '22:30' / 1`）；控制台「设置 → 她的能力 → 每日三连」可以随时关掉。
- 手动：`node bili.mjs triple` 看今天该做谁，`--dry` 看请求，`--go` 真做，`--status` 看最近三天，`--force` 破「每天一个」。
- 前提：当天得先用 `node bili.mjs score <BV> --score N` 记过分，没有评分就不做（不会乱挑）。

## 自启
- 计划任务「SurfCore Keepalive」每 3 分钟跑 `C:/Users/LPF/.dsh/surfcore/keepalive.ps1`（经 keepalive.vbs 隐藏窗口），负责 5099 / 3100 / 3300 三个端口的自愈。
- 登录时运行 Startup\SurfCoreAutostart.vbs（带 -EnsureDsh，会顺手拉起 DSH）。

## 注意
- 生物钟与说说提醒的调度逻辑在 DSH 插件里运行：改完配置后要**完全退出重开 DSH** 才生效。
- 面板自身与桥接、SnowLuma 的自愈不需要重启。


## SnowLuma 单实例（防多开 / 自动清理）

SnowLuma 正常只有一套：`launcher.bat` 窗口 → `node ./index.mjs`（监管）→ SnowLuma 自带的 `node.exe`（真正占着 5099 / 3000 / 3001 的那个）。多开时第二个 worker 抢不到 5099，node 退出后 `pause` 会把 cmd 窗口留在「按任意键继续」，看起来就像卡死的 launcher。三层防护：

1. **源头拦**：`launcher.bat` 开头先查 5099，已经在听就直接退出（窗口停 3 秒自己关），不会再拉起第二套；正常退出也不再留死窗口。原文件备份在 `launcher.bat.bak-surfcore`。
2. **每 3 分钟自动清理**：`~/.dsh/surfcore/snowluma-guard.ps1` 由 keepalive 调用。以 5099 的属主为核心认「健康链」（worker + 监管 node + launcher cmd），其它的 launcher 链、孤儿 node、停在 pause 的死窗口都清掉；5099 空着时顺手拉一套起来。只杀 `node.exe` / `cmd.exe`，不碰 conhost、桥接、面板、MCP 的 node 进程。日志 `~/.dsh/surfcore/snowluma-guard.log`。
3. **手动**：控制台「概览 → 快捷操作 → 清理多开」，会返回清掉了哪些 pid、现在 5099 属于谁。

## 一键重启 DSH

手机控制台「概览 → 快捷操作 → 重启 DSH」。点之前会二次确认。

做什么：面板先写脚本 `~/.dsh/surfcore/state/restart-dsh.ps1`，再通过**计划任务**（任务名 `SurfCore Restart DSH`，用完自动删除）把它在 DSH 进程树之外启动；脚本等 3 秒 → 结束所有 `DeepSeek Harness` 进程 → 等进程退干净 → 重新启动 DSH 可执行文件（`DSH_EXE`，见 `lib/paths.js`），起不来会再试一次；全过程记在 `~/.dsh/surfcore/state/dsh-restart.log`，最近一次状态在 `dsh-restart.json`。

电池注意：`schtasks` 默认建出来的任务是「用电池时不启动」（DisallowStartIfOnBatteries=true），笔记本一拔电，任务就永远停在 Queued —— 2026-11-09 00:16 点了没反应就是这个原因（学校 0 点断电）。现在建完任务会立刻用 `Set-ScheduledTask` 打开「允许电池启动 / 电池时不停止 / 错过后尽快补跑」，并记下这一步的告警。另外点完 18 秒后，面板会回查旧 DSH 进程是否真的消失；没消失就把这次重启标成「没生效」，控制台会直接显示失败原因，而不是一直转「重启中」。

为什么绕这么远：DSH 重启会把它自己拉起的子进程一起回收，脚本必须活在 DSH 之外，否则「关掉 DSH」那一步会把重启脚本自己杀掉，DSH 就再也起不来了。计划任务失败时依次退回 WMI、detached spawn 两条路。

不影响：面板（3300）、Cloudflare 隧道、SnowLuma（5099/3000/3001）、桥接（3100）都不在 DSH 进程树里，重启期间照常。DSH 的新 GUI 端口每次重启都会变，在电脑上看。
看进度：点完按钮后「快捷操作」下面会出现一条时间线（每 2 秒自动刷新）——收到请求 → 脚本接手 → 旧进程退出 → 新进程启动 → 界面端口就绪。成功时显示「重启成功 · 用时 N 秒」并把新地址 http://127.0.0.1:<新端口> 做成可点链接；失败时显示「这次重启没成功」加上卡在哪一步、脚本日志的最后一行。旧版本留下的、没有步骤记录的状态会标成「结果没记录到」，面板启动时会自己核对当前进程补全，不再瞎报失败。
延迟重启：面板接口支持 `{"action":"restart-dsh","delaySeconds":60}`，先排定、到点再关 DSH，方便先把正在写的回复发完。

## DSH 打不开（431 / Web authentication failed）

已知坑：DSH 桌面版**每次启动都会往 `%APPDATA%\@deepseek-ai\dsh-desktop\Network\Cookies` 里加一条登录 Cookie，且从不清理**。启动约 72 次（30 天开开关关）之后，累积的 Cookie 会把请求头撑过 16KB，服务端直接回 431，界面上表现为 `Web authentication failed`，软件打不开。

官方解法是彻底退出 DSH 后删掉 `Cookies` 与 `Cookies-journal`。但那会把登录态一起清掉，代价偏大。这里改成**定向清理**：

- 脚本：`lib/cookie-guard.js`（零依赖，用 Node 自带的 `node:sqlite` 直接改库）。
- 时机：**只在 DSH 没运行时动手**。DSH 开着时这条库是被独占的（WinError 32），任何读都会被拒 —— 这不是权限问题，别去折腾 ACL。
- 动作：先整库备份到 `~/.dsh/surfcore/state/cookie-backups/Cookies-<时间>`（只留最近 10 份），然后把回环主机（`127.0.0.1` / `localhost` / `[::1]`）的 Cookie 按最近使用排序，**只留最新 8 条**，其余删掉并 VACUUM。非回环主机（GitHub 之类）一条不动。
- 阈值：估算请求头字节（name + value + host + 分隔符）不到 6KB 就直接跳过（16KB 是硬上限，留一半余量）。
- 接线：`~/.dsh/surfcore/keepalive.ps1` 每 3 分钟跑一次；只有在「没有 `DeepSeek Harness` 进程」且状态文件超过 30 分钟没更新时才调一次，失败只记日志不影响别的组件。
- 结果：写在 `~/.dsh/surfcore/state/cookie-guard.json`，面板「运行 → 日志」卡片下面有一行摘要（清掉几条 / 被锁跳过 / 没到阈值）。

手动跑：

```powershell
node lib/cookie-guard.js            # 超过阈值才清
node lib/cookie-guard.js --check    # 只量，不删（DSH 开着也安全，会报 locked）
node lib/cookie-guard.js --force    # 不管阈值，清一次（仍然先备份）
node lib/cookie-guard.js --restore ~/.dsh/surfcore/state/cookie-backups/Cookies-2026-11-10T06-50-48-483Z
```

验证过的行为（合成库，20 条回环 + 5 条普通）：估算 9,440 B → 清掉 12 条最旧的回环 Cookie，保留 8 条，库文件 20,480 → 16,384 B；再跑一次判为「没到阈值」；`--restore` 能还原到 25 条。

顺带：这条清理只保护「打不开」这个坑，不会让 DSH 少记登录态 —— 保留的 8 条就是最近在用的那几条。
## 只在她便宜的时候醒（谷期）

DeepSeek 的价目分峰谷（见 `surfcore/src/model-prices.js`）：**北京时间周一至周五 09:00–12:00、14:00–18:00 是峰时，单价 ×2**；其余时段、周末、法定节假日全天都是谷期 ×1。

- 生物钟的窗口现在只落在谷期：`06:00–09:00`、`12:00–14:00`、`18:00–21:00`、`21:00–00:30`（合计 6 次）。
- **B站每周观看硬上限 140 条**（`bili.config.json` 的 `night.weeklyMax`）：按 `watch-history.jsonl` 去重算本周已看，剩余额度才分给这一趟；用满后唤醒里会写明「这周不刷视频」，收藏/点赞/评论/记分也一并跳过。
- 就算以后把窗口改回峰时，排程也会把落在峰时的点往后顺到谷期；整个窗口都在峰时的那一趟直接跳过（控制台会提示）。
- 卡面上会显示现在是「谷期 ×1」还是「峰时 ×2」；今日计划里若有落在峰时的 slot 会打一个橙色的「峰时」标签。
- DSH 侧也一样：峰时生物钟叫醒、私信叫醒、空间监看、动态提醒全部顺延（`socialV2.cost.peakOffload`，默认开），群聊只保留被点名这类硬触发。
- 她自己用 `qq_set_wake_config` 给自己定的「几点叫我」不受这条限制（那是有人的请求）。

## 重启时机（省钱的判断）
每次重启 DSH，当前上下文（人格 + 工具表 + 记忆卡 + 聊天历史）都要按「缓存未命中」重算一次：6 万 tokens ≈ ¥0.06，20 万 ≈ ¥0.2。所以面板「概览 → 快捷操作」上面有一条建议条：

- **绿色（现在最省）**：她不在打字、没有未读、刚冷却完、上下文也不大 —— 这时候点最划算。
- **黄色（再等等）**：她正在回复 / 有未读消息 / 刚说完话 3 分钟内 / 上下文偏大（>10 万）—— 给个「最佳时机：约 N 分钟后」。
- **红色（别急）**：她正在说话，等这一轮收尾再点。

数据来自 `state/token-usage.jsonl`（当前会话最后一步的 hit+miss+write）、`state/social-v2.json`（未读）、`state/agent-state.json`（在线/冷却）、`state/dsh-restart.log`（今天重启次数）。`lib/restart-advice.js` 只读，不写任何文件；鼠标悬停「重启 DSH」按钮也能看到同样的结论。

## 省 token 的取舍（2026-11-09 实测，别重复踩）

记忆注入曾经评估过「分层 Top-K 只注入 3–5 条摘要」，结论是**已测，暂不启用**：

- 整卡注入 2782 字符（≈1855 token），8 个真实问法命中 5 条事实；
- Top-K 命中时平均只注入 179 字符，但事实只命中 **2/8**，还会把「今天天气怎么样」当成记忆问题召回 4 条；
- 省钱幅度：约 ¥0.03/天（缓存命中 97.5%），而 2782 字符只占单次上下文 2.4%。

原因和复现：`docs/ab-tier-memory-2026-11-09.md`、`scripts/ab-tier-memory.mjs`。要重开这个开关，先把「摘要抽取 / 中文分词 / 按 id 读原文」三件事补上并重跑 A/B。

同理，聊天缓存窗口 10→6 只省 72 token/次（≈¥0.001/天），也不值得引入变量，保持 10。

## 鲸鱼会话的工具面（bili-slim，2026-11-09）

- B站鲸鱼会话默认用 preset bili-slim：行列表照抄 DSH standard，只用 whale-tool-restrict.mjs 把 univer_*（14）/ remote_*（11）/ acp_*（3）/ read_page / x_search / working_directory / list_mcp_resources 等共 34 个工具从 schema 里去掉，不删定义、不挂执行期白名单，文件与命令能力不变（QQ 会话另有 qq-tool-restrict.mjs 的 fail-closed 白名单，两者互不影响）。
- 省多少：standard 88 工具 / 73,514 字符 约 24.5K token/步；bili-slim 约 54 工具 / 约 65,000 字符 约 21.7K token/步。
- 一键恢复全量（任选一条）：config.json 里 bili.agentPreset: "standard"；或 tools.slimBili: false（只恢复工具可见性，仍用 bili-slim 的行列表）。改完完全退出重开 DSH 生效。
- 漂移风险：bili-slim 的 22 行是 DSH 0.2.2-rc.1 的快照，升级 DSH 后按 dsh/agent-presets/bili-slim/agent.cordis.yml 文件头的步骤重新提取。

## 手机访问（同一 WiFi）

- 面板默认只监听 `127.0.0.1`；从 2026-11-16 起**本机也要先换一次会话**（见 PITFALLS #208）：走 `open-panel.bat` 打开会自动带 `?code=`，手打 `http://127.0.0.1:3300` 会看到口令页，口令在 `stellar-manager/panel-token.txt`。
- 手机浏览器打开 http://<电脑局域网 IP>:3300/（IP 见面板底部「手机访问」卡片），第一次要输 8 位口令。
- 口令存在 panel-token.txt（首次启动自动生成，8 位小写字母数字）。登录一次后发 30 天会话 Cookie；也可以点「复制带口令链接」，面板会签发一个 **5 分钟、只能用一次** 的 `?code=` 登录码，换完 Cookie 立即失效，地址栏里不会再留长期口令。
- 页面已做移动端适配，可在手机浏览器里「添加到主屏幕」，以独立 App 样子打开（manifest + icon.svg）。
- 换口令：面板「设置 → 手机访问」里点「换一个口令」（随机 8 位）或直接在输入框里设**自己记得住的口令**（8–64 位小写字母/数字/点/下划线/减号），只允许在本机操作；换完旧会话全部失效，已登录的那台手机需要重输一次。
- 已登录设备免登录 30 天（滑动过期）；过期或换口令后，重新生成一个一次性码即可，不用每天跑电脑前看口令。
- Windows 防火墙要放行这个 node.exe 的入站（已存在 Node.js JavaScript Runtime 允许规则，配置文件为「公用」时生效）；手机打不开时先查路由器是否开了 AP 隔离。

## 手机访问（不在同一 WiFi / 出门在外）

面板内置一条 Cloudflare 快速隧道（cloudflared，二进制在 `C:/Users/LPF/.dsh/surfcore/bin/cloudflared.exe`）：

- 打开面板「手机访问」卡片 →「开启远程访问」：面板自己 spawn `cloudflared tunnel --no-autoupdate --protocol http2 --url http://127.0.0.1:3300`，从它的输出里抓出 `https://xxx.trycloudflare.com` 显示并支持复制（带口令链接）。
- 开关状态写在 `state/panel-tunnel.json`（enabled / url / at / pid）；面板重启会自动恢复；cloudflared 退出会在 5 秒后自动重连（最多 20 次）。远程链接也通过 `/api/login-code` 换成一次性 `?code=`，不再把长期口令拼进 URL。
- 地址每次重启都会变（免费快速隧道不支持固定域名）；对外仍然要口令，Cookie 记住后免输。
- 安全：隧道流量来自 127.0.0.1，所以 `isLoopback()` 除了看 remoteAddress 还要求 Host 头本身是 127.0.0.1/localhost/[::1]，否则一律要口令。
- 想固定地址：换 Tailscale（winget install Tailscale.Tailscale，登录后走 100.x 内网 IP）或国内 frp/花生壳。

## 紧急停止 / 生图额度

- 「概览 → 快捷操作」里有两个按钮：**紧急停止** 与 **恢复运行**。停止后她不再自动醒来、不发消息/说说/动态/评论，生图也停（执行期守卫拦，不靠提示词自觉）；状态写在 `state/emergency-stop.json`，最长 24 小时后自动恢复（owner 选的 A 方案：手动为主 + 兜底自动恢复）。
- 生图默认**关闭**：`profiles/desktop/cordis.patch.yml` 里 `image-gen.config.enabled: false`（2026-11-09 owner 要求）。要用时改 true 并完全重启 DSH，工具才会重新出现。
- 生图硬额度：**每 10 分钟 3 张 + 每天 8 张**（代码硬拦，批准额度也不能突破）。超额时守卫会拒绝并把这次请求记成待审（`state/image-budget.json`），桥接一分钟内会私聊主人一句「她想画图…」，主人回「同意」就放行一张（30 分钟内有效），回别的继续拦着；10 分钟窗口会滚，但每日 8 张要等本地 0 点重置。
- 面板「快捷操作」下方会显示当前额度与待审计数；停止状态会显示一条红条和自动恢复时间。

## 谁能跟她说上话（黑白名单 · 2026-11-09）

「设置 → 谁能跟她说上话」直接改桥接的 config.json（allow / deny），保存即生效，不用重启。

- **白名单**：私聊白名单 + 群白名单。列表为空且 allowAllWhenEmpty 为真时才全放；默认空列表 = 谁都不理（只留主人）。
- **黑名单**：拒绝名单（人）优先级最高，无论群聊还是私聊都不理；私聊黑名单只拦私聊；群黑名单拦整群。
- **绝对静默**：被拦的消息不会叫醒她、不进记忆、不回复任何一句；只在 state/access-audit.jsonl 追加一行 {at, reason, key, userId, kind, id}（超过 2 MB 轮转到 .1）。面板「最近被拦下的消息」读最近 10 条。
- **安全锁**：管理员 QQ 不能填进「拒绝名单（人）」，面板和桥接都会 400 拒绝（否则审批、私聊、管理命令会一起失效）。
- 输入只收数字 QQ 号，支持换行 / 逗号 / 顿号分隔；每类最多 200 个；保存失败不会改动原配置。
- 面板保存走 POST /api/access → 桥接 POST /api/whitelist（带 x-console-token），桥接做归一化与热更新；桥接没起时会明确提示先启动桥接，不会假装保存成功。

## 非主人写动作审批（轨道 C · 2026-11-09）

群友/陌生人可以让她**查**东西（搜索、看视频、看评论），但任何**写**动作都要主人点头：发 QQ 空间说说、空间点赞/评论/删评论、发 B 站动态、B 站评论、生图、分享视频。只读动作不会打扰主人。

- **存储**：`state/approvals.json`（原子写：临时文件 + rename）。每条记录含 `requestId`、请求对象（谁、哪个群、QQ 号）、动作类型、参数快照 + `argsHash`、摘要、预估成本、`expiresAt`（30 分钟）。审计追加到 `state/approvals-audit.jsonl`（2 MB 轮转）。
- **主人 QQ 私聊**：待批请求 15 秒内会发一张卡片，含编号、谁、想做什么、预计花费、剩余时间。主人回「通过 / 同意 / 批准 / 可以 / 准了 / 行」或「拒绝 / 驳回 / 不行 / 不要 / 否」即可；一次有多条时回复里带上 `apr_...` 编号。
- **控制台**：2026-11-29 起「概览 → 待办审批」卡已移除（长期没人用）；审批仍在主人 QQ 私聊里完成，桥接卡片与状态机不变。
- **幂等**：同一条重复通过会返回 `duplicate`，绝不执行第二次；MCP 执行前还会重算 `argsHash`，参数被改过直接作废。状态机 `pending → approved → executing → executed`，拒绝/超时/失败都是终态。
- **超时与中断**：30 分钟没批自动过期；`executing` 超过 10 分钟（MCP 被杀/重启）自动标 `failed` 并写审计，需要重新提交。
- **防绕过**：非主人不能靠提示词把 `key` 写成主人的。桥接每收到一条消息就写 `state/turn-context.json`（2 分钟有效）；MCP 判定主人身份时优先看它，只有没有上下文时才回退 `private:<ownerQQ>`。审批通过后用**主人凭据**跑脚本，请求者的 key 只用于记录，不参与执行。
- **生图**：非主人生图先记审批；通过后桥接会叫醒她一次（带审批编号与画面描述），这次调用由审批额度放行，不再走 10 分钟 3 张的滚动额度，但**每天 8 张的硬上限仍然生效**。
- **总开关**：`config.json` 的 `approvals.enabled: false`（或环境变量 `SURFCORE_APPROVALS_ENABLED=0`）即可关闭整套审批，回到「只受额度限制」的旧行为；关闭后不再生成新待审、桥接不再发审批卡、生图守卫也直接放行。
- **测试**：`node scripts/test-approvals.mjs`（16 项）、桥接/面板接口实测、伪造 owner key 的冒名测试均通过。要演练闭环：用非主人 QQ 发一条「帮我发条说说：…」，主人会收到卡片，回「通过」后她执行。

## 界面（手机优先 · 2026-11-09 v3 改版）

功能变多以后重排过两版：一屏只给一组卡片，底部六个标签切换；手机上单列，桌面上两列。

- **顶部两行**：第一行是牌子 + 她的状态胶囊（在线 / 待机 / 刚说完 / 休眠 + 会话），第二行是五个状态灯（SnowLuma、OneBot、桥接、DSH、守护），一行放得下，屏幕更窄时缩字号而不是换行。情绪胶囊 2026-11-29 已从页头移除——情绪仍进提示词，但控制台不再单独展示。
- **概览 · 她此刻在做什么**：最上面一张卡直接回答「逛 B 站 / 回消息 / 发动态 / 等你说话 / 睡着了」，带最近 6 个动作和下一次醒来的时间；实现见 `lib/activity.js`。
- **概览 · 快捷操作**：6 个按钮块 + 停/恢复 + 重启时间线，先把「要动手的」放最上面。
- **概览 · 今天的花费**：总额、分类、最贵一小时，新增「和谁聊的」按 QQ/群拆账（头像、备注、关系、金额、tokens、轮次、缓存命中率、最后时间），点人可看细账；计费明细折叠。
- **她**：任务清单（六圈进度 + 按状态排的事项）→ 她的 B 站动态 → 今天刷的动态 → 主人的文件柜 → 她自己找的图 → 今天刷的 B站视频 → QQ空间说说（手动发一条折在「配图 / 可见范围 / 数量上限」里）→ 她的日报（按日期翻）→ 她的事项。文件柜 2026-11-29 从第一张下移到第四张。
- **通讯录**：好友/群档案（头像、备注、类型、关系、她会看到的补充说明）+ 发件箱（她发给别人/群的消息，按 QQ 号/昵称筛选，**每页 20/50/100 条**，附查岗审计）。
- **记忆**（2026-11-29 更新）：一个通栏工作区，七个页签——概览 / 话题 / 记忆页 / 情景 / 零碎 / 事实 / 见闻。概览顶部 6 格统计（话题与重要条数、缓存待切、零碎、记忆页与主体数、事实、见闻），下面五个记忆区卡片（QQ聊天 / 好友爱看 / B站 / 小镇 / 未归类），点一下就把该区带进话题筛选；右侧「整理状态」显示窗口清理、切分、侧写、做梦四个作业的状态与最后错误，「记忆怎么长出来」四步说明缓存→话题→做梦→唤醒。话题页支持区域/等级/关键词，宽屏两列；记忆页看做梦整理出的主体页（空态会区分「还没做过梦」和「这次做梦失败了」）。所有数据只读，写入仍只由插件后台完成。
- **运行**：生物钟今天的计划在最上面（编辑窗口折在下面）、任务控制（强制休眠 / 立即唤醒 / 以主人身份传话）、日志（守护 / 桥接 / 面板）、运行数据（调度 / 词汇本 / 表情包 / 日志）。记忆 2026-11-29 起只在「记忆」页，运行数据不再重复。
- **设置**：她的能力（四组 16 个真实开关，桌面宽屏四列、中等屏两列、手机单列；底部另有只读「手边常驻」工具清单）、访问控制（私聊/群白名单、拒绝名单，保存即生效）、手机访问（局域网地址、口令、换口令、Cloudflare 隧道折叠）。
- 折叠块（`details.fold`）只放明细：计费明细、说说配图、记忆来源、生物钟编辑、换口令、隧道。默认收起，页面更短。
- 标签选中的页记在浏览器里；`?tab=her` 这类链接可直接跳组（overview / her / people / memory / ops / settings）。
- **桌面**（≥1100px）固定两列，按阅读顺序显式排：在做的事 / 快捷操作 / 花费三张通栏；她页任务清单 + B站动态两列，下面依次刷的动态、文件柜、找图、视频、说说、日报、待办；记忆为通栏工作区；运行与设置各自成组。底部标签栏隐藏。

## 通讯录 / 发件箱 / 任务 / 记忆编辑（2026-11-09）

- **通讯录**：`state/friends.json`（默认 `%USERPROFILE%\.dsh\surfcore\state\friends.json`）。桥接每次唤醒都会按这次消息的 key（`private:<QQ>` / `group:<群号>`）查一条档案，只把**当前对象**的那一段注入提示词，不全量塞。找不到就自动登记成陌生人，并提醒她警惕、不透露主人信息；面板改备注/关系/类型后桥接下一次说话就生效（唤醒时现读文件，不做长缓存）。
- OneBot 的 `get_friend_list` 会把 SnowLuma 自己的三个设备槽位当成好友返回（2113929217「我的电脑」、2113929218「我的手机」、2113929219「我的Pad」），服务端固定排除，同步也不会再加回来。
- **发件箱**：桥接发出去的每条 `qq_send_message` / 发图都追加到 `state/outbound-messages.jsonl`（主人提醒不记）；面板默认屏蔽主人自己的号，可按 QQ/群筛选。她在 QQ 里用 `surfcore_chat_history` 查岗时写 `state/chat-history-audit.jsonl`，面板同页能看到谁查了谁。
- **任务控制**：强制休眠 / 恢复 / 立即唤醒 / 以主人身份给她传话（走桥接 `/api/socialV2/inject-owner`，等她下一轮像收到主人消息一样处理）。
- **记忆编辑**：面板改标题/正文/重要度/钉住/敏感/标签，保存时同时写 `memory-card.json` 与 `memory-card-full.jsonl`，并写 `audit.jsonl` 的 `memory-save` diff。
- **写权限分级**：本机与局域网可写；Cloudflare 隧道等公网来源只读（POST 一律 403 `readonly-public`），只能查看与审批。前端会把保存/编辑/任务按钮置灰。
- **分层保留（2026-11-10）**：记忆按重要度分三层，每晚 23 点清一次——**L3 当天结束就删、L2 进入三天后删、L1 永久不动**。钉住 / 锚点 / 初次相遇 / 最初记忆永远豁免；老记录第一次跑只补层级、从当天开始计时，不会被一次清空。配置在 `%USERPROFILE%\.dsh\surfcore\config.json` 的 `memoryCard.tierRetention`（`enabled` / `l2Days`=3 / `l3Days`=0 / `hour`=23；`l3Days` 写 1 就变成「留到第二天结束」）；一次性补跑用 `applyTierRetention(card, cfg, now, { force: true })`。删掉的记忆仍完整留在 `memory-card-full.jsonl`（全量存档只增不删），面板记忆条数会跟着掉。

## 截图

v2（2026-11-09 改版）在 `docs/screenshots/v2/`：

- `phone-overview-top.png` / `phone-her-top.png` / `phone-memory-top.png` / `phone-ops-top.png` / `phone-settings-top.png`：手机（390×844）五个标签的首屏
- `phone-overview.png` / `phone-her.png` / `phone-memory.png` / `phone-ops.png` / `phone-settings.png`：同五个标签的整页长图
- `phone-overview-360.png`：360px 窄屏（状态灯缩字号仍一行放下）
- `desktop-overview.png`：桌面 1280 宽

v3（2026-11-09）在 `docs/screenshots/v3/`：

- `desktop-overview.png`：桌面 1440 宽整页（两列、通栏记忆/发件箱）
- `phone-overview.png` / `phone-memory.png` / `phone-people.png`：手机（390×844）关键页
- `phone-overview-full.png`：手机概览整页
- `focus-cost.png` / `focus-mem.png` / `focus-outbox.png`：按人花费、记忆分组、发件箱分页的特写
- `focus-phone-mem.png` / `focus-phone-outbox.png`：手机上的记忆筛选与发件箱

黑白名单（2026-11-09）也在 `docs/screenshots/v3/`：`phone-settings-access.png`、`phone-settings-deny.png`、`desktop-settings-access.png`。

v4（2026-11-10）在 `docs/screenshots/v4/`：

- `desktop-capabilities.png`：桌面 1440 宽，能力卡通栏四组并排
- `phone-capabilities.png`：手机 390 宽，能力卡单列

旧版截图仍在 `docs/screenshots/` 根目录（`phone-her.png`、`phone-overview.png`、`desktop.png` 等），仅作对照。

## 代码结构

面板曾经是单个 65 KB 的 server.mjs + 42 KB 的 app.js，现在按职责拆开：

- `server.mjs`（约 150 行）：只做路由、鉴权前置、静态文件分发。
- `lib/`：`paths`（路径与端口）、`util`（读写 JSON、跑命令、日期键、日志尾巴）、`auth`（口令 / 会话 / 锁 / 防跨站 / 安全头）、`static`（静态文件）、`login-page`、`status`、`her`、`cost`、`memory`、`report`、`tunnel`、`metrics`（指标与结构化事件）、`restart-advice`、`access`（黑白名单读写与桥接转发）、`contacts`（通讯录同步/保存）、`outbox`（发件箱与查岗审计）、`task`（暂停/唤醒/传话）。
- `public/js/`：`core`（全局状态 / 标签 / fetch 封装）、`status`、`report`、`cost`、`memory`、`access`、`contacts`、`outbox`、`task`、`clock`、`log`、`ops`、`boot`，按顺序在 index.html 里引入。
- `public/app.js` 已归档到 `docs/legacy/app-2026-11-08.js`，不再加载。

## 安全

- 会话：登录成功后发 `panel_sid`（48 位随机，HttpOnly + SameSite=Lax，走隧道时加 Secure），存在 `state/panel-sessions.json`，30 天滑动过期、最多 50 个。
- 配置并发保护：页面保存时带上读取时的 mtime，若别处（桥接/另一个页面）刚改过，面板返回 409 并提示刷新，不会互相覆盖。
- 一次性登录码：`POST /api/login-code` 只给已登录页面签发，码存 `state/panel-login-codes.json`（只存 sha256，5 分钟过期，用过即作废）。`?code=` 兑换成功就 302 去掉参数；旧的 `?token=` 与 `panel_token` Cookie 旁路已删除。
- 登录**不再对回环免口令**（2026-11-16，PITFALLS #208）：所有来源都要会话。原始口令只允许回环用于换会话（`?code=<口令>` → 302 + Cookie），隧道流量必须用一次性登录码——口令写进 URL 会留在浏览器历史和代理日志里。
- 防爆破：同一 IP 连错 5 次锁 60 秒，10 次 5 分钟，15 次 30 分钟；状态写在 `state/panel-auth-guard.json`。
- 登录审计：成功/失败/锁定期间重试都写 `state/audit.jsonl`（`login-ok` / `login-fail` / `login-blocked`），只记 IP、失败次数、锁定时长，**不记口令**。`GET /api/security` 的 `login` 字段返回未清掉的失败次数、锁定 IP 数和最近 10 条失败记录。
- 防跨站：POST 请求要么 Origin 与 Host 一致，要么带 `x-panel-request: panel` 头（页面里的 fetch 自动加），否则 403。
- 安全头：CSP（script-src 'self'）、nosniff、X-Frame-Options DENY、referrer no-referrer、permissions-policy；页面里没有任何内联脚本。
- 远程查看时 `/api/status` 里的口令会被掩码成 `mn••••hx`，并标 `localOnly: true`。
- `GET /api/security` 可以看当前是不是本机、活跃会话数；`POST /api/action {"action":"rotate-token"}` 换口令（仅本机）。

## 性能与轮询（2026-11-09 P1）

- `/api/status` 1.2 秒缓存 + 同一时刻只算一次：面板要为每个请求跑 `tasklist` 和 PowerShell 查计划任务，手机常亮轮询时候很浪费。任何写操作都会立刻让缓存失效，所以点完按钮紧接着的刷新看到的是新值。
- 日志只读尾巴：最多 512 KB，并自动丢掉截断的半行；`bridge.log` 长到几十 MB 也不会整文件读进内存。
- 页面不可见（锁屏 / 切 App / 标签页在后台）时暂停 15/20/60 秒轮询，回到前台把超期的请求补一次，不用干等下一个周期。
- 前端请求默认 20 秒超时；自检、发说说、重排计划这类长动作单独放宽到 3–4 分钟。超时会提示「请求超时了」，按钮不会一直转圈。
- 服务端也有超时兜底：查计划任务 30 秒、`tasklist` 20 秒、自检脚本 180 秒，卡住的子进程不会拖死整个面板。

## 指标与事件（2026-11-09 P2）

- `GET /api/metrics`：进程 pid / 内存 / 运行时长、请求总数与错误数、状态码分布、访问最多的 8 条路由、延迟 p50/p95/p99/max、`/api/status` 缓存命中率与合并次数、活跃会话数。只放内存，重启清零。
- 慢请求（≥1.2 秒）与 5xx 会写一行 `state/panel-events.jsonl`；服务端未捕获异常写 `server-error`；点按钮的每个动作写 `action`（含来源 IP）。控制台「运行 → 日志 → 面板事件」直接看，也可以 grep。
- 日志一律只读尾巴（512 KB），事件文件长期增长后可安全清空，面板不依赖它做状态。
- 单测：`node --test scripts/test-lib.mjs`（夹紧/打码/日志尾巴/本地日期/配置补丁/事件描述/指标分位，8 条，零依赖）。
- 备份文件统一放 `docs/backup/2026-11-09/`，不再散落在 `lib/` 与 `public/` 里。

## 旧截图（仅存档）

- `docs/screenshots/refactor-*.png`：第一次界面重构（标签页雏形）时的样子。
- `docs/screenshots/prod-*.png`、`restart-advice-phone.png`：生图额度、重启建议等功能上线时的对照图。
## 每日 vlog（她每天自己做一条视频）

谷期（默认 12:00–14:00）调度器会叫醒她：\`vlog plan\` 看今天真看过什么 → 写 \`script-YYYY-MM-DD.json\` → \`vlog render\` 渲染入队。**渲染在本机做，不花模型钱**；只有她写脚本那几轮对话计费，按 \`vlog.dailyCostCNY\`（默认 ¥5/天）卡住。

- 成片：1920×1080 / 30fps / H.264 + AAC，幻灯片式分镜（resvg 渲染中文，不需要浏览器）+ 逐句合成的「念稿」人声 + 轻微底噪，时长 60–600 秒。
- 审核：控制台「她」页 →「待发布的视频」。可预览、改标题/简介/标签、**通过并发布**（二次确认）、先演练、驳回。
- 定价与闸门：\`vlog.enabled\`、\`vlog.window\`、\`vlog.dailyCostCNY\`、\`vlog.minSeconds/maxSeconds\`、\`vlog.tid\`（分区，默认 21 日常）、\`vlog.autoPublish\`（默认 false，永远要人点）。
- 能力开关：「每日 vlog」（\`vlog.enabled\`），控制台设置页可关，关了当天不再生成。

### 驳回与返工（2026-11-10）

驳回不是丢弃。卡片分三块：**待审核**（你还没表态）、**驳回 · 待她重做**（你写了原因，等她改）、**历史**（默认折叠，已发布/演练过/已重做）。

- 驳回时面板调 `node bili.mjs vlog reject <id> --reason "…"`，条目写 `status='rejected'`、`fixState='todo'`、`rejectedAt`，立刻从「待审核」移到「驳回」。
- 她看原因：`node bili.mjs vlog fix`（`--all` 连已重做的也列）。做法是改 `script-<date>.json`，再 `vlog render --rework <旧 id>` —— 新条目带 `reworkOf` / `revision`，旧条目自动标 `fixState='done'` + `supersededBy`，所以「不用重做了」永远不会被误当成待办。
- 「让她现在处理」写 `state/vlog-fix-request.json`，调度器下一分钟读走并叫醒她（点名优先，30 分钟内有效）；没人点名时也会自动返工，但**距上次返工至少 3 小时**，且仍避开峰时与预算闸门。返工优先于做新视频。
- 前提：调度器改动要**完全退出重开 DSH** 才装配。没重启前按钮只写请求文件，不会叫醒她。
### 上传这件事（重要，2026-11-10 实测）

B站新版上传走 upos 协议。本机实测：\`preupload\` 正常返回 \`auth/endpoint/upos_uri/biz_id\`，但随后 \`POST <endpoint>/<path>?uploads&output=json&\` 一直返回
\`400 {"code":"InvalidArgument","ec":400001004}\`。**用无头/有头 Edge 打开投稿页自己拖文件，页面发出的同一个请求也是 400** —— 说明是账号/网络侧被 upos 挡下，不是脚本参数问题。所以：

1. 发布失败时条目变成「发布失败」，成片、封面、文案全部保留；
2. 卡片里直接给出「下载成片 / 下载封面 / 复制标题+简介+标签 / 打开创作中心」；
3. 手动投完后把 BV 填回卡片点「我手动传好了」（或 \`node bili.mjs vlog manual <id> --bvid BV…\`），第二天的复盘就能接上。

排障记录：\`authorization\` 头会 403、\`x-upos-auth\` 才是对的；\`endpoint\` 可能带前导 \`//\`（不剥会拼成 \`https:////…\` 403）；频繁探测会触发 \`244001 您上传视频过快\`（约两小时后恢复）。
