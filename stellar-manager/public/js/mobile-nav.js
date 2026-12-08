/* 手机导航：4 个日常页 + 更多抽屉；桌面 #tabbar 不动。只读/切换，不碰后端。 */
(function () {
  var PRIMARY = ['overview', 'her', 'people', 'memory'];

  function byId(id) { return document.getElementById(id); }

  function openDrawer() {
    var drawer = byId('mobileDrawer');
    var back = byId('mobileBackdrop');
    var more = byId('mobileMoreTab');
    if (!drawer || !back) return;
    drawer.hidden = false;
    back.hidden = false;
    requestAnimationFrame(function () { drawer.classList.add('is-open'); back.classList.add('is-open'); });
    document.body.classList.add('drawer-open');
    if (more) more.setAttribute('aria-expanded', 'true');
    var first = drawer.querySelector('button[data-tab]');
    if (first) first.focus();
  }

  function closeDrawer() {
    var drawer = byId('mobileDrawer');
    var back = byId('mobileBackdrop');
    var more = byId('mobileMoreTab');
    if (!drawer || !back) return;
    drawer.classList.remove('is-open');
    back.classList.remove('is-open');
    document.body.classList.remove('drawer-open');
    setTimeout(function () { if (!drawer.classList.contains('is-open')) { drawer.hidden = true; back.hidden = true; } }, 220);
    if (more) more.setAttribute('aria-expanded', 'false');
  }

  function currentTab() {
    var active = document.querySelector('#tabbar button.active');
    return active ? String(active.dataset.tab || 'overview') : 'overview';
  }

  function sync() {
    var tab = currentTab();
    document.querySelectorAll('#mobileDock button[data-tab]').forEach(function (b) {
      b.classList.toggle('is-active', b.dataset.tab === tab);
    });
    document.querySelectorAll('#mobileDrawer button[data-tab]').forEach(function (b) {
      b.classList.toggle('is-active', b.dataset.tab === tab);
    });
    var more = byId('mobileMoreTab');
    if (more) more.classList.toggle('is-active', PRIMARY.indexOf(tab) < 0);
  }

  function go(tab) {
    if (typeof window.switchTab === 'function') window.switchTab(tab);
    closeDrawer();
    setTimeout(sync, 0);
  }

  function bind() {
    document.querySelectorAll('#mobileDock button[data-tab]').forEach(function (b) {
      b.addEventListener('click', function () { go(b.dataset.tab); });
    });
    var more = byId('mobileMoreTab');
    if (more) more.addEventListener('click', function () {
      if (!byId('mobileDrawer').hidden) closeDrawer(); else openDrawer();
    });
    document.querySelectorAll('#mobileDrawer button[data-tab]').forEach(function (b) {
      b.addEventListener('click', function () { go(b.dataset.tab); });
    });
    var close = byId('mobileDrawerClose');
    if (close) close.addEventListener('click', closeDrawer);
    var back = byId('mobileBackdrop');
    if (back) back.addEventListener('click', closeDrawer);
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && byId('mobileDrawer') && !byId('mobileDrawer').hidden) closeDrawer();
    });
    if (typeof window.switchTab === 'function' && !window.switchTab.__mobileNav) {
      var orig = window.switchTab;
      window.switchTab = function (name) {
        orig(name);
        sync();
      };
      window.switchTab.__mobileNav = true;
    }
    sync();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();
