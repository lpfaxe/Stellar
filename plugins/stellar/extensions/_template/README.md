# 扩展模板

复制整目录并改 `manifest.json` 的 `id` / `name`，或者直接用脚手架：

```bash
node scripts/scaffold-extension.mjs extension my-ext "我的扩展"
```

然后：

1. 在 `manifest.json` 的 `permissions` 里声明要用的工具、卡片、任务名；
2. 在 `tools/<name>.js` 导出 `tool`，在 `cards/<name>.js` 导出 `card`；
3. 重启 DSH（工具面变化需要重启）或在控制台扩展页启用/停用（卡片 15 秒内刷新）。

默认 `enabled: false`：扩展是本地代码，只有显式开启才会 `import()`。
