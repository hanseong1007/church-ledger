/* ══════════════════════════════════════════════════════════════
   🎵 찬양콘티 — sync.js (v2.0.0)
   선택형 클라우드 동기화 (Google Sheets + Apps Script v3 · AES-GCM 암호화 · 조용히 자동 · 상태 점만)
   v2.0.0: 같은 /exec 에 **팀 코드·콘티 참여코드 전용 암호문 채널**(kvGet/kvPush) + 가입 승인 요청(reqPut/reqList/reqGet/reqRes) 추가
   - 설정 화면: 초보자도 1분 만에 쓰는 3단계 카드 (Code.gs 복사 → 주소·암호 → 연결 테스트 및 지금 동기화)
   - 연결되면 저장할 때마다 자동·조용히 동기화 (방해되는 토스트 없이 작은 상태 점만, 앱 열기/복귀 시 자동 pull)
   - 악보 이미지 포함 여부 토글 (기본 켜짐 · 큰 이미지는 Drive 용량 안내)
   - Code.gs 는 40,000자 청크로 나눠 시트에 저장 (셀 글자 수 제한 회피 · 악보 이미지 포함 가능)
   - v1.2.0: PBKDF2(12만 회) 결과 CryptoKey 를 암호별 메모리 캐시(keyCacheMap) → 저장·동기화마다 다시 계산하지 않음
   - v1.2.0: 저장 후 3초 디바운스 백그라운드 전송 + 같은 내용(해시)은 다시 올리지 않음
   - v2.0.3: 샘플 상태 보호 — 새 기기의 샘플(updatedAt 0 · isSampleOnly)은 어떤 과거 시트 백업보다도 늦게 본다.
     autoTick/connectAndSync/push 는 샘플 상태로 시트의 기존 백업을 절대 덮어쓰지 않고 먼저 복원한다.
     수동 `지금 받기` 는 샘플·오래된 로컬이면 즉시 복원, 로컬이 더 최신이면 백업 정보(시각·곡·콘티)를
     보여 주고 확인 뒤 강제 복원(pull(false, { force:true })), 원인별 안내(빈 시트 / 다른 암호)까지 구분한다.
   ══════════════════════════════════════════════════════════════ */
