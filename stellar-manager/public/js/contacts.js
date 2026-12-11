/* // 通讯录：谁在跟她说话 · 备注 / 类型 / 关系，保存后桥接下一句话生效 */
var CT = { people: [], groups: [], allowPrivate: [], ownerQQ: null, canWrite: true, loaded: false, index: 0, count: 0, tab: 'friends', page: { friends: 0, groups: 0 }, pageSize: 5 };

// 头像：加载失败不留黑圈（以前只把图隐藏，深色圆底看着像坏了），换成名字首字兜底。
function ctAvatar(src, name) {
  var img = document.createElement('img');
  img.className = 'ct-avatar';
  img.loading = 'lazy';
  img.src = src || '';
  img.alt = '';
  img.onerror = function () {
    var fb = document.createElement('span');
    fb.className = 'ct-avatar-fb';
    var t = String(name || '').trim();
    fb.textContent = t ? t.slice(0, 1) : '?';
    if (img.parentNode) img.parentNode.replaceChild(fb, img);
  };
  return img;
}

function ctField(label, value, max, onInput, disabled, cls) {
  var wrap = document.createElement('label');
  wrap.className = 'ct-field' + (cls ? ' ' + cls : '');
  var span = document.createElement('span');
  span.textContent = label;
  var input = document.createElement('input');
  input.value = value || '';
  input.maxLength = max;
  input.disabled = !!disabled;
  input.oninput = function () { onInput(input.value); };
  wrap.appendChild(span);
  wrap.appendChild(input);
  return wrap;
}

function ctSelect(value, onChange, disabled) {
  var sel = document.createElement('select');
  sel.disabled = !!disabled;
  [['owner', '主人'], ['friend', '朋友'], ['stranger', '陌生人'], ['group', '群']].forEach(function (pair) {
    var o = document.createElement('option');
    o.value = pair[0];
    o.textContent = pair[1];
    if (pair[0] === value) o.selected = true;
    sel.appendChild(o);
  });
  sel.onchange = function () { onChange(sel.value); };
  return sel;
}

