/* ============================================================================
   성경노트 동기화 API (구글 Apps Script 웹앱)
   ----------------------------------------------------------------------------
   · 자료 그릇: 구글 시트 「성경노트 동기화 (암호화)」
   · 모든 요청은 JSON(doPost). 로그인은 서버가 직접 확인하고 12시간 서명
     (HMAC-SHA256) 토큰을 발급한다.
   · 계정 비밀번호는 salt + SHA-256 해시만 둔다.
   · 사용자 자료(설교노트·북마크·형광펜·메모·설정·찬송가 메모·역본 목록)는
     gzip 으로 줄인 뒤 **AES-256-GCM** 으로 암호화해 시트에 저장한다.
     큰 노트는 여러 칸(조각)으로 나눠 두고 꺼낼 때 다시 잇는다.
   · 성경 본문 열쇠(TEXT_KEY)는 승인되어 사용 중인 계정에만 내려 준다.
   ========================================================================== */

var SHEET_ID = '';                       /* 비워 두면 스크립트 속성 BA_SHEET_ID 를 쓴다 */
function sheetId_() {
  return PropertiesService.getScriptProperties().getProperty('BA_SHEET_ID') || SHEET_ID;
}
var T_SETUP = '설정', T_USERS = '계정', T_DATA = '자료', T_LOG = '보안로그', T_SHARE = '공유';

var USER_HEAD = ['id', 'name', 'role', 'status', 'salt', 'pwHash', 'org', 'phone',
                 'createdAt', 'approvedAt', 'approvedBy', 'mustChange', 'fails', 'lockUntil', 'reason'];
var DATA_HEAD = ['uid', 'kind', 'id', 'enc', 'createdAt', 'updatedAt', 'deleted'];
var LOG_HEAD = ['at', 'id', 'what', 'note'];
var SHARE_HEAD = ['code', 'owner', 'ownerName', 'title', 'date', 'preacher', 'refText',
                 'enc', 'createdAt', 'updatedAt', 'views', 'noteId'];
var SHARE_ALPHA = 'abcdefghjkmnpqrstuvwxyz23456789';
var SHARE_CODE_LEN = 10;
var SHARE_MAX_ENC = 45000;             /* 한 칸에 넣는 공유 암호문 상한 */

var ADMIN_ID_HASH = 'cd000254ef41d2939d6e352563a307e97988d726ba14a72ee33d39bc8a6df93b';          /* 관리자 계정 아이디의 SHA-256 — 평문은 코드에 두지 않는다 */

/* 관리자 계정 판별 (2026-12-02) — 아이디 평문 대신 SHA-256(아이디)으로 비교한다 */
function sha256Hex_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}
function isAdminId_(id) { return sha256Hex_(String(id == null ? '' : id).trim().toLowerCase()) === ADMIN_ID_HASH; }

function adminId_() {
  var p = PropertiesService.getScriptProperties().getProperty('BA_ADMIN_ID');
  if (p) return String(p).trim().toLowerCase();
  var rows = users_().getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) { if (isAdminId_(rows[i][0])) return String(rows[i][0]).trim().toLowerCase(); }
  return '';
}
var ADMIN_INIT_PW = 'PENDING';           /* 실제 값은 스크립트 속성 BA_ADMIN_PW */
var TOKEN_HOURS = 12;
var MIN_PW = 6;
var MAX_FAILS = 5;
var LOCK_MINUTES = 15;
var LOG_MAX = 3000;
var CHUNK = 40000;                       /* 한 칸에 넣는 암호문 길이 */
var MAX_DOC = 900000;                    /* 한 문서 최대(암호문 합계) */

/* ---------------------------------------------------------------- 진입점 */
function doGet(e) {
  return out_({ ok: true, service: '성경노트 동기화', v: 1, time: nowIso_() });
}
function doPost(e) {
  var body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) {}
  try {
    return out_(handle_(body));
  } catch (err) {
    return out_({ ok: false, error: 'server', message: String(err && err.message || err) });
  }
}
function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
function nowIso_() { return new Date().toISOString(); }

/* ---------------------------------------------------------------- 공통 */
function ss_() { return SpreadsheetApp.openById(sheetId_()); }

function sheet_(name, head) {
  var ss = ss_();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
    sh.setFrozenRows(1);
  } else if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}
function users_() { return sheet_(T_USERS, USER_HEAD); }
function data_() { return sheet_(T_DATA, DATA_HEAD); }
function logs_() { return sheet_(T_LOG, LOG_HEAD); }
function shares_() { return sheet_(T_SHARE, SHARE_HEAD); }
function setup_() { return sheet_(T_SETUP, ['key', 'value']); }

function setupGet_(k) {
  var sh = setup_();
  var n = sh.getLastRow() - 1;
  if (n <= 0) return '';
  var vals = sh.getRange(2, 1, n, 2).getValues();
  for (var i = 0; i < vals.length; i++) if (String(vals[i][0]) === k) return vals[i][1];
  return '';
}
function setupSet_(k, v) {
  var sh = setup_();
  var n = sh.getLastRow() - 1;
  if (n > 0) {
    var vals = sh.getRange(2, 1, n, 2).getValues();
    for (var i = 0; i < vals.length; i++) {
      if (String(vals[i][0]) === k) {
        sh.getRange(i + 2, 2).setValue(v);
        return;
      }
    }
  }
  sh.appendRow([k, v]);
}

function secKey_() {
  var k = PropertiesService.getScriptProperties().getProperty('BA_SECRET');
  if (!k) {
    k = Utilities.getUuid() + Utilities.getUuid();
    PropertiesService.getScriptProperties().setProperty('BA_SECRET', k);
  }
  return k;
}
function dataKeyB64_() {
  var k = PropertiesService.getScriptProperties().getProperty('BA_DATA_KEY');
  if (!k) {
    var raw = [];
    var rnd = Utilities.getUuid() + Utilities.getUuid();
    var dig = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, rnd, Utilities.Charset.UTF_8);
    for (var i = 0; i < 32; i++) raw.push((dig[i] + 256) % 256);
    k = aesB64_(raw);
    PropertiesService.getScriptProperties().setProperty('BA_DATA_KEY', k);
  }
  return k;
}
function textKey_() {
  var k = PropertiesService.getScriptProperties().getProperty('BA_TEXT_KEY');
  if (!k) {
    k = String(setupGet_('textkey') || '');
    if (k) PropertiesService.getScriptProperties().setProperty('BA_TEXT_KEY', k);
  }
  return k;
}

