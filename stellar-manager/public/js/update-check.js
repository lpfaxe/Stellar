/* 版本 / 更新检查（P2，2026-11-30）：后端只读 GitHub Release，这里只展示。
 * 不自动下载、不自动重启；按钮只在用户点击时 force=1（会再联网一次）。
 */
var UPDATE = { last: null, busy: false, loaded: false };

function updateClock(at) {
  if (!at) return '还没检查过';
  var d = new Date(Number(at));
  if (isNaN(d.getTime())) return '还没检查过';
  return d.toLocaleString('zh-CN', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function updateRender(d) {
  UPDATE.last = d || null;
  var latest = d && d.latest ? 'v' + String(d.latest) : '—';
  var current = d && d.current ? 'v' + String(d.current) : '—';
  if (el('updateCurrent')) el('updateCurrent').textContent = current;
  if (el('updateLatest')) el('updateLatest').textContent = latest;
  if (el('updateChecked')) el('updateChecked').textContent = d ? ('检查于 ' + updateClock(d.checkedAt)) : '';
  if (el('updateSource')) el('updateSource').textContent = d && d.source ? ('来源 ' + d.source) : '';
  var status = el('updateStatus');
  if (status) {
    if (!d || !d.ok) {
      status.className = 'update-status bad';
      status.textContent = d && d.error ? ('检查失败：' + d.error + (d.cached ? '（下面是上次的结果）' : '')) : '检查失败，稍后再试。';
    } else if (d.outdated) {
      status.className = 'update-status hot';
      status.textContent = '有新版本 v' + d.latest + '，当前 v' + d.current + '。不会自动更新；去 Release 页看更新说明和安装包。';
    } else if (d.ahead) {
      status.className = 'update-status';
      status.textContent = '当前 v' + d.current + ' 比 GitHub 上的 v' + d.latest + ' 还新（开发版或还没发布）。';
    } else {
      status.className = 'update-status ok';
      status.textContent = '已经是最新版本 v' + (d.current || d.latest) + '。';
    }
  }
  var wrap = el('updateNotesWrap');
  var notes = el('updateNotes');
  if (wrap && notes) {
    var text = d && d.release && d.release.notes ? String(d.release.notes) : '';
    wrap.hidden = !text;
    notes.textContent = text;
  }
  var open = el('updateOpen');
  if (open) {
    var rawUrl = (d && d.release && d.release.url) ? String(d.release.url).trim() : '';
    open.href = /^https?:\/\//i.test(rawUrl) ? rawUrl : 'https://github.com/lpfaxe/Stellar/releases';
  }
}

function loadUpdateCheck(force) {
  if (UPDATE.busy) return Promise.resolve(UPDATE.last);
  UPDATE.busy = true;
  var btn = el('updateCheck');
  if (btn) btn.disabled = true;
  var msg = el('updateMsg');
  if (msg) setMsg(msg, force ? '正在问 GitHub…' : '', true);
  return api('/api/update-check' + (force ? '?force=1' : ''))
    .then(function (d) {
      UPDATE.loaded = true;
      updateRender(d);
      if (msg && force) setMsg(msg, d && d.ok ? '已刷新' : '没查到，保留了上次结果', Boolean(d && d.ok));
      return d;
    })
    .catch(function (e) {
      updateRender({ ok: false, error: e.message, current: UPDATE.last ? UPDATE.last.current : '', latest: UPDATE.last ? UPDATE.last.latest : null, cached: Boolean(UPDATE.last) });
      if (msg) setMsg(msg, '检查失败：' + e.message, false);
    })
    .finally(function () {
      UPDATE.busy = false;
      if (btn) btn.disabled = false;
    });
}

window.loadUpdateCheck = loadUpdateCheck;
if (el('updateCheck')) el('updateCheck').onclick = function () { loadUpdateCheck(true); };
