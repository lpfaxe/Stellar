/* // 备份与恢复：运行页卡片（P0） */
var BK = { items: [], busy: false, data: null, pending: null, timer: null };

function bkWhen(v) {
  var ms = typeof v === 'number' ? v : Date.parse(v || '');
  if (!ms || isNaN(ms)) return '—';
  return fmtTime(ms);
}

function bkStopTimer() {
  if (BK.timer) {
    clearInterval(BK.timer);
    BK.timer = null;
  }
}

function bkUpdateDeleteBtn() {
  if (!BK.pending) return;
  var left = Math.max(0, Math.ceil((3000 - (Date.now() - BK.pending.startedAt)) / 1000));
  var btn = document.getElementById('bkDelOk');
  var chk = document.getElementById('bkDelCheck');
  if (btn) {
    btn.disabled = Boolean(BK.busy) || left > 0 || !BK.pending.checked;
    btn.textContent = left > 0 ? ('删除（' + left + 's）') : '确认删除';
  }
  if (chk) chk.disabled = Boolean(BK.busy);
  if (left <= 0) bkStopTimer();
}

function bkItem(it) {
  var row = document.createElement('div');
  row.className = 'backup-item';
  var main = document.createElement('div');
  main.className = 'backup-main';
  var title = document.createElement('b');
  title.textContent = it.name;
  main.appendChild(title);
  if (it.auto || String(it.by || '').indexOf('auto') === 0) {
    var badge = document.createElement('i');
    badge.className = 'backup-badge';
    badge.textContent = '自动';
    title.appendChild(badge);
  }
  var meta = document.createElement('div');
  meta.className = 'backup-meta';
  meta.textContent = bkWhen(it.createdAt) + ' · ' + fmtBytes(it.bytes) + (it.notepad ? ' · 含记事本' : ' · 只有记忆库');
  main.appendChild(meta);
  row.appendChild(main);

  var actions = document.createElement('div');
  actions.className = 'backup-actions';
  if (BK.pending && BK.pending.name === it.name) {
    row.className = 'backup-item confirming';
    var confirm = document.createElement('div');
    confirm.className = 'backup-del-confirm';
    var tip = document.createElement('span');
    tip.className = 'backup-del-tip';
    tip.textContent = '删除后不能恢复。倒计时结束后，勾选确认才能删。';
    confirm.appendChild(tip);

    var label = document.createElement('label');
    label.className = 'check';
    var check = document.createElement('input');
    check.type = 'checkbox';
    check.id = 'bkDelCheck';
    check.checked = Boolean(BK.pending.checked);
    check.addEventListener('change', function () {
      if (!BK.pending) return;
      BK.pending.checked = Boolean(check.checked);
      bkUpdateDeleteBtn();
    });
    label.appendChild(check);
    label.appendChild(document.createTextNode(' 我确认删除'));
    confirm.appendChild(label);

    var ok = document.createElement('button');
    ok.id = 'bkDelOk';
    ok.className = 'ghost danger';
    ok.disabled = true;
    ok.addEventListener('click', function () { bkConfirmDelete(it); });
    confirm.appendChild(ok);

    var cancel = document.createElement('button');
    cancel.className = 'ghost';
    cancel.textContent = '取消';
    cancel.addEventListener('click', function () { bkCancelDelete(); });
    confirm.appendChild(cancel);

    actions.appendChild(confirm);
  } else {
    var del = document.createElement('button');
    del.className = 'ghost danger';
    del.textContent = '删除';
    del.addEventListener('click', function () { bkDelete(it); });
    actions.appendChild(del);
    var btn = document.createElement('button');
    btn.className = 'ghost danger';
    btn.textContent = '恢复';
    btn.setAttribute('data-name', it.name);
    btn.addEventListener('click', function () { bkRestore(it); });
    actions.appendChild(btn);
  }
  row.appendChild(actions);
  return row;
}

function bkAutoLine(d) {
  var box = document.getElementById('backupAutoEnabled');
  var hint = document.getElementById('backupAutoHint');
  var auto = (d && d.auto) || {};
  if (box) {
    box.checked = Boolean(auto.enabled);
    box.disabled = Boolean(BK.busy);
  }
  if (!hint) return;
  var at = auto.at || '07:00';
  var text = auto.enabled
    ? ('每天 ' + at + ' 自动备份一次，只保留最新一份（前一天的自动删除）')
    : '自动备份已关，只能手动点「保存今天的备份」';
  if (auto.enabled && auto.nextAt) text += '；下次约 ' + bkWhen(auto.nextAt);
  if (auto.lastResult === 'fail' && auto.lastError) text += '；上次失败：' + auto.lastError;
  hint.textContent = text;
}

