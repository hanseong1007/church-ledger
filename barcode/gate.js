/* ══════════════════════════════════════════════════════════════════════
   덕신교회 헌금 바코드 — 이름 입장 잠금 · 관리자 메뉴

   · 앱을 열면 이름을 넣고 들어갑니다. 이름이 곧 입장 암호입니다.
   · 들어올 수 있는 이름은 관리자가 [🔐 관리자] 메뉴에서 더하거나 지웁니다.
   · 관리자 = 통합포털에서 관리자로 들어온 경우(SSO), 또는 앱의 관리자 이름으로
     들어온 경우. 관리자 비밀번호를 정해 두면 그 이름으로 들어갈 때 한 번 더 확인합니다.
   · 입장 명단·잠금 설정은 다른 자료와 함께 암호화되어 구글 시트로 동기화됩니다.
   · 화면에는 어떤 초기 비밀번호·힌트도 적지 않습니다.
   ══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const BA = window.BarcodeApp;
  if (!BA) { console.warn('BarcodeApp 없음 — gate.js 를 건너뜁니다'); return; }

  const $ = s => document.querySelector(s);
  const esc = BA.esc;
  const S = () => BA.state;
  const SESS = 'barcode.gate.v2';
  const SSO_KEY = 'dkp.sso.v1';      /* 통합포털이 남기는 로그인 표 */

  let admin = false;
  let enteredName = '';
  let waiting = null;                /* guard() 가 기다리는 약속 */
  let peekPromise = null;            /* 시트의 최신 입장 명단 받기 */

  const norm = s => String(s == null ? '' : s).replace(/\s+/g, '').toLowerCase();
  const access = () => (S().access = S().access || { on: true, names: [], admin: '박한성', pin: '', upd: 0 });

  /* ─────────── 통합포털 로그인 표 ─────────── */
  function portalAdmin() {
    let s = null;
    try { s = JSON.parse(localStorage.getItem(SSO_KEY) || 'null'); } catch (e) { s = null; }
    if (!s || !s.userId) return null;
    if (s.exp && Number(s.exp) < Date.now()) return null;
    if (s.role !== 'admin') return null;
    const apps = Array.isArray(s.apps) ? s.apps : [];
    if (apps.length && apps.indexOf('barcode') < 0 && apps.indexOf('all') < 0) return null;
    return s;
  }

  /* ─────────── 세션 ─────────── */
  function remember(name, isAdmin) {
    try {
      sessionStorage.setItem(SESS, JSON.stringify({ name: name || '', admin: !!isAdmin, at: Date.now() }));
    } catch (e) { }
  }
  function recall() {
    try {
      const o = JSON.parse(sessionStorage.getItem(SESS) || 'null');
      if (o && (o.admin || o.name)) return o;
    } catch (e) { }
    return null;
  }

  function sha256(text) {
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)))
      .then(buf => Array.prototype.map.call(new Uint8Array(buf), b => ('0' + b.toString(16)).slice(-2)).join(''));
  }

  /* ─────────── 화면 ─────────── */
  function setBody(html) {
    const b = $('#gateBody');
    if (b) b.innerHTML = html;
  }

  function showNameStep(msg) {
    const msgLine = msg ? `<p class="gateMsg" id="gateMsg">${esc(msg)}</p>` : '<p class="gateMsg" id="gateMsg"></p>';
    setBody(`
      <h2 id="gateTitle">이름을 넣고 들어가세요</h2>
      <p class="lead">교회에서 정한 이름이면 들어갈 수 있습니다.</p>
      <form id="gateForm" autocomplete="off">
        <label class="field block"><span>이름</span>
          <input id="gateName" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="20" placeholder="이름">
        </label>
        ${msgLine}
        <button class="btn primary wide" id="gateBtn" type="submit">들어가기</button>
      </form>
      <a class="gateLink" href="../portal/?from=barcode">⛪ 교회포털</a>
      <p class="gateFine">이름은 교회에서 정한 명단에 있을 때만 들어갈 수 있습니다.</p>`);
    const form = $('#gateForm');
    if (form) form.addEventListener('submit', onSubmitName);
    const inp = $('#gateName');
    if (inp) setTimeout(() => { try { inp.focus(); } catch (e) { } }, 80);
  }

  function showPinStep(name, msg) {
    setBody(`
      <h2 id="gateTitle">관리자 비밀번호</h2>
      <p class="lead">${esc(name)} 님 · 관리자 메뉴를 열려면 비밀번호를 넣어 주세요.</p>
      <form id="gatePinForm" autocomplete="off">
        <label class="field block"><span>관리자 비밀번호</span>
          <input id="gatePin" type="password" autocomplete="current-password" maxlength="40" placeholder="비밀번호">
        </label>
        <p class="gateMsg" id="gateMsg">${esc(msg || '')}</p>
        <button class="btn primary wide" id="gatePinBtn" type="submit">들어가기</button>
      </form>
      <button class="gateLink asBtn" id="gateBack" type="button">‹ 이름 다시 넣기</button>`);
    const f = $('#gatePinForm');
    if (f) f.addEventListener('submit', ev => { ev.preventDefault(); onSubmitPin(name); });
    const back = $('#gateBack');
    if (back) back.addEventListener('click', () => showNameStep(''));
    const inp = $('#gatePin');
    if (inp) setTimeout(() => { try { inp.focus(); } catch (e) { } }, 80);
  }

  function openApp(name, isAdmin) {
    admin = !!isAdmin;
    enteredName = name || '';
    remember(name, isAdmin);
    document.body.classList.remove('locked');
    const gate = $('#gate');
    if (gate) gate.hidden = true;
    paintAdminPill();
    if (waiting) { const w = waiting; waiting = null; w(true); }
  }

  /* ─────────── 들어가기 ─────────── */
  async function onSubmitName(ev) {
    if (ev) ev.preventDefault();
    if (!waiting) return;   /* 이미 들어간 뒤 늦게 들어온 제출은 무시 */
    const typed = ($('#gateName') || {}).value || '';
    const name = typed.trim();
    const key = norm(name);
    if (!name) { gateMsg('이름을 넣어 주세요'); return; }
    const find = () => (access().names || []).find(n => norm(n) === key);
    let hit = find();
    /* 아직 시트의 최신 명단을 못 받았으면 잠깐 기다렸다가 다시 찾는다 */
    if (!hit && peekPromise) { try { await peekPromise; } catch (e) { } hit = find(); }
    if (!hit) {
      gateMsg('등록된 이름이 아닙니다 · 관리자에게 이름을 더해 달라고 하세요');
      return;
    }
    const a = access();
    const isAdminName = norm(a.admin) === norm(hit);
    if (isAdminName && a.pin) { showPinStep(hit, ''); return; }
    openApp(hit, isAdminName);
  }

  function onSubmitPin(name) {
    const a = access();
    const pin = ($('#gatePin') || {}).value || '';
    if (!pin) { gateMsg('비밀번호를 넣어 주세요'); return; }
    sha256(pin).then(h => {
      if (h !== a.pin) { gateMsg('관리자 비밀번호가 맞지 않습니다'); const el = $('#gatePin'); if (el) el.value = ''; return; }
      openApp(name, true);
    }).catch(() => gateMsg('확인하지 못했습니다'));
  }

  function gateMsg(t) {
    const el = $('#gateMsg');
    if (el) el.textContent = t || '';
  }

  /* ─────────── 잠금 확인 ─────────── */
  function guard() {
    const a = access();
    document.body.classList.add('locked');
    const gate = $('#gate');
    if (gate) gate.hidden = false;

    /* 1) 이번에 이미 들어왔으면 그대로 */
    const seen = recall();
    if (seen && (!a.on || seen.admin || (a.names || []).some(n => norm(n) === norm(seen.name)))) {
      openApp(seen.name, !!seen.admin);
      return Promise.resolve(true);
    }
    /* 2) 통합포털에서 관리자로 넘어온 경우 — 이미 인증된 상태 */
    const sso = portalAdmin();
    if (sso) {
      openApp(sso.name || sso.userId || '관리자', true);
      return Promise.resolve(true);
    }
    /* 3) 잠금이 꺼져 있으면 이름을 묻지 않는다 */
    if (!a.on) { openApp('', false); return Promise.resolve(true); }

    return new Promise(resolve => {
      waiting = resolve;
      showNameStep('');
      /* 시트에 올라온 최신 명단을 미리 받아 둔다 — 새 기기에서도 관리자가 더한 이름으로 들어갈 수 있게 */
      if (window.BarcodeSync && window.BarcodeSync.peekAccess) {
        peekPromise = window.BarcodeSync.peekAccess().then(ra => {
          if (!ra) return null;
          const a2 = access();
          if (ra.on === false && a2.on) { a2.on = false; BA.save(); }
          if (Number(ra.upd || 0) > Number(a2.upd || 0)) {
            a2.names = (ra.names || []).slice();
            a2.admin = String(ra.admin || a2.admin || '박한성');
            if (ra.pin) a2.pin = String(ra.pin);
            a2.upd = Number(ra.upd || 0);
            BA.save();
          }
          return ra;
        }).catch(() => null).then(ra => {
          /* 관리자가 잠금을 꺼 두었으면 이름을 묻지 않고 들여보낸다 (비밀번호 단계면 그대로) */
          if (access().on === false && waiting && !$('#gatePin')) openApp('', false);
          return ra;
        });
      }
    });
  }

  function paintAdminPill() {
    const pill = $('#adminPill');
    if (pill) { pill.hidden = !admin; pill.textContent = '🔐 관리자'; }
    const card = $('#adminCard');
    if (card) card.hidden = !admin;
    const cnt = $('#adminNameCount');
    if (cnt) cnt.textContent = (access().names || []).length + '명';
  }

  /* ─────────── 관리자 메뉴 ─────────── */
  function isAdmin() { return !!admin; }

  function openAdmin() {
    if (!admin) { BA.toast('관리자만 열 수 있습니다', 'err'); return; }
    const a = access();
    const names = (a.names || []).slice();
    const list = names.map(n => {
      const isA = norm(n) === norm(a.admin);
      return `<span class="nameChip${isA ? ' admin' : ''}">${esc(n)}${isA
        ? '<i>관리자</i>'
        : `<button type="button" data-del="${esc(n)}" aria-label="${esc(n)} 지우기">✕</button>`}</span>`;
    }).join('');
    BA.openModal({
      title: '🔐 관리자 메뉴',
      body: `
        <div class="mSum">앱을 열 때 <b>이름</b>을 넣고 들어갑니다. 아래 명단에 있는 이름만 들어갈 수 있고, 이 명단은 <b>암호화되어 구글 시트로 함께 동기화</b>됩니다.</div>
        <div class="cardHead" style="margin-top:12px"><h2 style="font-size:15px">입장 허용 이름</h2><span class="count">${names.length}명</span></div>
        <div class="nameChips" id="adminNames">${list || '<span class="emptyNote">이름이 없습니다</span>'}</div>
        <div class="nameAdd">
          <input id="adminNewName" type="text" maxlength="20" placeholder="이름 (예: 김은혜)" autocomplete="off">
          <button class="btn small primary" id="adminAddName" type="button">➕ 추가</button>
        </div>
        <label class="switchLine" style="margin-top:14px"><input type="checkbox" id="adminLockOn"${a.on ? ' checked' : ''}><span>앱을 열 때 이름 묻기 (잠금 사용)</span></label>
        <div class="cardHead" style="margin-top:14px"><h2 style="font-size:15px">관리자 비밀번호</h2><span class="pill${a.pin ? ' live' : ''}">${a.pin ? '정해 둠' : '없음'}</span></div>
        <p class="hintLine">정해 두면 <b>${esc(a.admin)}</b> 이름으로 들어올 때 한 번 더 확인합니다. 비워 두면 이름만으로 들어갑니다.</p>
        <div class="nameAdd">
          <input id="adminPin" type="password" maxlength="40" placeholder="새 관리자 비밀번호" autocomplete="new-password">
          <button class="btn small" id="adminPinSave" type="button">${a.pin ? '바꾸기' : '정하기'}</button>
        </div>
        ${a.pin ? '<button class="btn small ghost danger" id="adminPinClear" type="button" style="margin-top:8px">관리자 비밀번호 없애기</button>' : ''}
        <p class="hintLine">이 기기에 마지막 동기화 <b>${window.BarcodeSync && window.BarcodeSync.cfg && window.BarcodeSync.cfg.lastAt ? BA.clockLabel(window.BarcodeSync.cfg.lastAt) : '—'}</b> · 집계 ${(S().entries || []).length}건</p>
        <button class="btn small ghost" id="adminLockNow" type="button" style="margin-top:8px">🔒 지금 잠그기 (이 기기를 넘길 때)</button>`,
      actions: [
        { label: '닫기', cls: 'ghost' },
        {
          label: '☁️ 지금 동기화', cls: 'primary', onClick: () => {
            BA.closeModal();
            if (window.BarcodeSync && window.BarcodeSync.syncNow) {
              window.BarcodeSync.syncNow().then(r => {
                if (!r || !r.ok) BA.toast('동기화하지 못했습니다' + (r && r.msg ? ' · ' + r.msg : ''), 'err');
              });
            }
          }
        }
      ],
      onOpen: () => {
        const host = $('#adminNames');
        if (host) host.addEventListener('click', ev => {
          const b = ev.target.closest('button[data-del]');
          if (!b) return;
          removeName(b.dataset.del);
        });
        const add = $('#adminAddName');
        if (add) add.addEventListener('click', () => addName(($('#adminNewName') || {}).value || ''));
        const nin = $('#adminNewName');
        if (nin) nin.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); addName(nin.value); } });
        const lock = $('#adminLockOn');
        if (lock) lock.addEventListener('change', () => {
          access().on = !!lock.checked;
          access().upd = Date.now();
          BA.save();
          BA.toast(lock.checked ? '이름 잠금을 켰습니다' : '이름 잠금을 껐습니다', 'ok');
        });
        const ps = $('#adminPinSave');
        if (ps) ps.addEventListener('click', () => {
          const v = (($('#adminPin') || {}).value || '').trim();
          if (v.length < 4) { BA.toast('4자 이상으로 정해 주세요', 'err'); return; }
          sha256(v).then(h => {
            access().pin = h;
            access().upd = Date.now();
            BA.save();
            BA.closeModal();
            BA.toast('관리자 비밀번호를 정했습니다', 'ok');
            if (window.BarcodeSync && window.BarcodeSync.onLocalSave) window.BarcodeSync.onLocalSave();
          });
        });
        const pc = $('#adminPinClear');
        if (pc) pc.addEventListener('click', () => {
          access().pin = '';
          access().upd = Date.now();
          BA.save();
          BA.closeModal();
          BA.toast('관리자 비밀번호를 없앴습니다', 'ok');
          if (window.BarcodeSync && window.BarcodeSync.onLocalSave) window.BarcodeSync.onLocalSave();
        });
        const lk = $('#adminLockNow');
        if (lk) lk.addEventListener('click', () => {
          BA.closeModal();
          BA.toast('잠갔습니다 · 이름을 넣어야 다시 들어갈 수 있습니다', 'ok');
          window.BarcodeGate.lockNow();
        });
      }
    });
  }

  function addName(raw) {
    const name = String(raw || '').trim();
    const a = access();
    if (!name) { BA.toast('이름을 넣어 주세요', 'err'); return; }
    if ((a.names || []).some(n => norm(n) === norm(name))) { BA.toast('이미 명단에 있습니다', 'err'); return; }
    a.names = (a.names || []).concat([name]);
    a.upd = Date.now();
    BA.save();
    BA.closeModal();
    openAdmin();
    BA.toast('“' + name + '” 님을 입장 명단에 더했습니다', 'ok');
    if (window.BarcodeSync && window.BarcodeSync.onLocalSave) window.BarcodeSync.onLocalSave();
  }

  function removeName(name) {
    const a = access();
    if (norm(name) === norm(a.admin)) { BA.toast('관리자 이름은 지울 수 없습니다', 'err'); return; }
    const before = (a.names || []).length;
    a.names = (a.names || []).filter(n => norm(n) !== norm(name));
    if (a.names.length === before) return;
    a.upd = Date.now();
    BA.save();
    BA.closeModal();
    openAdmin();
    BA.toast('“' + name + '” 님을 명단에서 지웠습니다', 'ok');
    if (window.BarcodeSync && window.BarcodeSync.onLocalSave) window.BarcodeSync.onLocalSave();
  }

  /* ─────────── 시작 ─────────── */
  function afterEnter() {
    paintAdminPill();
    const pill = $('#adminPill');
    if (pill) pill.addEventListener('click', openAdmin);
    const s = $('#btnSyncSetup');
    if (s) s.addEventListener('click', () => { if (window.BarcodeSync) window.BarcodeSync.openSetup(); });
    const btn = $('#btnOpenAdmin');
    if (btn) btn.addEventListener('click', openAdmin);
    const card = $('#adminCard');
    if (card) card.addEventListener('click', ev => { if (ev.target.closest('#btnOpenAdmin')) return; if (admin) openAdmin(); });
  }

  window.BarcodeGate = {
    guard, afterEnter, openAdmin, isAdmin, paintAdminPill,
    addName, removeName,
    get name() { return enteredName; },
    lockNow() {
      admin = false; enteredName = '';
      try { sessionStorage.removeItem(SESS); } catch (e) { }
      document.body.classList.add('locked');
      const gate = $('#gate');
      if (gate) gate.hidden = false;
      if (!waiting) waiting = () => { };   /* 다시 잠갔을 때 이름 칸이 먹히게 */
      showNameStep('');
      paintAdminPill();
    }
  };
})();
