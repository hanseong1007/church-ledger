/* ============================================================================
   shell.js — 덕신 성경통독노트 껍데기
   · 한 번 로그인하면 성경통독(bible)과 성경노트(bible-app) 두 서버에 함께 들어간다.
   · 아래 탭 하나로 통독 · 성경 · 설교노트 · 찬송가 · 내 기록 · 설정을 오간다.
   · 각 화면은 bible-plus/read/ · bible-plus/note/ 안에서 그대로 돈다(기존 앱 손대지 않음).
   ========================================================================== */
(function () {
  'use strict';

  var BIBLE_API = 'https://script.google.com/macros/s/AKfycbyncu1KBKKKvK2yLJUELEBT6ffxs_-_3w_54JBG7a0nrbyAZFZNQVJJqX7ebHypco4t/exec';
  var NOTE_API = 'https://script.google.com/macros/s/AKfycbyBm3PWDXhzyo7c1GVCmSWyFgwBP7-l7R-rc3ZNQosnAPrlMXaeRYWAW0PAa2F9zmSl/exec';

  var K = {
    bibleToken: 'bible.token.v1', bibleMe: 'bible.me.v1',
    noteToken: 'ba.token', noteUser: 'ba.user',
    tab: 'bp.tab'
  };

  var TABS = {
    today: { app: 'read', view: 'today' },
    read: { app: 'note', tab: 'read' },
    note: { app: 'note', tab: 'note' },
    talk: { app: 'read', view: 'talk' },
    study: { app: 'note', tab: 'study' },
    hymn: { app: 'note', tab: 'hymn' },
    marks: { app: 'note', tab: 'marks' },
    set: { app: 'note', tab: 'set' }
  };
  var NOTE_HASH = { '#/read': 'read', '#/note': 'note', '#/study': 'study', '#/hymn': 'hymn', '#/marks': 'marks', '#/set': 'set' };

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var gate = $('#gate'), shell = $('#shell'), gateBody = $('#gateBody');
  var frRead = $('#frRead'), frNote = $('#frNote');
  var loading = $('#loading'), loadingText = $('#loadingText'), offlineBox = $('#offline');

  var activeKey = 'today';
  var started = { read: false, note: false };
  var pending = { read: null, note: null };
  var readyState = { read: false, note: false };
  var sessionTimer = null;
  var bootParams = null;

  /* ── 작은 도구 ─────────────────────────────────────────────────────── */
  var toastTimer = null;
  function toast(msg, ms) {
    var t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, ms || 2600);
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function api(url, body) {
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body || {})
    }).then(function (r) { return r.text(); }).then(function (txt) {
      try { return JSON.parse(txt); } catch (e) { return { ok: false, error: 'bad_response' }; }
    });
  }
  function token(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function hasBible() { return !!token(K.bibleToken); }
  function hasNote() { return !!token(K.noteToken); }

  function saveBible(j) {
    try {
      localStorage.setItem(K.bibleToken, j.token || '');
      var u = j.user || {};
      if (j.audioVoice) u.audioVoice = true;
      localStorage.setItem(K.bibleMe, JSON.stringify(u));
    } catch (e) {}
  }
  function saveNote(j) {
    try {
      localStorage.setItem(K.noteToken, j.token || '');
      localStorage.setItem(K.noteUser, JSON.stringify(j.user || {}));
    } catch (e) {}
  }
  function clearTokens() {
    [K.bibleToken, K.bibleMe, K.noteToken, K.noteUser].forEach(function (k) {
      try { localStorage.removeItem(k); } catch (e) {}
    });
  }

  /* ── 로그인 화면 ───────────────────────────────────────────────────── */
  function showLogin(msg) {
    stopSessionWatch();
    shell.hidden = true;
    gate.hidden = false;
    gateBody.innerHTML =
      '<div class="field"><label for="gId">아이디</label>' +
      '<input class="input" id="gId" autocomplete="username" autocapitalize="none" placeholder="아이디"></div>' +
      '<div class="field"><label for="gPw">비밀번호</label>' +
      '<input class="input" id="gPw" type="password" autocomplete="current-password" placeholder="비밀번호"></div>' +
      '<div class="err" id="gErr">' + esc(msg || '') + '</div>' +
      '<button class="btn block" id="gGo">들어가기</button>' +
      '<div class="row" style="margin-top:10px">' +
      '<button class="linkbtn" id="gJoin">처음 오셨나요? 가입 신청</button>' +
      '<button class="linkbtn" id="gFind">비밀번호 분실</button>' +
      '</div>' +
      '<p class="tiny" style="margin:14px 0 0">성경통독과 설교노트를 <b>한 번에</b> 엽니다. 가입 신청은 관리자(교회) 승인 뒤에 쓸 수 있습니다.</p>';

    var idEl = $('#gId'), pwEl = $('#gPw'), btn = $('#gGo'), err = $('#gErr');
    try {
      var lastId = localStorage.getItem('bp.lastId');
      if (lastId) { idEl.value = lastId; pwEl.focus(); }
    } catch (e) {}

    function go() {
      var id = idEl.value.trim(), pw = pwEl.value;
      if (!id || !pw) { err.textContent = '아이디와 비밀번호를 넣어 주세요'; return; }
      btn.disabled = true; btn.textContent = '들어가는 중…';
      err.textContent = '';
      Promise.all([
        api(BIBLE_API, { action: 'login', id: id, pw: pw }).catch(function () { return { ok: false, error: 'net' }; }),
        api(NOTE_API, { action: 'login', id: id, pw: pw }).catch(function () { return { ok: false, error: 'net' }; })
      ]).then(function (r) {
        var b = r[0] || {}, n = r[1] || {};
        btn.disabled = false; btn.textContent = '들어가기';
        if (b.ok) saveBible(b);
        if (n.ok) saveNote(n);
        if (!b.ok && !n.ok) {
          if (b.error === 'net' && n.error === 'net') err.textContent = '서버에 연결하지 못했습니다. 인터넷을 확인해 주세요.';
          else err.textContent = n.message || b.message || '아이디 또는 비밀번호가 맞지 않습니다';
          return;
        }
        try { localStorage.setItem('bp.lastId', id); } catch (e) {}
        enter();
        if (!b.ok) toast('성경통독 쪽에는 이 계정이 아직 없습니다. 통독 화면에서 로그인해 주세요.', 3600);
        else if (!n.ok) toast('설교노트 쪽에는 이 계정이 아직 없습니다. 노트 화면에서 로그인해 주세요.', 3600);
      });
    }
    btn.onclick = go;
    pwEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
    idEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') pwEl.focus(); });
    $('#gJoin').onclick = function () { showSignup(''); };
    $('#gFind').onclick = function () {
      toast('관리자(교회)에게 비밀번호 초기화를 요청하세요', 3200);
    };
  }

  function showSignup(msg) {
    gate.hidden = false;
    shell.hidden = true;
    gateBody.innerHTML =
      '<p class="state">가입을 신청하면 <b>성경통독</b>과 <b>설교노트</b> 두 곳에 함께 신청됩니다. 관리자(교회)가 승인한 뒤 로그인하세요.</p>' +
      '<div class="field"><label>이름</label><input class="input" id="sName" placeholder="홍길동"></div>' +
      '<div class="field"><label>아이디</label><input class="input" id="sId" autocapitalize="none" placeholder="영문·숫자 4자 이상"></div>' +
      '<div class="field"><label>비밀번호 (6자 이상)</label><input class="input" id="sPw" type="password" placeholder="6자 이상"></div>' +
      '<div class="field"><label>비밀번호 확인</label><input class="input" id="sPw2" type="password"></div>' +
      '<div class="field"><label>소속 (부서·구역)</label><input class="input" id="sOrg" placeholder="예: 3구역 / 교육부서"></div>' +
      '<div class="field"><label>연락처 (선택)</label><input class="input" id="sPhone" type="tel" placeholder="010-0000-0000"></div>' +
      '<div class="err" id="sErr">' + esc(msg || '') + '</div>' +
      '<button class="btn block" id="sGo">가입 신청하기</button>' +
      '<div class="row" style="margin-top:10px"><button class="linkbtn" id="sBack">‹ 로그인으로</button></div>';

    var err = $('#sErr'), btn = $('#sGo');
    $('#sBack').onclick = function () { showLogin(''); };
    btn.onclick = function () {
      var o = {
        id: $('#sId').value.trim(), pw: $('#sPw').value,
        name: $('#sName').value.trim(), org: $('#sOrg').value.trim(), phone: $('#sPhone').value.trim()
      };
      if (!o.name) return err.textContent = '이름을 넣어 주세요';
      if (o.id.length < 4) return err.textContent = '아이디는 4자 이상으로 해 주세요';
      if (!/^[a-z0-9_.-]+$/i.test(o.id)) return err.textContent = '아이디는 영문·숫자로 해 주세요';
      if (o.pw.length < 6) return err.textContent = '비밀번호는 6자 이상으로 해 주세요';
      if (o.pw !== $('#sPw2').value) return err.textContent = '비밀번호가 서로 다릅니다';
      if (!o.org) return err.textContent = '소속(부서·구역)을 넣어 주세요';
      btn.disabled = true; btn.textContent = '보내는 중…';
      err.textContent = '';
      Promise.all([
        api(BIBLE_API, { action: 'signup', id: o.id, pw: o.pw, name: o.name, org: o.org, phone: o.phone })
          .catch(function () { return { ok: false, error: 'net' }; }),
        api(NOTE_API, { action: 'signup', id: o.id, pw: o.pw, name: o.name, org: o.org, phone: o.phone })
          .catch(function () { return { ok: false, error: 'net' }; })
      ]).then(function (r) {
        var b = r[0] || {}, n = r[1] || {};
        btn.disabled = false; btn.textContent = '가입 신청하기';
        var okB = !!b.ok, okN = !!n.ok;
        if (okB || okN) {
          gateBody.innerHTML =
            '<div style="text-align:center"><div style="font-size:38px">📨</div>' +
            '<h3 style="margin:8px 0 4px">가입 신청을 보냈습니다</h3>' +
            '<p class="tiny">' +
            '성경통독 <b class="' + (okB ? 'ok' : 'no') + '">' + esc(okB ? '신청됨' : (b.message || '신청 안 됨')) + '</b><br>' +
            '설교노트 <b class="' + (okN ? 'ok' : 'no') + '">' + esc(okN ? '신청됨' : (n.message || '신청 안 됨')) + '</b>' +
            '</p><p class="tiny">관리자(교회)가 승인하면 아래에서 로그인할 수 있습니다.</p>' +
            '<button class="btn block" id="okBack">로그인 화면으로</button></div>';
          $('#okBack').onclick = function () { showLogin('승인되었으면 다시 로그인해 주세요'); };
          return;
        }
        if (b.error === 'net' && n.error === 'net') err.textContent = '서버에 연결하지 못했습니다. 인터넷을 확인해 주세요.';
        else err.textContent = n.message || b.message || '신청하지 못했습니다';
      });
    };
  }

  /* ── 앱 들어가기 ───────────────────────────────────────────────────── */
  function enter() {
    bootParams = new URLSearchParams(location.search);
    gate.hidden = true;
    shell.hidden = false;

    var share = bootParams.get('share');
    var join = bootParams.get('join');

    if (share) {
      loadFrame('note', 'note/?share=' + encodeURIComponent(share));
      setActive('note');
      return;
    }
    if (join) {
      loadFrame('read', 'read/?join=' + encodeURIComponent(join));
      setActive('today');
      return;
    }

    var savedKey = 'today';
    try { savedKey = localStorage.getItem(K.tab) || 'today'; } catch (e) {}
    if (!TABS[savedKey]) savedKey = 'today';
    var firstApp = TABS[savedKey].app;
    loadFrame(firstApp, firstApp + '/');
    setActive(savedKey, true);
    /* 다른 화면은 잠깐 뒤에 미리 불러 둔다(탭 넘김이 빨라진다) */
    var other = firstApp === 'read' ? 'note' : 'read';
    setTimeout(function () {
      if (!started[other]) loadFrame(other, other + '/');
    }, 900);
    startSessionWatch();
  }

  function loadFrame(app, src) {
    var f = app === 'read' ? frRead : frNote;
    if (!f) return;
    if (!started[app] && src) {
      started[app] = true;
      f.src = src;
      f.addEventListener('load', function () { onFrameLoad(app); });
      f.addEventListener('error', function () { onFrameError(app); });
    }
    updateOverlay();
  }

  function onFrameLoad(app) {
    if (app === 'note') {
      try {
        frNote.contentWindow.addEventListener('hashchange', onNoteHash);
        syncNoteTab();
      } catch (e) {}
    }
    if (pending[app]) { var fn = pending[app]; pending[app] = null; setTimeout(fn, 60); }
    checkReady(app);
  }

  function onFrameError() {
    if (!navigator.onLine) { offlineBox.hidden = false; loading.hidden = true; }
  }

  /* 그 화면이 실제로 그려졌는지 — 처음에는 서버 동기화를 기다려 몇 초 걸린다 */
  function isReady(app) {
    try {
      var d = frameOf(app).contentDocument;
      if (!d) return false;
      if (app === 'read') {
        if (d.querySelector('#auth') && !d.querySelector('#auth').classList.contains('hidden')) return true;  /* 로그인 화면이면 그대로 보여 준다 */
        var main = d.querySelector('#main');
        if (!main || main.classList.contains('hidden')) return false;
        var v = d.querySelector('#view-today');
        return !!(v && v.innerHTML.length > 200);
      }
      if (d.querySelector('#gate') && !d.querySelector('#gate').hidden) return true;
      var appEl = d.querySelector('#app');
      if (!appEl || appEl.hidden) return false;
      var view = d.querySelector('#view');
      return !!(view && view.innerHTML.length > 40);
    } catch (e) { return true; }
  }

  function checkReady(app) {
    if (readyState[app]) return true;
    if (!started[app]) return false;
    if (isReady(app)) { readyState[app] = true; updateOverlay(); return true; }
    return false;
  }

  function updateOverlay() {
    var cur = TABS[activeKey] ? TABS[activeKey].app : 'read';
    if (readyState[cur]) { loading.hidden = true; loadingText.textContent = '불러오는 중…'; return; }
    loading.hidden = false;
    loadingText.textContent = '불러오는 중…';
  }

  function frameOf(app) { return app === 'read' ? frRead : frNote; }

  function clickIn(app, selector, times) {
    var f = frameOf(app);
    function run() {
      try {
        var el = f.contentDocument && f.contentDocument.querySelector(selector);
        if (!el) return false;
        for (var i = 0; i < (times || 1); i++) el.click();
        return true;
      } catch (e) { return false; }
    }
    if (run()) return;
    if (!started[app]) loadFrame(app, app + '/');
    pending[app] = run;
  }

  function showFrame(app) {
    frRead.hidden = app !== 'read';
    frNote.hidden = app !== 'note';
    if (!started[app]) loadFrame(app, app + '/');
    updateOverlay();
  }

  function setActive(key, silent) {
    activeKey = key;
    var tabKeys = Object.keys(TABS);
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-key') === key);
    });
    try { localStorage.setItem(K.tab, key); } catch (e) {}
    if (silent) { showFrame(TABS[key].app); return; }
    var t = TABS[key];
    showFrame(t.app);
    if (t.app === 'note') clickIn('note', '#tabbar .tab[data-tab="' + t.tab + '"]');
    else if (t.app === 'read') clickIn('read', '.mainnav button[data-view="' + t.view + '"]');
  }

  function syncNoteTab() {
    try {
      var h = frNote.contentDocument.location.hash || '';
      var base = '#' + (h.split('/')[1] || '');
      var key = NOTE_HASH[base];
      if (key && TABS[activeKey] && TABS[activeKey].app === 'note' && key !== activeKey) {
        activeKey = key;
        Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (b) {
          b.classList.toggle('on', b.getAttribute('data-key') === key);
        });
        try { localStorage.setItem(K.tab, key); } catch (e) {}
      }
    } catch (e) {}
  }
  function onNoteHash() { syncNoteTab(); }

  /* ── 안드로이드 앱 다리 연결(하위 화면 → 껍데기 → 안드로이드) ───────── */
  /* 안드로이드 TTS·음성인식이 껍데기 창의 함수를 부르므로 하위 화면으로 넘긴다 */
  window.__ttsDone = function () {
    try { if (frRead.contentWindow.__ttsDone) frRead.contentWindow.__ttsDone(); } catch (e) {}
  };
  window.__ttsFail = function () {
    try { if (frRead.contentWindow.__ttsFail) frRead.contentWindow.__ttsFail(); } catch (e) {}
  };
  window.__deoksinSpeech = function (payload) {
    try { if (frNote.contentWindow.__deoksinSpeech) frNote.contentWindow.__deoksinSpeech(payload); } catch (e) {}
  };

  /* ── 로그아웃 감지(둘 중 하나라도 세션이 사라지면 함께 로그아웃) ─────── */
  function startSessionWatch() {
    stopSessionWatch();
    sessionTimer = setInterval(function () {
      if (shell.hidden) return;
      var b = hasBible(), n = hasNote();
      if (!b && !n) {
        /* 두 곳 모두 로그아웃되면 처음 화면으로 돌아간다(한쪽만 없는 것은 그 화면의 로그인) */
        location.reload();
      }
    }, 2500);
  }
  function stopSessionWatch() {
    if (sessionTimer) { clearInterval(sessionTimer); sessionTimer = null; }
  }

  /* ── 시작 ─────────────────────────────────────────────────────────── */
  function boot() {
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (b) {
      b.addEventListener('click', function () { setActive(b.getAttribute('data-key')); });
    });
    /* 화면이 늦게 그려지는 동안(서버 동기화) 안내를 유지한다 */
    setInterval(function () {
      if (shell.hidden) return;
      var t = TABS[activeKey];
      if (t && !readyState[t.app]) checkReady(t.app);
    }, 400);
    $('#retry').onclick = function () {
      offlineBox.hidden = true;
      readyState = { read: false, note: false };
      started = { read: false, note: false };
      frRead.src = frNote.src = 'about:blank';
      setTimeout(function () { enter(); }, 30);
    };
    window.addEventListener('online', function () {
      if (!offlineBox.hidden) { offlineBox.hidden = true; $('#retry').click(); }
    });
    window.addEventListener('offline', function () {
      if (!shell.hidden && !loading.hidden) offlineBox.hidden = false;
    });

    var q = new URLSearchParams(location.search);
    var share = q.get('share');
    var join = q.get('join');
    if (share || join) { enter(); return; }
    if (hasBible() || hasNote()) { enter(); return; }
    showLogin('');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
