/* ============================================================================
   text.js — 성경 본문
   · 개역개정(NKRV) · 새한글성경(NKT): 66권 분할 팩(text/<역본>/<책>.bin)
     = gzip + AES-256-GCM. 로그인한 사람에게만 열쇠가 온다.
   · 사용자가 더한 역본: Versions 모듈에서 가져온다.
   ========================================================================== */
(function (g) {
  'use strict';
  var BASE = (g.__BIBLE_TEXT_BASE__ || 'text/');
  /* 본문 팩 캐시 규격 — 개역개정 장 경계 절번호를 고친 본문(2026-12-24)으로 바꾸며 올림.
     기기 IndexedDB 키(book2:…)와 요청 주소(?r=2)를 바꿔 옛 캐시·CDN(immutable) 캐시를 피한다. */
  var PACK_KEY = 'book2:';
  var PACK_REV = '2';
  var MEM = {}, PACKP = {}, KEY = null;
  var CAN_GZ = (typeof DecompressionStream === 'function');
  var SEARCH_CACHE = {};

  function b64bytes(b64) {
    var s = atob(b64), n = s.length, u = new Uint8Array(n);
    for (var i = 0; i < n; i++) u[i] = s.charCodeAt(i);
    return u;
  }

  function key() {
    if (KEY) return Promise.resolve(KEY);
    return Sync.textKey().then(function (k) { KEY = k; return k; });
  }

  function decryptBook(buf, k) {
    if (!g.crypto || !crypto.subtle) return Promise.reject(new Error('no_crypto'));
    var raw = b64bytes(k);
    return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['decrypt'])
      .then(function (ck) {
        var iv = new Uint8Array(buf, 0, 12), body = new Uint8Array(buf, 12);
        return crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv }, ck, body);
      }).then(function (zipped) {
        var stream = new Blob([zipped]).stream().pipeThrough(new DecompressionStream('gzip'));
        return new Response(stream).text();
      }).then(function (txt) { return JSON.parse(txt); });
  }

  function loadPack(ver, book) {
    var mk = ver + '.' + book;
    if (MEM[mk]) return Promise.resolve(MEM[mk]);
    if (PACKP[mk]) return PACKP[mk];
    PACKP[mk] = DB.get('kv', PACK_KEY + mk).then(function (hit) {
      if (hit && hit.c) { MEM[mk] = hit; return hit; }
      if (!CAN_GZ) throw new Error('no_gzip');
      return key().then(function (k) {
        if (!k) throw new Error('no_key');
        return fetch(BASE + ver + '/' + book + '.bin?r=' + PACK_REV, { cache: 'force-cache' })
          .then(function (r) { if (!r.ok) throw new Error('pack ' + r.status); return r.arrayBuffer(); })
          .then(function (buf) { return decryptBook(buf, k); })
          .then(function (bk) {
            if (!bk || !bk.c) throw new Error('pack_bad');
            MEM[mk] = bk;
            DB.put('kv', PACK_KEY + mk, bk);
            return bk;
          });
      });
    }).then(function (bk) { delete PACKP[mk]; return bk; },
      function (e) { delete PACKP[mk]; throw e; });
    return PACKP[mk];
  }

  /* 장 하나 — 내장 역본이면 팩에서, 사용자 역본이면 Versions 에서 */
  function chapter(ver, book, ch) {
    if (!ver || ver === 'NKRV' || ver === 'NKT') {
      return loadPack(ver || 'NKRV', book).then(function (bk) {
        return (bk.c && bk.c[Number(ch) - 1]) || [];
      });
    }
    return Versions.chapter(ver, book, ch);
  }

  function book(ver, id) {
    if (!ver || ver === 'NKRV' || ver === 'NKT') return loadPack(ver || 'NKRV', id);
    return Versions.book(ver, id);
  }

  /* 한 역본 전체 목록(검색용) — 권마다 캐시 */
  function wholeBook(ver, id) {
    var ck = (ver || 'NKRV') + '|' + id;
    if (SEARCH_CACHE[ck]) return Promise.resolve(SEARCH_CACHE[ck]);
    return book(ver, id).then(function (bk) {
      SEARCH_CACHE[ck] = bk;
      return bk;
    });
  }

  /* 본문 검색 — scope: {testament:'all'|'ot'|'nt', book:'GEN'} */
  function search(ver, q, scope, onStep) {
    scope = scope || {};
    var needle = String(q || '').trim();
    var words = needle.split(/\s+/).filter(Boolean);
    if (!words.length) return Promise.resolve([]);
    var list = BIBLE_BOOKS.filter(function (b) {
      if (scope.book) return b.id === scope.book;
      if (scope.testament === 'ot') return b.ot;
      if (scope.testament === 'nt') return !b.ot;
      return true;
    });
    var out = [], i = 0;
    return new Promise(function (resolve) {
      function step() {
        if (i >= list.length || out.length > 400) return resolve(out);
        var b = list[i++];
        wholeBook(ver, b.id).then(function (bk) {
          if (bk && bk.c) {
            for (var c = 0; c < bk.c.length; c++) {
              var vs = bk.c[c] || [];
              for (var v = 0; v < vs.length; v++) {
                var t = String(vs[v] || '');
                var low = t.replace(/\s+/g, '');
                var hit = true;
                for (var w = 0; w < words.length; w++) {
                  if (low.indexOf(words[w]) < 0) { hit = false; break; }
                }
                if (hit) out.push({ book: b.id, ch: c + 1, v: v + 1, text: t });
              }
            }
          }
          if (onStep) onStep(i, list.length, out.length);
          step();
        }, function () { if (onStep) onStep(i, list.length, out.length); step(); });
      }
      step();
    });
  }

  function clearMem() { MEM = {}; SEARCH_CACHE = {}; }

  g.Text = {
    key: key, chapter: chapter, book: book, search: search, clearMem: clearMem,
    canGzip: function () { return CAN_GZ; },
    setKey: function (k) { KEY = k; }
  };
})(window);
