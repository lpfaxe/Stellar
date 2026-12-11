# 扩展开发（P2）

扩展是**本地代码**：默认关闭，只有在控制台/管理接口显式启用后才会 `import()`。
扩展可以注册工具（给模型调用）、面板卡片、定时任务和 HTTP 路由；注册失败会直接报错，不会静默半生效。

## 1. 快速开始

在 `stellar/` 目录：

```bash
node scripts/scaffold-extension.mjs extension demo-ext "演示扩展"
node scripts/scaffold-extension.mjs tool demo-ext echo
node scripts/scaffold-extension.mjs card demo-ext status "演示状态"
```

等价 npm 脚本：

```bash
npm run new:extension -- demo-ext "演示扩展"
npm run new:tool -- demo-ext echo
npm run new:card -- demo-ext status "演示状态"
```

生成的结构：

```
plugins/stellar/extensions/demo-ext/
  manifest.json          # 权限与入口
  index.js               # activate(api)：扫描 tools/ 与 cards/ 并注册
  tools/echo.js          # export const tool = {...}
  cards/status.js        # export const card = {...}
```

模板目录是 `_template/`（下划线开头，宿主不会加载）。脚手架复制模板并替换 `__ID__` / `__NAME__`。

## 2. manifest.json（v2）

```json
{
  "id": "demo-ext",
  "name": "演示扩展",
  "version": "0.1.0",
  "description": "一句话说明",
  "entry": "index.js",
  "enabled": false,
  "requiresRestart": false,
  "author": "local",
  "capabilities": ["actions"],
  "permissions": {
    "tools": ["echo"],
    "cards": ["status"],
    "jobs": ["heartbeat"]
  }
}
```

| 字段 | 说明 |
| --- | --- |
| `id` | 小写字母开头，2–32 位，只含 `a-z0-9_-`；必须与目录名一致 |
| `name` | 展示名 |
| `entry` | 入口相对路径，默认 `index.js` |
| `enabled` | 初始是否启用；**模板必须 false** |
| `permissions.tools` | 允许注册的工具名（不带命名空间） |
| `permissions.cards` | 允许注册的卡片 id |
| `permissions.jobs` | 允许注册的任务 id |
| `capabilities` | 旧字段，保留兼容；不做权限判断 |

**权限是硬闸**：`registerTool` / `registerCard` / `registerJob` 不在对应数组里会抛中文错误，整个扩展激活失败（`{ok:false,error:"激活失败：工具 x 没有在 manifest.permissions.tools 里声明"}`）。

## 3. 工具（registerTool）

```js
export const tool = {
  name: 'echo',
  description: '把 text 原样回显，用来确认扩展工具链通了。',
  input: {
    text: { type: 'string', required: true, description: '要回显的文字' },
    count: { type: 'integer', required: false },
  },
  async handler(args) {
    return { ok: true, echo: args.text, count: args.count ?? 0 };
  },
};
```

- 参数类型只支持 `string` / `number` / `integer` / `boolean`；其他类型直接拒绝，避免扩展偷偷引入复杂 schema。
- 工具在模型侧的名字是 `stellar_ext_<扩展id>_<工具名>`，例如 `stellar_ext_demo_ext_echo`。
- 返回值：对象会被 JSON 序列化后包成 MCP `text` 内容；也可以直接返回 `{ content: [...] }`。
- 执行超过 30 秒返回 `EXT_TOOL_TIMEOUT`（`ok:false` + `hint`）。
- 扩展停用/进程退出后，工具由 MCP 在约 1.5 秒内摘除；新增工具同理（MCP 监听注册表，不需要重启 DSH）。
- 如果工具被 profile 或 topic 过滤掉，MCP 日志会写「没有注册成功」，但不会静默换名。

失败返回示例（模型看得到，可直接转述）：

```json
{"ok":false,"code":"EXT_TOOL_ERROR","error":"具体错误","hint":"到控制台「开发者面板 → 扩展」查看日志"}
```

## 4. 面板卡片（registerCard）

```js
export const card = {
  id: 'status',
  title: '演示状态',
  tab: 'developer',
  order: 42,
  html: '<p>这张卡由扩展注册。</p>',
};
```