function renderContacts() {
  var box = el('ctPeople');
  var gbox = el('ctGroups');
  if (!box) return;
  box.textContent = '';
  var people = CT.people.slice().sort(function (a, b) {
    var rank = { owner: 0, friend: 1, stranger: 2 };
    return (rank[a.type] || 9) - (rank[b.type] || 9) || String(a.uin).localeCompare(String(b.uin));
  });
  if (!people.length) {
    box.appendChild(document.createTextNode('还没有好友档案。点「从 QQ 同步」拉一次。'));
  }
  people.forEach(function (p) {
    var row = document.createElement('div');
    row.className = 'ct-row' + (p.type === 'owner' ? ' owner' : '');
    var head = document.createElement('div');
    head.className = 'ct-head';
    head.appendChild(ctAvatar(p.avatar, p.remark || p.nickname || p.uin));
    var who = document.createElement('div');
    who.className = 'ct-who';
    var nm = document.createElement('b');
    nm.textContent = p.remark || p.nickname || '未命名';
    var qq = document.createElement('span');
    qq.className = 'muted';
    qq.textContent = p.uin + (p.nickname && p.remark ? ' · ' + p.nickname : '');
    who.appendChild(nm); who.appendChild(qq);
    head.appendChild(who);
    if (p.type === 'owner') {
      var tag = document.createElement('span');
      tag.className = 'ct-tag';
      tag.textContent = '主人';
      head.appendChild(tag);
    }
    row.appendChild(head);
    var editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'ct-edit';
    editBtn.textContent = '编辑';
    editBtn.disabled = !CT.canWrite;
    editBtn.onclick = function () {
      var on = !row.classList.contains('editing');
      row.classList.toggle('editing', on);
      editBtn.textContent = on ? '收起' : '编辑';
    };
    row.appendChild(editBtn);
    row.dataset.ctKind = 'friends';
    row.appendChild(ctPersona(p.uin));

    var grid = document.createElement('div');
    grid.className = 'ct-grid';
    grid.appendChild(ctField('备注', p.remark, 40, function (v) { p.remark = v; }, !CT.canWrite));
    grid.appendChild(ctField('关系', p.relation, 40, function (v) { p.relation = v; }, !CT.canWrite));
    var typeWrap = document.createElement('label');
    typeWrap.className = 'ct-field';
    var tl = document.createElement('span');
    tl.textContent = '类型';
    typeWrap.appendChild(tl);
    typeWrap.appendChild(ctSelect(p.type, function (v) { p.type = v; renderContacts(); }, !CT.canWrite || p.type === 'owner'));
    grid.appendChild(typeWrap);
    row.appendChild(grid);
    row.appendChild(ctField('补充（她会在提示词里看到）', p.relationNote, 200, function (v) { p.relationNote = v; }, !CT.canWrite, 'wide'));
    // 2026-11-11 主人要求：私聊白名单别再手填 QQ 号，直接从通讯录点
    if (p.type !== 'owner') {
      var allowed = CT.allowPrivate.indexOf(String(p.uin)) >= 0;
      var bar = document.createElement('div');
      bar.className = 'ct-allow';
      var tag = document.createElement('span');
      tag.className = 'ct-allow-state' + (allowed ? ' on' : '');
      tag.textContent = allowed ? '可以私聊她' : '不在私聊白名单';
      bar.appendChild(tag);
      var btn = document.createElement('button');
      btn.className = allowed ? 'ghost' : 'primary';
      btn.textContent = allowed ? '移出私聊白名单' : '加进私聊白名单';
      btn.disabled = !CT.canWrite;
      btn.onclick = function () { ctToggleAllow(p, allowed ? false : true, btn); };
      bar.appendChild(btn);
      row.appendChild(bar);
    }
    box.appendChild(row);
  });

  ctCounts();

  if (gbox) {
    gbox.textContent = '';
    if (!CT.groups.length) gbox.appendChild(document.createTextNode('还没有群档案（群列表为空）。'));
    CT.groups.forEach(function (g) {
      var row = document.createElement('div');
      row.className = 'ct-row';
      var head = document.createElement('div');
      head.className = 'ct-head';
      head.appendChild(ctAvatar(g.avatar, g.name || g.remark));
      var who = document.createElement('div');
      who.className = 'ct-who';
      var nm = document.createElement('b');
      nm.textContent = g.name || '未命名群';
      var qq = document.createElement('span');
      qq.className = 'muted';
      qq.textContent = g.groupId + (g.memberCount ? ' · ' + g.memberCount + ' 人' : '');
      who.appendChild(nm); who.appendChild(qq);
      head.appendChild(who);
      row.appendChild(head);
      var gEdit = document.createElement('button');
      gEdit.type = 'button';
      gEdit.className = 'ct-edit';
      gEdit.textContent = '编辑';
      gEdit.disabled = !CT.canWrite;
      gEdit.onclick = function () {
        var on = !row.classList.contains('editing');
        row.classList.toggle('editing', on);
        gEdit.textContent = on ? '收起' : '编辑';
      };
      row.appendChild(gEdit);
      row.dataset.ctKind = 'groups';
      row.appendChild(ctPersona('group:' + g.groupId));
      var grid = document.createElement('div');
      grid.className = 'ct-grid';
      grid.appendChild(ctField('备注', g.remark, 40, function (v) { g.remark = v; }, !CT.canWrite));
      grid.appendChild(ctField('关系', g.relation, 40, function (v) { g.relation = v; }, !CT.canWrite));
      row.appendChild(grid);
      row.appendChild(ctField('补充', g.relationNote, 200, function (v) { g.relationNote = v; }, !CT.canWrite, 'wide'));
      gbox.appendChild(row);
    });
    ctCounts();
    ctApplyPage();
  }
}


/* 通讯录卡片轮播：首尾相接，1 往右滑到 4、往左滑到 2。 */
function ctCarouselSlides() {
  var track = el('ctPeople');
  return track ? Array.prototype.slice.call(track.querySelectorAll('.ct-row')) : [];
}

function ctCarouselRender() {
  var track = el('ctPeople');
  var slides = ctCarouselSlides();
  CT.count = slides.length;
  if (!CT.count) {
    if (el('ctDots')) el('ctDots').textContent = '';
    if (el('ctCount')) el('ctCount').textContent = '0 人';
    if (el('ctPrev')) el('ctPrev').disabled = true;
    if (el('ctNext')) el('ctNext').disabled = true;
    return;
  }
  if (CT.index >= CT.count || CT.index < 0) CT.index = ((CT.index % CT.count) + CT.count) % CT.count;
  if (track) track.style.transform = 'translateX(-' + (CT.index * 100) + '%)';
  var count = el('ctCount');
  if (count) count.textContent = (CT.index + 1) + ' / ' + CT.count;
  var dots = el('ctDots');
  if (dots) {
    dots.textContent = '';
    slides.forEach(function (_, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'ct-dot' + (i === CT.index ? ' on' : '');
      b.setAttribute('aria-label', '第 ' + (i + 1) + ' 张');
      b.onclick = function () { CT.index = i; ctCarouselRender(); };
      dots.appendChild(b);
    });
  }
  if (el('ctPrev')) el('ctPrev').disabled = false;
  if (el('ctNext')) el('ctNext').disabled = false;
}

