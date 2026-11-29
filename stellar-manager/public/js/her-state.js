/* // 页头状态（renderHer）：左栏与手机顶部共用的一行状态。
   status.js 的 loadStatus() 会调用它。原来的「她的状态」卡已经下线（2026-11-29），
   这里只保留页头需要的状态灯、标签和最近会话，不再读情绪/目的/会话计数。 */

function renderHer(s) {
  var h = (s && s.her) || {};
  var cls = h.state || 'unknown';
  var d = el('herDot');
  if (d) d.className = 'her-dot ' + cls;
  var label = h.label || (h.ok ? '—' : '读不到状态');
  if (el('herLabel')) el('herLabel').textContent = label;
  if (el('herSub')) {
    el('herSub').textContent = h.key
      ? h.key.replace('private:', '私聊 ')
      : (h.lastActive ? '最近活跃 ' + fmtAgo(h.lastActive) : '还没有消息');
  }
}
