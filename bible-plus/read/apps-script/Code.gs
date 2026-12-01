/* ============================================================================
   새한글 성경통독 동기화 API (구글 Apps Script 웹앱)
   ----------------------------------------------------------------------------
   · 자료 그릇: 구글 시트 「새한글 성경통독 동기화 (암호화)」
   · 모든 요청은 JSON(doPost) 또는 ?action=…&token=…(doGet)
   · 로그인은 서버가 직접 확인하고 12시간 서명(HMAC-SHA256) 토큰을 발급한다.
   · 계정·묵상·기도·진도·본문은 시트에 AES-256-GCM 으로 암호화해 저장한다.
   · 성경 본문은 로그인 토큰이 있어야 한 장씩 내려간다.
   ============================================================================ */

var SHEET_ID = '1pDgklet7vOmnH5bjt5Xj5lefhiDc6s0_fy9mDUML8rA';
var BIBLE_FILE_ID = '1AVGuJ0hvf4U6LB1Y1tCs4TQ5QYkIyoRZ';     // 성경 본문 JSON (Drive 파일 id)

var T_SETUP = '설정', T_USERS = '계정', T_DATA = '자료', T_TEXT = '본문',
    T_TEXT_NKRV = '본문개역개정', T_LOG = '보안로그', T_BACKUP = '백업';
var BIBLE_NKRV_FILE_ID = '11tJPJsJHKBPZWeuMHRbpT0X2atWcvftL';   // 개역개정 본문 JSON (Drive 파일 id) — 스크립트 속성 BIBLE_NKRV_FILE 로도 넣을 수 있다

var USER_HEAD = ['id', 'name', 'role', 'status', 'salt', 'pwHash', 'org', 'phone', 'email',
                 'note', 'createdAt', 'approvedAt', 'approvedBy', 'mustChange', 'fails', 'lockUntil', 'reason'];
var DATA_HEAD = ['uid', 'kind', 'id', 'scope', 'enc', 'createdAt', 'updatedAt', 'deleted'];
var TEXT_HEAD = ['book', 'ch', 'enc'];

var ADMIN_ID_HASH = 'cd000254ef41d2939d6e352563a307e97988d726ba14a72ee33d39bc8a6df93b';          /* 관리자 계정 아이디의 SHA-256 — 평문은 코드에 두지 않는다 */

/* 관리자 계정 판별 (2026-12-02) — 아이디 평문 대신 SHA-256(아이디)으로 비교한다 */
function sha256Hex_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}
function isAdminId_(id) { return sha256Hex_(String(id == null ? '' : id).trim().toLowerCase()) === ADMIN_ID_HASH; }

function adminId_(t) {
  var p = PropertiesService.getScriptProperties().getProperty('BIBLE_ADMIN_ID');
  if (p) return String(p).trim().toLowerCase();
  var rows = t.users.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) { if (isAdminId_(rows[i][0])) return String(rows[i][0]).trim().toLowerCase(); }
  return '';
}
var ADMIN_INIT_PW = 'PENDING';   /* 실제 값은 스크립트 속성 BIBLE_ADMIN_PW 에 넣는다 (코드·저장소에 남기지 않음) */
var MIN_PW = 6;
var TOKEN_HOURS = 12;
var LOCK_MINUTES = 15;
var MAX_FAILS = 5;
var SEC_LOG_MAX = 3000;
var BACKUP_DAYS = 7;
var LOCK_MS = 15000;
/* 공동체에 함께 보이는 자료 종류 (일정·모임·모임원·모임 진도 포함) */
var PUBLIC_KINDS = { note: 1, prayer: 1, comment: 1, reaction: 1,
                     event: 1, group: 1, gmember: 1, gread: 1, plan: 1 };

var DATA_KEY_CACHE_ = null, SEC_KEY_CACHE_ = null, OFFSET_CACHE_ = null;

/* ---------------------------------------------------------------- 진입점 */
function doGet(e) {
  var p = (e && e.parameter) || {};
  return handle(p.action || 'info', p, p);
}

function doPost(e) {
  var body = {};
  var raw = e && e.postData ? e.postData.contents : '';
  try { body = JSON.parse(raw || '{}'); } catch (err) { body = {}; }
  var p = (e && e.parameter) || {};
  return handle(body.action || p.action || 'info', body, p);
}

var MUTATING_ = { signup: 1, login: 1, logout: 1, change_password: 1, save: 1, del: 1,
                  admin_decide: 1, admin_reset_pw: 1, admin_user_save: 1, admin_import_text: 1,
                  admin_set_role: 1, admin_group_member: 1 };

