/* ══════════════════════════════════════════════════════════════════════
   3040챌린지 — 바탕화면 아이콘 숫자 배지 · 알림 · 매일 오늘의 기도 알림

   · 웹/브라우저: navigator.setAppBadge / clearAppBadge (앱으로 설치했을 때)
   · 안드로이드 앱(APK): 화면에 보이지 않는 다리(AndroidBridge)로
       - updateUnreadBadge(안 읽은 수, 안내 문구)  → 알림창 + 아이콘 숫자 배지
       - syncBridgeMeta(시트 주소, 암호, 판, 내 아이디, 내 이름)
         → 앱이 닫혀 있어도 15분마다 새 나눔을 확인할 수 있게 저장
       - setDailyReminder(켜기, 시, 분) → 매일 그 시각에 오늘의 기도 알림
   · 매일 알림 설정은 이 기기(localStorage)에 저장하고, 바꾸면 곧바로 앱에 알립니다.
   ══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var S = window.P365;
  if (!S) return;

  var LS_REM = 'prayer365.reminder';
  var REM_DEFAULT = { on: false, h: 7, m: 0 };

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ── 안드로이드 앱 다리 ───────────────────────────────────────── */
  function app() {
    var b = window.AndroidBridge;
    return (b && typeof b.updateUnreadBadge === 'function') ? b : null;
  }
  function isApp() { return !!app(); }
  function call(fn, a, b2, c, d, e) {
    var br = app();
    if (!br || typeof br[fn] !== 'function') return undefined;
    try { return e === undefined ? br[fn](a, b2, c, d) : br[fn](a, b2, c, d, e); } catch (err) { return undefined; }
  }

  /* ── 아이콘 숫자 배지 · 새 나눔 알림 ────────────────────────── */
  var lastBadge = -1;
  var metaTimer = null;

  function setWebBadge(n) {
    try {
      if (!n && navigator.clearAppBadge) navigator.clearAppBadge();
      else if (n && navigator.setAppBadge) navigator.setAppBadge(n);
    } catch (e) { }
  }

  function onUnread(total, u, summary) {
    total = Math.max(0, total | 0);
    setWebBadge(total);
    if (isApp()) {
      /* 같은 숫자를 다시 보내 알림을 깜빡이지 않게 — 처음·바뀔 때만 */
      if (total !== lastBadge) {
        call('updateUnreadBadge', total, String(summary || ''));
        lastBadge = total;
      }
      syncMeta();
    }
  }

  /* 앱이 닫혀 있어도 새 나눔을 확인하도록 시트 주소·암호·판·내 아이디를 넘깁니다 */
  function syncMeta() {
    if (!isApp()) return;
    clearTimeout(metaTimer);
    metaTimer = setTimeout(function () {
      var m = (window.P365Sync && window.P365Sync.meta) ? window.P365Sync.meta() : null;
      if (!m || !m.url || !m.key) return;
      var u = S.me();
      call('syncBridgeMeta', String(m.url), String(m.key), Number(m.rev || 0),
        u ? String(u.id) : '', u ? String(u.name) : '');
    }, 600);
  }
  function setRev(rev) {
    if (!isApp()) return;
    clearTimeout(metaTimer);
    metaTimer = setTimeout(function () {
      var m = (window.P365Sync && window.P365Sync.meta) ? window.P365Sync.meta() : null;
      if (!m || !m.url || !m.key) return;
      var u = S.me();
      call('syncBridgeMeta', String(m.url), String(m.key), Number(rev || m.rev || 0),
        u ? String(u.id) : '', u ? String(u.name) : '');
    }, 200);
  }

  /* ── 매일 오늘의 기도 알림 설정 ──────────────────────────────── */
  function getRem() {
    var o = null;
    try { o = JSON.parse(localStorage.getItem(LS_REM) || 'null'); } catch (e) { o = null; }
    if (!o || typeof o !== 'object') o = {};
    var h = Number(o.h), m = Number(o.m);
    return {
      on: !!o.on,
      h: (h >= 0 && h <= 23) ? Math.floor(h) : REM_DEFAULT.h,
      m: (m >= 0 && m <= 59) ? Math.floor(m) : REM_DEFAULT.m
    };
  }
  function timeText(r) { r = r || getRem(); return pad2(r.h) + ':' + pad2(r.m); }
  function subText() {
    var r = getRem();
    if (!r.on) return '꺼짐';
    return '매일 ' + timeText(r) + (isApp() ? '' : ' · 앱(APK)에서 울림');
  }

  function applyToApp(r) {
    if (!isApp()) return;
    var ok = call('setDailyReminder', !!r.on, r.h, r.m);
    return ok;
  }

  /* 시각 알림이 정확하지 않을 수 있는 기기(안드로이드 12+) 안내 */
  function exactHint() {
    if (!isApp() || typeof window.AndroidBridge.exactAlarmAllowed !== 'function') return '';
    var ok = false;
    try { ok = !!window.AndroidBridge.exactAlarmAllowed(); } catch (e) { ok = false; }
    return ok ? '' : '이 휴대폰은 ‘알람 및 리마인더’를 허용해야 정한 시각에 정확히 울립니다.';
  }

  function saveRem(on, h, m) {
    var r = { on: !!on, h: Math.max(0, Math.min(23, h | 0)), m: Math.max(0, Math.min(59, m | 0)) };
    try { localStorage.setItem(LS_REM, JSON.stringify(r)); } catch (e) { }
    applyToApp(r);
    paintLogin();
    return r;
  }

  /* ── 로그인(등록) 화면의 알림 설정 ──────────────────────────── */
  var boxOn = document.getElementById('remLoginOn');
  var boxTime = document.getElementById('remLoginTime');
  var boxHint = document.getElementById('remLoginHint');
  var boxSave = document.getElementById('remLoginSave');
  if (boxTime && !boxTime.value) boxTime.value = '07:00';

  function paintLogin() {
    if (!boxOn) return;
    var r = getRem();
    boxOn.checked = !!r.on;
    if (boxTime) boxTime.value = timeText(r);
    if (boxTime) boxTime.disabled = !r.on;
    if (boxHint) {
      var w = exactHint();
      if (!isApp()) {
        boxHint.className = 'remHint';
        boxHint.textContent = '매일 알림은 3040챌린지 앱(APK)에서 울립니다. 지금 시각은 이 기기에 저장해 둡니다.';
      } else if (r.on) {
        boxHint.className = 'remHint' + (w ? ' warn' : '');
        boxHint.textContent = (w ? w : '매일 ' + timeText(r) + '에 오늘의 기도 알림이 울립니다.');
      } else {
        boxHint.className = 'remHint';
        boxHint.textContent = '켜 두면 매일 정한 시각에 오늘의 기도 알림이 울립니다.';
      }
    }
    if (boxSave) boxSave.textContent = '알림 설정 저장';
  }

  function readTimeInput(el, fallback) {
    var v = String((el && el.value) || '');
    var m = v.match(/^(\d{1,2}):(\d{1,2})$/);
    if (!m) return fallback;
    var h = +m[1], mi = +m[2];
    if (!(h >= 0 && h <= 23) || !(mi >= 0 && mi <= 59)) return fallback;
    return { h: h, m: mi };
  }

  function updateLoginHint(saved) {
    if (!boxHint) return;
    var r = getRem();
    var on = boxOn ? boxOn.checked : r.on;
    var t = readTimeInput(boxTime, r);
    var w = on ? exactHint() : '';
    boxHint.className = 'remHint' + (w ? ' warn' : '');
    if (!isApp()) {
      boxHint.textContent = on
        ? ('매일 ' + pad2(t.h) + ':' + pad2(t.m) + ' · 앱(APK)에서 울립니다. 지금 시각은 이 기기에 저장합니다.')
        : '매일 알림은 3040챌린지 앱(APK)에서 울립니다. 지금 시각은 이 기기에 저장해 둡니다.';
      return;
    }
    if (!on) {
      boxHint.textContent = '켜 두면 매일 정한 시각에 오늘의 기도 알림이 울립니다.';
      return;
    }
    boxHint.textContent = saved
      ? ('저장했어요 · 매일 ' + pad2(t.h) + ':' + pad2(t.m) + '에 알림이 울립니다.' + (w ? ' ' + w : ''))
      : (w || ('매일 ' + pad2(t.h) + ':' + pad2(t.m) + '에 오늘의 기도 알림이 울립니다.'));
  }

  if (boxOn) {
    boxOn.addEventListener('change', function () {
      if (boxTime) boxTime.disabled = !boxOn.checked;
      updateLoginHint(false);
    });
  }
  if (boxTime) {
    boxTime.addEventListener('change', function () { updateLoginHint(false); });
  }
  if (boxSave) {
    boxSave.addEventListener('click', function () {
      var t = readTimeInput(boxTime, getRem());
      var r = saveRem(boxOn ? boxOn.checked : false, t.h, t.m);
      updateLoginHint(true);
      return r;
    });
  }

  /* ── [내 정보]·[🔔 알림]에서 여는 설정 시트 ─────────────────── */
  function openSheet() {
    var r = getRem();
    var opts = '';
    var w = exactHint();
    var html =
      '<p class="sIntro">매일 정한 시각에 <b>오늘의 기도문</b>이 왔다고 알려 드립니다.<br>' +
      (isApp()
        ? '알림은 휴대폰 알림창에 뜨고, 바탕화면 아이콘에도 표시됩니다.'
        : '<b>매일 알림은 3040챌린지 앱(APK)에서 울립니다.</b> 지금 설정은 이 기기에 저장됩니다.') + '</p>' +
      '<label class="remSwitch" style="padding:2px 2px 10px">' +
      '<input type="checkbox" id="remOn"' + (r.on ? ' checked' : '') + '><span>매일 오늘의 기도 알림 받기</span></label>' +
      '<div class="remTime"><label for="remTime">알림 시간</label>' +
      '<input type="time" id="remTime" step="60" value="' + timeText(r) + '"' + (r.on ? '' : ' disabled') + '></div>' +
      '<p class="remHint' + (w ? ' warn' : '') + '" id="remSheetHint">' +
      (w || (r.on ? '매일 ' + timeText(r) + '에 알림이 울립니다.' : '켜면 매일 정한 시각에 알려 드립니다.')) + '</p>' +
      (isApp() ? '<p class="remHint">휴대폰 설정에서 알림을 차단하면 울리지 않습니다.</p>' : '') +
      '<div class="sActions"><button class="btn ghost" type="button" data-close="1">닫기</button>' +
      '<button class="btn primary" type="button" id="remSave">저장</button></div>' +
      (isApp() ? '<p class="remHint" id="remPerm"></p>' : '');
    opts = html;
    S.openSheet('매일 오늘의 기도 알림', opts, function (body) {
      var on = body.querySelector('#remOn');
      var time = body.querySelector('#remTime');
      var hint = body.querySelector('#remSheetHint');
      var perm = body.querySelector('#remPerm');
      if (perm) {
        var granted = true;
        try { granted = typeof window.AndroidBridge.notificationsEnabled === 'function' ? !!window.AndroidBridge.notificationsEnabled() : true; } catch (e) { granted = true; }
        if (!granted) {
          perm.className = 'remHint warn';
          perm.textContent = '알림 권한이 꺼져 있어요. 아래 [알림 허용]을 눌러 주세요.';
          var pbtn = document.createElement('button');
          pbtn.type = 'button';
          pbtn.className = 'btn line';
          pbtn.style.marginTop = '8px';
          pbtn.textContent = '알림 허용';
          pbtn.addEventListener('click', function () { call('requestNotificationPermission'); });
          body.appendChild(pbtn);
        }
      }
      on.addEventListener('change', function () {
        time.disabled = !on.checked;
        hint.textContent = on.checked ? '켜 두면 매일 정한 시각에 알림이 울립니다.' : '알림이 꺼져 있습니다.';
        hint.className = 'remHint';
      });
      if (isApp() && w) {
        var ebtn = document.createElement('button');
        ebtn.type = 'button';
        ebtn.className = 'btn line';
        ebtn.style.marginTop = '8px';
        ebtn.textContent = '알람 및 리마인더 허용';
        ebtn.addEventListener('click', function () { call('openExactAlarmSettings'); });
        body.appendChild(ebtn);
      }
      body.querySelector('#remSave').addEventListener('click', function () {
        var t = readTimeInput(time, getRem());
        var saved = saveRem(!!on.checked, t.h, t.m);
        S.closeSheet();
        S.toast(saved.on ? ('매일 ' + timeText(saved) + '에 오늘의 기도 알림을 울리게 했어요.') : '매일 기도 알림을 껐어요.');
        if (saved.on && !isApp()) S.toast('알림은 3040챌린지 앱(APK)에서 울립니다.');
      });
    });
  }

  window.P365Notify = {
    onUnread: onUnread,
    setRev: setRev,
    syncMeta: syncMeta,
    openSheet: openSheet,
    subText: subText,
    getReminder: getRem,
    saveReminder: saveRem,
    paintLogin: paintLogin,
    isApp: isApp,
    storageKey: LS_REM
  };

  /* 앱이면 처음부터 알림 권한을 확인하고, 저장해 둔 매일 알림을 다시 예약합니다 */
  function boot() {
    paintLogin();
    var r = getRem();
    if (isApp()) {
      applyToApp(r);
      try {
        if (typeof window.AndroidBridge.notificationsEnabled === 'function' &&
          !window.AndroidBridge.notificationsEnabled() &&
          typeof window.AndroidBridge.requestNotificationPermission === 'function') {
          window.AndroidBridge.requestNotificationPermission();
        }
      } catch (e) { }
      syncMeta();
    }
  }
  document.addEventListener('DOMContentLoaded', boot);
  if (document.readyState !== 'loading') setTimeout(boot, 0);
})();
