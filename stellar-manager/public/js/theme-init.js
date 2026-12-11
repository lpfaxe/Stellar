(function () {
  try {
    var t = localStorage.getItem('stellar.theme');
    if (t !== 'light' && t !== 'dark') t = 'dark';
    document.documentElement.dataset.theme = t;
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.content = t === 'light' ? '#f4f6fa' : '#0a0c12';
  } catch (e) { /* 可忽略：原逻辑有意兜底 */ }
})();
