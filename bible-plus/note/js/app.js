/* ============================================================================
   app.js — 앱 뼈대: 로그인 · 화면 이동 · 설정 · 동기화 · 관리자
   ========================================================================== */
(function (g) {
  'use strict';
  var LS = 'ba.settings';
  var S = {
    ver: 'NKRV', readerSize: 19, theme: 'light', penOnly: false, noteBg: 'line',
    noteMode: 'pen', noteKbSize: 17, lastRef: 'GEN.1', ttsRate: 1
  };
  var TABS = ['read', 'note', 'hymn', 'study', 'marks', 'set'];
  var U_ = window.U;
  var userVersions = [];
  var curTab = 'read';
  var pulling = false;
  var pullTimer = null;
  var settingsPulled = false;    /* 이 기기에서 첫 동기화가 끝났는지 */
  var settingsPending = false;   /* 첫 동기화 전에 생긴 설정 변경(나중에 한꺼번에 보낸다) */

  /* ── 설정 ───────────────────────────────────────────────────────────── */
  function loadSettings() {
    try {
      var raw = localStorage.getItem(LS);
      if (raw) S = Object.assign(S, JSON.parse(raw));
    } catch (e) {}
    applyTheme();
    document.documentElement.style.setProperty('--reader', (S.readerSize || 19) + 'px');
    return S;
  }
  function settings() { return S; }
  function saveSettings(key, val) {
    if (key) S[key] = val;
    try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) {}
    if (key === 'theme') applyTheme();
    if (key) {
      /* 첫 동기화 전에 보내면 서버의 학습 기록을 빈 값으로 덮어쓰게 된다 — 끝난 뒤에 보낸다 */
      if (!settingsPulled) settingsPending = true;
      else Sync.save('setting', 'main', S);
    }
    return S;
  }
  /* 첫 동기화가 끝난 뒤(성공·실패 모두) — 미뤄 둔 설정을 한 번 보낸다 */
  function markSettingsPulled() {
    if (settingsPulled) return;
    settingsPulled = true;
    if (settingsPending) {
      settingsPending = false;
      try { Sync.save('setting', 'main', S); } catch (e) {}
    }
  }
  function applyTheme() {
    document.documentElement.setAttribute('data-theme', S.theme || 'light');
    var meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.setAttribute('content', S.theme === 'dark' ? '#10141b' : (S.theme === 'sepia' ? '#efe6d6' : (S.theme === 'cream' ? '#faf5ea' : '#2b4a6f')));
  }

  /* ── 학습 기록(study) 합치기 ────────────────────────────────────────── */
  /* 퀴즈는 날짜별, 아멘은 날짜 합집합, 연속일수는 더 큰 기록을 남긴다. */
  function mergeStudy(local, remote) {
    if (!remote) return { changed: false, value: local };
    if (!local) return { changed: true, value: remote };
    var out = { at: Math.max(local.at || 0, remote.at || 0), quiz: {}, streak: {}, amen: {} };
    var qa = local.quiz || {}, qb = remote.quiz || {};
    Object.keys(qa).forEach(function (k) { out.quiz[k] = qa[k]; });
    Object.keys(qb).forEach(function (k) {
      if (!out.quiz[k] || ((qb[k] && qb[k].at) || 0) > ((out.quiz[k] && out.quiz[k].at) || 0)) out.quiz[k] = qb[k];
    });
    var aa = local.amen || {}, ab = remote.amen || {};
    Object.keys(aa).forEach(function (k) { out.amen[k] = 1; });
    Object.keys(ab).forEach(function (k) { out.amen[k] = 1; });
    var s1 = local.streak || {}, s2 = remote.streak || {};
    out.streak = ((s2.n || 0) > (s1.n || 0) || ((s2.best || 0) > (s1.best || 0))) ? s2 : s1;
    var changed = JSON.stringify(out) !== JSON.stringify(local);
    return { changed: changed, value: out };
  }

  /* ── 화면 기본기 ────────────────────────────────────────────────────── */
  function setTitle(t) {
    var e = U_ ? U_.$('#tbTitle') : null;
    if (e) e.textContent = t || '';
    document.title = (t ? t + ' · ' : '') + '성경노트';
  }
  function setActs(html) {
    var e = U_ ? U_.$('#tbActs') : null;
    if (e) e.innerHTML = html || '';
    else if (U_) U_.$('#tbActs').innerHTML = html || '';
  }
  function scrollTop(v) {
    var e = U_.$('#view');
    if (e) e.scrollTop = v || 0;
  }
  function go(hash) {
    if (location.hash === hash) route();
    else location.hash = hash;
  }

  /* ── 로그인 화면 ────────────────────────────────────────────────────── */
  function gate(html) {
    U_.$('#gate').hidden = false;
    U_.$('#app').hidden = true;
    U_.$('#gateBody').innerHTML = html;
  }
  function showLogin(msg) {
    gate(
      '<div class="field"><label>아이디</label><input class="input" id="lgId" autocomplete="username" placeholder="아이디"></div>' +
      '<div class="field"><label>비밀번호</label><input class="input" id="lgPw" type="password" autocomplete="current-password" placeholder="비밀번호"></div>' +
      '<div class="err" id="lgErr">' + U_.esc(msg || '') + '</div>' +
      '<button class="btn block" id="lgGo">들어가기</button>' +
      '<div class="row center mt14" style="justify-content:center;gap:14px">' +
      '<button class="linkbtn" id="lgJoin">처음 오셨나요? 가입 신청</button>' +
      '<button class="linkbtn" id="lgFind">비밀번호 분실</button></div>'
    );
    var idEl = U_.$('#lgId'), pwEl = U_.$('#lgPw');
    U_.$('#lgGo').onclick = doLogin;
    pwEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') doLogin(); });
    U_.$('#lgJoin').onclick = showSignup;
    U_.$('#lgFind').onclick = function () {
      U_.toast('관리자(교회)에게 비밀번호 초기화를 요청하세요');
    };
    function doLogin() {
      var id = idEl.value.trim(), pw = pwEl.value;
      if (!id || !pw) { U_.$('#lgErr').textContent = '아이디와 비밀번호를 넣어 주세요'; return; }
      if (!SYNC_URL) { U_.$('#lgErr').textContent = '동기화 서버 주소가 설정되지 않았습니다(관리자)'; return; }
      var btn = U_.$('#lgGo');
      btn.disabled = true; btn.textContent = '들어가는 중…';
      Sync.login(id, pw).then(function (j) {
        btn.disabled = false; btn.textContent = '들어가기';
        if (!j.ok) {
          var m = j.message || '들어갈 수 없습니다';
          U_.$('#lgErr').textContent = m;
          return;
        }
        startApp();
      }).catch(function () {
        btn.disabled = false; btn.textContent = '들어가기';
        U_.$('#lgErr').textContent = '서버에 연결하지 못했습니다. 인터넷을 확인해 주세요.';
      });
    }
  }

  function showSignup() {
    gate(
      '<div class="field"><label>아이디</label><input class="input" id="sgId" placeholder="영문·숫자 4자 이상"></div>' +
      '<div class="field"><label>비밀번호</label><input class="input" id="sgPw" type="password" placeholder="6자 이상"></div>' +
      '<div class="field"><label>비밀번호 확인</label><input class="input" id="sgPw2" type="password"></div>' +
      '<div class="field"><label>이름</label><input class="input" id="sgName" placeholder="이름"></div>' +
      '<div class="field"><label>소속 (선택)</label><input class="input" id="sgOrg" placeholder="예: 덕신교회"></div>' +
      '<div class="err" id="sgErr"></div>' +
      '<button class="btn block" id="sgGo">가입 신청</button>' +
      '<div class="center mt14"><button class="linkbtn" id="sgBack">‹ 돌아가기</button></div>' +
      '<p class="tiny muted mt14">가입을 신청하면 관리자(교회)가 승인한 뒤에 사용할 수 있습니다.</p>'
    );
    U_.$('#sgBack').onclick = function () { showLogin(); };
    U_.$('#sgGo').onclick = function () {
      var o = {
        id: U_.$('#sgId').value.trim(), pw: U_.$('#sgPw').value,
        name: U_.$('#sgName').value.trim(), org: U_.$('#sgOrg').value.trim()
      };
      var e = U_.$('#sgErr');
      if (o.id.length < 4) return e.textContent = '아이디는 4자 이상으로 해 주세요';
      if (o.pw.length < 6) return e.textContent = '비밀번호는 6자 이상으로 해 주세요';
      if (o.pw !== U_.$('#sgPw2').value) return e.textContent = '비밀번호가 서로 다릅니다';
      if (!o.name) return e.textContent = '이름을 넣어 주세요';
      var b = U_.$('#sgGo'); b.disabled = true; b.textContent = '보내는 중…';
      Sync.signup(o).then(function (j) {
        b.disabled = false; b.textContent = '가입 신청';
        if (j.ok) {
          gate('<div class="center"><div style="font-size:40px">📨</div><h3>가입 신청을 보냈습니다</h3>' +
            '<p class="small muted">관리자가 승인하면 들어갈 수 있습니다.<br>승인 뒤 아래에서 로그인하세요.</p>' +
            '<button class="btn block mt14" id="okBack">로그인 화면으로</button></div>');
          U_.$('#okBack').onclick = function () { showLogin('승인되었으면 다시 로그인해 주세요'); };
        } else e.textContent = j.message || '신청하지 못했습니다';
      }).catch(function () { b.disabled = false; b.textContent = '가입 신청'; e.textContent = '서버에 연결하지 못했습니다'; });
    };
  }

  /* ── 앱 시작 ────────────────────────────────────────────────────────── */
  function startApp() {
    U_.$('#gate').hidden = true;
    U_.$('#app').hidden = false;
    var tb = U_.$('#tabbar');
    if (tb) tb.hidden = false;
    loadUserVersions().then(function () {
      route();
      pullNow(true);
      startPullTimer();
      if (window.Share) setTimeout(function () { Share.resumePendingCopy(); }, 300);
    });
  }

  function onNeedLogin(msg) {
    stopPullTimer();
    showLogin(msg || '다시 로그인해 주세요');
  }

  function loadUserVersions() {
    return Versions.all().then(function (l) {
      userVersions = (l || []).filter(function (v) { return v; });
      return userVersions;
    });
  }

  /* ── 동기화 ─────────────────────────────────────────────────────────── */
  function pullNow(first) {
    if (pulling || !Sync.token()) return Promise.resolve(false);
    pulling = true;
    var tookStudy = false;
    return Sync.pull(0).then(function (j) {
      pulling = false;
      if (!j.ok) { markSettingsPulled(); return false; }
      var groups = {};
      (j.docs || []).forEach(function (d) {
        (groups[d.kind] = groups[d.kind] || []).push(d);
      });
      return Promise.all([
        groups.note ? Notes.applyRemote(groups.note) : null,
        groups.mark ? Marks.applyRemote(groups.mark) : null,
        groups.hymn ? Hymn.applyRemote(groups.hymn) : null,
        groups.version ? applyVersions(groups.version) : null
      ]).then(function () {
        if (groups.setting) {
          var doc = null;
          groups.setting.forEach(function (d) { if (d.id === 'main' && !d.deleted) doc = d.doc; });
          if (doc) {
            /* 서버 값이 더 새로우면 설정 반영(테마·글자 크기는 처음 동기화 때는 그대로 둔다) */
            if (!first) {
              if (doc.theme) S.theme = doc.theme;
              if (doc.readerSize) S.readerSize = doc.readerSize;
            }
            /* 학습 기록(퀴즈 점수·큐티 아멘)은 날짜별로 합친다
               — 새 기기에서 빈 기록을 서버에 덮어쓰지 않고, 두 기기 기록을 잃지 않는다 */
            if (doc.study) {
              var mg = mergeStudy(S.study, doc.study);
              if (mg.changed) {
                S.study = mg.value;
                tookStudy = true;
                try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) {}
              }
            }
            applyTheme();
            document.documentElement.style.setProperty('--reader', S.readerSize + 'px');
          }
        }
        if (j.user) { Sync.setUser(j.user); }
        setSyncBadge(true);
        /* 서버 기록을 받아 합쳤으면 이 기기 기준으로 다시 올려 둔다(두 기기가 같아지게) */
        if (tookStudy) { try { Sync.save('setting', 'main', S); } catch (e) {} }
        markSettingsPulled();
        if (first) route();
        return true;
      });
    }).catch(function () { pulling = false; setSyncBadge(false); markSettingsPulled(); return false; });
  }

  function applyVersions(docs) {    var pend = docs.filter(function (d) { return !d.deleted; }).map(function (d) {
      return Versions.list().then(function (l) {
        if (l.some(function (m) { return m.id === d.id; })) return null;
        var meta = d.doc;
        l.push({ id: d.id, name: meta.name, abbr: meta.abbr, at: meta.at, stats: meta.stats, kind: meta.kind, remoteOnly: true });
        return Versions.list; /* 목록만 남기고 본문은 기기에 없다 */
      });
    });
    return Promise.all(pend).then(function () { return loadUserVersions(); });
  }

  function startPullTimer() {
    stopPullTimer();
    pullTimer = setInterval(function () {
      if (document.hidden) return;
      pullNow(false);
      Sync.flush();
    }, 90000);
  }
  function stopPullTimer() { if (pullTimer) { clearInterval(pullTimer); pullTimer = null; } }

  function onSynced(n) { setSyncBadge(true); }
  function setSyncBadge(ok) {
    var e = document.querySelector('#syncDot');
    if (e) {
      e.textContent = ok ? '●' : '○';
      e.style.color = ok ? '#2f855a' : '#b7791f';
    }
  }

  /* ── 화면 이동 ──────────────────────────────────────────────────────── */
  function route() {
    if (!Sync.token()) { if (U_.$('#gate').hidden) showLogin(); return; }
    if (U_.$('#app').hidden) { U_.$('#gate').hidden = true; U_.$('#app').hidden = false; }
    var h = location.hash.replace(/^#\/?/, '');
    var parts = h.split('/').filter(function (x) { return x !== ''; });
    var name = parts[0] || 'read';
    setActs('');
    U_.$('#btnBack').hidden = true;
    var tbar = U_.$('#tabbar');
    if (tbar) tbar.hidden = false;
    if (TABS.indexOf(name) >= 0) setTab(name);

    if (name === 'read') {
      var bk = parts[1] || (S.lastRef || 'GEN.1').split('.')[0];
      var ch = parts[2] || (S.lastRef || 'GEN.1').split('.')[1] || 1;
      Reader.open(bk, ch);
    } else if (name === 'search') {
      Reader.searchView();
    } else if (name === 'note') {
      if (parts[1]) Notes.openEditor(parts[1]);
      else Notes.listView();
    } else if (name === 'share') {
      if (parts[1] && window.Share) { Share.viewer(parts[1]); return; }
      Notes.listView();
    } else if (name === 'hymn') {
      if (parts[1]) Hymn.detail(+parts[1]);
      else Hymn.listView();
    } else if (name === 'marks') {
      marksView();
    } else if (name === 'study') {
      if (window.Study) Study.render(parts[1]);
      else Reader.open('GEN', 1);
    } else if (name === 'set') {
      setView();
    } else if (name === 'versions') {
      versionsView();
    } else if (name === 'worship') {
      Extras.worshipView();
    } else if (name === 'admin') {
      adminView();
    } else if (name === 'card') {
      Extras.verseCard({ book: Reader.S.book, ch: Reader.S.ch, v1: 1, v2: 3 });
    } else {
      Reader.open('GEN', 1);
    }
    scrollTop(0);
  }

  function setTab(t) {
    curTab = t;
    U_.$$('.tab').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-tab') === t); });
  }

  /* ── 내 기록 ────────────────────────────────────────────────────────── */
  function marksView() {
    setTitle('내 기록');
    var v = U_.$('#view');
    v.innerHTML = '<div class="wrap"><div class="stat" id="stat"></div>' +
      '<div class="chips mt14" id="mkFilter">' +
      '<span class="chip on" data-f="all">전체</span><span class="chip" data-f="mark">🔖 북마크</span>' +
      '<span class="chip" data-f="hl">🖍️ 형광펜</span><span class="chip" data-f="memo">📝 메모</span></div>' +
      '<div class="list" id="mkList"><div class="li muted small">불러오는 중…</div></div></div>';
    Promise.all([Marks.list('all'), Notes.list()]).then(function (r) {
      var marks = r[0] || [], notes = r[1] || [];
      var nm = marks.filter(function (m) { return m.mark; }).length;
      var nh = marks.filter(function (m) { return m.hl; }).length;
      U_.$('#stat').innerHTML =
        '<div><b>' + notes.length + '</b><span>설교노트</span></div>' +
        '<div><b>' + nm + '</b><span>북마크</span></div>' +
        '<div><b>' + nh + '</b><span>형광펜</span></div>';
      drawMarks(marks, 'all');
      U_.$$('#mkFilter .chip').forEach(function (c) {
        c.onclick = function () {
          U_.$$('#mkFilter .chip').forEach(function (x) { x.classList.remove('on'); });
          c.classList.add('on');
          drawMarks(marks, c.getAttribute('data-f'));
        };
      });
      /* 최근 설교노트 */
      if (notes.length) {
        var box = U_.$('#mkList');
        box.insertAdjacentHTML('afterend',
          '<h4 style="margin:16px 2px 6px;font-size:13px;color:var(--muted)">최근 설교노트</h4>' +
          '<div class="list">' + notes.slice(0, 5).map(function (n) {
            return '<div class="li note-card" data-note="' + n.id + '"><div class="t"><b>' + U_.esc(n.title || '(제목 없음)') + '</b>' +
              '<span>' + U_.esc(U_.fmtDate(n.date)) + (n.preacher ? ' · ' + U_.esc(n.preacher) : '') + '</span></div><span class="muted">›</span></div>';
          }).join('') + '</div>');
        U_.$$('[data-note]').forEach(function (el) {
          el.onclick = function () { Notes.openEditor(el.getAttribute('data-note')); };
        });
      }
    });
  }

  function drawMarks(marks, filter) {
    var list = U_.$('#mkList');
    if (!list) return;
    var arr = marks.filter(function (m) {
      if (filter === 'all') return true;
      if (filter === 'mark') return m.mark;
      if (filter === 'hl') return m.hl;
      if (filter === 'memo') return (m.memo || '').trim();
      return true;
    });
    if (!arr.length) { list.innerHTML = '<div class="li muted">아직 담은 구절이 없습니다. 읽다가 절을 눌러 담아 보세요.</div>'; return; }
    list.innerHTML = arr.map(function (m) {
      return '<div class="mark-item" data-b="' + m.book + '" data-c="' + m.ch + '" data-v="' + m.v + '">' +
        '<div class="row"><b style="color:var(--brand);font-size:13px">' + U_.esc(U_.bookById(m.book).kr) + ' ' + m.ch + ':' + m.v + '</b>' +
        '<span class="grow"></span>' +
        (m.mark ? '<span>🔖</span>' : '') +
        (m.hl ? '<span style="display:inline-block;width:11px;height:11px;border-radius:50%;background:' +
          ['#ffe45a', '#8ce08c', '#ffafbe', '#96c8ff', '#cdaaff'][m.hl - 1] + '"></span>' : '') + '</div>' +
        (m.memo ? '<div class="small" style="margin-top:3px;color:var(--ink-2)">' + U_.esc(m.memo) + '</div>' : '') +
        '</div>';
    }).join('');
    U_.$$('.mark-item', list).forEach(function (el) {
      el.onclick = function () {
        go('#/read/' + el.getAttribute('data-b') + '/' + el.getAttribute('data-c'));
        setTimeout(function () { Reader.S.focus = { v1: +el.getAttribute('data-v'), v2: +el.getAttribute('data-v') }; Reader.render(); }, 60);
      };
    });
  }

  /* ── 설정 ───────────────────────────────────────────────────────────── */
  function setView() {
    setTitle('설정');
    var u = Sync.user() || {};
    var v = U_.$('#view');
    var pending = Sync.pending();
    v.innerHTML = '<div class="wrap">' +
      '<div class="card"><div class="row"><div style="font-size:34px">👤</div><div class="grow">' +
      '<b style="font-size:16px">' + U_.esc(u.name || u.id || '') + '</b>' +
      '<div class="small muted">' + U_.esc(u.id || '') + (u.role === 'admin' ? ' · 관리자' : '') +
      (u.org ? ' · ' + U_.esc(u.org) : '') + '</div></div>' +
      '<span id="syncDot" style="font-size:18px">●</span></div>' +
      '<div class="small muted mt8">마지막 동기화 ' + (Sync.lastSync() ? U_.fmtTime(new Date(Sync.lastSync()).toISOString()) : '—') +
      (pending ? ' · 보낼 것 ' + pending + '개' : '') + '</div>' +
      '<div class="row mt8" style="gap:8px"><button class="btn sm ghost grow" id="stSync">지금 동기화</button>' +
      '<button class="btn sm line grow" id="stPw">비밀번호 바꾸기</button></div></div>' +

      '<div class="card"><h3>보기</h3>' +
      '<div class="field"><label>테마</label><div class="chips" id="stTheme">' +
      [['cream', '크림'], ['light', '밝게'], ['sepia', '종이(세피아)'], ['dark', '어둡게']].map(function (t) {
        return '<span class="chip' + (S.theme === t[0] ? ' on' : '') + '" data-t="' + t[0] + '">' + t[1] + '</span>';
      }).join('') + '</div></div>' +
      '<div class="field"><label>본문 글자 크기 <span id="stSizeV" class="muted">' + S.readerSize + 'px</span></label>' +
      '<input type="range" id="stSize" min="13" max="46" value="' + S.readerSize + '" style="width:100%;accent-color:var(--brand)"></div>' +
      '<div class="field"><label>필기 배경지</label><div class="chips" id="stBg">' +
      [['line', '줄노트'], ['blank', '무지'], ['grid', '모눈'], ['cornell', '코넬']].map(function (t) {
        return '<span class="chip' + (S.noteBg === t[0] ? ' on' : '') + '" data-b="' + t[0] + '">' + t[1] + '</span>';
      }).join('') + '</div></div>' +
      '<div class="row"><div class="grow"><b class="small">펜 전용 모드</b>' +
      '<div class="tiny muted">켜면 S펜·스타일러스로만 그려지고 손가락은 화면을 넘깁니다</div></div>' +
      '<button class="chip' + (S.penOnly ? ' on' : '') + '" id="stPen">' + (S.penOnly ? '켜짐' : '꺼짐') + '</button></div>' +
      '</div>' +

      '<div class="card"><h3>역본</h3>' +
      '<div class="small muted">기본: 개역개정 · 새한글성경. 내 역본을 더하면 비교와 찾기에도 바로 나옵니다.</div>' +
      '<div class="list" style="margin-top:8px;box-shadow:none">' +
      '<div class="li"><div class="t"><b>개역개정</b><span>대한성서공회 1998</span></div></div>' +
      '<div class="li"><div class="t"><b>새한글성경</b><span>대한성서공회 2024</span></div></div>' +
      userVersions.map(function (x) {
        return '<div class="li"><div class="t"><b>' + U_.esc(x.name) + '</b><span>' +
          (x.stats ? x.stats.books + '권 · ' + x.stats.verses.toLocaleString() + '절' : '내 역본') +
          (x.remoteOnly ? ' · 다른 기기에 있음' : '') + '</span></div></div>';
      }).join('') + '</div>' +
      '<button class="btn ghost block mt8" id="stVer">역본 추가·관리</button></div>' +

      '<div class="card"><h3>예배</h3>' +
      '<button class="btn ghost block" id="stWorship">예배 자료 (사도신경·주기도문·교독문)</button>' +
      '<button class="btn ghost block mt8" id="stCard">말씀 카드 만들기</button></div>' +

      '<div class="card"><h3>설교 도구</h3>' +
      '<div class="small muted" style="line-height:1.65">설교노트 위의 <b>🎙️ 녹음·받아쓰기</b> · <b>✨ 핵심 정리</b> · <b>🔗 공유</b> · <b>✍️ 손글씨</b> 단추로 씁니다.<br>' +
      '· 받아쓰기는 브라우저(크롬)나 앱의 음성인식을 그대로 써서 <b>돈이 들지 않습니다</b>.<br>' +
      '· <b>📝 받아쓰기 → 노트</b> — 확정된 말은 <b>설교 텍스트 노트</b> 칸에 바로 들어가고, ‘글 자동 입력’을 끈 말은 <b>📝 노트에 넣기</b>로 붙입니다.<br>' +
      '· <b>✋ 이동 · ▲▼</b> — 손글씨 중에도 ✋ 이동이나 두 손가락으로 위아래로 넘기고, <b>＋ 새 페이지 추가</b>로 쪽을 더합니다.<br>' +
      '· <b>🔖 북마크</b> — 녹음·재생 중 1탭으로 그 위치(03:15)와 한 줄 메모를 찍고, 누르면 그 위치로 갑니다.<br>' +
      '· <b>✍️ 교정 · ¶ 문단</b> — 받아쓰기에서 틀린 신앙 용어(하나 님→하나님 등)를 고치고 문단을 나눕니다.<br>' +
      '· <b>✨ AI 정리</b> — 프롬프트를 복사해 ChatGPT·Gemini 무료 웹에 붙여넣거나, 아래 키를 넣으면 앱 안에서 바로 정리합니다.<br>' +
      '· 녹음 파일은 <b>이 기기에만</b> 저장되고(구글 시트에는 올리지 않음), 구절·글·필기만 암호화되어 동기화됩니다.<br>' +
      '· 공유는 <b>내가 켠 노트만</b> 링크로 열리고, 끄면 바로 지워집니다.</div></div>' +

      '<div class="card"><h3>✨ AI 정리 (Gemini 무료 키)</h3>' +
      '<div class="small muted" style="line-height:1.6">키를 넣으면 <b>✨ 핵심 정리 → ✨ AI 정리</b> 가 설교 <b>제목·본문·대지·핵심 적용·기도 제목</b>을 앱 안에서 바로 만듭니다.<br>' +
      'AI 스튜디오에서 새로 발급되는 <b>AQ.…</b> 키와 예전 <b>AIza…</b> 키 모두 됩니다.<br>' +
      '키는 <b>이 기기 브라우저에만</b> 저장되고, 코드·서버·공유 링크에는 들어가지 않습니다.</div>' +
      '<div class="field" style="margin-top:8px"><label>Google Gemini API 키</label>' +
      '<input class="input" id="stGem" type="password" autocomplete="off" spellcheck="false" placeholder="' + U_.esc(Clova.KEY_HINT) + '" value="' + U_.esc(g.Clova ? Clova.getKey() : '') + '"></div>' +
      '<div class="row" style="gap:8px"><button class="btn sm grow" id="stGemSave">키 저장</button>' +
      '<button class="btn sm line" id="stGemDel">지우기</button></div>' +
      '<div class="tiny muted mt8" id="stGemMsg">' + (g.Clova && Clova.hasKey() ? '저장됨: ' + U_.esc(Clova.maskKey()) : '아직 키가 없습니다 — 없이도 무료 웹 보내기는 그대로 됩니다') + '</div>' +
      '<a class="linkbtn tiny" id="stGemHelp" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener" style="margin-top:6px">🔑 무료 키 발급 (aistudio.google.com/apikey)</a>' +
      '<div class="tiny muted" style="margin-top:4px">구글 AI 스튜디오 <b>무료 등급</b>으로 개인 사용할 수 있습니다. 무료 한도가 넘으면 잠시 뒤·다음 날 다시 됩니다.</div></div>' +

      (Sync.isAdmin() ? '<div class="card"><h3>관리자</h3>' +
        '<button class="btn ghost block" id="stAdmin">가입 승인 · 사용자 관리</button></div>' : '') +

      '<div class="card"><h3>앱</h3>' +
      '<a class="btn ghost block" href="../apk/bible-plus-1.0.0.apk" download="덕신-성경통독노트-1.0.0.apk">📱 안드로이드 앱(APK) 내려받기</a>' +
      '<div class="small muted mt8">덕신 성경통독노트 v' + APP_VERSION + ' · 덕신교회<br>' +
      '본문: 대한성서공회 개역개정(1998)·새한글성경(2024)<br>' +
      '내장 반주: Open Hymnal Project(퍼블릭 도메인) 곡조</div>' +
      '<button class="btn line block mt8" id="stLogout">로그아웃</button></div>' +
      '</div>';

    U_.$('#stSync').onclick = function () { pullNow(false).then(function () { Sync.flush(); U_.toast('동기화했습니다'); }); };
    U_.$('#stPw').onclick = changePwSheet;
    U_.$$('#stTheme .chip').forEach(function (c) {
      c.onclick = function () {
        saveSettings('theme', c.getAttribute('data-t'));
        U_.$$('#stTheme .chip').forEach(function (x) { x.classList.toggle('on', x === c); });
      };
    });
    U_.$('#stSize').oninput = function () {
      S.readerSize = +this.value;
      U_.$('#stSizeV').textContent = this.value + 'px';
      document.documentElement.style.setProperty('--reader', S.readerSize + 'px');
      saveSettings();
    };
    U_.$$('#stBg .chip').forEach(function (c) {
      c.onclick = function () {
        saveSettings('noteBg', c.getAttribute('data-b'));
        U_.$$('#stBg .chip').forEach(function (x) { x.classList.toggle('on', x === c); });
      };
    });
    U_.$('#stPen').onclick = function () {
      saveSettings('penOnly', !S.penOnly);
      this.classList.toggle('on', S.penOnly);
      this.textContent = S.penOnly ? '켜짐' : '꺼짐';
    };
    if (U_.$('#stGemSave')) {
      U_.$('#stGemSave').onclick = function () {
        var v = Clova.normKey(U_.$('#stGem').value || '');
        if (!v) { U_.toast('키를 붙여넣어 주세요'); return; }
        if (!Clova.looksLikeKey(v)) { U_.toast('키 모양이 아닙니다. AQ.… 또는 AIza… 로 시작하는 값을 넣어 주세요'); return; }
        Clova.setKey(v);
        U_.$('#stGem').value = Clova.getKey();
        U_.$('#stGemMsg').textContent = '저장됨: ' + Clova.maskKey() + ' · 이 기기에만 저장됩니다';
        U_.toast('Gemini 키를 이 기기에 저장했습니다');
      };
      U_.$('#stGemDel').onclick = function () {
        Clova.setKey('');
        U_.$('#stGem').value = '';
        U_.$('#stGemMsg').textContent = '키를 지웠습니다 — 무료 웹 보내기는 그대로 쓸 수 있습니다';
      };
    }
    U_.$('#stVer').onclick = function () { go('#/versions'); };
    U_.$('#stWorship').onclick = function () { go('#/worship'); };
    U_.$('#stCard').onclick = function () { go('#/card'); };
    if (U_.$('#stAdmin')) U_.$('#stAdmin').onclick = function () { go('#/admin'); };
    U_.$('#stLogout').onclick = function () {
      if (!confirm('로그아웃할까요? 이 기기에 저장된 기록은 그대로 남습니다.')) return;
      Sync.logout(); stopPullTimer();
      showLogin();
    };
    setSyncBadge(true);
  }

  function changePwSheet() {
    var b = U_.sheet('<h3>비밀번호 바꾸기</h3>' +
      '<div class="field"><label>지금 비밀번호</label><input class="input" id="pw0" type="password"></div>' +
      '<div class="field"><label>새 비밀번호</label><input class="input" id="pw1" type="password"></div>' +
      '<div class="field"><label>새 비밀번호 확인</label><input class="input" id="pw2" type="password"></div>' +
      '<div class="err" id="pwErr"></div><button class="btn block" id="pwGo">바꾸기</button>');
    U_.$('#pwGo', b).onclick = function () {
      var a = U_.$('#pw0', b).value, n = U_.$('#pw1', b).value;
      if (n.length < 6) return U_.$('#pwErr', b).textContent = '새 비밀번호는 6자 이상';
      if (n !== U_.$('#pw2', b).value) return U_.$('#pwErr', b).textContent = '새 비밀번호가 서로 다릅니다';
      Sync.changePw(a, n).then(function (j) {
        if (j.ok) { U_.closeSheet(); U_.toast('비밀번호를 바꿨습니다'); }
        else U_.$('#pwErr', b).textContent = j.message || '바꾸지 못했습니다';
      });
    };
  }

  /* ── 관리자 ─────────────────────────────────────────────────────────── */
  function adminView() {
    setTitle('관리자');
    var v = U_.$('#view');
    v.innerHTML = '<div class="wrap"><div class="chips" id="adTabs">' +
      '<span class="chip on" data-t="wait">가입 승인</span><span class="chip" data-t="users">사용자</span>' +
      '<span class="chip" data-t="log">보안 기록</span></div><div id="adBody"><div class="muted small">불러오는 중…</div></div></div>';
    var body = U_.$('#adBody');
    U_.$$('#adTabs .chip').forEach(function (c) {
      c.onclick = function () {
        U_.$$('#adTabs .chip').forEach(function (x) { x.classList.remove('on'); });
        c.classList.add('on');
        renderAd(c.getAttribute('data-t'));
      };
    });
    function renderAd(t) {
      if (t === 'log') {
        Sync.adminLog().then(function (j) {
          var arr = (j.ok && j.log) || [];
          body.innerHTML = '<div class="list">' + (arr.length ? arr.map(function (l) {
            return '<div class="li"><div class="t"><b>' + U_.esc(l.at || '') + ' · ' + U_.esc(l.what || '') + '</b>' +
              '<span>' + U_.esc(l.id || '') + ' ' + U_.esc(l.note || '') + '</span></div></div>';
          }).join('') : '<div class="li muted">기록이 없습니다</div>') + '</div>';
        });
        return;
      }
      Sync.adminUsers().then(function (j) {
        if (!j.ok) { body.innerHTML = '<div class="card muted">' + U_.esc(j.message || '불러오지 못했습니다') + '</div>'; return; }
        var users = j.users || [];
        if (t === 'wait') {
          var wait = users.filter(function (u) { return u.status === 'W'; });
          body.innerHTML = wait.length ? '<div class="list">' + wait.map(function (u) {
            return '<div class="li"><div class="t"><b>' + U_.esc(u.name) + ' (' + U_.esc(u.id) + ')</b>' +
              '<span>' + U_.esc(u.org || '') + ' · 신청 ' + U_.esc(U_.fmtTime(u.createdAt)) + '</span></div>' +
              '<button class="btn sm" data-ok="' + U_.esc(u.id) + '">승인</button>' +
              '<button class="btn sm line" data-no="' + U_.esc(u.id) + '">반려</button></div>';
          }).join('') + '</div>' : '<div class="card center muted">승인을 기다리는 신청이 없습니다</div>';
          U_.$$('[data-ok]', body).forEach(function (b) {
            b.onclick = function () {
              Sync.adminDecide(b.getAttribute('data-ok'), true).then(function (r) {
                U_.toast(r.ok ? '승인했습니다' : '실패'); renderAd('wait');
              });
            };
          });
          U_.$$('[data-no]', body).forEach(function (b) {
            b.onclick = function () {
              var why = prompt('반려 사유 (선택)') || '';
              Sync.adminDecide(b.getAttribute('data-no'), false, why).then(function () { renderAd('wait'); });
            };
          });
        } else {
          body.innerHTML = '<div class="list">' + users.map(function (u) {
            return '<div class="li"><div class="t"><b>' + U_.esc(u.name) + ' (' + U_.esc(u.id) + ')' +
              (u.role === 'admin' ? ' 👑' : '') + '</b><span>' + (u.status === 'A' ? '사용 중' : u.status === 'W' ? '승인 대기' : '중지') +
              ' · ' + U_.esc(u.org || '') + ' · ' + U_.esc(U_.fmtTime(u.createdAt)) + '</span></div>' +
              '<button class="btn sm line" data-role="' + U_.esc(u.id) + '">' + (u.role === 'admin' ? '해제' : '관리자') + '</button>' +
              '</div>';
          }).join('') + '</div>';
          U_.$$('[data-role]', body).forEach(function (b) {
            b.onclick = function () {
              var id = b.getAttribute('data-role');
              var u = users.filter(function (x) { return x.id === id; })[0];
              Sync.adminRole(id, u.role === 'admin' ? 'user' : 'admin').then(function (r) {
                if (!r.ok) U_.toast(r.message || '실패'); else renderAd('users');
              });
            };
          });
        }
      });
    }
    renderAd('wait');
  }

  /* ── 내 역본 ────────────────────────────────────────────────────────── */
  function versionsView() {
    setTitle('내 역본');
    var v = U_.$('#view');
    v.innerHTML = '<div class="wrap">' +
      '<div class="card"><h3>역본 파일 더하기</h3>' +
      '<p class="small muted">성경 파일을 올리면 책·장·절을 붙여 내 역본으로 저장합니다. 비교·찾기에 바로 나옵니다.</p>' +
      '<div class="row wrap" style="gap:6px;margin:8px 0">' +
      ['.txt', '.csv', '.tsv', '.json', '.xml', '.xlsx', '.sqlite'].map(function (x) { return '<span class="chip">' + x + '</span>'; }).join('') +
      '</div><input type="file" id="vf" hidden>' +
      '<button class="btn block" id="vUp">파일 올리기</button></div>' +
      '<div id="vList"></div></div>';
    U_.$('#vUp').onclick = function () { U_.$('#vf').click(); };
    U_.$('#vf').onchange = function () {
      var f = this.files && this.files[0];
      if (!f) return;
      importVersion(f);
      this.value = '';
    };
    drawVersions();
  }

  function drawVersions() {
    var box = U_.$('#vList');
    if (!box) return;
    Versions.all().then(function (l) {
      userVersions = (l || []).filter(function (x) { return x; });
      box.innerHTML = l.length ? '<div class="list">' + l.map(function (x) {
        return '<div class="li"><div class="t"><b>' + U_.esc(x.name) + ' <span class="tiny muted">' + U_.esc(x.abbr || '') + '</span></b>' +
          '<span>' + (x.stats ? x.stats.books + '권 · ' + x.stats.chapters + '장 · ' + x.stats.verses.toLocaleString() + '절' : '') +
          (x.remoteOnly ? ' · 다른 기기에만 있음' : '') + '</span></div>' +
          '<button class="linkbtn" data-ex="' + x.id + '">내보내기</button>' +
          '<button class="linkbtn" data-del="' + x.id + '">삭제</button></div>';
      }).join('') + '</div>' : '<div class="card muted center">아직 더한 역본이 없습니다</div>';
      U_.$$('[data-del]', box).forEach(function (b) {
        b.onclick = function () {
          if (!confirm('이 역본을 지울까요?')) return;
          Versions.remove(b.getAttribute('data-del')).then(function () { drawVersions(); });
        };
      });
      U_.$$('[data-ex]', box).forEach(function (b) {
        b.onclick = function () {
          Versions.exportJson(b.getAttribute('data-ex')).then(function (blob) {
            var a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = '역본.json';
            a.click();
            setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
          });
        };
      });
    });
  }

  function importVersion(file) {
    var box = U_.$('#vList');
    if (box) box.innerHTML = '<div class="card center"><div class="muted">' + U_.esc(file.name) + ' 읽는 중…</div>' +
      '<div class="small muted mt8">엑셀·SQLite 는 처음 한 번 준비 파일을 받아 옵니다(인터넷 필요)</div></div>';
    Versions.readFile(file).then(function (res) {
      var go = res.books ? Promise.resolve(res.books) : res.later();
      return go.then(function (books) {
        books = Versions.cleanup(books || {});
        var st = Versions.stats(books);
        if (!st.books) { U_.toast('책·장·절을 알아보지 못했습니다'); drawVersions(); return; }
        var sample = st.sample;
        var b = U_.sheet('<h3>역본 확인</h3>' +
          '<div class="card" style="box-shadow:none;padding:0">' +
          '<div class="small">책 <b>' + st.books + '</b>권 · 장 <b>' + st.chapters + '</b> · 절 <b>' + st.verses.toLocaleString() + '</b></div>' +
          '<div class="small muted mt8">' + (st.first ? U_.bookById(st.first).kr : '') + ' ~ ' + (st.last ? U_.bookById(st.last).kr : '') + '</div>' +
          (sample ? '<div class="verse-box mt8">' + U_.esc(U_.bookById(sample.book).kr) + ' ' + sample.ch + ':' + sample.v + ' — ' + U_.esc(sample.text) + '</div>' : '') +
          '</div>' +
          '<div class="field mt8"><label>역본 이름</label><input class="input" id="vnName" value="' + U_.esc(file.name.replace(/\.[a-z0-9]+$/i, '')) + '"></div>' +
          '<div class="field"><label>약칭 (비교 화면에 표시)</label><input class="input" id="vnAbbr" value="' + U_.esc(file.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 4)) + '"></div>' +
          '<button class="btn block" id="vnSave">이대로 저장</button>');
        U_.$('#vnSave', b).onclick = function () {
          var name = U_.$('#vnName', b).value.trim() || '내 역본';
          var abbr = U_.$('#vnAbbr', b).value.trim() || name.slice(0, 4);
          Versions.add({ name: name, abbr: abbr, kind: res.kind }, books).then(function () {
            U_.closeSheet();
            U_.toast('역본을 더했습니다');
            loadUserVersions().then(drawVersions);
          });
        };
      });
    }).catch(function (e) {
      var msg = (e && e.message === 'cdn') ? '준비 파일을 받지 못했습니다. 인터넷을 확인해 주세요.' :
        '이 파일의 책·장·절을 알아보지 못했습니다. 다른 형식으로 내보내 다시 시도해 주세요.';
      U_.toast(msg, 3200);
      drawVersions();
    });
  }

  /* ── 첫 화면 ────────────────────────────────────────────────────────── */
  function boot() {
    loadSettings();
    U_.$('#tabbar').addEventListener('click', function (e) {
      var b = e.target.closest('.tab');
      if (!b) return;
      var t = b.getAttribute('data-tab');
      setTab(t);
      if (t === 'read') go('#/read/' + Reader.S.book + '/' + Reader.S.ch);
      else go('#/' + t);
    });
    U_.$('#btnBack').onclick = function () { history.back(); };
    U_.$('#sheet').addEventListener('click', function (e) {
      if (e.target.id === 'sheet') U_.closeSheet();
    });
    window.addEventListener('hashchange', function () { route(); });
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) { pullNow(false); Sync.flush(); }
    });
    window.addEventListener('online', function () { Sync.flush(); });

    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    }

    /* 공유 링크(?share=코드)는 로그인 없이 바로 연다 */
    var shareCode = window.Share ? Share.queryCode() : '';
    if (shareCode) {
      U_.$('#gate').hidden = true;
      U_.$('#app').hidden = false;
      Share.viewer(shareCode, { public: true });
      return;
    }

    if (Sync.token() && SYNC_URL) {
      startApp();
    } else {
      showLogin();
    }
  }

  g.App = {
    settings: settings, saveSettings: saveSettings, go: go, route: route, setTitle: setTitle,
    setActs: setActs, scrollTop: scrollTop, userVersions: function () { return userVersions; },
    onNeedLogin: onNeedLogin, onSynced: onSynced, onSizeChanged: function () { },
    pullNow: pullNow, reloadVersions: loadUserVersions, showLogin: showLogin,
  };
  document.addEventListener('DOMContentLoaded', boot);
})(window);
