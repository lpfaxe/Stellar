/**
 * 每日前沿 AI / DSH 插件选题（2026-12-03，主人 m17328）。
 *
 * 钉住四件事：
 *  1. B站 搜索条目清洗：HTML/实体、时长、60 秒以下过滤、非法 BV；
 *  2. 打分：必须命中主题词，超龄不要；选题覆盖两个主题、去重、同 UP 先限 1；
 *  3. 完成度：只有「看完 3 条 + 发给主人 1 条」才算 done，别人收到不算；
 *  4. 接线：cmd-map / daily-tasks / scheduler / focus 命令都在，避免只写模块没挂上。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const core = await import('../plugins/stellar/tools/lib/focus-core.mjs');

let n = 0;
function ok(cond, name, extra = '') {
  n += 1;
  assert.ok(cond, name + (extra ? ' — ' + extra : ''));
  console.log('  OK   ' + name + (extra ? ' — ' + extra : ''));
}

const now = new Date('2026-12-03T12:00:00+08:00');
const aiTopic = core.FOCUS_TOPICS.find((t) => t.id === 'ai');
const dshTopic = core.FOCUS_TOPICS.find((t) => t.id === 'dsh');

// 1. 搜索条目清洗
const raw = {
  bvid: 'BV1EV1rzyEVj',
  title: '<em class="keyword">前沿 AI</em> &amp; 新模型',
  author: '<span>某 UP</span>',
  duration: '12:34',
  pubdate: Math.floor(now.getTime() / 1000) - 3600,
  play: 12345,
  danmaku: 67,
  description: '<p>DeepSeek 新模型发布</p>',
};
const item = core.parseSearchItem(raw, aiTopic, now);
ok(item && item.bv === 'BV1EV1rzyEVj', '清洗 BV');
ok(item.title === '前沿 AI & 新模型', '清洗标题 HTML 与实体', item.title);
ok(item.up === '某 UP' && item.duration === 754, '清洗 UP / 时长', item.up + ' / ' + item.duration);
ok(item.topic === 'ai' && item.url.endsWith('/BV1EV1rzyEVj'), '主题与链接');
ok(core.parseSearchItem({ ...raw, duration: '0:45' }, aiTopic, now) === null, '60 秒以下不要');
ok(core.parseSearchItem({ ...raw, bvid: 'av123' }, aiTopic, now) === null, '非法 BV 不要');
ok(core.parseSearchItem({ ...raw, title: '   ' }, aiTopic, now) === null, '空标题不要');

// 2. 打分
const fresh = core.scoreCandidate(item, { now, maxAgeDays: 60 });
ok(fresh > 0, '命中主题词有分', String(fresh));
const unrelated = core.scoreCandidate({ ...item, title: '今天吃什么', description: '家常菜' }, { now, maxAgeDays: 60 });
ok(unrelated === 0, '完全不相关 = 0');
const old = core.scoreCandidate({ ...item, ageDays: 100 }, { now, maxAgeDays: 60 });
ok(old === 0, '超龄 = 0');

// 3. 选题：两个主题都覆盖、去重、同 UP 先限 1
const mk = (bv, topic, title, up, ageDays = 1, play = 1000) => ({
  bv, topic: topic.id, topicLabel: topic.label, title, up, ageDays, duration: 300, play, danmaku: 10,
});
const pool = [
  mk('BV1aaaaaaaa1', aiTopic, '前沿 AI 大模型新进展', 'UP-A', 1, 9000),
  mk('BV1aaaaaaaa2', aiTopic, 'DeepSeek 新模型实测', 'UP-A', 2, 8000),
  mk('BV1aaaaaaaa3', aiTopic, 'Claude 新版本', 'UP-B', 3, 7000),
  mk('BV1bbbbbbbb1', dshTopic, 'DSH 插件安装指南', 'UP-C', 1, 6000),
  mk('BV1bbbbbbbb2', dshTopic, 'DeepSeek Harness 教程', 'UP-C', 2, 5000),
];
const picks = core.selectFocusPicks(pool, { n: 3, perTopic: 1, now });
ok(picks.length === 3, '选 3 条', String(picks.length));
ok(new Set(picks.map((p) => p.topic)).size === 2, '两个主题都覆盖', picks.map((p) => p.topic).join(','));
ok(new Set(picks.map((p) => p.bv)).size === 3, 'BV 不重复');
ok(picks.filter((p) => p.up === 'UP-A').length === 1, '同 UP 第一轮只取 1 条');
ok(picks.every((p) => p.reason && p.score > 0), '每条带分数和理由');

// 4. 完成度
const dayPicks = picks.map((p) => ({ bv: p.bv, title: p.title }));
const hist = dayPicks.map((p, i) => ({ bvid: p.bv, at: new Date(now.getTime() - i * 60000).toISOString() }));
const shareOwner = { uin: '3025145051', bvid: dayPicks[0].bv, at: now.toISOString() };
const done = core.focusStatus({ picks: dayPicks, history: hist, shares: [shareOwner], need: 3, ownerUin: '3025145051', now });
ok(done.state === 'done' && done.watched === 3 && done.shared === 1, '看完 3 条 + 发给主人 = done', JSON.stringify(done));
ok(done.sharedToOwner === true && done.missing === 0, 'done 的明细正确');
const partial = core.focusStatus({ picks: dayPicks, history: hist.slice(0, 1), shares: [], need: 3, ownerUin: '3025145051', now });
ok(partial.state === 'partial' && partial.watched === 1, '只看 1 条 = partial');
const pending = core.focusStatus({ picks: dayPicks, history: [], shares: [], need: 3, ownerUin: '3025145051', now });
ok(pending.state === 'pending' && pending.missing === 3, '都没做 = pending');
const otherGuy = core.focusStatus({
  picks: dayPicks, history: hist, shares: [{ uin: '2493502782', bvid: dayPicks[0].bv, at: now.toISOString() }], need: 3, ownerUin: '3025145051', now,
});
ok(otherGuy.shared === 0 && otherGuy.state === 'partial', '别人收到不算发给主人');

// 5. 接线
const cmdMap = fs.readFileSync(path.join(ROOT, 'plugins/stellar/tools/lib/cmd-map.mjs'), 'utf8');
ok(/\bfocus:\s*\['commands\/focus\.mjs'/.test(cmdMap), 'cmd-map 登记 focus');
const daily = fs.readFileSync(path.join(ROOT, '..', 'stellar-manager/lib/daily-tasks.js'), 'utf8');
ok(daily.includes("task('bili-focus'") && daily.includes("focus-picks.json"), 'daily-tasks 有 bili-focus');
const scheduler = fs.readFileSync(path.join(ROOT, 'plugins/stellar/lib/scheduler.js'), 'utf8');
ok(scheduler.includes('3.05)') && scheduler.includes('stellar_bili_share') && scheduler.includes('focus --status'), 'scheduler 有每日 focus 步骤');
const focusCmd = fs.readFileSync(path.join(ROOT, 'plugins/stellar/tools/commands/focus.mjs'), 'utf8');
ok(focusCmd.includes('--status') && focusCmd.includes('NO_COOKIE') && focusCmd.includes('focus-picks.json'), 'focus 命令支持 status/NO_COOKIE/落盘');

console.log('\n' + n + '/' + n + ' passed');
