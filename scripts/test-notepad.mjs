/**
 * 记事本回归：全部在临时目录里跑，不碰 ~/.dsh/stellar/notepad。
 *
 * 覆盖：创建/列表/读取/搜索/更新/删除、索引丢失后从 notes/*.md 重建、
 *      非法 id 不越界、超长与空内容拒绝、tags 归一、列表行不出现正文。
 *
 * 跑法：node scripts/test-notepad.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const mod = await import('../src/notepad.js');
const {
  notepadDir, normalizeTags, listNotes, getNote, searchNotes,
  saveNote, updateNote, deleteNote, formatNoteLine,
  NOTEPAD_MAX_TEXT, NOTEPAD_MAX_TAGS,
} = mod;

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stellar-notepad-'));

test.after(() => {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
});

test('空记事本：目录还没建也能列', () => {
  const r = listNotes({ root });
  assert.equal(r.total, 0);
  assert.deepEqual(r.notes, []);
  assert.equal(r.dir, notepadDir(root));
});

test('tags：数组/逗号串/去重/限量', () => {
  assert.deepEqual(normalizeTags([' 请假 ', '请假', '流程']), ['请假', '流程']);
  assert.deepEqual(normalizeTags('请假，流程；外宿\n请假'), ['请假', '流程', '外宿']);
  assert.equal(normalizeTags(Array.from({ length: 20 }, (_, i) => 't' + i)).length, NOTEPAD_MAX_TAGS);
});

test('save：标题和正文必填，超长拒绝', () => {
  assert.equal(saveNote({ root, title: '', text: 'x' }).ok, false);
  assert.equal(saveNote({ root, title: '标题', text: '   ' }).ok, false);
  assert.equal(saveNote({ root, title: '标题', text: 'x'.repeat(NOTEPAD_MAX_TEXT + 1) }).ok, false);
});

test('save/list/read：正文不进列表，read 才给', () => {
  const saved = saveNote({
    root,
    title: '请假模板',
    tags: '请假, 流程',
    text: '离开宣城市或晚上在外住宿，必须QQ联系辅导员请假报备。\n不要用学工系统。',
  });
  assert.equal(saved.ok, true);
  assert.match(saved.note.id, /^n-\d{8}-\d{6}-[a-z0-9]{4}$/);
  assert.equal(saved.note.chars, '离开宣城市或晚上在外住宿，必须QQ联系辅导员请假报备。\n不要用学工系统。'.length);

  const list = listNotes({ root });
  assert.equal(list.total, 1);
  assert.equal(list.notes[0].title, '请假模板');
  assert.ok(!('body' in list.notes[0]), '列表项不应该带正文');

  const read = getNote({ root, id: saved.note.id });
  assert.equal(read.ok, true);
  assert.match(read.body, /辅导员请假报备/);
  assert.equal(read.truncated, false);
});

test('get：非法 id / 不存在的 id 都不会读到文件', () => {
  assert.equal(getNote({ root, id: '../../etc/passwd' }).ok, false);
  assert.equal(getNote({ root, id: 'n-20260101-010101-zzzz' }).ok, false);
});

test('read 截断：maxChars 生效并标 truncated', () => {
  const saved = saveNote({ root, title: '长文', text: 'A'.repeat(500) });
  const read = getNote({ root, id: saved.note.id, maxChars: 200 });
  assert.equal(read.ok, true);
  assert.equal(read.body.length, 200);
  assert.equal(read.truncated, true);
  assert.equal(read.chars, 500);
});

test('search：标题 > 标签 > 正文，带摘要', () => {
  const saved = saveNote({ root, title: '选课流程', tags: '教务', text: '先登录教务系统，再点选课。' });
  const byTitle = searchNotes({ root, query: '选课' });
  assert.equal(byTitle.total, 1);
  assert.equal(byTitle.notes[0].id, saved.note.id);
  assert.match(byTitle.notes[0].snippet, /教务系统/);

  const byTag = searchNotes({ root, query: '教务' });
  assert.ok(byTag.notes.some((n) => n.id === saved.note.id));
  assert.equal(searchNotes({ root, query: '  ' }).total, 0);
});

test('update：改标题/标签/正文，updatedAt 前进', async () => {
  const saved = saveNote({ root, title: '旧标题', tags: '旧', text: '旧正文' });
  await new Promise((r) => setTimeout(r, 5));
  const up = updateNote({ root, id: saved.note.id, title: '新标题', tags: ['新'], text: '新正文' });
  assert.equal(up.ok, true);
  assert.equal(up.note.title, '新标题');
  assert.deepEqual(up.note.tags, ['新']);
  const read = getNote({ root, id: saved.note.id });
  assert.equal(read.body, '新正文');
  assert.ok(read.note.updatedAt >= saved.note.updatedAt);
  assert.equal(updateNote({ root, id: saved.note.id, text: '   ' }).ok, false);
});

test('delete：删掉后 list 不再有，重复删报没有', () => {
  const saved = saveNote({ root, title: '待删', text: 'x' });
  const del = deleteNote({ root, id: saved.note.id });
  assert.equal(del.ok, true);
  assert.ok(!listNotes({ root }).notes.some((n) => n.id === saved.note.id));
  assert.equal(deleteNote({ root, id: saved.note.id }).ok, false);
});

test('索引丢了：从 notes/*.md 重建，正文还在', () => {
  fs.rmSync(path.join(notepadDir(root), 'index.json'), { force: true });
  const list = listNotes({ root });
  assert.ok(list.total >= 2, '重建后仍能列出已有记事');
  const target = list.notes.find((n) => n.title.includes('选课') || n.title.includes('长文') || n.title.includes('请假'));
  assert.ok(target, '至少能认出重建出来的一条');
  assert.equal(getNote({ root, id: target.id }).ok, true);
});

test('列表行只有 id/标题/标签/字数，不带正文', () => {
  const line = formatNoteLine({ id: 'n-20260101-010101-abcd', title: '请假模板', tags: ['请假'], chars: 12 });
  assert.match(line, /^#n-20260101-010101-abcd 请假模板｜请假｜12 字$/);
  assert.ok(!line.includes('正文'));
});

console.log('notepad tests done');
