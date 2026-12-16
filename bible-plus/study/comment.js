/* ============================================================================
   comment.js — 해설·요약의 두뇌 (통독 화면과 성경 화면이 함께 쓴다)
   ----------------------------------------------------------------------------
   · Comment.chapter(책, 장)   내장 해설(3줄 요약·핵심 질문·배경·적용·절 해설)
   · Comment.verse(책, 장, 절) 그 절만의 해설(내장 → 없으면 장 해설의 문맥)
   · Comment.auto(절들, 책이름, 장)  내장 해설이 없는 장도 본문에서 요약을 뽑는다
   · Comment.terms(글)          글 안에 나온 사전 낱말(인물·지명·용어) 찾기
   · Comment.ai(...)            Gemini 무료 키가 있으면 AI 요약(없으면 안내만)
   · 이 파일은 U·App·DB 같은 앱 도우미에 기대지 않는다(두 앱에서 그대로 쓴다).
   ========================================================================== */
(function (g) {
  'use strict';

  var DATA = g.BIBLE_COMMENT || { chapters: {}, verses: {} };
  var DICT = g.BIBLE_DICT || [];
  var AI_LS = 'bp.ai.ch.';          /* 장별 AI 요약 캐시 */

  function key(book, ch) { return String(book) + '.' + Number(ch); }
  function vkey(book, ch, v) { return key(book, ch) + '.' + Number(v); }

  /* ── 내장 자료 ─────────────────────────────────────────────────────── */
  function chapter(book, ch) {
    var d = DATA.chapters[key(book, ch)];
    if (!d) return null;
    return { lines: d.lines, q: d.q || [], bg: d.bg || '', ap: d.ap || '',
      v: d.v || {}, kind: 'curated' };
  }
  function verse(book, ch, v) {
    var d = DATA.chapters[key(book, ch)];
    if (d && d.v && d.v[v]) return d.v[v];
    return DATA.verses[vkey(book, ch, v)] || null;
  }
  /* 그 절에 해설이 있는지 (말풍선 단추를 붙일지 정할 때) */
  function hasVerse(book, ch, v) { return !!verse(book, ch, v); }
  function hasChapter(book, ch) { return !!DATA.chapters[key(book, ch)]; }

  /* ── 본문에서 자동 요약 ───────────────────────────────────────────── */
  /* 아주 흔한 말은 세지 않는다 */
  var STOP = ('그리고 그러나 그러므로 그들이 그가 그를 그에게 너희 우리 내가 네가 이르시되 이르되 대답하여 가로되 ' +
    '하나님이 여호와께서 여호와의 하나님이라 하시되 하시니라 하였다 하매 하면 하여 하였 하니 하되 이에 저희 자기 ' +
    '모든 이것 그것 사람 아들 딸 그날 그때 또한 오직 만일 이렇게 저렇게 있다 없이 같이 위해 대한 대하여 ' +
    'the and for that with unto said shall thou thee thy his her they them was were which this from').split(/\s+/);

  function clean(t) {
    return String(t || '').replace(/[“”"'`]/g, '').replace(/\s+/g, ' ').trim();
  }
  function words(t) {
    var m = clean(t).toLowerCase().match(/[가-힣]{2,}|[a-z]{3,}/g) || [];
    var out = [];
    m.forEach(function (w) {
      if (STOP.indexOf(w) >= 0) return;
      /* 조사·어미가 붙은 꼴을 거칠게 줄인다 */
      out.push(w.replace(/(께서|에게|으로|에서|부터|까지|이나|이라|하며|하여|하고|한|들|을|를|이|가|은|는|의|에|와|과|도)$/, ''));
    });
    return out.filter(function (w) { return w.length >= 2 && STOP.indexOf(w) < 0; });
  }
  function topWords(verses, n) {
    var c = {}, first = {};
    verses.forEach(function (t, i) {
      words(t).forEach(function (w) {
        c[w] = (c[w] || 0) + 1;
        if (first[w] == null) first[w] = i;
      });
    });
    var arr = Object.keys(c).map(function (w) { return { w: w, n: c[w], i: first[w] }; });
    arr.sort(function (a, b) { return (b.n - a.n) || (a.i - b.i) || a.w.localeCompare(b.w); });
    return arr.slice(0, n || 8);
  }
  function cut(t, n) {
    var s = clean(t);
    return s.length > n ? s.slice(0, n - 1) + '…' : s;
  }

  /* 받침에 맞춰 조사를 고른다(‘우박’과 / ‘모세’와) */
  function josa(w, withB, withoutB) {
    var s = String(w || '');
    var c = s ? s.charCodeAt(s.length - 1) : 0;
    var hangul = c >= 0xAC00 && c <= 0xD7A3;
    var hasB = hangul ? ((c - 0xAC00) % 28 !== 0) : true;
    return hasB ? withB : withoutB;
  }
  function wq(w) { return '‘' + w + '’'; }

  function auto(verses, bookName, ch) {
    var list = (verses || []).filter(function (t) { return clean(t); });
    if (!list.length) return null;
    var kw = topWords(list, 8);
    var k0 = kw[0] ? kw[0].w : '', k1 = kw[1] ? kw[1].w : '', k2 = kw[2] ? kw[2].w : '';

    /* 핵심 문장: 낱말이 가장 많이 겹치는 절 */
    var best = 0, bestScore = -1;
    list.forEach(function (t, i) {
      var score = 0;
      words(t).forEach(function (w) {
        var hit = kw.filter(function (x) { return x.w === w; })[0];
        if (hit) score += hit.n;
      });
      score = score / (1 + clean(t).length / 120);
      if (score > bestScore) { bestScore = score; best = i; }
    });

    var line1 = bookName + ' ' + ch + '장은 ' + list.length + '절입니다. ' +
      (k0 ? wq(k0) + josa(k0, '과', '와') + (k1 ? ' ' + wq(k1) + josa(k1, '이', '가') : '') + ' 되풀이되는 대목입니다.'
          : '한 흐름으로 이어지는 대목입니다.');
    var lines = [
      line1,
      '핵심 문장 — “' + cut(list[best], 62) + '”',
      (k2 ? wq(k2) + josa(k2, '을', '를') + ' 함께 붙들고 읽으면' : '이 장의 말씀을 붙들고 읽으면') +
        ' 앞뒤 이야기가 한 줄로 이어집니다.'
    ];
    var q = [
      (k0 ? '이 장에서 ' + wq(k0) + josa(k0, '은', '는') + ' 어떤 자리에 있나요?' : '이 장의 중심 생각은 무엇인가요?'),
      (k1 ? wq(k1) + josa(k1, '과', '와') + ' 내 삶은 어떻게 이어져 있나요?' : '이 말씀이 오늘 내게 주는 한 가지는 무엇인가요?')
    ];
    return { lines: lines, q: q, bg: '', ap: '', v: {}, kind: 'auto',
      keywords: kw.slice(0, 5).map(function (x) { return x.w; }), bestVerse: best + 1 };
  }

  /* 내장 해설이 있으면 그것, 없으면 자동 요약 */
  function summary(book, ch, verses, bookName) {
    var d = chapter(book, ch);
    if (d) return d;
    return auto(verses, bookName || book, ch);
  }

  /* ── 사전 낱말 찾기 ───────────────────────────────────────────────── */
  var IDX = null;
  function index() {
    if (IDX) return IDX;
    IDX = [];
    DICT.forEach(function (e) {
      var names = [e.n].concat(e.a || []);
      names.forEach(function (n) {
        if (n && n.length >= 2) IDX.push({ name: n, entry: e });
      });
    });
    IDX.sort(function (a, b) { return b.name.length - a.name.length; });
    return IDX;
  }
  function terms(text) {
    var s = clean(text);
    if (!s) return [];
    var out = [], used = {};
    index().forEach(function (x) {
      if (out.length >= 6) return;
      if (s.indexOf(x.name) < 0) return;
      if (used[x.entry.id]) return;
      used[x.entry.id] = 1;
      out.push({ id: x.entry.id, n: x.entry.n, k: x.entry.k, s: x.entry.s });
    });
    return out;
  }

  /* ── AI 요약 (Gemini 무료 키가 있을 때만) ─────────────────────────── */
  function gemKey() {
    try {
      if (g.Clova && Clova.getKey) return Clova.getKey() || '';
      return localStorage.getItem('clova.geminiKey') || '';
    } catch (e) { return ''; }
  }
  function cachedAi(book, ch) {
    try {
      var raw = localStorage.getItem(AI_LS + key(book, ch));
      if (!raw) return null;
      var j = JSON.parse(raw);
      return j && j.text ? j : null;
    } catch (e) { return null; }
  }
  function saveAi(book, ch, text) {
    try { localStorage.setItem(AI_LS + key(book, ch), JSON.stringify({ text: text, at: Date.now() })); } catch (e) {}
  }
  function aiPrompt(bookName, ch, verses) {
    var body = (verses || []).map(function (t, i) { return (i + 1) + '. ' + clean(t); }).join('\n');
    return '아래는 성경 ' + bookName + ' ' + ch + '장 본문(개역개정)입니다. 목사님이 성도에게 짧게 설명하듯 정리해 주세요.\n\n' +
      '규칙\n1. 본문에 없는 내용은 지어내지 않습니다. 이단적이거나 논쟁적인 해석은 피하고 널리 받아들여지는 뜻을 적습니다.\n' +
      '2. 아래 형식 그대로, 한국어로만 답합니다. 인사말·설명을 덧붙이지 않습니다.\n\n' +
      '형식\n요약1: (한 문장)\n요약2: (한 문장)\n요약3: (한 문장)\n' +
      '배경: (한두 문장)\n질문1: (묵상 질문)\n질문2: (묵상 질문)\n적용: (한 문장)\n\n[본문]\n' + body;
  }
  function aiCall(promptText) {
    var key2 = gemKey();
    if (!key2) return Promise.resolve({ ok: false, code: 'nokey', error: 'AI 무료 키가 없습니다' });
    var models = ['gemini-2.0-flash', 'gemini-2.5-flash', 'gemini-flash-latest'];
    var body = {
      contents: [{ role: 'user', parts: [{ text: promptText }] }],
      generationConfig: { temperature: 0.3, maxOutputTokens: 1024, topP: 0.9 }
    };
    function tryAt(i) {
      if (i >= models.length) return Promise.resolve({ ok: false, code: 'fail', error: 'AI 응답을 받지 못했습니다' });
      var base = 'https://generativelanguage.googleapis.com/v1beta/models/' + models[i] + ':generateContent';
      return fetch(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key2 },
        body: JSON.stringify(body)
      }).then(function (res) {
        return res.text().then(function (t) {
          if (!res.ok) {
            if (res.status === 429) throw new Error('무료 사용량을 다 썼습니다. 잠시 뒤 다시 시도해 주세요.');
            if (res.status === 400 || res.status === 401 || res.status === 403) throw new Error('AI 키를 확인해 주세요(' + res.status + ')');
            throw new Error('AI 오류(' + res.status + ')');
          }
          var j = JSON.parse(t);
          var parts = ((j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || []);
          var out = parts.map(function (p) { return p.text || ''; }).join('').trim();
          if (!out) throw new Error('AI 응답이 비었습니다');
          return { ok: true, text: out };
        });
      }).catch(function (e) {
        if (/무료 사용량|AI 키|AI 오류|비었/.test(e.message || '')) return { ok: false, code: 'fail', error: e.message };
        return tryAt(i + 1);
      });
    }
    return tryAt(0).catch(function (e) {
      return { ok: false, code: 'fail', error: (e && e.message) || 'AI에 연결하지 못했습니다' };
    });
  }
  function parseAi(text) {
    var out = { lines: [], q: [], bg: '', ap: '' };
    String(text || '').split(/\n/).forEach(function (ln) {
      var m = ln.match(/^\s*(?:[-*•]\s*)?(요약\s*[123]?|배경|적용|질문\s*[12]?)\s*[:：]\s*(.+)$/);
      if (!m) return;
      var lab = m[1].replace(/\s/g, ''), v2 = m[2].trim();
      if (lab.indexOf('요약') === 0) { if (out.lines.length < 3) out.lines.push(v2); }
      else if (lab === '배경') out.bg = v2;
      else if (lab === '적용') out.ap = v2;
      else if (lab.indexOf('질문') === 0) { if (out.q.length < 2) out.q.push(v2); }
    });
    if (!out.lines.length) out.raw = String(text || '').trim();
    return out;
  }
  function ai(book, ch, bookName, verses) {
    var hit = cachedAi(book, ch);
    if (hit) return Promise.resolve({ ok: true, cached: true, text: hit.text, parsed: parseAi(hit.text) });
    return aiCall(aiPrompt(bookName, ch, verses)).then(function (r) {
      if (!r.ok) return r;
      saveAi(book, ch, r.text);
      return { ok: true, text: r.text, parsed: parseAi(r.text) };
    });
  }

  g.Comment = {
    chapter: chapter, verse: verse, hasVerse: hasVerse, hasChapter: hasChapter,
    auto: auto, summary: summary, terms: terms,
    ai: ai, aiPrompt: aiPrompt, gemKey: gemKey, cachedAi: cachedAi, clean: clean, words: words
  };
})(window);
