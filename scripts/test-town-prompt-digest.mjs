#!/usr/bin/env node
// test-town-prompt-digest.mjs —— 小镇提示：唤醒只留指针，规则/近况按需读（2026-11-30）。
//
// 全离线：只用临时目录里造的 status.json，不连小镇、不碰真数据目录。
// 覆盖：从 recall 抠当天那两句、去掉说话人前缀与句末标点、重复去重、
//       24 小时过期就不提、金额/大厅桌数、短指针、按需文件、坏文件不炸。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const mod = await import(pathToFileURL(path.join(root, 'src', 'town-prompt.js')).href)

let pass = 0
let fail = 0
function ok(cond, label) {
  if (cond) { pass += 1; return }
  fail += 1
  console.error('  ✗ ' + label)
}

const RECALL = [
  '【小镇存档 · 这三天玩到（游戏）】',
  '今天（11-22）：鱼丸·柚：鱼丸·柚约Fugu在咖啡馆见了面，聊了打招呼约她出来、咖啡馆新甜点。；守灯：回港的时候顺手修了网。；鱼丸·柚：鱼丸·柚答应Fugu看完咖啡馆回来告诉Fugu甜点值不值。',
  '昨天（11-21）：和老张下了三盘棋。',
].join('\n')

// ---- todayDigestFromRecall ----
{
  const text = mod.todayDigestFromRecall(RECALL)
  ok(text.includes('鱼丸·柚约Fugu在咖啡馆见了面'), '抠出今天第一件事')
  ok(!text.startsWith('鱼丸·柚：'), '去掉了说话人前缀')
  ok(!text.includes('。'), '去掉了句末句号')
  ok(!text.includes('。；'), '不会拼出「。；」')
  ok(text.split('；').length <= 2, '最多两件事')
  ok(!text.includes('昨天'), '不拿昨天的')
  ok(mod.todayDigestFromRecall('') === '', '空输入回空串')
  ok(mod.todayDigestFromRecall('今天（11-22）：') === '', '今天行没内容回空串')
  ok(mod.todayDigestFromRecall('没有任何日期行') === '', '没有日期行回空串')
  const dup = mod.todayDigestFromRecall('今天（11-22）：A：同一件事。；B：同一件事。')
  ok(dup === '同一件事', '完全相同的事件只留一条')
}

// ---- townDigestText ----
{
  const now = Date.parse('2026-11-22T12:00:00Z')
  const snap = { at: now - 60_000, recall: RECALL, status: { piggyYuan: 18.534 }, lobby: { tables: 68 } }
  const text = mod.townDigestText(snap, { now })
  ok(text.includes('身上 18.53 元'), '金额保留两位')
  ok(text.includes('大厅 68 桌在等人'), '大厅桌数拼进去')
  ok(text.length <= 160, '整体不超过 160 字')
  ok(mod.townDigestText({ at: now - 60_000, lobby: { tables: [{}, {}, {}] } }, { now }).includes('3 桌'), '数组形式的大厅取长度')
  ok(mod.townDigestText({ at: now - 25 * 3600_000, recall: RECALL }, { now }) === '', '超过 24 小时不提')
  ok(mod.townDigestText({ at: now - 23 * 3600_000, recall: RECALL }, { now }).includes('咖啡馆'), '23 小时内还提')
  ok(mod.townDigestText({ at: Math.floor((now - 60_000) / 1000), recall: RECALL }, { now }).includes('咖啡馆'), '秒级 at 也认')
  ok(mod.townDigestText(null, { now }) === '', 'null 快照回空串')
  ok(mod.townDigestText({}, { now }) === '', '空对象回空串')
}