/* 토큰 */
function b64url_(s) { return Utilities.base64EncodeWebSafe(s).replace(/=+$/, ''); }
function unb64url_(s) {
  var t = String(s).replace(/-/g, '+').replace(/_/g, '/');
  while (t.length % 4) t += '=';
  return Utilities.newBlob(Utilities.base64Decode(t)).getDataAsString();
}
function sign_(payloadB64) {
  var mac = Utilities.computeHmacSha256Signature(payloadB64, secKey_());
  return b64url_(Utilities.newBlob(mac.map(function (b) { return (b + 256) % 256; })).getBytes());
}
function makeToken_(u) {
  var enc = { u: u.id, r: u.role, n: u.name, pv: String(u.pwHash).slice(0, 16),
              exp: Date.now() + TOKEN_HOURS * 3600 * 1000, iat: Date.now() };
  var payload = b64url_(JSON.stringify(enc));
  return payload + '.' + sign_(payload);
}
function readToken_(token) {
  if (!token) return null;
  var parts = String(token).split('.');
  if (parts.length !== 2) return null;
  if (sign_(parts[0]) !== parts[1]) return null;
  var obj;
  try { obj = JSON.parse(unb64url_(parts[0])); } catch (e) { return null; }
  if (!obj || !obj.u || Number(obj.exp) < Date.now()) return null;
  return obj;
}

/* 계정 찾기·읽기 */
function findUserRow_(id) {
  var sh = users_();
  var n = sh.getLastRow() - 1;
  if (n <= 0) return 0;
  var vals = sh.getRange(2, 1, n, 1).getValues();
  for (var i = 0; i < vals.length; i++) if (String(vals[i][0]) === String(id)) return i + 2;
  return 0;
}
function userObj_(row, vals) {
  var o = {};
  for (var i = 0; i < USER_HEAD.length; i++) o[USER_HEAD[i]] = vals[i];
  o.row = row;
  return o;
}
function findUser_(id) {
  var r = findUserRow_(id);
  if (!r) return null;
  var v = users_().getRange(r, 1, 1, USER_HEAD.length).getValues()[0];
  return userObj_(r, v);
}
function publicUser_(u) {
  return { id: String(u.id), name: String(u.name || ''), role: String(u.role || 'user'),
           status: String(u.status || ''), org: String(u.org || ''), phone: String(u.phone || '') };
}

function hashPw_(pw, salt) {
  var dig = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(salt) + '|' + String(pw),
    Utilities.Charset.UTF_8);
  var hex = '';
  for (var i = 0; i < dig.length; i++) hex += ('0' + ((dig[i] + 256) % 256).toString(16)).slice(-2);
  return hex;
}
/* 성경통독(/bible/) 서버의 해시 방식 — SHA-256(salt + ':' + 비밀번호)
   통합 앱(덕신 성경통독노트)은 한 번 친 비밀번호를 두 서버에 함께 보낸다.
   통독에서 쓰던 성도의 계정을 이 서버에도 그 salt·pwHash 그대로 옮겨 두면,
   비밀번호를 다시 정하지 않고도 두 화면이 한 번에 열린다. */
function hashPwBible_(pw, salt) {
  var dig = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(salt) + ':' + String(pw),
    Utilities.Charset.UTF_8);
  var hex = '';
  for (var i = 0; i < dig.length; i++) hex += ('0' + ((dig[i] + 256) % 256).toString(16)).slice(-2);
  return hex;
}
/* 이 서버 방식(|) 먼저, 안 맞으면 통독 방식(:)도 확인한다. */
function pwOk_(pw, salt, pwHash) {
  var h = String(pwHash || '');
  if (!h) return false;
  if (hashPw_(pw, salt) === h) return true;
  return hashPwBible_(pw, salt) === h;
}

function log_(id, what, note) {
  try {
    var sh = logs_();
    sh.appendRow([nowIso_(), String(id || ''), String(what || ''), String(note || '')]);
    var n = sh.getLastRow();
    if (n > LOG_MAX) sh.deleteRows(2, n - LOG_MAX);
  } catch (e) {}
}

/* ---------------------------------------------------------------- 처리 */
function handle_(b) {
  var action = String(b.action || '');
  if (action === 'ping') return { ok: true, time: nowIso_() };
  if (!sheetId_()) return { ok: false, error: 'setup', message: '시트가 아직 준비되지 않았습니다' };

  if (action === 'signup') return signup_(b);
  if (action === 'login') return login_(b);
  /* 공유 받은 노트 열람은 로그인 없이 — 공유 코드 자체가 열쇠다 */
  if (action === 'share_get') return shareGet_(b);

  /* 여기부터는 토큰 필요 */
  var t = readToken_(b.token);
  if (!t) return { ok: false, error: 'token', message: '다시 로그인해 주세요' };
  var me = findUser_(t.u);
  if (!me || String(me.status) !== 'A') return { ok: false, error: 'token', message: '사용할 수 없는 계정입니다' };

  switch (action) {
    case 'pull': return pull_(me, b);
    case 'push': return push_(me, b);
    case 'share_save': return shareSave_(me, b);
    case 'share_delete': return shareDelete_(me, b);
    case 'share_list': return shareList_(me);
    case 'textkey': return { ok: true, key: textKey_() };
    case 'debug': return debug_();
    case 'passwd': return passwd_(me, b);
    case 'profile': return profile_(me, b);
    case 'admin_users':
      if (String(me.role) !== 'admin') return noAuth_();
      return adminUsers_();
    case 'admin_decide':
      if (String(me.role) !== 'admin') return noAuth_();
      return adminDecide_(me, b);
    case 'admin_role':
      if (String(me.role) !== 'admin') return noAuth_();
      return adminRole_(me, b);
    case 'admin_passwd':
      if (String(me.role) !== 'admin') return noAuth_();
      return adminPasswd_(me, b);
    case 'admin_log':
      if (String(me.role) !== 'admin') return noAuth_();
      return adminLog_();
    default:
      return { ok: false, error: 'action', message: '알 수 없는 요청: ' + action };
  }
}
function noAuth_() { return { ok: false, error: 'forbidden', message: '관리자만 할 수 있습니다' }; }

