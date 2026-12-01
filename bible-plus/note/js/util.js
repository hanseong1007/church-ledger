/* ============================================================================
   util.js — 공통 도우미 (화면 그리기·시트·토스트·한글 약어·초성·날짜)
   ========================================================================== */
(function (g) {
  'use strict';
  var U = {};

  U.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  U.$ = function (sel, root) { return (root || document).querySelector(sel); };
  U.$$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  U.el = function (tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  };
  U.on = function (target, ev, sel, fn) {
    target.addEventListener(ev, function (e) {
      var t = e.target;
      while (t && t !== target) {
        if (t.matches && t.matches(sel)) { fn.call(t, e, t); return; }
        t = t.parentNode;
      }
    }, false);
  };
  U.debounce = function (fn, ms) {
    var t; return function () { var a = arguments, c = this; clearTimeout(t); t = setTimeout(function () { fn.apply(c, a); }, ms); };
  };
  U.uid = function (pre) {
    return (pre || '') + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  };

  /* ── 토스트 ─────────────────────────────────────────────────────────── */
  var toastT;
  U.toast = function (msg, ms) {
    var t = U.$('#toast');
    if (!t) return;
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastT);
    toastT = setTimeout(function () { t.hidden = true; }, ms || 1900);
  };

  /* ── 바텀시트 ───────────────────────────────────────────────────────── */
  U.sheet = function (html, opts) {
    opts = opts || {};
    var w = U.$('#sheet'), b = U.$('#sheetBody');
    b.innerHTML = html;
    w.hidden = false;
    if (opts.onOpen) opts.onOpen(b);
    return b;
  };
  U.closeSheet = function () {
    var w = U.$('#sheet');
    if (w) w.hidden = true;
  };
  U.sheetOpen = function () { var w = U.$('#sheet'); return !!(w && !w.hidden); };

  /* ── 날짜 ───────────────────────────────────────────────────────────── */
  U.today = function () {
    var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  };
  U.fmtDate = function (iso) {
    if (!iso) return '';
    var d = new Date(iso.length <= 10 ? iso + 'T00:00:00' : iso);
    if (isNaN(d)) return iso;
    var w = ['일', '월', '화', '수', '목', '금', '토'][d.getDay()];
    return d.getFullYear() + '.' + (d.getMonth() + 1) + '.' + d.getDate() + ' (' + w + ')';
  };
  U.fmtTime = function (iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d)) return '';
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return p(d.getMonth() + 1) + '/' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  };

  /* ── 한글 초성 ──────────────────────────────────────────────────────── */
  var CHO = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
  U.chosung = function (s) {
    var out = '';
    s = String(s || '');
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c >= 0xAC00 && c <= 0xD7A3) out += CHO[Math.floor((c - 0xAC00) / 588)];
      else if (/[0-9a-zA-Z]/.test(s[i])) out += s[i].toUpperCase();
    }
    return out;
  };
  U.isChosung = function (q) {
    return /^[ㄱ-ㅎ0-9]+$/.test(String(q || ''));
  };

  /* ── 성경 약어 → 책 ─────────────────────────────────────────────────── */
  /* "요 3:16" · "창1:1-5" · "시23" · "롬8" 처럼 사람이 치는 모양을 읽는다. */
  var ALIASES = {
    '창': 'GEN', '창세': 'GEN', '창세기': 'GEN', 'gen': 'GEN', 'ge': 'GEN', 'gn': 'GEN',
    '출': 'EXO', '출애': 'EXO', '출애굽기': 'EXO', 'ex': 'EXO', 'exo': 'EXO',
    '레': 'LEV', '레위': 'LEV', '레위기': 'LEV', 'lev': 'LEV', 'lv': 'LEV',
    '민': 'NUM', '민수': 'NUM', '민수기': 'NUM', 'num': 'NUM', 'nm': 'NUM',
    '신': 'DEU', '신명': 'DEU', '신명기': 'DEU', 'deu': 'DEU', 'dt': 'DEU',
    '수': 'JOS', '여호수아': 'JOS', 'jos': 'JOS', 'josh': 'JOS',
    '삿': 'JDG', '사사': 'JDG', '사사기': 'JDG', 'jdg': 'JDG', 'judg': 'JDG',
    '룻': 'RUT', '룻기': 'RUT', 'rut': 'RUT', 'ruth': 'RUT',
    '삼상': '1SA', '사무엘상': '1SA', '1sa': '1SA', '1sam': '1SA',
    '삼하': '2SA', '사무엘하': '2SA', '2sa': '2SA', '2sam': '2SA',
    '왕상': '1KI', '열왕기상': '1KI', '1ki': '1KI', '1kgs': '1KI',
    '왕하': '2KI', '열왕기하': '2KI', '2ki': '2KI', '2kgs': '2KI',
    '대상': '1CH', '역대상': '1CH', '1ch': '1CH', '1chr': '1CH',
    '대하': '2CH', '역대하': '2CH', '2ch': '2CH', '2chr': '2CH',
    '스': 'EZR', '에스라': 'EZR', 'ezr': 'EZR',
    '느': 'NEH', '느헤미야': 'NEH', 'neh': 'NEH',
    '에': 'EST', '에스더': 'EST', 'est': 'EST',
    '욥': 'JOB', '욥기': 'JOB', 'job': 'JOB',
    '시': 'PSA', '시편': 'PSA', 'psa': 'PSA', 'ps': 'PSA', 'psalm': 'PSA', '시편': 'PSA',
    '잠': 'PRO', '잠언': 'PRO', 'pro': 'PRO', 'prov': 'PRO',
    '전': 'ECC', '전도': 'ECC', '전도서': 'ECC', 'ecc': 'ECC', 'eccl': 'ECC',
    '아': 'SNG', '아가': 'SNG', 'sng': 'SNG', 'song': 'SNG',
    '사': 'ISA', '이사야': 'ISA', 'isa': 'ISA',
    '렘': 'JER', '예레미야': 'JER', 'jer': 'JER',
    '애': 'LAM', '예레미야애가': 'LAM', 'lam': 'LAM',
    '겔': 'EZK', '에스겔': 'EZK', 'ezk': 'EZK', 'ezek': 'EZK',
    '단': 'DAN', '다니엘': 'DAN', 'dan': 'DAN',
    '호': 'HOS', '호세아': 'HOS', 'hos': 'HOS',
    '욜': 'JOL', '요엘': 'JOL', 'jol': 'JOL', 'joel': 'JOL',
    '암': 'AMO', '아모스': 'AMO', 'amo': 'AMO', 'amos': 'AMO',
    '옵': 'OBA', '오바댜': 'OBA', 'oba': 'OBA', 'obad': 'OBA',
    '욘': 'JON', '요나': 'JON', 'jon': 'JON', 'jonah': 'JON',
    '미': 'MIC', '미가': 'MIC', 'mic': 'MIC', 'micah': 'MIC',
    '나': 'NAM', '나훔': 'NAM', 'nam': 'NAM', 'nah': 'NAM',
    '합': 'HAB', '하박국': 'HAB', 'hab': 'HAB',
    '습': 'ZEP', '스바냐': 'ZEP', 'zep': 'ZEP', 'zeph': 'ZEP',
    '학': 'HAG', '학개': 'HAG', 'hag': 'HAG',
    '슥': 'ZEC', '스가랴': 'ZEC', 'zec': 'ZEC', 'zech': 'ZEC',
    '말': 'MAL', '말라기': 'MAL', 'mal': 'MAL',
    '마': 'MAT', '마태': 'MAT', '마태복음': 'MAT', 'mat': 'MAT', 'matt': 'MAT', 'mt': 'MAT',
    '막': 'MRK', '마가': 'MRK', '마가복음': 'MRK', 'mrk': 'MRK', 'mark': 'MRK', 'mk': 'MRK',
    '눅': 'LUK', '누가': 'LUK', '누가복음': 'LUK', 'luk': 'LUK', 'luke': 'LUK', 'lk': 'LUK',
    '요': 'JHN', '요한': 'JHN', '요한복음': 'JHN', 'jhn': 'JHN', 'john': 'JHN', 'jn': 'JHN',
    '행': 'ACT', '사도행전': 'ACT', 'act': 'ACT', 'acts': 'ACT',
    '롬': 'ROM', '로마': 'ROM', '로마서': 'ROM', 'rom': 'ROM', 'ro': 'ROM',
    '고전': '1CO', '고린도전서': '1CO', '1co': '1CO', '1cor': '1CO',
    '고후': '2CO', '고린도후서': '2CO', '2co': '2CO', '2cor': '2CO',
    '갈': 'GAL', '갈라디아': 'GAL', '갈라디아서': 'GAL', 'gal': 'GAL',
    '엡': 'EPH', '에베소': 'EPH', '에베소서': 'EPH', 'eph': 'EPH',
    '빌': 'PHP', '빌립보': 'PHP', '빌립보서': 'PHP', 'php': 'PHP', 'phil': 'PHP',
    '골': 'COL', '골로새': 'COL', '골로새서': 'COL', 'col': 'COL',
    '살전': '1TH', '데살로니가전서': '1TH', '1th': '1TH', '1thess': '1TH', '1ts': '1TH',
    '살후': '2TH', '데살로니가후서': '2TH', '2th': '2TH', '2thess': '2TH', '2ts': '2TH',
    '딤전': '1TI', '디모데전서': '1TI', '1ti': '1TI', '1tim': '1TI',
    '딤후': '2TI', '디모데후서': '2TI', '2ti': '2TI', '2tim': '2TI',
    '딛': 'TIT', '디도': 'TIT', '디도서': 'TIT', 'tit': 'TIT', 'titus': 'TIT',
    '몬': 'PHM', '빌레몬': 'PHM', '빌레몬서': 'PHM', 'phm': 'PHM', 'phlm': 'PHM',
    '히': 'HEB', '히브리': 'HEB', '히브리서': 'HEB', 'heb': 'HEB',
    '약': 'JAS', '야고보': 'JAS', '야고보서': 'JAS', 'jas': 'JAS', 'james': 'JAS',
    '벧전': '1PE', '베드로전서': '1PE', '1pe': '1PE', '1pet': '1PE',
    '벧후': '2PE', '베드로후서': '2PE', '2pe': '2PE', '2pet': '2PE',
    '요일': '1JN', '요한1서': '1JN', '요한일서': '1JN', '1jn': '1JN', '1john': '1JN',
    '요이': '2JN', '요한2서': '2JN', '요한이서': '2JN', '2jn': '2JN', '2john': '2JN',
    '요삼': '3JN', '요한3서': '3JN', '요한삼서': '3JN', '3jn': '3JN', '3john': '3JN',
    '유': 'JUD', '유다서': 'JUD', 'jud': 'JUD', 'jude': 'JUD',
    '계': 'REV', '요한계시록': 'REV', '계시록': 'REV', 'rev': 'REV', 'revelation': 'REV'
  };

  function normBook(s) {
    var k = String(s || '').toLowerCase().replace(/\s+/g, '').replace(/\./g, '');
    if (ALIASES[k]) return ALIASES[k];
    for (var i = 0; i < BIBLE_BOOKS.length; i++) {
      var b = BIBLE_BOOKS[i];
      if (b.kr.replace(/\s+/g, '') === k || b.en.toLowerCase().replace(/\s+/g, '') === k || b.id.toLowerCase() === k) return b.id;
    }
    return null;
  }
  U.normBook = normBook;
  U.bookById = function (id) {
    for (var i = 0; i < BIBLE_BOOKS.length; i++) if (BIBLE_BOOKS[i].id === id) return BIBLE_BOOKS[i];
    return null;
  };
  U.bookIndex = function (id) {
    for (var i = 0; i < BIBLE_BOOKS.length; i++) if (BIBLE_BOOKS[i].id === id) return i;
    return -1;
  };

  /* "요 3:16" / "창1:1-5" / "시 23" / "로마서 8:1-11" → {book, ch, v1, v2} */
  U.parseRef = function (text) {
    var s = String(text || '').trim();
    if (!s) return null;
    var m = s.match(/^([1-3]?\s*[가-힣a-zA-Z]+(?:\s*[가-힣a-zA-Z]+)?)\s*(\d+)?\s*(?::\s*(\d+))?\s*(?:-\s*(\d+))?$/);
    if (!m) {
      m = s.match(/^([가-힣a-zA-Z]+)\s*(\d+)\s*[:장]?\s*(\d+)?/);
      if (!m) return null;
    }
    var bookId = normBook(m[1]);
    if (!bookId) return null;
    var ch = m[2] ? parseInt(m[2], 10) : 1;
    var v1 = m[3] ? parseInt(m[3], 10) : null;
    var v2 = m[4] ? parseInt(m[4], 10) : (v1 || null);
    var bk = U.bookById(bookId);
    if (ch < 1) ch = 1;
    if (bk && ch > bk.n) ch = bk.n;
    return { book: bookId, ch: ch, v1: v1, v2: v2 };
  };
  U.refText = function (r) {
    if (!r) return '';
    var bk = U.bookById(r.book);
    var s = (bk ? bk.kr : r.book) + ' ' + r.ch;
    if (r.v1) s += ':' + r.v1 + (r.v2 && r.v2 !== r.v1 ? '-' + r.v2 : '');
    return s;
  };

  /* ── 글자 크기 ──────────────────────────────────────────────────────── */
  U.clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  U.sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

  g.U = U;
})(window);