window.PC = window.PC || {};
(function () {
  'use strict';
  const PC = window.PC, u = PC.util;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));

  const CODE_GS = [
    "/** 🎵 찬양콘티 — 구글 시트 동기화 (Apps Script v3 · 큰 자료/악보 이미지 청크 저장 + 팀 계정·가입 승인·참여코드 조회)",
    " *  사용법: 기존 시트 → 확장 프로그램 → Apps Script → 아래 코드 전체로 바꿔 붙여넣기 → 저장",
    " *          → 배포 → 배포 관리 → 수정(연필) → 버전: 새 버전 → 배포 (같은 /exec 주소 그대로!)",
    " *  · 자료는 기기에서 암호화(AES-GCM)된 뒤 올라가고 시트에는 암호문(enc1:…)만 보여요.",
    " *  · v2 와 같은 get/push 저장 구조라 이전 /exec 주소·이전 앱과도 함께 쓸 수 있어요.",
    " *  · v3 추가: reqPut(코드 없이 가입 신청) / reqList(승인 대기 목록 — 팀 코드 확인) / reqGet(신청 결과) / reqRes(승인·거절) */",
    "",
    "const SHEET_NAME = 'praise-conti-sync';      // 암호문 저장소 (key | rev | updatedAt | part | data) — v2 와 동일",
    "const REQ_SHEET = 'praise-conti-requests';   // v3: 승인 대기 신청서 (이름·소금·해시만 — 비밀번호는 기기에만)",
    "const CHUNK = 40000;                         // 셀 하나에 5만 자 제한이 있어 4만 자씩 나눠 저장",
    "const MAX_CHARS = 12 * 1024 * 1024;          // 암호문 최대 길이(문자)",
    "const MAX_PENDING = 200;                     // 대기 신청서 최대 개수 (스팸 방지)",
    "",
    "function _out(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }",
    "",
    "function _sheet() {",
    "  const ss = SpreadsheetApp.getActiveSpreadsheet();",
    "  let sh = ss.getSheetByName(SHEET_NAME);",
    "  if (!sh) { sh = ss.insertSheet(SHEET_NAME); sh.getRange('A1:E1').setValues([['key','rev','updatedAt','part','data']]); sh.setFrozenRows(1); }",
    "  return sh;",
    "}",
    "",
    "function _reqSheet() {",
    "  const ss = SpreadsheetApp.getActiveSpreadsheet();",
    "  let sh = ss.getSheetByName(REQ_SHEET);",
    "  if (!sh) { sh = ss.insertSheet(REQ_SHEET); sh.getRange('A1:H1').setValues([['id','name','salt','hash','at','status','role','teamCode']]); sh.setFrozenRows(1); }",
    "  return sh;",
    "}",
    "",
    "function _teamExists(sh, code) {",
    "  const c = String(code || '').toUpperCase();",
    "  if (!/^[A-Z0-9]{6,12}$/.test(c)) return false;",
    "  const data = sh.getDataRange().getValues();",
    "  for (let i = 1; i < data.length; i++) if (String(data[i][0]) === 'team:' + c) return true;",
    "  return false;",
    "}",
    "",
    "function doGet() {",
    "  return _out({ ok: true, app: 'praise-conti', version: 3 });",
    "}",
    "",
    "function doPost(e) {",
    "  try {",
    "    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');",
    "    const action = String(body.action || '');",
    "",
    "    /* ── v3: 가입 신청·승인 ───────────────────────────── */",
    "    if (action === 'reqPut' || action === 'reqList' || action === 'reqGet' || action === 'reqRes' || action === 'ping') {",
    "      const lock = LockService.getScriptLock(); lock.waitLock(20000);",
    "      try { return _out(_requestAction(action, body)); } finally { lock.releaseLock(); }",
    "    }",
    "",
    "    /* ── v2 그대로: 암호문 저장소 (get / push) ─────────── */",
    "    const key = String(body.key || '').slice(0, 80);",
    "    if (!key) return _out({ ok: false, message: '동기화 암호가 필요합니다' });",
    "    const lock2 = LockService.getScriptLock(); lock2.waitLock(20000);",
    "    try {",
    "      const sh = _sheet(); const data = sh.getDataRange().getValues();",
    "      const rows = [];",
    "      for (let i = 1; i < data.length; i++) {",
    "        if (String(data[i][0]) === key) rows.push({ row: i + 1, rev: Number(data[i][1]) || 0, updatedAt: Number(data[i][2]) || 0, part: Number(data[i][3]) || 0, text: String(data[i][4] || '') });",
    "      }",
    "      rows.sort(function (a, b) { return a.part - b.part; });",
    "      const curRev = rows.length ? rows[0].rev : 0;",
    "      const curUpdated = rows.length ? rows[0].updatedAt : 0;",
    "      const curData = rows.map(function (r) { return r.text; }).join('');",
    "      if (action === 'get') {",
    "        return _out({ ok: true, rev: curRev, updatedAt: curUpdated, data: curData });",
    "      }",
    "      if (action === 'push') {",
    "        const d = String(body.data || '');",
    "        if (d.indexOf('enc1:') !== 0) return _out({ ok: false, message: '암호화되지 않은 자료는 받지 않습니다' });",
    "        if (d.length > MAX_CHARS) return _out({ ok: false, message: '자료가 너무 큽니다 — 설정에서 악보 이미지 포함을 끄고 다시 시도해 주세요' });",
    "        if (!body.force && Number(body.rev || 0) !== curRev) {",
    "          return _out({ ok: false, conflict: true, rev: curRev, updatedAt: curUpdated, data: curData });",
    "        }",
    "        const now = Date.now(); const nr = curRev + 1;",
    "        for (let i = rows.length - 1; i >= 0; i--) sh.deleteRow(rows[i].row);",
    "        const parts = []; for (let i = 0; i < d.length; i += CHUNK) parts.push(d.slice(i, i + CHUNK)); if (!parts.length) parts.push('');",
    "        const start = sh.getLastRow() + 1;",
    "        const out = parts.map(function (p, i) { return [key, nr, now, i, p]; });",
    "        sh.getRange(start, 1, out.length, 5).setValues(out);",
    "        return _out({ ok: true, rev: nr, updatedAt: now, bytes: d.length, parts: parts.length });",
    "      }",
    "      return _out({ ok: false, message: '알 수 없는 요청입니다' });",
    "    } finally { lock2.releaseLock(); }",
    "  } catch (err) { return _out({ ok: false, message: String((err && err.message) || err) }); }",
    "}",
    "",
    "/* v3: 코드 없이 가입 신청 → 인도자 승인 흐름",
    "   - reqPut  : 신청서 저장 { id, name, salt, hash, at } — 비밀번호(원문)는 절대 오지 않음(기기에서 만든 소금·해시만)",
    "   - reqList : 승인 대기 목록 (팀 코드 확인: team:<코드> 문서가 시트에 있어야 응답)",
    "   - reqGet  : 신청 결과 확인 { id } → pending | active(역할·팀 코드) | rejected",
    "   - reqRes  : 승인/거절 { teamCode, id, status, role } — 승인 시에만 팀 코드를 돌려줌 */",
    "function _requestAction(action, body) {",
    "  if (action === 'ping') return { ok: true, app: 'praise-conti', version: 3 };",
    "  const sh = _reqSheet();",
    "  const data = sh.getDataRange().getValues();",
    "  const findRow = function (id) {",
    "    for (let i = 1; i < data.length; i++) if (String(data[i][0]) === id) return i;",
    "    return -1;",
    "  };",
    "  if (action === 'reqPut') {",
    "    const id = String(body.id || '').slice(0, 48).replace(/[^A-Za-z0-9_\\-]/g, '');",
    "    const name = String(body.name || '').trim().slice(0, 40);",
    "    const salt = String(body.salt || '').slice(0, 64);",
    "    const hash = String(body.hash || '').slice(0, 128);",
    "    const at = Number(body.at) || Date.now();",
    "    if (!id || !name || !salt || !hash) return { ok: false, message: '신청서 정보가 빠졌습니다' };",
    "    const r = findRow(id);",
    "    if (r > 0) {",
    "      const st = String(data[r][5] || 'pending');",
    "      return { ok: true, status: st, role: String(data[r][6] || ''), teamCode: st === 'active' ? String(data[r][7] || '') : '' };",
    "    }",
    "    let pending = 0;",
    "    for (let i = 1; i < data.length; i++) if (String(data[i][5] || '') === 'pending') pending++;",
    "    if (pending >= MAX_PENDING) return { ok: false, message: '대기 신청이 너무 많습니다 — 인도자에게 직접 문의해 주세요' };",
    "    sh.appendRow([id, name, salt, hash, at, 'pending', '', '']);",
    "    return { ok: true, status: 'pending' };",
    "  }",
    "  if (action === 'reqList') {",
    "    const teamCode = String(body.teamCode || '').toUpperCase();",
    "    const sh2 = _sheet();",
    "    if (!_teamExists(sh2, teamCode)) return { ok: false, message: '팀 코드가 확인되지 않습니다 — 먼저 팀 동기화를 한 번 올려 주세요' };",
    "    const out = [];",
    "    for (let i = 1; i < data.length; i++) {",
    "      if (String(data[i][5] || '') !== 'pending') continue;",
    "      out.push({ id: String(data[i][0]), name: String(data[i][1]), salt: String(data[i][2]), hash: String(data[i][3]), at: Number(data[i][4]) || 0 });",
    "    }",
    "    return { ok: true, requests: out };",
    "  }",
    "  if (action === 'reqGet') {",
    "    const id = String(body.id || '');",
    "    const r = findRow(id);",
    "    if (r < 0) return { ok: true, status: 'none' };",
    "    const st = String(data[r][5] || 'pending');",
    "    return { ok: true, status: st, role: String(data[r][6] || ''), teamCode: st === 'active' ? String(data[r][7] || '') : '' };",
    "  }",
    "  if (action === 'reqRes') {",
    "    const teamCode = String(body.teamCode || '').toUpperCase();",
    "    if (!_teamExists(_sheet(), teamCode)) return { ok: false, message: '팀 코드가 확인되지 않습니다' };",
    "    const id = String(body.id || '');",
    "    const r = findRow(id);",
    "    if (r < 0) return { ok: false, message: '신청서를 찾을 수 없습니다' };",
    "    const st = (body.status === 'active') ? 'active' : 'rejected';",
    "    const role = st === 'active' ? String(body.role || 'user') : '';",
    "    sh.getRange(r + 1, 6, 1, 3).setValues([[st, role, st === 'active' ? teamCode : '']]);",
    "    return { ok: true, status: st, role: role };",
    "  }",
    "  return { ok: false, message: '알 수 없는 요청입니다' };",
    "}"
  ].join('\n');

  /* phs76041@gmail.com 계정에 배포해 둔 실제 웹 앱(/exec) 주소 — 입력칸이 비어 있으면 기본값으로 채워 둔다.
     공용 동기화 암호는 앱에 넣지 않으므로, 암호를 직접 넣기 전까지는 꺼져 있다(configured() = url && key, auto 기본 false). */
  const DEFAULT_URL = 'https://script.google.com/macros/s/AKfycbw6GlBNSwCRxG-ApGPXN2pxP0lR39N6AOBIfUyABoQ1VNt9ADXuGb8oD4hqk4faAPTqog/exec';

  let cfg = { url: DEFAULT_URL, key: '', auto: false, withImages: true, rev: 0, lastAt: 0, pushedAt: 0, lastHash: '' };
  let busy = false, timer = null, status = 'idle', autoHold = 0;   /* v2.0.3: autoHold>0 이면 자동 동기화가 잠시 멈춘다(수동 확인창) */
  /* v1.2.0: 암호별 CryptoKey 메모리 캐시 (PBKDF2 12만 회 반복 방지) + 진단 카운터 */
  const keyCacheMap = new Map();
  const stats = { deriveCount: 0, encCount: 0, decCount: 0, skipCount: 0, pushCount: 0 };
  const POLL_MS = 20000;
  const AUTO_DEBOUNCE_MS = 3000;

  function loadCfg() { try { const raw = localStorage.getItem(PC.SYNC_KEY); if (raw) cfg = Object.assign(cfg, JSON.parse(raw)); } catch (e) { } if (!cfg.url) cfg.url = DEFAULT_URL; }
  function saveCfg() { try { localStorage.setItem(PC.SYNC_KEY, JSON.stringify(cfg)); } catch (e) { } }
  function configured() { return !!(cfg.url && cfg.key); }
  function haveCrypto() { return !!(window.crypto && crypto.subtle && window.TextEncoder); }

  /* base64 helpers (큰 이미지도 안전하게 청크 변환) */
  function b64(bytes) { let bin = ''; const CH = 0x8000; for (let i = 0; i < bytes.length; i += CH) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH)); return btoa(bin); }
  function unb64(s) { const bin = atob(s); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }
  const te = new TextEncoder(), td = new TextDecoder();

  function deriveKey(pw, quiet) {
    const k = String(pw || '');
    if (keyCacheMap.has(k)) return keyCacheMap.get(k);
    const p = crypto.subtle.importKey('raw', te.encode(k), 'PBKDF2', false, ['deriveKey']).then(base =>
      crypto.subtle.deriveKey({ name: 'PBKDF2', salt: te.encode('praise-conti-sync-v1'), iterations: 120000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
    ).then(key => { if (!quiet) stats.deriveCount++; return key; }).catch(err => { keyCacheMap.delete(k); throw err; });
    keyCacheMap.set(k, p);
    return p;
  }
  function encrypt(text, pw, quiet) {
    return deriveKey(pw, quiet).then(key => { const iv = crypto.getRandomValues(new Uint8Array(12)); return crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, te.encode(text)).then(ct => { if (!quiet) stats.encCount++; return 'enc1:' + b64(iv) + '.' + b64(new Uint8Array(ct)); }); });
  }
  function decrypt(data, pw, quiet) {
    return deriveKey(pw, quiet).then(key => {
      const s = String(data || ''); if (s.indexOf('enc1:') !== 0) throw new Error('암호문 형식이 아니에요');
      const parts = s.slice(5).split('.'); return crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(parts[0]) }, key, unb64(parts[1] || '')).then(buf => { if (!quiet) stats.decCount++; return td.decode(buf); });
    });
  }
  /* v1.2.0: 같은 내용 중복 업로드 스킵용 빠른 해시 (큰 문자열도 표본만 훑어 오래 걸리지 않음) */
  function quickHash(s) {
    const str = String(s || '');
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i += 61) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    h ^= str.length; h = Math.imul(h, 16777619) >>> 0;
    const tail = str.slice(-2048);
    for (let i = 0; i < tail.length; i += 7) { h ^= tail.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return (h >>> 0).toString(36) + ':' + str.length.toString(36);
  }

  /* pako 압축 포장 (앞 z = 압축, 없으면 평문 JSON). 악보 이미지 포함 옵션이 켜져 있으면 images 도 함께 담는다
     v1.2.0: 내용 해시(updatedAt 제외)도 같이 돌려줘 같은 내용이면 다시 올리지 않는다 */
  async function packDoc() {
    const doc = JSON.parse(JSON.stringify(PC.state)); doc.updatedAt = PC.state.updatedAt || u.now();
    delete doc.isSampleOnly;   /* v2.0.3: 샘플 표시는 기기 로컬 전용 — 백업에는 넣지 않는다 */
    const payload = { doc };
    if (cfg.withImages) {
      const imgs = {};
      for (const s of (doc.songs || [])) for (const sh of (s.sheets || [])) {
        if (!sh || !sh.id || imgs[sh.id]) continue;
        try { const d = await PC.blobs.get(sh.id); if (d) imgs[sh.id] = d; } catch (e) { }
      }
      if (Object.keys(imgs).length) payload.imgs = imgs;
    }
    const json = JSON.stringify(payload);
    const hash = quickHash(json.replace(/"updatedAt":\d+/g, ''));
    try { const comp = pako.deflateRaw(json, { level: 6 }); return { enc: 'z' + b64(comp), hash }; } catch (e) { return { enc: json, hash }; }
  }
  function unpackDoc(txt) {
    const s = String(txt || '');
    if (s.charAt(0) === 'z') return JSON.parse(pako.inflateRaw(unb64(s.slice(1)), { to: 'string' }));
    return JSON.parse(s);
  }
  function sanitizeDoc(d) {
    if (!d || typeof d !== 'object') return null;
    const out = PC.defaultState();
    out.songs = Array.isArray(d.songs) ? d.songs : []; out.contis = Array.isArray(d.contis) ? d.contis : [];
    out.settings = Object.assign(PC.defaultSettings(), d.settings || {});
    out.updatedAt = Number(d.updatedAt) || u.now(); out.createdAt = Number(d.createdAt) || u.now();
    out.isSampleOnly = false;   /* 시트에서 받은 자료는 항상 '실제 자료' */
    /* v2.0.0: 팀 계정·팀 정보도 함께 살린다 (팀 동기화·참여코드 문서에 들어 있음) */
    out.accounts = Array.isArray(d.accounts) ? d.accounts.map(function (a) {
      a = a || {};
      a.id = a.id || u.uid('acc'); a.name = String(a.name || '').trim(); a.nameKey = a.nameKey || a.name.toLowerCase();
      a.role = (a.role === 'admin' || a.role === 'leader' || a.role === 'team' || a.role === 'user') ? a.role : 'user';
      a.status = (a.status === 'active' || a.status === 'pending' || a.status === 'rejected') ? a.status : 'active';
      a.createdAt = a.createdAt || u.now();
      return a;
    }) : [];
    out.team = (d.team && typeof d.team === 'object' && d.team.code) ? d.team : null;
    out.songs.forEach(PC.normSong); out.contis.forEach(PC.normConti);
    return out;
  }

  function setStatus(kind) {
    status = kind;
    const dots = $$('.sync-dot');
    dots.forEach(dot => {
      dot.hidden = !configured();
      dot.className = 'sync-dot' + (kind === 'ok' ? ' ok' : (kind === 'syncing' || kind === 'connecting' ? ' syncing' : (kind === 'err' || kind === 'offline' ? ' err' : '')));
      dot.title = '구글 시트 동기화' + (kind === 'ok' ? ' · 연결됨' : (kind === 'err' || kind === 'offline' ? ' · 연결 문제' : (kind === 'syncing' ? ' · 동기화 중' : '')));
    });
    const st = $('#syStatus');
    if (!st) return;
    if (!configured()) { st.textContent = '꺼져 있음 — 공용 동기화 암호를 넣고 아래 버튼을 누르면 켜져요 (기본 꺼짐)'; return; }
    let last = '';
    if (cfg.lastAt) { const d = new Date(cfg.lastAt); last = ' · 마지막 ' + u.pad2(d.getHours()) + ':' + u.pad2(d.getMinutes()); }
    st.textContent = (kind === 'ok' ? '연결됨 ✓ · 자동 동기화 중' : kind === 'err' ? '연결 문제가 있어요 (나중에 다시 시도)' : kind === 'syncing' ? '동기화 중…' : kind === 'connecting' ? '연결 확인 중…' : '대기 중') + last;
  }

  async function applyDoc(doc, imgs, quiet) {
    if (imgs) for (const id in imgs) { try { await PC.blobs.put(id, imgs[id]); } catch (e) { } }
    try { PC.img.clear(); } catch (e) { }
    PC.state = doc; PC.saveState(true);
    cfg.pushedAt = PC.state.updatedAt; cfg.lastAt = Date.now(); cfg.lastHash = ''; saveCfg();
    PC.emit('restore');
    if (!quiet) PC.toast('구글 시트 자료로 맞췄어요', 'ok');
  }

  /* v2.0.3: 시트에서 원격 문서를 읽어 복호화만 한다 (busy 는 호출자가 관리).
     반환: { status:'ok', rdoc, imgs, updatedAt, songs, contis } | { status:'empty' } | { status:'decrypt-fail' } — 서버 오류는 throw */
  async function fetchRemote() {
    const res = await PC.plat.httpPost(cfg.url, { action: 'get', key: cfg.key });
    if (!res || !res.ok) throw new Error((res && res.message) || '동기화 서버 오류');
    cfg.rev = Number(res.rev || 0); cfg.lastAt = Date.now(); saveCfg();
    if (!res.data) return { status: 'empty' };
    let remote, rdoc;
    try { remote = unpackDoc(await decrypt(res.data, cfg.key)); rdoc = sanitizeDoc(remote && remote.doc); }
    catch (e) { return { status: 'decrypt-fail' }; }
    if (!rdoc) return { status: 'empty' };
    return { status: 'ok', rdoc: rdoc, imgs: remote && remote.imgs, updatedAt: Number(rdoc.updatedAt) || 0, songs: rdoc.songs.length, contis: rdoc.contis.length };
  }

  /* v2.0.3: 원격 문서를 이 기기에 적용할지 판단 — 샘플 새 기기 ← 실제 백업은 시각과 상관없이 복원(핵심 버그 수정),
     실제 자료 기기 ← 샘플뿐인 백업은 자동으로 덮어쓰지 않는다(확인 뒤 force 로만), 나머지는 최신 시각 기준. */
  function shouldAdoptRemote(rdoc) {
    if (!rdoc) return false;
    const localSample = PC.isSampleOnlyState(PC.state), remoteSample = PC.isSampleOnlyState(rdoc);
    const newer = Number(rdoc.updatedAt || 0) > Number(PC.state ? (PC.state.updatedAt || 0) : 0);
    return (localSample && !remoteSample) || (newer && (localSample || !remoteSample));
  }

  async function push(quiet, force, allowSame, opts) {
    opts = opts || {};
    if (!configured()) return false;
    if (!haveCrypto()) { if (!quiet) PC.toast('이 기기는 암호화를 지원하지 않아요', 'err'); return false; }
    if (busy) return false;
    busy = true; setStatus('syncing');
    try {
      /* v2.0.3 안전 가드: 샘플만 있는 새 기기는 시트의 기존 백업을 절대 덮어쓰지 않는다.
         시트에 실제 자료가 있으면 올리지 않고 그 자료를 먼저 복원한다 (opts.allowSample 은 빈 시트에 첫 백업을 올릴 때만). */
      if (!opts.allowSample && PC.isSampleOnlyState(PC.state)) {
        const rem = await fetchRemote();
        if (rem.status === 'decrypt-fail') {
          setStatus('ok'); busy = false;
          if (!quiet) PC.toast('암호가 달라 시트 자료를 확인할 수 없어요 — 덮어쓰지 않았어요', 'err', 3200);
          return false;
        }
        if (rem.status === 'ok' && !PC.isSampleOnlyState(rem.rdoc)) {
          await applyDoc(rem.rdoc, rem.imgs, true);
          setStatus('ok'); busy = false;
          if (!quiet) PC.toast('시트의 기존 백업을 먼저 복원했어요 — 곡 ' + rem.songs + '개 · 콘티 ' + rem.contis + '개 (샘플로 덮어쓰지 않았어요)', 'ok', 3400);
          return 'restored';
        }
        /* 시트가 비어 있거나 샘플뿐이면 이어서 올려도 안전 */
      }
      const packed = await packDoc();
      const enc = packed.enc;
      /* v1.2.0: 같은 내용이면 서버에 다시 올리지 않는다 (해시·revision 비교) */
      const h = packed.hash;
      if (!force && !allowSame && cfg.lastHash === h && Number(cfg.rev || 0) > 0) {
        stats.skipCount++; cfg.pushedAt = PC.state.updatedAt || cfg.pushedAt; saveCfg(); setStatus('ok');
        if (!quiet) PC.toast('이미 최신 자료예요 (다시 올리지 않았어요)');
        busy = false; return 'skip';
      }
      const data = await encrypt(enc, cfg.key);
      const body = { action: 'push', key: cfg.key, data, rev: Number(cfg.rev || 0) }; if (force) body.force = true;
      const res = await PC.plat.httpPost(cfg.url, body);
      if (res && res.ok) {
        cfg.rev = Number(res.rev || cfg.rev + 1); cfg.lastAt = Date.now(); cfg.pushedAt = PC.state.updatedAt || Date.now(); cfg.lastHash = h; saveCfg(); setStatus('ok'); stats.pushCount++;
        if (!quiet) PC.toast('☁️ 구글 시트에 올렸어요', 'ok');
        busy = false; return true;
      }
      if (res && res.conflict && res.data) {
        const remote = unpackDoc(await decrypt(res.data, cfg.key));
        cfg.rev = Number(res.rev || 0); saveCfg();
        const rdoc = sanitizeDoc(remote && remote.doc);
        if (rdoc && (rdoc.updatedAt > PC.state.updatedAt || PC.isSampleOnlyState(PC.state))) {
          await applyDoc(rdoc, remote.imgs, quiet); busy = false;
          if (!quiet) PC.toast('다른 기기의 최신 자료를 받았어요', 'ok');
          return true;
        }
        busy = false; return await push(quiet, true);
      }
      throw new Error((res && res.message) || '올리지 못했어요');
    } catch (e) { setStatus('err'); busy = false; if (!quiet) PC.toast('동기화하지 못했어요: ' + (e.message || e), 'err'); return false; }
  }

  /* v2.0.3: 시트에서 받기.
     - 시트에 복호화 가능한 문서가 있고 (원격이 더 최신) 또는 (이 기기가 샘플 상태) → 즉시 복원
     - 이 기기의 실제 자료가 더 최신 → opts.force 가 아니면 아무것도 바꾸지 않고 'newer-local'(원격 정보 포함) 반환
     opts.detail: 결과를 { status: 'restored' | 'newer-local' | 'empty' | 'decrypt-fail' | 'no-key' | 'no-crypto' | 'busy' | 'error', ... } 로 돌려준다 */
  async function pull(quiet, opts) {
    opts = opts || {};
    const detail = !!opts.detail;
    if (!configured()) return detail ? { status: 'no-key' } : false;
    if (!haveCrypto()) return detail ? { status: 'no-crypto' } : false;
    if (busy) return detail ? { status: 'busy' } : false;
    busy = true; setStatus('syncing');
    try {
      const rem = await fetchRemote();
      if (rem.status === 'empty') { setStatus('ok'); busy = false; return detail ? { status: 'empty' } : false; }
      if (rem.status === 'decrypt-fail') {
        setStatus('ok'); busy = false;
        if (detail) return { status: 'decrypt-fail' };
        if (!quiet) PC.toast('암호가 달라 복호화할 수 없어요', 'err', 3000);
        return false;
      }
      const localSample = PC.isSampleOnlyState(PC.state);
      const remoteSample = PC.isSampleOnlyState(rem.rdoc);
      const newer = rem.updatedAt > (PC.state ? (PC.state.updatedAt || 0) : 0);
      const info = { updatedAt: rem.updatedAt, songs: rem.songs, contis: rem.contis, remoteSample: remoteSample };
      /* v2.0.3: 샘플 새 기기 ← 실제 백업은 시각과 상관없이 복원(핵심 버그 수정).
         반대로 실제 자료가 있는 기기 ← 샘플뿐인 백업은 자동으로 덮어쓰지 않는다(확인 뒤 force 로만). */
      const shouldApply = !!opts.force || shouldAdoptRemote(rem.rdoc);
      if (shouldApply) {
        const forcedBack = !!opts.force && !newer && !(localSample && !remoteSample);
        await applyDoc(rem.rdoc, rem.imgs, true);
        setStatus('ok'); busy = false;
        if (!quiet) PC.toast(forcedBack
          ? ('시트 백업으로 되돌려 복원했어요 — 곡 ' + rem.songs + '개 · 콘티 ' + rem.contis + '개')
          : ('시트에서 곡 ' + rem.songs + '개 · 콘티 ' + rem.contis + '개를 복원했어요'), 'ok', 3400);
        return detail ? Object.assign({ status: 'restored', wasSample: localSample, forced: forcedBack }, info) : true;
      }
      setStatus('ok'); busy = false;
      if (detail) return Object.assign({ status: 'newer-local' }, info);
      if (!quiet) PC.toast('이 기기의 자료가 시트 백업보다 최신이에요', 'ok', 3000);
      return false;
    } catch (e) {
      setStatus('err'); busy = false;
      if (detail) return { status: 'error', message: String((e && e.message) || e) };
      if (!quiet) PC.toast('내려받지 못했어요: ' + (e.message || e), 'err');
      return false;
    }
  }

  /* ══════════════════════ v2.0.0: 범용 암호문 채널 (팀 동기화 · 참여코드 조회) ══════════════════════
     같은 /exec · 같은 시트에 key 별로 암호문을 저장한다.
       team:<팀코드>   → 팀 문서 (암호 = 팀 코드)
       code:<참여코드> → 콘티 공유 문서 (암호 = 6자리 참여코드)
     서버(Code.gs v2/v3 모두)는 key 별로 enc1:… 암호문을 그대로 저장해 주므로 **v3 로 다시 배포하지 않아도** 이 채널은 동작한다.
     (v3 전용: reqPut/reqList/reqGet/reqRes — 코드 없이 가입 신청·승인) */
  const KV_META_KEY = 'praise_conti_kvrev_v1';
  let kvMeta = {};
  function loadKvMeta() { try { const raw = localStorage.getItem(KV_META_KEY); if (raw) kvMeta = JSON.parse(raw) || {}; } catch (e) { kvMeta = {}; } }
  function saveKvMeta() { try { localStorage.setItem(KV_META_KEY, JSON.stringify(kvMeta)); } catch (e) { } }
  function baseUrl() { return String(cfg.url || DEFAULT_URL); }

  /* v2.0.1: kv 채널 전용 POST — APK 는 비동기 브리지(httpPostAsync)로 UI 멈춤 없이, 없으면 httpPost 그대로 */
  function kvPost(body, ms) {
    if (PC.plat.httpPostAsync) return PC.plat.httpPostAsync(baseUrl(), body, ms || 25000);
    return PC.plat.httpPost(baseUrl(), body, ms);
  }

  async function kvGet(key, password, opts) {
    if (!haveCrypto()) throw new Error('이 기기는 암호화를 지원하지 않아요');
    const quiet = !!(opts && opts.meta);   /* v2.0.2: meta:team 공개 상수 열쇠 — 동기화 진단 카운터(stats)에는 넣지 않는다 */
    const res = await kvPost({ action: 'get', key: String(key) }, (opts && opts.ms) || 0);
    if (!res || !res.ok) throw new Error((res && res.message) || '동기화 서버 응답 오류');
    kvMeta[key] = { rev: Number(res.rev || 0), updatedAt: Number(res.updatedAt || 0) }; saveKvMeta();
    if (!res.data) return null;
    let payload = null;
    try { payload = unpackDoc(await decrypt(res.data, password, quiet)); } catch (e) { payload = null; }
    if (payload === null) return null;   /* 다른 종류의 코드로 암호화된 칸이거나 열쇠가 다름 → 없음 */
    return { rev: Number(res.rev || 0), updatedAt: Number(res.updatedAt || 0), payload: payload };
  }

  /* opts.force: 충돌해도 덮어쓰기 · opts.onConflict(remotePayload, rev) → 'abort'면 중단(최신 원격을 받아 적용한 경우) */
  async function kvPush(key, password, payload, opts) {
    opts = opts || {};
    if (!haveCrypto()) throw new Error('이 기기는 암호화를 지원하지 않아요');
    const quiet = !!opts.meta;
    const json = JSON.stringify(payload);
    let comp; try { comp = 'z' + b64(pako.deflateRaw(json, { level: 5 })); } catch (e) { comp = json; }
    const data = await encrypt(comp, password, quiet);
    let rev = (kvMeta[key] && Number(kvMeta[key].rev)) || 0;
    const send = function (force) {
      const body = { action: 'push', key: String(key), data: data, rev: rev };
      if (force) body.force = true;
      return kvPost(body, opts.ms || 0);
    };
    let res = await send(!!opts.force);
    if (res && res.ok) { kvMeta[key] = { rev: Number(res.rev || rev + 1), updatedAt: Date.now() }; saveKvMeta(); return { ok: true, rev: kvMeta[key].rev }; }
    if (res && res.conflict) {
      kvMeta[key] = { rev: Number(res.rev || 0), updatedAt: Number(res.updatedAt || 0) }; saveKvMeta();
      let remote = null;
      if (res.data) { try { remote = unpackDoc(await decrypt(res.data, password, quiet)); } catch (e) { remote = null; } }
      if (opts.onConflict) { const verdict = await opts.onConflict(remote, Number(res.rev || 0)); if (verdict === 'abort') return { ok: false, conflict: true, remote: remote }; }
      res = await send(true);
      if (res && res.ok) { kvMeta[key] = { rev: Number(res.rev || 0), updatedAt: Date.now() }; saveKvMeta(); return { ok: true, rev: kvMeta[key].rev }; }
    }
    throw new Error((res && res.message) || '저장하지 못했어요');
  }

  /* v3 서버 동작(가입 신청·승인). v2 서버면 {ok:false} 가 온다 — 호출 쪽에서 안전하게 실패 처리 */
  function serverAction(body) { return PC.plat.httpPost(baseUrl(), body); }

  async function packPayload() {
    const packed = await packDoc();
    return { payload: unpackDoc(packed.enc), hash: packed.hash };
  }

  function dirty() { return PC.state && (PC.state.updatedAt || 0) > (cfg.pushedAt || 0); }
  function scheduleAuto(ms) { clearTimeout(sync._t); sync._t = setTimeout(function () { autoTick(); }, ms); }
  async function autoTick() {
    if (!configured() || !cfg.auto) return;
    if (busy) { scheduleAuto(1500); return; }
    if (autoHold > 0) { scheduleAuto(1500); return; }   /* v2.0.3: 수동 확인창(지금 받기) 중에는 자동으로 올리지 않는다 */
    /* v2.0.3: 샘플(빈) 새 기기 상태에서는 시트로 절대 먼저 올리지 않는다 — 시트에 기존 백업이 있으면 받아서 복원하고,
       시트가 정말 비어 있을 때만(dirty 면) 샘플을 첫 백업으로 올린다. */
    if (PC.isSampleOnlyState(PC.state)) {
      const r = await pull(true, { detail: true });
      if (r && r.status === 'empty' && dirty()) await push(true, false, false, { allowSample: true });
      return;
    }
    if (dirty()) { await push(true, false); }
    else { const got = await pull(true); if (!got && dirty()) await push(true, false); }
  }
  function startTimer() { if (timer) clearInterval(timer); timer = null; if (cfg.auto && configured()) timer = setInterval(autoTick, POLL_MS); }

  const sync = PC.sync = {
    configured, get cfg() { return cfg; }, defaultUrl: DEFAULT_URL, stats,
    kvGet, kvPush, serverAction, packPayload, quickHash, sanitizeDoc: sanitizeDoc, baseUrl: baseUrl,
    shouldAdoptRemote: shouldAdoptRemote,
    saveSetup(url, key, auto) {
      const u0 = String(url || '').trim() || DEFAULT_URL, k0 = String(key || '').trim();
      if (cfg.url !== u0 || cfg.key !== k0) { cfg.rev = 0; cfg.pushedAt = 0; cfg.lastHash = ''; }
      cfg.url = u0; cfg.key = k0; if (auto !== undefined) cfg.auto = !!auto;
      saveCfg(); startTimer(); setStatus(configured() ? 'ok' : 'idle');
      if (cfg.auto && configured()) setTimeout(autoTick, 400);
    },
    setWithImages(v) { cfg.withImages = !!v; saveCfg(); },
    test() { if (!configured()) return Promise.reject(new Error('주소와 암호를 먼저 넣어 주세요')); return PC.plat.httpPost(cfg.url, { action: 'get', key: cfg.key }).then(res => { if (!res || !res.ok) throw new Error((res && res.message) || '서버 응답 오류'); setStatus('ok'); return res; }); },
    /* 3단계 버튼: 연결 테스트 → 자동 동기화 켜기 → (샘플이면 먼저 받기 복원 / 아니면 최신 받기·올리기) */
    async connectAndSync() {
      if (!configured()) throw new Error('웹 앱 주소와 동기화 암호를 먼저 넣어 주세요');
      setStatus('connecting');
      const res = await this.test();
      if (!cfg.auto) { cfg.auto = true; saveCfg(); startTimer(); }
      const hadRemote = !!(res && res.data);
      /* v2.0.3: 샘플(빈) 상태면 시트에 자료가 있는지 먼저 확인 → 있으면 무조건 복원 (샘플로 덮어쓰지 않는다) */
      const got = await pull(true, { detail: true });
      if (got && got.status === 'restored') {
        PC.toast('시트에서 곡 ' + got.songs + '개 · 콘티 ' + got.contis + '개를 복원했어요', 'ok', 3400);
        setStatus('ok');
        return true;
      }
      if (PC.isSampleOnlyState(PC.state)) {
        /* 새 시트(비어 있음)일 때만 샘플을 첫 백업으로 올려 둔다 — 기존 백업은 건드리지 않는다 */
        if (!hadRemote) await push(true, true, true, { allowSample: true });
        setStatus('ok');
        return true;
      }
      /* 사용자가 직접 누른 3단계 버튼 — 같은 내용이어도 한 번은 올려 시트를 확실히 맞춘다(allowSame) */
      if (dirty() || !hadRemote) await push(true, hadRemote ? false : true, true);
      setStatus('ok');
      return true;
    },
    push(quiet, force, allowSame, opts) { return push(!!quiet, !!force, !!allowSame, opts); },
    pull(quiet, opts) { return pull(quiet, opts); },
    autoTick,
    isSampleOnly: function () { return PC.isSampleOnlyState(PC.state); },
    /* v1.2.0: 저장 후 3초 디바운스 — 연달아 저장해도 마지막 한 번만 조용히 올린다 */
    onLocalSave() {
      if (cfg.auto && configured()) { scheduleAuto(AUTO_DEBOUNCE_MS); }
      /* v2.0.0: 로그인한 팀이 있으면 팀 코드로도 조용히 팀 동기화(3초 디바운스) */
      try { if (PC.team && PC.team.onLocalSave) PC.team.onLocalSave(); } catch (e) { }
    },
    init() {
      loadCfg(); loadKvMeta(); setStatus(configured() ? 'ok' : 'idle'); startTimer();
      if (cfg.auto && configured()) setTimeout(autoTick, 1500);
      document.addEventListener('visibilitychange', () => { if (!document.hidden && cfg.auto && configured()) autoTick(); });
      window.addEventListener('online', () => { if (cfg.auto && configured()) autoTick(); });
    },
    sectionHtml() {
      return '<div class="card" id="syncCard">' +
        '<div class="row" style="margin-bottom:4px"><b>☁️ 클라우드 동기화</b><span class="spacer"></span><span class="small muted">선택 · 조용히 자동</span></div>' +
        '<p class="fine" style="margin:0 0 10px">기기를 바꿔도 콘티·곡·송폼을 이어 주는 선택 기능이에요. 아래 <b>3단계</b>면 끝나요. 자료는 <b>기기에서 암호화(AES-GCM)</b>된 뒤 올라가고 시트에는 암호문만 보여요. <b>v2.0.0</b>부터는 <b>팀 계정·참여코드</b>가 같은 주소로 자동 동기화돼요(팀 동기화는 팀 코드로 암호화).</p>' +
        '<div class="sync-step" id="syStep1">' +
          '<div class="ss-head"><i>1</i><b>구글 시트 · Apps Script 준비</b></div>' +
          '<p class="fine" style="margin:0 0 8px">새 스프레드시트 → <b>확장 프로그램 → Apps Script</b> → 아래 코드를 붙여넣고 저장 → <b>배포 → 새 배포 → 웹 앱</b>(실행: 나 · 액세스: 모든 사용자) → 배포 → 주소(<b>/exec</b>) 복사</p>' +
          '<div class="grid2"><button type="button" class="btn sm primary" id="btnCodeCopy">📋 Code.gs 전체 복사</button>' +
          '<button type="button" class="btn sm ghost" id="btnAppsScript">Apps Script 열기 ↗</button></div>' +
          '<button type="button" class="btn sm ghost" id="btnSyncCode" style="margin-top:6px;width:100%">📄 Code.gs 미리 보기</button>' +
        '</div>' +
        '<div class="sync-step" id="syStep2">' +
          '<div class="ss-head"><i>2</i><b>웹 앱 주소와 동기화 암호 입력</b></div>' +
          '<label class="fld"><span>웹 앱 주소 (/exec)</span><input type="url" id="syUrl" placeholder="https://script.google.com/macros/s/…/exec" value="' + u.att(cfg.url || DEFAULT_URL) + '" autocomplete="off"></label>' +
          '<div class="row wrap" style="gap:6px;margin:-4px 0 10px"><button type="button" class="btn sm ghost" id="btnSyncUrlDefault">기본 주소 넣기</button><span class="fine" style="align-self:center">기본 주소가 이미 채워져 있어요 — 암호만 넣어도 바로 돼요</span></div>' +
          '<label class="fld"><span>공용 동기화 암호 (같은 팀과 같은 암호)</span><input type="text" id="syKey" placeholder="예: 찬양콘티2026" value="' + u.att(cfg.key) + '" autocomplete="off"></label>' +
          '<label class="switch-row"><span class="grow">저장할 때마다 자동 동기화<small class="sub2">알림 없이 조용히 — 화면 구석의 작은 상태 점만</small></span><input type="checkbox" id="syAuto"' + (cfg.auto ? ' checked' : '') + '></label>' +
          '<label class="switch-row"><span class="grow">악보 이미지도 함께 동기화<small class="sub2">기본 켜짐 · 사진이 많으면 구글 드라이브 용량을 더 써요(끄면 콘티·곡 정보만)</small></span><input type="checkbox" id="syWithImages"' + (cfg.withImages !== false ? ' checked' : '') + '></label>' +
        '</div>' +
        '<div class="sync-step" id="syStep3">' +
          '<div class="ss-head"><i>3</i><b>연결 확인하고 지금 동기화</b></div>' +
          '<button type="button" class="btn primary big" id="btnSyncGo">🔗 연결 테스트 및 지금 동기화</button>' +
          '<div class="row wrap" style="gap:6px;margin-top:8px"><button type="button" class="btn sm ghost" id="btnSyncSave">저장</button>' +
          '<button type="button" class="btn sm ghost" id="btnSyncTest">연결 테스트</button>' +
          '<button type="button" class="btn sm ghost" id="btnSyncPush">지금 올리기</button>' +
          '<button type="button" class="btn sm ghost" id="btnSyncPull">지금 받기</button></div>' +
          '<button type="button" class="btn sm ghost" id="btnSyncForcePull" style="margin-top:6px;width:100%">☁️ 시트 백업으로 강제 복원</button>' +
          '<p class="fine" style="margin:6px 0 0">새 기기에서 시트에 백업이 있으면 <b>지금 받기</b>만 눌러도 자동으로 복원돼요 — 샘플 상태는 시트의 기존 백업을 절대 덮어쓰지 않아요.</p>' +
          '<p class="m-status small muted" id="syStatus" aria-live="polite" style="margin:8px 0 0"></p>' +
        '</div>' +
        '</div>';
    },
    bind(root) {
      const sc = $('#syncCard', root); if (!sc) return;
      const say = t => { const el = document.getElementById('syStatus'); if (el) el.textContent = t; };
      const fields = () => ({ url: $('#syUrl', sc).value, key: $('#syKey', sc).value, auto: $('#syAuto', sc).checked });
      $('#btnCodeCopy', sc).onclick = () => { PC.plat.copy(CODE_GS); PC.toast('Code.gs(v3) 전체를 복사했어요 — Apps Script에 붙여넣고 새 버전으로 배포하세요', 'ok', 3000); };
      $('#btnAppsScript', sc).onclick = () => PC.plat.openUrl('https://script.google.com/home');
      $('#btnSyncUrlDefault', sc).onclick = () => { $('#syUrl', sc).value = DEFAULT_URL; PC.toast('기본 /exec 주소를 넣었어요 — 공용 동기화 암호를 넣고 3단계 버튼을 눌러 주세요', 'ok', 2600); };
      $('#btnSyncCode', sc).onclick = () => {
        PC.modal.show('<div class="m-head"><h2>📄 Code.gs (Apps Script v3)</h2><button type="button" class="m-x" data-close>✕</button></div>' +
          '<p class="fine" style="margin:0 0 8px">스프레드시트 → 확장 프로그램 → Apps Script → 붙여넣기 → 저장 → <b>배포 → 배포 관리 → 수정 → 새 버전</b> (같은 /exec 주소 그대로) · v3 는 v2 와 호환돼요.</p>' +
          '<pre class="codebox" id="codeGsText">' + u.esc(CODE_GS) + '</pre>' +
          '<div class="m-foot"><button type="button" class="btn primary" id="codeGsCopy">전체 복사</button></div>', { onMount(c) { $('#codeGsCopy', c).onclick = () => PC.plat.copy(CODE_GS); } });
      };
      $('#syWithImages', sc).onchange = () => { sync.setWithImages($('#syWithImages', sc).checked); PC.toast($('#syWithImages', sc).checked ? '악보 이미지도 함께 동기화해요' : '악보 이미지는 빼고 동기화해요'); };
      $('#btnSyncSave', sc).onclick = () => { const f = fields(); sync.saveSetup(f.url, f.key, f.auto); say(configured() ? '저장했어요 — ' + (cfg.auto ? '자동 동기화 켜짐' : '자동 꺼짐 (지금 올리기/받기로 수동)') : '꺼져 있음 — 공용 동기화 암호를 넣어 주세요'); PC.toast('동기화 설정을 저장했어요', 'ok'); };
      $('#btnSyncTest', sc).onclick = () => { const f = fields(); sync.saveSetup(f.url, f.key, f.auto); say('연결 확인 중…'); sync.test().then(() => say('연결됐어요 ✓')).catch(e => say('연결 실패: ' + (e.message || e))); };
      $('#btnSyncGo', sc).onclick = () => {
        const f = fields(); sync.saveSetup(f.url, f.key, false); $('#syAuto', sc).checked = true;
        say('연결 확인 중…');
        sync.connectAndSync().then(() => { say('연결됐어요 ✓ · 지금 동기화 완료 — 이제 저장할 때마다 조용히 자동으로 동기화해요'); PC.toast('구글 시트 동기화를 연결했어요 — 이제 자동으로 조용히 동기화해요', 'ok', 3200); })
          .catch(e => say('연결 실패: ' + (e.message || e)));
      };
      const fmtWhen = ts => { const d = new Date(Number(ts) || 0); return d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + u.pad2(d.getHours()) + ':' + u.pad2(d.getMinutes()); };
      /* v2.0.3: 수동 `지금 받기` — 샘플·오래된 로컬이면 즉시 복원, 로컬이 더 최신이면 백업 정보를 보여 주고
         확인 뒤 강제 복원(pull(false, { force:true })), 빈 시트·다른 암호는 원인별로 안내한다 */
      const runPull = async function () {
        const f = fields(); sync.saveSetup(f.url, f.key, f.auto);
        if (!configured()) { say('공용 동기화 암호를 먼저 넣어 주세요'); PC.toast('공용 동기화 암호를 먼저 넣어 주세요', 'err', 3000); return; }
        say('시트에서 받는 중…');
        const r = await sync.pull(false, { detail: true });
        if (r.status === 'restored') { PC.render(); say('시트에서 곡 ' + r.songs + '개 · 콘티 ' + r.contis + '개' + (r.forced ? '를 되돌려 복원했어요 ✓' : '를 복원했어요 ✓')); return; }
        if (r.status === 'no-key') { say('공용 동기화 암호를 먼저 넣어 주세요'); PC.toast('공용 동기화 암호를 먼저 넣어 주세요', 'err', 3000); return; }
        if (r.status === 'empty') { say('시트에 이 키의 자료가 없어요'); PC.toast('시트에 이 키의 자료가 없어요 — 암호를 확인해 주세요', 'err', 3200); return; }
        if (r.status === 'decrypt-fail') { say('암호가 달라 복호화할 수 없어요'); PC.toast('암호가 달라 복호화할 수 없어요', 'err', 3200); return; }
        if (r.status === 'error') { say('내려받지 못했어요: ' + r.message); PC.toast('내려받지 못했어요: ' + r.message, 'err', 3200); return; }
        if (r.status === 'newer-local') {
          say('이 기기의 자료가 시트 백업보다 최신이에요 — 시트 백업: ' + fmtWhen(r.updatedAt) + ' · 곡 ' + r.songs + '개 · 콘티 ' + r.contis + '개');
          autoHold++;
          let ok = false;
          try {
            ok = await PC.confirm('☁️ 시트 백업으로 되돌려 복원할까요?',
              '시트 백업: ' + fmtWhen(r.updatedAt) + ' · 곡 ' + r.songs + '개 · 콘티 ' + r.contis + '개\n\n' +
              '이 기기의 자료가 시트 백업보다 최신이에요 (이 기기: 곡 ' + (PC.state.songs || []).length + '개 · 콘티 ' + (PC.state.contis || []).length + '개).\n' +
              '복원하면 이 기기의 자료가 시트 백업 내용으로 바뀌어요.',
              '시트 백업으로 복원');
          } finally { autoHold = Math.max(0, autoHold - 1); }
          if (!ok) { say('취소했어요 — 이 기기의 자료를 그대로 둬요'); return; }
          say('시트 백업으로 되돌리는 중…');
          const r2 = await sync.pull(false, { detail: true, force: true });
          if (r2.status === 'restored') { PC.render(); say('시트 백업으로 되돌려 복원했어요 ✓ — 곡 ' + r2.songs + '개 · 콘티 ' + r2.contis + '개'); }
          else if (r2.status === 'error') say('복원하지 못했어요: ' + r2.message);
          else say('복원하지 못했어요');
          return;
        }
        say('받은 자료가 없어요');
      };
      $('#btnSyncPush', sc).onclick = () => {
        const f = fields(); sync.saveSetup(f.url, f.key, f.auto);
        if (!configured()) { say('공용 동기화 암호를 먼저 넣어 주세요'); PC.toast('공용 동기화 암호를 먼저 넣어 주세요', 'err', 3000); return; }
        say('시트에 올리는 중…');
        sync.push().then(r => {
          if (r === 'restored') say('시트의 기존 백업을 먼저 복원했어요 (샘플로 덮어쓰지 않음)');
          else if (r === 'skip') say('이미 최신 자료예요 (다시 올리지 않았어요)');
          else say(r ? '올렸어요 ✓' : '올리지 못했어요');
        });
      };
      $('#btnSyncPull', sc).onclick = () => { runPull(); };
      const fp = $('#btnSyncForcePull', sc); if (fp) fp.onclick = () => { runPull(); };
      setStatus(configured() ? (status === 'idle' ? 'ok' : status) : 'idle');
    },
    codeGs: CODE_GS
  };
})();
