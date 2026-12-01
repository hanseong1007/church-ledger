/* ============================================================================
   대한성서공회 성경플랫폼 공식 새한글성경 음성 (관리자 + 관리자가 지정한 1명)
   ----------------------------------------------------------------------------
   Code.gs 와 같은 Apps Script 프로젝트의 파일이다 (함수는 서로 그대로 쓴다).
   · 계정 자격은 스크립트 속성 BSK_ID / BSK_PW 에만 둔다 (코드·시트·저장소·로그에 없음).
   · 요청 토큰의 역할이 admin 이거나 설정의 audioAllowId 와 같은 계정일 때만 음원 주소를 준다.
   ============================================================================ */
var BSK_TOKEN_URL = 'https://kor-auth.ibep-prod.com/auth/token';
var BSK_API = 'https://api.ibep-prod.com';
var BSK_BIBLE = '6ff8cbad2d1fce9a-01';                     /* 새한글성경(2024) — NKT */
var BSK_BRAND = 'KOR';
var BSK_API_KEY = '896f6f87-fc95-4605-b782-804b99b83800';  /* 플랫폼 웹 JS 에 공개된 클라이언트 키 */

/* ---------------------------------------------------------------- 공식 음성 (관리자 + 지정 1명) */
/* 이 사람이 공식 음성을 들을 수 있나 — 관리자이거나, 관리자가 지정한 한 사람 */
function audioAllowed_(t, auth) {
  if (!auth) return false;
  if (String(auth.role) === 'admin') return true;
  var allow = String(t.setupMap.audioAllowId || '');
  return !!allow && String(auth.id) === allow;
}

/* 관리자가 공식 음성 허용 대상을 한 명 지정·교체·해제한다 */
function adminAudioAllow_(t, auth, body) {
  var id = String(body.id || '').trim();
  if (!id) {
    setSetup_(t.setup, 'audioAllowId', '');
    t.setupMap.audioAllowId = '';
    return { ok: true, allowedId: '', allowedName: '' };
  }
  var u = findUser_(t, id);
  if (!u) return { ok: false, error: 'no_user', message: '없는 계정입니다.' };
  if (String(u.status) !== 'A') return { ok: false, error: 'not_active', message: '승인되어 사용 중인 회원만 지정할 수 있습니다.' };
  if (String(u.role) === 'admin') return { ok: false, error: 'is_admin', message: '관리자는 이미 공식 음성을 들을 수 있습니다.' };
  setSetup_(t.setup, 'audioAllowId', String(u.id));
  t.setupMap.audioAllowId = String(u.id);
  return { ok: true, allowedId: String(u.id), allowedName: String(u.name || u.id) };
}

/* 대한성서공회 성경플랫폼 로그인 — 자격은 스크립트 속성에만 있고, 토큰은 만료 전까지 캐시한다 */
function bskLogin_(fresh) {
  var cache = CacheService.getScriptCache();
  if (!fresh) {
    var hit = cache.get('bsk:idtok');
    if (hit) return { ok: true, token: hit, cached: true };
  }
  var props = PropertiesService.getScriptProperties();
  var id = String(props.getProperty('BSK_ID') || '').trim();
  var pw = String(props.getProperty('BSK_PW') || '');
  if (!id || !pw) return { ok: false, error: 'no_credentials', status: 503, message: '공식 음성 계정이 서버에 설정되지 않았습니다.' };
  var res = null;
  try {
    res = UrlFetchApp.fetch(BSK_TOKEN_URL, {
      method: 'post',
      contentType: 'application/x-www-form-urlencoded;charset=UTF-8',
      payload: { email: id, password: pw, brand: 'kor', grant_type: 'password' },
      muteHttpExceptions: true
    });
  } catch (e) {
    return { ok: false, error: 'login_network', status: 502, message: '대한성서공회 로그인에 연결하지 못했습니다.' };
  }
  var d = null;
  try { d = (JSON.parse(res.getContentText()) || {}).data; } catch (e2) { d = null; }
  if (res.getResponseCode() !== 200 || !d || !d.idToken) {
    return { ok: false, error: 'login_failed', status: 502, message: '대한성서공회 로그인에 실패했습니다.' };
  }
  var ttl = Math.max(300, Math.min(3300, Number(d.expiresIn || 3600) - 300));
  try { cache.put('bsk:idtok', d.idToken, ttl); } catch (e3) {}
  return { ok: true, token: d.idToken, ttl: ttl };
}

