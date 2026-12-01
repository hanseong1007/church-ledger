/* ============================================================================
   db.js — 기기 저장소 (IndexedDB, 없으면 localStorage 로 대신)
   kv       : 설정·열쇠·작은 값
   notes    : 설교노트 (id → 문서)
   versions : 사용자가 더한 역본 (id → 책·장·절)
   media    : 찬송가에 붙인 파일 (id → Blob)
   ========================================================================== */
(function (g) {
  'use strict';
  var NAME = 'bibleapp', VER = 2;
  var DB = null, READY = null;

  function open() {
    if (READY) return READY;
    READY = new Promise(function (resolve) {
      var req;
      try { req = indexedDB.open(NAME, VER); } catch (e) { return resolve(null); }
      req.onupgradeneeded = function (e) {
        var d = e.target.result;
        ['kv', 'notes', 'versions', 'media'].forEach(function (s) {
          if (!d.objectStoreNames.contains(s)) d.createObjectStore(s);
        });
      };
      req.onsuccess = function () { DB = req.result; resolve(DB); };
      req.onerror = function () { resolve(null); };
      req.onblocked = function () { resolve(null); };
    });
    return READY;
  }

  function lsKey(s) { return 'ba:' + s + ':'; }

  function get(store, key) {
    return open().then(function (d) {
      if (!d) {
        var v = localStorage.getItem(lsKey(store) + key);
        return v == null ? null : JSON.parse(v);
      }
      return new Promise(function (res) {
        var tx = d.transaction(store, 'readonly');
        var r = tx.objectStore(store).get(key);
        r.onsuccess = function () { res(r.result === undefined ? null : r.result); };
        r.onerror = function () { res(null); };
      });
    }).catch(function () { return null; });
  }

  function put(store, key, val) {
    return open().then(function (d) {
      if (!d) {
        try {
          var s = JSON.stringify(val);
          if (s.length < 4000000) localStorage.setItem(lsKey(store) + key, s);
        } catch (e) {}
        return true;
      }
      return new Promise(function (res) {
        var tx = d.transaction(store, 'readwrite');
        var r = tx.objectStore(store).put(val, key);
        r.onsuccess = function () { res(true); };
        r.onerror = function () { res(false); };
      });
    }).catch(function () { return false; });
  }

  function del(store, key) {
    return open().then(function (d) {
      if (!d) { localStorage.removeItem(lsKey(store) + key); return true; }
      return new Promise(function (res) {
        var tx = d.transaction(store, 'readwrite');
        tx.objectStore(store).delete(key);
        tx.oncomplete = function () { res(true); };
        tx.onerror = function () { res(false); };
      });
    }).catch(function () { return false; });
  }

  function keys(store) {
    return open().then(function (d) {
      if (!d) {
        var out = [], p = lsKey(store);
        for (var i = 0; i < localStorage.length; i++) {
          var k = localStorage.key(i);
          if (k && k.indexOf(p) === 0) out.push(k.slice(p.length));
        }
        return out;
      }
      return new Promise(function (res) {
        var tx = d.transaction(store, 'readonly');
        var r = tx.objectStore(store).getAllKeys();
        r.onsuccess = function () { res(r.result || []); };
        r.onerror = function () { res([]); };
      });
    }).catch(function () { return []; });
  }

  function all(store) {
    return open().then(function (d) {
      if (!d) return [];
      return new Promise(function (res) {
        var tx = d.transaction(store, 'readonly');
        var r = tx.objectStore(store).getAll();
        r.onsuccess = function () { res(r.result || []); };
        r.onerror = function () { res([]); };
      });
    }).catch(function () { return []; });
  }

  g.DB = { get: get, put: put, del: del, keys: keys, all: all, open: open };
})(window);
