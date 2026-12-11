/* B站账号卡：控制台扫码登录 + 常显「她连没连上 B站」
 *
 * 数据来自面板 /api/bili-login（面板进程直接复用插件的 bili-qr-login.mjs）。
 * 二维码是 data:image/png;base64,...，不落盘、不写日志。
 */
var BILI_LOGIN = { loaded: false, loading: false, verifying: false, qrId: '', pollTimer: null, polling: false, checkOnce: false, last: null };

function blEl(id) { return document.getElementById(id); }
function blMsg(text, ok) { var n = blEl('biliLoginMsg'); if (n) setMsg(n, text, ok); }
function blTime(ms) {
  var d = new Date(Number(ms) || 0);
  if (!isFinite(d.getTime()) || d.getTime() <= 0) return '';
  var p = function (n) { return n < 10 ? '0' + n : '' + n; };
  return (d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}
function blStatus(kind, label, sub) {
  var dot = blEl('biliLoginDot');
  if (dot) dot.className = 'bili-login-dot ' + (kind || 'off');
  if (blEl('biliLoginLabel')) blEl('biliLoginLabel').textContent = label || '';
  if (blEl('biliLoginSub')) blEl('biliLoginSub').textContent = sub || '';
}
function blBusy(on) {
  ['biliLoginScan', 'biliLoginVerify'].forEach(function (id) {
    var b = blEl(id);
    if (b) b.disabled = !!on;
  });
}
function blRender(data) {
  if (!data) return;
  BILI_LOGIN.last = data;
  if (data.canWrite === false) {
    blBusy(true);
    blStatus('warn', '只能看，不能在这里登录', '公网隧道只读；回本机或局域网打开控制台再扫码');
    return;
  }
  var fish = data.fish || {};
  var v = data.verify || null;
  if (v && v.ok) {
    var acc = v.account || {};
    var name = acc.name || fish.name || '已登录';
    var mid = acc.mid || fish.mid || '';
    var when = v.at ? ' · 核查于 ' + blTime(v.at) : '';
    blStatus('on', '已连上 B站', name + (mid ? ' · mid ' + mid : '') + when);
    return;
  }
  if (v) {
    var code = v.code || '';
    var hint = v.hint || v.error || '';
    if (code === 'bili.no-credentials') {
      blStatus('off', '还没登录 B站', '点上面的「扫码登录」，用 B站 手机客户端扫一下');
    } else if (code === 'bili.cookie-expired') {
      blStatus('bad', 'B站 登录已过期', '她刷 B站 会被当成未登录；重新扫码就能接上' + (hint ? '（' + hint + '）' : ''));
    } else if (code === 'bili.bad-credentials') {
      blStatus('bad', 'B站 凭据不完整', '重新扫码一次' + (hint ? '（' + hint + '）' : ''));
    } else if (code === 'bili.network') {
      blStatus('warn', '网络不通，无法确认', '可能是 B站 或本机网络问题，不一定是掉登录；恢复后点「核查连接」');
    } else if (code === 'bili.mid-mismatch') {
      blStatus('bad', '登录的号不一致', hint || '扫到了别人的号，确认是她的号再扫一次');
    } else {
      blStatus('warn', '状态没查清', hint || '点「核查连接」再试一次');
    }
    return;
  }
  if (fish.configured) {
    blStatus('warn', '有登录凭据，待核查', '文件里有 cookie，点「核查连接」问一下 B站 认不认');
  } else {
    blStatus('off', '还没登录 B站', '点上面的「扫码登录」，用 B站 手机客户端扫一下');
  }
}
function blStopPoll() {
  if (BILI_LOGIN.pollTimer) { clearInterval(BILI_LOGIN.pollTimer); BILI_LOGIN.pollTimer = null; }
  BILI_LOGIN.qrId = '';
}
function blHideQr() {
  var box = blEl('biliQrBox');
  var img = blEl('biliQrImg');
  if (box) box.classList.add('hide');
  if (img) { img.removeAttribute('src'); img.alt = 'B站登录二维码'; }
}
function blQrStatus(text) { if (blEl('biliQrStatus')) blEl('biliQrStatus').textContent = text || ''; }

function loadBiliLogin() {
  if (BILI_LOGIN.loading) return Promise.resolve();
  BILI_LOGIN.loading = true;
  return api('/api/bili-login').then(function (d) {
    blRender(d);
    BILI_LOGIN.loaded = true;
    // 页面刚开：有 cookie 但面板还没核查过，自动问一次 B站，避免把「有文件」当成「已连上」。
    if (!BILI_LOGIN.checkOnce && d.canWrite !== false && d.fish && d.fish.configured && !d.verify) {
      BILI_LOGIN.checkOnce = true;
      return blVerify(false, true);
    }
    if (d.fish && d.fish.configured && d.verify) BILI_LOGIN.checkOnce = true;
  }).catch(function (e) {
    blStatus('warn', 'B站 状态读取失败', String(e && e.message || e));
  }).finally(function () {
    BILI_LOGIN.loading = false;
  });
}

function blVerify(showMsg, silent) {
  if (BILI_LOGIN.verifying) return Promise.resolve();
  BILI_LOGIN.verifying = true;
  blBusy(true);
  if (!silent) blMsg('正在问 B站…（最多 20 秒）');
  return api('/api/bili-login/verify', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
    timeoutMs: 30000,
  }).then(function (d) {
    blRender(d);
    var v = d.verify || {};
    if (showMsg !== false) {
      if (v.ok) blMsg('B站 认这份登录，已连上', true);
      else blMsg('核查完成：' + (v.error || v.hint || v.code || '没连上'), false);
    }
  }).catch(function (e) {
    if (showMsg !== false) blMsg('核查失败：' + String(e && e.message || e), false);
    blStatus('warn', '核查失败', String(e && e.message || e));
  }).finally(function () {
    BILI_LOGIN.verifying = false;
    blBusy(false);
    if (BILI_LOGIN.last && BILI_LOGIN.last.canWrite === false) blBusy(true);
  });
}

