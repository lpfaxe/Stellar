/* 她的任务：展示 custom-tasks.json（调度器到点叫醒她去做），主人在这里增删改、暂停。
 * 与 todos.js 的区别：待办是「提醒谁」，这里是「她自己要做」。
 */
var CT_STATE = { items: [], canWrite: false, counts: {}, max: 50 };
var CT_EDIT = '';

function ctEsc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function ctWhen(ts) {
  if (!ts) return '';
  var d = new Date(ts);
  var now = new Date();
  var time = d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
  var sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return '今天 ' + time;
  var tmr = new Date(now.getTime() + 86400000);
  if (d.toDateString() === tmr.toDateString()) return '明天 ' + time;
  return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + time;
}

function ctItem(id) {
  for (var i = 0; i < CT_STATE.items.length; i++) if (CT_STATE.items[i].id === id) return CT_STATE.items[i];
  return null;
}

function renderCustomTasks(d) {
  CT_STATE = d || CT_STATE;
  var items = Array.isArray(d && d.items) ? d.items : [];
  var sum = el('ctSummary');
  if (sum) {
    var c = (d && d.counts) || {};
    sum.textContent = (items.length ? (c.active || 0) + ' 条在排' : '还没排任务')
      + (c.paused ? ' · ' + c.paused + ' 条暂停' : '')
      + (c.done ? ' · ' + c.done + ' 条已完成' : '');
  }
  var add = el('ctAddToggle');
  if (add) add.classList.toggle('hide', !(d && d.canWrite));
  var box = el('ctList');
  if (!box) return;
  if (!items.length) { box.innerHTML = '<p class="muted">还没给她排过任务。点「加一条任务」就能排。</p>'; return; }
  box.innerHTML = items.map(function (it) {
    var done = !!it.doneAt;
    var paused = !it.enabled && !done;
    var tag = done ? '已完成' : paused ? '已暂停' : '等待';
    var meta = ctEsc(it.scheduleText || '')
      + (it.nextAt && !done && !paused ? ' · 下一次 ' + ctWhen(it.nextAt) : '')
      + (it.lastFiredAt ? ' · 上次叫醒 ' + ctWhen(it.lastFiredAt) : '');
    var btns = '';
    if (d && d.canWrite) {
      btns = '<button class="ghost small ct-edit" data-id="' + ctEsc(it.id) + '">编辑</button>'
        + (done ? '' : '<button class="ghost small ct-toggle" data-id="' + ctEsc(it.id) + '" data-on="' + (paused ? '1' : '0') + '">' + (paused ? '启用' : '暂停') + '</button>')
        + '<button class="ghost small ct-del" data-id="' + ctEsc(it.id) + '">删除</button>';
    }
    return '<div class="todo-item ' + (done ? 'done ' : '') + '">'
      + '<div class="todo-main"><b>' + ctEsc(it.text) + '</b>'
      + '<span class="todo-meta">' + meta + '</span>'
      + (it.note ? '<span class="todo-meta">备注：' + ctEsc(it.note) + '</span>' : '')
      + '</div><span class="todo-tag">' + tag + '</span>' + btns + '</div>';
  }).join('');
  Array.prototype.forEach.call(box.querySelectorAll('.ct-del'), function (b) {
    b.addEventListener('click', function () { deleteCustomTask(b.getAttribute('data-id')); });
  });
  Array.prototype.forEach.call(box.querySelectorAll('.ct-toggle'), function (b) {
    b.addEventListener('click', function () { toggleCustomTask(b.getAttribute('data-id'), b.getAttribute('data-on') === '1'); });
  });
  Array.prototype.forEach.call(box.querySelectorAll('.ct-edit'), function (b) {
    b.addEventListener('click', function () { openCustomTaskForm(b.getAttribute('data-id')); });
  });
}

function ctKindChanged() {
  var kind = (el('ctKind') || {}).value || 'daily';
  if (el('ctDate')) el('ctDate').classList.toggle('hide', kind !== 'once');
  if (el('ctDaysWrap')) el('ctDaysWrap').classList.toggle('hide', kind !== 'weekly');
}

function ctDays() {
  var out = [];
  var box = el('ctDaysWrap');
  if (!box) return out;
  Array.prototype.forEach.call(box.querySelectorAll('input[type=checkbox]'), function (c) { if (c.checked) out.push(Number(c.value)); });
  return out;
}

