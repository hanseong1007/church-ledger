/* ══════════════════════════════════════════════════════════════════════
   3040챌린지 — 이름으로 들어가기 · 회원 관리 · 엑셀로 이름 만들기

   · 이름을 그대로 아이디로 씁니다(예: 김철수, 이영희). 비밀번호는 없습니다.
   · 등록된 이름을 적고 [들어가기]를 누르면 바로 들어갑니다.
   · 관리자는 엑셀(.xlsx/.xls/.csv) 한 장으로 가족 이름을 한꺼번에 만듭니다.
   · 로그인 화면에는 어떤 관리자 아이디·비밀번호 안내도 쓰지 않습니다.
   ══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var S = window.P365;
  if (!S) return;

  /* 앱을 처음 연 기기에 하나 들어 있는 관리자(안내 문구는 화면에 보이지 않습니다) */
  var DEFAULT_ADMIN = { id: 'u-admin-phs7604', name: 'phs7604' };

  /* ── 이름 찾기 · 만들기 ──────────────────────────────────────── */
  function norm(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
  function findByName(name) {
    var n = norm(name);
    if (!n) return null;
    var hit = null;
    (S.state.accounts || []).forEach(function (a) {
      if (a && !a.deleted && a.name && norm(a.name).toLowerCase() === n.toLowerCase()) hit = a;
    });
    return hit;
  }
  function liveAccounts() {
    return (S.state.accounts || []).filter(function (a) { return a && !a.deleted; });
  }
  function newAccountId() {
    return 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }
  function addAccount(name, role) {
    var n = norm(name).slice(0, 20);
    if (!n) return Promise.resolve(null);
    var ex = findByName(n);
    if (ex) return Promise.resolve(ex);
    var a = {
      id: newAccountId(), name: n, role: role === 'admin' ? 'admin' : 'user',
      createdAt: Date.now(), updatedAt: Date.now()
    };
    S.state.accounts.push(a);
    S.save();
    return Promise.resolve(a);
  }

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
    S.state.accounts.push(a);
    S.save();
    return Promise.resolve(a);
  }

  /* ── 로그인 화면 (이름만) ───────────────────────────────────── */
  var wrap = document.getElementById('authWrap');
  var form = document.getElementById('loginForm');
  var nameEl = document.getElementById('loginName');
  var errEl = document.getElementById('loginErr');
  var btn = document.getElementById('loginBtn');

  function err(msg) { if (errEl) errEl.textContent = msg || ''; }
  function showLogin(msg) {
    if (!wrap) return;
    wrap.hidden = false;
    document.body.style.overflow = 'hidden';
    err(msg || '');
    setTimeout(function () { if (nameEl) nameEl.focus(); }, 120);
  }
  function hideLogin() {
    if (!wrap) return;
    wrap.hidden = true;
    document.body.style.overflow = '';
  }

  function enter(acct) {
    S.setSession(acct);
    hideLogin();
    /* 들어오면 올해(26년) 화면에서 시작합니다 — 지난번에 보던 해가 내년이어도 */
    if (S.setYear) S.setYear(S.today().y, true);
    /* 이 이름이 마지막으로 보던 날로 — 다른 사람이 보던 날이 아니라 */
    var last = (S.state.settings.lastDayBy || {})[acct.id];
    try { S.go('read', { mmdd: last || S.today().mmdd }); } catch (e) { }
    if (S.recordVisitToday) S.recordVisitToday();
    S.renderAll();
    if (window.P365Sync) window.P365Sync.soon(50);
    S.toast(acct.name + '님, 반갑습니다.');
  }

  /* 이 기기에 이름이 없을 때 — 시트에 이미 등록된 이름이면 받아 와서 들어갑니다 */
  function pullThenEnter(name) {
    if (!(window.P365Sync && window.P365Sync.configured && window.P365Sync.configured())) {
      err('이 이름이 아직 등록되지 않았어요. 관리자에게 이름을 알려 주세요.');
      return;
    }
    err('가족 명단을 확인하는 중…');
    btn.disabled = true;
    window.P365Sync.pullNow().then(function () {
      btn.disabled = false;
      var a2 = findByName(name);
      if (a2) { err(''); enter(a2); return; }
      err('이 이름이 아직 등록되지 않았어요. 관리자에게 이름을 알려 주세요.');
    }, function () {
      btn.disabled = false;
      err('이 이름이 아직 등록되지 않았어요. 인터넷 연결을 확인한 뒤 다시 해 주세요.');
    });
  }

  if (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      err('');
      var name = norm(nameEl.value);
      if (!name) { err('이름을 적어 주세요.'); nameEl.focus(); return; }
      var acct = findByName(name);
      if (acct) { enter(acct); return; }
      pullThenEnter(name);
    });
  }

  /* ── 시작 ────────────────────────────────────────────────────── */
  function start() {
    ensureDefaultAdmin().then(function () {
      S.boot();
      var u = S.me();
      if (u) { hideLogin(); S.renderBadges(); return; }
      showLogin();
      S.renderBadges();
      /* 처음 쓰는 기기: 시트에 등록된 가족 이름을 미리 받아 둡니다 */
      if (window.P365Sync && window.P365Sync.configured && window.P365Sync.configured()) {
        window.P365Sync.pullNow().catch(function () { });
      }
    });
  }

  /* ── 회원 관리 ──────────────────────────────────────────────── */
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
      '<p class="sIntro">이름이 곧 아이디입니다. 비밀번호는 없고, <b>이름만 적으면 바로 들어갑니다</b>.' +
      '<br>지금 <b>' + list.length + '명</b>이 쓰고 있어요.</p>' +
      '<div class="excelBox"><b>📄 엑셀로 이름 한꺼번에 만들기</b>' +
      '<p>1줄에 한 사람 — <b>이름</b> / <b>역할</b>(일반·관리자, 비워도 됩니다). ' +
      '첫 줄에 이름·역할을 적은 표를 그대로 올리면 됩니다.</p>' +
      '<div class="sActions"><button class="btn line sm" type="button" id="mExcel">엑셀 올리기</button>' +
      '<button class="btn ghost sm" type="button" id="mTmpl">양식 내려받기</button>' +
      '<button class="btn ghost sm" type="button" id="mPaste">직접 입력</button></div>' +
      '<div id="mImpMsg"></div></div>' +
      '<div id="mList" class="nlist" style="gap:6px">' + memberRows(list, me) + '</div>' +
      '<div class="fld" style="margin-top:14px"><label for="mNewName">한 사람씩 추가</label>' +
      '<input type="text" id="mNewName" maxlength="20" placeholder="이름 (예: 김철수)">' +
      '<div class="hint">추가한 이름으로 가족이 바로 들어올 수 있어요.</div></div>' +
      '<div class="sActions"><button class="btn ghost" type="button" data-close="1">닫기</button>' +
      '<button class="btn primary" type="button" id="mAdd">추가</button></div>';

    S.openSheet('회원 관리', html, function (body) {
      body.querySelector('#mExcel').addEventListener('click', function () { pickExcel(body); });
      body.querySelector('#mTmpl').addEventListener('click', downloadTemplate);
      body.querySelector('#mPaste').addEventListener('click', function () { pasteSheet(); });
      body.querySelector('#mAdd').addEventListener('click', function () {
        var nm = norm(body.querySelector('#mNewName').value);
        if (!nm) { S.toast('이름을 적어 주세요.'); return; }
        if (nm.length < 2) { S.toast('이름은 두 글자 이상으로 적어 주세요.'); return; }
        if (findByName(nm)) { S.toast('이미 있는 이름이에요.'); return; }
        addAccount(nm, 'user').then(function () {
          body.querySelector('#mNewName').value = '';
          S.toast(nm + ' 이름을 만들었어요.');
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
        } else if (act === 'role') {
          acct.role = acct.role === 'admin' ? 'user' : 'admin';
          acct.updatedAt = Date.now();
          S.save(); refreshMembers(); S.renderBadges();
          S.toast(acct.name + ' → ' + (acct.role === 'admin' ? '관리자' : '일반'));
          if (window.P365Sync) window.P365Sync.soon(300);
        } else if (act === 'del') {
          var admins = liveAccounts().filter(function (a) { return a.role === 'admin'; });
          if (acct.role === 'admin' && admins.length <= 1) { S.toast('관리자는 마지막 한 명은 지울 수 없어요.'); return; }
          if (!confirm('「' + acct.name + '」 이름을 지울까요?\n그동안 남긴 나눔은 그대로 남습니다.')) return;
          acct.deleted = true; acct.deletedAt = Date.now(); acct.updatedAt = Date.now();
          S.save(); refreshMembers(); S.renderBadges();
          S.toast('이름을 지웠어요.');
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
    S.openSheet('이름 바꾸기',
      '<p class="sIntro">지금 이름은 <b>' + esc(acct.name) + '</b> 입니다.<br>바꾸면 다음 로그인부터 새 이름을 씁니다. 그동안 남긴 나눔은 그대로 남습니다.</p>' +
      '<div class="fld"><label for="rnName">새 이름</label>' +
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
    if (!list.length) return '<p class="sIntro">아직 등록된 이름이 없어요.</p>';
    return list.map(function (a) {
      var self = me && a.id === me.id;
      return '<div class="memRow">' +
        '<span class="mav">' + esc(String(a.name).slice(0, 1)) + '</span>' +
        '<span class="mm"><b>' + esc(a.name) + (self ? ' <span style="color:#8b7e76;font-weight:700">(나)</span>' : '') + '</b>' +
        '<small>' + (a.createdAt ? fmtDay(a.createdAt) + ' 만듦' : '') + '</small></span>' +
        '<span class="roleTag' + (a.role === 'admin' ? ' admin' : '') + '">' + (a.role === 'admin' ? '관리자' : '일반') + '</span>' +
        '<span class="mact">' +
        '<button type="button" data-mact="rename" data-uid="' + esc(a.id) + '">이름</button>' +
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

  /* 이름 · 역할만 읽습니다. 옛 양식(이름·비밀번호·역할)도 그대로 알아봅니다. */
  function parseMemberRows(rows) {
    var head = null, headAt = -1;
    for (var i = 0; i < Math.min(rows.length, 6); i++) {
      var r = (rows[i] || []).map(function (v) { return norm(v).toLowerCase(); });
      if (r.some(function (v) { return /이름|아이디|성명|name|id/.test(v); })) { head = r; headAt = i; break; }
    }
    var ci = { name: 0, role: 1 };
    if (head) {
      head.forEach(function (v, idx) {
        if (/이름|아이디|성명|name|id/.test(v)) ci.name = idx;
        else if (/역할|권한|구분|role|관리/.test(v)) ci.role = idx;
      });
    }
    var list = [], skipped = [], existing = [], seenInFile = {};
    for (var k = headAt + 1; k < rows.length; k++) {
      var row = rows[k] || [];
      var nm = norm(row[ci.name]);
      if (!nm) continue;
      if (/^(이름|아이디|성명|name|id)$/i.test(nm)) continue;
      if (nm.length < 2) { skipped.push(nm); continue; }
      var roleV = norm(row[ci.role]);
      var role = /관리자|admin|관리/i.test(roleV) ? 'admin' : 'user';
      if (findByName(nm)) { existing.push(nm); continue; }
      if (seenInFile[nm]) continue;
      seenInFile[nm] = 1;
      list.push({ name: nm.slice(0, 20), role: role });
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
        if (msg) msg.innerHTML = '<div class="impList">새로 만들 이름을 찾지 못했어요.<br>첫 줄에 <b>이름</b>(필요하면 <b>역할</b>도)을 적고 이름을 채워 주세요.' +
          (parsed.dup.length ? '<br>이미 있는 이름: ' + esc(parsed.dup.join(', ')) : '') + '</div>';
        return;
      }
      var names = parsed.list.map(function (x) { return x.name; });
      if (msg) {
        msg.innerHTML = '<div class="impList"><b>' + parsed.list.length + '명</b>을 찾았어요.<br>' + esc(names.join(', ')) +
          (parsed.dup.length ? '<br>이미 있어 건너뛴 이름: ' + esc(parsed.dup.join(', ')) : '') + '</div>' +
          '<div class="sActions" style="margin-top:8px"><button class="btn primary" type="button" id="mImpGo">' + parsed.list.length + '명 이름 만들기</button></div>';
        msg.querySelector('#mImpGo').addEventListener('click', function () {
          var go = msg.querySelector('#mImpGo');
          go.disabled = true; go.textContent = '만드는 중…';
          var made = 0;
          var chain = Promise.resolve();
          parsed.list.forEach(function (p) {
            chain = chain.then(function () {
              return addAccount(p.name, p.role).then(function () { made++; });
            });
          });
          chain.then(function () {
            if (window.P365Sync) window.P365Sync.soon(200);
            S.toast(made + '명 이름을 만들었어요');
            S.openSheet('회원 관리', '<p class="sIntro">' + made + '명 이름을 만들었어요.</p>' +
              '<div class="impList"><b>' + esc(names.join(', ')) + '</b><br>이 이름만 적으면 바로 들어옵니다.</div>' +
              '<div class="sActions"><button class="btn primary" type="button" data-close="1">확인</button></div>', null);
            S.renderBadges();
          });
        });
      }
    };
    reader.readAsArrayBuffer(file);
  }

  /* 직접 입력 (한 줄에 한 사람 — 이름, 역할) */
  function pasteSheet() {
    S.openSheet('이름 직접 입력',
      '<p class="sIntro">한 줄에 한 사람씩 이름을 적어 주세요.<br><code>김철수</code> 또는 <code>김철수,관리자</code> 처럼 씁니다.</p>' +
      '<div class="fld"><label for="pasteTxt">이름</label><textarea id="pasteTxt" rows="7" placeholder="김철수&#10;이영희"></textarea></div>' +
      '<div class="sActions"><button class="btn ghost" type="button" data-close="1">취소</button><button class="btn primary" type="button" id="pasteGo">만들기</button></div>',
      function (body) {
        body.querySelector('#pasteGo').addEventListener('click', function () {
          var lines = String(body.querySelector('#pasteTxt').value || '').split(/\r?\n/);
          var rows = lines.map(function (l) { return l.split(/[,\t;]/); }).filter(function (r) { return norm(r[0]); });
          var parsed = parseMemberRows([['이름', '역할']].concat(rows));
          if (!parsed.list.length) { S.toast('새로 만들 이름을 찾지 못했어요.'); return; }
          var made = 0, chain = Promise.resolve();
          parsed.list.forEach(function (p) {
            chain = chain.then(function () { return addAccount(p.name, p.role).then(function () { made++; }); });
          });
          chain.then(function () {
            S.toast(made + '명 이름을 만들었어요');
            S.closeSheet();
            S.renderBadges();
            if (window.P365Sync) window.P365Sync.soon(200);
          });
        });
      });
  }

  /* 엑셀 양식 내려받기 — 이름 / 역할 */
  function downloadTemplate() {
    if (!window.XLSX) { S.toast('엑셀 양식을 만들 준비가 아직 안 됐어요.'); return; }
    var aoa = [
      ['이름', '역할'],
      ['김철수', '일반'],
      ['이영희', '일반'],
      ['', '']
    ];
    var ws = window.XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [{ wch: 16 }, { wch: 10 }];
    var wb = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(wb, ws, '이름');
    var buf = window.XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    var blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = '3040챌린지-이름-양식.xlsx';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
    S.toast('엑셀 양식을 내려받았어요.');
  }

  window.P365Auth = {
    start: start,
    showLogin: showLogin,
    hideLogin: hideLogin,
    openMembers: openMembers,
    findByName: findByName,
    addAccount: addAccount,
    ready: function () { return true; }
  };
})();
