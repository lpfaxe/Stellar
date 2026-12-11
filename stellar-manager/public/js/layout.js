/* 排版：紧凑模式 + 卡片折叠 + 小按钮卡片（2026-11-11）。
 * 主人原话：「功能太多太挤了，麻烦把部分ui做成mini的，滚动条类的不要一直长到底」，
 * 后来又补：「把一些功能默认成一个小按钮，点击才会进入界面查看」。
 * 这里只管不涉及数据的事：
 *   1) body.compact —— 卡片内边距/字号收小，一屏多放几行；
 *   2) section.is-collapsed —— 卡片只留标题，点标题切换；
 *   3) section.is-mini —— 低频查看型卡片默认收成一颗小按钮，点开浮成整屏（is-open），
 *      再点标题「✕ 收起」、点背景或按 ESC 关掉。
 *      节点原地留着不搬家 —— 各模块的 el() 才找得到它（挪进别的容器会丢事件/丢绑定）。
 * 长列表的限高内滚在 style.css 里（max-height + overflow:auto），不需要 JS。
 * 状态都记在 localStorage，刷新后保持你上次的样子。
 */
var LAYOUT_KEY = 'stellar.layout';
var LAYOUT = { compact: false, collapsed: {}, mini: {}, mobile: {} };
/* 默认收成小按钮的卡：都是「偶尔翻一眼」的查看型；天天要点的（设置、通讯录、计划、动态）保持常显。
 * 想改默认：把 id 加/减到这里；用户手动点过开关后，以 localStorage 里记的为准。 */
/* 2026-11-13：记忆页现在是「记忆库 + 话题目录 + 零碎」三张卡，都不能收成小条；
 * fragCard / styleCard 是「偶尔翻一眼」的，跟上面同一梯队但要保持展开（零碎的说明文字是给人看的）。 */
var MINI_DEFAULT = ['logCard', 'opsCard', 'bioCard', 'taskCard', 'outboxCard', 'accessCard'];
var layoutSheet = null;

function layoutLoad() {
  try {
    var raw = localStorage.getItem(LAYOUT_KEY);
    if (!raw) return;
    var saved = JSON.parse(raw);
    LAYOUT.compact = saved && saved.compact === true;
    LAYOUT.collapsed = (saved && saved.collapsed && typeof saved.collapsed === 'object') ? saved.collapsed : {};
    LAYOUT.mini = (saved && saved.mini && typeof saved.mini === 'object') ? saved.mini : {};
    LAYOUT.mobile = (saved && saved.mobile && typeof saved.mobile === 'object') ? saved.mobile : {};
  } catch (e) { /* 可忽略：原逻辑有意兜底 */ }
}

function layoutSave() {
  try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(LAYOUT)); } catch (e) { /* 可忽略：原逻辑有意兜底 */ }
}

function layoutIsMini(id) {
  if (!id) return false;
  if (Object.prototype.hasOwnProperty.call(LAYOUT.mini, id)) return LAYOUT.mini[id] === true;
  return MINI_DEFAULT.indexOf(id) >= 0;
}

/* 2026-12-08：手机默认把长卡收起来，只留标题；概览的「此刻/需要你处理」例外。
 * 单独的 mobile 映射，避免把桌面端的展开状态一起改掉。 */
function layoutIsMobile() {
  try { return window.matchMedia('(max-width:860px)').matches; } catch (e) { return false; }
}

function layoutIsCardCollapsed(card) {
  if (!card || !card.id) return false;
  if (layoutIsMobile()) {
    if (Object.prototype.hasOwnProperty.call(LAYOUT.mobile, card.id)) return LAYOUT.mobile[card.id] === true;
    return card.id !== 'attentionCard' && card.id !== 'widgetsCard' && card.id !== 'dailyCard';
  }
  return LAYOUT.collapsed[card.id] === true;
}

function layoutSetCardCollapsed(card, next) {
  if (!card || !card.id) return;
  var map = layoutIsMobile() ? LAYOUT.mobile : LAYOUT.collapsed;
  if (next) map[card.id] = true;
  else if (layoutIsMobile()) map[card.id] = false;
  else delete map[card.id];
}

