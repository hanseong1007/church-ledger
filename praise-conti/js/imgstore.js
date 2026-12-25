/* ══════════════════════════════════════════════════════════════
   🎵 찬양콘티 — imgstore.js (v1.3.0 신규)
   악보 이미지 전용 저장소 — IndexedDB `praise_conti_img_db` (APK 는 네이티브 파일 브리지)

   · state(localStorage praise_conti_state_v1) 에는 악보 base64(data:image/...)를 절대 넣지 않는다.
     state 안에는 짧은 참조 ID(`idb:img_xxxx`)만 남는다 → saveState() JSON 이 수 KB 로 가벼워짐.
   · v1.2.0 이하에서 state 안에 들어 있던 data:image/... (_url 등) 와
     옛 저장소(praise-conti IndexedDB / pblob_ localStorage) 이미지를 첫 실행 때 자동으로 이리로 옮긴다.
   · 메모리 캐시(Map)로 같은 이미지를 다시 읽지 않고, 목록·홈 화면은 이미지를 아예 올리지 않는다.
   ══════════════════════════════════════════════════════════════ */
window.PC = window.PC || {};
(function () {
  'use strict';
  const PC = window.PC;
  const bridge = (typeof window.PraiseConti !== 'undefined') ? window.PraiseConti : null;

  const DB_NAME = 'praise_conti_img_db';
  const DB_VER = 1;
  const STORE = 'images';
  const LEGACY_DB = 'praise-conti';     /* v1.2.0 이하 브라우저 IndexedDB */
  const LEGACY_STORE = 'blobs';
  const LEGACY_LS = 'pblob_';           /* v1.2.0 이하 localStorage 폴백 키 접두어 */
  const REF_PREFIX = 'idb:img_';
  const SHEET_EXTRA_KEYS = ['_url', '_pendingUrl', 'data', 'dataUrl', 'src', 'base64', 'image'];

  function isDataUrl(v) { return typeof v === 'string' && v.indexOf('data:image/') === 0; }
  const CACHE_MAX = 8;   /* 메모리 캐시 상한 — 최근에 본 악보 몇 장만 유지 */
  function cacheSet(id, v) {
    if (imgStore.cache.has(id)) imgStore.cache.delete(id);
    imgStore.cache.set(id, v);
    while (imgStore.cache.size > CACHE_MAX) {
      const first = imgStore.cache.keys().next().value;
      imgStore.cache.delete(first);
    }
  }
  function isRef(v) { return typeof v === 'string' && v.indexOf(REF_PREFIX) === 0; }

  function openIdb(name, version, onUpgrade) {
    return new Promise(function (res, rej) {
      let req;
      try { req = indexedDB.open(name, version); } catch (e) { rej(e); return; }
      if (onUpgrade) req.onupgradeneeded = function () { try { onUpgrade(req.result); } catch (e) { } };
      req.onsuccess = function () { res(req.result); };
      req.onerror = function () { rej(req.error || new Error('indexedDB open failed')); };
      req.onblocked = function () { rej(new Error('indexedDB blocked')); };
    });
  }

  function txDone(tx) {
    return new Promise(function (res, rej) {
      tx.oncomplete = function () { res(); };
      tx.onerror = function () { rej(tx.error || new Error('indexedDB tx error')); };
      tx.onabort = function () { rej(tx.error || new Error('indexedDB tx abort')); };
    });
  }

  const imgStore = PC.imgStore = {
    DB_NAME: DB_NAME,
    STORE: STORE,
    REF_PREFIX: REF_PREFIX,
    cache: new Map(),        /* id → dataURL (메모리 캐시) */
    mode: 'ls',              /* 'idb' | 'bridge' | 'ls' */
    _db: null,
    _legacyDb: null,
    _legacyTried: false,
    lastMigration: null,

    isDataUrl: isDataUrl,
    isRef: isRef,
    newId: function () { return REF_PREFIX + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); },

    /* 저장소 준비 — APK 는 네이티브 파일 브리지, 브라우저는 IndexedDB `praise_conti_img_db` */
    async init() {
      if (bridge && PC.plat && PC.plat.isApk && typeof bridge.putBlob === 'function' && typeof bridge.getBlob === 'function') {
        imgStore.mode = 'bridge';
        return imgStore.mode;
      }
      try {
        imgStore._db = await openIdb(DB_NAME, DB_VER, function (db) {
          if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
        });
        imgStore.mode = 'idb';
      } catch (e) {
        imgStore.mode = 'ls';
      }
      return imgStore.mode;
    },

    /* 옛 브라우저 저장소(praise-conti IndexedDB)에서 한 번만 읽어 온다 */
    async _legacyGet(id) {
      if (!id) return null;
      if (!imgStore._legacyTried) {
        imgStore._legacyTried = true;
        try {
          imgStore._legacyDb = await new Promise(function (res, rej) {
            let req;
            try { req = indexedDB.open(LEGACY_DB); } catch (e) { rej(e); return; }
            req.onupgradeneeded = function () { try { req.transaction.abort(); } catch (e) { } };
            req.onsuccess = function () { res(req.result); };
            req.onerror = function () { rej(req.error || new Error('legacy open')); };
            req.onblocked = function () { rej(new Error('legacy blocked')); };
          });
        } catch (e) { imgStore._legacyDb = null; }
      }
      if (imgStore._legacyDb) {
        try {
          const v = await new Promise(function (res) {
            try {
              const tx = imgStore._legacyDb.transaction(LEGACY_STORE, 'readonly');
              const rq = tx.objectStore(LEGACY_STORE).get(id);
              rq.onsuccess = function () { res(rq.result || null); };
              rq.onerror = function () { res(null); };
            } catch (e) { res(null); }
          });
          if (isDataUrl(v)) return v;
        } catch (e) { }
      }
      try {
        const lv = localStorage.getItem(LEGACY_LS + id);
        if (isDataUrl(lv)) return lv;
      } catch (e) { }
      if (bridge && typeof bridge.getBlob === 'function') {
        try { const bv = bridge.getBlob(id); if (isDataUrl(bv)) return bv; } catch (e) { }
      }
      return null;
    },

    /* 이미지 저장 — id 를 주지 않으면 새 `idb:img_xxxx` 참조를 만들어 돌려준다.
       skipCache=true 면 메모리 캐시에 남기지 않는다 (마이그레이션·가져오기처럼 대량 이동용 — 목록/홈 메모리 절약) */
    async put(dataUrl, id, skipCache) {
      if (!isDataUrl(dataUrl)) throw new Error('이미지 데이터가 아니에요');
      const ref = id || imgStore.newId();
      if (!skipCache) cacheSet(ref, dataUrl);
      if (imgStore.mode === 'bridge') {
        try { bridge.putBlob(ref, dataUrl); return ref; }
        catch (e) { imgStore.cache.delete(ref); throw new Error('악보 이미지를 저장하지 못했어요'); }
      }
      if (imgStore.mode === 'idb') {
        try {
          const tx = imgStore._db.transaction(STORE, 'readwrite');
          tx.objectStore(STORE).put(dataUrl, ref);
          await txDone(tx);
          return ref;
        } catch (e) {
          imgStore.cache.delete(ref);
          throw new Error('기기 저장 공간이 부족해요');
        }
      }
      try { localStorage.setItem(LEGACY_LS + ref, dataUrl); return ref; }
      catch (e) { imgStore.cache.delete(ref); throw new Error('기기 저장 공간이 부족해요'); }
    },

    /* PC.blobs.put(id, dataUrl) 호환 — id 가 있으면 그 참조 그대로 저장 */
    async putWithId(id, dataUrl) {
      return imgStore.put(dataUrl, id || null);
    },

    /* 메모리 캐시에 이미 있는 dataURL 을 동기로 돌려준다 (없으면 null) */
    url(id) { return id && imgStore.cache.has(id) ? imgStore.cache.get(id) : null; },

    async get(id) {
      if (!id) return null;
      if (imgStore.cache.has(id)) return imgStore.cache.get(id);
      if (isDataUrl(id)) return id;                       /* 옛 state 가 base64 를 그대로 들고 있던 경우 */
      let v = null;
      if (imgStore.mode === 'bridge') {
        try { v = bridge.getBlob(id); } catch (e) { v = null; }
      } else if (imgStore.mode === 'idb') {
        v = await new Promise(function (res) {
          try {
            const tx = imgStore._db.transaction(STORE, 'readonly');
            const rq = tx.objectStore(STORE).get(id);
            rq.onsuccess = function () { res(rq.result || null); };
            rq.onerror = function () { res(null); };
          } catch (e) { res(null); }
        });
      } else {
        try { v = localStorage.getItem(LEGACY_LS + id); } catch (e) { v = null; }
      }
      if (!v) v = await imgStore._legacyGet(id);
      if (v && isDataUrl(v)) { cacheSet(id, v); return v; }
      return null;
    },

    async has(id) {
      if (!id) return false;
      if (imgStore.cache.has(id)) return true;
      return !!(await imgStore.get(id));
    },

    async del(id) {
      if (!id) return;
      imgStore.cache.delete(id);
      if (imgStore.mode === 'bridge') { try { bridge.delBlob(id); } catch (e) { } return; }
      if (imgStore.mode === 'idb') {
        await new Promise(function (res) {
          try {
            const tx = imgStore._db.transaction(STORE, 'readwrite');
            tx.objectStore(STORE).delete(id);
            tx.oncomplete = function () { res(); };
            tx.onerror = function () { res(); };
            tx.onabort = function () { res(); };
          } catch (e) { res(); }
        });
        return;
      }
      try { localStorage.removeItem(LEGACY_LS + id); } catch (e) { }
    },

    /* 저장된 이미지 개수·총 용량(대략) */
    async stats() {
      const out = { mode: imgStore.mode, count: 0, bytes: 0 };
      try {
        if (imgStore.mode === 'idb') {
          out.count = await new Promise(function (res) {
            try { const rq = imgStore._db.transaction(STORE, 'readonly').objectStore(STORE).count(); rq.onsuccess = function () { res(rq.result || 0); }; rq.onerror = function () { res(0); }; } catch (e) { res(0); }
          });
        } else if (imgStore.mode === 'bridge' && typeof bridge.listBlobs === 'function') {
          try { const list = bridge.listBlobs(); out.count = list ? list.length : 0; } catch (e) { }
        }
      } catch (e) { }
      imgStore.cache.forEach(function (v) { out.bytes += v.length; });
      return out;
    },

    /* ── v1.2.0 → v1.3.0 자동 마이그레이션 ──
       state 안의 모든 data:image/... (sheets[]._url · id 자체 등)을 이미지 저장소로 옮기고
       state 에는 `idb:img_xxxx` 참조만 남긴다. 옛 저장소의 이미지도 새 저장소로 옮긴다. */
    async migrateState(state) {
      const report = { inline: 0, remapped: 0, failed: 0, changed: false, bytesBefore: 0, bytesAfter: 0, refs: [] };
      if (!state || typeof state !== 'object') return report;
      try { report.bytesBefore = JSON.stringify(state).length; } catch (e) { report.bytesBefore = 0; }
      const visited = new Set();

      async function convertSheet(sheet) {
        if (!sheet || typeof sheet !== 'object' || visited.has(sheet)) return;
        visited.add(sheet);
        let dataUrl = null;
        if (isDataUrl(sheet.id)) dataUrl = sheet.id;
        for (let i = 0; i < SHEET_EXTRA_KEYS.length && !dataUrl; i++) {
          const k = SHEET_EXTRA_KEYS[i];
          if (isDataUrl(sheet[k])) dataUrl = sheet[k];
        }
        try {
          if (dataUrl) {
            const nid = await imgStore.put(dataUrl, null, true);
            sheet.id = nid; report.inline++; report.changed = true; report.refs.push(nid);
          } else if (sheet.id && !isRef(sheet.id)) {
            /* 옛 참조(sh_xxx) → bytes 를 읽어 새 `idb:img_...` 참조로 옮긴다 */
            const bytes = await imgStore.get(sheet.id);
            if (bytes && isDataUrl(bytes)) {
              const oldId = sheet.id;
              const nid = await imgStore.put(bytes, null, true);
              imgStore.cache.delete(oldId);
              sheet.id = nid; report.remapped++; report.changed = true; report.refs.push(nid);
              /* 옛 저장소가 차지하던 자리는 정리 (새 참조에 이미 저장됨) */
              try {
                if (imgStore.mode === 'bridge') { bridge.delBlob(oldId); }
                else if (imgStore.mode === 'idb') { localStorage.removeItem(LEGACY_LS + oldId); }
              } catch (e) { }
            }
          }
        } catch (e) { report.failed++; }
        for (let i = 0; i < SHEET_EXTRA_KEYS.length; i++) {
          const k = SHEET_EXTRA_KEYS[i];
          if (k in sheet) { delete sheet[k]; report.changed = true; }
        }
      }

      async function sweep(node, depth) {
        if (node == null || depth > 8) return;
        if (Array.isArray(node)) { for (const x of node) await sweep(x, depth + 1); return; }
        if (typeof node !== 'object') return;
        if (visited.has(node)) return;
        visited.add(node);
        const keys = Object.keys(node);
        for (const k of keys) {
          const v = node[k];
          if (isDataUrl(v)) {
            try {
              const nid = await imgStore.put(v, null, true);
              node[k] = nid; report.inline++; report.changed = true; report.refs.push(nid);
            } catch (e) { report.failed++; }
          } else if (v && typeof v === 'object') {
            await sweep(v, depth + 1);
          }
        }
      }

      for (const song of (state.songs || [])) {
        for (const sh of (song.sheets || [])) await convertSheet(sh);
        await sweep(song, 0);
      }
      for (const c of (state.contis || [])) await sweep(c, 0);
      await sweep(state.settings || {}, 0);

      if (report.changed) {
        try { report.bytesAfter = JSON.stringify(state).length; } catch (e) { report.bytesAfter = 0; }
      } else {
        report.bytesAfter = report.bytesBefore;
      }
      report.refs = report.refs.slice(0, 20);
      imgStore.lastMigration = report;
      return report;
    },

    /* 백업(.json)·콘티 파일(.pconti)·시트 동기화에서 들어온 images{옛ID: dataURL} 를
       새 참조(`idb:img_...`)로 바꿔 저장하고, songs[].sheets[].id 를 새 참조로 바꿔 준다. */
    async importImages(images, songs) {
      const map = {};
      let n = 0;
      const src = images || {};
      for (const oldId in src) {
        if (!isDataUrl(src[oldId])) continue;
        try { map[oldId] = await imgStore.put(src[oldId], null, true); n++; } catch (e) { }
      }
      for (const s of (songs || [])) {
        for (const sh of ((s && s.sheets) || [])) {
          if (!sh) continue;
          let dataUrl = null;
          if (isDataUrl(sh.id)) dataUrl = sh.id;
          if (!dataUrl && isDataUrl(sh._url)) dataUrl = sh._url;   /* v1.2.0 이하 백업: state 안에 base64 직접 포함 */
          if (dataUrl) {
            try { sh.id = await imgStore.put(dataUrl, null, true); n++; } catch (e) { }
          } else if (sh.id && map[sh.id]) {
            sh.id = map[sh.id];
          }
          delete sh._url; delete sh.data; delete sh.dataUrl; delete sh.src;
        }
      }
      return n;
    }
  };

  /* ── PC.blobs 호환 파사드 (기존 코드·시험·동기화는 그대로 PC.blobs.* 를 쓴다) ── */
  PC.blobs = {
    get cache() { return imgStore.cache; },
    get mode() { return imgStore.mode; },
    get _db() { return imgStore._db; },
    init: function () { return imgStore.init(); },
    put: function (id, dataUrl) { return imgStore.putWithId(id, dataUrl); },
    get: function (id) { return imgStore.get(id); },
    del: function (id) { return imgStore.del(id); }
  };

  /* ── 이미지 로더 (dataURL → HTMLImageElement 캐시) ── */
  const imgCache = new Map();
  PC.img = {
    load(id) {
      if (imgCache.has(id)) return imgCache.get(id);
      const p = imgStore.get(id).then(function (d) {
        return new Promise(function (res, rej) {
          if (!d) return rej(new Error('악보 이미지를 찾을 수 없어요'));
          const im = new Image(); im.onload = function () { res(im); }; im.onerror = function () { rej(new Error('악보 이미지를 읽지 못했어요')); }; im.src = d;
        });
      });
      imgCache.set(id, p);
      p.catch(function () { imgCache.delete(id); });
      return p;
    },
    drop(id) { imgCache.delete(id); },
    clear() { imgCache.clear(); }
  };
})();
