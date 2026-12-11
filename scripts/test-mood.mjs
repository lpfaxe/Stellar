/**
 * 心情影子模式回归：衰减、负面上限、跨夜、事件判定、曲线采样、坏文件兜底。
 * 跑法：node scripts/test-mood.mjs
 *
 * 为什么只测这些：这一版**不注入提示词**，所以不需要测提示词；
 * 但衰减公式和「每天最多 2 次负面」是主人要的「大多数时候积极向上」的硬保证，必须钉住。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-mood-'));
process.env.DSH_HOME = root;

const mod = await import('../src/mood.js');

test.after(() => {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
});

const T0 = new Date(2026, 11, 10, 12, 0, 0, 0).getTime();
const MIN = 60_000;

function fresh(now = T0) {
  const st = mod.defaultState(now);
  mod.writeMood(st);
  return st;
}

test('默认状态贴近基线，标签是「平稳」', () => {
  const st = fresh();
  assert.equal(st.v, mod.MOOD_DEFAULTS.baseline.v);
  assert.equal(st.e, mod.MOOD_DEFAULTS.baseline.e);
  assert.equal(mod.labelFor(st).text, '平稳');
  assert.ok(st.history.length >= 1);
});

test('被夸会上去，但不会超过 1；被骂会下来，且负面权重更小', () => {
  const st = fresh();
  const up = mod.applyEvent(st, { kind: 'praise' }, T0, { rng: () => 0.5 });
  assert.equal(up.applied, true);
  assert.ok(st.v > mod.MOOD_DEFAULTS.baseline.v);
  assert.ok(st.v <= 1);

  const st2 = fresh();
  mod.applyEvent(st2, { kind: 'insult' }, T0, { rng: () => 0.5 });
  const drop = mod.MOOD_DEFAULTS.baseline.v - st2.v;
  const rise = (st.v - mod.MOOD_DEFAULTS.baseline.v);
  assert.ok(drop < rise, '负面事件权重必须比正面小：' + drop + ' vs ' + rise);
});

test('每天最多计 2 次负面，第 3 次只记账不生效', () => {
  const st = fresh();
  let now = T0;
  const results = [];
  for (let i = 0; i < 3; i += 1) {
    results.push(mod.applyEvent(st, { kind: 'insult' }, now, { rng: () => 0.5 }));
    now += 1000;
  }
  assert.deepEqual(results.map((r) => r.applied), [true, true, false]);
  assert.equal(results[2].reason, 'cap');
  assert.equal(st.stats.capped, 1);
  assert.equal(st.negCount, 2);
});

test('负面半衰期比正面短：38 分钟后回一大半，210 分钟才回一半', () => {
  const st = fresh();
  st.v = 0.1; // 很低落
  st.updatedAt = T0;
  mod.decayToward(st, T0 + 38 * MIN, st.cfg);
  const afterNeg = st.v;
  const base = mod.MOOD_DEFAULTS.baseline.v;
  // 半衰期 1 次 → 距离基线剩一半
  assert.ok(Math.abs(afterNeg - (base + (0.1 - base) / 2)) < 0.02, '负面 38 分钟应回到一半：' + afterNeg);

  const st2 = fresh();
  st2.v = 0.95;
  st2.updatedAt = T0;
  mod.decayToward(st2, T0 + 210 * MIN, st2.cfg);
  assert.ok(Math.abs(st2.v - (base + (0.95 - base) / 2)) < 0.02, '正面 210 分钟应回到一半：' + st2.v);
});

test('跨夜：负向额度清零，情绪拉回基线附近但不是一模一样', () => {
  const st = fresh();
  mod.applyEvent(st, { kind: 'insult' }, T0, { rng: () => 0.5 });
  const before = st.v;
  const next = T0 + 20 * 3600 * 1000; // 次日 08:00
  const changed = mod.crossDay(st, next, st.cfg);
  assert.equal(changed, true);
  assert.equal(st.negCount, 0);
  assert.ok(st.v > before, '跨夜应该往基线回：' + before + ' → ' + st.v);
  assert.ok(st.v < mod.MOOD_DEFAULTS.baseline.v + 0.001);
});

test('事件判定保守：普通闲聊不算，明确夸奖/骂人才算', () => {
  assert.equal(mod.classifyInbound('今天好热啊'), null);
  assert.equal(mod.classifyInbound('在吗'), null);
  assert.equal(mod.classifyInbound('你好棒！', {}).kind, 'praise');
  assert.equal(mod.classifyInbound('笨蛋', {}).kind, 'insult');
  assert.equal(mod.classifyInbound('早点睡，注意身体', {}).kind, 'warm');
  assert.equal(mod.classifyInbound('快点快点', {}).kind, 'stress');
});

test('注入行不超过 45 字，且带统一前缀', () => {
  for (const v of [0.8, 0.6, 0.45, 0.35, 0.2]) {
    const st = fresh();
    st.v = v;
    const line = mod.renderMoodLine(st, st.cfg);
    assert.ok(line.startsWith('【此刻心情】'), line);
    assert.ok(line.length <= 45, '超长了：' + line.length + ' ' + line);
  }
});

test('曲线按 5 分钟采样，超过上限丢最旧的点', () => {
  const st = fresh();
  const cfg = mod.normalizeConfig({ ...st.cfg, sampleMs: 1 * MIN, historyMax: 24 });
  let now = T0;
  for (let i = 0; i < 60; i += 1) {
    now += 2 * MIN; // 每 2 分钟问一次，但 1 分钟才允许一个点 → 60 个点全收下，然后裁到 24
    mod.sampleHistory(st, now, cfg);
  }
  assert.equal(st.history.length, 24);
  assert.ok(st.history[st.history.length - 1].t === T0 + 120 * MIN, '最后一个点应是最新的');
});

test('基线不动也要落盘：tick 后曲线要长点（否则永远只有 1 个点）', () => {
  fresh(T0);
  const r1 = mod.moodTick(T0 + 60_000); // 距上一个点 0 分钟，不到采样间隔
  assert.equal(r1.changed, false);
  const r2 = mod.moodTick(T0 + 6 * MIN); // 过了 5 分钟采样间隔，值不变但该记一个点
  const file = JSON.parse(fs.readFileSync(mod.moodFile(), 'utf8'));
  assert.equal(r2.changed, false, '三值确实没变');
  assert.equal(file.history.length, 2, '点要真的写进文件');
  assert.equal(file.updatedAt, T0 + 6 * MIN);
});

test('坏文件不抛：读出来是默认值', () => {
  fs.mkdirSync(path.join(root, 'stellar', 'state'), { recursive: true });
  fs.writeFileSync(mod.moodFile(), '{ not json');
  const st = mod.readMood(T0);
  assert.equal(st.v, mod.MOOD_DEFAULTS.baseline.v);
});

test('配置越界会被夹住（面板传坏值也不会写坏）', () => {
  const cfg = mod.normalizeConfig({ baseline: { v: 9, e: -3 }, negHalfLifeMin: 1, negCapPerDay: 99, gain: 5 });
  assert.equal(cfg.baseline.v, 0.9);
  assert.equal(cfg.baseline.e, 0.2);
  assert.equal(cfg.negHalfLifeMin, 10);
  assert.equal(cfg.negCapPerDay, 8);
  assert.equal(cfg.gain, 0.4);
});

test('入站记录写盘：praise 事件落进 stats，enabled=false 时直接跳过', () => {
  const st = fresh();
  const out = mod.noteInbound({ text: '你真的很厉害', at: T0, isOwner: true });
  assert.equal(out.ok, true);
  assert.equal(out.event, 'praise');
  const back = mod.readMood(T0 + 1000);
  assert.equal(back.stats.inbound, 1);
  assert.equal(back.stats.positive, 1);

  mod.saveMoodConfig({ enabled: false }, T0);
  const skipped = mod.noteInbound({ text: '你好棒', at: T0 + 2000, isOwner: true });
  assert.equal(skipped.ok, false);
  assert.equal(skipped.skipped, 'disabled');
});

test('面板传越界值：夹住并逐条报出来（不静默改数）', () => {
  const notes = mod.describeClamps({ baseline: { v: 9 }, negCapPerDay: 99, negHalfLifeMin: 'abc' });
  assert.equal(notes.length, 3);
  const byField = Object.fromEntries(notes.map((n) => [n.field, n]));
  assert.equal(byField['baseline.v'].to, 0.9);
  assert.ok(byField['baseline.v'].reason.includes('0.2–0.9'));
  assert.equal(byField.negCapPerDay.to, 8);
  assert.ok(byField.negHalfLifeMin.reason.includes('不是数字'));
  assert.equal(mod.describeClamps({ negCapPerDay: 2 }).length, 0, '合法值不该报');
});

test('快照里剩下几次负面额度算得对', () => {
  const st = fresh();
  mod.applyEvent(st, { kind: 'insult' }, T0, { rng: () => 0.5 });
  mod.writeMood(st);
  const snap = mod.moodSnapshot(T0 + 3000);
  assert.equal(snap.negLeftToday, 1);
  assert.ok(snap.preview.includes('【此刻心情】'));
  assert.ok(Array.isArray(snap.history));
});