function layoutSyncButtons() {
  var dense = document.getElementById('ltDense');
  if (dense) dense.classList.toggle('on', LAYOUT.compact === true);
  var cards = document.querySelectorAll('main > section.card.active:not(.dev-off)');
  var collapsedCount = 0;
  cards.forEach(function (card) { if (layoutIsCardCollapsed(card)) collapsedCount += 1; });
  var all = document.getElementById('ltCollapse');
  var allOff = cards.length > 0 && collapsedCount === cards.length;
  if (all) {
    all.classList.toggle('on', allOff);
    all.textContent = allOff ? '全展开' : '全收起';
  }
  var allM = document.getElementById('ltCollapseMobile');
  if (allM) {
    allM.classList.toggle('on', allOff);
    allM.textContent = allOff ? '全展开' : '全收起';
  }
  pageBarSyncCount();
}

/* 2026-11-12：桌面一次只看一页之后，像「运行日志」这种整页四张卡全在 MINI_DEFAULT 里的页，
 * 打开就只剩四条 44px 的按钮条 —— 那页等于空的。所以：**当当前页所有卡都会是小条时，这一页整体展开**。
 * 只影响渲染，不写进 localStorage：主人手动点过的小条状态不会因为切了一次页就被抹掉。 */
function layoutTabAllMini() {
  var active = Array.prototype.filter.call(
    document.querySelectorAll('main > section.card'),
    function (card) { return card.classList.contains('active') && card.id; }
  );
  if (!active.length) return false;
  return active.every(function (card) { return layoutIsMini(card.id); });
}

function layoutApply() {
  document.body.classList.toggle('compact', LAYOUT.compact === true);
  var wholeMini = layoutTabAllMini();
  document.querySelectorAll('main > section.card').forEach(function (card) {
    var id = card.id || '';
    if (!id) return;
    card.classList.toggle('is-collapsed', layoutIsCardCollapsed(card) && !card.classList.contains('is-open'));
    /* 浮层打开时不能再套 is-mini（那会把正文 display:none 掉） */
    card.classList.toggle('is-mini', !card.classList.contains('is-open') && layoutIsMini(id) && !wholeMini);
  });
  layoutSyncButtons();
}

function layoutToggleCard(card) {
  var id = card && card.id;
  if (!id) return;
  var next = !layoutIsCardCollapsed(card);
  layoutSetCardCollapsed(card, next);
  layoutApply();
  layoutSave();
}

/* ── 小按钮卡片：点开 = 整屏浮层 ─────────────────────────────────────────── */
function layoutOpenSheet(card) {
  if (!card || card.classList.contains('is-open')) return;
  if (!layoutSheet) {
    layoutSheet = document.createElement('div');
    layoutSheet.className = 'sheet-backdrop';
    layoutSheet.addEventListener('click', layoutCloseSheet);
    document.body.appendChild(layoutSheet);
  }
  layoutSheet.style.display = 'block';
  document.body.classList.add('has-sheet');
  /* 关键：把 is-mini / is-collapsed 摘掉再开 —— 靠 CSS 覆盖 display 会把 .row 的 flex 一起弄丢 */
  card.dataset.sheetWasMini = '1';
  card.classList.remove('is-mini');
  card.classList.remove('is-collapsed');
  card.classList.add('is-open');
  card.scrollTop = 0;
}

function layoutCloseSheet() {
  var open = document.querySelector('main > section.card.is-open');
  if (open) {
    open.classList.remove('is-open');
    delete open.dataset.sheetWasMini;
    open.classList.toggle('is-mini', layoutIsMini(open.id || ''));
    open.classList.toggle('is-collapsed', layoutIsCardCollapsed(open));
  }
  if (layoutSheet) layoutSheet.style.display = 'none';
  document.body.classList.remove('has-sheet');
}

