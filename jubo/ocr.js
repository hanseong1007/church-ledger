/* ══════════════════════════════════════════════════════════════════════
   덕신교회 주보 · 말씀 — 주보 사진(OCR) 읽기 도우미
   · 브라우저 무료 OCR(Tesseract.js)로 읽은 글을 주보 칸에 맞게 나눕니다.
   · 헌금자 명단(성도 이름)은 어떤 칸에도 넣지 않고 걸러냅니다.
   · 화면과 상관없는 순수 함수만 모아 두어 따로 시험할 수 있습니다.
   ══════════════════════════════════════════════════════════════════════ */
(function (root) {
  'use strict';

  /* 성경 책 이름 줄임말 → 정식 이름 */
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
    '유': '유다서', '계': '요한계시록',
    /* OCR이 자주 틀리는 것 */
    '엠': '에베소서', '앱': '에베소서', '벱': '베드로전서'
  };
  var BOOK_RE = /(창세기|출애굽기|레위기|민수기|신명기|여호수아|사사기|룻기|사무엘상|사무엘하|열왕기상|열왕기하|역대상|역대하|에스라|느헤미야|에스더|욥기|시편|잠언|전도서|아가|이사야|예레미야애가|예레미야|에스겔|다니엘|호세아|요엘|아모스|오바댜|요나|미가|나훔|하박국|스바냐|학개|스가랴|말라기|마태복음|마가복음|누가복음|요한복음|사도행전|로마서|고린도전서|고린도후서|갈라디아서|에베소서|빌립보서|골로새서|데살로니가전서|데살로니가후서|디모데전서|디모데후서|디도서|빌레몬서|히브리서|야고보서|베드로전서|베드로후서|요한일서|요한이서|요한삼서|유다서|요한계시록|삼상|삼하|왕상|왕하|대상|대하|고전|고후|살전|살후|딤전|딤후|벧전|벧후|요일|요이|요삼|창|출|레|민|신|수|삿|룻|스|느|에|욥|시|잠|전|아|사|렘|애|겔|단|호|욜|암|옵|욘|미|나|합|습|학|슥|말|마|막|눅|요|행|롬|갈|엡|빌|골|딛|몬|히|약|유|계|엠|앱|벱)(?=\s*\d)/g;

  function expandBooks(s) {
    return String(s || '').replace(BOOK_RE, function (m) { return BOOKS[m] || m; });
  }

  function sq(s) { return String(s == null ? '' : s).replace(/\s+/g, ''); }
  function one(s) { return String(s == null ? '' : s).replace(/[\u3000\u00a0\t]/g, ' ').replace(/ {2,}/g, ' ').trim(); }
  function escRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function loose(label) { return label.split('').map(escRe).join('[\\s_.,~`\'"·ㆍ:;|｜ㅣ-]*'); }

  /* OCR이 한 글자씩 띄워 놓은 줄을 다시 붙입니다.
     '박 상 식 목사' → '박상식 목사', '12 월 12 일 ( 토 )' → '12월 12일 (토)' */
  function normRaw(line) {
    var toks = one(line).split(' ').filter(Boolean);
    if (toks.length < 3) return one(line);
    var single = toks.filter(function (t) { return /^[가-힣]$/.test(t); }).length;
    var hangul = toks.filter(function (t) { return /^[가-힣]+$/.test(t); }).length;
    if (hangul / toks.length < 0.6 || single / toks.length < 0.3) return one(line);
    var out = '';
    toks.forEach(function (t, i) {
      if (!i) { out = t; return; }
      var prev = out.slice(-1);
      var attach = (/^[가-힣]$|^[가-힣]{2,}$/.test(prev) || /[0-9]/.test(prev) || /[)）\]]$/.test(prev) === false && /^[가-힣]/.test(t)) &&
        (/^[가-힣]/.test(t) || /^\d+$/.test(t));
      if (/^[(（]/.test(t) || /^[)）\]]$/.test(t)) attach = false;
      out += (attach ? '' : ' ') + t;
    });
    out = out.replace(/(\d)\s*월\s*(\d{1,2})\s*일/g, '$1월 $2일')
      .replace(/(\d)\s*일\s*\(/g, '$1일 (')
      .replace(/\(\s*([월화수목금토일])\s*\)/g, '($1)')
      .replace(/(\d)(장|절|부|층|년|시|분|명|개|주)(?=[가-힣])/g, '$1$2 ');
    return out.replace(/ {2,}/g, ' ').trim();
  }

  /* 이름·직책 칸 다듬기 */
  var ROLES = '(목사|강도사|전도사|장로|권사|집사|목녀|찬양대|중창단|전도회|특송)';
  function tidy(s) {
    var t = one(s);
    if (!t) return '';
    t = t.replace(/^[\s|｜ㅣ_.,·ㆍ~`'"<>\[\]{}()「」『』*※#@-]+/, '')
      .replace(/[\s|｜ㅣ_.,·ㆍ~`'"<>\[\]{}「」『』*]+$/, '');
    if (t.length <= 26 && new RegExp(ROLES).test(t)) {
      t = t.replace(/([가-힣])\s+(?=[가-힣])/g, '$1');
      t = t.replace(new RegExp('\\s*' + ROLES), ' $1');
    }
    t = t.replace(/(\d)\s+(장|절|부|층|일|월|년|시|분|명|개)(?![가-힣])/g, '$1$2');
    return t.replace(/\s{2,}/g, ' ').trim();
  }

  var FIX = [
    ['에배', '예배'], ['봄헌', '봉헌'], ['봉 현', '봉헌'], ['총영기도', '송영기도'],
    ['숭영기도', '송영기도'], ['청경봉독', '성경봉독'], ['성경봉록', '성경봉독'],
    ['철교', '설교'], ['한송', '찬송'], ['할렐루아', '할렐루야']
  ];
  function fixTypos(s) {
    var t = String(s || '');
    FIX.forEach(function (p) { t = t.split(p[0]).join(p[1]); });
    return t;
  }

  /* ─────────── 헌금자 명단 걸러 내기 ─────────── */
  var OFFER_RE = /(향기로운\s*예물|십일조|감사\s*헌금|건축\s*헌금|선교\s*헌금|구제\s*헌금|헌금자\s*명단|헌금\s*명단|봉헌\s*명단|헌금\s*내역|예물\s*명단)/;
  var SECTION_RE = /^(예배|알림|모임|교우소식|교회청소|말씀묵상|주일예배|수요기도회|새벽기도회|교회소식|일정|광고|봉사|안내|성도의교제)/;
  function isNameRun(line) {
    var t = one(line);
    if (!t || t.length > 90 || /[0-9|｜ㅣ]/.test(t)) return false;
    var toks = t.split(' ').filter(Boolean);
    if (toks.length < 6) return false;
    var names = toks.filter(function (x) { return /^[가-힣]{2,4}$/.test(x); });
    return names.length === toks.length;
  }
  function stripOffering(lines) {
    var out = [], removed = 0, skipping = false;
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i];
      if (!skipping && (OFFER_RE.test(ln) || isNameRun(ln))) { skipping = true; removed++; continue; }
      if (skipping) {
        var c = sq(ln).replace(/^[^가-힣]+/, '');
        if (!one(ln) || SECTION_RE.test(c) || /^\d{1,2}\s*[.)]/.test(one(ln)) || /(감사|주일|수요|새벽|교회|예배)\s*(소식|일정|안내)/.test(ln)) { skipping = false; }
        else { removed++; continue; }
      }
      out.push(ln);
    }
    return { lines: out, removed: removed };
  }

  /* ─────────── 날짜·절기 ─────────── */
  function readDate(text) {
    var m = String(text).match(/(20\d{2})\s*[.\-년\/]\s*(\d{1,2})\s*[.\-월\/]\s*(\d{1,2})/);
    if (!m) return null;
    var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    var days = ['주일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];
    var dt = new Date(y + '-' + ('0' + mo).slice(-2) + '-' + ('0' + d).slice(-2) + 'T09:00:00');
    return {
      date: y + '-' + ('0' + mo).slice(-2) + '-' + ('0' + d).slice(-2),
      dateLabel: y + '. ' + mo + '. ' + d + '.',
      dateLong: y + '년 ' + mo + '월 ' + d + '일 ' + days[dt.getDay()]
    };
  }
  function readSeason(text) {
    var m = String(text).match(/<\s*([^<>\n]{2,24}?(?:절|주일|감사절|주))\s*>/);
    if (m) {
      var s = one(m[1]).replace(/\s+/g, '');
      s = s.replace(/(.+?(?:절|절기|주일|감사절))(?=제?\d)/, '$1 ');
      return s.trim();
    }
    m = String(text).match(/(대림절|성탄절|부활절|맥추감사절|추수감사절|송구영신|신년|종려주일|부활주일|어린이주일|성령강림절|개교회창립)\s*(제?\s*\d+\s*주)?/);
    return m ? one(m[0]).replace(/\s{2,}/g, ' ') : '';
  }

  /* ─────────── 예배 순서표 ─────────── */
  var WROWS = [
    { label: '인도', alts: ['인도'] },
    { label: '송영기도', alts: ['송영기도', '총영기도', '숭영기도'] },
    { label: '찬송', alts: ['찬송'] },
    { label: '신앙고백', alts: ['신앙고백'] },
    { label: '예배기도', alts: ['예배기도'] },
    { label: '봉헌', alts: ['봉헌'] },
    { label: '찬양', alts: ['찬양'] },
    { label: '교회소식', alts: ['교회소식'] },
    { label: '성경봉독', alts: ['성경봉독', '성경봉록'] },
    { label: '설교', alts: ['설교'] },
    { label: '환영과파송', alts: ['환영과파송', '환영과 파송'] },
    { label: '축도', alts: ['축도'] }
  ];

  function cells(rest) {
    var t = String(rest || '').replace(/^[\s|｜ㅣ_.,·ㆍ~`'"<>\[\]{}()「」*※#-]+/, '')
      .replace(/[\s|｜ㅣ_`<>\[\]{}「」*]+$/, '');
    var parts = t.split(/\s*[|｜ㅣ]\s*/).map(one).filter(Boolean);
    if (parts.length > 1) return parts;
    var wide = t.split(/\s{2,}/).map(one).filter(Boolean);
    if (wide.length > 1) return wide;
    return parts;
  }

  function readWorship(lines, out) {
    var lastIdx = -1;
    lines.forEach(function (line) {
      var s = normRaw(line);
      if (!s) return;
      for (var i = lastIdx + 1; i < WROWS.length; i++) {
        var w = WROWS[i], tail = null;
        for (var a = 0; a < w.alts.length; a++) {
          var m = s.match(new RegExp('^[^\\uac00-\\ud7a3]{0,8}' + loose(w.alts[a]) + '[\\s:：]*'));
          if (m) { tail = s.slice(m[0].length); break; }
        }
        if (tail == null) continue;
        lastIdx = i;
        var vals = cells(tail).map(function (v) { return tidy(fixTypos(v)); }).filter(Boolean);
        if (!vals.length) return;
        var row = { label: w.label };
        if (vals.length === 1) row.common = vals[0];
        else { row.v1 = vals[0]; row.v2 = vals.slice(1).join(' '); }
        var prev = out.worship.rows.filter(function (r) { return r.label === w.label; })[0];
        if (prev) {
          if (row.v1 != null) { prev.v1 = row.v1; prev.v2 = row.v2; delete prev.common; }
          else { prev.common = row.common; delete prev.v1; delete prev.v2; }
        } else out.worship.rows.push(row);
        return;
      }
    });
  }

  /* ─────────── 수요·새벽 기도회 ─────────── */
  var MID_LAB = ['찬송', '기도', '찬양', '성경', '설교'];
  function readMidweek(lines, out) {
    var start = -1;
    for (var i = 0; i < lines.length; i++) {
      if (/수\s*요\s*기\s*도\s*회/.test(lines[i]) && /오[전후]\s*\d{1,2}\s*[:：]\s*\d{2}/.test(lines[i])) { start = i; break; }
    }
    if (start < 0) return;
    var sec = lines.slice(start, start + 22);
    var mm = normRaw(sec[0]).match(/수\s*요\s*기\s*도\s*회?\s*[（(]?\s*(오[전후]\s*\d{1,2}\s*:\s*\d{2})\s*[)）]?/);
    if (mm) out.midweekService = '수요기도회 ' + one(mm[1]).replace(/\s*:\s*/, ':');
    var md = normRaw(sec[0]).match(/새\s*벽\s*기\s*도\s*회?\s*[（(]?\s*(오[전후]\s*\d{1,2}\s*:\s*\d{2})\s*[)）]?/);
    if (md) out.dawnService = '새벽기도회 ' + one(md[1]).replace(/\s*:\s*/, ':');

    var lastIdx = -1, dawn = [];
    sec.forEach(function (line, li) {
      if (!li) return;
      var s = normRaw(line);
      if (!s) return;
      for (var i2 = Math.max(0, lastIdx); i2 < MID_LAB.length; i2++) {
        var m2 = s.match(new RegExp('^[^\\uac00-\\ud7a3]{0,8}' + loose(MID_LAB[i2]) + '[\\s:：]*'));
        if (!m2) continue;
        if (lastIdx >= 0 && i2 < lastIdx) return;
        lastIdx = i2;
        var vals = cells(s.slice(m2[0].length)).map(one).filter(Boolean);
        if (!vals.length) return;
        var wed = tidy(fixTypos(vals[0]));
        for (var v = 1; v < vals.length; v++) {
          var dm = vals[v].match(/^(\d{1,2}\s*[.:]\s*\d{1,2}\s*\(?\s*[월화수목금토일]?\s*\)?)\s*(.+)$/);
          if (dm) {
            var dl = one(dm[1]).replace(/\s+/g, '');
            if (!dawn.some(function (x) { return x.label === dl; })) dawn.push({ label: dl, text: tidy(dm[2]) });
            break;
          }
        }
        if (wed && !out.midweek.rows.some(function (r) { return r.label === MID_LAB[i2]; })) {
          out.midweek.rows.push({ label: MID_LAB[i2], wed: wed, dawn: '' });
        }
        return;
      }
    });
    if (dawn.length) out.midweek.dawnRows = dawn;
  }

  /* ─────────── 교회 중요 일정 ─────────── */
  function readSchedule(lines, out) {
    var rows = [];
    lines.forEach(function (line) {
      var s = normRaw(line);
      var m = s.match(/^[\s|｜ㅣ]*(\d{1,2}월\s*\d{1,2}일[^|｜ㅣ(]{0,14}(?:\([^)]{1,4}\))?)\s*(?:[-~〜]\s*(\d{1,2}일\s*(?:\([^)]{1,4}\))?))?\s*[|｜ㅣ]?\s*(.*)$/);
      if (!m) return;
      var dpart = one(m[1]).replace(/\s*\(\s*/g, ' (').replace(/\s*\)/g, ')').replace(/(\d)\s*월\s*/, '$1월 ').replace(/(\d)\s*일/, '$1일');
      if (m[2]) dpart += ' - ' + one(m[2]).replace(/(\d)\s*일/, '$1일').replace(/\s*\(\s*/g, ' (').replace(/\s*\)/g, ')');
      var what = tidy(fixTypos(String(m[3] || '').replace(/^[\s|｜ㅣ]+/, '')));
      if (!what || what.length < 2) return;
      rows.push({ date: dpart, what: what });
    });
    if (rows.length >= 3) out.schedule.rows = rows;
  }

  /* ─────────── 교회소식 ─────────── */
  var NEWS_GROUPS = ['예배', '알림', '모임', '교우소식', '교회청소', '말씀묵상'];
  var NO_MARK = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧'];
  function newsHead(t) {
    for (var i = 0; i < NEWS_GROUPS.length; i++) {
      var g = NEWS_GROUPS[i];
      var at = t.indexOf(g);
      if (at < 0 || at > 6) continue;
      if ((t.slice(0, at).match(/[가-힣]/g) || []).length > 1) continue;
      var after = t.slice(at + g.length);
      if (!after.replace(/[\s|｜ㅣ_.,·ㆍ~`'"<>\[\]{}「」*※#@-]/g, '')) return g;
      if (/^[\s|｜ㅣ_.,·ㆍ]*[:：]/.test(after)) return g;
    }
    return null;
  }
  function newsNorm(line) {
    var toks = one(line).split(' ').filter(Boolean);
    var out = '';
    for (var i = 0; i < toks.length; i++) {
      var t = toks[i], prevTok = toks[i - 1] || '';
      var bothSingle = /^[가-힣]$/.test(t) && /^[가-힣]$/.test(prevTok);
      var unit = /^(장|절|부|층|일|월|년|시|분|명|개|주|회)$/.test(t) && /[0-9]$/.test(out);
      if (!out) { out = t; continue; }
      out += (bothSingle || unit ? '' : ' ') + t;
    }
    return out.replace(/(\d)\s*일\s*\(/g, '$1일 (').replace(/\(\s*([월화수목금토일])\s*\)/g, '($1)').trim();
  }

  function readNews(lines, out) {
    var groups = [], cur = null, no = 0;
    lines.forEach(function (line) {
      var t = newsNorm(line);
      if (!t) return;
      var head = newsHead(t);
      if (head) {
        var inline = one(t).split(/[:：]/);
        var firstItem = inline.length > 1 ? one(inline.slice(1).join(':')).replace(/^[0-9.\s]+/, '') : '';
        cur = { no: NO_MARK[no] || String(no + 1), title: head, items: firstItem.length >= 6 ? [firstItem] : [] };
        groups.push(cur); no++;
        return;
      }
      if (!cur) return;
      var m = t.match(/^[\-–·⇒\s]*(\d{1,2})\s*[.)]\s*(.+)$/);
      if (m) { cur.items.push(one(m[2])); return; }
      if (cur.items.length) {
        cur.items[cur.items.length - 1] = (cur.items[cur.items.length - 1] + ' ' + one(t.replace(/^[\s\-–·ㆍ|｜ㅣ]+/, ''))).trim();
      } else {
        cur.items.push(one(t));
      }
    });
    var clean = groups.filter(function (g) { return g.items.length; });
    if (clean.length) out.news = clean;
  }

  /* ─────────── 다음 주 말씀 ─────────── */
  function readNextSermon(text, out) {
    var m = String(text).match(/다음\s*주[^\n]{0,14}?(?:설교|말씀)?\s*[（(]?\s*(\d{1,2}\s*\/\s*\d{1,2})\s*[)）]?\s*[|｜ㅣ]?\s*([^\n|｜ㅣ]{2,40}?)\s*["“”'‘’]([^"“”\n]{2,60})["“”'‘’]/);
    if (!m) return;
    out.nextSermon = {
      date: one(m[1]).replace(/\s+/g, ''),
      passage: expandBooks(one(m[2]).replace(/^[^\uac00-\ud7a3]+/, '')),
      title: one(m[3])
    };
  }

  /* ─────────── 설교 제목·본문 ─────────── */
  function readSermonLine(text, out) {
    var lines = String(text).split(/\n/);
    for (var i = 0; i < lines.length; i++) {
      var s = normRaw(lines[i]);
      var m = s.match(/^[^\uac00-\ud7a3]{0,8}설\s*교\s*[|｜ㅣ\s]*(.+)$/);
      if (!m) continue;
      var v = tidy(fixTypos(m[1]));
      var pm = v.match(/^(.*?)\s*[（(]\s*([^\s)）][^)）]*?)\s*[)）]/);
      if (pm && /\d+\s*:\s*\d+/.test(pm[2])) { out.sermon.title = pm[1].trim(); out.sermon.passage = expandBooks(pm[2]).replace(/\s*,\s*/g, ', '); }
      else if (!out.sermon.title) out.sermon.title = v;
      if (out.sermon.title || out.sermon.passage) return;
    }
  }

  /* ─────────── 묵상 인용 ─────────── */
  function readQuote(lines, out) {
    var anchor = -1;
    for (var i = 0; i < lines.length; i++) {
      if (/\([^)]*(중에서|지음|옮긴|출판|나우웬|나우엔)/.test(lines[i]) || /』|『/.test(lines[i])) { anchor = i; break; }
    }
    if (anchor < 0) return;
    var startQ = anchor;
    for (var j = anchor; j >= Math.max(0, anchor - 3); j--) {
      if (/["“]/.test(one(lines[j]))) startQ = j;
    }
    var buf = [];
    for (var j2 = startQ; j2 <= anchor; j2++) {
      var t = one(lines[j2]).replace(/^[|｜ㅣ。\s]+/, '');
      if (t) buf.push(t);
    }
    var q = buf.join(' ').replace(/\s{2,}/g, ' ').trim();
    if (!/["“]/.test(q)) return;
    q = q.replace(/^[^\uac00-\ud7a3]*["“]?/, function (m) { return m; });
    out.schedule.quote = q;
    /* 인용 다음 두 줄은 덧붙임 글 */
    var note = [];
    for (var k = anchor + 1; k < Math.min(lines.length, anchor + 4); k++) {
      var n = one(lines[k]).replace(/^[|｜ㅣ\s]+/, '');
      if (!n || /^[.·ㅣ|\s]+$/.test(n)) continue;
      if (/%|월|일정|기도|예배/.test(n) && note.length === 0) continue;
      note.push(n);
    }
    if (note.length) out.schedule.quoteNote = note.join(' ').replace(/\s{2,}/g, ' ').trim();
  }

  /* ─────────── 봉사위원 표 ─────────── */
  function readMembers(lines, out) {
    var rows = [];
    lines.forEach(function (line) {
      var s = one(line);
      if (!/[|｜ㅣ]/.test(s)) return;
      var c = s.split(/\s*[|｜ㅣ]\s*/).map(one).filter(Boolean);
      if (c.length < 3) return;
      var lab = sq(c[0]).replace(/[^가-힣]/g, '');
      var key = ['봉헌위원', '성경봉독', '기도'].filter(function (k) { return lab.indexOf(k) >= 0; })[0];
      if (!key) return;
      var vals = c.slice(1).map(function (v) { return tidy(fixTypos(v)); });
      while (vals.length < 3) vals.push('');
      rows.push({ label: key, v: vals.slice(0, 3) });
    });
    if (rows.length >= 2) out.members.rows = rows;
  }

  /* ─────────── 전체 ─────────── */
  function parse(pages) {
    var texts = (Array.isArray(pages) ? pages : [pages]).map(function (p) {
      return typeof p === 'string' ? p : (p && p.text) || '';
    });
    var all = texts.join('\n');
    var stripped = stripOffering(all.split(/\n/));
    var lines = stripped.lines;
    var clean = lines.join('\n');

    var out = {
      date: '', dateLabel: '', dateLong: '', season: '',
      sermon: { title: '', passage: '', preacher: '' },
      worship: { rows: [] },
      midweek: { rows: [], dawnRows: [] },
      schedule: { rows: [], quote: '', quoteNote: '', note: '' },
      news: [],
      members: { rows: [] },
      nextSermon: null,
      offeringLinesRemoved: stripped.removed,
      raw: clean,
      chars: clean.length
    };

    var d = readDate(clean);
    if (d) { out.date = d.date; out.dateLabel = d.dateLabel; out.dateLong = d.dateLong; }
    out.season = readSeason(clean);

    readWorship(lines, out);
    readMidweek(lines, out);
    readSchedule(lines, out);
    readNews(lines, out);
    readNextSermon(clean, out);
    readSermonLine(clean, out);
    readQuote(lines, out);
    readMembers(lines, out);

    lines.forEach(function (ln) {
      var m = one(ln).match(/<\s*([^<>]{2,80}(?:기도|참여|부탁)[^<>]{0,20})\s*>/);
      if (m && !out.schedule.note) out.schedule.note = '〈' + one(m[1]) + '〉';
    });

    out.counts = {
      worship: out.worship.rows.length,
      midweek: out.midweek.rows.length + out.midweek.dawnRows.length,
      schedule: out.schedule.rows.length,
      news: out.news.reduce(function (n, g) { return n + g.items.length; }, 0),
      members: out.members.rows.length
    };
    return out;
  }

  var api = {
    parse: parse, expandBooks: expandBooks, tidy: tidy, normRaw: normRaw,
    stripOffering: stripOffering, BOOKS: BOOKS
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.JUBO_OCR = api;
})(typeof window !== 'undefined' ? window : global);
