/* 성경통독 — 화면 (v2: 계획 순서 이동·자동 체크 정확도·역본·음성·일정·모임) */
(function () {
  'use strict';
  var S = Store.S;
  var UI = {
    view: 'today', date: Plans.todayYmd(), planId: '', reader: null,
    share: { tab: 'note', sel: '', q: '' }, eventYM: null, groupTab: 'list', groupProg: 'day'
  };
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); };
  var cfg = Store.settings();

  /* ------------------------------------------------ 공통 */
  function toast(msg, ms) {
    var t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(t._h); t._h = setTimeout(function () { t.classList.remove('show'); }, ms || 2600);
  }
  function copyText(txt) {
    if (!txt) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(function () { toast('복사했습니다. 카톡·문자에 붙여 넣으세요.'); }, function () { legacyCopy(txt); });
    } else legacyCopy(txt);
  }
  function legacyCopy(txt) {
    var ta = document.createElement('textarea');
    ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('복사했습니다. 카톡·문자에 붙여 넣으세요.'); }
    catch (e) { toast('복사하지 못했습니다'); }
    document.body.removeChild(ta);
  }
  function openModal(html, wide) {
    var m = $('#modal');
    m.innerHTML = '<div class="modal-card' + (wide ? ' wide' : '') + '" role="dialog">' + html + '</div>';
    m.classList.remove('hidden');
    m.onclick = function (e) { if (e.target === m) closeModal(); };
    /* 모달이 열려 있는 동안 뒤 화면이 같이 스크롤되지 않게 */
    document.body.classList.add('modal-open');
    return m;
  }
  function closeModal() {
    var m = $('#modal');
    m.classList.add('hidden'); m.innerHTML = '';
    document.body.classList.remove('modal-open');
  }
  function modalOpen() { var m = $('#modal'); return !!m && !m.classList.contains('hidden'); }
  function nowIso() { return new Date().toISOString(); }
  function uid(p) { return (p || 'id') + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function nf(n) { return Number(n || 0).toLocaleString('ko-KR'); }
  function minutes(n) { var m = Math.round(n * 4); return m < 60 ? '약 ' + m + '분' : '약 ' + Math.floor(m / 60) + '시간 ' + (m % 60 ? (m % 60) + '분' : ''); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function localYmd(iso) { if (!iso) return ''; var d = new Date(iso); return isNaN(d.getTime()) ? '' : Plans.ymd(d); }
  function preview(txt, n) { var s = String(txt == null ? '' : txt).replace(/\s+/g, ' ').trim(); return s.length > (n || 80) ? s.slice(0, n || 80) + '…' : s; }
  function dayDoneOn(ymd) { return !!(cfg.dayDone && cfg.dayDone[ymd]); }
  /* 그 계획에서 fromIdx 뒤의, 본문이 있는 첫 날 */
  function nextDayWithItems(built, fromIdx) {
    if (!built) return null;
    for (var i = fromIdx + 1; i < built.days.length; i++) {
      if (built.days[i].items.length) return { idx: i, day: built.days[i] };
    }
    return null;
  }

  /* ------------------------------------------------ 개인 / 모임 */
  function modeId() { return cfg.mode || ''; }
  function modeName() {
    var g = groupDoc(modeId());
    return g ? g.name : '개인';
  }
  function groups() {
    var out = Store.list('group').filter(function (r) { return r.doc && !r.doc.deleted; });
    Store.community('group').forEach(function (c) {
      if (c.doc && c.doc.gid !== '__none') out.push({ id: c.id, doc: c.doc, uid: c.uid });
    });
    var seen = {};
    return out.filter(function (g) { if (seen[g.id]) return false; seen[g.id] = 1; return true; });
  }
  function groupDoc(gid) {
    if (!gid) return null;
    var own = Store.get('group', gid);
    if (own) return own;
    var c = (S.community || []).filter(function (x) { return x.kind === 'group' && x.id === gid; })[0];
    return c ? c.doc : null;
  }
  function myGroups() {
    var me = (S.me && S.me.id) || '';
    var mine = {};
    memberships().forEach(function (m) { if (m.doc && m.doc.uid === me) mine[m.doc.gid] = 1; });
    return groups().filter(function (g) { return mine[g.id]; });
  }
  function memberships(gid) {
    var out = Store.list('gmember').filter(function (r) { return r.doc && !r.doc.deleted && (!gid || r.doc.gid === gid); });
    Store.community('gmember').forEach(function (c) { if (c.doc && c.doc.gid && (!gid || c.doc.gid === gid)) out.push({ id: c.id, doc: c.doc, uid: c.uid }); });
    var seen = {};
    return out.filter(function (m) { if (seen[m.id]) return false; seen[m.id] = 1; return true; });
  }

  /* ------------------------------------------------ 모임 통독 현황 · 쪽지
     서버(Apps Script)는 'note' 종류만 공개 자료로 함께 보여 준다.
     그래서 쪽지도 note 안에 type:'gmsg', 읽음 표시는 type:'gmsgread' 로 넣는다.
     (묵상 나눔 목록에서는 allPosts() 가 type 이 있는 글을 걸러 낸다) */
  function greadMap(gid) {
    var map = {};
    var put = function (d) {
      if (!d || !d.uid) return;
      if (gid && d.gid && d.gid !== gid) return;
      map[d.uid] = String((map[d.uid] || '') + ',' + (d.chapters || '')).split(',');
    };
    Store.list('gread').forEach(function (r) { put(r.doc); });
    (S.community || []).forEach(function (c) { if (c.kind === 'gread') put(c.doc); });
    Object.keys(map).forEach(function (u) {
      var seen = {};
      map[u] = map[u].filter(function (k) { if (!k || seen[k]) return false; seen[k] = 1; return true; });
    });
    return map;
  }
  function dayItems(dateYmd) {
    var plan = activePlan();
    if (!plan) return null;
    var idx = Plans.todayIndex(plan.built, dateYmd);
    if (idx < 0) return null;
    return plan.built.days[idx].items.slice();
  }
  /* 모임원별 읽은 장 목록 + 마지막으로 진도를 올린 때 */
  function greadInfo(gid) {
    var map = {};
    var put = function (d, updatedAt) {
      if (!d || !d.uid) return;
      if (gid && d.gid && d.gid !== gid) return;
      var cur = map[d.uid] || { set: {}, updatedAt: '' };
      String(d.chapters || '').split(',').forEach(function (k) { if (k) cur.set[k] = 1; });
      var at = String(updatedAt || d.updatedAt || '');
      if (at && at > String(cur.updatedAt)) cur.updatedAt = at;
      map[d.uid] = cur;
    };
    Store.list('gread').forEach(function (r) { put(r.doc, r.updatedAt); });
    (S.community || []).forEach(function (c) { if (c.kind === 'gread') put(c.doc, c.updatedAt); });
    return map;
  }
  /* 모임 전체(누적) 현황 — 목표 대비 달성률·완료 일수·최근 읽은 때 */
  function groupOverall(gid) {
    var plan = activePlan();
    var built = plan ? plan.built : null;
    var info = greadInfo(gid);
    var uniq = {};
    if (built) built.days.forEach(function (d) { d.items.forEach(function (k) { uniq[k] = 1; }); });
    var uniqKeys = Object.keys(uniq);
    var goal = uniqKeys.length || 1189;
    var today = Plans.todayYmd();
    var tItems = dayItems(today) || [];
    var rows = memberships(gid).map(function (m) {
      var d = m.doc || {}, uid = d.uid || '';
      var rec = info[uid] || { set: {}, updatedAt: '' };
      var inPlan = 0;
      uniqKeys.forEach(function (k) { if (rec.set[k]) inPlan++; });
      var doneDays = 0, pastDays = 0;
      if (built) built.days.forEach(function (day) {
        if (!day.items.length || day.date > today) return;
        pastDays++;
        if (day.items.every(function (k) { return rec.set[k]; })) doneDays++;
      });
      return { uid: uid, name: d.name || uid, role: d.role || 'member', phone: d.phone || '',
               chapters: Object.keys(rec.set).length, inPlan: inPlan, goal: goal,
               pct: goal ? Math.min(100, Math.round(inPlan * 100 / goal)) : 0,
               doneDays: doneDays, pastDays: pastDays,
               lastAt: rec.updatedAt || '', lastYmd: localYmd(rec.updatedAt),
               todayDone: tItems.filter(function (k) { return rec.set[k]; }).length, todayTotal: tItems.length };
    });
    rows.sort(function (a, b) { return (b.pct - a.pct) || (b.chapters - a.chapters) || String(a.name).localeCompare(String(b.name)); });
    var avg = rows.length ? Math.round(rows.reduce(function (s, r) { return s + r.pct; }, 0) / rows.length) : 0;
    return { rows: rows, goal: goal, avg: avg,
             noneCount: rows.filter(function (r) { return r.chapters === 0; }).length,
             fullCount: rows.filter(function (r) { return r.pct >= 100; }).length,
             todayDone: rows.filter(function (r) { return r.todayTotal && r.todayDone >= r.todayTotal; }).length,
             total: rows.length, planName: plan ? plan.doc.name : '' };
  }
  function teamStatus(dateYmd) {
    var gid = modeId();
    if (!gid) return null;
    var items = dayItems(dateYmd);
    var gmap = greadMap(gid);
    var rows = memberships(gid).map(function (m) {
      var d = m.doc || {}, uid2 = d.uid || '';
      var set = {};
      (gmap[uid2] || []).forEach(function (k) { set[k] = 1; });
      var done = items ? items.filter(function (k) { return set[k]; }).length : 0;
      var total = items ? items.length : 0;
      var cnt = Object.keys(set).length;
      return { uid: uid2, name: d.name || uid2, role: d.role || 'member', phone: d.phone || '',
               done: done, total: total, allDone: total > 0 && done >= total,
               chapters: cnt, pct: Math.min(100, Math.round(cnt * 100 / 1189)) };
    });
    rows.sort(function (a, b) { return (b.done - a.done) || String(a.name).localeCompare(String(b.name)); });
    return { date: dateYmd, items: items, rows: rows,
             doneCount: rows.filter(function (r) { return r.allDone; }).length, total: rows.length };
  }
  function groupMsgs(gid) {
    var out = [], seen = {};
    var add = function (r, uidOwn) {
      var d = r.doc || {};
      if (d.type !== 'gmsg') return;
      if (String(d.gid || '') !== String(gid || '')) return;
      if (seen[r.id]) return; seen[r.id] = 1;
      out.push({ id: r.id, doc: d, uid: uidOwn || '' });
    };
    Store.list('note').forEach(function (r) { add(r, (S.me && S.me.id) || ''); });
    (S.community || []).forEach(function (c) { add(c, c.uid); });
    out.sort(function (a, b) { return String(b.doc.createdAt || '').localeCompare(String(a.doc.createdAt || '')); });
    return out;
  }
  function msgReads() {
    var map = {};
    var add = function (r) {
      var d = r.doc || {};
      if (d.type !== 'gmsgread' || !d.mid) return;
      map[d.mid] = map[d.mid] || {};
      map[d.mid][d.uid] = 1;
    };
    Store.list('note').forEach(add);
    (S.community || []).forEach(add);
    return map;
  }
  function inboxMsgs(gid) {
    var me = (S.me && S.me.id) || '';
    var reads = msgReads();
    return groupMsgs(gid).filter(function (m) {
      var d = m.doc;
      return d.from !== me && (d.toAll || !d.to || d.to === me);
    }).map(function (m) {
      m.read = !!(reads[m.id] && reads[m.id][me]);
      return m;
    });
  }
  function unreadCount(gid) {
    return inboxMsgs(gid).filter(function (m) { return !m.read; }).length;
  }
  function sendMsg(uids, body, names) {
    var me = (S.me && S.me.id) || '';
    var myName = (S.me && S.me.name) || me;
    var gid = modeId();
    var list = (uids || []).slice();
    var chain = Promise.resolve();
    list.forEach(function (u, i) {
      var who = (names && names[i]) || '';
      var text = String(body || '').replace(/\{이름\}/g, who || '성도').trim();
      var doc = { type: 'gmsg', gid: gid, from: me, fromName: myName,
                  to: u || '', toAll: !u, body: text, day: Plans.todayYmd(), createdAt: nowIso() };
      chain = chain.then(function () { return Store.save('note', uid('gmsg'), doc, 'public'); });
    });
    return chain;
  }
  function markMsgRead(mid) {
    var me = (S.me && S.me.id) || '';
    if (!me) return;
    Store.save('note', 'gmsgread-' + mid + '-' + me, { type: 'gmsgread', mid: mid, uid: me, at: nowIso() }, 'public');
  }

  /* ------------------------------------------------ 계획 */
  function planGid(doc) { return (doc && doc.gid) || ''; }
  function myPlans() {
    var mid = modeId();
    /* '_' 로 시작하는 자료는 계획이 아니라 앱 내부용(예: 본문 열쇠)이므로 목록에서 뺀다 */
    var out = Store.list('plan').filter(function (p) { return p.doc && !p.doc.deleted && String(p.id).charAt(0) !== '_'; }).map(function (p) { return p; });
    if (mid) {
      Store.community('plan').forEach(function (c) { if (c.doc && planGid(c.doc) === mid) out.push({ id: c.id, doc: c.doc, uid: c.uid }); });
    }
    var seen = {};
    out = out.filter(function (p) { if (seen[p.id]) return false; seen[p.id] = 1; return true; });
    return out.filter(function (p) { return planGid(p.doc) === mid; })
      .map(function (p) { p.built = Plans.build(p.doc); p.doc.id = p.doc.id || p.id; return p; })
      .sort(function (a, b) { return String(a.createdAt || '').localeCompare(String(b.createdAt || '')); });
  }
  function activePlan() {
    var list = myPlans();
    if (!list.length) return null;
    var map = cfg.planIdByMode || {};
    var want = map[modeId()] || cfg.planId;
    for (var i = 0; i < list.length; i++) if (list[i].id === want) return list[i];
    return list[list.length - 1];
  }
  function setActivePlan(id) {
    cfg.planIdByMode = cfg.planIdByMode || {};
    cfg.planIdByMode[modeId()] = id;
    cfg.planId = id; cfg.activePlanId = id;
    Store.saveSettings(cfg);
  }
  function readSet() { return Store.readSet(modeId()); }
  function isRead(b, c) { return !!readSet()[b + '.' + c]; }
  function markRead(b, c, on) {
    Store.setRead(b, c, on, modeId() || '');
    return Promise.resolve();
  }

  /* ------------------------------------------------ 로그인 화면 */
  function renderAuth() {
    $('#auth').classList.remove('hidden');
    $('#main').classList.add('hidden');
    $('#authTabLogin').classList.add('on'); $('#authTabSignup').classList.remove('on');
    $('#loginForm').classList.remove('hidden'); $('#signupForm').classList.add('hidden');
    $('#authMsg').className = 'msg';
  }
  $('#authTabLogin').onclick = function () {
    $('#authTabLogin').classList.add('on'); $('#authTabSignup').classList.remove('on');
    $('#loginForm').classList.remove('hidden'); $('#signupForm').classList.add('hidden');
  };
  $('#authTabSignup').onclick = function () {
    $('#authTabSignup').classList.add('on'); $('#authTabLogin').classList.remove('on');
    $('#signupForm').classList.remove('hidden'); $('#loginForm').classList.add('hidden');
  };
  function authMsg(text, kind) {
    var m = $('#authMsg'); m.textContent = text; m.className = 'msg show ' + (kind || 'err');
  }
  $('#loginForm').onsubmit = function (e) {
    e.preventDefault();
    var id = $('#li_id').value.trim(), pw = $('#li_pw').value;
    if (!id || !pw) return authMsg('아이디와 비밀번호를 적어 주세요.');
    $('#li_btn').disabled = true;
    Store.login(id, pw).then(function (j) {
      $('#li_btn').disabled = false;
      if (!j.ok) return authMsg(j.message || '로그인하지 못했습니다.');
      if (j.user.mustChange) { showApp(); return openPwChange(true); }
      startApp();
    }).catch(function (err) {
      $('#li_btn').disabled = false;
      authMsg('인터넷 연결을 확인해 주세요. (' + (err.message || err) + ')');
    });
  };
  $('#signupForm').onsubmit = function (e) {
    e.preventDefault();
    var d = {
      id: $('#su_id').value.trim(), pw: $('#su_pw').value, name: $('#su_name').value.trim(),
      org: $('#su_org').value.trim(), phone: $('#su_phone').value.trim(), note: $('#su_note').value.trim()
    };
    if (!d.id || !d.pw || !d.name || !d.org) return authMsg('아이디·비밀번호·이름·소속은 꼭 적어 주세요.');
    if (d.pw.length < 6) return authMsg('비밀번호는 6자 이상으로 정해 주세요.');
    $('#su_btn').disabled = true;
    Store.signup(d).then(function (j) {
      $('#su_btn').disabled = false;
      if (!j.ok) return authMsg(j.message || '신청하지 못했습니다.');
      authMsg('가입 신청을 받았습니다. 관리자가 승인하면 로그인할 수 있습니다.', 'ok');
      $('#signupForm').reset();
      setTimeout(function () { $('#authTabLogin').click(); $('#li_id').value = d.id; }, 1400);
    }).catch(function (err) {
      $('#su_btn').disabled = false;
      authMsg('인터넷 연결을 확인해 주세요. (' + (err.message || err) + ')');
    });
  };

  /* ------------------------------------------------ 앱 시작 */
  function showApp() {
    $('#auth').classList.add('hidden');
    $('#main').classList.remove('hidden');
  }
  function startApp() {
    showApp();
    applyLook();
    function paint() {
      var gid = cfg.groupId || '';
      if (gid && !groupDoc(gid)) { cfg.mode = ''; cfg.groupId = ''; }
      renderHeader();
      route(UI.view || 'today');
    }
    /* ① 기기에 남아 있는 자료로 화면부터 바로 그린다 (서버 4~6초를 기다리지 않음) */
    Store.loadCachedSync().then(function (had) {
      if (had && Store.S.token) { paint(); warmAhead(); }
      /* ② 새 자료는 뒤에서 받아 조용히 다시 그린다 */
      Store.sync().then(function (j) {
        if (!Store.S.token) return renderAuth();
        renderHeader();            /* 새로 받은 모임·계획을 머리말 선택칸에도 반영 */
        if (!had) paint(); else if (UI.view === 'me') renderMe();
        warmAhead();
        var q = new URLSearchParams(location.search).get('join');
        var vq = new URLSearchParams(location.search).get('view');
        if (vq && ['today', 'plan', 'progress', 'share', 'talk', 'event', 'me'].indexOf(vq) >= 0) UI.view = vq;
        if (q) { UI.view = 'me'; renderMe(); openJoin(q); }
        else if (!had && j && j.ok && !myPlans().length && (!S.me || S.me.role !== 'admin') && !cfg.wizardSeen && !modeId()) {
          setTimeout(function () {
            if (document.querySelector('#modal:not(.hidden)')) return;
            cfg.wizardSeen = true; Store.saveSettings(cfg); openWizard();
          }, 900);
        }
      });
    });
  }
  /* 오늘(과 모레까지) 읽을 권을 뒤에서 미리 받아 둔다 → 장을 눌렀을 때 바로 뜬다 */
  function warmAhead() {
    var books = [];
    try {
      var plan = activePlan();
      if (plan && plan.built && plan.built.days) {
        var idx = Plans.todayIndex(plan.built, UI.date);
        var add = function (items) {
          (items || []).forEach(function (k) { var b = String(k).split('.')[0]; if (b) books.push(b); });
        };
        if (idx >= 0) {
          add(plan.built.days[idx].items);
          for (var d = idx + 1; d < Math.min(plan.built.days.length, idx + 3); d++) add(plan.built.days[d].items);
        }
      }
    } catch (e) {}
    if (!books.length && UI.reader) books.push(UI.reader.book);
    if (books.length) Store.warm(books, cfg.version);
  }
  function applyLook() {
    document.body.dataset.font = cfg.fontSize || 'normal';
    document.body.dataset.theme = cfg.theme || 'light';
    var fs = { small: '16px', normal: '19px', large: '22px', xlarge: '26px' }[cfg.fontSize || 'normal'];
    document.documentElement.style.setProperty('--reader-size', fs);
    document.documentElement.style.setProperty('--reader-lh', cfg.lineHeight || '2');
  }

  function renderHeader() {
    var mp = $('#modePick');
    var list = myGroups();
    mp.innerHTML = '<option value="">👤 개인</option>' + list.map(function (g) {
      return '<option value="' + g.id + '"' + (modeId() === g.id ? ' selected' : '') + '>👥 ' + esc(g.doc.name) + '</option>';
    }).join('');
    mp.onchange = function () {
      var v = mp.value;
      cfg.mode = v; cfg.groupId = v;
      Store.saveSettings(cfg);
      renderHeader(); route(UI.view);
    };
    var plans = myPlans();
    var act = activePlan();
    var sel = $('#planPick');
    sel.innerHTML = plans.length
      ? plans.map(function (p) { return '<option value="' + p.id + '"' + (act && act.id === p.id ? ' selected' : '') + '>' + esc(p.doc.name) + '</option>'; }).join('')
      : '<option>계획 없음</option>';
    sel.onchange = function () { setActivePlan(sel.value); route(UI.view); renderHeader(); };
    $$('.mainnav button').forEach(function (b) { b.classList.toggle('on', b.dataset.view === UI.view); });
  }
  $$('.mainnav button').forEach(function (b) { b.onclick = function () { route(b.dataset.view); }; });

  function route(view) {
    UI.view = view;
    ['today', 'plan', 'progress', 'share', 'talk', 'event', 'me'].forEach(function (v) {
      var el = $('#view-' + v); if (el) el.classList.toggle('hidden', v !== view);
    });
    $$('.mainnav button').forEach(function (b) { b.classList.toggle('on', b.dataset.view === view); });
    window.scrollTo(0, 0);
    if (view === 'today') renderToday();
    else if (view === 'plan') renderPlans();
    else if (view === 'progress') renderProgress();
    else if (view === 'share') renderShare();
    else if (view === 'talk') { if (window.Talk) window.Talk.render(); }
    else if (view === 'event') renderEvent();
    else if (view === 'me') renderMe();
  }

  function modeBanner() {
    var g = groupDoc(modeId());
    if (!g) return '';
    var n = memberships(g.id).length;
    var un = unreadCount(g.id);
    return '<div class="modebanner"><b>👥 ' + esc(g.name) + '</b><span>모임 통독 · 모임원 ' + n + '명</span>' +
      (un ? '<button class="mini-btn on" data-act="inbox">📩 쪽지 ' + un + '</button>' : '<button class="mini-btn" data-act="inbox">📩 쪽지함</button>') +
      '<button class="mini-btn" data-act="group-sheet">모임 관리</button></div>' +
      (un ? '<div class="inboxbar" data-act="inbox">📩 받은 쪽지 ' + un + '통 — 눌러서 확인하기</div>' : '');
  }

  /* ------------------------------------------------ 오늘 */
  function renderToday() {
    var plan = activePlan();
    var read = readSet();
    var v = $('#view-today');
    if (!plan) {
      v.innerHTML = modeBanner() + '<div class="pagehead"><h2>오늘의 읽기</h2><span class="date">' + Plans.kdate(UI.date) + '</span></div>' +
        '<div class="card empty"><p>' + (modeId() ? '이 모임에는 아직 읽기 계획이 없습니다.' : '아직 읽기 계획이 없습니다.') + '</p>' +
        (modeId() ? '<p class="muted">모임 관리에서 모임 계획을 만들면 모임원이 함께 봅니다.</p>' : '<p class="muted">1년 통독 계획을 만들면 오늘 읽을 본문이 여기에 나옵니다.</p>') +
        '<div style="margin-top:14px"><button class="btn" data-act="wizard">읽기 계획 만들기</button></div></div>';
      return;
    }
    var built = plan.built;
    var dayIdx = Plans.todayIndex(built, UI.date);
    var day = dayIdx >= 0 ? built.days[dayIdx] : null;
    var base = Plans.parseYmd(UI.date);
    var monday = new Date(base); var dow = base.getDay(); monday.setDate(base.getDate() - ((dow + 6) % 7));
    var strip = '';
    for (var i = 0; i < 7; i++) {
      var d = new Date(monday); d.setDate(monday.getDate() + i);
      var ds = Plans.ymd(d);
      var di = Plans.todayIndex(built, ds);
      var dd = di >= 0 ? built.days[di] : null;
      var st = dd ? Plans.dayStatus(dd, read) : 'out';
      var label = { done: '○ 읽음', part: '◐ 읽는중', none: '○ 미독', rest: '– 쉼', out: '– 계획밖' }[st];
      strip += '<div class="day ' + (ds === Plans.todayYmd() ? 'today ' : '') + (ds === UI.date ? 'sel ' : '') + (st === 'out' ? 'out' : '') + (st === 'done' ? 'done' : '') + '" data-act="pickday" data-date="' + ds + '">' +
        '<span class="dow">' + Plans.DOW[d.getDay()] + '</span><b>' + d.getDate() + '</b><span class="st">' + label + '</span></div>';
    }
    var head = '<div class="pagehead"><div><h2>오늘의 읽기<span class="date">' + Plans.kdate(UI.date) + ' ' + Plans.DOW[Plans.dow(UI.date)] + '요일</span></h2></div>' +
      '<div class="inlinelabel">📅 <input type="date" id="dayPick" value="' + UI.date + '"></div></div>';
    var body;
    if (!day) {
      var ni = Plans.nextIndex(built, UI.date);
      body = '<div class="today-card"><div class="meta">' + esc(plan.doc.name) + '</div>' +
        '<div class="range">쉬어 가는 날 <small>' + (ni >= 0 ? '다음 읽기 ' + Plans.kdateShort(built.days[ni].date) : '') + '</small></div>' +
        '<p class="muted">이 날은 읽기 계획에 없는 날입니다. 쉬어 가거나 원하는 본문을 열어 읽어도 됩니다.</p>' +
        '<div class="today-actions" style="margin-top:12px"><button class="btn s" data-act="book-list">📖 본문 열기</button>' +
        '<button class="btn x" data-act="view-plans">전체 일정 보기</button></div></div>';
    } else {
      var done = 0;
      day.items.forEach(function (k) { if (read[k]) done++; });
      var pct = day.items.length ? Math.round(done * 100 / day.items.length) : 100;
      var chbtns = day.items.map(function (k) {
        var p = k.split('.');
        return '<button class="chbtn ' + (read[k] ? 'done' : '') + '" data-act="open" data-book="' + p[0] + '" data-ch="' + p[1] + '" data-day="' + dayIdx + '">' + p[1] + '</button>';
      }).join('');
      var rep = Number(plan.doc.reps || 1);
      var repNo = Math.min(rep, Math.floor(dayIdx / Math.max(1, Math.round(built.days.length / rep))) + 1);
      body = '<div class="today-card">' +
        '<div class="meta">' + esc(plan.doc.name) + ' · ' + Plans.scopeLabel(plan.doc.scope, plan.doc.books) + ' · ' + repNo + '/' + rep + '회차' +
          ' · ' + (cfg.version === 'NKRV' ? '개역개정' : '새한글') + '</div>' +
        '<div class="range">' + esc(Plans.refRange(day.items)) + '</div>' +
        '<div class="today-body"><div class="today-left">' +
          '<div class="chbtns">' + chbtns + '</div>' +
          '<div class="today-actions">' +
            '<button class="btn" data-act="readall">✓ 모두 읽음</button>' +
            '<span class="muted">⏱ ' + minutes(day.items.length) + '</span>' +
            '<button class="btn x" data-act="fixread">↻ 읽은 표시 정정</button>' +
          '</div></div>' +
          '<div class="donut">' + donutSvg(pct) + '<div class="pct"><b>' + pct + '%</b><span>' + done + ' / ' + day.items.length + '장</span></div></div>' +
        '</div></div>';
      var allDone = day.items.length > 0 && done >= day.items.length;
      var finishFlag = dayDoneOn(UI.date);
      var nxt = nextDayWithItems(built, dayIdx);
      var nextBtn = nxt ? '<button class="btn" data-act="read-next" data-day="' + nxt.idx + '">다음 날 이어서 읽기 · ' + Plans.kdateShort(nxt.day.date) + '</button>' : '';
      var doneBox = '';
      if (allDone) {
        doneBox = finishFlag
          ? '<div class="daydone done"><div class="dd-h">✅ 오늘 통독을 마쳤습니다 <span>' + done + ' / ' + day.items.length + '장</span></div>' +
            '<div class="today-actions">' + nextBtn + '<button class="btn x" data-act="unfinish">다시 선택하기</button></div></div>'
          : '<div class="daydone"><div class="dd-h">🎉 오늘 통독을 마쳤습니다 <span>' + done + ' / ' + day.items.length + '장</span></div>' +
            '<p class="dd-q">오늘 통독을 마칠까요? 다음 날 통독도 이어서 할까요?</p>' +
            '<div class="today-actions"><button class="btn s" data-act="finish-today">오늘 마치기</button>' + nextBtn + '</div></div>';
      }
      var todays = myDayPosts('note', Plans.todayYmd());
      var noteCard;
      if (todays.length) {
        var np = todays[0], nd = np.doc || {};
        noteCard = '<div class="card notecard"><div class="nc-h">✍️ 오늘의 묵상 나눔 <span>' + esc(shortDate(nd.createdAt)) + ' · ' + (nd.scope === 'private' ? '나만 보기' : '공개') + '</span></div>' +
          '<b>' + esc(nd.title || '오늘의 묵상') + '</b><p>' + esc(preview(nd.body, 90)) + '</p>' +
          '<div class="today-actions"><button class="btn s" data-act="edit-post" data-id="' + np.id + '" data-kind="note">✎ 오늘 묵상 수정</button>' +
          '<button class="btn x" data-act="open-share-note">묵상·기도에서 보기</button></div></div>';
      } else {
        noteCard = '<div class="card" style="display:flex;align-items:center;gap:12px;cursor:pointer" data-act="note-today">' +
          '<div class="readrow" style="border:0;padding:0;flex:1"><div class="ic">✍️</div><div class="t"><b>오늘 마음에 남은 말씀 기록하기</b><span class="st">묵상 나눔에 남깁니다 · 오늘 1건</span></div></div><span class="iconbtn">＋</span></div>';
      }
      body = body + doneBox + noteCard;
      var nextIdx = dayIdx + 1;
      var next = nextIdx < built.days.length ? '<div class="readrow" data-act="pickday" data-date="' + built.days[nextIdx].date + '">' +
        '<div class="ic">▤</div><div class="t"><b>다음 읽기 · ' + Plans.kdateShort(built.days[nextIdx].date) + '</b><span class="st">' + esc(Plans.refRange(built.days[nextIdx].items)) + '</span></div><span class="muted">›</span></div>' : '';
      body += '<div class="card" style="padding:6px 16px">' + next +
        '<div class="readrow" data-act="view-plans"><div class="ic">🗓</div><div class="t"><b>전체 일정 보기</b><span class="st">계획표에서 날짜별 본문을 확인합니다</span></div><span class="muted">→</span></div></div>';
    }
    v.innerHTML = modeBanner() + head + '<div class="weekstrip">' + strip + '</div>' + body;
    var dp = $('#dayPick');
    if (dp) dp.onchange = function () { UI.date = dp.value; renderToday(); };
  }

  function donutSvg(pct) {
    var r = 46, c = 2 * Math.PI * r;
    return '<svg width="120" height="120" viewBox="0 0 120 120">' +
      '<circle cx="60" cy="60" r="' + r + '" fill="none" stroke="#dfe6d9" stroke-width="9"/>' +
      '<circle cx="60" cy="60" r="' + r + '" fill="none" stroke="#3b5d44" stroke-width="9" stroke-linecap="round" stroke-dasharray="' + (c * pct / 100).toFixed(1) + ' ' + c.toFixed(1) + '"/></svg>';
  }

  /* ------------------------------------------------ 본문 읽기 */
  /* 계획 안에서 읽을 때의 순서(그날의 목록 → 앞뒤 날짜)를 만들어 둔다 */
  function planContext(plan, date, book, ch) {
    if (!plan) return null;
    var built = plan.built;
    var idx = Plans.todayIndex(built, date || UI.date);
    if (idx < 0) return null;
    var items = built.days[idx].items.slice();
    var at = items.indexOf(book + '.' + ch);
    if (at < 0) return null;
    return { planId: plan.id, date: built.days[idx].date, dayIdx: idx, items: items, at: at };
  }
  function readerTargets(R) {
    /* R.ctx 가 있으면 그날 계획 순서, 없으면 성경 순서 */
    if (R && R.ctx) return R.ctx.items.slice();
    return null;
  }
  function openReader(book, ch, ctx) {
    if (ctx === undefined) ctx = null;
    UI.reader = { book: book, ch: Number(ch), verses: null, idx: -1, playing: false, ctx: ctx || null, mode: 'audio' };
    var r = $('#reader');
    r.classList.remove('hidden');
    r.setAttribute('aria-hidden', 'false');
    renderReaderShell();
    loadChapter(book, Number(ch));
    if (cfg.wakeLock) requestWake();
  }
  function closeReader() {
    stopPlay();
    releaseWake();
    $('#reader').classList.add('hidden');
    UI.reader = null;
    if (UI.view === 'today') renderToday(); else route(UI.view);
  }
  function bookLib(book) { return String(book).toLowerCase(); }
  function audioUrlOf(book, ch) {
    var voice = cfg.audioVoice === 'f' ? 'f' : 'm';
    var code = voice === 'f' ? 'kf010' : 'km003';
    return 'https://www.bskorea.or.kr/voice/voice/gae/' + voice + '/' + code + '_gae_' + bookLib(book) + '_' + ('00' + ch).slice(-3) + '.mp3';
  }
  function verLabel() { return cfg.version === 'NKRV' ? '개역개정' : '새한글'; }
  /* 대한성서공회 성경플랫폼 — 로그인하면 새한글성경·개역개정 공식 음성을 절까지 짚어 가며 들을 수 있다 */
  function platformUrl() {
    var R = UI.reader;
    var ver = cfg.version === 'NKRV' ? 'NKRV' : 'NKT';
    var ref = R ? (R.book + '.' + R.ch) : 'GEN.1';
    return 'https://bible.bskorea.or.kr/bible/' + ver + '/' + ref;
  }
  /* 오늘 읽을 본문의 첫 장 (내 정보 화면에서 바로 열기) */
  function todayPlatformUrl() {
    var ref = 'GEN.1';
    var plan = activePlan();
    if (plan) {
      var i = Plans.todayIndex(plan.built, Plans.todayYmd());
      if (i >= 0 && plan.built.days[i].items.length) ref = plan.built.days[i].items[0];
    }
    return 'https://bible.bskorea.or.kr/bible/' + (cfg.version === 'NKRV' ? 'NKRV' : 'NKT') + '/' + ref;
  }

  function renderReaderShell() {
    var R = UI.reader;
    var bookOpts = BIBLE_BOOKS.map(function (b) { return '<option value="' + b.id + '"' + (b.id === R.book ? ' selected' : '') + '>' + b.kr + '</option>'; }).join('');
    var bk = Plans.BOOK[R.book];
    var chOpts = '';
    for (var c = 1; c <= bk.n; c++) chOpts += '<option value="' + c + '"' + (c === R.ch ? ' selected' : '') + '>' + c + '장</option>';
    var read = isRead(R.book, R.ch);
    var rates = [0.7, 0.8, 0.9, 1.0, 1.2, 1.5, 2.0];
    var inPlan = !!R.ctx;
    $('#reader').innerHTML =
      '<div class="reader-head">' +
        '<button class="iconbtn" data-act="close-reader" aria-label="닫기">✕</button>' +
        '<div class="picks"><select id="rBook">' + bookOpts + '</select><select id="rCh">' + chOpts + '</select></div>' +
        '<div class="ttl" id="rTitle">' + bk.kr + ' ' + R.ch + '장</div>' +
        '<button class="verbtn" data-act="ver-toggle" title="역본 바꾸기">' + verLabel() + '</button>' +
        '<button class="iconbtn" data-act="toggle-read" title="읽음 표시">' + (read ? '✅' : '○') + '</button>' +
      '</div>' +
      (inPlan ? '<div class="planbar">📅 ' + esc(Plans.kdateShort(R.ctx.date)) + ' 계획 순서 · ' + (R.ctx.at + 1) + ' / ' + R.ctx.items.length +
        ' — ' + esc(Plans.refRange(R.ctx.items)) + '</div>' : '') +
      '<div class="reader-scroll" id="rScroll"><div class="reader-body" id="rBody"><div class="empty">본문을 불러오는 중…</div></div></div>' +
      '<div class="ttsbar">' +
        '<button class="main" data-act="tts-play" id="ttsPlay">▶︎ ' + (cfg.listenMode === 'tts' ? '낭독' : '듣기') + '</button>' +
        '<button data-act="tts-prev">◀</button>' +
        '<button data-act="tts-next">▶</button>' +
        '<select id="ttsRate" aria-label="속도">' + rates.map(function (r2) { return '<option value="' + r2 + '"' + (Number(cfg.ttsRate) === r2 ? ' selected' : '') + '>' + r2.toFixed(1) + 'x</option>'; }).join('') + '</select>' +
        '<span class="sp"></span>' +
        '<label class="muted small nowrap"><input type="checkbox" id="autoNext"' + (cfg.autoNext ? ' checked' : '') + '> 이어 듣기</label>' +
        '<a class="platbtn" href="' + platformUrl() + '" target="_blank" rel="noopener" title="대한성서공회 성경플랫폼에서 이 장을 공식 음성으로 듣기">🎧 공식 음성</a>' +
        '<button class="iconbtn" data-act="reader-settings" title="읽기 설정">⚙</button>' +
      '</div>' +
      '<div class="reader-nav"><button class="btn x" data-act="prev-ch">‹ 이전 장</button>' +
        '<span class="mid" id="rPos">' + (R.verses ? R.verses.length + '절' : '') + '</span>' +
        '<button class="btn x" data-act="next-ch">다음 장 ›</button></div>';
    $('#rBook').onchange = function () { var b = this.value; openReader(b, Math.min(UI.reader.ch, Plans.BOOK[b].n), null); };
    $('#rCh').onchange = function () { loadChapter(UI.reader.book, Number(this.value)); };
    $('#ttsRate').onchange = function () {
      cfg.ttsRate = Number(this.value); Store.saveSettings(cfg);
      applyRate();                                  /* 배속을 바꾼 즉시 (음원 다시 열림에도 유지) */
      if (UI.reader && UI.reader.playing && UI.reader.mode === 'audio') syncAudioTick(true);
      if (UI.reader.playing && cfg.listenMode === 'tts') { stopPlay(true); startTTS(UI.reader.idx < 0 ? 0 : UI.reader.idx); }
    };
    $('#autoNext').onchange = function () { cfg.autoNext = this.checked; Store.saveSettings(cfg); };
    var sc = $('#rScroll');
    /* 사용자가 실제로 스크롤했을 때만 '끝까지 읽음'으로 본다 */
    sc.addEventListener('touchstart', function () { sc._user = true; }, { passive: true });
    sc.addEventListener('touchmove', function () { sc._user = true; }, { passive: true });
    sc.addEventListener('wheel', function () { sc._user = true; }, { passive: true });
    sc.addEventListener('keydown', function () { sc._user = true; });
    sc.onscroll = function () {
      var R2 = UI.reader; if (!R2 || !R2.verses) return;
      if (!sc._user) return;                       /* 프로그램이 옮긴 스크롤(낭독 따라가기)은 세지 않는다 */
      if (sc.scrollHeight <= sc.clientHeight + 40) return;   /* 화면에 다 들어오는 장은 자동 체크하지 않는다 */
      if (sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 8) {
        if (!R2._doneFor) { R2._doneFor = R2.book + '.' + R2.ch; markCurrentRead(); }
      }
    };
  }
  function renderVerses() {
    var R = UI.reader; if (!R || !R.verses) return;
    var mark = Store.get('mark', R.book + '.' + R.ch) || { hl: {}, bm: {} };
    var html = R.verses.map(function (t, i) {
      var n = i + 1;
      var cls = 'v' + (mark.hl && mark.hl[n] ? ' hl-' + mark.hl[n] : '');
      var x = (g_cmt() && Comment.hasVerse(R.book, R.ch, n)) ? Comment.verse(R.book, R.ch, n) : '';
      return '<div class="' + cls + '" id="v' + n + '" data-v="' + n + '"><span class="no" data-act="verse-menu" data-v="' + n + '">' + n + '</span>' +
        esc(t) + (mark.bm && mark.bm[n] ? '<span class="bm">★</span>' : '') +
        (x ? '<button class="vxc" data-act="xnote" data-v="' + n + '" title="이 절 해설">📖</button>' +
             '<div class="vx" id="vx' + n + '" hidden><span class="vx-ic">📖</span>' + esc(x) + '</div>' : '') +
        '</div>';
    }).join('');
    $('#rBody').innerHTML = summaryBanner(R) + html;
    $('#rPos').textContent = R.verses.length + '절';
    var head = $('#rTitle'); if (head) head.textContent = Plans.BOOK[R.book].kr + ' ' + R.ch + '장';
    var vt = document.querySelector('[data-act="ver-toggle"]');
    if (vt) vt.textContent = verLabel();
  }
  function g_cmt() { return !!window.Comment; }
  /* 본문 위에 놓는 “이 장 3줄 요약 · 핵심 질문” */
  function summaryBanner(R) {
    if (!g_cmt()) return '';
    var bk = Plans.BOOK[R.book] ? Plans.BOOK[R.book].kr : R.book;
    var sum = null;
    try { sum = Comment.summary(R.book, R.ch, R.verses, bk); } catch (e) { sum = null; }
    if (!sum || !sum.lines) return '';
    var auto = sum.kind === 'auto';
    var open = false;
    try { open = localStorage.getItem('bp.sum3') === '1'; } catch (e) {}
    return '<div class="sum3' + (auto ? ' auto' : '') + (open ? ' open' : '') + '" id="sum3">' +
      '<button class="sum3-h" data-act="sum3-toggle">' +
        '<span class="sum3-ic">' + (auto ? '📝' : '📖') + '</span>' +
        '<b>이 장 3줄 요약' + (auto ? ' (본문에서 자동)' : '') + '</b>' +
        '<span style="flex:1"></span><span class="sum3-arrow">▾</span>' +
      '</button>' +
      '<div class="sum3-b" id="sum3Body"' + (open ? '' : ' hidden') + '>' +
        '<ol class="sum3-l">' + sum.lines.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ol>' +
        (sum.q && sum.q.length ? '<div class="sum3-q"><b>핵심 질문</b>' +
          sum.q.map(function (x) { return '<div>· ' + esc(x) + '</div>'; }).join('') + '</div>' : '') +
        (sum.bg ? '<div class="sum3-bg"><b>배경</b> ' + esc(sum.bg) + '</div>' : '') +
        (sum.ap ? '<div class="sum3-ap"><b>적용</b> ' + esc(sum.ap) + '</div>' : '') +
        (auto ? '<div class="sum3-foot"><button class="chip" data-act="sum3-dict">📚 이 장의 낱말</button>' +
          '<span class="tiny muted" style="align-self:center">본문 낱말을 세어 만든 요약입니다</span></div>' : '') +
      '</div></div>';
  }
  /* 해설 시트에 넣는 절 해설·장 배경 */
  function verseCommentBox(book, ch, v) {
    if (!g_cmt()) return '';
    var own = Comment.verse(book, ch, v);
    var chap = Comment.chapter(book, ch);
    var h = '<div class="vx-sheet">';
    if (own) h += '<div class="vx-sheet-h">📖 이 절 해설</div><p>' + esc(own) + '</p>';
    if (chap && chap.bg) h += '<div class="vx-sheet-h">🧭 이 장의 배경</div><p>' + esc(chap.bg) + '</p>';
    if (!own && !chap) h += '<div class="vx-sheet-h">📖 해설</div><p class="muted">이 절의 내장 해설은 아직 없습니다. 본문 위의 <b>3줄 요약</b>과 사전을 함께 보세요.</p>';
    h += '</div>';
    return h;
  }
  /* 이 장에 나오는 사전 낱말을 시트로 보여 준다(통독 화면에는 사전 탭이 따로 없다) */
  function chapterTermsSheet() {
    var R = UI.reader; if (!R) return;
    var terms = g_cmt() ? Comment.terms((R.verses || []).join(' ')) : [];
    var html = '<div class="modal-head"><h3>📚 ' + esc(Plans.BOOK[R.book].kr) + ' ' + R.ch + '장의 낱말</h3>' +
      '<button class="iconbtn" data-act="close">✕</button></div>';
    html += terms.length ? terms.map(function (t) {
      return '<div class="card" style="padding:12px"><b>' + (t.k === '인물' ? '👤 ' : t.k === '지명' ? '📍 ' : '💡 ') +
        esc(t.n) + ' <span class="tiny muted">· ' + esc(t.k) + '</span></b>' +
        '<p class="small" style="margin:4px 0 0;line-height:1.65">' + esc(t.s) + '</p></div>';
    }).join('') : '<div class="empty">이 장에서 사전에 담긴 낱말을 찾지 못했습니다.</div>';
    openModal(html);
  }
  function loadChapter(book, ch) {
    var R = UI.reader;
    R.book = book; R.ch = ch; R.idx = -1; R.verses = null; R._doneFor = ''; R._autoPlay = false;
    $('#rBody').innerHTML = '<div class="empty">본문을 불러오는 중…</div>';
    Store.getText(book, ch, cfg.version).then(function (j) {
      if (!UI.reader || UI.reader.book !== book || UI.reader.ch !== ch) return;
      if (!j.ok) { $('#rBody').innerHTML = '<div class="empty">' + esc(j.message || '본문을 불러오지 못했습니다.') + ' <button class="mini-btn" data-act="retry-text">다시</button></div>'; return; }
      UI.reader.verses = j.verses;
      UI.reader._timing = null;
      buildTiming();
      renderReaderShell();
      renderVerses();
      var sc = $('#rScroll'); if (sc) sc.scrollTop = 0;
      updateNowPlaying();
      if (R._autoPlay) { R._autoPlay = false; startPlay(0); }
    });
  }
  function markCurrentRead() {
    var R = UI.reader; if (!R) return;
    if (isRead(R.book, R.ch)) return;
    markRead(R.book, R.ch, true);
    toast('읽음으로 표시했습니다');
    var btn = $('[data-act="toggle-read"]'); if (btn) btn.textContent = '✅';
    checkDayDone(R);
  }
  /* 그날 분량을 다 읽었는지 보고, 다 읽었으면 '오늘 마칠까요? 다음 날 이어서?'를 물어본다 */
  var doneShown = {};
  function checkDayDone(R) {
    if (!R || !R.ctx) return;
    var items = R.ctx.items || [];
    if (!items.length) return;
    var all = items.every(function (k) { var p = k.split('.'); return isRead(p[0], p[1]); });
    if (!all) return;
    var date = R.ctx.date;
    if (doneShown[date]) return;
    doneShown[date] = 1;
    openDayDoneCard(date, R.ctx.dayIdx);
  }
  function openDayDoneCard(date, dayIdx) {
    var plan = activePlan(); if (!plan) return;
    var day = plan.built.days[dayIdx]; if (!day) return;
    var nxt = nextDayWithItems(plan.built, dayIdx);
    openModal('<div class="modal-head"><h3>오늘 통독을 마쳤습니다 🎉</h3><button class="iconbtn" data-act="close">✕</button></div>' +
      '<p class="muted" style="margin-top:0">' + Plans.kdate(date) + ' · ' + esc(Plans.refRange(day.items)) + ' · ' + day.items.length + ' / ' + day.items.length + '장</p>' +
      '<div class="dd-q" style="margin:10px 0 4px"><b>오늘 통독을 마칠까요?<br>다음 날 통독도 이어서 할까요?</b></div>' +
      '<div class="modal-foot" style="flex-wrap:wrap;gap:8px">' +
        '<button class="btn x" data-act="finish-today" data-date="' + date + '">오늘은 여기까지</button>' +
        (nxt ? '<button class="btn" data-act="read-next" data-day="' + nxt.idx + '">다음 날 이어서 읽기 · ' + Plans.kdateShort(nxt.day.date) + '</button>' : '<span class="muted small">계획의 마지막 날입니다</span>') +
      '</div>');
  }
  function toggleRead() {
    var R = UI.reader; if (!R) return;
    var on = !isRead(R.book, R.ch);
    markRead(R.book, R.ch, on);
    var btn = $('[data-act="toggle-read"]'); if (btn) btn.textContent = on ? '✅' : '○';
    toast(on ? '읽음으로 표시했습니다' : '읽음 표시를 지웠습니다');
    if (on) checkDayDone(R); else delete doneShown[R.ctx ? R.ctx.date : ''];
  }
  function switchVersion() {
    cfg.version = cfg.version === 'NKRV' ? 'NKT' : 'NKRV';
    Store.saveSettings(cfg);
    if (UI.reader) {
      stopPlay();
      renderReaderShell();          /* 역본 이름·버튼을 먼저 바꾸고 본문을 불러온다 */
      loadChapter(UI.reader.book, UI.reader.ch);
    }
    toast(cfg.version === 'NKRV' ? '개역개정으로 바꿨습니다' : '새한글성경으로 바꿨습니다');
    if (UI.view === 'today') renderToday();
  }

  function verseMenu(v) {
    var R = UI.reader;
    var mark = Store.get('mark', R.book + '.' + R.ch) || { hl: {}, bm: {} };
    var cur = (mark.hl || {})[v] || '';
    var isBm = !!(mark.bm || {})[v];
    openModal('<div class="modal-head"><h3>' + Plans.BOOK[R.book].kr + ' ' + R.ch + '장 ' + v + '절</h3><button class="iconbtn" data-act="close">✕</button></div>' +
      '<p class="muted" style="margin-top:0">' + esc((R.verses[v - 1] || '').slice(0, 90)) + '…</p>' +
      verseCommentBox(R.book, R.ch, v) +
      '<div class="inlinelabel" style="margin:16px 0">형광펜 ' +
        ['y', 'g', 'b', 'p'].map(function (c) {
          var names = { y: '노랑', g: '연두', b: '하늘', p: '분홍' };
          return '<button class="mini-btn' + (cur === c ? ' on' : '') + '" data-act="hl" data-v="' + v + '" data-c="' + c + '">' + names[c] + '</button>';
        }).join('') + '<button class="mini-btn' + (cur ? '' : ' on') + '" data-act="hl" data-v="' + v + '" data-c="">없음</button></div>' +
      '<div class="inlinelabel"><button class="mini-btn' + (isBm ? ' on' : '') + '" data-act="bm" data-v="' + v + '">★ 북마크</button>' +
        '<button class="mini-btn" data-act="copy-v" data-v="' + v + '">⧉ 구절 복사</button>' +
        '<button class="mini-btn" data-act="play-v" data-v="' + v + '">▶ 이 절부터 듣기</button></div>');
  }
  function setHl(v, c) {
    var R = UI.reader; var id = R.book + '.' + R.ch;
    var mark = Store.get('mark', id) || { hl: {}, bm: {} };
    mark.hl = mark.hl || {};
    if (c) mark.hl[v] = c; else delete mark.hl[v];
    Store.save('mark', id, mark, 'private');
    closeModal(); renderVerses();
  }
  function toggleBm(v) {
    var R = UI.reader; var id = R.book + '.' + R.ch;
    var mark = Store.get('mark', id) || { hl: {}, bm: {} };
    mark.bm = mark.bm || {};
    if (mark.bm[v]) delete mark.bm[v]; else mark.bm[v] = 1;
    Store.save('mark', id, mark, 'private');
    closeModal(); renderVerses();
  }

  /* ---------- 듣기 (공식 음성 MP3 + 기기 음성) ---------- */
  var synth = window.speechSynthesis, utter = null, koVoice = null, audioEl = null;
  /* 안드로이드 앱(WebView) 안에서 열렸을 때: 화면이 꺼져도 이어 듣기 + 기기 음성(TTS) */
  function appBridge() { return window.DeoksinBible || null; }
  function bridgePlaying(on) {
    var b = appBridge();
    if (b && b.setPlaying) { try { b.setPlaying(!!on); } catch (e) {} }
  }
  function androidSpeak(text, rate) {
    var b = appBridge();
    if (!b || !b.speak) return false;
    try { b.speak(String(text), Number(rate) || 1); return true; } catch (e) { return false; }
  }
  window.__ttsDone = function () {
    var R = UI.reader;
    if (!R || !R.playing || R.mode !== 'tts') return;
    R.idx++;
    speakCurrent();
  };
  window.__ttsFail = function () {
    var R = UI.reader;
    if (!R || !R.playing) return;
    R.mode = 'audio';
    if (R.verses) { toast('기기 음성을 쓸 수 없어 공식 음성으로 재생합니다'); startPlay(R.idx < 0 ? 0 : R.idx); }
  };
  function pickVoice() {
    if (!synth) return null;
    var vs = synth.getVoices() || [];
    var ko = vs.filter(function (v) { return /ko(-|_)KR/i.test(v.lang) || v.lang === 'ko'; });
    return ko[0] || null;
  }
  if (synth) { koVoice = pickVoice(); synth.onvoiceschanged = function () { koVoice = koVoice || pickVoice(); }; }

  function ensureAudio() {
    if (audioEl) return audioEl;
    audioEl = new Audio();
    audioEl.preload = 'auto';
    audioEl.setAttribute('playsinline', '');
    audioEl.addEventListener('ended', function () { onPlayEnd(); });
    /* 배속은 음원이 새로 열릴 때 브라우저가 1.0으로 되돌리는 경우가 있어,
       메타데이터가 준비되고 재생이 시작될 때마다 다시 걸어 준다. */
    audioEl.addEventListener('loadedmetadata', function () { applyRate(); syncAudioTick(true); });
    audioEl.addEventListener('play', function () { applyRate(); });
    audioEl.addEventListener('seeked', function () { syncAudioTick(true); });
    audioEl.addEventListener('timeupdate', function () { syncAudioTick(false); });
    audioEl.addEventListener('error', function () {
      if (!UI.reader || !UI.reader.playing) return;
      if (UI.reader.mode === 'audio') {
        UI.reader.mode = 'tts';
        toast('공식 음성을 열지 못해 기기 음성으로 이어서 읽습니다');
        startTTS(UI.reader.idx < 0 ? 0 : UI.reader.idx);
      }
    });
    return audioEl;
  }
  function applyRate() {
    if (!audioEl) return;
    var r = Number(cfg.ttsRate) || 1;
    try { audioEl.defaultPlaybackRate = r; } catch (e) {}
    try { if (audioEl.playbackRate !== r) audioEl.playbackRate = r; } catch (e) {}
  }
  function useAudio() {
    if (cfg.listenMode === 'tts') return false;
    if (cfg.listenMode === 'official') return canOfficial();   /* 허용된 계정만 */
    if (cfg.version !== 'NKRV') return canOfficial();          /* 새한글성경: 서버 공식 음성(관리자·지정 1명)만 */
    return true;                                               /* 개역개정: 대한성서공회 MP3 */
  }
  /* 서버(Apps Script)를 거쳐 대한성서공회 공식 새한글성경 음성을 받는가 */
  function useServerAudio() {
    return cfg.version !== 'NKRV' && canOfficial();
  }
  function canOfficial() { return (Store.canOfficialAudio && Store.canOfficialAudio()) || false; }
  function officialOptLabel() {
    var u = S.me || {};
    return '대한성서공회 공식 음성' + (u.role === 'admin' ? '(관리자 전용)' : '(지정 계정)');
  }

  /* ---------- 절 위치 계산 (공식 MP3에는 절 타임스탬프가 없다) ----------
     · currentTime 은 배속과 상관없이 '지금 재생 중인 실제 위치'다. 배속을 곱하면 안 된다.
     · 장을 읽기 시작할 때 책·장 이름을 읽는 앞부분(intro)을 빼고,
       남은 시간을 절 글자 수(읽는 글자) 비례로 나눠 절마다 시작 시각을 잡는다.
       (1.0x·1.5x·2.0x 모두 같은 규칙 → 배속이 바뀌어도 절 표시가 어긋나지 않는다) */
  function spokenChars(t) { return String(t == null ? '' : t).replace(/[^0-9A-Za-z가-힣]/g, '').length; }
  function buildTiming() {
    var R = UI.reader; if (!R || !R.verses || !R.verses.length) return null;
    var bk = Plans.BOOK[R.book] || { kr: '' };
    /* "창세기 1장" 낭독 길이 — 책 이름이 길수록 조금 더 준다 (측정값: 1.2 + 0.16×글자수) */
    var intro = 1.2 + 0.16 * (String(bk.kr || '').length + String(R.ch).length);
    var pause = 4;                       /* 절 사이 쉼(글자 수 환산) */
    var cum = [0], i;
    for (i = 0; i < R.verses.length; i++) cum.push(cum[i] + spokenChars(R.verses[i]) + pause);
    R._timing = { intro: intro, cum: cum, total: cum[cum.length - 1] || 1 };
    R._lastAudioVerse = 0;
    return R._timing;
  }
  function timingOf() {
    var R = UI.reader; if (!R) return null;
    return R._timing || buildTiming();
  }
  function verseAtTime(t, dur) {
    var R = UI.reader, T = timingOf();
    if (!R || !T || !dur || !isFinite(dur)) return 1;
    var span = Math.max(1, dur - T.intro - 0.4);
    var f = (t - T.intro) / span;
    if (f <= 0) return 1;
    if (f >= 1) return R.verses.length;
    var target = f * T.total;
    var lo = 0, hi = R.verses.length - 1;
    while (lo < hi) {
      var mid = (lo + hi + 1) >> 1;
      if (T.cum[mid] <= target) lo = mid; else hi = mid - 1;
    }
    return lo + 1;
  }
  function timeOfVerse(v) {
    var T = timingOf();
    if (!T || !audioEl || !isFinite(audioEl.duration) || !audioEl.duration) return 0;
    var k = Math.max(1, Math.min((UI.reader.verses || []).length, Number(v) || 1));
    var span = Math.max(1, audioEl.duration - T.intro - 0.4);
    return Math.max(0, T.intro + (T.cum[k - 1] / T.total) * span);
  }

  function startPlay(fromVerse) {
    var R = UI.reader; if (!R || !R.verses) return;
    R.idx = Math.max(0, fromVerse || 0);
    R.playing = true;
    var btn = $('#ttsPlay'); if (btn) btn.textContent = '⏸ 일시정지';
    if (useAudio()) {
      R.mode = 'audio';
      var a = ensureAudio();
      var key = R.book + '.' + R.ch;
      if (!R._timing) buildTiming();
      var fromV = R.idx;                       /* 이 절부터 듣기: 그 절 위치로 이동 */
      var go = function () {
        applyRate();
        var bplay = $('#ttsPlay'); if (bplay) bplay.textContent = '⏸ 일시정지';
        if (fromV > 0) {
          var t0 = timeOfVerse(fromV + 1);
          if (t0 > 0) { try { a.currentTime = t0; } catch (e) {} }
        }
        var p = a.play();
        if (p && p.catch) p.catch(function () { /* 자동재생 거부 → 버튼 다시 누르면 재생 */ });
        syncAudioTick(true);
      };
      if (useServerAudio()) {
        /* 대한성서공회 공식 새한글성경 음성 — 서버가 교회 계정으로 로그인해 준 서명 주소로 재생 */
        if (a.getAttribute('data-key') === key && a.src && a.readyState >= 1 && !a.ended) {
          go();
        } else {
          var bprep = $('#ttsPlay'); if (bprep) bprep.textContent = '⏸ 준비 중…';
          highlightVerse(R.idx + 1, false);
          Store.officialAudio(R.book, R.ch).then(function (j) {
            if (!UI.reader || UI.reader.book !== R.book || UI.reader.ch !== R.ch) return;
            if (!j || !j.ok || !j.data || !j.data.url) {
              toast((j && j.message) || '공식 음성을 열지 못했습니다', 3200);
              if (j && j.error === 'forbidden') { S.me.audioVoice = false; cfg.listenMode = 'tts'; Store.saveSettings(cfg); }
              R.mode = 'tts';
              startTTS(R.idx < 0 ? 0 : R.idx);
              return;
            }
            a.setAttribute('data-key', key);
            try { a.defaultPlaybackRate = Number(cfg.ttsRate) || 1; } catch (e) {}
            a.src = j.data.url;
            if (a.readyState >= 1) go();
            else a.addEventListener('loadedmetadata', function once2() { a.removeEventListener('loadedmetadata', once2); go(); });
          });
          bridgePlaying(true);
          setMediaSession();
          return;
        }
      } else if (a.getAttribute('data-key') !== key) {
        a.setAttribute('data-key', key);
        try { a.defaultPlaybackRate = Number(cfg.ttsRate) || 1; } catch (e) {}
        a.src = audioUrlOf(R.book, R.ch);
      }
      if (!useServerAudio()) {
        if (a.readyState >= 1) go();
        else a.addEventListener('loadedmetadata', function once() { a.removeEventListener('loadedmetadata', once); go(); });
      }
      bridgePlaying(true);
      setMediaSession();
      highlightVerse(R.idx + 1, false);
      return;
    }
    R.mode = 'tts';
    startTTS(R.idx);
  }
  /* timeupdate 로 절 표시를 갱신하고, 혹시 timeupdate 가 끊기는 기기를 위해 1초 타이머도 둔다 */
  function syncAudioTick(force) {
    var R = UI.reader;
    if (!R || !R.playing || R.mode !== 'audio' || !audioEl) return;
    var dur = audioEl.duration;
    if (!dur || !isFinite(dur)) return;
    var n = verseAtTime(audioEl.currentTime, dur);
    if (n !== R._lastAudioVerse || force) {
      R._lastAudioVerse = n;
      R.idx = n - 1;
      highlightVerse(n, true);
      if (navigator.mediaSession) {
        try { navigator.mediaSession.setPositionState({ duration: dur, position: audioEl.currentTime, playbackRate: audioEl.playbackRate }); } catch (e) {}
      }
    }
  }
  function watchAudio() {
    clearInterval(watchAudio._t);
    watchAudio._t = setInterval(function () { syncAudioTick(false); }, 1000);
  }
  function highlightPlayingVerse() { highlightVerse(1, false); }
  function highlightVerse(n, follow) {
    $$('.reader-body .v').forEach(function (e) { e.classList.remove('speaking'); });
    var el = document.getElementById('v' + n);
    if (!el) return;
    el.classList.add('speaking');
    if (!follow) return;
    var sc = $('#rScroll');
    if (!sc) return;
    var box = sc.getBoundingClientRect(), rect = el.getBoundingClientRect();
    /* 이미 화면 가운데쯤 보이면 스크롤하지 않는다 (배속이 빠를 때 화면이 튀지 않게) */
    if (rect.top >= box.top + 40 && rect.bottom <= box.bottom - 60) return;
    var fast = (UI.reader && UI.reader.mode === 'audio' && (Number(cfg.ttsRate) || 1) >= 1.4);
    el.scrollIntoView({ block: 'center', behavior: fast ? 'auto' : 'smooth' });
  }
  function onPlayEnd() {
    var R = UI.reader; if (!R || !R.playing) return;
    markCurrentRead();
    if (cfg.autoNext) { goNext(true); return; }
    stopPlay(); toast('이 장을 다 읽었습니다');
  }
  function setMediaSession() {
    if (!('mediaSession' in navigator) || !UI.reader) return;
    try {
      var R = UI.reader;
      navigator.mediaSession.metadata = new MediaMetadata({
        title: Plans.BOOK[R.book].kr + ' ' + R.ch + '장',
        artist: (cfg.version === 'NKRV' ? '개역개정' : '새한글성경') + ' · 대한성서공회',
        album: '성경통독',
        artwork: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' }
        ]
      });
      navigator.mediaSession.setActionHandler('play', function () { togglePlay(); });
      navigator.mediaSession.setActionHandler('pause', function () { togglePlay(); });
      navigator.mediaSession.setActionHandler('nexttrack', function () { goNext(false); });
      navigator.mediaSession.setActionHandler('previoustrack', function () { goPrev(); });
    } catch (e) {}
  }
  function updateNowPlaying() {
    if (!UI.reader) return;
    var b = $('#ttsPlay');
    if (b) b.textContent = UI.reader.playing ? '⏸ 일시정지' : '▶︎ ' + (useAudio() ? '듣기' : '낭독');
    if (UI.reader.playing && useAudio()) setMediaSession();
  }

  function startTTS(fromIdx) {
    var R = UI.reader; if (!R || !R.verses) return;
    if (!synth && !appBridge()) return toast('이 브라우저는 읽어 주기(음성)를 지원하지 않습니다.');
    stopPlay(true);
    R.mode = 'tts';
    R.idx = Math.max(0, fromIdx || 0);
    R.playing = true;
    bridgePlaying(true);
    var btn = $('#ttsPlay'); if (btn) btn.textContent = '⏸ 일시정지';
    speakCurrent();
  }
  function speakCurrent() {
    var R = UI.reader; if (!R || !R.playing || R.mode !== 'tts') return;
    if (R.idx >= R.verses.length) {
      markCurrentRead();
      if (cfg.autoNext) { goNext(true); return; }
      stopPlay(); toast('이 장을 다 읽었습니다'); return;
    }
    var n = R.idx + 1;
    highlightVerse(n, true);
    var txt = R.verses[R.idx];
    if (androidSpeak(txt, Number(cfg.ttsRate) || 1)) return;   /* 안드로이드 앱: 기기 음성 */
    utter = new SpeechSynthesisUtterance(txt);
    utter.lang = 'ko-KR';
    if (koVoice) utter.voice = koVoice;
    utter.rate = Number(cfg.ttsRate) || 1;
    utter.onend = function () { if (!UI.reader || !UI.reader.playing) return; UI.reader.idx++; speakCurrent(); };
    utter.onerror = function () { if (UI.reader && UI.reader.playing) { UI.reader.idx++; setTimeout(speakCurrent, 150); } };
    synth.speak(utter);
  }
  function stopPlay(keepFlag) {
    if (synth) { try { synth.cancel(); } catch (e) {} }
    var b = appBridge();
    if (b && b.stopSpeak) { try { b.stopSpeak(); } catch (e) {} }
    if (audioEl) { try { audioEl.pause(); } catch (e) {} clearInterval(watchAudio._t); }
    if (UI.reader) UI.reader.playing = false;
    bridgePlaying(false);
    if (!keepFlag) { var btn = $('#ttsPlay'); if (btn) btn.textContent = '▶︎ ' + (useAudio() ? '듣기' : '낭독'); }
    $$('.reader-body .v').forEach(function (e) { e.classList.remove('speaking'); });
  }
  function togglePlay() {
    var R = UI.reader; if (!R) return;
    if (R.playing) {
      if (R.mode === 'audio' && audioEl) { audioEl.pause(); R.playing = false; bridgePlaying(false); var b = $('#ttsPlay'); if (b) b.textContent = '▶︎ 이어 듣기'; }
      else { if (synth) synth.pause(); var bb = appBridge(); if (bb && bb.stopSpeak) { try { bb.stopSpeak(); } catch (e) {} } R.playing = false; bridgePlaying(false); var b2 = $('#ttsPlay'); if (b2) b2.textContent = '▶︎ 이어 듣기'; }
      return;
    }
    if (R.mode === 'audio' && audioEl && audioEl.src && audioEl.currentTime > 0 && !audioEl.ended) {
      R.playing = true; audioEl.play(); bridgePlaying(true); var b3 = $('#ttsPlay'); if (b3) b3.textContent = '⏸ 일시정지'; watchAudio(); return;
    }
    if (R.mode === 'tts' && synth && synth.paused && R.idx >= 0) { synth.resume(); R.playing = true; bridgePlaying(true); var b4 = $('#ttsPlay'); if (b4) b4.textContent = '⏸ 일시정지'; return; }
    startPlay(R.idx < 0 ? 0 : R.idx);
  }

  /* ---------- 계획 순서 이동 ---------- */
  function currentTarget() { return { book: UI.reader.book, ch: UI.reader.ch }; }
  function siblingTargets() {
    /* 같은 날 계획 목록, 없으면 앞뒤 날짜 */
    var R = UI.reader; if (!R) return { items: null, at: -1 };
    if (R.ctx) return { items: R.ctx.items, at: R.ctx.items.indexOf(R.book + '.' + R.ch) };
    return { items: null, at: -1 };
  }
  function goNext(auto) {
    var R = UI.reader; if (!R) return;
    var sib = siblingTargets();
    if (sib.items && sib.at >= 0) {
      if (sib.at + 1 < sib.items.length) { moveTo(R.ctx.items[sib.at + 1], auto); return; }
      /* 그날 마지막 → 다음 읽는 날 첫 본문 */
      var plan = activePlan();
      if (plan && R.ctx) {
        var bi = R.ctx.dayIdx;
        for (var i = bi + 1; i < plan.built.days.length; i++) {
          if (plan.built.days[i].items.length) {
            toast('다음 읽기 · ' + Plans.kdateShort(plan.built.days[i].date));
            var ctx = { planId: plan.id, date: plan.built.days[i].date, dayIdx: i, items: plan.built.days[i].items.slice(), at: 0 };
            moveTo(ctx.items[0], auto, ctx); return;
          }
        }
      }
      stopPlay(); toast('계획의 마지막 본문입니다'); return;
    }
    /* 자유 읽기 → 성경 순서 */
    var bk = Plans.BOOK[R.book];
    if (R.ch < bk.n) { moveTo(R.book + '.' + (R.ch + 1), auto); return; }
    var idx = BIBLE_BOOKS.indexOf(bk);
    if (idx >= 0 && idx < BIBLE_BOOKS.length - 1) moveTo(BIBLE_BOOKS[idx + 1].id + '.1', auto);
    else { stopPlay(); toast('성경의 마지막 장입니다'); }
  }
  function goPrev() {
    var R = UI.reader; if (!R) return;
    var sib = siblingTargets();
    if (sib.items && sib.at >= 0) {
      if (sib.at > 0) { moveTo(R.ctx.items[sib.at - 1], false); return; }
      var plan = activePlan();
      if (plan && R.ctx) {
        for (var i = R.ctx.dayIdx - 1; i >= 0; i--) {
          var items = plan.built.days[i].items;
          if (items.length) {
            var ctx = { planId: plan.id, date: plan.built.days[i].date, dayIdx: i, items: items.slice(), at: items.length - 1 };
            toast('이전 읽기 · ' + Plans.kdateShort(plan.built.days[i].date));
            moveTo(items[items.length - 1], false, ctx); return;
          }
        }
      }
      stopPlay(); toast('계획의 첫 본문입니다'); return;
    }
    var bk = Plans.BOOK[R.book];
    if (R.ch > 1) { moveTo(R.book + '.' + (R.ch - 1), false); return; }
    var idx = BIBLE_BOOKS.indexOf(bk);
    if (idx > 0) moveTo(BIBLE_BOOKS[idx - 1].id + '.' + Plans.BOOK[BIBLE_BOOKS[idx - 1].id].n, false);
    else { stopPlay(); toast('성경의 첫 장입니다'); }
  }
  function moveTo(key, auto, ctx) {
    var p = String(key).split('.');
    var R = UI.reader;
    stopPlay();
    if (ctx) R.ctx = ctx;
    else if (R.ctx) {
      R.ctx.at = R.ctx.items.indexOf(key);
      if (R.ctx.at < 0) R.ctx = null;
    }
    R.book = p[0]; R.ch = Number(p[1]);
    renderReaderShell();
    loadChapter(p[0], Number(p[1]));
    if (auto) UI.reader._autoPlay = true;
  }

  /* ---------- 화면 꺼짐 방지 ---------- */
  var wake = null;
  function requestWake() {
    if (!('wakeLock' in navigator) || wake) return;
    try {
      navigator.wakeLock.request('screen').then(function (w) {
        wake = w;
        w.addEventListener('release', function () { wake = null; });
      }).catch(function () {});
    } catch (e) {}
  }
  function releaseWake() {
    if (wake) { try { wake.release(); } catch (e) {} wake = null; }
  }
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && cfg.wakeLock && UI.reader) requestWake();
  });

  function openReaderSettings() {
    var R = UI.reader;
    openModal('<div class="modal-head"><h3>읽기 설정</h3><button class="iconbtn" data-act="close">✕</button></div>' +
      '<div class="setrow"><b>역본</b><div class="inlinelabel">' +
        '<button class="mini-btn' + (cfg.version !== 'NKRV' ? ' on' : '') + '" data-act="set-ver" data-v="NKT">새한글성경</button>' +
        '<button class="mini-btn' + (cfg.version === 'NKRV' ? ' on' : '') + '" data-act="set-ver" data-v="NKRV">개역개정</button></div></div>' +
      '<div class="setrow"><b>글자 크기</b><div class="inlinelabel">' +
        [['small', '작게'], ['normal', '보통'], ['large', '크게'], ['xlarge', '아주 크게']].map(function (f) {
          return '<button class="mini-btn' + ((cfg.fontSize || 'normal') === f[0] ? ' on' : '') + '" data-act="font" data-v="' + f[0] + '">' + f[1] + '</button>';
        }).join('') + '</div></div>' +
      '<div class="setrow"><b>줄 간격</b><div class="inlinelabel">' +
        [['1.7', '좁게'], ['2', '보통'], ['2.3', '넓게']].map(function (l) {
          return '<button class="mini-btn' + (String(cfg.lineHeight || '2') === l[0] ? ' on' : '') + '" data-act="lh" data-v="' + l[0] + '">' + l[1] + '</button>';
        }).join('') + '</div></div>' +
      '<div class="setrow"><b>듣기 방법</b><div class="inlinelabel">' +
        '<button class="mini-btn' + (cfg.listenMode !== 'tts' && cfg.listenMode !== 'official' ? ' on' : '') + '" data-act="set-listen" data-v="audio">공식 음성(MP3)</button>' +
        (canOfficial() ? '<button class="mini-btn' + (cfg.listenMode === 'official' ? ' on' : '') + '" data-act="set-listen" data-v="official">' + officialOptLabel() + '</button>' : '') +
        '<button class="mini-btn' + (cfg.listenMode === 'tts' ? ' on' : '') + '" data-act="set-listen" data-v="tts">기기 음성(TTS)</button></div>' +
        '<p class="muted small" style="margin:8px 0 0">' + (canOfficial()
          ? '새한글성경 공식 음성은 <b>앱 안에서 바로</b> 재생됩니다(교회 계정으로 대한성서공회에 연결해 서버가 주소를 발급). 이 선택지는 관리자와 관리자가 지정한 한 사람에게만 보입니다.'
          : '공식 음성(대한성서공회 MP3)은 지금 <b>개역개정</b>으로 들을 수 있습니다. <b>새한글성경</b> 공식 음성은 관리자가 지정한 계정에서만 열립니다. 화면이 꺼져도 이어서 들으려면 공식 음성을 쓰세요.') + '</p></div>' +
      '<div class="setrow"><b>대한성서공회 공식 음성</b><p class="muted small" style="margin:0 0 8px">성경플랫폼에서 이 장을 열면 새한글성경·개역개정 공식 음성을 절 단위 표시와 함께 들을 수 있습니다(무료 회원 로그인).</p>' +
        '<a class="btn s" href="' + platformUrl() + '" target="_blank" rel="noopener">🎧 이 장을 성경플랫폼에서 듣기</a></div>' +
      '<div class="setrow"><b>음색</b><div class="inlinelabel">' +
        '<button class="mini-btn' + (cfg.audioVoice !== 'f' ? ' on' : '') + '" data-act="set-voice" data-v="m">남자</button>' +
        '<button class="mini-btn' + (cfg.audioVoice === 'f' ? ' on' : '') + '" data-act="set-voice" data-v="f">여자</button></div></div>' +
      '<div class="setrow"><b>화면 꺼짐 방지</b><label class="sw"><input type="checkbox" id="setWake"' + (cfg.wakeLock ? ' checked' : '') + '> 읽는 동안 화면 켜 두기</label></div>' +
      '<div class="setrow"><b>다음 장 이어 듣기</b><label class="sw"><input type="checkbox" id="setAuto"' + (cfg.autoNext ? ' checked' : '') + '> 장이 끝나면 다음 장으로</label></div>' +
      '<div class="modal-foot"><span class="muted small">' + (cfg.version === 'NKRV' ? '개역개정 · 대한성서공회 공식 음성' : (canOfficial() ? '새한글성경 · 대한성서공회 공식 음성' : '새한글성경 · 기기 음성으로 읽습니다')) + '</span><button class="btn" data-act="close">닫기</button></div>');
    var w = $('#setWake');
    if (w) w.onchange = function () {
      cfg.wakeLock = this.checked; Store.saveSettings(cfg);
      if (cfg.wakeLock) { requestWake(); toast('읽는 동안 화면이 꺼지지 않습니다'); } else { releaseWake(); toast('화면 꺼짐 방지를 껐습니다'); }
    };
    var a = $('#setAuto');
    if (a) a.onchange = function () { cfg.autoNext = this.checked; Store.saveSettings(cfg); };
  }

  /* ------------------------------------------------ 계획 화면 */
  function renderPlans() {
    var v = $('#view-plan');
    var list = myPlans();
    var act = activePlan();
    var read = readSet();
    var cards = list.map(function (p) {
      var pr = Plans.planProgress(p.doc, p.built, read);
      var owned = !!Store.get('plan', p.id);
      return '<div class="plan-card' + (act && act.id === p.id ? ' on' : '') + '">' +
        '<h4>' + esc(p.doc.name) + '</h4>' +
        '<div class="muted small">' + Plans.scopeLabel(p.doc.scope, p.doc.books) + ' · ' + (p.doc.method === 'mcheyne' ? '맥체인' : p.doc.method === 'chronological' ? '연대순' : p.doc.method === 'parallel' ? '구약·신약 함께' : '성경 순서') +
        ' · ' + (Number(p.doc.reps) || 1) + '독' + (planGid(p.doc) ? ' · 모임 계획' : '') + '</div>' +
        '<div class="bar"><i style="width:' + pr.pct + '%"></i></div>' +
        '<div class="muted small">' + pr.pct + '% · ' + Plans.kdateShort(p.doc.start) + ' ~ ' + Plans.kdateShort(p.built.endDate) + ' · ' + p.built.dayCount + '일</div>' +
        '<div class="today-actions" style="margin-top:12px">' +
          (act && act.id === p.id ? '<span class="chip">대표 계획</span>' : '<button class="btn s" data-act="set-plan" data-id="' + p.id + '">대표로</button>') +
          '<button class="btn x" data-act="plan-detail" data-id="' + p.id + '">일정표</button>' +
          (owned
            ? '<button class="btn d" data-act="plan-del" data-id="' + p.id + '">삭제</button>'
            : '<span class="muted small">' + (p.doc.author || '모임 리더') + '님이 만든 계획</span>') +
        '</div></div>';
    }).join('');
    v.innerHTML = modeBanner() + '<div class="pagehead"><h2>읽기 계획' + (modeId() ? ' · ' + esc(modeName()) : '') + '</h2><button class="btn" data-act="wizard">+ 새 계획</button></div>' +
      '<p class="muted">방식을 고르면 1년 통독 일정이 자동으로 만들어집니다. ' + (modeId() ? '모임 계획은 모임원 모두가 함께 봅니다.' : '여러 계획을 만들고 대표 계획을 바꿀 수 있습니다.') + '</p>' +
      (list.length ? '<div class="plan-grid" style="margin-top:16px">' + cards + '</div>' : '<div class="card empty">아직 계획이 없습니다. <b>+ 새 계획</b>으로 시작해 보세요.</div>');
  }

  function openWizard() {
    var W = { step: 1, method: 'canonical', scope: 'all', books: [], reps: 1, start: Plans.todayYmd(), weekdays: [0, 1, 2, 3, 4, 5, 6], goalType: 'year', endDate: Plans.addDays(Plans.todayYmd(), 364), perDay: 4, name: '' };
    var html = '<div class="modal-head"><h3>' + (modeId() ? esc(modeName()) + ' 모임 계획' : '새 읽기 계획') + '</h3><button class="iconbtn" data-act="close">✕</button></div>' +
      '<div class="steps" id="wSteps"><div class="on"></div><div></div><div></div><div></div></div><div id="wBody"></div>';
    openModal(html, true);
    window.__wiz = W;
    drawWizard();
  }
  function drawWizard() {
    var W = window.__wiz, b = $('#wBody');
    /* 다시 그리게 되더라도 책 목록 박스의 스크롤 위치를 잃지 않게 */
    var prevList = $('#wBookList'), keepScroll = (prevList && W.step === 2) ? prevList.scrollTop : null;
    $$('#wSteps div').forEach(function (d, i) { d.classList.toggle('on', i < W.step); });
    if (W.step === 1) {
      var methods = [
        ['canonical', '성경 순서대로', 'Canonical', '창세기부터 요한계시록까지 성경에 배열된 순서대로 읽습니다.'],
        ['parallel', '구약·신약 함께 읽기', 'Parallel', '구약과 신약을 함께 읽으며 각각의 흐름을 따라갑니다.'],
        ['chronological', '연대순 읽기', 'Chronological', '성경 속 사건의 역사적 흐름을 따라 읽습니다.'],
        ['mcheyne', '맥체인 성경 읽기', "M'Cheyne", '네 갈래의 본문을 함께 읽습니다. 하루에 성경 전체를 한 번, 신약과 시편은 두 번 읽습니다.'],
        ['custom', '나만의 읽기 계획', 'Custom', '원하는 성경 범위와 반복 횟수를 자유롭게 조합합니다.']
      ];
      b.innerHTML = '<h4 style="font-size:22px;margin-bottom:14px">무엇을 읽을까요?</h4>' +
        methods.map(function (m) {
          return '<div class="opt' + (W.method === m[0] ? ' on' : '') + '" data-act="wiz-method" data-v="' + m[0] + '"><div class="rad"></div>' +
            '<div><b>' + m[1] + ' <span style="font-family:var(--sans);font-size:12px;color:#98a094">' + m[2] + '</span></b><span>' + m[3] + '</span></div></div>';
        }).join('') +
        '<div class="modal-foot"><span></span><button class="btn" data-act="wiz-next">다음 →</button></div>';
    } else if (W.step === 2) {
      var scopeOpts = [['all', '성경 전체'], ['ot', '구약'], ['nt', '신약'], ['gospel', '복음서'], ['wisdom', '시가서'], ['epistle', '서신서'], ['custom', '직접 고르기']];
      var bookList = BIBLE_BOOKS.map(function (bk) {
        return '<label class="mini-btn' + (W.books.indexOf(bk.id) >= 0 ? ' on' : '') + '" style="margin:0 4px 6px 0;display:inline-block"><input type="checkbox" data-act="wiz-book" data-id="' + bk.id + '"' + (W.books.indexOf(bk.id) >= 0 ? ' checked' : '') + ' style="display:none">' + bk.kr + '</label>';
      }).join('');
      b.innerHTML = '<h4 style="font-size:22px;margin-bottom:6px">읽을 범위</h4>' +
        '<div class="muted" style="margin-bottom:12px">' + (W.method === 'mcheyne' ? '맥체인은 성경 전체를 기준으로 합니다.' : '범위를 고르고, 1년에 몇 독할지 정합니다.') + '</div>' +
        (W.method === 'mcheyne' ? '' : '<div class="opt-list">' + scopeOpts.map(function (o) {
          return '<span class="mini-btn' + (W.scope === o[0] ? ' on' : '') + '" data-act="wiz-scope" data-v="' + o[0] + '" style="margin:0 5px 8px 0;display:inline-block">' + o[1] + '</span>';
        }).join('') + '</div>' +
        (W.scope === 'custom' ? '<div id="wBookList" style="margin:8px 0 14px;max-height:170px;overflow:auto;border:1px solid var(--line);border-radius:10px;padding:10px">' + bookList + '</div>' : '')) +
        (W.method === 'mcheyne' ? '' : '<div class="inlinelabel" style="margin:14px 0">반복 <input type="number" min="1" max="10" id="wReps" value="' + W.reps + '"> 독' +
          '<span class="muted">· 1년 안에 같은 범위를 몇 번 읽을지</span></div>') +
        '<div class="est" id="wEst"></div>' +
        '<div class="modal-foot"><button class="btn x" data-act="wiz-back">이전</button><button class="btn" data-act="wiz-next">다음 →</button></div>';
      if (keepScroll) { var nl = $('#wBookList'); if (nl) nl.scrollTop = keepScroll; }
      var rp = $('#wReps');
      if (rp) rp.onchange = function () {
        W.reps = Math.max(1, Number(this.value) || 1);
        if (String(this.value) !== String(W.reps)) this.value = W.reps;
        drawEstimate();
      };
      drawEstimate();
    } else if (W.step === 3) {
      var dows = ['월', '화', '수', '목', '금', '토', '일'];
      var map = [1, 2, 3, 4, 5, 6, 0];
      b.innerHTML = '<h4 style="font-size:22px;margin-bottom:6px">목표와 요일</h4>' +
        '<div class="muted" style="margin-bottom:12px">기간을 정하면 하루 분량이 자동으로 나뉩니다.</div>' +
        '<div class="opt' + (W.goalType === 'year' ? ' on' : '') + '" data-act="wiz-goal" data-v="year"><div class="rad"></div><div><b>1년 동안 읽기</b><span>시작일부터 365일 안에 계획한 분량을 마칩니다.</span></div></div>' +
        '<div class="opt' + (W.goalType === 'end' ? ' on' : '') + '" data-act="wiz-goal" data-v="end"><div class="rad"></div><div><b>끝나는 날 정하기</b><span>목표 종료일까지 나눠 읽습니다.</span></div></div>' +
        '<div class="opt' + (W.goalType === 'perday' ? ' on' : '') + '" data-act="wiz-goal" data-v="perday"><div class="rad"></div><div><b>하루 장 수 정하기</b><span>하루에 몇 장씩 읽을지 정합니다.</span></div></div>' +
        '<div class="inlinelabel" style="margin:12px 0 6px">시작일 <input type="date" id="wStart" value="' + W.start + '">' +
          (W.goalType === 'end' ? ' · 목표 종료일 <input type="date" id="wEnd" value="' + W.endDate + '">' : '') +
          (W.goalType === 'perday' ? ' · 하루 <input type="number" min="1" max="30" id="wPer" value="' + W.perDay + '"> 장' : '') + '</div>' +
        '<div class="muted small" style="margin:10px 0 4px">읽을 요일</div>' +
        '<div>' + dows.map(function (d, i) {
          var dnum = map[i];
          return '<span class="mini-btn' + (W.weekdays.indexOf(dnum) >= 0 ? ' on' : '') + '" data-act="wiz-dow" data-v="' + dnum + '" style="margin:0 4px 6px 0;display:inline-block">' + d + '</span>';
        }).join('') + '</div>' +
        '<div class="est" id="wEst"></div>' +
        '<div class="modal-foot"><button class="btn x" data-act="wiz-back">이전</button><button class="btn" data-act="wiz-next">다음 →</button></div>';
      $('#wStart').onchange = function () { W.start = this.value; drawEstimate(); };
      if ($('#wEnd')) $('#wEnd').onchange = function () { W.endDate = this.value; drawEstimate(); };
      if ($('#wPer')) $('#wPer').onchange = function () { W.perDay = Math.max(1, Number(this.value) || 1); drawEstimate(); };
      drawEstimate();
    } else {
      var built = Plans.build(W);
      var name = W.name || Plans.autoName(W);
      b.innerHTML = '<h4 style="font-size:22px;margin-bottom:14px">' + esc(name) + '</h4>' +
        '<div class="row"><label class="f">계획 이름</label><input type="text" id="wName" value="' + esc(name) + '"></div>' +
        '<div class="kv" style="margin:14px 0">' +
          '<span class="k">읽을 범위</span><span>' + Plans.scopeLabel(W.scope, W.books) + ' × ' + (W.method === 'mcheyne' ? 1 : W.reps) + '회</span>' +
          '<span class="k">방식과 요일</span><span>' + ({ canonical: '성경 순서', parallel: '구약·신약 함께', chronological: '연대순', mcheyne: '맥체인', custom: '나만의' }[W.method]) + ' · ' + W.weekdays.map(function (d) { return Plans.DOW[d]; }).join('') + '</span>' +
          '<span class="k">시작일</span><span>' + W.start + '</span>' +
        '</div>' +
        '<div class="est"><div>전체 분량<b>' + nf(built.totalChapters) + '장</b></div>' +
          '<div>읽는 날<b>' + nf(built.dayCount) + '일</b></div>' +
          '<div>하루 평균<b>' + built.perDayAvg.toFixed(1) + '장</b></div>' +
          '<div>하루 최대<b>' + built.perDayMax + '장</b></div>' +
          '<div>하루 예상<b>' + minutes(built.perDayMax) + '</b></div>' +
          '<div>예상 완료<b>' + (built.endDate || '') + '</b></div></div>' +
        '<div class="muted small">첫 주</div>' +
        '<div class="days" style="max-height:180px;overflow:auto"><table>' + built.days.slice(0, 7).map(function (d) {
          return '<tr><td style="width:110px">' + Plans.kdateShort(d.date) + ' (' + Plans.DOW[Plans.dow(d.date)] + ')</td><td class="r">' + esc(Plans.refRange(d.items)) + '</td></tr>';
        }).join('') + '</table></div>' +
        '<div class="modal-foot"><button class="btn x" data-act="wiz-back">이전</button><button class="btn" data-act="wiz-save">이 계획으로 시작하기 →</button></div>';
      $('#wName').onchange = function () { W.name = this.value; };
    }
  }
  function drawEstimate() {
    var W = window.__wiz; var el = $('#wEst'); if (!el) return;
    var built = Plans.build(W);
    el.innerHTML = '<div>전체 분량<b>' + nf(built.totalChapters) + '장</b></div>' +
      '<div>읽는 날<b>' + nf(built.dayCount) + '일</b></div>' +
      '<div>하루 평균<b>' + built.perDayAvg.toFixed(1) + '장</b></div>' +
      '<div>하루 최대<b>' + built.perDayMax + '장</b></div>' +
      '<div>하루 예상<b>' + minutes(built.perDayMax) + '</b></div>' +
      '<div>예상 완료<b>' + (built.endDate || '') + '</b></div>';
  }
  function saveWizard() {
    var W = window.__wiz;
    var gid = modeId();
    var doc = {
      id: uid('plan'), name: W.name || Plans.autoName(W), method: W.method, scope: W.scope, books: W.books,
      reps: W.method === 'mcheyne' ? 1 : W.reps, start: W.start, weekdays: W.weekdays,
      goalType: W.goalType, endDate: W.endDate, perDay: W.perDay, createdAt: nowIso(),
      gid: gid || '', version: cfg.version
    };
    Store.save('plan', doc.id, doc, gid ? 'public' : 'private').then(function () {
      setActivePlan(doc.id);
      closeModal(); toast('계획을 만들었습니다');
      renderHeader(); route('today');
    });
  }

  function planDetail(id) {
    var p = null;
    myPlans().forEach(function (x) { if (x.id === id) p = x; });
    if (!p) return;
    var read = readSet();
    var rows = p.built.days.map(function (d, i) {
      var st = Plans.dayStatus(d, read);
      var isToday = d.date === Plans.todayYmd();
      return '<tr class="' + (st === 'done' ? 'done ' : '') + (isToday ? 'today ' : '') + '"><td style="width:104px">' + Plans.kdateShort(d.date) + ' <span class="muted small">' + Plans.DOW[Plans.dow(d.date)] + '</span></td>' +
        '<td>' + (d.items.map(function (k) { var q = k.split('.'); return '<a href="#" data-act="open-day" data-book="' + q[0] + '" data-ch="' + q[1] + '" data-day="' + i + '">' + Plans.BOOK[q[0]].kr + ' ' + q[1] + '</a>'; }).join('')) + '</td>' +
        '<td style="width:44px">' + (st === 'done' ? '✓' : '') + '</td></tr>';
    }).join('');
    window.__printPlan = p;
    openModal('<div class="modal-head"><h3>' + esc(p.doc.name) + '</h3><button class="iconbtn" data-act="close">✕</button></div>' +
      '<div class="muted small" style="margin-bottom:10px">' + p.built.totalChapters + '장 · ' + p.built.dayCount + '일 · 하루 평균 ' + p.built.perDayAvg.toFixed(1) + '장 · 예상 완료 ' + p.built.endDate + '</div>' +
      '<div class="today-actions no-print" style="margin-bottom:10px"><button class="btn s" data-act="print-plan">🖨 계획표 인쇄 / PDF</button>' +
      '<span class="muted small">인쇄 대화상자에서 ‘PDF로 저장’을 고르면 파일로 받을 수 있습니다.</span></div>' +
      '<div class="days" style="max-height:60vh;overflow:auto"><table><thead><tr><th>날짜</th><th>본문</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<div class="modal-foot"><span></span><button class="btn x" data-act="close">닫기</button></div>', true);
  }
  function printPlan() {
    var p = window.__printPlan; if (!p) return;
    var read = readSet();
    var rows = p.built.days.map(function (d) {
      var st = Plans.dayStatus(d, read);
      return '<tr><td>' + Plans.kdateShort(d.date) + ' (' + Plans.DOW[Plans.dow(d.date)] + ')</td><td>' + esc(Plans.refRange(d.items)) + '</td><td>' + (st === 'done' ? '✓' : '') + '</td></tr>';
    }).join('');
    var w = window.open('', '_blank');
    if (!w) return toast('팝업이 막혀 인쇄 창을 열지 못했습니다');
    w.document.write('<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>' + esc(p.doc.name) + ' 계획표</title>' +
      '<style>body{font-family:"Nanum Myeongjo",serif;padding:24px;color:#222}h1{font-size:20px;margin:0 0 4px}.m{font-size:12px;color:#666;margin-bottom:14px}' +
      'table{width:100%;border-collapse:collapse;font-size:12.5px}th,td{border-bottom:1px solid #ddd;padding:5px 6px;text-align:left}th{border-top:1px solid #333;border-bottom:1px solid #333}' +
      '@page{size:A4 portrait;margin:14mm}</style></head><body><h1>' + esc(p.doc.name) + ' · 성경통독 계획표</h1>' +
      '<div class="m">' + p.built.totalChapters + '장 · ' + p.built.dayCount + '일 · ' + p.doc.start + ' ~ ' + p.built.endDate + ' · 출력일 ' + Plans.kdate(Plans.todayYmd()) + '</div>' +
      '<table><thead><tr><th style="width:120px">날짜</th><th>본문</th><th style="width:30px">읽음</th></tr></thead><tbody>' + rows + '</tbody></table></body></html>');
    w.document.close();
    setTimeout(function () { w.print(); }, 400);
  }

  /* ------------------------------------------------ 통독 현황 */
  function renderProgress() {
    var v = $('#view-progress');
    var plan = activePlan();
    var read = readSet();
    var totalRead = 0;
    for (var k in read) totalRead++;
    var otRead = 0, ntRead = 0;
    for (var key in read) {
      var b = key.split('.')[0]; var bk = Plans.BOOK[b];
      if (!bk) continue;
      if (bk.ot) otRead++; else ntRead++;
    }
    var head = '<div class="pagehead"><h2>통독 현황' + (modeId() ? ' · ' + esc(modeName()) : '') + '</h2></div>';
    var planCard = '';
    if (plan) {
      var pr = Plans.planProgress(plan.doc, plan.built, read);
      planCard = '<div class="card"><div class="muted small">대표 계획 · ' + (cfg.version === 'NKRV' ? '개역개정' : '새한글') + '</div><h3 style="font-size:24px;margin:6px 0 2px">' + esc(plan.doc.name) + '</h3>' +
        '<div class="statgrid"><div><div class="v">' + pr.pct + '%</div><div class="l">계획 진행률 · ' + nf(pr.done) + ' / ' + nf(pr.total) + '장</div></div>' +
        '<div><div class="v">' + pr.uniPct + '%</div><div class="l">전체 계획 진행률 · ' + nf(pr.uniRead) + ' / ' + nf(pr.uniTotal) + '장</div></div></div>' +
        '<div class="muted small" style="margin-top:10px">성경 전체 완독 <b>' + nf(pr.completeReps) + '</b>회 · 누적 ' + nf(totalRead) + '장 읽음 · ' + Plans.kdateShort(plan.doc.start) + ' ~ ' + Plans.kdateShort(plan.built.endDate) + '</div></div>';
    }
    var otDots = '', ntDots = '';
    BIBLE_BOOKS.forEach(function (bk) {
      var s = '';
      for (var c = 1; c <= bk.n; c++) {
        var on = read[bk.id + '.' + c];
        s += '<i class="' + (on ? 'on' : '') + '" title="' + bk.kr + ' ' + c + '장' + (on ? ' · 읽음' : '') + '"></i>';
      }
      if (bk.ot) otDots += s; else ntDots += s;
    });
    var bmap = BIBLE_BOOKS.map(function (bk) {
      var done = 0;
      for (var c = 1; c <= bk.n; c++) if (read[bk.id + '.' + c]) done++;
      var dots = '';
      for (var c2 = 1; c2 <= bk.n; c2++) dots += '<i class="' + (read[bk.id + '.' + c2] ? 'on' : '') + '" title="' + bk.kr + ' ' + c2 + '장"></i>';
      return '<div class="b" data-act="book-pick" data-book="' + bk.id + '"><div class="h"><b>' + bk.kr + '</b><span class="muted small">' + done + ' / ' + bk.n + '</span></div><div class="dots">' + dots + '</div></div>';
    }).join('');
    var teamHtml = '', segHtml = '';
    if (modeId()) {
      var gTab = UI.groupProg || 'day';
      segHtml = '<div class="seg"><button class="' + (gTab === 'day' ? 'on' : '') + '" data-act="gprog" data-v="day">오늘 현황</button>' +
        '<button class="' + (gTab === 'all' ? 'on' : '') + '" data-act="gprog" data-v="all">전체 현황</button></div>';
      if (gTab === 'all') {
        teamHtml = groupOverallCard();
      } else {
      var st = teamStatus(UI.date);
      var reads = msgReads();
      var items = st && st.items;
      var range = items && items.length ? Plans.refRange(items) : '';
      var rows = '';
      if (st) {
        rows = st.rows.map(function (r) {
          var mine = (S.me && S.me.id) === r.uid;
          var sentRead = 0;
          groupMsgs(modeId()).forEach(function (m) {
            if (m.doc.from === (S.me && S.me.id) && m.doc.to === r.uid && reads[m.id] && reads[m.id][r.uid]) sentRead++;
          });
          return '<div class="teamrow">' +
            '<div class="nm"><b>' + esc(r.name) + '</b>' + (mine ? ' <span class="muted small">(나)</span>' : '') +
              (r.role === 'leader' ? ' <span class="chip">리더</span>' : '') +
              '<div class="muted small">' + (r.total ? '오늘 ' + r.done + '/' + r.total + '장 · ' : '') + '전체 ' + nf(r.chapters) + '장(' + r.pct + '%)' +
              (sentRead ? ' · 쪽지 확인 ' + sentRead + '건' : '') + '</div></div>' +
            '<span class="sttag ' + (r.allDone ? 'ok' : 'wait') + '">' + (r.allDone ? '✅ 완료' : (r.total ? '⏳ ' + (r.total - r.done) + '장 남음' : '⏳ 미통독')) + '</span>' +
            (!mine && !r.allDone ? '<button class="mini-btn" data-act="msg-one" data-uid="' + esc(r.uid) + '" data-name="' + esc(r.name) + '">✉</button>' : '') +
            (!mine && !r.allDone ? '<button class="mini-btn" data-act="msg-sms" data-uid="' + esc(r.uid) + '" data-name="' + esc(r.name) + '">📱</button>' : '') +
            '</div>';
        }).join('');
      }
      var wait = st ? st.rows.filter(function (r) { return !r.allDone; }) : [];
      var dayBar = '<div class="inlinelabel" style="margin:0 0 10px">' +
        '<button class="mini-btn" data-act="day-prev">‹ 이전</button>' +
        '<b>' + Plans.kdateShort(UI.date) + ' (' + Plans.DOW[Plans.parseYmd(UI.date).getDay()] + ')</b>' +
        (UI.date < Plans.todayYmd() ? '<button class="mini-btn" data-act="day-next">다음 ›</button>' : '<button class="mini-btn" data-act="day-today">오늘</button>') + '</div>';
      var summary = st ? '<div class="inlinelabel" style="margin-bottom:8px">' +
        '<span class="sttag ok">✅ 통독 완료 ' + st.doneCount + '명</span>' +
        '<span class="sttag wait">⏳ 아직 안 읽음 ' + (st.total - st.doneCount) + '명</span></div>' : '';
      var bulk = wait.length ? '<div class="today-actions" style="margin-top:12px">' +
        '<button class="btn s" data-act="msg-bulk">✉ 미통독 ' + wait.length + '명에게 쪽지</button>' +
        '<button class="btn x" data-act="msg-copy">📋 독려 문구 복사</button></div>' : '<p class="muted small" style="margin-top:10px">오늘 분량을 모든 모임원이 읽었습니다. 🎉</p>';
      teamHtml = '<div class="card"><h3>모임 통독 현황</h3>' + dayBar + summary +
        '<div class="muted small" style="margin-bottom:8px">' + (range ? '오늘 본문 · ' + esc(range) : (st ? '이 날은 읽을 분량이 없습니다.' : '모임 계획이 없습니다.')) + '</div>' +
        (rows || '<p class="muted">모임원이 없습니다.</p>') + bulk + '</div>' +
        '<div class="card"><h3>모임원 전체 진도</h3>' +
          (st ? st.rows.map(function (r) {
            return '<div class="teamrow"><div class="nm">' + esc(r.name) + (r.uid === (S.me && S.me.id) ? ' <span class="muted small">(나)</span>' : '') + '</div>' +
              '<div class="mini"><i style="width:' + r.pct + '%"></i></div><span class="muted small" style="width:64px;text-align:right">' + nf(r.chapters) + '장</span></div>';
          }).join('') : '<p class="muted">모임원이 없습니다.</p>') + '</div>';
      }
    } else {
      var team = (S.team || []).map(function (t) {
        var pct = Math.min(100, Math.round(t.chapters * 100 / 1189));
        return '<div class="teamrow"><div class="nm">' + esc(t.name) + (t.id === (S.me && S.me.id) ? ' <span class="muted small">(나)</span>' : '') + '</div>' +
          '<div class="mini"><i style="width:' + pct + '%"></i></div><span class="muted small" style="width:64px;text-align:right">' + nf(t.chapters) + '장</span></div>';
      }).join('');
      teamHtml = '<div class="card"><h3>함께 읽는 성도</h3>' + (team || '<p class="muted">아직 함께 읽는 분이 없습니다.</p>') + '</div>';
    }
    v.innerHTML = modeBanner() + head + planCard +
      '<div class="card"><div style="display:flex;justify-content:space-between;align-items:center"><h3 style="margin:0">성경 전체 도트 지도</h3>' +
        '<span class="muted small">' + nf(otRead + ntRead) + ' / 1,189장</span></div>' +
        '<div class="dotmap"><div class="grp"><b>구약 929장 · ' + otRead + '장 읽음</b><div class="dotmap" style="margin:0">' + otDots + '</div></div>' +
        '<div class="grp"><b>신약 260장 · ' + ntRead + '장 읽음</b><div class="dotmap" style="margin:0">' + ntDots + '</div></div></div></div>' +
      '<div class="card"><h3>책별 상세 지도 <span class="muted small">66권</span></h3><p class="muted small">책을 누르면 장을 골라 바로 열 수 있습니다. 점 하나가 한 장입니다.</p><div class="bmap">' + bmap + '</div></div>' +
      segHtml + teamHtml;
  }

  /* 모임 전체 현황 카드 — 모임원별 누적 장수·목표 달성률·완료 일수·최근 읽은 때 */
  function groupOverallCard() {
    var ov = groupOverall(modeId());
    var rows = ov.rows.map(function (r) {
      var mine = (S.me && S.me.id) === r.uid;
      var last = r.lastYmd ? Plans.kdateShort(r.lastYmd) : '아직 없음';
      return '<div class="ovrow">' +
        '<div class="ovtop"><b>' + esc(r.name) + '</b>' + (mine ? ' <span class="muted small">(나)</span>' : '') +
          (r.role === 'leader' ? ' <span class="chip">리더</span>' : '') +
          '<span class="sttag ' + (r.pct >= 100 ? 'ok' : 'wait') + '">' + (r.pct >= 100 ? '✅ 목표 달성' : (r.chapters ? '⏳ ' + nf(r.chapters) + '장 · ' + r.pct + '%' : '⏳ 아직 시작 전')) + '</span></div>' +
        '<div class="mini"><i style="width:' + r.pct + '%"></i></div>' +
        '<div class="ovmeta">계획 달성 <b>' + r.pct + '%</b> · ' + nf(r.inPlan) + ' / ' + nf(r.goal) + '장 · 전체 누적 <b>' + nf(r.chapters) + '장</b><br>' +
          '통독 완료 <b>' + r.doneDays + '일</b>' + (r.pastDays ? ' / 지나간 ' + r.pastDays + '일' : '') +
          ' · 최근 읽은 때 <b>' + esc(last) + '</b>' + (r.todayTotal ? ' · 오늘 ' + r.todayDone + '/' + r.todayTotal + '장' : '') + '</div>' +
        (!mine && r.pct < 100 ? '<div class="ovacts"><button class="mini-btn" data-act="msg-one" data-uid="' + esc(r.uid) + '" data-name="' + esc(r.name) + '">✉ 쪽지</button>' +
          '<button class="mini-btn" data-act="msg-sms" data-uid="' + esc(r.uid) + '" data-name="' + esc(r.name) + '">📱 문자</button></div>' : '') +
        '</div>';
    }).join('');
    var weak = ov.rows.filter(function (r) { return r.pct < 100; });
    var none = ov.rows.filter(function (r) { return r.chapters === 0; });
    return '<div class="card"><h3>모임 전체 통독 현황</h3>' +
      '<p class="muted small" style="margin-top:0">목표 · ' + (ov.planName ? esc(ov.planName) + ' 전체 ' + nf(ov.goal) + '장' : '성경 전체 1,189장') + '</p>' +
      '<div class="ovsum"><span class="sttag ok">모임 평균 달성률 ' + ov.avg + '%</span>' +
        '<span class="sttag ok">목표 달성 ' + ov.fullCount + '명</span>' +
        '<span class="sttag wait">아직 시작 전 ' + ov.noneCount + '명</span>' +
        '<span class="sttag ok">오늘 완료 ' + ov.todayDone + ' / ' + ov.total + '명</span></div>' +
      (rows || '<p class="muted">모임원이 없습니다.</p>') +
      (weak.length ? '<div class="today-actions" style="margin-top:12px"><button class="btn s" data-act="msg-all-weak">✉ 전체 기준 독려 쪽지 (' + weak.length + '명)</button>' +
        '<button class="btn x" data-act="msg-copy-all">📋 독려 문구 복사</button></div>' : '<p class="muted small" style="margin-top:10px">모든 모임원이 목표를 채웠습니다. 🎉</p>') +
      (none.length ? '<p class="muted small">아직 한 장도 읽지 않은 성도 · ' + esc(none.map(function (r) { return r.name; }).join(', ')) + '</p>' : '') +
      '</div>';
  }

  /* ------------------------------------------------ 쪽지 쓰기·받기 */
  function msgTemplate(names, st) {
    var range = st && st.items && st.items.length ? Plans.refRange(st.items) : '오늘 본문';
    var who = names && names.length ? '{이름}님' : '성도님';
    return who + ', 오늘(' + Plans.kdateShort(UI.date) + ') 본문 ' + range + ' 아직이에요. 잠깐이라도 함께 읽어요! 📖';
  }
  function msgTemplateAll(names) {
    var ov = groupOverall(modeId());
    var who = names && names.length ? '{이름}님' : '성도님';
    return who + ', 우리 모임 전체 통독이 ' + ov.avg + '% 진행됐어요(오늘 ' + ov.todayDone + '/' + ov.total + '명 완료). 남은 분량도 함께 끝까지 읽어요! 📖';
  }
  function openMsgCompose(uids, names, tpl) {
    var st = teamStatus(UI.date);
    var list = (uids || []).slice();
    var nm = (names || []).slice();
    var one = list.length === 1;
    var savedPhones = {};
    try { savedPhones = JSON.parse(localStorage.getItem('bible.phones.v1') || '{}'); } catch (e) { savedPhones = {}; }
    var phone = one ? (savedPhones[list[0]] || '') : '';
    var body = tpl || msgTemplate(nm, st);
    openModal('<div class="modal-head"><h3>쪽지 보내기' + (one ? ' — ' + esc(nm[0] || '') : ' — ' + list.length + '명') + '</h3><button class="iconbtn" data-act="close">✕</button></div>' +
      '<p class="muted small">받는 사람 · ' + esc(nm.join(', ') || '모임원') + '<br>{이름}이라고 쓰면 받는 사람 이름으로 바뀝니다.</p>' +
      '<textarea id="msgBody" rows="5" style="width:100%;border:1px solid var(--line);border-radius:10px;padding:10px;font:inherit;line-height:1.5">' + esc(body) + '</textarea>' +
      (one ? '<div class="row" style="margin-top:10px"><label class="f">휴대폰 번호 (문자 보낼 때)</label><input type="tel" id="msgPhone" value="' + esc(phone) + '" placeholder="010-0000-0000"></div>' : '') +
      '<div class="modal-foot" style="flex-wrap:wrap;gap:8px">' +
        '<button class="btn x" data-act="msg-copy-modal">📋 복사</button>' +
        '<button class="btn x" data-act="msg-share" data-uids="' + esc(list.join(',')) + '" data-names="' + esc(nm.join(',')) + '">💬 카톡·공유</button>' +
        (one ? '<button class="btn x" data-act="msg-sms-modal" data-uid="' + esc(list[0]) + '">📱 문자</button>' : '') +
        '<button class="btn" data-act="msg-send" data-uids="' + esc(list.join(',')) + '" data-names="' + esc(nm.join(',')) + '">앱으로 보내기</button></div>' +
      '<p class="muted small" style="margin-top:8px">앱으로 보낸 쪽지는 그 성도가 앱에 들어와 동기화될 때 위쪽 알림에서 바로 확인합니다.</p>');
  }
  function msgBodyText() {
    var ta = $('#msgBody');
    return ta ? ta.value.trim() : '';
  }
  function renderMsgText(tpl, name) { return String(tpl || '').replace(/\{이름\}/g, name || '성도'); }
  function openInbox() {
    var gid = modeId();
    var list = inboxMsgs(gid);
    var html = '<div class="modal-head"><h3>받은 쪽지</h3><button class="iconbtn" data-act="close">✕</button></div>' +
      (list.length ? list.map(function (m) {
        var d = m.doc;
        return '<div class="msgcard' + (m.read ? '' : ' unread') + '">' +
          '<div class="mh"><b>' + esc(d.fromName || d.from || '') + '</b>' +
            '<span class="muted small">' + esc(shortDate(d.createdAt)) + (m.read ? ' · 읽음' : ' · 새 쪽지') + '</span></div>' +
          '<div class="mb">' + esc(d.body || '') + '</div>' +
          (m.read ? '' : '<div style="margin-top:8px"><button class="mini-btn on" data-act="msg-read" data-mid="' + esc(m.id) + '">확인했습니다</button></div>') +
          '</div>';
      }).join('') : '<p class="muted">받은 쪽지가 없습니다.</p>') +
      '<div class="modal-foot"><span></span><button class="btn" data-act="close">닫기</button></div>';
    openModal(html);
  }

  /* ------------------------------------------------ 묵상·기도 */
  function allPosts() {
    var mid = modeId();
    var mine = Store.list('note').map(function (r) { return Object.assign({ _mine: true, kind: 'note' }, r); })
      .concat(Store.list('prayer').map(function (r) { return Object.assign({ _mine: true, kind: 'prayer' }, r); }));
    var comm = (S.community || []).filter(function (c) { return c.uid && c.uid !== (S.me && S.me.id); })
      .map(function (c) { return { id: c.id, kind: c.kind, doc: c.doc, uid: c.uid, scope: 'public', updatedAt: c.updatedAt }; });
    var seen = {};
    var out = [];
    mine.concat(comm).forEach(function (r) {
      if (r.kind !== 'note' && r.kind !== 'prayer') return;
      if (r.doc && (r.doc.type === 'gmsg' || r.doc.type === 'gmsgread')) return;   /* 쪽지는 나눔 목록에서 뺀다 */
      if (r.doc && String(r.doc.type || '').indexOf('talk') === 0) return;          /* 말씀 묵상 나눔방 글은 나눔방에서만 */
      if (r.doc && r.doc.type === 'tnotice') return;
      var k = r.kind + ':' + r.id;
      if (seen[k]) return; seen[k] = 1;
      var gid = (r.doc && r.doc.gid) || '';
      if ((mid || '') !== gid) return;
      out.push(r);
    });
    return out.sort(function (a, b) { return String((b.doc && b.doc.createdAt) || '').localeCompare(String((a.doc && a.doc.createdAt) || '')); });
  }
  function renderShare() {
    var v = $('#view-share');
    var tab = UI.share.tab;
    var todayNote = myDayPosts('note', Plans.todayYmd())[0];
    var posts = allPosts().filter(function (p) { return p.kind === tab; });
    var q = UI.share.q.trim();
    if (q) {
      posts = posts.filter(function (p) {
        var d = p.doc || {};
        var hay = [d.title, d.body, d.author, shortDate(d.createdAt), d.ref && d.ref.label].join(' ');
        return hay.indexOf(q) >= 0;
      });
    }
    var names = { note: '묵상 나눔', prayer: '기도' };
    var sideList = posts.length ? posts.map(function (p) {
      var d = p.doc || {};
      return '<div class="side-item' + (UI.share.sel === p.id ? ' on' : '') + '" data-act="pick-post" data-id="' + p.id + '" data-kind="' + p.kind + '">' +
        '<b>' + esc(d.title || (d.body || '').slice(0, 30) || '(제목 없음)') + '</b>' +
        '<span>' + esc(shortDate(d.createdAt)) + ' · ' + esc(d.author || '') + (p.scope === 'public' ? ' · 공개' : ' · 나만') + '</span></div>';
    }).join('') : '<p class="muted small">아직 담은 글이 없습니다.</p>';
    var selected = null;
    posts.forEach(function (p) { if (p.id === UI.share.sel) selected = p; });
    if (!selected && posts.length) selected = posts[0];
    var draft = document.querySelector('[data-cmt]');
    var draftKey = draft ? draft.getAttribute('data-cmt') : '';
    var draftVal = draft ? draft.value : '';
    v.innerHTML = modeBanner() + '<div class="pagehead"><h2>묵상 · 기도' + (modeId() ? ' · ' + esc(modeName()) : '') + '</h2><div class="today-actions">' +
        '<button class="btn s' + (tab === 'note' ? '' : ' g') + '" data-act="share-tab" data-v="note">묵상 나눔</button>' +
        '<button class="btn s' + (tab === 'prayer' ? '' : ' g') + '" data-act="share-tab" data-v="prayer">기도</button>' +
        '<button class="btn" data-act="new-post">' + (tab === 'note' && todayNote ? '✎ 오늘 묵상 수정' : '+ 새 글') + '</button></div></div>' +
      '<div class="share-wrap"><div class="share-side"><div class="side-h"><h3>' + names[tab] + ' <span class="muted small">' + posts.length + '편</span></h3></div>' +
        '<div class="searchbox"><input type="text" id="shareQ" placeholder="내용·작성자·날짜 검색" value="' + esc(UI.share.q) + '"></div>' +
        '<div class="side-list">' + sideList + '</div></div>' +
        '<div class="share-main">' + (selected ? postHtml(selected) : '<div class="card empty">' + names[tab] + '을 남겨 보세요.<br><button class="btn" data-act="new-post" style="margin-top:12px">+ 새 글 쓰기</button></div>') + '</div></div>';
    if (draftKey && draftVal) {
      var again = document.querySelector('[data-cmt="' + draftKey + '"]');
      if (again) again.value = draftVal;
    }
    var qi = $('#shareQ');
    if (qi) qi.oninput = function () { UI.share.q = this.value; renderShare(); setTimeout(function () { var e = $('#shareQ'); if (e) { e.focus(); e.setSelectionRange(e.value.length, e.value.length); } }, 0); };
  }
  function shortDate(iso) { if (!iso) return ''; var d = new Date(iso); return (d.getMonth() + 1) + '/' + d.getDate(); }
  function targetKey(kind, id) { return kind + ':' + id; }

  function commentsOf(kind, id) {
    var key = targetKey(kind, id), out = [];
    Store.list('comment').forEach(function (r) { if (r.doc && r.doc.target === key && !r.doc.deleted) out.push(r.doc); });
    (S.community || []).forEach(function (c) { if (c.kind === 'comment' && c.doc && c.doc.target === key) out.push(c.doc); });
    var own = Store.get(kind, id);
    if (own && own.comments) out = out.concat(own.comments);
    out.sort(function (a, b) { return String(a.at || '').localeCompare(String(b.at || '')); });
    return out;
  }
  function reactionsOf(kind, id) {
    var key = targetKey(kind, id), out = { amen: [], cheer: [] };
    Store.list('reaction').forEach(function (r) { if (r.doc && r.doc.target === key && out[r.doc.type]) out[r.doc.type].push(r.doc.uid); });
    (S.community || []).forEach(function (c) {
      if (c.kind === 'reaction' && c.doc && c.doc.target === key && out[c.doc.type]) out[c.doc.type].push(c.uid);
    });
    var own = Store.get(kind, id);
    if (own) { if (own.amen) out.amen = out.amen.concat(own.amen); if (own.cheer) out.cheer = out.cheer.concat(own.cheer); }
    return out;
  }

  function postHtml(p) {
    var d = p.doc || {};
    var refs = d.ref && d.ref.label ? '<span class="ref">📖 ' + esc(d.ref.label) + '</span>' : '';
    var cmts = commentsOf(p.kind, p.id);
    var cmtHtml = cmts.map(function (c) { return '<div class="comment"><b>' + esc(c.author || '성도') + '</b><span class="t">' + esc(shortDate(c.at)) + '</span><div>' + esc(c.body) + '</div></div>'; }).join('');
    var re = reactionsOf(p.kind, p.id);
    var myId = (S.me && S.me.id) || '';
    var imAmen = re.amen.indexOf(myId) >= 0, imCheer = re.cheer.indexOf(myId) >= 0;
    return '<div class="post" data-post="' + p.id + '"><div class="ph"><span class="badge">' + (p.kind === 'note' ? '묵상' : '기도') + '</span>' +
      '<b>' + esc(d.author || (p._mine ? (S.me && S.me.name) : '성도')) + '</b><span>' + esc(shortDate(d.createdAt)) + (d.editedAt ? ' · 고침' : '') + '</span>' +
      (p.scope === 'public' ? '<span class="badge" style="background:#f3f2e6;color:#7b6a3a">' + (d.gid ? '모임 나눔' : '공동체 나눔') + '</span>' : '<span class="badge" style="background:#efefef;color:#777">나만 보기</span>') +
      (p._mine ? '<span class="muted small">내 글</span>' : '') + '</div>' +
      (d.title ? '<h4>' + esc(d.title) + '</h4>' : '') +
      refs + '<div class="body">' + esc(d.body || '') + '</div>' +
      '<div class="acts">' +
        '<button class="mini-btn' + (imAmen ? ' on' : '') + '" data-act="react" data-id="' + p.id + '" data-kind="' + p.kind + '" data-r="amen">🙏 아멘 ' + (re.amen.length || '') + '</button>' +
        '<button class="mini-btn' + (imCheer ? ' on' : '') + '" data-act="react" data-id="' + p.id + '" data-kind="' + p.kind + '" data-r="cheer">💚 응원 ' + (re.cheer.length || '') + '</button>' +
        (p._mine ? '<button class="mini-btn" data-act="edit-post" data-id="' + p.id + '" data-kind="' + p.kind + '">수정</button>' : '') +
        (p._mine ? '<button class="mini-btn" data-act="del-post" data-id="' + p.id + '" data-kind="' + p.kind + '">삭제</button>' : '') +
      '</div>' +
      '<div class="comments"><div class="muted small">코멘트 ' + cmts.length + '</div>' + cmtHtml +
        '<div class="comment-form"><input type="text" placeholder="코멘트 남기기" data-cmt="' + p.id + '" data-kind="' + p.kind + '"><button class="btn s" data-act="add-comment" data-id="' + p.id + '" data-kind="' + p.kind + '">남기기</button></div></div></div>';
  }

  /* 오늘 내가 (지금 모드에서) 남긴 글 — 묵상은 하루 1건 */
  function myDayPosts(kind, ymd) {
    var mid = modeId();
    return Store.list(kind).filter(function (r) {
      var d = r.doc || {};
      if (!d || d.deleted || d.type) return false;
      if (String(d.gid || '') !== String(mid || '')) return false;
      return localYmd(d.createdAt) === ymd;
    }).sort(function (a, b) { return String((a.doc || {}).createdAt || '').localeCompare(String((b.doc || {}).createdAt || '')); });
  }

  function newPost(kind) {
    var tab = kind || UI.share.tab;
    if (tab === 'note') {
      var today = myDayPosts('note', Plans.todayYmd());
      if (today.length) { toast('오늘 묵상은 하루 1건입니다. 남긴 글을 고칠 수 있습니다.'); return openPostForm('note', today[0]); }
    }
    openPostForm(tab, null);
  }
  function editPost(kind, id) {
    var kind2 = kind || 'note';
    var row = null;
    Store.list(kind2).forEach(function (r) { if (r.id === id) row = r; });
    if (!row) return toast('글을 찾지 못했습니다. 동기화한 뒤 다시 해 보세요.');
    openPostForm(kind2, row);
  }
  function openPostForm(tab, existing) {
    var d = existing ? (existing.doc || {}) : null;
    var plan = activePlan();
    var today = plan ? plan.built.days[Plans.todayIndex(plan.built, Plans.todayYmd())] : null;
    var refLabel = d ? ((d.ref && d.ref.label) || '') : (today ? Plans.refRange(today.items) : '');
    var scope = d ? (d.scope === 'private' ? 'private' : 'public') : 'public';
    openModal('<div class="modal-head"><h3>' + (d ? '글 수정 · ' : '') + (tab === 'note' ? '묵상 나눔' : '기도') + (modeId() ? ' · ' + esc(modeName()) : '') + '</h3><button class="iconbtn" data-act="close">✕</button></div>' +
      (d ? '<p class="muted small" style="margin-top:0">' + esc(shortDate(d.createdAt)) + '에 남긴 글을 고칩니다.' + (tab === 'note' ? ' (묵상은 오늘 1건씩)' : '') + '</p>' : '') +
      '<div class="row"><label class="f">제목</label><input type="text" id="pTitle" value="' + esc(d ? (d.title || '') : '') + '" placeholder="' + (tab === 'note' ? '오늘 마음에 남은 말씀' : '기도 제목') + '"></div>' +
      '<div class="row"><label class="f">본문</label><textarea id="pBody" placeholder="' + (tab === 'note' ? '마음에 남은 말씀이나 생각을 적어 보세요.' : '기도 제목과 내용을 적어 주세요.') + '">' + esc(d ? (d.body || '') : '') + '</textarea></div>' +
      '<div class="row"><label class="f">본문 범위</label><input type="text" id="pRef" value="' + esc(refLabel) + '"></div>' +
      '<div class="inlinelabel"><label><input type="radio" name="pScope" value="public"' + (scope === 'public' ? ' checked' : '') + '> ' + (modeId() ? '모임 나눔' : '공동체 나눔') + '</label>' +
      '<label><input type="radio" name="pScope" value="private"' + (scope === 'private' ? ' checked' : '') + '> 나만 보기</label></div>' +
      '<div class="modal-foot"><button class="btn x" data-act="close">취소</button><button class="btn" data-act="save-post" data-kind="' + tab + '" data-id="' + (existing ? existing.id : '') + '">' + (d ? '수정 저장' : (tab === 'note' ? '나누기' : '올리기')) + '</button></div>');
  }
  function savePost(kind, id) {
    var title = $('#pTitle').value.trim(), body = $('#pBody').value.trim();
    var ref = $('#pRef').value.trim();
    var scope = (document.querySelector('input[name=pScope]:checked') || {}).value || 'public';
    if (!body) return toast('내용을 적어 주세요.');
    var prev = id ? Store.get(kind, id) : null;
    if (!prev && kind === 'note') {
      var today = myDayPosts('note', Plans.todayYmd());
      if (today.length) { toast('오늘 묵상은 하루 1건입니다. 남긴 글을 고칠 수 있습니다.'); return openPostForm('note', today[0]); }
    }
    var doc;
    if (prev) {
      doc = Object.assign({}, prev, {
        title: title, body: body, ref: { label: ref }, scope: scope,
        gid: scope === 'public' ? (modeId() || '') : '',
        editedAt: nowIso()
      });
      if (!doc.createdAt) doc.createdAt = nowIso();
      if (!doc.id) doc.id = id;
    } else {
      doc = {
        id: uid(kind), title: title, body: body, ref: { label: ref }, scope: scope,
        author: (S.me && S.me.name) || '', authorId: (S.me && S.me.id) || '',
        gid: scope === 'public' ? (modeId() || '') : '',
        createdAt: nowIso(), comments: [], amen: [], cheer: []
      };
    }
    Store.save(kind, doc.id, doc, scope);
    UI.share.sel = doc.id; closeModal();
    toast(prev ? '글을 고쳤습니다' : '내용을 남겼습니다');
    if (UI.view === 'share') renderShare();
    else if (UI.view === 'today') renderToday();
    else route(UI.view);
  }

  function react(id, kind, r) {
    var me = (S.me && S.me.id) || 'me';
    var rid = targetKey(kind, id) + '|' + me;
    var cur = Store.get('reaction', rid);
    if (cur && cur.type === r) return Store.del('reaction', rid).then(function () { renderShare(); });
    Store.save('reaction', rid, { target: targetKey(kind, id), type: r, uid: me, at: nowIso() }, 'public');
    renderShare();
    toast(r === 'amen' ? '아멘으로 함께했습니다' : '응원을 보냈습니다');
  }
  function addComment(id, kind) {
    var input = document.querySelector('[data-cmt="' + id + '"]');
    var body = (input && input.value || '').trim();
    if (!body) return;
    var cid = uid('c');
    var post = Store.get(kind, id);
    var scope = post ? (((Store.S.docs[kind] || {})[id] || {}).scope || 'public') : 'public';
    Store.save('comment', cid, { target: targetKey(kind, id), body: body, author: (S.me && S.me.name) || '성도', at: nowIso() }, scope);
    if (input) input.value = '';
    renderShare(); toast('코멘트를 남겼습니다');
  }

  /* ------------------------------------------------ 일정 달력 */
  function allEvents() {
    var mid = modeId();
    var out = Store.list('event').filter(function (r) { return r.doc && !r.doc.deleted && (!r.doc.gid || r.doc.gid === mid || !mid); })
      .map(function (r) { return { id: r.id, doc: r.doc, mine: true }; });
    (S.community || []).forEach(function (c) {
      if (c.kind !== 'event' || !c.doc) return;
      if (c.uid === (S.me && S.me.id)) return;
      if (c.doc.gid && c.doc.gid !== mid) return;
      out.push({ id: c.id, doc: c.doc, uid: c.uid });
    });
    var seen = {};
    return out.filter(function (e) { if (seen[e.id]) return false; seen[e.id] = 1; return true; });
  }
  /* 기간 일수 — 종료일이 없거나 잘못되면 당일(1일) */
  function evSpan(d) {
    if (!d || !d.date || !d.endDate) return 1;
    var n = Plans.diffDays(String(d.date), String(d.endDate)) + 1;
    if (!(n > 0)) return 1;
    return Math.min(n, 366);
  }
  /* 기간을 '11.29 ~ 12.01 (2박 3일)' 로 */
  function fmtMd(s) { return pad2(Number(s.slice(5, 7))) + '.' + pad2(Number(s.slice(8, 10))); }
  function evRangeText(d, start) {
    var span = evSpan(d);
    if (span <= 1) return '';
    var st = start || String(d.date);
    var en = Plans.addDays(st, span - 1);
    return fmtMd(st) + ' ~ ' + fmtMd(en) + ' (' + (span - 1) + '박 ' + span + '일)';
  }
  function lastDayOf(y, m) { return new Date(y, m, 0).getDate(); }
  function monthDiff(a, b) { return (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + (Number(b.slice(5, 7)) - Number(a.slice(5, 7))); }
  var REP_STEP = { monthly: 1, quarterly: 3, semiannual: 6, yearly: 12 };
  /* 그 날짜가 되풀이 주기의 시작일인지 — 당일·매주·매달·분기·반기·매년 (예전 '2일마다'도 그대로 동작) */
  function isOccStart(d, s) {
    var base = String(d.date);
    if (s === base) return true;
    if (s <= base) return false;
    var rep = d.repeat || 'none';
    if (rep === 'none') return false;
    if (rep === 'd2') return Plans.diffDays(base, s) % 2 === 0;
    if (rep === 'weekly') return Plans.diffDays(base, s) % 7 === 0;
    var step = REP_STEP[rep];
    if (!step) return false;
    var mo = monthDiff(base, s);
    if (mo <= 0 || mo % step !== 0) return false;
    var bd = Number(base.slice(8, 10));
    return Number(s.slice(8, 10)) === Math.min(bd, lastDayOf(Number(s.slice(0, 4)), Number(s.slice(5, 7))));
  }
  /* 이 날짜에 걸쳐 있는 일정의 시작일 — 기간 일정은 시작일부터 종료일까지 매일 이어진다 */
  function evOccStart(d, dateStr) {
    if (!d || !d.date) return '';
    var base = String(d.date);
    if (d.type === 'birthday') {
      if (d.lunar) {
        var yy = Number(dateStr.slice(0, 4));
        var so = Lunar.toSolar(yy, Number(base.slice(5, 7)), Number(base.slice(8, 10)));
        return so === dateStr ? dateStr : '';
      }
      return base.slice(5) === dateStr.slice(5) ? dateStr : '';
    }
    var span = evSpan(d);
    for (var k = 0; k < span; k++) {
      var s = Plans.addDays(dateStr, -k);
      if (s < base) break;
      if (isOccStart(d, s)) return s;
    }
    return '';
  }
  function eventOnDate(d, dateStr) { return !!evOccStart(d, dateStr); }
  function eventRepLabel(d) {
    if (!d) return '';
    if (d.type === 'birthday') return d.lunar ? '음력 · 매년' : '양력 · 매년';
    return { none: '당일', d2: '2일마다', weekly: '매주', monthly: '매달', quarterly: '분기 (3개월)', semiannual: '반기 (6개월)', yearly: '매년' }[d.repeat || 'none'] || '당일';
  }
  /* 음력으로 등록한 생일 — 그 해 양력 날짜와 원래 음력 날짜를 함께 */
  function lunarTextOf(d, year) {
    if (!d || d.type !== 'birthday' || !d.lunar) return '';
    var mm2 = Number(String(d.date).slice(5, 7)), dd2 = Number(String(d.date).slice(8, 10));
    var s = Lunar.toSolar(year, mm2, dd2);
    return Lunar.label(mm2, dd2) + (s ? ' · 양력 ' + Number(s.slice(5, 7)) + '.' + Number(s.slice(8, 10)) : '');
  }
  function eventsOn(dateStr) {
    var y = Number(dateStr.slice(0, 4));
    var out = [];
    allEvents().forEach(function (e) {
      var d = e.doc;
      var st = evOccStart(d, dateStr);
      if (!st) return;
      var span = d.type === 'birthday' ? 1 : evSpan(d);
      out.push({ id: e.id, doc: d, mine: e.mine, start: st, span: span, k: Plans.diffDays(st, dateStr), lunarTxt: lunarTextOf(d, y) });
    });
    return out.sort(function (a, b) {
      var o = { birthday: 0, worship: 1, meeting: 2, etc: 3 };
      return (o[a.doc.type] == null ? 3 : o[a.doc.type]) - (o[b.doc.type] == null ? 3 : o[b.doc.type]);
    });
  }
  /* 이 일정을 고칠 수 있는가 — 내가 올린 일정, 관리자가 올린 일정 */
  /* 관리자 계정 판별 (2026-12-02) — 아이디 평문 대신 SHA-256(아이디)으로 비교한다 */
  var ADMIN_ID_HASH = 'cd000254ef41d2939d6e352563a307e97988d726ba14a72ee33d39bc8a6df93b';
  function sha256hex(msg){
    function rr(x, n){ return (x >>> n) | (x << (32 - n)); }
    var K = [
      0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
      0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
      0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
      0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
      0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
      0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
      0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
      0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
    ];
    var H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    var bytes = [], i, c, c2, cp;
    for(i = 0; i < msg.length; i++){
      c = msg.charCodeAt(i);
      if(c < 0x80){ bytes.push(c); }
      else if(c < 0x800){ bytes.push(0xc0 | (c >> 6), 0x80 | (c & 63)); }
      else if(c < 0xd800 || c >= 0xe000){ bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63)); }
      else {
        c2 = msg.charCodeAt(++i);
        cp = 0x10000 + (((c & 0x3ff) << 10) | (c2 & 0x3ff));
        bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
      }
    }
    var bl = bytes.length * 8, hi = Math.floor(bl / 4294967296);
    bytes.push(0x80);
    while(bytes.length % 64 !== 56) bytes.push(0);
    bytes.push((hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255);
    bytes.push((bl >>> 24) & 255, (bl >>> 16) & 255, (bl >>> 8) & 255, bl & 255);
    var w = new Array(64), t, off;
    for(off = 0; off < bytes.length; off += 64){
      for(t = 0; t < 16; t++){
        w[t] = (bytes[off + t * 4] << 24) | (bytes[off + t * 4 + 1] << 16) | (bytes[off + t * 4 + 2] << 8) | bytes[off + t * 4 + 3];
      }
      for(t = 16; t < 64; t++){
        var s0 = rr(w[t-15], 7) ^ rr(w[t-15], 18) ^ (w[t-15] >>> 3);
        var s1 = rr(w[t-2], 17) ^ rr(w[t-2], 19) ^ (w[t-2] >>> 10);
        w[t] = (w[t-16] + s0 + w[t-7] + s1) | 0;
      }
      var a = H[0], b = H[1], c3 = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for(t = 0; t < 64; t++){
        var S1 = rr(e, 6) ^ rr(e, 11) ^ rr(e, 25);
        var ch = (e & f) ^ ((~e) & g);
        var t1 = (h + S1 + ch + K[t] + w[t]) | 0;
        var S0 = rr(a, 2) ^ rr(a, 13) ^ rr(a, 22);
        var mj = (a & b) ^ (a & c3) ^ (b & c3);
        var t2 = (S0 + mj) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c3; c3 = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c3) | 0; H[3] = (H[3] + d) | 0;
      H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    return H.map(function(x){ return ('00000000' + (x >>> 0).toString(16)).slice(-8); }).join('');
  }
  function normIdRaw(v){ return String(v == null ? '' : v).trim().toLowerCase(); }
  function isAdminHash(id){ return sha256hex(normIdRaw(id)) === ADMIN_ID_HASH; }
  function canEditEv(e) {
    if (!e || !e.doc) return false;
    if (e.mine) return true;
    var me = S.me || {};
    if (me.role === 'admin' || isAdminHash(me.id)) return true;
    var d = e.doc;
    if (d.authorId) return isAdminHash(d.authorId);
    return d.by === '관리자';
  }
  /* 가까운 생일 — 오늘부터 120일 안 */
  function upcomingBirthdays(days) {
    var out = [], today = Plans.todayYmd();
    for (var i = 0; i < (days || 120) && out.length < 8; i++) {
      var ds = Plans.addDays(today, i);
      eventsOn(ds).forEach(function (e) { if (e.doc.type === 'birthday' && out.length < 8) out.push({ date: ds, e: e }); });
    }
    return out;
  }
  function eventTypeName(t) { return { birthday: '🎂 생일', meeting: '👥 모임', worship: '⛪ 예배·행사', etc: '📌 기타' }[t] || '📌 기타'; }
  /* 목록 앞에 붙는 이름 — 생일은 이름만 깔끔하게(🎂 박한성) */
  function evPrefix(d) { return d && d.type === 'birthday' ? '🎂' : eventTypeName(d && d.type); }
  function renderEvent() {
    var v = $('#view-event');
    var ym = UI.eventYM || (UI.eventYM = { y: new Date().getFullYear(), m: new Date().getMonth() + 1 });
    var first = new Date(ym.y, ym.m - 1, 1);
    var startDow = first.getDay();
    var days = new Date(ym.y, ym.m, 0).getDate();
    var todayStr = Plans.todayYmd();
    var cells = [];
    for (var i = 0; i < startDow; i++) cells.push(null);
    for (var d = 1; d <= days; d++) cells.push(ym.y + '-' + pad2(ym.m) + '-' + pad2(d));
    while (cells.length % 7) cells.push(null);
    var grid = cells.map(function (ds) {
      if (!ds) return '<div class="cal-cell out"></div>';
      var evs = eventsOn(ds);
      var dots = evs.slice(0, 4).map(function (e) {
        var cls = e.doc.type === 'birthday' ? 'b' : e.doc.type === 'meeting' ? 'm' : e.doc.type === 'worship' ? 'w' : 'e';
        return '<i class="ev ' + cls + '"></i>';
      }).join('');
      var labels = evs.slice(0, 3).map(function (e) {
        var cont = e.span > 1 && e.k > 0;
        var tip = e.doc.title + (e.span > 1 ? ' · ' + evRangeText(e.doc, e.start) : '') + (e.lunarTxt ? ' (' + e.lunarTxt + ')' : '');
        return '<span class="ev-label' + (e.doc.type === 'birthday' ? ' b' : '') + (e.span > 1 ? ' cont' : '') + '" title="' + esc(tip) + '">' + (cont ? '↳ ' : '') + esc(e.doc.title) + '</span>';
      }).join('');
      var spanCell = evs.some(function (e) { return e.span > 1; });
      return '<div class="cal-cell' + (ds === todayStr ? ' today' : '') + (spanCell ? ' evspan' : '') + '" data-act="pick-evday" data-date="' + ds + '">' +
        '<b>' + Number(ds.slice(8)) + '</b><div class="evdots">' + dots + '</div>' + labels + '</div>';
    }).join('');
    /* 기간 일정은 그 기간을 한 줄로 한 번만 (되풀이 일정은 주기마다 한 줄) */
    var monthEvents = [], seenEv = {};
    for (var d2 = 1; d2 <= days; d2++) {
      var ds2 = ym.y + '-' + pad2(ym.m) + '-' + pad2(d2);
      eventsOn(ds2).forEach(function (e) {
        var key = e.id + '@' + e.start;
        if (seenEv[key]) return;
        seenEv[key] = 1;
        monthEvents.push({ date: ds2, e: e });
      });
    }
    var list = monthEvents.map(function (x) {
      var e = x.e, d = e.doc;
      var rep = eventRepLabel(d);
      var dow = Plans.DOW[Plans.dow(x.date)];
      var range = d.type === 'birthday' ? '' : evRangeText(d, e.start);
      var acts = canEditEv(e) ? '<div class="evacts"><button class="mini-btn" type="button" data-act="ev-edit" data-id="' + e.id + '">수정</button>' +
        '<button class="mini-btn del" type="button" data-act="ev-del" data-id="' + e.id + '">삭제</button></div>' : '';
      return '<div class="evrow" data-act="ev-open" data-id="' + e.id + '"><span class="evdate">' + Number(x.date.slice(8)) + '일<br><span class="muted small">' + dow + '</span></span>' +
        '<div class="evmain"><b>' + evPrefix(d) + ' ' + esc(d.title) + '</b>' +
        '<span>' + (range ? '🗓 ' + esc(range) + ' · ' : '') + (d.time ? d.time + ' · ' : '') + (d.place ? esc(d.place) + ' · ' : '') + esc(d.by || d.author || '') + (d.gid ? ' · 모임' : '') + '</span>' +
        (e.lunarTxt ? '<br><span class="lun">🌙 ' + esc(e.lunarTxt) + '</span>' : '') +
        (d.type !== 'birthday' && rep !== '당일' ? '<br><span class="rep">↻ ' + esc(rep) + '</span>' : '') +
        '</div>' + acts + '</div>';
    }).join('');
    var up = upcomingBirthdays(120).map(function (x) {
      var dn = Plans.diffDays(todayStr, x.date);
      var acts = canEditEv(x.e) ? '<div class="evacts"><button class="mini-btn" type="button" data-act="ev-edit" data-id="' + x.e.id + '">수정</button></div>' : '';
      return '<div class="evrow" data-act="ev-open" data-id="' + x.e.id + '"><span class="evdate">' + Number(x.date.slice(5, 7)) + '/' + Number(x.date.slice(8)) + '<br><span class="muted small">' + (dn === 0 ? '오늘' : 'D-' + dn) + '</span></span>' +
        '<div class="evmain"><b>🎂 ' + esc(x.e.doc.title) + '</b>' +
        '<span>' + (x.e.lunarTxt ? '🌙 ' + esc(x.e.lunarTxt) : '양력 ' + Number(x.e.doc.date.slice(5, 7)) + '.' + Number(x.e.doc.date.slice(8))) + (x.e.doc.gid ? ' · 모임' : '') + '</span></div>' + acts + '</div>';
    }).join('');
    v.innerHTML = modeBanner() + '<div class="pagehead"><h2>일정 달력</h2><button class="btn" data-act="ev-new">+ 일정 등록</button></div>' +
      '<div class="calendar card"><div class="calhead"><button class="iconbtn" data-act="cal-prev">‹</button><b>' + ym.y + '년 ' + ym.m + '월</b><button class="iconbtn" data-act="cal-next">›</button>' +
      '<button class="mini-btn" data-act="cal-today">오늘</button></div>' +
      '<div class="caldow">' + ['일', '월', '화', '수', '목', '금', '토'].map(function (d) { return '<span>' + d + '</span>'; }).join('') + '</div>' +
      '<div class="calgrid">' + grid + '</div></div>' +
      '<div class="card"><h3>' + ym.m + '월 일정 <span class="muted small">' + monthEvents.length + '건</span></h3>' +
      (list || '<p class="muted">이 달에는 일정이 없습니다. <b>+ 일정 등록</b>으로 생일·모임을 올려 보세요.</p>') + '</div>' +
      '<div class="card"><h3>다가오는 생일 <span class="muted small">오늘부터 120일</span></h3>' +
      (up || '<p class="muted">가까운 생일이 없습니다.</p>') + '</div>' +
      '<p class="muted small">생일은 양력·음력을 고를 수 있습니다. 일반 일정은 기간(시작일~종료일)을 정해 2박 3일처럼 여러 날 이어지게 하거나, 당일·매주·매달·분기(3개월)·반기(6개월)·매년으로 되풀이할 수 있습니다. 모든 성도가 함께 봅니다.</p>';
  }
  function openEventForm(date, existing) {
    var d0 = existing ? existing.doc : { type: 'meeting', date: date || Plans.todayYmd(), repeat: 'none', lunar: false };
    var d = Object.assign({}, d0);
    d.type = d.type || 'meeting';
    var isB = d.type === 'birthday';
    var reps = [['none', '당일 (반복 없음)'], ['weekly', '매주'], ['monthly', '매달'], ['quarterly', '분기 (3개월)'], ['semiannual', '반기 (6개월)'], ['yearly', '매년']];
    if (d.repeat === 'd2') reps.splice(1, 0, ['d2', '2일마다 (예전 일정)']);
    var repVal = isB ? 'yearly' : (d.repeat || 'none');
    openModal('<div class="modal-head"><h3>' + (existing ? '일정 수정' : '일정 등록') + '</h3><button class="iconbtn" data-act="close">✕</button></div>' +
      '<div class="row"><label class="f">종류</label><div class="inlinelabel" id="evType">' +
        ['birthday', 'meeting', 'worship', 'etc'].map(function (t) {
          return '<button class="mini-btn' + (d.type === t ? ' on' : '') + '" data-act="ev-type" data-v="' + t + '">' + eventTypeName(t) + '</button>';
        }).join('') + '</div></div>' +
      '<div class="row" id="evCalWrap" style="display:' + (isB ? 'block' : 'none') + '"><label class="f">생일 기준</label><div class="inlinelabel" id="evCalType">' +
        '<button class="mini-btn' + (d.lunar ? '' : ' on') + '" data-act="ev-lunar" data-v="solar">양력</button>' +
        '<button class="mini-btn' + (d.lunar ? ' on' : '') + '" data-act="ev-lunar" data-v="lunar">음력</button></div></div>' +
      '<div class="row"><label class="f">제목 (이름)</label><input type="text" id="evTitle" value="' + esc(d.title || '') + '" placeholder="예: 박한성 생일 / 3구역 모임"></div>' +
      '<div class="row"><label class="f" id="evDateLabel">' + (isB && d.lunar ? '생일 (음력 연·월·일)' : isB ? '날짜' : '시작일') + '</label><input type="date" id="evDate" value="' + esc(d.date || Plans.todayYmd()) + '"></div>' +
      '<div class="row" id="evEndWrap" style="display:' + (isB ? 'none' : 'block') + '"><label class="f">종료일 (선택)</label><input type="date" id="evEnd" value="' + esc((d.endDate && d.endDate > d.date) ? d.endDate : '') + '">' +
        '<p class="muted small" id="evSpanHint" style="margin:6px 0 0">비우면 당일 하루입니다. 수련회처럼 여러 날 이어지면 종료일을 고르세요.</p></div>' +
      '<div class="lunprev' + (isB && d.lunar ? ' show' : '') + '" id="evLunarPreview"></div>' +
      '<div class="row" id="evRepWrap"><label class="f">반복 주기</label><select id="evRepeatSel">' +
        reps.map(function (r) { return '<option value="' + r[0] + '"' + (repVal === r[0] ? ' selected' : '') + '>' + r[1] + '</option>'; }).join('') + '</select>' +
        '<p class="muted small" id="evRepHint" style="margin:6px 0 0">' + (isB ? '생일은 매년 되풀이됩니다.' : '되풀이를 고르면 그 날짜부터 주기마다 달력에 표시됩니다. 기간 일정은 같은 일수로 이어집니다.') + '</p></div>' +
      '<div class="row"><label class="f">시간 (선택)</label><input type="text" id="evTime" value="' + esc(d.time || '') + '" placeholder="예: 오후 7:30"></div>' +
      '<div class="row"><label class="f">장소 (선택)</label><input type="text" id="evPlace" value="' + esc(d.place || '') + '" placeholder="예: 본당 2층"></div>' +
      '<div class="row"><label class="f">메모 (선택)</label><input type="text" id="evNote" value="' + esc(d.note || '') + '" placeholder=""></div>' +
      '<div class="modal-foot"><span>' + (existing && canEditEv(existing) ? '<button class="btn d" data-act="ev-del" data-id="' + existing.id + '">삭제</button>' : '') + '</span>' +
      '<span class="foot-right"><button class="btn x" data-act="close">취소</button>' +
      '<button class="btn" data-act="ev-save" data-id="' + (existing ? existing.id : '') + '">저장</button></span></div>');
    window.__ev = { type: d.type, gid: d.gid || '', lunar: !!d.lunar, prevDoc: existing ? existing.doc : null };
    var dEl = $('#evDate'), eEl = $('#evEnd');
    if (dEl) dEl.onchange = updateLunarPreview;
    if (eEl) eEl.onchange = updateLunarPreview;
    updateLunarPreview();
  }
  /* 음력으로 고르면 그 해 양력 날짜를 바로, 기간을 고르면 몇 박 며칠인지 바로 보여 준다 */
  function updateLunarPreview() {
    var E = window.__ev || {};
    var box = $('#evLunarPreview'), dEl = $('#evDate'), endEl = $('#evEnd');
    var lab = $('#evDateLabel');
    var isB = E.type === 'birthday';
    if (lab) lab.textContent = isB ? (E.lunar ? '생일 (음력 연·월·일)' : '날짜') : '시작일';
    var endWrap = $('#evEndWrap');
    if (endWrap) endWrap.style.display = isB ? 'none' : 'block';
    var sh = $('#evSpanHint');
    if (sh) {
      if (!endEl || !endEl.value || !dEl || !dEl.value) sh.innerHTML = '비우면 당일 하루입니다. 수련회처럼 여러 날 이어지면 종료일을 고르세요.';
      else if (endEl.value < dEl.value) sh.innerHTML = '<b style="color:#99402c">종료일이 시작일보다 빠릅니다.</b>';
      else if (endEl.value === dEl.value) sh.innerHTML = '<b>당일</b> 하루 일정으로 달력에 표시됩니다.';
      else sh.innerHTML = '<b>' + esc(evRangeText({ date: dEl.value, endDate: endEl.value })) + '</b> · 그 기간 모든 날에 표시됩니다.';
    }
    if (!box) return;
    if (!(isB && E.lunar) || !dEl || !dEl.value) { box.className = 'lunprev'; box.innerHTML = ''; return; }
    box.className = 'lunprev show';
    var y = Number(dEl.value.slice(0, 4)), m = Number(dEl.value.slice(5, 7)), dd = Number(dEl.value.slice(8, 10));
    var thisYear = new Date().getFullYear();
    var s1 = Lunar.toSolar(thisYear, m, dd), s2 = Lunar.toSolar(thisYear + 1, m, dd);
    var txt = '<b>' + esc(Lunar.label(m, dd)) + '</b> · ';
    if (s1) txt += thisYear + '년 양력 ' + Number(s1.slice(5, 7)) + '월 ' + Number(s1.slice(8, 10)) + '일';
    else txt += '음력 표(1930~2050년)에 없는 해라 양력 날짜를 계산하지 못했습니다';
    if (s1 && s2) txt += '<br>내년(' + (thisYear + 1) + '년) 양력 ' + Number(s2.slice(5, 7)) + '월 ' + Number(s2.slice(8, 10)) + '일';
    box.innerHTML = txt;
  }
  function saveEvent(id) {
    var E = window.__ev || { type: 'meeting' };
    var prev = id ? (Store.get('event', id) || (E.prevDoc && E.prevDoc.id === id ? E.prevDoc : null)) : null;
    var endEl = $('#evEnd');
    var isB = E.type === 'birthday';
    var doc = {
      id: id || uid('event'), type: E.type, title: $('#evTitle').value.trim(), date: $('#evDate').value,
      time: $('#evTime').value.trim(), place: $('#evPlace').value.trim(), note: $('#evNote').value.trim(),
      repeat: ($('#evRepeatSel') || {}).value || 'none',
      lunar: isB ? !!E.lunar : false,
      gid: prev ? (prev.gid || '') : (modeId() || ''),
      by: (prev && prev.by) || (S.me && S.me.name) || '',
      authorId: (prev && prev.authorId) || (S.me && S.me.id) || '',
      createdAt: (prev && prev.createdAt) || nowIso(),
      updatedAt: nowIso()
    };
    if (!doc.title) return toast('제목을 적어 주세요.');
    if (!doc.date) return toast('날짜를 골라 주세요.');
    if (!isB && endEl && endEl.value) {
      if (endEl.value < doc.date) return toast('종료일이 시작일보다 빠릅니다.');
      doc.endDate = endEl.value > doc.date ? endEl.value : '';
    } else doc.endDate = '';
    if (doc.type === 'birthday') { doc.repeat = 'yearly'; doc.endDate = ''; }
    if (['none', 'weekly', 'monthly', 'quarterly', 'semiannual', 'yearly', 'd2'].indexOf(doc.repeat) < 0) doc.repeat = 'none';
    Store.save('event', doc.id, doc, 'public');
    closeModal(); renderEvent(); toast(id ? '일정을 고쳤습니다' : '일정을 저장했습니다');
  }
  /* 일정 상세 — 수정·삭제 버튼을 함께 보여 준다 */
  function openEvDetail(e) {
    var d = e.doc, can = canEditEv(e);
    var range = d.type === 'birthday' ? '' : evRangeText(d);
    var lun = d.type === 'birthday' ? lunarTextOf(d, new Date().getFullYear()) : '';
    openModal('<div class="modal-head"><h3>' + eventTypeName(d.type) + ' ' + esc(d.title) + '</h3><button class="iconbtn" data-act="close">✕</button></div>' +
      '<div class="kv"><span class="k">' + (d.type === 'birthday' ? '생일' : '날짜') + '</span><span>' + esc(d.date) + (range ? ' <b>(' + esc(range) + ')</b>' : '') + '</span>' +
      (d.type === 'birthday'
        ? '<span class="k">생일 기준</span><span>' + esc(eventRepLabel(d)) + (lun ? ' — ' + esc(lun) : '') + '</span>'
        : '<span class="k">반복</span><span>' + esc(eventRepLabel(d)) + '</span>') +
      (d.time ? '<span class="k">시간</span><span>' + esc(d.time) + '</span>' : '') +
      (d.place ? '<span class="k">장소</span><span>' + esc(d.place) + '</span>' : '') +
      (d.note ? '<span class="k">메모</span><span>' + esc(d.note) + '</span>' : '') +
      '<span class="k">올린 사람</span><span>' + esc(d.by || '') + '</span></div>' +
      '<div class="modal-foot"><span>' + (can ? '<button class="btn d" data-act="ev-del" data-id="' + e.id + '">삭제</button>' : '') + '</span>' +
      '<span class="foot-right"><button class="btn x" data-act="close">닫기</button>' +
      (can ? '<button class="btn" data-act="ev-edit" data-id="' + e.id + '">수정</button>' : '') + '</span></div>');
  }

  /* ------------------------------------------------ 모임 관리 */
  /* 내가 리더로 있는 모임이 하나라도 있는가 — 있으면 '초대 코드로 참여'는 쓸 일이 없다 */
  function iLeadAny() {
    var me = (S.me && S.me.id) || '';
    return myGroups().some(function (g) { return (g.doc && g.doc.leaderId === me); });
  }
  function joinBtnHtml() {
    if (iLeadAny()) {
      return '<button class="btn x" disabled aria-disabled="true" title="리더로 있는 모임이 있어 참여 코드가 필요하지 않습니다">초대 코드로 참여</button>';
    }
    return '<button class="btn x" data-act="group-join">초대 코드로 참여</button>';
  }
  /* 리더인 사람에게는 비활성 버튼 대신 이유와 방법을 짧게 알려 준다 */
  function joinLeadNote() {
    if (!iLeadAny()) return '';
    return '<p class="muted small leadnote">👑 리더로 있는 모임이 있어 <b>초대 코드로 참여</b>는 필요하지 않습니다. 다른 모임에 함께하려면 그 모임 리더에게 코드를 받아 관리자에게 모임 등록을 부탁해 주세요.</p>';
  }
  function openGroupSheet() {
    var list = myGroups();
    var rows = list.map(function (g) {
      var n = memberships(g.id).length;
      var isLeader = (g.doc.leaderId === (S.me && S.me.id));
      return '<div class="userrow"><div class="nm"><b>' + esc(g.doc.name) + (isLeader ? ' <span class="chip">리더</span>' : '') + '</b>' +
        '<span class="muted small">모임원 ' + n + '명 · 초대코드 ' + esc(g.doc.code || '') + '</span></div>' +
        (modeId() === g.id ? '<button class="mini-btn on" data-act="group-go" data-id="' + g.id + '">보는 중</button>' : '<button class="mini-btn" data-act="group-go" data-id="' + g.id + '">들어가기</button>') +
        '<button class="mini-btn" data-act="group-invite" data-id="' + g.id + '">초대</button>' +
        (isLeader
          ? '<button class="mini-btn" data-act="group-manage" data-id="' + g.id + '">리더 관리</button>'
          : '<button class="mini-btn" data-act="group-leave" data-id="' + g.id + '">나가기</button>') +
        '</div>';
    }).join('');
    openModal('<div class="modal-head"><h3>모임 관리</h3><button class="iconbtn" data-act="close">✕</button></div>' +
      groupTodayBox() +
      (rows || '<p class="muted">아직 모임이 없습니다. 모임을 만들어 성도들을 초대해 보세요.</p>') +
      joinLeadNote() +
      '<div class="modal-foot" style="justify-content:space-between">' + joinBtnHtml() +
      '<button class="btn" data-act="group-new">+ 새 모임 만들기</button></div>', true);
  }
  /* 모임 관리 맨 위 — 지금 보는 모임의 오늘 통독 완료/미통독 요약과 바로 쪽지 보내기 */
  function groupTodayBox() {
    if (!modeId()) return '';
    var st = teamStatus(Plans.todayYmd());
    if (!st) return '';
    var wait = st.rows.filter(function (r) { return !r.allDone; });
    return '<div class="card" style="margin:0 0 14px"><h3 style="margin-top:0">' + esc(modeName()) + ' · 오늘 통독 ' + Plans.kdateShort(st.date) + '</h3>' +
      '<div class="inlinelabel"><span class="sttag ok">✅ 완료 ' + st.doneCount + '명</span>' +
      '<span class="sttag wait">⏳ 미통독 ' + wait.length + '명</span></div>' +
      (wait.length ? '<p class="muted small" style="margin:8px 0 4px">아직 안 읽은 성도 · ' + esc(wait.map(function (r) { return r.name; }).join(', ')) + '</p>' +
        '<div class="today-actions"><button class="btn s" data-act="msg-bulk">✉ 미통독자에게 쪽지</button>' +
        '<button class="btn x" data-act="msg-copy">📋 독려 문구 복사</button></div>' : '<p class="muted small" style="margin:8px 0 0">오늘은 모두 읽었습니다. 🎉</p>') +
      '</div>';
  }
  function newGroup() {
    openModal('<div class="modal-head"><h3>새 모임 만들기</h3><button class="iconbtn" data-act="close">✕</button></div>' +
      '<div class="row"><label class="f">모임 이름</label><input type="text" id="gName" placeholder="예: 3구역 성경모임"></div>' +
      '<div class="row"><label class="f">소개 (선택)</label><input type="text" id="gDesc" placeholder="예: 매주 화요일 저녁 7시"></div>' +
      '<p class="muted small">모임을 만든 사람이 리더가 됩니다. 초대 링크·코드로 성도들을 초대할 수 있습니다.</p>' +
      '<div class="modal-foot"><button class="btn x" data-act="close">취소</button><button class="btn" data-act="group-create">만들기</button></div>');
  }
  function makeCode() {
    var s = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', o = '';
    for (var i = 0; i < 6; i++) o += s[Math.floor(Math.random() * s.length)];
    return o;
  }
  var groupCreating = false;
  function createGroup() {
    /* 버튼을 두 번 누르거나 응답이 늦을 때 모임이 두 개 생기지 않게 */
    if (groupCreating) return;
    var name = $('#gName').value.trim();
    var desc = $('#gDesc').value.trim();
    if (!name) return toast('모임 이름을 적어 주세요.');
    var code = makeCode();
    var gid = uid('grp');
    var me = S.me || {};
    var doc = { id: gid, name: name, desc: desc, code: code, leaderId: me.id || '', leaderName: me.name || '', createdAt: nowIso() };
    groupCreating = true;
    var done = function () { groupCreating = false; };
    setTimeout(done, 10000);
    Store.save('group', gid, doc, 'public').then(function () {
      var mem = { gid: gid, uid: me.id || '', name: me.name || '', role: 'leader', joinedAt: nowIso() };
      Store.save('gmember', gid + '|' + (me.id || ''), mem, 'public');
      cfg.mode = gid; cfg.groupId = gid; Store.saveSettings(cfg);
      done(); closeModal(); renderHeader(); route('me'); toast('모임을 만들었습니다');
      setTimeout(function () { openInvite(gid); }, 300);
    }, function () { done(); toast('모임을 만들지 못했습니다. 연결을 확인해 주세요.'); });
  }
  function openInvite(gid) {
    var g = groupDoc(gid); if (!g) return;
    var link = location.origin + location.pathname + '?join=' + encodeURIComponent(g.code);
    var msg = inviteMessage(g);
    openModal('<div class="modal-head"><h3>모임 초대 — ' + esc(g.name) + '</h3><button class="iconbtn" data-act="close">✕</button></div>' +
      '<div class="setrow"><b>초대 코드</b><div class="invite-code" id="invCode">' + esc(g.code) + '</div>' +
      '<button class="btn s" data-act="copy-code" data-code="' + esc(g.code) + '">코드 복사</button></div>' +
      '<div class="setrow"><b>초대 링크</b><div class="invite-link" id="invLink">' + esc(link) + '</div>' +
      '<div class="inlinelabel"><button class="btn s" data-act="copy-link" data-link="' + esc(link) + '">링크 복사</button></div></div>' +
      '<div class="setrow"><b>보낼 내용</b><div class="invite-preview">' + esc(msg).replace(/\n/g, '<br>') + '</div>' +
      '<div class="inlinelabel"><button class="btn" data-act="invite-share" data-gid="' + esc(g.id) + '">💬 카톡·문자로 보내기</button>' +
      '<button class="btn s" data-act="invite-sms" data-gid="' + esc(g.id) + '">📱 문자 앱으로</button></div>' +
      '<p class="muted small" style="margin:8px 0 0">모임 이름·초대 코드·참여 링크가 <b>한 메시지에 함께</b> 전달됩니다.</p></div>' +
      '<p class="muted small">성도가 링크로 들어오거나 <b>모임 관리 → 초대 코드로 참여</b>에서 코드를 넣으면 모임에 함께합니다. 모임 계획·모임원 진도·모임 나눔을 함께 봅니다.</p>' +
      '<div class="modal-foot"><span></span><button class="btn" data-act="close">닫기</button></div>');
  }
  /* 카톡·문자로 보낼 한 통 — 제목(title)을 따로 넣지 않고 본문 하나에 다 담는다.
     안드로이드 크롬·웹뷰에서 navigator.share({title, text, url}) 로 보내면 카카오톡이
     title 만 받고 text·url 을 버리는 일이 있어(2026-11-30 지적) 본문 하나로만 보낸다. */
  function inviteMessage(g) {
    var link = location.origin + location.pathname + '?join=' + encodeURIComponent(g.code);
    return '성경통독 모임 ‘' + g.name + '’에 함께해요 📖\n' +
      '· 초대 코드: ' + g.code + '\n' +
      '· 참여 링크: ' + link + '\n\n' +
      '링크를 누르면 바로 함께하고, 앱의 [모임 관리 → 초대 코드로 참여]에 코드를 넣어도 됩니다.';
  }
  /* 공유 시트에 본문 하나만 넘긴다. 안 되면 클립보드로 (붙여 넣기 안내) */
  function shareText(txt) {
    if (navigator.share) {
      try {
        return navigator.share({ text: txt }).then(function () { toast('보냈습니다'); }, function (err) {
          if (String((err && err.name) || '') === 'AbortError') return;
          copyText(txt);
        });
      } catch (e) { copyText(txt); return; }
    }
    copyText(txt);
  }
  function openJoin(code) {
    var found = groups().filter(function (g) { return String((g.doc.code || '')).toUpperCase() === String(code || '').toUpperCase(); })[0];
    if (code && found) {
      var me = S.me || {};
      var already = memberships(found.id).some(function (m) { return m.doc.uid === me.id; });
      if (!already) {
        Store.save('gmember', found.id + '|' + (me.id || ''), { gid: found.id, uid: me.id || '', name: me.name || '', role: 'member', joinedAt: nowIso() }, 'public');
      }
      cfg.mode = found.id; cfg.groupId = found.id; Store.saveSettings(cfg);
      closeModal();
      renderHeader(); toast('‘' + found.doc.name + '’ 모임에 함께했습니다'); route('today');
      return;
    }
    openModal('<div class="modal-head"><h3>초대 코드로 참여</h3><button class="iconbtn" data-act="close">✕</button></div>' +
      '<div class="row"><label class="f">초대 코드 6자리</label><input type="text" id="joinCode" value="' + esc(code || '') + '" placeholder="예: A7K2M9" style="text-transform:uppercase"></div>' +
      '<div id="joinMsg" class="msg"></div>' +
      '<p class="muted small">모임 리더에게 받은 코드를 넣어 주세요. 코드가 맞으면 모임에 함께하게 됩니다.</p>' +
      '<div class="modal-foot"><button class="btn x" data-act="close">취소</button><button class="btn" data-act="join-go">참여하기</button></div>');
    var ci = $('#joinCode');
    if (ci) { ci.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); doJoin(); } }; ci.focus(); }
  }
  function doJoin() {
    var code = ($('#joinCode').value || '').trim().toUpperCase();
    if (!code) return;
    var found = groups().filter(function (g) { return String(g.doc.code || '').toUpperCase() === code; })[0];
    if (!found) { var m = $('#joinMsg'); m.textContent = '그런 코드의 모임이 없습니다. 코드를 다시 확인해 주세요.'; m.className = 'msg show err'; return; }
    openJoin(code);
  }

  function renderGroupTab() {
    /* 내 정보 안의 모임 카드 */
    var list = myGroups();
    var me = (S.me && S.me.id) || '';
    return '<div class="card"><h3>모임</h3>' +
      (list.length ? list.map(function (g) {
        var lead = g.doc.leaderId === me;
        return '<div class="userrow"><div class="nm"><b>👥 ' + esc(g.doc.name) + (lead ? ' <span class="chip">리더</span>' : '') + '</b><span class="muted small">모임원 ' + memberships(g.id).length + '명 · 코드 ' + esc(g.doc.code || '') + '</span></div>' +
          (lead ? '<button class="mini-btn" data-act="group-invite" data-id="' + g.id + '">초대</button>' : '') +
          (modeId() === g.id ? '<span class="chip">보는 중</span>' : '<button class="mini-btn" data-act="group-go" data-id="' + g.id + '">들어가기</button>') + '</div>';
      }).join('') : '<p class="muted small">아직 모임이 없습니다.</p>') +
      joinLeadNote() +
      '<div class="today-actions" style="margin-top:10px"><button class="btn s" data-act="group-new">+ 새 모임</button>' +
      joinBtnHtml() + '<button class="btn x" data-act="group-sheet">모임 관리</button></div></div>';
  }

  /* 리더 관리 — 리더 넘기기 / 모임 지우기 (리더가 나가려 할 때 길을 만들어 준다) */
  function openGroupManage(gid) {
    var g = groupDoc(gid); if (!g) return toast('모임을 찾지 못했습니다');
    var me = (S.me && S.me.id) || '';
    if (g.leaderId !== me) return toast('모임 리더만 할 수 있습니다');
    var others = memberships(gid).filter(function (m) { return (m.doc || {}).uid && (m.doc || {}).uid !== me; });
    openModal('<div class="modal-head"><h3>' + esc(g.name) + ' · 리더 관리</h3><button class="iconbtn" data-act="close">✕</button></div>' +
      '<div class="kv"><span class="k">초대 코드</span><span>' + esc(g.code || '') + '</span>' +
      '<span class="k">모임원</span><span>' + memberships(gid).length + '명</span></div>' +
      '<div class="setrow"><b>리더 넘기기</b>' +
      (others.length
        ? '<p class="muted small" style="margin:4px 0 8px">넘기면 그 성도가 모임을 관리하게 되고, 나는 일반 모임원이 됩니다.</p>' +
          '<div class="inlinelabel"><select id="newLeader">' + others.map(function (m) {
            return '<option value="' + esc(m.doc.uid) + '">' + esc(m.doc.name || m.doc.uid) + '</option>';
          }).join('') + '</select><button class="btn s" data-act="group-delegate" data-id="' + esc(gid) + '">넘기기</button></div>'
        : '<p class="muted small" style="margin:4px 0 0">함께하는 모임원이 없습니다. 먼저 성도를 초대해 주세요.</p>') + '</div>' +
      '<div class="setrow"><b>모임 지우기</b><p class="muted small" style="margin:4px 0 8px">모임과 모임원 목록이 사라집니다(모임에서 남긴 나눔·진도 기록은 남습니다).</p>' +
        '<button class="btn d" data-act="group-del" data-id="' + esc(gid) + '">모임 지우기</button></div>' +
      '<div class="modal-foot"><span></span><button class="btn x" data-act="group-sheet">모임 목록으로</button></div>', true);
  }
  function delegateLeader(gid) {
    var g = groupDoc(gid); if (!g) return;
    var me = (S.me && S.me.id) || '';
    var sel = $('#newLeader'); var uid2 = sel ? sel.value : '';
    if (!uid2) return toast('넘길 모임원을 골라 주세요');
    var m = memberships(gid).filter(function (x) { return (x.doc || {}).uid === uid2; })[0];
    if (!m) return toast('모임원을 찾지 못했습니다');
    var doc = Object.assign({}, g, { leaderId: uid2, leaderName: (m.doc.name || uid2), updatedAt: nowIso() });
    Store.save('group', gid, doc, 'public').then(function () {
      var mine = Store.get('gmember', gid + '|' + me);
      if (mine) Store.save('gmember', gid + '|' + me, Object.assign({}, mine, { role: 'member' }), 'public');
      toast('리더를 ' + (m.doc.name || uid2) + '님께 넘겼습니다');
      renderHeader(); closeModal();
      if (UI.view === 'me') renderMe(); else route(UI.view);
    });
  }
  function deleteGroup(gid) {
    var g = groupDoc(gid); if (!g) return;
    if (!confirm('‘' + g.name + '’ 모임을 지울까요? 모임원 목록이 사라집니다.')) return;
    var me = (S.me && S.me.id) || '';
    Store.del('group', gid).then(function () {
      Store.del('gmember', gid + '|' + me);
      if (modeId() === gid) { cfg.mode = ''; cfg.groupId = ''; Store.saveSettings(cfg); }
      closeModal(); renderHeader(); toast('모임을 지웠습니다');
      if (UI.view === 'me') renderMe(); else route(UI.view);
    });
  }

  /* ------------------------------------------------ 내 정보 */
  function renderMe() {
    var v = $('#view-me');
    var u = S.me || {};
    var isAdmin = u.role === 'admin';
    v.innerHTML = '<div class="pagehead"><h2>내 정보</h2></div>' +
      '<div class="card"><h3>계정</h3><div class="kv">' +
        '<span class="k">아이디</span><span>' + esc(u.id || '') + '</span>' +
        '<span class="k">이름</span><span>' + esc(u.name || '') + '</span>' +
        '<span class="k">소속</span><span>' + esc(u.org || '') + '</span>' +
        '<span class="k">권한</span><span>' + (isAdmin ? '관리자' : '성도') + '</span>' +
      '</div><div class="today-actions" style="margin-top:14px"><button class="btn s" data-act="pw-change">비밀번호 변경</button>' +
      '<button class="btn x" data-act="signout">로그아웃</button></div></div>' +
      renderGroupTab() +
      '<div class="card"><h3>★ 북마크 · 형광펜</h3>' +
        '<p class="muted small" style="margin-top:0">본문에서 ★로 담은 구절과 형광펜 표시를 한 번에 모아 봅니다. 누르면 그 절이 열립니다.</p>' +
        '<button class="btn s" data-act="marks">모아 보기</button> <button class="btn x" data-act="search">🔍 본문 검색</button></div>' +
      '<div class="card"><h3>읽기·듣기 설정</h3>' +
        '<div class="setrow"><b>역본</b><div class="inlinelabel">' +
          '<button class="mini-btn' + (cfg.version !== 'NKRV' ? ' on' : '') + '" data-act="set-ver" data-v="NKT">새한글성경</button>' +
          '<button class="mini-btn' + (cfg.version === 'NKRV' ? ' on' : '') + '" data-act="set-ver" data-v="NKRV">개역개정</button></div></div>' +
        '<div class="setrow"><b>듣기 방법</b><div class="inlinelabel">' +
          '<button class="mini-btn' + (cfg.listenMode !== 'tts' && cfg.listenMode !== 'official' ? ' on' : '') + '" data-act="set-listen" data-v="audio">공식 음성(MP3)</button>' +
          (canOfficial() ? '<button class="mini-btn' + (cfg.listenMode === 'official' ? ' on' : '') + '" data-act="set-listen" data-v="official">' + officialOptLabel() + '</button>' : '') +
          '<button class="mini-btn' + (cfg.listenMode === 'tts' ? ' on' : '') + '" data-act="set-listen" data-v="tts">기기 음성(TTS)</button></div>' +
          '<p class="muted small" style="margin:8px 0 0">' + (canOfficial()
            ? '새한글성경 공식 음성은 <b>앱 안에서 바로</b> 재생됩니다(교회 계정으로 대한성서공회에 연결). 이 선택지는 관리자와 관리자가 지정한 한 사람에게만 보입니다.'
            : '공식 음성(대한성서공회 MP3)은 지금 <b>개역개정</b>으로 들을 수 있습니다. 새한글성경 공식 음성은 관리자가 지정한 계정에서만 열립니다. <b>🎧 공식 음성</b>을 누르면 지금 장이 성경플랫폼에서 열립니다.') + '</p></div>' +
        '<div class="setrow"><b>성경플랫폼 공식 음성</b><p class="muted small" style="margin:0 0 8px">지금 보고 있는 장을 대한성서공회 성경플랫폼에서 열어 공식 음성으로 들을 수 있습니다.</p>' +
          '<a class="btn s" href="' + todayPlatformUrl() + '" target="_blank" rel="noopener">🎧 성경플랫폼 열기</a></div>' +
        '<div class="setrow"><b>음색</b><div class="inlinelabel">' +
          '<button class="mini-btn' + (cfg.audioVoice !== 'f' ? ' on' : '') + '" data-act="set-voice" data-v="m">남자</button>' +
          '<button class="mini-btn' + (cfg.audioVoice === 'f' ? ' on' : '') + '" data-act="set-voice" data-v="f">여자</button></div></div>' +
        '<div class="setrow"><b>화면 꺼짐 방지</b><label class="sw"><input type="checkbox" id="meWake"' + (cfg.wakeLock ? ' checked' : '') + '> 읽는 동안 화면 켜 두기</label>' +
          '<p class="muted small" style="margin:6px 0 0">화면이 꺼져도 계속 듣기: 공식 음성(MP3)은 화면이 꺼져도 재생됩니다. 기기 음성은 잠금 시 멈출 수 있습니다.</p></div>' +
      '</div>' +
      '<div class="card"><h3>읽기 화면</h3>' +
        '<div class="inlinelabel" style="margin-bottom:10px">글자 크기 ' +
          [['small', '작게'], ['normal', '보통'], ['large', '크게'], ['xlarge', '아주 크게']].map(function (f) {
            return '<button class="mini-btn' + (cfg.fontSize === f[0] ? ' on' : '') + '" data-act="font" data-v="' + f[0] + '">' + f[1] + '</button>';
          }).join('') + '</div>' +
        '<div class="inlinelabel">화면 ' +
          [['cream', '크림'], ['light', '밝게'], ['sepia', '종이'], ['dark', '밤에(어둡게)']].map(function (t) {
            return '<button class="mini-btn' + (cfg.theme === t[0] ? ' on' : '') + '" data-act="theme" data-v="' + t[0] + '">' + t[1] + '</button>';
          }).join('') + '</div></div>' +
      '<div class="card" id="installCard"><h3>앱으로 설치 (주소창 없이 보기)</h3>' +
        '<p class="muted small" id="installHelp">휴대폰 홈 화면에 앱처럼 설치하면 위쪽 주소창 없이 전체 화면으로 열립니다.</p>' +
        '<div class="today-actions"><button class="btn" data-act="install" id="installBtn">📲 앱으로 설치</button>' +
        '<button class="btn x" data-act="install-help">설치 방법 보기</button></div>' +
        '<div class="muted small" id="installState" style="margin-top:8px"></div></div>' +
      '<div class="card" id="offlineCard"><h3>본문 미리 받기 (오프라인)</h3>' +
        '<p class="muted small" id="offlineState" style="margin-top:0">기기에 저장된 권을 확인하는 중…</p>' +
        '<div class="today-actions"><button class="btn s" data-act="offline-all">📥 지금 역본 전체 받기</button>' +
        '<button class="btn x" data-act="offline-other">다른 역본 받기</button></div>' +
        '<p class="muted small" style="margin:8px 0 0">한 번 받아 두면 인터넷이 느리거나 끊겨도 본문이 바로 열립니다(두 역본 합계 약 2.8MB).</p></div>' +
      '<div class="card"><h3>동기화</h3><p class="muted small">' + (S.lastSync ? '마지막 동기화 ' + new Date(S.lastSync).toLocaleTimeString('ko-KR') : '아직 동기화하지 않았습니다.') + '</p>' +
        '<button class="btn s" data-act="sync">☁️ 지금 동기화</button> ' +
        '<span class="muted small">기기마다 같은 계정으로 로그인하면 진도·묵상·기도·일정·모임이 함께 이어집니다.</span></div>' +
      (isAdmin ? '<div class="card"><h3>관리자</h3><div class="today-actions">' +
        '<button class="btn" data-act="admin-pending">가입 승인</button>' +
        '<button class="btn x" data-act="admin-users">사용자 관리</button>' +
        '<button class="btn x" data-act="admin-log">보안 로그</button>' +
        '<button class="btn x" data-act="admin-book">본문 상태</button></div></div>' : '');
    updateOfflineState();
    var mw = $('#meWake');
    if (mw) mw.onchange = function () {
      cfg.wakeLock = this.checked; Store.saveSettings(cfg);
      if (cfg.wakeLock) { requestWake(); toast('읽는 동안 화면이 꺼지지 않습니다'); } else releaseWake();
    };
    updateInstallState();
  }

  function updateOfflineState() {
    var el = $('#offlineState'); if (!el) return;
    Store.cachedBooks(cfg.version).then(function (n) {
      var total = BIBLE_BOOKS.length;
      el.textContent = (cfg.version === 'NKRV' ? '개역개정' : '새한글성경') + ' ' + n + ' / ' + total + '권 저장됨' +
        (n >= total ? ' · 다 받았습니다 ✓' : ' · 읽는 권은 자동으로 받아 둡니다');
    });
  }
  function offlineDownload(ver) {
    var books = BIBLE_BOOKS.map(function (b) { return b.id; });
    toast((ver === 'NKRV' ? '개역개정' : '새한글성경') + ' 전체를 받기 시작합니다', 2500);
    Store.downloadAll(ver, books, function (i, n, b, ok, fail) {
      var el = $('#offlineState');
      if (el) el.textContent = (ver === 'NKRV' ? '개역개정' : '새한글성경') + ' 받는 중… ' + i + ' / ' + n + '권';
      if (i === n) {
        toast(ok + '권을 기기에 저장했습니다' + (fail ? ' (' + fail + '권 실패)' : ''), 3200);
        updateOfflineState();
      }
    });
  }
  function openPwChange(force) {
    openModal('<div class="modal-head"><h3>비밀번호 변경</h3>' + (force ? '' : '<button class="iconbtn" data-act="close">✕</button>') + '</div>' +
      (force ? '<p class="muted">처음 받은 비밀번호입니다. 새 비밀번호로 바꾸면 이어서 쓸 수 있습니다.</p>' : '') +
      '<div class="row"><label class="f">지금 비밀번호</label><input type="password" id="pwOld"></div>' +
      '<div class="row"><label class="f">새 비밀번호 (6자 이상)</label><input type="password" id="pwNew"></div>' +
      '<div class="row"><label class="f">새 비밀번호 확인</label><input type="password" id="pwNew2"></div>' +
      '<div id="pwMsg" class="msg"></div>' +
      '<div class="modal-foot"><span></span><button class="btn" data-act="pw-save">바꾸기</button></div>');
  }
  function savePw() {
    var o = $('#pwOld').value, n = $('#pwNew').value, n2 = $('#pwNew2').value;
    var m = $('#pwMsg');
    function err(t) { m.textContent = t; m.className = 'msg show err'; }
    if (n.length < 6) return err('새 비밀번호는 6자 이상으로 정해 주세요.');
    if (n !== n2) return err('새 비밀번호가 서로 다릅니다.');
    Store.api('change_password', { old: o, new: n }).then(function (j) {
      if (!j.ok) return err(j.message || '바꾸지 못했습니다.');
      Store.setSession(j.token, j.user, j.exp);
      closeModal(); toast('비밀번호를 바꿨습니다');
      if (UI.view === 'me') renderMe();
    }).catch(function () { err('인터넷 연결을 확인해 주세요.'); });
  }

  function adminPending() {
    Store.api('admin_users', {}).then(function (j) {
      if (!j.ok) return toast(j.message || '불러오지 못했습니다.');
      var pend = j.users.filter(function (u) { return u.status === 'P'; });
      var rows = pend.map(function (u) {
        return '<div class="userrow"><div class="nm"><b>' + esc(u.name) + '</b><span class="muted small">' + esc(u.id) + ' · ' + esc(u.org) + ' · ' + esc(u.phone || '') + '</span>' +
          (u.note ? '<span class="muted small"> · ' + esc(u.note) + '</span>' : '') + '</div>' +
          '<button class="btn s" data-act="approve" data-id="' + esc(u.id) + '">승인</button>' +
          '<button class="btn d" data-act="reject" data-id="' + esc(u.id) + '">반려</button></div>';
      }).join('');
      openModal('<div class="modal-head"><h3>가입 승인 <span class="muted small">' + pend.length + '명 대기</span></h3><button class="iconbtn" data-act="close">✕</button></div>' +
        (pend.length ? rows : '<p class="empty">승인을 기다리는 신청이 없습니다.</p>'), true);
    });
  }
  function adminUsers() {
    Store.api('admin_users', {}).then(function (j) {
      if (!j.ok) return toast(j.message || '불러오지 못했습니다.');
      var users = j.users || [];
      var groups = j.groups || [];
      var members = j.members || {};
      var myId = (S.me && S.me.id) || '';
      var allowId = String(j.audioAllowId || '');
      var allowUser = users.filter(function (u) { return String(u.id) === allowId; })[0];
      var head = '<div class="setrow" style="border-top:1px solid #e7e3d8;padding-top:10px"><b>대한성서공회 공식 음성 허용</b>' +
        '<p class="muted small" style="margin:4px 0 8px">관리자와 함께 <b>한 사람</b>만 공식 새한글성경 음성을 앱에서 들을 수 있습니다. 다른 사람을 정하면 앞사람 지정은 바뀝니다.</p>' +
        '<p class="muted small" style="margin:0 0 8px">지금: ' + (allowId ? '<b>' + esc(allowUser ? (allowUser.name + ' (' + allowId + ')') : allowId) + '</b>' : '없음') + '</p>' +
        (allowId ? '<button class="btn x" data-act="audio-allow-off">지정 해제</button>' : '') + '</div>';
      var rows = users.map(function (u) {
        var st = { A: '사용 중', P: '승인 대기', R: '반려', D: '중지' }[u.status] || u.status;
        var isSelf = String(u.id) === myId;
        var mine = members[u.id] || [];
        var active = u.status === 'A';
        var acts = [];
        if (!active) acts.push('<button class="btn s" data-act="approve" data-id="' + esc(u.id) + '">사용</button>');
        if (active) {
          acts.push('<button class="btn x" data-act="reset-pw" data-id="' + esc(u.id) + '">비번 초기화</button>');
          if (!isSelf) acts.push('<button class="btn d" data-act="stop-user" data-id="' + esc(u.id) + '">중지</button>');
          if (u.role !== 'admin') {
            acts.push(u.audio
              ? '<button class="btn x" data-act="audio-deny" data-id="' + esc(u.id) + '">음성 해제</button>'
              : '<button class="btn s" data-act="audio-allow" data-id="' + esc(u.id) + '">🔊 음성 허용</button>');
          }
          if (!isSelf) {
            acts.push(u.role === 'admin'
              ? '<button class="btn x" data-act="role-take" data-id="' + esc(u.id) + '" data-name="' + esc(u.name || u.id) + '">👑 관리자 해제</button>'
              : '<button class="btn x" data-act="role-give" data-id="' + esc(u.id) + '" data-name="' + esc(u.name || u.id) + '">👑 관리자 지정</button>');
          }
        }
        var chips = mine.map(function (gid) {
          var g = groups.filter(function (x) { return x.id === gid; })[0];
          return '<span class="gchip">👥 ' + esc(g ? g.name : gid) +
            '<button class="xbtn" data-act="grp-del" data-uid="' + esc(u.id) + '" data-gid="' + esc(gid) + '" title="' + esc((g ? g.name : gid) + ' 모임에서 빼기') + '">✕</button></span>';
        }).join('');
        var left = groups.filter(function (g) { return mine.indexOf(g.id) < 0; });
        var grpRow = active
          ? '<div class="grpchips">' + (chips || '<span class="muted small">모임 없음</span>') +
            (left.length ? '<select class="minisel" data-gsel="' + esc(u.id) + '">' + left.map(function (g) {
              return '<option value="' + esc(g.id) + '">' + esc(g.name) + '</option>';
            }).join('') + '</select><button class="mini-btn" data-act="grp-add" data-uid="' + esc(u.id) + '">+ 모임 등록</button>' : '') +
            '</div>'
          : '';
        return '<div class="userrow ucard"><div class="nm"><b>' + esc(u.name) + ' <span class="stat-tag ' + u.status + '">' + st + '</span>' +
          (u.role === 'admin' ? ' <span class="stat-tag A">👑 관리자</span>' : '') +
          (u.audio && u.role !== 'admin' ? ' <span class="stat-tag A">🔊 공식 음성</span>' : '') +
          (isSelf ? ' <span class="stat-tag">나</span>' : '') + '</b>' +
          '<span class="muted small">' + esc(u.id) + ' · ' + esc(u.org || '') + ' · ' + esc(u.phone || '') + '</span></div>' +
          grpRow +
          (acts.length ? '<div class="uacts">' + acts.join('') + '</div>' : '') +
          '</div>';
      }).join('');
      openModal('<div class="modal-head"><h3>사용자 관리 <span class="muted small">' + users.length + '명</span></h3><button class="iconbtn" data-act="close">✕</button></div>' +
        head +
        (groups.length ? '<p class="muted small" style="margin:10px 0 0">👥 모임 직권 등록 — 승인된 회원을 바로 모임에 넣거나 뺍니다. (모임 ' + groups.length + '개)</p>'
          : '<p class="muted small" style="margin:10px 0 0">아직 모임이 없습니다. 회원이 모임을 만들면 여기에 직권 등록할 수 있습니다.</p>') +
        (users.length ? rows : '<p class="empty">아직 회원이 없습니다.</p>'), true);
    });
  }
  function adminLog() {
    Store.api('admin_log', {}).then(function (j) {
      if (!j.ok) return toast(j.message || '불러오지 못했습니다.');
      var rows = (j.log || []).map(function (l) {
        return '<div class="userrow"><div class="nm"><b>' + esc(l.id) + ' · ' + esc(l.action) + '</b><span class="muted small">' + esc(String(l.at).replace('T', ' ').slice(0, 19)) + ' · ' + esc(l.result) + (l.note ? ' · ' + esc(l.note) : '') + '</span></div></div>';
      }).join('');
      openModal('<div class="modal-head"><h3>보안 로그</h3><button class="iconbtn" data-act="close">✕</button></div>' + (rows || '<p class="empty">기록이 없습니다.</p>'), true);
    });
  }
  function adminBook() {
    Store.api('bible_status', {}).then(function (j) {
      if (!j.ok) return toast(j.message || '불러오지 못했습니다.');
      openModal('<div class="modal-head"><h3>본문 상태</h3><button class="iconbtn" data-act="close">✕</button></div>' +
        '<div class="kv"><span class="k">새한글성경</span><span>' + nf(j.chapters) + '장 · ' + nf(j.verses) + '절</span>' +
        '<span class="k">개역개정</span><span>' + nf(j.chapters2) + '장 · ' + nf(j.verses2) + '절</span>' +
        '<span class="k">개역개정 올린 때</span><span>' + esc(j.importedAt2 || '-') + '</span></div>');
    });
  }

  /* ------------------------------------------------ 앱 설치 */
  var installEvt = null;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault(); installEvt = e; updateInstallState();
  });
  window.addEventListener('appinstalled', function () {
    installEvt = null; updateInstallState(); toast('앱을 설치했습니다. 홈 화면에서 여세요');
  });
  function isStandalone() {
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  }
  function updateInstallState() {
    var el = $('#installState'); if (!el) return;
    if (isStandalone()) { el.textContent = '✅ 지금 앱 모드로 열려 있습니다 (주소창 없음)'; return; }
    if (installEvt) { el.textContent = '설치 버튼을 누르면 홈 화면에 앱이 추가됩니다.'; return; }
    el.textContent = '브라우저 메뉴 ⋮ → 「홈 화면에 추가」 또는 「앱 설치」를 눌러 주세요.';
  }
  function doInstall() {
    if (installEvt) {
      installEvt.prompt();
      installEvt.userChoice.then(function () { installEvt = null; updateInstallState(); });
      return;
    }
    openInstallHelp();
  }
  function openInstallHelp() {
    openModal('<div class="modal-head"><h3>앱처럼 쓰기 (주소창 없이)</h3><button class="iconbtn" data-act="close">✕</button></div>' +
      '<div class="setrow"><b>안드로이드 (삼성 인터넷·크롬)</b><p class="muted small">오른쪽 위 ⋮ 또는 아래 ≡ 메뉴 → <b>홈 화면에 추가</b> / <b>앱 설치</b>를 누르면 주소창 없이 앱처럼 열립니다.</p></div>' +
      '<div class="setrow"><b>아이폰 (사파리)</b><p class="muted small">아래 <b>공유</b> 버튼 → <b>홈 화면에 추가</b>를 누르세요.</p></div>' +
      '<div class="setrow"><b>이미 앱으로 열리는 경우</b><p class="muted small">설치된 앱은 위쪽 주소창 없이 전체 화면으로 열리고, 세로 화면으로 고정됩니다.</p></div>' +
      '<div class="setrow"><b>안드로이드 설치 파일(APK)</b><p class="muted small">앱을 직접 설치하려면 아래 파일을 내려받아 설치하세요. (설치 후 홈 화면의 <b>성경통독</b>)</p>' +
      '<a class="btn s" href="../apk/bible-plus-1.0.0.apk" download="덕신-성경통독노트-1.0.0.apk">⬇ 성경통독노트 앱 내려받기 (APK)</a></div>' +
      '<div class="modal-foot"><span></span><button class="btn" data-act="install">설치 버튼 누르기</button></div>');
  }

  /* ------------------------------------------------ 본문 검색 · 북마크 모아 보기 */
  /* 66권 본문 팩을 기기에 받아 두고(처음 한 번) 그 안에서 단어·구절을 찾는다. */
  var SEARCHING = false;
  function openSearch(q0) {
    openModal('<div class="modal-head"><h3>🔍 본문 검색</h3><button class="iconbtn" data-act="close">✕</button></div>' +
      '<div class="searchbox"><input type="search" id="bibleQ" placeholder="단어나 구절 (예: 태초에, 사랑은)" value="' + esc(q0 || '') + '" autocomplete="off"></div>' +
      '<p class="muted small" style="margin:8px 0 0">' + (cfg.version === 'NKRV' ? '개역개정' : '새한글성경') + '에서 찾습니다. 띄어 쓴 낱말은 모두 들어 있는 절만 보입니다.</p>' +
      '<div id="bibleQRes" class="qres"><p class="muted small">찾을 낱말을 적고 <b>찾기</b>를 눌러 주세요. 처음 한 번은 본문을 기기에 받아 둡니다(약 1.4MB).</p></div>' +
      '<div class="modal-foot"><span class="muted small">결과를 누르면 그 장이 열립니다</span><button class="btn" data-act="q-go">찾기</button></div>', true);
    var el = $('#bibleQ');
    if (el) {
      el.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); runSearch(el.value); } };
      el.focus();
    }
    if (q0) runSearch(q0);
  }
  function runSearch(q) {
    q = String(q || '').trim();
    var box = $('#bibleQRes'); if (!box) return;
    if (!q) { box.innerHTML = '<p class="muted small">찾을 낱말을 적어 주세요.</p>'; return; }
    if (SEARCHING) return toast('찾는 중입니다…');
    SEARCHING = true;
    var ver = cfg.version === 'NKRV' ? 'NKRV' : 'NKT';
    var tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
    var hits = [], books = BIBLE_BOOKS.map(function (b) { return b.id; });
    var i = 0, failed = 0;
    box.innerHTML = '<p class="muted small" id="qProg">본문을 준비하는 중… 0 / ' + books.length + '권</p>';
    function finish() {
      SEARCHING = false;
      if (!hits.length) {
        box.innerHTML = '<p class="muted small">‘' + esc(q) + '’를 찾지 못했습니다.' +
          (failed === books.length
            ? ' 이 브라우저는 본문 압축 풀기를 지원하지 않아 앱 안 검색을 쓸 수 없습니다(크롬·삼성 인터넷 최신 버전에서 됩니다).'
            : (failed ? ' (본문 ' + failed + '권은 기기에 받지 못해 빠졌습니다. 인터넷 연결을 확인해 주세요.)' : '')) + '</p>';
        return;
      }
      var max = 200, shown = hits.slice(0, max);
      var html = '<p class="muted small" style="margin:10px 0 6px"><b>' + nf(hits.length) + '건</b>' +
        (hits.length > max ? ' · 최대 ' + max + '건까지 보여 줍니다' : '') +
        (failed ? ' · 본문 ' + failed + '권 제외' : '') + '</p>';
      html += shown.map(function (h) {
        var bk = Plans.BOOK[h.book] || { kr: h.book };
        var t = String(h.t);
        var low = t.toLowerCase(), at = -1;
        tokens.forEach(function (tk) { var k = low.indexOf(tk); if (k >= 0 && (at < 0 || k < at)) at = k; });
        var body = at >= 0
          ? esc(t.slice(0, at)) + '<mark>' + esc(t.slice(at, at + Math.max(4, tokens[0].length))) + '</mark>' + esc(t.slice(at + Math.max(4, tokens[0].length)))
          : esc(t);
        return '<div class="qrow" data-act="q-open" data-book="' + esc(h.book) + '" data-ch="' + h.ch + '" data-v="' + h.v + '">' +
          '<span class="qref">' + esc(bk.kr) + ' ' + h.ch + ':' + h.v + '</span><span class="qtext">' + body + '</span></div>';
      }).join('');
      box.innerHTML = html;
    }
    function step() {
      if (i >= books.length) { finish(); return; }
      var b = books[i++];
      Store.bookPack(ver, b).then(function (bk) {
        var chs = (bk && bk.c) || [];
        for (var ci = 0; ci < chs.length; ci++) {
          var vs = chs[ci] || [];
          for (var vi = 0; vi < vs.length; vi++) {
            var low2 = String(vs[vi]).toLowerCase(), all = true;
            for (var k = 0; k < tokens.length; k++) { if (low2.indexOf(tokens[k]) < 0) { all = false; break; } }
            if (all) hits.push({ book: b, ch: ci + 1, v: vi + 1, t: vs[vi] });
          }
        }
      }, function () { failed++; }).then(function () {
        var p = $('#qProg');
        if (p && (i % 5 === 0 || i >= books.length)) p.textContent = '본문을 준비하는 중… ' + i + ' / ' + books.length + '권';
        step();
      });
    }
    step();
  }
  /* 검색 결과를 누르면 그 장을 열고 그 절을 잠깐 표시한다 */
  function openAtVerse(book, ch, verse) {
    closeModal();
    openReader(book, Number(ch), null);
    var vn = Number(verse || 0);
    if (!vn) return;
    var want = 'v' + vn, tries = 0;
    var t = setInterval(function () {
      var el = document.getElementById(want);
      if (el) {
        clearInterval(t);
        el.scrollIntoView({ block: 'center' });
        el.classList.add('found');
        setTimeout(function () { el.classList.remove('found'); }, 2600);
      } else if (++tries > 40) clearInterval(t);
    }, 150);
  }
  /* ★ 북마크·형광펜 모아 보기 */
  function openMarks() {
    var rows = Store.list('mark').map(function (r) { return { id: r.id, doc: r.doc || {} }; });
    var items = [];
    var hlName = { y: '노랑', g: '연두', b: '하늘', p: '분홍' };
    rows.forEach(function (r) {
      var parts = String(r.id).split('.');
      var b = parts[0], ch = Number(parts[1]);
      if (!b || !ch) return;
      var bm = r.doc.bm || {}, hl = r.doc.hl || {};
      Object.keys(bm).forEach(function (v) { if (bm[v]) items.push({ book: b, ch: ch, v: Number(v), tag: '★' }); });
      Object.keys(hl).forEach(function (v) { if (hl[v]) items.push({ book: b, ch: ch, v: Number(v), tag: hlName[hl[v]] || '형광' }); });
    });
    items.sort(function (a, b2) { return (String(a.book) + pad2(a.ch) + pad2(a.v)).localeCompare(String(b2.book) + pad2(b2.ch) + pad2(b2.v)); });
    openModal('<div class="modal-head"><h3>★ 북마크 · 형광펜</h3><button class="iconbtn" data-act="close">✕</button></div>' +
      (items.length ? '<div id="markList" class="qres">' + items.map(function (it) {
        var bk = Plans.BOOK[it.book] || { kr: it.book };
        return '<div class="qrow" data-act="q-open" data-book="' + esc(it.book) + '" data-ch="' + it.ch + '" data-v="' + it.v + '">' +
          '<span class="qref">' + esc(bk.kr) + ' ' + it.ch + ':' + it.v + '<br><span class="muted small">' + esc(it.tag) + '</span></span>' +
          '<span class="qtext" data-vtext="' + esc(it.book) + '.' + it.ch + '.' + it.v + '">…</span></div>';
      }).join('') + '</div>'
        : '<p class="muted">아직 담은 구절이 없습니다. 본문에서 절 번호를 눌러 <b>★ 북마크</b>나 형광펜을 골라 보세요.</p>'));
    /* 구절 본문은 준비되는 대로 채운다 */
    if (!items.length) return;
    var byBook = {};
    items.forEach(function (it) { (byBook[it.book] = byBook[it.book] || []).push(it); });
    Object.keys(byBook).forEach(function (b) {
      Store.bookPack(cfg.version === 'NKRV' ? 'NKRV' : 'NKT', b).then(function (bk) {
        byBook[b].forEach(function (it) {
          var el = document.querySelector('[data-vtext="' + it.book + '.' + it.ch + '.' + it.v + '"]');
          var txt = bk && bk.c && bk.c[it.ch - 1] ? bk.c[it.ch - 1][it.v - 1] : '';
          if (el) el.textContent = txt ? (String(txt).length > 90 ? String(txt).slice(0, 90) + '…' : txt) : '본문을 불러오지 못했습니다';
        });
      }, function () {
        byBook[b].forEach(function (it) {
          var el = document.querySelector('[data-vtext="' + it.book + '.' + it.ch + '.' + it.v + '"]');
          if (el) el.textContent = '본문을 불러오지 못했습니다';
        });
      });
    });
  }
  /* 책별 장 고르기 — 통독 현황에서 책을 누르면 1장부터가 아니라 원하는 장을 고른다 */
  function openChapterPicker(book) {
    var bk = Plans.BOOK[book]; if (!bk) return;
    var read = readSet();
    var btns = '';
    for (var c = 1; c <= bk.n; c++) {
      btns += '<button class="chbtn sm' + (read[book + '.' + c] ? ' done' : '') + '" data-act="q-open" data-book="' + esc(book) + '" data-ch="' + c + '" data-v="0">' + c + '</button>';
    }
    var done = 0;
    for (var c2 = 1; c2 <= bk.n; c2++) if (read[book + '.' + c2]) done++;
    openModal('<div class="modal-head"><h3>' + esc(bk.kr) + ' <span class="muted small">' + done + ' / ' + bk.n + '장 읽음</span></h3><button class="iconbtn" data-act="close">✕</button></div>' +
      '<p class="muted small" style="margin-top:0">읽을 장을 고르세요. 초록색은 이미 읽은 장입니다.</p>' +
      '<div class="chbtns">' + btns + '</div>' +
      '<div class="modal-foot"><span></span><button class="btn x" data-act="close">닫기</button></div>');
  }

  /* 책 고르기 — 쉬는 날·계획 없이도 원하는 본문을 열 수 있게 */
  function openBookList() {
    var read = readSet();
    var rows = BIBLE_BOOKS.map(function (bk) {
      var done = 0;
      for (var c = 1; c <= bk.n; c++) if (read[bk.id + '.' + c]) done++;
      return '<button class="bookbtn' + (done >= bk.n ? ' done' : '') + '" data-act="book-pick" data-book="' + bk.id + '">' +
        esc(bk.kr) + '<span class="muted small">' + done + '/' + bk.n + '</span></button>';
    }).join('');
    openModal('<div class="modal-head"><h3>📖 본문 열기</h3><button class="iconbtn" data-act="close">✕</button></div>' +
      '<p class="muted small" style="margin-top:0">책을 고르면 장을 고를 수 있습니다.</p>' +
      '<div class="bookgrid">' + rows + '</div>');
  }

  /* ------------------------------------------------ 이벤트 (위임) */
  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-act]');
    if (!t) return;
    var act = t.dataset.act;
    if (act === 'open' || act === 'open-day') {
      e.preventDefault();
      var b = t.dataset.book, c = t.dataset.ch;
      closeModal(); if (!b || !c) return;
      var plan = activePlan();
      var dayIdx = t.dataset.day != null && t.dataset.day !== '' ? Number(t.dataset.day) : Plans.todayIndex(plan ? plan.built : null, UI.date);
      var ctx = null;
      if (plan && t.dataset.day != null && t.dataset.day !== '') {
        var dd = plan.built.days[dayIdx];
        if (dd) ctx = { planId: plan.id, date: dd.date, dayIdx: dayIdx, items: dd.items.slice(), at: dd.items.indexOf(b + '.' + c) };
      } else if (plan) {
        ctx = planContext(plan, UI.date, b, c);
      }
      openReader(b, Number(c), ctx);
      return;
    }
    if (act === 'close') { closeModal(); return; }
    if (act === 'close-reader') { closeReader(); return; }
    if (act === 'retry-text') { if (UI.reader) loadChapter(UI.reader.book, UI.reader.ch); return; }
    if (act === 'pickday') { UI.date = t.dataset.date; if (UI.view !== 'today') route('today'); else renderToday(); return; }
    if (act === 'readall') {
      var plan2 = activePlan(); if (!plan2) return;
      var idx = Plans.todayIndex(plan2.built, UI.date); if (idx < 0) return;
      var items = plan2.built.days[idx].items.slice();
      var mid = modeId();
      if (mid) {
        /* 모임 진도는 한 줄에 모아 저장한다 */
        var cur = Store.get('gread', mid + '|' + ((S.me && S.me.id) || '')) || { gid: mid, chapters: '' };
        var arr = String(cur.chapters || '').split(',').filter(Boolean);
        items.forEach(function (k) { if (arr.indexOf(k) < 0) arr.push(k); });
        Store.save('gread', mid + '|' + ((S.me && S.me.id) || ''), Object.assign({}, cur, { gid: mid, uid: (S.me && S.me.id) || '', name: (S.me && S.me.name) || '', chapters: arr.join(',') }), 'public');
      } else {
        var byBook = {};
        items.forEach(function (k) { var p = k.split('.'); (byBook[p[0]] = byBook[p[0]] || []).push(Number(p[1])); });
        /* 기기에 먼저 반영하고(화면이 바로 바뀌게) 서버 저장은 한꺼번에 보낸다 */
        var jobs = [];
        Object.keys(byBook).forEach(function (bk) {
          var cur2 = Store.get('read', bk) || { chapters: '' };
          var arr2 = String(cur2.chapters || '').split(',').filter(Boolean).map(Number);
          byBook[bk].forEach(function (c2) { if (arr2.indexOf(c2) < 0) arr2.push(c2); });
          arr2.sort(function (a, b2) { return a - b2; });
          var doc2 = Object.assign({}, cur2, { chapters: arr2.join(','), updatedAt: new Date().toISOString() });
          Store.putLocal('read', bk, doc2, 'private');
          jobs.push(Store.save('read', bk, doc2, 'private'));
        });
        Promise.all(jobs).then(function () { if (UI.view === 'today') renderToday(); });
      }
      toast('오늘 본문을 모두 읽음으로 표시했습니다');
      renderToday();
      return;
    }
    if (act === 'fixread') { fixRead(); return; }
    if (act === 'note-today') { newPost('note'); return; }
    if (act === 'open-share-note') { UI.share.tab = 'note'; UI.share.sel = ''; route('share'); return; }
    /* 오늘 통독 완료 → 다음 날 이어 읽기 / 오늘 마치기 */
    if (act === 'read-next') {
      var planN = activePlan(); if (!planN) return;
      var nIdx = Number(t.dataset.day);
      var nDay = planN.built.days[nIdx];
      if (!nDay || !nDay.items.length) return;
      var nCtx = { planId: planN.id, date: nDay.date, dayIdx: nIdx, items: nDay.items.slice(), at: 0 };
      closeModal();
      var nKey = nDay.items[0].split('.');
      if (UI.reader) moveTo(nDay.items[0], false, nCtx);
      else openReader(nKey[0], Number(nKey[1]), nCtx);
      toast('다음 읽기 · ' + Plans.kdateShort(nDay.date) + ' ' + Plans.refRange(nDay.items));
      return;
    }
    if (act === 'finish-today') {
      var fDate = t.dataset.date || UI.date;
      cfg.dayDone = cfg.dayDone || {}; cfg.dayDone[fDate] = 1; Store.saveSettings(cfg);
      closeModal();
      if (UI.view === 'today') renderToday();
      toast('오늘 통독을 마쳤습니다 · 수고하셨어요 🙏');
      return;
    }
    if (act === 'unfinish') {
      cfg.dayDone = cfg.dayDone || {}; delete cfg.dayDone[UI.date]; Store.saveSettings(cfg);
      renderToday(); return;
    }
    if (act === 'wizard') { openWizard(); return; }
    if (act === 'view-plans') { route('plan'); return; }
    if (act === 'toggle-read') { toggleRead(); return; }
    if (act === 'ver-toggle') { switchVersion(); return; }
    if (act === 'set-ver') {
      if (cfg.version !== t.dataset.v) switchVersion();
      /* 읽기 설정 창을 열어 둔 채 바꿔도 표시가 따라오게 */
      if (modalOpen() && $('#setWake')) openReaderSettings();
      else if (UI.view === 'me') openReaderSettings();
      return;
    }
    if (act === 'set-listen') { cfg.listenMode = t.dataset.v; Store.saveSettings(cfg); stopPlay(); if (UI.reader) updateNowPlaying(); toast(cfg.listenMode === 'tts' ? '기기 음성으로 읽습니다' : '공식 음성으로 듣습니다'); openReaderSettings(); return; }
    if (act === 'set-voice') { cfg.audioVoice = t.dataset.v; Store.saveSettings(cfg); if (UI.reader && UI.reader.playing) { stopPlay(); startPlay(UI.reader.idx < 0 ? 0 : UI.reader.idx); } openReaderSettings(); return; }
    if (act === 'reader-settings') { openReaderSettings(); return; }
    if (act === 'prev-ch') { goPrev(); return; }
    if (act === 'next-ch') { goNext(false); return; }
    if (act === 'verse-menu') { verseMenu(Number(t.dataset.v)); return; }
    if (act === 'xnote') {
      var vv = t.dataset.v;
      var box = document.getElementById('vx' + vv);
      if (box) { box.hidden = !box.hidden; t.classList.toggle('on', !box.hidden); }
      return;
    }
    if (act === 'sum3-toggle') {
      var sb = document.getElementById('sum3Body');
      var sw = document.getElementById('sum3');
      if (sb) {
        sb.hidden = !sb.hidden;
        if (sw) sw.classList.toggle('open', !sb.hidden);
        try { localStorage.setItem('bp.sum3', sb.hidden ? '0' : '1'); } catch (e) {}
      }
      return;
    }
    if (act === 'sum3-dict') { chapterTermsSheet(); return; }
    if (act === 'hl') { setHl(Number(t.dataset.v), t.dataset.c); return; }
    if (act === 'bm') { toggleBm(Number(t.dataset.v)); return; }
    if (act === 'copy-v') {
      var R = UI.reader, vv = Number(t.dataset.v);
      var txt = Plans.BOOK[R.book].kr + ' ' + R.ch + '장 ' + vv + '절 ' + (R.verses[vv - 1] || '');
      if (navigator.clipboard) navigator.clipboard.writeText(txt).then(function () { toast('구절을 복사했습니다'); });
      closeModal(); return;
    }
    if (act === 'play-v') { var pv = Number(t.dataset.v); closeModal(); startPlay(pv - 1); return; }
    if (act === 'tts-play') { togglePlay(); return; }
    if (act === 'tts-prev') { var R2 = UI.reader; if (!R2) return; startPlay(Math.max(0, (R2.idx < 0 ? 0 : R2.idx) - 1)); return; }
    if (act === 'tts-next') { var R3 = UI.reader; if (!R3) return; startPlay(Math.min((R3.verses || []).length - 1, (R3.idx < 0 ? 0 : R3.idx) + 1)); return; }
    if (act === 'set-plan') { setActivePlan(t.dataset.id); renderHeader(); renderPlans(); toast('대표 계획을 바꿨습니다'); return; }
    if (act === 'plan-detail') { planDetail(t.dataset.id); return; }
    if (act === 'print-plan') { printPlan(); return; }
    if (act === 'plan-del') {
      if (!confirm('이 계획을 지울까요? 읽은 기록은 그대로 남습니다.')) return;
      Store.del('plan', t.dataset.id).then(function () { toast('계획을 지웠습니다'); renderHeader(); renderPlans(); });
      return;
    }
    if (act === 'book-open') { openReader(t.dataset.book, 1, null); return; }
    if (act === 'book-pick') { openChapterPicker(t.dataset.book); return; }
    if (act === 'book-list') { openBookList(); return; }
    if (act === 'search') { openSearch(''); return; }
    if (act === 'q-go') { runSearch(($('#bibleQ') || {}).value || ''); return; }
    if (act === 'q-open') { openAtVerse(t.dataset.book, t.dataset.ch, t.dataset.v); return; }
    if (act === 'marks') { openMarks(); return; }
    if (act === 'lh') {
      cfg.lineHeight = t.dataset.v;
      Store.saveSettings(cfg); applyLook();
      if (modalOpen() && $('#setWake')) openReaderSettings();
      return;
    }
    if (act === 'share-tab') { UI.share.tab = t.dataset.v; UI.share.sel = ''; renderShare(); return; }
    if (act === 'pick-post') { UI.share.sel = t.dataset.id; renderShare(); return; }
    if (act === 'new-post') { newPost(); return; }
    if (act === 'save-post') { savePost(t.dataset.kind, t.dataset.id || ''); return; }
    if (act === 'edit-post') { editPost(t.dataset.kind, t.dataset.id); return; }
    if (act === 'gprog') { UI.groupProg = t.dataset.v; renderProgress(); return; }
    if (act === 'add-comment') { addComment(t.dataset.id, t.dataset.kind); return; }
    if (act === 'react') { react(t.dataset.id, t.dataset.kind, t.dataset.r); return; }
    if (act === 'del-post') {
      if (!confirm('이 글을 지울까요?')) return;
      Store.del(t.dataset.kind, t.dataset.id).then(function () { toast('지웠습니다'); UI.share.sel = ''; renderShare(); });
      return;
    }
    /* 일정 */
    if (act === 'cal-prev') { var ym = UI.eventYM; ym.m--; if (ym.m < 1) { ym.m = 12; ym.y--; } renderEvent(); return; }
    if (act === 'cal-next') { var ym2 = UI.eventYM; ym2.m++; if (ym2.m > 12) { ym2.m = 1; ym2.y++; } renderEvent(); return; }
    if (act === 'cal-today') { var n2 = new Date(); UI.eventYM = { y: n2.getFullYear(), m: n2.getMonth() + 1 }; renderEvent(); return; }
    if (act === 'ev-new') { openEventForm(Plans.todayYmd(), null); return; }
    if (act === 'pick-evday') { openEventForm(t.dataset.date, null); return; }
    if (act === 'ev-type') {
      var Ev = window.__ev || (window.__ev = {});
      var wasB = Ev.type === 'birthday';
      Ev.type = t.dataset.v;
      $$('#evType .mini-btn').forEach(function (b3) { b3.classList.toggle('on', b3.dataset.v === t.dataset.v); });
      var cw = $('#evCalWrap'), sel = $('#evRepeatSel'), hint = $('#evRepHint');
      if (cw) cw.style.display = Ev.type === 'birthday' ? 'block' : 'none';
      if (Ev.type === 'birthday') { if (sel) sel.value = 'yearly'; if (hint) hint.textContent = '생일은 매년 되풀이됩니다.'; }
      else {
        if (wasB && sel && sel.value === 'yearly') sel.value = 'none';
        if (hint) hint.textContent = '되풀이를 고르면 그 날짜부터 주기마다 달력에 표시됩니다. 기간 일정은 같은 일수로 이어집니다.';
      }
      updateLunarPreview();
      return;
    }
    if (act === 'ev-lunar') {
      var Ev2 = window.__ev || (window.__ev = {});
      Ev2.lunar = t.dataset.v === 'lunar';
      $$('#evCalType .mini-btn').forEach(function (b4) { b4.classList.toggle('on', b4.dataset.v === t.dataset.v); });
      updateLunarPreview();
      return;
    }
    if (act === 'ev-save') { saveEvent(t.dataset.id); return; }
    if (act === 'ev-open') {
      var ev = allEvents().filter(function (x) { return x.id === t.dataset.id; })[0];
      if (!ev) return;
      openEvDetail(ev);
      return;
    }
    if (act === 'ev-edit') {
      var evE = allEvents().filter(function (x) { return x.id === t.dataset.id; })[0];
      if (!evE) return;
      if (!canEditEv(evE)) return toast('내가 올린 일정만 고칠 수 있습니다');
      openEventForm(evE.doc.date, evE);
      return;
    }
    if (act === 'ev-del') {
      if (!confirm('이 일정을 지울까요?')) return;
      Store.del('event', t.dataset.id).then(function () { closeModal(); renderEvent(); toast('일정을 지웠습니다'); });
      return;
    }
    /* 모임 */
    if (act === 'inbox') { openInbox(); return; }
    if (act === 'msg-one') { openMsgCompose([t.dataset.uid], [t.dataset.name || '']); return; }
    if (act === 'msg-bulk') {
      var st0 = teamStatus(UI.date); if (!st0) return;
      var wait0 = st0.rows.filter(function (r) { return !r.allDone; });
      if (!wait0.length) return toast('미통독자가 없습니다');
      openMsgCompose(wait0.map(function (r) { return r.uid; }), wait0.map(function (r) { return r.name; }));
      return;
    }
    if (act === 'msg-copy') {
      var st1 = teamStatus(UI.date);
      var txt1 = msgTemplate([''], st1).replace(/\{이름\}/g, '성도');
      copyText(txt1); return;
    }
    if (act === 'msg-all-weak') {
      var ov1 = groupOverall(modeId());
      var weak1 = ov1.rows.filter(function (r) { return r.pct < 100 && r.uid !== (S.me && S.me.id); });
      if (!weak1.length) return toast('목표를 못 채운 모임원이 없습니다');
      openMsgCompose(weak1.map(function (r) { return r.uid; }), weak1.map(function (r) { return r.name; }), msgTemplateAll(weak1.map(function (r) { return r.name; })));
      return;
    }
    if (act === 'msg-copy-all') { copyText(msgTemplateAll([]).replace(/\{이름\}/g, '성도')); return; }
    if (act === 'msg-copy-modal') { copyText(msgBodyText()); return; }
    if (act === 'msg-share') {
      var body0 = msgBodyText();
      var nm0 = String(t.dataset.names || '').split(',').filter(Boolean);
      var shareTxt = renderMsgText(body0, nm0[0] || '성도');
      /* 카톡·문자 앱이 본문을 그대로 받도록 text 하나만 넘긴다(제목을 넣으면 본문이 사라짐) */
      shareText(shareTxt);
      return;
    }
    if (act === 'msg-sms' || act === 'msg-sms-modal') {
      var uidS = t.dataset.uid || '';
      var savedPhones = {};
      try { savedPhones = JSON.parse(localStorage.getItem('bible.phones.v1') || '{}'); } catch (e) { savedPhones = {}; }
      var ph = savedPhones[uidS] || '';
      if (!ph) { openMsgCompose([uidS], [t.dataset.name || '']); toast('휴대폰 번호를 적으면 문자로 바로 보낼 수 있습니다'); return; }
      var st2 = teamStatus(UI.date);
      var nmS = t.dataset.name || '';
      var bodyS = act === 'msg-sms-modal' ? renderMsgText(msgBodyText(), nmS) : renderMsgText(msgTemplate([nmS], st2), nmS);
      location.href = 'sms:' + String(ph).replace(/[^0-9+]/g, '') + '?&body=' + encodeURIComponent(bodyS);
      return;
    }
    if (act === 'msg-send') {
      var uids2 = String(t.dataset.uids || '').split(',').filter(Boolean);
      var names2 = String(t.dataset.names || '').split(',');
      var body2 = msgBodyText();
      if (!body2) return toast('보낼 내용을 적어 주세요.');
      var phEl = $('#msgPhone');
      if (phEl && phEl.value.trim()) {
        var phs = {};
        try { phs = JSON.parse(localStorage.getItem('bible.phones.v1') || '{}'); } catch (e) { phs = {}; }
        phs[uids2[0]] = phEl.value.trim();
        try { localStorage.setItem('bible.phones.v1', JSON.stringify(phs)); } catch (e) {}
      }
      t.disabled = true;
      sendMsg(uids2, body2, names2).then(function () {
        closeModal(); route(UI.view); toast('쪽지를 보냈습니다 · ' + uids2.length + '명');
      }).catch(function () {
        t.disabled = false; toast('쪽지를 보내지 못했습니다. 연결을 확인해 주세요.');
      });
      return;
    }
    if (act === 'msg-read') { markMsgRead(t.dataset.mid); openInbox(); route(UI.view); return; }
    if (act === 'day-prev') { UI.date = Plans.addDays(UI.date, -1); renderProgress(); return; }
    if (act === 'day-next') { UI.date = Plans.addDays(UI.date, 1); renderProgress(); return; }
    if (act === 'day-today') { UI.date = Plans.todayYmd(); renderProgress(); return; }
    if (act === 'group-sheet') { openGroupSheet(); return; }
    if (act === 'group-new') { newGroup(); return; }
    if (act === 'group-create') { createGroup(); return; }
    if (act === 'group-join') { openJoin(''); return; }
    if (act === 'join-go') { doJoin(); return; }
    if (act === 'group-invite') { openInvite(t.dataset.id); return; }
    if (act === 'group-go') { cfg.mode = t.dataset.id; cfg.groupId = t.dataset.id; Store.saveSettings(cfg); closeModal(); renderHeader(); route('today'); toast('모임으로 전환했습니다'); return; }
    if (act === 'group-leave') {
      var glv = t.dataset.id;
      var gDocL = groupDoc(glv);
      if (gDocL && gDocL.leaderId === ((S.me && S.me.id) || '')) {
        toast('리더는 모임을 바로 나갈 수 없습니다');
        return openGroupManage(glv);
      }
      if (!confirm('이 모임에서 나갈까요? 모임 자료는 남습니다.')) return;
      var meId = (S.me && S.me.id) || '';
      Store.del('gmember', glv + '|' + meId).then(function () {
        if (modeId() === glv) { cfg.mode = ''; cfg.groupId = ''; Store.saveSettings(cfg); }
        closeModal(); renderHeader(); renderMe(); toast('모임에서 나왔습니다');
      });
      return;
    }
    if (act === 'copy-code') { copyText(t.dataset.code || ''); return; }
    if (act === 'copy-link') { copyText(t.dataset.link || ''); return; }
    /* 초대 — 제목을 따로 넘기지 않고 본문 하나로 (카톡이 제목만 받는 문제) */
    if (act === 'invite-share') {
      var gi = groupDoc(t.dataset.gid); if (!gi) return;
      shareText(inviteMessage(gi));
      return;
    }
    if (act === 'invite-sms') {
      var gs = groupDoc(t.dataset.gid); if (!gs) return;
      location.href = 'sms:?&body=' + encodeURIComponent(inviteMessage(gs));
      return;
    }
    if (act === 'group-manage') { openGroupManage(t.dataset.id); return; }
    if (act === 'group-delegate') { delegateLeader(t.dataset.id); return; }
    if (act === 'group-del') { deleteGroup(t.dataset.id); return; }
    /* 설정 */
    if (act === 'font') { appliedLook(t.dataset.v, null); return; }
    if (act === 'theme') { appliedLook(null, t.dataset.v); return; }
    if (act === 'install') { doInstall(); return; }
    if (act === 'install-help') { openInstallHelp(); return; }
    if (act === 'pw-change') { openPwChange(false); return; }
    if (act === 'pw-save') { savePw(); return; }
    if (act === 'signout') { Store.logout(); renderAuth(); return; }
    if (act === 'offline-all') { offlineDownload(cfg.version); return; }
    if (act === 'offline-other') { offlineDownload(cfg.version === 'NKRV' ? 'NKT' : 'NKRV'); return; }
    if (act === 'sync') { Store.sync().then(function () { toast('동기화했습니다'); if (UI.view === 'me') renderMe(); else route(UI.view); }); return; }
    if (act === 'admin-pending') { adminPending(); return; }
    if (act === 'admin-users') { adminUsers(); return; }
    if (act === 'admin-log') { adminLog(); return; }
    if (act === 'admin-book') { adminBook(); return; }
    if (act === 'approve') {
      Store.api('admin_decide', { id: t.dataset.id, approve: true }).then(function (j) { toast(j.ok ? '승인했습니다' : (j.message || '실패')); adminPending(); });
      return;
    }
    if (act === 'reject') {
      var reason = prompt('반려 사유를 적어 주세요 (신청자에게 보입니다).', '');
      if (reason === null) return;
      Store.api('admin_decide', { id: t.dataset.id, approve: false, reason: reason }).then(function (j) { toast(j.ok ? '반려했습니다' : (j.message || '실패')); adminPending(); });
      return;
    }
    if (act === 'reset-pw') {
      var np = prompt('새 비밀번호를 정해 주세요 (6자 이상). 본인은 첫 로그인 때 바꾸게 됩니다.', '');
      if (!np) return;
      Store.api('admin_reset_pw', { id: t.dataset.id, newPw: np }).then(function (j) { toast(j.ok ? '비밀번호를 바꿨습니다' : (j.message || '실패')); });
      return;
    }
    if (act === 'audio-allow') {
      Store.api('admin_audio_allow', { id: t.dataset.id }).then(function (j) {
        toast(j.ok ? ('공식 음성을 허용했습니다' + (j.allowedName ? ' · ' + j.allowedName : '')) : (j.message || '실패'));
        adminUsers();
      });
      return;
    }
    if (act === 'audio-deny' || act === 'audio-allow-off') {
      Store.api('admin_audio_allow', { id: '' }).then(function (j) {
        toast(j.ok ? '공식 음성 지정을 해제했습니다' : (j.message || '실패'));
        adminUsers();
      });
      return;
    }
    if (act === 'role-give' || act === 'role-take') {
      var gidR = t.dataset.id, nmR = t.dataset.name || gidR;
      var toRole = act === 'role-give' ? 'admin' : 'member';
      var ask = act === 'role-give'
        ? '‘' + nmR + '’님에게 관리자 권한을 줄까요? 회원 승인·공식 음성 지정·모임 등록까지 할 수 있게 됩니다.'
        : '‘' + nmR + '’님의 관리자 권한을 해제할까요?';
      if (!confirm(ask)) return;
      t.disabled = true;
      Store.api('admin_set_role', { id: gidR, role: toRole }).then(function (r) {
        t.disabled = false;
        toast(r.ok ? (toRole === 'admin' ? nmR + '님을 관리자로 지정했습니다' : nmR + '님의 관리자 권한을 해제했습니다') : (r.message || '실패'));
        adminUsers();
      }).catch(function () { t.disabled = false; toast('연결을 확인해 주세요'); });
      return;
    }
    if (act === 'grp-add') {
      var uidA = t.dataset.uid;
      var selA = document.querySelector('select[data-gsel="' + uidA + '"]');
      if (!selA || !selA.value) return toast('넣을 모임을 골라 주세요');
      t.disabled = true;
      Store.api('admin_group_member', { uid: uidA, gid: selA.value, on: true }).then(function (r) {
        t.disabled = false;
        toast(r.ok ? ('모임에 등록했습니다' + (r.groupName ? ' · ' + r.groupName : '')) : (r.message || '실패'));
        adminUsers();
      }).catch(function () { t.disabled = false; toast('연결을 확인해 주세요'); });
      return;
    }
    if (act === 'grp-del') {
      var uidD = t.dataset.uid, gidD = t.dataset.gid;
      if (!confirm('이 회원을 모임에서 뺄까요?')) return;
      Store.api('admin_group_member', { uid: uidD, gid: gidD, on: false }).then(function (r) {
        toast(r.ok ? ('모임에서 뺐습니다' + (r.groupName ? ' · ' + r.groupName : '')) : (r.message || '실패'));
        adminUsers();
      });
      return;
    }
    if (act === 'stop-user') {
      if (!confirm('이 계정의 사용을 중지할까요? 기록은 그대로 남습니다.')) return;
      Store.api('admin_user_save', { id: t.dataset.id, status: 'D' }).then(function (j) { toast(j.ok ? '중지했습니다' : (j.message || '실패')); adminUsers(); });
      return;
    }
    /* 마법사 */
    if (act === 'wiz-method') { window.__wiz.method = t.dataset.v; drawWizard(); return; }
    if (act === 'wiz-scope') { window.__wiz.scope = t.dataset.v; drawWizard(); return; }
    if (act === 'wiz-goal') { window.__wiz.goalType = t.dataset.v; drawWizard(); return; }
    if (act === 'wiz-dow') {
      var W = window.__wiz, d3 = Number(t.dataset.v), i3 = W.weekdays.indexOf(d3);
      if (i3 >= 0) { if (W.weekdays.length > 1) W.weekdays.splice(i3, 1); } else W.weekdays.push(d3);
      drawWizard(); return;
    }
    if (act === 'wiz-next') { window.__wiz.step = Math.min(4, window.__wiz.step + 1); drawWizard(); return; }
    if (act === 'wiz-back') { window.__wiz.step = Math.max(1, window.__wiz.step - 1); drawWizard(); return; }
    if (act === 'wiz-save') { saveWizard(); return; }
  });
  document.addEventListener('change', function (e) {
    var t = e.target.closest('[data-act="wiz-book"]');
    if (!t) return;
    var W = window.__wiz, id = t.dataset.id, i = W.books.indexOf(id);
    if (t.checked && i < 0) W.books.push(id);
    if (!t.checked && i >= 0) W.books.splice(i, 1);
    /* 목록 박스를 통째로 다시 그리면 스크롤이 맨 위로 튀므로,
       고른 책 버튼 표시만 바꾸고 분량 계산만 새로 한다 */
    var lbl = t.closest('label');
    if (lbl) lbl.classList.toggle('on', !!t.checked);
    drawEstimate();
  });

  function appliedLook(font, theme) {
    if (font) cfg.fontSize = font;
    if (theme) cfg.theme = theme;
    Store.saveSettings(cfg);
    applyLook();
    if (UI.view === 'me') renderMe();
    /* 읽기 설정 창을 열어 둔 채 바꾸면 버튼 표시도 바로 따라오게 */
    if (modalOpen() && $('#setWake')) openReaderSettings();
  }
  function fixRead() {
    var plan = activePlan(); if (!plan) return;
    var day = plan.built.days[Plans.todayIndex(plan.built, UI.date)];
    if (!day) return;
    openModal('<div class="modal-head"><h3>읽은 표시 정정</h3><button class="iconbtn" data-act="close">✕</button></div>' +
      '<p class="muted">오늘 계획된 본문에서 읽음 표시를 직접 바꿀 수 있습니다.</p>' +
      day.items.map(function (k) {
        var p = k.split('.');
        return '<div class="userrow"><label style="flex:1"><input type="checkbox" data-unread="' + k + '"' + (isRead(p[0], p[1]) ? ' checked' : '') + '> ' + Plans.BOOK[p[0]].kr + ' ' + p[1] + '장</label></div>';
      }).join('') +
      '<div class="modal-foot"><span></span><button class="btn" data-act="apply-fix">저장</button></div>');
    var btn = document.querySelector('[data-act="apply-fix"]');
    if (btn) btn.onclick = function () {
      var boxes = $$('[data-unread]');
      boxes.forEach(function (bx) {
        var p = bx.dataset.unread.split('.');
        if (bx.checked !== isRead(p[0], p[1])) markRead(p[0], p[1], bx.checked);
      });
      closeModal(); toast('정정했습니다'); renderToday();
    };
  }

  /* ------------------------------------------------ 시작 */
  function boot() {
    if (!Store.S.token) return renderAuth();
    /* 화면은 기기 자료로 바로 그리고, 서버 확인은 동기화(sync) 한 번으로 끝낸다
       — 예전에는 열 때마다 me() + sync() 두 번(8~12초)을 기다렸다. */
    showApp();
    startApp();
  }
  /* 모임에 새 쪽지가 왔는지 1분 30초마다 확인한다 (앱을 보고 있을 때만) */
  setInterval(function () {
    if (document.hidden || !Store.S.token) return;
    if (!modeId()) return;
    var before = unreadCount(modeId());
    Store.sync().then(function () {
      var after = unreadCount(modeId());
      if (after > before) {
        toast('📩 새 쪽지가 도착했습니다', 3200);
        renderHeader();
        /* 쓰던 중(모달·글쓰기)에 화면을 갈아 버리지 않는다 */
        if (modalOpen()) return;
        var ae = document.activeElement;
        if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable)) return;
        route(UI.view);
      }
    });
  }, 90000);
  window.addEventListener('beforeunload', function () { if (synth) synth.cancel(); if (audioEl) { try { audioEl.pause(); } catch (e) {} } });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { if (!$('#modal').classList.contains('hidden')) closeModal(); }
  });
  /* ------------------------------------------------ 말씀 묵상 나눔방 다리 (talk.js) */
  window.__BIBLE_TALK__ = {
    toast: toast,
    openModal: openModal,
    closeModal: closeModal,
    esc: esc,
    nowIso: nowIso,
    modeId: modeId,
    modeName: modeName,
    isAdmin: function () { var m = S.me || {}; return m.role === 'admin' || isAdminHash(m.id); },
    memberCount: function () {
      var g = modeId();
      if (g) return memberships(g).length;
      return (S.team || []).length || 0;
    },
    todayRef: function () {
      var p = activePlan();
      if (!p || !p.built) return '';
      var i = Plans.todayIndex(p.built, Plans.todayYmd());
      if (i < 0) return '';
      var d = p.built.days[i];
      return (d && d.items && d.items.length) ? Plans.refRange(d.items) : '';
    },
    sync: function () { return Store.sync(); },
    route: route
  };

  /* 검증용 */
  window.__bible = {
    reader: function () { return UI.reader; },
    audio: function () { return audioEl; },
    cfg: function () { return cfg; },
    mode: function () { return modeId(); },
    plans: function () { return myPlans().map(function (p) { return { id: p.id, name: p.doc.name, gid: planGid(p.doc) }; }); }
  };
  boot();
})();