/* 点标题：小按钮卡 → 打开浮层；其它卡 → 折叠/展开（标题里的按钮/链接不触发） */
function layoutBindCards() {
  document.querySelectorAll('main > section.card').forEach(function (card) {
    var h2 = card.querySelector(':scope > h2');
    if (!h2 || h2.dataset.layoutBound === '1') return;
    h2.dataset.layoutBound = '1';
    h2.addEventListener('click', function (ev) {
      if (ev.target && ev.target.closest && ev.target.closest('button, a, input, select, span.msg')) return;
      if (card.classList.contains('is-open')) { layoutCloseSheet(); return; }
      if (card.classList.contains('is-mini')) { layoutOpenSheet(card); return; }
      layoutToggleCard(card);
    });
  });
  /* 每张小按钮卡右上角加一颗「常显」开关 —— 谁不想收就让它一直展开 */
  document.querySelectorAll('main > section.card').forEach(function (card) {
    var id = card.id || '';
    if (!id || MINI_DEFAULT.indexOf(id) < 0) return;
    var h2 = card.querySelector(':scope > h2');
    if (!h2 || h2.querySelector('.card-dock')) return;
    var dock = document.createElement('button');
    dock.type = 'button';
    dock.className = 'card-dock';
    dock.title = '这颗按钮卡：点一下改成常显/收起';
    dock.textContent = '⇱';
    dock.addEventListener('click', function (ev) {
      ev.stopPropagation();
      var now = layoutIsMini(id);
      LAYOUT.mini[id] = !now;
      layoutSave();
      layoutApply();
    });
    h2.appendChild(dock);
  });
}

document.addEventListener('DOMContentLoaded', function () {
  layoutLoad();
  layoutApply();
  layoutBindCards();
  var dense = document.getElementById('ltDense');
  if (dense) dense.addEventListener('click', function () {
    LAYOUT.compact = !LAYOUT.compact;
    layoutSave();
    layoutApply();
  });
  var all = document.getElementById('ltCollapse');
  if (all) all.addEventListener('click', function () {
    var cards = document.querySelectorAll('main > section.card.active:not(.dev-off)');
    var collapsedCount = 0;
    cards.forEach(function (card) { if (layoutIsCardCollapsed(card)) collapsedCount += 1; });
    var collapseAll = collapsedCount !== cards.length;
    cards.forEach(function (card) {
      if (!card.id) return;
      if (card.classList.contains('is-open')) return;
      layoutSetCardCollapsed(card, collapseAll);
    });
    layoutApply();
    layoutSave();
  });
  /* ESC 关浮层/弹窗/筛选；1~7 切页；/ 聚焦筛选 */
  initThemeAndUiPolish();
  try { var mq = window.matchMedia('(max-width:860px)'); if (mq.addEventListener) mq.addEventListener('change', layoutApply); } catch (e) { /* 可忽略：原逻辑有意兜底 */ }
  document.addEventListener('keydown', function (ev) {
    var ae = document.activeElement;
    var typing = ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable);
    if (ev.key === 'Escape') {
      var topicModal = document.getElementById('topicModal');
      if (topicModal && !topicModal.hidden) {
        var tpClose = document.getElementById('tpClose');
        if (tpClose) tpClose.click();
        return;
      }
      if (document.querySelector('main > section.card.is-open')) {
        layoutCloseSheet();
        return;
      }
      var pf = document.getElementById('pageFilter');
      if (pf && (ae === pf || pf.value)) {
        pf.value = '';
        pageFilterApply();
        if (ae === pf) pf.blur();
      }
      return;
    }
    if (typing || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (ev.key === '/') {
      var filterEl = document.getElementById('pageFilter');
      var filterWrap = document.getElementById('pageFilterWrap');
      if (filterEl && filterWrap && !filterWrap.hidden) {
        ev.preventDefault();
        filterEl.focus();
        filterEl.select();
      }
      return;
    }
    if (ev.key >= '1' && ev.key <= '7') {
      var idx = Number(ev.key) - 1;
      var btns = document.querySelectorAll('#tabbar button');
      if (btns[idx]) btns[idx].click();
    }
  });
  document.querySelectorAll('#tabbar button').forEach(function (b) {
    b.addEventListener('click', function () {
      layoutCloseSheet();
      if (typeof pageBarSync === 'function') setTimeout(pageBarSync, 0);
    });
  });
});

/* ── 2026-12-07 UI 质感升级：双主题切换 + 上下文页头/筛选 + 快捷刷新 + Toast + 回顶 ── */
var THEME_KEY = 'stellar.theme';
var uiToastEl = null;
var uiToastTimer = null;

