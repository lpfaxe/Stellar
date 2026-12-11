/**
 * 她的自定义任务（2026-12-09 主人要求）——
 * 主人可以在控制台排「每天 / 每周几 / 一次性，某个时刻做某件事」，
 * 调度器到点叫醒她（**是叫她去做，不是叫她去提醒谁**），她做完在会话里说一句。
 *
 * 状态文件：%USERPROFILE%\.dsh\stellar\state\custom-tasks.json
 * 一条记录：
 *   { id, text, note,
 *     schedule: { kind: 'daily'|'weekly'|'once', time: 'HH:MM', days: [0..6],
 *                 date: 'YYYY-MM-DD', from: 'YYYY-MM-DD', until: 'YYYY-MM-DD',
 *                 endTime: 'HH:MM' },
 *     enabled, createdAt, updatedAt, lastFiredAt, lastFiredDay, fireCount, doneAt }
 *
 * 为什么和 todos.json 分开：待办是「提醒别人」，自定义任务是「她自己要做」。
 * 混在一张表里，控制台两个列表会互相污染，也没法分别限流（待办上限 200，
 * 任务上限 50 就够——任务不是流水账）。
 *
 * 为什么用本地日期字符串而不是时间戳：主人排的是「每天 20:00」，
 * 跟时区/夏令时无关；用 day_key 比较最直观，也能直接和面板的日期输入对齐。
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export const KINDS = ['daily', 'weekly', 'once'];
export const KIND_LABELS = { daily: '每天', weekly: '每周几', once: '一次性' };
const MAX_TASKS = 50;
export const DUE_WINDOW_MS = 3 * 60 * 60 * 1000; // 错过 3 小时内补叫（关机/重启后不至于全天不跑）

export function tasksFile() {
  return path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'stellar', 'state', 'custom-tasks.json');
}

function cleanText(value, max = 300) {
  return String(value ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function pad2(n) { return String(n).padStart(2, '0'); }

export function localDay(now = Date.now()) {
  const d = new Date(now);
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

function weekdayOf(now = Date.now()) { return new Date(now).getDay(); } // 0=周日

/** 'YYYY-MM-DD' → 合法就返回原串，否则空串。 */
function dayKey(value) {
  const s = String(value ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return '';
  const d = new Date(s + 'T00:00:00');
  if (!Number.isFinite(d.getTime())) return '';
  return localDay(d.getTime()) === s ? s : '';
}

/** 'HH:MM' / 'H:MM' → {h,m}；不合法返回 null。 */
export function parseClock(value) {
  const m = String(value ?? '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return { h, m: mi };
}

function atOf(day, clock) {
  const { h, m } = clock;
  const [y, mo, d] = day.split('-').map(Number);
  return new Date(y, mo - 1, d, h, m, 0, 0).getTime();
}

function normalizeTask(row) {
  if (!row || typeof row !== 'object') return null;
  const id = String(row.id || '').trim();
  const text = cleanText(row.text, 300);
  if (!id || !text) return null;
  const s = row.schedule && typeof row.schedule === 'object' ? row.schedule : {};
  const kind = KINDS.includes(String(s.kind)) ? String(s.kind) : 'daily';
  const clock = parseClock(s.time) || { h: 20, m: 0 };
  const days = Array.from(new Set((Array.isArray(s.days) ? s.days : [])
    .map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))).sort((a, b) => a - b);
  const once = dayKey(s.date);
  return {
    id,
    text,
    note: cleanText(row.note, 300),
    schedule: {
      kind,
      time: pad2(clock.h) + ':' + pad2(clock.m),
      days: kind === 'weekly' ? days : [],
      date: kind === 'once' ? once : '',
      from: dayKey(s.from),
      until: dayKey(s.until),
      endTime: parseClock(s.endTime) ? pad2(parseClock(s.endTime).h) + ':' + pad2(parseClock(s.endTime).m) : '',
    },
    enabled: row.enabled !== false,
    createdAt: Math.max(0, Number(row.createdAt) || 0),
    updatedAt: Math.max(0, Number(row.updatedAt) || 0),
    lastFiredAt: Math.max(0, Number(row.lastFiredAt) || 0),
    lastFiredDay: dayKey(row.lastFiredDay) || '',
    fireCount: Math.max(0, Number(row.fireCount) || 0),
    doneAt: Math.max(0, Number(row.doneAt) || 0),
  };
}

export function readRawTasks() {
  try {
    const data = JSON.parse(fs.readFileSync(tasksFile(), 'utf8').replace(/^\uFEFF/, ''));
    const items = Array.isArray(data) ? data : (Array.isArray(data?.items) ? data.items : []);
    return items.filter((it) => it && typeof it === 'object' && String(it.id || '').trim());
  } catch { return []; }
}

function writeTasks(items) {
  const file = tasksFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp-' + process.pid + '-' + Math.random().toString(36).slice(2, 8);
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), items }, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, file);
}