function openCustomTaskForm(id) {
  CT_EDIT = id || '';
  var box = el('ctForm');
  if (!box) return;
  box.classList.remove('hide');
  var it = id ? ctItem(id) : null;
  if (el('ctText')) el('ctText').value = it ? it.text : '';
  if (el('ctNote')) el('ctNote').value = it ? (it.note || '') : '';
  if (el('ctKind')) el('ctKind').value = it ? it.schedule.kind : 'daily';
  if (el('ctTime')) el('ctTime').value = it ? it.schedule.time : '20:00';
  if (el('ctDate')) el('ctDate').value = it && it.schedule.date ? it.schedule.date : '';
  if (el('ctEnd')) el('ctEnd').value = it && it.schedule.endTime ? it.schedule.endTime : '';
  if (el('ctFrom')) el('ctFrom').value = it && it.schedule.from ? it.schedule.from : '';
  if (el('ctUntil')) el('ctUntil').value = it && it.schedule.until ? it.schedule.until : '';
  var sel = it && it.schedule.kind === 'weekly' ? (it.schedule.days || []) : [];
  var box2 = el('ctDaysWrap');
  if (box2) {
    Array.prototype.forEach.call(box2.querySelectorAll('input[type=checkbox]'), function (c) {
      c.checked = sel.indexOf(Number(c.value)) >= 0;
    });
  }
  ctKindChanged();
  if (el('ctTaskSave')) el('ctTaskSave').textContent = id ? '保存修改' : '加进去';
  setMsg(el('ctFormMsg'), id ? '正在改这条任务' : '', true);
  if (el('ctText')) el('ctText').focus();
}

function closeCustomTaskForm() {
  CT_EDIT = '';
  var box = el('ctForm');
  if (box) box.classList.add('hide');
  if (el('ctTaskSave')) el('ctTaskSave').textContent = '加进去';
}

function saveCustomTask() {
  var text = String((el('ctText') || {}).value || '').trim();
  if (!text) { setMsg(el('ctFormMsg'), '先写清楚让她做什么', false); return; }
  var kind = (el('ctKind') || {}).value || 'daily';
  var body = {
    text: text,
    note: String((el('ctNote') || {}).value || '').trim(),
    kind: kind,
    time: String((el('ctTime') || {}).value || '20:00'),
    endTime: String((el('ctEnd') || {}).value || ''),
    from: String((el('ctFrom') || {}).value || ''),
    until: String((el('ctUntil') || {}).value || '')
  };
  if (kind === 'weekly') body.days = ctDays();
  if (kind === 'once') body.date = String((el('ctDate') || {}).value || '');
  if (CT_EDIT) body.id = CT_EDIT;
  var btn = el('ctTaskSave');
  if (btn) btn.disabled = true;
  setMsg(el('ctFormMsg'), '正在保存…', true);
  api('/api/custom-task-save', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  }).then(function (r) {
    setMsg(el('ctFormMsg'), CT_EDIT ? '已保存修改' : '已排进去：' + ((r.item && r.item.scheduleText) || ''), true);
    renderCustomTasks(r.tasks || {});
    setTimeout(closeCustomTaskForm, 900);
  }).catch(function (e) {
    var msg = e && e.message ? e.message : e;
    if (e && e.hint) msg += '（' + e.hint + '）';
    setMsg(el('ctFormMsg'), '没保存：' + msg, false);
  }).then(function () { if (btn) btn.disabled = false; });
}

function deleteCustomTask(id) {
  if (!id) return;
  if (!confirm('删掉这条任务？删了就不会再叫醒她了。')) return;
  setMsg(el('ctTaskMsg'), '正在删…', true);
  api('/api/custom-task-delete', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: id })
  }).then(function (r) {
    setMsg(el('ctTaskMsg'), '已删除', true);
    renderCustomTasks(r.tasks || {});
  }).catch(function (e) {
    setMsg(el('ctTaskMsg'), '删除失败：' + (e && e.message ? e.message : e), false);
  });
}

function toggleCustomTask(id, enabled) {
  if (!id) return;
  setMsg(el('ctTaskMsg'), enabled ? '正在启用…' : '正在暂停…', true);
  api('/api/custom-task-toggle', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: id, enabled: !!enabled })
  }).then(function (r) {
    setMsg(el('ctTaskMsg'), enabled ? '已启用' : '已暂停', true);
    renderCustomTasks(r.tasks || {});
  }).catch(function (e) {
    setMsg(el('ctTaskMsg'), '没改成：' + (e && e.message ? e.message : e), false);
  });
}

async function loadCustomTasks() {
  try {
    var d = await api('/api/custom-tasks');
    renderCustomTasks(d);
    return d;
  } catch (e) {
    var box = el('ctList');
    if (box) box.innerHTML = '<p class="muted">读取失败：' + ctEsc(e && e.message ? e.message : e) + '</p>';
  }
}

document.addEventListener('DOMContentLoaded', function () {
  if (el('ctRefresh')) el('ctRefresh').addEventListener('click', loadCustomTasks);
  if (el('ctAddToggle')) el('ctAddToggle').addEventListener('click', function () {
    if (el('ctForm') && el('ctForm').classList.contains('hide')) openCustomTaskForm(''); else closeCustomTaskForm();
  });
  if (el('ctCancel')) el('ctCancel').addEventListener('click', closeCustomTaskForm);
  if (el('ctTaskSave')) el('ctTaskSave').addEventListener('click', saveCustomTask);
  if (el('ctKind')) el('ctKind').addEventListener('change', ctKindChanged);
});
