/* ══════════════════════════════════════════════════════════════════════
   덕신교회 헌금 바코드 — 모든 기기 암호화 동기화 (구글 시트)

   · 교인 명단 · 헌금 항목 · 스캔 집계 · 인쇄 대기함 · 내 서식 · 디모데 열 프리셋
     을 한 덩어리로 AES-GCM(PBKDF2) 암호화해 구글 시트에 올립니다.
   · 시트에는 `enc1:` 로 시작하는 암호문만 남습니다. 시트를 열어도 내용은 안 보입니다.
   · 폰에서 스캔·집계 → 교회 PC에서 내려받아 라벨 인쇄·디모데 엑셀.
   · 기기끼리 자료가 사라지지 않도록 기본은 '합치기(병합)'이고,
     원할 때만 '이 기기 것으로 덮어쓰기'를 고를 수 있습니다.
   ══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const BA = window.BarcodeApp;
  if (!BA) { console.warn('BarcodeApp 없음 — sync.js 를 건너뜁니다'); return; }

  const $ = s => document.querySelector(s);
  const LS = 'barcode.sync.v1';
  const POLL_MS = 60000;
  const SALT = 'deoksin-barcode-sync-v1';

  /* 이미 배포해 둔 동기화 웹앱 주소가 있으면 여기에 둡니다(없으면 앱에서 입력). */
  const DEFAULT_SYNC_URL = 'https://script.google.com/macros/s/AKfycby2ipS2-Q29SGVkNjsXUiZ0vF6jy4n8meV5m7xVdpURdz4tTVEhOTI0vMBt216nWpzcSw/exec';
  /* 덕신교회 헌금 바코드 전용 시트의 동기화 암호 — 폰·PC가 처음부터 같은 자료를 쓰도록 내장.
     시트에는 이 암호로 잠근 암호문(enc1:…)만 남습니다. 바꿀 때는 ⚙️ 설정에서. */
  const DEFAULT_SYNC_KEY = 'deoksin2026';

  let cfg = load();
  let busy = false, timer = null, keyCache = null, keyCacheFor = '';
  let status = 'idle';   // idle | connecting | syncing | ok | err | offline

  function load() {
    let o = {};
    try { o = JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch (e) { o = {}; }
    /* 이번 판부터 자동 동기화를 한 번은 켜 둔다 — 예전에 설정 창을 저장하며 꺼졌던 기기도 바로 연결되게 */
    const autoV2 = o.autoV2 === true;
    const cfg = {
      url: o.url || DEFAULT_SYNC_URL || '',
      key: o.key || DEFAULT_SYNC_KEY || '',
      auto: autoV2 ? (o.auto !== false) : true,
      autoV2: true,
      rev: Number(o.rev || 0),
      lastAt: Number(o.lastAt || 0),
      pushedAt: Number(o.pushedAt || 0),
      modeUp: o.modeUp === 'overwrite' ? 'overwrite' : 'merge',
      modeDown: o.modeDown === 'overwrite' ? 'overwrite' : 'merge',
      off: !!o.off
    };
    try { localStorage.setItem(LS, JSON.stringify(cfg)); } catch (e) { }
    return cfg;
  }
  function saveCfg() {
    try { localStorage.setItem(LS, JSON.stringify(cfg)); } catch (e) { }
  }
  function configured() { return !!(cfg.url && cfg.key); }
  function okUrl(u) {
    return /^https:\/\//i.test(u) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(u);
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  /* ─────────── 암호화 (AES-GCM · PBKDF2) ─────────── */
  function b64(buf) {
    const bytes = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  }
  function unb64(str) {
    const s = atob(str), out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  const utf8 = s => new TextEncoder().encode(String(s));
  function haveCrypto() { return !!(window.crypto && window.crypto.subtle); }

  function deriveKey(pass) {
    if (keyCache && keyCacheFor === pass) return Promise.resolve(keyCache);
    return window.crypto.subtle.importKey('raw', utf8(pass), 'PBKDF2', false, ['deriveKey'])
      .then(k => window.crypto.subtle.deriveKey(
        { name: 'PBKDF2', salt: utf8(SALT), iterations: 150000, hash: 'SHA-256' },
        k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']))
      .then(key => { keyCache = key; keyCacheFor = pass; return key; });
  }

  function encrypt(text, pass) {
    return deriveKey(pass).then(key => {
      const iv = new Uint8Array(12);
      window.crypto.getRandomValues(iv);
      return window.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, utf8(text))
        .then(ct => {
          const out = new Uint8Array(iv.length + ct.byteLength);
          out.set(iv, 0); out.set(new Uint8Array(ct), iv.length);
          return 'enc1:' + b64(out.buffer);
        });
    });
  }

  function decrypt(text, pass) {
    const raw = String(text || '');
    if (raw.indexOf('enc1:') !== 0) throw new Error('암호문 형식이 아닙니다');
    return deriveKey(pass).then(key => {
      const all = unb64(raw.slice(5));
      const iv = all.slice(0, 12), ct = all.slice(12);
      return window.crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct)
        .then(buf => new TextDecoder().decode(buf));
    });
  }

  /* ─────────── 올릴 자료 ─────────── */
  function snapshot() {
    const s = BA.state;
    return {
      v: 1,
      app: 'deoksin-barcode',
      church: s.church || '',
      members: clone(s.members || []),
      items: clone(s.items || []),
      entries: clone(s.entries || []),
      printFormats: clone(s.printFormats || []),
      printQueue: clone(s.printQueue || []),
      trash: clone(s.trash || {}),
      access: clone(s.access || {}),
      doc: clone((s.settings && s.settings.doc) || {}),
      savedAt: s.savedAt || 0,
      at: Date.now()
    };
  }

  /* ─────────── 받은 자료 합치기 ─────────── */
  function tr(remote, key, id) {
    const t = (remote.trash && remote.trash[key]) || {};
    return Number(t[String(id)] || 0);
  }

  function mergeState(local, remote) {
    if (!remote || typeof remote !== 'object') return { state: local, changed: false };
    const out = clone(local);
    let changed = false;
    out.trash = out.trash || {};
    ['member', 'item', 'entry', 'format', 'queue'].forEach(k => {
      out.trash[k] = out.trash[k] || {};
      const r = (remote.trash && remote.trash[k]) || {};
      Object.keys(r).forEach(id => {
        if (Number(r[id] || 0) > Number(out.trash[k][id] || 0)) { out.trash[k][id] = Number(r[id]); changed = true; }
      });
    });

    /* 교인 — 번호가 같으면 최근에 고친 쪽 */
    const byNo = {};
    out.members.forEach(m => { byNo[m.no] = m; });
    (remote.members || []).forEach(r => {
      if (!r || !r.name || !r.no) return;
      const dead = Number(out.trash.member[r.no] || 0);
      const ru = Number(r.upd || 0);
      if (dead && dead > ru) return;
      const l = byNo[r.no];
      if (!l) { out.members.push(clone(r)); byNo[r.no] = r; changed = true; return; }
      const lu = Number(l.upd || 0);
      if (ru > lu) {
        const no = l.no;
        Object.assign(l, r); l.no = no; changed = true;
      } else if (ru === lu) {
        ['gender', 'position', 'group', 'phone', 'note', 'partner', 'birth'].forEach(k => {
          if (!l[k] && r[k]) { l[k] = r[k]; changed = true; }
        });
      }
    });
    const beforeM = out.members.length;
    out.members = out.members.filter(m => !(Number(out.trash.member[m.no] || 0) > Number(m.upd || 0)));
    if (out.members.length !== beforeM) changed = true;
    out.members.sort((a, b) => String(a.no).localeCompare(String(b.no)));

    /* 헌금 항목 — 코드가 같으면 최근 쪽 */
    const byCode = {};
    out.items.forEach(i => { byCode[i.code] = i; });
    const localHasDimode = out.items.some(i => /^\d{6}$/.test(String(i.code)));
    const OLD_CODES = ['01', '02', '03', '04', '05', '06'];
    (remote.items || []).forEach(r => {
      if (!r || !r.name || !r.code) return;
      /* 예전 2자리 기본 항목(01~06)은 디모데 22개로 바뀐 뒤 되살리지 않는다 */
      if (localHasDimode && OLD_CODES.indexOf(String(r.code)) >= 0 && !byCode[r.code]) {
        const dead = Math.max(Number(out.trash.item[r.code] || 0), Number(r.upd || 0) + 1);
        if (dead !== Number(out.trash.item[r.code] || 0)) { out.trash.item[r.code] = dead; changed = true; }
        return;
      }
      const dead = Number(out.trash.item[r.code] || 0);
      const ru = Number(r.upd || 0);
      if (dead && dead > ru) return;
      const l = byCode[r.code];
      if (!l) { out.items.push(clone(r)); byCode[r.code] = r; changed = true; return; }
      if (ru > Number(l.upd || 0)) { const c = l.code; Object.assign(l, r); l.code = c; changed = true; }
    });
    out.items = out.items.filter(i => !(Number(out.trash.item[i.code] || 0) > Number(i.upd || 0)));
    /* 디모데 항목 순서(ord) — 다른 기기에서 바꾼 순서도 함께 맞춘다 */
    {
      const beforeOrder = out.items.map(i => i.code).join(',');
      out.items.forEach((it, idx) => { if (it.ord == null || isNaN(Number(it.ord))) it.ord = idx; });
      out.items.sort((a, b) => (Number(a.ord) - Number(b.ord)) || String(a.code).localeCompare(String(b.code)));
      if (out.items.map(i => i.code).join(',') !== beforeOrder) changed = true;
    }

    /* 집계 — id 로 합치고 최근 기록을 남긴다 */
    const byId = {};
    out.entries.forEach(e => { byId[e.id] = e; });
    (remote.entries || []).forEach(r => {
      if (!r || !r.id) return;
      const dead = Number(out.trash.entry[r.id] || 0);
      const rt = Number(r.upd || r.ts || 0);
      if (dead && dead > rt) return;
      const l = byId[r.id];
      if (!l) { out.entries.push(clone(r)); byId[r.id] = r; changed = true; return; }
      if (rt > Number(l.upd || l.ts || 0)) { Object.assign(l, r); changed = true; }
    });
    const beforeE = out.entries.length;
    out.entries = out.entries.filter(e => !(Number(out.trash.entry[e.id] || 0) > Number(e.upd || e.ts || 0)));
    if (out.entries.length !== beforeE) changed = true;

    /* 내 서식 */
    const byF = {};
    (out.printFormats || []).forEach(f => { byF[f.id] = f; });
    (remote.printFormats || []).forEach(r => {
      if (!r || !r.name || !r.id) return;
      if (Number(out.trash.format[r.id] || 0) > Number(r.at || 0)) return;
      const l = byF[r.id];
      if (!l) { out.printFormats = out.printFormats || []; out.printFormats.push(clone(r)); changed = true; return; }
      if (Number(r.at || 0) > Number(l.at || 0)) { Object.assign(l, r); changed = true; }
    });
    if (Array.isArray(out.printFormats)) {
      const b = out.printFormats.length;
      out.printFormats = out.printFormats.filter(f => !(Number(out.trash.format[f.id] || 0) > Number(f.at || 0)));
      if (out.printFormats.length !== b) changed = true;
    }

    /* 인쇄 대기함 */
    const byQ = {};
    (out.printQueue || []).forEach(q => { byQ[q.id] = q; });
    (remote.printQueue || []).forEach(r => {
      if (!r || !r.id || !r.kind) return;
      if (Number(out.trash.queue[r.id] || 0) > Number(r.at || 0)) return;
      const l = byQ[r.id];
      if (!l) { out.printQueue = out.printQueue || []; out.printQueue.push(clone(r)); changed = true; return; }
      if (Number(r.printedAt || 0) > Number(l.printedAt || 0)) { l.printedAt = r.printedAt; changed = true; }
    });
    if (Array.isArray(out.printQueue)) {
      const b = out.printQueue.length;
      out.printQueue = out.printQueue.filter(q => !(Number(out.trash.queue[q.id] || 0) > Number(q.at || 0)));
      if (out.printQueue.length !== b) changed = true;
    }

    /* 교회 이름 */
    if (!out.church && remote.church) { out.church = remote.church; changed = true; }

    /* 입장 명단·관리자 설정 — 더 최근에 고친 쪽을 그대로 쓴다(지운 이름이 되살아나지 않게) */
    if (remote.access && typeof remote.access === 'object') {
      const ra = remote.access, la = out.access || {};
      const ru = Number(ra.upd || 0), lu = Number(la.upd || 0);
      const rNames = Array.isArray(ra.names) ? ra.names.filter(Boolean) : null;
      if (rNames && (ru > lu || !Array.isArray(la.names) || !la.names.length)) {
        out.access = {
          on: ra.on === false ? false : true,
          names: rNames.slice(),
          admin: String(ra.admin || la.admin || '박한성'),
          pin: String(ra.pin || ''),
          upd: ru
        };
        changed = true;
      }
    }

    /* 수입내역서 서식 이름·결재란 — 더 최근에 정한 쪽은 따로 저장하지 않으므로 비어 있으면 채움 */
    if (remote.doc && out.settings && out.settings.doc) {
      const d = out.settings.doc;
      if (!d.title && remote.doc.title) { d.title = remote.doc.title; changed = true; }
      if ((!Array.isArray(d.sign) || !d.sign.filter(Boolean).length) && Array.isArray(remote.doc.sign)) { d.sign = remote.doc.sign.slice(); changed = true; }
    }

    return { state: out, changed };
  }

  /* ─────────── 서버와 주고받기 ─────────── */
  function fetchJson(url, body, ms) {
    const ctrl = ('AbortController' in window) ? new AbortController() : null;
    const t = setTimeout(() => { if (ctrl) ctrl.abort(); }, ms || 25000);
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      redirect: 'follow',
      signal: ctrl ? ctrl.signal : undefined
    }).then(r => r.text()).then(txt => {
      clearTimeout(t);
      try { return JSON.parse(txt); }
      catch (e) { throw new Error('동기화 서버 응답을 읽지 못했습니다'); }
    }).catch(e => { clearTimeout(t); throw e; });
  }

  function getRemote() {
    return fetchJson(cfg.url, { action: 'get', key: cfg.key }).then(res => {
      if (!res || !res.ok) throw new Error((res && res.message) || '동기화 서버 오류');
      cfg.rev = Number(res.rev || 0);
      saveCfg();
      return res;
    });
  }

  function pushRemote(force) {
    const payload = snapshot();
    return encrypt(JSON.stringify(payload), cfg.key).then(data => {
      const body = { action: 'push', key: cfg.key, data, rev: Number(cfg.rev || 0) };
      if (force) body.force = true;
      return fetchJson(cfg.url, body);
    });
  }

  /* ─────────── 상태 표시 ─────────── */
  function timeText(ts) {
    if (!ts) return '—';
    const d = new Date(ts), n = new Date();
    const hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    return (d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate())
      ? hm : (d.getMonth() + 1) + '/' + d.getDate() + ' ' + hm;
  }

  function setStatus(kind, text) {
    status = kind;
    const pill = $('#syncPill');
    if (pill) {
      pill.className = 'pill' + (kind === 'ok' ? ' live' : (kind === 'err' || kind === 'offline') ? ' err' : '');
      pill.textContent = text || (kind === 'ok' ? '연결됨' : kind === 'err' ? '오류' : kind === 'syncing' ? '동기화 중' : '연결 안 됨');
    }
    const chip = $('#syncChipText');
    if (chip) {
      chip.textContent = !configured() ? '동기화'
        : kind === 'syncing' ? '동기화 중'
          : kind === 'err' ? '오류'
            : cfg.lastAt ? timeText(cfg.lastAt) : '연결됨';
    }
    const chipBtn = $('#btnSyncChip');
    if (chipBtn) chipBtn.classList.toggle('live', kind === 'ok');
  }

  function render() {
    const pill = $('#syncPill');
    if (!pill) return;
    const auto = $('#chkAutoSync');
    if (auto) auto.checked = !!cfg.auto;
    if (!configured()) {
      pill.className = 'pill';
      pill.textContent = '연결 안 됨';
      const meta = $('#syncMeta');
      if (meta) meta.innerHTML = '아직 동기화 서버를 연결하지 않았습니다. <b>⚙️ 설정</b>에서 웹앱 주소와 동기화 암호를 넣거나, 안내대로 한 번만 준비하면 폰과 PC가 같은 자료를 씁니다.';
      setStatus('idle');
      return;
    }
    setStatus(status === 'idle' ? 'ok' : status);
    const meta = $('#syncMeta');
    if (meta) {
      const q = (BA.state.printQueue || []).length;
      meta.innerHTML = `마지막 동기화 <b>${timeText(cfg.lastAt)}</b> · 집계 ${BA.state.entries.length}건 · 인쇄 대기함 ${q}개 · ${cfg.auto ? '자동 동기화 켜짐(60초)' : '자동 동기화 꺼짐'}`;
    }
  }

  /* ─────────── 올리기 · 내려받기 ─────────── */
  function toast(msg, kind) { BA.toast(msg, kind); }

  function applyRemote(res, mode, quiet) {
    if (!res || !res.data) { if (!quiet) toast('시트에 올린 자료가 없습니다', 'err'); return Promise.resolve(false); }
    return decrypt(res.data, cfg.key).then(txt => {
      const remote = JSON.parse(txt);
      const local = BA.state;
      if (mode === 'overwrite') {
        const st = clone(remote);
        delete st.at; delete st.v; delete st.app;
        BA.replaceState(st);
        cfg.lastAt = Number(res.updatedAt || Date.now());
        saveCfg(); render();
        if (!quiet) toast('시트 자료로 덮어썼습니다', 'ok');
        return true;
      }
      const r = mergeState(local, remote);
      if (r.changed) BA.replaceState(r.state);
      cfg.lastAt = Number(res.updatedAt || Date.now());
      saveCfg(); render();
      if (!quiet) toast(r.changed ? '시트 자료를 합쳤습니다' : '이미 같은 자료입니다', r.changed ? 'ok' : undefined);
      return r.changed;
    }).catch(e => {
      if (!quiet) toast('자료를 풀지 못했습니다 — 동기화 암호가 같은지 확인해 주세요', 'err');
      setStatus('err', '암호 확인');
      throw e;
    });
  }

  function ensureSetup() {
    if (configured()) return true;
    openSetup();
    return false;
  }

  function push(mode, quiet) {
    if (!ensureSetup()) return Promise.resolve();
    if (!haveCrypto()) { if (!quiet) toast('이 브라우저는 암호화를 지원하지 않습니다(https에서 열어 주세요)', 'err'); return Promise.resolve(); }
    if (busy) { if (!quiet) toast('이미 동기화 중입니다', 'err'); return Promise.resolve(); }
    busy = true; setStatus('syncing');
    const force = mode === 'overwrite';
    return pushRemote(force).then(res => {
      if (res && res.ok) {
        cfg.rev = Number(res.rev || cfg.rev + 1);
        cfg.lastAt = Date.now();
        cfg.pushedAt = BA.state.savedAt || Date.now();
        saveCfg(); setStatus('ok'); render();
        if (!quiet) toast('☁️ 올렸습니다 · ' + (BA.state.entries.length + '건'), 'ok');
        return;
      }
      if (res && res.conflict && res.data) {
        /* 다른 기기가 먼저 올림 → 받아서 합친 뒤 다시 올린다 */
        return decrypt(res.data, cfg.key).then(txt => {
          const remote = JSON.parse(txt);
          const r = mergeState(BA.state, remote);
          if (r.changed) BA.replaceState(r.state);
          cfg.rev = Number(res.rev || 0);
          saveCfg();
          busy = false;
          return push('merge', quiet);
        });
      }
      throw new Error((res && res.message) || '올리지 못했습니다');
    }).catch(e => {
      setStatus('err', '오류');
      if (!quiet) toast('동기화하지 못했습니다: ' + (e.message || e), 'err');
    }).then(() => { busy = false; setStatus(status === 'err' ? 'err' : 'ok'); render(); });
  }

  function pull(mode) {
    if (!ensureSetup()) return Promise.resolve();
    if (!haveCrypto()) { toast('이 브라우저는 암호화를 지원하지 않습니다(https에서 열어 주세요)', 'err'); return Promise.resolve(); }
    if (busy) { toast('이미 동기화 중입니다', 'err'); return Promise.resolve(); }
    busy = true; setStatus('syncing');
    return getRemote().then(res => applyRemote(res, mode)).catch(e => {
      setStatus('offline', '연결 실패');
      toast('내려받지 못했습니다: ' + (e.message || e), 'err');
    }).then(() => { busy = false; render(); });
  }

  /* ─────────── 자동 동기화 ─────────── */
  function dirty() { return (BA.state.savedAt || 0) > (cfg.pushedAt || 0); }

  function autoTick() {
    if (!configured() || !cfg.auto || busy) return;
    if (!haveCrypto()) return;
    busy = true; setStatus('syncing');
    let hadErr = false;
    /* getRemote 가 cfg.rev 를 새로 써 버리므로, 받기 전 값을 따로 기억해 둔다 */
    const revBefore = Number(cfg.rev || -1);
    getRemote().then(res => {
      if (res && res.data && (Number(res.rev || 0) !== revBefore || !cfg.lastAt)) {
        return applyRemote(res, cfg.modeDown || 'merge', true).then(() => true);
      }
      return false;
    }).catch(() => { hadErr = true; }).then(() => {
      busy = false;
      if (!dirty()) { if (!hadErr) setStatus('ok'); else setStatus('offline', '연결 실패'); render(); return; }
      push('merge', true).then(() => render());
    });
  }

  function startTimer() {
    stopTimer();
    if (!cfg.auto || !configured()) return;
    timer = setInterval(autoTick, POLL_MS);
  }
  function stopTimer() { if (timer) { clearInterval(timer); timer = null; } }

  /* ─────────── 한 번에 맞추기 (내려받아 합치고, 다르면 올리기) ─────────── */
  function syncNow(opts) {
    const quiet = !!(opts && opts.quiet);
    if (!configured()) { openSetup(); return Promise.resolve({ ok: false, needSetup: true }); }
    if (!haveCrypto()) {
      if (!quiet) toast('이 브라우저는 암호화를 지원하지 않습니다(https에서 열어 주세요)', 'err');
      return Promise.resolve({ ok: false, msg: 'https 에서 열어 주세요' });
    }
    if (busy) return Promise.resolve({ ok: false, msg: '이미 동기화 중입니다' });
    busy = true; setStatus('syncing');
    const done = (r) => {
      busy = false;
      setStatus(r && r.ok ? 'ok' : 'err', r && r.ok ? undefined : '오류');
      render();
      if (!quiet) {
        if (r && r.ok) toast('☁️ 동기화했습니다 · 집계 ' + (BA.state.entries || []).length + '건', 'ok');
        else toast('동기화하지 못했습니다' + (r && r.msg ? ': ' + r.msg : ''), 'err');
      }
      return r;
    };
    return getRemote().then(res => {
      return applyRemote(res, 'merge', true).then(() => {
        const needPush = dirty() || !res.data;
        if (!needPush) return { ok: true, entries: (BA.state.entries || []).length };
        return pushRemote(false).then(r2 => {
          if (r2 && r2.ok) {
            cfg.rev = Number(r2.rev || cfg.rev + 1);
            cfg.lastAt = Date.now(); cfg.pushedAt = BA.state.savedAt || Date.now(); saveCfg();
            return { ok: true, entries: (BA.state.entries || []).length };
          }
          if (r2 && r2.conflict && r2.data) {
            /* 다른 기기가 먼저 올림 — 그 자료를 합친 뒤 한 번만 더 */
            return decrypt(r2.data, cfg.key).then(txt => {
              const remote2 = JSON.parse(txt);
              const m = mergeState(BA.state, remote2);
              if (m.changed) BA.replaceState(m.state);
              cfg.rev = Number(r2.rev || 0); saveCfg();
              return pushRemote(false).then(r3 => {
                if (r3 && r3.ok) {
                  cfg.rev = Number(r3.rev || cfg.rev + 1);
                  cfg.lastAt = Date.now(); cfg.pushedAt = BA.state.savedAt || Date.now(); saveCfg();
                  return { ok: true, entries: (BA.state.entries || []).length };
                }
                return { ok: false, msg: (r3 && r3.message) || '다른 기기와 겹칩니다' };
              });
            });
          }
          return { ok: false, msg: (r2 && r2.message) || '올리지 못했습니다' };
        });
      });
    }).catch(e => ({ ok: false, msg: (e && e.message) || String(e) })).then(done);
  }

  /* ─────────── 시트에 올라온 최신 입장 명단만 슬쩍 보기 (상태는 건드리지 않음) ─────────── */
  function peekAccess() {
    if (!configured() || !haveCrypto()) return Promise.resolve(null);
    return fetchJson(cfg.url, { action: 'get', key: cfg.key }).then(res => {
      if (!res || !res.ok || !res.data) return null;
      return decrypt(res.data, cfg.key).then(txt => {
        const remote = JSON.parse(txt);
        return (remote && remote.access && Array.isArray(remote.access.names)) ? remote.access : null;
      });
    }).catch(() => null);
  }

  /* ─────────── Apps Script 코드 ─────────── */
  function codeText() {
    const el = document.getElementById('appsScriptSource');
    const t = el ? el.textContent : '';
    return (t || '').trim();
  }

  function openCode() {
    const code = codeText();
    if (!code) { toast('Apps Script 코드를 불러오지 못했습니다', 'err'); return; }
    BA.openModal({
      title: 'Apps Script 코드 (Code.gs)',
      body: `<p class="hintLine">구글 시트 → 확장 프로그램 → <b>Apps Script</b> 를 열고, 기본 코드를 모두 지운 뒤 아래 코드를 붙여 넣고 저장하세요.</p>
        <textarea id="gsCode" class="codeBox" readonly>${BA.esc(code)}</textarea>`,
      actions: [
        { label: '닫기', cls: 'ghost' },
        {
          label: '전체 복사', cls: 'primary', onClick: () => {
            const ta = $('#gsCode');
            if (!ta) return;
            const done = () => toast('코드를 복사했습니다', 'ok');
            ta.focus(); ta.select(); ta.setSelectionRange(0, ta.value.length);
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(ta.value).then(done).catch(() => { try { document.execCommand('copy'); done(); } catch (e) { toast('직접 선택해 복사해 주세요', 'err'); } });
            } else {
              try { document.execCommand('copy'); done(); } catch (e) { toast('직접 선택해 복사해 주세요', 'err'); }
            }
          }
        }
      ]
    });
  }

  function openSetup() {
    const steps = `
      <ul>
        <li><b>1.</b> 구글 드라이브에서 새 스프레드시트를 만들고 이름을 <b>덕신교회 헌금 바코드 동기화</b>로 정합니다.</li>
        <li><b>2.</b> 그 시트에서 <b>확장 프로그램 → Apps Script</b>를 열고 <b>Code.gs 전문</b>을 붙여 넣고 저장합니다.</li>
        <li><b>3.</b> 코드의 <b>KEY_TO_SET</b> 에 원하는 동기화 암호를 적고 저장한 뒤, 함수 목록에서 <b>setup</b> 을 한 번 실행하고 권한을 승인합니다.</li>
        <li><b>4.</b> <b>배포 → 새 배포 → 웹 앱</b>, 실행은 <b>나</b>, 액세스는 <b>모든 사용자</b>로 배포하고 나온 <b>/exec 주소</b>를 복사합니다.</li>
        <li><b>5.</b> 아래에 주소와 같은 <b>동기화 암호</b>를 넣고 저장합니다. (폰·PC에 같은 암호)</li>
      </ul>`;
    BA.openModal({
      title: '☁️ 동기화 설정',
      body: `
        ${configured() ? '<div class="mSum">✅ 이 기기는 <b>이미 연결</b>되어 있습니다. 그대로 쓰시면 되고, 아래는 암호를 바꿀 때만 고칩니다.</div>' : '<div class="mSum">아래 주소와 암호를 넣으면 폰·PC가 같은 자료를 씁니다.</div>'}
        <label class="field block"><span>웹앱 주소 (/exec)</span>
          <input id="syncUrl" type="url" inputmode="url" placeholder="https://script.google.com/macros/s/…/exec" value="${BA.esc(cfg.url)}"></label>
        <label class="field block"><span>동기화 암호</span>
          <input id="syncKey" type="text" autocomplete="off" placeholder="폰과 PC에 똑같이 넣을 암호" value="${BA.esc(cfg.key)}"></label>
        <label class="switchLine" style="margin-top:10px"><input type="checkbox" id="syncAuto" ${cfg.auto ? 'checked' : ''}><span>자동 동기화 (앱을 열 때·60초마다)</span></label>
        <div class="grid2">
          <label class="field"><span>올릴 때</span>
            <select id="syncModeUp">
              <option value="merge"${cfg.modeUp === 'merge' ? ' selected' : ''}>합치기 (권장)</option>
              <option value="overwrite"${cfg.modeUp === 'overwrite' ? ' selected' : ''}>이 기기 것으로 덮어쓰기</option>
            </select></label>
          <label class="field"><span>내려받을 때</span>
            <select id="syncModeDown">
              <option value="merge"${cfg.modeDown === 'merge' ? ' selected' : ''}>합치기 (권장)</option>
              <option value="overwrite"${cfg.modeDown === 'overwrite' ? ' selected' : ''}>시트 것으로 덮어쓰기</option>
            </select></label>
        </div>
        <div class="mSum" style="margin-top:10px">자료는 <b>AES-GCM</b>으로 암호화되어 시트에는 <b>enc1:…</b> 암호문만 남습니다. 암호를 잊으면 풀 수 없으니 꼭 기억해 두세요.</div>
        <button class="btn small ghost" id="btnShowCode" type="button" style="margin-top:10px">📄 Code.gs 전문 보기·복사</button>
        <div class="hintLine" style="margin-top:10px">${steps}</div>`,
      actions: [
        { label: '닫기', cls: 'ghost' },
        { label: '연결 시험', cls: '', onClick: () => testConnection() },
        { label: '저장', cls: 'primary', onClick: () => saveSetup() }
      ],
      onOpen: () => {
        const b = $('#btnShowCode');
        if (b) b.addEventListener('click', openCode);
      }
    });
  }

  function testConnection() {
    const url = ($('#syncUrl') || {}).value;
    const key = ($('#syncKey') || {}).value;
    if (!url || !key) { toast('주소와 암호를 모두 넣어 주세요', 'err'); return; }
    if (!okUrl(url.trim())) { toast('/exec 로 끝나는 https 주소를 넣어 주세요', 'err'); return; }
    toast('연결을 확인하는 중…');
    fetchJson(url.trim(), { action: 'get', key: key.trim() }).then(res => {
      if (!res || !res.ok) throw new Error((res && res.message) || '서버 응답 오류');
      toast(res.data ? '연결됨 · 시트에 자료가 있습니다 (판 ' + (res.rev || 0) + ')' : '연결됨 · 시트가 비어 있습니다', 'ok');
    }).catch(e => {
      toast('연결하지 못했습니다: ' + (e.message || e), 'err');
    });
  }

  function saveSetup() {
    const url = ($('#syncUrl') || {}).value.trim();
    const key = ($('#syncKey') || {}).value.trim();
    if (!url || !key) { toast('주소와 암호를 모두 넣어 주세요', 'err'); return; }
    if (!okUrl(url)) { toast('/exec 로 끝나는 https 주소를 넣어 주세요', 'err'); return; }
    cfg.url = url; cfg.key = key;
    cfg.auto = !!($('#syncAuto') || {}).checked;
    const up = $('#syncModeUp'), dn = $('#syncModeDown');
    cfg.modeUp = up && up.value === 'overwrite' ? 'overwrite' : 'merge';
    cfg.modeDown = dn && dn.value === 'overwrite' ? 'overwrite' : 'merge';
    keyCache = null; keyCacheFor = '';
    saveCfg(); startTimer(); render(); BA.closeModal();
    toast('동기화 설정을 저장했습니다', 'ok');
  }

  /* ─────────── 이벤트 ─────────── */
  function bind() {
    const up = $('#btnSyncUp'), down = $('#btnSyncDown'), setup = $('#btnSyncSetup'), auto = $('#chkAutoSync');
    if (up) up.addEventListener('click', () => push(cfg.modeUp || 'merge'));
    if (down) down.addEventListener('click', () => pull(cfg.modeDown || 'merge'));
    const now = $('#btnSyncNow');
    if (now) now.addEventListener('click', () => syncNow());
    if (setup) setup.addEventListener('click', openSetup);
    if (auto) auto.addEventListener('change', () => {
      cfg.auto = !!auto.checked;
      saveCfg(); startTimer(); render();
      toast(cfg.auto ? '자동 동기화를 켰습니다' : '자동 동기화를 껐습니다', 'ok');
      if (cfg.auto && configured()) autoTick();
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && cfg.auto && configured()) autoTick();
    });
    window.addEventListener('online', () => { if (cfg.auto && configured()) autoTick(); });
  }

  function init() {
    bind();
    render();
    startTimer();
    if (cfg.auto && configured()) setTimeout(autoTick, 1200);
  }

  /* 다른 모듈이 저장할 때 호출 */
  function onLocalSave() {
    if (cfg.auto && configured() && !busy) {
      /* 몰아서 한 번만 — 2초 뒤 */
      clearTimeout(onLocalSave._t);
      onLocalSave._t = setTimeout(() => { if (dirty()) autoTick(); }, 2500);
    }
  }

  window.BarcodeSync = {
    init, render, openSetup, openCode, push, pull, autoTick, syncNow, peekAccess,
    encrypt, decrypt, mergeState, snapshot,
    get cfg() { return cfg; },
    onLocalSave
  };
})();
