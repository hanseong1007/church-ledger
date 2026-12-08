/* ══════════════════════════════════════════════════════════════════════
   부부기도 365 — 아이디(=이름) 로그인 · 회원 관리 · 엑셀로 아이디 만들기

   · 남편과 아내가 각자의 아이디로 들어와 나눔을 자기 이름으로 남깁니다.
   · 아이디는 '이름' 그대로 씁니다(예: 김철수, 이영희).
   · 관리자는 엑셀(.xlsx/.xls/.csv) 한 장으로 가족 아이디를 한꺼번에 만듭니다.
   · 비밀번호는 이 기기에 PBKDF2-SHA256(소금)으로만 저장하고, 원문은 남기지 않습니다.
   · 로그인 화면에는 어떤 초기 비밀번호 안내도 쓰지 않습니다.
   ══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var S = window.P365;
  if (!S) return;

  var DEFAULT_ADMIN = { id: 'u-admin-phs7604', name: 'phs7604', pw: 'qkrdmstj1007' };
  var DEFAULT_PW = '1234';          /* 엑셀에 비밀번호가 없을 때 쓰는 초기 비밀번호 */

  /* ── 비밀번호 (PBKDF2-SHA256 · 소금) ─────────────────────────── */
  function subtle() { return !!(window.crypto && window.crypto.subtle && window.crypto.subtle.importKey); }
  function toHex(buf) {
    return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  function utf8(s) { return new TextEncoder().encode(String(s)); }
  function randSalt() {
    var a = new Uint8Array(16);
    try { window.crypto.getRandomValues(a); } catch (e) { for (var i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256); }
    return toHex(a.buffer);
  }
  function weakHash(pw, salt) {
    var str = salt + '|' + pw, h = 5381;
    for (var i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
    return 'w' + Math.abs(h).toString(16) + '.' + str.length.toString(16);
  }
  function makeHash(pw, salt) {
    salt = salt || randSalt();
    if (!subtle()) return Promise.resolve({ salt: salt, hash: weakHash(pw, salt), kind: 'weak' });
    return window.crypto.subtle.importKey('raw', utf8(pw), 'PBKDF2', false, ['deriveBits'])
      .then(function (k) {
        return window.crypto.subtle.deriveBits(
          { name: 'PBKDF2', salt: utf8('prayer365|' + salt), iterations: 120000, hash: 'SHA-256' }, k, 256);
      })
      .then(function (bits) { return { salt: salt, hash: toHex(bits), kind: 'pbkdf2' }; })
      .catch(function () { return { salt: salt, hash: weakHash(pw, salt), kind: 'weak' }; });
  }
  function checkPw(acct, pw) {
    if (!acct || !acct.hash) return Promise.resolve(false);
    if (acct.kind === 'weak' || !subtle()) return Promise.resolve(weakHash(pw, acct.salt) === acct.hash);
    return makeHash(pw, acct.salt).then(function (r) { return r.hash === acct.hash; });
  }

  /* ── 아이디 찾기 · 만들기 ────────────────────────────────────── */
  function norm(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
  function findByName(name) {
    var n = norm(name);
    if (!n) return null;
    var hit = null;
    (S.state.accounts || []).forEach(function (a) {
      if (a && !a.deleted && norm(a.name) === n) hit = a;
    });
    return hit;
  }
  function liveAccounts() {
    return (S.state.accounts || []).filter(function (a) { return a && !a.deleted; });
  }
  function newAccountId() {
    return 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }
  function addAccount(name, pw, role) {
    var n = norm(name).slice(0, 20);
    var a = {
      id: newAccountId(), name: n, role: role === 'admin' ? 'admin' : 'user',
      createdAt: Date.now(), updatedAt: Date.now()
    };
    return makeHash(pw || DEFAULT_PW).then(function (h) {
      a.salt = h.salt; a.hash = h.hash; a.kind = h.kind;
      S.state.accounts.push(a);
      S.save();
      return a;
    });
  }
  function setPassword(acct, pw) {
    return makeHash(pw).then(function (h) {
      acct.salt = h.salt; acct.hash = h.hash; acct.kind = h.kind; acct.updatedAt = Date.now();
      S.save();
      return acct;
    });
  }

  /* 기본 관리자 — 앱을 처음 연 기기에는 이 아이디가 하나 들어 있습니다(안내 문구는 보이지 않습니다) */
  function ensureDefaultAdmin() {
    var list = liveAccounts();
    var admin = list.filter(function (a) { return a.role === 'admin'; })[0];
    if (admin) return Promise.resolve(admin);
    var ex = null;
    (S.state.accounts || []).forEach(function (a) { if (a.id === DEFAULT_ADMIN.id) ex = a; });
    if (ex) { ex.deleted = false; ex.role = 'admin'; ex.updatedAt = Date.now(); S.save(); return Promise.resolve(ex); }
    var a = {
      id: DEFAULT_ADMIN.id, name: DEFAULT_ADMIN.name, role: 'admin',
      createdAt: Date.now(), updatedAt: Date.now()
    };
    return makeHash(DEFAULT_ADMIN.pw).then(function (h) {
      a.salt = h.salt; a.hash = h.hash; a.kind = h.kind;
      S.state.accounts.push(a);
      S.save();
      return a;
    });
  }

  /* ── 로그인 화면 ─────────────────────────────────────────────── */
  var wrap = document.getElementById('authWrap');
  var form = document.getElementById('loginForm');
  var nameEl = document.getElementById('loginName');
  var pwEl = document.getElementById('loginPw');
  var errEl = document.getElementById('loginErr');
  var btn = document.getElementById('loginBtn');

  function err(msg) { errEl.textContent = msg || ''; }
  function showLogin(msg) {
    if (!wrap) return;
    wrap.hidden = false;
    document.body.style.overflow = 'hidden';
    err(msg || '');
    pwEl.value = '';
    setTimeout(function () { (nameEl.value ? pwEl : nameEl).focus(); }, 120);
  }
  function hideLogin() {
    if (!wrap) return;
    wrap.hidden = true;
    document.body.style.overflow = '';
  }

  if (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      err('');
      var name = norm(nameEl.value);
      var pw = pwEl.value;
      if (!name) { err('이름(아이디)을 적어 주세요.'); nameEl.focus(); return; }
      if (!pw) { err('비밀번호를 적어 주세요.'); pwEl.focus(); return; }
      var acct = findByName(name);
      if (!acct) { err('이 이름(아이디)이 이 기기에 없어요. 관리자에게 아이디를 받아 주세요.'); return; }
      btn.disabled = true;
      btn.textContent = '들어가는 중…';
      checkPw(acct, pw).then(function (ok) {
        btn.disabled = false;
        btn.textContent = '로그인';
        if (!ok) { err('비밀번호가 맞지 않습니다.'); pwEl.value = ''; pwEl.focus(); return; }
        S.setSession(acct);
        pwEl.value = '';
        hideLogin();
        /* 이 아이디가 마지막으로 보던 날로 — 다른 사람이 보던 날이 아니라 */
        var last = (S.state.settings.lastDayBy || {})[acct.id];
        try { S.go('read', { mmdd: last || S.today().mmdd }); } catch (e) { }
        S.renderAll();
        if (window.P365Sync) window.P365Sync.soon(50);
        S.toast(acct.name + '님, 반갑습니다.');
      }).catch(function () {
        btn.disabled = false;
        btn.textContent = '로그인';
        err('확인하지 못했어요. 다시 시도해 주세요.');
      });
    });
  }

  /* ── 시작 ────────────────────────────────────────────────────── */
  function start() {
    ensureDefaultAdmin().then(function () {
      S.boot();
      var u = S.me();
      if (u) hideLogin(); else showLogin();
      S.renderBadges();
    });
  }

  /* ── 내 비밀번호 바꾸기 ─────────────────────────────────────── */
  function changePassword(curPw, nextPw) {
    var u = S.me();
    if (!u) return Promise.resolve({ ok: false, message: '먼저 로그인해 주세요.' });
    return checkPw(u, curPw).then(function (ok) {
      if (!ok) return { ok: false, message: '지금 비밀번호가 맞지 않습니다.' };
      return setPassword(u, nextPw).then(function () { return { ok: true }; });
    });
  }

  /* ── 회원 · 아이디 관리 ─────────────────────────────────────── */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtDay(ts) {
    if (!ts) return '';
    var d = new Date(ts);
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일';
  }

  function openMembers() {
    if (!S.isAdmin()) { S.toast('관리자만 회원을 관리할 수 있어요.'); return; }
    var list = liveAccounts().slice().sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
    var me = S.me();
    var html =
      '<p class="sIntro">아이디는 <b>이름</b>입니다. 엑셀 한 장으로 가족 아이디를 한꺼번에 만들 수 있어요.' +
      '<br>지금 <b>' + list.length + '명</b>이 쓰고 있어요.</p>' +
      '<div class="excelBox"><b>📄 엑셀로 아이디 한꺼번에 만들기</b>' +
      '<p>1줄에 한 사람 — <b>이름</b> / <b>비밀번호</b>(비우면 ' + DEFAULT_PW + ') / <b>역할</b>(일반·관리자). ' +
      '첫 줄에 이름·비밀번호·역할을 적은 표를 그대로 올리면 됩니다.</p>' +
      '<div class="sActions"><button class="btn line sm" type="button" id="mExcel">엑셀 올리기</button>' +
      '<button class="btn ghost sm" type="button" id="mTmpl">양식 내려받기</button>' +
      '<button class="btn ghost sm" type="button" id="mPaste">직접 입력</button></div>' +
      '<div id="mImpMsg"></div></div>' +
      '<div id="mList" class="nlist" style="gap:6px">' + memberRows(list, me) + '</div>' +
      '<div class="fld" style="margin-top:14px"><label for="mNewName">한 사람씩 추가</label>' +
      '<input type="text" id="mNewName" maxlength="20" placeholder="이름 (예: 김철수)">' +
      '<div style="height:6px"></div><input type="password" id="mNewPw" maxlength="40" placeholder="비밀번호 (비우면 ' + DEFAULT_PW + ')">' +
      '<div class="hint">가족이 처음 들어온 뒤 [내 정보]에서 스스로 바꿀 수 있어요.</div></div>' +
      '<div class="sActions"><button class="btn ghost" type="button" data-close="1">닫기</button>' +
      '<button class="btn primary" type="button" id="mAdd">추가</button></div>';

    S.openSheet('회원 · 아이디 관리', html, function (body) {
      body.querySelector('#mExcel').addEventListener('click', function () { pickExcel(body); });
      body.querySelector('#mTmpl').addEventListener('click', downloadTemplate);
      body.querySelector('#mPaste').addEventListener('click', function () { pasteSheet(); });
      body.querySelector('#mAdd').addEventListener('click', function () {
        var nm = norm(body.querySelector('#mNewName').value);
        var pw = body.querySelector('#mNewPw').value;
        if (!nm) { S.toast('이름을 적어 주세요.'); return; }
        if (nm.length < 2) { S.toast('이름은 두 글자 이상으로 적어 주세요.'); return; }
        if (findByName(nm)) { S.toast('이미 있는 이름이에요.'); return; }
        addAccount(nm, pw || DEFAULT_PW, 'user').then(function () {
          S.toast(nm + ' 아이디를 만들었어요' + (pw ? '.' : ' (비밀번호 ' + DEFAULT_PW + ')'));
          refreshMembers();
          S.renderBadges();
          if (window.P365Sync) window.P365Sync.soon(300);
        });
      });
      body.addEventListener('click', function (e) {
        var b = e.target.closest('button[data-mact]');
        if (!b) return;
        var id = b.getAttribute('data-uid');
        var acct = null;
        (S.state.accounts || []).forEach(function (a) { if (a.id === id) acct = a; });
        if (!acct) return;
        var act = b.getAttribute('data-mact');
        if (act === 'rename') {
          renameAccount(acct, refreshMembers);
        } else if (act === 'reset') {
          if (!confirm('「' + acct.name + '」님의 비밀번호를 ' + DEFAULT_PW + '로 바꿀까요?')) return;
          setPassword(acct, DEFAULT_PW).then(function () {
            S.toast(acct.name + ' 비밀번호를 ' + DEFAULT_PW + '로 맞췄어요.');
            if (window.P365Sync) window.P365Sync.soon(300);
          });
        } else if (act === 'role') {
          acct.role = acct.role === 'admin' ? 'user' : 'admin';
          acct.updatedAt = Date.now();
          S.save(); refreshMembers(); S.renderBadges();
          S.toast(acct.name + ' → ' + (acct.role === 'admin' ? '관리자' : '일반'));
          if (window.P365Sync) window.P365Sync.soon(300);
        } else if (act === 'del') {
          var admins = liveAccounts().filter(function (a) { return a.role === 'admin'; });
          if (acct.role === 'admin' && admins.length <= 1) { S.toast('관리자는 마지막 한 명은 지울 수 없어요.'); return; }
          if (!confirm('「' + acct.name + '」 아이디를 지울까요?\n그동안 남긴 나눔은 그대로 남습니다.')) return;
          acct.deleted = true; acct.deletedAt = Date.now(); acct.updatedAt = Date.now();
          S.save(); refreshMembers(); S.renderBadges();
          S.toast('아이디를 지웠어요.');
          if (window.P365Sync) window.P365Sync.soon(300);
        }
      });
    });

    function refreshMembers() {
      var body = document.getElementById('sheetBody');
      if (!body) return;
      var ul = body.querySelector('#mList');
      if (ul) ul.innerHTML = memberRows(liveAccounts().slice().sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); }), S.me());
    }
  }

  function renameAccount(acct, done) {
    S.openSheet('이름(아이디) 바꾸기',
      '<p class="sIntro">지금 이름은 <b>' + esc(acct.name) + '</b> 입니다.<br>바꾸면 다음 로그인부터 새 이름을 씁니다. 그동안 남긴 나눔은 그대로 남습니다.</p>' +
      '<div class="fld"><label for="rnName">새 이름 (아이디)</label>' +
      '<input type="text" id="rnName" maxlength="20" value="' + esc(acct.name) + '"></div>' +
      '<div class="sActions"><button class="btn ghost" type="button" data-close="1">취소</button>' +
      '<button class="btn primary" type="button" id="rnSave">바꾸기</button></div>',
      function (body) {
        body.querySelector('#rnSave').addEventListener('click', function () {
          var nm = norm(body.querySelector('#rnName').value);
          if (nm.length < 2) { S.toast('이름은 두 글자 이상으로 적어 주세요.'); return; }
          if (nm === acct.name) { S.closeSheet(); return; }
          var dup = findByName(nm);
          if (dup && dup.id !== acct.id) { S.toast('이미 쓰고 있는 이름이에요.'); return; }
          acct.name = nm; acct.updatedAt = Date.now();
          S.save();
          var s0 = S.session();
          if (s0 && s0.uid === acct.id) S.setSession(acct);
          S.closeSheet();
          S.renderAll();
          openMembers();
          S.toast('이름을 ' + nm + '(으)로 바꿨어요.');
          if (window.P365Sync) window.P365Sync.soon(300);
        });
      });
  }

  function memberRows(list, me) {
    if (!list.length) return '<p class="sIntro">아직 아이디가 없어요.</p>';
    return list.map(function (a) {
      var self = me && a.id === me.id;
      return '<div class="memRow">' +
        '<span class="mav">' + esc(String(a.name).slice(0, 1)) + '</span>' +
        '<span class="mm"><b>' + esc(a.name) + (self ? ' <span style="color:#8b7e76;font-weight:700">(나)</span>' : '') + '</b>' +
        '<small>' + (a.createdAt ? fmtDay(a.createdAt) + ' 만듦' : '') + '</small></span>' +
        '<span class="roleTag' + (a.role === 'admin' ? ' admin' : '') + '">' + (a.role === 'admin' ? '관리자' : '일반') + '</span>' +
        '<span class="mact">' +
        '<button type="button" data-mact="rename" data-uid="' + esc(a.id) + '">이름</button>' +
        '<button type="button" data-mact="reset" data-uid="' + esc(a.id) + '">비번 초기화</button>' +
        (self ? '' : '<button type="button" data-mact="role" data-uid="' + esc(a.id) + '">' + (a.role === 'admin' ? '일반으로' : '관리자로') + '</button>') +
        (self ? '' : '<button type="button" class="del" data-mact="del" data-uid="' + esc(a.id) + '">지우기</button>') +
        '</span></div>';
    }).join('');
  }

  /* ── 엑셀 읽기 ───────────────────────────────────────────────── */
  function pickExcel(body) {
    var inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv';
    inp.style.position = 'fixed';
    inp.style.left = '-9999px';
    document.body.appendChild(inp);
    inp.addEventListener('change', function () {
      var f = inp.files && inp.files[0];
      inp.value = '';
      inp.remove();
      if (!f) return;
      readExcel(f, body);
    });
    inp.click();
  }

  function rowsFromSheet(wb) {
    var out = [];
    wb.SheetNames.forEach(function (nm) {
      var sh = wb.Sheets[nm];
      var rows = window.XLSX.utils.sheet_to_json(sh, { header: 1, raw: false, defval: '', blankrows: false });
      if (rows && rows.length) out = out.concat(rows);
    });
    return out;
  }

  function parseMemberRows(rows) {
    /* 머리글(이름/아이디 · 비밀번호 · 역할)을 찾고, 없으면 첫 열=이름·둘째 열=비밀번호로 봅니다. */
    var head = null, headAt = -1;
    for (var i = 0; i < Math.min(rows.length, 6); i++) {
      var r = rows[i].map(function (v) { return norm(v).toLowerCase(); });
      if (r.some(function (v) { return /이름|아이디|성명|name|id/.test(v); })) { head = r; headAt = i; break; }
    }
    var ci = { name: 0, pw: 1, role: 2 };
    if (head) {
      head.forEach(function (v, idx) {
        if (/이름|아이디|성명|name/.test(v)) ci.name = idx;
        else if (/비밀번호|비번|암호|password|pw|pass/.test(v)) ci.pw = idx;
        else if (/역할|권한|구분|role|관리/.test(v)) ci.role = idx;
      });
    }
    var list = [], skipped = [], existing = [], seenInFile = {};
    for (var k = headAt + 1; k < rows.length; k++) {
      var row = rows[k] || [];
      var nm = norm(row[ci.name]);
      if (!nm) continue;
      if (/^(이름|아이디|성명|name)$/i.test(nm)) continue;
      if (nm.length < 2) { skipped.push(nm); continue; }
      var pwv = norm(row[ci.pw]);
      if (/바꾸지|비워|변경\s*안|그대로/.test(pwv)) pwv = '';
      var roleV = norm(row[ci.role]);
      var role = /관리자|admin|관리/i.test(roleV) ? 'admin' : 'user';
      if (findByName(nm)) { existing.push(nm); continue; }
      if (seenInFile[nm]) continue;
      seenInFile[nm] = 1;
      list.push({ name: nm.slice(0, 20), pw: pwv && pwv.length >= 2 ? pwv : '', role: role });
    }
    return { list: list, dup: existing, skipped: skipped, hasHeader: !!head };
  }

  function readExcel(file, body) {
    var msg = body.querySelector('#mImpMsg');
    if (!window.XLSX) { S.toast('엑셀을 읽는 준비가 아직 안 됐어요. 잠시 뒤 다시 해 주세요.'); return; }
    var reader = new FileReader();
    reader.onload = function () {
      var wb;
      try {
        wb = window.XLSX.read(new Uint8Array(reader.result), { type: 'array' });
      } catch (e) {
        if (msg) msg.innerHTML = '<div class="impList">엑셀 파일을 읽지 못했어요. .xlsx 또는 .csv로 다시 올려 주세요.</div>';
        return;
      }
      var parsed = parseMemberRows(rowsFromSheet(wb));
      if (!parsed.list.length) {
        if (msg) msg.innerHTML = '<div class="impList">새로 만들 이름을 찾지 못했어요.<br>첫 줄에 <b>이름</b>, <b>비밀번호</b>, <b>역할</b>을 적고 이름을 채워 주세요.' +
          (parsed.dup.length ? '<br>이미 있는 이름: ' + esc(parsed.dup.join(', ')) : '') + '</div>';
        return;
      }
      var names = parsed.list.map(function (x) { return x.name; });
      if (msg) {
        msg.innerHTML = '<div class="impList"><b>' + parsed.list.length + '명</b>을 찾았어요.<br>' + esc(names.join(', ')) +
          (parsed.dup.length ? '<br>이미 있어 건너뛴 이름: ' + esc(parsed.dup.join(', ')) : '') + '</div>' +
          '<div class="sActions" style="margin-top:8px"><button class="btn primary" type="button" id="mImpGo">' + parsed.list.length + '명 아이디 만들기</button></div>';
        msg.querySelector('#mImpGo').addEventListener('click', function () {
          var go = msg.querySelector('#mImpGo');
          go.disabled = true; go.textContent = '만드는 중…';
          var made = 0;
          var chain = Promise.resolve();
          parsed.list.forEach(function (p) {
            chain = chain.then(function () {
              return addAccount(p.name, p.pw || DEFAULT_PW, p.role).then(function () { made++; });
            });
          });
          chain.then(function () {
            if (window.P365Sync) window.P365Sync.soon(200);
            S.toast(made + '명 아이디를 만들었어요' + (parsed.list.some(function (p) { return !p.pw; }) ? ' (초기 비밀번호 ' + DEFAULT_PW + ')' : ''));
            S.openSheet('회원 · 아이디 관리', '<p class="sIntro">' + made + '명 아이디를 만들었어요.</p>' +
              '<div class="impList"><b>' + esc(names.join(', ')) + '</b><br>초기 비밀번호: ' + DEFAULT_PW +
              '<br>가족이 [내 정보]에서 자기 비밀번호로 바꿀 수 있어요.</div>' +
              '<div class="sActions"><button class="btn primary" type="button" data-close="1">확인</button></div>', null);
            S.renderBadges();
          });
        });
      }
    };
    reader.readAsArrayBuffer(file);
  }

  /* 직접 입력 (이름, 비밀번호 한 줄에 한 사람) */
  function pasteSheet() {
    S.openSheet('아이디 직접 입력',
      '<p class="sIntro">한 줄에 한 사람씩 적어 주세요.<br><code>김철수,1234</code> 처럼 쉼표나 탭으로 나눕니다.<br>비밀번호를 비우면 ' + DEFAULT_PW + '이 됩니다.</p>' +
      '<div class="fld"><label for="pasteTxt">이름 / 비밀번호</label><textarea id="pasteTxt" rows="7" placeholder="김철수,1234&#10;이영희,1234"></textarea></div>' +
      '<div class="sActions"><button class="btn ghost" type="button" data-close="1">취소</button><button class="btn primary" type="button" id="pasteGo">만들기</button></div>',
      function (body) {
        body.querySelector('#pasteGo').addEventListener('click', function () {
          var lines = String(body.querySelector('#pasteTxt').value || '').split(/\r?\n/);
          var rows = lines.map(function (l) { return l.split(/[,\t;]/); }).filter(function (r) { return norm(r[0]); });
          var parsed = parseMemberRows([['이름', '비밀번호', '역할']].concat(rows));
          if (!parsed.list.length) { S.toast('새로 만들 이름을 찾지 못했어요.'); return; }
          var made = 0, chain = Promise.resolve();
          parsed.list.forEach(function (p) {
            chain = chain.then(function () { return addAccount(p.name, p.pw || DEFAULT_PW, p.role).then(function () { made++; }); });
          });
          chain.then(function () {
            S.toast(made + '명 아이디를 만들었어요 (초기 비밀번호 ' + DEFAULT_PW + ')');
            S.closeSheet();
            S.renderBadges();
            if (window.P365Sync) window.P365Sync.soon(200);
          });
        });
      });
  }

  /* 엑셀 양식 내려받기 */
  function downloadTemplate() {
    if (!window.XLSX) { S.toast('엑셀 양식을 만들 준비가 아직 안 됐어요.'); return; }
    var aoa = [
      ['이름', '비밀번호', '역할'],
      ['김철수', '1234', '일반'],
      ['이영희', '1234', '일반'],
      ['', '', '']
    ];
    var ws = window.XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [{ wch: 16 }, { wch: 16 }, { wch: 10 }];
    var wb = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(wb, ws, '아이디');
    var buf = window.XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    var blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = '부부기도365-아이디-양식.xlsx';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
    S.toast('엑셀 양식을 내려받았어요.');
  }

  window.P365Auth = {
    start: start,
    showLogin: showLogin,
    hideLogin: hideLogin,
    changePassword: changePassword,
    openMembers: openMembers,
    makeHash: makeHash,
    checkPw: checkPw,
    findByName: findByName,
    addAccount: addAccount,
    defaultPassword: DEFAULT_PW,
    ready: function () { return true; }
  };
})();
