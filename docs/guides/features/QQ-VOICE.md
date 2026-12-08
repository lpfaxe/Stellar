# QQ 语音（QQ-VOICE）

> 回答三个问题：**她能不能发语音**（能，默认关）、**一条语音怎么走完**、**发不出去时看什么**。

---

## 0. 出厂状态：关

`config.json` 里两处都是 `false`：

```json
"socialV2": {
  "voice": { "enabled": false, "provider": "dsh-plugin-tts", "engine": "edge", "tts": { "voice": "zh-CN-XiaoxuanNeural" } },
  "tools": { "sendVoice": false }
}
```

- `voice.enabled` 是**发送能力**的总闸（桥接侧）：关着时端点直接回 `VOICE_DISABLED`。
- `tools.sendVoice` 是**工具注册**的开关：关着时 `qq_send_voice` 根本不在她的工具列表里。

两个都打开、且装好了合成插件，她才真的会说话。

## 1. 它需要什么

| 依赖 | 说明 |
| --- | --- |
| `@memef1f1y/dsh-plugin-tts` | 真正合成音频的外部 DSH 插件（默认走 Edge TTS）。没装时插件端点不可达，返回 `VOICE_TTS_UNAVAILABLE` |
| ffmpeg | 切片后拼接；`socialV2.voice.ffmpegPath` 可指定绝对路径 |
| SnowLuma 2 | 把 mp3 转成 QQ 的 SILK 并发送，桥接再回读 `get_msg` 校验 |
| （可选）RVC 运行库 | 只有 `voice.engine="rvc"` 才需要；音色包与启动脚本不进安装包 |

## 2. 一条语音怎么走完

```
她调用 qq_send_voice(text)
  → 桥接 POST /api/socialV2/send-voice（x-agent-token 鉴权）
  → 模式/工具开关/触发范围/额度/限流/静默 六道闸
  → 插件 POST /dsh-tts-api/speak 拿 mp3
  → 落 state/voice-out/（只留最近 60 个）
  → OneBot record 段 → SnowLuma 转 SILK → QQ
  → 网关 /get_msg 回读，标 verified
```

- **切片**：按 45 字切，合成后 ffmpeg concat；整条超过 60 秒直接拒发（`VOICE_TOO_LONG`）。
- **额度**：默认每分钟 2 条、每小时 6 条、每天 20 条（`maxPerMinute` / `maxPerHour` / `maxPerDay`），超了回 `VOICE_BUDGET`。
- **谁能触发**：`voice.trigger.who` —— `owner`（只有主人，默认）或 `anyone`；`trigger.members` 可加白名单。

## 3. RVC 变声（可选）

`voice.engine` 两个值：

| engine | 行为 |
| --- | --- |
| `edge`（默认） | 插件直接出 Edge TTS 音频，谁都能用 |
| `rvc` | 先探 `voice.rvc.baseUrl` 的 `/health`；没起来按 `launcher` 拉起（最多 30 秒），再用 Edge 生成底音、本地变声 |

`voice.rvc` 里的 `model` / `index` 指向音色包；`f0UpKey` / `indexRate` / `protect` / `rmsMixRate` / `f0Method` 是变声参数（每 +1 个 `f0UpKey` 升一个半音，想更「可爱」先动它）。运行库和音色包都在仓库外，`config.example.json` 只给结构。

RVC 挂了返回 `VOICE_RVC_DOWN`，文字消息完全不受影响。

## 4. 失败时看什么

| code | 意思 | 怎么办 |
| --- | --- | --- |
| `VOICE_DISABLED` | `voice.enabled` 是 false | 打开发送能力 |
| `VOICE_TOOL_DISABLED` | `tools.sendVoice` 是 false | 打开工具开关 |
| `VOICE_TRIGGER_DENIED` | 当前人来发语音不在 `trigger` 范围 | 改 `who` 或加 `members` |
| `VOICE_BUDGET` | 额度用完 | 等窗口过去，或调额度 |
| `VOICE_TEXT_TOO_LONG` | 超过 120 字 | 改回文字 / 缩短 |
| `VOICE_TTS_UNAVAILABLE` | 插件没装、没起、或合成抖动 | 装上插件；桥接会自己重试 3 次（1.5s / 5s） |
| `VOICE_RVC_DOWN` | RVC 服务起不来 | 手动跑 `start-rvc-server.bat` 或改回 `edge` |
| `VOICE_TOO_LONG` | 音频超过 60 秒 | 缩短文本 |
| `VOICE_SEND_FAILED` | OneBot 侧发送失败 | 看桥接日志与 SnowLuma 状态 |

**不要重试同一条**：错误码里的 hint 就是让人改回 `qq_send_message` 发文字，文字通道不受语音链路影响。

## 5. 数据与隐私

- 文本会发到合成插件，再由插件发到 Edge TTS 的云端（`api.msedgeservices.com`）；不想出网就把 `voice.enabled` 保持关闭。
- 生成的 mp3 在 `~/.dsh/stellar/state/voice-out/`，只留最近 60 个，删了不影响任何记忆。
- 语音本身**不进记忆库**：记忆里存的还是那句话的文字。

## 6. 自检

```bash
node scripts/test-voice-retry.mjs      # 合成抖动重试（5 条）
node scripts/test-snowluma-conn.mjs    # 账号锁 + 连接探测（29 条）
npm run test:regressions               # R1–R18
```
