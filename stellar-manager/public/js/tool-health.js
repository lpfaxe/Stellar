/* // 工具健康：最近 7 天真实失败与工具守卫 */
function healthPct(n) { return (Math.round(Number(n) * 10) / 10).toFixed(1) + '%'; }

function healthStat(label, value, sub) {
  var d = document.createElement('div');
  d.className = 'health-stat';
  var l = document.createElement('span');
  l.className = 'health-label';
  l.textContent = label;
  d.appendChild(l);
  var b = document.createElement('b');
  b.textContent = value;
  d.appendChild(b);
  if (sub) {
    var s = document.createElement('span');
    s.className = 'health-sub';
    s.textContent = sub;
    d.appendChild(s);
  }
  return d;
}

function renderHealth(d) {
  var stats = document.getElementById('healthStats');
  var tools = document.getElementById('healthTools');
  var errs = document.getElementById('healthErrors');
  if (!stats || !tools || !errs) return;
  stats.innerHTML = '';
  if (!d || !d.total) {
    stats.innerHTML = '<span class="muted">最近 7 天还没有工具调用记录。</span>';
    tools.innerHTML = '';
    errs.innerHTML = '';
    return;
  }
  stats.appendChild(healthStat('调用', d.total.toLocaleString() + ' 次', '最近 ' + d.days + ' 天'));
  stats.appendChild(healthStat('真实失败', d.realFailed + ' 次', '不含工具守卫拒绝'));
  stats.appendChild(healthStat('成功率', healthPct(d.realOkRate), '把守卫单独算'));
  var head = document.createElement('div');
  head.className = 'health-row health-head';
  head.innerHTML = '<span>工具</span><span>调用</span><span>真实失败</span><span>守卫</span>';
  tools.innerHTML = '';
  tools.appendChild(head);
  (d.tools || []).slice(0, 12).forEach(function (t) {
    var row = document.createElement('div');
    row.className = 'health-row';
    var name = document.createElement('span');
    name.className = 'health-tool';
    name.textContent = t.tool;
    row.appendChild(name);
    var total = document.createElement('span');
    total.textContent = t.total;
    row.appendChild(total);
    var real = document.createElement('span');
    real.textContent = Math.max(0, t.failed - (t.expected || 0));
    real.className = (t.failed - (t.expected || 0)) ? 'bad' : '';
    row.appendChild(real);
    var exp = document.createElement('span');
    exp.textContent = t.expected || 0;
    exp.className = 'muted';
    row.appendChild(exp);
    if (t.lastError && (t.failed - (t.expected || 0)) > 0) {
      var err = document.createElement('div');
      err.className = 'health-error';
      err.textContent = t.lastError;
      row.appendChild(err);
    }
    tools.appendChild(row);
  });
  errs.innerHTML = '';
  (d.errors || []).slice(0, 10).forEach(function (e) {
    var row = document.createElement('div');
    row.className = 'health-err-row';
    var top = document.createElement('div');
    var tool = document.createElement('b');
    tool.textContent = e.tool;
    top.appendChild(tool);
    var count = document.createElement('span');
    count.className = 'muted';
    count.textContent = ' × ' + e.count + (e.expected ? '（守卫）' : '') + ' · ' + fmtAgo(e.lastAt);
    top.appendChild(count);
    row.appendChild(top);
    var text = document.createElement('p');
    text.textContent = e.error;
    row.appendChild(text);
    errs.appendChild(row);
  });
}

function loadToolHealth() {
  return api('/api/tool-health?days=7').then(function (d) {
    renderHealth(d);
    var msg = document.getElementById('healthMsg');
    if (msg) msg.textContent = '最近 ' + d.days + ' 天';
    return d;
  }).catch(function (e) {
    var stats = document.getElementById('healthStats');
    if (stats) {
      stats.textContent = '';
      var span = document.createElement('span');
      span.className = 'bad';
      span.textContent = '读取失败：' + (e && e.message ? e.message : e);
      stats.appendChild(span);
    }
  });
}

function bindToolHealth() {
  var b = document.getElementById('healthRefresh');
  if (b) b.addEventListener('click', function () { loadToolHealth(); });
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindToolHealth);
else bindToolHealth();