/* 진단용(값 자체는 내보내지 않는다) */
function debug_() {
  var out = { ok: true, props: Object.keys(PropertiesService.getScriptProperties().getProperties()) };
  try {
    out.keyLen = String(dataKeyB64_()).length;
    out.keyHead = String(dataKeyB64_()).slice(0, 4);
    var enc = encDoc_({ hello: 'world', n: 42 });
    out.encLen = enc.length;
    out.encHead = enc.slice(0, 12);
    var back = decDoc_(enc);
    out.roundtrip = back && back.hello === 'world';
    var raw = encStr_('plain-test', dataKeyB64_());
    out.strRoundtrip = decStr_(raw, dataKeyB64_()) === 'plain-test';
    var rows = dataRows_(adminId_());
    out.rows = rows.length;
    if (rows.length) {
      var r0 = rows[0];
      out.rowKind = r0.kind; out.rowId = r0.id; out.rowEncLen = String(r0.enc || '').length;
      var d0 = null;
      try { d0 = decDoc_(r0.enc); } catch (e) { out.rowErr = String(e); }
      out.rowDec = d0 === null ? null : Object.keys(d0).slice(0, 5);
      var cut = String(r0.enc || '').split(':').slice(0, 2);
      out.ivLen = cut.length > 1 ? cut[1].length : 0;
    }
  } catch (e) {
    out.err = String(e);
  }
  return out;
}

function signup_(b) {
  var id = String(b.id || '').trim().toLowerCase();
  var pw = String(b.pw || '');
  var name = String(b.name || '').trim();
  if (id.length < 4) return { ok: false, message: '아이디는 4자 이상으로 해 주세요' };
  if (!/^[a-z0-9_.-]+$/.test(id)) return { ok: false, message: '아이디는 영문·숫자로 해 주세요' };
  if (pw.length < MIN_PW) return { ok: false, message: '비밀번호는 6자 이상으로 해 주세요' };
  if (!name) return { ok: false, message: '이름을 넣어 주세요' };
  if (findUser_(id)) return { ok: false, message: '이미 쓰고 있는 아이디입니다' };
  var salt = Utilities.getUuid().slice(0, 12);
  var sh = users_();
  sh.appendRow([id, name, 'user', 'W', salt, hashPw_(pw, salt), String(b.org || '').slice(0, 60),
    String(b.phone || '').slice(0, 30), nowIso_(), '', '', 'Y', 0, 0, '']);
  log_(id, '가입 신청', name);
  return { ok: true, message: '가입을 신청했습니다. 관리자 승인 뒤에 들어갈 수 있습니다.' };
}

function login_(b) {
  var id = String(b.id || '').trim().toLowerCase();
  var pw = String(b.pw || '');
  var u = findUser_(id);
  var now = Date.now();
  if (!u) return { ok: false, message: '아이디 또는 비밀번호가 맞지 않습니다' };
  if (Number(u.lockUntil) > now) {
    return { ok: false, message: '비밀번호를 여러 번 틀렸습니다. ' +
      Math.ceil((Number(u.lockUntil) - now) / 60000) + '분 뒤에 다시 해 주세요' };
  }
  if (!pwOk_(pw, u.salt, u.pwHash)) {
    var fails = Number(u.fails || 0) + 1;
    var lock = fails >= MAX_FAILS ? now + LOCK_MINUTES * 60000 : 0;
    var sh = users_();
    sh.getRange(u.row, USER_HEAD.indexOf('fails') + 1).setValue(fails);
    sh.getRange(u.row, USER_HEAD.indexOf('lockUntil') + 1).setValue(lock);
    log_(id, '로그인 실패', 'fails=' + fails);
    return { ok: false, message: '아이디 또는 비밀번호가 맞지 않습니다' };
  }
  if (String(u.status) === 'W') return { ok: false, message: '아직 승인 전입니다. 관리자 승인을 기다려 주세요' };
  if (String(u.status) === 'D') return { ok: false, message: '사용이 중지된 계정입니다. 관리자에게 문의해 주세요' };
  var sh2 = users_();
  sh2.getRange(u.row, USER_HEAD.indexOf('fails') + 1).setValue(0);
  sh2.getRange(u.row, USER_HEAD.indexOf('lockUntil') + 1).setValue(0);
  log_(id, '로그인', '');
  return { ok: true, token: makeToken_(u), user: publicUser_(u) };
}

/* ---- 자료 ---- */
function encDoc_(obj) {
  var json = JSON.stringify(obj);
  var blob = Utilities.newBlob(json, 'application/json', 'd.json');
  var gz = Utilities.gzip(blob, 'd.json.gz');
  var b64 = Utilities.base64Encode(gz.getBytes());
  return encStr_(b64, dataKeyB64_());
}
function decDoc_(v) {
  var b64 = decStr_(v, dataKeyB64_());
  if (!b64) return null;
  var bytes = Utilities.base64Decode(b64);
  var un = Utilities.ungzip(Utilities.newBlob(bytes, 'application/x-gzip'));
  try { return JSON.parse(un.getDataAsString()); } catch (e) { return null; }
}

function dataRows_(uid) {
  var sh = data_();
  var n = sh.getLastRow() - 1;
  if (n <= 0) return [];
  var vals = sh.getRange(2, 1, n, DATA_HEAD.length).getValues();
  var out = [];
  for (var i = 0; i < vals.length; i++) {
    if (String(vals[i][0]) !== String(uid)) continue;
    out.push({ row: i + 2, kind: String(vals[i][1]), id: String(vals[i][2]),
               enc: vals[i][3], createdAt: vals[i][4], updatedAt: vals[i][5], deleted: vals[i][6] });
  }
  return out;
}

