/* ══════════════════════════════════════════════════════════════════
   덕신교회 성도 관리 — 통합포털 로그인 연결 (gate)

   · 통합포털이 이 기기에 남긴 통합 로그인 표(dkp.sso.v1)와, 이 기기에만
     풀리는 '통합 비밀번호 봉인'(dkp.pass.v1)을 읽어 비밀번호 화면 없이 들어갑니다.
   · 봉인이 없거나 만료됐으면 통합 아이디·비밀번호를 한 번 받아 확인합니다
     (금전출납부 서버 계정 → 포털 계정 문서의 앱 권한 순서로 확인).
   · 'members' 권한이 없는 계정은 명부를 열 수 없습니다.
   · 로그인 화면에 어떤 초기 비밀번호도 적어 두지 않습니다.
   ══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var APP = 'members';
  var PORTAL = '../portal/';
  var LEDGER_URL = 'https://script.google.com/macros/s/AKfycbwyS5AWgCcTvLmvIHcpI_r_AoBE8Xx_mSvz_q_KJyg0nuyqHBP_xBJdhS1V1-F2kaHR/exec';
  var PRAYER_URL = 'https://script.google.com/macros/s/AKfycbzITQche-urPlVaPyJUGNg4gJlHmK8cUnSSgJS6GKQIkZpItw6UmY-NSELSV4bjRdwO/exec';

  var K_SSO = 'dkp.sso.v1';
  var K_PASS = 'dkp.pass.v1';
  var K_NAV = 'dkp.nav.m';

  var busy = false;

  function $(s) { return document.querySelector(s); }
  function jget(k, d) {
    try { var r = localStorage.getItem(k); return r === null ? d : JSON.parse(r); } catch (e) { return d; }
  }
  function normId(v) { return String(v == null ? '' : v).trim().toLowerCase(); }
  function enc(s) { return new TextEncoder().encode(String(s)); }
  function dec(b) { return new TextDecoder().decode(b); }
  function unb64(str) {
    var s = atob(String(str || '')), a = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
    return a;
  }
  async function sha256hex(s) {
    var d = await crypto.subtle.digest('SHA-256', enc(s));
    return Array.prototype.map.call(new Uint8Array(d), function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
  }
  async function postJSON(url, payload, ms) {
    var ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var t = setTimeout(function () { if (ctl) ctl.abort(); }, ms || 15000);
    try {
      var r = await fetch(url, {
        method: 'POST', cache: 'no-store', redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
        signal: ctl ? ctl.signal : undefined
      });
      var txt = await r.text();
      try { return JSON.parse(txt); } catch (e) { throw new Error('응답을 읽지 못했습니다'); }
    } finally { clearTimeout(t); }
  }

  /* ── 통합 로그인 표 ────────────────────────────────── */
  function readSSO() {
    var s = jget(K_SSO, null);
    if (!s || !s.userId) return null;
    if (s.exp && s.exp < Date.now()) return null;
    return s;
  }
  function allowed(s) {
    return !!(s && Array.isArray(s.apps) && s.apps.indexOf(APP) >= 0);
  }

  /* ── 이 기기 봉인 풀기(포털이 만든 AES-GCM 봉인) ───── */
  function dbOpen() {
    return new Promise(function (res, rej) {
      var rq = indexedDB.open('dkp-dev', 1);
      rq.onupgradeneeded = function () {
        if (!rq.result.objectStoreNames.contains('k')) rq.result.createObjectStore('k');
      };
      rq.onsuccess = function () { res(rq.result); };
      rq.onerror = function () { rej(rq.error); };
    });
  }
  function devKey(create) {
    return dbOpen().then(function (db) {
      return new Promise(function (res) {
        try {
          var rq = db.transaction('k', 'readonly').objectStore('k').get('dev');
          rq.onsuccess = function () { res((rq.result && rq.result.key) || null); };
          rq.onerror = function () { res(null); };
        } catch (e) { res(null); }
      }).then(async function (got) {
        if (got) return got;
        if (!create) return null;
        try {
          var key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
          await new Promise(function (res2) {
            var tx = db.transaction('k', 'readwrite');
            tx.objectStore('k').put({ key: key, at: Date.now() }, 'dev');
            tx.oncomplete = function () { res2(true); };
            tx.onerror = function () { res2(false); };
          });
          return key;
        } catch (e) { return null; }
      });
    }).catch(function () { return null; });
  }
  async function passPayload() {
    var s = jget(K_PASS, null);
    if (!s || !s.iv || !s.ct) return null;
    if (s.exp && s.exp < Date.now()) return null;
    try {
      var key = await devKey();
      if (!key) return null;
      var pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(s.iv) }, key, unb64(s.ct));
      var o = JSON.parse(dec(pt));
      return (o && o.pw) ? o : null;
    } catch (e) { return null; }
  }

  /* ── 화면 ─────────────────────────────────────────── */
  function setCard(html) {
    var b = $('#gateBody');
    if (b) b.innerHTML = html;
  }
  function showLoading(txt) {
    setCard('<div class="spinner"></div><h2 id="gateTitle">' + txt + '</h2>' +
      '<p class="lead">잠시만 기다려 주세요.</p>');
  }
  function showBlocked(s) {
    setCard('<h2 id="gateTitle">이 도구를 쓸 권한이 없습니다</h2>' +
      '<p class="lead">' + esc(s && s.name ? s.name + '님은' : '지금 로그인한 계정은') +
      ' <b>성도 관리</b>를 쓰도록 지정되어 있지 않습니다.<br>필요하면 교회 관리자에게 요청하세요.</p>' +
      '<a class="btn primary wide" href="' + PORTAL + '">⛪ 교회포털로 돌아가기</a>' +
      '<a class="linkbtn" href="' + PORTAL + '">포털에서 다른 계정으로 로그인</a>');
  }
  function esc(t) {
    return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function setMsg(txt, ok) {
    var m = $('#gtMsg');
    if (!m) return;
    m.className = 'msg' + (txt && ok ? ' ok' : '');
    m.textContent = txt || '';
  }

  /* ── 통합 계정 확인 ───────────────────────────────── */
  function findInDoc(doc, id) {
    if (!doc || !Array.isArray(doc.users)) return null;
    var n = normId(id);
    for (var i = 0; i < doc.users.length; i++) {
      if (normId(doc.users[i].id) === n) return doc.users[i];
    }
    return null;
  }
  async function portalDoc(token) {
    var j = await postJSON(LEDGER_URL, { action: 'portal_get', token: token }, 15000);
    if (!j || j.ok !== true) throw new Error((j && (j.message || j.error)) || '계정 문서를 읽지 못했습니다');
    var rows = j.rows || [];
    if (!rows.length) return null;
    try { return JSON.parse(rows[0].data); } catch (e) { return null; }
  }
  async function prayerCheck(id, pw) {
    try {
      var slot = 'acct-' + (await sha256hex('deoksin-prayer-acct:' + id)).slice(0, 32);
      var st = await postJSON(PRAYER_URL, { action: 'auth_state', uid: slot }, 12000);
      if (!st || st.ok !== true || !st.exists) return null;
      var h = await sha256hex('deoksin-prayer-login:' + slot + ':' + pw);
      var lg = await postJSON(PRAYER_URL, { action: 'auth_login', uid: slot, h: h, device: 'members' }, 15000);
      return !!(lg && lg.ok === true);
    } catch (e) { return null; }
  }

  /* 통합 아이디·비밀번호 확인 → 권한까지 확인한 사용자 */
  async function verify(id, pw) {
    id = normId(id);
    var sso = readSSO();
    var note = '';

    /* 1) 금전출납부 서버 계정 = 통합 계정의 본체 */
    var lg = null;
    try {
      lg = await postJSON(LEDGER_URL, { action: 'login', id: id, pw: pw }, 20000);
    } catch (e) { lg = null; }

    if (lg && lg.ok === true && lg.token) {
      /* 포털 계정 문서에서 이 사람이 '성도 관리'를 쓸 수 있는지 확인 */
      var doc = null;
      try { doc = await portalDoc(lg.token); } catch (e) { doc = null; }
      if (doc) {
        var u = findInDoc(doc, id);
        if (!u) return { ok: false, message: '포털에 등록되지 않은 계정입니다 · 관리자에게 요청하세요' };
        if (u.active === false) return { ok: false, message: '사용이 중지된 계정입니다 · 관리자에게 문의하세요' };
        if ((u.apps || []).indexOf(APP) < 0) {
          return { ok: false, message: '이 계정에는 성도 관리 권한이 없습니다 · 관리자에게 요청하세요' };
        }
        return {
          ok: true, token: lg.token,
          user: { id: u.id, name: u.name || u.id, role: u.role === 'admin' ? 'admin' : 'user', apps: (u.apps || []).slice() }
        };
      }
      /* 문서를 못 읽었을 때는 로그인 표(포털이 남긴 권한)로 판단 */
      if (sso && normId(sso.userId) === id) {
        if (!allowed(sso)) return { ok: false, message: '이 계정에는 성도 관리 권한이 없습니다 · 관리자에게 요청하세요' };
        return {
          ok: true, token: lg.token,
          user: { id: id, name: sso.name || id, role: sso.role === 'admin' ? 'admin' : 'user', apps: (sso.apps || []).slice() }
        };
      }
      return { ok: false, message: '포털 계정 정보를 확인하지 못했습니다 · 통합포털에서 열어 주세요' };
    }

    /* 2) 금전출납부 계정이 없을 때 — 중보기도 서버 계정으로 비밀번호 확인 */
    var pr = await prayerCheck(id, pw);
    if (pr === false) return { ok: false, message: '통합 비밀번호가 맞지 않습니다' };
    if (pr === true) {
      if (!sso || normId(sso.userId) !== id) {
        return { ok: false, message: '포털에서 한 번 로그인한 뒤 이용해 주세요' };
      }
      if (!allowed(sso)) return { ok: false, message: '이 계정에는 성도 관리 권한이 없습니다 · 관리자에게 요청하세요' };
      return {
        ok: true, token: '',
        user: { id: id, name: sso.name || id, role: sso.role === 'admin' ? 'admin' : 'user', apps: (sso.apps || []).slice() }
      };
    }

    /* 3) 둘 다 확인이 안 될 때 */
    note = (lg && (lg.message || lg.error)) ? String(lg.message || lg.error) : '';
    return { ok: false, message: note && /비밀번호|password/i.test(note) ? '통합 비밀번호가 맞지 않습니다' : '아이디 또는 비밀번호를 확인해 주세요' };
  }

  /* ── 들어가기 ─────────────────────────────────────── */
  async function enterWith(id, pw, pwPrev, user) {
    if (typeof window.__dkpEnter !== 'function') return false;
    try {
      return !!(await window.__dkpEnter({ id: id, pw: pw, pwPrev: pwPrev || '', user: user || null }));
    } catch (e) { return false; }
  }

  async function submitGate(ev) {
    if (ev) ev.preventDefault();
    if (busy) return;
    var id = normId($('#gtId') ? $('#gtId').value : '');
    var pw = $('#gtPw') ? $('#gtPw').value : '';
    var btn = $('#gtBtn');
    if (!id || !pw) { setMsg('아이디와 비밀번호를 넣어 주세요'); return; }
    busy = true;
    if (btn) btn.disabled = true;
    setMsg('확인 중…', true);
    try {
      var v = await verify(id, pw);
      if (!v.ok) {
        setMsg(v.message || '들어가지 못했습니다');
        if ($('#gtPw')) $('#gtPw').value = '';
        return;
      }
      /* 봉인도 함께 갱신(이 기기에서 다음부터 비밀번호 없이) */
      await reseal(id, v.user, pw);
      var ok = await enterWith(id, pw, '', v.user);
      if (!ok) setMsg('화면을 열지 못했습니다 · 다시 시도해 주세요');
    } catch (e) {
      setMsg((e && e.message) || '확인하지 못했습니다');
    } finally {
      busy = false;
      if (btn) btn.disabled = false;
    }
  }

  /* 통합 로그인 표·봉인 다시 쓰기 (포털과 같은 규칙) */
  async function reseal(id, user, pw) {
    try {
      var exp = Date.now() + 30 * 86400000;
      var sso = {
        v: 1, userId: id, name: user.name || id, role: user.role || 'user',
        apps: (user.apps || []).slice(), keep: true, at: Date.now(), exp: exp,
        portal: PORTAL
      };
      try { localStorage.setItem(K_SSO, JSON.stringify(sso)); } catch (e) { }
      var key = await devKey(true);
      if (!key) return;
      var payload = { v: 2, userId: id, name: user.name || id, role: user.role || 'user', apps: (user.apps || []).slice(), pw: pw, pwPrev: '', exp: exp };
      var iv = crypto.getRandomValues(new Uint8Array(12));
      var ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, enc(JSON.stringify(payload)));
      function b64(buf) {
        var u = new Uint8Array(buf), s = '';
        for (var i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
        return btoa(s);
      }
      try {
        localStorage.setItem(K_PASS, JSON.stringify({ v: 2, iv: b64(iv), ct: b64(ct), at: Date.now(), exp: exp }));
      } catch (e) { }
    } catch (e) { }
  }

  /* ── 시작 ─────────────────────────────────────────── */
  function showGate(sso, why) {
    var pre = sso && sso.userId ? sso.userId : '';
    setCard(
      '<h2 id="gateTitle">교회포털 계정으로 들어갑니다</h2>' +
      '<p class="lead">' + (why || '통합 아이디·비밀번호 하나로 교회 도구를 모두 엽니다.') + '</p>' +
      '<form id="gateForm" autocomplete="on">' +
        '<div class="field"><label class="lbl" for="gtId">아이디</label>' +
        '<input class="inp" id="gtId" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="통합 아이디" value="' + esc(pre) + '"></div>' +
        '<div class="field"><label class="lbl" for="gtPw">비밀번호</label>' +
        '<input class="inp" id="gtPw" type="password" autocomplete="current-password" placeholder="통합 비밀번호"></div>' +
        '<p class="msg" id="gtMsg"></p>' +
        '<button class="btn primary wide" id="gtBtn" type="submit">들어가기</button>' +
      '</form>' +
      '<a class="linkbtn" href="' + PORTAL + '?from=' + APP + '">⛪ 통합 포털에서 로그인</a>' +
      '<p class="fine">계정과 권한은 통합포털 관리자가 정합니다.<br>성도 명부는 이 기기에서 AES-GCM으로 잠근 뒤<br>교회 시트에는 암호문만 올라갑니다.</p>'
    );
    $('#gateForm').addEventListener('submit', submitGate);
    if (!pre && $('#gtId')) $('#gtId').focus();
    else if ($('#gtPw')) $('#gtPw').focus();
  }

  async function boot() {
    var sso = readSSO();

    if (sso && !allowed(sso)) { showBlocked(sso); return; }

    if (sso) {
      showLoading('교회포털에서 여는 중…');
      var p = await passPayload();
      if (p && normId(p.userId) === normId(sso.userId) && p.pw) {
        var ok = await enterWith(p.userId, p.pw, p.pwPrev, null);
        if (ok) return;
      }
      showGate(sso, sso.name ? esc(sso.name) + '님, 비밀번호를 한 번만 넣어 주세요.' : '');
      return;
    }

    /* 포털 로그인 표가 없는 기기 — 아이디·비밀번호로 바로 들어갈 수 있게 */
    showGate(null, '통합 아이디·비밀번호로 들어가거나, 통합포털에서 여세요.');
  }

  window.MembersGate = {
    boot: boot,
    verify: verify,
    showGate: showGate,
    showBlocked: showBlocked,
    readSSO: readSSO,
    reseal: reseal
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(boot, 40); });
  else setTimeout(boot, 40);
})();
