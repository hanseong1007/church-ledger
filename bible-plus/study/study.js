/* ============================================================================
   study.js — 📚 성경사전·지도 · 🎯 퀴즈 · 🙏 큐티 (덕신 성경통독노트)
   ----------------------------------------------------------------------------
   · 성경 화면의 “📚 사전” 탭에서 연다. 화면 안에서 네 가지를 오간다.
       ① 사전 — 인물·지명·용어 찾기(초성 검색), 관련 구절로 바로 이동
       ② 지도 — 시대·여정별 약도(아브라함·출애굽·예수님·바울), 핀을 누르면 설명
       ③ 퀴즈 — 날짜로 정해지는 5문제, 해설·점수·연속일수
       ④ 큐티 — 오늘의 묵상 카드, ‘아멘으로 마침’을 달력에 기록
   · 점수·아멘 기록은 설정(study)에 담겨 로그인하면 다른 기기와 함께 동기화된다.
   · 성경 읽기 화면의 해설(Comment)도 이 파일이 그린다.
   ========================================================================== */
(function (g) {
  'use strict';

  var U = g.U;
  function A() { return g.App; }   /* app.js 는 이 파일 뒤에 실린다 — 쓸 때 찾아간다 */
  var SUB = ['dict', 'map', 'quiz', 'qt'];
  var SUB_NAME = { dict: '📚 사전', map: '🗺️ 지도', quiz: '🎯 퀴즈', qt: '🙏 큐티' };

  function esc(s) { return U.esc(s); }
  function $ (s, r) { return U.$(s, r); }
  function $$(s, r) { return U.$$(s, r); }
  function set(el, html) { if (el) el.innerHTML = html; }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { d = d || new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function settings() { return A().settings(); }
  function version() { return (settings().ver || 'NKRV'); }

  /* ── 학습 기록(설정과 함께 동기화) ─────────────────────────────────── */
  function study() {
    var s = settings();
    if (!s.study || typeof s.study !== 'object') s.study = {};
    var st = s.study;
    st.at = st.at || 0;
    st.quiz = st.quiz || {};
    st.streak = st.streak || { last: '', n: 0, best: 0 };
    st.amen = st.amen || {};
    return st;
  }
  function saveStudy() {
    var st = study();
    st.at = Date.now();
    A().saveSettings('study', st);
  }

  /* ── 날짜로 고르기(같은 날에는 누가 열어도 같은 문제·같은 묵상) ────── */
  function hash(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h * 16777619) >>> 0; }
    return h || 7;
  }
  function rng(seed) {
    var s = seed || 1;
    return function () { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  }
  function dailySet(day, n) {
    var bank = (g.BIBLE_QUIZ || []).slice();
    var r = rng(hash('quiz' + day));
    for (var i = bank.length - 1; i > 0; i--) {
      var j = Math.floor(r() * (i + 1));
      var t = bank[i]; bank[i] = bank[j]; bank[j] = t;
    }
    /* 보기 순서도 날짜로 섞는다 — 정답이 늘 첫 번째에 있지 않게 */
    return bank.slice(0, n || 5).map(function (q) {
      var idx = [0, 1, 2, 3];
      for (var k = idx.length - 1; k > 0; k--) {
        var m = Math.floor(r() * (k + 1));
        var tmp = idx[k]; idx[k] = idx[m]; idx[m] = tmp;
      }
      return {
        q: q.q,
        o: idx.map(function (i2) { return q.o[i2]; }),
        a: idx.indexOf(q.a),
        e: q.e,
        r: q.r
      };
    });
  }
  function todayQt() {
    var list = g.BIBLE_QT || [];
    if (!list.length) return null;
    return list[hash('qt' + ymd()) % list.length];
  }

  /* ── 공통: 구절로 가기 ─────────────────────────────────────────────── */
  function goVerse(book, ch, v) {
    U.closeSheet();
    A().go('#/read/' + book + '/' + ch);
    if (!v) return;
    setTimeout(function () {
      if (!g.Reader) return;
      g.Reader.S.focus = { v1: +v, v2: +v };
      g.Reader.render();
      setTimeout(function () {
        var e = document.getElementById('v' + v);
        if (e) e.scrollIntoView({ block: 'center' });
      }, 120);
    }, 90);
  }
  function refLabel(ref) {
    var p = String(ref).split('.');
    var bk = U.bookById(p[0]);
    return (bk ? bk.kr : p[0]) + ' ' + p[1] + (p[2] ? ':' + p[2] : '');
  }

  /* ══ 화면 ═══════════════════════════════════════════════════════════ */
  function render(sub) {
    sub = SUB.indexOf(sub) >= 0 ? sub : 'dict';
    A().setTitle('성경 공부');
    var v = $('#view');
    v.innerHTML =
      '<div class="wrap study-wrap">' +
        '<div class="seg study-seg" id="stSeg">' +
          SUB.map(function (s) {
            return '<button data-s="' + s + '" class="' + (s === sub ? 'on' : '') + '">' + SUB_NAME[s] + '</button>';
          }).join('') +
        '</div>' +
        '<div id="studyBody"></div>' +
      '</div>';
    $$('#stSeg button').forEach(function (b) {
      b.onclick = function () { A().go('#/study/' + b.getAttribute('data-s')); };
    });
    if (sub === 'dict') dictView();
    else if (sub === 'map') mapView();
    else if (sub === 'quiz') quizView();
    else qtView();
    A().scrollTop(0);
  }

  /* ══ ① 사전 ═════════════════════════════════════════════════════════ */
  var dState = { q: '', k: 'all' };

  function dictView() {
    var body = $('#studyBody');
    body.innerHTML =
      '<div class="study-search">' +
        '<input class="input" id="dQ" placeholder="인물·지명·용어 (예: 아브라함, 요단, 언약)" value="' + esc(dState.q) + '">' +
        '<button class="btn sm" id="dGo">찾기</button>' +
      '</div>' +
      '<div class="chips" id="dKind">' +
        [['all', '전체'], ['인물', '👤 인물'], ['지명', '📍 지명'], ['용어', '💡 용어']].map(function (k) {
          return '<span class="chip' + (dState.k === k[0] ? ' on' : '') + '" data-k="' + k[0] + '">' + k[1] + '</span>';
        }).join('') +
      '</div>' +
      '<div class="study-hint" id="dHint"></div>' +
      '<div class="list" id="dList"></div>';

    var qEl = $('#dQ');
    function run() { dState.q = qEl.value.trim(); drawDict(); }
    $('#dGo').onclick = run;
    qEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') { qEl.blur(); run(); } });
    qEl.addEventListener('input', U.debounce(run, 260));
    $$('#dKind .chip').forEach(function (c) {
      c.onclick = function () {
        dState.k = c.getAttribute('data-k');
        $$('#dKind .chip').forEach(function (x) { x.classList.toggle('on', x === c); });
        drawDict();
      };
    });
    drawDict();
  }

  function dictMatch(e, q) {
    if (!q) return true;
    var s = q.toLowerCase();
    if (e.n.indexOf(q) >= 0) return true;
    if ((e.a || []).some(function (a) { return a.indexOf(q) >= 0; })) return true;
    if (U.isChosung(q) && U.chosung(e.n).indexOf(q) === 0) return true;
    return (e.s || '').indexOf(q) >= 0 || (e.fam || '').indexOf(q) >= 0;
  }

  function drawDict() {
    var list = $('#dList'), hint = $('#dHint');
    if (!list) return;
    var arr = (g.BIBLE_DICT || []).filter(function (e) {
      if (dState.k !== 'all' && e.k !== dState.k) return false;
      return dictMatch(e, dState.q);
    });
    if (hint) {
      hint.innerHTML = dState.q
        ? '“' + esc(dState.q) + '” — ' + arr.length + '개'
        : '모두 ' + arr.length + '개 · 이름을 누르면 설명과 관련 구절이 열립니다';
    }
    if (!arr.length) { list.innerHTML = '<div class="li muted">찾는 말이 없습니다. 다른 낱말이나 초성(예: ㅇㅂㄹㅎ)으로 찾아보세요.</div>'; return; }
    list.innerHTML = arr.map(function (e) {
      var icon = e.k === '인물' ? '👤' : e.k === '지명' ? '📍' : '💡';
      return '<div class="li st-dict-li" data-id="' + e.id + '">' +
        '<span class="st-k">' + icon + '</span>' +
        '<div class="t"><b>' + esc(e.n) + (e.a && e.a.length ? ' <span class="tiny muted">' + esc(e.a.join(' · ')) + '</span>' : '') + '</b>' +
        '<span>' + esc(e.s || '').slice(0, 60) + (String(e.s || '').length > 60 ? '…' : '') + '</span></div>' +
        '<span class="muted">›</span></div>';
    }).join('');
    $$('[data-id]', list).forEach(function (el) {
      el.onclick = function () { entrySheet(el.getAttribute('data-id')); };
    });
  }

  function findEntry(id) {
    var arr = g.BIBLE_DICT || [];
    for (var i = 0; i < arr.length; i++) if (arr[i].id === id) return arr[i];
    return null;
  }

  function entrySheet(id) {
    var e = findEntry(id);
    if (!e) return;
    var rel = (e.rel || []).map(function (n) {
      var hit = (g.BIBLE_DICT || []).filter(function (x) { return x.n === n || (x.a || []).indexOf(n) >= 0; })[0];
      return hit ? '<span class="chip st-rel" data-rel="' + hit.id + '">' + esc(n) + '</span>' : '';
    }).join('');
    var refs = (e.r || []).map(function (r) {
      return '<button class="chip st-refbtn" data-ref="' + r + '">' + esc(refLabel(r)) + ' ›</button>';
    }).join('');
    var b = U.sheet(
      '<div class="hd"><h3>' + (e.k === '인물' ? '👤 ' : e.k === '지명' ? '📍 ' : '💡 ') + esc(e.n) + '</h3>' +
        '<button class="icon-btn" id="stClose">✕</button></div>' +
      '<div class="st-entry">' +
        '<div class="st-entry-top"><span class="chip on">' + esc(e.k) + '</span>' +
          (e.era ? '<span class="chip">' + esc(e.era) + '</span>' : '') + '</div>' +
        '<p class="st-entry-s">' + esc(e.s) + '</p>' +
        (e.fam ? '<div class="st-entry-row"><b>가족·관계</b><span>' + esc(e.fam) + '</span></div>' : '') +
        (refs ? '<div class="st-entry-row"><b>관련 구절</b><div class="st-refs">' + refs + '</div></div>' : '') +
        (rel ? '<div class="st-entry-row"><b>함께 보기</b><div class="st-refs">' + rel + '</div></div>' : '') +
      '</div>');
    $('#stClose', b).onclick = U.closeSheet;
    $$('[data-ref]', b).forEach(function (el) {
      el.onclick = function () {
        var p = el.getAttribute('data-ref').split('.');
        goVerse(p[0], +p[1], p[2] ? +p[2] : null);
      };
    });
    $$('[data-rel]', b).forEach(function (el) {
      el.onclick = function () { entrySheet(el.getAttribute('data-rel')); };
    });
  }

  /* ══ ② 지도 ═════════════════════════════════════════════════════════ */
  var mState = { era: 'patriarch', sel: null };

  function mapView() {
    var body = $('#studyBody');
    var eras = (g.BIBLE_MAP && g.BIBLE_MAP.eras) || [];
    body.innerHTML =
      '<div class="chips" id="mEra">' + eras.map(function (e) {
        return '<span class="chip' + (mState.era === e.id ? ' on' : '') + '" data-era="' + e.id + '">' + e.icon + ' ' + esc(e.name) + '</span>';
      }).join('') + '</div>' +
      '<div id="mBox"></div>';
    $$('#mEra .chip').forEach(function (c) {
      c.onclick = function () {
        mState.era = c.getAttribute('data-era');
        mState.sel = null;
        mState.route = 0;
        $$('#mEra .chip').forEach(function (x) { x.classList.toggle('on', x === c); });
        drawMap();
      };
    });
    drawMap();
  }

  function eraOf(id) {
    var eras = (g.BIBLE_MAP && g.BIBLE_MAP.eras) || [];
    return eras.filter(function (e) { return e.id === id; })[0] || eras[0];
  }

  function drawMap() {
    var era = eraOf(mState.era);
    var box = $('#mBox');
    if (!era) { box.innerHTML = '<div class="card muted">지도 자료가 없습니다.</div>'; return; }
    var byId = {};
    era.points.forEach(function (p) { byId[p.id] = p; });
    var routeIdx = mState.route || 0;
    var route = era.routes[routeIdx] || era.routes[0];

    var geo = ((g.BIBLE_MAP && g.BIBLE_MAP.geography) || []).map(function (x) {
      if (x.kind === 'label') return '<text class="bm-label" x="' + x.x + '" y="' + x.y + '">' + esc(x.name) + '</text>';
      if (x.kind === 'water') return '<path class="bm-water" d="' + x.d + '"/>';
      if (x.kind === 'river') return '<path class="bm-river" d="' + x.d + '"/>';
      return '<path class="bm-land2" d="' + x.d + '"/>';
    }).join('');

    /* 길(점선) */
    var paths = era.routes.map(function (r, i) {
      var pts = r.steps.map(function (id) { return byId[id]; }).filter(Boolean);
      if (pts.length < 2) return '';
      var d = pts.map(function (p, k) { return (k ? 'L' : 'M') + p.x + ',' + p.y; }).join(' ');
      var on = i === routeIdx;
      return '<path class="bm-route' + (on ? ' on' : '') + '" d="' + d + '" stroke="' + r.color + '"' +
        (on ? '' : ' stroke-opacity="0.28"') + '/>';
    }).join('');

    var pins = era.points.map(function (p) {
      var has = route && route.steps.indexOf(p.id) >= 0;
      var num = has ? route.steps.indexOf(p.id) + 1 : 0;
      var on = mState.sel === p.id;
      if (!has) {
        /* 지금 보는 길에 없는 자리는 작은 점으로만 둔다 */
        return '<g class="bm-pin off' + (on ? ' on' : '') + '" data-pin="' + p.id + '" transform="translate(' + p.x + ',' + p.y + ')">' +
          '<circle r="12"></circle>' +
          '<circle class="bm-dot" r="4"></circle>' +
          (on ? '<text class="bm-pin-n" y="-22">' + esc(p.n) + '</text>' : '') +
        '</g>';
      }
      return '<g class="bm-pin' + (on ? ' on' : '') + '" data-pin="' + p.id + '" transform="translate(' + p.x + ',' + p.y + ')">' +
        '<circle r="24"></circle>' +
        '<text class="bm-pin-t" y="7">' + num + '</text>' +
        (on ? '<text class="bm-pin-n" y="-32">' + esc(p.n) + '</text>' : '') +
      '</g>';
    }).join('');

    var stepList = (route ? route.steps : []).map(function (id, i) {
      var p = byId[id];
      if (!p) return '';
      return '<button class="st-step' + (mState.sel === id ? ' on' : '') + '" data-step="' + id + '">' +
        '<span class="n">' + (i + 1) + '</span><span class="t">' + esc(p.n) + '</span>' +
        '<span class="muted tiny">' + refLabel(p.r) + '</span></button>';
    }).join('');

    box.innerHTML =
      '<div class="card st-map-card">' +
        '<div class="st-map-head"><b>' + era.icon + ' ' + esc(era.name) + '</b><span class="tiny muted">' + esc(era.range || '') + '</span></div>' +
        '<p class="small muted st-map-desc">' + esc(era.desc) + '</p>' +
        '<div class="st-map-scroll"><svg class="st-map" viewBox="0 0 ' + (g.BIBLE_MAP.canvas.w) + ' ' + (g.BIBLE_MAP.canvas.h) + '" role="img" aria-label="성경 약도 — ' + esc(era.name) + '">' +
          '<rect class="bm-bg" x="0" y="0" width="1000" height="620" rx="18"/>' +
          geo + paths + pins +
        '</svg></div>' +
        '<div class="tiny muted st-map-hint">번호를 누르면 그 자리의 설명이 나옵니다. 지도는 손가락으로 옆으로 밀어 볼 수 있습니다.</div>' +
        '<div class="chips st-routes">' + era.routes.map(function (r, i) {
          return '<span class="chip' + (i === routeIdx ? ' on' : '') + '" data-route="' + i + '">' +
            '<i style="display:inline-block;width:9px;height:9px;border-radius:50%;background:' + r.color + ';margin-right:5px"></i>' + esc(r.name) + '</span>';
        }).join('') + '</div>' +
        '<div class="st-steps">' + stepList + '</div>' +
        '<div id="mDetail" class="st-map-detail"></div>' +
      '</div>' +
      '<div class="tiny muted st-map-note">※ 실제 지형이 아니라 이야기의 흐름을 보는 약도입니다. 핀을 누르면 설명과 관련 구절이 나옵니다.</div>';

    $$('[data-pin]', box).forEach(function (el) {
      el.onclick = function () { mState.sel = el.getAttribute('data-pin'); drawMap(); };
    });
    $$('[data-step]', box).forEach(function (el) {
      el.onclick = function () { mState.sel = el.getAttribute('data-step'); drawMap(); };
    });
    $$('[data-route]', box).forEach(function (el) {
      el.onclick = function () { mState.route = +el.getAttribute('data-route'); drawMap(); };
    });
    if (mState.sel && byId[mState.sel]) {
      var p = byId[mState.sel];
      $('#mDetail').innerHTML = '<div class="st-detail-in">' +
        '<b>' + esc(p.n) + '</b><p>' + esc(p.d) + '</p>' +
        '<button class="btn sm" data-ref="' + p.r + '">' + esc(refLabel(p.r)) + ' 본문 열기 ›</button></div>';
      var btn = $('#mDetail [data-ref]');
      if (btn) btn.onclick = function () {
        var q = btn.getAttribute('data-ref').split('.');
        goVerse(q[0], +q[1], q[2] ? +q[2] : null);
      };
    }
    /* 지도를 현재 이야기의 첫 자리(또는 고른 자리)가 보이게 옮겨 준다 */
    var sc = $('.st-map-scroll', box);
    if (sc) {
      var focusP = byId[mState.sel] || (route && byId[route.steps[0]]);
      if (focusP) {
        var target = (focusP.x / 1000) * sc.scrollWidth - sc.clientWidth / 2;
        sc.scrollLeft = Math.max(0, Math.min(target, sc.scrollWidth - sc.clientWidth));
      }
    }
  }

  /* ══ ③ 퀴즈 ═════════════════════════════════════════════════════════ */
  function quizView() {
    var body = $('#studyBody');
    var day = ymd();
    var st = study();
    var got = st.quiz[day];
    var set5 = dailySet(day, 5);

    if (got && got.done) { quizResult(got, set5, day); return; }

    var cur = { i: 0, score: 0, picked: -1 };
    body.innerHTML = '<div class="card st-quiz" id="qCard"></div>';
    drawQ();

    function drawQ() {
      var q = set5[cur.i];
      var card = $('#qCard');
      if (!q) { finish(); return; }
      card.innerHTML =
        '<div class="st-quiz-top"><span class="chip on">' + (cur.i + 1) + ' / ' + set5.length + '</span>' +
          '<span class="grow"></span><span class="tiny muted">' + day + ' · 오늘의 말씀 퀴즈</span></div>' +
        '<div class="st-quiz-bar"><i style="width:' + Math.round(((cur.i + 1) / set5.length) * 100) + '%"></i></div>' +
        '<h3 class="st-q">' + esc(q.q) + '</h3>' +
        '<div class="st-opts">' + q.o.map(function (o, k) {
          return '<button class="st-opt" data-opt="' + k + '"><span class="k">' + '①②③④'[k] + '</span>' + esc(o) + '</button>';
        }).join('') + '</div>' +
        '<div id="qFeed"></div>';
      $$('[data-opt]', card).forEach(function (b) {
        b.onclick = function () { pick(+b.getAttribute('data-opt')); };
      });
    }

    function pick(k) {
      if (cur.picked >= 0) return;
      cur.picked = k;
      var q = set5[cur.i];
      var right = k === q.a;
      if (right) cur.score++;
      var card = $('#qCard');
      $$('[data-opt]', card).forEach(function (b, i) {
        b.classList.toggle('right', i === q.a);
        b.classList.toggle('wrong', i === k && !right);
        b.disabled = true;
      });
      $('#qFeed').innerHTML =
        '<div class="st-feed ' + (right ? 'ok' : 'no') + '">' +
          '<b>' + (right ? '⭕ 맞았습니다' : '❌ 아쉽습니다 — 정답은 ' + '①②③④'[q.a] + ' ' + esc(q.o[q.a])) + '</b>' +
          '<p>' + esc(q.e) + '</p>' +
          '<div class="row wrap" style="gap:6px">' +
            '<button class="btn sm" id="qNext">' + (cur.i + 1 < set5.length ? '다음 문제 ›' : '결과 보기 ›') + '</button>' +
            (q.r ? '<button class="chip st-refbtn" data-ref="' + q.r + '">' + esc(refLabel(q.r)) + ' ›</button>' : '') +
          '</div>' +
        '</div>';
      $('#qNext').onclick = function () { cur.i++; cur.picked = -1; drawQ(); };
      var rb = $('#qFeed [data-ref]');
      if (rb) rb.onclick = function () {
        var p = rb.getAttribute('data-ref').split('.');
        goVerse(p[0], +p[1], p[2] ? +p[2] : null);
      };
    }

    function finish() {
      var rec = { score: cur.score, total: set5.length, done: true, at: Date.now() };
      var st2 = study();
      st2.quiz[day] = rec;
      /* 연속일수: 어제 했으면 +1, 아니면 1부터 */
      var y = new Date(); y.setDate(y.getDate() - 1);
      var yd = ymd(y);
      if (st2.streak.last === day) { /* 이미 오늘 기록됨 */ }
      else if (st2.streak.last === yd) st2.streak.n = (st2.streak.n || 0) + 1;
      else st2.streak.n = 1;
      st2.streak.last = day;
      st2.streak.best = Math.max(st2.streak.best || 0, st2.streak.n);
      saveStudy();
      quizResult(rec, set5, day);
    }
  }

  function quizResult(rec, set5, day) {
    var st = study();
    var body = $('#studyBody');
    var pct = Math.round((rec.score / Math.max(1, rec.total)) * 100);
    var msg = pct === 100 ? '완벽합니다! 말씀이 마음에 잘 새겨져 있습니다.'
      : pct >= 80 ? '아주 잘하셨어요. 오늘의 말씀을 잘 붙드셨습니다.'
      : pct >= 60 ? '좋습니다. 틀린 문제만 한 번 더 보면 더 오래 남습니다.'
      : '괜찮습니다. 해설을 읽고 관련 구절을 열어 보면 오늘 안에 기억에 남습니다.';
    body.innerHTML =
      '<div class="card st-quiz">' +
        '<div class="st-res">' +
          '<div class="st-res-n">' + rec.score + '<small>/' + rec.total + '</small></div>' +
          '<div class="st-res-m">' + esc(msg) + '</div>' +
        '</div>' +
        '<div class="row st-res-row">' +
          '<div><b>' + (st.streak.n || 0) + '일</b><span>연속</span></div>' +
          '<div><b>' + (st.streak.best || 0) + '일</b><span>최고 기록</span></div>' +
          '<div><b>' + Object.keys(st.quiz).filter(function (k) { return st.quiz[k] && st.quiz[k].done; }).length + '일</b><span>함께한 날</span></div>' +
        '</div>' +
        '<div class="st-review"><b class="small">오늘의 문제와 답</b>' +
          set5.map(function (q, i) {
            return '<div class="st-rv"><div class="st-rv-q">' + (i + 1) + '. ' + esc(q.q) + '</div>' +
              '<div class="st-rv-a">정답 · ' + esc(q.o[q.a]) + '</div>' +
              '<div class="tiny muted">' + esc(q.e) + '</div>' +
              (q.r ? '<button class="chip st-refbtn" data-ref="' + q.r + '">' + esc(refLabel(q.r)) + ' ›</button>' : '') +
            '</div>';
          }).join('') +
        '</div>' +
        '<p class="tiny muted mt8">내일은 다른 다섯 문제가 나옵니다. 같은 날에는 다시 열어도 이 결과가 그대로 남습니다.</p>' +
      '</div>';
    $$('#studyBody [data-ref]').forEach(function (el) {
      el.onclick = function () {
        var p = el.getAttribute('data-ref').split('.');
        goVerse(p[0], +p[1], p[2] ? +p[2] : null);
      };
    });
  }

  /* ══ ④ 큐티 ═════════════════════════════════════════════════════════ */
  function qtView() {
    var body = $('#studyBody');
    var day = ymd();
    var st = study();
    var done = !!st.amen[day];
    var q = todayQt();
    body.innerHTML = '<div class="card st-qt" id="qtCard"><div class="muted small">묵상 본문을 불러오는 중…</div></div>' +
      '<div class="card st-cal"><h3>🙏 큐티 달력</h3><div id="qtCal"></div></div>';
    drawCal();

    if (!q) { $('#qtCard').innerHTML = '<div class="muted">묵상 자료가 없습니다.</div>'; return; }
    var p = String(q.r).split('.');
    var bk = U.bookById(p[0]);
    var bookName = bk ? bk.kr : p[0];
    var ch = +p[1], vno = p[2] ? +p[2] : 1;

    Promise.resolve().then(function () {
      if (!g.Text) return null;
      return g.Text.chapter(version(), p[0], ch).catch(function () { return null; });
    }).then(function (verses) {
      var text = verses && verses[vno - 1] ? verses[vno - 1] : '';
      var card = $('#qtCard');
      if (!card) return;
      card.innerHTML =
        '<div class="st-qt-top"><span class="chip on">🙏 오늘의 묵상</span>' +
          '<span class="grow"></span><span class="tiny muted">' + day + '</span></div>' +
        '<h3 class="st-qt-t">' + esc(q.t) + '</h3>' +
        '<div class="st-qt-ref" data-ref="' + q.r + '">' + esc(bookName + ' ' + ch + (p[2] ? ':' + vno : '')) + ' ›</div>' +
        '<blockquote class="st-qt-verse">' +
          (text ? esc(text) : '<button class="chip st-refbtn" data-ref="' + q.r + '">본문 열어 읽기 ›</button>') +
        '</blockquote>' +
        '<div class="st-qt-p">' + q.p.map(function (line) {
          return '<div class="st-qt-line"><i>·</i><span>' + esc(line) + '</span></div>';
        }).join('') + '</div>' +
        '<div class="st-qt-pray"><b>기도</b><p>' + esc(q.y) + '</p></div>' +
        '<button class="btn block st-amen' + (done ? ' on' : '') + '" id="qtAmen">' +
          (done ? '✓ 오늘 아멘으로 마쳤습니다' : '🙏 아멘으로 마침') + '</button>' +
        '<div class="tiny muted st-qt-foot">' + (st.streak.n ? '큐티 ' + st.streak.n + '일째 이어지는 중 · ' : '') +
          '아멘을 누르면 오늘 날짜가 달력에 남습니다.</div>';

      var rb = card.querySelector('[data-ref]');
      if (rb) rb.onclick = function () { goVerse(p[0], ch, p[2] ? vno : null); };
      $('#qtAmen').onclick = function () {
        var st2 = study();
        if (st2.amen[day]) {
          delete st2.amen[day];
          saveStudy(); U.toast('오늘 아멘을 취소했습니다'); qtView(); return;
        }
        st2.amen[day] = 1;
        var y = new Date(); y.setDate(y.getDate() - 1);
        var yd = ymd(y);
        if (st2.streak.last === day) { /* 그대로 */ }
        else if (st2.streak.last === yd) st2.streak.n = (st2.streak.n || 0) + 1;
        else st2.streak.n = 1;
        st2.streak.last = day;
        st2.streak.best = Math.max(st2.streak.best || 0, st2.streak.n);
        saveStudy();
        U.toast('오늘 큐티를 아멘으로 마쳤습니다 🙏');
        qtView();
      };
    });
  }

  function drawCal() {
    var box = $('#qtCal');
    if (!box) return;
    var st = study();
    var now = new Date();
    var y = now.getFullYear(), m = now.getMonth();
    var first = new Date(y, m, 1);
    var startDow = first.getDay();
    var days = new Date(y, m + 1, 0).getDate();
    var today = ymd();
    var count = 0;
    var cells = [];
    for (var i = 0; i < startDow; i++) cells.push('<span class="st-cal-c empty"></span>');
    for (var d = 1; d <= days; d++) {
      var key = y + '-' + pad(m + 1) + '-' + pad(d);
      var on = !!st.amen[key];
      if (on) count++;
      cells.push('<span class="st-cal-c' + (on ? ' on' : '') + (key === today ? ' today' : '') + '">' +
        '<b>' + d + '</b>' + (on ? '<i>✓</i>' : '') + '</span>');
    }
    box.innerHTML =
      '<div class="st-cal-head">' + y + '년 ' + (m + 1) + '월 · <b>' + count + '일</b> 아멘</div>' +
      '<div class="st-cal-grid">' + ['일', '월', '화', '수', '목', '금', '토'].map(function (w) {
        return '<span class="st-cal-w">' + w + '</span>';
      }).join('') + cells.join('') + '</div>';
  }

  /* ══ 성경 화면에 넣는 해설 조각들 ═══════════════════════════════════ */
  /* 장 위의 “3줄 요약 & 핵심 질문” 배너 — 펼침 상태는 기억해 둔다 */
  function sum3Open() {
    try { return localStorage.getItem('bp.sum3') === '1'; } catch (e) { return false; }
  }
  function sum3Remember(open) {
    try { localStorage.setItem('bp.sum3', open ? '1' : '0'); } catch (e) {}
  }
  function bannerHtml(book, ch, verses, bookName) {
    var sum = g.Comment ? g.Comment.summary(book, ch, verses, bookName) : null;
    if (!sum) return '';
    var auto = sum.kind === 'auto';
    var open = sum3Open();
    return '<div class="sum3' + (auto ? ' auto' : '') + (open ? ' open' : '') + '" id="sum3">' +
      '<button class="sum3-h" id="sum3Head">' +
        '<span class="sum3-ic">' + (auto ? '📝' : '📖') + '</span>' +
        '<b>이 장 3줄 요약' + (auto ? ' (본문에서 자동)' : '') + '</b>' +
        '<span class="grow"></span><span class="sum3-arrow">▾</span>' +
      '</button>' +
      '<div class="sum3-b" id="sum3Body"' + (open ? '' : ' hidden') + '>' +
        '<ol class="sum3-l">' + sum.lines.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ol>' +
        (sum.q && sum.q.length ? '<div class="sum3-q"><b>핵심 질문</b>' +
          sum.q.map(function (x) { return '<div>· ' + esc(x) + '</div>'; }).join('') + '</div>' : '') +
        (sum.bg ? '<div class="sum3-bg"><b>배경</b> ' + esc(sum.bg) + '</div>' : '') +
        (sum.ap ? '<div class="sum3-ap"><b>적용</b> ' + esc(sum.ap) + '</div>' : '') +
        '<div class="sum3-foot">' +
          (auto ? '<button class="chip st-ai" id="sum3Ai">✨ AI에게 자세히 묻기</button>' : '') +
          '<button class="chip" id="sum3Dict">📚 이 장의 낱말 사전</button>' +
        '</div>' +
      '</div></div>';
  }

  /* 배너의 누름 동작 연결 (책·장·본문을 넘긴다) */
  function bannerWire(root, ctx) {
    var box = root.querySelector ? root.querySelector('#sum3') : null;
    if (!box) return;
    var head = box.querySelector('#sum3Head');
    var bodyEl = box.querySelector('#sum3Body');
    var open = !bodyEl.hidden;
    function toggle() {
      open = !open;
      bodyEl.hidden = !open;
      box.classList.toggle('open', open);
      sum3Remember(open);
    }
    if (head) head.onclick = toggle;

    var dictBtn = box.querySelector('#sum3Dict');
    if (dictBtn) dictBtn.onclick = function () {
      var terms = g.Comment ? g.Comment.terms((ctx.verses || []).join(' ')) : [];
      U.sheet('<div class="hd"><h3>📚 이 장에 나오는 낱말</h3><button class="icon-btn" id="s3Close">✕</button></div>' +
        (terms.length ? terms.map(function (t) {
          return '<button class="opt" data-id="' + t.id + '"><i>' + (t.k === '인물' ? '👤' : t.k === '지명' ? '📍' : '💡') + '</i>' +
            '<span><b>' + esc(t.n) + '</b> <span class="tiny muted">· ' + esc(t.k) + '</span></span></button>';
        }).join('') : '<div class="muted small">이 장에서 사전에 담긴 낱말을 찾지 못했습니다.</div>'));
      var b = $('#sheetBody');
      b.querySelector('#s3Close').onclick = U.closeSheet;
      $$('[data-id]', b).forEach(function (el) {
        el.onclick = function () { entrySheet(el.getAttribute('data-id')); };
      });
    };

    var aiBtn = box.querySelector('#sum3Ai');
    if (aiBtn) aiBtn.onclick = function () {
      aiSheet(ctx.book, ctx.ch, ctx.bookName, ctx.verses);
    };
  }

  /* AI에게 장 요약을 묻는 시트 */
  function aiSheet(book, ch, bookName, verses) {
    var has = g.Comment && g.Comment.gemKey();
    var b = U.sheet('<div class="hd"><h3>✨ AI에게 이 장 묻기</h3><button class="icon-btn" id="aiClose">✕</button></div>' +
      '<div id="aiBox">' +
        (has
          ? '<div class="muted small">보낸 본문으로 3줄 요약·배경·질문을 받아 옵니다.</div>' +
            '<button class="btn block mt8" id="aiGo">AI 요약 받기</button>'
          : '<div class="small muted">AI에게 물으려면 <b>설정 → ✨ AI 정리</b>에 구글 Gemini 무료 키를 넣어 주세요.<br>' +
            '키가 없어도 이 장의 <b>3줄 요약·핵심 질문</b>은 위 배너에 이미 나옵니다.</div>' +
            '<button class="btn block mt8" id="aiPrompt">질문 문장 복사 (ChatGPT·Gemini에 붙여넣기)</button>') +
      '</div>');
    b.querySelector('#aiClose').onclick = U.closeSheet;
    var go = b.querySelector('#aiGo');
    if (go) go.onclick = function () {
      var box = b.querySelector('#aiBox');
      box.innerHTML = '<div class="muted small">AI가 읽는 중… (십여 초 걸립니다)</div>';
      g.Comment.ai(book, ch, bookName, verses).then(function (r) {
        if (!r.ok) {
          box.innerHTML = '<div class="st-feed no"><b>요약을 받지 못했습니다</b><p>' + esc(r.error || '') + '</p></div>' +
            '<div class="tiny muted mt8">키가 맞는지, 무료 사용량이 남았는지 확인해 주세요. 배너의 자동 요약은 그대로 쓸 수 있습니다.</div>';
          return;
        }
        var p2 = r.parsed || {};
        box.innerHTML = '<div class="st-ai-res">' +
          (p2.lines && p2.lines.length ? '<ol class="sum3-l">' + p2.lines.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ol>' : '') +
          (p2.raw ? '<div class="small">' + esc(p2.raw).replace(/\n/g, '<br>') + '</div>' : '') +
          (p2.bg ? '<div class="sum3-bg"><b>배경</b> ' + esc(p2.bg) + '</div>' : '') +
          (p2.q && p2.q.length ? '<div class="sum3-q"><b>핵심 질문</b>' + p2.q.map(function (x) { return '<div>· ' + esc(x) + '</div>'; }).join('') + '</div>' : '') +
          (p2.ap ? '<div class="sum3-ap"><b>적용</b> ' + esc(p2.ap) + '</div>' : '') +
          (r.cached ? '<div class="tiny muted mt8">이 기기에 저장해 둔 요약입니다.</div>' : '<div class="tiny muted mt8">이 기기에 저장해 두어 다음에 다시 열어도 바로 나옵니다.</div>') +
          '</div>';
      });
    };
    var pr = b.querySelector('#aiPrompt');
    if (pr) pr.onclick = function () {
      var text = g.Comment.aiPrompt(bookName, ch, verses);
      var done = function () { U.toast('질문을 복사했습니다 — ChatGPT·Gemini에 붙여넣으세요'); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, done);
      else done();
    };
  }

  /* 절 하나에 붙는 “해설” 말풍선(누르면 그 자리에서 펼쳐진다) */
  function versePanelHtml(book, ch, v) {
    var t = g.Comment ? g.Comment.verse(book, ch, v) : null;
    if (!t) return '';
    return '<div class="vx" hidden><span class="vx-ic">📖</span>' + esc(t) + '</div>';
  }

  /* 절을 눌렀을 때 시트 맨 위에 들어가는 해설 칸 */
  function verseSheetHtml(book, ch, v) {
    if (!g.Comment) return '';
    var own = g.Comment.verse(book, ch, v);
    var chap = g.Comment.chapter(book, ch);
    var html = '<div class="vx-sheet">';
    if (own) html += '<div class="vx-sheet-h">📖 이 절 해설</div><p>' + esc(own) + '</p>';
    if (chap && chap.bg) html += '<div class="vx-sheet-h">🧭 이 장의 배경</div><p>' + esc(chap.bg) + '</p>';
    if (!own && !chap) {
      html += '<div class="vx-sheet-h">📖 이 절</div><p class="muted">이 절에 담긴 내장 해설은 아직 없습니다. 위의 <b>이 장 3줄 요약</b>과 사전을 함께 보세요.</p>';
    }
    var terms = g.Comment.terms(own || '');
    if (terms.length) {
      html += '<div class="st-refs mt8">' + terms.map(function (t) {
        return '<span class="chip st-rel" data-id="' + t.id + '">' + esc(t.n) + '</span>';
      }).join('') + '</div>';
    }
    html += '</div>';
    return html;
  }

  /* ══ 내보내기 ═══════════════════════════════════════════════════════ */
  g.Study = {
    render: render, SUB: SUB,
    entrySheet: entrySheet, goVerse: goVerse,
    bannerHtml: bannerHtml, bannerWire: bannerWire,
    versePanelHtml: versePanelHtml, verseSheetHtml: verseSheetHtml,
    aiSheet: aiSheet, dailySet: dailySet, todayQt: todayQt,
    study: study, saveStudy: saveStudy, ymd: ymd
  };
})(window);