function themeGet() {
  try {
    var v = localStorage.getItem(THEME_KEY);
    if (v === 'light' || v === 'dark') return v;
  } catch (e) { /* 可忽略：原逻辑有意兜底 */ }
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

function themeApply(mode, silent) {
  var next = mode === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* 可忽略：原逻辑有意兜底 */ }
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = next === 'light' ? '#f4f6fa' : '#0a0c12';
  var label = next === 'light' ? '深色' : '浅色';
  ['ltTheme', 'ltThemeMobile'].forEach(function (id) {
    var b = document.getElementById(id);
    if (!b) return;
    b.textContent = label;
    b.classList.toggle('on', next === 'light');
  });
  if (!silent) showUiToast(next === 'light' ? '已切换至浅色主题' : '已切换至深色主题');
}

function showUiToast(msg) {
  if (!msg) return;
  if (!uiToastEl) {
    uiToastEl = document.createElement('div');
    uiToastEl.className = 'ui-toast';
    uiToastEl.setAttribute('role', 'status');
    uiToastEl.setAttribute('aria-live', 'polite');
    document.body.appendChild(uiToastEl);
  }
  uiToastEl.textContent = String(msg);
  uiToastEl.classList.add('show');
  clearTimeout(uiToastTimer);
  uiToastTimer = setTimeout(function () {
    if (uiToastEl) uiToastEl.classList.remove('show');
  }, 1900);
}

var PAGE_DESCS = {
  overview: '此刻状态、快捷控制与今日开销一眼总览（数字键 1–7 切页 · / 快速筛选）',
  her: '每日任务进度、空间动态与 B 站足迹',
  people: '联系人白名单、发件箱记录与往来管理',
  memory: '分层记忆工作区、人物侧写与对话检索',
  settings: '能力开关、每日计划、说话方式与版本',
  developer: '运行控制、访问与权限、备份与诊断：低频与有权限的操作都收在这里'
};

function pageBarEnsure() {
  var bar = document.getElementById('pageBar');
  if (bar) return bar;
  var main = document.querySelector('main');
  if (!main) return null;
  bar = document.createElement('div');
  bar.id = 'pageBar';
  bar.className = 'page-bar';
  bar.innerHTML =
    '<div class="page-bar-head">' +
      '<div class="page-bar-title-row">' +
        '<h2 id="pageTitle">概览</h2>' +
        '<span class="page-count" id="pageCount"></span>' +
      '</div>' +
      '<p class="page-sub" id="pageSub"></p>' +
    '</div>' +
    '<div class="page-bar-actions">' +
      '<div class="page-filter-wrap" id="pageFilterWrap" hidden>' +
        '<input id="pageFilter" type="search" placeholder="筛选当前页卡片… (/)" autocomplete="off" aria-label="筛选当前页卡片">' +
        '<button type="button" class="ghost small page-filter-clear" id="pageFilterClear" title="清空筛选" hidden>✕</button>' +
      '</div>' +
      '<button type="button" class="ghost small mobile-layout-btn" id="ltCollapseMobile" title="折叠全部卡片">全收起</button>' +
      '<button type="button" class="ghost small" id="pageRefresh" title="刷新当前页状态与卡片">刷新本页</button>' +
    '</div>';
  main.insertBefore(bar, main.firstChild);

  var pf = document.getElementById('pageFilter');
  var pfc = document.getElementById('pageFilterClear');
  if (pf) pf.addEventListener('input', pageFilterApply);
  if (pfc) pfc.addEventListener('click', function () {
    if (pf) { pf.value = ''; pf.focus(); }
    pageFilterApply();
  });
  var colM = document.getElementById('ltCollapseMobile');
  if (colM) colM.addEventListener('click', function () {
    var c = document.getElementById('ltCollapse');
    if (c) c.click();
  });
  var ref = document.getElementById('pageRefresh');
  if (ref) ref.addEventListener('click', function () {
    ref.disabled = true;
    var count = 0;
    if (typeof window.loadStatus === 'function') { try { window.loadStatus(); count += 1; } catch (e) { /* 可忽略：原逻辑有意兜底 */ } }
    document.querySelectorAll('main > section.card.active:not([hidden]):not(.is-filtered-out) button[id$="Refresh"]').forEach(function (btn) {
      if (!btn.disabled && btn.id !== 'pageRefresh') { try { btn.click(); count += 1; } catch (e) { /* 可忽略：原逻辑有意兜底 */ } }
    });
    showUiToast(count > 0 ? '已触发刷新当前页（' + count + ' 项）' : '已触发刷新');
    setTimeout(function () { ref.disabled = false; }, 900);
  });
  return bar;
}

