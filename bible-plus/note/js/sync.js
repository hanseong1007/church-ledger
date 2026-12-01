/* ============================================================================
   sync.js — 계정 · 암호화 동기화 (구글 Apps Script 웹앱)
   · 서버가 로그인을 확인하고 12시간 서명 토큰을 준다.
   · 자료는 서버에서 AES-256-GCM 으로 암호화해 시트에 둔다.
   · 이 파일은 '기기에 먼저 저장 → 뒤에서 밀어 넣기'로 동작해 인터넷이
     끊겨도 기록이 사라지지 않는다.
   ========================================================================== */
(function (g) {
  'use strict';
  var LS_TOKEN = 'ba.token', LS_USER = 'ba.user';
  var TOKEN = localStorage.getItem(LS_TOKEN) || '';
  var USER = null;
  try { USER = JSON.parse(localStorage.getItem(LS_USER) || 'null'); } catch (e) { USER = null; }

  var QUEUE = [];           /* {kind,id,doc,deleted} 밀어 넣을 것 */
  var SENDING = false;
  var LAST_SYNC = 0;

  function api(body, opts) {
    opts = opts || {};
    if (!SYNC_URL) return Promise.reject(new Error('no_server'));
    if (TOKEN) body.token = TOKEN;
    var ctl = null, timer = null;
    var init = {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },  /* CORS preflight 회피 */
      body: JSON.stringify(body)
    };
    if (typeof AbortController === 'function') {
      ctl = new AbortController();
      init.signal = ctl.signal;
      timer = setTimeout(function () { ctl.abort(); }, opts.timeout || 25000);
    }
    return fetch(SYNC_URL, init).then(function (r) {
      if (timer) clearTimeout(timer);
      return r.text();
    }).then(function (txt) {
      var j;
      try { j = JSON.parse(txt); } catch (e) { throw new Error('bad_response'); }
      if (!j.ok && j.error === 'token') {                       /* 만료 → 다시 로그인 */
        TOKEN = ''; localStorage.removeItem(LS_TOKEN);
        if (g.App && App.onNeedLogin) App.onNeedLogin(j.message || '다시 로그인해 주세요.');
      }
      return j;
    }).catch(function (e) {
      if (timer) clearTimeout(timer);
      throw e;
    });
  }

  function setSession(j) {
    TOKEN = j.token || '';
    USER = j.user || null;
    if (TOKEN) localStorage.setItem(LS_TOKEN, TOKEN); else localStorage.removeItem(LS_TOKEN);
    if (USER) localStorage.setItem(LS_USER, JSON.stringify(USER)); else localStorage.removeItem(LS_USER);
  }

  /* ── 계정 ───────────────────────────────────────────────────────────── */
  function signup(o) { return api({ action: 'signup', id: o.id, pw: o.pw, name: o.name, org: o.org || '', phone: o.phone || '' }); }
  function login(id, pw) {
    return api({ action: 'login', id: id, pw: pw }).then(function (j) {
      if (j.ok) setSession(j);
      return j;
    });
  }
  function logout() {
    TOKEN = ''; USER = null;
    localStorage.removeItem(LS_TOKEN); localStorage.removeItem(LS_USER);
  }
  function changePw(o, n) { return api({ action: 'passwd', oldPw: o, newPw: n }); }
  function saveProfile(p) { return api({ action: 'profile', name: p.name, org: p.org, phone: p.phone }); }
  function token() { return TOKEN; }
  function user() { return USER; }
  function setUser(u) { USER = u; localStorage.setItem(LS_USER, JSON.stringify(u)); }
  function isAdmin() { return !!(USER && USER.role === 'admin'); }

  /* ── 동기화 ─────────────────────────────────────────────────────────── */
  function pull(since) {
    return api({ action: 'pull', since: since || 0 }, { timeout: 30000 }).then(function (j) {
      if (j.ok) LAST_SYNC = Date.now();
      return j;
    });
  }
  function doc(kind, id, d) { return { kind: kind, id: id, doc: d }; }

  function push(list) {
    if (!list || !list.length) return Promise.resolve({ ok: true, saved: [] });
    return api({ action: 'push', docs: list }, { timeout: 40000 });
  }

  /* 기기에 먼저 저장하고, 통신되면 서버로 보낸다 */
  function save(kind, id, d, deleted) {
    var item = { kind: kind, id: id, doc: d, deleted: !!deleted, at: Date.now() };
    QUEUE = QUEUE.filter(function (q) { return !(q.kind === kind && q.id === id); });
    QUEUE.push(item);
    flush();
    return item;
  }

  function flush() {
    if (SENDING || !QUEUE.length || !TOKEN) return Promise.resolve(false);
    SENDING = true;
    var batch = QUEUE.slice(0, 12);
    var payload = batch.map(function (q) {
      return q.deleted ? { kind: q.kind, id: q.id, deleted: true } : { kind: q.kind, id: q.id, doc: q.doc };
    });
    return push(payload).then(function (j) {
      if (j.ok) {
        QUEUE = QUEUE.filter(function (q) { return batch.indexOf(q) < 0; });
        LAST_SYNC = Date.now();
        if (g.App && App.onSynced) App.onSynced(batch.length);
      }
      SENDING = false;
      if (QUEUE.length) setTimeout(flush, 900);
      return true;
    }).catch(function () {
      SENDING = false;
      return false;                       /* 인터넷이 없으면 큐에 남겨 둔다 */
    });
  }

  function pending() { return QUEUE.length; }

  /* ── 본문 열쇠 ──────────────────────────────────────────────────────── */
  function textKey() {
    return DB.get('kv', 'textkey').then(function (hit) {
      if (hit) return hit;
      return api({ action: 'textkey' }).then(function (j) {
        if (j.ok && j.key) { DB.put('kv', 'textkey', j.key); return j.key; }
        return null;
      }).catch(function () { return null; });
    });
  }

  /* ── 관리자 ─────────────────────────────────────────────────────────── */
  function adminUsers() { return api({ action: 'admin_users' }); }
  function adminDecide(id, ok, reason) { return api({ action: 'admin_decide', id: id, ok: !!ok, reason: reason || '' }); }
  function adminRole(id, role) { return api({ action: 'admin_role', id: id, role: role }); }
  function adminLog() { return api({ action: 'admin_log' }); }
  function adminResetPw(id, pw) { return api({ action: 'admin_passwd', id: id, pw: pw }); }

  /* ── 선택 공유 (공유를 켐 노트만 서버에 올라간다) ──────────────────── */
  function shareSave(doc, code) { return api({ action: 'share_save', doc: doc, code: code || '' }, { timeout: 40000 }); }
  function shareGet(code) { return api({ action: 'share_get', code: code }, { timeout: 30000 }); }
  function shareDelete(code) { return api({ action: 'share_delete', code: code }); }
  function shareList() { return api({ action: 'share_list' }); }

  g.Sync = {
    api: api, signup: signup, login: login, logout: logout, changePw: changePw, saveProfile: saveProfile,
    token: token, user: user, setUser: setUser, isAdmin: isAdmin,
    pull: pull, push: push, save: save, flush: flush, pending: pending, textKey: textKey,
    shareSave: shareSave, shareGet: shareGet, shareDelete: shareDelete, shareList: shareList,
    adminUsers: adminUsers, adminDecide: adminDecide, adminRole: adminRole, adminLog: adminLog,
    adminResetPw: adminResetPw,
    lastSync: function () { return LAST_SYNC; },
    hasServer: function () { return !!SYNC_URL; }
  };
})(window);
