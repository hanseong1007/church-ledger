/* ══════════════════════════════════════════════════════════════
   🎵 찬양콘티 — team.js (v2.0.3)
   팀 계정(이름=아이디 · SHA-256) · 4개 역할(관리자·인도자·찬양팀·사용자) · 가입 승인
   · 참여코드(팀 초대코드 / 콘티 참여코드) · 팀 동기화(같은 /exec · 팀 코드로 암호화) · 초대·앱 보내기
   · v2.0.2: 비밀이 아닌 팀 존재 표시(meta:team) — 새 기기가 처음 실행될 때 이미 관리자가 있는 팀이면
     '🛡️ 처음 시작 — 첫 관리자 만들기' 카드를 숨기고 로그인·참여코드·가입 신청만 보여 준다
   ══════════════════════════════════════════════════════════════ */
window.PC = window.PC || {};
PC.screens = PC.screens || {};
(function () {
  'use strict';
  const PC = window.PC, u = PC.util;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const screen = () => document.getElementById('screen');

  /* 배포 주소 — 초대 메시지에 그대로 담긴다 */
  const APK_URL = 'https://drive.google.com/file/d/1VaGOPUMuQYV-nKCfaFCsK3Oejdo3mNBc/view';
  const IOS_URL = 'https://deoksin-church.pages.dev/praise-conti/';

  /* ── v2.0.2: 비밀이 아닌 '팀 존재 표시'(meta:team) ──
     새 기기가 처음 실행될 때 "이미 관리자가 있는 팀인지"만 알아보고 첫 관리자 만들기 카드를 숨기기 위한 공개 표지예요.
     · 시트의 meta:team 칸에는 { exists:true, teamName, updatedAt } 만 담는다.
       비밀번호·비밀번호 해시·salt·팀 초대코드(teamCode)·콘티 참여코드(joinCode)·관리자 이름은 절대 넣지 않는다.
     · 서버(Code.gs)가 enc1: 암호문만 받으므로, 비밀이 아닌 이 표지는 앱에 박힌 공개 상수 열쇠(META_PW)로 감싼다
       (보안이 아니라 형식만 맞추는 읽기 전용 표지). 기존 get/push 규약만 쓰므로 Apps Script 재배포는 필요 없다. */
  const META_KEY = 'meta:team';
  const META_PW = 'praise-conti-team-meta-v1';
  const META_MS = 3800;                               /* 첫 실행 조회 타임아웃 — 오래 멈추지 않게 */
  const META_PUSH_KEY = 'praise_conti_team_meta_push_v1';   /* 이 기기에서 마지막으로 올린 표지 */
  let meta = { state: 'idle', teamName: '', at: 0, updatedAt: 0, exists: false };   /* state: idle | checking | exists | none | fail */

  const ROLE_ORDER = ['admin', 'leader', 'team', 'user'];
  const ROLE_META = {
    admin: { label: '관리자', emoji: '🛡️', desc: '전체 설정 · 역할 변경 · 인도자 지정 · 승인 · 모든 콘티 관리' },
    leader: { label: '인도자', emoji: '🎤', desc: '콘티 작성/수정 · 참여코드 발급 · 찬양팀/사용자 승인 · 예배 모드 인도' },
    team: { label: '찬양팀', emoji: '🎹', desc: '콘티 보기 · 예배 모드 참여 · 내 역할/필기/나눔 작성' },
    user: { label: '사용자', emoji: '👤', desc: '참여코드로 들어온 콘티 보기 · 예배 모드 혼자 보기' }
  };
  const ROLE_LABEL = function (r) { return (ROLE_META[r] || ROLE_META.user).label; };
  const ROLE_EMOJI = function (r) { return (ROLE_META[r] || ROLE_META.user).emoji; };

  function normName(s) { return String(s == null ? '' : s).trim().replace(/\s+/g, ''); }
  function nameKey(s) { return normName(s).toLowerCase(); }
  function validateName(nm) {
    if (!nm) return '이름을 넣어 주세요';
    if (!/^[가-힣A-Za-z0-9]{1,12}$/.test(nm)) return '이름은 한글·영문·숫자 1~12자로 (띄어쓰기 없이) 넣어 주세요';
    return '';
  }
  function validatePw(pw) {
    if (!pw) return '비밀번호를 넣어 주세요';
    if (String(pw).length < 4) return '비밀번호는 4자 이상으로 정해 주세요';
    if (String(pw).length > 64) return '비밀번호가 너무 길어요 (64자 이하)';
    return '';
  }

  /* ── SHA-256 (기기 안에서만 — 비밀번호 원문은 저장하지도, 어디로 보내지도 않는다) ── */
  const K256 = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
  function sha256Hex(str) {
    const data = new TextEncoder().encode(String(str));
    const l = data.length, bitLen = l * 8;
    const tot = l + 9 + ((64 - ((l + 9) % 64)) % 64);
    const msg = new Uint8Array(tot); msg.set(data); msg[l] = 0x80;
    msg[tot - 4] = (bitLen >>> 24) & 255; msg[tot - 3] = (bitLen >>> 16) & 255; msg[tot - 2] = (bitLen >>> 8) & 255; msg[tot - 1] = bitLen & 255;
    const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    const W = new Uint32Array(64);
    for (let off = 0; off < tot; off += 64) {
      for (let i = 0; i < 16; i++) W[i] = ((msg[off + i * 4] << 24) | (msg[off + i * 4 + 1] << 16) | (msg[off + i * 4 + 2] << 8) | msg[off + i * 4 + 3]) >>> 0;
      for (let i = 16; i < 64; i++) {
        const w15 = W[i - 15], w2 = W[i - 2];
        const s0 = ((w15 >>> 7) | (w15 << 25)) ^ ((w15 >>> 18) | (w15 << 14)) ^ (w15 >>> 3);
        const s1 = ((w2 >>> 17) | (w2 << 15)) ^ ((w2 >>> 19) | (w2 << 13)) ^ (w2 >>> 10);
        W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
      }
      let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (let i = 0; i < 64; i++) {
        const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + K256[i] + W[i]) >>> 0;
        const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    let out = '';
    for (let i = 0; i < 8; i++) out += ('00000000' + H[i].toString(16)).slice(-8);
    return out;
  }
  function newSalt() {
    let s = '';
    try { const b = new Uint8Array(16); crypto.getRandomValues(b); for (let i = 0; i < b.length; i++) s += ('0' + b[i].toString(16)).slice(-2); }
    catch (e) { for (let i = 0; i < 32; i++) s += '0123456789abcdef'.charAt(Math.floor(Math.random() * 16)); }
    return s;
  }
  function passHash(name, password, salt) { return sha256Hex(String(salt) + '|' + nameKey(name) + '|' + String(password)); }

  /* ── 세션(이 기기에 로그인한 계정 — state 와 분리해 동기화로 로그아웃되지 않는다) ── */
  function readSession() { try { const raw = localStorage.getItem(PC.SESSION_KEY); if (!raw) return null; const s = JSON.parse(raw); return (s && s.id) ? s : null; } catch (e) { return null; } }
  function writeSession(acc) { try { if (acc) localStorage.setItem(PC.SESSION_KEY, JSON.stringify({ id: acc.id, at: u.now() })); else localStorage.removeItem(PC.SESSION_KEY); } catch (e) { } }
  function pendingId() { try { return localStorage.getItem(PC.PENDING_KEY) || ''; } catch (e) { return ''; } }
  function setPendingId(id) { try { if (id) localStorage.setItem(PC.PENDING_KEY, id); else localStorage.removeItem(PC.PENDING_KEY); } catch (e) { } }
  function clearPending() { setPendingId(''); }

  function accounts() { return (PC.state && Array.isArray(PC.state.accounts)) ? PC.state.accounts : []; }
  function findAccount(id) { return accounts().find(function (a) { return a.id === id; }) || null; }
  function findByNameKey(k) { return accounts().find(function (a) { return a.nameKey === k; }) || null; }
  function me() { const s = readSession(); if (!s) return null; const a = findAccount(s.id); return (a && a.status === 'active') ? a : null; }
  function loggedIn() { return !!me(); }
  function teamInfo() { return (PC.state && PC.state.team && PC.state.team.code) ? PC.state.team : null; }
  function teamCodeStr() { const t = teamInfo(); return t ? String(t.code) : ''; }
  function teamNameStr() { const t = teamInfo(); return String((t && t.name) || (PC.state && PC.state.settings && PC.state.settings.teamName) || '덕신'); }

  /* ── v2.0.2: 팀 존재 표시(meta:team) 조회·등록 ── */
  function hasAdminAccountLocal() { return accounts().some(function (a) { return a.role === 'admin' && a.status === 'active'; }); }
  function hasAnyActiveLocal() { return accounts().some(function (a) { return a.status === 'active'; }); }
  function isLoginRoute() { return !!(PC.ui && PC.ui.route && PC.ui.route.name === 'login' && !loggedIn()); }
  function metaOnline() { return !(typeof navigator !== 'undefined' && navigator.onLine === false); }
  function loadMetaPush() { try { const raw = localStorage.getItem(META_PUSH_KEY); return raw ? (JSON.parse(raw) || null) : null; } catch (e) { return null; } }
  function saveMetaPush(rec) { try { localStorage.setItem(META_PUSH_KEY, JSON.stringify(rec || {})); } catch (e) { } }
  function parseMetaPayload(p) {
    if (!p || typeof p !== 'object' || p.exists !== true) return null;
    const tn = String(p.teamName == null ? '' : p.teamName).trim().slice(0, 20);
    return { exists: true, teamName: tn || '우리 팀', updatedAt: Number(p.updatedAt) || 0 };
  }
  /* 새 기기 첫 실행 — meta:team 조회 (짧은 타임아웃 · APK 는 httpPostAsync, 브라우저는 fetch) */
  async function lookupTeamMeta(opts) {
    opts = opts || {};
    if (!metaOnline() || !PC.sync || !PC.sync.kvGet) { meta = { state: 'fail', teamName: '', at: Date.now(), updatedAt: 0, exists: false }; return meta; }
    meta.state = 'checking'; meta.at = Date.now();
    try {
      const got = await PC.sync.kvGet(META_KEY, META_PW, { ms: opts.ms || META_MS, meta: true });
      const pm = (got && got.payload) ? parseMetaPayload(got.payload) : null;
      if (pm) meta = { state: 'exists', teamName: pm.teamName, at: Date.now(), updatedAt: pm.updatedAt, exists: true };
      else meta = { state: 'none', teamName: '', at: Date.now(), updatedAt: 0, exists: false };
    } catch (e) {
      meta = { state: 'fail', teamName: '', at: Date.now(), updatedAt: 0, exists: false };
    }
    return meta;
  }
  /* 비밀이 아닌 최소 정보만 — 이 함수가 meta:team 에 쓰는 유일한 내용이다 */
  function teamMetaPayload() {
    return { exists: true, teamName: teamNameStr().trim().slice(0, 20) || '덕신', updatedAt: u.now() };
  }
  async function pushTeamMeta(opts) {
    opts = opts || {};
    if (!teamInfo() || !PC.sync || !PC.sync.kvPush) return false;
    try {
      await PC.sync.kvPush(META_KEY, META_PW, teamMetaPayload(), { force: true, ms: opts.ms || 4500, meta: true });
      saveMetaPush({ teamName: teamNameStr(), code: teamCodeStr(), at: Date.now() });
      meta = { state: 'exists', teamName: teamNameStr(), at: Date.now(), updatedAt: u.now(), exists: true };
      return true;
    } catch (e) { return false; }
  }
  /* 관리자 기기(로컬에 admin 계정) — 시트의 meta:team 이 없거나 팀명이 다르면 조용히 올려 둔다 (v2.0.0/v2.0.1 마이그레이션) */
  let metaEnsuring = false;
  async function ensureTeamMeta(force) {
    if (!teamInfo() || !hasAdminAccountLocal()) return false;
    if (!metaOnline() || !PC.sync || !PC.sync.kvGet || !PC.sync.kvPush) return false;
    if (metaEnsuring) return false;
    const tn = teamNameStr(), tc = teamCodeStr();
    const rec = loadMetaPush();
    if (!force && rec && rec.teamName === tn && rec.code === tc) return false;
    metaEnsuring = true;
    try {
      let needPush = true;
      try {
        const got = await PC.sync.kvGet(META_KEY, META_PW, { ms: 4000, meta: true });
        const pm = (got && got.payload) ? parseMetaPayload(got.payload) : null;
        if (pm && pm.teamName === tn) needPush = false;
      } catch (e) { return false; }
      if (needPush) return await pushTeamMeta({ ms: 4500 });
      saveMetaPush({ teamName: tn, code: tc, at: Date.now() });
      return false;
    } finally { metaEnsuring = false; }
  }
  /* 앱 시작 — 새 기기면 바로 조회(로그인 화면의 '첫 관리자 만들기' 표시를 정한다), 관리자 기기면 조용히 마이그레이션 */
  function bootTeamMeta() {
    if (loggedIn() || hasAnyActiveLocal()) {
      if (hasAdminAccountLocal() && teamInfo()) setTimeout(function () { ensureTeamMeta(false).catch(function () { }); }, 500);
      return;
    }
    lookupTeamMeta().then(function () { if (isLoginRoute()) PC.render(); }).catch(function () { if (isLoginRoute()) PC.render(); });
  }

  /* ── 권한 ── */
  function can(action) {
    const a = me(); if (!a) return false;
    const r = a.role;
    if (r === 'admin') return true;
    if (action === 'role' || action === 'teamSettings') return false;                 /* 역할 변경·팀 설정은 관리자만 */
    if (action === 'edit' || action === 'approve' || action === 'invite' || action === 'lead' || action === 'settings' || action === 'contiCode') return r === 'leader';
    if (action === 'contribute') return r === 'leader' || r === 'team';               /* 역할·필기·나눔 작성 */
    return true;                                                                       /* 보기 */
  }

  /* ── 참여코드 ── */
  function ensureJoinCodes(st) {
    st = st || PC.state; if (!st) return false;
    st.contis = Array.isArray(st.contis) ? st.contis : [];
    const used = {}; const tcode = (st.team && st.team.code) || '';
    let changed = false;
    st.contis.forEach(function (c) {
      const jc = u.normCode(c.joinCode || '');
      if (jc.length === 6 && !used[jc]) { c.joinCode = jc; used[jc] = 1; }
      else { if (c.joinCode) { c.joinCode = ''; changed = true; } }
    });
    st.contis.forEach(function (c) {
      if (c.joinCode) return;
      let code = u.code6(); let n = 0;
      while (used[code] || code === tcode) { code = u.code6(); if (++n > 80) break; }
      c.joinCode = code; used[code] = 1; changed = true;
    });
    return changed;
  }
  function newTeamCode() {
    const used = {};
    (PC.state.contis || []).forEach(function (c) { if (c.joinCode) used[c.joinCode] = 1; });
    let c = u.code6(); let n = 0;
    while (used[c]) { c = u.code6(); if (++n > 80) break; }
    return c;
  }
  function revokeContiCode(oldCode, newCode) {
    try {
      if (!oldCode || !PC.sync || !PC.sync.kvPush) return;
      PC.sync.kvPush('code:' + oldCode, oldCode, { v: 2, type: 'pccode-revoked', revoked: true, at: u.now(), joinCode: oldCode, replacement: newCode || '' }, { force: true }).catch(function () { });
    } catch (e) { }
  }
  function reissueContiCode(ct) {
    if (!can('contiCode')) { PC.toast('참여코드 재발급은 인도자·관리자만 할 수 있어요', 'err'); return ''; }
    const used = {}; (PC.state.contis || []).forEach(function (c) { if (c !== ct && c.joinCode) used[c.joinCode] = 1; });
    let code = u.code6(); let n = 0;
    while (used[code] || code === teamCodeStr()) { code = u.code6(); if (++n > 80) break; }
    const old = ct.joinCode; ct.joinCode = code; PC.touch(ct); PC.saveState(true);
    try { const pub = loadPub(); if (old) delete pub[old]; savePub(pub); } catch (e) { }
    revokeContiCode(old, code);
    kickTeamSync(true);
    return code;
  }
  function reissueTeamCode() {
    if (!can('teamSettings')) { PC.toast('팀 초대코드 재발급은 관리자만 할 수 있어요', 'err'); return ''; }
    const t = teamInfo(); if (!t) return '';
    t.code = newTeamCode(); t.updatedAt = u.now(); PC.touch(PC.state); PC.saveState(true);
    ts.lastHash = ''; saveTs(); kickTeamSync(true);
    return t.code;
  }

  /* ── 계정 동작 ── */
  function setupAdmin(opts) {
    opts = opts || {};
    const nm = normName(opts.name), pw = String(opts.pw || '');
    const tn = String(opts.teamName || '').trim() || '덕신';
    const err = validateName(nm) || validatePw(pw); if (err) throw new Error(err);
    if (accounts().some(function (a) { return a.role === 'admin' && a.status === 'active'; })) throw new Error('이미 팀이 있어요 — 이름으로 로그인해 주세요');
    if (findByNameKey(nameKey(nm))) throw new Error('이미 같은 이름이 있어요');
    const salt = newSalt();
    const acc = { id: u.uid('acc'), name: nm, nameKey: nameKey(nm), salt: salt, hash: passHash(nm, pw, salt), role: 'admin', status: 'active', createdAt: u.now(), approvedAt: u.now(), approvedBy: 'self' };
    PC.state.accounts = accounts(); PC.state.accounts.push(acc);
    PC.state.team = { name: tn, code: newTeamCode(), createdAt: u.now(), updatedAt: u.now() };
    PC.state.settings.teamName = tn;
    ensureJoinCodes(PC.state);
    PC.touch(PC.state); PC.saveState(true);
    writeSession(acc); clearPending();
    PC.emit('login', acc);
    kickTeamSync(true);
    /* v2.0.2: 팀을 만들면 비밀이 아닌 팀 존재 표시(meta:team)를 바로 올려 둔다 — 다른 기기 첫 관리자 카드 숨김 */
    try { pushTeamMeta().catch(function () { }); } catch (e) { }
    return acc;
  }
  function login(name, pw) {
    const k = nameKey(name);
    const acc = findByNameKey(k);
    if (!acc) throw new Error('이름 또는 비밀번호가 맞지 않아요');
    if (acc.status === 'pending') { const e = new Error('아직 인도자 승인을 기다리고 있어요'); e.code = 'PENDING'; throw e; }
    if (acc.status === 'rejected') throw new Error('가입이 거절됐어요 — 인도자에게 다시 문의해 주세요');
    if (passHash(acc.name, pw, acc.salt) !== acc.hash) throw new Error('이름 또는 비밀번호가 맞지 않아요');
    writeSession(acc); PC.emit('login', acc);
    kickTeamSync(false);
    /* v2.0.2: 관리자 기기에서 로그인하면 meta:team 이 없거나 다를 때 조용히 등록 */
    if (acc.role === 'admin') { try { ensureTeamMeta(false).catch(function () { }); } catch (e) { } }
    return acc;
  }
  function logout() {
    writeSession(null); PC.emit('logout');
  }
  function createAccount(nm, pw, role) {
    const err = validateName(nm) || validatePw(pw); if (err) throw new Error(err);
    if (findByNameKey(nameKey(nm))) throw new Error('이미 같은 이름이 있어요 — 그 이름으로 로그인해 주세요');
    const salt = newSalt();
    const acc = { id: u.uid('acc'), name: nm, nameKey: nameKey(nm), salt: salt, hash: passHash(nm, pw, salt), role: role, status: 'active', createdAt: u.now(), approvedAt: u.now(), approvedBy: 'joinCode' };
    PC.state.accounts = accounts(); PC.state.accounts.push(acc);
    PC.touch(PC.state); PC.saveState(true);
    return acc;
  }
  /* 코드 없이 가입 신청 → status 'pending' + (v3 서버가 있으면) 시트 대기 목록에 올린다 */
  function signupPending(opts) {
    opts = opts || {};
    const nm = normName(opts.name), pw = String(opts.pw || '');
    const err = validateName(nm) || validatePw(pw); if (err) throw new Error(err);
    if (findByNameKey(nameKey(nm))) throw new Error('이미 같은 이름이 있어요 — 로그인하거나 다른 이름으로 신청해 주세요');
    const salt = newSalt();
    const acc = { id: u.uid('acc'), name: nm, nameKey: nameKey(nm), salt: salt, hash: passHash(nm, pw, salt), role: 'user', status: 'pending', createdAt: u.now(), remote: true };
    PC.state.accounts = accounts(); PC.state.accounts.push(acc);
    PC.touch(PC.state); PC.saveState(true);
    setPendingId(acc.id);
    sendJoinRequest(acc);
    return acc;
  }
  function approve(id, role) {
    if (!can('approve')) { PC.toast('승인은 인도자·관리자만 할 수 있어요', 'err'); return false; }
    const a = findAccount(id); if (!a || a.status !== 'pending') return false;
    let r = ROLE_ORDER.indexOf(role) >= 0 ? role : 'team';
    if (me().role !== 'admin' && (r === 'admin' || r === 'leader')) { r = 'team'; }   /* 인도자는 찬양팀·사용자만 승인 */
    a.status = 'active'; a.role = r; a.approvedAt = u.now(); a.approvedBy = me().name;
    PC.touch(PC.state); PC.saveState(true);
    if (a.remote) respondRequest(a, 'active', r);
    kickTeamSync(true);
    return true;
  }
  function reject(id) {
    if (!can('approve')) { PC.toast('거절은 인도자·관리자만 할 수 있어요', 'err'); return false; }
    const a = findAccount(id); if (!a || a.status !== 'pending') return false;
    a.status = 'rejected'; a.rejectedAt = u.now(); a.rejectedBy = me().name;
    PC.touch(PC.state); PC.saveState(true);
    if (a.remote) respondRequest(a, 'rejected', '');
    kickTeamSync(true);
    return true;
  }
  function setRole(id, role) {
    if (!can('role')) { PC.toast('역할 변경은 관리자만 할 수 있어요', 'err'); return false; }
    if (ROLE_ORDER.indexOf(role) < 0) return false;
    const a = findAccount(id); if (!a) return false;
    if (a.role === 'admin' && role !== 'admin' && accounts().filter(function (x) { return x.role === 'admin' && x.status === 'active'; }).length <= 1) {
      PC.toast('관리자는 최소 한 명은 있어야 해요', 'err'); return false;
    }
    a.role = role; PC.touch(PC.state); PC.saveState(true); kickTeamSync(true);
    return true;
  }
  function removeAccount(id) {
    if (!can('approve')) { PC.toast('인도자·관리자만 할 수 있어요', 'err'); return false; }
    const a = findAccount(id); if (!a) return false;
    if (a.id === (me() && me().id)) { PC.toast('내 계정은 여기서 뺄 수 없어요', 'err'); return false; }
    if (a.role === 'admin' && accounts().filter(function (x) { return x.role === 'admin' && x.status === 'active'; }).length <= 1) { PC.toast('관리자는 최소 한 명은 있어야 해요', 'err'); return false; }
    PC.state.accounts = accounts().filter(function (x) { return x.id !== id; });
    PC.touch(PC.state); PC.saveState(true); kickTeamSync(true);
    return true;
  }
  function changePassword(oldPw, newPw) {
    const a = me(); if (!a) throw new Error('로그인이 필요해요');
    if (passHash(a.name, oldPw, a.salt) !== a.hash) throw new Error('지금 비밀번호가 맞지 않아요');
    const err = validatePw(newPw); if (err) throw new Error(err);
    a.salt = newSalt(); a.hash = passHash(a.name, newPw, a.salt);
    PC.touch(PC.state); PC.saveState(true); kickTeamSync(true);
    return true;
  }

  /* ── v3 시트: 코드 없이 가입 신청 → 승인 ── */
  function sendJoinRequest(acc) {
    try {
      if (!PC.sync || !PC.sync.serverAction) return;
      PC.sync.serverAction({ action: 'reqPut', id: acc.id, name: acc.name, salt: acc.salt, hash: acc.hash, at: acc.createdAt }).catch(function () { });
    } catch (e) { }
  }
  function respondRequest(acc, status, role) {
    try {
      if (!PC.sync || !PC.sync.serverAction) return;
      PC.sync.serverAction({ action: 'reqRes', teamCode: teamCodeStr(), id: acc.id, status: status, role: role || '' }).catch(function () { });
    } catch (e) { }
  }
  async function pullRequests(quiet) {
    if (!can('approve')) return 0;
    const code = teamCodeStr(); if (!code) return 0;
    try {
      const res = await PC.sync.serverAction({ action: 'reqList', teamCode: code });
      if (!res || !res.ok) { if (!quiet) PC.toast((res && res.message) || '승인 대기 목록을 불러오지 못했어요', 'err'); return 0; }
      let added = 0;
      (res.requests || []).forEach(function (rq) {
        if (!rq || !rq.id || !rq.name || !rq.salt || !rq.hash) return;
        if (accounts().some(function (a) { return a.id === rq.id || a.nameKey === nameKey(rq.name); })) return;
        PC.state.accounts.push({ id: String(rq.id), name: String(rq.name), nameKey: nameKey(rq.name), salt: String(rq.salt), hash: String(rq.hash), role: 'user', status: 'pending', createdAt: Number(rq.at) || u.now(), remote: true });
        added++;
      });
      if (added) { PC.saveState(); try { PC.emit('requests', { added: added }); } catch (e) { } }
      return added;
    } catch (e) { if (!quiet) PC.toast('승인 대기 목록을 불러오지 못했어요: ' + (e.message || e), 'err'); return 0; }
  }
  async function checkPending() {
    const pid = pendingId(); if (!pid) return { status: 'none' };
    const acc = findAccount(pid);
    if (!acc) { clearPending(); return { status: 'none' }; }
    if (acc.status === 'active') { writeSession(acc); clearPending(); PC.emit('login', acc); kickTeamSync(false); return { status: 'active', account: acc }; }
    if (acc.status === 'rejected') { clearPending(); return { status: 'rejected' }; }
    try {
      if (!PC.sync || !PC.sync.serverAction) return { status: 'pending' };
      const res = await PC.sync.serverAction({ action: 'reqGet', id: pid });
      if (res && res.ok && res.status === 'active') {
        acc.status = 'active';
        if (ROLE_ORDER.indexOf(res.role) >= 0) acc.role = res.role;
        if (res.teamCode) { PC.state.team = PC.state.team || { name: '', code: String(res.teamCode), createdAt: u.now() }; PC.state.team.code = String(res.teamCode); }
        ensureJoinCodes(PC.state); PC.touch(PC.state); PC.saveState(true);
        writeSession(acc); clearPending();
        try { await teamPull(true); } catch (e) { }
        PC.emit('login', acc); PC.emit('restore');
        return { status: 'active', account: acc };
      }
      if (res && res.ok && res.status === 'rejected') { acc.status = 'rejected'; PC.saveState(true); clearPending(); return { status: 'rejected' }; }
    } catch (e) { }
    return { status: 'pending' };
  }

  /* ── 참여코드로 입장 (로그인 화면 · 홈 · ＋메뉴) ── */
  function joinAccountFor(creds, role) {
    const nm = normName(creds && creds.name), pw = String((creds && creds.pw) || '');
    const err = validateName(nm) || validatePw(pw); if (err) throw new Error(err);
    const acc = findByNameKey(nameKey(nm));
    if (acc) {
      if (acc.status === 'pending') throw new Error('이 이름은 인도자 승인을 기다리고 있어요 — 승인 후 로그인해 주세요');
      if (acc.status === 'rejected') throw new Error('이 이름의 가입이 거절됐어요 — 다른 이름으로 참여해 주세요');
      if (passHash(acc.name, pw, acc.salt) !== acc.hash) throw new Error('이 이름은 이미 사용 중이에요 — 비밀번호를 확인해 주세요');
      writeSession(acc); PC.emit('login', acc); return acc;
    }
    const na = createAccount(nm, pw, role);
    writeSession(na); PC.emit('login', na); return na;
  }
  function needCreds(creds) {
    return !(creds && String(creds.name || '').trim() && String(creds.pw || ''));
  }
  async function lookupRemote(code) {
    if (!PC.sync || !PC.sync.kvGet) return null;
    try {
      const c = await PC.sync.kvGet('code:' + code, code);
      if (c && c.payload && c.payload.revoked) return { kind: 'revoked' };
      if (c && c.payload && c.payload.conti) return { kind: 'conti', payload: c.payload };
    } catch (e) { }
    try {
      const t = await PC.sync.kvGet('team:' + code, code);
      if (t && t.payload && t.payload.doc) return { kind: 'team', payload: t.payload };
    } catch (e) { }
    return null;
  }
  function importRemoteConti(payload) {
    const songs = (payload.songs || []).map(function (s) { return PC.normSong(s); });
    songs.forEach(function (s) {
      const ex = PC.findSong(s.id);
      if (ex) { const sheets = ex.sheets || [], strokes = ex.strokes || []; Object.assign(ex, s); if (!(s.sheets && s.sheets.length)) ex.sheets = sheets; if (!ex.strokes || !ex.strokes.length) ex.strokes = strokes; }
      else PC.state.songs.push(s);
    });
    const raw = JSON.parse(JSON.stringify(payload.conti));
    let ct = raw.id ? PC.findConti(raw.id) : null;
    const c2 = PC.normConti(raw);
    c2.joinCode = u.normCode(payload.joinCode || c2.joinCode || '');
    if (ct) Object.assign(ct, c2); else { ct = c2; PC.state.contis.push(ct); }
    ensureJoinCodes(PC.state);
    PC.touch(ct); PC.saveState(true);
    return ct;
  }
  async function joinByCode(rawCode, creds) {
    const code = u.normCode(rawCode);
    if (code.length !== 6) throw new Error('참여코드는 6자리예요 (영문 대문자·숫자)');
    creds = creds || {};
    let acc = me();

    /* 1) 이 기기에 있는 콘티의 참여코드 */
    const localCt = (PC.state.contis || []).find(function (c) { return c.joinCode === code; });
    if (localCt) {
      if (!acc) acc = joinAccountFor(creds, 'user');
      PC.emit('login', acc);
      return { type: 'conti', contiId: localCt.id };
    }
    /* 2) 이 기기에 있는 팀 초대코드 */
    if (teamCodeStr() === code) {
      if (!acc) acc = joinAccountFor(creds, 'team');
      PC.emit('login', acc);
      await teamPull(true);
      kickTeamSync(false);
      return { type: 'team' };
    }
    /* 3) 구글 시트에서 코드로 조회 (콘티 코드 → 팀 코드) */
    let remote = null;
    try { remote = await lookupRemote(code); } catch (e) { remote = null; }
    if (remote && remote.kind === 'revoked') throw new Error('재발급되어 더 이상 쓰지 않는 참여코드예요 — 인도자에게 새 코드를 받아 주세요');
    if (remote && remote.kind === 'conti') {
      if (!acc) acc = joinAccountFor(creds, 'user');
      const ct = importRemoteConti(remote.payload);
      PC.emit('login', acc);
      return { type: 'conti', contiId: ct.id, remote: true };
    }
    if (remote && remote.kind === 'team') {
      const doc = PC.sync.sanitizeDoc(remote.payload.doc);
      if (!doc) throw new Error('팀 자료를 읽지 못했어요');
      if (remote.payload.imgs) for (const id in remote.payload.imgs) { try { await PC.blobs.put(id, remote.payload.imgs[id]); } catch (e) { } }
      doc.team = doc.team || { name: '덕신', code: code, createdAt: u.now() };
      doc.team.code = code;
      PC.state = doc; ensureJoinCodes(PC.state);
      PC.saveState(true);
      let found = findByNameKey(nameKey(normName(creds && creds.name)));
      if (found) {
        if (found.status !== 'active') throw new Error('아직 승인되지 않은 이름이에요 — 인도자에게 확인해 주세요');
        if (passHash(found.name, creds && creds.pw, found.salt) !== found.hash) throw new Error('이 이름은 이미 사용 중이에요 — 비밀번호를 확인해 주세요');
        writeSession(found);
      } else {
        if (needCreds(creds)) throw new Error('처음 참여하는 이름·비밀번호를 정해 주세요');
        found = createAccount(normName(creds.name), String(creds.pw || ''), 'team');
        writeSession(found);
        ts.lastHash = ''; saveTs();
        await teamPush(true, true);
      }
      PC.emit('login', found);
      return { type: 'team', remote: true };
    }
    throw new Error('참여코드를 찾을 수 없어요 — 코드를 다시 확인해 주세요');
  }

  /* ══════════════════ 팀 동기화 (같은 /exec · 팀 코드로 암호화) ══════════════════ */
  let ts = { auto: true, lastAt: 0, pushedAt: 0, lastHash: '', code: '' };
  let tsBusy = false, tsTimer = null;
  const PUB_KEY = 'praise_conti_code_pub_v1';
  function loadTs() { try { const raw = localStorage.getItem(PC.TEAM_SYNC_KEY); if (raw) ts = Object.assign(ts, JSON.parse(raw)); } catch (e) { } }
  function saveTs() { try { localStorage.setItem(PC.TEAM_SYNC_KEY, JSON.stringify(ts)); } catch (e) { } }
  function loadPub() { try { const raw = localStorage.getItem(PUB_KEY); return raw ? (JSON.parse(raw) || {}) : {}; } catch (e) { return {}; } }
  function savePub(o) { try { localStorage.setItem(PUB_KEY, JSON.stringify(o)); } catch (e) { } }
  function tsStatusText() {
    const a = me();
    if (!a) return '로그인하면 팀 동기화가 켜져요';
    if (!teamCodeStr()) return '이 계정은 참여코드(콘티)로만 들어와 팀 동기화는 꺼져 있어요';
    if (a.role === 'user') return '사용자 계정 — 콘티 참여코드로 받은 콘티만 볼 수 있어요';
    if (ts.lastAt) { const d = new Date(ts.lastAt); return '팀 동기화 연결됨 ✓ · 마지막 ' + u.pad2(d.getHours()) + ':' + u.pad2(d.getMinutes()); }
    return '팀 동기화 대기 중 — 저장하면 자동으로 올라가요';
  }
  function canTeamSync() {
    return !!(teamCodeStr() && loggedIn() && PC.sync && PC.sync.kvPush && ts.auto);
  }
  async function applyRemoteTeam(payload) {
    if (!payload || !payload.doc) return false;
    if (payload.imgs) for (const id in payload.imgs) { try { await PC.blobs.put(id, payload.imgs[id]); } catch (e) { } }
    try { PC.img.clear(); } catch (e) { }
    const doc = PC.sync.sanitizeDoc(payload.doc); if (!doc) return false;
    doc.accounts = Array.isArray(doc.accounts) ? doc.accounts : [];
    doc.accounts.forEach(function (a) { a.nameKey = a.nameKey || String(a.name || '').toLowerCase(); a.status = a.status || 'active'; if (ROLE_ORDER.indexOf(a.role) < 0) a.role = 'user'; });
    PC.state = doc; ensureJoinCodes(PC.state);
    PC.saveState(true);
    const clean = JSON.parse(JSON.stringify(payload)); if (clean.doc) { delete clean.doc.updatedAt; delete clean.doc.createdAt; }
    ts.lastHash = PC.sync.quickHash(JSON.stringify(clean)); ts.pushedAt = Number(doc.updatedAt) || u.now(); ts.lastAt = Date.now(); ts.code = teamCodeStr(); saveTs();
    PC.emit('restore');
    return true;
  }
  async function teamPush(quiet, force) {
    if (!canTeamSync() || tsBusy) return false;
    tsBusy = true;
    try {
      const code = teamCodeStr();
      const packed = await PC.sync.packPayload();
      const clean = JSON.parse(JSON.stringify(packed.payload));
      if (clean.doc) { delete clean.doc.updatedAt; delete clean.doc.createdAt; }
      const hash = PC.sync.quickHash(JSON.stringify(clean)) + ':' + code;
      if (!force && ts.lastHash === hash) { tsBusy = false; return 'skip'; }
      const res = await PC.sync.kvPush('team:' + code, code, packed.payload, {
        force: !!force,
        onConflict: async function (remote) {
          if (remote && remote.doc) {
            const rd = PC.sync.sanitizeDoc(remote.doc);
            if (rd && PC.sync.shouldAdoptRemote(rd)) { await applyRemoteTeam(remote); return 'abort'; }
          }
          return 'force';
        }
      });
      if (res && res.ok) { ts.lastHash = hash; ts.code = code; ts.lastAt = Date.now(); ts.pushedAt = PC.state.updatedAt; saveTs(); if (!quiet) PC.toast('팀 동기화를 올렸어요', 'ok'); tsBusy = false; if (hasAdminAccountLocal()) { try { ensureTeamMeta(false).catch(function () { }); } catch (e) { } } return true; }
      if (res && res.conflict) { tsBusy = false; return 'pulled'; }
      tsBusy = false; return false;
    } catch (e) { tsBusy = false; if (!quiet) PC.toast('팀 동기화 실패: ' + (e.message || e), 'err'); return false; }
  }
  async function teamPull(quiet) {
    if (!canTeamSync() || tsBusy) return false;
    tsBusy = true;
    try {
      const code = teamCodeStr();
      const got = await PC.sync.kvGet('team:' + code, code);
      if (!got || !got.payload || !got.payload.doc) { tsBusy = false; return false; }
      const rd = PC.sync.sanitizeDoc(got.payload.doc);
      /* v2.0.3: 샘플(updatedAt 0) 새 기기 ← 실제 팀 백업은 시각과 상관없이 복원 · 샘플끼리는 최신 시각 기준 (sync.shouldAdoptRemote) */
      if (rd && PC.sync.shouldAdoptRemote(rd)) {
        await applyRemoteTeam(got.payload);
        if (!quiet) PC.toast('팀 최신 자료를 받았어요', 'ok');
        tsBusy = false; return true;
      }
      tsBusy = false; return false;
    } catch (e) { tsBusy = false; return false; }
  }
  function buildContiCodePayload(ct) {
    const conti = JSON.parse(JSON.stringify(ct));
    const songs = []; const seen = {};
    (ct.items || []).forEach(function (it) {
      const s = PC.findSong(it.songId); if (!s || seen[s.id]) return; seen[s.id] = 1;
      const c = JSON.parse(JSON.stringify(s)); c.sheets = []; c.strokes = []; delete c._url;
      songs.push(c);
    });
    return { v: 2, type: 'pccode', joinCode: ct.joinCode, teamName: teamNameStr(), at: u.now(), conti: conti, songs: songs };
  }
  async function publishContiCodes() {
    if (!loggedIn() || !can('edit') || !PC.sync || !PC.sync.kvPush) return 0;
    const pub = loadPub(); let n = 0;
    for (const ct of (PC.state.contis || [])) {
      if (!ct.joinCode) continue;
      const payload = buildContiCodePayload(ct);
      const h = PC.sync.quickHash(JSON.stringify(payload));
      if (pub[ct.joinCode] === h) continue;
      try { await PC.sync.kvPush('code:' + ct.joinCode, ct.joinCode, payload, { force: true }); pub[ct.joinCode] = h; savePub(pub); n++; } catch (e) { }
    }
    return n;
  }
  async function teamSyncTick(force) {
    if (!canTeamSync() || tsBusy) return;
    const pulled = await teamPull(true);
    if (!pulled) { await teamPush(true, !!force); }
    /* v2.0.2: 팀 동기화 뒤에도 관리자 기기면 meta:team 을 맞춰 둔다 (이미 같으면 네트워크 없이 건너뜀) */
    if (hasAdminAccountLocal()) { try { ensureTeamMeta(false).catch(function () { }); } catch (e) { } }
    await publishContiCodes();
  }
  function kickTeamSync(immediate) {
    if (!canTeamSync()) return;
    clearTimeout(tsTimer);
    tsTimer = setTimeout(function () { teamSyncTick(immediate); }, immediate ? 250 : 3000);
  }
  function onLocalSave() { if (canTeamSync()) kickTeamSync(false); }

  /* ══════════════════ 로그인 화면 ══════════════════ */
  PC.screens.login = function () {
    const accts = accounts();
    const hasTeam = accts.some(function (a) { return a.status === 'active'; });
    const pid = pendingId();
    const pacc = pid ? findAccount(pid) : null;
    /* v2.0.2: 시트의 비밀이 아닌 팀 존재 표시(meta:team) — 새 기기에서 이미 관리자가 있는 팀이면 '첫 관리자 만들기' 카드를 숨긴다 */
    const ms = meta.state;
    const remoteExists = ms === 'exists';
    const metaChecking = !hasTeam && (ms === 'checking' || ms === 'idle');
    const metaFail = !hasTeam && ms === 'fail';
    const showFirstAdmin = !hasTeam && (ms === 'none' || metaFail);
    const loginTeamName = (!hasTeam && remoteExists) ? (meta.teamName || teamNameStr()) : teamNameStr();
    let h = '<div class="login-wrap" id="loginWrap">';
    h += '<div class="brand login-brand"><div class="logo">🎵</div><div style="flex:1"><h1>찬양콘티</h1><p>예배 찬양 콘티 · 팀 계정으로 함께 써요</p></div></div>';

    if (pacc && pacc.status === 'pending') {
      h += '<div class="card pend-card" id="pendCard"><div class="pend-ico">⏳</div><b>승인 대기 중이에요</b>' +
        '<p class="small" id="pendText">“' + u.esc(pacc.name) + '” 님의 가입 신청을 인도자(관리자)가 승인하면 자동으로 들어와요. 승인되면 이 화면이 바뀝니다.</p>' +
        '<div class="grid2"><button type="button" class="btn primary" id="lgPendCheck">🔄 승인 확인</button><button type="button" class="btn ghost" id="lgPendCancel">신청 취소</button></div></div>';
    }

    if (metaChecking) {
      /* v2.0.2: 짧은 로딩 상태 — 팀 존재 여부를 조회하는 동안 (최대 3.8초) */
      h += '<div class="card login-card meta-card" id="metaCheckingCard">' +
        '<div class="row" style="margin-bottom:4px"><span class="meta-ico">📡</span><b>팀 정보 확인 중…</b></div>' +
        '<p class="fine" style="margin:0">이미 관리자가 있는 팀인지 잠깐 확인하고 있어요.</p></div>';
      h += '<p class="fine center" style="margin:4px 6px 0">v' + u.esc(PC.VERSION) + ' · 계정·비밀번호는 이 기기(과 팀 시트의 암호문)에만 저장돼요.</p>';
      h += '</div>';
      return h;
    }

    if (metaFail) {
      /* v2.0.2: 오프라인·조회 실패 — 다시 확인 버튼 (오프라인이어도 새 팀이면 첫 관리자는 만들 수 있다) */
      h += '<div class="card login-card meta-card" id="metaFailCard">' +
        '<div class="row" style="margin-bottom:4px"><span class="meta-ico">📡</span><b>팀 정보를 확인하지 못했어요</b></div>' +
        '<p class="fine" style="margin:0 0 10px">인터넷에 연결되면 다시 확인할 수 있어요. 이미 관리자가 있는 팀이면 아래 <b>첫 관리자 만들기</b>가 나타나지 않아요.</p>' +
        '<button type="button" class="btn ghost big" id="metaRetry" style="width:100%">🔄 다시 확인</button></div>';
    }

    if (showFirstAdmin) {
      h += '<div class="card login-card" id="firstAdminCard">' +
        '<div class="row" style="margin-bottom:6px"><b>🛡️ 처음 시작 — 첫 관리자 만들기</b></div>' +
        '<p class="fine" style="margin:0 0 10px">팀의 첫 관리자가 <b>이름과 비밀번호</b>를 직접 정해 팀을 열어요. (이름이 곧 아이디 · 비밀번호는 해시로만 저장)</p>' +
        '<label class="fld"><span>우리 팀 이름</span><input type="text" id="lgTeamName" value="' + u.att(teamNameStr()) + '" maxlength="20" autocomplete="off"></label>' +
        '<label class="fld"><span>관리자 이름 (아이디)</span><input type="text" id="lgAdminName" placeholder="예: 한성" maxlength="12" autocomplete="off"></label>' +
        '<label class="fld"><span>비밀번호 (4자 이상)</span><input type="password" id="lgAdminPw" placeholder="다른 사람이 모를 비밀번호" maxlength="64" autocomplete="new-password"></label>' +
        '<label class="fld"><span>비밀번호 확인</span><input type="password" id="lgAdminPw2" maxlength="64" autocomplete="new-password"></label>' +
        '<button type="button" class="btn primary big" id="lgSetupBtn" style="width:100%">🛡️ 팀 만들기 · 관리자로 시작</button>' +
        '<p class="fine" style="margin:8px 0 0">기기에 있던 곡·콘티·악보는 그대로 남아요. 팀을 만들면 모든 콘티에 6자리 참여코드가 자동으로 붙어요.</p>' +
        '</div>';
    } else if (hasTeam || remoteExists) {
      h += '<div class="card login-card" id="loginCard">' +
        '<div class="row" style="margin-bottom:6px"><b>👤 이름으로 로그인</b><span class="spacer"></span><span class="chip" id="loginTeamChip">' + u.esc(loginTeamName) + '</span></div>' +
        ((!hasTeam && remoteExists) ? '<p class="fine" style="margin:0 0 8px"><b>' + u.esc(loginTeamName) + '</b> 팀은 이미 열려 있어요. 이 기기에서 전에 쓰던 이름·비밀번호가 있으면 여기로 들어와요. 처음이면 아래 <b>🔑 참여코드로 입장</b>이나 <b>🙋 가입 신청</b>을 써 주세요.</p>' : '') +
        '<label class="fld"><span>이름 (아이디)</span><input type="text" id="lgName" maxlength="12" placeholder="내 이름" autocomplete="username"></label>' +
        '<label class="fld"><span>비밀번호</span><input type="password" id="lgPw" maxlength="64" placeholder="비밀번호" autocomplete="current-password"></label>' +
        '<button type="button" class="btn primary big" id="lgLoginBtn" style="width:100%">로그인</button>' +
        '</div>';
    }

    h += '<div class="card login-card" id="joinCard">' +
      '<div class="row" style="margin-bottom:6px"><b>🔑 참여코드로 참여 · 콘티 들어가기</b></div>' +
      '<p class="fine" style="margin:0 0 8px">초대받은 <b>팀 초대코드</b> 또는 <b>콘티 참여코드</b>(6자리)를 넣어 주세요. 유효한 코드면 <b>바로 승인·입장</b>돼요.</p>' +
      '<label class="fld"><span>참여코드 (6자리)</span><input type="text" id="lgJoinCode" maxlength="12" placeholder="예: K7M2QX" autocomplete="off" autocapitalize="characters" style="text-transform:uppercase;letter-spacing:.14em;font-weight:800"></label>' +
      '<div class="grid2"><label class="fld"><span>내 이름 (아이디)</span><input type="text" id="lgJoinName" maxlength="12" placeholder="처음 참여할 때" autocomplete="off"></label>' +
      '<label class="fld"><span>내 비밀번호</span><input type="password" id="lgJoinPw" maxlength="64" placeholder="4자 이상" autocomplete="new-password"></label></div>' +
      '<button type="button" class="btn amber big" id="lgJoinBtn" style="width:100%">🔑 참여코드로 입장</button>' +
      '<p class="fine" style="margin:8px 0 0">처음 참여하면 이 이름·비밀번호로 계정이 만들어져요(팀 코드 → 찬양팀 · 콘티 코드 → 사용자). 이미 가입한 이름이면 그 비밀번호로 입장돼요.</p></div>';

    h += '<div class="card login-card" id="signupCard">' +
      '<div class="row" style="margin-bottom:6px"><b>🙋 초대 코드 없이 가입 신청</b></div>' +
      '<p class="fine" style="margin:0 0 8px">코드가 없으면 신청만 해 두고, <b>인도자(관리자)가 승인</b>하면 들어올 수 있어요.</p>' +
      '<div class="grid2"><label class="fld"><span>이름 (아이디)</span><input type="text" id="lgSuName" maxlength="12" placeholder="내 이름" autocomplete="off"></label>' +
      '<label class="fld"><span>비밀번호</span><input type="password" id="lgSuPw" maxlength="64" placeholder="4자 이상" autocomplete="new-password"></label></div>' +
      '<button type="button" class="btn ghost big" id="lgSignupBtn" style="width:100%">가입 신청하기</button></div>';
    if (!hasTeam && remoteExists) {
      h += '<p class="fine center meta-exists-note" id="metaExistsNote">이미 관리자가 있는 팀입니다.</p>';
    }
    h += '<p class="fine center" style="margin:4px 6px 0">v' + u.esc(PC.VERSION) + ' · 계정·비밀번호는 이 기기(과 팀 시트의 암호문)에만 저장돼요. 비밀번호는 SHA-256 해시로만 저장하고 원문은 어디에도 남기지 않아요.</p>';
    h += '</div>';
    return h;
  };

  PC.bindLogin = function () {
    const scr = screen();
    const team = teamInfo();
    const firstBtn = $('#lgSetupBtn', scr);
    if (firstBtn) firstBtn.onclick = async function () {
      const tn = ($('#lgTeamName', scr) || {}).value || '덕신';
      const nm = ($('#lgAdminName', scr) || {}).value || ''; const pw = ($('#lgAdminPw', scr) || {}).value || ''; const pw2 = ($('#lgAdminPw2', scr) || {}).value || '';
      try {
        if (pw !== pw2) { PC.toast('비밀번호 두 번이 서로 달라요', 'err'); return; }
        const vErr = validateName(normName(nm)) || validatePw(pw);
        if (vErr) { PC.toast(vErr, 'err', 3200); return; }
        /* v2.0.2: 중복 관리자 생성 방지 — 제출 직전에 온라인이면 meta:team 을 한 번 더 조회한다 */
        if (metaOnline()) {
          const oldTxt = firstBtn.textContent; firstBtn.disabled = true; firstBtn.textContent = '팀 정보 다시 확인 중…';
          const m = await lookupTeamMeta();
          firstBtn.disabled = false; firstBtn.textContent = oldTxt;
          if (m && m.state === 'exists') {
            PC.toast('이미 관리자가 있는 팀이에요 — 이름으로 로그인하거나 참여코드로 입장해 주세요', 'err', 3800);
            PC.render();
            return;
          }
        }
        const acc = setupAdmin({ teamName: tn, name: nm, pw: pw });
        PC.toast(acc.name + ' 님, 관리자로 시작했어요 · 팀 초대코드 ' + teamCodeStr(), 'ok', 3200);
        PC.ui.go('home');
      } catch (e) { PC.toast((e && e.message) || '만들지 못했어요', 'err', 3200); }
    };
    const lb = $('#lgLoginBtn', scr);
    if (lb) lb.onclick = function () {
      const nm = ($('#lgName', scr) || {}).value || ''; const pw = ($('#lgPw', scr) || {}).value || '';
      try { const acc = login(nm, pw); PC.toast(acc.name + ' 님, 환영해요!', 'ok'); PC.ui.go('home'); }
      catch (e) { PC.toast((e && e.message) || '로그인하지 못했어요', 'err', 3000); }
    };
    const lgPw = $('#lgPw', scr); if (lgPw) lgPw.onkeydown = function (e) { if (e.key === 'Enter' && $('#lgLoginBtn', scr)) $('#lgLoginBtn', scr).click(); };
    const jb = $('#lgJoinBtn', scr);
    if (jb) jb.onclick = async function () {
      const code = ($('#lgJoinCode', scr) || {}).value || '';
      const nm = ($('#lgJoinName', scr) || {}).value || ''; const pw = ($('#lgJoinPw', scr) || {}).value || '';
      const old = jb.textContent; jb.disabled = true; jb.textContent = '코드 확인 중…';
      try {
        const r = await joinByCode(code, { name: nm, pw: pw });
        PC.toast(r.type === 'team' ? '환영해요! 찬양팀으로 참여했어요' : '콘티로 들어왔어요', 'ok');
        if (r.type === 'conti' && r.contiId) PC.ui.go('conti', r.contiId); else PC.ui.go('home');
      } catch (e) { PC.toast((e && e.message) || '참여하지 못했어요', 'err', 3400); jb.disabled = false; jb.textContent = old; }
    };
    const sb = $('#lgSignupBtn', scr);
    if (sb) sb.onclick = function () {
      const nm = ($('#lgSuName', scr) || {}).value || ''; const pw = ($('#lgSuPw', scr) || {}).value || '';
      try { const acc = signupPending({ name: nm, pw: pw }); PC.toast('가입을 신청했어요 — 인도자 승인을 기다려 주세요', 'ok', 3000); PC.render(); }
      catch (e) { PC.toast((e && e.message) || '신청하지 못했어요', 'err', 3000); }
    };
    const pc = $('#lgPendCheck', scr);
    if (pc) pc.onclick = async function () {
      pc.disabled = true; pc.textContent = '확인 중…';
      const r = await checkPending();
      pc.disabled = false; pc.textContent = '🔄 승인 확인';
      if (r.status === 'active') { PC.toast('승인됐어요! 환영해요', 'ok'); PC.ui.go('home'); }
      else if (r.status === 'rejected') { PC.toast('가입이 거절됐어요 — 인도자에게 문의해 주세요', 'err', 3000); PC.render(); }
      else { PC.toast('아직 승인 전이에요 — 인도자가 승인하면 자동으로 들어와요'); }
    };
    const pcan = $('#lgPendCancel', scr);
    if (pcan) pcan.onclick = function () { clearPending(); PC.toast('가입 신청을 취소했어요'); PC.render(); };
    /* v2.0.2: 팀 정보 다시 확인 — 오프라인·실패 뒤 연결되면 다시 조회 */
    const mr = $('#metaRetry', scr);
    if (mr) mr.onclick = async function () {
      meta.state = 'checking'; meta.at = Date.now();
      PC.render();
      await lookupTeamMeta();
      if (isLoginRoute()) PC.render();
      if (meta.state === 'exists') PC.toast('관리자가 있는 팀을 찾았어요' + (meta.teamName ? ' (' + meta.teamName + ')' : ''), 'ok', 2800);
      else if (meta.state === 'fail') PC.toast('아직 확인하지 못했어요 — 인터넷 연결을 확인해 주세요', 'err', 3000);
    };
    if (team) { /* no-op: 팀 정보는 화면에 표시 */ }
  };

  /* ══════════════════ 참여코드 입력 모달 (로그인 후 · 홈·＋메뉴) ══════════════════ */
  PC.openJoinCodeModal = function () {
    const html = '<div class="m-head"><h2>🔑 참여코드로 콘티 들어가기</h2><button type="button" class="m-x" data-close>✕</button></div>' +
      '<p class="small muted" style="margin:0 0 8px">인도자에게 받은 <b>콘티 참여코드</b>나 <b>팀 초대코드</b>(6자리)를 넣어 주세요. 이 기기에 없으면 구글 시트에서 찾아 바로 들어와요.</p>' +
      '<label class="fld"><span>참여코드 (6자리)</span><input type="text" id="jcCode" maxlength="12" placeholder="예: K7M2QX" autocomplete="off" autocapitalize="characters" style="text-transform:uppercase;letter-spacing:.14em;font-weight:800"></label>' +
      '<div class="m-foot"><button type="button" class="btn ghost" data-close>취소</button><button type="button" class="btn primary" id="jcOk">🔑 입장</button></div>';
    PC.modal.show(html, { onMount(c) {
      const go = async function () {
        const btn = $('#jcOk', c); const code = $('#jcCode', c).value;
        const old = btn.textContent; btn.disabled = true; btn.textContent = '찾는 중…';
        try {
          const r = await joinByCode(code, {});
          PC.modal.close();
          if (r.type === 'conti' && r.contiId) { PC.toast('콘티로 들어왔어요', 'ok'); PC.ui.go('conti', r.contiId); }
          else { PC.toast('팀에 연결됐어요', 'ok'); PC.ui.go('home'); PC.render(); }
        } catch (e) { PC.toast((e && e.message) || '참여하지 못했어요', 'err', 3400); btn.disabled = false; btn.textContent = old; }
      };
      $('#jcOk', c).onclick = go;
      const inp = $('#jcCode', c); inp.onkeydown = function (e) { if (e.key === 'Enter') go(); };
      setTimeout(function () { try { inp.focus(); } catch (e) { } }, 60);
    } });
  };

  /* ══════════════════ ＋ 메뉴 ══════════════════ */
  PC.openAddMenu = function () {
    const edit = can('edit');
    let h = '<div class="m-head"><h2>＋ 무엇을 할까요?</h2><button type="button" class="m-x" data-close>✕</button></div>' +
      '<div class="menu-list">';
    h += '<button type="button" class="menu-item" id="fabNewSong"' + (edit ? '' : ' disabled') + '><span class="mi-ico">🎵</span><span class="mi-main"><b>새 곡 추가</b><small>제목·키·악보 사진·유튜브 링크</small></span><span class="mi-arrow">›</span></button>';
    h += '<button type="button" class="menu-item" id="fabNewConti"' + (edit ? '' : ' disabled') + '><span class="mi-ico">📋</span><span class="mi-main"><b>새 콘티 만들기</b><small>예배 날짜와 순서 정하기</small></span><span class="mi-arrow">›</span></button>';
    h += '<button type="button" class="menu-item" id="fabJoinCode"><span class="mi-ico">🔑</span><span class="mi-main"><b>참여코드로 콘티 들어가기</b><small>6자리 코드로 바로 입장</small></span><span class="mi-arrow">›</span></button>';
    if (can('invite')) h += '<button type="button" class="menu-item" id="fabInvite"><span class="mi-ico">✉️</span><span class="mi-main"><b>초대 · 앱 보내기</b><small>안드로이드·아이폰 링크 + 팀/콘티 코드</small></span><span class="mi-arrow">›</span></button>';
    h += '</div>' + (edit ? '' : '<p class="fine" style="margin:8px 0 0">곡·콘티 작성은 인도자·관리자만 할 수 있어요. 참여코드로 보기·참여는 누구나 돼요.</p>');
    PC.modal.show(h, { onMount(c) {
      const ns = $('#fabNewSong', c); if (ns && edit) ns.onclick = () => { PC.modal.close(); PC.openSongModal({}); };
      const nc = $('#fabNewConti', c); if (nc && edit) nc.onclick = () => { PC.modal.close(); PC.openNewContiModal(); };
      const fj = $('#fabJoinCode', c); if (fj) fj.onclick = () => { PC.modal.close(); PC.openJoinCodeModal(); };
      const fi = $('#fabInvite', c); if (fi) fi.onclick = () => { PC.modal.close(); PC.openInviteModal(null); };
    } });
  };

  /* ══════════════════ 초대 · 앱 보내기 ══════════════════ */
  function inviteMessage(conti) {
    const lines = [];
    lines.push('🎵 찬양콘티 초대 — ' + teamNameStr() + ' 찬양팀');
    lines.push('');
    lines.push('📱 아이폰: 사파리에서 아래 주소를 열고 공유(□↑) → "홈 화면에 추가" 하면 앱처럼 써요');
    lines.push(IOS_URL);
    lines.push('📲 안드로이드: 아래 링크에서 앱(APK)을 설치해 주세요');
    lines.push(APK_URL);
    lines.push('');
    lines.push('🔑 팀 참여코드: ' + (teamCodeStr() || '(없음)') + ' — 앱 첫 화면의 참여코드 칸에 넣으면 바로 참여돼요');
    if (conti && conti.joinCode) lines.push('🎼 콘티 참여코드: ' + conti.joinCode + ' — 이 콘티만 볼 때 넣는 코드예요 (' + conti.title + ')');
    lines.push('');
    lines.push('① 앱 설치 → ② 첫 화면 참여코드에 🔑 팀 참여코드 입력 → ③ 이름·비밀번호 정하고 시작!');
    return lines.join('\n');
  }
  PC.inviteMessage = inviteMessage;

  PC.openInviteModal = function (conti) {
    conti = conti || null;
    const tc = teamCodeStr(), cc = conti ? conti.joinCode : '';
    const msg = inviteMessage(conti);
    const html = '<div class="m-head"><h2>✉️ 초대 · 앱 보내기</h2><button type="button" class="m-x" data-close>✕</button></div>' +
      '<div class="inv-sec"><div class="inv-lbl">📲 설치 링크</div>' +
      '<div class="inv-row"><div class="inv-k">🤖 안드로이드 <span class="small muted">APK</span></div><div class="inv-v" id="invApkUrl">' + u.esc(APK_URL) + '</div><div class="row" style="gap:6px;margin-top:4px"><button type="button" class="btn sm ghost" id="invApkCopy">링크 복사</button><button type="button" class="btn sm ghost" id="invApkOpen">열기</button></div></div>' +
      '<div class="inv-row"><div class="inv-k">🍎 아이폰 <span class="small muted">사파리 홈 화면에 추가(PWA)</span></div><div class="inv-v" id="invIosUrl">' + u.esc(IOS_URL) + '</div><div class="row" style="gap:6px;margin-top:4px"><button type="button" class="btn sm ghost" id="invIosCopy">링크 복사</button><button type="button" class="btn sm ghost" id="invIosOpen">열기</button></div></div>' +
      '<p class="fine" style="margin:2px 0 0">아이폰은 앱스토어 없이 사파리 공유(□↑) → <b>홈 화면에 추가</b>만 누르면 앱처럼 열려요.</p></div>' +
      '<div class="inv-sec"><div class="inv-lbl">🔑 참여코드</div>' +
      '<div class="inv-code-row"><span>팀 초대코드</span><b id="invTeamCode">' + u.esc(tc || '(없음)') + '</b><button type="button" class="btn sm ghost" id="invTeamCopy">복사</button></div>' +
      (conti ? '<div class="inv-code-row"><span>콘티 참여코드 <small class="muted">' + u.esc(conti.title) + '</small></span><b id="invContiCode">' + u.esc(cc || '(없음)') + '</b><button type="button" class="btn sm ghost" id="invContiCopy">복사</button>' + (can('contiCode') ? '<button type="button" class="btn sm ghost" id="invContiReissue">재발급</button>' : '') + '</div>' : '') +
      '<p class="fine" style="margin:2px 0 0">팀 코드 → 팀에 바로 참여(찬양팀) · 콘티 코드 → 그 콘티만 보기(사용자)</p></div>' +
      '<div class="inv-sec"><div class="inv-lbl">💬 카톡 초대 메시지</div><div class="kko-wrap"><div class="kko-bubble" id="invMsg"></div></div>' +
      '<div class="grid2" style="margin-top:8px"><button type="button" class="btn ghost" id="invCopy">📋 복사</button><button type="button" class="btn primary" id="invSend">💬 카톡/공유로 보내기</button></div></div>';
    PC.modal.show(html, { onMount(c) {
      $('#invMsg', c).textContent = msg;
      $('#invApkCopy', c).onclick = () => PC.plat.copy(APK_URL);
      $('#invIosCopy', c).onclick = () => PC.plat.copy(IOS_URL);
      $('#invApkOpen', c).onclick = () => PC.plat.openUrl(APK_URL);
      $('#invIosOpen', c).onclick = () => PC.plat.openUrl(IOS_URL);
      $('#invTeamCopy', c).onclick = () => { if (tc) PC.plat.copy(tc); };
      const icc = $('#invContiCopy', c); if (icc) icc.onclick = () => { if (cc) PC.plat.copy(cc); };
      const ir = $('#invContiReissue', c);
      if (ir && conti) ir.onclick = async function () {
        const ok = await PC.confirm('참여코드 재발급', '"' + conti.title + '"의 콘티 참여코드를 새로 만들까요?\n지금 코드로는 더 이상 들어올 수 없어요.', '재발급');
        if (!ok) return;
        const nc = reissueContiCode(conti);
        $('#invContiCode', c).textContent = nc; PC.modal.close(); PC.toast('새 콘티 참여코드: ' + nc, 'ok', 3200); PC.render();
      };
      $('#invCopy', c).onclick = () => PC.plat.copy(msg);
      $('#invSend', c).onclick = () => PC.plat.shareText(msg);
    } });
  };

  /* ══════════════════ 팀 · 계정 관리 화면 ══════════════════ */
  PC.screens.team = function () {
    const a = me(); const t = teamInfo();
    const pend = accounts().filter(function (x) { return x.status === 'pending'; });
    const active = accounts().filter(function (x) { return x.status === 'active'; });
    const rejected = accounts().filter(function (x) { return x.status === 'rejected'; });
    let h = '<div class="topbar"><button type="button" class="iconbtn" data-go="settings" aria-label="뒤로">‹</button>' +
      '<div class="ttl"><h1>👥 팀 · 계정</h1><p>' + u.esc(teamNameStr()) + ' · ' + active.length + '명' + (pend.length ? ' · 승인 대기 ' + pend.length : '') + '</p></div>' +
      (can('invite') ? '<button type="button" class="btn primary sm" id="tmInvite">✉️ 초대</button>' : '') + '</div>';

    h += '<div class="card" id="myAcctCard"><div class="row"><b>👤 내 계정</b><span class="spacer"></span><span class="role-badge r-' + u.att(a.role) + '">' + ROLE_EMOJI(a.role) + ' ' + ROLE_LABEL(a.role) + '</span></div>' +
      '<div class="small" style="margin:6px 0 2px"><b style="font-size:15px">' + u.esc(a.name) + '</b> <span class="muted">· ' + u.esc(ROLE_META[a.role].desc) + '</span></div>' +
      '<div class="hr"></div><div class="row wrap" style="gap:6px"><button type="button" class="btn sm ghost" id="tmPw">비밀번호 변경</button><button type="button" class="btn sm ghost" id="tmLogout">로그아웃</button></div></div>';

    h += '<div class="card" id="teamCodeCard"><div class="row"><b>🔑 팀 초대코드</b><span class="spacer"></span><b class="code-big" id="tmTeamCode">' + u.esc(teamCodeStr() || '(없음)') + '</b></div>' +
      '<p class="fine" style="margin:6px 0 8px">이 코드를 앱 첫 화면의 참여코드 칸에 넣으면 바로 찬양팀으로 참여해요. 코드는 비밀번호처럼 다뤄 주세요.</p>' +
      '<div class="row wrap" style="gap:6px"><button type="button" class="btn sm ghost" id="tmTeamCopy">복사</button>' + (can('teamSettings') ? '<button type="button" class="btn sm ghost" id="tmTeamReissue">재발급</button>' : '') +
      '<button type="button" class="btn sm ghost" id="tmTeamSyncNow">🔄 팀 동기화</button></div>' +
      '<p class="fine" style="margin:8px 0 0" id="tmSyncStatus">' + u.esc(tsStatusText()) + '</p></div>';

    if (can('approve')) {
      h += '<div class="sec-h"><h2>⏳ 승인 대기 (' + pend.length + ')</h2><button type="button" class="more" id="tmReqRefresh">시트에서 새 신청 확인 ↻</button></div>';
      if (!pend.length) h += '<div class="card empty" style="padding:14px">승인을 기다리는 사람이 없어요.</div>';
      h += pend.map(function (p) {
        const opts = (a.role === 'admin') ? ROLE_ORDER : ['team', 'user'];
        return '<div class="pend-row" data-pend="' + p.id + '"><div class="pend-main"><b>' + u.esc(p.name) + '</b><div class="small muted">' + u.fmtTime(p.createdAt) + ' 신청' + (p.remote ? ' · 시트' : '') + '</div></div>' +
          '<select class="pend-role" data-approverole="' + p.id + '">' + opts.map(function (r) { return '<option value="' + r + '"' + (r === 'team' ? ' selected' : '') + '>' + ROLE_LABEL(r) + '</option>'; }).join('') + '</select>' +
          '<button type="button" class="btn sm primary" data-approve="' + p.id + '">승인</button>' +
          '<button type="button" class="btn sm ghost" data-reject="' + p.id + '">거절</button></div>';
      }).join('');
    }

    h += '<div class="sec-h"><h2>팀원 (' + active.length + ')</h2></div>';
    h += active.map(function (x) {
      const self = x.id === a.id;
      const sel = can('role') && !self ?
        '<select class="pend-role" data-setrole="' + x.id + '">' + ROLE_ORDER.map(function (r) { return '<option value="' + r + '"' + (r === x.role ? ' selected' : '') + '>' + ROLE_LABEL(r) + '</option>'; }).join('') + '</select>' :
        '<span class="role-badge r-' + u.att(x.role) + '">' + ROLE_EMOJI(x.role) + ' ' + ROLE_LABEL(x.role) + '</span>';
      return '<div class="pend-row" data-member="' + x.id + '"><div class="pend-main"><b>' + u.esc(x.name) + (self ? ' <span class="chip blue" style="padding:1px 6px">나</span>' : '') + '</b><div class="small muted">' + u.fmtTime(x.createdAt) + ' 가입</div></div>' + sel +
        ((can('approve') && !self) ? '<button type="button" class="iconbtn sm" data-remove="' + x.id + '" title="팀에서 빼기" aria-label="팀에서 빼기">🗑</button>' : '') + '</div>';
    }).join('');
    if (rejected.length) h += '<p class="fine" style="margin:8px 4px 0">거절된 신청 ' + rejected.length + '건 (같은 이름으로 다시 신청할 수 없어요)</p>';

    h += '<div class="card" style="margin-top:14px"><div class="small muted"><b>역할 안내</b><br>' + ROLE_ORDER.map(function (r) { return ROLE_EMOJI(r) + ' <b>' + ROLE_LABEL(r) + '</b> — ' + ROLE_META[r].desc; }).join('<br>') + '</div></div>';
    return h;
  };

  PC.bindTeam = function () {
    const scr = screen(); const a = me();
    $$('[data-go]', scr).forEach(b => b.onclick = () => PC.ui.go(b.dataset.go));
    const inv = $('#tmInvite', scr); if (inv) inv.onclick = () => PC.openInviteModal(null);
    $('#tmLogout', scr).onclick = async function () {
      const ok = await PC.confirm('로그아웃', '이 기기에서 로그아웃할까요?\n(기기에 있는 곡·콘티·악보는 그대로 남아요)', '로그아웃');
      if (!ok) return; logout(); PC.ui.go('home'); PC.render();
    };
    $('#tmPw', scr).onclick = function () {
      const html = '<div class="m-head"><h2>🔒 비밀번호 변경</h2><button type="button" class="m-x" data-close>✕</button></div>' +
        '<label class="fld"><span>지금 비밀번호</span><input type="password" id="pwOld" maxlength="64" autocomplete="current-password"></label>' +
        '<label class="fld"><span>새 비밀번호 (4자 이상)</span><input type="password" id="pwNew" maxlength="64" autocomplete="new-password"></label>' +
        '<label class="fld"><span>새 비밀번호 확인</span><input type="password" id="pwNew2" maxlength="64" autocomplete="new-password"></label>' +
        '<div class="m-foot"><button type="button" class="btn ghost" data-close>취소</button><button type="button" class="btn primary" id="pwOk">바꾸기</button></div>';
      PC.modal.show(html, { onMount(c) {
        $('#pwOk', c).onclick = function () {
          try {
            const n1 = $('#pwNew', c).value, n2 = $('#pwNew2', c).value;
            if (n1 !== n2) throw new Error('새 비밀번호 두 번이 서로 달라요');
            changePassword($('#pwOld', c).value, n1);
            PC.modal.close(); PC.toast('비밀번호를 바꿨어요', 'ok');
          } catch (e) { PC.toast((e && e.message) || '바꾸지 못했어요', 'err'); }
        };
      } });
    };
    const tc = $('#tmTeamCopy', scr); if (tc) tc.onclick = () => PC.plat.copy(teamCodeStr());
    const tr = $('#tmTeamReissue', scr); if (tr) tr.onclick = async function () {
      const ok = await PC.confirm('팀 초대코드 재발급', '새 초대코드를 만들까요?\n지금 코드로는 새로 참여할 수 없어요 (이미 참여한 사람은 그대로).', '재발급');
      if (!ok) return;
      const nc = reissueTeamCode(); PC.render(); PC.toast('새 팀 초대코드: ' + nc, 'ok', 3200);
    };
    const sn = $('#tmTeamSyncNow', scr); if (sn) sn.onclick = async function () {
      sn.disabled = true; sn.textContent = '동기화 중…';
      await teamPull(false);
      await teamPush(false, true);
      await publishContiCodes();
      if (can('approve')) await pullRequests(false);
      PC.render(); PC.toast('팀 동기화를 마쳤어요', 'ok');
    };
    const rr = $('#tmReqRefresh', scr); if (rr) rr.onclick = async function () {
      rr.disabled = true; rr.textContent = '확인 중…';
      const n = await pullRequests(false);
      PC.render(); PC.toast(n ? '새 신청 ' + n + '건을 불러왔어요' : '새 신청이 없어요');
    };
    $$('[data-approve]', scr).forEach(function (b) { b.onclick = function () {
      const id = b.dataset.approve; const sel = scr.querySelector('[data-approverole="' + id + '"]');
      const role = sel ? sel.value : 'team';
      const acc = findAccount(id);
      if (approve(id, role)) { PC.toast((acc ? acc.name : '') + ' 님을 ' + ROLE_LABEL(role) + '으로 승인했어요', 'ok'); PC.render(); }
    }; });
    $$('[data-reject]', scr).forEach(function (b) { b.onclick = async function () {
      const id = b.dataset.reject; const acc = findAccount(id);
      const ok = await PC.confirm('가입 거절', (acc ? acc.name : '') + ' 님의 가입 신청을 거절할까요?', '거절', true);
      if (!ok) return;
      if (reject(id)) { PC.toast('가입 신청을 거절했어요'); PC.render(); }
    }; });
    $$('[data-setrole]', scr).forEach(function (sel) { sel.onchange = function () {
      if (setRole(sel.dataset.setrole, sel.value)) { PC.toast('역할을 ' + ROLE_LABEL(sel.value) + '로 바꿨어요', 'ok'); PC.render(); }
      else PC.render();
    }; });
    $$('[data-remove]', scr).forEach(function (b) { b.onclick = async function () {
      const acc = findAccount(b.dataset.remove); if (!acc) return;
      const ok = await PC.confirm('팀에서 빼기', acc.name + ' 님을 팀에서 뺄까요?\n(이 기기 목록에서 빠지고, 다음 동기화 때 다른 기기에도 반영돼요)', '빼기', true);
      if (!ok) return;
      if (removeAccount(acc.id)) { PC.toast(acc.name + ' 님을 팀에서 뺐어요'); PC.render(); }
    }; });
    if (a && false) { /* placeholder */ }
  };

  /* ══════════════════ 시작 · 주기 확인 ══════════════════ */
  function init() {
    loadTs();
    ensureJoinCodes(PC.state);
    const s = readSession();
    if (s) { const a = findAccount(s.id); if (!a || a.status !== 'active') writeSession(null); }
    /* v2.0.2: 새 기기면 meta:team 조회(이미 관리자가 있는 팀이면 '첫 관리자 만들기' 숨김) · 기존 관리자 기기면 조용히 마이그레이션 */
    try { bootTeamMeta(); } catch (e) { }
    let lastPoll = 0;
    async function tick() {
      if (document.hidden) return;
      if (pendingId() && !loggedIn()) { try { const r = await checkPending(); if ((r.status === 'active' || r.status === 'rejected') && PC.ui && PC.ui.route && PC.ui.route.name === 'login') PC.render(); } catch (e) { } }
      else if (loggedIn() && can('approve') && (u.now() - lastPoll > 45000)) {
        lastPoll = u.now();
        try { const n = await pullRequests(true); if (n) { if (PC.ui && PC.ui.route && (PC.ui.route.name === 'home' || PC.ui.route.name === 'team')) PC.render(); else PC.emit('requests', { added: n }); } } catch (e) { }
      }
    }
    setTimeout(function () { if (loggedIn()) kickTeamSync(false); }, 1800);
    setTimeout(tick, 2500);
    setInterval(tick, 12000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) { if (loggedIn()) kickTeamSync(false); tick(); } });
    window.addEventListener('online', function () {
      if (loggedIn()) kickTeamSync(false);
      if (hasAdminAccountLocal() && teamInfo()) { try { ensureTeamMeta(false).catch(function () { }); } catch (e) { } }
      else if (!loggedIn() && !hasAnyActiveLocal() && (meta.state === 'fail' || meta.state === 'idle')) {
        lookupTeamMeta().then(function () { if (isLoginRoute()) PC.render(); }).catch(function () { });
      }
    });
  }

  const team = PC.team = {
    ROLES: ROLE_META, ROLE_ORDER, ROLE_LABEL, ROLE_EMOJI,
    APK_URL, IOS_URL,
    me, loggedIn, can, accounts, teamInfo, teamCode: teamCodeStr, teamName: teamNameStr,
    sha256Hex, newSalt, passHash, validateName, validatePw,
    setupAdmin, login, logout, signupPending, approve, reject, setRole, removeAccount, changePassword,
    pendingId, clearPending, checkPending, pendingList: function () { return accounts().filter(function (x) { return x.status === 'pending'; }); },
    joinByCode, lookupRemote, importRemoteConti, pullRequests,
    ensureJoinCodes, reissueContiCode, reissueTeamCode,
    init, kickTeamSync, onLocalSave, teamPull, teamPush, publishContiCodes, buildContiCodePayload,
    /* v2.0.2: 비밀 아닌 팀 존재 표시(meta:team) */
    META_KEY, META_PW, teamMeta: function () { return meta; }, lookupTeamMeta, pushTeamMeta, ensureTeamMeta, syncTeamMeta: ensureTeamMeta,
    inviteMessage, tsStatus: tsStatusText, tsAuto: function (v) { ts.auto = !!v; saveTs(); if (ts.auto) kickTeamSync(true); }
  };
  void team;
})();
