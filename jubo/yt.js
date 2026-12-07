/* ══════════════════════════════════════════════════════════════════════
   덕신교회 주보 · 말씀 — 유튜브 설교 도우미
   · 주소에서 영상 ID 뽑기, 설명글에서 제목·본문·설교자 읽기
   · 자막(타임스탬프 포함) → 설교 원고 문단으로 정리
   · 설교 요약·핵심 문장 → 영상 속 위치(하이라이트 구간) 찾기
   ══════════════════════════════════════════════════════════════════════ */
(function (root) {
  'use strict';

  /* youtu.be/ID · watch?v=ID · live/ID · shorts/ID · embed/ID · 순수 ID */
  function id(url) {
    var s = String(url || '').trim();
    if (!s) return '';
    if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
    var m = s.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|live\/|shorts\/|v\/))([A-Za-z0-9_-]{11})/);
    if (m) return m[1];
    m = s.match(/[?&]v=([A-Za-z0-9_-]{11})/);
    return m ? m[1] : '';
  }

  function watchUrl(v) { return 'https://www.youtube.com/watch?v=' + v; }
  function embedUrl(v, start, end, mute) {
    var u = 'https://www.youtube.com/embed/' + v + '?rel=0&modestbranding=1&playsinline=1';
    if (start != null) u += '&start=' + Math.max(0, Math.round(start));
    if (end != null) u += '&end=' + Math.max(0, Math.round(end));
    u += '&autoplay=' + (mute ? 1 : 0) + '&mute=' + (mute ? 1 : 0);
    return u;
  }

  /* ── 설명글에서 설교 정보 읽기 ── */
  var BOOKS = {
    '창': '창세기', '출': '출애굽기', '레': '레위기', '민': '민수기', '신': '신명기',
    '수': '여호수아', '삿': '사사기', '룻': '룻기', '삼상': '사무엘상', '삼하': '사무엘하',
    '왕상': '열왕기상', '왕하': '열왕기하', '대상': '역대상', '대하': '역대하',
    '스': '에스라', '느': '느헤미야', '에': '에스더', '욥': '욥기', '시': '시편',
    '잠': '잠언', '전': '전도서', '아': '아가', '사': '이사야', '렘': '예레미야',
    '애': '예레미야애가', '겔': '에스겔', '단': '다니엘', '호': '호세아', '욜': '요엘',
    '암': '아모스', '옵': '오바댜', '욘': '요나', '미': '미가', '나': '나훔',
    '합': '하박국', '습': '스바냐', '학': '학개', '슥': '스가랴', '말': '말라기',
    '마': '마태복음', '막': '마가복음', '눅': '누가복음', '요': '요한복음', '행': '사도행전',
    '롬': '로마서', '고전': '고린도전서', '고후': '고린도후서', '갈': '갈라디아서',
    '엡': '에베소서', '빌': '빌립보서', '골': '골로새서', '살전': '데살로니가전서',
    '살후': '데살로니가후서', '딤전': '디모데전서', '딤후': '디모데후서', '딛': '디도서',
    '몬': '빌레몬서', '히': '히브리서', '약': '야고보서', '벧전': '베드로전서',
    '벧후': '베드로후서', '요일': '요한일서', '요이': '요한이서', '요삼': '요한삼서',
    '유': '유다서', '계': '요한계시록'
  };
  var BOOK_RE = /(창세기|출애굽기|레위기|민수기|신명기|여호수아|사사기|룻기|사무엘상|사무엘하|열왕기상|열왕기하|역대상|역대하|에스라|느헤미야|에스더|욥기|시편|잠언|전도서|아가|이사야|예레미야애가|예레미야|에스겔|다니엘|호세아|요엘|아모스|오바댜|요나|미가|나훔|하박국|스바냐|학개|스가랴|말라기|마태복음|마가복음|누가복음|요한복음|사도행전|로마서|고린도전서|고린도후서|갈라디아서|에베소서|빌립보서|골로새서|데살로니가전서|데살로니가후서|디모데전서|디모데후서|디도서|빌레몬서|히브리서|야고보서|베드로전서|베드로후서|요한일서|요한이서|요한삼서|유다서|요한계시록|삼상|삼하|왕상|왕하|대상|대하|고전|고후|살전|살후|딤전|딤후|벧전|벧후|요일|요이|요삼|창|출|레|민|신|수|삿|룻|스|느|에|욥|시|잠|전|아|사|렘|애|겔|단|호|욜|암|옵|욘|미|나|합|습|학|슥|말|마|막|눅|요|행|롬|갈|엡|빌|골|딛|몬|히|약|유|계)(?=\s*\d)/g;
  function bookify(s) {
    return String(s || '').replace(BOOK_RE, function (m) { return BOOKS[m] || m; });
  }

  function clean(s) {
    return String(s == null ? '' : s).replace(/\s+/g, ' ').replace(/^[\s:：*·-]+|[\s:：*·]+$/g, '').trim();
  }

  /* "설교일시: 2026. 11. 29. 오전 11시 예배 설교제목: 살아 있는 교회 설교본문: 요한계시록 3:1-6 설 교 자: 최광선 목사" */
  function parseDesc(text, fallbackTitle) {
    var t = String(text || '');
    var out = { title: '', passage: '', preacher: '', date: '' };

    function grab(re) {
      var m = t.match(re);
      return m ? clean(m[1]) : '';
    }
    var title = grab(/(?:설교\s*제목|제목)\s*[:：]\s*([^\n]{2,80}?)(?=\s*(?:설교\s*본문|본문|설\s*교\s*자|설교자|설교\s*일시|$))/);
    var pass = grab(/(?:설교\s*본문|본문)\s*[:：]\s*([^\n]{2,80}?)(?=\s*(?:설\s*교\s*자|설교자|설교\s*제목|제목|설교\s*일시|$))/);
    var who = grab(/(?:설\s*교\s*자|설교자)\s*[:：]\s*([^\n]{1,30})/);
    var date = grab(/설교\s*일시\s*[:：]\s*([0-9]{4}\s*[.\-]\s*[0-9]{1,2}\s*[.\-]\s*[0-9]{1,2})/);

    out.title = title;
    out.passage = bookify(pass).replace(/\s*,\s*/g, ', ');
    out.preacher = who ? who.replace(/\s{2,}/g, ' ') : '';
    out.date = date ? date.replace(/\s+/g, '') : '';

    /* 설명글이 없으면 영상 제목에서 읽기: "살아 있는 교회 (계 3:1-6) 2026. 11. 29. 오전 11시 예배" */
    var ft = String(fallbackTitle || '');
    if (!out.title && ft) {
      out.title = clean(ft.replace(/\([^)]*\d\s*:\s*\d[^)]*\)/g, '')
        .replace(/\d{4}\s*[.\-]\s*\d{1,2}\s*[.\-]\s*\d{1,2}\.?/g, '')
        .replace(/오[전후]\s*\d{1,2}\s*시[^,]*/g, '')
        .replace(/예배.*$/, '')
        .replace(/[-|].*$/, ''));
    }
    if (!out.passage && ft) {
      var pm = ft.match(/\(([^)]*\d\s*:\s*\d[^)]*)\)/);
      if (pm) out.passage = bookify(clean(pm[1]));
    }
    return out;
  }

  /* ── 자막 조각 → 문단 ── */
  /* segments: [{start, dur, text}] */
  function paragraphs(segments, opt) {
    opt = opt || {};
    var target = opt.chars || 520;      /* 문단 한 개 길이 */
    var out = [], buf = '', len = 0, from = null;
    (segments || []).forEach(function (s) {
      var txt = String(s.text || '').replace(/\s+/g, ' ').trim();
      if (!txt) return;
      if (from == null) from = s.start || 0;
      buf += (buf && !/[.?!。]$/.test(buf) ? ' ' : ' ') + txt;
      len += txt.length;
      if (len >= target && /[.?!。]$/.test(txt)) {
        out.push({ text: buf.trim(), start: from, end: (s.start || 0) + (s.dur || 0) });
        buf = ''; len = 0; from = null;
      }
    });
    if (buf.trim()) out.push({ text: buf.trim(), start: from || 0, end: null });
    return out;
  }

  function plain(segments) {
    return (segments || []).map(function (s) { return String(s.text || '').trim(); }).filter(Boolean).join(' ')
      .replace(/\s{2,}/g, ' ').trim();
  }

  /* [mm:ss] 형식 글이나 자막 목록에서 시간표 읽기 */
  function parseStamped(text) {
    var segs = [];
    String(text || '').split(/\n/).forEach(function (line) {
      var m = line.match(/^\s*\[?(\d{1,2}):(\d{2})(?::(\d{2}))?\]?\s*(.+)$/);
      if (!m) return;
      var start = (Number(m[1]) * 60) + Number(m[2]) + (m[3] ? 0 : 0);
      if (m[3]) start = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
      segs.push({ start: start, dur: 0, text: clean(m[4]) });
    });
    return segs;
  }

  function mmss(sec) {
    sec = Number(sec);
    if (!isFinite(sec) || sec < 0) sec = 0;   /* 길이를 못 읽은 영상(webm)은 0:00 */
    sec = Math.round(sec);
    var m = Math.floor(sec / 60), s = sec % 60;
    return m + ':' + ('0' + s).slice(-2);
  }

  /* ── 핵심 문장 ↔ 영상 위치 잇기 ── */
  function normText(s) {
    return String(s || '').replace(/[^가-힣0-9]/g, '');
  }
  /* 설교 포인트/요약 문장과 가장 비슷한 자막 구간 찾기 */
  function locate(segments, sentence) {
    var target = normText(sentence);
    if (!target || !segments || !segments.length) return null;
    var grams = {};
    for (var i = 0; i < target.length - 3; i++) grams[target.slice(i, i + 4)] = true;
    var best = null, bestScore = 0;
    segments.forEach(function (s, idx) {
      var win = segments.slice(idx, idx + 6);
      var txt = normText(win.map(function (x) { return x.text; }).join(''));
      var hit = 0;
      Object.keys(grams).forEach(function (g) { if (txt.indexOf(g) >= 0) hit++; });
      var score = hit / Math.max(1, Object.keys(grams).length);
      if (score > bestScore) {
        bestScore = score;
        best = {
          start: Math.max(0, (s.start || 0) - 3),
          text: win.map(function (x) { return x.text; }).join(' '),
          score: score
        };
      }
    });
    return bestScore >= 0.18 ? best : null;
  }

  /* 요약·포인트·나눔에서 하이라이트 3개 (구간은 최대 60초) */
  function highlights(segments, sermon, maxDur) {
    maxDur = maxDur || 45;
    if (!segments || !segments.length) return [];
    var cands = [];
    (sermon.points || []).forEach(function (p) {
      var q = locate(segments, (p.title || '') + ' ' + (p.text || ''));
      if (q) cands.push({ title: p.title || '핵심', text: q.text, start: q.start, score: q.score });
    });
    (sermon.summary || []).forEach(function (p, i) {
      var q = locate(segments, p);
      if (q) cands.push({ title: '설교 요약 ' + (i + 1), text: q.text, start: q.start, score: q.score });
    });
    cands.sort(function (a, b) { return b.score - a.score; });
    var out = [], used = [];
    cands.forEach(function (c) {
      if (out.length >= 3) return;
      if (used.some(function (u) { return Math.abs(u - c.start) < 60; })) return;
      used.push(c.start);
      var dur = Math.min(maxDur, Math.max(20, 30));
      var end = c.start + dur;
      var last = (segments[segments.length - 1].start || 0) + (segments[segments.length - 1].dur || 0);
      if (end > last) end = last;
      out.push({ title: c.title, text: c.text, start: c.start, end: end, len: end - c.start });
    });
    return out;
  }

  var api = {
    id: id, watchUrl: watchUrl, embedUrl: embedUrl, parseDesc: parseDesc, bookify: bookify,
    paragraphs: paragraphs, plain: plain, parseStamped: parseStamped, mmss: mmss,
    locate: locate, highlights: highlights
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.JUBO_YT = api;
})(typeof window !== 'undefined' ? window : global);
