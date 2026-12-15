/* ══════════════════════════════════════════════════════════════════
   덕신교회 성도 관리 — 명부 · 심방 · 기도제목 · 인쇄/내보내기

   · 누르면 바로 저장됩니다(이 기기 → 잠시 뒤 조용히 시트로).
   · 명부는 카드/리스트 두 가지로 보고, 초성·직분·구역·전화번호로 찾습니다.
   · 심방 기록과 기도제목은 성도마다 쌓입니다.
   · A4 명부 인쇄(구역·직분·부서별 묶음)와 엑셀(.xlsx)·CSV 내보내기.
   ══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  /* ── 기본값 ────────────────────────────────────────── */
  var JIKS = ['성도', '집사', '안수집사', '권사', '은퇴권사', '장로', '은퇴장로', '전도사', '강도사', '목사'];
  var GUS = ['1구역', '2구역', '3구역', '4구역', '5구역', '6구역', '7구역', '8구역', '9구역', '10구역'];
  var BUS = ['유치부', '초등부', '청소년부', '청년부', '장년부', '찬양대', '남선교회', '여전도회', '새벽기도'];
  var VISIT_KINDS = ['심방', '전화', '상담', '병원', '생일', '장례', '기타'];

  var LS_DOC = 'members.doc.v1';
  var LS_PREF = 'members.prefs.v1';

  var state = {
    doc: emptyDoc(),
    user: null,
    key: '',
    ready: false,
    q: '', jik: '', gu: '', bu: '',
    view: 'card', sort: 'name',
    tab: 'list', visitTab: 'visit',
    print: { group: 'none', title: '덕신교회 교인 명부', jik: '', gu: '', cols: { no: false, tel: true, birth: false, addr: false, reg: false, bapt: false } }
  };
  var pushTimer = null;

  /* ── 작은 도구 ─────────────────────────────────────── */
  function $(s) { return document.querySelector(s); }
  function $$(s) { return Array.prototype.slice.call(document.querySelectorAll(s)); }
  function esc(t) {
    return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function toast(msg, isErr) {
    var t = $('#toast');
    if (!t) return;
    t.textContent = msg;
    t.className = 'toast show' + (isErr ? ' err' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.className = 'toast' + (isErr ? ' err' : ''); }, 2800);
  }
  function uid() {
    return 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }
  function digits(s) { return String(s == null ? '' : s).replace(/[^0-9]/g, ''); }
  function fmtTel(v) {
    var d = digits(v);
    if (!d) return '';
    if (d.length === 11) return d.slice(0, 3) + '-' + d.slice(3, 7) + '-' + d.slice(7);
    if (d.length === 10) return d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6);
    if (d.length === 8) return d.slice(0, 4) + '-' + d.slice(4);
    if (d.length === 9) return d.slice(0, 2) + '-' + d.slice(2, 5) + '-' + d.slice(5);
    return d;
  }
  var CHO = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
  function choseong(s) {
    var out = '';
    var str = String(s || '');
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c >= 0xAC00 && c <= 0xD7A3) out += CHO[Math.floor((c - 0xAC00) / 588)];
      else out += str.charAt(i);
    }
    return out;
  }
  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function todayKR() {
    var d = new Date();
    return d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일';
  }
  function normDate(v) {
    var s = String(v || '').trim();
    if (!s) return '';
    var m = s.match(/^(\d{4})[.\-/년\s]*(\d{1,2})[.\-/월\s]*(\d{1,2})/);
    if (m) return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
    m = s.match(/^(\d{2})(\d{2})(\d{2})$/);
    if (m) {
      var yy = Number(m[1]);
      var yyyy = yy > 30 ? 1900 + yy : 2000 + yy;
      return yyyy + '-' + m[2] + '-' + m[3];
    }
    m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (m) return m[1] + '-' + m[2] + '-' + m[3];
    return '';
  }
  function ageOf(birth) {
    if (!birth) return '';
    var b = new Date(birth + 'T00:00:00');
    if (isNaN(b.getTime())) return '';
    var n = new Date();
    var a = n.getFullYear() - b.getFullYear();
    var m = n.getMonth() - b.getMonth();
    if (m < 0 || (m === 0 && n.getDate() < b.getDate())) a--;
    return a >= 0 && a < 130 ? a + '세' : '';
  }
  function mdOf(date) {
    if (!date) return '';
    var p = String(date).split('-');
    return p.length === 3 ? Number(p[1]) + '/' + Number(p[2]) : date;
  }

  /* ── 자료 ──────────────────────────────────────────── */
  function emptyDoc() {
    return { v: 1, savedAt: 0, seq: 0, members: [], visits: [], prayers: [] };
  }
  function normalizeDoc(d) {
    var out = emptyDoc();
    if (!d || typeof d !== 'object') return out;
    out.savedAt = Number(d.savedAt) || 0;
    out.seq = Number(d.seq) || 0;
    out.members = (Array.isArray(d.members) ? d.members : []).filter(function (m) { return m && typeof m === 'object' && (m.id || m.name); })
      .map(function (m) {
        return {
          id: m.id || uid(), no: m.no || '', name: String(m.name || '').trim(),
          jik: m.jik || '', gu: m.gu || '', gyo: m.gyo || '', bu: m.bu || '',
          tel: m.tel || '', tel2: m.tel2 || '', birth: m.birth || '', sex: m.sex || '',
          reg: m.reg || '', bapt: m.bapt || '', addr: m.addr || '', fam: m.fam || '',
          car: m.car || '', memo: m.memo || '', u: Number(m.u) || 0, del: !!m.del
        };
      });
    out.visits = (Array.isArray(d.visits) ? d.visits : []).filter(function (v) { return v && (v.id || v.body); })
      .map(function (v) {
        return {
          id: v.id || uid(), mid: v.mid || '', date: v.date || today(), kind: v.kind || '심방',
          who: v.who || '', body: String(v.body || ''), u: Number(v.u) || 0, del: !!v.del
        };
      });
    out.prayers = (Array.isArray(d.prayers) ? d.prayers : []).filter(function (p) { return p && (p.id || p.body); })
      .map(function (p) {
        return {
          id: p.id || uid(), mid: p.mid || '', body: String(p.body || ''),
          date: p.date || today(), done: !!p.done, u: Number(p.u) || 0, del: !!p.del
        };
      });
    return out;
  }
  function members() {
    return (state.doc.members || []).filter(function (m) { return !m.del; });
  }
  function findMember(id) {
    for (var i = 0; i < state.doc.members.length; i++) if (state.doc.members[i].id === id) return state.doc.members[i];
    return null;
  }
  function loadLocal() {
    try {
      var raw = localStorage.getItem(LS_DOC);
      if (raw) state.doc = normalizeDoc(JSON.parse(raw));
    } catch (e) { }
    try {
      var p = JSON.parse(localStorage.getItem(LS_PREF) || '{}') || {};
      if (p.view === 'list' || p.view === 'card') state.view = p.view;
      if (p.sort) state.sort = p.sort;
      if (p.print && typeof p.print === 'object') {
        state.print.group = p.print.group || 'none';
        if (p.print.title) state.print.title = p.print.title;
        if (p.print.cols) state.print.cols = Object.assign(state.print.cols, p.print.cols);
      }
    } catch (e) { }
  }
  function persistLocal() {
    try { localStorage.setItem(LS_DOC, JSON.stringify(state.doc)); } catch (e) { }
  }
  function savePrefs() {
    try {
      localStorage.setItem(LS_PREF, JSON.stringify({ view: state.view, sort: state.sort, print: state.print }));
    } catch (e) { }
  }
  /* 고친 시각을 남기고 → 이 기기에 즉시 저장 → 잠시 뒤 조용히 시트로 */
  function touch() {
    state.doc.savedAt = Date.now();
    persistLocal();
    setSyncBar('저장했습니다 · 교회 시트로 올리는 중…', 'busy');
    schedulePush();
  }
  function schedulePush() {
    clearTimeout(pushTimer);
    pushTimer = setTimeout(function () {
      if (window.MembersSync) window.MembersSync.syncNow();
    }, 900);
  }

  /* 두 기기 자료 합치기 — 같은 id 는 더 최근 것, 지운 것은 그대로 지움 */
  function mergeDoc(local, remote) {
    var out = emptyDoc();
    out.savedAt = Math.max(Number(local.savedAt) || 0, Number(remote.savedAt) || 0);
    out.seq = Math.max(Number(local.seq) || 0, Number(remote.seq) || 0);
    var keys = ['members', 'visits', 'prayers'];
    keys.forEach(function (k) {
      var map = {};
      (remote[k] || []).forEach(function (it) { if (it && it.id) map[it.id] = it; });
      (local[k] || []).forEach(function (it) {
        if (!it || !it.id) return;
        var r = map[it.id];
        if (!r || Number(it.u || 0) >= Number(r.u || 0)) map[it.id] = it;
      });
      var cutoff = Date.now() - 120 * 86400000;
      out[k] = Object.keys(map).map(function (id) { return map[id]; })
        .filter(function (it) { return !(it.del && Number(it.u || 0) < cutoff); });
    });
    return normalizeDoc(out);
  }

  /* ── 검색·정렬 ─────────────────────────────────────── */
  function haystack(m) {
    return [m.name, choseong(m.name), m.jik, m.gu, m.gyo, m.bu, digits(m.tel), digits(m.tel2),
      m.addr, m.fam, m.car, m.no, m.memo].join(' ').toLowerCase();
  }
  function filtered() {
    var q = String(state.q || '').trim().toLowerCase();
    var qd = digits(q);
    var words = q ? q.split(/\s+/) : [];
    var list = members().filter(function (m) {
      if (state.jik && m.jik !== state.jik) return false;
      if (state.gu && m.gu !== state.gu) return false;
      if (state.bu && m.bu !== state.bu) return false;
      if (!q) return true;
      var h = haystack(m);
      if (qd && digits(m.tel).indexOf(qd) >= 0) return true;
      return words.every(function (w) { return h.indexOf(w) >= 0; });
    });
    return sortList(list);
  }
  function byName(a, b) { return String(a.name || '').localeCompare(String(b.name || ''), 'ko'); }
  function sortList(list) {
    var arr = list.slice();
    if (state.sort === 'gu') {
      arr.sort(function (a, b) {
        var g = String(a.gu || '힣').localeCompare(String(b.gu || '힣'), 'ko');
        return g !== 0 ? g : byName(a, b);
      });
    } else if (state.sort === 'jik') {
      arr.sort(function (a, b) {
        var ai = JIKS.indexOf(a.jik), bi = JIKS.indexOf(b.jik);
        if (ai < 0) ai = 99; if (bi < 0) bi = 99;
        return ai !== bi ? ai - bi : byName(a, b);
      });
    } else if (state.sort === 'reg') {
      arr.sort(function (a, b) { return String(b.reg || '').localeCompare(String(a.reg || '')); });
    } else if (state.sort === 'no') {
      arr.sort(function (a, b) {
        var an = Number(digits(a.no)) || 99999, bn = Number(digits(b.no)) || 99999;
        return an !== bn ? an - bn : byName(a, b);
      });
    } else {
      arr.sort(byName);
    }
    return arr;
  }

  /* ── 아바타 색 ─────────────────────────────────────── */
  var AV = ['#2f4a76', '#7a5c2e', '#3f6b52', '#6b3f5a', '#33566b', '#70563f', '#4a4a72', '#5b6b30'];
  function avColor(name) {
    var h = 0;
    var s = String(name || '?');
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 997;
    return AV[h % AV.length];
  }

  /* ── 화면: 명단 ─────────────────────────────────────── */
  function fillSelect(sel, values, keepLabel, current) {
    if (!sel) return;
    var html = '<option value="">' + keepLabel + '</option>' + values.map(function (v) {
      return '<option value="' + esc(v) + '">' + esc(v) + '</option>';
    }).join('');
    sel.innerHTML = html;
    sel.value = current || '';
  }
  function uniq(arr) {
    var seen = {}, out = [];
    arr.forEach(function (v) {
      var k = String(v || '').trim();
      if (!k || seen[k]) return;
      seen[k] = 1; out.push(k);
    });
    return out;
  }
  function renderFilters() {
    var ms = members();
    var jiks = uniq(ms.map(function (m) { return m.jik; }));
    var gus = uniq(ms.map(function (m) { return m.gu; }));
    var bus = uniq(ms.map(function (m) { return m.bu; }));
    jiks.sort(function (a, b) {
      var ai = JIKS.indexOf(a), bi = JIKS.indexOf(b);
      if (ai < 0) ai = 99; if (bi < 0) bi = 99;
      return ai !== bi ? ai - bi : a.localeCompare(b, 'ko');
    });
    gus.sort(function (a, b) { return String(a).localeCompare(String(b), 'ko', { numeric: true }); });
    fillSelect($('#fJik'), jiks, '직분 전체', state.jik);
    fillSelect($('#fGu'), gus, '구역 전체', state.gu);
    fillSelect($('#fBu'), bus, '부서 전체', state.bu);
    fillSelect($('#pJik'), jiks, '전체', state.print.jik);
    fillSelect($('#pGu'), gus, '전체', state.print.gu);
  }
  function badgeGu(m) { return m.gu ? '<span class="pill gu">' + esc(m.gu) + '</span>' : ''; }
  function badgeBu(m) { return m.bu ? '<span class="pill bu">' + esc(m.bu) + '</span>' : ''; }
  function badgeGyo(m) { return m.gyo ? '<span class="pill">' + esc(m.gyo) + '</span>' : ''; }

  function renderList() {
    var list = filtered();
    var all = members().length;
    var box = $('#listBox');
    var empty = $('#listEmpty');
    $('#sumLine').innerHTML = (state.q || state.jik || state.gu || state.bu)
      ? '찾은 <b>' + list.length + '</b>명 <span style="color:#a3a7b1">/ 전체 ' + all + '명</span>'
      : '성도 <b>' + all + '</b>명';
    var sortNames = { name: '이름순', gu: '구역순', jik: '직분순', reg: '최근 등록순', no: '교인번호순' };
    if ($('#sortBtn')) $('#sortBtn').textContent = (sortNames[state.sort] || '이름순') + ' ⌄';
    if (!all) { box.innerHTML = ''; empty.hidden = false; return; }
    empty.hidden = true;
    if (!list.length) {
      box.innerHTML = '';
      empty.hidden = false;
      empty.innerHTML = '<span class="big">🔍</span><b>조건에 맞는 성도가 없습니다</b><br>검색어나 필터를 바꿔 보세요.';
      return;
    }
    if (state.view === 'list') {
      box.className = 'cards';
      box.innerHTML = '<div class="listwrap">' + list.map(function (m) {
        return '<button class="mrow" type="button" data-id="' + esc(m.id) + '">' +
          '<span class="av" style="background:' + avColor(m.name) + '">' + esc(String(m.name || '?').slice(0, 1)) + '</span>' +
          '<span style="min-width:0"><span class="nm">' + esc(m.name) + (m.jik ? ' <span style="font-weight:700;font-size:11.5px;color:#8a6c1f">' + esc(m.jik) + '</span>' : '') + '</span>' +
          '<span class="sub">' + esc([m.gu, m.bu].filter(Boolean).join(' · ') || '구역 미지정') + '</span></span>' +
          '<span class="tel">' + esc(fmtTel(m.tel)) + '</span></button>';
      }).join('') + '</div>';
      return;
    }
    box.className = 'cards';
    box.innerHTML = list.map(function (m) {
      var meta = [];
      if (m.birth) meta.push('생일 ' + mdOf(m.birth));
      if (m.reg) meta.push('등록 ' + String(m.reg).slice(0, 4) + '.' + String(m.reg).slice(5, 7));
      var tel = fmtTel(m.tel);
      return '<article class="mcard" data-id="' + esc(m.id) + '" role="button" tabindex="0">' +
        '<span class="av" style="background:' + avColor(m.name) + '">' + esc(String(m.name || '?').slice(0, 1)) + '</span>' +
        '<div class="mi">' +
          '<div class="nmline"><b>' + esc(m.name) + '</b>' + (m.jik ? '<span class="jik">' + esc(m.jik) + '</span>' : '') + '</div>' +
          '<div class="badges">' + badgeGu(m) + badgeGyo(m) + badgeBu(m) + '</div>' +
          (tel ? '<div class="telline"><a href="tel:' + esc(digits(m.tel)) + '" data-stop="1">' + esc(tel) + '</a>' +
            '<a class="smsA" href="sms:' + esc(digits(m.tel)) + '" data-stop="1">문자</a></div>' : '') +
          (meta.length ? '<div class="meta">' + esc(meta.join(' · ')) + '</div>' : '') +
        '</div>' +
      '</article>';
    }).join('');
  }

  /* ── 화면: 심방 · 기도 ─────────────────────────────── */
  function memberName(id) {
    var m = findMember(id);
    return m ? m.name : '(지운 성도)';
  }
  function renderVisit() {
    var isVisit = state.visitTab === 'visit';
    $$('#visitTabs button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-vt') === state.visitTab); });
    var box = $('#visitBox');
    if (isVisit) {
      var vs = state.doc.visits.filter(function (v) { return !v.del; })
        .sort(function (a, b) { return String(b.date).localeCompare(String(a.date)) || (b.u || 0) - (a.u || 0); });
      $('#visitSum').innerHTML = '심방·상담 기록 <b>' + vs.length + '</b>건';
      if (!vs.length) {
        box.innerHTML = '<div class="empty"><span class="big">📖</span><b>아직 심방 기록이 없습니다</b><br>성도 카드를 열고 <b>심방 기록</b>을 누르면<br>그날 나눈 이야기를 남길 수 있습니다.</div>';
        return;
      }
      box.innerHTML = vs.map(function (v) {
        return '<div class="vitem">' +
          '<div class="vh"><b>' + esc(memberName(v.mid)) + '</b>' +
          '<span class="pill">' + esc(v.kind || '심방') + '</span>' +
          (v.who ? '<span class="pill">' + esc(v.who) + '</span>' : '') +
          '<span class="when">' + esc(v.date) + '</span></div>' +
          '<div class="vb">' + esc(v.body) + '</div>' +
          '<div class="va"><button class="btn xs line" type="button" data-openmember="' + esc(v.mid) + '">성도 카드</button>' +
          '<button class="btn xs danger" type="button" data-delvisit="' + esc(v.id) + '">지우기</button></div>' +
          '</div>';
      }).join('');
      return;
    }
    var ps = state.doc.prayers.filter(function (p) { return !p.del; })
      .sort(function (a, b) { return (a.done === b.done ? 0 : (a.done ? 1 : -1)) || String(b.date).localeCompare(String(a.date)); });
    $('#visitSum').innerHTML = '기도제목 <b>' + ps.length + '</b>개 · 남은 기도 <b>' + ps.filter(function (p) { return !p.done; }).length + '</b>';
    if (!ps.length) {
      box.innerHTML = '<div class="empty"><span class="big">🙏</span><b>기도제목이 없습니다</b><br>성도 카드에서 <b>기도제목</b>을 눌러 남겨 보세요.<br>기도가 응답되면 체크해 두면 됩니다.</div>';
      return;
    }
    box.innerHTML = ps.map(function (p) {
      return '<div class="pray' + (p.done ? ' done' : '') + '">' +
        '<button class="cb" type="button" data-togpray="' + esc(p.id) + '" aria-label="응답 표시">✓</button>' +
        '<div class="pbody">' +
          (p.mid ? '<div class="pwho">' + esc(memberName(p.mid)) + '</div>' : '') +
          '<div class="ptxt">' + esc(p.body) + '</div>' +
          '<div class="pmeta">' + esc(p.date) + (p.done ? ' · 응답 감사' : '') + '</div>' +
        '</div>' +
        '<button class="btn xs danger" type="button" data-delpray="' + esc(p.id) + '">✕</button>' +
      '</div>';
    }).join('');
  }

  /* ── 화면: 설정 ─────────────────────────────────────── */
  function renderSet() {
    if (state.user) {
      $('#setId').textContent = state.user.id;
      $('#setName').textContent = state.user.name || state.user.id;
      $('#setRole').textContent = (state.user.role === 'admin' ? '관리자' : '사용자') + ' · 로그인됨';
      $('#btnMe').textContent = String(state.user.name || state.user.id).slice(0, 1);
    }
    var at = window.MembersSync ? window.MembersSync.lastAt() : 0;
    $('#setSyncAt').textContent = at ? '마지막 ' + window.MembersSync.agoText(at) : '아직 맞추지 않음';
    var n = members().length;
    $('#setCount').textContent = '성도 ' + n + '명 · 심방 ' + state.doc.visits.filter(function (v) { return !v.del; }).length +
      ' · 기도 ' + state.doc.prayers.filter(function (p) { return !p.del; }).length;
    var sw = $('#swAuto');
    sw.classList.toggle('on', !!(window.MembersSync && window.MembersSync.isAuto()));
    sw.setAttribute('aria-checked', sw.classList.contains('on') ? 'true' : 'false');
    var custom = window.MembersSync ? window.MembersSync.getCustomKey() : '';
    if (document.activeElement !== $('#syncKey')) $('#syncKey').value = custom;
    $('#syncKey').placeholder = custom ? '교회 공용 열쇠를 쓰는 중 (바꾸려면 입력)' : '비워 두면 통합 비밀번호를 씁니다';
  }

  function setSyncBar(txt, kind) {
    var bar = $('#syncBar');
    var el = $('#syncText');
    if (!bar || !el) return;
    bar.className = 'syncbar' + (kind ? ' ' + kind : '');
    el.textContent = txt || '';
  }

  function renderAll() {
    renderFilters();
    renderList();
    renderVisit();
    renderPrint();
    renderSet();
  }

  /* ══════════ 성도 상세 ══════════ */
  function openSheet(title, bodyHTML, footerHTML, opts) {
    closeSheet();
    var root = $('#modalRoot');
    var wrap = document.createElement('div');
    wrap.className = 'scrim';
    wrap.innerHTML = '<div class="sheet" role="dialog" aria-modal="true">' +
      '<div class="grab"></div>' +
      '<div class="sh"><h3>' + title + '</h3><button class="x" type="button" data-close="1" aria-label="닫기">✕</button></div>' +
      '<div class="sb">' + bodyHTML + '</div>' +
      (footerHTML ? '<div class="sf">' + footerHTML + '</div>' : '') +
      '</div>';
    root.appendChild(wrap);
    wrap.addEventListener('click', function (ev) {
      if (ev.target === wrap || ev.target.closest('[data-close]')) closeSheet();
    });
    if (opts && opts.focus) {
      setTimeout(function () {
        var el = root.querySelector(opts.focus);
        if (el) el.focus();
      }, 60);
    }
    return wrap;
  }
  function closeSheet() {
    var root = $('#modalRoot');
    if (root) root.innerHTML = '';
  }

  function openMember(id) {
    var m = findMember(id);
    if (!m) return;
    var rows = [
      ['직분', m.jik], ['구역', m.gu], ['교구', m.gyo], ['부서', m.bu],
      ['연락처', fmtTel(m.tel)], ['추가 연락처', fmtTel(m.tel2)],
      ['생년월일', m.birth ? m.birth + ' (' + ageOf(m.birth) + ')' : ''],
      ['성별', m.sex], ['등록일', m.reg], ['세례', m.bapt === '유' ? '세례 받음' : (m.bapt === '무' ? '세례 전' : '')],
      ['주소', m.addr], ['가족관계', m.fam], ['차량번호', m.car], ['교인번호', m.no], ['메모', m.memo]
    ];
    var dl = rows.filter(function (r) { return r[1]; }).map(function (r) {
      var v = esc(r[1]);
      if (r[0] === '연락처' || r[0] === '추가 연락처') v = '<a href="tel:' + esc(digits(r[1])) + '">' + v + '</a>';
      return '<dt>' + r[0] + '</dt><dd>' + v + '</dd>';
    }).join('');
    var vcount = state.doc.visits.filter(function (v) { return !v.del && v.mid === id; }).length;
    var pcount = state.doc.prayers.filter(function (p) { return !p.del && p.mid === id && !p.done; }).length;
    var body =
      '<div style="display:flex;align-items:center;gap:13px;margin-bottom:14px">' +
        '<span class="av lg" style="background:' + avColor(m.name) + '">' + esc(String(m.name || '?').slice(0, 1)) + '</span>' +
        '<div><div class="nmline"><b style="font-size:19px">' + esc(m.name) + '</b>' +
        (m.jik ? '<span class="jik">' + esc(m.jik) + '</span>' : '') + '</div>' +
        '<div class="badges" style="margin-top:6px">' + badgeGu(m) + badgeGyo(m) + badgeBu(m) +
        (vcount ? '<span class="pill">심방 ' + vcount + '</span>' : '') +
        (pcount ? '<span class="pill">기도 ' + pcount + '</span>' : '') + '</div></div>' +
      '</div>' +
      (dl ? '<dl class="dl">' + dl + '</dl>' : '<p class="hint">직분·구역·연락처를 채워 두면 명부와 인쇄가 한결 좋아집니다.</p>');
    var foot = '';
    if (m.tel) {
      foot += '<a class="btn primary" href="tel:' + esc(digits(m.tel)) + '">📞 전화</a>' +
        '<a class="btn line" href="sms:' + esc(digits(m.tel)) + '">✉️ 문자</a>';
    }
    foot += '<button class="btn soft" type="button" data-edit="' + esc(m.id) + '">✏️ 수정</button>' +
      '<button class="btn line" type="button" data-addvisit="' + esc(m.id) + '">📖 심방 기록</button>' +
      '<button class="btn line" type="button" data-addpray="' + esc(m.id) + '">🙏 기도제목</button>' +
      '<button class="btn danger" type="button" data-delmember="' + esc(m.id) + '">삭제</button>';
    openSheet(esc(m.name), body, foot);
  }

  /* ══════════ 성도 등록·수정 ══════════ */
  function nextNo() {
    var max = 0;
    state.doc.members.forEach(function (m) {
      var n = Number(digits(m.no));
      if (n > max) max = n;
    });
    return max + 1;
  }
  function openEditor(id) {
    var m = id ? findMember(id) : null;
    var isNew = !m;
    var d = m || { id: '', name: '', jik: '', gu: '', gyo: '', bu: '', tel: '', tel2: '', birth: '', sex: '', reg: today(), bapt: '', addr: '', fam: '', car: '', memo: '', no: '' };
    if (isNew && !d.no) d.no = String(nextNo());
    var jikList = uniq(JIKS.concat(members().map(function (x) { return x.jik; })));
    var guList = uniq(GUS.concat(members().map(function (x) { return x.gu; })));
    var buList = uniq(BUS.concat(members().map(function (x) { return x.bu; })));
    var gyoList = uniq(members().map(function (x) { return x.gyo; }));
    var body =
      '<datalist id="dlJik">' + jikList.map(function (v) { return '<option value="' + esc(v) + '">'; }).join('') + '</datalist>' +
      '<datalist id="dlGu">' + guList.map(function (v) { return '<option value="' + esc(v) + '">'; }).join('') + '</datalist>' +
      '<datalist id="dlBu">' + buList.map(function (v) { return '<option value="' + esc(v) + '">'; }).join('') + '</datalist>' +
      '<datalist id="dlGyo">' + gyoList.map(function (v) { return '<option value="' + esc(v) + '">'; }).join('') + '</datalist>' +
      '<div class="field"><label class="lbl" for="fName">이름 <span style="color:#b4463b">*</span></label>' +
        '<input class="inp" id="fName" value="' + esc(d.name) + '" placeholder="예: 김영수" autocomplete="off"></div>' +
      '<div class="form2">' +
        '<div class="field"><label class="lbl" for="fmJik">직분</label>' +
          '<input class="inp" id="fmJik" list="dlJik" value="' + esc(d.jik) + '" placeholder="성도"></div>' +
        '<div class="field"><label class="lbl" for="fNo">교인번호</label>' +
          '<input class="inp" id="fNo" value="' + esc(d.no) + '" inputmode="numeric"></div>' +
        '<div class="field"><label class="lbl" for="fmGu">구역</label>' +
          '<input class="inp" id="fmGu" list="dlGu" value="' + esc(d.gu) + '" placeholder="1구역"></div>' +
        '<div class="field"><label class="lbl" for="fGyo">교구</label>' +
          '<input class="inp" id="fGyo" list="dlGyo" value="' + esc(d.gyo) + '" placeholder="선택"></div>' +
        '<div class="field full"><label class="lbl" for="fmBu">부서</label>' +
          '<input class="inp" id="fmBu" list="dlBu" value="' + esc(d.bu) + '" placeholder="예: 장년부 · 찬양대"></div>' +
        '<div class="field"><label class="lbl" for="fTel">연락처</label>' +
          '<input class="inp" id="fTel" type="tel" inputmode="tel" value="' + esc(fmtTel(d.tel)) + '" placeholder="010-0000-0000"></div>' +
        '<div class="field"><label class="lbl" for="fTel2">추가 연락처</label>' +
          '<input class="inp" id="fTel2" type="tel" inputmode="tel" value="' + esc(fmtTel(d.tel2)) + '" placeholder="선택"></div>' +
        '<div class="field"><label class="lbl" for="fBirth">생년월일</label>' +
          '<input class="inp" id="fBirth" type="date" value="' + esc(d.birth) + '"></div>' +
        '<div class="field"><label class="lbl" for="fSex">성별</label>' +
          '<select class="inp" id="fSex"><option value="">선택</option><option value="남"' + (d.sex === '남' ? ' selected' : '') + '>남</option><option value="여"' + (d.sex === '여' ? ' selected' : '') + '>여</option></select></div>' +
        '<div class="field"><label class="lbl" for="fReg">등록일</label>' +
          '<input class="inp" id="fReg" type="date" value="' + esc(d.reg) + '"></div>' +
        '<div class="field"><label class="lbl" for="fBapt">세례</label>' +
          '<select class="inp" id="fBapt"><option value="">선택</option><option value="유"' + (d.bapt === '유' ? ' selected' : '') + '>세례 받음</option><option value="무"' + (d.bapt === '무' ? ' selected' : '') + '>세례 전</option></select></div>' +
        '<div class="field full"><label class="lbl" for="fAddr">주소</label>' +
          '<input class="inp" id="fAddr" value="' + esc(d.addr) + '" placeholder="선택"></div>' +
        '<div class="field"><label class="lbl" for="fFam">가족관계</label>' +
          '<input class="inp" id="fFam" value="' + esc(d.fam) + '" placeholder="예: 배우자 김O자"></div>' +
        '<div class="field"><label class="lbl" for="fCar">차량번호</label>' +
          '<input class="inp" id="fCar" value="' + esc(d.car) + '" placeholder="선택"></div>' +
        '<div class="field full"><label class="lbl" for="fMemo">메모</label>' +
          '<textarea class="inp" id="fMemo" placeholder="기도·돌봄 참고">' + esc(d.memo) + '</textarea></div>' +
      '</div>' +
      '<p class="hint">저장하면 <b>바로</b> 명부에 들어가고, 잠시 뒤 교회 시트에도 조용히 올라갑니다.</p>';
    var foot = '<button class="btn line" type="button" data-close="1">취소</button>' +
      '<button class="btn primary" type="button" id="fSave">' + (isNew ? '등록' : '저장') + '</button>';
    openSheet(isNew ? '성도 등록' : '성도 수정', body, foot, { focus: '#fName' });
    $('#fSave').addEventListener('click', function () { saveMemberForm(m ? m.id : ''); });
    $('#fName').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); saveMemberForm(m ? m.id : ''); }
    });
    var tel = $('#fTel');
    if (tel) tel.addEventListener('blur', function () { tel.value = fmtTel(tel.value); });
    var tel2 = $('#fTel2');
    if (tel2) tel2.addEventListener('blur', function () { tel2.value = fmtTel(tel2.value); });
  }

  function saveMemberForm(id) {
    var name = String($('#fName').value || '').trim();
    if (!name) { toast('이름을 넣어 주세요', true); $('#fName').focus(); return; }
    var rec = id ? findMember(id) : null;
    var wasNew = !rec;
    if (!rec) {
      rec = { id: uid(), u: 0 };
      state.doc.members.push(rec);
    }
    rec.name = name;
    rec.no = String($('#fNo').value || '').trim();
    rec.jik = String($('#fmJik').value || '').trim();
    rec.gu = String($('#fmGu').value || '').trim();
    rec.gyo = String($('#fGyo').value || '').trim();
    rec.bu = String($('#fmBu').value || '').trim();
    rec.tel = digits($('#fTel').value);
    rec.tel2 = digits($('#fTel2').value);
    rec.birth = $('#fBirth').value || '';
    rec.sex = $('#fSex').value || '';
    rec.reg = $('#fReg').value || '';
    rec.bapt = $('#fBapt').value || '';
    rec.addr = String($('#fAddr').value || '').trim();
    rec.fam = String($('#fFam').value || '').trim();
    rec.car = String($('#fCar').value || '').trim();
    rec.memo = String($('#fMemo').value || '').trim();
    rec.u = Date.now();
    touch();
    closeSheet();
    renderAll();
    toast(wasNew ? name + ' 성도를 등록했습니다' : name + ' 성도를 저장했습니다');
  }

  function deleteMember(id) {
    var m = findMember(id);
    if (!m) return;
    if (!confirm(m.name + ' 성도를 명부에서 지울까요?\n심방 기록·기도제목도 함께 사라집니다.')) return;
    m.del = true; m.u = Date.now();
    state.doc.visits.forEach(function (v) { if (v.mid === id) { v.del = true; v.u = Date.now(); } });
    state.doc.prayers.forEach(function (p) { if (p.mid === id) { p.del = true; p.u = Date.now(); } });
    touch();
    closeSheet();
    renderAll();
    toast(m.name + ' 성도를 지웠습니다');
  }

  /* ══════════ 심방 · 기도 입력 ══════════ */
  function openVisitForm(mid) {
    var list = sortList(members());
    var opts = list.map(function (m) {
      return '<option value="' + esc(m.id) + '"' + (m.id === mid ? ' selected' : '') + '>' + esc(m.name) + (m.gu ? ' · ' + esc(m.gu) : '') + '</option>';
    }).join('');
    var body =
      '<div class="field"><label class="lbl" for="vMid">성도</label>' +
        '<select class="inp" id="vMid"><option value="">— 고르세요 —</option>' + opts + '</select></div>' +
      '<div class="form2">' +
        '<div class="field"><label class="lbl" for="vDate">날짜</label><input class="inp" id="vDate" type="date" value="' + today() + '"></div>' +
        '<div class="field"><label class="lbl" for="vKind">종류</label><select class="inp" id="vKind">' +
          VISIT_KINDS.map(function (k) { return '<option>' + k + '</option>'; }).join('') + '</select></div>' +
        '<div class="field full"><label class="lbl" for="vWho">담당</label><input class="inp" id="vWho" placeholder="예: 담임목사 · 구역장 · 심방팀"></div>' +
      '</div>' +
      '<div class="field"><label class="lbl" for="vBody">나눈 이야기</label>' +
        '<textarea class="inp" id="vBody" placeholder="예: 건강이 회복되어 감사. 손녀 결혼 준비로 기도 부탁."></textarea></div>';
    var foot = '<button class="btn line" type="button" data-close="1">취소</button>' +
      '<button class="btn primary" type="button" id="vSave">기록 남기기</button>';
    openSheet('심방 기록', body, foot, { focus: '#vBody' });
    $('#vSave').addEventListener('click', function () {
      var m = $('#vMid').value;
      var body2 = String($('#vBody').value || '').trim();
      if (!m) { toast('성도를 골라 주세요', true); return; }
      if (!body2) { toast('나눈 이야기를 적어 주세요', true); return; }
      state.doc.visits.push({
        id: uid(), mid: m, date: $('#vDate').value || today(), kind: $('#vKind').value,
        who: String($('#vWho').value || '').trim(), body: body2, u: Date.now()
      });
      touch();
      closeSheet();
      state.visitTab = 'visit';
      renderAll();
      setTab('visit');
      toast('심방 기록을 남겼습니다');
    });
  }

  function openPrayForm(mid) {
    var list = sortList(members());
    var opts = list.map(function (m) {
      return '<option value="' + esc(m.id) + '"' + (m.id === mid ? ' selected' : '') + '>' + esc(m.name) + (m.gu ? ' · ' + esc(m.gu) : '') + '</option>';
    }).join('');
    var body =
      '<div class="field"><label class="lbl" for="pMid">성도 <span style="font-weight:600;color:#8b909c">(교회 전체 기도제목이면 비워 두세요)</span></label>' +
        '<select class="inp" id="pMid"><option value="">— 교회 · 전체 —</option>' + opts + '</select></div>' +
      '<div class="field"><label class="lbl" for="pBody">기도제목</label>' +
        '<textarea class="inp" id="pBody" placeholder="예: 자녀 진학을 위해, 건강 회복을 위해"></textarea></div>' +
      '<div class="field"><label class="lbl" for="pDate">날짜</label><input class="inp" id="pDate" type="date" value="' + today() + '"></div>';
    var foot = '<button class="btn line" type="button" data-close="1">취소</button>' +
      '<button class="btn primary" type="button" id="pSave">기도제목 남기기</button>';
    openSheet('기도제목', body, foot, { focus: '#pBody' });
    $('#pSave').addEventListener('click', function () {
      var body2 = String($('#pBody').value || '').trim();
      if (!body2) { toast('기도제목을 적어 주세요', true); return; }
      state.doc.prayers.push({
        id: uid(), mid: $('#pMid').value, body: body2, date: $('#pDate').value || today(),
        done: false, u: Date.now()
      });
      touch();
      closeSheet();
      state.visitTab = 'pray';
      renderAll();
      setTab('visit');
      toast('기도제목을 남겼습니다');
    });
  }

  /* ══════════ 일괄 등록 ══════════ */
  function splitRow(line) {
    if (line.indexOf('\t') >= 0) return line.split('\t');
    if (line.indexOf(',') >= 0) return line.split(',').map(function (s) { return s.replace(/^"|"$/g, '').trim(); });
    if (/\s{2,}/.test(line)) return line.split(/\s{2,}/);
    return line.split(/\s+/);
  }
  function colKey(h) {
    var s = String(h || '').replace(/\s/g, '');
    if (/^(이름|성명|교인명|성함)$/.test(s)) return 'name';
    if (/직분|직책|직급/.test(s)) return 'jik';
    if (/^구역/.test(s)) return 'gu';
    if (/교구/.test(s)) return 'gyo';
    if (/부서|부서명/.test(s)) return 'bu';
    if (/연락처|전화|휴대|핸드폰|폰번|hp|tel|phone/i.test(s)) return 'tel';
    if (/생년월일|생일|출생/.test(s)) return 'birth';
    if (/주소/.test(s)) return 'addr';
    if (/교인번호|번호|no/i.test(s)) return 'no';
    if (/세례/.test(s)) return 'bapt';
    if (/등록일|등록/.test(s)) return 'reg';
    if (/가족/.test(s)) return 'fam';
    if (/차량|차번/.test(s)) return 'car';
    if (/성별/.test(s)) return 'sex';
    return '';
  }
  function parseBulk(text) {
    var lines = String(text || '').split(/\r?\n/).map(function (l) { return l.trim(); }).filter(function (l) { return l; });
    if (!lines.length) return { cols: {}, rows: [], skippedHeader: false };
    var rows = lines.map(splitRow);
    var head = rows[0].map(colKey);
    var cols = {};
    var hasHeader = head.filter(Boolean).length >= 2 || /이름|성명/.test(String(rows[0][0] || ''));
    if (hasHeader) {
      head.forEach(function (k, i) { if (k && cols[k] == null) cols[k] = i; });
      rows.shift();
    } else {
      ['name', 'jik', 'gu', 'tel', 'birth', 'addr'].forEach(function (k, i) { cols[k] = i; });
    }
    var out = rows.map(function (r) {
      var o = {};
      Object.keys(cols).forEach(function (k) { o[k] = String(r[cols[k]] == null ? '' : r[cols[k]]).trim(); });
      return o;
    }).filter(function (o) { return o.name; });
    return { cols: cols, rows: out, hasHeader: hasHeader };
  }
  function openBulk() {
    var body =
      '<p class="hint" style="margin:0 0 8px">엑셀에서 명부를 복사해 그대로 붙여넣으세요. 첫 줄에 <b>이름·직분·구역·연락처</b> 같은 머리글이 있으면 알아서 맞춥니다.</p>' +
      '<textarea class="inp" id="bulkText" style="min-height:150px;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12.5px" placeholder="이름&#9;직분&#9;구역&#9;연락처&#10;김영수&#9;장로&#9;1구역&#9;010-1234-5678&#10;박은서&#9;성도&#9;3구역&#9;010-2222-3333"></textarea>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button class="btn xs soft" type="button" id="bulkSample">예시 넣어 보기</button>' +
      '<button class="btn xs line" type="button" id="bulkPreview">미리보기</button></div>' +
      '<div id="bulkPv" style="margin-top:10px"></div>';
    var foot = '<button class="btn line" type="button" data-close="1">취소</button>' +
      '<button class="btn primary" type="button" id="bulkGo">등록하기</button>';
    openSheet('명부 일괄 등록', body, foot, { focus: '#bulkText' });
    $('#bulkSample').addEventListener('click', function () {
      $('#bulkText').value = '이름\t직분\t구역\t연락처\t생년월일\n김영수\t장로\t1구역\t010-1234-5678\t1955-03-02\n박은서\t성도\t3구역\t010-2222-3333\t2007-10-07';
      doPreview();
    });
    function doPreview() {
      var p = parseBulk($('#bulkText').value);
      if (!p.rows.length) { $('#bulkPv').innerHTML = '<p class="hint" style="color:#b4463b">읽을 수 있는 줄이 없습니다. 이름이 첫 칸에 오는지 확인해 주세요.</p>'; return; }
      var show = p.rows.slice(0, 6);
      $('#bulkPv').innerHTML = '<div class="hint">읽은 줄 <b>' + p.rows.length + '</b>개' +
        (p.hasHeader ? ' · 머리글을 알아봤습니다' : ' · 이름·직분·구역·연락처 순서로 읽었습니다') + '</div>' +
        '<div style="overflow:auto;margin-top:6px"><table style="width:100%;border-collapse:collapse;font-size:12px">' +
        '<tr style="background:#f2eee1"><th style="border:1px solid #ddd;padding:4px">이름</th><th style="border:1px solid #ddd;padding:4px">직분</th><th style="border:1px solid #ddd;padding:4px">구역</th><th style="border:1px solid #ddd;padding:4px">연락처</th></tr>' +
        show.map(function (r) {
          return '<tr><td style="border:1px solid #ddd;padding:4px">' + esc(r.name) + '</td><td style="border:1px solid #ddd;padding:4px">' + esc(r.jik || '') +
            '</td><td style="border:1px solid #ddd;padding:4px">' + esc(r.gu || '') + '</td><td style="border:1px solid #ddd;padding:4px">' + esc(fmtTel(r.tel || '')) + '</td></tr>';
        }).join('') + '</table></div>' +
        (p.rows.length > show.length ? '<div class="hint" style="margin-top:4px">… 외 ' + (p.rows.length - show.length) + '명</div>' : '');
    }
    $('#bulkPreview').addEventListener('click', doPreview);
    $('#bulkGo').addEventListener('click', function () {
      var p = parseBulk($('#bulkText').value);
      if (!p.rows.length) { toast('읽을 수 있는 줄이 없습니다', true); return; }
      var existKey = {};
      members().forEach(function (m) { existKey[(m.name || '') + '|' + digits(m.tel)] = 1; });
      var added = 0, dup = 0;
      p.rows.forEach(function (r) {
        var key = (r.name || '') + '|' + digits(r.tel || '');
        if (existKey[key]) { dup++; return; }
        existKey[key] = 1;
        state.doc.members.push({
          id: uid(), no: r.no || String(nextNo()), name: r.name, jik: r.jik || '', gu: r.gu || '', gyo: r.gyo || '',
          bu: r.bu || '', tel: digits(r.tel || ''), tel2: '', birth: normDate(r.birth), sex: r.sex || '',
          reg: normDate(r.reg) || today(), bapt: (r.bapt || '').indexOf('유') === 0 ? '유' : (r.bapt ? '무' : ''),
          addr: r.addr || '', fam: r.fam || '', car: r.car || '', memo: '', u: Date.now()
        });
        added++;
      });
      touch();
      closeSheet();
      renderAll();
      toast(added + '명을 등록했습니다' + (dup ? ' · 같은 이름·번호 ' + dup + '명은 건너뜀' : ''), !added);
    });
  }

  /* ══════════ A4 인쇄 · 엑셀 ══════════ */
  function printList() {
    var list = members().filter(function (m) {
      if (state.print.jik && m.jik !== state.print.jik) return false;
      if (state.print.gu && m.gu !== state.print.gu) return false;
      return true;
    });
    return sortList(list);
  }
  function printColumns() {
    var cols = [{ k: 'name', t: '이름', w: '18' }];
    if (state.print.cols.no) cols.unshift({ k: 'no', t: '번호', w: '8', c: 1 });
    cols.push({ k: 'jik', t: '직분', w: '11' });
    if (state.print.cols.tel) cols.push({ k: 'tel', t: '연락처', w: '20' });
    if (state.print.cols.birth) cols.push({ k: 'birth', t: '생년월일', w: '14' });
    if (state.print.cols.reg) cols.push({ k: 'reg', t: '등록일', w: '14' });
    if (state.print.cols.bapt) cols.push({ k: 'bapt', t: '세례', w: '8', c: 1 });
    if (state.print.cols.addr) cols.push({ k: 'addr', t: '주소', w: '' });
    return cols;
  }
  function cellText(m, k) {
    if (k === 'tel') return fmtTel(m.tel);
    if (k === 'bapt') return m.bapt === '유' ? '○' : (m.bapt === '무' ? '' : '');
    return String(m[k] || '');
  }
  function buildPaper(mode) {
    var list = printList();
    var cols = printColumns();
    var group = state.print.group;
    var groups = [];
    if (group === 'none') {
      groups.push({ title: '', rows: list });
    } else {
      var map = {};
      list.forEach(function (m) {
        var g = String(m[group] || '미지정');
        if (!map[g]) { map[g] = []; groups.push({ title: g, rows: map[g] }); }
        map[g].push(m);
      });
      groups.forEach(function (g) { g.rows.sort(byName); });
      groups.sort(function (a, b) { return String(a.title).localeCompare(String(b.title), 'ko', { numeric: true }); });
    }
    var head = '<div class="ph"><h1>' + esc(state.print.title || '교인 명부') + '</h1>' +
      '<div class="sub">덕신교회 · ' + esc(todayKR()) + ' · 모두 ' + list.length + '명' +
      (state.print.jik ? ' · ' + esc(state.print.jik) : '') +
      (state.print.gu ? ' · ' + esc(state.print.gu) : '') +
      (group !== 'none' ? ' · ' + (group === 'gu' ? '구역' : group === 'jik' ? '직분' : '부서') + '별' : '') + '</div></div>';
    if (!list.length) return head + '<div class="none">표시할 성도가 없습니다.</div>';
    var colgroup = '<colgroup>' + cols.map(function (c) { return '<col' + (c.w ? ' style="width:' + c.w + '%"' : '') + '>'; }).join('') + '</colgroup>';
    var thead = '<thead><tr>' + cols.map(function (c) { return '<th class="' + (c.c ? 'c' : '') + '">' + c.t + '</th>'; }).join('') + '</tr></thead>';
    var bodyHTML = groups.map(function (g) {
      var rows = g.rows.map(function (m, i) {
        return '<tr>' + cols.map(function (c) {
          return '<td class="' + (c.c ? 'c' : '') + '">' + esc(cellText(m, c.k)) + '</td>';
        }).join('') + '</tr>';
      }).join('');
      var gtitle = g.title ? '<tr class="gtitle"><td colspan="' + cols.length + '">' + esc(g.title) + ' <span style="font-weight:600">(' + g.rows.length + '명)</span></td></tr>' : '';
      return gtitle + rows;
    }).join('');
    var table = '<table>' + colgroup + thead + '<tbody>' + bodyHTML + '</tbody></table>';
    var foot = mode === 'print' ? '<div class="foot">덕신교회 성도 관리 · ' + esc(todayKR()) + '</div>' : '';
    return head + table + foot;
  }
  function renderPrint() {
    var list = printList();
    var info = $('#pvInfo');
    if (info) info.textContent = list.length ? list.length + '명 · ' + (state.print.group === 'none' ? '한 장' : state.print.group === 'gu' ? '구역별' : state.print.group === 'jik' ? '직분별' : '부서별') : '';
    var paper = $('#paper');
    if (paper) paper.innerHTML = buildPaper('screen');
    var area = $('#printArea');
    if (area) area.innerHTML = buildPaper('print');
    if ($('#pGroup')) $('#pGroup').value = state.print.group;
    if ($('#pJik')) $('#pJik').value = state.print.jik || '';
    if ($('#pGu')) $('#pGu').value = state.print.gu || '';

    if ($('#pTitle') && document.activeElement !== $('#pTitle')) $('#pTitle').value = state.print.title;
    $$('#pCols input[data-col]').forEach(function (el) {
      el.checked = !!state.print.cols[el.getAttribute('data-col')];
    });
  }
  function doPrint() {
    $('#printArea').innerHTML = buildPaper('print');
    var before = document.title;
    document.title = (state.print.title || '교인 명부').replace(/[\\/:*?"<>|]/g, '');
    setTimeout(function () {
      window.print();
      setTimeout(function () { document.title = before; }, 800);
    }, 60);
  }
  function exportRows() {
    var list = printList();
    var head = ['교인번호', '이름', '직분', '구역', '교구', '부서', '연락처', '추가 연락처', '생년월일', '성별', '등록일', '세례', '주소', '가족관계', '차량번호', '메모'];
    var rows = list.map(function (m) {
      return [m.no || '', m.name || '', m.jik || '', m.gu || '', m.gyo || '', m.bu || '', fmtTel(m.tel),
        fmtTel(m.tel2), m.birth || '', m.sex || '', m.reg || '', m.bapt === '유' ? '유' : (m.bapt === '무' ? '무' : ''),
        m.addr || '', m.fam || '', m.car || '', m.memo || ''];
    });
    return { head: head, rows: rows, list: list };
  }
  function stamp() {
    var d = new Date();
    return d.getFullYear() + ('0' + (d.getMonth() + 1)).slice(-2) + ('0' + d.getDate()).slice(-2);
  }
  function exportXlsx() {
    var e = exportRows();
    if (!e.list.length) { toast('내보낼 성도가 없습니다', true); return; }
    if (typeof XLSX === 'undefined') { toast('엑셀 도구를 불러오지 못했습니다 · CSV로 저장해 주세요', true); return; }
    var aoa = [e.head].concat(e.rows);
    var ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [{ wch: 8 }, { wch: 12 }, { wch: 10 }, { wch: 10 }, { wch: 8 }, { wch: 12 }, { wch: 15 }, { wch: 15 },
      { wch: 12 }, { wch: 6 }, { wch: 12 }, { wch: 6 }, { wch: 30 }, { wch: 18 }, { wch: 12 }, { wch: 24 }];
    var wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '교인명부');
    XLSX.writeFile(wb, '덕신교회_교인명부_' + stamp() + '.xlsx');
    toast(e.list.length + '명을 엑셀로 저장했습니다');
  }
  function exportCsv() {
    var e = exportRows();
    if (!e.list.length) { toast('내보낼 성도가 없습니다', true); return; }
    var q = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
    var csv = '\ufeff' + [e.head].concat(e.rows).map(function (r) { return r.map(q).join(','); }).join('\r\n');
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '덕신교회_교인명부_' + stamp() + '.csv';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1200);
    toast(e.list.length + '명을 CSV로 저장했습니다');
  }

  /* ══════════ 탭 ══════════ */
  function setTab(tab) {
    state.tab = tab;
    $('#app').setAttribute('data-tab', tab);
    $$('#tabbar button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-tab') === tab); });
    ['list', 'visit', 'print', 'set'].forEach(function (t) {
      var v = $('#view-' + t);
      if (v) v.hidden = (t !== tab);
    });
    $('#btnAdd').hidden = (tab !== 'list');
    if (tab === 'print') renderPrint();
    if (tab === 'set') renderSet();
    if (tab === 'visit') renderVisit();
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  /* ══════════ 이벤트 ══════════ */
  function bind() {
    var q = $('#q');
    q.addEventListener('input', function () {
      state.q = q.value;
      $('#qClear').hidden = !q.value;
      renderList();
    });
    $('#qClear').addEventListener('click', function () {
      q.value = ''; state.q = ''; $('#qClear').hidden = true; q.focus(); renderList();
    });
    $('#fJik').addEventListener('change', function () { state.jik = this.value; renderList(); });
    $('#fGu').addEventListener('change', function () { state.gu = this.value; renderList(); });
    $('#fBu').addEventListener('change', function () { state.bu = this.value; renderList(); });
    $$('#viewToggle button').forEach(function (b) {
      b.addEventListener('click', function () {
        state.view = b.getAttribute('data-view');
        $$('#viewToggle button').forEach(function (x) { x.classList.toggle('on', x === b); });
        savePrefs(); renderList();
      });
    });
    $('#sortBtn').addEventListener('click', function () {
      var order = ['name', 'gu', 'jik', 'no', 'reg'];
      var i = order.indexOf(state.sort);
      state.sort = order[(i + 1) % order.length];
      savePrefs(); renderList();
    });

    $('#listBox').addEventListener('click', function (ev) {
      if (ev.target.closest('[data-stop]')) return;
      var card = ev.target.closest('[data-id]');
      if (card) openMember(card.getAttribute('data-id'));
    });
    $('#listBox').addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      var card = ev.target.closest('[data-id]');
      if (card) { ev.preventDefault(); openMember(card.getAttribute('data-id')); }
    });

    $('#btnAdd').addEventListener('click', function () { openEditor(''); });
    $('#btnMe').addEventListener('click', function () { setTab('set'); });

    $$('#tabbar button').forEach(function (b) {
      b.addEventListener('click', function () { setTab(b.getAttribute('data-tab')); });
    });

    $$('#visitTabs button').forEach(function (b) {
      b.addEventListener('click', function () { state.visitTab = b.getAttribute('data-vt'); renderVisit(); });
    });
    $('#btnAddVisit').addEventListener('click', function () {
      if (state.visitTab === 'pray') openPrayForm(''); else openVisitForm('');
    });

    $('#visitBox').addEventListener('click', function (ev) {
      var t = ev.target;
      if (t.closest('[data-delvisit]')) {
        var vid = t.closest('[data-delvisit]').getAttribute('data-delvisit');
        var v = state.doc.visits.filter(function (x) { return x.id === vid; })[0];
        if (v && confirm('이 심방 기록을 지울까요?')) {
          v.del = true; v.u = Date.now(); touch(); renderAll();
        }
        return;
      }
      if (t.closest('[data-delpray]')) {
        var pid = t.closest('[data-delpray]').getAttribute('data-delpray');
        var p = state.doc.prayers.filter(function (x) { return x.id === pid; })[0];
        if (p && confirm('이 기도제목을 지울까요?')) {
          p.del = true; p.u = Date.now(); touch(); renderAll();
        }
        return;
      }
      if (t.closest('[data-togpray]')) {
        var tid = t.closest('[data-togpray]').getAttribute('data-togpray');
        var pp = state.doc.prayers.filter(function (x) { return x.id === tid; })[0];
        if (pp) {
          pp.done = !pp.done; pp.u = Date.now(); touch(); renderVisit(); renderSet();
          if (pp.done) toast('응답을 감사하며 표시했습니다');
        }
        return;
      }
      if (t.closest('[data-openmember]')) {
        var mid = t.closest('[data-openmember]').getAttribute('data-openmember');
        if (findMember(mid)) openMember(mid); else toast('지워진 성도입니다', true);
        return;
      }
    });

    /* 상세 시트의 버튼 (위임) */
    document.addEventListener('click', function (ev) {
      var t = ev.target;
      if (t.closest('[data-edit]')) { var id = t.closest('[data-edit]').getAttribute('data-edit'); closeSheet(); setTimeout(function () { openEditor(id); }, 40); return; }
      if (t.closest('[data-delmember]')) { deleteMember(t.closest('[data-delmember]').getAttribute('data-delmember')); return; }
      if (t.closest('[data-addvisit]')) { var a = t.closest('[data-addvisit]').getAttribute('data-addvisit'); closeSheet(); setTimeout(function () { openVisitForm(a); }, 40); return; }
      if (t.closest('[data-addpray]')) { var b = t.closest('[data-addpray]').getAttribute('data-addpray'); closeSheet(); setTimeout(function () { openPrayForm(b); }, 40); return; }
    });

    /* 인쇄 · 내보내기 */
    $('#pGroup').addEventListener('change', function () { state.print.group = this.value; savePrefs(); renderPrint(); });
    $('#pTitle').addEventListener('input', function () { state.print.title = this.value; savePrefs(); renderPrint(); });
    $('#pJik').addEventListener('change', function () { state.print.jik = this.value; renderPrint(); });
    $('#pGu').addEventListener('change', function () { state.print.gu = this.value; renderPrint(); });
    $$('#pCols input[data-col]').forEach(function (el) {
      el.addEventListener('change', function () {
        state.print.cols[el.getAttribute('data-col')] = el.checked;
        savePrefs(); renderPrint();
      });
    });
    $('#btnPrint').addEventListener('click', doPrint);
    $('#btnXlsx').addEventListener('click', exportXlsx);
    $('#btnCsv').addEventListener('click', exportCsv);

    /* 설정 */
    $('#swAuto').addEventListener('click', function () {
      var on = !this.classList.contains('on');
      window.MembersSync.setAuto(on);
      renderSet();
      toast(on ? '자동으로 맞추도록 켰습니다' : '자동 맞추기를 껐습니다');
    });
    $('#btnSyncNow').addEventListener('click', async function () {
      var b = this;
      b.disabled = true;
      var ok = await window.MembersSync.syncNow();
      b.disabled = false;
      renderSet();
      toast(ok ? '교회 시트와 맞췄습니다' : '시트에 연결하지 못했습니다 · 이 기기에 저장되어 있습니다', !ok);
    });
    $('#btnKeySave').addEventListener('click', async function () {
      var k = String($('#syncKey').value || '').trim();
      if (k && k.length < 4) { toast('열쇠는 4자 이상으로 정해 주세요', true); return; }
      if (k && !confirm('성도 관리 열쇠를 교회 공용 열쇠로 바꿀까요?\n같은 열쇠를 넣은 기기끼리 같은 명부를 봅니다.')) return;
      window.MembersSync.setCustomKey(k);
      state.key = k || state.key;
      await window.MembersSync.setSecret(state.key);
      renderSet();
      await window.MembersSync.syncNow();
      renderSet();
      toast(k ? '교회 공용 열쇠로 연결했습니다' : '통합 비밀번호로 연결했습니다');
    });
    $('#btnBulk').addEventListener('click', openBulk);
    $('#btnBackup').addEventListener('click', function () {
      var data = JSON.stringify(state.doc, null, 1);
      var blob = new Blob([data], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = '성도관리_백업_' + stamp() + '.json';
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1200);
      toast('백업 파일을 내려받았습니다');
    });
    $('#fileImport').addEventListener('change', function () {
      var f = this.files && this.files[0];
      if (!f) return;
      var fr = new FileReader();
      fr.onload = function () {
        try {
          var d = normalizeDoc(JSON.parse(String(fr.result)));
          if (!confirm('이 파일의 성도 ' + d.members.filter(function (m) { return !m.del; }).length + '명을 이 기기 자료와 합칠까요?')) return;
          state.doc = mergeDoc(state.doc, d);
          touch(); renderAll();
          toast('백업 파일을 합쳤습니다');
        } catch (e) { toast('파일을 읽지 못했습니다', true); }
      };
      fr.readAsText(f);
      this.value = '';
    });
    $('#btnClear').addEventListener('click', function () {
      if (!confirm('이 기기에 저장된 명부를 비울까요?\n시트에 올린 자료는 그대로 남습니다.')) return;
      state.doc = emptyDoc();
      touch(); renderAll();
      toast('이 기기 자료를 비웠습니다');
    });

    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') closeSheet();
      if ((ev.metaKey || ev.ctrlKey) && ev.key === 'k') { ev.preventDefault(); setTab('list'); $('#q').focus(); }
    });
  }

  /* ══════════ 시작 ══════════ */
  function showApp() {
    $('#gate').hidden = true;
    $('#app').hidden = false;
    document.title = '덕신교회 성도 관리';
  }

  window.__dkpOpen = function () { return !!state.ready; };

  window.__dkpEnter = async function (o) {
    if (state.ready) return true;
    o = o || {};
    var user = o.user;
    if (!user) {
      var v = await window.MembersGate.verify(o.id, o.pw);
      if (!v.ok) return false;
      user = v.user;
    }
    if (user.apps && user.apps.indexOf('members') < 0) {
      window.MembersGate.showBlocked({ name: user.name });
      return false;
    }
    state.user = user;
    var custom = window.MembersSync.getCustomKey();
    state.key = custom || String(o.pw || '');
    if (!state.key) return false;
    await window.MembersSync.setSecret(state.key);

    loadLocal();
    showApp();
    renderAll();
    setTab('list');
    state.ready = true;

    /* 첫 맞추기 — 다른 기기 자료를 받아오고, 비밀번호를 바꾼 뒤라면 옛 열쇠 자료를 옮겨옵니다 */
    (async function () {
      await window.MembersSync.syncNow();
      if (o.pwPrev && o.pwPrev !== state.key && !custom && members().length === 0) {
        var old = await window.MembersSync.pullWith(o.pwPrev);
        if (old && (old.members || []).length) {
          state.doc = mergeDoc(state.doc, old);
          persistLocal();
          renderAll();
          await window.MembersSync.syncNow();
          toast('비밀번호를 바꾸기 전 명부를 그대로 가져왔습니다');
        }
      }
      renderSet();
    })();
    window.MembersSync.startAuto();
    return true;
  };

  /* 동기화 연결 */
  function initSync() {
    if (!window.MembersSync) return;
    window.MembersSync.init({
      getDoc: function () { return state.doc; },
      applyDoc: function (doc, opts) {
        state.doc = normalizeDoc(doc);
        persistLocal();
        renderAll();
      },
      merge: mergeDoc,
      onStatus: function (txt, kind) { setSyncBar(txt, kind); }
    });
  }

  function boot() {
    initSync();
    bind();
    setTab('list');
    /* 세로 화면 고정 — 홈 화면에 추가한 앱(PWA)·전용 APK에서 동작 */
    try {
      if (screen.orientation && screen.orientation.lock) {
        var p = screen.orientation.lock('portrait');
        if (p && p.catch) p.catch(function () { });
      }
    } catch (e) { }
    /* 서비스워커 — 오프라인에서도 명부가 열리게 */
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js').catch(function () { });
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.MembersApp = {
    state: state,
    renderAll: renderAll,
    setTab: setTab,
    openEditor: openEditor,
    openMember: openMember,
    mergeDoc: mergeDoc,
    parseBulk: parseBulk
  };
})();
