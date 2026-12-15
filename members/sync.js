/* ══════════════════════════════════════════════════════════════════
   덕신교회 성도 관리 — 모든 기기 암호화 동기화 (교회 구글 시트)

   · 성도 명부 · 심방 기록 · 기도제목을 한 덩어리로 AES-GCM(PBKDF2) 암호화해
     교회 시트(Apps Script /exec)에 올립니다. 시트에는 `enc` 로 시작하는
     암호문만 남으므로 시트를 열어도 이름·연락처는 보이지 않습니다.
   · 방(슬롯) 이름은 '성도 관리 열쇠'(기본값: 통합 비밀번호)에서 뽑습니다.
     그래서 열쇠가 같으면 같은 명부, 다르면 서로 다른 명부가 됩니다.
   · 다른 기기가 먼저 올렸으면 받아서 합친(merge) 뒤 다시 올립니다 —
     두 기기에서 동시에 입력해도 자료가 사라지지 않습니다.
   · 자동 동기화는 조용히 돕니다(알림 없음). 수동으로 누를 때만 알려 줍니다.
   ══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var SYNC_URL = 'https://script.google.com/macros/s/AKfycbxGfR4B0Em4UcfsIU3A5rMyk2tlCmno5tBUbmnLz_0XakP9OoxcsBgCugvdZrRMdDT7Rg/exec';
  var LS = 'members.sync.v1';
  var SALT_HEAD = 'dkp-members-v1|';
  var ITERS = 150000;
  var CHUNK = 38000;
  var POLL_MS = 60000;

  var cfg = load();
  var hook = { getDoc: null, applyDoc: null, merge: null, onStatus: null };
  var secret = '';
  var slot = '';
  var busy = false;
  var timer = null;
  var lastError = '';

  /* ── 설정 저장 ─────────────────────────────────────── */
  function load() {
    var o = {};
    try { o = JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch (e) { o = {}; }
    return {
      auto: o.auto !== false,
      custom: typeof o.custom === 'string' ? o.custom : '',
      salts: (o.salts && typeof o.salts === 'object') ? o.salts : {},
      lastPush: Number(o.lastPush || 0),
      lastSeen: Number(o.lastSeen || 0),
      lastAt: Number(o.lastAt || 0),
      device: o.device || ''
    };
  }
  function save() {
    try { localStorage.setItem(LS, JSON.stringify(cfg)); } catch (e) { }
  }

  /* ── 암호 도구 ─────────────────────────────────────── */
  var enc = new TextEncoder(), dec = new TextDecoder();
  function haveCrypto() { return !!(window.crypto && window.crypto.subtle); }
  function b64(buf) {
    var u = new Uint8Array(buf), s = '';
    for (var i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function unb64(s) {
    var bin = atob(String(s || '')), u = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
  }
  async function sha256hex(s) {
    var d = await crypto.subtle.digest('SHA-256', enc.encode(String(s)));
    var u = new Uint8Array(d), out = '';
    for (var i = 0; i < u.length; i++) out += ('0' + u[i].toString(16)).slice(-2);
    return out;
  }
  async function deriveKey(pass, saltBytes) {
    var base = await crypto.subtle.importKey('raw', enc.encode(String(pass)), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: saltBytes, iterations: ITERS, hash: 'SHA-256' },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function aesEnc(key, obj) {
    var iv = crypto.getRandomValues(new Uint8Array(12));
    var ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, enc.encode(JSON.stringify(obj)));
    return { iv: b64(iv), ct: b64(ct) };
  }
  async function aesDec(key, box) {
    var pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, key, unb64(box.ct));
    return JSON.parse(dec.decode(pt));
  }

  /* ── 서버 ──────────────────────────────────────────── */
  async function api(body) {
    var ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var t = setTimeout(function () { if (ctl) ctl.abort(); }, 20000);
    var r;
    try {
      r = await fetch(SYNC_URL, {
        method: 'POST', cache: 'no-store', redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(body),
        signal: ctl ? ctl.signal : undefined
      });
    } finally { clearTimeout(t); }
    var txt = await r.text();
    var j = null;
    try { j = JSON.parse(txt); } catch (e) { }
    if (!j || j.ok === false) throw new Error((j && (j.message || j.error)) || '시트에 연결하지 못했습니다');
    return j;
  }

  function deviceName() {
    var ua = navigator.userAgent || '';
    var os = /Android/i.test(ua) ? '안드로이드' : /iPhone|iPad|iPod/i.test(ua) ? '아이폰' : /Windows/i.test(ua) ? 'PC(윈도우)' : /Mac/i.test(ua) ? 'PC(맥)' : '기기';
    return os;
  }

  /* ── 상태 표시 ─────────────────────────────────────── */
  function status(txt, kind) {
    try { if (hook.onStatus) hook.onStatus(txt, kind || ''); } catch (e) { }
  }
  function agoText(ts) {
    if (!ts) return '';
    var d = Math.floor((Date.now() - ts) / 1000);
    if (d < 10) return '방금';
    if (d < 60) return d + '초 전';
    if (d < 3600) return Math.floor(d / 60) + '분 전';
    if (d < 86400) return Math.floor(d / 3600) + '시간 전';
    return new Date(ts).toLocaleDateString('ko-KR');
  }

  /* ── 열쇠·방 ───────────────────────────────────────── */
  async function setSecret(s, opts) {
    s = String(s || '');
    if (s === secret && slot) return true;
    secret = s;
    slot = s ? (await sha256hex(SALT_HEAD + s)).slice(0, 48) : '';
    if (opts && opts.remember !== false) {
      cfg.device = deviceName();
      save();
    }
    return !!slot;
  }
  function hasSecret() { return !!secret; }
  function getCustomKey() { return cfg.custom || ''; }
  function setCustomKey(k) {
    cfg.custom = String(k || '');
    save();
  }
  function keyLabel() {
    return cfg.custom ? '교회 공용 열쇠' : '통합 비밀번호';
  }
  function lastAt() { return cfg.lastAt; }
  function isAuto() { return !!cfg.auto; }

  /* ── 암호화 봉투 만들기/풀기 ───────────────────────── */
  async function pack(doc) {
    var salt = cfg.salts[slot] ? unb64(cfg.salts[slot]) : crypto.getRandomValues(new Uint8Array(16));
    var key = await deriveKey(secret, salt);
    var payload = {
      v: 1,
      savedAt: Number(doc.savedAt) || Date.now(),
      device: deviceName(),
      members: doc.members || [],
      visits: doc.visits || [],
      prayers: doc.prayers || [],
      seq: Number(doc.seq) || 0
    };
    var box = await aesEnc(key, payload);
    cfg.salts[slot] = b64(salt);
    save();
    var env = { v: 1, app: 'deoksin-members', salt: b64(salt), iters: ITERS, box: box };
    var raw = JSON.stringify(env);
    var chunks = [];
    for (var i = 0; i < raw.length; i += CHUNK) chunks.push(raw.slice(i, i + CHUNK));
    return { chunks: chunks, savedAt: payload.savedAt };
  }
  async function unpack(chunks) {
    var env = JSON.parse((chunks || []).join(''));
    if (!env || !env.box) throw new Error('자료를 읽지 못했습니다');
    var salt = unb64(env.salt);
    var key = await deriveKey(secret, salt);
    var data = await aesDec(key, env.box);
    cfg.salts[slot] = env.salt;
    save();
    return data;
  }

  /* 다른 열쇠로 올려 둔 자료 읽기(열쇠를 바꾸기 전 자료를 옮길 때) */
  async function pullWith(otherSecret) {
    var s = String(otherSecret || '');
    if (!s) return null;
    var otherSlot = (await sha256hex(SALT_HEAD + s)).slice(0, 48);
    var meta;
    try { meta = await api({ action: 'meta', slot: otherSlot }); } catch (e) { return null; }
    if (!meta || !meta.updatedAt) return null;
    var r;
    try { r = await api({ action: 'pull', slot: otherSlot }); } catch (e) { return null; }
    if (!r || !r.chunks || !r.chunks.length) return null;
    try {
      var env = JSON.parse(r.chunks.join(''));
      var key = await deriveKey(s, unb64(env.salt));
      return await aesDec(key, env.box);
    } catch (e) { return null; }
  }

  /* ── 맞추기 ────────────────────────────────────────── */
  async function syncNow(o) {
    var manual = !!(o && o.manual);
    if (!slot || !secret) return false;
    if (busy) return false;
    if (!haveCrypto()) { status('이 브라우저에서는 암호화를 쓸 수 없습니다', 'err'); return false; }
    busy = true;
    status('시트와 맞추는 중…', 'busy');
    try {
      var meta = null;
      try {
        meta = await api({ action: 'meta', slot: slot });
      } catch (e) {
        lastError = (e && e.message) || '연결 실패';
        status('시트에 연결하지 못했습니다 · 이 기기에 저장됨', 'err');
        if (manual && hook.onStatus) { }
        return false;
      }
      var remoteAt = Number((meta && meta.updatedAt) || 0);
      var mineAt = Number(cfg.lastPush || 0);
      var doc = hook.getDoc ? hook.getDoc() : null;
      if (!doc) { busy = false; return false; }
      var dirty = Number(doc.savedAt || 0) > mineAt + 500;

      var remote = null;
      if (remoteAt && Math.abs(remoteAt - mineAt) > 1200) {
        try {
          var r = await api({ action: 'pull', slot: slot });
          if (r && r.chunks && r.chunks.length) remote = await unpack(r.chunks);
        } catch (e) {
          remote = null;
        }
      }

      if (remote && hook.merge && hook.applyDoc) {
        var merged = hook.merge(doc, remote);
        doc = merged;
        hook.applyDoc(merged, { remote: true });
      }

      if (remote || dirty || !remoteAt) {
        var savedAt = Date.now();
        var packed = await pack(doc);
        await api({
          action: 'push', slot: slot, updatedAt: savedAt, savedAt: savedAt,
          device: deviceName(), chunks: packed.chunks
        });
        cfg.lastPush = savedAt;
        cfg.lastSeen = savedAt;
        if (hook.applyDoc) hook.applyDoc(Object.assign({}, doc, { savedAt: savedAt }), { silent: true });
      } else {
        cfg.lastSeen = remoteAt;
      }

      cfg.lastAt = Date.now();
      lastError = '';
      save();
      var n = (doc.members || []).length;
      status('시트와 맞춤 · 성도 ' + n + '명 · ' + agoText(cfg.lastAt), 'ok');
      return true;
    } catch (e) {
      lastError = (e && e.message) || '동기화 실패';
      status('시트와 맞추지 못했습니다 · 이 기기에 저장됨', 'err');
      return false;
    } finally {
      busy = false;
    }
  }

  /* ── 자동 맞추기 ───────────────────────────────────── */
  function startAuto() {
    stopAuto();
    if (!cfg.auto) return;
    timer = setInterval(function () {
      if (document.hidden) return;
      if (!navigator.onLine) return;
      syncNow({ manual: false });
    }, POLL_MS);
    window.addEventListener('online', function () { syncNow({ manual: false }); });
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) syncNow({ manual: false });
    });
  }
  function stopAuto() {
    if (timer) { clearInterval(timer); timer = null; }
  }
  function setAuto(on) {
    cfg.auto = !!on;
    save();
    if (cfg.auto) startAuto(); else stopAuto();
  }

  /* ── 손으로 맞추기(설정 화면) ──────────────────────── */
  async function syncManual() {
    return syncNow({ manual: true });
  }

  window.MembersSync = {
    init: function (h) {
      hook.getDoc = h.getDoc || null;
      hook.applyDoc = h.applyDoc || null;
      hook.merge = h.merge || null;
      hook.onStatus = h.onStatus || null;
    },
    setSecret: setSecret,
    hasSecret: hasSecret,
    getCustomKey: getCustomKey,
    setCustomKey: setCustomKey,
    keyLabel: keyLabel,
    lastAt: lastAt,
    agoText: agoText,
    isAuto: isAuto,
    setAuto: setAuto,
    startAuto: startAuto,
    stopAuto: stopAuto,
    syncNow: syncManual,
    pullWith: pullWith,
    deviceName: deviceName,
    error: function () { return lastError; }
  };
})();
