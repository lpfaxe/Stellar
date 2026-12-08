/* 控制台 v2：开发者子导航 + 页签动效 + 概览「需要注意」状态。
 * 只做前端编排，不碰后端接口；所有 data-tab / 原有 id 仍由 core.js 和各模块驱动。
 */
(function () {
  var DEV_GROUP = 'control';

  function byId(id) { return document.getElementById(id); }

  function devGroup(group) {
    DEV_GROUP = group || DEV_GROUP;
    var cards = document.querySelectorAll('main > section.card[data-dev-group]');
    cards.forEach(function (card) {
      card.classList.toggle('dev-off', String(card.dataset.devGroup || '') !== DEV_GROUP);
    });
    var nav = byId('devSubnav');
    if (nav) {
      nav.querySelectorAll('button[data-dev]').forEach(function (b) {
        var on = String(b.dataset.dev || '') === DEV_GROUP;
        b.classList.toggle('active', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      });
    }
    if (typeof pageBarSync === 'function') pageBarSync();
  }

  function activeTab() {
    var btn = document.querySelector('#tabbar button.active');
    return btn ? String(btn.dataset.tab || 'overview') : 'overview';
  }

  function syncDev() {
    var nav = byId('devSubnav');
    var on = activeTab() === 'developer';
    if (nav) nav.hidden = !on;
    if (on) devGroup(DEV_GROUP);
  }

  function syncAttention() {
    var card = byId('attentionCard');
    if (!card) return;
    var stop = byId('stopBanner');
    var advice = byId('restartAdvice');
    var dsh = byId('dshMsg');
    var hasStop = !!(stop && !stop.hidden);
    var adviceLevel = advice ? String(advice.className || '').match(/\b(ok|busy|off|fail)\b/) : null;
    var hasAdvice = !!(advice && advice.style.display !== 'none' && adviceLevel && adviceLevel[1] !== 'ok' && String(advice.textContent || '').trim());
    var dshText = dsh ? String(dsh.textContent || '').trim() : '';
    var hasDsh = !!(dshText && /重启进行中|重启失败|没在运行|结果没记录/.test(dshText));
    var has = hasStop || hasAdvice || hasDsh;
    card.classList.toggle('has-alert', has);
    // 手机：没有真正要处理的事就不占一张卡，概览只剩此刻 + 花费，少滚一屏。
    try { card.hidden = window.matchMedia('(max-width:860px)').matches && !has; } catch (e) { card.hidden = false; }
    var empty = byId('attentionEmpty');
    if (empty) empty.hidden = has || card.hidden;
  }

  function reveal() {
    var cards = document.querySelectorAll('main > section.card.active');
    cards.forEach(function (card, i) {
      card.classList.remove('view-enter');
      // 下一帧再加，保证每次切页都重新播放
      void card.offsetWidth;
      card.style.animationDelay = (Math.min(i, 6) * 28) + 'ms';
      card.classList.add('view-enter');
    });
  }

  function boot() {
    var nav = byId('devSubnav');
    if (nav) {
      nav.addEventListener('click', function (ev) {
        var b = ev.target && ev.target.closest ? ev.target.closest('button[data-dev]') : null;
        if (!b) return;
        devGroup(String(b.dataset.dev || 'control'));
        syncAttention();
      });
    }

    // layout.js 在 DOMContentLoaded 里包了一层 switchTab；这里再包一层，保证动效排在最后。
    if (typeof window.switchTab === 'function' && !window.switchTab.__consoleV2) {
      var orig = window.switchTab;
      window.switchTab = function (name) {
        orig(name);
        syncDev();
        reveal();
      };
      window.switchTab.__consoleV2 = true;
    }

    syncDev();
    syncAttention();
    reveal();

    var targets = ['stopBanner', 'restartAdvice', 'dshMsg'];
    if (typeof MutationObserver === 'function') {
      var obs = new MutationObserver(syncAttention);
      targets.forEach(function (id) {
        var node = byId(id);
        if (node) obs.observe(node, { attributes: true, childList: true, subtree: true, characterData: true });
      });
    }
    setInterval(syncAttention, 2000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