/* 그 장의 공식 새한글성경 음성(CloudFront 서명 MP3) 주소 — 허용된 계정에게만 */
function audio_(t, auth, body) {
  if (!audioAllowed_(t, auth)) {
    return { ok: false, error: 'forbidden', status: 403,
             message: '공식 음성은 관리자와 관리자가 지정한 한 사람만 들을 수 있습니다.' };
  }
  var book = String(body.book || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  var ch = Number(body.ch || 0);
  if (!book || !ch || ch < 1 || ch > 150) {
    return { ok: false, error: 'bad_request', status: 400, message: '책과 장을 함께 보내 주세요.' };
  }
  var ref = book + '.' + ch;
  var cache = CacheService.getScriptCache();
  var ck = 'bska:' + ref;
  var hit = cache.get(ck);
  if (hit) {
    try {
      var old = JSON.parse(hit);
      if (old && old.url) { old.cached = true; return { ok: true, data: old }; }
    } catch (e) {}
  }
  var last = null;
  for (var attempt = 0; attempt < 2; attempt++) {
    var lg = bskLogin_(attempt > 0);
    if (!lg.ok) return lg;
    var res = null;
    try {
      res = UrlFetchApp.fetch(BSK_API + '/bibles/' + BSK_BIBLE + '/chapters/' + ref + '/audio', {
        headers: { 'x-api-key': BSK_API_KEY, 'x-brand': BSK_BRAND, 'Authorization': 'Bearer ' + lg.token },
        muteHttpExceptions: true
      });
    } catch (e2) {
      return { ok: false, error: 'audio_network', status: 502, message: '음원 주소를 받지 못했습니다.' };
    }
    var code = res.getResponseCode();
    var d = null;
    try { d = (JSON.parse(res.getContentText()) || {}).data; } catch (e3) { d = null; }
    if (code === 200 && d && d.resourceUrl) {
      var sp = d.signedPolicy || {};
      var exp = Math.floor(Date.parse(d.expiresAt || '') / 1000) || 0;
      var qs = 'Key-Pair-Id=' + encodeURIComponent(sp['CloudFront-Key-Pair-Id'] || '') +
               '&Signature=' + encodeURIComponent(sp['CloudFront-Signature'] || '') +
               '&Expires=' + exp +
               '&Policy=' + encodeURIComponent(sp['CloudFront-Policy'] || '');
      var cont = (d.highlight && d.highlight.fragments) || [];
      var out = { ref: ref, book: book, ch: ch, bibleId: d.bibleId || BSK_BIBLE,
                  url: d.resourceUrl + '?' + qs, expiresAt: d.expiresAt || '',
                  fragments: cont, source: 'NKT' };
      var left = exp ? Math.floor(exp - Date.now() / 1000) : 0;
      var ttl2 = left > 600 ? Math.min(1800, left - 120) : 300;
      try { cache.put(ck, JSON.stringify(out), ttl2); } catch (e4) {}
      return { ok: true, data: out };
    }
    last = { code: code, message: (function () { try { return JSON.parse(res.getContentText()).message || ''; } catch (e5) { return ''; } })() };
    if (code === 404) return { ok: false, error: 'no_audio', status: 404, message: '이 장은 공식 음성이 없습니다.' };
    if (code !== 401 && code !== 403) break;   /* 토큰 문제가 아니면 다시 시도하지 않는다 */
  }
  return { ok: false, error: 'audio_denied', status: (last && last.code) || 502,
           message: '음원 주소를 받지 못했습니다. 잠시 뒤 다시 시도해 주세요.' };
}