function handle(action, body, p) {
  var out = {};
  var tRef = null;
  /* 자료를 바꾸는 요청만 잠금을 잡는다 (읽기는 기다리지 않게) */
  var lock = MUTATING_[action] ? LockService.getScriptLock() : null;
  try {
    if (lock) lock.waitLock(LOCK_MS);
    var t = ensureTabs_();
    tRef = t;

    if (action === 'info' || action === 'setup_state') {
      out = info_(t);
    } else if (action === 'signup_check') {
      out = signupCheck_(t, body);
    } else if (action === 'signup') {
      out = signup_(t, body, p);
    } else if (action === 'login') {
      out = login_(t, body, p);
    } else if (action === 'logout') {
      out = logout_(t, body, p);
    } else {
      var auth = authOf_(t, body, p);
      if (!auth) {
        out = { ok: false, error: 'unauthorized', needLogin: true, message: '로그인이 필요합니다.' };
      } else if (auth.mustChange && action !== 'me' && action !== 'logout' && action !== 'change_password') {
        out = { ok: false, error: 'must_change_password', needPwChange: true,
                message: '처음 받은 비밀번호입니다. 비밀번호를 바꾸면 이어서 쓸 수 있습니다.' };
      } else if (action === 'me') {
        out = { ok: true, user: pubUser_(auth), exp: auth.exp, serverTime: Date.now(),
                audioVoice: audioAllowed_(t, auth), audioAllowId: String(t.setupMap.audioAllowId || '') };
      } else if (action === 'change_password') {
        out = changePassword_(t, auth, body, p);
      } else if (action === 'text') {
        out = text_(t, auth, body);
      } else if (action === 'sync') {
        out = sync_(t, auth, body);
      } else if (action === 'save') {
        out = save_(t, auth, body);
      } else if (action === 'del') {
        out = del_(t, auth, body);
      } else if (action === 'admin_users') {
        out = adminOnly_(auth, function () { return adminUsers_(t); });
      } else if (action === 'admin_decide') {
        out = adminOnly_(auth, function () { return adminDecide_(t, auth, body); });
      } else if (action === 'admin_reset_pw') {
        out = adminOnly_(auth, function () { return adminResetPw_(t, auth, body); });
      } else if (action === 'admin_user_save') {
        out = adminOnly_(auth, function () { return adminUserSave_(t, auth, body); });
      } else if (action === 'admin_set_role') {
        out = adminOnly_(auth, function () { return adminSetRole_(t, auth, body); });
      } else if (action === 'admin_group_member') {
        out = adminOnly_(auth, function () { return adminGroupMember_(t, auth, body); });
      } else if (action === 'admin_log') {
        out = adminOnly_(auth, function () { return adminLog_(t); });
      } else if (action === 'admin_import_text') {
        out = adminOnly_(auth, function () { return adminImportText_(t, body); });
      } else if (action === 'audio') {
        out = audio_(t, auth, body);
      } else if (action === 'admin_audio_allow') {
        out = adminOnly_(auth, function () { return adminAudioAllow_(t, auth, body); });
      } else if (action === 'bible_status') {
        out = bibleStatus_(t);
      } else {
        out = { ok: false, error: 'unknown_action', message: '알 수 없는 요청입니다.' };
      }
      if (out && out.ok && AUDIT_[action]) {
        audit_(t.ss, auth.id, action, '성공', clientOf_(body, p), auditNote_(action, out));
      }
    }
  } catch (err) {
    out = { ok: false, error: 'server_error', message: String((err && err.message) || err) };
  } finally {
    if (lock) { try { lock.releaseLock(); } catch (e2) {} }
  }
  /* 하루 한 번 백업은 요청 처리가 끝난 뒤에 따로 잡고 한다 (응답을 붙잡지 않게) */
  try { if (tRef) backupIfDue_(tRef.ss); } catch (eB) {}
  out.action = action;
  out.serverTime = Date.now();
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

var AUDIT_ = { login: 1, signup: 1, change_password: 1, admin_decide: 1, admin_reset_pw: 1, admin_user_save: 1,
               admin_audio_allow: 1, admin_set_role: 1, admin_group_member: 1, del: 1 };

function adminOnly_(auth, fn) {
  if (!auth || auth.role !== 'admin') return { ok: false, error: 'forbidden', message: '관리자만 할 수 있습니다.' };
  return fn();
}

function clientOf_(body, p) {
  var ua = String((body && body.ua) || (p && p.ua) || '');
  return ua.slice(0, 120);
}

function auditNote_(action, out) {
  if (action === 'admin_decide') return (out && out.result) || '';
  if (action === 'admin_audio_allow') return String((out && out.allowedId) || '해제');
  if (action === 'admin_set_role') return String((out && out.id) || '') + ' / ' + String((out && out.role) || '');
  if (action === 'admin_group_member') return String((out && out.uid) || '') + ' / ' + String((out && out.gid) || '');
  if (action === 'signup') return (out && out.user && out.user.id) || '';
  return '';
}

/* ---------------------------------------------------------------- 시트 */
function getSheet_() {
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;
  return SpreadsheetApp.openById(SHEET_ID);
}

function ensureTabs_() {
  var ss = getSheet_();
  var t = { ss: ss };
  t.setup = tab_(ss, T_SETUP, ['key', 'value']);
  t.users = tab_(ss, T_USERS, USER_HEAD);
  t.data = tab_(ss, T_DATA, DATA_HEAD);
  t.text = tab_(ss, T_TEXT, TEXT_HEAD);
  t.text2 = tab_(ss, T_TEXT_NKRV, TEXT_HEAD);
  t.log = tab_(ss, T_LOG, ['시각', '아이디', '작업', '결과', '기기', '비고']);
  t.back = tab_(ss, T_BACKUP, ['시각', '내용', 'enc']);
  t.setupMap = readSetup_(t.setup);
  if (!t.setupMap.adminSeeded) seedAdmin_(t);
  return t;
}

function tab_(ss, name, head) {
  var sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  if (head && head.length) ensureHead_(sh, head);
  return sh;
}

/* 머리글 줄이 없으면 맨 위에 넣는다 (시트를 손으로 만들어 둔 경우에도 안전) */
function ensureHead_(sh, head) {
  var same = false;
  if (sh.getLastRow() > 0) {
    var cur = sh.getRange(1, 1, 1, head.length).getValues()[0];
    same = true;
    for (var i = 0; i < head.length; i++) {
      if (String(cur[i]) !== String(head[i])) { same = false; break; }
    }
  }
  if (!same) {
    if (sh.getLastRow() > 0) sh.insertRowBefore(1);
    sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
  }
  try { sh.setFrozenRows(1); } catch (e) {}
  return sh;
}

function readSetup_(sh) {
  var map = {};
  var v = sh.getDataRange().getValues();
  for (var i = 1; i < v.length; i++) {
    if (v[i][0]) map[String(v[i][0])] = v[i][1];
  }
  return map;
}

function setSetup_(sh, key, value) {
  var v = sh.getDataRange().getValues();
  for (var i = 1; i < v.length; i++) {
    if (String(v[i][0]) === key) { sh.getRange(i + 1, 2).setValue(value); return; }
  }
  sh.appendRow([key, value]);
}

function adminInitPw_() {
  var v = PropertiesService.getScriptProperties().getProperty('BIBLE_ADMIN_PW');
  return v || ADMIN_INIT_PW;
}

function seedAdmin_(t) {
  var rows = t.users.getDataRange().getValues();
  for (var i = 0; i < rows.length; i++) {
    if (isAdminId_(rows[i][0])) { setSetup_(t.setup, 'adminSeeded', 'yes'); return; }
  }
  var salt = newSalt_();
  var aid = adminId_(t);
  if (!aid) throw new Error('관리자 계정을 찾지 못했습니다 · 스크립트 속성 BIBLE_ADMIN_ID 에 관리자 아이디를 넣어 주세요');
  t.users.appendRow([aid, '관리자', 'admin', 'A', salt, hashPw_(salt, adminInitPw_()),
    '덕신교회', '', '', '', now_(), now_(), 'system', '', 0, 0, '']);
  setSetup_(t.setup, 'adminSeeded', 'yes');
}

function now_() { return new Date().toISOString(); }

function readTable_(sh) {
  var v = sh.getDataRange().getValues();
  var head = v.shift() || [];
  var out = [];
  for (var i = 0; i < v.length; i++) {
    if (!v[i][0] && !v[i][1]) continue;
    var o = { _row: i + 2 };
    for (var c = 0; c < head.length; c++) o[String(head[c])] = v[i][c];
    out.push(o);
  }
  return out;
}

/* ---------------------------------------------------------------- 계정·토큰 */
function newSalt_() {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
    String(Math.random()) + String(Date.now()) + 'bible')).slice(0, 16);
}