function pull_(me, b) {
  var since = Number(b.since || 0);
  var rows = dataRows_(me.id);
  var groups = {};
  rows.forEach(function (r) {
    var base = r.id.indexOf('~') > 0 ? r.id.slice(0, r.id.lastIndexOf('~')) : r.id;
    var k = r.kind + '|' + base;
    if (!groups[k]) groups[k] = { kind: r.kind, id: base, parts: [], base: null };
    if (r.id === base) groups[k].base = r;
    else groups[k].parts.push(r);
  });
  var docs = [];
  Object.keys(groups).forEach(function (k) {
    var g = groups[k];
    if (!g.base) return;
    var when = g.base.updatedAt ? new Date(g.base.updatedAt).getTime() : 0;
    if (b.full !== true && since && when && when < since) return;
    if (g.base.deleted) {
      docs.push({ kind: g.kind, id: g.id, deleted: true, updatedAt: g.base.updatedAt });
      return;
    }
    var enc = String(g.base.enc || '');
    /* 조각으로 나뉜 문서는 이어 붙인다 */
    var manifest = null;
    try { manifest = decDoc_(enc); } catch (e) {}
    if (manifest && manifest.__chunks) {
      g.parts.sort(function (a, c) { return (+a.id.split('~').pop()) - (+c.id.split('~').pop()); });
      enc = g.parts.map(function (p) { return String(p.enc || ''); }).join('');
    }
    var doc = null;
    try { doc = decDoc_(enc); } catch (e) { doc = null; }
    if (doc === null) return;
    docs.push({ kind: g.kind, id: g.id, doc: doc, updatedAt: g.base.updatedAt });
  });
  return { ok: true, docs: docs, user: publicUser_(me), time: nowIso_() };
}

function push_(me, b) {
  var docs = b.docs || [];
  if (!docs.length) return { ok: true, saved: [] };
  var sh = data_();
  /* 기존 줄 위치를 먼저 모은다 */
  var rows = dataRows_(me.id);
  var byKey = {};
  rows.forEach(function (r) {
    byKey[r.kind + '|' + r.id] = r;
  });
  var saved = [];
  var now = nowIso_();
  docs.forEach(function (d) {
    var kind = String(d.kind || ''), id = String(d.id || '');
    if (!kind || !id) return;
    var base = kind + '|' + id;
    /* 같은 문서의 옛 조각·본문 줄을 모두 지운다(뒤에서 다시 쓴다) */
    var kill = [];
    rows.forEach(function (r) {
      if (r.kind !== kind) return;
      var rb = r.id.indexOf('~') > 0 ? r.id.slice(0, r.id.lastIndexOf('~')) : r.id;
      if (rb === id) kill.push(r.row);
    });
    /* 행을 지우면 아래 줄 번호가 밀리므로 뒤에서부터 지운다 */
    kill.sort(function (a, c) { return c - a; }).forEach(function (rn) { sh.deleteRow(rn); });

    if (d.deleted) {
      sh.appendRow([me.id, kind, id, '', now, now, true]);
      saved.push({ kind: kind, id: id, deleted: true });
      return;
    }
    var enc = encDoc_(d.doc);
    if (enc.length <= CHUNK) {
      sh.appendRow([me.id, kind, id, enc, now, now, false]);
    } else {
      var n = Math.ceil(enc.length / CHUNK);
      if (enc.length > MAX_DOC) {
        saved.push({ kind: kind, id: id, error: 'too_big' });
        return;
      }
      /* 표시줄(조각 수만 담는다 — 내용은 암호문 그대로) */
      var manifestEnc = encStr_(JSON.stringify({ __chunks: n }), dataKeyB64_());
      sh.appendRow([me.id, kind, id, manifestEnc, now, now, false]);
      for (var i = 0; i < n; i++) {
        sh.appendRow([me.id, kind, id + '~' + i, enc.slice(i * CHUNK, (i + 1) * CHUNK), now, now, false]);
      }
    }
    saved.push({ kind: kind, id: id });
  });
  return { ok: true, saved: saved, time: now };
}

/* ---- 선택 공유 (공유를 켠 노트만 시트 「공유」에 암호문으로) ---- */
function shareRows_() {
  var sh = shares_();
  var n = sh.getLastRow() - 1;
  if (n <= 0) return [];
  var vals = sh.getRange(2, 1, n, SHARE_HEAD.length).getValues();
  return vals.map(function (v, i) {
    var o = { row: i + 2 };
    for (var k = 0; k < SHARE_HEAD.length; k++) o[SHARE_HEAD[k]] = v[k];
    return o;
  });
}

function shareFind_(code) {
  code = String(code || '').trim();
  if (!code) return null;
  var rows = shareRows_();
  for (var i = 0; i < rows.length; i++) if (String(rows[i].code) === code) return rows[i];
  return null;
}

function shareNewCode_() {
  for (var t = 0; t < 20; t++) {
    var c = '';
    for (var i = 0; i < SHARE_CODE_LEN; i++) c += SHARE_ALPHA.charAt(Math.floor(Math.random() * SHARE_ALPHA.length));
    if (!shareFind_(c)) return c;
  }
  return Utilities.getUuid().replace(/-/g, '').slice(0, SHARE_CODE_LEN);
}

function shareSave_(me, b) {
  var doc = b.doc;
  if (!doc || typeof doc !== 'object') return { ok: false, message: '공유할 노트가 없습니다' };
  var hasText = String(doc.text || '').trim() || String(doc.title || '').trim() ||
    (doc.ink && doc.pages && doc.pages.length);
  if (!hasText) return { ok: false, message: '공유할 내용이 없습니다' };
  var code = String(b.code || '').trim();
  var row = null;
  if (code) {
    row = shareFind_(code);
    if (row && String(row.owner) !== String(me.id)) {
      return { ok: false, error: 'forbidden', message: '내 노트만 공유할 수 있습니다' };
    }
    if (!row) code = '';                       /* 껐던 코드는 다시 쓰지 않는다 */
  }
  var enc = encDoc_(doc);
  if (enc.length > SHARE_MAX_ENC && doc.pages) {
    var slim = {};
    for (var k in doc) if (k !== 'pages') slim[k] = doc[k];
    slim.ink = false; slim.inkSkipped = true;
    enc = encDoc_(slim); doc = slim;
  }
  if (enc.length > SHARE_MAX_ENC) {
    return { ok: false, message: '노트가 너무 커서 공유할 수 없습니다. 글·핵심 정리만 공유해 주세요' };
  }
  var sh = shares_();
  var now = nowIso_();
  if (row) {
    var set = { title: String(doc.title || ''), date: String(doc.date || ''), preacher: String(doc.preacher || ''),
      refText: String(doc.refText || ''), enc: enc, updatedAt: now, noteId: String(doc.noteId || '') };
    Object.keys(set).forEach(function (f) {
      sh.getRange(row.row, SHARE_HEAD.indexOf(f) + 1).setValue(set[f]);
    });
    code = String(row.code);
  } else {
    code = shareNewCode_();
    sh.appendRow([code, me.id, String(me.name || ''), String(doc.title || ''), String(doc.date || ''),
      String(doc.preacher || ''), String(doc.refText || ''), enc, now, now, 0, String(doc.noteId || '')]);
  }
  log_(me.id, '공유 켜기', code + ' ' + String(doc.title || '').slice(0, 30));
  return { ok: true, code: code, ink: !!doc.ink, inkSkipped: !!doc.inkSkipped };
}