// ---- townPromptLine / townGuideText ----
function tmpHome() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-town-digest-'))
  fs.mkdirSync(path.join(dir, 'state', 'town'), { recursive: true })
  // 发布版默认关：要测规则/近况，先把小镇显式打开。
  fs.writeFileSync(path.join(dir, 'bili.config.json'), JSON.stringify({ town: { enabled: true } }))
  return dir
}
{
  const home = tmpHome()
  const file = path.join(home, 'state', 'town', 'status.json')
  fs.writeFileSync(file, JSON.stringify({ at: Date.now() - 60_000, recall: RECALL, status: { piggyYuan: 2 }, lobby: { tables: 5 } }))
  const normal = mod.townPromptLine({ stellarDir: home })
  ok(normal.includes('【小镇】'), '唤醒提示有小镇短指针')
  ok(normal.includes('stellar_prompt_file(file="town")'), '指针告诉她去哪现读')
  ok(normal.length < 220, '唤醒里不再背整段（< 220 字）')
  ok(!normal.includes('【小镇近况'), '唤醒里不再带近况正文')
  ok(normal.endsWith('\n\n'), '结尾仍是两个换行（后面的段落靠它分隔）')

  const guide = mod.townGuideText({ stellarDir: home })
  ok(guide.includes('# 小镇 · 游戏'), '按需文件有标题')
  ok(guide.includes('【小镇') === false && guide.includes('## 小镇近况（游戏里的，不是现实）'), '按需文件带近况标题')
  ok(guide.includes('大厅 5 桌在等人'), '近况内容写进文件')
  ok(guide.includes('stellar_town_now'), '规则里仍指向 stellar_town_now')
  ok(guide.includes('游戏里你叫 Fugu'), '身份锚点仍在')

  const idle = mod.townPromptLine({ stellarDir: home, mode: 'idle' })
  const idleGuide = mod.townGuideText({ stellarDir: home, mode: 'idle' })
  ok(idle.includes('【小镇】') && !idle.includes('摸鱼日'), '摸鱼日不加长唤醒指针')
  ok(idleGuide.includes('今天是摸鱼日'), '摸鱼日写进按需文件')
  ok(idleGuide.length > guide.length, '摸鱼日的文件更长')

  // promptDir：桥接传了才落盘，内容对、重复调用不重复写
  const promptDir = path.join(home, 'state', 'prompt')
  mod.townPromptLine({ stellarDir: home, promptDir })
  const townFile = path.join(promptDir, 'town.md')
  ok(fs.existsSync(townFile), 'promptDir 传了就写 town.md')
  const first = fs.readFileSync(townFile, 'utf8')
  ok(first.includes('大厅 5 桌在等人'), '文件里是完整规则+近况')
  mod.townPromptLine({ stellarDir: home, promptDir })
  ok(fs.readFileSync(townFile, 'utf8') === first, '内容没变，文件仍是同一份')

  // 关掉小镇
  fs.writeFileSync(path.join(home, 'bili.config.json'), JSON.stringify({ town: { enabled: false } }))
  ok(mod.townPromptLine({ stellarDir: home }) === '', '小镇关着时返回空串')
  ok(mod.townGuideText({ stellarDir: home }) === '', '小镇关着时按需文件也为空')

  // 快照坏掉：指针还在，文件不提近况
  fs.writeFileSync(path.join(home, 'bili.config.json'), JSON.stringify({ town: { enabled: true } }))
  fs.writeFileSync(file, '{坏掉的 json')
  const broken = mod.townPromptLine({ stellarDir: home })
  ok(broken.includes('【小镇】'), '快照坏掉仍给指针')
  const brokenGuide = mod.townGuideText({ stellarDir: home })
  ok(!brokenGuide.includes('咖啡馆'), '快照坏掉就不提近况')
  ok(!brokenGuide.includes('undefined'), '坏文件不会带出 undefined')
}
{
  const home = tmpHome()
  // 没有 status.json（刚装好：小镇还没采过）
  const line = mod.townPromptLine({ stellarDir: home })
  const guide = mod.townGuideText({ stellarDir: home })
  ok(line.includes('stellar_prompt_file(file="town")'), '没有快照时仍给指针')
  ok(!guide.includes('咖啡馆'), '没有快照时文件不编近况')
  ok(guide.includes('暂时没有新的近况'), '没有快照时明说没有')
}
{
  // 过期快照：缓存与保鲜都要挡住
  const home = tmpHome()
  const file = path.join(home, 'state', 'town', 'status.json')
  fs.writeFileSync(file, JSON.stringify({ at: Date.now() - 48 * 3600_000, recall: RECALL }))
  ok(!mod.townGuideText({ stellarDir: home }).includes('咖啡馆'), '48 小时前的快照不提近况')
}

console.log(pass + ' passed, ' + fail + ' failed')
process.exit(fail ? 1 : 0)
