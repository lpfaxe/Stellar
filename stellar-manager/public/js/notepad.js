/* // 记事本：只读列表 + 正文 */
function npWhen(ms) {
  if (!ms) return '—';
  return fmtTime(ms);
}

function npItem(n) {
  var row = document.createElement('button');
  row.type = 'button';
  row.className = 'notepad-item';
  row.setAttribute('data-id', n.id);
  var top = document.createElement('span');
  top.className = 'notepad-title';
  top.textContent = n.title;
  row.appendChild(top);
  var meta = document.createElement('span');
  meta.className = 'notepad-meta';
  meta.textContent = npWhen(n.updatedAt) + ' · ' + (n.chars || 0) + ' 字' + (n.tags.length ? ' · ' + n.tags.join(' / ') : '');
  row.appendChild(meta);
  row.addEventListener('click', function () { loadNote(n.id); });
  return row;
}

function renderNotepad(d) {
  var list = document.getElementById('notepadList');
  if (!list) return;
  list.innerHTML = '';
  if (!d || !d.items || !d.items.length) {
    var p = document.createElement('p');
    p.className = 'muted';
    p.textContent = '记事本还是空的。她遇到要记住的模板或清单时会自己写进来。';
    list.appendChild(p);
    return;
  }
  d.items.forEach(function (n) { list.appendChild(npItem(n)); });
}

function loadNotepad() {
  return api('/api/notepad').then(function (d) {
    renderNotepad(d);
    var msg = document.getElementById('notepadMsg');
    if (msg) msg.textContent = d.count + ' 篇 · ' + (d.totalChars || 0).toLocaleString() + ' 字';
    return d;
  }).catch(function (e) {
    var list = document.getElementById('notepadList');
    if (list) list.textContent = '读取失败：' + e.message;
  });
}

function loadNote(id) {
  if (!id) return;
  var body = document.getElementById('notepadBody');
  if (!body) return;
  body.hidden = false;
  body.textContent = '读取中…';
  api('/api/notepad/note?id=' + encodeURIComponent(id)).then(function (d) {
    body.innerHTML = '';
    var h = document.createElement('h3');
    h.textContent = d.note.title;
    body.appendChild(h);
    var meta = document.createElement('p');
    meta.className = 'muted';
    meta.textContent = npWhen(d.note.updatedAt) + ' · ' + (d.note.chars || 0) + ' 字' + (d.note.tags.length ? ' · ' + d.note.tags.join(' / ') : '');
    body.appendChild(meta);
    var pre = document.createElement('pre');
    pre.className = 'notepad-text';
    pre.textContent = d.note.body;
    body.appendChild(pre);
  }).catch(function (e) {
    body.textContent = '读不到：' + e.message;
  });
}

function bindNotepad() {
  var b = document.getElementById('notepadRefresh');
  if (b) b.addEventListener('click', function () { loadNotepad(); });
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindNotepad);
else bindNotepad();