/** 人话：每天 20:00 / 每周一、三 20:00–21:00 / 2026-12-10 20:00。 */
export function formatSchedule(task) {
  const s = task?.schedule || {};
  const base = { daily: '每天', weekly: '每周', once: '一次性' }[s.kind] || '每天';
  const when = base + ' ' + (s.time || '20:00') + (s.endTime ? '–' + s.endTime : '');
  let out = when;
  if (s.kind === 'weekly') {
    const names = ['日', '一', '二', '三', '四', '五', '六'];
    out = '每周' + (s.days || []).map((d) => names[d]).join('、') + ' ' + (s.time || '20:00') + (s.endTime ? '–' + s.endTime : '');
  }
  if (s.kind === 'once') out = (s.date || '未定日期') + ' ' + (s.time || '20:00') + (s.endTime ? '–' + s.endTime : '');
  if (s.from || s.until) out += '（' + (s.from || '今天起') + ' ~ ' + (s.until || '长期') + '）';
  return out;
}

/** 这一天要不要做（不看今天是否已经触发过）。 */
export function matchesDay(task, now = Date.now()) {
  if (!task || task.enabled === false || task.doneAt) return false;
  const s = task.schedule || {};
  const day = localDay(now);
  if (s.from && day < s.from) return false;
  if (s.until && day > s.until) return false;
  if (s.kind === 'weekly') {
    if (!s.days || !s.days.length) return false;
    return s.days.includes(weekdayOf(now));
  }
  if (s.kind === 'once') return !!s.date && s.date === day;
  return true;
}

/** 下一次会在什么时候做（给面板预览；找到 14 天内第一个候选）。 */
export function nextRunAt(task, now = Date.now()) {
  if (!task || task.enabled === false || task.doneAt) return 0;
  const clock = parseClock(task.schedule?.time);
  if (!clock) return 0;
  for (let i = 0; i < 14; i++) {
    const ts = now + i * 86400000;
    if (!matchesDay(task, ts)) continue;
    const day = localDay(ts);
    // 同一天已经触发过（每天 / 每周）就跳过今天
    if (task.schedule.kind !== 'once' && task.lastFiredDay === day) continue;
    const at = atOf(day, clock);
    if (at > now - 5 * 60 * 1000) return at;
  }
  return 0;
}

export function listCustomTasks({ now = Date.now() } = {}) {
  return readRawTasks().map(normalizeTask).filter(Boolean)
    .map((t) => ({ ...t, scheduleText: formatSchedule(t), nextAt: nextRunAt(t, now) }))
    .sort((a, b) => (Number(b.enabled) - Number(a.enabled)) || ((a.nextAt || Infinity) - (b.nextAt || Infinity)) || a.createdAt - b.createdAt);
}

/** 到点、今天还没触发过的任务（按计划时刻排序）。 */
export function dueCustomTasks(now = Date.now(), { windowMs = DUE_WINDOW_MS } = {}) {
  const day = localDay(now);
  const out = [];
  for (const task of listCustomTasks({ now })) {
    if (!matchesDay(task, now)) continue;
    const kind = task.schedule.kind;
    if (kind === 'once') {
      if (task.fireCount > 0 || task.doneAt) continue;
    } else if (task.lastFiredDay === day) continue;
    const clock = parseClock(task.schedule.time);
    if (!clock) continue;
    const at = atOf(day, clock);
    if (now < at || now > at + windowMs) continue;
    out.push({ ...task, dueAt: at });
  }
  return out.sort((a, b) => a.dueAt - b.dueAt);
}

/** 触发后记账：只记“叫过了”，不代表她真的做完；一次性任务直接收尾。 */
export function markCustomTaskFired(id, at = Date.now()) {
  const want = String(id || '').trim();
  if (!want) throw new Error('缺任务 id');
  const items = readRawTasks();
  const idx = items.findIndex((it) => String(it.id || '').trim() === want);
  if (idx < 0) throw new Error('没找到这条任务：' + want);
  const cur = normalizeTask(items[idx]);
  const next = normalizeTask({
    ...cur,
    lastFiredAt: at,
    lastFiredDay: localDay(at),
    fireCount: (Number(cur.fireCount) || 0) + 1,
    doneAt: cur.schedule.kind === 'once' ? at : cur.doneAt,
    updatedAt: Date.now(),
  });
  items[idx] = next;
  writeTasks(items);
  return next;
}

function cleanDays(input) {
  const raw = Array.isArray(input) ? input : (input == null || input === '' ? [] : [input]);
  return Array.from(new Set(raw.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))).sort((a, b) => a - b);
}