function pageBarSyncCount() {
  var cntEl = document.getElementById('pageCount');
  if (!cntEl) return;
  var activeCards = document.querySelectorAll('main > section.card.active:not([hidden]):not(.dev-off)');
  var shown = document.querySelectorAll('main > section.card.active:not([hidden]):not(.dev-off):not(.is-filtered-out)').length;
  var total = activeCards.length;
  cntEl.textContent = shown === total ? (total + ' 项') : (shown + '/' + total + ' 项');
}

function pageFilterApply() {
  var pf = document.getElementById('pageFilter');
  var pfc = document.getElementById('pageFilterClear');
  var q = pf ? String(pf.value || '').trim().toLowerCase() : '';
  if (pfc) pfc.hidden = !q;
  document.querySelectorAll('main > section.card.active').forEach(function (card) {
    if (!q) {
      card.classList.remove('is-filtered-out');
      return;
    }
    var h2 = card.querySelector(':scope > h2');
    var head = (h2 ? h2.textContent : '') + ' ' + (card.textContent || '').slice(0, 260);
    var match = head.toLowerCase().indexOf(q) >= 0;
    card.classList.toggle('is-filtered-out', !match);
  });
  pageBarSyncCount();
}

function pageBarSync() {
  var bar = pageBarEnsure();
  if (!bar) return;
  var activeTabBtn = document.querySelector('#tabbar button.active');
  var tabKey = activeTabBtn ? String(activeTabBtn.dataset.tab || 'overview') : (window.state && window.state.tab ? String(window.state.tab) : 'overview');
  var wideEl = activeTabBtn ? activeTabBtn.querySelector('.tb-wide') : null;
  var label = wideEl ? wideEl.textContent.trim() : '概览';
  var titleEl = document.getElementById('pageTitle');
  var subEl = document.getElementById('pageSub');
  if (titleEl) titleEl.textContent = label;
  if (subEl) subEl.textContent = PAGE_DESCS[tabKey] || (label + '相关记录、状态与交互控制');
  var activeCards = document.querySelectorAll('main > section.card.active:not([hidden]):not(.dev-off)');
  var wrap = document.getElementById('pageFilterWrap');
  var pf = document.getElementById('pageFilter');
  if (pf && pf.value) pf.value = '';
  if (wrap) wrap.hidden = activeCards.length < 4;
  pageFilterApply();
  layoutSyncButtons();
}

function initThemeAndUiPolish() {
  themeApply(themeGet(), true);
  ['ltTheme', 'ltThemeMobile'].forEach(function (id) {
    var b = document.getElementById(id);
    if (b && !b.dataset.themeBound) {
      b.dataset.themeBound = '1';
      b.addEventListener('click', function () {
        themeApply(themeGet() === 'light' ? 'dark' : 'light', false);
      });
    }
  });
  if (typeof window.switchTab === 'function' && !window.switchTab.__uiWrapped) {
    var origSwitchTab = window.switchTab;
    window.switchTab = function (name) {
      origSwitchTab(name);
      pageBarSync();
    };
    window.switchTab.__uiWrapped = true;
  }
  pageBarSync();
  if (!document.querySelector('.fab-top')) {
    var fab = document.createElement('button');
    fab.type = 'button';
    fab.className = 'fab-top';
    fab.title = '回到顶部';
    fab.setAttribute('aria-label', '回到顶部');
    fab.textContent = '↑ 顶部';
    fab.addEventListener('click', function () {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    document.body.appendChild(fab);
    window.addEventListener('scroll', function () {
      fab.classList.toggle('show', window.scrollY > 360);
    }, { passive: true });
  }
}