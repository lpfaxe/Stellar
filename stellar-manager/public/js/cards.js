// 面板卡片清单（P2）。
// 内置卡可以标 data-card-module，由这里按需 import 并 mount；扩展卡由插件进程注册、
// 面板通过 /api/cards 拿到 HTML 后挂到 main 里。每 15 秒刷新一次：扩展停用后卡片自动消失。
const REFRESH_MS = 15000;
const mounted = new Set();
const extNodes = new Map();
let banner = null;
let loading = false;

function currentTab() {
  return (window.state && state.tab) || 'overview';
}

function applyTab() {
  if (typeof switchTab === 'function') switchTab(currentTab());
}

function ensureBanner() {
  if (banner && document.body.contains(banner)) return banner;
  const main = document.querySelector('main');
  if (!main) return null;
  banner = document.createElement('div');
  banner.id = 'cardsError';
  banner.className = 'msg bad cards-error';
  banner.hidden = true;
  const text = document.createElement('span');
  text.className = 'cards-error-text';
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = 'ghost';
  retry.textContent = '重试';
  retry.addEventListener('click', function () {
    hideBanner();
    refresh();
  });
  banner.appendChild(text);
  banner.appendChild(retry);
  main.insertBefore(banner, main.firstChild);
  return banner;
}

function showBanner(message) {
  const node = ensureBanner();
  if (!node) return;
  const text = node.querySelector('.cards-error-text');
  if (text) text.textContent = message;
  node.hidden = false;
}

function hideBanner() {
  if (banner) banner.hidden = true;
}

function mountBuiltin(card) {
  if (!card || card.source !== 'builtin' || !card.module || mounted.has(card.id)) return;
  if (!String(card.module).startsWith('/js/')) return;
  mounted.add(card.id);
  import(card.module).then(function (mod) {
    if (typeof mod.mount !== 'function') throw new Error('没有导出 mount()');
    mod.mount();
  }).catch(function (error) {
    mounted.delete(card.id);
    showBanner('卡片「' + card.title + '」加载失败：' + (error && error.message ? error.message : error));
  });
}

function renderExtensions(cards) {
  const main = document.querySelector('main');
  if (!main) return;
  const keep = new Set();
  const list = cards.filter(function (card) { return card && card.source === 'extension' && card.id; });
  for (const card of list) {
    keep.add(card.id);
    const signature = JSON.stringify([card.title, card.tab, card.extId, card.html]);
    let node = extNodes.get(card.id);
    if (!node) {
      node = document.createElement('section');
      node.className = 'card ext-card';
      node.id = card.id;
      node.dataset.tab = card.tab;
      node.dataset.extId = card.extId || '';
      const head = document.createElement('h2');
      head.textContent = card.title || card.id;
      const hint = document.createElement('span');
      hint.className = 'hint';
      hint.textContent = '扩展 · ' + (card.extId || '');
      head.appendChild(hint);
      const body = document.createElement('div');
      body.className = 'ext-card-body';
      node.appendChild(head);
      node.appendChild(body);
      main.appendChild(node);
      extNodes.set(card.id, node);
    }
    if (node.dataset.sig !== signature) {
      node.dataset.sig = signature;
      node.dataset.tab = card.tab;
      const head = node.querySelector('h2');
      if (head) {
        head.textContent = card.title || card.id;
        const hint = document.createElement('span');
        hint.className = 'hint';
        hint.textContent = '扩展 · ' + (card.extId || '');
        head.appendChild(hint);
      }
      const body = node.querySelector('.ext-card-body');
      if (body) body.innerHTML = card.html || '';
    }
  }
  for (const [id, node] of extNodes) {
    if (keep.has(id)) continue;
    node.remove();
    extNodes.delete(id);
  }
}

function refresh() {
  if (loading) return;
  loading = true;
  fetch('/api/cards', { credentials: 'same-origin' })
    .then(function (res) {
      return res.json().then(function (body) { return { res: res, body: body }; });
    })
    .then(function (result) {
      if (!result.res.ok || !result.body || result.body.ok === false) {
        const body = result.body || {};
        throw new Error(body.error || ('卡片清单 HTTP ' + result.res.status));
      }
      hideBanner();
      const cards = Array.isArray(result.body.cards) ? result.body.cards : [];
      cards.forEach(mountBuiltin);
      renderExtensions(cards);
      applyTab();
    })
    .catch(function (error) {
      showBanner('卡片清单读取失败：' + (error && error.message ? error.message : error) + '；改好配置后点「重试」');
    })
    .finally(function () {
      loading = false;
    });
}

function start() {
  ensureBanner();
  refresh();
  setInterval(refresh, REFRESH_MS);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) refresh();
  });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();
