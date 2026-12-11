/* 待她执行的审批（2026-12-10 S2-9 / S2-14）
 * 以前审批接口没有任何界面，公网只读来源也能直接 POST 批准；现在：
 *   · 后端 /api/approvals/action 要 requireWrite；
 *   · 概览这张卡列出待批、能点通过/拒绝，并把审批队列的坏文件健康状态亮出来。
 */
(function () {
  var timer = null;
  var busy = false;

  function byId(id) { return document.getElementById(id); }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }

  function fmtLeft(sec) {
    var s = Math.max(0, Number(sec) || 0);
    if (s >= 60) return Math.ceil(s / 60) + ' 分钟后过期';
    return s + ' 秒后过期';
  }

  function showMsg(text, ok) {
    var box = byId('approvalsMsg');
    if (!box) return;
    box.textContent = text || '';
    box.className = 'msg' + (ok === true ? ' ok' : ok === false ? ' bad' : '');
  }

  function render(data) {
    var list = byId('approvalsList');
    var empty = byId('approvalsEmpty');
    var card = byId('approvalsCard');
    if (!list) return;
    list.textContent = '';
    var pending = Array.isArray(data && data.pending) ? data.pending : [];
    var health = data && data.health;

    if (health && health.ok === false) {
      showMsg('审批队列有问题：' + (health.error || '状态异常') + (health.hint ? ' ' + health.hint : ''), false);
    } else if (!data || data.ok === false) {
      showMsg('读不到审批队列：' + String((data && data.message) || '接口没有返回'), false);
    } else {
      showMsg('', null);
    }

    pending.forEach(function (a) {
      var row = el('div', 'appr-row');
      var head = el('div', 'appr-head');
      head.appendChild(el('b', '', a.actionLabel || a.action || '待批动作'));
      head.appendChild(el('code', '', String(a.requestId || a.key || '')));
      row.appendChild(head);

      var who = (a.requester && (a.requester.name || a.requester.nickname || a.requester.uin)) || '未知请求人';
      row.appendChild(el('div', 'appr-who', '请求人：' + who));
      if (a.summary) row.appendChild(el('div', 'appr-summary', a.summary));
      row.appendChild(el('div', 'appr-meta', fmtLeft(a.secondsLeft) + (a.estimatedCost ? ' · 约 ¥' + Number(a.estimatedCost).toFixed(3) : '')));

      if (a.args && typeof a.args === 'object' && Object.keys(a.args).length) {
        var det = el('details', 'appr-args');
        det.appendChild(el('summary', '', '看参数'));
        det.appendChild(el('pre', '', JSON.stringify(a.args, null, 2)));
        row.appendChild(det);
      }

      var actions = el('div', 'row');
      var yes = el('button', '', '通过');
      var no = el('button', 'ghost', '拒绝');
      yes.onclick = function () { act(a.requestId || a.key, 'approve', yes, no); };
      no.onclick = function () { act(a.requestId || a.key, 'reject', yes, no); };
      actions.appendChild(yes);
      actions.appendChild(no);
      row.appendChild(actions);
      list.appendChild(row);
    });

    if (empty) empty.hidden = pending.length > 0;
    if (card) {
      var small = false;
      try { small = window.matchMedia('(max-width:860px)').matches; } catch (e) { /* 可忽略：原逻辑有意兜底 */ }
      card.hidden = small && pending.length === 0 && !(health && health.ok === false);
    }
  }

  function load() {
    if (busy) return;
    busy = true;
    api('/api/approvals?limit=20')
      .then(render)
      .catch(function (e) { showMsg('读不到审批队列：' + String(e && e.message || e), false); })
      .finally(function () { busy = false; });
  }

  function act(id, action, yes, no) {
    if (!id) return;
    yes.disabled = true;
    no.disabled = true;
    api('/api/approvals/action', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: String(id), action: String(action) }),
    }).then(function (r) {
      showMsg((r && r.message) || '已处理', true);
      load();
    }).catch(function (e) {
      showMsg('没处理成：' + String(e && e.message || e) + '（刷新后看当前状态）', false);
      yes.disabled = false;
      no.disabled = false;
    });
  }

  function boot() {
    load();
    if (timer) clearInterval(timer);
    timer = setInterval(load, 60000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
