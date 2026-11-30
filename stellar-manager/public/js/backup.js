/* // 备份与恢复：运行页卡片（P0） */
var BK = { items: [], busy: false };

function bkWhen(v) {
  var ms = typeof v === 'number' ? v : Date.parse(v || '');
  if (!ms || isNaN(ms)) return '—';
  return fmtTime(ms);
}

function bkItem(it) {
  var row = document.createElement('div');
  row.className = 'backup-item';
  var main = document.createElement('div');
  main.className = 'backup-main';
  var title = document.createElement('b');
  title.textContent = it.name;
  main.appendChild(title);
  var meta = document.createElement('div');
  meta.className = 'backup-meta';
  meta.textContent = bkWhen(it.createdAt) + ' · ' + fmtBytes(it.bytes) + (it.notepad ? ' · 含记事本' : ' · 只有记忆库');
  main.appendChild(meta);
  row.appendChild(main);
  var btn = document.createElement('button');
  btn.className = 'ghost danger';
  btn.textContent = '恢复';
  btn.setAttribute('data-name', it.name);
  btn.addEventListener('click', function () { bkRestore(it); });
  row.appendChild(btn);
  return row;
}

function bkRender(d) {
  var meta = document.getElementById('backupMeta');
  var list = document.getElementById('backupList');
  if (!meta || !list) return;
  var items = (d && d.items) || [];
  BK.items = items;
  meta.textContent = d && d.dir ? ('备份放在 ' + d.dir + '，最多留 ' + (d.max || 20) + ' 份；现在 ' + items.length + ' 份。') : '';
  list.innerHTML = '';
  if (!items.length) {
    var empty = document.createElement('p');
    empty.className = 'muted';
    empty.textContent = '还没有备份。第一次点「现在备份」会在本机留一份快照。';
    list.appendChild(empty);
    return;
  }
  items.forEach(function (it) { list.appendChild(bkItem(it)); });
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
  var refresh = document.getElementById('backupRefresh');
  if (refresh) refresh.addEventListener('click', function () { loadBackup(); });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindBackup);
else bindBackup();
