/* 概览小组件：在线 / 今日花费 / 每日任务 / 下次计划。
 * 只读 /api/status /api/cost /api/daily-tasks；点击打开带过渡的详情面板。
 */
var WIDGETS = { status: null, cost: null, daily: null };

function wEsc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function wEl(id) { return document.getElementById(id); }

function wOnlineState(s) {
  if (!s) return { ok: false, text: '检查中', sub: '还没有状态' };
  var parts = [
    ['SnowLuma', s.snowluma === true || (s.ports && s.ports['5099'])],
    ['OneBot', s.onebot === true || (s.ports && (s.ports['3000'] || s.ports['3001']))],
    ['桥接', s.bridge === true || (s.ports && s.ports['3100'])],
    ['DSH', s.dshRunning === true]
  ];
  var off = parts.filter(function (p) { return !p[1]; }).map(function (p) { return p[0]; });
  return {
    ok: off.length === 0,
    text: off.length === 0 ? '在线' : '有服务离线',
    sub: off.length === 0 ? 'SnowLuma · 桥接 · DSH' : off.join(' / ') + ' 离线'
  };
}

function wDailyState(d) {
  var c = (d && d.counts) || {};
  var done = Number(c.done) || 0;
  var partial = Number(c.partial) || 0;
  var pending = Number(c.pending) || 0;
  var total = done + partial + pending;
  if (!total && d && Array.isArray(d.items)) total = d.items.filter(function (x) { return x.state !== 'off'; }).length;
  return { done: done, total: total, pct: total ? Math.round(done / total * 100) : 0 };
}

function renderWidgets() {
  var s = WIDGETS.status, c = WIDGETS.cost, d = WIDGETS.daily;
  var on = wOnlineState(s);
  if (wEl('wOnline')) wEl('wOnline').textContent = on.text;
  if (wEl('wOnlineSub')) wEl('wOnlineSub').textContent = on.sub;
  if (wEl('wOnlineDot')) wEl('wOnlineDot').className = 'w-dot' + (on.ok ? ' on' : ' off');
  if (wEl('wCost')) {
    var total = c && c.totals ? Number(c.totals.cost) || 0 : null;
    wEl('wCost').textContent = total == null ? '¥—' : '¥' + total.toFixed(2);
  }
  if (wEl('wCostSub')) {
    var b = c && c.budget ? c.budget : null;
    wEl('wCostSub').textContent = b && b.limitCny ? '预算 ¥' + b.limitCny + ' · 剩 ¥' + Number(b.remaining || 0).toFixed(2) : '今天';
  }
  var ds = wDailyState(d);
  if (wEl('wDaily')) wEl('wDaily').textContent = ds.total ? ds.done + ' / ' + ds.total : '—';
  if (wEl('wDailySub')) wEl('wDailySub').textContent = ds.pct + '% 完成';
  if (wEl('wDailyBar')) wEl('wDailyBar').style.width = ds.pct + '%';
  var n = s && s.activity ? s.activity.next : null;
  if (wEl('wNext')) wEl('wNext').textContent = n ? (n.atText || n.label || '已安排') : '今天没有排计划';
  if (wEl('wNextSub')) wEl('wNextSub').textContent = n ? (Number(n.inMin) > 0 ? n.inMin + ' 分钟后' : '已过点') : '自由时间';
}

function loadWidgets() {
  return Promise.allSettled([api('/api/status'), api('/api/cost'), api('/api/daily-tasks')]).then(function (rs) {
    if (rs[0].status === 'fulfilled') WIDGETS.status = rs[0].value;
    if (rs[1].status === 'fulfilled') WIDGETS.cost = rs[1].value;
    if (rs[2].status === 'fulfilled') WIDGETS.daily = rs[2].value;
    renderWidgets();
  }).catch(function () {});
}

function wRows(rows) {
  return rows.map(function (r) {
    return '<div class="ws-row"><span>' + wEsc(r[0]) + '</span><b class="' + (r[2] ? 'is-ok' : '') + '">' + wEsc(r[1]) + '</b></div>';
  }).join('');
}

function wOpenSheet(title, body) {
  var sheet = wEl('widgetSheet');
  if (!sheet) return;
  wEl('wsTitle').textContent = title;
  wEl('wsBody').innerHTML = body;
  sheet.hidden = false;
  requestAnimationFrame(function () { sheet.classList.add('open'); });
  document.body.classList.add('ws-open');
  var close = wEl('wsClose'); if (close) close.focus();
}
function wCloseSheet() {
  var sheet = wEl('widgetSheet');
  if (!sheet) return;
  sheet.classList.remove('open');
  document.body.classList.remove('ws-open');
  setTimeout(function () { if (!sheet.classList.contains('open')) sheet.hidden = true; }, 240);
}