- 卡片 id 在面板里是 `ext_<扩展id>_<卡片id>`。
- `tab` 只能是 `overview` / `her` / `people` / `memory` / `town` / `settings` / `developer`。
- `order` 越小越靠前（默认 500）。
- `html` 会被清理：`<script>`、`<style>`、`<iframe>`、`<form>`、`on*` 事件属性、`srcdoc`、`javascript:` 链接都会去掉；上限 200000 字符。
- 面板每 15 秒拉一次 `/api/cards`：扩展卡片出现、更新、停用后消失都是自动的；不需要刷新页面。
- 卡片里不要放敏感信息（HTML 会进面板响应）。

## 5. 定时任务（registerJob）

```js
api.registerJob({
  id: 'heartbeat',
  everyMs: 3600000, // 夹在 1000 到 86400000 之间
  run: async () => {
    api.log('每小时一次');
  },
});
```

- 任务 id 在注册表里是 `<扩展id>.<任务id>`。
- 任务在插件进程里跑；扩展停用/插件退出后自动 `clearInterval`。
- `run` 抛错会写插件日志（带扩展 id），不会把插件主流程打挂。
- 任务不适合做长耗时工作：超过秒级的逻辑请拆小，或改成路由 + 外部调度。

## 6. HTTP 路由

沿用旧接口：

```js
api.registerRoute('GET', '/status', async (req, res) => { ... });
```

实际路径是 `/dsh-stellar/ext/<扩展id>/status`。只允许本机回环访问（插件侧校验）。
路由与工具/卡片不同：路由不写进注册表，面板进程不直接调用它。

## 7. 启用 / 停用

控制台管理接口（需要面板登录 cookie 与 `x-panel-request: panel`）：

```http
POST /dsh-stellar/api/extensions
{"action":"toggle","id":"demo-ext","enabled":true}
```

返回 `{ok:true, ...}` 才表示激活成功；失败会带 `error`。启用状态写在
`~/.dsh/stellar/extensions.json`，注册表写在 `~/.dsh/stellar/extensions/registry.json`。

**默认关闭**是安全边界：扩展是本地代码，启用等于把执行权交给它。不要让扩展从网络下载并执行代码。

## 8. 目录与数据

| 路径 | 用途 |
| --- | --- |
| `plugins/stellar/extensions/<id>/` | 扩展代码（随仓库分发） |
| `~/.dsh/stellar/extensions.json` | 启用状态与扩展配置 |
| `~/.dsh/stellar/extensions/registry.json` | 工具/卡片/任务注册表（插件进程写，MCP 与面板读） |
| `~/.dsh/stellar/extensions/<id>/` | 扩展自己的 `api.dataDir` |

不要把 token、cookie、真实 QQ 号写进扩展代码或卡片 HTML。发布前跑
`node scripts/privacy-scan.mjs --strict`。

## 9. 失败与排查

| 现象 | 原因 / 下一步 |
| --- | --- |
| 面板顶部出现「卡片清单读取失败」横幅 | 看 `/api/cards` 响应里的 `code`；修好 `index.html` 或 `registry.json` 后点「重试」 |
| 工具列表里没有 `stellar_ext_*` | 扩展没启用、激活失败、被 profile/topic 过滤，或 MCP 还没刷新；看 `plugin.log` 的 `[ext]` 行 |
| 调用扩展工具返回 `EXT_HOST_UNREACHABLE` | 插件进程不在或注册表端口过期；重启 DSH 后重试 |
| 返回 `EXT_TOOL_NOT_FOUND` | 扩展已停用或工具名不对；控制台重新启用 |
| 卡片不出现 | tab 不在白名单、HTML 被清理后为空、扩展未激活；看注册表 `cards` |
| 激活报「没有在 manifest.permissions...声明」 | 把名字补进 manifest 对应权限数组 |

## 10. 测试

```bash
node scripts/test-extension-api.mjs
```

覆盖：宿主注册工具/卡片/任务、权限拒绝、卡片 HTML 清理、工具 HTTP 回显、
未授权 401、MCP 注册表解析与动态装卸、面板清单合并、模板与脚手架存在。
新增扩展相关代码后，把测试加进 `scripts/test-quick.mjs` 与 `scripts/test-audit.mjs`。