function hashPw_(salt, pw) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(salt) + ':' + String(pw), Utilities.Charset.UTF_8);
  var s = '';
  for (var i = 0; i < bytes.length; i++) {
    var b = (bytes[i] + 256) % 256;
    s += (b < 16 ? '0' : '') + b.toString(16);
  }
  return s;
}

function secKey_() {
  if (SEC_KEY_CACHE_) return SEC_KEY_CACHE_;
  var props = PropertiesService.getScriptProperties();
  var k = props.getProperty('BIBLE_SEC_KEY');
  if (!k) {
    k = Utilities.base64Encode(Utilities.getUuid() + Utilities.getUuid());
    props.setProperty('BIBLE_SEC_KEY', k);
  }
  SEC_KEY_CACHE_ = k;
  return k;
}

function dataKey_() {
  if (DATA_KEY_CACHE_) return DATA_KEY_CACHE_;
  var props = PropertiesService.getScriptProperties();
  var k = props.getProperty('BIBLE_DATA_KEY');
  if (!k) {
    k = Utilities.base64Encode(Utilities.getUuid() + Utilities.getUuid());
    props.setProperty('BIBLE_DATA_KEY', k);
  }
  DATA_KEY_CACHE_ = k;
  return k;
}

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
  var expect = sign_(parts[0]);
  if (expect !== parts[1]) return null;
  var obj;
  try { obj = JSON.parse(unb64url_(parts[0])); } catch (e) { return null; }
  if (!obj || !obj.u || Number(obj.exp) < Date.now()) return null;
  return obj;
}

function findUser_(t, id) {
  var list = readTable_(t.users);
  for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(id)) return list[i];
  return null;
}

function pubUser_(u) {
  return { id: u.id, name: u.name, role: u.role, status: u.status, org: u.org || '',
           mustChange: !!u.mustChange, exp: u.exp || 0 };
}

function authOf_(t, body, p) {
  var token = String((body && body.token) || (p && p.token) || '');
  var c = readToken_(token);
  if (!c) return null;
  var u = findUser_(t, c.u);
  if (!u || !String(u.pwHash || '')) {
    Utilities.sleep(400);          /* 다른 실행이 그 줄을 쓰는 중이었을 수 있다 */
    u = findUser_(t, c.u);
  }
  if (!u) return null;
  if (String(u.status) !== 'A') return null;
  if (String(u.pwHash).slice(0, 16) !== String(c.pv)) return null;
  u.exp = c.exp;
  u.mustChange = !!u.mustChange;
  return u;
}

/* ---------------------------------------------------------------- 로그인 */
function signupCheck_(t, body) {
  var id = String(body.id || '').trim();
  if (!id) return { ok: true, available: false, status: 'none', message: '아이디를 적어 주세요.' };
  var u = findUser_(t, id);
  if (!u) return { ok: true, available: true, status: 'none' };
  var st = String(u.status);
  if (st === 'P') return { ok: true, available: false, status: 'pending', message: '이미 신청되어 승인을 기다리는 아이디입니다.' };
  if (st === 'A') return { ok: true, available: false, status: 'active', message: '이미 쓰고 있는 아이디입니다.' };
  return { ok: true, available: true, status: 'rejected', message: '다시 신청할 수 있는 아이디입니다.' };
}

function validId_(id) { return /^[가-힣a-zA-Z0-9_]{2,20}$/.test(id); }

function signup_(t, body, p) {
  var id = String(body.id || '').trim();
  var pw = String(body.pw || '');
  var name = String(body.name || '').trim();
  var org = String(body.org || '').trim();
  var phone = String(body.phone || '').trim();
  var email = String(body.email || '').trim();
  var note = String(body.note || '').trim();
  if (!validId_(id)) return { ok: false, error: 'bad_id', message: '아이디는 한글·영문·숫자 2~20자로 적어 주세요.' };
  if (pw.length < MIN_PW) return { ok: false, error: 'bad_pw', message: '비밀번호는 ' + MIN_PW + '자 이상으로 정해 주세요.' };
  if (!name) return { ok: false, error: 'bad_name', message: '이름을 적어 주세요.' };
  if (!org) return { ok: false, error: 'bad_org', message: '소속(부서·구역)을 적어 주세요.' };
  var u = findUser_(t, id);
  if (u && String(u.status) === 'A') return { ok: false, error: 'dup_id', message: '이미 쓰고 있는 아이디입니다.' };
  if (u && String(u.status) === 'P') return { ok: false, error: 'dup_pending', message: '이미 신청되어 승인을 기다리고 있습니다.' };
  var salt = newSalt_();
  var row = [id, name, 'member', 'P', salt, hashPw_(salt, pw), org, phone, email, note,
             now_(), '', '', '', 0, 0, ''];
  if (u) {
    t.users.getRange(u._row, 1, 1, row.length).setValues([row]);
  } else {
    t.users.appendRow(row);
  }
  audit_(t.ss, id, 'signup', '신청', clientOf_(body, p), name + ' / ' + org);
  return { ok: true, status: 'pending', message: '가입 신청을 받았습니다. 관리자가 승인하면 로그인할 수 있습니다.' };
}