function ctCarouselGo(delta) {
  if (!CT.count) return;
  CT.index = ((CT.index + delta) % CT.count + CT.count) % CT.count;
  ctCarouselRender();
}

function ctCarouselInit() {
  var track = el('ctPeople');
  if (!track) return;
  ctCarouselSlides().forEach(function (row, i) {
    row.classList.add('ct-slide');
    row.dataset.ctIndex = String(i);
  });
  if (!track.dataset.carouselBound) {
    track.dataset.carouselBound = '1';
    track.style.touchAction = 'pan-y';
    var sx = 0, sy = 0, down = false, moved = false;
    track.addEventListener('pointerdown', function (ev) {
      if (ev.target && ev.target.closest && ev.target.closest('input,select,textarea,button,label,option')) return;
      down = true; moved = false; sx = ev.clientX; sy = ev.clientY;
    });
    track.addEventListener('pointermove', function (ev) {
      if (!down) return;
      if (Math.abs(ev.clientX - sx) > 8 || Math.abs(ev.clientY - sy) > 8) moved = true;
    });
    track.addEventListener('pointerup', function (ev) {
      if (!down) return;
      down = false;
      var dx = ev.clientX - sx, dy = ev.clientY - sy;
      if (moved && Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy)) ctCarouselGo(dx > 0 ? -1 : 1);
    });
    track.addEventListener('pointercancel', function () { down = false; });
  }
  ctCarouselRender();
}


function ctProfileFor(ownerId) {
  var items = (typeof PROFILES !== 'undefined' && PROFILES && Array.isArray(PROFILES.items)) ? PROFILES.items : [];
  for (var i = 0; i < items.length; i++) if (String(items[i].ownerId) === String(ownerId)) return items[i];
  return null;
}

function ctPersona(ownerId) {
  var p = ctProfileFor(ownerId);
  var elP = document.createElement('p');
  elP.className = 'ct-persona';
  var text = p && p.persona ? String(p.persona) : '还没有侧写；等记忆里生成，或在这里补充。';
  elP.textContent = text;
  return elP;
}

function ctApplyPage() {
  var kind = CT.tab === 'groups' ? 'groups' : 'friends';
  var box = el(kind === 'groups' ? 'ctGroups' : 'ctPeople');
  var other = el(kind === 'groups' ? 'ctPeople' : 'ctGroups');
  if (other) other.hidden = true;
  if (box) box.hidden = false;
  var rows = box ? Array.prototype.slice.call(box.querySelectorAll('.ct-row')) : [];
  var size = CT.pageSize || 5;
  var pages = Math.max(1, Math.ceil(rows.length / size));
  var page = Math.min(Math.max(Number(CT.page[kind]) || 0, 0), pages - 1);
  CT.page[kind] = page;
  rows.forEach(function (row, i) { row.hidden = !(i >= page * size && i < (page + 1) * size); });
  var info = el('ctPageInfo');
  if (info) info.textContent = rows.length ? ((page + 1) + ' / ' + pages + ' 页 · ' + rows.length + (kind === 'groups' ? ' 群' : ' 人')) : '0';
  var prev = el('ctPagePrev'), next = el('ctPageNext');
  if (prev) prev.disabled = page <= 0;
  if (next) next.disabled = page >= pages - 1;
  document.querySelectorAll('#ctTabs [data-ct-tab]').forEach(function (b) {
    b.classList.toggle('active', String(b.dataset.ctTab) === kind);
  });
}

function ctSetTab(tab) {
  CT.tab = tab === 'groups' ? 'groups' : 'friends';
  ctApplyPage();
}

function ctCounts() {
  if (el('ctFriendCount')) el('ctFriendCount').textContent = CT.people.length ? String(CT.people.length) : '';
  if (el('ctGroupCount')) el('ctGroupCount').textContent = CT.groups.length ? String(CT.groups.length) : '';
}


