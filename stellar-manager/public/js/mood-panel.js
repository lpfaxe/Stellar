/* 她的心情 · 概览卡（影子模式；GET /api/mood、POST /api/mood-save、/api/mood-reset）。
 * 只画数值和曲线，不改提示词：卡片上那句「将来会注入的那一行」现在是灰的，不生效。
 * 曲线用 history 打点：主线=心情(v)，细线=精力(e)，虚线=亲近(w)，横虚线=基线。 */
var MOODP = { data: null };

function moodEsc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function moodMsg(text, ok) {
  var m = el('moodMsg');
  if (m) { m.textContent = text || ''; m.className = 'msg' + (ok === false ? ' bad' : ''); }
}

function moodClock(t) {
  if (!t) return '';
  var d = new Date(t);
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

/** 迷你曲线：不引图表库，纯 SVG。点太少时给一条平线，别让卡片看起来坏了。 */
function moodSpark(history, baseline) {
  var box = el('moodSpark');
  if (!box) return;
  var pts = Array.isArray(history) ? history.filter(function (p) { return p && Number.isFinite(Number(p.t)); }) : [];
  var W = 640, H = 132, pad = 6;
  if (pts.length < 2) {
    box.innerHTML = '<span class="muted">' + (pts.length ? '刚记下第一个点，过几分钟就有曲线了' : '还没有数据：等下一条消息或下一次 5 分钟采样') + '</span>';
    return;
  }
  var t0 = Number(pts[0].t), t1 = Number(pts[pts.length - 1].t);
  var span = Math.max(1, t1 - t0);
  function x(t) { return pad + (Number(t) - t0) / span * (W - pad * 2); }
  function y(v) { return H - pad - Math.max(0, Math.min(1, Number(v) || 0)) * (H - pad * 2); }
  function line(key) {
    return pts.map(function (p) { return x(p.t).toFixed(1) + ',' + y(p[key]).toFixed(1); }).join(' ');
  }
  var base = Number(baseline || 0.55);
  box.innerHTML =
    '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="最近心情曲线">' +
    '<line x1="' + pad + '" y1="' + y(base).toFixed(1) + '" x2="' + (W - pad) + '" y2="' + y(base).toFixed(1) + '" class="mood-base-line"/>' +
    '<polyline points="' + line('w') + '" class="mood-line-w"/>' +
    '<polyline points="' + line('e') + '" class="mood-line-e"/>' +
    '<polyline points="' + line('v') + '" class="mood-line-v"/>' +
    '</svg>' +
    '<div class="mood-axis"><span>' + moodEsc(moodClock(t0)) + '</span><span>' + moodEsc(moodClock(t1)) + '</span></div>';
}

function renderMood(d) {
  MOODP.data = d;
  var cfg = (d && d.cfg) || {};
  var base = (cfg.baseline || {});
  if (el('moodLabel')) el('moodLabel').textContent = (d && d.label) || '—';
  if (el('moodSince')) {
    el('moodSince').textContent = d && d.since
      ? ('这个状态从 ' + moodClock(d.since) + ' 开始' + (d.stats ? ' · 今天记了 ' + (d.stats.inbound || 0) + ' 条消息' : ''))
      : '';
  }
  if (el('moodV')) el('moodV').textContent = d && d.v != null ? Number(d.v).toFixed(2) : '—';
  if (el('moodE')) el('moodE').textContent = d && d.e != null ? Number(d.e).toFixed(2) : '—';
  if (el('moodW')) el('moodW').textContent = d && d.w != null ? Number(d.w).toFixed(2) : '—';
  if (el('moodCap')) el('moodCap').textContent = d && d.negLeftToday != null ? (d.negLeftToday + ' / ' + (cfg.negCapPerDay != null ? cfg.negCapPerDay : '—')) : '—';
  if (el('moodPreview')) el('moodPreview').textContent = (d && d.preview) || '—';
  if (el('moodEnabled')) el('moodEnabled').checked = cfg.enabled !== false;
  if (el('moodBaseline')) el('moodBaseline').value = base.v != null ? base.v : 0.55;
  if (el('moodNegHalf')) el('moodNegHalf').value = cfg.negHalfLifeMin != null ? cfg.negHalfLifeMin : 38;
  if (el('moodNegCap')) el('moodNegCap').value = cfg.negCapPerDay != null ? cfg.negCapPerDay : 2;
  moodSpark(d && d.history, base.v);
  if (d && d.ok === false) moodMsg('读取失败：' + (d.message || '') + (d.hint ? ' → ' + d.hint : ''), false);
}

function loadMood() {
  return api('/api/mood').then(function (d) {
    renderMood(d);
    if (d && d.ok !== false) moodMsg('', true);
    return d;
  }).catch(function (e) {
    moodMsg('读取失败：' + (e && e.message || e), false);
    return null;
  });
}

function saveMood() {
  var btn = el('moodSave');
  if (btn) btn.disabled = true;
  moodMsg('保存中…', true);
  var body = {
    enabled: el('moodEnabled') ? el('moodEnabled').checked : true,
    baseline: { v: Number(el('moodBaseline') && el('moodBaseline').value || 0.55) },
    negHalfLifeMin: Number(el('moodNegHalf') && el('moodNegHalf').value || 38),
    negCapPerDay: Number(el('moodNegCap') && el('moodNegCap').value || 2)
  };
  return api('/api/mood-save', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    .then(function (d) {
      renderMood(d);
      var c = d && d.clamped;
      if (c && c.length) {
        moodMsg('已保存，但 ' + c.length + ' 个值超出范围被夹住：' + c.map(function (x) {
          return x.field + ' ' + x.from + ' → ' + x.to;
        }).join('；'), false);
      } else {
        moodMsg('已保存，下一次 5 分钟采样生效', true);
      }
      return d;
    }).catch(function (e) {
      moodMsg('保存失败：' + (e && e.message || e), false);
      return null;
    }).finally(function () {
      if (btn) btn.disabled = false;
    });
}

function resetMood() {
  if (!confirm('把她拉回基线？只清当前情绪值，历史曲线保留。')) return;
  moodMsg('正在拉回…', true);
  return api('/api/mood-reset', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    .then(function (d) { renderMood(d); moodMsg('已拉回基线', true); return d; })
    .catch(function (e) { moodMsg('拉回失败：' + (e && e.message || e), false); return null; });
}

document.addEventListener('DOMContentLoaded', function () {
  var s = el('moodSave');
  if (s) s.addEventListener('click', function () { saveMood(); });
  var r = el('moodReset');
  if (r) r.addEventListener('click', function () { resetMood(); });
  var f = el('moodRefresh');
  if (f) f.addEventListener('click', function () { moodMsg('重新读取…', true); loadMood(); });
  loadMood();
});