function login_(t, body, p) {
  var id = String(body.id || '').trim();
  var pw = String(body.pw || '');
  var u = findUser_(t, id);
  var lk = lockGet_(id);
  if (lk.until && lk.until > Date.now()) {
    var mins = Math.ceil((lk.until - Date.now()) / 60000);
    return { ok: false, error: 'locked', message: '비밀번호를 여러 번 잘못 넣었습니다. ' + mins + '분 뒤에 다시 해 주세요.' };
  }
  if (!u) {
    bumpFail_(id);
    audit_(t.ss, id, 'login', '실패', clientOf_(body, p), '없는 아이디');
    return { ok: false, error: 'bad_credentials', message: '아이디 또는 비밀번호가 맞지 않습니다.' };
  }
  if (hashPw_(u.salt, pw) !== String(u.pwHash)) {
    bumpFail_(id);
    audit_(t.ss, id, 'login', '실패', clientOf_(body, p), '비밀번호 불일치');
    return { ok: false, error: 'bad_credentials', message: '아이디 또는 비밀번호가 맞지 않습니다.' };
  }
  var st = String(u.status);
  if (st === 'P') {
    return { ok: false, error: 'pending', message: '아직 관리자 승인 전입니다. 승인되면 로그인할 수 있습니다.' };
  }
  if (st === 'R') {
    return { ok: false, error: 'rejected', message: '가입이 반려되었습니다. 사유: ' + String(u.reason || '') + ' — 다시 신청해 주세요.' };
  }
  if (st !== 'A') {
    return { ok: false, error: 'disabled', message: '지금은 사용할 수 없는 계정입니다. 관리자에게 문의해 주세요.' };
  }
  t.users.getRange(u._row, 15, 1, 2).setValues([[0, 0]]);
  lockClear_(id);
  audit_(t.ss, id, 'login', '성공', clientOf_(body, p), String(u.name || ''));
  var token = makeToken_(u);
  var exp = Date.now() + TOKEN_HOURS * 3600 * 1000;
  return { ok: true, token: token, exp: exp, user: { id: u.id, name: u.name, role: u.role, status: u.status,
    org: u.org || '', mustChange: !!u.mustChange },
    audioVoice: audioAllowed_(t, u) };
}

function logout_(t, body, p) {
  var c = readToken_(String(body.token || ''));
  if (c) audit_(t.ss, c.u, 'logout', '성공', clientOf_(body, p), '');
  return { ok: true };
}

function isDefaultPw_(salt, pw) { return false; }

function lockKey_(id) { return 'lk:' + String(id); }
function lockGet_(id) {
  try {
    var s = PropertiesService.getScriptProperties().getProperty(lockKey_(id));
    return s ? JSON.parse(s) : { fails: 0, until: 0 };
  } catch (e) { return { fails: 0, until: 0 }; }
}
function lockSet_(id, st) { PropertiesService.getScriptProperties().setProperty(lockKey_(id), JSON.stringify(st)); }
function lockClear_(id) { PropertiesService.getScriptProperties().deleteProperty(lockKey_(id)); }

function bumpFail_(id) {
  var st = lockGet_(id);
  st.fails = Number(st.fails || 0) + 1;
  if (st.fails >= MAX_FAILS) {
    st.until = Date.now() + LOCK_MINUTES * 60000;
    st.fails = 0;
  }
  lockSet_(id, st);
}

function changePassword_(t, auth, body, p) {
  var oldPw = String(body.old || '');
  var newPw = String(body.new || '');
  if (newPw.length < MIN_PW) return { ok: false, error: 'bad_pw', message: '새 비밀번호는 ' + MIN_PW + '자 이상으로 정해 주세요.' };
  if (hashPw_(auth.salt, oldPw) !== String(auth.pwHash)) {
    return { ok: false, error: 'bad_old', message: '지금 쓰는 비밀번호가 맞지 않습니다.' };
  }
  var salt = newSalt_();
  var hash = hashPw_(salt, newPw);
  t.users.getRange(auth._row, 5, 1, 6).setValues([[salt, hash, auth.org, auth.phone, auth.email, auth.note]]);
  t.users.getRange(auth._row, 14).setValue('');
  auth.salt = salt; auth.pwHash = hash; auth.mustChange = false;
  var token = makeToken_(auth);
  audit_(t.ss, auth.id, 'change_password', '성공', clientOf_(body, p), '');
  return { ok: true, token: token, exp: Date.now() + TOKEN_HOURS * 3600 * 1000,
           user: { id: auth.id, name: auth.name, role: auth.role, status: auth.status, org: auth.org } };
}

