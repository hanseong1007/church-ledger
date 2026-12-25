/* ══════════════════════════════════════════════════════════════
   🎵 찬양콘티 — core.js
   상태 모델 · 기기 저장(localStorage + 악보 이미지 저장소) · 모달/토스트 · 플랫폼(APK 브리지/브라우저)
   ══════════════════════════════════════════════════════════════ */
window.PC = window.PC || {};
(function () {
  'use strict';
  const PC = window.PC;

  PC.VERSION = '2.0.3';
  PC.STATE_KEY = 'praise_conti_state_v1';
  PC.SYNC_KEY = 'praise_conti_sync_v1';
  PC.SESSION_KEY = 'praise_conti_session_v1';       /* v2.0.0: 이 기기에 로그인한 계정(기기별) */
  PC.LAST_ROUTE_KEY = 'pc_last_route';               /* v2.0.0: 마지막 화면 — 앱이 다시 열려도 그 화면으로 복귀 */
  PC.TEAM_SYNC_KEY = 'praise_conti_team_sync_v1';     /* v2.0.0: 팀 동기화 상태 */
  PC.PENDING_KEY = 'pc_pending_id';                   /* v2.0.0: 승인 대기 중인 가입 신청 id */

  /* ── 작은 도구 ── */
  const u = PC.util = {
    uid(p) { return (p || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); },
    now() { return Date.now(); },
    clone(o) { return JSON.parse(JSON.stringify(o)); },
    clamp(v, a, b) { return v < a ? a : v > b ? b : v; },
    pad2(n) { return (n < 10 ? '0' : '') + n; },
    esc(s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },
    att(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); },
    todayISO(d) { d = d || new Date(); return d.getFullYear() + '-' + u.pad2(d.getMonth() + 1) + '-' + u.pad2(d.getDate()); },
    parseISO(s) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); if (!m) return null; return new Date(+m[1], +m[2] - 1, +m[3]); },
    nextSunday(from) {
      const d = from ? new Date(from.getTime()) : new Date();
      d.setHours(0, 0, 0, 0);
      const add = (7 - d.getDay()) % 7 || 7; /* 다가오는 주일(오늘이 주일이면 다음 주일) */
      d.setDate(d.getDate() + add);
      return d;
    },
    dowName(d) { return ['일', '월', '화', '수', '목', '금', '토'][d.getDay()] + '요일'; },
    dateLabel(iso) {
      const d = u.parseISO(iso); if (!d) return iso || '날짜 없음';
      return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + (d.getDay() === 0 ? '주일' : u.dowName(d));
    },
    dateFull(iso) {
      const d = u.parseISO(iso); if (!d) return iso || '';
      return d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + u.dowName(d).slice(0, 1) + ')';
    },
    daysUntil(iso) {
      const d = u.parseISO(iso); if (!d) return null;
      const t = new Date(); t.setHours(0, 0, 0, 0);
      return Math.round((d - t) / 86400000);
    },
    dday(iso) {
      const n = u.daysUntil(iso);
      if (n == null) return '';
      if (n === 0) return 'D-DAY';
      if (n > 0) return 'D-' + n + ' 남음';
      return 'D+' + (-n);
    },
    fileStamp() { const d = new Date(); return d.getFullYear() + u.pad2(d.getMonth() + 1) + u.pad2(d.getDate()); },
    dataUrlToBytes(dataUrl) {
      const i = dataUrl.indexOf(','); const bin = atob(dataUrl.slice(i + 1)); const len = bin.length; const out = new Uint8Array(len);
      for (let k = 0; k < len; k++) out[k] = bin.charCodeAt(k);
      return out;
    },
    blobToDataUrl(blob) {
      return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.onerror = () => rej(fr.error); fr.readAsDataURL(blob); });
    },
    bytesToB64(bytes) {
      let bin = ''; const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
      return btoa(bin);
    },
    debounce(fn, ms) { let t = null; return function () { const a = arguments, s = this; clearTimeout(t); t = setTimeout(() => fn.apply(s, a), ms); }; },
    /* v2.0.0: 6자리 참여코드 (헷갈리는 0·O·1·I 제외 — 영문 대문자+숫자 32자) */
    CODE_ALPH: 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
    code6() {
      const A = u.CODE_ALPH; let out = '';
      try { const b = new Uint8Array(6); crypto.getRandomValues(b); for (let i = 0; i < 6; i++) out += A.charAt(b[i] % A.length); }
      catch (e) { for (let i = 0; i < 6; i++) out += A.charAt(Math.floor(Math.random() * A.length)); }
      return out;
    },
    normCode(s) { return String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12); },
    fmtTime(ts) { const n = Number(ts) || 0; if (!n) return '-'; const d = new Date(n); return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + u.pad2(d.getHours()) + ':' + u.pad2(d.getMinutes()); }
  };

  /* ── 토스트 ── */
  PC.toast = function (msg, kind, ms) {
    const host = document.getElementById('toastHost'); if (!host) return;
    const el = document.createElement('div');
    el.className = 'toast' + (kind ? ' ' + kind : '');
    el.innerHTML = '<span>' + u.esc(msg) + '</span>';
    host.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .25s'; setTimeout(() => el.remove(), 260); }, ms || 2400);
  };
  PC.undoToast = function (msg, undoFn, ms) {
    const host = document.getElementById('toastHost'); if (!host) return;
    const el = document.createElement('div');
    el.className = 'toast';
    const txt = document.createElement('span'); txt.textContent = msg;
    const btn = document.createElement('button'); btn.type = 'button'; btn.textContent = '되돌리기';
    el.appendChild(txt); el.appendChild(btn); host.appendChild(el);
    let done = false;
    btn.onclick = function () { if (done) return; done = true; el.remove(); try { undoFn(); } catch (e) { } };
    setTimeout(() => { if (!done) { el.style.opacity = '0'; el.style.transition = 'opacity .25s'; setTimeout(() => el.remove(), 260); } }, ms || 5000);
  };

  /* ── 오버레이(모달·예배 모드) 뒤로가기 기록 도우미 ──
     push() 로 기록을 하나 쌓고 back() 으로 되돌립니다. 연달아 닫고 여는 경우(닫기→새로 열기)에도
     새 오버레이가 실수로 닫히지 않도록, 되돌리는 중이면 새 기록을 대신 replace 합니다. */
  const overlayHist = PC.hist = {
    seq: 0, pendingBack: false, afterQ: [],
    /* 오버레이용 기록 하나를 확보합니다. 되돌리는 중(back)이면 그 back 이 끝난 뒤에 쌓습니다. */
    acquire(cb) {
      if (overlayHist.pendingBack) {
        overlayHist.afterQ.push(function () {
          const t = ++overlayHist.seq;
          try { history.pushState({ pcOverlay: t }, '', location.hash || '#/home'); } catch (e) { }
          cb(t);
        });
        return;
      }
      const token = ++overlayHist.seq;
      try { history.pushState({ pcOverlay: token }, '', location.hash || '#/home'); } catch (e) { }
      cb(token);
    },
    back() { overlayHist.pendingBack = true; try { history.back(); } catch (e) { overlayHist.pendingBack = false; overlayHist.flush(); } },
    after(fn) { if (overlayHist.pendingBack) overlayHist.afterQ.push(fn); else fn(); },
    flush() { const q = overlayHist.afterQ.splice(0); q.forEach(fn => { try { fn(); } catch (e) { } }); }
  };

  /* ── 모달 ── */
  const modal = PC.modal = {
    open: false,
    _onClose: null,
    _pushed: false,
    token: 0,
    show(html, opts) {
      opts = opts || {};
      /* v1.3.0: 모달이 뜨면 화면 안 유튜브(네이티브 자식 WebView 포함)는 닫는다 */
      try { if (PC.ytInline && PC.ytInline.isOpen && PC.ytInline.isOpen()) PC.ytInline.close(); } catch (e) { }
      const root = document.getElementById('modalRoot');
      root.innerHTML = '<div class="m-bg" data-mbg="1"><section class="m-card" role="dialog" aria-modal="true">' + html + '</section></div>';
      root.hidden = false;
      modal.open = true;
      modal._onClose = opts.onClose || null;
      const bg = root.querySelector('.m-bg');
      bg.addEventListener('click', function (e) { if (e.target === bg && !opts.sticky) modal.close(); });
      root.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => modal.close()));
      modal._pushed = true;
      modal.token = 0;
      overlayHist.acquire(function (t) { if (modal.open) modal.token = t; });
      if (opts.onMount) opts.onMount(root.querySelector('.m-card'));
      return root.querySelector('.m-card');
    },
    close(fromPop) {
      if (!modal.open) return;
      const root = document.getElementById('modalRoot');
      const cb = modal._onClose; modal._onClose = null;
      root.innerHTML = ''; root.hidden = true; modal.open = false;
      if (!fromPop && modal._pushed) { modal._pushed = false; overlayHist.back(); }
      modal._pushed = false; modal.token = 0;
      if (cb) { try { cb(); } catch (e) { } }
    }
  };

  PC.confirm = function (title, msg, okLabel, danger) {
    return new Promise(resolve => {
      let done = false;
      const finish = v => { if (done) return; done = true; resolve(v); };
      modal.show(
        '<div class="m-head"><h2>' + u.esc(title) + '</h2><button type="button" class="m-x" data-close>✕</button></div>' +
        '<p style="margin:0 0 8px;font-size:14px;color:#4a4f68;white-space:pre-wrap">' + u.esc(msg || '') + '</p>' +
        '<div class="m-foot"><button type="button" class="btn ghost" id="cfNo">취소</button><button type="button" class="btn ' + (danger ? 'danger' : 'primary') + '" id="cfOk">' + u.esc(okLabel || '확인') + '</button></div>',
        { onMount(card) { card.querySelector('#cfNo').onclick = () => { finish(false); modal.close(); }; card.querySelector('#cfOk').onclick = () => { finish(true); modal.close(); }; }, onClose() { finish(false); } }
      );
    });
  };
  PC.prompt = function (title, value, placeholder, multiline) {
    return new Promise(resolve => {
      let done = false;
      const finish = v => { if (done) return; done = true; resolve(v); };
      const field = multiline
        ? '<textarea id="pmInput" placeholder="' + u.att(placeholder || '') + '">' + u.esc(value || '') + '</textarea>'
        : '<input type="text" id="pmInput" value="' + u.att(value || '') + '" placeholder="' + u.att(placeholder || '') + '">';
      modal.show(
        '<div class="m-head"><h2>' + u.esc(title) + '</h2><button type="button" class="m-x" data-close>✕</button></div>' + field +
        '<div class="m-foot"><button type="button" class="btn ghost" id="pmNo">취소</button><button type="button" class="btn primary" id="pmOk">확인</button></div>',
        { onMount(card) { const inp = card.querySelector('#pmInput'); setTimeout(() => { try { inp.focus(); } catch (e) { } }, 50);
            card.querySelector('#pmNo').onclick = () => { finish(null); modal.close(); };
            card.querySelector('#pmOk').onclick = () => { finish(inp.value); modal.close(); };
            if (!multiline) inp.addEventListener('keydown', e => { if (e.key === 'Enter') { finish(inp.value); modal.close(); } });
          }, onClose() { finish(null); } }
      );
    });
  };

  /* ── 플랫폼 (APK 브리지 / 브라우저) ── */
  const bridge = (typeof window.PraiseConti !== 'undefined') ? window.PraiseConti : null;
  const plat = PC.plat = {
    isApk: !!(bridge && typeof bridge.saveBase64 === 'function'),
    name: (bridge && typeof bridge.appName === 'function') ? 'apk' : 'browser',

    _bytesOf(src) {
      /* src: Blob | dataURL | Uint8Array → Promise<{b64, blob}> */
      if (typeof src === 'string') {
        const i = src.indexOf(',');
        return Promise.resolve({ b64: src.slice(i + 1), blob: null, dataUrl: src });
      }
      if (src && typeof src.arrayBuffer === 'function') {
        return src.arrayBuffer().then(ab => ({ b64: u.bytesToB64(new Uint8Array(ab)), blob: src, dataUrl: null }));
      }
      if (src && src.buffer) return Promise.resolve({ b64: u.bytesToB64(src), blob: null, dataUrl: null });
      return Promise.reject(new Error('파일 데이터가 없습니다'));
    },
    saveFile(name, mime, src) {
      if (plat.isApk) {
        return plat._bytesOf(src).then(o => {
          if (bridge && typeof bridge.beginSave === 'function') {
            try {
              bridge.beginSave(name, mime || 'application/octet-stream');
              const CH = 380000;
              for (let i = 0; i < o.b64.length; i += CH) bridge.appendChunk(o.b64.slice(i, i + CH));
              bridge.endSave();
              return true;
            } catch (e) { /* 작은 파일은 아래 한 번에 저장 */ }
          }
          bridge.saveBase64(name, mime || 'application/octet-stream', o.b64);
          return true;
        });
      }
      /* 브라우저: 내려받기 */
      let blob;
      if (src && typeof src.arrayBuffer === 'function') blob = src;
      else if (typeof src === 'string') blob = new Blob([u.dataUrlToBytes(src)], { type: mime || 'application/octet-stream' });
      else blob = new Blob([src], { type: mime || 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) { } }, 4000);
      return Promise.resolve(true);
    },
    shareFile(name, mime, src) {
      if (plat.isApk) {
        return plat._bytesOf(src).then(o => {
          try {
            if (bridge && typeof bridge.beginShare === 'function') {
              bridge.beginShare(name, mime || 'application/octet-stream');
              const CH = 380000;
              for (let i = 0; i < o.b64.length; i += CH) bridge.appendChunk(o.b64.slice(i, i + CH));
              bridge.endSave();
              return true;
            }
          } catch (e) { }
          return plat.saveFile(name, mime, src);
        });
      }
      /* 브라우저: Web Share API(파일) → 안 되면 저장 */
      return plat._bytesOf(src).then(o => {
        let blob = o.blob;
        if (!blob) blob = new Blob([u.dataUrlToBytes(o.dataUrl || src)], { type: mime });
        const file = new File([blob], name, { type: mime });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          return navigator.share({ files: [file], title: name }).then(() => true).catch(() => plat.saveFile(name, mime, src));
        }
        return plat.saveFile(name, mime, src).then(r => { PC.toast('공유를 지원하지 않아 기기에 저장했어요'); return r; });
      });
    },
    shareText(text) {
      if (plat.isApk && bridge && bridge.share) { try { bridge.share(text); return Promise.resolve(true); } catch (e) { } }
      if (navigator.share) return navigator.share({ text }).then(() => true).catch(() => plat.copy(text));
      return plat.copy(text);
    },
    copy(text) {
      if (plat.isApk && bridge && bridge.copy) { try { bridge.copy(String(text)); return Promise.resolve(true); } catch (e) { } }
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          return navigator.clipboard.writeText(String(text)).then(() => { PC.toast('복사했어요'); return true; }).catch(() => plat._copyFallback(text));
        }
      } catch (e) { }
      return Promise.resolve(plat._copyFallback(text));
    },
    _copyFallback(text) {
      try {
        const ta = document.createElement('textarea'); ta.value = String(text); ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
        PC.toast('복사했어요'); return true;
      } catch (e) { PC.toast('복사하지 못했어요', 'err'); return false; }
    },
    openUrl(url) {
      if (!url) return;
      if (plat.isApk && bridge && bridge.openUrl) { try { bridge.openUrl(url); return; } catch (e) { } }
      window.open(url, '_blank', 'noopener');
    },
    /* v1.2.0: 유튜브 오류 153 대응 — APK 에서는 file:// WebView 임베드를 쓰지 않고 유튜브 앱/브라우저로 바로 재생 */
    openYouTube(idOrUrl) {
      const id = (PC.music && PC.music.ytId) ? PC.music.ytId(idOrUrl) : '';
      const url = 'https://www.youtube.com/watch?v=' + (id || String(idOrUrl || ''));
      if (plat.isApk) {
        if (bridge && typeof bridge.openYouTube === 'function') { try { bridge.openYouTube(id || url); return 'app'; } catch (e) { } }
        plat.openUrl(url); return 'app';
      }
      window.open(url, '_blank', 'noopener');
      return 'browser';
    },
    /* v1.2.0: 앱 안에서 보기 — APK 는 별도 WebView 시트(https 출처), 브라우저는 false(같은 화면 iframe) */
    showYouTube(idOrUrl, title) {
      const id = (PC.music && PC.music.ytId) ? PC.music.ytId(idOrUrl) : '';
      if (plat.isApk) {
        if (id && bridge && typeof bridge.showYouTube === 'function') { try { bridge.showYouTube(id, title || ''); return true; } catch (e) { } }
        plat.openYouTube(id || idOrUrl); return false;
      }
      return false;
    },
    /* v1.3.0: 화면 안 인라인 유튜브 — APK 는 placeholder 좌표에 맞춘 네이티브 자식 WebView */
    showInlineYouTube(idOrUrl, title) {
      const id = (PC.music && PC.music.ytId) ? PC.music.ytId(idOrUrl) : '';
      if (plat.isApk && id && bridge && typeof bridge.showInlineYouTube === 'function') {
        try { bridge.showInlineYouTube(id, title || ''); return true; } catch (e) { }
      }
      return false;
    },
    syncInlineYouTubeRect(x, y, w, h, visible) {
      if (plat.isApk && bridge && typeof bridge.syncInlineYouTubeRect === 'function') {
        try { bridge.syncInlineYouTubeRect(x, y, w, h, !!visible); return true; } catch (e) { }
      }
      return false;
    },
    hideInlineYouTube() {
      if (plat.isApk && bridge && typeof bridge.hideInlineYouTube === 'function') {
        try { bridge.hideInlineYouTube(); return true; } catch (e) { }
      }
      return false;
    },
    keepAwake(on) {
      if (on) {
        if (plat.isApk && bridge && bridge.keepScreenOn) { try { bridge.keepScreenOn(true); } catch (e) { } }
        if ('wakeLock' in navigator) {
          try { navigator.wakeLock.request('screen').then(l => { plat._wl = l; }).catch(() => { }); } catch (e) { }
        }
        return;
      }
      if (plat.isApk && bridge && bridge.keepScreenOn) { try { bridge.keepScreenOn(false); } catch (e) { } }
      try { if (plat._wl) { plat._wl.release(); plat._wl = null; } } catch (e) { }
    },
    print() { try { window.print(); } catch (e) { PC.toast('인쇄를 열 수 없어요', 'err'); } },
    /* 예배 모드 몰입형 전체화면 — 안드로이드 상태바·내비게이션바 숨김/복귀 */
    setImmersive(on) {
      if (plat.isApk && bridge && typeof bridge.setImmersive === 'function') { try { bridge.setImmersive(!!on); } catch (e) { } }
    },
    /* 안드로이드 클립보드 읽기 — {type:'image', dataUrl} | {type:'text', text} | {type:'none'} (브라우저는 null) */
    readClipboard() {
      if (plat.isApk && bridge && typeof bridge.readClipboardImage === 'function') {
        try {
          const s = bridge.readClipboardImage();
          if (!s) return { type: 'none' };
          if (typeof s === 'object') return s;
          try { return JSON.parse(String(s)); } catch (e) { return { type: 'error', message: '클립보드를 읽지 못했어요' }; }
        } catch (e) { return { type: 'error', message: String((e && e.message) || e) }; }
      }
      return null;
    },
    async httpPost(url, bodyObj, ms) {
      const body = JSON.stringify(bodyObj);
      if (plat.isApk && bridge && typeof bridge.httpPost === 'function') {
        const txt = bridge.httpPost(url, body, 'text/plain;charset=utf-8');
        return JSON.parse(txt);
      }
      const ctrl = ('AbortController' in window) ? new AbortController() : null;
      const t = setTimeout(() => { if (ctrl) ctrl.abort(); }, ms || 25000);
      try {
        const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body, redirect: 'follow', signal: ctrl ? ctrl.signal : undefined });
        clearTimeout(t);
        const txt = await r.text();
        try { return JSON.parse(txt); } catch (e) { throw new Error('동기화 서버 응답을 읽지 못했습니다'); }
      } catch (e) { clearTimeout(t); throw e; }
    },
    /* v2.0.1: 실시간 예배 연동(폴링·푸시)용 비동기 POST — APK 는 브리지 httpPostAsync(백그라운드 스레드)로 UI 멈춤 없이,
       브리지가 없으면 위 httpPost(fetch) 를 그대로 쓴다. 인자·반환은 둘 다 Promise<object>. */
    httpPostAsync(url, bodyObj, ms) {
      if (plat.isApk && bridge && typeof bridge.httpPostAsync === 'function') {
        return new Promise(function (resolve, reject) {
          const id = 'h' + (++_httpSeq) + '_' + Date.now().toString(36);
          const to = setTimeout(function () { delete _httpPending[id]; reject(new Error('응답 시간이 길어요')); }, ms || 15000);
          _httpPending[id] = function (txt) { clearTimeout(to); try { resolve(JSON.parse(txt)); } catch (e) { reject(new Error('동기화 서버 응답을 읽지 못했습니다')); } };
          try { bridge.httpPostAsync(url, JSON.stringify(bodyObj), 'text/plain;charset=utf-8', id); }
          catch (e) { clearTimeout(to); delete _httpPending[id]; reject(e); }
        });
      }
      return plat.httpPost(url, bodyObj, ms);
    }
  };
  /* v2.0.1: MainActivity.httpPostAsync 가 백그라운드 스레드에서 끝나면 webView.evaluateJavascript 로 이걸 부릅니다 */
  let _httpSeq = 0;
  const _httpPending = {};
  plat._httpResolve = function (id, txt) {
    const cb = _httpPending[id]; if (!cb) return;
    delete _httpPending[id]; cb(String(txt == null ? '' : txt));
  };

  /* ── 악보 이미지 저장소 · 로더 (v1.3.0) ──
     `js/imgstore.js` 가 PC.imgStore(IndexedDB `praise_conti_img_db` / APK 네이티브 파일 브리지)와
     호환 파사드 PC.blobs · PC.img 를 정의합니다. state 에는 짧은 참조 ID(idb:img_xxxx)만 들어갑니다. */

  /* ── 상태 ── */
  PC.defaultSettings = function () {
    return {
      notation: 'ABC',          /* 'ABC' | 'VCH' */
      pedalUnit: 'part',        /* 'page' | 'part' */
      cueAutoClear: true,       /* 지시 배지 5초 자동 유지 */
      wShowParts: true,
      wShowNotes: true,
      wLaneTop: true,
      wWhiteSurround: true,
      wKeepAwake: true,
      wSwipe: 'song',           /* 'song' 다음 곡/이전 곡 · 'part' 다음 파트/이전 파트 · 'off' 끄기 */
      teamName: '덕신',          /* 콘티 상세 팀 공유 카드에 표시 */
      wGuideHide: false,        /* 예배 모드 첫 안내 시트 다시 보지 않기 */
      wLastMode: 'leader',      /* 마지막으로 고른 예배 모드 시작 방식 */
      wImmFit: 'fill',          /* v2.0.1 전체화면 악보 채우기: 'fill' 꽉 채우기(폭+높이) · 'cover' 세로 꽉 채우기(비율 유지·중앙) · 'fit' 원본 비율 */
      wFollow: true             /* v2.0.1 팀원 화면: 📡 인도자 따라가기 (구글 시트 live:<참여코드> 약 2초 폴링) */
    };
  };
  PC.defaultState = function () {
    /* v2.0.3: 빈 새 기기 상태는 '샘플 상태'로 본다 — 실제 시트 백업이 있으면 어떤 과거 시각이든 백업이 항상 우선 */
    return { v: 2, songs: [], contis: [], accounts: [], team: null, settings: PC.defaultSettings(), updatedAt: 0, createdAt: u.now(), isSampleOnly: true };
  };
  /* v2.0.3: 샘플만 있는(또는 빈) 새 기기 상태인지 판별 — 시트 백업 덮어쓰기 방지용.
     처음 깔면 들어 있는 샘플 2곡(제목 끝 '(샘플)' · 아티스트 '찬양팀 샘플')과 샘플 콘티만 있으면 샘플 상태.
     ※ 계정·팀을 새로 만들었어도 곡이 전부 샘플 2곡뿐이면 샘플 상태로 본다(실제 백업을 덮어쓰지 않게). */
  function allSampleSongs(st) {
    const songs = Array.isArray(st.songs) ? st.songs : [], contis = Array.isArray(st.contis) ? st.contis : [];
    if (!songs.length) return false;
    return songs.every(function (s) { return s && /\(샘플\)\s*$/.test(String(s.title || '')) && String(s.artist || '') === '찬양팀 샘플'; })
      && contis.every(function (c) { return c && c.title === '주일예배 콘티'; });
  }
  PC.isSampleContentOnly = allSampleSongs;
  function looksSampleOnly(st) {
    /* v2.0.3 이전 저장 상태(플래그 없음) 판정 — 계정·팀이 없고 빈 상태이거나 샘플 곡만 있으면 샘플 상태 */
    const songs = Array.isArray(st.songs) ? st.songs : [], contis = Array.isArray(st.contis) ? st.contis : [];
    const hasAccount = (Array.isArray(st.accounts) && st.accounts.length > 0) || !!(st.team && st.team.code);
    if (hasAccount) return false;
    if (!songs.length && !contis.length) return true;
    return allSampleSongs(st);
  }
  PC.looksSampleOnly = looksSampleOnly;
  PC.isSampleOnlyState = function (st) {
    st = st || PC.state;
    if (!st) return true;
    if (st.isSampleOnly === true) return true;
    return allSampleSongs(st);   /* 플래그가 없거나 false 여도 곡이 전부 샘플뿐이면 샘플 상태 */
  };
  let saveT = null;
  let saveDirty = false;
  /* v1.3.0: state 에는 악보 base64(data:image/...)·임시 _url 이 절대 들어가지 않는다 (안전망 replacer).
     악보 이미지는 PC.imgStore(IndexedDB)에 있고 state 에는 idb:img_xxxx 참조만 남는다. */
  function stateJson() {
    return JSON.stringify(PC.state, function (k, v) {
      if (k === '_url' || k === '_pendingUrl') return undefined;
      if (typeof v === 'string' && v.indexOf('data:image/') === 0) return undefined;
      return v;
    });
  }
  function writeStateNow() {
    saveDirty = false;
    try { localStorage.setItem(PC.STATE_KEY, stateJson()); } catch (e) { PC.toast('저장 공간이 부족해요', 'err'); }
  }
  PC.flushState = function () { if (saveT) { clearTimeout(saveT); saveT = null; } if (saveDirty) writeStateNow(); };
  PC.saveState = function (immediate, opts) {
    opts = opts || {};
    /* v2.0.3: 샘플(빈) 새 기기 상태 — updatedAt 0 · isSampleOnly 로 표시해 실제 백업이 항상 우선되게 하고,
       이 상태가 시트의 기존 백업을 덮어쓰지 않도록 한다 (sync.js 안전 가드). 자동 동기화는 부르지 않는다. */
    if (opts.sample === true) {
      PC.state.isSampleOnly = true; PC.state.updatedAt = 0;
      if (saveT) { clearTimeout(saveT); saveT = null; }
      writeStateNow();
      return;
    }
    PC.state.isSampleOnly = false;
    PC.state.updatedAt = u.now();
    const fireSync = function () { try { if (PC.sync && PC.sync.onLocalSave) PC.sync.onLocalSave(); } catch (e) { } };
    if (immediate) { if (saveT) { clearTimeout(saveT); saveT = null; } writeStateNow(); fireSync(); return; }
    /* v1.2.0: localStorage 쓰기는 250ms 디바운스(연속 입력 중 블로킹 방지) — 앱이 백그라운드로 갈 때는 즉시 flush */
    saveDirty = true;
    if (saveT) clearTimeout(saveT);
    saveT = setTimeout(() => { saveT = null; writeStateNow(); fireSync(); }, 250);
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', function () { if (document.hidden) PC.flushState(); });
    window.addEventListener('pagehide', function () { PC.flushState(); });
    window.addEventListener('beforeunload', function () { PC.flushState(); });
  }
  PC.loadState = function () {
    let st = null;
    try { const raw = localStorage.getItem(PC.STATE_KEY); if (raw) st = JSON.parse(raw); } catch (e) { st = null; }
    if (!st || typeof st !== 'object') st = PC.defaultState();
    st.settings = Object.assign(PC.defaultSettings(), st.settings || {});
    st.songs = Array.isArray(st.songs) ? st.songs : [];
    st.contis = Array.isArray(st.contis) ? st.contis : [];
    st.v = 2;
    /* v2.0.3: 샘플 보호 — v2.0.2 이하에서 샘플만 있고 updatedAt 이 현재 시각으로 찍힌 상태도 샘플 상태로 인식해
       updatedAt 을 0 으로 되돌린다 (실제 백업이 어떤 과거 시각이든 항상 우선). */
    if (typeof st.isSampleOnly !== 'boolean') st.isSampleOnly = looksSampleOnly(st);
    if (st.isSampleOnly === true) st.updatedAt = 0;
    /* v2.0.0: 계정·팀 — 기존 기기 데이터는 그대로 두고 빈 값만 채운다 */
    st.accounts = Array.isArray(st.accounts) ? st.accounts : [];
    st.accounts.forEach(function (a) {
      a.id = a.id || u.uid('acc'); a.name = String(a.name || '').trim(); a.nameKey = a.nameKey || a.name.toLowerCase();
      a.role = (a.role === 'admin' || a.role === 'leader' || a.role === 'team' || a.role === 'user') ? a.role : 'user';
      a.status = (a.status === 'active' || a.status === 'pending' || a.status === 'rejected') ? a.status : 'active';
      a.createdAt = a.createdAt || u.now();
    });
    st.team = (st.team && typeof st.team === 'object' && st.team.code) ? st.team : null;
    st.songs.forEach(PC.normSong);
    st.contis.forEach(PC.normConti);
    PC.state = st;
    if (PC.team && PC.team.ensureJoinCodes) PC.team.ensureJoinCodes(st);
    return st;
  };
  PC.normSong = function (s) {
    s.id = s.id || u.uid('s'); s.title = s.title || '제목 없는 곡'; s.artist = s.artist || '';
    s.key = s.key || 'C'; s.bpm = Number(s.bpm) || 72; s.yt = s.yt || ''; s.newKey = s.newKey || null;
    s.form = Array.isArray(s.form) ? s.form : []; s.parts = s.parts || {};
    s.sheets = Array.isArray(s.sheets) ? s.sheets : []; s.pins = Array.isArray(s.pins) ? s.pins : [];
    s.strokes = Array.isArray(s.strokes) ? s.strokes : []; s.notes = Array.isArray(s.notes) ? s.notes : [];
    s.code = s.code || ''; s.meditation = s.meditation || '';
    s.status = s.status === 'check' ? 'check' : 'ok';
    s.notation = s.notation || (PC.state && PC.state.settings && PC.state.settings.notation) || 'ABC';
    s.createdAt = s.createdAt || u.now(); s.updatedAt = s.updatedAt || u.now();
    return s;
  };
  PC.normConti = function (c) {
    c.id = c.id || u.uid('c'); c.title = c.title || '새 콘티'; c.date = c.date || u.todayISO();
    c.joinCode = u.normCode(c.joinCode || ''); if (c.joinCode.length !== 6) c.joinCode = '';
    c.items = Array.isArray(c.items) ? c.items : []; c.items.forEach(it => { it.uid = it.uid || u.uid('it'); it.key = it.key || ''; it.meditation = it.meditation || ''; });
    c.teamMsg = c.teamMsg || ''; c.roles = Array.isArray(c.roles) ? c.roles : []; c.people = c.people || '';
    c.attendees = Array.isArray(c.attendees) ? c.attendees : [];
    c.attendees.forEach(a => { a.id = a.id || u.uid('at'); a.name = a.name || ''; a.roles = Array.isArray(a.roles) ? a.roles : (a.role ? [a.role] : []); });
    c.createdAt = c.createdAt || u.now(); c.updatedAt = c.updatedAt || u.now();
    return c;
  };

  /* 조회 도우미 */
  PC.findSong = function (id) { return PC.state.songs.find(s => s.id === id) || null; };
  PC.findConti = function (id) { return PC.state.contis.find(c => c.id === id) || null; };
  PC.contiSong = function (c, it) { return PC.findSong(it.songId); };
  PC.touch = function (obj) { if (obj) obj.updatedAt = u.now(); PC.state.updatedAt = u.now(); PC.state.isSampleOnly = false; };
  PC.emit = function (name, detail) { try { window.dispatchEvent(new CustomEvent('pc:' + name, { detail })); } catch (e) { } };
})();