/* 로그인 없이 — 공유 코드를 아는 사람만. 공유를 끄면 바로 지워진다 */
function shareGet_(b) {
  var row = shareFind_(String(b.code || ''));
  if (!row) return { ok: false, error: 'notfound', message: '이 공유는 닫혔거나 주소가 맞지 않습니다' };
  var doc = null;
  try { doc = decDoc_(row.enc); } catch (e) { doc = null; }
  if (!doc) return { ok: false, error: 'notfound', message: '공유 내용을 읽지 못했습니다' };
  var views = Number(row.views || 0) + 1;
  try { shares_().getRange(row.row, SHARE_HEAD.indexOf('views') + 1).setValue(views); } catch (e) {}
  return { ok: true, code: String(row.code), doc: doc, owner: String(row.ownerName || '성도'),
           views: views, at: row.updatedAt };
}

function shareDelete_(me, b) {
  var row = shareFind_(String(b.code || ''));
  if (!row) return { ok: true, message: '이미 닫힌 공유입니다' };
  if (String(row.owner) !== String(me.id)) {
    return { ok: false, error: 'forbidden', message: '내 노트만 끌 수 있습니다' };
  }
  shares_().deleteRow(row.row);
  log_(me.id, '공유 끄기', String(row.code));
  return { ok: true };
}

function shareList_(me) {
  var out = shareRows_().filter(function (r) { return String(r.owner) === String(me.id); })
    .map(function (r) {
      return { code: String(r.code), title: String(r.title || ''), date: String(r.date || ''),
               views: Number(r.views || 0), updatedAt: r.updatedAt };
    });
  return { ok: true, shares: out };
}

function passwd_(me, b) {
  var oldPw = String(b.oldPw || ''), newPw = String(b.newPw || '');
  if (!pwOk_(oldPw, me.salt, me.pwHash)) return { ok: false, message: '지금 비밀번호가 맞지 않습니다' };
  if (newPw.length < MIN_PW) return { ok: false, message: '새 비밀번호는 6자 이상으로 해 주세요' };
  var salt = Utilities.getUuid().slice(0, 12);
  var sh = users_();
  sh.getRange(me.row, USER_HEAD.indexOf('salt') + 1).setValue(salt);
  sh.getRange(me.row, USER_HEAD.indexOf('pwHash') + 1).setValue(hashPw_(newPw, salt));
  sh.getRange(me.row, USER_HEAD.indexOf('mustChange') + 1).setValue('N');
  log_(me.id, '비밀번호 변경', '');
  return { ok: true };
}

function profile_(me, b) {
  var sh = users_();
  if (b.name) sh.getRange(me.row, USER_HEAD.indexOf('name') + 1).setValue(String(b.name).slice(0, 40));
  sh.getRange(me.row, USER_HEAD.indexOf('org') + 1).setValue(String(b.org || '').slice(0, 60));
  sh.getRange(me.row, USER_HEAD.indexOf('phone') + 1).setValue(String(b.phone || '').slice(0, 30));
  var u = findUser_(me.id);
  return { ok: true, user: publicUser_(u) };
}

/* ---- 관리자 ---- */
function adminUsers_() {
  var sh = users_();
  var n = sh.getLastRow() - 1;
  if (n <= 0) return { ok: true, users: [] };
  var vals = sh.getRange(2, 1, n, USER_HEAD.length).getValues();
  var out = vals.map(function (v) {
    return { id: String(v[0]), name: String(v[1]), role: String(v[2]), status: String(v[3]),
             org: String(v[6]), createdAt: v[8], approvedAt: v[9], reason: String(v[14] || '') };
  });
  return { ok: true, users: out };
}

function adminDecide_(me, b) {
  var u = findUser_(b.id);
  if (!u) return { ok: false, message: '없는 계정입니다' };
  if (String(u.id) === String(me.id)) return { ok: false, message: '자기 계정은 바꿀 수 없습니다' };
  var sh = users_();
  if (b.ok) {
    sh.getRange(u.row, USER_HEAD.indexOf('status') + 1).setValue('A');
    sh.getRange(u.row, USER_HEAD.indexOf('approvedAt') + 1).setValue(nowIso_());
    sh.getRange(u.row, USER_HEAD.indexOf('approvedBy') + 1).setValue(me.id);
    sh.getRange(u.row, USER_HEAD.indexOf('reason') + 1).setValue('');
    log_(String(u.id), '가입 승인', 'by ' + me.id);
  } else {
    sh.getRange(u.row, USER_HEAD.indexOf('status') + 1).setValue('D');
    sh.getRange(u.row, USER_HEAD.indexOf('reason') + 1).setValue(String(b.reason || '').slice(0, 120));
    log_(String(u.id), '가입 반려', String(b.reason || '') + ' by ' + me.id);
  }
  return { ok: true };
}

function adminRole_(me, b) {
  var u = findUser_(b.id);
  if (!u) return { ok: false, message: '없는 계정입니다' };
  if (String(u.id) === String(me.id)) return { ok: false, message: '자기 권한은 바꿀 수 없습니다' };
  var role = String(b.role) === 'admin' ? 'admin' : 'user';
  if (String(u.role) === 'admin' && role === 'user') {
    /* 마지막 관리자는 내릴 수 없다 */
    var sh0 = users_();
    var n0 = sh0.getLastRow() - 1;
    var vals = sh0.getRange(2, 1, n0, USER_HEAD.length).getValues();
    var admins = vals.filter(function (v) { return String(v[2]) === 'admin' && String(v[3]) === 'A'; }).length;
    if (admins <= 1) return { ok: false, message: '마지막 관리자는 내릴 수 없습니다' };
  }
  users_().getRange(u.row, USER_HEAD.indexOf('role') + 1).setValue(role);
  log_(String(u.id), '권한 변경', role + ' by ' + me.id);
  return { ok: true };
}

