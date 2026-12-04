/* // 唤醒上下文：只读遥测，画最近几次和各段平均 */
var BUDGET = null;

function budgetPct(n, total) {
  var v = Number(n) || 0;
  var t = Number(total) || 0;
  return t > 0 ? Math.max(1, Math.round(v / t * 100)) : 0;
}

function budgetStat(label, value, sub) {
  var d = document.createElement('div');
  d.className = 'budget-stat';
  var l = document.createElement('span');
  l.className = 'budget-label';
  l.textContent = label;
  d.appendChild(l);
  var b = document.createElement('b');
  b.textContent = value;
  d.appendChild(b);
  if (sub) {
    var s = document.createElement('span');
    s.className = 'budget-sub';
    s.textContent = sub;
    d.appendChild(s);
  }
  return d;
}

function renderBudget(d) {
  var stats = document.getElementById('budgetStats');
  var layers = document.getElementById('budgetLayers');
  var recent = document.getElementById('budgetRecent');
  if (!stats || !layers || !recent) return;
  BUDGET = d;
  stats.innerHTML = '';
  if (!d || !d.latest) {
    stats.innerHTML = '<span class="muted">还没有唤醒记录。等她被叫醒一次（或重启后收到一条消息）再刷新。</span>';
    layers.innerHTML = '';
    recent.textContent = '';
    return;
  }
  var latest = d.latest;
  var delta = (d.last10Chars || 0) - (d.prev10Chars || 0);
  stats.appendChild(budgetStat('最近一次', latest.promptChars.toLocaleString() + ' 字', fmtAgo(latest.ts) + ' · ' + (latest.reason || '唤醒')));
  stats.appendChild(budgetStat('最近 10 次平均', (d.last10Chars || 0).toLocaleString() + ' 字', delta === 0 ? '和前 10 次一样' : (delta > 0 ? '比前 10 次多 ' : '比前 10 次少 ') + Math.abs(delta).toLocaleString() + ' 字'));
  stats.appendChild(budgetStat('样本', d.count + ' 次', '最近 120 次唤醒'));
  var top = (d.layers || []).slice(0, 9);
  var max = top.length ? top[0].chars : 1;
  layers.innerHTML = '';
  top.forEach(function (it) {
    var row = document.createElement('div');
    row.className = 'budget-layer';
    var name = document.createElement('span');
    name.className = 'budget-layer-name';
    name.textContent = it.label;
    row.appendChild(name);
    var bar = document.createElement('i');
    bar.className = 'budget-bar';
    bar.style.width = Math.max(2, Math.round(it.chars / max * 100)) + '%';
    row.appendChild(bar);
    var num = document.createElement('b');
    num.textContent = it.chars.toLocaleString();
    row.appendChild(num);
    layers.appendChild(row);
  });
  recent.textContent = '最近：' + (d.recent || []).slice(0, 6).map(function (r) {
    return fmtAgo(r.ts) + ' ' + r.promptChars + ' 字（' + (r.reason || '?') + '）';
  }).join(' · ');
}

function loadBudget() {
  return api('/api/context-budget?limit=120').then(function (d) {
    renderBudget(d);
    return d;
  }).catch(function (e) {
    var stats = document.getElementById('budgetStats');
    if (stats) {
      stats.textContent = '';
      var span = document.createElement('span');
      span.className = 'bad';
      span.textContent = '读取失败：' + (e && e.message ? e.message : e);
      stats.appendChild(span);
    }
  });
}

function bindBudget() {
  var b = document.getElementById('budgetRefresh');
  if (b) b.addEventListener('click', function () { loadBudget(); });
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindBudget);
else bindBudget();
