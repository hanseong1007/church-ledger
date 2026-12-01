/* ============================================================================
   versions.js — 사용자가 더하는 역본 (다양한 파일 형식)
   지원: .txt  .csv/.tsv  .json  .xml(OSIS·Zefania 등)  .xlsx/.xls  .sqlite/.db
   형식은 저마다 달라서, 읽은 뒤 '책·장·절'을 붙이는 단계에서 사람이 한 번 확인한다.
   ========================================================================== */
(function (g) {
  'use strict';
  var LIST_KEY = 'userVersions';

  /* ── 목록 ───────────────────────────────────────────────────────────── */
  function list() {
    return DB.get('kv', LIST_KEY).then(function (v) { return v || []; });
  }
  function saveList(l) { return DB.put('kv', LIST_KEY, l); }

  function all() {
    return list().then(function (l) {
      return Promise.all(l.map(function (m) {
        return DB.get('versions', m.id).then(function (d) { return d ? Object.assign({}, m, { loaded: true }) : m; });
      }));
    });
  }

  function get(id) { return DB.get('versions', id); }

  function book(id, bookId) {
    return get(id).then(function (v) {
      if (!v || !v.books || !v.books[bookId]) return { c: [] };
      return { b: bookId, v: 1, c: v.books[bookId] };
    });
  }

  function chapter(id, bookId, ch) {
    return book(id, bookId).then(function (bk) {
      return (bk.c && bk.c[Number(ch) - 1]) || [];
    });
  }

  function remove(id) {
    return DB.del('versions', id).then(function () {
      return list().then(function (l) {
        return saveList(l.filter(function (m) { return m.id !== id; }));
      });
    }).then(function () { return Sync.save('version', id, null, true); });
  }

  /* ── 책 이름 붙이기 ─────────────────────────────────────────────────── */
  var NUM_ORDER = ['GEN', 'EXO', 'LEV', 'NUM', 'DEU', 'JOS', 'JDG', 'RUT', '1SA', '2SA', '1KI', '2KI', '1CH', '2CH',
    'EZR', 'NEH', 'EST', 'JOB', 'PSA', 'PRO', 'ECC', 'SNG', 'ISA', 'JER', 'LAM', 'EZK', 'DAN', 'HOS', 'JOL', 'AMO',
    'OBA', 'JON', 'MIC', 'NAM', 'HAB', 'ZEP', 'HAG', 'ZEC', 'MAL', 'MAT', 'MRK', 'LUK', 'JHN', 'ACT', 'ROM', '1CO',
    '2CO', 'GAL', 'EPH', 'PHP', 'COL', '1TH', '2TH', '1TI', '2TI', 'TIT', 'PHM', 'HEB', 'JAS', '1PE', '2PE', '1JN',
    '2JN', '3JN', 'JUD', 'REV'];

  var EN_ALIAS = {
    gen: 'GEN', genesis: 'GEN', exo: 'EXO', exod: 'EXO', exodus: 'EXO', lev: 'LEV', leviticus: 'LEV',
    num: 'NUM', numbers: 'NUM', deu: 'DEU', deut: 'DEU', deuteronomy: 'DEU', jos: 'JOS', josh: 'JOS', joshua: 'JOS',
    jdg: 'JDG', judg: 'JDG', judges: 'JDG', rut: 'RUT', ruth: 'RUT', '1sa': '1SA', '1sam': '1SA', '1samuel': '1SA',
    '2sa': '2SA', '2sam': '2SA', '1ki': '1KI', '1kgs': '1KI', '1kings': '1KI', '2ki': '2KI', '2kgs': '2KI', '2kings': '2KI',
    '1ch': '1CH', '1chr': '1CH', '1chron': '1CH', '1chronicles': '1CH', '2ch': '2CH', '2chr': '2CH', '2chronicles': '2CH',
    ezr: 'EZR', ezra: 'EZR', neh: 'NEH', nehemiah: 'NEH', est: 'EST', esther: 'EST', job: 'JOB',
    psa: 'PSA', ps: 'PSA', psalm: 'PSA', psalms: 'PSA', pro: 'PRO', prov: 'PRO', proverbs: 'PRO',
    ecc: 'ECC', eccl: 'ECC', ecclesiastes: 'ECC', sng: 'SNG', song: 'SNG', songofsolomon: 'SNG',
    isa: 'ISA', isaiah: 'ISA', jer: 'JER', jeremiah: 'JER', lam: 'LAM', lamentations: 'LAM',
    ezk: 'EZK', ezek: 'EZK', ezekiel: 'EZK', dan: 'DAN', daniel: 'DAN', hos: 'HOS', hosea: 'HOS',
    jol: 'JOL', joel: 'JOL', amo: 'AMO', amos: 'AMO', oba: 'OBA', obadiah: 'OBA', jon: 'JON', jonah: 'JON',
    mic: 'MIC', micah: 'MIC', nam: 'NAM', nah: 'NAM', nahum: 'NAM', hab: 'HAB', habakkuk: 'HAB',
    zep: 'ZEP', zeph: 'ZEP', zephaniah: 'ZEP', hag: 'HAG', haggai: 'HAG', zec: 'ZEC', zech: 'ZEC',
    zechariah: 'ZEC', mal: 'MAL', malachi: 'MAL', mat: 'MAT', matt: 'MAT', matthew: 'MAT',
    mrk: 'MRK', mark: 'MRK', luk: 'LUK', luke: 'LUK', jhn: 'JHN', joh: 'JHN', john: 'JHN',
    act: 'ACT', acts: 'ACT', rom: 'ROM', romans: 'ROM', '1co': '1CO', '1cor': '1CO', '1corinthians': '1CO',
    '2co': '2CO', '2cor': '2CO', '2corinthians': '2CO', gal: 'GAL', galatians: 'GAL', eph: 'EPH',
    ephesians: 'EPH', php: 'PHP', phil: 'PHP', philippians: 'PHP', col: 'COL', colossians: 'COL',
    '1th': '1TH', '1thess': '1TH', '1thessalonians': '1TH', '2th': '2TH', '2thess': '2TH',
    '2thessalonians': '2TH', '1ti': '1TI', '1tim': '1TI', '1timothy': '1TI', '2ti': '2TI', '2tim': '2TI',
    '2timothy': '2TI', tit: 'TIT', titus: 'TIT', phm: 'PHM', phlm: 'PHM', philemon: 'PHM', heb: 'HEB',
    hebrews: 'HEB', jas: 'JAS', james: 'JAS', '1pe': '1PE', '1pet': '1PE', '1peter': '1PE',
    '2pe': '2PE', '2pet': '2PE', '2peter': '2PE', '1jn': '1JN', '1john': '1JN', '2jn': '2JN',
    '2john': '2JN', '3jn': '3JN', '3john': '3JN', jud: 'JUD', jude: 'JUD', rev: 'REV',
    revelation: 'REV', apocalypse: 'REV'
  };

  function mapBookName(s) {
    if (s == null) return null;
    var raw = String(s).trim();
    if (!raw) return null;
    if (/^\d+$/.test(raw)) {                     /* 책 번호(1~66) */
      var n = parseInt(raw, 10);
      return NUM_ORDER[n - 1] || null;
    }
    var k = raw.toLowerCase().replace(/[\s._]/g, '');
    if (EN_ALIAS[k]) return EN_ALIAS[k];
    if (U.normBook(raw)) return U.normBook(raw);
    /* "1 Samuel" · "I Samuel" · "1Sa" */
    var m = raw.match(/^([1-3]|I{1,3})\s*/i);
    if (m) {
      var num = m[1].replace(/I/g, '1').replace(/II/g, '2').replace(/III/g, '3');
      var rest = raw.slice(m[0].length).toLowerCase().replace(/[\s._]/g, '');
      if (EN_ALIAS[rest]) {
        var base = EN_ALIAS[rest].replace(/^[123]/, '');
        return EN_ALIAS[num + rest] || EN_ALIAS[num + base.toLowerCase()] || null;
      }
    }
    return null;
  }

  function makeSkeleton() {
    var books = {};
    return books;
  }
  function setVerse(books, bookId, ch, v, text) {
    if (!books[bookId]) books[bookId] = [];
    var b = books[bookId];
    while (b.length < ch) b.push([]);
    var vs = b[ch - 1];
    while (vs.length < v) vs.push('');
    vs[v - 1] = String(text).replace(/\s+/g, ' ').trim();
  }

  /* ── 파서 ───────────────────────────────────────────────────────────── */

  /* TXT: 
     "창세기 1:1 태초에..."   "1:1 태초에..."   "1 1 태초에..."  "창 1:1\t태초에" */
  function parseTxt(text) {
    var books = makeSkeleton();
    var lines = text.split(/\r?\n/);
    var curBook = null, curCh = 1;
    var hit = 0;
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i].trim();
      if (!ln) continue;
      var m = ln.match(/^([1-3]?\s*[가-힣A-Za-z][가-힣A-Za-z.\s]{0,14}?)\s*(\d{1,3})\s*[:：]\s*(\d{1,3})\s*(?:[.\t|]\s*|\s+)([\s\S]+)$/);
      if (m && mapBookName(m[1])) {
        curBook = mapBookName(m[1]); curCh = parseInt(m[2], 10);
        setVerse(books, curBook, curCh, parseInt(m[3], 10), m[4]); hit++; continue;
      }
      var m2 = ln.match(/^(\d{1,3})\s*[:：]\s*(\d{1,3})\s+([\s\S]+)$/);
      if (m2 && curBook) { setVerse(books, curBook, curCh, parseInt(m2[1], 10), m2[3]); hit++; continue; }
      var m3 = ln.match(/^(\d{1,3})\s+(\d{1,3})\s+([\s\S]+)$/);
      if (m3 && curBook) { setVerse(books, curBook, parseInt(m3[1], 10), parseInt(m3[2], 10), m3[3]); hit++; continue; }
      /* 책 이름만 있는 줄 */
      var only = mapBookName(ln);
      if (only && ln.length < 14) { curBook = only; curCh = 1; continue; }
      /* 이어지는 줄은 앞 절에 붙인다 */
      if (curBook && hit) {
        var b = books[curBook];
        if (b && b.length) {
          var chs = b[b.length - 1];
          if (chs.length) chs[chs.length - 1] = (chs[chs.length - 1] + ' ' + ln).trim();
        }
      }
    }
    return books;
  }

  /* CSV/TSV: book,chapter,verse,text  (머리줄 있으면 건너뜀) */
  function parseDelimited(text, isTsv) {
    var books = makeSkeleton();
    var sep = isTsv ? '\t' : ',';
    var lines = text.split(/\r?\n/).filter(function (l) { return l.trim(); });
    var start = 0;
    if (lines.length && /book|책|장|verse|절|scripture|text|본문/i.test(lines[0]) &&
      !/^\s*\d/.test(lines[0])) start = 1;
    for (var i = start; i < lines.length; i++) {
      var cells = splitCsvLine(lines[i], sep);
      if (cells.length < 3) continue;
      var bi = null, ci = null, vi = null, ti = null;
      for (var c = 0; c < cells.length; c++) {
        var v = cells[c].trim();
        if (bi === null && mapBookName(v)) bi = c;
        else if (ci === null && /^\d{1,3}$/.test(v)) ci = c;
        else if (vi === null && /^\d{1,3}$/.test(v)) vi = c;
        else if (ti === null && v.length > 2) ti = c;
      }
      if (bi === null || ci === null || vi === null || ti === null) {
        /* 머리줄이 있는 표: book, chapter, verse, text 열 위치를 그대로 쓴다 */
        if (start === 1) {
          bi = 0; ci = 1; vi = 2; ti = 3;
          if (!mapBookName(cells[0]) || !/^\d+$/.test(cells[1] || '')) continue;
        } else continue;
      }
      var bId = mapBookName(cells[bi]);
      if (!bId) continue;
      setVerse(books, bId, parseInt(cells[ci], 10), parseInt(cells[vi], 10), cells[ti]);
    }
    return books;
  }
  function splitCsvLine(line, sep) {
    if (sep === '\t') return line.split('\t');
    var out = [], cur = '', q = false;
    for (var i = 0; i < line.length; i++) {
      var c = line[i];
      if (q) {
        if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (c === '"') q = false;
        else cur += c;
      } else {
        if (c === '"') q = true;
        else if (c === ',') { out.push(cur); cur = ''; }
        else cur += c;
      }
    }
    out.push(cur);
    return out;
  }

  /* JSON: 여러 모양을 받아 준다 */
  function parseJson(text) {
    var j = JSON.parse(text);
    var books = makeSkeleton();
    /* ① 이 앱 모양 {books:[{id,kr,chapters:[[...]]}]} */
    if (j.books && j.books.length) {
      j.books.forEach(function (b) {
        var id = mapBookName(b.id) || mapBookName(b.kr) || mapBookName(b.name);
        if (!id) return;
        (b.chapters || b.ch || []).forEach(function (vs, ci) {
          (vs || []).forEach(function (t, vi) { setVerse(books, id, ci + 1, vi + 1, t); });
        });
      });
      return books;
    }
    /* ② {GEN:{"1":["절","절"]}} · {GEN:[[..]]} */
    function looksLikeChapters(obj) {
      return obj && typeof obj === 'object' && !Array.isArray(obj);
    }
    var keys = Object.keys(j);
    var looks = keys.filter(function (k) { return mapBookName(k); });
    if (looks.length >= 1 && looks.length >= keys.length * 0.5) {
      keys.forEach(function (k) {
        var id = mapBookName(k);
        if (!id) return;
        var b = j[k];
        if (Array.isArray(b)) {
          b.forEach(function (vs, ci) {
            if (Array.isArray(vs)) vs.forEach(function (t, vi) { setVerse(books, id, ci + 1, vi + 1, t); });
          });
        } else if (looksLikeChapters(b)) {
          Object.keys(b).forEach(function (chKey) {
            var ci = parseInt(chKey.replace(/\D/g, ''), 10);
            var vs = b[chKey];
            if (Array.isArray(vs)) vs.forEach(function (t, vi) { setVerse(books, id, ci, vi + 1, t); });
            else if (vs && typeof vs === 'object') {
              Object.keys(vs).forEach(function (vk) { setVerse(books, id, ci, parseInt(vk, 10) || 1, vs[vk]); });
            }
          });
        }
      });
      return books;
    }
    /* ③ [{book,chapter,verse,text}...] 또는 {verses:[...]} */
    var arr = Array.isArray(j) ? j : (j.verses || j.data || j.rows || null);
    if (Array.isArray(arr)) {
      arr.forEach(function (r) {
        if (!r) return;
        var bId = mapBookName(r.book || r.bookId || r.b || r.book_name || r.책);
        var ch = parseInt(r.chapter || r.ch || r.c || r.장, 10);
        var v = parseInt(r.verse || r.v || r.vs || r.절, 10);
        var t = r.text || r.content || r.t || r.본문 || r.scripture;
        if (bId && ch && v && t) setVerse(books, bId, ch, v, t);
      });
      return books;
    }
    throw new Error('json_shape');
  }

  /* XML: OSIS · Zefania · 일반 <verse> 태그 */
  function parseXml(text) {
    var doc = new DOMParser().parseFromString(text, 'text/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('xml_bad');
    var books = makeSkeleton();

    /* Zefania: <BIBLEBOOK bnumber="1" bname="Genesis"> <CHAPTER cnumber="1"> <VERS vnumber="1"> */
    var zbooks = doc.getElementsByTagName('BIBLEBOOK');
    if (zbooks.length) {
      for (var i = 0; i < zbooks.length; i++) {
        var zb = zbooks[i];
        var bid = mapBookName(zb.getAttribute('bnumber')) || mapBookName(zb.getAttribute('bname'));
        if (!bid) continue;
        var chs = zb.getElementsByTagName('CHAPTER');
        for (var c = 0; c < chs.length; c++) {
          var cn = parseInt(chs[c].getAttribute('cnumber'), 10) || (c + 1);
          var vs = chs[c].getElementsByTagName('VERS');
          for (var v = 0; v < vs.length; v++) {
            var vn = parseInt(vs[v].getAttribute('vnumber'), 10) || (v + 1);
            setVerse(books, bid, cn, vn, vs[v].textContent);
          }
        }
      }
      return books;
    }

    /* OSIS: <div type="book" osisID="Gen"> <chapter osisID="Gen.1"> <verse osisID="Gen.1.1"> */
    var divs = doc.getElementsByTagName('div');
    for (var d = 0; d < divs.length; d++) {
      var dv = divs[d];
      if ((dv.getAttribute('type') || '') !== 'book') continue;
      var idRaw = dv.getAttribute('osisID') || dv.getAttribute('osisid');
      var bId = mapBookName(idRaw);
      if (!bId) continue;
      var chapters = dv.getElementsByTagName('chapter');
      for (var cc = 0; cc < chapters.length; cc++) {
        var chNum = parseInt(chapters[cc].getAttribute('osisID') || chapters[cc].getAttribute('osisid') || '', 10);
        var osisCh = (chapters[cc].getAttribute('osisID') || chapters[cc].getAttribute('osisid') || '');
        var mm = osisCh.match(/\.(\d+)$/);
        if (mm) chNum = parseInt(mm[1], 10);
        if (!chNum) chNum = cc + 1;
        var vv = chapters[cc].getElementsByTagName('verse');
        for (var vi = 0; vi < vv.length; vi++) {
          var oid = vv[vi].getAttribute('osisID') || vv[vi].getAttribute('osisid') || '';
          var mv = oid.match(/(\d+)$/);
          var vNum = mv ? parseInt(mv[1], 10) : (vi + 1);
          setVerse(books, bId, chNum, vNum, vv[vi].textContent);
        }
      }
    }
    if (Object.keys(books).length) return books;

    /* 일반: <verse book="GEN" chapter="1" verse="1">본문</verse> */
    var gen = doc.getElementsByTagName('verse');
    for (var k = 0; k < gen.length; k++) {
      var e = gen[k];
      var bId2 = mapBookName(e.getAttribute('book') || e.getAttribute('bookid') || '');
      var ch2 = parseInt(e.getAttribute('chapter') || e.getAttribute('ch') || '', 10);
      var v2 = parseInt(e.getAttribute('verse') || e.getAttribute('v') || e.getAttribute('number') || '', 10);
      if (bId2 && ch2 && v2) setVerse(books, bId2, ch2, v2, e.textContent);
    }
    if (!Object.keys(books).length) throw new Error('xml_shape');
    return books;
  }

  /* XLSX — SheetJS 를 그때 불러온다 */
  function loadScript(src) {
    return new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = src; s.onload = res; s.onerror = function () { rej(new Error('cdn')); };
      document.head.appendChild(s);
    });
  }
  function parseXlsx(buf) {
    var need = (typeof XLSX === 'undefined') ?
      loadScript('https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js') : Promise.resolve();
    return need.then(function () {
      var wb = XLSX.read(buf, { type: 'array' });
      var sheets = wb.SheetNames;
      var books = makeSkeleton();
      for (var si = 0; si < sheets.length; si++) {
        var rows = XLSX.utils.sheet_to_json(wb.Sheets[sheets[si]], { header: 1, blankrows: false });
        if (!rows.length) continue;
        var head = rows[0].map(function (x) { return String(x == null ? '' : x); });
        var col = { book: -1, ch: -1, v: -1, text: -1 };
        head.forEach(function (h, i) {
          var s = h.replace(/\s/g, '').toLowerCase();
          if (col.book < 0 && /^(book|책|권|성경|bookname|book_id)/.test(s)) col.book = i;
          else if (col.ch < 0 && /^(chapter|ch|장)/.test(s)) col.ch = i;
          else if (col.v < 0 && /^(verse|v|절)/.test(s)) col.v = i;
          else if (col.text < 0 && /^(text|content|scripture|본문|내용)/.test(s)) col.text = i;
        });
        if (col.book < 0 && col.text < 0) {                 /* 머리줄이 없으면 자리로 짐작 */
          col = { book: 0, ch: 1, v: 2, text: 3 };
          head = null;
        }
        var startRow = head ? 1 : 0;
        for (var r = startRow; r < rows.length; r++) {
          var row = rows[r];
          if (!row || row.length < 3) continue;
          var bId = mapBookName(row[col.book]);
          var ch = parseInt(row[col.ch], 10);
          var v = parseInt(row[col.v], 10);
          var t = row[col.text];
          if (bId && ch && v && t != null && String(t).trim()) setVerse(books, bId, ch, v, t);
        }
      }
      if (!Object.keys(books).length) throw new Error('xlsx_shape');
      return books;
    });
  }

  /* SQLite — sql.js 를 그때 불러와 흔한 표 모양을 찾는다 */
  function parseSqlite(buf) {
    var need = (typeof initSqlJs === 'undefined') ?
      loadScript('https://cdn.jsdelivr.net/npm/sql.js@1.10.2/dist/sql-wasm.js') : Promise.resolve();
    return need.then(function () {
      return initSqlJs({ locateFile: function (f) { return 'https://cdn.jsdelivr.net/npm/sql.js@1.10.2/dist/' + f; } });
    }).then(function (SQL) {
      var db = new SQL.Database(new Uint8Array(buf));
      var tabs = db.exec("SELECT name FROM sqlite_master WHERE type='table'");
      var names = (tabs[0] && tabs[0].values || []).map(function (r) { return r[0]; });
      var books = makeSkeleton();
      var tried = 0;
      names.forEach(function (tn) {
        if (tried) return;
        var info;
        try { info = db.exec('PRAGMA table_info("' + tn + '")'); } catch (e) { return; }
        var cols = (info[0] && info[0].values || []).map(function (r) { return String(r[1]).toLowerCase(); });
        function find(re) { for (var i = 0; i < cols.length; i++) if (re.test(cols[i])) return cols[i]; return null; }
        var bCol = find(/^(book|book_name|bookid|book_id|b)$/);
        var cCol = find(/^(chapter|chapter_num|chapterid|chapter_id|ch|c)$/);
        var vCol = find(/^(verse|verse_num|verseid|verse_id|v)$/);
        var tCol = find(/^(text|content|scripture|verse_text|body)$/);
        if (!bCol || !cCol || !vCol || !tCol) return;
        var rows;
        try { rows = db.exec('SELECT "' + bCol + '","' + cCol + '","' + vCol + '","' + tCol + '" FROM "' + tn + '"'); } catch (e) { return; }
        var vals = (rows[0] && rows[0].values) || [];
        vals.forEach(function (r) {
          var bId = mapBookName(r[0]);
          if (bId) setVerse(books, bId, parseInt(r[1], 10), parseInt(r[2], 10), r[3]);
        });
        if (Object.keys(books).length) tried = 1;
      });
      if (!Object.keys(books).length) throw new Error('sqlite_shape');
      return books;
    });
  }

  /* ── 읽기 ───────────────────────────────────────────────────────────── */
  function readFile(file) {
    var name = (file.name || '').toLowerCase();
    var ext = (name.match(/\.([a-z0-9]+)$/) || [])[1] || '';
    var isText = /^(txt|csv|tsv|json|xml|osis|usfx|zefania)$/.test(ext);
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onerror = function () { rej(new Error('read_fail')); };
      fr.onload = function () { res(fr.result); };
      if (ext === 'xlsx' || ext === 'xls' || ext === 'sqlite' || ext === 'db' || ext === 'sqlite3') fr.readAsArrayBuffer(file);
      else fr.readAsText(file, 'utf-8');
    }).then(function (data) {
      if (ext === 'xlsx' || ext === 'xls') return { books: null, later: function () { return parseXlsx(data); }, kind: ext };
      if (ext === 'sqlite' || ext === 'db' || ext === 'sqlite3') return { books: null, later: function () { return parseSqlite(data); }, kind: 'sqlite' };
      var txt = String(data || '');
      if (ext === 'json' || /^\s*[[{]/.test(txt.slice(0, 200)) && ext !== 'txt') return { books: parseJson(txt), kind: 'json' };
      if (ext === 'xml' || ext === 'osis' || ext === 'usfx' || ext === 'zefania') return { books: parseXml(txt), kind: 'xml' };
      if (ext === 'csv') return { books: parseDelimited(txt, false), kind: 'csv' };
      if (ext === 'tsv') return { books: parseDelimited(txt, true), kind: 'tsv' };
      /* 확장자를 못 믿을 때: 내용으로 짐작 */
      if (/^\s*</.test(txt.slice(0, 100))) return { books: parseXml(txt), kind: 'xml' };
      if (/^\s*[[{]/.test(txt.slice(0, 200))) { try { return { books: parseJson(txt), kind: 'json' }; } catch (e) {} }
      if (/\t/.test(txt.slice(0, 4000)) && !/^\d+[:：]/m.test(txt.slice(0, 4000))) return { books: parseDelimited(txt, true), kind: 'tsv' };
      return { books: parseTxt(txt), kind: 'txt' };
    });
  }

  function stats(books) {
    var ids = Object.keys(books || {});
    var chs = 0, vs = 0, last = null;
    ids.forEach(function (id) {
      chs += books[id].length;
      books[id].forEach(function (c) { vs += c.filter(function (x) { return x; }).length; });
    });
    var ordered = ids.slice().sort(function (a, b) { return NUM_ORDER.indexOf(a) - NUM_ORDER.indexOf(b); });
    var sample = null, firstName = null, lastName = null;
    if (ordered.length) {
      firstName = ordered[0]; lastName = ordered[ordered.length - 1];
      var fb = books[firstName];
      for (var c = 0; c < fb.length && !sample; c++) {
        for (var v = 0; v < fb[c].length; v++) {
          if (fb[c][v]) { sample = { book: firstName, ch: c + 1, v: v + 1, text: fb[c][v] }; break; }
        }
      }
    }
    return { books: ids.length, chapters: chs, verses: vs, first: firstName, last: lastName, sample: sample };
  }

  function cleanup(books) {
    /* 빈 절은 버리고, 장 배열의 뒤쪽 빈 칸을 줄인다 */
    var out = {};
    Object.keys(books).forEach(function (id) {
      var b = books[id];
      while (b.length && (!b[b.length - 1] || !b[b.length - 1].length)) b.pop();
      if (b.length) out[id] = b;
    });
    return out;
  }

  function add(meta, books) {
    var id = U.uid('v_');
    var rec = {
      id: id, name: meta.name, abbr: meta.abbr || meta.name.slice(0, 4),
      at: new Date().toISOString(), books: books,
      stats: stats(books), kind: meta.kind || ''
    };
    return DB.put('versions', id, rec).then(function () {
      return list().then(function (l) {
        l.push({ id: id, name: rec.name, abbr: rec.abbr, at: rec.at, stats: rec.stats, kind: rec.kind });
        return saveList(l);
      });
    }).then(function () {
      /* 시트에는 목록 정보만(본문 전체는 기기에 둔다) */
      Sync.save('version', id, { id: id, name: rec.name, abbr: rec.abbr, at: rec.at, stats: rec.stats, kind: rec.kind });
      return rec;
    });
  }

  function exportJson(id) {
    return get(id).then(function (v) {
      if (!v) throw new Error('none');
      var payload = {
        v: 1, name: v.name, abbr: v.abbr, at: v.at,
        books: Object.keys(v.books).map(function (bid) {
          var bk = U.bookById(bid);
          return { id: bid, kr: bk ? bk.kr : bid, chapters: v.books[bid] };
        })
      };
      var blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
      return blob;
    });
  }

  g.Versions = {
    list: list, all: all, get: get, book: book, chapter: chapter, remove: remove,
    readFile: readFile, stats: stats, cleanup: cleanup, add: add, exportJson: exportJson,
    mapBookName: mapBookName, NUM_ORDER: NUM_ORDER
  };
})(window);