function validateAndBuild(input = {}, base = null) {
  // 面板的「编辑」只发改动的字段，所以缺省字段要从 base（原记录）继承；
  // 但显式传空串要当成「清空」（比如去掉生效区间），不能一并回退。
  const has = (k) => Object.prototype.hasOwnProperty.call(input, k);
  const pick = (k, fb) => (has(k) ? input[k] : fb);

  const text = cleanText(pick('text', base?.text), 300);
  if (!text) throw new Error('要写清楚让她做什么');
  const kindRaw = String(pick('kind', base?.schedule?.kind || 'daily') || '');
  const kind = KINDS.includes(kindRaw) ? kindRaw : (KINDS.includes(String(base?.schedule?.kind)) ? String(base.schedule.kind) : 'daily');
  const clock = parseClock(pick('time', base?.schedule?.time || '20:00'));
  if (!clock) throw new Error('时间要写成 HH:MM（比如 20:00）');
  const endRaw = pick('endTime', base?.schedule?.endTime || '');
  const endClock = String(endRaw).trim() ? parseClock(endRaw) : null;
  if (String(endRaw).trim() && !endClock) throw new Error('结束时间要写成 HH:MM，或者留空');

  const days = kind === 'weekly' ? cleanDays(pick('days', base?.schedule?.days)) : [];
  if (kind === 'weekly' && !days.length) throw new Error('每周几的任务至少要选一天');

  const date = kind === 'once' ? dayKey(pick('date', base?.schedule?.date)) : '';
  if (kind === 'once' && !date) throw new Error('一次性任务要选一个日期');
  if (kind === 'once') {
    const at = atOf(date, clock);
    if (at + DUE_WINDOW_MS < Date.now()) throw new Error('这个时间已经过去了，换一个');
  }

  const from = dayKey(pick('from', base?.schedule?.from));
  const until = dayKey(pick('until', base?.schedule?.until));
  if (String(pick('from', '')).trim() && !from) throw new Error('开始日期格式不对');
  if (String(pick('until', '')).trim() && !until) throw new Error('结束日期格式不对');
  if (from && until && from > until) throw new Error('结束日期不能早于开始日期');

  return {
    text,
    note: cleanText(pick('note', base?.note), 300),
    schedule: {
      kind,
      time: pad2(clock.h) + ':' + pad2(clock.m),
      days,
      date,
      from,
      until,
      endTime: endClock ? pad2(endClock.h) + ':' + pad2(endClock.m) : '',
    },
    enabled: has('enabled') ? input.enabled !== false : (base ? base.enabled !== false : true),
  };
}

/** 新建或修改（带 id 就改，修改不动已触发记录）。返回归一化后的任务。 */
export function upsertCustomTask(input = {}) {
  const items = readRawTasks();
  const want = String(input.id || '').trim();
  if (want) {
    const idx = items.findIndex((it) => String(it.id || '').trim() === want);
    if (idx < 0) throw new Error('没找到这条任务：' + want);
    const cur = normalizeTask(items[idx]);
    const built = validateAndBuild(input, cur);
    // 改了 schedule 就允许今天再触发一次：否则「改成 22:00」后今天就被上午那次挡住了。
    const scheduleChanged = JSON.stringify(built.schedule) !== JSON.stringify(cur.schedule);
    const next = normalizeTask({
      ...cur,
      ...built,
      lastFiredDay: scheduleChanged ? '' : cur.lastFiredDay,
      doneAt: scheduleChanged && built.schedule.kind !== 'once' ? 0 : cur.doneAt,
      updatedAt: Date.now(),
    });
    items[idx] = next;
    writeTasks(items);
    return { ...next, scheduleText: formatSchedule(next), nextAt: nextRunAt(next) };
  }
  if (items.length >= MAX_TASKS) throw new Error('任务太多了（上限 ' + MAX_TASKS + ' 条），先删几条');
  const built = validateAndBuild(input, null);
  const row = normalizeTask({
    id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    ...built,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });
  items.push(row);
  writeTasks(items);
  return { ...row, scheduleText: formatSchedule(row), nextAt: nextRunAt(row) };
}

export function setCustomTaskEnabled(id, enabled) {
  return upsertCustomTask({ id, enabled: enabled === true });
}

export function removeCustomTask(id) {
  const want = String(id || '').trim();
  if (!want) throw new Error('缺任务 id');
  const items = readRawTasks();
  const idx = items.findIndex((it) => String(it.id || '').trim() === want);
  if (idx < 0) throw new Error('没找到这条任务：' + want);
  const [gone] = items.splice(idx, 1);
  writeTasks(items);
  return normalizeTask(gone);
}
