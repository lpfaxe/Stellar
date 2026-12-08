#!/usr/bin/env node
// 控制台 v2 契约（2026-12-08）：7 页签、开发者 4 组、概览提醒、动效入口。
// 只读静态文件，不需要起服务；浏览器行为另用 Edge/CDP 手工验。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, '..', 'stellar-manager', 'public');
const html = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
const core = fs.readFileSync(path.join(pub, 'js', 'core.js'), 'utf8');
const layout = fs.readFileSync(path.join(pub, 'js', 'layout.js'), 'utf8');
const v2 = fs.readFileSync(path.join(pub, 'js', 'console-v2.js'), 'utf8');
const css = fs.readFileSync(path.join(pub, 'style.css'), 'utf8');

const navStart = html.indexOf('id="tabbar"');
const navEnd = html.indexOf('</nav>', navStart);
const navHtml = navStart >= 0 && navEnd > navStart ? html.slice(navStart, navEnd) : html;
const tabs = [...navHtml.matchAll(/<button data-tab="([^"]+)"/g)].map((m) => m[1]);
assert.deepEqual(tabs, ['overview', 'her', 'people', 'memory', 'town', 'settings', 'developer'], '页签顺序');

assert.ok(!/data-tab="ops"/.test(html), '旧 ops 页签不得残留');
assert.ok(core.includes("['overview', 'her', 'people', 'memory', 'town', 'settings', 'developer']"), 'core TABS');
assert.ok(core.includes("name === 'ops'") && core.includes("name = 'developer'"), 'ops 迁移 developer');
assert.ok(core.includes("state.tab === 'ops'") && core.includes("qTab === 'ops'"), '旧 tab 迁移');

const devCards = [...html.matchAll(/<section[^>]*id="([^"]+)"[^>]*data-dev-group="([^"]+)"/g)].map((m) => ({ id: m[1], group: m[2] }));
assert.equal(devCards.length, 12, '开发者卡片 12 张');
for (const c of devCards) {
  const tag = html.match(new RegExp('<section[^>]*id="' + c.id + '"[^>]*>'))[0];
  assert.ok(tag.includes('data-tab="developer"'), c.id + ' 属于开发者页');
  assert.ok(['control', 'access', 'data', 'diagnostics'].includes(c.group), c.id + ' 分组合法');
}
for (const id of ['quickCard', 'bioCard', 'taskCard', 'peopleCard', 'accessCard', 'backupCard', 'logCard', 'opsCard', 'toolHealthCard', 'updateCard', 'styleCard']) {
  assert.ok(devCards.some((c) => c.id === id), id + ' 移到开发者面板');
}
assert.ok(!devCards.some((c) => c.id === 'notepadCard'), '记事本不进开发者面板');
const notepad = html.match(/<section[^>]*id="notepadCard"[^>]*>/)[0];
assert.ok(notepad.includes('data-tab="memory"'), '记事本归到记忆页');

const subnav = html.match(/<div class="dev-subnav" id="devSubnav" hidden>([\s\S]*?)<\/div>/);
assert.ok(subnav, '开发者子导航存在');
for (const g of ['control', 'access', 'data', 'diagnostics']) assert.ok(subnav[1].includes('data-dev="' + g + '"'), '子导航 ' + g);

assert.ok(html.includes('id="attentionCard"'), '概览提醒卡');
assert.ok(html.includes('id="widgetsCard"') && html.includes('id="widgetSheet"'), '概览小组件与详情面板');
assert.ok(html.includes('id="ctTabs"') && html.includes('id="ctPeople"') && html.includes('id="ctGroups"'), '通讯录好友/群聊双列表');
assert.ok(html.includes('id="ctPagePrev"') && html.includes('id="ctPageInfo"'), '通讯录分页');
assert.ok(!html.includes('id="profileCard"'), '侧写已并入通讯录');
assert.ok(!layout.includes('ltDenseMobile'), '手机页头不再有紧凑按钮');
assert.ok(html.includes('id="dlCompact"') && html.includes('id="dlDetail"'), '每日任务简洁面板');
assert.ok(html.includes('/js/widgets.js'), '加载 widgets.js');
assert.ok(html.includes('id="mobileDock"') && html.includes('id="mobileDrawer"'), '手机 dock / 抽屉');
assert.ok(html.includes('/js/mobile-nav.js'), '加载 mobile-nav.js');
assert.ok(html.includes('nav-group-label'), '桌面导航分组标签');
for (const id of ['stopBanner', 'restartAdvice', 'dshMsg']) {
  assert.equal((html.match(new RegExp('id="' + id + '"', 'g')) || []).length, 1, id + ' 只出现一次');
}
assert.ok(html.includes('id="attentionEmpty"'), '空状态');
assert.ok(html.includes('/js/console-v2.js'), '加载 console-v2.js');

for (const fn of ['devGroup', 'syncDev', 'syncAttention', 'view-enter', '__consoleV2']) assert.ok(v2.includes(fn), 'v2 函数 ' + fn);
assert.ok(layout.includes("developer: '运行控制、访问与权限、备份与诊断"), '页面描述');
assert.ok(layout.includes(':not(.dev-off)'), '页头计数排除 dev-off');
assert.ok(layout.includes('LAYOUT.mobile') && layout.includes('layoutIsCardCollapsed'), '移动端默认折叠映射');
assert.ok(css.includes('position:sticky; top:0; z-index:26'), '移动端页头吸顶');
for (const sel of ['.dev-subnav', '.dev-off', '#attentionCard', 'cardIn', '.ct-persona', '.ct-tabs', '.ct-list[hidden]']) assert.ok(css.includes(sel), 'CSS ' + sel);

const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
assert.deepEqual(dup, [], 'id 不重复');
console.log('✅ 控制台 v2 契约通过（' + devCards.length + ' 张开发者卡 / ' + ids.length + ' 个 id）');
