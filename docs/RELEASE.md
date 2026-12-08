# 发布流程（RELEASE）

> 本文件描述**这个仓库**怎么发版。任何会话发布前都要重读这里 + 现读仓库状态，不要凭记忆。
> 仓库只有一个长期分支 `main`，发布就是往 `main` 推一个「清单与文件逐字节一致」的提交。

## 一、发布到底是什么

用户拿到仓库后，`release/install-manifest.json` 是他校验本地文件有没有被改坏的唯一依据：
清单里每个路径都对着一个 sha256。所以一次发布 = **代码提交 + 清单提交**，两件事分开做、顺序固定。

```
① git commit 代码/文档改动
② node scripts/release-manifest.mjs        # 按 HEAD 的 blob 生成清单
③ git add release/install-manifest.json && git commit
④ git push
```

**顺序反了一定假红**：清单算的是 HEAD 里的字节，你还没提交新代码就校验，当然对不上。

## 二、三条门禁（缺一条就不许推）

| # | 门禁 | 命令 | 通过标准 |
| --- | --- | --- | --- |
| 1 | 全部测试 | `node scripts/test-audit.mjs`（**后台跑**，前台 120 秒会被外层超时掐断） | 最后一行 `Audit suite: N/N scripts passed`，无 `FAILED` |
| 2 | 清单与 HEAD 逐字节一致 | `node scripts/release-manifest.mjs --verify-ref HEAD` | `问题 0 个` |
| 3 | 没有隐私与凭据 | `node scripts/privacy-scan.mjs --strict` | 「未发现敏感信息」 |

推完再核对一次线上：`node scripts/release-manifest.mjs --verify-ref origin/main` 必须同样是「问题 0 个」。

## 三、版本号

版本号在 `package.json` 与 `CHANGELOG.md` 两处，改法：

```bash
node scripts/version.mjs bump patch     # 或 minor / major
node scripts/version.mjs check          # 复核三处是否一致
```

| 改了什么 | 升哪一位 |
| --- | --- |
| 修 bug、改文案、补文档 | patch |
| 加功能、加工具、加配置项（旧配置仍能读） | minor |
| 改了配置格式 / 协议 / 目录结构，旧数据要迁移 | major |

CHANGELOG 只写`## [x.y.z] - YYYY-MM-DD` 一个新段，分「新增 / 修复 / 变更」三节；历史段不要无限增长。

## 四、推之前自己问四个问题

1. **`git status --porcelain` 干净吗？** 有脏文件先确认是不是自己改的。
2. **`git ls-files` 里有没有不该进仓库的东西？** 特别看 `config.json`（在 `.gitignore` 里）、`state/`、`node_modules/`、任何 `*.log`。
3. **新增的图片/文档带没带本机信息？** 截图里出现真实 QQ 号、群名、路径都不行；`privacy-scan --strict` 会查，但它只认规则表。
4. **`.gitattributes` 有没有漏？** `*.bat` / `*.cmd` / `*.ps1` 必须是 `-text`，否则换行被转换后哈希对不上。

## 五、发布后

- 在 GitHub 上打 tag：`git tag -a vX.Y.Z -m "Stellar vX.Y.Z" && git push origin vX.Y.Z`；
- Release 的标题只写 `Stellar vX.Y.Z`，不要塞功能清单——那些写在 body 与 CHANGELOG 里；
- 用 GitHub 的「Download ZIP」下一个包，解压后跑 `node scripts/release-manifest.mjs --verify <解压目录>`，必须「不符 0 / 缺失 0」。

## 六、出错怎么回滚

| 情况 | 处理 |
| --- | --- |
| 提交了但没推 | `git reset --hard HEAD~1`，改完重来 |
| 已推送，清单对不上 | 补一个提交只改清单（不要 force push 改写历史） |
| 推错了 tag | 删远端 tag（`git push origin :refs/tags/vX.Y.Z`）后重打；Release 删掉重建 |
| 用户升级后坏了 | 让用户回退到上一版 zip；定位后发 patch，**不要改写已发布 tag** |

## 七、已知坑

1. **中文路径**：`git` 默认转义非 ASCII 路径，脚本要 `-c core.quotePath=false` 才能正确读文件名。
2. **清单与工作区**：`release-manifest.mjs` 读的是 git 对象，所以工作区脏着也能生成——但那不是你想要的清单，先提交再生成。
3. **本机没装 git**：`release-manifest.mjs` 的 git 模式会失败并回退到 worktree 模式（`source=worktree`），这种清单**不能**用于发布。
4. **不要用 `git add -A`**：运行时会往 `state/` 写东西，`add -A` 有可能把临时文件带进去。只 add 明确的路径。
5. **`npm publish` 不适用**：这是 `private: true` 的仓库，只走 GitHub。

