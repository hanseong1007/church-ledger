/* ============================================================================
   sum.js — ✨ 무료 핵심 정리 (브라우저 안에서만 계산 · 외부 AI/유료 API 없음)
   ----------------------------------------------------------------------------
   설교 글에서 ① 핵심 문장 3~5개 ② 자주 나온 핵심 단어 ③ 성경 구절을 뽑는다.
   점수 = 낱말 빈도(핵심 낱말 가중) + 문장 위치 + 설교 낱말 밀도 - 길이 벌점
   ========================================================================== */
(function (g) {
  'use strict';

  var STOP = ('그리고 그러나 그런데 그래서 그러면 하지만 또한 즉 또 및 등 것 수 때 이 그 저 나 너 우리 여러분 정말 참 정말로 매우 아주 너무 ' +
    '있는 있습니 있습니다 하였습니다 합니다 했다 한다 되는 되었습니다 되어 이런 그런 어떤 무슨 이렇게 그렇게 저렇게 왜냐하면 때문에 ' +
    '이제 오늘 지금 여기 거기 그것 이것 저것 분 형 님 자 우리들 모두 다 같이 다시 한번 한 번 것을 것이 것이 우리가 제가 내가 ' +
    'the and for that with you this but not are was were have has will').split(/\s+/);
  var STOPMAP = {};
  STOP.forEach(function (w) { if (w) STOPMAP[w] = 1; });

  /* 설교에서 자주 쓰는 핵심 낱말 — 같은 횟수라도 더 무겁게 센다 */
  var KEYWORDS = ('하나님 예수 그리스도 성령 말씀 믿음 소망 사랑 은혜 복음 십자가 부활 구원 회개 기도 감사 순종 축복 ' +
    '교회 성도 사명 제자 사랑 은사 평안 소망 소명 회복 치유 자유 진리 생명 빛 소금 사랑').split(/\s+/);
  var KMAP = {};
  KEYWORDS.forEach(function (w) { if (w) KMAP[w] = 1; });

  function clean(t) {
    return String(t || '')
      .replace(/[【】\[\]]/g, ' ')
      .replace(/^[\s·•\-–—*>]+/, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /* 문장 나누기 — 마침표·물음표·느낌표 뒤 띄어쓰기, 줄바꿈 */
  function sentences(text) {
    var out = [];
    String(text || '').split(/\n/).forEach(function (line) {
      line = line.trim();
      if (!line) return;
      var buf = '';
      for (var i = 0; i < line.length; i++) {
        var ch = line.charAt(i);
        buf += ch;
        if ('.!?。？！'.indexOf(ch) >= 0) {
          var nx = line.charAt(i + 1);
          if (!nx || nx === ' ' || nx === '\t') { out.push(buf.trim()); buf = ''; }
        }
      }
      if (buf.trim()) out.push(buf.trim());
    });
    return out.filter(function (s) { return clean(s).length > 1; });
  }

  function words(s) {
    var m = String(s || '').match(/[가-힣]{2,}|[A-Za-z]{3,}/g) || [];
    return m.map(function (w) { return w.toLowerCase(); });
  }

  function countWords(list) {
    var c = {};
    list.forEach(function (w) { c[w] = (c[w] || 0) + 1; });
    return c;
  }

  /* 조사·어미를 덜어 낸 어간 (은혜가/은혜를/은혜의 → 은혜) */
  function stem(w) {
    if (w.length < 4) return w;
    var tails = ['입니다', '습니다', '으로서', '으로써', '에서', '에게', '부터', '까지', '처럼', '보다', '이라', '라는', '라고',
      '은', '는', '이', '가', '을', '를', '의', '에', '와', '과', '도', '만', '로', '서'];
    for (var i = 0; i < tails.length; i++) {
      var t = tails[i];
      if (w.length - t.length >= 2 && w.slice(-t.length) === t) return w.slice(0, -t.length);
    }
    return w;
  }

  function score(sent, kw, idx, total) {
    var ws = words(sent);
    if (!ws.length) return 0;
    var s = 0, hits = 0;
    ws.forEach(function (w) {
      var k = stem(w);
      var n = kw[k] || kw[w] || 0;
      if (n) { s += Math.log(1 + n) * (KMAP[k] || KMAP[w] ? 1.7 : 1); hits++; }
      if (KMAP[k] || KMAP[w]) s += 0.9;
    });
    var len = clean(sent).length;
    s = s / Math.sqrt(Math.max(6, len) / 24);                 /* 긴 문장이 유리해지지 않게 */
    if (len < 14) s *= 0.45;
    if (len > 240) s *= 0.7;
    if (!hits) s *= 0.35;
    var pos = total > 1 ? idx / (total - 1) : 0;
    if (pos < 0.18) s += 1.1;                                  /* 설교 첫머리의 주제 */
    if (pos > 0.88) s += 0.5;                                  /* 마무리 결단 */
    if (/^(오늘|이 시간|우리|여러분)/.test(clean(sent))) s += 0.4;
    if (/(하나님|예수|성령|복음|십자가|은혜|믿음)/.test(sent)) s += 0.5;
    if (/^(1|2|3|4|5|6|7|8|9)[.)]\s|^·|^[①-⑩]/.test(clean(sent))) s += 0.6;   /* 대지 */
    return s;
  }

  /* 성경 구절 뽑기 */
  var VERSE_RE = /([1-3]?\s*[가-힣]{1,6})\s*(\d{1,3})\s*[:：]\s*(\d{1,3})(?:\s*[-~–]\s*(\d{1,3}))?/g;

  function verses(text) {
    var out = [], seen = {}, s = String(text || '');
    var m;
    VERSE_RE.lastIndex = 0;
    while ((m = VERSE_RE.exec(s))) {
      var bid = U.normBook(m[1]);
      if (!bid) continue;
      var ch = parseInt(m[2], 10), v1 = parseInt(m[3], 10), v2 = m[4] ? parseInt(m[4], 10) : v1;
      if (!ch || !v1) continue;
      var label = U.refText({ book: bid, ch: ch, v1: v1, v2: v2 });
      if (seen[label]) continue;
      seen[label] = 1;
      out.push({ ref: label, book: bid, ch: ch, v1: v1, v2: v2 });
    }
    return out;
  }

  function analyze(text, refText) {
    var raw = String(text || '');
    if (!clean(raw)) return { ok: false, message: '먼저 설교 내용을 적거나 받아쓰기로 옮겨 주세요' };
    var sents = sentences(raw);
    if (sents.length < 2) return { ok: false, message: '문장이 너무 적습니다. 조금 더 적은 뒤 다시 눌러 주세요' };
    var all = [];
    sents.forEach(function (s) { words(s).forEach(function (w) { all.push(stem(w)); }); });
    var kw = countWords(all);
    /* 핵심 낱말 목록 — 두 번 이상 나온 것, 설교 낱말은 한 번이라도 */
    var tags = Object.keys(kw).filter(function (w) {
      return w.length >= 2 && !STOPMAP[w] && (kw[w] >= 2 || KMAP[w]);
    }).map(function (w) { return { w: w, n: kw[w], key: !!KMAP[w] }; })
      .sort(function (a, b) { return (b.n * (b.key ? 1.6 : 1)) - (a.n * (a.key ? 1.6 : 1)) || a.w.localeCompare(b.w); })
      .slice(0, 12);

    var scored = sents.map(function (t, i) { return { t: t, i: i, s: score(t, kw, i, sents.length) }; });
    var top = scored.slice().sort(function (a, b) { return b.s - a.s || a.i - b.i; });
    var picks = [], used = [];
    for (var k = 0; k < top.length && picks.length < 5; k++) {
      var c = clean(top[k].t);
      if (c.length < 10) continue;
      var dup = used.some(function (u) {
        var a = u.replace(/\s/g, ''), b = c.replace(/\s/g, '');
        return a === b || (a.length > 12 && b.indexOf(a.slice(0, 12)) >= 0) || (b.length > 12 && a.indexOf(b.slice(0, 12)) >= 0);
      });
      if (dup) continue;
      used.push(c);
      picks.push({ t: top[k].t, i: top[k].i, s: Math.round(top[k].s * 10) / 10 });
    }
    picks.sort(function (a, b) { return a.i - b.i; });
    if (picks.length < 3) picks = picks.slice(0, 3);

    var vs = verses(raw);
    if (refText) {
      var r = U.parseRef(refText);
      if (r) {
        var lab = U.refText(r);
        var has = vs.some(function (x) { return x.ref === lab; });
        if (!has) vs.unshift({ ref: lab, book: r.book, ch: r.ch, v1: r.v1 || 1, v2: r.v2 || r.v1 || 1, main: true });
      }
    }
    return {
      ok: true, chars: clean(raw).length, sentenceCount: sents.length,
      picks: picks, keywords: tags, verses: vs.slice(0, 6), at: new Date().toISOString()
    };
  }

  function block(sum) {
    var d = new Date();
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    var lines = ['', '【✨ 핵심 정리 · ' + d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + '】'];
    sum.picks.forEach(function (x, i) { lines.push((i + 1) + '. ' + clean(x.t)); });
    if (sum.keywords.length) lines.push('· 핵심 단어: ' + sum.keywords.slice(0, 8).map(function (k) { return k.w; }).join(', '));
    if (sum.verses.length) lines.push('· 본문: ' + sum.verses.map(function (v) { return v.ref; }).join(' / '));
    return lines.join('\n') + '\n';
  }

  function copy(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }).catch(fallback);
    }
    return Promise.resolve(fallback());
    function fallback() {
      try {
        var t = document.createElement('textarea');
        t.value = text; t.style.position = 'fixed'; t.style.opacity = '0';
        document.body.appendChild(t); t.select();
        document.execCommand('copy'); t.remove();
        return true;
      } catch (e) { return false; }
    }
  }

  /* ── AI 정리 모드 (설교 · 회의록 · 강의 · 일반) ─────────────────────── */
  var AIMODE_LS = 'ba.aiMode';
  function aiMode() {
    try { return localStorage.getItem(AIMODE_LS) || 'sermon'; } catch (e) { return 'sermon'; }
  }
  function setAiMode(m) {
    try { localStorage.setItem(AIMODE_LS, m); } catch (e) {}
  }

  /* AI 정리 칸 — Gemini 무료 키가 있으면 앱 안에서, 없으면 1탭 보내기 */
  function aiSectionHtml() {
    var cur = aiMode();
    var has = !!(g.Clova && Clova.hasKey());
    return '<div class="sum-sec ai-sec">' +
      '<div class="row" style="align-items:center;gap:6px"><b>✨ AI 정리</b><span class="grow"></span>' +
      '<span class="tiny ' + (has ? 'ai-key-on' : 'muted') + '">' + (has ? '키 있음 · ' + U.esc(Clova.maskKey()) : '무료 키 없음') + '</span></div>' +
      '<div class="ai-modes" role="radiogroup" aria-label="AI 정리 용도">' +
      Object.keys(Clova.MODES).map(function (k) {
        var m = Clova.MODES[k];
        return '<button class="ai-mode' + (k === cur ? ' on' : '') + '" data-ai="' + k + '" role="radio" aria-checked="' + (k === cur) + '"' +
          ' title="' + U.esc(m.desc) + '">' + m.icon + ' ' + U.esc(m.name) + '</button>';
      }).join('') + '</div>' +
      '<div class="ai-hint tiny muted">' + U.esc(Clova.modeInfo(cur).name) + ' 형식으로 정리합니다. ' +
      (has ? '아래 단추를 누르면 이 기기에서 바로 만듭니다.' : '키를 넣으면 앱 안에서 바로 만들고, 키가 없으면 프롬프트를 복사해 무료 웹에 붙여넣습니다.') + '</div>' +
      '<div class="row" style="gap:6px;margin-top:8px;flex-wrap:wrap">' +
      '<button class="btn sm ai-run" id="aiRun">✨ AI 정리</button>' +
      '<button class="btn sm line" id="aiChat">🌐 ChatGPT로</button>' +
      '<button class="btn sm line" id="aiGem">🌐 Gemini로</button></div>' +
      (has ? '' : '<button class="linkbtn tiny" id="aiKeyGo" style="margin-top:6px">🔑 Gemini 무료 키 넣기 (설정)</button>') +
      '<div class="ai-out" id="aiOut" hidden></div>' +
      '<div class="tiny muted" id="aiHint2" style="margin-top:6px"></div>' +
      '</div>';
  }

  function wireAi(editor, note, box) {
    U.$$('.ai-mode', box).forEach(function (b) {
      b.onclick = function () {
        var m = b.getAttribute('data-ai');
        setAiMode(m);
        U.$$('.ai-mode', box).forEach(function (x) { x.classList.toggle('on', x === b); });
        var hint = U.$('.ai-hint', box);
        if (hint) hint.innerHTML = U.esc(Clova.modeInfo(m).name) + ' 형식으로 정리합니다.';
      };
    });
    var goKey = U.$('#aiKeyGo', box);
    if (goKey) goKey.onclick = function () {
      box.hidden = true;
      App.go('#/set');
      U.toast('설정 화면의 「AI 정리 (Gemini 무료 키)」에서 키를 넣어 주세요');
    };
    U.$('#aiChat', box).onclick = function () { sendOut(editor, note, 'chatgpt'); };
    U.$('#aiGem', box).onclick = function () { sendOut(editor, note, 'gemini'); };
    U.$('#aiRun', box).onclick = function () { runAi(editor, note, box); };
  }

  function sendOut(editor, note, which) {
    var text = (note && note.text) || '';
    if (!String(text).trim()) { U.toast('먼저 받아쓰기나 설교 글을 적어 주세요'); return; }
    Clova.sendTo(which, text, aiMode()).then(function (r) {
      U.toast(r.ok
        ? r.site + ' 창을 열었습니다. 붙여넣기(Ctrl+V)만 누르세요'
        : '프롬프트를 복사하지 못했습니다. 다시 눌러 주세요');
    });
  }

  /* AI 결과를 노트 맨 위에 넣고 이 기기에 저장한다 */
  function insertAi(editor, note, txt, mode, box) {
    var blk = Clova.block(txt, mode);
    note.text = blk + (note.text || '');
    note.aiSummary = { at: new Date().toISOString(), mode: mode, text: txt };
    editor.dirty = true;
    var ta = U.$('#kbText'), m = U.$('#edText');
    if (ta) ta.value = note.text;
    if (m) m.value = note.text;
    Notes.autosave();
    U.toast('AI 정리를 노트 맨 위에 넣었습니다');
  }

  function runAi(editor, note, box) {
    var text = (note && note.text) || '';
    if (!String(text).trim()) { U.toast('먼저 받아쓰기나 설교 글을 적어 주세요'); return; }
    var out = U.$('#aiOut', box), hint = U.$('#aiHint2', box), btn = U.$('#aiRun', box);
    if (!Clova.hasKey()) {
      if (hint) hint.textContent = 'Gemini 무료 키가 없습니다. 「Gemini 무료 키 넣기」로 키를 넣거나, 프롬프트를 복사해 무료 웹(Gemini 창)에 붙여넣어 정리하세요.';
      sendOut(editor, note, 'gemini');
      return;
    }
    var mode = aiMode();
    if (btn) { btn.disabled = true; btn.textContent = '⏳ 정리 중…'; }
    if (out) { out.hidden = false; out.innerHTML = '<div class="ai-wait">AI가 ' + U.esc(Clova.modeInfo(mode).name) + ' 형식으로 정리하고 있습니다…</div>'; }
    if (hint) hint.textContent = '';
    Clova.ai({ text: text, mode: mode, onTry: function (model) {
      if (out) out.innerHTML = '<div class="ai-wait">AI가 ' + U.esc(Clova.modeInfo(mode).name) + ' 형식으로 정리하고 있습니다… <span class="tiny">' + U.esc(model) + '</span></div>';
    } }).then(function (r) {
      if (btn) { btn.disabled = false; btn.textContent = '✨ AI 정리'; }
      if (!r.ok) {
        if (out) out.innerHTML = '<div class="rec-warn">' + U.esc(r.error || 'AI 정리에 실패했습니다') + '</div>' +
          '<button class="btn sm line" id="aiFallback" style="margin-top:6px">그래도 ChatGPT로 보내기</button>';
        var fb = U.$('#aiFallback', box);
        if (fb) fb.onclick = function () { sendOut(editor, note, 'chatgpt'); };
        return;
      }
      note.aiSummary = { at: r.at, mode: mode, text: r.text, model: r.model };
      if (out) {
        out.innerHTML = '<div class="ai-head"><b>✨ AI 정리 결과</b><span class="tiny muted">' +
          U.esc(Clova.modeInfo(mode).name) + (r.model ? ' · ' + U.esc(r.model) : '') + '</span></div>' +
          '<div class="ai-body">' + Clova.renderHtml(r.text) + '</div>' +
          '<div class="row" style="gap:6px;margin-top:8px;flex-wrap:wrap">' +
          '<button class="btn sm" id="aiInsert">노트 맨 위에 넣기</button>' +
          '<button class="btn sm line" id="aiCopy">복사</button></div>';
        U.$('#aiInsert', box).onclick = function () { insertAi(editor, note, r.text, mode, box); };
        U.$('#aiCopy', box).onclick = function () {
          Clova.copy(r.text).then(function (ok) { U.toast(ok ? 'AI 정리를 복사했습니다' : '복사하지 못했습니다'); });
        };
      }
      /* 노트에 바로 채운다(처음 한 번) */
      if (!note.aiInserted) {
        note.aiInserted = true;
        insertAi(editor, note, r.text, mode, box);
      }
    });
  }

  /* ── 패널 ───────────────────────────────────────────────────────────── */
  function open(editor, note) {
    var box = U.$('#sumPanel');
    if (!box) return;
    if (!box.hidden) { box.hidden = true; return; }
    var res = analyze(note.text || '', note.refText || '');
    box.hidden = false;
    var head = '<div class="rec-head"><span class="ttl">✨ 핵심 정리</span><span class="grow"></span>' +
      (res.ok ? '<span class="tiny muted">' + res.chars.toLocaleString('ko-KR') + '자 · 문장 ' + res.sentenceCount + '</span>' : '') +
      '<button class="kb-mini" id="sumClose">닫기</button></div>';
    var local = '';
    if (!res.ok) {
      local = '<div class="rec-warn">' + U.esc(res.message) + '</div>';
    } else {
      note.summary = { at: res.at, picks: res.picks.map(function (x) { return clean(x.t); }),
        keywords: res.keywords.map(function (k) { return k.w; }),
        verses: res.verses.map(function (v) { return v.ref; }) };
      local =
        '<div class="sum-sec"><b>핵심 문장</b><ol class="sum-list">' +
        res.picks.map(function (x) { return '<li>' + U.esc(clean(x.t)) + '</li>'; }).join('') +
        '</ol></div>' +
        (res.keywords.length ? '<div class="sum-sec"><b>핵심 단어</b><div class="sum-tags">' +
          res.keywords.map(function (k) { return '<span class="sum-tag' + (k.key ? ' key' : '') + '">' + U.esc(k.w) +
            '<i>' + k.n + '</i></span>'; }).join('') + '</div></div>' : '') +
        (res.verses.length ? '<div class="sum-sec"><b>본문 구절</b><div class="sum-tags">' +
          res.verses.map(function (v) { return '<button class="sum-tag vs" data-b="' + v.book + '" data-c="' + v.ch + '">' +
            U.esc(v.ref) + '</button>'; }).join('') + '</div></div>' : '') +
        '<div class="row" style="gap:6px;margin-top:10px;flex-wrap:wrap">' +
        '<button class="btn sm" id="sumInsert">노트 맨 위에 넣기</button>' +
        '<button class="btn sm line" id="sumCopy">복사</button></div>' +
        '<div class="tiny muted" style="margin-top:6px">이 기기에서 계산했습니다 — 돈이 드는 AI 서비스는 쓰지 않습니다.</div>';
    }
    box.innerHTML = head + local + aiSectionHtml();
    U.$('#sumClose').onclick = function () { box.hidden = true; };

    if (res.ok) {
      U.$('#sumInsert').onclick = function () {
        note.text = block(res) + (note.text || '');
        editor.dirty = true;
        var ta = U.$('#kbText'), m = U.$('#edText');
        if (ta) ta.value = note.text;
        if (m) m.value = note.text;
        Notes.autosave();
        U.toast('핵심 정리를 노트 맨 위에 넣었습니다');
      };
      U.$('#sumCopy').onclick = function () {
        copy(block(res).trim()).then(function (ok) {
          U.toast(ok ? '핵심 정리를 복사했습니다' : '복사하지 못했습니다');
        });
      };
      U.$$('.sum-tag.vs', box).forEach(function (b) {
        b.onclick = function () {
          App.go('#/read/' + b.getAttribute('data-b') + '/' + b.getAttribute('data-c'));
        };
      });
    }
    wireAi(editor, note, box);
  }

  g.Sum = { analyze: analyze, open: open, block: block, copy: copy, sentences: sentences };
})(window);