function bkRender(d) {
  var meta = document.getElementById('backupMeta');
  var list = document.getElementById('backupList');
  if (!meta || !list) return;
  var items = (d && d.items) || [];
  BK.items = items;
  BK.data = d || { items: items };
  var auto = (d && d.auto) || {};
  if (BK.pending && !items.some(function (x) { return x.name === BK.pending.name; })) {
    BK.pending = null;
    bkStopTimer();
  }
  meta.textContent = d && d.dir
    ? ('备份放在 ' + d.dir + '；手动最多留 ' + (d.max || 20) + ' 份，自动每天 1 份、只留最新一份；现在 ' + items.length + ' 份。')
    : '';
  bkAutoLine(d);
  list.innerHTML = '';
  if (!items.length) {
    var empty = document.createElement('p');
    empty.className = 'muted';
    empty.textContent = '还没有备份。点「保存今天的备份」会在本机留一份快照。';
    list.appendChild(empty);
    return;
  }
  items.forEach(function (it) { list.appendChild(bkItem(it)); });
  if (BK.pending) bkUpdateDeleteBtn();
}

function loadBackup() {
  return api('/api/backup').then(function (d) {
    bkRender(d);
    return d;
  }).catch(function (e) {
    var list = document.getElementById('backupList');
    if (list) list.textContent = '读取失败：' + e.message;
  });
}

function bkRestore(it) {
  if (BK.busy) return;
  var answer = window.prompt('恢复会把当前记忆库和记事本覆盖成这个备份。\n要恢复请输入备份名：' + it.name);
  if (answer === null) return;
  if (String(answer).trim() !== it.name) {
    setMsg(document.getElementById('backupMsg'), '备份名对不上，没有恢复。', false);
    return;
  }
  var msg = document.getElementById('backupMsg');
  BK.busy = true;
  setMsg(msg, '恢复中…', null);
  api('/api/backup/restore', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: it.name, confirm: it.name }),
    timeoutMs: 60000
  }).then(function (r) {
    setMsg(msg, '已恢复 ' + r.name + '（记忆库 schema v' + (r.memory && r.memory.schemaVersion) + '，记事本' + (r.notepad && r.notepad.skipped ? '未包含' : '已换回') + '）。桥接不用重启。', true);
    return loadBackup();
  }).catch(function (e) {
    setMsg(msg, '恢复失败：' + e.message, false);
  }).finally(function () { BK.busy = false; });
}

// 点删除先进入行内确认：3 秒倒计时 + 勾选「我确认删除」，不再弹输入框。
function bkDelete(it) {
  if (BK.busy) return;
  bkStopTimer();
  BK.pending = { name: it.name, checked: false, startedAt: Date.now() };
  bkRender(BK.data || { items: BK.items });
  BK.timer = setInterval(bkUpdateDeleteBtn, 200);
  bkUpdateDeleteBtn();
}

function bkCancelDelete() {
  bkStopTimer();
  BK.pending = null;
  bkRender(BK.data || { items: BK.items });
}

function bkConfirmDelete(it) {
  if (BK.busy || !BK.pending || BK.pending.name !== it.name) return;
  var left = 3000 - (Date.now() - BK.pending.startedAt);
  if (left > 0 || !BK.pending.checked) return;
  var msg = document.getElementById('backupMsg');
  BK.busy = true;
  bkStopTimer();
  bkUpdateDeleteBtn();
  setMsg(msg, '删除中…', null);
  api('/api/backup/delete', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: it.name, confirm: it.name })
  }).then(function (d) {
    BK.pending = null;
    setMsg(msg, '已删除 ' + it.name + '（' + fmtBytes(it.bytes) + '）。', true);
    bkRender(d);
  }).catch(function (e) {
    setMsg(msg, '删除失败：' + e.message, false);
  }).finally(function () {
    BK.busy = false;
    bkUpdateDeleteBtn();
  });
}

function bkSetAuto(enabled) {
  if (BK.busy) return;
  var box = document.getElementById('backupAutoEnabled');
  var msg = document.getElementById('backupMsg');
  BK.busy = true;
  if (box) box.disabled = true;
  setMsg(msg, enabled ? '正在开启自动备份…' : '正在关掉自动备份…', null);
  api('/api/backup/auto', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ enabled: enabled }),
    timeoutMs: 60000
  }).then(function (d) {
    setMsg(msg, enabled ? '自动备份已开。' : '自动备份已关。', true);
    bkRender(d);
  }).catch(function (e) {
    if (box) box.checked = !enabled;
    setMsg(msg, '设置失败：' + e.message, false);
  }).finally(function () {
    BK.busy = false;
    if (box) box.disabled = false;
  });
}

function bindBackup() {
  var now = document.getElementById('backupNow');
  if (now) now.addEventListener('click', function () {
    if (BK.busy) return;
    var msg = document.getElementById('backupMsg');
    BK.busy = true;
    setMsg(msg, '备份中…', null);
    api('/api/backup/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
      timeoutMs: 60000
    }).then(function (d) {
      setMsg(msg, '备份好了：' + d.name + '（' + fmtBytes(d.bytes) + '）', true);
      bkRender(d);
    }).catch(function (e) {
      setMsg(msg, '备份失败：' + e.message, false);
    }).finally(function () { BK.busy = false; });
  });
  var autoBox = document.getElementById('backupAutoEnabled');
  if (autoBox) autoBox.addEventListener('change', function () { bkSetAuto(autoBox.checked); });
  var refresh = document.getElementById('backupRefresh');
  if (refresh) refresh.addEventListener('click', function () { loadBackup(); });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindBackup);
else bindBackup();