function blScan() {
  if (BILI_LOGIN.qrId) return;
  blBusy(true);
  blMsg('正在打开 B站 登录页生成二维码…（要几秒）');
  api('/api/bili-login/start', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
    timeoutMs: 60000,
  }).then(function (d) {
    if (!d || !d.id || !d.image) throw new Error('二维码没生成出来');
    BILI_LOGIN.qrId = d.id;
    var img = blEl('biliQrImg');
    if (img) img.src = d.image;
    var box = blEl('biliQrBox');
    if (box) box.classList.remove('hide');
    blQrStatus('用 B站 手机客户端扫；约 3 分钟内有效');
    blMsg('二维码已生成，扫码后在手机上确认', true);
    blPollStart();
  }).catch(function (e) {
    blMsg('扫码登录没开起来：' + String(e && e.message || e), false);
  }).finally(function () {
    blBusy(false);
  });
}

function blPollStart() {
  if (BILI_LOGIN.pollTimer) clearInterval(BILI_LOGIN.pollTimer);
  BILI_LOGIN.pollTimer = setInterval(blPollOnce, 2000);
}
function blPollOnce() {
  if (!BILI_LOGIN.qrId || BILI_LOGIN.polling) return;
  BILI_LOGIN.polling = true;
  var id = BILI_LOGIN.qrId;
  api('/api/bili-login/poll?id=' + encodeURIComponent(id), { timeoutMs: 15000 }).then(function (d) {
    if (id !== BILI_LOGIN.qrId) return;
    var status = String(d && d.status || '');
    if (status === 'waiting') { blQrStatus('等扫码中…'); return; }
    if (status === 'scanned') { blQrStatus('扫到了，在等她手机上点确认…'); return; }
    if (status === 'confirmed') {
      blStopPoll();
      blQrStatus('登录成功，已经写进她的 B站 凭据');
      blHideQr();
      blMsg('扫码成功，B站 已连上', true);
      BILI_LOGIN.checkOnce = true;
      return blVerify(false, true);
    }
    if (status === 'expired') {
      blStopPoll();
      blQrStatus('二维码过期了，重新点「扫码登录」');
      blMsg('二维码过期了，重新点一次扫码', false);
      return;
    }
    if (status === 'wrong-account') {
      blStopPoll();
      blQrStatus('扫到的不是她的号，已拒绝写入');
      blMsg(d.error || '扫到的号不对，已拒绝写入；确认是她的号再扫', false);
      return;
    }
    if (status === 'failed') {
      blStopPoll();
      blQrStatus('扫码失败');
      blMsg(d.error || '扫码失败，重试一次', false);
    }
  }).catch(function () {
    // 网络抖动不立刻放弃：下一次轮询还会继续；二维码过期由服务端返回。
  
  /* 可忽略但留证：网络失败保持原行为 */ console.error('[swallow] 网络失败，已按原行为继续:', '')
}).finally(function () {
    BILI_LOGIN.polling = false;
  });
}

function blCancel() {
  var id = BILI_LOGIN.qrId;
  blStopPoll();
  blHideQr();
  blQrStatus('');
  blMsg('已取消扫码');
  if (!id) return;
  api('/api/bili-login/cancel', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: id }),
    timeoutMs: 10000,
  }).catch(function () { /* 可忽略：原逻辑有意兜底 */ });
}

(function blBind() {
  var scan = blEl('biliLoginScan');
  var verify = blEl('biliLoginVerify');
  var cancel = blEl('biliQrCancel');
  if (scan) scan.onclick = blScan;
  if (verify) verify.onclick = function () { blVerify(true, false); };
  if (cancel) cancel.onclick = blCancel;
})();