function adminPasswd_(me, b) {
  var u = findUser_(b.id);
  if (!u) return { ok: false, message: '없는 계정입니다' };
  var pw = String(b.pw || '');
  if (pw.length < MIN_PW) return { ok: false, message: '6자 이상으로 정해 주세요' };
  var salt = Utilities.getUuid().slice(0, 12);
  var sh = users_();
  sh.getRange(u.row, USER_HEAD.indexOf('salt') + 1).setValue(salt);
  sh.getRange(u.row, USER_HEAD.indexOf('pwHash') + 1).setValue(hashPw_(pw, salt));
  sh.getRange(u.row, USER_HEAD.indexOf('mustChange') + 1).setValue('Y');
  sh.getRange(u.row, USER_HEAD.indexOf('fails') + 1).setValue(0);
  sh.getRange(u.row, USER_HEAD.indexOf('lockUntil') + 1).setValue(0);
  log_(String(u.id), '비밀번호 초기화', 'by ' + me.id);
  return { ok: true };
}

function adminLog_() {
  var sh = logs_();
  var n = sh.getLastRow() - 1;
  if (n <= 0) return { ok: true, log: [] };
  var take = Math.min(n, 200);
  var vals = sh.getRange(sh.getLastRow() - take + 1, 1, take, LOG_HEAD.length).getValues();
  var out = vals.map(function (v) {
    return { at: v[0] instanceof Date ? Utilities.formatDate(v[0], 'Asia/Seoul', 'MM-dd HH:mm') : String(v[0]),
             id: String(v[1]), what: String(v[2]), note: String(v[3]) };
  }).reverse();
  return { ok: true, log: out };
}

/* -------------------------------------------- 준비(처음 한 번만 실행) */
function setupAll() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('BA_SHEET_ID');
  var ss = null;
  if (id) {
    try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; }
  }
  if (!ss) {
    ss = SpreadsheetApp.create('성경노트 동기화 (암호화)');
    props.setProperty('BA_SHEET_ID', ss.getId());
  }
  /* 기본 시트 이름 정리 */
  var first = ss.getSheets()[0];
  if (first.getName() !== T_SETUP && ss.getSheets().length === 1) first.setName(T_SETUP);
  users_(); data_(); logs_(); setup_(); shares_();
  setupOnce();
  var key = props.getProperty('BA_TEXT_KEY');
  if (key) setupSet_('textkey', key);
  return '시트: ' + ss.getUrl() + ' / 준비 완료';
}

/* ------------------------------------------------- 관리자 첫 준비(한 번만) */
function setupOnce() {
  var pw = PropertiesService.getScriptProperties().getProperty('BA_ADMIN_PW') || ADMIN_INIT_PW;
  var aid = adminId_();
  if (!aid) throw new Error('관리자 계정을 찾지 못했습니다 · 스크립트 속성 BA_ADMIN_ID 에 관리자 아이디를 넣어 주세요');
  var u = findUser_(aid);
  if (!u) {
    var salt = Utilities.getUuid().slice(0, 12);
    users_().appendRow([aid, '관리자', 'admin', 'A', salt, hashPw_(pw, salt), '덕신교회', '',
      nowIso_(), nowIso_(), 'system', 'Y', 0, 0, '']);
    log_(aid, '관리자 계정 준비', '');
  } else {
    var sh = users_();
    sh.getRange(u.row, USER_HEAD.indexOf('role') + 1).setValue('admin');
    sh.getRange(u.row, USER_HEAD.indexOf('status') + 1).setValue('A');
    if (PropertiesService.getScriptProperties().getProperty('BA_ADMIN_PW')) {
      var s2 = Utilities.getUuid().slice(0, 12);
      sh.getRange(u.row, USER_HEAD.indexOf('salt') + 1).setValue(s2);
      sh.getRange(u.row, USER_HEAD.indexOf('pwHash') + 1).setValue(hashPw_(pw, s2));
    }
  }
  setupSet_('textkey', PropertiesService.getScriptProperties().getProperty('BA_TEXT_KEY') || setupGet_('textkey'));
  return 'ok';
}


/* ============================================================================
   아래는 AES-256-GCM 순수 JS 구현 (Apps Script 에 암호 API 가 없어 직접 넣음)
   ============================================================================ */
function btoa(s) {
  var b = [];
  for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i); b.push(c > 127 ? c - 256 : c); }
  return Utilities.base64Encode(b);
}
function atob(s) {
  var a = Utilities.base64Decode(String(s)), o = '';
  for (var i = 0; i < a.length; i++) o += String.fromCharCode((a[i] + 256) % 256);
  return o;
}

var AES_SBOX = [
  0x63,0x7c,0x77,0x7b,0xf2,0x6b,0x6f,0xc5,0x30,0x01,0x67,0x2b,0xfe,0xd7,0xab,0x76,
  0xca,0x82,0xc9,0x7d,0xfa,0x59,0x47,0xf0,0xad,0xd4,0xa2,0xaf,0x9c,0xa4,0x72,0xc0,
  0xb7,0xfd,0x93,0x26,0x36,0x3f,0xf7,0xcc,0x34,0xa5,0xe5,0xf1,0x71,0xd8,0x31,0x15,
  0x04,0xc7,0x23,0xc3,0x18,0x96,0x05,0x9a,0x07,0x12,0x80,0xe2,0xeb,0x27,0xb2,0x75,
  0x09,0x83,0x2c,0x1a,0x1b,0x6e,0x5a,0xa0,0x52,0x3b,0xd6,0xb3,0x29,0xe3,0x2f,0x84,
  0x53,0xd1,0x00,0xed,0x20,0xfc,0xb1,0x5b,0x6a,0xcb,0xbe,0x39,0x4a,0x4c,0x58,0xcf,
  0xd0,0xef,0xaa,0xfb,0x43,0x4d,0x33,0x85,0x45,0xf9,0x02,0x7f,0x50,0x3c,0x9f,0xa8,
  0x51,0xa3,0x40,0x8f,0x92,0x9d,0x38,0xf5,0xbc,0xb6,0xda,0x21,0x10,0xff,0xf3,0xd2,
  0xcd,0x0c,0x13,0xec,0x5f,0x97,0x44,0x17,0xc4,0xa7,0x7e,0x3d,0x64,0x5d,0x19,0x73,
  0x60,0x81,0x4f,0xdc,0x22,0x2a,0x90,0x88,0x46,0xee,0xb8,0x14,0xde,0x5e,0x0b,0xdb,
  0xe0,0x32,0x3a,0x0a,0x49,0x06,0x24,0x5c,0xc2,0xd3,0xac,0x62,0x91,0x95,0xe4,0x79,
  0xe7,0xc8,0x37,0x6d,0x8d,0xd5,0x4e,0xa9,0x6c,0x56,0xf4,0xea,0x65,0x7a,0xae,0x08,
  0xba,0x78,0x25,0x2e,0x1c,0xa6,0xb4,0xc6,0xe8,0xdd,0x74,0x1f,0x4b,0xbd,0x8b,0x8a,
  0x70,0x3e,0xb5,0x66,0x48,0x03,0xf6,0x0e,0x61,0x35,0x57,0xb9,0x86,0xc1,0x1d,0x9e,
  0xe1,0xf8,0x98,0x11,0x69,0xd9,0x8e,0x94,0x9b,0x1e,0x87,0xe9,0xce,0x55,0x28,0xdf,
  0x8c,0xa1,0x89,0x0d,0xbf,0xe6,0x42,0x68,0x41,0x99,0x2d,0x0f,0xb0,0x54,0xbb,0x16
];
var AES_RCON = [0x01,0x02,0x04,0x08,0x10,0x20,0x40,0x80,0x1b,0x36];