/* ---------------------------------------------------------------- 관리자 */
/* 관리자 화면에 필요한 것: 회원 목록 + 모임 목록 + 회원별 소속 모임 */
function adminUsers_(t) {
  var rows = readTable_(t.users);
  var out = rows.map(function (u) {
    return { id: u.id, name: u.name, role: u.role, status: u.status, org: u.org || '',
             phone: u.phone || '', email: u.email || '', note: u.note || '',
             createdAt: u.createdAt, approvedAt: u.approvedAt, approvedBy: u.approvedBy,
             reason: u.reason || '', mustChange: !!u.mustChange,
             audio: String(u.role) === 'admin' || String(u.id) === String(t.setupMap.audioAllowId || '') };
  });
  /* 모임 목록과 소속(모임원) 관계 — 직권 등록·제외 화면에 쓴다 */
  var groups = [], members = {}, seen = {}, datas = readTable_(t.data), key = dataKey_();
  for (var i = 0; i < datas.length; i++) {
    var r = datas[i], kind = String(r.kind);
    if (String(r.deleted) === '1') continue;
    if (kind !== 'group' && kind !== 'gmember') continue;
    var d = null;
    try { d = JSON.parse(decStr_(r.enc, key) || 'null'); } catch (e) { d = null; }
    if (!d) continue;
    if (kind === 'group') {
      if (!d.id || d.deleted || seen['g:' + d.id]) continue;
      seen['g:' + d.id] = 1;
      groups.push({ id: String(d.id), name: String(d.name || ''), code: String(d.code || ''),
                    leaderId: String(d.leaderId || ''), leaderName: String(d.leaderName || '') });
    } else if (d.gid && d.uid) {
      var k = String(d.uid);
      members[k] = members[k] || [];
      if (members[k].indexOf(String(d.gid)) < 0) members[k].push(String(d.gid));
    }
  }
  groups.sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
  return { ok: true, users: out, audioAllowId: String(t.setupMap.audioAllowId || ''),
           groups: groups, members: members };
}

/* 관리자 권한을 다른 회원에게 주거나 되돌린다.
   · 내 계정의 권한은 스스로 바꾸지 못한다 (관리자가 잠기지 않게)
   · 마지막 관리자는 일반 회원으로 내릴 수 없다 */
function adminSetRole_(t, auth, body) {
  var id = String(body.id || '').trim();
  var role = String(body.role || '').trim();
  if (role !== 'admin' && role !== 'member') return { ok: false, error: 'bad_role', message: '권한 값이 올바르지 않습니다.' };
  var u = findUser_(t, id);
  if (!u) return { ok: false, error: 'no_user', message: '없는 계정입니다.' };
  if (String(u.id) === String(auth.id)) return { ok: false, error: 'self', message: '내 계정의 관리자 권한은 스스로 바꿀 수 없습니다.' };
  if (String(u.status) !== 'A') return { ok: false, error: 'not_active', message: '승인되어 사용 중인 회원만 권한을 바꿀 수 있습니다.' };
  if (String(u.role) === role) return { ok: true, unchanged: true, id: String(u.id), name: String(u.name || u.id), role: role };
  if (role === 'member') {
    var admins = 0, list = readTable_(t.users);
    for (var i = 0; i < list.length; i++) {
      if (String(list[i].status) === 'A' && String(list[i].role) === 'admin') admins++;
    }
    if (admins <= 1) return { ok: false, error: 'last_admin', message: '마지막 관리자입니다. 다른 회원을 먼저 관리자로 지정해 주세요.' };
  }
  t.users.getRange(u._row, 3).setValue(role);
  return { ok: true, id: String(id), name: String(u.name || id), role: role, unchanged: false };
}

/* 관리자가 승인된 회원을 원하는 모임에 직권으로 넣거나 뺀다.
   모임원 줄은 회원 본인(uid) 앞으로 넣어 두므로, 나중에 그 회원이 스스로 나갈 수도 있다. */
function adminGroupMember_(t, auth, body) {
  var uid = String(body.uid || '').trim();
  var gid = String(body.gid || '').trim();
  var on = body.on === undefined ? true : !!body.on;
  if (!uid || !gid) return { ok: false, error: 'bad_request', message: '회원과 모임을 골라 주세요.' };
  var u = findUser_(t, uid);
  if (!u) return { ok: false, error: 'no_user', message: '없는 계정입니다.' };
  if (String(u.status) !== 'A') return { ok: false, error: 'not_active', message: '승인되어 사용 중인 회원만 모임에 넣을 수 있습니다.' };
  var datas = readTable_(t.data), key = dataKey_();
  var gdoc = null, row = null, altRow = null, mid = gid + '|' + uid;
  for (var i = 0; i < datas.length; i++) {
    var r = datas[i], kind = String(r.kind);
    if (kind === 'group' && String(r.id) === gid && String(r.deleted) !== '1' && !gdoc) {
      try { gdoc = JSON.parse(decStr_(r.enc, key) || 'null'); } catch (e) { gdoc = null; }
    } else if (kind === 'gmember') {
      if (String(r.id) === mid) row = r;
      else if (!altRow && String(r.deleted) !== '1') {
        var d2 = null;
        try { d2 = JSON.parse(decStr_(r.enc, key) || 'null'); } catch (e2) { d2 = null; }
        if (d2 && String(d2.gid) === gid && String(d2.uid) === uid) altRow = r;
      }
    }
  }
  if (!gdoc) return { ok: false, error: 'no_group', message: '없는 모임입니다.' };
  if (!row) row = altRow;
  var ts = now_();
  if (!on) {
    if (!row) return { ok: true, changed: false, uid: uid, gid: gid, groupName: String(gdoc.name || '') };
    t.data.getRange(row._row, 5, 1, 4).setValues([['', row.createdAt, ts, '1']]);
    return { ok: true, changed: true, on: false, uid: uid, gid: gid, groupName: String(gdoc.name || '') };
  }
  var doc = { gid: gid, uid: uid, name: String(u.name || uid), role: 'member', joinedAt: ts, byAdmin: String(auth.id) };
  var enc = encStr_(JSON.stringify(doc), key);
  if (row) {
    t.data.getRange(row._row, 2, 1, 7).setValues([['gmember', mid, 'public', enc, row.createdAt || ts, ts, '']]);
  } else {
    t.data.appendRow([uid, 'gmember', mid, 'public', enc, ts, ts, '']);
  }
  return { ok: true, changed: true, on: true, uid: uid, gid: gid, groupName: String(gdoc.name || '') };
}