## 八、发布记录

| 版本 | 日期 | 提交 | 说明 |
| --- | --- | --- | --- |
| 1.0.0 | 2026-11-14 | `v1.0.0` | 首个公开版本：QQ × B站 × QQ空间，记忆库重建，完整面板随仓库发布 |
| 1.0.1 | 2026-11-14 | `v1.0.1` | 设置页「记忆」页签能看新记忆库（只读 `GET /dsh-stellar/api/memory-db`） |
| 1.0.2 | 2026-11-14 | `v1.0.2` | `Stellar.exe` Windows 单文件启动器（自带整仓压缩包） |
| 1.0.3 | 2026-11-15 | `v1.0.3` | 设置页「她」页：三档运行模式 + 待办列表 |
| 1.0.4 | 2026-11-15 | `v1.0.4` | 修 B站 页整页白屏（`BiliTab` 少了 `goTab` 入参） |
| 1.0.5 | 2026-11-16 | `v1.0.5` | 本机打开控制台也要先换会话（PITFALLS #208） |
| 1.0.6 | 2026-11-16 | `v1.0.6` | B站记忆不再每轮灌进提示词，只留身份锚点 |
| 1.0.7 | 2026-11-20 | `v1.0.7` | 能读合并转发里的文档（`forwardFiles`） |
| 1.0.8 | 2026-11-20 | `v1.0.8` | `stellar_file_save` 存进文件柜（同名不覆盖、512 MB 上限） |
| 1.0.9 | 2026-11-21 | `v1.0.9` | 控制台看得见「她现在在跑什么、什么时候结束」 |
| 1.1.0 | 2026-11-22 | `v1.1.0` | 小镇按需取信息（`now`/`album`）+ 相册镜像、B站 `find`、记忆日切与备注名、空间 7 条/周、参考库停用 |

## 九、以后同步：一条命令

### 一次性配置（每台机器做一次）

1. **存 token**（GitHub → Settings → Developer settings → Personal access tokens，勾 `repo`；或沿用 `gh auth login` 拿到的令牌）：
   ```bash
   node .tools/save-token.mjs <token>
   ```
   令牌用 Windows DPAPI（CurrentUser）加密写进 `.tools/github-token.dpapi`，**不进仓库**（`.tools/` 在 `.gitignore` 里），换机器/换 Windows 账户解不开是预期行为。
2. **让 git 用它**：
   ```bash
   git config --global credential.https://github.com.helper '!node "<仓库绝对路径>/.tools/git-credential-stellar.mjs"'
   ```
   之后 `git push` 不再问用户名密码。`.tools/README.md` 里有同样的说明。
3. **Release 需要 `gh`**：放到 `.tools/bin/gh.exe`（免安装 zip 解出来即可），或装进 PATH，或设 `GH_BIN`。

### 平时就这一条

```bash
node scripts/sync-github.mjs            # 生成清单 → 校验 → 隐私扫描 → 推 main → 打 tag → 建 Release（附 Stellar.exe）
node scripts/sync-github.mjs --dry-run  # 只跑到门禁，不动远端
node scripts/sync-github.mjs --no-release
```

Windows 上也可以直接双击 `同步到GitHub.bat`（就是把上面这条包了一层，失败会停住给你看）。

脚本自己会做的事与失败时的下一步：

| 情况 | 脚本行为 |
| --- | --- |
| 工作区有未提交改动 | 拒绝发布，列出前 15 个脏文件（先提交，**别用 `git add -A`**） |
| 清单与 HEAD 不一致 | 先重新生成清单；若清单有变化会自动补一个「release: 重新生成安装清单」提交 |
| 隐私扫描命中 | 停下来打印命中，提示「真泄露改占位符 / 误报进 privacy-rules.json」 |
| `v<版本>` 标签已存在 | 指向当前 HEAD 就跳过；指向旧提交则拒绝（先去 `node scripts/version.mjs bump patch`） |
| 没有 `dist/Stellar.exe` | 自动 `node scripts/build-windows-exe.mjs` 构建 |
| Release 已存在 | 追加/覆盖资产（`gh release upload --clobber`），不动说明 |
| 收尾 | 再跑 `--verify-ref origin/main`，必须「问题 0 个」 |

> 发布纪律没变：三条门禁还是硬门槛，`sync-github.mjs` 只是把它们串起来，不能跳。
