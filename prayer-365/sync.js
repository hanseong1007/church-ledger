/* ══════════════════════════════════════════════════════════════════════
   3040챌린지 — 구글 시트 암호화 동기화

   · 이름(계정) · 책자 · 읽음 · 묵상 나눔 · 마지막 읽은 시각을 한 덩어리로
     AES-GCM 으로 암호화해 Apps Script(prayer-365/apps-script/Code.gs)에 올립니다.
   · 이미 배포된 웹 앱 주소가 기본으로 들어 있어, 따로 설정하지 않아도 연결됩니다.
   · 20초마다, 그리고 앱을 열거나 화면을 다시 볼 때 새 나눔을 받아 와
     카톡처럼 빨간 숫자 배지가 바로 뜹니다.
   · 사진은 용량이 커서 올리지 않습니다(각 기기에 그대로).
   ══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var S = window.P365;
  if (!S) return;

  var LSKEY = 'prayer365.sync';
  var POLL_MS = 20000;

  /* ── 기본 연결 (이미 배포해 둔 구글 시트 웹 앱) ─────────────────
     · 주소는 코드에 그대로 두고, 공유 암호는 그대로 적지 않고 한 번 섞어 둡니다.
     · 기기에 저장된 설정이 비어 있으면 아래 값으로 자동으로 채워집니다. */
  var DEFAULT_SYNC_URL = 'https://script.google.com/macros/s/AKfycbxIXFgQ0pqidLnTjQfJk7qFGfV5RtwPhLqq0eL49_cCx1W8V0JYf3a0xbAZH-s2DMk1Yw/exec';
  var DEFAULT_SYNC_KEY = (function () {
    var mix = [0x7f, 0x7b, 0x7f, 0x7c, 0x21, 0x26, 0x3c, 0x24, 0x20, 0x2a, 0x2b];
    return mix.reverse().map(function (c) { return String.fromCharCode(c ^ 0x4f); }).join('');
  })();

  var cfg = load();
  var busy = false, timer = null, soonTimer = null;

  function load() {
    try { return JSON.parse(localStorage.getItem(LSKEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function useDefaultIfEmpty() {
    if (cfg.off) return;                       /* 관리자가 [연결 해제]를 누른 기기 */
    if (!cfg.url) cfg.url = DEFAULT_SYNC_URL;
    if (!cfg.key) cfg.key = DEFAULT_SYNC_KEY;
  }
  function saveCfg() {
    try { localStorage.setItem(LSKEY, JSON.stringify(cfg)); } catch (e) { }
  }
  useDefaultIfEmpty();
  function configured() { return !!(cfg.url && cfg.key); }
  /* 운영은 https 만. 시험(이 컴퓨터)에서만 127.0.0.1 http 를 허용합니다. */
  function okUrl(u) {
    return /^https:\/\//i.test(u) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(u);
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  /* ── 연도 키 맞추기 ───────────────────────────────────────────
     새 판은 '2026-12-09' · '책id|2026-12-09' 를 씁니다.
     아직 안 올린 옛 기기가 '12.09' 로 올려도 2026년으로 받아 줍니다. */
  var LEGACY_YEAR = 2026;
  function normIsoKey(k) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(k))) return String(k);
    var m = String(k).match(/^(\d{1,2})\.(\d{1,2})$/);
    if (!m) return '';
    return LEGACY_YEAR + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2);
  }
  function normCmtKey(key) {
    var i = key.indexOf('|');
    if (i < 0) return '';
    var iso = normIsoKey(key.slice(i + 1));
    return iso ? key.slice(0, i) + '|' + iso : '';
  }

  /* ── 암호화 (AES-GCM · PBKDF2) ───────────────────────────────── */
  function b64(buf) {
    var bytes = new Uint8Array(buf), s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  }
  function unb64(str) {
    var s = atob(str), out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  function utf8(s) { return new TextEncoder().encode(String(s)); }
  function haveCrypto() { return !!(window.crypto && window.crypto.subtle); }

  var keyCache = null, keyCacheFor = '';
  function deriveKey(pass) {
    if (keyCache && keyCacheFor === pass) return Promise.resolve(keyCache);
    var km = window.crypto.subtle.importKey('raw', utf8(pass), 'PBKDF2', false, ['deriveKey']);
    return km.then(function (k) {
      return window.crypto.subtle.deriveKey(
        { name: 'PBKDF2', salt: utf8('prayer365-sync-v1'), iterations: 120000, hash: 'SHA-256' },
        k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    }).then(function (key) { keyCache = key; keyCacheFor = pass; return key; });
  }
  function encrypt(text, pass) {
    return deriveKey(pass).then(function (key) {
      var iv = new Uint8Array(12);
      window.crypto.getRandomValues(iv);
      return window.crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, utf8(text)).then(function (ct) {
        var out = new Uint8Array(iv.length + ct.byteLength);
        out.set(iv, 0); out.set(new Uint8Array(ct), iv.length);
        return b64(out.buffer);
      });
    });
  }
  function decrypt(b64text, pass) {
    return deriveKey(pass).then(function (key) {
      var all = unb64(b64text);
      var iv = all.slice(0, 12), ct = all.slice(12);
      return window.crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv }, key, ct).then(function (buf) {
        return new TextDecoder().decode(buf);
      });
    });
  }

  /* ── 올릴 자료 (사진 제외) ───────────────────────────────────── */
  function snapshot() {
    var st = S.state;
    var books = st.books.map(function (b) {
      var nb = { id: b.id, title: b.title, short: b.short, author: b.author, publisher: b.publisher, theme: b.theme, desc: b.desc, days: {} };
      Object.keys(b.days || {}).forEach(function (k) {
        var d = b.days[k] || {};
        var nd = { prayer: d.prayer || '', verse: d.verse || '', upd: d.upd || 0 };
        /* 책자 사진 경로(data/photos/…)만 올립니다. 기기에서 담은 사진은 각 기기에 */
        if (d.photo && String(d.photo).indexOf('data:') !== 0) nd.photo = d.photo;
        if ((d.photos || []).length) nd.hasPhotos = (d.photos || []).length;
      });
      return nb;
    });
    /* 계정은 이름·역할만 올립니다(비밀번호를 쓰지 않습니다) */
    var accts = (st.accounts || []).map(function (a) {
      return { id: a.id, name: a.name, role: a.role, deleted: !!a.deleted, deletedAt: a.deletedAt || 0, createdAt: a.createdAt || 0, updatedAt: a.updatedAt || 0 };
    });
    return {
      v: 5,
      accounts: accts,
      books: books,
      reads: clone(st.reads || {}),
      /* 연도·날짜별 읽은 사람 · 입장한 사람 */
      readBy: clone(st.readBy || {}),
      visits: clone(st.visits || {}),
      comments: clone(st.comments || {}),
      cdel: clone(st.cdel || {}),
      lastReadAt: clone(st.lastReadAt || {}),
      /* 관리자가 정한 매일 오늘의 기도 알림 — 이 값 하나로 가족 전체 기기에 등록됩니다 */
      reminder: (function () {
        var r = st.reminder || {};
        var h = Number(r.h), m = Number(r.m);
        return {
          on: !!r.on,
          h: (h >= 0 && h <= 23) ? Math.floor(h) : 7,
          m: (m >= 0 && m <= 59) ? Math.floor(m) : 0,
          updatedAt: Number(r.updatedAt || 0),
          by: String(r.by || '')
        };
      })(),
      currentBook: st.currentBook,
      syncedAt: Date.now()
    };
  }

  /* ── 받은 자료 합치기 ────────────────────────────────────────── */
  function merge(remote) {
    if (!remote || typeof remote !== 'object') return false;
    var st = S.state, changed = false;
    var remChanged = false;
    var now = Date.now();

    /* 계정 — 같은 id 는 최근에 바뀐 쪽 */
    var byId = {};
    st.accounts.forEach(function (a) { byId[a.id] = a; });
    (remote.accounts || []).forEach(function (r) {
      if (!r || !r.id || !r.name) return;
      var l = byId[r.id];
      if (!l) {
        /* 같은 이름은 이미 이 기기에 있으면 받지 않습니다 */
        var dup = st.accounts.filter(function (a) { return !a.deleted && a.name === r.name; })[0];
        if (dup) return;
        st.accounts.push(clone(r)); changed = true; return;
      }
      if ((r.updatedAt || 0) > (l.updatedAt || 0)) {
        Object.keys(r).forEach(function (k) { l[k] = r[k]; });
        changed = true;
      }
    });

    /* 책자 · 날짜 */
    (remote.books || []).forEach(function (rb) {
      if (!rb || !rb.id) return;
      var lb = st.books.filter(function (b) { return b.id === rb.id; })[0];
      if (!lb) {
        var nb = clone(rb); nb.days = nb.days || {};
        st.books.push(nb); changed = true;
        return;
      }
      ['title', 'short', 'author', 'publisher', 'theme', 'desc'].forEach(function (k) {
        if (!lb[k] && rb[k]) { lb[k] = rb[k]; changed = true; }
      });
      Object.keys(rb.days || {}).forEach(function (k) {
        var rd = rb.days[k] || {};
        var ld = lb.days[k];
        if (!ld) {
          var nd = clone(rd); nd.photos = [];
          lb.days[k] = nd; changed = true; return;
        }
        if ((rd.upd || 0) > (ld.upd || 0)) {
          var keep = ld.photos || [];
          var merged = clone(rd);
          merged.photos = keep;
          lb.days[k] = merged;
          changed = true;
        }
      });
    });

    /* 읽음 표시 — 둘 중 하나라도 읽었으면 읽음 (연도별 키 그대로) */
    Object.keys(remote.reads || {}).forEach(function (bid) {
      var lr = st.reads[bid] || {};
      var rr = remote.reads[bid] || {};
      Object.keys(rr).forEach(function (k0) {
        var k = normIsoKey(k0);
        if (!k) return;
        if (rr[k0] && !lr[k]) { lr[k] = rr[k0]; changed = true; }
      });
      st.reads[bid] = lr;
    });

    /* 나눔 — id 로 합치고, 최근에 고친 쪽을 남깁니다 */
    Object.keys(remote.comments || {}).forEach(function (key0) {
      var key = normCmtKey(key0);
      if (!key) return;
      var rl = Array.isArray(remote.comments[key0]) ? remote.comments[key0] : [];
      if (!rl.length) return;
      if (!st.comments[key]) st.comments[key] = [];
      var map = {};
      st.comments[key].forEach(function (c) { map[c.id] = c; });
      rl.forEach(function (rc) {
        if (!rc || !rc.id) return;
        var lc = map[rc.id];
        if (!lc) { st.comments[key].push(clone(rc)); changed = true; return; }
        if ((rc.editedAt || rc.at || 0) > (lc.editedAt || lc.at || 0)) {
          lc.text = rc.text; lc.who = rc.who; lc.uid = rc.uid || lc.uid;
          lc.at = rc.at || lc.at; lc.editedAt = rc.editedAt;
          changed = true;
        }
      });
    });
    Object.keys(remote.cdel || {}).forEach(function (id) {
      if (!st.cdel[id]) { st.cdel[id] = remote.cdel[id]; changed = true; }
    });
    /* 지워진 나눔 걷어내기 */
    Object.keys(st.comments).forEach(function (key) {
      var before = st.comments[key].length;
      st.comments[key] = st.comments[key].filter(function (c) { return !st.cdel[c.id]; });
      if (st.comments[key].length !== before) changed = true;
      if (!st.comments[key].length) delete st.comments[key];
    });

    /* 마지막 읽은 시각 — 더 나중 것 */
    Object.keys(remote.lastReadAt || {}).forEach(function (uid) {
      var lru = st.lastReadAt[uid] || (st.lastReadAt[uid] = {});
      var rru = remote.lastReadAt[uid] || {};
      Object.keys(rru).forEach(function (bid) {
        var lrb = lru[bid] || (lru[bid] = {});
        var rrb = rru[bid] || {};
        Object.keys(rrb).forEach(function (k0) {
          var k = normIsoKey(k0);
          if (!k) return;
          if ((rrb[k0] || 0) > (lrb[k] || 0)) { lrb[k] = rrb[k0]; changed = true; }
        });
      });
    });

    /* 그 날을 읽은 사람 — 사람마다 더 나중 시각 */
    Object.keys(remote.readBy || {}).forEach(function (bid) {
      var lrb = st.readBy[bid] || (st.readBy[bid] = {});
      var rrb = remote.readBy[bid] || {};
      Object.keys(rrb).forEach(function (k0) {
        var iso = normIsoKey(k0);
        if (!iso) return;
        var rmap = rrb[k0];
        if (!rmap || typeof rmap !== 'object') return;
        var lmap = lrb[iso] || (lrb[iso] = {});
        Object.keys(rmap).forEach(function (uid) {
          var t = Number(rmap[uid] || 0);
          if (t > Number(lmap[uid] || 0)) { lmap[uid] = t; changed = true; }
        });
      });
    });

    /* 그 날 입장한 사람 — 처음은 이른 쪽, 마지막은 늦은 쪽, 횟수는 큰 쪽 */
    Object.keys(remote.visits || {}).forEach(function (k0) {
      var iso = normIsoKey(k0);
      if (!iso) return;
      var rv = remote.visits[k0];
      if (!rv || typeof rv !== 'object') return;
      var lv = st.visits[iso] || (st.visits[iso] = {});
      Object.keys(rv).forEach(function (uid) {
        var r = rv[uid] || {};
        var f2 = Number(r.f || r.l || 0), l2 = Number(r.l || r.f || 0), n2 = Number(r.n || 1) || 1;
        var l = lv[uid];
        if (!l) { lv[uid] = { f: f2 || l2, l: l2 || f2, n: n2 }; changed = true; return; }
        var f1 = Number(l.f || 0), l1 = Number(l.l || 0), n1 = Number(l.n || 1) || 1;
        var nf = (f1 && f2) ? Math.min(f1, f2) : (f1 || f2);
        var nl = Math.max(l1, l2);
        var nn = Math.max(n1, n2);
        if (nf !== f1 || nl !== l1 || nn !== n1) {
          lv[uid] = { f: nf || nl, l: nl, n: nn };
          changed = true;
        }
      });
    });

    /* 매일 오늘의 기도 알림(관리자 설정) — 더 나중에 정한 쪽을 쓰고, 이 기기 알람을 바로 맞춥니다 */
    if (remote.reminder && typeof remote.reminder === 'object') {
      var rr = remote.reminder;
      var lr = st.reminder || (st.reminder = { on: false, h: 7, m: 0, updatedAt: 0 });
      var ru = Number(rr.updatedAt || 0);
      if (ru > Number(lr.updatedAt || 0)) {
        var rh = Number(rr.h), rmin = Number(rr.m);
        st.reminder = {
          on: !!rr.on,
          h: (rh >= 0 && rh <= 23) ? Math.floor(rh) : 7,
          m: (rmin >= 0 && rmin <= 59) ? Math.floor(rmin) : 0,
          updatedAt: ru
        };
        if (rr.by) st.reminder.by = String(rr.by);
        changed = true;
        remChanged = true;
      }
    }
    if (remChanged && window.P365Notify && window.P365Notify.applyGlobal) {
      /* 받자마자 이 휴대폰 알람을 관리자가 정한 시각으로 다시 잡습니다 */
      try { window.P365Notify.applyGlobal(); } catch (e) { }
    }

    return changed;
  }

  /* ── 서버와 주고받기 ─────────────────────────────────────────── */
  function fetchJson(url, opts, ms) {
    var ctrl = null, t = null;
    var o = opts || {};
    if (window.AbortController) { ctrl = new AbortController(); o.signal = ctrl.signal; }
    if (ms) t = setTimeout(function () { if (ctrl) ctrl.abort(); }, ms);
    return fetch(url, o).then(function (r) {
      return r.text().then(function (txt) {
        var obj = null;
        try { obj = JSON.parse(txt); } catch (e) { }
        if (!obj) throw new Error(r.ok ? 'bad-json' : ('http-' + r.status));
        return obj;
      });
    }).then(function (v) { if (t) clearTimeout(t); return v; }, function (e) { if (t) clearTimeout(t); throw e; });
  }

  function pull() {
    var url = cfg.url + (cfg.url.indexOf('?') >= 0 ? '&' : '?') + 'action=get&key=' + encodeURIComponent(cfg.key) + '&t=' + Date.now();
    return fetchJson(url, { method: 'GET', cache: 'no-store' }, 20000);
  }
  function push(rev, data) {
    return fetchJson(cfg.url, {
      method: 'POST', cache: 'no-store',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },   /* Apps Script CORS 단순 요청 */
      body: JSON.stringify({ action: 'push', key: cfg.key, rev: rev, data: data })
    }, 25000);
  }

  function statusText() {
    if (!configured()) return '아직 연결하지 않았어요';
    if (cfg.status === 'ok') {
      var when = cfg.lastSyncAt ? new Date(cfg.lastSyncAt) : null;
      var hh = when ? ('0' + when.getHours()).slice(-2) + ':' + ('0' + when.getMinutes()).slice(-2) : '';
      return '☁️ 동기화됨' + (hh ? ' · ' + hh : '');
    }
    if (cfg.status === 'error') return '연결을 확인해 주세요' + (cfg.lastError ? ' (' + cfg.lastError + ')' : '');
    return '연결됨 · 아직 올리지 않았어요';
  }
  function paintStatus() {
    var t = statusText();
    ['#syncSub', '#syncSub2'].forEach(function (sel) {
      var el = document.querySelector(sel);
      if (el) el.textContent = t;
    });
    var box = document.querySelector('#syncNowStat');
    if (box) box.innerHTML = '<b>' + t + '</b>' + (cfg.rev ? '\n마지막으로 받은 판: ' + cfg.rev : '');
  }

  /* 한 번 동기화: 받아서 합치고 → 올리기 (충돌하면 한 번 더) */
  function syncOnce(opts) {
    opts = opts || {};
    if (!configured()) return Promise.resolve({ ok: false, message: 'not-configured' });
    if (!haveCrypto()) return Promise.resolve({ ok: false, message: '이 브라우저에서는 동기화 암호화를 쓸 수 없어요.' });
    if (busy) return Promise.resolve({ ok: false, message: 'busy' });
    busy = true;

    function step(tries) {
      return pull().then(function (res) {
        if (!res || res.ok === false) throw new Error(res && res.message ? res.message : '서버가 응답하지 않습니다');
        var serverRev = Number(res.rev || 0);
        var remote = null;
        if (res.data) {
          return decrypt(String(res.data), cfg.key).then(function (txt) {
            try { remote = JSON.parse(txt); } catch (e) { remote = null; }
            return applyAndPush(serverRev, remote, tries);
          }, function () {
            throw new Error('공유 암호가 맞지 않습니다');
          });
        }
        return applyAndPush(serverRev, null, tries);
      });
    }
    function applyAndPush(serverRev, remote, tries) {
      var changed = false;
      if (remote) changed = merge(remote);
      if (changed) { S.save(); S.renderAll(); }
      return encrypt(JSON.stringify(snapshot()), cfg.key).then(function (data) {
        return push(serverRev, data).then(function (pr) {
          if (pr && pr.ok) {
            cfg.rev = Number(pr.rev || serverRev + 1);
            cfg.status = 'ok'; cfg.lastSyncAt = Date.now(); cfg.lastError = '';
            saveCfg(); paintStatus();
            if (window.P365Notify && window.P365Notify.setRev) window.P365Notify.setRev(cfg.rev);
            return { ok: true, rev: cfg.rev, changed: changed };
          }
          if (pr && pr.conflict && tries < 2) {
            /* 다른 기기가 먼저 올렸습니다 — 그 자료를 받아 합치고 다시 */
            if (pr.data) {
              return decrypt(String(pr.data), cfg.key).then(function (txt) {
                var rr = null;
                try { rr = JSON.parse(txt); } catch (e) { }
                if (rr && merge(rr)) { S.save(); S.renderAll(); }
                return applyAndPush(Number(pr.rev || 0), null, tries + 1);
              });
            }
            return applyAndPush(Number(pr.rev || 0), null, tries + 1);
          }
          throw new Error((pr && pr.message) || '올리지 못했습니다');
        });
      });
    }

    return step(0).then(function (r) {
      busy = false;
      return r;
    }, function (e) {
      busy = false;
      cfg.status = 'error'; cfg.lastError = String(e && e.message || e).slice(0, 60);
      saveCfg(); paintStatus();
      if (opts.loud) S.toast('동기화하지 못했어요: ' + cfg.lastError);
      return { ok: false, message: cfg.lastError };
    });
  }

  /* 받기만 하기 — 로그인하기 전에도 시트에 등록된 이름 명단을 받아 옵니다 */
  function pullNow() {
    if (!configured() || !haveCrypto()) return Promise.resolve({ ok: false, changed: false });
    if (busy) return Promise.resolve({ ok: false, busy: true });
    busy = true;
    return pull().then(function (res) {
      if (!res || res.ok === false) throw new Error(res && res.message ? res.message : '서버가 응답하지 않습니다');
      cfg.rev = Number(res.rev || 0);
      cfg.status = 'ok'; cfg.lastSyncAt = Date.now(); cfg.lastError = '';
      if (!res.data) { busy = false; saveCfg(); paintStatus(); return { ok: true, changed: false }; }
      return decrypt(String(res.data), cfg.key).then(function (txt) {
        var remote = null;
        try { remote = JSON.parse(txt); } catch (e) { remote = null; }
        var changed = remote ? merge(remote) : false;
        if (changed) { S.save(); S.renderAll(); }
        busy = false; saveCfg(); paintStatus();
        return { ok: true, changed: changed };
      }, function () {
        busy = false;
        throw new Error('공유 암호가 맞지 않습니다');
      });
    }, function (e) {
      busy = false;
      cfg.status = 'error'; cfg.lastError = String(e && e.message || e).slice(0, 60);
      saveCfg(); paintStatus();
      throw e;
    });
  }

  function soon(ms) {
    if (!configured()) return;
    clearTimeout(soonTimer);
    soonTimer = setTimeout(function () {
      if (!S.me()) return;
      syncOnce();
    }, typeof ms === 'number' ? ms : 2500);
  }

  function startPolling() {
    clearInterval(timer);
    if (!configured()) return;
    timer = setInterval(function () {
      if (document.hidden || !S.me() || busy) return;
      syncOnce();
    }, POLL_MS);
  }

  /* ── 설정 화면 ───────────────────────────────────────────────── */
  function openSettings() {
    if (!S.isAdmin()) { S.toast('관리자만 동기화를 설정할 수 있어요.'); return; }
    var html =
      '<p class="sIntro">가족의 기기와 <b>구글 시트 한 장</b>으로 이름·책자·읽음·나눔을 맞춥니다. ' +
      '올라가는 자료는 <b>공유 암호로 암호화</b>된 뒤 저장됩니다.<br>이미 연결되어 있어 <b>따로 넣을 것이 없습니다</b>.</p>' +
      '<div class="syncStat" id="syncNowStat"><b>' + statusText() + '</b>' + (cfg.rev ? '\n마지막으로 받은 판: ' + cfg.rev : '') + '</div>' +
      '<div class="fld"><label for="syUrl">동기화 주소 (…/exec)</label>' +
      '<input type="text" id="syUrl" inputmode="url" autocomplete="off" placeholder="https://script.google.com/macros/s/…/exec" value="' + esc(cfg.url || '') + '"></div>' +
      '<div class="fld"><label for="syKey">공유 암호</label>' +
      '<input type="password" id="syKey" autocomplete="off" placeholder="가족과 같은 암호" value="' + esc(cfg.key || '') + '">' +
      '<div class="hint">가족 기기 모두 같은 값이면 됩니다. 비워 두면 기본 연결로 채워집니다.</div></div>' +
      '<div class="sActions"><button class="btn ghost" type="button" id="syTest">연결 확인</button>' +
      '<button class="btn ghost" type="button" id="syFill">기본 연결 넣기</button>' +
      '<button class="btn primary" type="button" id="sySave">저장하고 동기화</button></div>' +
      '<div id="syMsg" class="hint"></div>' +
      (cfg.url ? '<div class="sActions" style="margin-top:10px"><button class="btn danger" type="button" id="syOff">이 기기에서 연결 해제</button></div>' : '') +
      '<hr style="border:0;border-top:1px solid #ece2d3;margin:16px 0 12px">' +
      '<p class="sIntro" style="margin-bottom:6px"><b>이미 연결되어 있습니다</b></p>' +
      '<p class="sIntro" style="font-size:10.8px">' +
      '‘3040챌린지 동기화’ 구글 시트에 연결되어 있어, 가족은 따로 넣을 것이 없습니다.<br>' +
      '연결이 안 되면 [기본 연결 넣기] → [연결 확인]을 눌러 주세요.<br>' +
      '시트를 새로 만들 때는 <b>prayer-365/apps-script/Code.gs</b>·<b>README.md</b>를 보세요.</p>';

    S.openSheet('동기화 (구글 시트)', html, function (body) {
      var msg = body.querySelector('#syMsg');
      body.querySelector('#syTest').addEventListener('click', function () {
        var url = String(body.querySelector('#syUrl').value || '').trim();
        var key = String(body.querySelector('#syKey').value || '');
        if (!okUrl(url)) { msg.textContent = '주소는 https://script.google.com/…/exec 형태여야 합니다.'; return; }
        msg.textContent = '확인 중…';
        var testUrl = url + (url.indexOf('?') >= 0 ? '&' : '?') + 'action=get&key=' + encodeURIComponent(key);
        fetchJson(testUrl, { method: 'GET', cache: 'no-store' }, 15000).then(function (r) {
          if (r && r.ok) msg.textContent = '연결됐습니다 ✓ (' + (r.rev ? '판 ' + r.rev : '아직 올린 자료 없음') + ')';
          else msg.textContent = '연결되지 않았습니다: ' + ((r && r.message) || '응답을 읽지 못했어요');
        }).catch(function () {
          msg.textContent = '연결되지 않았습니다. 웹 앱 배포(모든 사용자)와 주소를 확인해 주세요.';
        });
      });
      var fill = body.querySelector('#syFill');
      if (fill) fill.addEventListener('click', function () {
        body.querySelector('#syUrl').value = DEFAULT_SYNC_URL;
        body.querySelector('#syKey').value = DEFAULT_SYNC_KEY;
        msg.textContent = '기본 연결 값을 넣었어요. [연결 확인]을 눌러 보세요.';
      });
      body.querySelector('#sySave').addEventListener('click', function () {
        var url = String(body.querySelector('#syUrl').value || '').trim();
        var key = String(body.querySelector('#syKey').value || '');
        if (!okUrl(url)) { msg.textContent = '동기화 주소(…/exec)를 넣어 주세요.'; return; }
        if (key.length < 4) { msg.textContent = '공유 암호를 4자 이상으로 넣어 주세요.'; return; }
        cfg.url = url; cfg.key = key; cfg.off = false; cfg.status = ''; cfg.rev = cfg.rev || 0;
        saveCfg();
        msg.textContent = '동기화하는 중…';
        startPolling();
        syncOnce({ loud: true }).then(function (r) {
          paintStatus();
          msg.textContent = r.ok ? '동기화됐습니다 ✓' : ('하지 못했어요: ' + r.message);
          if (r.ok) { S.renderAll(); setTimeout(S.closeSheet, 900); }
        });
      });
      var off = body.querySelector('#syOff');
      if (off) off.addEventListener('click', function () {
        if (!confirm('이 기기에서만 동기화를 끊을까요?\n시트에 올라간 자료는 그대로 남습니다.')) return;
        cfg = { off: true }; keyCache = null; keyCacheFor = '';
        saveCfg(); paintStatus(); clearInterval(timer);
        S.closeSheet();
        S.toast('이 기기에서 동기화를 끊었어요.');
      });
    });
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* 앱이 뜨면 바로 한 번 맞추고, 20초마다 새 나눔을 확인합니다 */
  setTimeout(function () {
    paintStatus();
    if (configured() && S.me()) syncOnce();
    startPolling();
  }, 800);

  window.P365Sync = {
    soon: soon,
    pullNow: pullNow,
    defaultUrl: DEFAULT_SYNC_URL,
    syncNow: syncOnce,
    openSettings: openSettings,
    configured: configured,
    status: statusText,
    pollMs: POLL_MS,
    meta: function () { return { url: cfg.url || '', key: cfg.key || '', rev: Number(cfg.rev || 0), off: !!cfg.off }; }
  };
})();