function aesXtime_(b){ return ((b << 1) ^ ((b & 0x80) ? 0x1b : 0)) & 0xff; }
function aesMul_(a, b){
  var r = 0;
  while (b){ if (b & 1) r ^= a; a = aesXtime_(a); b >>= 1; }
  return r & 0xff;
}
function aesExpandKey_(key){
  var w = [], i, t0, t1, t2, t3, tmp;
  for (i = 0; i < 8; i++) w[i] = [key[4*i], key[4*i+1], key[4*i+2], key[4*i+3]];
  for (i = 8; i < 60; i++){
    t0 = w[i-1][0]; t1 = w[i-1][1]; t2 = w[i-1][2]; t3 = w[i-1][3];
    if (i % 8 === 0){
      tmp = t0;
      t0 = AES_SBOX[t1] ^ AES_RCON[(i/8) - 1]; t1 = AES_SBOX[t2]; t2 = AES_SBOX[t3]; t3 = AES_SBOX[tmp];
    } else if (i % 8 === 4){
      t0 = AES_SBOX[t0]; t1 = AES_SBOX[t1]; t2 = AES_SBOX[t2]; t3 = AES_SBOX[t3];
    }
    w[i] = [(w[i-8][0]^t0)&0xff, (w[i-8][1]^t1)&0xff, (w[i-8][2]^t2)&0xff, (w[i-8][3]^t3)&0xff];
  }
  return w;
}
function aesAddKey_(s, w, round){
  for (var c = 0; c < 4; c++){
    var k = w[round*4 + c];
    s[4*c] ^= k[0]; s[4*c+1] ^= k[1]; s[4*c+2] ^= k[2]; s[4*c+3] ^= k[3];
  }
}
function aesSub_(s){ for (var i = 0; i < 16; i++) s[i] = AES_SBOX[s[i]]; }
function aesShift_(s){
  var t;
  t = s[1]; s[1] = s[5]; s[5] = s[9]; s[9] = s[13]; s[13] = t;
  t = s[2]; s[2] = s[10]; s[10] = t; t = s[6]; s[6] = s[14]; s[14] = t;
  t = s[3]; s[3] = s[15]; s[15] = s[11]; s[11] = s[7]; s[7] = t;
}
function aesMix_(s){
  for (var c = 0; c < 4; c++){
    var i = 4*c, a0 = s[i], a1 = s[i+1], a2 = s[i+2], a3 = s[i+3];
    s[i]   = aesMul_(a0,2) ^ aesMul_(a1,3) ^ a2 ^ a3;
    s[i+1] = a0 ^ aesMul_(a1,2) ^ aesMul_(a2,3) ^ a3;
    s[i+2] = a0 ^ a1 ^ aesMul_(a2,2) ^ aesMul_(a3,3);
    s[i+3] = aesMul_(a0,3) ^ a1 ^ a2 ^ aesMul_(a3,2);
  }
}
function aesEncBlock_(w, block){
  var s = block.slice(0, 16);
  aesAddKey_(s, w, 0);
  for (var r = 1; r <= 13; r++){ aesSub_(s); aesShift_(s); aesMix_(s); aesAddKey_(s, w, r); }
  aesSub_(s); aesShift_(s); aesAddKey_(s, w, 14);
  return s;
}
/* GF(2^128) 곱 — 4워드(128비트) 피연산자 */
function aesGfMul_(x, y){
  var z0 = 0, z1 = 0, z2 = 0, z3 = 0;
  var v0 = x[0]>>>0, v1 = x[1]>>>0, v2 = x[2]>>>0, v3 = x[3]>>>0;
  for (var i = 0; i < 128; i++){
    var bit = (y[i >> 5] >>> (31 - (i & 31))) & 1;
    if (bit){ z0 ^= v0; z1 ^= v1; z2 ^= v2; z3 ^= v3; }
    var lsb = v3 & 1;
    v3 = (v3 >>> 1) | ((v2 & 1) << 31);
    v2 = (v2 >>> 1) | ((v1 & 1) << 31);
    v1 = (v1 >>> 1) | ((v0 & 1) << 31);
    v0 = v0 >>> 1;
    if (lsb) v0 ^= 0xe1000000;
  }
  return [z0>>>0, z1>>>0, z2>>>0, z3>>>0];
}
function aesBytesToWords_(b, off){
  return [
    ((b[off]<<24) | (b[off+1]<<16) | (b[off+2]<<8) | b[off+3])>>>0,
    ((b[off+4]<<24) | (b[off+5]<<16) | (b[off+6]<<8) | b[off+7])>>>0,
    ((b[off+8]<<24) | (b[off+9]<<16) | (b[off+10]<<8) | b[off+11])>>>0,
    ((b[off+12]<<24) | (b[off+13]<<16) | (b[off+14]<<8) | b[off+15])>>>0
  ];
}
function aesWordsToBytes_(w){
  var o = [];
  for (var i = 0; i < 4; i++) o.push((w[i]>>>24)&0xff, (w[i]>>>16)&0xff, (w[i]>>>8)&0xff, w[i]&0xff);
  return o;
}
function aesGhash_(h, aad, ct){
  var y = [0,0,0,0];
  function run(bytes, count){
    var i = 0;
    for (; i + 16 <= count; i += 16){
      var b = aesBytesToWords_(bytes, i);
      y = aesGfMul_([(y[0]^b[0])>>>0, (y[1]^b[1])>>>0, (y[2]^b[2])>>>0, (y[3]^b[3])>>>0], h);
    }
    if (i < count){
      var last = [];
      for (var j = 0; j < 16; j++) last.push(i + j < count ? bytes[i+j] : 0);
      var b2 = aesBytesToWords_(last, 0);
      y = aesGfMul_([(y[0]^b2[0])>>>0, (y[1]^b2[1])>>>0, (y[2]^b2[2])>>>0, (y[3]^b2[3])>>>0], h);
    }
  }
  run(aad, aad.length);
  run(ct, ct.length);
  var la = aad.length * 8, lc = ct.length * 8;
  /* 길이 블록: 64비트 len(A) || 64비트 len(C) (빅엔디언) */
  var lenBlock = [
    0, 0, 0, 0,
    (la>>>24)&0xff, (la>>>16)&0xff, (la>>>8)&0xff, la&0xff,
    0, 0, 0, 0,
    (lc>>>24)&0xff, (lc>>>16)&0xff, (lc>>>8)&0xff, lc&0xff
  ];
  var lb = aesBytesToWords_(lenBlock, 0);
  y = aesGfMul_([(y[0]^lb[0])>>>0, (y[1]^lb[1])>>>0, (y[2]^lb[2])>>>0, (y[3]^lb[3])>>>0], h);
  return aesWordsToBytes_(y);
}
function aesUtf8_(str){
  var out = [], i, c, c2;
  for (i = 0; i < str.length; i++){
    c = str.charCodeAt(i);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0xd800 || c >= 0xe000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else {
      c2 = str.charCodeAt(++i);
      var cp = 0x10000 + (((c & 0x3ff) << 10) | (c2 & 0x3ff));
      out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    }
  }
  return out;
}
function aesFromUtf8_(bytes){
  var s = '', i = 0, c;
  while (i < bytes.length){
    c = bytes[i++];
    if (c < 0x80) s += String.fromCharCode(c);
    else if (c < 0xe0) s += String.fromCharCode(((c & 0x1f) << 6) | (bytes[i++] & 63));
    else if (c < 0xf0) s += String.fromCharCode(((c & 0x0f) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63));
    else {
      var cp = ((c & 0x07) << 18) | ((bytes[i++] & 63) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63);
      cp -= 0x10000;
      s += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    }
  }
  return s;
}
function aesB64_(bytes){
  var bin = '';
  for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}