function adminDecide_(t, auth, body) {
  var id = String(body.id || '');
  var approve = !!body.approve;
  var u = findUser_(t, id);
  if (!u) return { ok: false, error: 'no_user', message: '없는 계정입니다.' };
  var role = String(body.role || u.role || 'member');
  if (role !== 'admin') role = 'member';
  if (approve) {
    t.users.getRange(u._row, 3, 1, 4).setValues([[role, 'A', u.salt, u.pwHash]]);
    t.users.getRange(u._row, 12, 1, 2).setValues([[now_(), auth.id]]);
    t.users.getRange(u._row, 17).setValue('');
  } else {
    t.users.getRange(u._row, 4).setValue('R');
    t.users.getRange(u._row, 17).setValue(String(body.reason || ''));
  }
  audit_(t.ss, auth.id, 'admin_decide', approve ? '승인' : '반려', clientOf_(body, {}), id + ' / ' + role);
  return { ok: true, result: (approve ? '승인 ' : '반려 ') + id };
}

function adminResetPw_(t, auth, body) {
  var id = String(body.id || '');
  var newPw = String(body.newPw || '');
  if (newPw.length < MIN_PW) return { ok: false, error: 'bad_pw', message: '새 비밀번호는 ' + MIN_PW + '자 이상으로 정해 주세요.' };
  var u = findUser_(t, id);
  if (!u) return { ok: false, error: 'no_user', message: '없는 계정입니다.' };
  var salt = newSalt_();
  t.users.getRange(u._row, 5, 1, 2).setValues([[salt, hashPw_(salt, newPw)]]);
  t.users.getRange(u._row, 14).setValue('1');
  lockClear_(id);
  audit_(t.ss, auth.id, 'admin_reset_pw', '성공', clientOf_(body, {}), id);
  return { ok: true };
}

function adminUserSave_(t, auth, body) {
  var id = String(body.id || '');
  var u = findUser_(t, id);
  if (!u) return { ok: false, error: 'no_user', message: '없는 계정입니다.' };
  var status = String(body.status || u.status);
  var role = String(body.role || u.role);
  if (role !== 'admin') role = 'member';
  if (id === auth.id && status !== 'A') return { ok: false, error: 'self', message: '내 계정은 멈출 수 없습니다.' };
  t.users.getRange(u._row, 2).setValue(String(body.name || u.name));
  t.users.getRange(u._row, 3).setValue(role);
  t.users.getRange(u._row, 4).setValue(status);
  t.users.getRange(u._row, 7).setValue(String(body.org || u.org || ''));
  t.users.getRange(u._row, 8).setValue(String(body.phone || u.phone || ''));
  audit_(t.ss, auth.id, 'admin_user_save', '성공', clientOf_(body, {}), id + ' / ' + status);
  return { ok: true };
}

function adminLog_(t) {
  var v = t.log.getDataRange().getValues();
  var out = [];
  for (var i = Math.max(1, v.length - 200); i < v.length; i++) {
    out.push({ at: v[i][0], id: v[i][1], action: v[i][2], result: v[i][3], client: v[i][4], note: v[i][5] });
  }
  out.reverse();
  return { ok: true, log: out };
}

/* ---------------------------------------------------------------- 자료 */
function info_(t) {
  var hasBible = Number(t.setupMap.chapters || 0) > 0;
  return { ok: true, app: 'bible-nkt', v: 6, books: 66, chapters: Number(t.setupMap.chapters || 0) || 1189,
           verses: Number(t.setupMap.verses || 0) || 31103, hasBible: hasBible,
           versions: { NKT: Number(t.setupMap.chapters || 0) || 0, NKRV: Number(t.setupMap.chapters2 || 0) || 0 },
           adminSeeded: !!t.setupMap.adminSeeded, serverTime: Date.now() };
}

function bibleStatus_(t) {
  return { ok: true, chapters: Number(t.setupMap.chapters || 0), verses: Number(t.setupMap.verses || 0),
           importedAt: t.setupMap.importedAt || '', rows: Math.max(0, t.text.getLastRow() - 1),
           chapters2: Number(t.setupMap.chapters2 || 0), verses2: Number(t.setupMap.verses2 || 0),
           importedAt2: t.setupMap.importedAt2 || '', rows2: Math.max(0, t.text2.getLastRow() - 1) };
}

function text_(t, auth, body) {
  var book = String(body.book || '');
  var ch = Number(body.ch || 0);
  var ver = String(body.ver || 'NKT');
  if (ver !== 'NKRV') ver = 'NKT';
  if (!book || !ch) return { ok: false, error: 'bad_request', message: '책과 장을 함께 보내 주세요.' };
  var sh = (ver === 'NKRV') ? t.text2 : t.text;
  var cache = CacheService.getScriptCache();
  var ck = 'tx' + (ver === 'NKRV' ? '2' : '1') + ':' + book + '.' + ch;
  var hit = cache.get(ck);
  var verses = null;
  if (hit) {
    try { verses = JSON.parse(hit); } catch (e) { verses = null; }
  }
  if (!verses) {
    var offsets = bibleOffsets_(t, true, ver);
    var base = offsets[book];
    if (base === undefined || base < 0) return { ok: false, error: 'no_book', message: '없는 책입니다.' };
    var row = 2 + base + (ch - 1);
    if (row > sh.getLastRow()) return { ok: false, error: 'no_chapter', message: '본문을 찾지 못했습니다.' };
    var val = sh.getRange(row, 1, 1, 3).getValues()[0];
    if (String(val[0]) !== book || Number(val[1]) !== ch) {
      return { ok: false, error: 'no_chapter', message: '본문을 찾지 못했습니다. (본문 자료를 다시 올려 주세요)' };
    }
    var js = decStr_(val[2], dataKey_());
    try { verses = JSON.parse(js); } catch (e) { verses = null; }
    if (!verses) return { ok: false, error: 'decrypt_failed', message: '본문을 열지 못했습니다.' };
    try { cache.put(ck, JSON.stringify(verses), 21600); } catch (e2) {}
  }
  return { ok: true, book: book, ch: ch, ver: ver, verses: verses };
}

