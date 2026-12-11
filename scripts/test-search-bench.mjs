// 出题自测脚本的离线回归：判分口径必须钉住，否则「命中」会随时间漂成幻觉。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { answerPattern, judgeHit, loadQuiz } from './search-bench.mjs';

let failures = 0;
async function test(name, run) {
  try { await run(); console.log('PASS', name); }
  catch (error) { failures++; console.error('FAIL', name, '—', error?.stack ?? error); }
}

await test('answerPattern：默认把答案当字面量，正则元字符要转义', () => {
  const re = answerPattern({ answer: '25%' });
  assert.equal(re.test('现在打 25% 折'), true);
  assert.equal(re.test('打 255 折'), false, '25% 不能被当成正则里的 25% + 任意');
  const dot = answerPattern({ answer: '7.2' });
  assert.equal(dot.test('版本 7.2.0'), true);
  assert.equal(dot.test('版本 7x2'), false, '点号必须转义');
  assert.equal(answerPattern({ answer: '3.4', pattern: '3\\.4' }).test('3.4'), true, '显式 pattern 原样生效');
});

await test('answerPattern：空答案直接报错，不静默判成命中', () => {
  assert.throws(() => answerPattern({ answer: '' }), /缺少 answer/);
  assert.throws(() => answerPattern({}), /缺少 answer/);
});

await test('judgeHit：title / snippet / content 三处都算，返回第几条+字段', () => {
  const item = { answer: '128%' };
  assert.deepEqual(judgeHit(item, [{ title: '无关' }, { snippet: '毕业线 128% 暴击' }]), { rank: 2, field: 'snippet' });
  assert.deepEqual(judgeHit(item, [{ title: '128% 面板' }]), { rank: 1, field: 'title' });
  assert.deepEqual(judgeHit(item, [{ content: '局外暴击 128%' }]), { rank: 1, field: 'content' });
  assert.equal(judgeHit(item, [{ title: '只有 12%' }, {}]), null);
  assert.equal(judgeHit(item, []), null);
  assert.equal(judgeHit(item, null), null, '结果不是数组时按没命中处理，不能抛');
});

await test('loadQuiz：读文件、校验题目必填字段，坏文件报得清楚', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'searchbench-'));
  try {
    const good = path.join(dir, 'q.json');
    fs.writeFileSync(good, JSON.stringify({ name: 't', cases: [{ q: '问', answer: '答' }] }));
    const quiz = loadQuiz(good);
    assert.equal(quiz.name, 't');
    assert.equal(quiz.cases.length, 1);

    const bad = path.join(dir, 'bad.json');
    fs.writeFileSync(bad, JSON.stringify({ cases: [{ answer: '答' }] }));
    assert.throws(() => loadQuiz(bad), /第 1 题缺少 q/);

    fs.writeFileSync(bad, JSON.stringify({ cases: [] }));
    assert.throws(() => loadQuiz(bad), /没有 cases/);

    assert.throws(() => loadQuiz(path.join(dir, 'nope.json')), /找不到题目文件/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

if (failures) { console.error(`\n${failures} 项失败`); process.exitCode = 1; }
else console.log('\n全部通过');
