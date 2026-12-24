/* 서버 통신·로그인·자료 보관 (v3: 66권 분할 본문 팩·기기 캐시·미리 받기) */
(function (global) {
  var API_URL = global.__BIBLE_API__ || 'https://script.google.com/macros/s/AKfycbyncu1KBKKKvK2yLJUELEBT6ffxs_-_3w_54JBG7a0nrbyAZFZNQVJJqX7ebHypco4t/exec';
  var TEXT_BASE = global.__BIBLE_TEXT_BASE__ || 'text/';
  /* 본문 팩 캐시 규격 — 개역개정 장 경계 절번호를 고친 본문(2026-12-24)으로 바꾸며 올림.
     기기 IndexedDB 키(book2:…)와 요청 주소(?r=2)를 바꿔 옛 캐시·CDN(immutable) 캐시를 피한다. */
  var PACK_KEY = 'book2:';
  var PACK_REV = '2';
  var LS = {
    token: 'bible.token.v1', me: 'bible.me.v1', cache: 'bible.text.v3', set: 'bible.set.v1', queue: 'bible.queue.v1'
  };

  var S = {
    api: API_URL,
    token: localStorage.getItem(LS.token) || '',
    me: null,
    exp: 0,
    docs: {},        /* kind -> id -> {doc, scope, updatedAt} */
    community: [],
    team: [],
    lastSync: 0,
    online: true,
    versions: { NKT: 0, NKRV: 0 }
  };
  try { S.me = JSON.parse(localStorage.getItem(LS.me) || 'null'); } catch (e) { S.me = null; }

  function body(obj) {
    var o = obj || {};
    o.token = S.token || '';
    o.ua = String(navigator.userAgent || '').slice(0, 100);
    return JSON.stringify(o);
  }

  function api(action, data, retry) {
    var usedToken = S.token;   /* 이 요청에 실린 토큰 — 늦게 돌아온 옛 응답이 새 세션을 지우지 않게 한다 */
    var opts = { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: body(Object.assign({ action: action }, data || {})) };
    return fetch(API_URL, opts).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.text();
    }).then(function (txt) {
      var j;
      try { j = JSON.parse(txt); } catch (e) { throw new Error('서버 응답을 읽지 못했습니다'); }
      S.online = true;
      if (j && (j.error === 'unauthorized' || j.error === 'invalid_token') && action !== 'login'
          && S.token && usedToken && S.token === usedToken) {
        S.token = ''; localStorage.removeItem(LS.token);
      }
      return j;
    }).catch(function (err) {
      if (String(err && err.message).indexOf('HTTP') < 0) S.online = false;
      /* 서버가 잠깐 느리거나 끊긴 경우 한 번 더 시도한다 (Apps Script 는 한 번에 하나씩 처리) */
      if (!retry && action !== 'login' && action !== 'signup') {
        return new Promise(function (res) { setTimeout(res, 1200); }).then(function () { return api(action, data, true); });
      }
      throw err;
    });
  }

  function setSession(token, me, exp) {
    S.token = token || '';
    S.me = me || null;
    S.exp = exp || 0;
    if (token) localStorage.setItem(LS.token, token); else localStorage.removeItem(LS.token);
    if (me) localStorage.setItem(LS.me, JSON.stringify(me)); else localStorage.removeItem(LS.me);
  }

  function login(id, pw) {
    return api('login', { id: id, pw: pw }).then(function (j) {
      if (j.ok) { if (j.user) j.user.audioVoice = !!j.audioVoice; setSession(j.token, j.user, j.exp); }
      return j;
    });
  }

  function signup(d) { return api('signup', d); }
  function logout() {
    var t = S.token;
    setSession('', null, 0);
    S.docs = {}; S.community = []; S.team = [];
    /* 기기에 남은 동기화 사본도 지운다(같은 기기를 다른 사람이 쓸 때 남의 글이 보이지 않게) */
    kvPut('snap', { uid: '', docs: {}, community: [], team: [], at: 0 });
    if (t) api('logout', { token: t }).catch(function () {});
  }

  function me() {
    if (!S.token) return Promise.resolve({ ok: false, error: 'no_token' });
    return api('me', {}).then(function (j) {
      if (j.ok) {
        S.me = j.user; S.exp = j.exp;
        if (S.me) S.me.audioVoice = !!j.audioVoice;
        localStorage.setItem(LS.me, JSON.stringify(j.user));
      }
      return j;
    });
  }

  /* ---------- 기기 저장소 (IndexedDB) ---------- */
  /* 본문·동기화 스냅숏처럼 큰 자료는 IndexedDB 에 둔다(localStorage 는 5MB·동기 파싱으로 느림). */
  var DB_P = null;
  function db() {
    if (DB_P) return DB_P;
    DB_P = new Promise(function (resolve) {
      if (!global.indexedDB) return resolve(null);
      var req;
      try { req = indexedDB.open('bible-store-v1', 1); } catch (e) { return resolve(null); }
      req.onupgradeneeded = function () {
        var d = req.result;
        if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { resolve(null); };
      req.onblocked = function () { resolve(null); };
    });
    return DB_P;
  }
  function kvGet(k) {
    return db().then(function (d) {
      if (!d) return null;
      return new Promise(function (resolve) {
        var tx;
        try { tx = d.transaction('kv', 'readonly'); } catch (e) { return resolve(null); }
        var r = tx.objectStore('kv').get(k);
        r.onsuccess = function () { resolve(r.result === undefined ? null : r.result); };
        r.onerror = function () { resolve(null); };
      });
    });
  }
  function kvPut(k, v) {
    return db().then(function (d) {
      if (!d) return false;
      return new Promise(function (resolve) {
        var tx;
        try { tx = d.transaction('kv', 'readwrite'); } catch (e) { return resolve(false); }
        tx.objectStore('kv').put(v, k);
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { resolve(false); };
        tx.onabort = function () { resolve(false); };
      });
    });
  }

  /* ---------- 동기화 스냅숏 (앱을 열면 바로 화면부터 그리고, 새로 받기는 뒤에서) ---------- */
  function cacheSync() {
    var snap = { uid: (S.me && S.me.id) || '', docs: S.docs, community: S.community, team: S.team, at: Date.now() };
    kvPut('snap', snap);
    return snap;
  }
  function loadCachedSync() {
    return kvGet('snap').then(function (snap) {
      if (!snap || !snap.docs) return false;
      /* 다른 사람이 이 기기에서 로그인했으면 남의 자료를 먼저 그리지 않는다 */
      if (snap.uid && S.me && S.me.id && snap.uid !== S.me.id) return false;
      S.docs = snap.docs || {};
      S.community = snap.community || [];
      S.team = snap.team || [];
      S.lastSync = snap.at || 0;
      return true;
    });
  }

  /* ---------- 동기화 ---------- */
  function sync() {
    if (!S.token) return Promise.resolve({ ok: false });
    return api('sync', {}).then(function (j) {
      if (!j.ok) return j;
      var docs = {};
      (j.rows || []).forEach(function (r) {
        if (r.deleted) return;
        docs[r.kind] = docs[r.kind] || {};
        docs[r.kind][r.id] = { doc: r.doc, scope: r.scope, updatedAt: r.updatedAt, createdAt: r.createdAt };
      });
      S.docs = docs;
      S.community = j.community || [];
      S.team = j.team || [];
      S.lastSync = j.serverTime || Date.now();
      if (j.me && j.me.id) { S.me = j.me; try { localStorage.setItem(LS.me, JSON.stringify(j.me)); } catch (e) {} }
      captureTextKey();
      cacheSync();
      flushQueue();
      return j;
    }).catch(function (e) { return { ok: false, error: String(e && e.message || e) }; });
  }

  /* ---------- 자료 다루기 ---------- */
  function list(kind) {
    var m = S.docs[kind] || {};
    return Object.keys(m).map(function (k) { return Object.assign({ id: k }, m[k]); });
  }
  function get(kind, id) {
    var m = S.docs[kind] || {};
    return m[id] ? m[id].doc : null;
  }
  /* 내 것이 아닌 공동체 자료(일정·모임·모임원·진도·나눔)를 한 목록으로 */
  function community(kind) {
    return (S.community || []).filter(function (c) { return c.kind === kind && c.doc; });
  }
  function putLocal(kind, id, doc, scope) {
    S.docs[kind] = S.docs[kind] || {};
    S.docs[kind][id] = { doc: doc, scope: scope || (S.docs[kind][id] ? S.docs[kind][id].scope : 'private'), updatedAt: new Date().toISOString() };
  }

  function queueAdd(item) {
    var q;
    try { q = JSON.parse(localStorage.getItem(LS.queue) || '[]'); } catch (e) { q = []; }
    q = q.filter(function (x) { return !(x.kind === item.kind && x.id === item.id); });
    q.push(item);
    localStorage.setItem(LS.queue, JSON.stringify(q));
  }
  function flushQueue() {
    var q;
    try { q = JSON.parse(localStorage.getItem(LS.queue) || '[]'); } catch (e) { q = []; }
    if (!q.length) return;
    localStorage.setItem(LS.queue, '[]');
    q.forEach(function (it) {
      api('save', { kind: it.kind, id: it.id, doc: it.doc, scope: it.scope }).catch(function () { queueAdd(it); });
    });
  }

  function save(kind, id, doc, scope) {
    putLocal(kind, id, doc, scope);
    var sc = scope || (S.docs[kind] && S.docs[kind][id] ? S.docs[kind][id].scope : 'private');
    return api('save', { kind: kind, id: id, doc: doc, scope: sc }).then(function (j) {
      if (!j.ok) queueAdd({ kind: kind, id: id, doc: doc, scope: sc });
      return j;
    }).catch(function (e) {
      queueAdd({ kind: kind, id: id, doc: doc, scope: sc });
      return { ok: false, error: String(e && e.message || e), queued: true };
    });
  }

  function del(kind, id) {
    if (S.docs[kind]) delete S.docs[kind][id];
    S.community = (S.community || []).filter(function (c) { return !(c.kind === kind && c.id === id); });
    return api('del', { kind: kind, id: id }).catch(function () { return { ok: false }; });
  }

  /* ---------- 읽음 표시 (개인 / 모임 분리) ---------- */
  function readSet(scopeId) {
    var set = {};
    var kind = scopeId ? 'gread' : 'read';
    if (!scopeId) {
      var books = S.docs.read || {};
      Object.keys(books).forEach(function (id) {
        var d = books[id].doc || {};
        String(d.chapters || '').split(',').forEach(function (c) { if (c) set[id + '.' + c] = 1; });
      });
      return set;
    }
    var row = S.docs.gread && S.docs.gread[scopeId + '|' + ((S.me && S.me.id) || '')];
    var doc = row && row.doc;
    String((doc && doc.chapters) || '').split(',').forEach(function (k) { if (k) set[k] = 1; });
    return set;
  }

  function isRead(book, ch, scopeId) { return !!readSet(scopeId)[book + '.' + ch]; }

  function setRead(book, ch, on, scopeId) {
    if (scopeId) {
      var uid = (S.me && S.me.id) || '';
      var id = scopeId + '|' + uid;
      var curG = get('gread', id) || { gid: scopeId, chapters: '' };
      var arrG = String(curG.chapters || '').split(',').filter(function (x) { return x !== ''; });
      var key = book + '.' + ch;
      var iG = arrG.indexOf(key);
      if (on && iG < 0) arrG.push(key);
      if (!on && iG >= 0) arrG.splice(iG, 1);
      var docG = Object.assign({}, curG, { gid: scopeId, uid: uid, name: (S.me && S.me.name) || '', chapters: arrG.join(','), updatedAt: new Date().toISOString() });
      return save('gread', id, docG, 'public');
    }
    var id = book;   /* 한 책 = 한 줄 */
    var cur = get('read', id) || { chapters: '' };
    var arr = String(cur.chapters || '').split(',').filter(function (x) { return x !== ''; });
    var s = String(ch);
    var i = arr.indexOf(s);
    if (on && i < 0) arr.push(s);
    if (!on && i >= 0) arr.splice(i, 1);
    arr.sort(function (a, b) { return Number(a) - Number(b); });
    var doc = Object.assign({}, cur, { chapters: arr.join(','), updatedAt: new Date().toISOString() });
    return save('read', id, doc, 'private');
  }

  /* ---------- 본문 ---------- */
  /* 본문은 두 길로 온다.
     ① 66권 분할 팩(text/<역본>/<책>.bin, gzip+AES-256-GCM) 을 GitHub Pages 에서 바로 받아 복호화
        → 권 하나만 받으면 그 권 전체 장이 0.1~0.3초에 열린다(중앙값 13KB).
     ② 열쇠가 아직 없거나 오래된 기기면 지금처럼 서버(Apps Script)에서 한 장씩.
     한 번 연 권은 IndexedDB 에 남아 다음부터 0초. */
  var MEM = {};            /* 역본.책 -> {b,c} 복호화한 권 */
  var PACK_P = {};         /* 역본.책 -> 진행 중인 팩 요청 */
  var TEXT_KEY = null;     /* base64 열쇠 */
  var CAN_GZ = (typeof DecompressionStream === 'function');

  function b64bytes(b64) {
    var s = atob(b64), n = s.length, u = new Uint8Array(n);
    for (var i = 0; i < n; i++) u[i] = s.charCodeAt(i);
    return u;
  }
  function textKey() {
    if (TEXT_KEY) return Promise.resolve(TEXT_KEY);
    return kvGet('textkey').then(function (v) { TEXT_KEY = v || null; return TEXT_KEY; });
  }
  /* 로그인한 성도에게만 오는 열쇠(시트 자료 kind 'plan', id '_textkey') */
  function captureTextKey() {
    var k = '';
    var own = S.docs.plan && S.docs.plan['_textkey'];
    if (own && own.doc && own.doc.k) k = own.doc.k;
    if (!k) {
      for (var i = 0; i < (S.community || []).length; i++) {
        var c = S.community[i];
        if (c.kind === 'plan' && c.id === '_textkey' && c.doc && c.doc.k) { k = c.doc.k; break; }
      }
    }
    if (!k || k === TEXT_KEY) return Promise.resolve(!!k);
    TEXT_KEY = k;
    return kvPut('textkey', k).then(function () { return true; });
  }

  function decryptBook(buf) {
    return textKey().then(function (k) {
      if (!k) throw new Error('no_key');
      if (!global.crypto || !crypto.subtle) throw new Error('no_crypto');
      var raw = b64bytes(k);
      return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['decrypt']).then(function (ck) {
        var iv = new Uint8Array(buf, 0, 12);
        var body = new Uint8Array(buf, 12);
        return crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv }, ck, body);
      });
    }).then(function (zipped) {
      if (!global.DecompressionStream) throw new Error('no_gzip');
      var stream = new Blob([zipped]).stream().pipeThrough(new DecompressionStream('gzip'));
      return new Response(stream).text();
    }).then(function (txt) { return JSON.parse(txt); });
  }

  function loadPack(ver, book) {
    var key = ver + '.' + book;
    if (MEM[key]) return Promise.resolve(MEM[key]);
    if (PACK_P[key]) return PACK_P[key];
    PACK_P[key] = kvGet(PACK_KEY + key).then(function (hit) {
      if (hit && hit.c) { MEM[key] = hit; return hit; }
      if (!CAN_GZ) throw new Error('no_gzip');
      return fetch(TEXT_BASE + ver + '/' + book + '.bin?r=' + PACK_REV, { cache: 'force-cache' })
        .then(function (r) { if (!r.ok) throw new Error('pack ' + r.status); return r.arrayBuffer(); })
        .then(decryptBook)
        .then(function (bk) {
          if (!bk || !bk.c) throw new Error('pack_bad');
          MEM[key] = bk;
          kvPut(PACK_KEY + key, bk);
          return bk;
        });
    }).then(function (bk) { delete PACK_P[key]; return bk; }, function (e) { delete PACK_P[key]; throw e; });
    return PACK_P[key];
  }

  function textCache() {
    try { return JSON.parse(localStorage.getItem(LS.cache) || '{}'); } catch (e) { return {}; }
  }
  function saveOldCache(key, verses) {
    var c = textCache();
    c[key] = { v: verses, t: Date.now() };
    var keys = Object.keys(c);
    if (keys.length > 300) {
      keys.sort(function (a, b) { return c[a].t - c[b].t; });
      keys.slice(0, keys.length - 300).forEach(function (k) { delete c[k]; });
    }
    try { localStorage.setItem(LS.cache, JSON.stringify(c)); } catch (e) {
      try { localStorage.setItem(LS.cache, '{}'); } catch (e2) {}
    }
  }
  function serverText(book, ch, ver) {
    var key = ver + '.' + book + '.' + ch;
    var old = textCache()[key];
    if (old && old.v) return Promise.resolve({ ok: true, book: book, ch: ch, ver: ver, verses: old.v, cached: true });
    return api('text', { book: book, ch: ch, ver: ver }).then(function (j) {
      if (j.ok && j.verses) saveOldCache(key, j.verses);
      return j;
    });
  }

  function getText(book, ch, ver) {
    var v = (ver === 'NKRV') ? 'NKRV' : 'NKT';
    if (!CAN_GZ) return serverText(book, ch, v);
    return loadPack(v, book).then(function (bk) {
      var verses = bk.c && bk.c[Number(ch) - 1];
      if (verses && verses.length) return { ok: true, book: book, ch: Number(ch), ver: v, verses: verses, cached: true, pack: true };
      return serverText(book, ch, v);
    }).catch(function () { return serverText(book, ch, v); });
  }

  /* 미리 받기 — 계획에 나오는 권을 뒤에서 조용히 받아 둔다(이미 받은 권은 건너뜀) */
  var WARMING = {};
  function warm(books, ver) {
    var v = (ver === 'NKRV') ? 'NKRV' : 'NKT';
    if (!CAN_GZ) return Promise.resolve(0);
    var list = (books || []).filter(function (b, i, a) { return b && a.indexOf(b) === i; });
    var done = 0;
    function step(i) {
      if (i >= list.length) return Promise.resolve(done);
      var k = v + '.' + list[i];
      if (MEM[k] || WARMING[k]) return step(i + 1);
      WARMING[k] = 1;
      return loadPack(v, list[i]).then(function () { done++; WARMING[k] = 0; return step(i + 1); },
        function () { WARMING[k] = 0; return step(i + 1); });
    }
    return step(0);
  }
  /* 그 역본에서 이미 기기에 있는 권 수 */
  function cachedBooks(ver) {
    var v = (ver === 'NKRV') ? 'NKRV' : 'NKT';
    return db().then(function (d) {
      if (!d) return 0;
      return new Promise(function (resolve) {
        var tx = d.transaction('kv', 'readonly');
        var r = tx.objectStore('kv').getAllKeys();
        r.onsuccess = function () {
          var keys = r.result || [], n = 0;
          for (var i = 0; i < keys.length; i++) if (String(keys[i]).indexOf(PACK_KEY + v + '.') === 0) n++;
          resolve(n);
        };
        r.onerror = function () { resolve(0); };
      });
    });
  }
  /* 온 성경(역본 하나) 받아 두기 — 내 정보의 '오프라인 저장' */
  function downloadAll(ver, books, onStep) {
    var v = (ver === 'NKRV') ? 'NKRV' : 'NKT';
    var i = 0, ok = 0, fail = 0;
    function next() {
      if (i >= books.length) return Promise.resolve({ ok: ok, fail: fail, total: books.length });
      var b = books[i++];
      return loadPack(v, b).then(function () { ok++; if (onStep) onStep(i, books.length, b, ok, fail); return next(); },
        function () { fail++; if (onStep) onStep(i, books.length, b, ok, fail); return next(); });
    }
    return next();
  }

  function setTextKey(k) {
    TEXT_KEY = k || null;
    return k ? kvPut('textkey', k) : Promise.resolve(false);
  }

  /* 권 하나(책 한 권 전체 장)를 통째로 — 본문 검색·북마크 본문 보기에 쓴다 */
  function bookPack(ver, book) {
    var v = (ver === 'NKRV') ? 'NKRV' : 'NKT';
    if (!CAN_GZ) return Promise.reject(new Error('no_gzip'));
    return loadPack(v, book);
  }

  /* ---------- 대한성서공회 공식 새한글성경 음성 (관리자 + 관리자가 지정한 1명) ----------
     서버가 자격을 쥐고 로그인해 서명된 MP3 주소를 준다. 허용되지 않은 계정이면 서버가 거부한다. */
  function canOfficialAudio() {
    var u = S.me || {};
    return !!(u.role === 'admin' || u.audioVoice);
  }
  var AUDIO_MEM = {};
  function officialAudio(book, ch) {
    var key = String(book) + '.' + ch;
    var hit = AUDIO_MEM[key];
    var exp = hit && hit.expiresAt ? Date.parse(hit.expiresAt) : 0;
    if (hit && hit.url && (!exp || exp - Date.now() > 10 * 60 * 1000)) {
      return Promise.resolve({ ok: true, data: hit, cached: true });
    }
    return api('audio', { book: book, ch: ch }).then(function (j) {
      if (j && j.ok && j.data && j.data.url) AUDIO_MEM[key] = j.data;
      if (j && !j.ok && j.error === 'forbidden') S.me.audioVoice = false;
      return j;
    });
  }

  /* ---------- 개인 설정 ---------- */
  function settings() {
    var def = {
      fontSize: 'normal', theme: 'light', autoNext: true, ttsRate: 1, lineHeight: '2',
      planId: '', activePlanId: '', planIdByMode: {},
      version: 'NKT', audioVoice: 'm', audioMode: 'auto',
      wakeLock: false, bgAudio: true, listenMode: 'audio',
      mode: '', groupId: '', wizardSeen: false, installHinted: false
    };
    var s;
    try { s = JSON.parse(localStorage.getItem(LS.set) || '{}'); } catch (e) { s = {}; }
    return Object.assign(def, s);
  }
  function saveSettings(s) {
    localStorage.setItem(LS.set, JSON.stringify(s));
    save('settings', 'me', s, 'private');
  }

  global.Store = {
    S: S,
    api: api, login: login, signup: signup, logout: logout, me: me, sync: sync,
    list: list, get: get, community: community, save: save, putLocal: putLocal, del: del,
    readSet: readSet, isRead: isRead, setRead: setRead,
    getText: getText, settings: settings, saveSettings: saveSettings,
    bookPack: bookPack,
    setSession: setSession,
    warm: warm, cachedBooks: cachedBooks, downloadAll: downloadAll,
    captureTextKey: captureTextKey, textKey: textKey, setTextKey: setTextKey,
    canOfficialAudio: canOfficialAudio, officialAudio: officialAudio,
    loadCachedSync: loadCachedSync, cacheSync: cacheSync, kvGet: kvGet, kvPut: kvPut
  };
})(window);
