/* // 启动：恢复标签、首轮加载、定时刷新（页面不可见时暂停轮询） */

switchTab(state.tab);
function bootSafe(fn) {
  if (typeof fn !== 'function') return Promise.resolve(null);
  try {
    return Promise.resolve(fn()).catch(function () { return null; });
  } catch (e) {
    return Promise.resolve(null);
  }
}

function bootWave(fns) {
  return Promise.all(fns.map(bootSafe));
}

bootSafe(loadStatus)
  .then(function () { return bootWave([loadCapabilities, loadCost, loadDailyTasks, loadLog]); })
  .then(function () { return bootWave([loadReports, loadTodos, loadDynamics, window.loadQzonePublic]); })
  .then(function () { return bootWave([window.loadBiliVideos, window.loadBiliLogin, window.loadWebImages, window.loadFiles]); })
  .then(function () { return bootWave([window.loadBackup, window.loadBudget, window.loadNotepad, window.loadToolHealth]); })
  .then(function () { return bootWave([window.loadUpdateCheck, window.loadMemoryDb, window.loadTown, window.loadProfiles]); })
  .then(function () { return bootWave([window.loadVoiceCard, function () { return window.loadTopics ? loadTopics(0) : null; }, window.loadFragments, loadContacts]); })
  .then(function () { return bootWave([loadOutbox, loadTask, window.loadPower, loadOps]); });

// 页面切到后台（锁屏、切 App、标签页藏起来）就别再打接口：手机省电、隧道省流量、
// 面板也不用反复跑 PowerShell。回到前台时，超过一个周期没刷的立刻补一次。
var pollers = [];
function every(ms, fn) {
  var p = { ms: ms, fn: fn, last: Date.now() };
  pollers.push(p);
  setInterval(function () {
    if (document.hidden) return;
    p.last = Date.now();
    fn();
  }, ms);
  return p;
}

every(60000, loadCost);
every(15000, function () { loadStatus(); });
every(60000, loadReports);
every(30000, loadTodos);
every(60000, loadDynamics);
every(60000, function () { if (window.loadQzonePublic) loadQzonePublic(); });
every(60000, function () { if (window.loadBiliVideos) loadBiliVideos(); });
every(60000, function () { if (window.loadBiliLogin && state.tab === 'her') loadBiliLogin(); });
every(60000, function () { if (window.loadWebImages) loadWebImages(); });
every(60000, function () { if (window.loadFiles) loadFiles(); })
every(120000, function () { if (window.loadBackup) loadBackup(); })
every(60000, function () { if (window.loadBudget) loadBudget(); })
every(120000, function () { if (window.loadNotepad) loadNotepad(); })
every(120000, function () { if (window.loadToolHealth) loadToolHealth(); });
every(6 * 60 * 60 * 1000, function () { if (window.loadUpdateCheck) loadUpdateCheck(); });
every(60000, function () { if (window.loadDailyTasks) loadDailyTasks(); });
every(20000, function () { if (window.loadMemoryDb) loadMemoryDb(); });
every(20000, loadLog);
every(30000, function () { if (state.ops.tab === 'agent') loadOps(); });
every(120000, loadContacts);
every(30000, loadOutbox);
every(20000, loadTask);
every(120000, function () { if (window.loadPower) loadPower(); });
every(60000, function () { if (window.loadProfiles) loadProfiles(); });
every(45000, function () { if (window.loadTown && state.tab === 'town') loadTown(); });

document.addEventListener('visibilitychange', function () {
  if (document.hidden) return;
  var now = Date.now();
  pollers.forEach(function (p) {
    if (now - p.last >= p.ms) { p.last = now; p.fn(); }
  });
});
