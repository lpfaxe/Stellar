/**
 * 工具箱回归：唤醒里只留一句指针，完整用法按需取。
 * 跑法：node scripts/test-toolbox.mjs
 */
import assert from 'node:assert/strict';
import test from 'node:test';

const { TOOLBOX_TOPICS, toolboxText } = await import('../src/toolbox.js');

test('目录：空 topic / list / 未知 topic 都返回目录', () => {
  for (const topic of ['', 'list', 'nope', null, undefined]) {
    const text = toolboxText(topic);
    assert.match(text, /^【工具箱】/);
    assert.match(text, /stellar_toolbox\(topic=/);
  }
});

test('目录覆盖全部主题，且每项都有说明', () => {
  const dir = toolboxText('list');
  const keys = Object.keys(TOOLBOX_TOPICS);
  assert.ok(keys.length >= 9);
  for (const key of keys) {
    assert.match(dir, new RegExp('· ' + key + '：'), '目录缺 ' + key);
    assert.ok(String(TOOLBOX_TOPICS[key] || '').length >= 4, key + ' 的说明太短');
  }
});

test('每个主题都能取到自己的正文，且不串台', () => {
  const cases = {
    drawing: /mcp__diagram__plot_function/,
    files: /stellar_file_save/,
    memory: /stellar_memory_catalog/,
    notepad: /默认不进唤醒/,
    pdf: /stellar_pdf action=outline/,
    town: /stellar_prompt_file\(file="town"\)/,
    image: /stellar_web_image/,
    bili: /stellar_bili_watch/,
    qzone: /stellar_qzone_read/,
  };
  for (const [key, re] of Object.entries(cases)) {
    const text = toolboxText(key);
    assert.match(text, re, key + ' 的正文不对');
    assert.ok(!text.includes('【工具箱】'), key + ' 不该返回目录');
  }
});

test('大小写和空白不影响', () => {
  assert.equal(toolboxText(' DRAWING '), toolboxText('drawing'));
  assert.equal(toolboxText('Pdf'), toolboxText('pdf'));
});

test('不复制 schema 全部参数：单块说明保持简短', () => {
  for (const [key, value] of Object.entries(TOOLBOX_TOPICS)) {
    const text = toolboxText(key);
    assert.ok(text.length < 900, key + ' 的按需说明太长：' + text.length);
    assert.ok(value.length > 0);
  }
});

console.log('toolbox tests done');
