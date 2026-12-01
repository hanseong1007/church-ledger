/* 읽기 계획 만들기 — canon.js 의 BIBLE_BOOKS·CHRONO_ORDER·MCHEYNE 를 씁니다.
   계획은 '설정값'만 저장하고 일정표는 여기서 매번 같은 방식으로 다시 만듭니다(기기끼리 같은 일정). */
(function (global) {
  var B = {};
  var BOOK = {};
  for (var i = 0; i < BIBLE_BOOKS.length; i++) { BOOK[BIBLE_BOOKS[i].id] = BIBLE_BOOKS[i]; BOOK[BIBLE_BOOKS[i].id].idx = i; }

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseYmd(s) { var p = String(s || '').split('-'); return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])); }
  function addDays(s, n) { var d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); }
  function dow(s) { return parseYmd(s).getDay(); }               /* 0=일 … 6=토 */
  function todayYmd() { return ymd(new Date()); }
  function diffDays(a, b) { return Math.round((parseYmd(b) - parseYmd(a)) / 86400000); }
  function kdate(s) { var d = parseYmd(s); return d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일'; }
  function kdateShort(s) { var d = parseYmd(s); return (d.getMonth() + 1) + '월 ' + d.getDate() + '일'; }
  var DOW = ['일', '월', '화', '수', '목', '금', '토'];

  function chaptersOf(bookIds) {
    var out = [];
    for (var i = 0; i < BIBLE_BOOKS.length; i++) {
      var bk = BIBLE_BOOKS[i];
      if (bookIds && bookIds.indexOf(bk.id) < 0) continue;
      for (var c = 1; c <= bk.n; c++) out.push(bk.id + '.' + c);
    }
    return out;
  }

  function chronoChapters() {
    var out = [];
    for (var i = 0; i < CHRONO_ORDER.length; i++) {
      var r = CHRONO_ORDER[i];
      for (var c = r[1]; c <= r[2]; c++) out.push(r[0] + '.' + c);
    }
    return out;
  }

  var SCOPE = {
    all: function () { return chaptersOf(null); },
    ot: function () { return chaptersOf(BIBLE_BOOKS.filter(function (b) { return b.ot; }).map(function (b) { return b.id; })); },
    nt: function () { return chaptersOf(BIBLE_BOOKS.filter(function (b) { return !b.ot; }).map(function (b) { return b.id; })); },
    gospel: function () { return chaptersOf(['MAT', 'MRK', 'LUK', 'JHN']); },
    wisdom: function () { return chaptersOf(['JOB', 'PSA', 'PRO', 'ECC', 'SNG']); },
    epistle: function () { return chaptersOf(['ROM', '1CO', '2CO', 'GAL', 'EPH', 'PHP', 'COL', '1TH', '2TH', '1TI', '2TI', 'TIT', 'PHM', 'HEB', 'JAS', '1PE', '2PE', '1JN', '2JN', '3JN', 'JUD']); },
    custom: function (books) { return chaptersOf(books || []); }
  };

  function scopeChapters(scope, books) {
    var fn = SCOPE[scope] || SCOPE.all;
    return fn(books);
  }

  function scopeLabel(scope, books) {
    var names = { all: '성경 전체', ot: '구약', nt: '신약', gospel: '복음서', wisdom: '시가서', epistle: '서신서', custom: '직접 고른 범위' };
    if (scope === 'custom' && books && books.length) {
      if (books.length <= 3) return books.map(function (b) { return BOOK[b] ? BOOK[b].kr : b; }).join('·');
      return books.length + '권';
    }
    return names[scope] || '성경 전체';
  }

  /* 읽을 요일만 골라 그 날짜들에 차례로 담는다 */
  function readingDates(start, days, weekdays) {
    var out = [];
    var d = start;
    var guard = 0;
    while (out.length < days && guard < 4000) {
      if (weekdays.indexOf(dow(d)) >= 0) out.push(d);
      d = addDays(d, 1);
      guard++;
    }
    return out;
  }

  function countReadingDays(start, end, weekdays) {
    var n = 0, d = start, guard = 0;
    while (diffDays(d, end) >= 0 && guard < 4000) {
      if (weekdays.indexOf(dow(d)) >= 0) n++;
      d = addDays(d, 1); guard++;
    }
    return n;
  }

  /* 하루 몫을 고르게 나눈다 (앞 날에 조금 더) */
  function splitEven(list, days) {
    var out = [], total = list.length;
    for (var i = 0; i < days; i++) {
      var a = Math.floor(i * total / days), b = Math.floor((i + 1) * total / days);
      out.push(list.slice(a, b));
    }
    return out;
  }

  function refRange(items) {
    if (!items || !items.length) return '';
    /* 연속한 같은 책의 장을 "창세기 1–5장" 처럼 묶는다 */
    var groups = [];
    for (var i = 0; i < items.length; i++) {
      var p = items[i].split('.'), b = p[0], c = Number(p[1]);
      var last = groups[groups.length - 1];
      if (last && last.b === b && c === last.to + 1) last.to = c;
      else groups.push({ b: b, from: c, to: c });
    }
    return groups.map(function (g) {
      var nm = BOOK[g.b] ? BOOK[g.b].kr : g.b;
      if (g.from === g.to) return nm + ' ' + g.from + '장';
      return nm + ' ' + g.from + '–' + g.to + '장';
    }).join(', ');
  }

  /* ---------- 계획 일정 만들기 ---------- */
  /* cfg: {method, scope, books, reps, start, weekdays:[0..6], goalType, endDate, perDay} */
  function build(cfg) {
    var method = cfg.method || 'canonical';
    var weekdays = (cfg.weekdays && cfg.weekdays.length) ? cfg.weekdays.slice() : [0, 1, 2, 3, 4, 5, 6];
    weekdays.sort();
    var start = cfg.start || todayYmd();
    var reps = Math.max(1, Number(cfg.reps || 1));
    var days = [];

    if (method === 'mcheyne') {
      /* 365일 고정 표를 고른 요일에 차례로 담는다 */
      var dates = readingDates(start, MCHEYNE.length, weekdays);
      for (var i = 0; i < MCHEYNE.length; i++) {
        days.push({ date: dates[i], items: MCHEYNE[i].split('|') });
      }
      return finish(cfg, days, { total: 1189, method: method });
    }

    if (method === 'parallel') {
      var ot = chaptersOf(BIBLE_BOOKS.filter(function (b) { return b.ot; }).map(function (b) { return b.id; }));
      var nt = chaptersOf(BIBLE_BOOKS.filter(function (b) { return !b.ot; }).map(function (b) { return b.id; }));
      var totalP = ot.length * reps + nt.length * reps;
      var nDays = planDayCount(cfg, totalP, weekdays, start);
      var otParts = splitEven(repeat(ot, reps), nDays);
      var ntParts = splitEven(repeat(nt, reps), nDays);
      var dts = readingDates(start, nDays, weekdays);
      for (var j = 0; j < nDays; j++) days.push({ date: dts[j], items: otParts[j].concat(ntParts[j]) });
      return finish(cfg, days, { total: totalP, method: method });
    }

    var seq = (method === 'chronological') ? chronoChapters() : scopeChapters(cfg.scope || 'all', cfg.books);
    seq = repeat(seq, reps);
    var total = seq.length;
    var n = planDayCount(cfg, total, weekdays, start);
    var parts = splitEven(seq, n);
    var ds = readingDates(start, n, weekdays);
    for (var k = 0; k < n; k++) days.push({ date: ds[k], items: parts[k] });
    return finish(cfg, days, { total: total, method: method });
  }

  function repeat(list, times) {
    var out = [];
    for (var i = 0; i < times; i++) out = out.concat(list);
    return out;
  }

  function planDayCount(cfg, total, weekdays, start) {
    var goal = cfg.goalType || 'year';
    if (goal === 'perday') return Math.max(1, Math.ceil(total / Math.max(1, Number(cfg.perDay || 4))));
    if (goal === 'end' && cfg.endDate) return Math.max(1, countReadingDays(start, cfg.endDate, weekdays));
    /* 'year' — 1년 동안 (시작일 포함 365일) */
    return Math.max(1, countReadingDays(start, addDays(start, 364), weekdays));
  }

  function finish(cfg, days, info) {
    var chapters = 0, perDayMax = 0;
    for (var i = 0; i < days.length; i++) {
      chapters += days[i].items.length;
      perDayMax = Math.max(perDayMax, days[i].items.length);
    }
    return {
      days: days,
      totalChapters: chapters,
      dayCount: days.length,
      perDayAvg: days.length ? chapters / days.length : 0,
      perDayMax: perDayMax,
      endDate: days.length ? days[days.length - 1].date : cfg.start,
      method: info.method
    };
  }

  /* ---------- 이름 만들기 ---------- */
  function autoName(cfg) {
    var m = { canonical: '성경 순서대로', parallel: '구약·신약 함께', chronological: '연대순', mcheyne: '맥체인', custom: '나만의' };
    var scope = scopeLabel(cfg.scope || 'all', cfg.books);
    var base = (cfg.method === 'mcheyne') ? '맥체인 성경 읽기' :
               (cfg.method === 'custom' || cfg.scope !== 'all') ? scope + ' ' + (Number(cfg.reps) || 1) + '독' :
               '성경 전체 ' + (Number(cfg.reps) || 1) + '독';
    if (cfg.method === 'chronological') base = '연대순 성경 ' + (Number(cfg.reps) || 1) + '독';
    if (cfg.method === 'parallel') base = '구약·신약 함께 ' + (Number(cfg.reps) || 1) + '독';
    return base;
  }

  /* ---------- 진도 계산 도우미 ---------- */
  function chapterRead(set, key) { return !!set[key]; }

  function dayStatus(day, readSet) {
    if (!day.items.length) return 'rest';
    var done = 0;
    for (var i = 0; i < day.items.length; i++) if (readSet[day.items[i]]) done++;
    if (done >= day.items.length) return 'done';
    if (done > 0) return 'part';
    return 'none';
  }

  function planProgress(plan, built, readSet) {
    var total = 0, done = 0;
    for (var i = 0; i < built.days.length; i++) {
      var d = built.days[i];
      for (var j = 0; j < d.items.length; j++) { total++; if (readSet[d.items[j]]) done++; }
    }
    var uniq = {}, uniRead = 0;
    for (var k = 0; k < built.days.length; k++) for (var m = 0; m < built.days[k].items.length; m++) uniq[built.days[k].items[m]] = 1;
    var uniTotal = 0;
    for (var u in uniq) { uniTotal++; if (readSet[u]) uniRead++; }
    /* 1독을 마친 횟수 = 같은 장이 여러 번 나와도 위치마다 읽었는지 센다 */
    var completeReps = Math.floor(done / Math.max(1, total / Math.max(1, Number(plan && plan.reps || 1))));
    return { total: total, done: done, pct: total ? Math.round(done * 100 / total) : 0,
             uniTotal: uniTotal, uniRead: uniRead, uniPct: uniTotal ? Math.round(uniRead * 100 / uniTotal) : 0,
             completeReps: completeReps };
  }

  function todayIndex(built, date) {
    var d = date || todayYmd();
    for (var i = 0; i < built.days.length; i++) if (built.days[i].date === d) return i;
    return -1;
  }

  function nextIndex(built, date) {
    var d = date || todayYmd();
    for (var i = 0; i < built.days.length; i++) if (built.days[i].date >= d) return i;
    return -1;
  }

  global.Plans = {
    BOOK: BOOK, DOW: DOW, SCOPE: SCOPE,
    ymd: ymd, parseYmd: parseYmd, addDays: addDays, dow: dow, todayYmd: todayYmd, diffDays: diffDays,
    kdate: kdate, kdateShort: kdateShort,
    chaptersOf: chaptersOf, chronoChapters: chronoChapters, scopeChapters: scopeChapters, scopeLabel: scopeLabel,
    readingDates: readingDates, countReadingDays: countReadingDays, build: build, autoName: autoName,
    refRange: refRange, dayStatus: dayStatus, planProgress: planProgress, todayIndex: todayIndex, nextIndex: nextIndex,
    splitEven: splitEven
  };
})(window);
