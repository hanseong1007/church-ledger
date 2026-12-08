/* ══════════════════════════════════════════════════════════════════════
   부부기도 365 — 구글 시트 암호화 동기화

   · 아이디(계정) · 책자 · 읽음 · 묵상 나눔 · 마지막 읽은 시각을 한 덩어리로
     AES-GCM 으로 암호화해 Apps Script(prayer-365/apps-script/Code.gs)에 올립니다.
   · 설정은 [책장 → ☁️ 동기화]에서 주소(…/exec)와 공유 암호를 넣으면 됩니다.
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
  var cfg = load();
  var busy = false, timer = null, soonTimer = null;

  function load() {
    try { return JSON.parse(localStorage.getItem(LSKEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function saveCfg() {
    try { localStorage.setItem(LSKEY, JSON.stringify(cfg)); } catch (e) { }
  }
  function configured() { return !!(cfg.url && cfg.key); }
  /* 운영은 https 만. 시험(이 컴퓨터)에서만 127.0.0.1 http 를 허용합니다. */
  function okUrl(u) {
    return /^https:\/\//i.test(u) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(u);
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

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
    return {
      v: 3,
      accounts: clone(st.accounts || []),
      books: books,
      reads: clone(st.reads || {}),
      comments: clone(st.comments || {}),
      cdel: clone(st.cdel || {}),
      lastReadAt: clone(st.lastReadAt || {}),
      currentBook: st.currentBook,
      syncedAt: Date.now()
    };
  }

  /* ── 받은 자료 합치기 ────────────────────────────────────────── */
  function merge(remote) {
    if (!remote || typeof remote !== 'object') return false;
    var st = S.state, changed = false;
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

    /* 읽음 표시 — 둘 중 하나라도 읽었으면 읽음 */
    Object.keys(remote.reads || {}).forEach(function (bid) {
      var lr = st.reads[bid] || {};
      var rr = remote.reads[bid] || {};
      Object.keys(rr).forEach(function (k) {
        if (rr[k] && !lr[k]) { lr[k] = rr[k]; changed = true; }
      });
      st.reads[bid] = lr;
    });

    /* 나눔 — id 로 합치고, 최근에 고친 쪽을 남깁니다 */
    Object.keys(remote.comments || {}).forEach(function (key) {
      var rl = Array.isArray(remote.comments[key]) ? remote.comments[key] : [];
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
        Object.keys(rrb).forEach(function (k) {
          if ((rrb[k] || 0) > (lrb[k] || 0)) { lrb[k] = rrb[k]; changed = true; }
        });
      });
    });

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
      '<p class="sIntro">남편·아내의 기기와 <b>구글 시트 한 장</b>으로 아이디·책자·읽음·나눔을 맞춥니다. ' +
      '올라가는 자료는 <b>공유 암호로 암호화</b>된 뒤 저장됩니다.</p>' +
      '<div class="syncStat" id="syncNowStat"><b>' + statusText() + '</b>' + (cfg.rev ? '\n마지막으로 받은 판: ' + cfg.rev : '') + '</div>' +
      '<div class="fld"><label for="syUrl">동기화 주소 (…/exec)</label>' +
      '<input type="text" id="syUrl" inputmode="url" autocomplete="off" placeholder="https://script.google.com/macros/s/…/exec" value="' + esc(cfg.url || '') + '"></div>' +
      '<div class="fld"><label for="syKey">공유 암호</label>' +
      '<input type="password" id="syKey" autocomplete="off" placeholder="Apps Script 의 prayer-key 와 같은 값" value="' + esc(cfg.key || '') + '">' +
      '<div class="hint">처음 연결할 때 정한 암호를 가족 기기에도 똑같이 넣으면 됩니다.</div></div>' +
      '<div class="sActions"><button class="btn ghost" type="button" id="syTest">연결 확인</button>' +
      '<button class="btn primary" type="button" id="sySave">저장하고 동기화</button></div>' +
      '<div id="syMsg" class="hint"></div>' +
      (cfg.url ? '<div class="sActions" style="margin-top:10px"><button class="btn danger" type="button" id="syOff">이 기기에서 연결 해제</button></div>' : '') +
      '<hr style="border:0;border-top:1px solid #ece2d3;margin:16px 0 12px">' +
      '<p class="sIntro" style="margin-bottom:6px"><b>구글 시트 준비 (한 번만)</b></p>' +
      '<p class="sIntro" style="font-size:10.8px">' +
      '1) 새 구글 스프레드시트 → 확장 프로그램 → Apps Script<br>' +
      '2) <b>prayer-365/apps-script/Code.gs</b> 내용을 붙여 넣고 저장<br>' +
      '3) 프로젝트 설정 → 스크립트 속성 <b>prayer-key</b> = 원하는 공유 암호<br>' +
      '4) 배포 → 새 배포 → 웹 앱 (실행: 나, 액세스: 모든 사용자)<br>' +
      '5) 나온 <b>…/exec</b> 주소를 위 칸에 넣고 [저장하고 동기화]</p>';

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
      body.querySelector('#sySave').addEventListener('click', function () {
        var url = String(body.querySelector('#syUrl').value || '').trim();
        var key = String(body.querySelector('#syKey').value || '');
        if (!okUrl(url)) { msg.textContent = '동기화 주소(…/exec)를 넣어 주세요.'; return; }
        if (key.length < 4) { msg.textContent = '공유 암호를 4자 이상으로 넣어 주세요.'; return; }
        cfg.url = url; cfg.key = key; cfg.status = ''; cfg.rev = cfg.rev || 0;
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
        cfg = { }; keyCache = null; keyCacheFor = '';
        localStorage.removeItem(LSKEY);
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
    syncNow: syncOnce,
    openSettings: openSettings,
    configured: configured,
    status: statusText,
    pollMs: POLL_MS
  };
})();