function bibleOffsets_(t, forceReload, ver) {
  var key = (ver === 'NKRV') ? 'offsets2' : 'offsets';
  OFFSET_CACHE_ = OFFSET_CACHE_ || {};
  if (OFFSET_CACHE_[key] && !forceReload) return OFFSET_CACHE_[key];
  if (!t) t = ensureTabs_();
  var raw = t.setupMap[key];
  if (raw) {
    try { OFFSET_CACHE_[key] = JSON.parse(raw); return OFFSET_CACHE_[key]; } catch (e) {}
  }
  var sheet = (ver === 'NKRV') ? t.text2 : t.text;
  var map = {};
  var v = sheet.getDataRange().getValues();
  for (var i = 1; i < v.length; i++) {
    var b = String(v[i][0]);
    if (!b) continue;
    if (map[b] === undefined) map[b] = i - 1;
  }
  OFFSET_CACHE_[key] = map;
  return map;
}

/* 본문 한 역본을 Drive 의 JSON 에서 나눠 받아 암호화해 시트에 넣는다 (관리자 · 이어받기) */
function adminImportText_(t, body) {
  var ver = String(body.ver || 'NKRV');
  if (ver !== 'NKRV' && ver !== 'NKT') return { ok: false, error: 'bad_ver', message: 'NKT 또는 NKRV만 됩니다.' };
  var fileId = String(body.fileId || '');
  if (!fileId && ver === 'NKRV') fileId = PropertiesService.getScriptProperties().getProperty('BIBLE_NKRV_FILE') || BIBLE_NKRV_FILE_ID;
  if (!fileId && ver === 'NKT') fileId = BIBLE_FILE_ID;
  if (!fileId) return { ok: false, error: 'no_file', message: '본문 JSON 파일 id 가 없습니다.' };
  var sh = (ver === 'NKRV') ? t.text2 : t.text;
  var key = dataKey_();
  var data = JSON.parse(DriveApp.getFileById(fileId).getBlob().getDataAsString('UTF-8'));
  var rows = [], offs = {}, offset = 0, verses = 0;
  for (var b = 0; b < data.books.length; b++) {
    var bk = data.books[b];
    offs[bk.id] = offset;
    for (var c = 0; c < bk.chapters.length; c++) {
      var vs = bk.chapters[c];
      verses += vs.length;
      rows.push([bk.id, c + 1, encStr_(JSON.stringify(vs), key)]);
      offset++;
    }
  }
  var from = Math.max(0, Number(body.from || 0));
  var count = Math.min(400, Math.max(1, Number(body.count || 150)));
  var slice = rows.slice(from, from + count);
  if (from === 0) {
    sh.clear();
    sh.getRange(1, 1, 1, 3).setValues([[TEXT_HEAD[0], TEXT_HEAD[1], TEXT_HEAD[2]]]).setFontWeight('bold');
  }
  if (slice.length) {
    sh.getRange(2 + from, 1, slice.length, 3).setValues(slice);
  }
  var done = from + slice.length;
  var prefix = (ver === 'NKRV') ? '2' : '';
  setSetup_(t.setup, 'chapters' + prefix, rows.length);
  setSetup_(t.setup, 'verses' + prefix, verses);
  setSetup_(t.setup, 'offsets' + prefix, JSON.stringify(offs));
  if (done >= rows.length) setSetup_(t.setup, 'importedAt' + prefix, now_());
  OFFSET_CACHE_ = OFFSET_CACHE_ || {};
  OFFSET_CACHE_['offsets' + prefix] = offs;
  return { ok: true, ver: ver, from: from, wrote: slice.length, total: rows.length, verses: verses,
           done: done >= rows.length };
}

function sync_(t, auth, body) {
  var rows = readTable_(t.data);
  var key = dataKey_();
  var mine = [], community = [];
  var readCount = {}, readWeek = {}, lastAt = {};
  var weekAgo = Date.now() - 7 * 86400000;
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (String(r.deleted) === '1' && String(r.uid) !== String(auth.id)) continue;
    var isMine = String(r.uid) === String(auth.id);
    var isPublic = String(r.scope) === 'public' && PUBLIC_KINDS[String(r.kind)];
    if (isMine) {
      var doc = null;
      try { doc = JSON.parse(decStr_(r.enc, key) || 'null'); } catch (e) { doc = null; }
      if (String(r.deleted) === '1') { mine.push({ kind: r.kind, id: r.id, scope: r.scope, doc: null, deleted: 1, updatedAt: r.updatedAt }); continue; }
      mine.push({ kind: r.kind, id: r.id, scope: r.scope, doc: doc, createdAt: r.createdAt, updatedAt: r.updatedAt });
    } else if (isPublic) {
      var doc2 = null;
      try { doc2 = JSON.parse(decStr_(r.enc, key) || 'null'); } catch (e) { doc2 = null; }
      if (!doc2) continue;
      var item = { kind: r.kind, id: r.id, scope: r.scope, doc: doc2, uid: r.uid, createdAt: r.createdAt, updatedAt: r.updatedAt };
      if (String(r.kind) === 'read') { continue; }
      community.push(item);
    }
    if (String(r.kind) === 'read') {
      var ups = String(r.uid);
      var cnt = Number(r.scope || 0);   // 진행 수는 쓰지 않는다
    }
  }
  /* 함께 읽기: 사용자별 읽은 장 수 (read 자료의 doc.chapters 를 센다) */
  var users = readTable_(t.users);
  var nameMap = {};
  for (var j = 0; j < users.length; j++) nameMap[String(users[j].id)] = String(users[j].name || users[j].id);
  var perUser = {};
  for (var k = 0; k < rows.length; k++) {
    var rr = rows[k];
    if (String(rr.kind) !== 'read' || String(rr.deleted) === '1') continue;
    var uid = String(rr.uid);
    var d = null;
    try { d = JSON.parse(decStr_(rr.enc, key) || 'null'); } catch (e3) { d = null; }
    if (!d || !d.chapters) continue;
    var cnt2 = String(d.chapters).split(',').filter(function (x) { return x !== ''; }).length;
    perUser[uid] = (perUser[uid] || 0) + cnt2;
  }
  var team = [];
  for (var uid2 in perUser) {
    team.push({ id: uid2, name: nameMap[uid2] || uid2, chapters: perUser[uid2] });
  }
  team.sort(function (a, b) { return b.chapters - a.chapters; });
  return { ok: true, serverTime: Date.now(),
           me: { id: auth.id, name: auth.name, role: auth.role, audioVoice: audioAllowed_(t, auth) },
           rows: mine, community: community, team: team };
}