function aesUnb64_(str){
  var bin = atob(str), o = [];
  for (var i = 0; i < bin.length; i++) o.push(bin.charCodeAt(i));
  return o;
}

/* key 32바이트 · iv 12바이트 → {ct, tag} */
function aesGcmSeal_(key, iv, pt){
  var w = aesExpandKey_(key);
  var h = aesBytesToWords_(aesEncBlock_(w, [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]), 0);
  var j0 = iv.concat([0,0,0,1]);
  var ct = [], i, counter = 2;
  for (i = 0; i < pt.length; i += 16){
    var cb = j0.slice(0, 12).concat([(counter>>>24)&0xff, (counter>>>16)&0xff, (counter>>>8)&0xff, counter&0xff]);
    var ks = aesEncBlock_(w, cb);
    for (var j = 0; j < 16 && i + j < pt.length; j++) ct.push(pt[i+j] ^ ks[j]);
    counter++;
  }
  var s = aesGhash_(h, [], ct);
  var ek = aesEncBlock_(w, j0);
  var tag = [];
  for (i = 0; i < 16; i++) tag.push(s[i] ^ ek[i]);
  return { ct: ct, tag: tag };
}

/* → 평문 배열 (태그가 맞지 않으면 null) */
function aesGcmOpen_(key, iv, ct, tag){
  var w = aesExpandKey_(key);
  var h = aesBytesToWords_(aesEncBlock_(w, [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]), 0);
  var s = aesGhash_(h, [], ct);
  var j0 = iv.concat([0,0,0,1]);
  var ek = aesEncBlock_(w, j0);
  for (var i = 0; i < 16; i++){ if ((s[i] ^ ek[i]) !== tag[i]) return null; }
  var pt = [], counter = 2;
  for (i = 0; i < ct.length; i += 16){
    var cb = j0.slice(0, 12).concat([(counter>>>24)&0xff, (counter>>>16)&0xff, (counter>>>8)&0xff, counter&0xff]);
    var ks = aesEncBlock_(w, cb);
    for (var j = 0; j < 16 && i + j < ct.length; j++) pt.push(ct[i+j] ^ ks[j]);
    counter++;
  }
  return pt;
}

/* ===== 저장 형식 도우미 (시트 칸 값 감싸기) ===== */
var ENC_PREFIX = 'enc1:';

function encStr_(plain, keyB64){
  if (plain === null || plain === undefined || plain === '') return '';
  var key = aesUnb64_(keyB64);
  var seed = String(Math.random()) + '|' + String(Date.now()) + '|' + String(plain.length);
  var dig = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, seed, Utilities.Charset.UTF_8);
  var iv = [];
  for (var i = 0; i < 12; i++) iv.push((dig[i] + 256) % 256);
  var sealed = aesGcmSeal_(key, iv, aesUtf8_(String(plain)));
  return ENC_PREFIX + aesB64_(iv) + ':' + aesB64_(sealed.ct.concat(sealed.tag));
}

function decStr_(v, keyB64){
  if (v === null || v === undefined) return '';
  var s = String(v);
  if (s.indexOf(ENC_PREFIX) !== 0) return s;          /* 옛 평문은 그대로 */
  try {
    var parts = s.slice(ENC_PREFIX.length).split(':');
    var iv = aesUnb64_(parts[0]);
    var all = aesUnb64_(parts[1]);
    var pt = aesGcmOpen_(aesUnb64_(keyB64), iv, all.slice(0, all.length - 16), all.slice(all.length - 16));
    return pt ? aesFromUtf8_(pt) : '';
  } catch (e){
    return '';
  }
}

function isEnc_(v){ return String(v === null || v === undefined ? '' : v).indexOf(ENC_PREFIX) === 0; }
