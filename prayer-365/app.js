/* ══════════════════════════════════════════════════════════════════════
   3040챌린지 — 앱 동작
   · 책자(books) / 날짜별 본문(days) / 사진 / 읽음 표시 / 묵상 나눔
   · 저장: 기기(localStorage) + 사진은 IndexedDB, 백업은 .json 한 파일
   ══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  /* ── 작은 도구 ─────────────────────────────────────────────────── */
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var MONTH_EN = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
  var DOW = ['일', '월', '화', '수', '목', '금', '토'];

  /* ── 오늘(한국 시간) ───────────────────────────────────────────── */
  function seoulToday() {
    var iso;
    try {
      iso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    } catch (e) {
      var t = new Date();
      iso = t.getFullYear() + '-' + pad2(t.getMonth() + 1) + '-' + pad2(t.getDate());
    }
    var p = iso.split('-');
    var y = +p[0], m = +p[1], d = +p[2];
    var dt = new Date(Date.UTC(y, m - 1, d));
    return { y: y, m: m, d: d, mmdd: pad2(m) + '.' + pad2(d), iso: iso, dow: dt.getUTCDay() };
  }
  var T = seoulToday();
  /* 3040챌린지 자료는 2026년부터 시작했습니다 — 연도 없는 옛 키를 옮길 때 씁니다 */
  var LEGACY_YEAR = 2026;

  /* 선택한 연도 — 책자 본문(01.01~12.31)은 해마다 같지만 읽음·나눔·입장은 해마다 따로
     · 앱을 열면 언제나 올해(26년)로 시작하고, 연도 칩으로 27년을 골라 봅니다 */
  function activeYear() {
    if (typeof cur !== 'undefined' && cur && cur.year) return cur.year;
    return T.y;
  }

  function parseMmdd(s) {
    if (!s) return null;
    var m = String(s).match(/^(\d{1,2})\s*[.\-\/]\s*(\d{1,2})$/);
    if (!m) return null;
    var mm = +m[1], dd = +m[2];
    if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
    return pad2(mm) + '.' + pad2(dd);
  }
  function keyNum(mmdd) { var p = mmdd.split('.'); return (+p[0]) * 100 + (+p[1]); }
  function monthOf(mmdd) { return +mmdd.split('.')[0]; }
  function dayOf(mmdd) { return +mmdd.split('.')[1]; }
  function isLeap(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }
  function daysInMonth(y, m) { return [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]; }
  function dayIndex(mmdd) {
    var m = monthOf(mmdd), d = dayOf(mmdd), y = activeYear();
    return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 86400000);
  }
  function mmddAt(idx) {
    var dt = new Date(Date.UTC(activeYear(), 0, 1 + idx));
    return pad2(dt.getUTCMonth() + 1) + '.' + pad2(dt.getUTCDate());
  }
  function dowOf(mmdd) {
    var dt = new Date(Date.UTC(activeYear(), monthOf(mmdd) - 1, dayOf(mmdd)));
    return dt.getUTCDay();
  }
  /* 그 날이 아직 오지 않았나 — 연도까지 따져 2026-12-10 과 2027-01-01 을 구분합니다 */
  function readKey(mmdd, y) { return (y || activeYear()) + '-' + mmdd.replace('.', '-'); }
  function isFuture(mmdd, y) { return readKey(mmdd, y) > T.iso; }
  function fmtWhen(ts) {
    var d = new Date(ts);
    return d.getFullYear() + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  /* ── 저장 ──────────────────────────────────────────────────────── */
  var LS = 'prayer365.v3';
  var LS_OLD = 'prayer365.v2';
  var SESSION_KEY = 'prayer365.session';
  var EXPORT_APP = 'prayer365';

  function defaultState() {
    var books = (typeof SEED_BOOKS !== 'undefined' ? SEED_BOOKS : []).map(function (b) {
      var c = clone(b);
      c.days = c.days || {};
      if (!c.short) c.short = c.title;
      return c;
    });
    if (!books.length) books = [{ id: 'b1', title: '나의 기도 책자', short: '기도 책자', author: '', theme: 'plum', desc: '', days: {} }];
    return {
      v: 3, seed: 0, currentBook: books[0].id, books: books,
      reads: {}, comments: {}, cdel: {}, accounts: [], lastReadAt: {},
      /* 연도·날짜별로 누가 읽었나(readBy) · 누가 앱에 들어왔나(visits) */
      readBy: {}, visits: {},
      /* 매일 오늘의 기도 알림 — 관리자 한 사람이 정하고, 시트로 가족 전체에 함께 갑니다 */
      reminder: { on: false, h: 7, m: 0, updatedAt: 0 },
      settings: { who: '나' }, updatedAt: Date.now()
    };
  }

  function normalize(st) {
    if (!st || typeof st !== 'object') return null;
    if (!Array.isArray(st.books) || !st.books.length) return null;
    st.books = st.books.filter(function (b) { return b && b.id; });
    if (!st.books.length) return null;
    st.books.forEach(function (b) {
      b.days = (b.days && typeof b.days === 'object') ? b.days : {};
      if (!b.short) b.short = b.title || '책자';
      if (!THEMES[b.theme]) b.theme = 'plum';
      Object.keys(b.days).forEach(function (k) {
        var d = b.days[k];
        if (!d || typeof d !== 'object') { delete b.days[k]; return; }
        if (!Array.isArray(d.photos)) d.photos = [];
      });
    });
    st.reads = (st.reads && typeof st.reads === 'object') ? st.reads : {};
    st.comments = (st.comments && typeof st.comments === 'object') ? st.comments : {};
    st.cdel = (st.cdel && typeof st.cdel === 'object') ? st.cdel : {};
    st.readBy = (st.readBy && typeof st.readBy === 'object') ? st.readBy : {};
    st.visits = (st.visits && typeof st.visits === 'object') ? st.visits : {};

    /* ── 연도별 키로 옮기기 (자료 유실 없이) ──────────────────────
       · 읽음: 이미 '2026-12-09' 형태입니다. 혹 '12.09' 만 있으면 2026년으로
       · 나눔: 옛 키 '책id|12.09' → 새 키 '책id|2026-12-09'
       · 입장: '2026-12-09' 형태만 씁니다 */
    Object.keys(st.reads).forEach(function (bid) {
      var m = st.reads[bid];
      if (!m || typeof m !== 'object') { delete st.reads[bid]; return; }
      Object.keys(m).forEach(function (k) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(k)) return;
        var mm = parseMmdd(k);
        if (mm && m[k]) m[LEGACY_YEAR + '-' + mm.replace('.', '-')] = m[k];
        delete m[k];
      });
    });
    Object.keys(st.readBy).forEach(function (bid) {
      var m = st.readBy[bid];
      if (!m || typeof m !== 'object') { delete st.readBy[bid]; return; }
      Object.keys(m).forEach(function (k) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) { delete m[k]; return; }
        if (!m[k] || typeof m[k] !== 'object') m[k] = {};
      });
    });
    Object.keys(st.visits).forEach(function (k) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !st.visits[k] || typeof st.visits[k] !== 'object') { delete st.visits[k]; }
    });
    Object.keys(st.comments).forEach(function (key) {
      var i = key.indexOf('|');
      if (i < 0) { delete st.comments[key]; return; }
      var rest = key.slice(i + 1);
      if (/^\d{4}-\d{2}-\d{2}$/.test(rest)) return;
      var mm = parseMmdd(rest);
      var nk = key.slice(0, i) + '|' + LEGACY_YEAR + '-' + (mm ? mm.replace('.', '-') : '01-01');
      if (!mm) { delete st.comments[key]; return; }
      var arr = Array.isArray(st.comments[key]) ? st.comments[key] : [];
      if (!Array.isArray(st.comments[nk])) st.comments[nk] = [];
      arr.forEach(function (c) {
        if (!c || !c.id) return;
        var dup = false;
        st.comments[nk].forEach(function (x) { if (x && x.id === c.id) dup = true; });
        if (!dup) st.comments[nk].push(c);
      });
      delete st.comments[key];
    });
    st.accounts = Array.isArray(st.accounts) ? st.accounts.filter(function (a) { return !!(a && a.id && a.name); }) : [];
    st.lastReadAt = (st.lastReadAt && typeof st.lastReadAt === 'object') ? st.lastReadAt : {};
    Object.keys(st.comments).forEach(function (k) {
      if (!Array.isArray(st.comments[k])) { delete st.comments[k]; return; }
      st.comments[k] = st.comments[k].filter(function (c) { return c && c.id && typeof c.text === 'string'; });
      st.comments[k].forEach(function (c) {
        if (!c.uid) c.uid = '';
        if (!c.at) c.at = Date.now();
        if (st.cdel[c.id]) c.gone = 1;
      });
    });
    st.settings = st.settings || {};
    if (!st.settings.who) st.settings.who = '나';
    /* 매일 알림(관리자 설정) — 없거나 깨졌으면 '아직 정하지 않음'으로 */
    var rm = st.reminder;
    if (!rm || typeof rm !== 'object') {
      st.reminder = { on: false, h: 7, m: 0, updatedAt: 0 };
    } else {
      var rh = Number(rm.h), rmin = Number(rm.m);
      st.reminder = {
        on: !!rm.on,
        h: (rh >= 0 && rh <= 23) ? Math.floor(rh) : 7,
        m: (rmin >= 0 && rmin <= 59) ? Math.floor(rmin) : 0,
        updatedAt: Number(rm.updatedAt || 0)
      };
      if (rm.by) st.reminder.by = String(rm.by);
    }
    if (!st.currentBook || !st.books.some(function (b) { return b.id === st.currentBook; })) st.currentBook = st.books[0].id;
    st.seed = st.seed || 0;
    st.v = 2;
    return st;
  }

  var state;
  try {
    var raw = localStorage.getItem(LS);
    if (!raw) raw = localStorage.getItem(LS_OLD);   /* v2 자료는 그대로 이어 씁니다 */
    state = raw ? normalize(JSON.parse(raw)) : null;
  } catch (e) { state = null; }
  if (!state) state = defaultState();

  /* 연도·날짜별 기록이 한없이 커지지 않게 — 400일 지난 기록은 정리합니다
     (그 해·지난해 것은 그대로 남고, 읽음·나눔 자체는 건드리지 않습니다) */
  function pruneHistory() {
    var dt = new Date(Date.UTC(T.y, T.m - 1, T.d - 400));
    var keepFrom = dt.getUTCFullYear() + '-' + pad2(dt.getUTCMonth() + 1) + '-' + pad2(dt.getUTCDate());
    Object.keys(state.visits || {}).forEach(function (k) { if (k < keepFrom) delete state.visits[k]; });
    Object.keys(state.readBy || {}).forEach(function (bid) {
      var m = state.readBy[bid] || {};
      Object.keys(m).forEach(function (k) { if (k < keepFrom) delete m[k]; });
      if (!Object.keys(m).length) delete state.readBy[bid];
    });
  }

  function save() {
    state.updatedAt = Date.now();
    pruneHistory();
    try {
      localStorage.setItem(LS, JSON.stringify(state));
    } catch (e) {
      toast('저장 공간이 부족해요. 사진을 정리하거나 백업 후 다시 시도해 주세요.');
    }
    if (window.P365Sync && window.P365Sync.soon) window.P365Sync.soon();
  }

  /* data/books.js 의 새 날짜·사진을 기존 기기에도 채워 넣는다 (사용자가 고친 날은 그대로) */
  function applySeed() {
    if (typeof SEED_BOOKS === 'undefined') return;
    var changed = false;
    var seeded = {};
    SEED_BOOKS.forEach(function (sb) { if (sb && sb.id) seeded[sb.id] = true; });
    SEED_BOOKS.forEach(function (sb) {
      if (!sb || !sb.id) return;
      var target = null;
      state.books.forEach(function (b) { if (b.id === sb.id) target = b; });
      if (!target) {
        if ((state.seed || 0) < (typeof SEED_VERSION === 'undefined' ? 1 : SEED_VERSION)) {
          var nb = clone(sb); nb.days = nb.days || {}; if (!nb.short) nb.short = nb.title;
          state.books.push(nb); changed = true;
        }
        return;
      }
      Object.keys(sb.days || {}).forEach(function (k) {
        var s = sb.days[k];
        var t = target.days[k];
        if (!t) { target.days[k] = clone(s); changed = true; return; }
        /* 사용자가 직접 쓴 기도문·말씀은 절대 건드리지 않고,
           비어 있던 칸만 책자 글자로 채웁니다.
           (사용자가 '비우기'로 일부러 지운 날은 seedOff 로 표시해 다시 채우지 않습니다) */
        if (!t.seedOff) {
          if (!String(t.prayer || '').trim() && s.prayer) { t.prayer = s.prayer; changed = true; }
          if (!String(t.verse || '').trim() && s.verse) { t.verse = s.verse; changed = true; }
        }
        if (!t.photo && s.photo) { t.photo = s.photo; changed = true; }
      });
    });
    var sv = (typeof SEED_VERSION === 'undefined' ? 1 : SEED_VERSION);
    if ((state.seed || 0) !== sv) { state.seed = sv; changed = true; }
    if (changed) save();
  }
  applySeed();

  /* ── 책 고르기 ─────────────────────────────────────────────────── */
  function book() {
    var b = null;
    state.books.forEach(function (x) { if (x.id === state.currentBook) b = x; });
    return b || state.books[0];
  }
  function dayData(mmdd) { return book().days[mmdd] || null; }
  function hasContent(d) { return !!(d && ((d.prayer && d.prayer.trim()) || (d.verse && d.verse.trim()) || d.photo || (d.photos && d.photos.length))); }
  function filledCount(b) {
    return Object.keys((b || book()).days).filter(function (k) { return hasContent((b || book()).days[k]); }).length;
  }
  function filledRange() {
    var keys = Object.keys(book().days).filter(function (k) { return hasContent(book().days[k]); }).sort();
    if (!keys.length) return '';
    if (keys.length === 1) return keys[0];
    return keys[0] + '~' + keys[keys.length - 1];
  }
  function readMap(bid) {
    bid = bid || book().id;
    if (!state.reads[bid]) state.reads[bid] = {};
    return state.reads[bid];
  }
  /* 그 날을 '누가' 읽었나 — 연도·날짜(YYYY-MM-DD)별로 회원 아이디 · 읽은 시각 */
  function readByMap(bid) {
    bid = bid || book().id;
    if (!state.readBy[bid]) state.readBy[bid] = {};
    return state.readBy[bid];
  }
  function readersOn(mmdd, y, bid) {
    var m = readByMap(bid)[readKey(mmdd, y)];
    return (m && typeof m === 'object') ? m : {};
  }
  function isRead(mmdd, y) { return !!readMap()[readKey(mmdd, y)]; }
  function didIRead(mmdd, y) {
    var u = me();
    if (!u) return false;
    return !!readersOn(mmdd, y)[u.id];
  }
  /* 총 인원 = 지금 등록된 회원(지운 이름은 빼고) */
  function memberCount() {
    return (state.accounts || []).filter(function (a) { return a && !a.deleted; }).length;
  }
  /* 그 날을 읽은 회원 수 — 등록된 회원 중에서만 셉니다 */
  function readCountOn(mmdd, y) {
    var rb = readersOn(mmdd, y);
    return (state.accounts || []).filter(function (a) { return a && !a.deleted && rb[a.id]; }).length;
  }
  /* 아직 안 읽은 사람 수 = 총 인원 - 그 날 읽은 회원 수 */
  function unreadPeopleOn(mmdd, y) {
    var total = memberCount();
    if (!total) return 0;
    return Math.max(0, total - readCountOn(mmdd, y));
  }
  function progressCount(y) {
    var r = state.reads[book().id] || {};
    var pre = (y || activeYear()) + '-';
    var n = 0;
    Object.keys(r).forEach(function (k) { if (k.indexOf(pre) === 0 && r[k]) n++; });
    return n;
  }
  function streakCount() {
    var r = state.reads[book().id] || {};
    if (activeYear() !== T.y) return 0;      /* 지난해·내년 진행은 연속일을 세지 않습니다 */
    var idx = dayIndex(T.mmdd);
    if (!r[readKey(T.mmdd)]) idx = idx - 1;
    var n = 0;
    for (var i = idx; i >= 0; i--) {
      if (r[readKey(mmddAt(i))]) n++;
      else break;
    }
    return n;
  }
  function cmtKeyOf(bid, mmdd, y) { return bid + '|' + readKey(mmdd, y); }
  function cmtKey(mmdd) { return cmtKeyOf(book().id, mmdd); }
  function parseCkey(key) {
    var i = key.indexOf('|');
    if (i < 0) return null;
    var bid = key.slice(0, i), rest = key.slice(i + 1);
    var m = rest.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    return { bid: bid, y: +m[1], mmdd: m[2] + '.' + m[3], iso: rest };
  }
  function commentsOf(mmdd) { return (state.comments[cmtKey(mmdd)] || []).filter(notDeleted); }
  function photoCountOf(d) {
    if (!d) return 0;
    return (d.photo ? 1 : 0) + ((d.photos && d.photos.length) || 0);
  }

  /* ── 로그인 사용자 · 아이디 ────────────────────────────────── */
  function notDeleted(c) { return !!(c && !c.gone && !state.cdel[c.id]); }
  function session() {
    try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch (e) { return null; }
  }
  function accountById(uid) {
    var found = null;
    (state.accounts || []).forEach(function (a) { if (a && a.id === uid) found = a; });
    return found;
  }
  function me() {
    var s = session();
    if (!s || !s.uid) return null;
    var a = accountById(s.uid);
    if (!a || a.deleted) return null;
    return a;
  }
  function isAdmin() { var u = me(); return !!(u && u.role === 'admin'); }
  function setSession(acct) {
    try {
      if (acct) localStorage.setItem(SESSION_KEY, JSON.stringify({ uid: acct.id, name: acct.name, at: Date.now() }));
      else localStorage.removeItem(SESSION_KEY);
    } catch (e) { }
  }

  /* ── 카통식 안 읽은 나눔 ─────────────────────────────────────
     내가 마지막으로 그 날을 연 시각(lastReadAt) 뒤에 **다른 사람**이 남긴 나눔만 센다. */
  function lrFor(uid, bid) {
    if (!state.lastReadAt[uid]) state.lastReadAt[uid] = {};
    if (!state.lastReadAt[uid][bid]) state.lastReadAt[uid][bid] = {};
    return state.lastReadAt[uid][bid];
  }
  function unreadOn(bid, mmdd, uid, y) {
    uid = uid || (me() || {}).id;
    if (!uid) return 0;
    var map = (state.lastReadAt[uid] && state.lastReadAt[uid][bid]) || {};
    var lr = map[readKey(mmdd, y)] || 0;
    return (state.comments[cmtKeyOf(bid, mmdd, y)] || []).filter(function (c) {
      return notDeleted(c) && c.at > lr && c.uid !== uid;
    }).length;
  }
  function unreadBook(bid) {
    var u = me();
    if (!u) return 0;
    var n = 0;
    Object.keys(state.comments).forEach(function (k) {
      if (k.indexOf(bid + '|') !== 0) return;
      var p = parseCkey(k);
      if (!p) return;
      n += unreadOn(bid, p.mmdd, u.id, p.y);
    });
    return n;
  }
  function unreadTotal() {
    var u = me();
    if (!u) return 0;
    var n = 0;
    state.books.forEach(function (b) { n += unreadBook(b.id); });
    return n;
  }
  function newestCommentAt(bid, mmdd, y) {
    var n = 0;
    (state.comments[cmtKeyOf(bid, mmdd, y)] || []).forEach(function (c) { if (notDeleted(c) && c.at > n) n = c.at; });
    return n;
  }
  /* 그 날을 열어 본 순간 — 지금까지 달린 나눔까지만 '읽음'으로 */
  function markReadNow(bid, mmdd, y) {
    var u = me();
    if (!u) return false;
    var lr = lrFor(u.id, bid);
    var k = readKey(mmdd, y);
    var next = Math.max(lr[k] || 0, newestCommentAt(bid, mmdd, y) || Date.now());
    if (next !== (lr[k] || 0)) { lr[k] = next; return true; }
    return false;
  }
  function markAllRead() {
    var u = me();
    if (!u) return;
    var now = Date.now();
    Object.keys(state.comments).forEach(function (k) {
      var p = parseCkey(k);
      if (!p) return;
      var lr = lrFor(u.id, p.bid);
      var rk = readKey(p.mmdd, p.y);
      lr[rk] = Math.max(lr[rk] || 0, newestCommentAt(p.bid, p.mmdd, p.y) || now, now);
    });
    save();
  }

  /* ── 사진 저장소 (IndexedDB) ───────────────────────────────────── */
  var PH_DB = 'prayer365-photos', PH_STORE = 'photos';
  var idbPromise = null, idbBroken = false;
  function idb() {
    if (idbPromise) return idbPromise;
    idbPromise = new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('no-idb')); return; }
      var req;
      try { req = indexedDB.open(PH_DB, 1); } catch (e) { reject(e); return; }
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(PH_STORE)) db.createObjectStore(PH_STORE, { keyPath: 'id' });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
      req.onblocked = function () { reject(new Error('blocked')); };
    });
    return idbPromise;
  }
  function idbDo(mode, fn) {
    return idb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(PH_STORE, mode);
        var store = tx.objectStore(PH_STORE);
        var out;
        var r = fn(store);
        if (r) r.onsuccess = function () { out = r.result; };
        tx.oncomplete = function () { resolve(out); };
        tx.onerror = function () { reject(tx.error); };
        tx.onabort = function () { reject(tx.error); };
      });
    });
  }
  function photoPut(rec) { return idbDo('readwrite', function (s) { return s.put(rec); }); }
  function photoGet(id) { return idbDo('readonly', function (s) { return s.get(id); }).catch(function () { return null; }); }
  function photoDel(id) { return idbDo('readwrite', function (s) { return s.delete(id); }).catch(function () { }); }

  /* 사진 줄이기 — 휴대폰 사진은 큽니다. 긴 변 1400px, JPEG 0.8 */
  function shrinkImage(file, maxSide, quality) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var img = new Image();
        img.onload = function () {
          try {
            var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
            var sc = Math.min(1, (maxSide || 1400) / Math.max(w, h));
            var cw = Math.max(1, Math.round(w * sc)), ch = Math.max(1, Math.round(h * sc));
            var cv = document.createElement('canvas');
            cv.width = cw; cv.height = ch;
            var cx = cv.getContext('2d');
            cx.fillStyle = '#ffffff'; cx.fillRect(0, 0, cw, ch);
            cx.drawImage(img, 0, 0, cw, ch);
            resolve({ dataUrl: cv.toDataURL('image/jpeg', quality || 0.8), w: cw, h: ch });
          } catch (e) { reject(e); }
        };
        img.onerror = function () { reject(new Error('image')); };
        img.src = reader.result;
      };
      reader.onerror = function () { reject(new Error('read')); };
      reader.readAsDataURL(file);
    });
  }

  function newId() { return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  /* ── 화면 요소 ─────────────────────────────────────────────────── */
  var app = $('#app');
  var viewRead = $('#view-read'), viewCal = $('#view-cal'), viewShelf = $('#view-shelf');
  var pageCard = $('#pageCard');
  var pageDate = $('#pageDate'), pageMonth = $('#pageMonth');
  var pageBody = $('#pageBody'), pagePrayer = $('#pagePrayer'), pageVerse = $('#pageVerse');
  var pageEmpty = $('#pageEmpty'), emptyTitle = $('#emptyTitle'), emptyDesc = $('#emptyDesc');
  var photoHint = $('#photoHint');
  var emptyEdit = $('#emptyEdit'), emptyFirst = $('#emptyFirst');
  var pageNum = $('#pageNum');
  var shots = $('#shots');
  var btnRead = $('#btnRead'), readTxt = $('#readTxt');
  var prevDay = $('#prevDay'), nextDay = $('#nextDay');
  var prevDate = $('#prevDate'), nextDate = $('#nextDate');
  var pgLabel = $('#pgLabel'), pgSub = $('#pgSub');
  var cList = $('#cList'), cCount = $('#cCount'), cWho = $('#cWho'), cText = $('#cText'), cSaved = $('#cSaved');
  var bellBadge = $('#bellBadge'), calBadge = $('#calBadge');
  var userAv = $('#userAv'), userName = $('#userName'), cMeChip = $('#cMeChip');
  var yearBar = $('#yearBar'), unreadPeople = $('#unreadPeople');
  var upNum = $('#upNum'), upTotal = $('#upTotal'), btnWho = $('#btnWho');

  var cur = { view: 'read', mmdd: T.mmdd, month: T.m, year: T.y };
  var renderSeq = 0;

  /* ── 연도 고르기 (26년 · 27년 …) ──────────────────────────────── */
  function yearChoices() {
    var out = [];
    for (var y = T.y; y <= T.y + 1; y++) out.push(y);
    return out;
  }
  function yearLabel(y) { return String(y).slice(2) + '년'; }
  function renderYearBar() {
    if (!yearBar) return;
    var ys = yearChoices();
    if (ys.indexOf(cur.year) < 0) ys.unshift(cur.year);
    yearBar.innerHTML = '<span class="ylab">연도</span>' + ys.map(function (y) {
      return '<button class="ychip' + (y === cur.year ? ' on' : '') + '" type="button" data-year="' + y + '" ' +
        'role="tab" aria-selected="' + (y === cur.year ? 'true' : 'false') + '">' + yearLabel(y) + '</button>';
    }).join('') + '<span class="yfull">읽음·나눔은 해마다 따로</span>';
    $$('.ychip', yearBar).forEach(function (b) {
      b.addEventListener('click', function () { setYear(+b.getAttribute('data-year')); });
    });
  }
  function setYear(y, silent) {
    y = +y;
    if (!(y >= 2020 && y <= 2100)) return;
    cur.year = y;
    renderYearBar();
    if (silent) return;
    if (cur.view === 'cal') renderCal();
    else if (cur.view === 'shelf') renderShelf();
    else renderRead();
  }

  /* ── 화면 전환 ─────────────────────────────────────────────────── */
  function show(view) {
    cur.view = view;
    viewRead.hidden = view !== 'read';
    viewCal.hidden = view !== 'cal';
    viewShelf.hidden = view !== 'shelf';
    $$('.tab').forEach(function (t) { t.classList.toggle('on', t.getAttribute('data-tab') === view); });
    app.setAttribute('data-tab', view);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function go(view, opts) {
    opts = opts || {};
    if (opts.year && +opts.year !== cur.year) setYear(+opts.year, true);
    if (view === 'read') {
      if (opts.mmdd && parseMmdd(opts.mmdd)) cur.mmdd = parseMmdd(opts.mmdd);
      show('read');
      renderRead();
      try { history.replaceState(null, '', '#read/' + cur.mmdd); } catch (e) { }
    } else if (view === 'cal') {
      cur.month = opts.month ? Math.min(12, Math.max(1, +opts.month)) : monthOf(cur.mmdd);
      show('cal');
      renderCal();
      try { history.replaceState(null, '', '#cal/' + cur.month); } catch (e) { }
    } else if (view === 'shelf') {
      show('shelf');
      renderShelf();
      try { history.replaceState(null, '', '#shelf'); } catch (e) { }
    }
  }

  function routeFromHash() {
    var h = (location.hash || '').replace(/^#/, '');
    var parts = h.split('/');
    var v = parts[0] || 'read';
    if (v === 'read') {
      var mm = parseMmdd(parts[1] || '');
      if (mm) cur.mmdd = mm;
      show('read'); renderRead();
    } else if (v === 'cal') {
      var m = +parts[1];
      cur.month = (m >= 1 && m <= 12) ? m : monthOf(cur.mmdd);
      show('cal'); renderCal();
    } else if (v === 'shelf') {
      show('shelf'); renderShelf();
    } else {
      go('read', { mmdd: T.mmdd });
    }
  }

  /* ── 종이 한 장 그리기 ─────────────────────────────────────────── */
  function renderRead() {
    renderSeq++;
    var mm = cur.mmdd;
    var d = dayData(mm);
    var locked = isFuture(mm);
    var m = monthOf(mm);
    var th = THEMES[book().theme] || THEMES.plum;
    app.style.setProperty('--accent', th.accent);
    app.style.setProperty('--accent2', th.accent2);
    app.style.setProperty('--tint', th.tint);
    document.documentElement.style.setProperty('--accent', th.accent);
    document.documentElement.style.setProperty('--accent2', th.accent2);
    document.documentElement.style.setProperty('--tint', th.tint);

    pageDate.textContent = mm;
    pageMonth.textContent = MONTH_EN[m - 1];
    pageNum.textContent = (dayIndex(mm) + 1) + ' / 365';

    pageCard.classList.toggle('locked', locked);
    pageCard.setAttribute('aria-label', mm + ' 기도');

    var content = hasContent(d);
    if (!locked && content) {
      pageBody.hidden = false;
      pagePrayer.textContent = (d.prayer || '').trim();
      var vRaw = (d.verse || '').trim();
      var vMatch = vRaw.match(/^(.*?)\s*\(([^()]*)\)\s*$/);
      var vText = vMatch ? vMatch[1].trim() : vRaw;
      if (/^".*"$/.test(vText)) vText = '“' + vText.slice(1, -1) + '”';
      if (vMatch) {
        pageVerse.innerHTML = esc(vText) + '<span class="vref">(' + esc(vMatch[2]) + ')</span>';
      } else {
        pageVerse.textContent = vText;
      }
      pageVerse.style.display = vRaw ? '' : 'none';
      pagePrayer.style.display = (d.prayer || '').trim() ? '' : 'none';
      pagePrayer.style.marginBottom = pageVerse.style.display === 'none' ? '0' : '';
      /* 기도문·말씀이 없이 책자 사진만 있는 날 — 사진을 보며 읽도록 안내 */
      if (photoHint) {
        var soloPhoto = !!(d && d.photo && !(d.prayer || '').trim() && !vRaw);
        photoHint.hidden = !soloPhoto;
        if (soloPhoto) photoHint.textContent = '아래 책자 사진을 보며 오늘의 기도를 읽어 보세요.';
      }
      pageEmpty.hidden = true;
    } else {
      pageBody.hidden = true;
      pageEmpty.hidden = false;
      if (locked) {
        emptyTitle.textContent = '아직 오지 않은 날이에요';
        emptyDesc.innerHTML = '이 날은 <b>' + cur.year + '년 ' + (m) + '월 ' + dayOf(mm) + '일</b>에 열려요.<br>그 날이 오면 이 자리에서 기도를 드릴 수 있어요.';
        emptyEdit.hidden = true;
        emptyFirst.textContent = '오늘(' + T.mmdd + ')로 돌아가기';
        emptyFirst.setAttribute('href', '#read/' + T.mmdd);
      } else {
        emptyTitle.textContent = '이 날의 기도문이 아직 없어요';
        var rng = filledRange();
        if (isAdmin()) {
          emptyDesc.innerHTML = rng
            ? '이 책자는 지금 <b>' + esc(rng) + '</b> 기도문이 들어 있어요.<br>사진을 보고 기도문·말씀을 채워 넣을 수 있습니다.'
            : '책자 사진을 보고 기도문·말씀을 채워 넣어 보세요.';
        } else {
          emptyDesc.innerHTML = rng
            ? '이 책자는 지금 <b>' + esc(rng) + '</b> 기도문이 들어 있어요.<br>그 날 기도를 먼저 읽어 보세요.'
            : '아직 이 날의 기도문이 등록되지 않았어요.<br>관리자가 기도문을 채우면 이 자리에서 보입니다.';
        }
        emptyEdit.hidden = !isAdmin();
        emptyFirst.textContent = '01.01부터 읽기';
        emptyFirst.setAttribute('href', '#read/01.01');
      }
    }

    /* 읽음 버튼 — 내가 그 날을 읽었는지로 표시 (연도별) */
    if (locked) {
      btnRead.hidden = true;
    } else {      btnRead.hidden = false;
      var on = didIRead(mm);
      btnRead.classList.toggle('on', on);
      btnRead.setAttribute('aria-pressed', on ? 'true' : 'false');
      btnRead.querySelector('.ricon').textContent = on ? '✔' : '🙏';
      readTxt.textContent = on ? '읽음 완료 · 다시 누르면 취소' : (mm === T.mmdd && cur.year === T.y ? '오늘 기도 읽음 표시' : '이 날 기도 읽음 표시');
    }

    /* 아직 오지 않은 날에는 관리자 입력·사진 버튼도 감춥니다 */
    var footEdit = $('#btnEditDay'), footPhoto = $('#btnPhoto');
    if (footEdit) footEdit.hidden = locked;
    if (footPhoto) footPhoto.hidden = locked;

    /* 한 장 넘기기 — 연도까지 따져 오늘 이후로는 넘어가지 않습니다 */
    var idx = dayIndex(mm);
    var pIdx = idx - 1, nIdx = idx + 1;
    prevDay.disabled = pIdx < 0;
    prevDate.textContent = pIdx >= 0 ? mmddAt(pIdx) : '처음';
    var canNext = false;
    if (nIdx <= 365) canNext = !isFuture(mmddAt(nIdx));
    nextDay.disabled = !canNext;
    nextDate.textContent = canNext ? mmddAt(nIdx) : '오늘까지';
    pgLabel.textContent = m + '월 ' + dayOf(mm) + '일 (' + DOW[dowOf(mm)] + ')';
    pgSub.textContent = cur.year + '년' + (mm === T.mmdd && cur.year === T.y ? ' · 오늘' : '');

    renderShots(d, locked);
    renderComments(locked);
    renderProgress();
    var dayKey = me() ? me().id : 'guest';
    if (!state.settings.lastDayBy) state.settings.lastDayBy = {};
    if (state.settings.lastDayBy[dayKey] !== mm) { state.settings.lastDayBy[dayKey] = mm; save(); }
    /* 이 날을 여는 순간 그때까지 달린 나눔은 읽은 것이 되어 빨간 숫자가 사라집니다 */
    if (!locked && me() && markReadNow(book().id, mm, cur.year)) save();
    /* 이 날 화면에 들어온 기록 — 관리자만 나중에 '누가 입장했나'로 봅니다 */
    if (!locked && me() && recordVisit(readKey(mm))) save();
    renderBadges();
    renderPeople();
  }

  function renderProgress() {
    var n = progressCount(cur.year), pct = Math.round(n / 365 * 100);
    $('#progFill').style.width = Math.min(100, pct) + '%';
    $('#progText').textContent = n + ' / 365';
    $('#streakText').textContent = '연속 ' + streakCount() + '일';
    var bb = book();
    $('#bookTitle').textContent = bb.short || bb.title;
    $('#bookMeta').textContent = [bb.author, bb.publisher].filter(Boolean).join(' · ') || '나의 기도 책자';
    $('#bookSwatch').style.background = (THEMES[bb.theme] || THEMES.plum).accent;
    $('#todayLabel').textContent = T.mmdd;
    document.title = '3040챌린지';
  }

  /* ── 그날 '아직 안 읽은 사람 수 / 총 인원수' — 카톡 노란 숫자처럼 ── */
  function renderPeople() {
    if (!unreadPeople) return;
    var total = memberCount();
    var locked = isFuture(cur.mmdd);
    if (!total || locked) { unreadPeople.hidden = true; return; }
    var unread = unreadPeopleOn(cur.mmdd);
    upNum.textContent = String(unread);
    upTotal.textContent = String(total);
    unreadPeople.hidden = false;
    unreadPeople.classList.toggle('allread', unread === 0);
    unreadPeople.setAttribute('aria-label',
      '이 날 아직 안 읽은 사람 ' + unread + '명 · 총 ' + total + '명');
  }

  /* ── 입장 기록 — 사람마다 날짜별 한 줄(처음·마지막 시각, 횟수) ────── */
  function recordVisit(iso) {
    var u = me();
    if (!u || !iso) return false;
    var day = state.visits[iso] || (state.visits[iso] = {});
    var rec = day[u.id];
    var now = Date.now();
    if (!rec) { day[u.id] = { f: now, l: now, n: 1 }; return true; }
    if (now - (rec.l || 0) > 60000) {
      rec.l = now;
      rec.n = Math.min(9999, (rec.n || 1) + 1);
      return true;
    }
    return false;
  }

  /* ── 안 읽은 나눔 배지 (상단 · 달력 탭 · 달력 칸 · 책장) ──────── */
  function badgeText(n) { return n > 99 ? '99+' : String(n); }
  function setBadge(el, n) {
    if (!el) return;
    if (n > 0) {
      el.textContent = badgeText(n);
      el.hidden = false;
    } else {
      el.textContent = '0';
      el.hidden = true;
    }
  }
  function renderBadges() {
    var u = me();
    var total = unreadTotal();
    var admin = isAdmin();
    /* 일반 사용자에게는 편집·자료 관리 화면을 감춥니다(관리자만 data-admin="1") */
    app.setAttribute('data-admin', admin ? '1' : '0');
    setBadge(bellBadge, total);
    setBadge(calBadge, total);
    if (u) {
      userAv.textContent = String(u.name).slice(0, 1);
      userName.textContent = u.name;
      if (cMeChip) cMeChip.textContent = u.name;
    } else {
      userAv.textContent = '나';
      userName.textContent = '로그인';
    }
    var tools = $('#adminTools');
    if (tools) tools.hidden = !admin;
    var sub = $('#membersSub');
    if (sub) {
      var n = (state.accounts || []).filter(function (a) { return !a.deleted; }).length;
      sub.textContent = n + '명 · 엑셀로 이름 한꺼번에 만들기';
    }
    var bb = book();
    document.title = (total ? '(' + total + ') ' : '') + '3040챌린지';
    /* 휴대폰 바탕화면 아이콘 숫자 배지 · 알림창 · (앱이면) 백그라운드 확인용 값 */
    if (window.P365Notify) {
      var summ = '';
      if (total > 0) {
        var nl = notifList();
        var who = (nl[0] && nl[0].who) || '';
        if (who && total > 1) summ = who + '님 외 새 묵상 나눔이 ' + total + '건 등록되었어요.';
        else if (who) summ = who + '님의 새 묵상 나눔이 등록되었어요.';
        else summ = '새 묵상 나눔이 ' + total + '건 등록되었어요.';
      }
      window.P365Notify.onUnread(total, u, summ);
    }
  }

  /* ── 사진 줄 ───────────────────────────────────────────────────── */
  function renderShots(d, locked) {
    shots.innerHTML = '';
    if (locked) { shots.hidden = true; return; }
    shots.hidden = false; /* 사진이 없어도 '사진 추가' 타일은 보여 줍니다 */
    /* 기도문·말씀 없이 책자 사진 한 장만 있는 날은 사진을 크게 보여 줍니다 */
    var solo = !!(d && d.photo && !(d.prayer || '').trim() && !(d.verse || '').trim());
    shots.classList.toggle('solo', solo);

    if (d && d.photo) {
      var t = document.createElement('div');
      t.className = 'shot';
      t.innerHTML = '<img src="' + esc(d.photo) + '" alt="' + esc(cur.mmdd) + ' 책자 원본 사진" loading="lazy">' +
        '<div class="cap"><b>책자 원본</b><span>' + esc(cur.mmdd) + '</span></div>';
      t.querySelector('img').addEventListener('click', function () { openViewer(this.src, cur.mmdd + ' 책자 원본 사진'); });
      shots.appendChild(t);
    }
    if (d && d.photos && d.photos.length) {
      var seq = renderSeq;
      d.photos.forEach(function (ref) {
        var t = document.createElement('div');
        t.className = 'shot';
        var img = document.createElement('img');
        img.alt = cur.mmdd + ' 내가 담은 사진';
        img.loading = 'lazy';
        var cap = document.createElement('div');
        cap.className = 'cap';
        cap.innerHTML = '<b>내 사진</b><span>' + esc(ref.at ? fmtWhen(ref.at).slice(5, 10) : '') + '</span>';
        var del = document.createElement('button');
        del.className = 'del'; del.type = 'button'; del.textContent = '✕';
        del.setAttribute('aria-label', '이 사진 지우기');
        del.addEventListener('click', function (ev) {
          ev.stopPropagation();
          if (!confirm('이 사진을 지울까요?')) return;
          var arr = (dayData(cur.mmdd) || {}).photos || [];
          var i = arr.indexOf(ref);
          if (i >= 0) arr.splice(i, 1);
          var dd = dayData(cur.mmdd);
          if (dd) dd.upd = Date.now();
          if (ref.pid) photoDel(ref.pid);
          save(); renderRead(); toast('사진을 지웠어요.');
        });
        img.addEventListener('click', function () { if (img.src) openViewer(img.src, cur.mmdd + ' 내가 담은 사진'); });
        t.appendChild(img); t.appendChild(cap); t.appendChild(del);
        shots.appendChild(t);
        if (ref.pid) {
          photoGet(ref.pid).then(function (rec) {
            if (seq !== renderSeq) return;
            if (rec && rec.dataUrl) img.src = rec.dataUrl;
            else { cap.innerHTML = '<b>사진</b><span>불러오지 못함</span>'; }
          });
        } else if (ref.data) {
          img.src = ref.data;
        }
      });
    }
    /* 사진 추가 타일 — 책자 사진·내용을 넣는 일은 관리자만 */
    if (isAdmin()) {
      var add = document.createElement('button');
      add.type = 'button';
      add.className = 'shot add';
      add.innerHTML = '<span class="plus" aria-hidden="true">＋</span><span>사진 추가<br><small style="font-weight:600;opacity:.75">책자 사진·직접 촬영</small></span>';
      add.addEventListener('click', pickPhotos);
      shots.appendChild(add);
    }
    if (!shots.children.length) shots.hidden = true;
  }

  function pickPhotos() {
    if (!isAdmin()) { toast('책자 사진과 내용은 관리자만 넣을 수 있어요.'); return; }
    if (isFuture(cur.mmdd)) { toast('아직 오지 않은 날이에요.'); return; }
    fileInput.click();
  }

  /* 파일 선택 → 줄이고 → IndexedDB(또는 본문)에 저장 */
  var fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = 'image/*';
  fileInput.multiple = true;
  fileInput.hidden = true;
  fileInput.setAttribute('aria-hidden', 'true');
  document.body.appendChild(fileInput);

  fileInput.addEventListener('change', function () {
    var files = Array.prototype.slice.call(fileInput.files || []);
    fileInput.value = '';
    if (!files.length) return;
    var mm = cur.mmdd;
    if (isFuture(mm)) { toast('아직 오지 않은 날이에요.'); return; }
    toast(files.length + '장을 담는 중…');
    var done = 0;
    files.forEach(function (f) {
      if (!/^image\//.test(f.type)) { done++; return; }
      shrinkImage(f, 1400, 0.8).then(function (out) {
        var bid = book().id;
        var b = null;
        state.books.forEach(function (x) { if (x.id === bid) b = x; });
        if (!b) return;
        if (!b.days[mm]) b.days[mm] = { prayer: '', verse: '', photos: [] };
        if (!b.days[mm].photos) b.days[mm].photos = [];
        b.days[mm].upd = Date.now();
        var ref = { at: Date.now(), name: f.name || '' };
        var id = newId();
        if (idbBroken) {
          ref.data = out.dataUrl;
          b.days[mm].photos.push(ref);
          save();
        } else {
          ref.pid = id;
          b.days[mm].photos.push(ref);
          photoPut({ id: id, dataUrl: out.dataUrl, name: ref.name, at: ref.at, w: out.w, h: out.h })
            .catch(function () {
              ref.pid = null; ref.data = out.dataUrl;
            })
            .then(function () { save(); });
          save();
        }
      }).catch(function () {
        toast('사진을 담지 못했어요. 다른 사진으로 해 보세요.');
      }).then(function () {
        done++;
        if (done === files.length) {
          save();
          if (cur.view === 'read' && cur.mmdd === mm) renderRead();
          toast('사진을 담았어요.');
        }
      });
    });
  });

  /* ══ 사진 여러 장 · 압축파일(.zip) 한꺼번에 넣기 ══════════════════
     · 파일 이름에 0111 · 01.11 · 1월11일 · 2025-01-11 같은 날짜가 있으면 그 날로
     · 없으면 고른 시작 날짜부터 하루씩 차례로 담습니다. */
  function mmddFromName(name) {
    var base = String(name == null ? '' : name).replace(/^.*[\\/]/, '').replace(/\.[A-Za-z0-9]+$/, '');
    function make(m, d) {
      m = +m; d = +d;
      if (!(m >= 1 && m <= 12)) return null;
      if (!(d >= 1 && d <= daysInMonth(T.y, m))) return null;
      return pad2(m) + '.' + pad2(d);
    }
    var hit = null, out = null;
    hit = base.match(/(20\d{2})(\d{2})(\d{2})/);                        /* 20250111 */
    if (hit) { out = make(hit[2], hit[3]); if (out) return out; }
    hit = base.match(/(20\d{2})\s*[-._년\/\s]\s*(\d{1,2})\s*[-._월\/\s]\s*(\d{1,2})/);  /* 2025-01-11 · 2025년1월11일 */
    if (hit) { out = make(hit[2], hit[3]); if (out) return out; }
    hit = base.match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/);                /* 1월 11일 */
    if (hit) { out = make(hit[1], hit[2]); if (out) return out; }
    hit = base.match(/(?:^|[^0-9])(\d{2})[.\-_](\d{2})(?:[^0-9]|$)/);   /* 01.11 · 01-11 */
    if (hit) { out = make(hit[1], hit[2]); if (out) return out; }
    hit = base.match(/(?:^|[^0-9])(\d{2})(\d{2})(?:[^0-9]|$)/);         /* 0111 */
    if (hit) { out = make(hit[1], hit[2]); if (out) return out; }
    hit = base.match(/(?:^|[^0-9])(\d{1,2})[.\-_](\d{1,2})(?:[^0-9]|$)/);  /* 1.11 */
    if (hit) { out = make(hit[1], hit[2]); if (out) return out; }
    return null;
  }

  /* 하루에 사진 하나 담기 (여러 장 넣기에서도 씁니다) */
  function addPhotoToDay(mm, file, name) {
    return shrinkImage(file, 1400, 0.8).then(function (out) {
      var bid = book().id, b = null;
      state.books.forEach(function (x) { if (x.id === bid) b = x; });
      if (!b) return null;
      if (!b.days[mm]) b.days[mm] = { prayer: '', verse: '', photos: [] };
      if (!b.days[mm].photos) b.days[mm].photos = [];
      b.days[mm].upd = Date.now();
      var ref = { at: Date.now(), name: name || '' };
      var id = newId();
      if (idbBroken) {
        ref.data = out.dataUrl;
        b.days[mm].photos.push(ref);
        return ref;
      }
      ref.pid = id;
      b.days[mm].photos.push(ref);
      return photoPut({ id: id, dataUrl: out.dataUrl, name: ref.name, at: ref.at, w: out.w, h: out.h })
        .catch(function () { ref.pid = null; ref.data = out.dataUrl; })
        .then(function () { return ref; });
    });
  }

  var IMG_RE = /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i;

  function batchPhotosSheet() {
    if (!isAdmin()) { toast('사진은 관리자만 넣을 수 있어요.'); return; }
    var items = [];              /* {name, file, mmdd} */
    var firstMm = null;
    var html =
      '<p class="sIntro">사진 여러 장이나 <b>.zip 압축파일</b>을 한 번에 담습니다.<br>' +
      '파일 이름에 <b>0111 · 01.11 · 1월11일</b> 같은 날짜가 있으면 그 날로, ' +
      '없으면 <b>아래 시작 날짜부터 하루씩</b> 차례로 들어갑니다.</p>' +
      '<div class="fld"><label for="bpStart">날짜가 없는 사진은 이 날부터</label>' +
      '<input type="text" id="bpStart" inputmode="numeric" maxlength="5" value="' + esc(cur.mmdd || '01.01') + '" placeholder="01.01">' +
      '<div class="hint">예) 01.01 → 1월 1일부터 1월 2일, 3일 … 차례대로</div></div>' +
      '<div class="sActions"><button class="btn line" type="button" id="bpImg">🖼 사진 여러 장 고르기</button>' +
      '<button class="btn line" type="button" id="bpZip">🗜 압축파일(.zip)</button></div>' +
      '<div id="bpList" style="margin-top:10px"></div>' +
      '<div id="bpMsg" class="hint" style="margin-top:8px"></div>' +
      '<div class="sActions"><button class="btn ghost" type="button" data-close="1">닫기</button>' +
      '<button class="btn primary" type="button" id="bpGo" disabled>넣기</button></div>';

    openSheet('사진 여러 장 · 압축파일 넣기', html, function (body) {
      var startEl = body.querySelector('#bpStart');
      var listEl = body.querySelector('#bpList');
      var msgEl = body.querySelector('#bpMsg');
      var goBtn = body.querySelector('#bpGo');
      var busy = false;

      function startMmdd() {
        var v = String(startEl.value || '').trim().replace(/[-_/]/g, '.').replace(/\.+$/, '');
        var m = v.match(/^(\d{1,2})\.(\d{1,2})$/);
        if (!m) return null;
        var mm = +m[1], dd = +m[2];
        if (!(mm >= 1 && mm <= 12) || !(dd >= 1 && dd <= daysInMonth(T.y, mm))) return null;
        return pad2(mm) + '.' + pad2(dd);
      }

      /* 이름의 날짜 → 없으면 시작 날짜부터 하루씩 */
      function plan() {
        var start = startMmdd();
        var idx = start ? dayIndex(start) : -1;
        return items.map(function (it) {
          var mm = it.mmdd;
          if (!mm) {
            if (idx < 0 || idx > 364) { mm = ''; }
            else { mm = mmddAt(idx); idx++; }
          }
          return { it: it, mm: mm };
        });
      }

      function paint() {
        var rows = plan();
        var dated = 0, seq = 0, over = 0;
        rows.forEach(function (r) { if (r.it.mmdd) dated++; else if (r.mm) seq++; else over++; });
        firstMm = (rows.filter(function (r) { return !!r.mm; })[0] || {}).mm || null;
        if (!items.length) {
          listEl.innerHTML = '<p class="sIntro" style="margin:0">아직 고른 사진이 없습니다.</p>';
          goBtn.disabled = true;
          return;
        }
        var head = '<b>사진 ' + items.length + '장</b> · 이름의 날짜 ' + dated + '장 · 시작 날짜부터 ' + seq + '장' +
          (over ? '<br><span style="color:#b4442c">12월 31일을 넘어 ' + over + '장은 빠집니다</span>' : '') +
          (startMmdd() ? '' : '<br><span style="color:#b4442c">시작 날짜를 01.01 처럼 적어 주세요</span>');
        var lines = rows.slice(0, 8).map(function (r) {
          return '<div class="impRow"><span>' + esc(r.it.name) + '</span><b>' + (r.mm || '—') + '</b></div>';
        }).join('');
        listEl.innerHTML = '<div class="impList">' + head + '<div style="height:6px"></div>' + lines +
          (rows.length > 8 ? '<div class="hint">…외 ' + (rows.length - 8) + '장</div>' : '') + '</div>';
        goBtn.disabled = busy || !rows.some(function (r) { return !!r.mm; });
      }

      /* 고른 사진 더하기 */
      function addImages(files) {
        var list = Array.prototype.slice.call(files || []);
        var skipped = 0;
        list.forEach(function (f) {
          var nm = f.name || '';
          if (IMG_RE.test(nm) || /^image\//.test(f.type || '')) {
            items.push({ name: nm, file: f, mmdd: mmddFromName(nm) });
          } else { skipped++; }
        });
        msgEl.textContent = skipped ? '사진이 아닌 파일 ' + skipped + '개는 건너뛰었어요.' : '';
        paint();
      }

      /* 압축파일 풀어서 사진만 더하기 */
      function addZip(files) {
        if (!window.JSZip) { msgEl.textContent = '압축을 풀 준비(JSZip)가 없어요. 사진을 그대로 골라 주세요.'; return; }
        var list = Array.prototype.slice.call(files || []);
        if (!list.length) return;
        var bad = 0;
        msgEl.textContent = '압축을 푸는 중…';
        var chain = Promise.resolve();
        list.forEach(function (z) {
          chain = chain.then(function () {
            return window.JSZip.loadAsync(z).then(function (zip) {
              var names = Object.keys(zip.files).filter(function (n) {
                var e = zip.files[n];
                return e && !e.dir && IMG_RE.test(n) && !/(^|\/)__MACOSX\//.test(n);
              });
              var c2 = Promise.resolve();
              names.forEach(function (n) {
                c2 = c2.then(function () {
                  return zip.files[n].async('blob').then(function (blob) {
                    var short = n.split('/').pop();
                    items.push({ name: short, file: blob, mmdd: mmddFromName(short) });
                  }, function () { bad++; });
                });
              });
              return c2;
            }, function () { bad++; });
          });
        });
        chain.then(function () {
          msgEl.textContent = bad ? (bad + '개는 풀지 못했어요.') : '';
          paint();
        });
      }

      var imgIn = document.createElement('input');
      imgIn.type = 'file'; imgIn.accept = 'image/*'; imgIn.multiple = true;
      imgIn.style.position = 'fixed'; imgIn.style.left = '-9999px';
      imgIn.addEventListener('change', function () {
        var fs = Array.prototype.slice.call(imgIn.files || []);
        imgIn.value = '';
        addImages(fs);
      });
      body.appendChild(imgIn);

      var zipIn = document.createElement('input');
      zipIn.type = 'file'; zipIn.multiple = true;
      zipIn.accept = '.zip,application/zip,application/x-zip-compressed,application/octet-stream';
      zipIn.style.position = 'fixed'; zipIn.style.left = '-9999px';
      zipIn.addEventListener('change', function () {
        var fs = Array.prototype.slice.call(zipIn.files || []);
        zipIn.value = '';
        addZip(fs);
      });
      body.appendChild(zipIn);

      body.querySelector('#bpImg').addEventListener('click', function () { if (!busy) imgIn.click(); });
      body.querySelector('#bpZip').addEventListener('click', function () { if (!busy) zipIn.click(); });
      startEl.addEventListener('input', paint);

      goBtn.addEventListener('click', function () {
        var rows = plan().filter(function (r) { return !!r.mm; });
        if (!rows.length) return;
        busy = true; paint();
        goBtn.textContent = '넣는 중…';
        var n = 0, fail = 0;
        var chain = Promise.resolve();
        rows.forEach(function (r, i) {
          chain = chain.then(function () {
            return addPhotoToDay(r.mm, r.it.file, r.it.name).then(function () {
              n++;
            }, function () {
              fail++;
            }).then(function () {
              msgEl.textContent = (i + 1) + '/' + rows.length + '장 넣는 중…';
              if ((i + 1) % 20 === 0) save();
            });
          });
        });
        chain.then(function () {
          save();
          busy = false;
          goBtn.textContent = '넣기';
          renderShelf();
          if (cur.view === 'read') renderRead();
          if (window.P365Sync) window.P365Sync.soon(300);
          toast(n + '장을 담았어요' + (fail ? ' (담지 못한 사진 ' + fail + '장)' : ''));
          closeSheet();
          if (firstMm) { try { go('read', { mmdd: firstMm }); } catch (e) { } }
          renderRead();
        });
      });

      paint();
    });
  }

  /* ── 사진 크게 보기 ────────────────────────────────────────────── */
  var viewer = $('#viewer'), viewerImg = $('#viewerImg'), viewerCap = $('#viewerCap');
  function openViewer(src, cap) {
    if (!src) return;
    viewerImg.src = src;
    viewerCap.textContent = cap || '';
    viewer.hidden = false;
    document.body.style.overflow = 'hidden';
  }
  function closeViewer() {
    viewer.hidden = true;
    viewerImg.removeAttribute('src');
    document.body.style.overflow = '';
  }
  $('#viewerClose').addEventListener('click', closeViewer);
  viewer.addEventListener('click', function (e) { if (e.target === viewer) closeViewer(); });

  /* ── 읽음 표시 (내 이름으로 한 줄 — 연도·날짜별) ──────────────────── */
  btnRead.addEventListener('click', function () {
    if (isFuture(cur.mmdd)) return;
    var u = me();
    if (!u) { toast('로그인한 뒤에 읽음 표시를 할 수 있어요.'); return; }
    var bid = book().id, key = readKey(cur.mmdd);
    var rb = readByMap(bid);
    var map = rb[key] || (rb[key] = {});
    if (map[u.id]) {
      delete map[u.id];
      if (!Object.keys(map).length) delete rb[key];
      if (!Object.keys(readersOn(cur.mmdd)).length) delete readMap()[key];
      toast('읽음 표시를 풀었어요.');
    } else {
      map[u.id] = Date.now();
      readMap()[key] = 1;
      toast('읽음으로 표시했어요. 수고했어요!');
    }
    save();
    renderRead();
  });

  prevDay.addEventListener('click', function () {
    var i = dayIndex(cur.mmdd) - 1;
    if (i < 0) return;
    go('read', { mmdd: mmddAt(i) });
  });
  nextDay.addEventListener('click', function () {
    var i = dayIndex(cur.mmdd) + 1;
    if (i > 365) return;
    if (isFuture(mmddAt(i))) { toast('아직 오지 않은 날이에요.'); return; }
    go('read', { mmdd: mmddAt(i) });
  });
  $('#btnToday').addEventListener('click', function () { go('read', { mmdd: T.mmdd, year: T.y }); });
  $('#bookPick').addEventListener('click', function () { go('shelf'); });
  $('#btnBell').addEventListener('click', notifSheet);
  $('#btnUser').addEventListener('click', userSheet);
  if (btnWho) btnWho.addEventListener('click', function () { whoSheet(cur.mmdd); });
  var btnWhoToday = $('#btnWhoToday');
  if (btnWhoToday) btnWhoToday.addEventListener('click', function () {
    if (cur.year !== T.y) setYear(T.y, true);
    whoSheet(T.mmdd);
  });
  /* 빈 화면의 '오늘로/01.01부터' — 연도도 오늘 해로 돌아갑니다 */
  emptyFirst.addEventListener('click', function (e) {
    var mm = parseMmdd(String(emptyFirst.getAttribute('href') || '').replace('#read/', ''));
    if (!mm) return;
    e.preventDefault();
    if (cur.year !== T.y) setYear(T.y, true);
    go('read', { mmdd: mm });
  });
  $('#btnMembers').addEventListener('click', function () {
    if (window.P365Auth) window.P365Auth.openMembers();
  });
  $('#btnSync').addEventListener('click', function () {
    if (window.P365Sync) window.P365Sync.openSettings();
  });

  /* 손가락으로 한 장 넘기기 */
  (function swipe() {
    var x0 = null, y0 = null, t0 = 0;
    pageCard.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) { x0 = null; return; }
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now();
    }, { passive: true });
    pageCard.addEventListener('touchend', function (e) {
      if (x0 === null) return;
      var t = e.changedTouches[0];
      var dx = t.clientX - x0, dy = t.clientY - y0;
      x0 = null;
      if (Date.now() - t0 > 800) return;
      if (Math.abs(dx) < 55 || Math.abs(dy) > Math.abs(dx) * 0.8) return;
      if (dx < 0) { if (!nextDay.disabled) nextDay.click(); }
      else { if (!prevDay.disabled) prevDay.click(); }
    }, { passive: true });
  })();

  /* ── 묵상 나눔 ─────────────────────────────────────────────────── */
  function renderComments(locked) {
    var box = $('.cmts');
    if (locked) { box.hidden = true; return; }
    box.hidden = false;
    var u = me();
    var list = commentsOf(cur.mmdd);
    cCount.textContent = String(list.length);
    cSaved.textContent = '';
    var lr = u ? (((state.lastReadAt[u.id] || {})[book().id] || {})[readKey(cur.mmdd)] || 0) : 0;
    if (!list.length) {
      cList.innerHTML = '<p class="cEmpty">아직 나눈 글이 없어요. 오늘 기도 후 느낀 마음을 남겨 보세요.</p>';
    } else {
      cList.innerHTML = list.map(function (c) {
        var mine = !!(u && c.uid === u.id);
        var canEdit = mine || isAdmin();
        var isNew = !!(u && !mine && c.at > lr);
        return '<div class="cmt' + (mine ? ' own' : '') + (isNew ? ' isnew' : '') + '" data-cid="' + esc(c.id) + '">' +
          '<div class="cmtTop"><span class="whoChip">' + esc(c.who || '나') + '</span>' +
          (isNew ? '<span class="newTag">새 나눔</span>' : '') +
          '<span class="cmtTime">' + esc(fmtWhen(c.at)) + (c.editedAt ? ' · 고침' : '') + '</span>' +
          (canEdit ? '<span class="cmtAct"><button type="button" data-act="edit">수정</button>' +
            '<button type="button" data-act="del">삭제</button></span>' : '') + '</div>' +
          '<div class="cmtText">' + esc(c.text) + '</div></div>';
      }).join('');
    }
    if (cMeChip) cMeChip.textContent = u ? u.name : '나';
  }

  cList.addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-act]');
    if (!btn) return;
    var item = btn.closest('.cmt');
    var id = item.getAttribute('data-cid');
    var list = state.comments[cmtKey(cur.mmdd)] || [];
    var c = null;
    list.forEach(function (x) { if (x.id === id) c = x; });
    if (!c) return;
    var u = me();
    if (!(u && (c.uid === u.id || isAdmin()))) { toast('내가 쓴 나눔만 고칠 수 있어요.'); return; }
    if (btn.getAttribute('data-act') === 'del') {
      if (!confirm('이 나눔을 지울까요?')) return;
      var i = list.indexOf(c);
      list.splice(i, 1);
      state.cdel[c.id] = Date.now();   /* 다른 기기에서도 지워지도록 */
      if (!list.length) delete state.comments[cmtKey(cur.mmdd)];
      save(); renderRead(); toast('나눔을 지웠어요.');
    } else {
      editComment(c);
    }
  });

  function editComment(c) {
    openSheet('나눔 고치기',
      '<div class="fld"><label>쓴 사람</label><div class="rowline"><span class="whoChip">' + esc(c.who || '나') + '</span>' +
      '<span class="cWhoHint">글쓴이 아이디로 남습니다</span></div></div>' +
      '<div class="fld"><label for="edText">내용</label><textarea id="edText">' + esc(c.text) + '</textarea></div>' +
      '<div class="sActions"><button class="btn ghost" type="button" data-close="1">취소</button><button class="btn primary" type="button" id="edSave">저장</button></div>',
      function (body) {
        $('#edText', body).focus();
        $('#edSave', body).addEventListener('click', function () {
          var t = $('#edText', body).value.trim();
          if (!t) { toast('내용을 적어 주세요.'); return; }
          c.text = t;
          c.at = c.at || Date.now();
          c.editedAt = Date.now();
          save(); closeSheet(); renderRead(); toast('고쳤어요.');
        });
      });
  }

  $('#cSave').addEventListener('click', function () {
    var u = me();
    if (!u) { toast('로그인한 뒤에 나눔을 남길 수 있어요.'); return; }
    var t = cText.value.trim();
    if (!t) { cText.focus(); toast('나눌 내용을 적어 주세요.'); return; }
    var key = cmtKey(cur.mmdd);
    if (!state.comments[key]) state.comments[key] = [];
    state.comments[key].push({
      id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      uid: u.id, who: u.name, text: t, at: Date.now()
    });
    save();
    cText.value = '';
    renderRead();
    cSaved.textContent = '저장했어요 ✓';
    toast(u.name + '님의 나눔을 남겼어요.');
  });

  /* ── 달력 ──────────────────────────────────────────────────────── */
  var calGrid = $('#calGrid'), monthChips = $('#monthChips');

  function renderCal() {
    var y = cur.year, m = cur.month;
    var contentN = 0, readN = 0, unreadN = 0;
    for (var d = 1; d <= daysInMonth(y, m); d++) {
      var mm = pad2(m) + '.' + pad2(d);
      if (hasContent(dayData(mm))) contentN++;
      if (isRead(mm)) readN++;
      unreadN += unreadOn(book().id, mm);
    }
    $('#calTitle').textContent = y + '년 ' + m + '월';
    $('#calSub').textContent = '기도 ' + contentN + '일 · 읽음 ' + readN + '일' + (unreadN ? ' · 새 나눔 ' + unreadN : '');
    $('#calTodayDate').textContent = T.mmdd;

    /* 월 칩 */
    monthChips.innerHTML = '';
    for (var i = 1; i <= 12; i++) {
      var any = false;
      for (var dd = 1; dd <= daysInMonth(y, i) && !any; dd++) {
        if (hasContent(dayData(pad2(i) + '.' + pad2(dd)))) any = true;
      }
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'mchip' + (i === m ? ' on' : '') + (any ? ' has' : '');
      b.textContent = i + '월';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', i === m ? 'true' : 'false');
      b.addEventListener('click', function (mm2) { return function () { cur.month = mm2; renderCal(); }; }(i));
      monthChips.appendChild(b);
    }

    /* 날짜 칸 */
    calGrid.innerHTML = '';
    var firstDow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    for (var k = 0; k < firstDow; k++) {
      var sp = document.createElement('span');
      sp.className = 'cell';
      sp.style.visibility = 'hidden';
      calGrid.appendChild(sp);
    }
    for (var day = 1; day <= daysInMonth(y, m); day++) {
      var mmdd = pad2(m) + '.' + pad2(day);
      var locked = isFuture(mmdd);
      var has = hasContent(dayData(mmdd));
      var read = isRead(mmdd);
      var cn = commentsOf(mmdd).length;
      var pn = photoCountOf(dayData(mmdd));
      var un = locked ? 0 : unreadOn(book().id, mmdd);
      var people = locked ? 0 : unreadPeopleOn(mmdd);
      var total = memberCount();

      var el;
      if (locked) {
        el = document.createElement('button');
        el.type = 'button';
      } else {
        el = document.createElement('a');
        el.href = '#read/' + mmdd;
      }
      el.className = 'cell' + (has ? ' has' : '') + (locked ? ' locked' : '') +
        (mmdd === T.mmdd ? ' today' : '') + (read && !locked ? ' read' : '') + (has || locked ? '' : ' empty-dot');
      el.setAttribute('data-mm', mmdd);
      el.setAttribute('aria-label',
        m + '월 ' + day + '일' + (locked ? ' (아직 오지 않은 날)' : has ? (read ? ' · 읽음' : ' · 기도문 있음') : ' · 기도문 없음') +
        (un ? ' · 안 읽은 나눔 ' + un + '개' : '') +
        (!locked && total ? ' · 아직 안 읽은 사람 ' + people + '명 / 총 ' + total + '명' : ''));

      var marks = '';
      if (un) marks += '<span class="nbadge ncell" title="안 읽은 나눔 ' + un + '개">' + (un > 99 ? '99+' : un) + '</span>';
      if (read && !locked) marks += '<span class="mk-read" title="읽음">✓</span>';
      if (cn && !un) marks += '<span class="mk-cm" title="나눔 ' + cn + '">💬' + (cn > 1 ? cn : '') + '</span>';
      if (pn) marks += '<span class="mk-ph" title="사진 ' + pn + '">📷</span>';
      var ucount = (!locked && total)
        ? '<span class="ucount' + (people === 0 ? ' done' : '') + '" title="아직 안 읽은 사람 ' + people + '명 / 총 ' + total + '명">' + people + '/' + total + '</span>'
        : '';
      el.innerHTML = '<span class="dnum">' + day + '</span>' + (locked ? '<span class="lk" aria-hidden="true">🔒</span>' : '') +
        '<span class="marks">' + marks + '</span>' + ucount;

      if (locked) {
        el.addEventListener('click', function (mm2, d2) {
          return function () { toast('아직 오지 않은 날이에요 (' + (+mm2.split('.')[0]) + '월 ' + (+mm2.split('.')[1]) + '일에 열려요)'); };
        }(mmdd, day));
      }
      calGrid.appendChild(el);
    }
    renderBadges();
  }

  $('#calPrev').addEventListener('click', function () { if (cur.month > 1) { cur.month--; renderCal(); } });
  $('#calNext').addEventListener('click', function () { if (cur.month < 12) { cur.month++; renderCal(); } });
  $('#calToday').addEventListener('click', function () { go('read', { mmdd: T.mmdd, year: T.y }); });

  /* ── 책장 ──────────────────────────────────────────────────────── */
  function renderShelf() {
    var list = $('#shelfList');
    var admin = isAdmin();
    list.innerHTML = '';
    state.books.forEach(function (b) {
      var theme = THEMES[b.theme] || THEMES.plum;
      var n = progressCountOf(b, cur.year);
      var pct = Math.round(n / 365 * 100);
      var card = document.createElement('article');
      card.className = 'book' + (b.id === state.currentBook ? ' cur' : '');
      card.style.setProperty('--c1', theme.accent);
      card.style.setProperty('--c2', theme.accent2);
      var un = unreadBook(b.id);
      card.innerHTML =
        '<div class="cover" aria-hidden="true">' + esc(b.short || b.title) + '</div>' +
        '<div class="bMain">' +
        '<div class="bRow"><b>' + esc(b.title) + '</b>' + (b.id === state.currentBook ? '<span class="curTag">읽는 중</span>' : '') +
        (un ? '<span class="nbadge" title="안 읽은 나눔 ' + un + '개">' + (un > 99 ? '99+' : un) + '</span>' : '') + '</div>' +
        '<div class="bMeta">' + esc([b.author, b.publisher].filter(Boolean).join(' · ') || '지은이 미정') +
        ' · 기도 ' + filledCount(b) + '일' + photoTotal(b) + '</div>' +
        (b.desc ? '<div class="bDesc">' + esc(b.desc) + '</div>' : '') +
        '<div class="bBar"><div class="bar"><i style="width:' + Math.min(100, pct) + '%"></i></div><small>' + n + '/365</small></div>' +
        '<div class="bAct">' +
        (b.id === state.currentBook ? '' : '<button type="button" data-pick="1">이 책 읽기</button>') +
        (admin ? '<button type="button" data-edit="1" class="' + (b.id === state.currentBook ? 'on' : '') + '">책 정보 고치기</button>' +
          '<button type="button" data-bulk="1">내용 채우기</button>' : '') +
        (admin && state.books.length > 1 ? '<button type="button" data-del="1" class="del">지우기</button>' : '') +
        '</div></div>';
      card.querySelector('[data-pick]') && card.querySelector('[data-pick]').addEventListener('click', function () {
        state.currentBook = b.id; save();
        toast('「' + (b.short || b.title) + '」로 바꿨어요.');
        go('read', { mmdd: T.mmdd }); renderShelf();
      });
      card.querySelector('[data-edit]') && card.querySelector('[data-edit]').addEventListener('click', function () {
        if (!isAdmin()) { toast('책 정보는 관리자만 고칠 수 있어요.'); return; }
        bookForm(b);
      });
      card.querySelector('[data-bulk]') && card.querySelector('[data-bulk]').addEventListener('click', function () {
        if (!isAdmin()) { toast('내용 채우기는 관리자만 쓸 수 있어요.'); return; }
        bulkSheet(b);
      });
      var delBtn = card.querySelector('[data-del]');
      if (delBtn) delBtn.addEventListener('click', function () {
        if (!confirm('「' + b.title + '」을(를) 책장에서 지울까요?\n이 책자의 읽음 표시와 나눔도 함께 지워집니다.')) return;
        state.books = state.books.filter(function (x) { return x.id !== b.id; });
        delete state.reads[b.id];
        delete state.readBy[b.id];
        Object.keys(state.comments).forEach(function (k) { if (k.indexOf(b.id + '|') === 0) delete state.comments[k]; });
        if (state.currentBook === b.id) state.currentBook = state.books[0].id;
        save(); renderShelf(); toast('책자를 지웠어요.');
      });
      list.appendChild(card);
    });
    var bb = book();
    $('#albumSub').textContent = '책자 사진 ' + bundledCount(bb) + '장 · 내가 담은 사진 ' + userPhotoCount(bb) + '장';
    var note = $('.shelfNote');
    if (note) {
      note.textContent = admin
        ? '책자를 골라 읽고, 날짜별 기도문과 사진을 채워 넣을 수 있어요.'
        : '책자를 골라 오늘의 기도를 읽어 보세요.';
    }
    var saveNote = $('.saveNote');
    if (saveNote) {
      saveNote.textContent = admin
        ? '이 기기에 자동 저장됩니다. 앱을 닫아도 남아 있고, 백업 파일로 다른 기기에서도 이어 볼 수 있어요.'
        : '이 기기에 자동 저장됩니다. 앱을 닫아도 남아 있어요.';
    }
    renderBadges();
  }

  function progressCountOf(b, y) {
    var r = state.reads[b.id] || {};
    var pre = (y || activeYear()) + '-', n = 0;
    Object.keys(r).forEach(function (k) { if (k.indexOf(pre) === 0 && r[k]) n++; });
    return n;
  }
  function bundledCount(b) {
    return Object.keys(b.days).filter(function (k) { return !!b.days[k].photo; }).length;
  }
  function userPhotoCount(b) {
    var n = 0;
    Object.keys(b.days).forEach(function (k) { n += (b.days[k].photos || []).length; });
    return n;
  }
  function photoTotal(b) {
    var n = userPhotoCount(b) + bundledCount(b);
    return n ? ' · 사진 ' + n + '장' : '';
  }

  /* ── 새로 온 나눔 (알림) ─────────────────────────────────────── */
  function notifList() {
    var u = me(), out = [];
    if (!u) return out;
    state.books.forEach(function (b) {
      var dates = {};
      Object.keys(state.comments).forEach(function (k) {
        if (k.indexOf(b.id + '|') !== 0) return;
        var p = parseCkey(k);
        if (!p) return;
        var n = unreadOn(b.id, p.mmdd, u.id, p.y);
        if (n > 0) dates[p.iso] = { mm: p.mmdd, y: p.y, n: n };
      });
      Object.keys(dates).sort().reverse().forEach(function (iso) {
        var d = dates[iso];
        var list = (state.comments[b.id + '|' + iso] || []).filter(notDeleted);
        var last = list[list.length - 1] || {};
        out.push({ bid: b.id, book: b.short || b.title, mm: d.mm, y: d.y, n: d.n, who: last.who || '', text: last.text || '', at: last.at || 0 });
      });
    });
    out.sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
    return out;
  }

  function notifSheet() {
    var rows = notifList();
    var remBtn = '<div class="sActions" style="margin-top:12px"><button class="btn line" type="button" id="notifRem">⏰ 매일 오늘의 기도 알림</button></div>';
    function mountRem(body) {
      var b = $('#notifRem', body);
      if (b) b.addEventListener('click', function () {
        closeSheet();
        if (window.P365Notify) window.P365Notify.openSheet();
      });
    }
    if (!rows.length) {
      openSheet('새로 온 나눔',
        '<p class="sIntro">지금은 새로 온 나눔이 없어요.<br>남편·아내가 나눔을 남기면 이 자리에 카톡처럼 숫자로 알려 드립니다.</p>' + remBtn,
        mountRem);
      return;
    }
    var html = '<p class="sIntro">아직 읽지 않은 나눔 <b>' + unreadTotal() + '개</b>가 있어요. 날짜를 누르면 그 날 기도로 갑니다.</p>' +
      '<div class="nlist">' + rows.map(function (r) {
        return '<button class="nrow" type="button" data-bid="' + esc(r.bid) + '" data-mm="' + esc(r.mm) + '" data-y="' + r.y + '">' +
          '<span class="nd">' + esc(r.mm) + '</span>' +
          '<span class="nb"><b>' + esc(r.who || '가족') + ' · ' + esc(r.book) + '</b><small>' + esc((r.text || '').slice(0, 40)) + '</small></span>' +
          '<span class="ncount"><span class="nbadge">' + (r.n > 99 ? '99+' : r.n) + '</span></span></button>';
      }).join('') + '</div>' +
      '<div class="sActions"><button class="btn ghost" type="button" data-close="1">닫기</button>' +
      '<button class="btn primary" type="button" id="notifAll">모두 읽음</button></div>' + remBtn;
    openSheet('새로 온 나눔', html, function (body) {
      $$('.nrow', body).forEach(function (el) {
        el.addEventListener('click', function () {
          var bid = el.getAttribute('data-bid'), mm = el.getAttribute('data-mm'), yy = +el.getAttribute('data-y');
          if (bid !== state.currentBook) { state.currentBook = bid; save(); }
          closeSheet();
          go('read', { mmdd: mm, year: yy || T.y });
          renderShelf();
        });
      });
      $('#notifAll', body).addEventListener('click', function () {
        markAllRead();
        closeSheet();
        renderRead(); renderCal(); renderShelf();
        toast('모두 읽음으로 했어요.');
      });
      mountRem(body);
    });
  }

  /* ── 관리자 전용: 그날 누가 읽었나 · 기간별(일·월·분기·반기·연도) 집계 ── */
  function fmtStamp(ts) {
    if (!ts) return '';
    return fmtWhen(ts).replace(/^\d{4}\./, '');
  }
  /* 기간 탭 · 고른 기간은 시트를 닫아도 이 기기에서 그대로 기억합니다 */
  var WHO_TABS = [
    { k: 'day', n: '일별' }, { k: 'month', n: '월별' }, { k: 'quarter', n: '분기별' },
    { k: 'half', n: '반기별' }, { k: 'year', n: '연도별' }
  ];
  var whoState = { mode: 'day', day: '', year: 0, month: 1, quarter: 1, half: 1, sort: 'down' };

  function whoMembers() {
    return (state.accounts || []).filter(function (a) { return a && !a.deleted; })
      .sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
  }
  function mmddOfIso(iso) { return iso.slice(5, 7) + '.' + iso.slice(8, 10); }
  function dowOfIso(iso) { return new Date(iso + 'T00:00:00Z').getUTCDay(); }
  function moveIso(iso, delta) {
    var dt = new Date(iso + 'T00:00:00Z');
    dt.setUTCDate(dt.getUTCDate() + delta);
    return dt.toISOString().slice(0, 10);
  }

  /* 기간의 날짜 목록(mmdd) — 월·분기·반기·연도 */
  function periodDays(mode, y, month, quarter, half) {
    var fromM = 1, toM = 12;
    if (mode === 'month') { fromM = toM = month; }
    else if (mode === 'quarter') { fromM = (quarter - 1) * 3 + 1; toM = fromM + 2; }
    else if (mode === 'half') { fromM = (half === 1) ? 1 : 7; toM = fromM + 5; }
    var out = [];
    for (var m = fromM; m <= toM; m++) {
      var dim = daysInMonth(y, m);
      for (var d = 1; d <= dim; d++) out.push(pad2(m) + '.' + pad2(d));
    }
    return { days: out, fromM: fromM, toM: toM };
  }
  function periodTitle(mode, y, fromM, toM) {
    if (mode === 'month') return y + '년 ' + fromM + '월';
    if (mode === 'quarter') return y + '년 ' + (Math.floor((fromM - 1) / 3) + 1) + '분기 (' + fromM + '~' + toM + '월)';
    if (mode === 'half') return y + '년 ' + (fromM === 1 ? '상반기' : '하반기') + ' (' + fromM + '~' + toM + '월)';
    return y + '년 한 해';
  }
  function periodTag(mode, y, fromM) {
    if (mode === 'month') return y + '-' + pad2(fromM);
    if (mode === 'quarter') return y + '-Q' + (Math.floor((fromM - 1) / 3) + 1);
    if (mode === 'half') return y + '-H' + (fromM === 1 ? 1 : 2);
    return String(y);
  }

  /* 기간 집계 — 아직 오지 않은 날은 빼고, 그중 기도문이 있는 날을 분모로 셉니다.
     (책자에 기도문이 없는 날은 읽을 것이 없어 분모에서 빼고, 화면에 그 수를 함께 적습니다) */
  function periodStats(mode, y, month, quarter, half) {
    var pd = periodDays(mode, y, month, quarter, half);
    var bid = book().id;
    var rb = state.readBy[bid] || {};
    var open = 0, targets = [];
    pd.days.forEach(function (mmdd) {
      var iso = y + '-' + mmdd.replace('.', '-');
      if (iso > T.iso) return;
      open++;
      if (hasContent(dayData(mmdd))) targets.push(iso);
    });
    var members = whoMembers();
    var rows = members.map(function (a) {
      var r = 0, v = 0;
      targets.forEach(function (iso) {
        if (rb[iso] && rb[iso][a.id]) r++;
        if (state.visits[iso] && state.visits[iso][a.id]) v++;
      });
      return {
        id: a.id, name: a.name, read: r, visit: v,
        rate: targets.length ? Math.round(r / targets.length * 100) : 0,
        vrate: targets.length ? Math.round(v / targets.length * 100) : 0
      };
    });
    var perfect = 0, joined = 0, sum = 0;
    rows.forEach(function (x) {
      if (targets.length && x.read >= targets.length) perfect++;
      if (x.read > 0) joined++;
      sum += x.rate;
    });
    return {
      mode: mode, y: y, fromM: pd.fromM, toM: pd.toM,
      title: periodTitle(mode, y, pd.fromM, pd.toM),
      tag: periodTag(mode, y, pd.fromM),
      openDays: open, targetDays: targets.length,
      rows: rows, avg: rows.length ? Math.round(sum / rows.length) : 0,
      perfect: perfect, joined: joined, members: members.length
    };
  }

  function sortWhoRows(rows, sort) {
    var out = rows.slice();
    function nm(a, b) { return String(a.name).localeCompare(String(b.name), 'ko'); }
    if (sort === 'name') out.sort(nm);
    else if (sort === 'up') out.sort(function (a, b) { return (a.read - b.read) || nm(a, b); });
    else out.sort(function (a, b) { return (b.read - a.read) || nm(a, b); });
    return out;
  }

  function csvCell(v) {
    var s = String(v == null ? '' : v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function whoTabsHtml() {
    return '<div class="pTabs" role="tablist" aria-label="보는 기간">' + WHO_TABS.map(function (t) {
      var on = whoState.mode === t.k;
      return '<button class="pTab' + (on ? ' on' : '') + '" type="button" role="tab" aria-selected="' + (on ? 'true' : 'false') + '" data-mode="' + t.k + '">' + t.n + '</button>';
    }).join('') + '</div>';
  }

  /* ── 일별 — 그 하루의 읽은·안 읽은·입장·미입장 (원래 있던 화면) ───── */
  function whoDayHtml() {
    var iso = whoState.day;
    var y = +iso.slice(0, 4), mmdd = mmddOfIso(iso);
    var members = whoMembers();
    var rb = readersOn(mmdd, y);
    var vs = state.visits[iso] || {};
    var read = [], nread = [], visit = [], nvisit = [];
    members.forEach(function (a) {
      var t = rb[a.id] || 0;
      if (t) read.push({ name: a.name, at: t }); else nread.push(a.name);
      var v = vs[a.id];
      if (v) visit.push({ name: a.name, f: v.f || 0, l: v.l || 0, n: v.n || 0 });
      else nvisit.push(a.name);
    });
    read.sort(function (a, b) { return a.at - b.at; });
    visit.sort(function (a, b) { return (b.l || 0) - (a.l || 0); });

    function chips(list, cls) {
      if (!list.length) return '<p class="wempty">없어요.</p>';
      return '<div class="wchips">' + list.map(function (n) {
        return '<span class="wchip' + (cls ? ' ' + cls : '') + '">' + esc(n) + '</span>';
      }).join('') + '</div>';
    }
    function rows(list) {
      if (!list.length) return '<p class="wempty">없어요.</p>';
      return '<div class="wlist">' + list.map(function (r) {
        return '<div class="wrow"><span class="wav">' + esc(String(r.name).slice(0, 1)) + '</span>' +
          '<b>' + esc(r.name) + '</b>' +
          '<span class="wTime">' + (r.at != null ? fmtStamp(r.at) : fmtStamp(r.f) + (r.l && r.l - r.f > 60000 ? ' → ' + fmtStamp(r.l) : '') + (r.n > 1 ? ' · ' + r.n + '번' : '')) + '</span></div>';
      }).join('') + '</div>';
    }
    var nextIso = moveIso(iso, 1), canNext = nextIso <= T.iso;
    var nav = '<div class="pDayNav">' +
      '<button class="pNav" type="button" data-delta="-1" aria-label="이전 날">‹</button>' +
      '<div class="pDayT"><b>' + y + '년 ' + monthOf(mmdd) + '월 ' + dayOf(mmdd) + '일</b>' +
      '<small>' + DOW[dowOfIso(iso)] + '요일' + (iso === T.iso ? ' · 오늘' : '') + '</small></div>' +
      '<button class="pNav" type="button" data-delta="1"' + (canNext ? '' : ' disabled') + ' aria-label="다음 날">›</button>' +
      '</div>' +
      '<div class="pDayJump"><button class="pMini" type="button" data-today="1"' + (iso === T.iso ? ' disabled' : '') + '>오늘로</button></div>';

    return nav +
      (iso > T.iso ? '<p class="wNote" style="margin:0 1px 6px">아직 오지 않은 날이에요 — 그 날이 오면 여기에 쌓입니다.</p>' : '') +
      '<p class="sIntro">총 <b>' + members.length + '명</b> · ' +
      '읽음 <b>' + read.length + '</b>명 · 안 읽음 <b>' + nread.length + '</b>명 · ' +
      '입장 <b>' + visit.length + '</b>명 · 미입장 <b>' + nvisit.length + '</b>명</p>' +
      '<section class="wsec"><h4>✅ 읽은 사람 <span>' + read.length + '</span></h4>' + rows(read) + '</section>' +
      '<section class="wsec"><h4>⭕ 아직 안 읽은 사람 <span>' + nread.length + '</span></h4>' + chips(nread) + '</section>' +
      '<section class="wsec"><h4>🚪 그날 입장한 사람 <span>' + visit.length + '</span></h4>' + rows(visit) + '</section>' +
      '<section class="wsec"><h4>💤 아직 입장하지 않은 사람 <span>' + nvisit.length + '</span></h4>' + chips(nvisit) + '</section>' +
      '<p class="wNote">입장은 앱을 열어 이 날(또는 오늘) 화면을 본 순간에 기록됩니다.<br>' +
      '사람별 읽음 기록은 이 기능이 들어온 뒤부터 쌓입니다 — 그 전의 읽음 표시는 달력의 ✓로만 남아 있습니다.</p>';
  }

  /* ── 월별·분기별·반기별·연도별 — 회원별 읽음·입장 일수와 참여율 ───── */
  function whoPeriodHtml() {
    var st = whoState;
    var ps = periodStats(st.mode, st.year, st.month, st.quarter, st.half);

    /* 연도 고르기 */
    var years = [T.y, T.y + 1, ps.y].filter(function (v, i, arr) { return arr.indexOf(v) === i; }).sort();
    var yearHtml = '<div class="pSelRow"><span class="pLab">연도</span>' + years.map(function (yy) {
      return '<button class="pChip' + (yy === ps.y ? ' on' : '') + '" type="button" data-kind="year" data-val="' + yy + '">' + yearLabel(yy) + '</button>';
    }).join('') + '</div>';

    /* 기간 고르기 */
    var perHtml = '';
    if (st.mode === 'month') {
      perHtml = '<div class="pSelRow"><span class="pLab">달</span>' + (function () {
        var s = '';
        for (var m = 1; m <= 12; m++) {
          s += '<button class="pChip' + (m === ps.fromM ? ' on' : '') + '" type="button" data-kind="month" data-val="' + m + '">' + m + '월</button>';
        }
        return s;
      })() + '</div>';
    } else if (st.mode === 'quarter') {
      perHtml = '<div class="pSelRow"><span class="pLab">분기</span>' + (function () {
        var s = '';
        for (var q = 1; q <= 4; q++) {
          s += '<button class="pChip' + (q === Math.floor((ps.fromM - 1) / 3) + 1 ? ' on' : '') + '" type="button" data-kind="quarter" data-val="' + q + '">' + q + '분기</button>';
        }
        return s;
      })() + '</div>';
    } else if (st.mode === 'half') {
      perHtml = '<div class="pSelRow"><span class="pLab">반기</span>' +
        '<button class="pChip' + (ps.fromM === 1 ? ' on' : '') + '" type="button" data-kind="half" data-val="1">상반기</button>' +
        '<button class="pChip' + (ps.fromM === 7 ? ' on' : '') + '" type="button" data-kind="half" data-val="2">하반기</button></div>';
    }

    var sum = '<section class="pSum">' +
      '<div class="pSumTop"><b>' + ps.title + '</b>' +
      '<span class="pDays">대상 <b>' + ps.targetDays + '일</b> · 열린 날 ' + ps.openDays + '일</span></div>' +
      '<div class="pKpi">' +
      '<div><b>' + ps.avg + '%</b><span>평균 읽음률</span></div>' +
      '<div><b>' + ps.perfect + '명</b><span>100% 완주</span></div>' +
      '<div><b>' + ps.joined + '<small>/' + ps.members + '</small></b><span>참여 인원</span></div>' +
      '</div></section>';

    if (!ps.openDays) {
      return yearHtml + perHtml + sum +
        '<p class="wempty" style="padding:10px 2px">이 기간에는 아직 열린 날이 없어요. 그 날이 오면 여기에 쌓입니다.</p>' +
        '<p class="wNote">아직 오지 않은 날은 집계에서 뺍니다.</p>';
    }
    if (!ps.targetDays) {
      return yearHtml + perHtml + sum +
        '<p class="wempty" style="padding:10px 2px">열린 ' + ps.openDays + '일 가운데 기도문이 등록된 날이 아직 없어요.</p>' +
        '<p class="wNote">책자에 기도문이 있는 날만 분모로 셉니다.</p>';
    }

    var sorted = sortWhoRows(ps.rows, st.sort);
    var list = '<div class="pList">' + sorted.map(function (r) {
      var full = r.read >= ps.targetDays;
      return '<div class="pRow">' +
        '<span class="wav">' + esc(String(r.name).slice(0, 1)) + '</span>' +
        '<div class="pMid">' +
        '<div class="pName"><b>' + esc(r.name) + '</b>' +
        (full ? '<span class="pFull">100% 완주</span>' : '') +
        '<span class="pPct' + (full ? ' full' : '') + '">' + r.rate + '%</span></div>' +
        '<div class="pBar"><i style="width:' + Math.min(100, r.rate) + '%"></i></div>' +
        '<div class="pMeta">읽음 <b>' + r.read + '/' + ps.targetDays + '일</b> · 입장 ' + r.visit + '/' + ps.targetDays + '일' +
        (r.visit === 0 ? ' <span class="pZero">(입장 기록 없음)</span>' : '') + '</div>' +
        '</div></div>';
    }).join('') + '</div>';

    var tools = '<div class="pTools">' +
      '<div class="pSort" role="group" aria-label="정렬">' +
      '<button class="pSortBtn' + (st.sort === 'down' ? ' on' : '') + '" type="button" data-sort="down">읽음 많은 순</button>' +
      '<button class="pSortBtn' + (st.sort === 'up' ? ' on' : '') + '" type="button" data-sort="up">적은 순</button>' +
      '<button class="pSortBtn' + (st.sort === 'name' ? ' on' : '') + '" type="button" data-sort="name">이름순</button>' +
      '</div>' +
      '<button class="btn line sm pCsv" type="button" id="pCsv">⬇ CSV</button></div>';

    return yearHtml + perHtml + sum + tools + list +
      '<p class="wNote">분모는 <b>오늘까지 열린 날 가운데 책자에 기도문이 있는 날</b>입니다(지금 ' + ps.targetDays + '일). ' +
      '아직 오지 않은 날과 기도문이 없는 날은 빼고 셉니다.<br>' +
      '사람별 읽음 기록은 이 기능이 들어온 뒤부터 쌓입니다.</p>';
  }

  function renderWho() {
    if (!isAdmin()) { toast('관리자만 볼 수 있어요.'); return; }
    var html = whoTabsHtml() + (whoState.mode === 'day' ? whoDayHtml() : whoPeriodHtml()) +
      '<div class="sActions"><button class="btn ghost" type="button" data-close="1">닫기</button>' +
      '<button class="btn line" type="button" id="whoRefresh">새로 고침</button></div>';
    openSheet('읽음 · 입장 현황', html, mountWho);
  }

  function mountWho(body) {
    $$('.pTab', body).forEach(function (b) {
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-mode');
        if (!k || k === whoState.mode) return;
        whoState.mode = k;
        renderWho();
      });
    });
    $$('.pChip', body).forEach(function (b) {
      b.addEventListener('click', function () {
        var kind = b.getAttribute('data-kind'), val = +b.getAttribute('data-val');
        if (!kind || !val) return;
        if (kind === 'year') whoState.year = val;
        else if (kind === 'month') whoState.month = val;
        else if (kind === 'quarter') whoState.quarter = val;
        else if (kind === 'half') whoState.half = val;
        renderWho();
      });
    });
    $$('.pSortBtn', body).forEach(function (b) {
      b.addEventListener('click', function () {
        var s = b.getAttribute('data-sort');
        if (!s || s === whoState.sort) return;
        whoState.sort = s;
        renderWho();
      });
    });
    $$('.pNav', body).forEach(function (b) {
      b.addEventListener('click', function () {
        var d = +b.getAttribute('data-delta');
        var iso = moveIso(whoState.day, d);
        if (iso > T.iso) { toast('아직 오지 않은 날이에요.'); return; }
        whoState.day = iso;
        renderWho();
      });
    });
    var tj = $('[data-today]', body);
    if (tj) tj.addEventListener('click', function () {
      if (whoState.year !== T.y) whoState.year = T.y;
      whoState.day = T.iso;
      whoState.month = T.m; whoState.quarter = Math.ceil(T.m / 3); whoState.half = T.m <= 6 ? 1 : 2;
      renderWho();
    });
    var csv = $('#pCsv', body);
    if (csv) csv.addEventListener('click', whoCsv);
    var rf = $('#whoRefresh', body);
    if (rf) rf.addEventListener('click', function () {
      /* 다른 기기에서 읽은 기록은 시트에서 받아 옵니다 — 받은 뒤 다시 그립니다 */
      if (window.P365Sync && window.P365Sync.pullNow) {
        rf.textContent = '받는 중…';
        window.P365Sync.pullNow().then(function () { renderWho(); },
          function () { renderWho(); });
      } else {
        renderWho();
      }
    });
  }

  /* CSV — 엑셀에서 바로 열리게(BOM) 만듭니다. 앱에서는 다운로드/3040챌린지/ 에 저장됩니다. */
  function whoCsv() {
    if (!isAdmin()) return;
    var st = whoState;
    var ps = periodStats(st.mode, st.year, st.month, st.quarter, st.half);
    var rows = sortWhoRows(ps.rows, st.sort);
    var lines = [['기간', '이름', '읽음(일)', '대상(일)', '읽음률(%)', '입장(일)', '입장률(%)', '100%완주'].join(',')];
    rows.forEach(function (r) {
      var full = (ps.targetDays > 0 && r.read >= ps.targetDays);
      lines.push([ps.tag, r.name, r.read, ps.targetDays, r.rate, r.visit, r.vrate, full ? '예' : ''].map(csvCell).join(','));
    });
    lines.push(['합계', '전체 ' + ps.members + '명', '', ps.targetDays, '평균 ' + ps.avg + '%', '', '', '완주 ' + ps.perfect + '명'].map(csvCell).join(','));
    var text = '\ufeff' + lines.join('\r\n') + '\r\n';
    var fname = '3040챌린지-읽음현황-' + ps.tag + '.csv';
    var saved = false;
    try {
      var blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = fname;
      a.style.position = 'absolute';
      a.style.left = '-9999px';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () {
        try { document.body.removeChild(a); } catch (e) { }
        try { URL.revokeObjectURL(url); } catch (e) { }
      }, 5000);
      saved = true;
    } catch (e) { saved = false; }
    if (saved) {
      toast((window.AndroidBridge ? '다운로드/3040챌린지/ 폴더에 저장했어요. ' : 'CSV 파일을 내려받았어요. ') + ps.title);
    } else {
      openSheet('CSV (복사해서 쓰기)',
        '<p class="sIntro">' + esc(ps.title) + ' · 아래 글을 복사해 엑셀에 붙여넣으세요.</p>' +
        '<textarea class="csvBox" id="csvBox" rows="10" readonly></textarea>' +
        '<div class="sActions"><button class="btn ghost" type="button" data-close="1">닫기</button></div>',
        function (body) { var t = $('#csvBox', body); if (t) t.value = text; });
    }
  }

  /* 관리자 현황 열기 — 지금 보는 날·연도에서 시작합니다 */
  function whoSheet(mmdd) {
    if (!isAdmin()) { toast('관리자만 볼 수 있어요.'); return; }
    var mm = parseMmdd(mmdd) || cur.mmdd;
    var iso = readKey(mm, cur.year);
    whoState.day = iso;
    whoState.year = +iso.slice(0, 4);
    whoState.month = +iso.slice(5, 7);
    whoState.quarter = Math.ceil(whoState.month / 3);
    whoState.half = whoState.month <= 6 ? 1 : 2;
    renderWho();
  }

  /* ── 내 정보 · 로그아웃 ─────────────────────────────────────── */
  function userSheet() {
    var u = me();
    if (!u) return;
    var admin = isAdmin();
    var html = '<p class="sIntro"><b>' + esc(u.name) + '</b> 님으로 들어와 있어요.' + (admin ? ' (관리자)' : '') + '</p>' +
      '<div class="fld"><label>내 이름</label><div class="rowline"><span class="whoChip me">' + esc(u.name) + '</span>' +
      '<span class="cWhoHint">나눔에는 이 이름이 남습니다</span></div>' +
      '<div class="hint">이름은 관리자가 [회원 관리]에서 바꿀 수 있어요.</div></div>' +
      '<div class="tools" style="padding:12px 0 0"><h3>알림</h3>' +
      '<button class="tool" type="button" id="goReminder"><span class="ti">⏰</span><span class="tt"><b>매일 오늘의 기도 알림</b><small id="remSub2">꺼짐</small></span><span class="tarr">›</span></button></div>' +
      (admin ? '<p class="remHint" style="padding:0 2px 4px">여기서 정한 시간이 <b>가족 모두의 휴대폰</b>에 그대로 등록됩니다.</p>'
        : '<p class="remHint" style="padding:0 2px 4px">알림 시간은 <b>관리자</b>가 정합니다.</p>') +
      '<div class="sActions"><button class="btn ghost" type="button" id="doLogout">로그아웃</button></div>' +
      (admin ? '<div class="tools" style="padding:14px 0 0"><h3>관리자</h3>' +
        '<button class="tool" type="button" id="goMembers"><span class="ti">👥</span><span class="tt"><b>회원 관리</b><small>엑셀로 이름 한꺼번에 만들기</small></span><span class="tarr">›</span></button>' +
        '<button class="tool" type="button" id="goSync"><span class="ti">☁️</span><span class="tt"><b>동기화 (구글 시트)</b><small id="syncSub2">아직 연결하지 않았어요</small></span><span class="tarr">›</span></button></div>' : '');
    openSheet('내 정보', html, function (body) {
      $('#doLogout', body).addEventListener('click', function () {
        if (!confirm('로그아웃할까요?\n이 기기의 기도문과 나눔은 그대로 남습니다.')) return;
        closeSheet();
        setSession(null);
        renderBadges();
        if (window.P365Auth) window.P365Auth.showLogin();
        toast('로그아웃했어요.');
      });
      var gm = $('#goMembers', body), gs = $('#goSync', body);
      var gr = $('#goReminder', body);
      if (window.P365Notify) {
        var sub2 = $('#remSub2', body);
        if (sub2) sub2.textContent = window.P365Notify.subText();
      }
      if (gr) gr.addEventListener('click', function () { closeSheet(); if (window.P365Notify) window.P365Notify.openSheet(); });
      if (gm) gm.addEventListener('click', function () { closeSheet(); window.P365Auth.openMembers(); });
      if (gs) gs.addEventListener('click', function () { closeSheet(); if (window.P365Sync) window.P365Sync.openSettings(); });
    });
  }

  /* ── 시트(모달) ────────────────────────────────────────────────── */
  var sheetWrap = $('#sheetWrap'), sheet = $('#sheet'), sheetTitle = $('#sheetTitle'), sheetBody = $('#sheetBody');
  function openSheet(title, html, onMount) {
    sheetTitle.textContent = title;
    sheetBody.innerHTML = html;
    sheetWrap.hidden = false;
    document.body.style.overflow = 'hidden';
    if (onMount) onMount(sheetBody);
    setTimeout(function () {
      var f = sheetBody.querySelector('input,textarea,select,button');
      if (f && !('ontouchstart' in window)) f.focus();
    }, 60);
  }
  function closeSheet() {
    sheetWrap.hidden = true;
    sheetBody.innerHTML = '';
    document.body.style.overflow = '';
  }
  $('#sheetClose').addEventListener('click', closeSheet);
  $('#sheetBg').addEventListener('click', closeSheet);
  sheetWrap.addEventListener('click', function (e) { if (e.target.closest('[data-close]')) closeSheet(); });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (!viewer.hidden) { closeViewer(); return; }
    if (!sheetWrap.hidden) closeSheet();
  });

  /* ── 날짜 내용 입력 ────────────────────────────────────────────── */
  function dayEditor() {
    if (!isAdmin()) { toast('기도문·사진은 관리자만 넣을 수 있어요.'); return; }
    if (isFuture(cur.mmdd)) { toast('아직 오지 않은 날이에요.'); return; }
    var mm = cur.mmdd, d = dayData(mm) || { prayer: '', verse: '', photos: [] };
    openSheet(mm + ' 내용 입력',
      '<div class="dayHead"><div class="badge"><b>' + mm + '</b></div>' +
      '<div class="dh-t"><b>' + monthOf(mm) + '월 ' + dayOf(mm) + '일 (' + DOW[dowOf(mm)] + ')</b>책자 사진을 보며 옮겨 적어 보세요.</div></div>' +
      '<div class="fld"><label for="dPrayer">기도문</label><textarea id="dPrayer" rows="8" placeholder="기도문을 줄을 바꿔 그대로 적어 주세요.">' + esc(d.prayer || '') + '</textarea>' +
      '<div class="hint">줄바꿈 그대로 종이에 보입니다.</div></div>' +
      '<div class="fld"><label for="dVerse">말씀 (구절과 장절)</label><textarea id="dVerse" rows="3" placeholder=\'"…" (골 3:14)\'>' + esc(d.verse || '') + '</textarea></div>' +
      '<div class="sActions"><button class="btn ghost" type="button" data-close="1">취소</button>' +
      (hasContent(d) ? '<button class="btn danger" type="button" id="dClear">비우기</button>' : '') +
      '<button class="btn primary" type="button" id="dSave">저장</button></div>',
      function (body) {
        $('#dSave', body).addEventListener('click', function () {
          var p = $('#dPrayer', body).value.trim();
          var v = $('#dVerse', body).value.trim();
          var b = book();
          if (!b.days[mm]) b.days[mm] = { prayer: '', verse: '', photos: [] };
          b.days[mm].prayer = p;
          b.days[mm].verse = v;
          b.days[mm].upd = Date.now();
          if (p || v) delete b.days[mm].seedOff;
          save(); closeSheet(); renderRead();
          toast('저장했어요.');
        });
        var cl = $('#dClear', body);
        if (cl) cl.addEventListener('click', function () {
          if (!confirm('이 날 기도문과 말씀을 지울까요?\n(사진은 그대로 남습니다)')) return;
          var b = book();
          if (b.days[mm]) { b.days[mm].prayer = ''; b.days[mm].verse = ''; b.days[mm].upd = Date.now(); b.days[mm].seedOff = true; }
          save(); closeSheet(); renderRead(); toast('비웠어요.');
        });
      });
  }
  $('#btnEditDay').addEventListener('click', dayEditor);
  var btnPhotoTop = $('#btnPhoto');
  if (btnPhotoTop) btnPhotoTop.addEventListener('click', pickPhotos);
  emptyEdit.addEventListener('click', dayEditor);

  /* ── 책 정보 고치기 / 새 책자 ─────────────────────────────────── */
  function bookForm(b) {
    if (!isAdmin()) { toast('책자는 관리자만 만들거나 고칠 수 있어요.'); return; }
    var isNew = !b;
    b = b || { id: '', title: '', short: '', author: '', publisher: '', theme: 'plum', desc: '' };
    var themes = Object.keys(THEMES).map(function (k) {
      return '<label class="themePick" style="--tc:' + THEMES[k].accent + '">' +
        '<input type="radio" name="theme" value="' + k + '"' + (b.theme === k ? ' checked' : '') + '>' +
        '<span><i style="background:' + THEMES[k].accent + '"></i>' + THEMES[k].name + '</span></label>';
    }).join('');
    openSheet(isNew ? '새 책자 추가' : '책 정보 고치기',
      '<p class="sIntro">' + (isNew ? '부부 기도책 말고도 다른 묵상 책자를 같은 방식으로 담을 수 있어요.' : '제목·지은이·책등 이름·색을 바꿉니다.') + '</p>' +
      '<div class="fld"><label for="bTitle">책 제목</label><input type="text" id="bTitle" maxlength="60" value="' + esc(b.title) + '" placeholder="예) 하나님과 함께하는 부부기도 365 캘린더"></div>' +
      '<div class="fld"><label for="bShort">책등 이름 (짧게)</label><input type="text" id="bShort" maxlength="16" value="' + esc(b.short || '') + '" placeholder="예) 3040챌린지"></div>' +
      '<div class="fld"><label for="bAuthor">지은이</label><input type="text" id="bAuthor" maxlength="30" value="' + esc(b.author || '') + '" placeholder="예) 김민정"></div>' +
      '<div class="fld"><label for="bPub">출판사</label><input type="text" id="bPub" maxlength="30" value="' + esc(b.publisher || '') + '" placeholder="예) 생명의말씀사"></div>' +
      '<div class="fld"><label>책 색</label><div class="themes">' + themes + '</div></div>' +
      '<div class="fld"><label for="bDesc">소개 (한 줄)</label><input type="text" id="bDesc" maxlength="80" value="' + esc(b.desc || '') + '" placeholder="부부가 함께 하루 한 장씩 드리는 기도"></div>' +
      '<div class="sActions"><button class="btn ghost" type="button" data-close="1">취소</button><button class="btn primary" type="button" id="bSave">' + (isNew ? '책자 만들기' : '저장') + '</button></div>',
      function (body) {
        $('#bSave', body).addEventListener('click', function () {
          var title = $('#bTitle', body).value.trim();
          if (!title) { toast('책 제목을 적어 주세요.'); $('#bTitle', body).focus(); return; }
          var thumb = ($('.themes input:checked', body) || {}).value || 'plum';
          var data = {
            title: title,
            short: $('#bShort', body).value.trim() || title,
            author: $('#bAuthor', body).value.trim(),
            publisher: $('#bPub', body).value.trim(),
            theme: thumb,
            desc: $('#bDesc', body).value.trim()
          };
          if (isNew) {
            var nb = { id: 'b' + Date.now().toString(36), days: {} };
            Object.keys(data).forEach(function (k) { nb[k] = data[k]; });
            state.books.push(nb);
            state.currentBook = nb.id;
            save(); closeSheet(); renderShelf();
            toast('새 책자를 만들었어요. 내용을 채워 보세요.');
            bulkSheet(nb);
          } else {
            Object.keys(data).forEach(function (k) { b[k] = data[k]; });
            save(); closeSheet(); renderShelf(); renderRead();
            toast('책 정보를 저장했어요.');
          }
        });
      });
  }
  $('#btnNewBook').addEventListener('click', function () {
    if (!isAdmin()) { toast('새 책자는 관리자만 만들 수 있어요.'); return; }
    bookForm(null);
  });

  /* ── 여러 날 한꺼번에 입력 ─────────────────────────────────────── */
  function parseBulk(text) {
    var out = { days: {}, errors: [] };
    var src = String(text || '').trim();
    if (!src) return out;

    /* 1) JSON */
    if (src.charAt(0) === '{' || src.charAt(0) === '[') {
      try {
        var obj = JSON.parse(src);
        var days = Array.isArray(obj) ? {} : (obj.days || obj);
        if (Array.isArray(obj)) obj.forEach(function (x) { if (x && x.date) days[x.date] = x; });
        Object.keys(days).forEach(function (k) {
          var key = parseMmdd(k);
          if (!key) { out.errors.push(k); return; }
          var v = days[k];
          if (typeof v === 'string') v = { prayer: v };
          out.days[key] = {
            prayer: String(v.prayer || v.text || '').trim(),
            verse: String(v.verse || v.word || '').trim(),
            photo: v.photo || ''
          };
        });
        return out;
      } catch (e) { out.errors.push('JSON 형식을 읽지 못했어요: ' + e.message); return out; }
    }

    /* 2) 줄 단위:  MM.DD | 기도문 | 말씀 */
    var lines = src.split(/\r?\n/);
    var lineRe = /^\s*(\d{1,2})\s*[.\-\/]\s*(\d{1,2})\s*일?\s*(?:[|,\t]+\s*(.*))?$/;
    var used = false;
    lines.forEach(function (ln) {
      var m = ln.match(lineRe);
      if (!m) return;
      var key = parseMmdd(m[1] + '.' + m[2]);
      if (!key) return;
      used = true;
      var rest = (m[3] || '').trim();
      var prayer = rest, verse = '';
      if (rest.indexOf('|') >= 0) {
        var parts = rest.split('|');
        prayer = (parts[0] || '').trim();
        verse = (parts[1] || '').trim();
      } else if (rest.indexOf('\t') >= 0) {
        var tp = rest.split('\t');
        prayer = (tp[0] || '').trim(); verse = (tp[1] || '').trim();
      }
      out.days[key] = { prayer: prayer.replace(/\\n/g, '\n'), verse: verse, photo: '' };
    });
    if (used) return out;

    /* 3) 책 한 장 붙여넣기:
          ## 01.11
          기도문 여러 줄…
          말씀: "…" (시 23:1)                                    */
    var curKey = null, buf = [];
    function flush() {
      if (!curKey) return;
      var body = buf.join('\n').trim();
      var verse = '';
      var vm = body.match(/(?:^|\n)\s*(?:말씀|성경)\s*[:：]\s*([\s\S]+)$/);
      if (vm) { verse = vm[1].trim(); body = body.slice(0, vm.index).trim(); }
      else {
        var q = body.match(/(?:^|\n)\s*(["“][\s\S]+["”]\s*\([^()]*\)\s*)$/);
        if (q) { verse = q[1].trim(); body = body.slice(0, q.index).trim(); }
      }
      if (body || verse) out.days[curKey] = { prayer: body, verse: verse, photo: '' };
      buf = [];
    }
    lines.forEach(function (ln) {
      var hm = ln.match(/^\s*(?:#{1,3}\s*)?(\d{1,2})\s*[.\-\/]\s*(\d{1,2})\s*(?:일)?\s*$/);
      if (hm) {
        flush();
        curKey = parseMmdd(hm[1] + '.' + hm[2]);
        return;
      }
      if (curKey) buf.push(ln);
    });
    flush();
    return out;
  }

  function bulkSheet(b) {
    if (!isAdmin()) { toast('여러 날 내용 채우기는 관리자만 쓸 수 있어요.'); return; }
    var target = b || book();
    var example = '01.11 | 오늘도 서로를 향한 마음을 지키게 하소서. | "사랑은 오래 참고…" (고전 13:4)\n01.12 | 말과 행동이 한결같게 하소서. | "…" (약 1:19)';
    openSheet('여러 날 내용 채우기',
      '<p class="sIntro"><b>' + esc(target.short || target.title) + '</b>에 날짜별 기도문을 넣습니다.<br>' +
      '· 한 줄씩: <code>01.11 | 기도문 | 말씀</code><br>' +
      '· 책 한 장: <code>## 01.11</code> 다음 줄부터 기도문, 마지막에 <code>말씀: …</code><br>' +
      '· JSON: <code>{"days":{"01.11":{"prayer":"…","verse":"…"}}}</code><br>' +
      '이미 있는 날짜는 새 내용으로 바뀝니다.</p>' +
      '<div class="fld"><label for="bulkText">붙여넣기</label>' +
      '<textarea id="bulkText" rows="9" placeholder="' + esc(example) + '"></textarea>' +
      '<div class="hint" id="bulkHint">붙여넣은 뒤 [미리보기]로 날짜를 확인하세요.</div></div>' +
      '<div class="sActions"><button class="btn ghost" type="button" data-close="1">취소</button>' +
      '<button class="btn line" type="button" id="bulkPrev">미리보기</button>' +
      '<button class="btn primary" type="button" id="bulkApply">넣기</button></div>',
      function (body) {
        var ta = $('#bulkText', body), hint = $('#bulkHint', body);
        var preview = null;
        $('#bulkPrev', body).addEventListener('click', function () {
          preview = parseBulk(ta.value);
          var keys = Object.keys(preview.days).sort();
          if (!keys.length) { hint.textContent = '날짜를 찾지 못했어요. 형식을 확인해 주세요.'; return; }
          hint.innerHTML = '<b>' + keys.length + '일</b>을 찾았어요: ' + esc(keys.join(', ')) +
            (preview.errors.length ? ' · 확인 필요: ' + esc(preview.errors.slice(0, 5).join(', ')) : '');
        });
        $('#bulkApply', body).addEventListener('click', function () {
          var res = preview || parseBulk(ta.value);
          var keys = Object.keys(res.days);
          if (!keys.length) { hint.textContent = '날짜를 찾지 못했어요. 형식을 확인해 주세요.'; return; }
          keys.forEach(function (k) {
            if (!target.days[k]) target.days[k] = { prayer: '', verse: '', photos: [] };
            target.days[k].prayer = res.days[k].prayer;
            target.days[k].verse = res.days[k].verse;
            target.days[k].upd = Date.now();
            if (res.days[k].photo) target.days[k].photo = res.days[k].photo;
          });
          save(); closeSheet();
          if (cur.view === 'read') renderRead(); else renderShelf();
          toast(keys.length + '일 기도문을 넣었어요.');
        });
      });
  }
  $('#btnBulk').addEventListener('click', function () { bulkSheet(book()); });

  /* ── 사진 모아보기 ─────────────────────────────────────────────── */
  function albumSheet() {
    var b = book();
    var entries = [];
    Object.keys(b.days).sort().forEach(function (k) {
      var d = b.days[k];
      if (d.photo) entries.push({ mm: k, src: d.photo, kind: '책자 원본' });
      (d.photos || []).forEach(function (p) { entries.push({ mm: k, ref: p, kind: '내 사진' }); });
    });
    if (!entries.length) {
      openSheet('사진 모아보기', '<p class="sIntro">아직 사진이 없어요. 날짜 페이지에서 [📷 사진 추가]를 눌러 책자 사진이나 가족 사진을 담아 보세요.</p>', null);
      return;
    }
    var grid = entries.map(function (e, i) {
      return '<a href="#read/' + e.mm + '" data-close="1" style="text-decoration:none;display:block;border:1px solid var(--line);border-radius:10px;overflow:hidden;background:#fff">' +
        '<img data-i="' + i + '" alt="' + esc(e.mm) + ' ' + e.kind + '" style="display:block;width:100%;height:92px;object-fit:cover;background:#f3ece1">' +
        '<span style="display:block;padding:4px 6px;font-size:10px;color:#8b7e76">' + esc(e.mm) + ' · ' + e.kind + '</span></a>';
    }).join('');
    openSheet('사진 모아보기',
      '<p class="sIntro">사진을 누르면 그 날 기도 페이지로 갑니다. (모두 ' + entries.length + '장)</p>' +
      '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px">' + grid + '</div>',
      function (body) {
        var imgs = $$('img[data-i]', body);
        imgs.forEach(function (img) {
          var e = entries[+img.getAttribute('data-i')];
          if (e.src) img.src = e.src;
          else if (e.ref.pid) photoGet(e.ref.pid).then(function (rec) { if (rec) img.src = rec.dataUrl; });
          else if (e.ref.data) img.src = e.ref.data;
        });
      });
  }
  $('#btnAlbum').addEventListener('click', albumSheet);
  var btnBatch = $('#btnBatchPhotos');
  if (btnBatch) btnBatch.addEventListener('click', batchPhotosSheet);

  /* ── 백업 내보내기 / 불러오기 ─────────────────────────────────── */
  function gatherPhotoIds() {
    var ids = [];
    state.books.forEach(function (b) {
      Object.keys(b.days).forEach(function (k) {
        (b.days[k].photos || []).forEach(function (p) { if (p.pid) ids.push(p.pid); });
      });
    });
    return ids.filter(function (v, i, a) { return a.indexOf(v) === i; });
  }

  function exportBackup() {
    var ids = gatherPhotoIds();
    var jobs = ids.map(function (id) { return photoGet(id).then(function (r) { return r; }).catch(function () { return null; }); });
    toast('백업 파일을 만드는 중…');
    Promise.all(jobs).then(function (recs) {
      var photos = recs.filter(Boolean).map(function (r) { return { id: r.id, dataUrl: r.dataUrl, name: r.name || '', at: r.at || 0 }; });
      var payload = { app: EXPORT_APP, v: 2, exportedAt: new Date().toISOString(), state: state, photos: photos };
      var blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = '3040챌린지-백업-' + T.iso + '.json';
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      toast('백업 파일을 내려받았어요.');
    });
  }
  $('#btnExport').addEventListener('click', exportBackup);

  $('#btnImport').addEventListener('click', function () { $('#importFile').click(); });
  $('#importFile').addEventListener('change', function () {
    var f = this.files && this.files[0];
    this.value = '';
    if (!f) return;
    var reader = new FileReader();
    reader.onload = function () {
      var obj;
      try { obj = JSON.parse(reader.result); } catch (e) { toast('백업 파일을 읽지 못했어요.'); return; }
      var st = obj && obj.state ? obj.state : obj;
      st = normalize(st);
      if (!st) { toast('3040챌린지 백업 파일이 아니에요.'); return; }
      if (!confirm('지금 이 기기의 책자·읽음·나눔을 백업 파일의 내용으로 바꿀까요?\n(지금 자료는 사라집니다)')) return;
      state = st;
      var photos = Array.isArray(obj.photos) ? obj.photos : [];
      var jobs = photos.map(function (p) {
        return photoPut({ id: p.id, dataUrl: p.dataUrl, name: p.name || '', at: p.at || 0 }).catch(function () { });
      });
      Promise.all(jobs).then(function () {
        save(); applySeed();
        cur.mmdd = T.mmdd; cur.month = monthOf(T.mmdd);
        go('read', { mmdd: T.mmdd });
        toast('백업을 불러왔어요.');
      });
    };
    reader.readAsText(f);
  });

  /* ── 알림 ──────────────────────────────────────────────────────── */
  var toastEl = $('#toast'), toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 2600);
  }

  /* ── auth.js · sync.js 와 주고받는 다리 ─────────────────────── */
  window.P365 = {
    get state() { return state; },
    set state(s) { state = s; },
    save: save,
    toast: toast,
    openSheet: openSheet,
    closeSheet: closeSheet,
    go: go,
    me: me,
    isAdmin: isAdmin,
    setSession: setSession,
    session: session,
    renderAll: function () { renderRead(); renderCal(); renderShelf(); renderBadges(); renderPeople(); },
    renderBadges: renderBadges,
    renderShelf: renderShelf,
    /* 연도 · 읽음/입장 집계 · 관리자 현황 */
    setYear: setYear,
    year: function () { return cur.year; },
    recordVisit: recordVisit,
    recordVisitToday: function () { if (me() && recordVisit(readKey(T.mmdd, T.y))) save(); },
    whoSheet: whoSheet,
    /* 관리자 전용 기간 집계 — 관리자가 아니면 null (화면·코드 양쪽에서 막힘) */
    whoStats: function (mode, opt) {
      if (!isAdmin()) return null;
      opt = opt || {};
      return periodStats(mode || whoState.mode, opt.year || whoState.year,
        opt.month || whoState.month, opt.quarter || whoState.quarter, opt.half || whoState.half);
    },
    memberCount: memberCount,
    readCountOn: function (mmdd, y) { return readCountOn(mmdd || cur.mmdd, y || cur.year); },
    unreadPeopleOn: function (mmdd, y) { return unreadPeopleOn(mmdd || cur.mmdd, y || cur.year); },
    batchPhotos: batchPhotosSheet,
    mmddFromName: mmddFromName,
    markAllRead: markAllRead,
    today: function () { return T; },
    parseBulk: parseBulk,
    newId: newId,
    storageKey: LS,
    oldStorageKey: LS_OLD,
    sessionKey: SESSION_KEY,
    boot: bootApp
  };

  /* ── 시작 ──────────────────────────────────────────────────────── */
  /* 로그인(auth.js)이 먼저 확인된 뒤에 화면을 그립니다. */
  var booted = false;
  function boot() {
    if (booted) return;
    if (!window.P365Auth) { setTimeout(boot, 20); return; }
    booted = true;
    window.P365Auth.start();
  }
  document.addEventListener('DOMContentLoaded', boot);
  if (document.readyState !== 'loading') setTimeout(boot, 0);

  var inited = false;
  function bootApp() {
    if (inited) return;
    inited = true;
    if (!location.hash) {
      /* 마지막으로 보던 날이 있으면 그 자리에서 다시 펼칩니다 (없으면 오늘) */
      var start = T.mmdd;
      var u0 = me();
      var last = u0 ? (state.settings.lastDayBy || {})[u0.id] : null;
      if (last && parseMmdd(last) && keyNum(last) <= keyNum(T.mmdd)) start = parseMmdd(last);
      cur.mmdd = start;
      try { history.replaceState(null, '', '#read/' + start); } catch (e) { }
    }
    routeFromHash();
    if (!cur.mmdd) cur.mmdd = T.mmdd;
    renderYearBar();
    renderRead();
    renderCal();
    renderShelf();
    renderBadges();
    /* 앱을 열었으면 오늘 날짜에도 입장 기록을 남깁니다 */
    if (me() && recordVisit(readKey(T.mmdd, T.y))) save();
    window.addEventListener('hashchange', routeFromHash);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) return;
      var now = seoulToday();
      if (now.iso !== T.iso) {
        T = now; cur.mmdd = now.mmdd; cur.month = now.month; cur.year = now.y;
        renderYearBar();
        renderRead(); renderCal(); renderShelf();
      }
      if (window.P365Sync && window.P365Sync.soon) window.P365Sync.soon(300);
    });
    window.addEventListener('focus', function () {
      if (window.P365Sync && window.P365Sync.soon) window.P365Sync.soon(300);
    });
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      navigator.serviceWorker.register('sw.js').catch(function () { });
    }
  }

  /* 테스트용 (앱 동작에는 영향 없음) */
  window.__prayer365 = {
    get state() { return state; },
    today: function () { return T; },
    go: go,
    parseBulk: parseBulk,
    me: me,
    unreadTotal: unreadTotal,
    year: function () { return cur.year; },
    setYear: setYear,
    memberCount: memberCount,
    readCountOn: function (mmdd, y) { return readCountOn(mmdd || cur.mmdd, y || cur.year); },
    unreadPeopleOn: function (mmdd, y) { return unreadPeopleOn(mmdd || cur.mmdd, y || cur.year); },
    whoSheet: whoSheet,
    whoStats: function (mode, opt) {
      if (!isAdmin()) return null;
      opt = opt || {};
      return periodStats(mode || whoState.mode, opt.year || whoState.year,
        opt.month || whoState.month, opt.quarter || whoState.quarter, opt.half || whoState.half);
    },
    storageKey: LS,
    sessionKey: SESSION_KEY
  };
})();