function save_(t, auth, body) {
  var kind = String(body.kind || '');
  var id = String(body.id || '');
  if (!kind || !id) return { ok: false, error: 'bad_request', message: '무엇을 저장할지 정해 주세요.' };
  var scope = String(body.scope || 'private');
  if (scope !== 'public') scope = 'private';
  if (!PUBLIC_KINDS[kind] && kind !== 'read' && kind !== 'mark' && kind !== 'plan' && kind !== 'settings') {
    return { ok: false, error: 'bad_kind', message: '알 수 없는 자료 종류입니다.' };
  }  var rows = readTable_(t.data);
  var found = null;
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i].uid) === String(auth.id) && String(rows[i].kind) === kind && String(rows[i].id) === id) { found = rows[i]; break; }
  }
  var enc = encStr_(JSON.stringify(body.doc === undefined ? null : body.doc), dataKey_());
  var ts = now_();
  if (found) {
    t.data.getRange(found._row, 4, 1, 5).setValues([[scope, enc, found.createdAt || ts, ts, '']]);
  } else {
    t.data.appendRow([auth.id, kind, id, scope, enc, ts, ts, '']);
  }
  return { ok: true, kind: kind, id: id, scope: scope, updatedAt: ts };
}

function del_(t, auth, body) {
  var kind = String(body.kind || '');
  var id = String(body.id || '');
  var rows = readTable_(t.data);
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i].uid) === String(auth.id) && String(rows[i].kind) === kind && String(rows[i].id) === id) {
      t.data.getRange(rows[i]._row, 5, 1, 4).setValues([['', rows[i].createdAt, now_(), '1']]);
      return { ok: true };
    }
  }
  return { ok: true };
}

/* ---------------------------------------------------------------- 로그·백업 */
function audit_(ss, id, action, result, client, note) {
  try {
    var sh = ss.getSheetByName(T_LOG) || ss.insertSheet(T_LOG);
    sh.appendRow([now_(), id, action, result, client, String(note || '').slice(0, 200)]);
    if (sh.getLastRow() > SEC_LOG_MAX) sh.deleteRows(2, sh.getLastRow() - SEC_LOG_MAX);
  } catch (e) {}
}

function backupIfDue_(ss) {
  var today = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd');
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('lastBackup') === today) return;
  var lk = LockService.getScriptLock();
  if (!lk.tryLock(3000)) return;            /* 다른 요청이 처리 중이면 다음 기회에 */
  try {
  var t = ensureTabs_();
  var payload = {
    users: t.users.getDataRange().getValues(),
    data: t.data.getDataRange().getValues(),
    setup: t.setup.getDataRange().getValues()
  };
  var enc = encStr_(JSON.stringify(payload), dataKey_());
  t.back.appendRow([now_(), today, enc]);
  props.setProperty('lastBackup', today);
  var rows = Math.max(0, t.back.getLastRow() - 1 - BACKUP_DAYS);
  if (rows > 0) t.back.deleteRows(2, rows);
  } finally { try { lk.releaseLock(); } catch (eL) {} }
}

/* ---------------------------------------------------------------- 본문 올리기 (관리자 1회) */
function importBible(fileId) {
  var id = fileId || BIBLE_FILE_ID;
  if (!id) throw new Error('성경 본문 파일 id 가 없습니다.');
  var txt = DriveApp.getFileById(id).getBlob().getDataAsString('UTF-8');
  var data = JSON.parse(txt);
  var t = ensureTabs_();
  var key = dataKey_();
  var rows = [], offs = {}, offset = 0, verses = 0;
  for (var b = 0; b < data.books.length; b++) {
    var bk = data.books[b];
    offs[bk.id] = offset;
    for (var c = 0; c < bk.chapters.length; c++) {
      var vs = bk.chapters[c];
      verses += vs.length;
      rows.push([bk.id, c + 1, encStr_(JSON.stringify(vs), key)]);
      offset++;
    }
  }
  t.text.clear();
  t.text.getRange(1, 1, 1, 3).setValues([[TEXT_HEAD[0], TEXT_HEAD[1], TEXT_HEAD[2]]]).setFontWeight('bold');
  var CHUNK = 200;
  for (var i = 0; i < rows.length; i += CHUNK) {
    var part = rows.slice(i, i + CHUNK);
    t.text.getRange(2 + i, 1, part.length, 3).setValues(part);
  }
  setSetup_(t.setup, 'chapters', offset);
  setSetup_(t.setup, 'verses', verses);
  setSetup_(t.setup, 'offsets', JSON.stringify(offs));
  setSetup_(t.setup, 'importedAt', now_());
  OFFSET_CACHE_ = null;
  return { ok: true, chapters: offset, verses: verses };
}

function resetAdminPassword() {
  var t = ensureTabs_();
  var u = findUser_(t, adminId_(t));
  var salt = newSalt_();
  if (u) t.users.getRange(u._row, 5, 1, 2).setValues([[salt, hashPw_(salt, adminInitPw_())]]);
  else seedAdmin_(t);
  return { ok: true };
}

/* ---------------------------------------------------------------- 오류 로그 (스크립트 실행 기록) */
function testInfo() {
  return handle('info', {}, {});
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
