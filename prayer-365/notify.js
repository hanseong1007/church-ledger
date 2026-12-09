/* ══════════════════════════════════════════════════════════════════════
   3040챌린지 — 바탕화면 아이콘 숫자 배지 · 알림 · 매일 오늘의 기도 알림

   · 웹/브라우저: navigator.setAppBadge / clearAppBadge (앱으로 설치했을 때)
   · 안드로이드 앱(APK): 화면에 보이지 않는 다리(AndroidBridge)로
       - updateUnreadBadge(안 읽은 수, 안내 문구)  → 알림창 + 아이콘 숫자 배지
       - syncBridgeMeta(시트 주소, 암호, 판, 내 아이디, 내 이름)
         → 앱이 닫혀 있어도 15분마다 새 나눔을 확인할 수 있게 저장
       - setDailyReminder(켜기, 시, 분) → 매일 그 시각에 오늘의 기도 알림
   · 매일 알림은 **관리자 한 사람이 정합니다.**
       관리자가 정한 값은 앱 자료(state.reminder)에 담겨 구글 시트로 함께 올라가고,
       다른 기기는 동기화(또는 로그인) 때 받아 자기 휴대폰에 그대로 예약합니다.
       일반 사용자 화면에는 읽기 전용("매일 07:30 · 관리자 설정")으로만 보입니다.
   ══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var S = window.P365;
  if (!S) return;

  var LS_REM = 'prayer365.reminder';   /* 예전 버전이 쓰던 자리 — 지금은 앱에 알려 주는 사본 */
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

  /* ── 매일 오늘의 기도 알림 (관리자가 정함) ───────────────────── */
  function clampH(n) { n = Number(n); return (n >= 0 && n <= 23) ? Math.floor(n) : REM_DEFAULT.h; }
  function clampM(n) { n = Number(n); return (n >= 0 && n <= 59) ? Math.floor(n) : REM_DEFAULT.m; }

  /** 앱 자료에 담긴 관리자 알림 설정. updatedAt 이 0이면 아직 아무도 정하지 않음. */
  function getRem() {
    var st = S.state;
    var r = st && st.reminder;
    if (!r || typeof r !== 'object') return { on: false, h: REM_DEFAULT.h, m: REM_DEFAULT.m, updatedAt: 0, set: false, by: '' };
    var u = Number(r.updatedAt || 0);
    return { on: !!r.on, h: clampH(r.h), m: clampM(r.m), updatedAt: u, set: u > 0, by: String(r.by || '') };
  }
  function timeText(r) { r = r || getRem(); return pad2(r.h) + ':' + pad2(r.m); }

  function exaHint() {
    if (!isApp() || typeof window.AndroidBridge.exactAlarmAllowed !== 'function') return '';
    var ok = false;
    try { ok = !!window.AndroidBridge.exactAlarmAllowed(); } catch (e) { ok = false; }
    return ok ? '' : '이 휴대폰은 ‘알람 및 리마인더’를 허용해야 정한 시각에 정확히 울립니다.';
  }

  /** 이 기기에 지금 설정을 알립니다(앱이 없으면 저장만). */
  function applyToDevice(r) {
    r = r || getRem();
    try { localStorage.setItem(LS_REM, JSON.stringify({ on: !!r.on, h: r.h, m: r.m })); } catch (e) { }
    if (isApp()) call('setDailyReminder', !!r.on, r.h, r.m);
    window.P365Notify.__applied = { on: !!r.on, h: r.h, m: r.m, at: r.updatedAt || 0 };
  }

  /** 동기화로 새 설정을 받았거나 앱을 열었을 때 — 휴대폰 알람을 지금 값으로 맞춥니다. */
  function applyGlobal() {
    var r = getRem();
    applyToDevice(r);
    paintLogin();          /* 로그인 화면 안내도 바로 새 값으로 */
    return r;
  }

  /** 관리자만 — 알림 켜기/끄기·시각 저장 → 기기 저장 + 시트로 바로 올리기 + 이 기기 예약 */
  function saveRem(on, h, m) {
    if (!S.isAdmin()) {
      S.toast('알림 시간은 관리자만 정할 수 있어요.');
      return null;
    }
    var r = { on: !!on, h: clampH(h), m: clampM(m), updatedAt: Date.now(), by: (S.me() || {}).name || '' };
    S.state.reminder = r;
    S.save();                     /* localStorage + 곧 시트로 올리기 */
    applyToDevice(r);
    paintLogin();
    if (window.P365Sync && window.P365Sync.syncNow) window.P365Sync.syncNow({ loud: false });
    return r;
  }

  /* ── 문구 ───────────────────────────────────────────────────── */
  function stateText() {
    var r = getRem();
    if (!r.set) return '관리자가 설정한 알림이 아직 없어요';
    if (!r.on) return '관리자가 매일 알림을 꺼 두었어요';
    return '매일 ' + timeText(r) + ' 오늘의 기도 알림 (관리자 설정)';
  }
  function subText() {
    var r = getRem();
    if (!r.set) return '관리자가 아직 정하지 않았어요';
    if (!r.on) return '관리자가 꺼 두었어요';
    return '매일 ' + timeText(r) + ' · 관리자 설정';
  }

  /* ── 로그인(등록) 화면 — 읽기 전용 안내 + 알림 허용 ────────── */
  var boxState = document.getElementById('remLoginState');
  var boxHint = document.getElementById('remLoginHint');
  var boxAllow = document.getElementById('remLoginAllow');

  function notificationsAllowed() {
    if (!isApp()) return true;
    try {
      return typeof window.AndroidBridge.notificationsEnabled === 'function'
        ? !!window.AndroidBridge.notificationsEnabled() : true;
    } catch (e) { return true; }
  }

  function paintLogin() {
    if (boxState) {
      boxState.textContent = stateText();
      boxState.className = 'remStat' + (getRem().on ? '' : ' off');
    }
    if (boxHint) {
      var r = getRem();
      var w = r.on ? exaHint() : '';
      boxHint.className = 'remHint' + (w ? ' warn' : '');
      if (!isApp()) {
        boxHint.textContent = '알림은 3040챌린지 앱(APK)에서 울립니다. 알림 시간은 관리자가 정합니다.';
      } else if (w) {
        boxHint.textContent = w;
      } else if (!r.on) {
        boxHint.textContent = '알림 시간은 관리자가 정합니다. 관리자가 켜면 이 휴대폰에도 자동으로 등록됩니다.';
      } else {
        boxHint.textContent = '알림 시간은 관리자가 정합니다. ' + timeText(r) + '에 오늘의 기도 알림이 울립니다.';
      }
    }
    if (boxAllow) {
      /* hidden 속성은 .btn 의 display 규칙에 밀리거나 엉키므로 style 과 속성을 함께 다룹니다 */
      var showAllow = isApp() && !notificationsAllowed();
      if (showAllow) boxAllow.removeAttribute('hidden');
      boxAllow.style.display = showAllow ? '' : 'none';
    }
  }
  if (boxAllow) {
    boxAllow.addEventListener('click', function () {
      call('requestNotificationPermission');
      setTimeout(paintLogin, 700);
      setTimeout(paintLogin, 2200);
    });
  }

  /* ── [내 정보]·[🔔 알림]에서 여는 설정 시트 ─────────────────── */
  function allowButton(body) {
    if (!isApp() || notificationsAllowed()) return;
    var p = document.createElement('button');
    p.type = 'button';
    p.className = 'btn line';
    p.style.marginTop = '8px';
    p.textContent = '알림 허용';
    p.addEventListener('click', function () { call('requestNotificationPermission'); });
    body.appendChild(p);
  }

  function openSheet() {
    var r = getRem();
    var admin = S.isAdmin();
    var w = exaHint();
    var html;

    if (!admin) {
      /* 일반 사용자 — 관리자가 정한 알림을 읽기만 합니다 */
      html =
        '<p class="sIntro">매일 정한 시각에 <b>오늘의 기도문</b>이 왔다고 알려 드립니다.<br>' +
        (isApp() ? '알림은 휴대폰 알림창에 뜨고, 바탕화면 아이콘에도 표시됩니다.'
          : '<b>매일 알림은 3040챌린지 앱(APK)에서 울립니다.</b>') + '</p>' +
        '<div class="remStat' + (r.on ? '' : ' off') + '">' + esc(stateText()) + '</div>' +
        '<p class="remHint' + (w ? ' warn' : '') + '">' +
        esc(w ? w : '알림 시간은 관리자가 정합니다. 시간을 바꾸고 싶으면 관리자에게 말씀해 주세요.') + '</p>' +
        (isApp() ? '<p class="remHint">휴대폰 설정에서 알림을 차단하면 울리지 않습니다.</p>' : '') +
        '<div class="sActions"><button class="btn ghost" type="button" data-close="1">닫기</button></div>';
      S.openSheet('매일 오늘의 기도 알림', html, function (body) { allowButton(body); });
      return;
    }

    /* 관리자 — 여기서 정한 시간이 모든 기기에 그대로 등록됩니다 */
    html =
      '<p class="sIntro">매일 정한 시각에 <b>오늘의 기도문</b>이 왔다고 알려 드립니다.<br>' +
      '여기서 저장하면 <b>가족 모두의 휴대폰에 같은 알림이 자동으로 등록</b>됩니다.' +
      (isApp() ? '' : '<br><b>매일 알림은 3040챌린지 앱(APK)에서 울립니다.</b>') + '</p>' +
      '<label class="remSwitch" style="padding:2px 2px 10px">' +
      '<input type="checkbox" id="remOn"' + (r.on ? ' checked' : '') + '><span>매일 오늘의 기도 알림 받기 <small>가족 전체</small></span></label>' +
      '<div class="remTime"><label for="remTime">알림 시간</label>' +
      '<input type="time" id="remTime" step="60" value="' + timeText(r) + '"' + (r.on ? '' : ' disabled') + '></div>' +
      '<p class="remHint' + (w ? ' warn' : '') + '" id="remSheetHint">' +
      esc(w || (r.on ? '매일 ' + timeText(r) + '에 가족 모두의 휴대폰에 알림이 울립니다.'
        : '켜면 가족 모두의 휴대폰에 매일 알림이 울립니다.')) + '</p>' +
      (isApp() ? '<p class="remHint">휴대폰 설정에서 알림을 차단하면 울리지 않습니다.</p>' : '') +
      '<div class="sActions"><button class="btn ghost" type="button" data-close="1">닫기</button>' +
      '<button class="btn primary" type="button" id="remSave">저장하고 가족에게 알리기</button></div>';

    S.openSheet('매일 오늘의 기도 알림 (관리자)', html, function (body) {
      var on = body.querySelector('#remOn');
      var time = body.querySelector('#remTime');
      var hint = body.querySelector('#remSheetHint');
      allowButton(body);
      on.addEventListener('change', function () {
        time.disabled = !on.checked;
        hint.textContent = on.checked ? '켜면 가족 모두의 휴대폰에 매일 알림이 울립니다.' : '알림이 꺼집니다.';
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
        var t = readTimeInput(time, r);
        var saved = saveRem(!!on.checked, t.h, t.m);
        if (!saved) return;
        S.closeSheet();
        S.toast(saved.on
          ? ('매일 ' + timeText(saved) + ' · 가족 모두의 휴대폰에 오늘의 기도 알림을 등록했어요.')
          : '매일 기도 알림을 껐어요. 가족 기기에도 곧 반영됩니다.');
        if (saved.on && !isApp()) S.toast('알림은 3040챌린지 앱(APK)에서 울립니다.');
      });
    });
  }

  function readTimeInput(el, fallback) {
    var v = String((el && el.value) || '');
    var m = v.match(/^(\d{1,2}):(\d{1,2})$/);
    if (!m) return fallback;
    var h = +m[1], mi = +m[2];
    if (!(h >= 0 && h <= 23) || !(mi >= 0 && mi <= 59)) return fallback;
    return { h: h, m: mi };
  }

  window.P365Notify = {
    onUnread: onUnread,
    setRev: setRev,
    syncMeta: syncMeta,
    openSheet: openSheet,
    subText: subText,
    stateText: stateText,
    getReminder: getRem,
    saveReminder: saveRem,
    applyGlobal: applyGlobal,
    paintLogin: paintLogin,
    isApp: isApp,
    storageKey: LS_REM
  };

  /* 앱이면 처음부터 알림 권한을 확인하고, 관리자가 정해 둔 매일 알림을 다시 예약합니다 */
  function boot() {
    paintLogin();
    if (isApp()) {
      applyGlobal();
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
