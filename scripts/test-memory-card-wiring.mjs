// 记忆卡「接线」静态回归：核心模块单测通过，不代表桥接/调度器/控制台真的用上了它。
// 这里只读源码断言关键接线，不启动服务、不写真实数据。
import assert from 'node:assert/strict';
import { readBridgeSource } from './bridge-source.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const bridge = readBridgeSource(path.join(root, 'src', 'bridge.js'));
const scheduler = read('plugins/stellar/lib/scheduler.js');
const index = read('plugins/stellar/lib/index.js');
const client = read('plugins/stellar/lib/client.js');
const paths = read('plugins/stellar/lib/paths.js');
const store = read('plugins/stellar/lib/store.js');
const memoryCore = read('src/memory-card.js');
const memoryPlugin = read('plugins/stellar/lib/memory-card.js');

// 1) 桥接：消息进来写 inbox；QQ 提示词两条路径都注入记忆卡；有容量告警私聊端点。
assert.match(bridge, /appendMemoryInboxEvent\(MEMORY_CARD_PATHS/, '桥接没有把消息写入记忆卡 inbox');
assert.match(bridge, /recordMemoryInboxEvent\(\{ key, kind, event, plainContent, textContent, isOwner, quoteTargetIsSelf \}\)/, '桥接没有在 handleIncoming 里记录记忆');
assert.match(bridge, /recordSelfMemoryEvent\(key, sent\.join\('\\n'\)\)/, 'v2 发送没有记录她自己的发言');
assert.match(bridge, /recordSelfMemoryEvent\(key, text\)/, 'v1 发送没有记录她自己的发言');
assert.match(bridge, /isSelf: true/, '桥接 inbox 自发言没有 isSelf 标记');
assert.match(bridge, /const memoryBlock = memoryCardPromptBlock\(/, 'v1/chat 角色提示没有注入记忆卡');
assert.match(bridge, /if \(readUnifiedMemorySettings\(\)\.engine === 'db'\) return '';/, '桥接的 memoryCardPromptBlock 没有在 engine=db 时短路');
// 2026-11-15 起 engine='db' 时旧卡退役（v2 唤醒走新库目录），card 模式下仍读旧卡，两种分支都要钉住。
assert.match(bridge, /const cardRetired = memorySettings\.engine === 'db'/, 'v2 唤醒没有判断旧卡是否退役');
assert.match(bridge, /const withCard = !cardRetired &&/, '旧卡退役后仍可能被注入');
assert.match(bridge, /const memoryCardText = \(cardRetired \|\| dbCatalogOn\) \? '' : blendMemoryBlocks\(/, '旧卡退役后没有跳过 blendMemoryBlocks');
assert.match(bridge, /\/api\/memory-card\/notify/, '桥接缺少记忆卡容量告警端点');
assert.match(bridge, /memoryCard: memoryDbEngine\(\) \? '' : \(memoryMode\(\) === 'vector' \? '' : memoryCardPromptBlock\(key\)\)/, 'qq_get_prompt 在 engine=db 时仍返回旧卡');

// 2) B站 调度器：每次醒来的统一上下文里有记忆卡（仅 B站 公开 scope）。
assert.match(scheduler, /memoryCardPromptBlock\('bili'\)/, 'B站调度器没有注入记忆卡');
assert.match(scheduler, /memoryCardBlockForBili\(\)/, 'B站记忆卡块没有接进 identityContextLines');

// 3) 插件：定时维护 + 控制台 API + 生命周期清理。
assert.match(index, /startMemoryCardTimer\(\{ log: pluginLog, callBridge \}\)/, '插件没有启动记忆卡定时维护');
assert.match(memoryPlugin, /function cardRetiredNow\(/, '插件没有判断旧卡是否退役');
// 2026-11-22：退役判定改成与桥接同一个配置源（原来读 $DSH_HOME 旧壳，engine=db 只生效一半）。
assert.match(memoryPlugin, /return memoryPipelineRetiredNow\(\);/, '插件退役判定没有走共享的 memory-engine');
// 退役后维护函数直接早退，并清空三份注入产物（这一步不能省，否则「停了但提示词还在」）。
assert.match(memoryPlugin, /retired: true, changed, status: memoryCardStatusNow\(config\)/, '退役后维护函数没有早退并清空产物');
assert.match(memoryPlugin, /function clearPromptOutputs\(now\)/, '退役后没有清空注入产物');
assert.match(memoryPlugin, /started: false, retired: true/, '退役后定时器仍然启动');
assert.match(memoryPlugin, /if \(cardRetiredNow\(\)\) return '';/, '退役后 memoryCardPromptBlock 仍返回旧卡');
assert.match(index, /\/memory-card/, '插件缺少记忆卡 API 路由');
assert.match(index, /handleMemoryCard/, '插件缺少记忆卡处理器');
assert.match(index, /memoryCard: memoryCardStatusNow\(\)/, '概览没有记忆卡状态');
assert.match(index, /memoryCardTimer\?\.stop/, '插件销毁时没有停记忆卡定时器');

// 4) 控制台：容量条 / 弹窗 / 规则面板。
assert.match(client, /function MemoryCardPanel/, '控制台缺少记忆卡面板');
// 2026-11-15：记忆改走 memory.db（事实 / 见闻区 / 话题），容量告警弹窗已删除——
// 旧告警盯的是 memory-card.json 的字符数，新体系没有「卡满」这一说。这里改成钉住它确实没了。
assert.ok(!client.includes('记忆卡快满了'), '容量告警弹窗应该已经删掉（旧记忆卡体系）');
// 压缩按钮留在 MemoryCardPanel 里（engine=card 时仍可用），这里只钉住「卡满」弹窗没了。

// 4b) 主人私聊读白名单群：核心过滤、运行时白名单、设置页开关必须同源。
assert.match(memoryCore, /privateReadsGroups/, '核心模块缺少主人私聊读群记忆开关');
assert.match(memoryCore, /群里的近况/, '核心模块缺少群近况小节');
assert.match(memoryCore, /ownerPrivateKey/, '核心模块缺少主人私聊身份边界');
assert.match(memoryCore, /privateDeniedGroups/, '核心模块缺少黑名单群排除');
assert.match(memoryPlugin, /memoryCardRuntimeSharing/, '插件缺少 QQ 白名单运行时注入');
assert.match(memoryPlugin, /ownerPrivateKey/, '插件缺少主人私聊 key');
assert.match(memoryPlugin, /privateAllowedGroups/, '插件缺少白名单群注入');
assert.match(client, /主人私聊可读群记忆/, '设置页缺少主人私聊读群记忆开关');
assert.match(client, /privateGroupLimit/, '设置页缺少群记忆条数上限');
assert.match(client, /privateGroupChars/, '设置页缺少群记忆字数上限');
assert.match(client, /privateGroupIds/, '设置页缺少可读群号过滤');

// 5) 路径与默认配置：QQ/B站 注入块是文件契约，默认值与核心模块同源。
assert.match(paths, /MEMORY_CARD_PROMPT_QQ/, 'paths.js 缺少 QQ 注入块路径');
assert.match(paths, /MEMORY_CARD_PROMPT_BILI/, 'paths.js 缺少 B站 注入块路径');
assert.match(paths, /MEMORY_CARD_FULL_JSONL/, 'paths.js 缺少全量卡 JSONL 路径');
assert.match(paths, /MEMORY_CARD_FULL_STATS/, 'paths.js 缺少全量卡 stats 路径');
assert.match(store, /DEFAULT_MEMORY_CARD_CONFIG/, '合体层默认配置没有引用记忆卡默认值');

// 5b) 全量卡只存档：桥接/调度器**不能**读它，否则「平时只加载衰减卡」就失效了。
assert.equal(bridge.includes('MEMORY_CARD_FULL'), false, '桥接不应读取全量卡');
assert.equal(scheduler.includes('MEMORY_CARD_FULL'), false, 'B站调度器不应读取全量卡');
assert.match(index, /\/memory-card\/full/, '插件缺少全量卡只读路由');
assert.match(index, /fullMemoryCardSnapshot/, '插件缺少全量卡快照');
assert.match(client, /function FullMemoryCardPanel/, '控制台缺少全量记忆卡面板');
assert.match(client, /当前提示词加载：/, '控制台没有明确标出当前加载的是哪张卡');
assert.match(client, /全量记忆卡（只存档）/, '控制台没有全量卡标识');
assert.match(client, /衰减卡字数上限/, '控制台没有衰减卡字数上限输入（用户可改）');
assert.match(client, /全量卡上限（GB）/, '控制台没有全量卡 GB 上限输入');
assert.match(client, /设为初次相遇/, '控制台没有“设为初次相遇”入口');
assert.match(client, /合并为一个事件/, '控制台没有“合并为一个事件”入口');
assert.match(client, /合并后置顶/, '控制台没有合并后置顶选项');
assert.match(index, /merge-memories/, '插件动作白名单没有 merge-memories');
assert.match(client, /初次相遇：/, '控制台没有显示当前初次相遇');
assert.match(index, /set-first-meet/, '插件动作白名单没有 set-first-meet');
assert.match(client, /最初/, '控制台没有「最初」说明/标记');

// 6) 真实 bridge.js（VM fixture）：注入块能读、主人消息能进 inbox、不会写真实 ~/.dsh。
const { bridgeHarness } = await import('./audit-bridge-harness.mjs');
const harness = await bridgeHarness({ config: { ownerQQ: 123, allow: { private: ['123'], groups: ['456'] } } });
try {
  const memoryDir = path.join(harness.temp, 'dsh', 'stellar', 'memory');
  fs.mkdirSync(memoryDir, { recursive: true });
  fs.writeFileSync(path.join(memoryDir, 'memory-card-prompt-qq.md'), '【测试记忆卡】主人第一次对角色说话，要永远记得。');
  assert.match(harness.memoryCardPromptBlock(), /测试记忆卡/, '桥接没有读到记忆卡注入块');
  assert.match(harness.currentRoleHint(), /测试记忆卡/, 'v1/chat 角色提示没有拼上记忆卡');
  harness.recordMemoryInboxEvent({
    key: 'private:123',
    kind: 'private',
    event: { user_id: '123', sender: { nickname: '主人' }, self_id: '999' },
    plainContent: '今天想你了',
    textContent: '今天想你了',
    isOwner: true,
    quoteTargetIsSelf: false,
  });
  harness.recordSelfMemoryEvent('private:123', '测试她的回复');
  const inboxLines = fs.readFileSync(path.join(memoryDir, 'memory-inbox.jsonl'), 'utf8').trim().split('\n');
  assert.equal(inboxLines.length, 2, '主人消息 + 她自己的发言没有都写进 fixture inbox');
  assert.match(inboxLines[0], /今天想你了/);
  assert.match(inboxLines[1], /测试她的回复/);
  assert.match(inboxLines[1], /"isSelf":true/);
  assert.equal(inboxLines[0].includes('sk-'), false);
} finally {
  await harness.close();
}

console.log('memory-card wiring: OK');