function wOpenWidget(name) {
  var s = WIDGETS.status, c = WIDGETS.cost, d = WIDGETS.daily;
  if (name === 'online') {
    var on = wOnlineState(s);
    var rows = [
      ['SnowLuma', s && (s.snowluma || (s.ports && s.ports['5099'])) ? '在线' : '离线', !!(s && (s.snowluma || (s.ports && s.ports['5099'])))],
      ['OneBot', s && (s.onebot || (s.ports && (s.ports['3000'] || s.ports['3001']))) ? '在线' : '离线', !!(s && (s.onebot || (s.ports && (s.ports['3000'] || s.ports['3001']))))],
      ['桥接', s && (s.bridge || (s.ports && s.ports['3100'])) ? '在线' : '离线', !!(s && (s.bridge || (s.ports && s.ports['3100'])))],
      ['DSH', s && s.dshRunning ? '运行中' : '未运行', !!(s && s.dshRunning)],
      ['守护', s && s.keepalive && s.keepalive.configured ? (s.keepalive.lastResult === '0' ? '正常' : '需检查') : '未配置', !!(s && s.keepalive && s.keepalive.configured && s.keepalive.lastResult === '0')]
    ];
    wOpenSheet('在线状态', '<p class="ws-kicker">' + wEsc(on.text) + ' · ' + wEsc(on.sub) + '</p>' + wRows(rows));
  } else if (name === 'cost') {
    var total = c && c.totals ? Number(c.totals.cost) || 0 : 0;
    var budget = c && c.budget ? c.budget : {};
    var cats = (c && c.categories) || [];
    var body = '<p class="ws-big">¥' + total.toFixed(2) + '</p><p class="ws-kicker">今天 · 预算 ¥' + (budget.limitCny || '—') + ' · 剩 ¥' + Number(budget.remaining || 0).toFixed(2) + '</p>';
    body += '<div class="ws-bars">' + cats.slice(0, 5).map(function (x) {
      var pct = Math.max(0, Math.min(100, Math.round((Number(x.share) || 0) * 100)));
      return '<div class="ws-bar-row"><span>' + wEsc(x.label) + '</span><i><b style="width:' + pct + '%"></b></i><em>¥' + Number(x.cost || 0).toFixed(2) + '</em></div>';
    }).join('') + '</div>';
    body += '<p class="ws-hint">更细的会话、缓存和 24 小时曲线在「今天的花费」卡里。</p>';
    wOpenSheet('今天的花费', body);
  } else if (name === 'daily') {
    var ds = wDailyState(d);
    var items = (d && d.items) || [];
    var body = '<p class="ws-big">' + ds.done + ' / ' + ds.total + '</p><p class="ws-kicker">今日任务 · ' + ds.pct + '% 完成</p>';
    body += '<div class="ws-list">' + items.map(function (it) {
      var p = it.progress && it.progress.need ? ' · ' + (it.progress.have || 0) + '/' + it.progress.need : '';
      var state = it.state === 'done' ? '完成' : it.state === 'partial' ? '进行中' : it.state === 'off' ? '今天不做' : '待办';
      return '<div class="ws-item"><b>' + wEsc(it.label) + '</b><span>' + state + p + '</span></div>';
    }).join('') + '</div>';
    wOpenSheet('每日任务', body);
  } else if (name === 'next') {
    var n = s && s.activity ? s.activity.next : null;
    var recent = (s && s.activity && s.activity.recent) || [];
    var body = '<p class="ws-big">' + wEsc(n ? (n.atText || n.label || '已安排') : '今天没有排计划') + '</p>';
    body += '<p class="ws-kicker">' + wEsc(n && Number(n.inMin) > 0 ? n.inMin + ' 分钟后' : '自由时间') + '</p>';
    if (recent.length) body += '<div class="ws-list">' + recent.slice(0, 6).map(function (x) {
      return '<div class="ws-item"><b>' + wEsc(x.label || '') + (x.targetName ? ' · ' + wEsc(x.targetName) : '') + '</b><span>' + wEsc(x.ago || '') + '</span></div>';
    }).join('') + '</div>';
    wOpenSheet('下次计划', body);
  }
}

function wBind() {
  document.querySelectorAll('[data-widget]').forEach(function (b) {
    if (b.dataset.widgetBound === '1') return;
    b.dataset.widgetBound = '1';
    b.addEventListener('click', function () { wOpenWidget(String(b.dataset.widget || '')); });
  });
  var close = wEl('wsClose');
  if (close && !close.dataset.bound) { close.dataset.bound = '1'; close.addEventListener('click', wCloseSheet); }
  var sheet = wEl('widgetSheet');
  if (sheet && !sheet.dataset.bound) {
    sheet.dataset.bound = '1';
    sheet.addEventListener('click', function (ev) { if (ev.target === sheet) wCloseSheet(); });
    document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && !sheet.hidden) wCloseSheet(); });
  }
  var refresh = wEl('nowRefresh');
  if (refresh && !refresh.dataset.widgetsBound) { refresh.dataset.widgetsBound = '1'; refresh.addEventListener('click', loadWidgets); }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { wBind(); loadWidgets(); });
else { wBind(); loadWidgets(); }
setInterval(function () { if (!document.hidden) loadWidgets(); }, 30000);
document.addEventListener('visibilitychange', function () { if (!document.hidden) loadWidgets(); });