function ctToggleAllow(p, allow, btn) {
  if (!CT.canWrite) return setMsg(el('ctMsg'), '公网只能查看，改不了', false);
  var who = p.remark || p.nickname || p.uin;
  if (!allow && !confirm('真要把 ' + who + '（' + p.uin + '）移出私聊白名单？移出后她私聊里就不理这个人了。')) return;
  if (allow && !confirm('把 ' + who + '（' + p.uin + '）加进私聊白名单？加进去她就会回这个人的私聊。')) return;
  btn.disabled = true;
  setMsg(el('ctMsg'), '正在' + (allow ? '加进' : '移出') + '私聊白名单…');
  api('/api/contacts/allow', { method: 'POST', body: JSON.stringify({ uin: p.uin, allow: allow }) }).then(function (d) {
    CT.allowPrivate = (d.allowPrivate || []).map(String);
    if (d.type) p.type = d.type;
    renderContacts();
    var warn = (d.bridgeWarnings || []).length ? '（桥接提示：' + d.bridgeWarnings.join('；') + '）' : '';
    setMsg(el('ctMsg'), (d.changed ? (allow ? '已加进私聊白名单：' : '已移出私聊白名单：') : '本来就是这么设的：') + p.uin + warn, true);
  }).catch(function (e) {
    btn.disabled = false;
    setMsg(el('ctMsg'), e.message, false);
  });
}

function loadContacts() {
  return Promise.all([api('/api/contacts'), (typeof loadProfiles === 'function' ? loadProfiles() : Promise.resolve())]).then(function (rs) {
    var d = rs[0];
    CT.people = d.people || [];
    CT.groups = d.groups || [];
    CT.allowPrivate = (d.allowPrivate || []).map(String);
    CT.ownerQQ = d.ownerQQ || null;
    CT.canWrite = d.canWrite !== false;
    CT.loaded = true;
    if (el('ctScope')) el('ctScope').textContent = CT.canWrite ? '本机/局域网：可编辑' : '公网只读：只能看';
    var save = el('ctSave'); if (save) save.disabled = !CT.canWrite;
    if (typeof MEM_EDIT !== 'undefined') MEM_EDIT.canWrite = CT.canWrite;
    if (el('memAdd')) el('memAdd').disabled = !CT.canWrite;
    document.querySelectorAll('.mem-row button').forEach(function (b) { b.disabled = !CT.canWrite; });
    var sync = el('ctSync'); if (sync) sync.disabled = !CT.canWrite;
    renderContacts();
    if (el('ctMsg')) setMsg(el('ctMsg'), '已载入 ' + CT.people.length + ' 人 · ' + CT.groups.length + ' 群', true);
    return d;
  }).catch(function (e) {
    if (el('ctPeople')) el('ctPeople').textContent = '读取失败：' + e.message;
    if (el('ctMsg')) setMsg(el('ctMsg'), e.message, false);
  });
}

if (el('ctSync')) el('ctSync').onclick = function () {
  if (!CT.canWrite) return;
  setMsg(el('ctMsg'), '正在从 OneBot 拉好友/群…');
  api('/api/contacts/sync', { method: 'POST', body: '{}', timeoutMs: 30000 }).then(function (d) {
    CT.people = d.people || [];
    CT.groups = d.groups || [];
    if (d.allowPrivate) CT.allowPrivate = d.allowPrivate.map(String);
    renderContacts();
    setMsg(el('ctMsg'), '同步好了：' + CT.people.length + ' 人 · ' + CT.groups.length + ' 群', true);
  }).catch(function (e) { setMsg(el('ctMsg'), e.message, false); });
};

if (el('ctSave')) el('ctSave').onclick = function () {
  if (!CT.canWrite) return setMsg(el('ctMsg'), '公网只能查看，改不了', false);
  var people = CT.people.map(function (p) {
    return { uin: p.uin, remark: p.remark, relation: p.relation, relationNote: p.relationNote, type: p.type };
  });
  var groups = CT.groups.map(function (g) {
    return { groupId: g.groupId, remark: g.remark, relation: g.relation, relationNote: g.relationNote };
  });
  if (!confirm('确定保存通讯录改动？保存后她下一句话就会按新备注认人。')) return;
  setMsg(el('ctMsg'), '保存中…');
  api('/api/contacts', { method: 'POST', body: JSON.stringify({ people: people, groups: groups }) }).then(function (d) {
    setMsg(el('ctMsg'), '已保存' + (d.count ? '（' + d.count + ' 项改动）' : '（没有变化）'), true);
    return loadContacts();
  }).catch(function (e) { setMsg(el('ctMsg'), e.message, false); });
};

(function () {
  document.querySelectorAll('#ctTabs [data-ct-tab]').forEach(function (b) {
    b.addEventListener('click', function () { ctSetTab(b.dataset.ctTab); });
  });
  var prev = el('ctPagePrev'), next = el('ctPageNext');
  if (prev) prev.onclick = function () {
    CT.page[CT.tab] = Math.max(0, (CT.page[CT.tab] || 0) - 1);
    ctApplyPage();
  };
  if (next) next.onclick = function () {
    CT.page[CT.tab] = (CT.page[CT.tab] || 0) + 1;
    ctApplyPage();
  };
  ctSetTab('friends');
})();
