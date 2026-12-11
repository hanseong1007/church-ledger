/* 덕신교회 찬양 앱 — 화면과 저장, 포털 연결, 동기화 */
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var C = window.Chords, LY = window.WorshipLyrics, SE = window.ScoreEditor, AI = window.WorshipAI;

  /* ═══════════════ 1. 작은 도구 ═══════════════ */
  var toastTimer = null;
  function toast(msg, isErr) {
    var t = $('#toast');
    t.textContent = msg;
    t.className = 'toast show' + (isErr ? ' err' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'toast'; }, 3600);
  }
  function busy(on, text) {
    var host = $('#busyHost');
    if (!on) { host.innerHTML = ''; return; }
    host.innerHTML = '<div class="busy"><div class="b"><div class="spin"></div>' + (text || '잠시만 기다려 주세요…') + '</div></div>';
  }
  function modal(opt) {
    return new Promise(function (res) {
      var host = $('#modalHost');
      var html = '<div class="modal"><div class="box"><h3>' + (opt.title || '') + '</h3><div>' + (opt.body || '') + '</div>' +
        '<div class="foot"><button class="btn" data-x="0">' + (opt.cancelText || '취소') + '</button>' +
        '<button class="btn ' + (opt.danger ? 'danger' : 'primary') + '" data-x="1">' + (opt.okText || '확인') + '</button></div></div></div>';
      host.innerHTML = html;
      var box = host.firstChild;
      box.addEventListener('click', function (e) {
        var b = e.target.closest('[data-x]');
        if (b) { host.innerHTML = ''; res(b.getAttribute('data-x') === '1'); }
        else if (e.target === box) { host.innerHTML = ''; res(false); }
      });
    });
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function uid() { return 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function download(blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  }
  function deviceName() {
    var ua = navigator.userAgent;
    if (/Android/i.test(ua)) return '안드로이드';
    if (/iPhone|iPad/i.test(ua)) return '아이폰';
    if (/Mac/i.test(ua)) return '맥';
    if (/Windows/i.test(ua)) return '윈도우 PC';
    return '이 기기';
  }

  /* ═══════════════ 2. 저장 (IndexedDB, 안 되면 localStorage) ═══════════════ */
  var DB = { name: 'worship-db', store: 'kv', db: null };
  function dbOpen() {
    if (DB.db) return Promise.resolve(DB.db);
    return new Promise(function (res, rej) {
      try {
        var rq = indexedDB.open(DB.name, 1);
        rq.onupgradeneeded = function () { if (!rq.result.objectStoreNames.contains(DB.store)) rq.result.createObjectStore(DB.store); };
        rq.onsuccess = function () { DB.db = rq.result; res(DB.db); };
        rq.onerror = function () { rej(rq.error); };
      } catch (e) { rej(e); }
    });
  }
  function dbGet(key) {
    return dbOpen().then(function (db) {
      return new Promise(function (res) {
        var tx = db.transaction(DB.store, 'readonly');
        var rq = tx.objectStore(DB.store).get(key);
        rq.onsuccess = function () { res(rq.result || null); };
        rq.onerror = function () { res(null); };
      });
    }).catch(function () {
      try { return JSON.parse(localStorage.getItem('worship.store.v1') || 'null'); } catch (e) { return null; }
    });
  }
  function dbSet(key, val) {
    return dbOpen().then(function (db) {
      return new Promise(function (res) {
        var tx = db.transaction(DB.store, 'readwrite');
        tx.objectStore(DB.store).put(val, key);
        tx.oncomplete = function () { res(true); };
        tx.onerror = function () { res(false); };
      });
    }).catch(function () {
      try { localStorage.setItem('worship.store.v1', JSON.stringify(val)); return true; } catch (e) { return false; }
    });
  }

  /* ═══════════════ 3. 상태 ═══════════════ */
  var LS_UI = 'worship.ui.v1';
  var DEFAULT_DESIGN = { theme: 'navy', font: '맑은 고딕', size: 40, lines: 4, title: true, tag: true, outline: true, shadow: true, amen: true };

  var state = {
    user: null,
    songs: [], conti: [],
    song: null,
    pvSlides: [], pvIndex: 0,
    pvDeckDesign: null,
    sync: { slot: null, pw: '', at: 0, lastPush: 0 },
    lastAI: null,
    ready: false
  };

  function newSong() {
    var ui = loadUI();
    return {
      id: uid(), title: '', key: 'G', target: 'G', capo: 0, lyrics: '', form: [],
      design: Object.assign({}, DEFAULT_DESIGN, ui.design || {}),
      score: { pages: [] }, updatedAt: Date.now()
    };
  }
  function loadUI() {
    try { return JSON.parse(localStorage.getItem(LS_UI) || '{}') || {}; } catch (e) { return {}; }
  }
  function saveUI(patch) {
    var ui = loadUI();
    Object.assign(ui, patch || {});
    try { localStorage.setItem(LS_UI, JSON.stringify(ui)); } catch (e) {}
  }

  var saveTimer = null;
  function persist(now) {
    clearTimeout(saveTimer);
    var run = function () {
      var store = { songs: state.songs, conti: state.conti, savedAt: Date.now() };
      dbSet('store', store).then(function () {
        var dot = $('#syncTopTxt');
        if (dot) dot.textContent = '저장됨';
      });
    };
    if (now) run(); else saveTimer = setTimeout(run, 500);
  }

  function upsertSong() {
    var s = state.song;
    if (!s) return;
    s.updatedAt = Date.now();
    var has = state.songs.some(function (x) { return x.id === s.id; });
    var empty = !String(s.title || '').trim() && !String(s.lyrics || '').trim() && !((s.score && s.score.pages || []).length);
    if (!has && empty) return;
    if (has) state.songs = state.songs.map(function (x) { return x.id === s.id ? s : x; });
    else state.songs.push(s);
    persist();
    renderPickers();
    schedulePush();
  }

  /* ═══════════════ 4. 포털 연결 (통합 로그인) ═══════════════ */
  var ADMIN_HASH = 'cd000254ef41d2939d6e352563a307e97988d726ba14a72ee33d39bc8a6df93b';
  function readSSO() {
    try {
      var s = JSON.parse(localStorage.getItem('dkp.sso.v1') || 'null');
      if (!s || !s.userId) return null;
      if (s.exp && s.exp < Date.now()) return null;
      return s;
    } catch (e) { return null; }
  }
  async function isAdmin(userId) {
    try {
      var buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(userId || '').trim().toLowerCase()));
      return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('') === ADMIN_HASH;
    } catch (e) { return false; }
  }
  function gateShow(title, msg, btn) {
    var g = $('#gate');
    g.hidden = false;
    $('#gateTitle').textContent = title;
    $('#gateMsg').innerHTML = msg;
    $('#gateSpin').hidden = !btn ? false : true;
    var b = $('#gateBtn');
    b.hidden = !btn;
    if (btn) { b.textContent = btn.text || '⛪ 통합 포털 열기'; b.href = btn.href || '../portal/?from=worship'; }
  }
  function gateHide() { $('#gate').hidden = true; }

  async function checkAccess() {
    var s = readSSO();
    if (!s) {
      gateShow('통합 포털에서 여는 중…', '교회 도구는 <b>통합 아이디 하나</b>로 열립니다.<br>잠시 뒤 포털로 이동합니다.', null);
      var from = '';
      try { from = new URLSearchParams(location.search).get('from') || ''; } catch (e) {}
      setTimeout(function () {
        gateShow('통합 포털에서 로그인해 주세요', '교회 도구는 <b>통합 아이디 하나</b>로 열립니다.<br>포털에서 로그인하면 이 화면으로 다시 옵니다.', { href: '../portal/?from=worship' });
      }, 1200);
      return false;
    }
    var admin = await isAdmin(s.userId);
    var apps = Array.isArray(s.apps) ? s.apps : [];
    if (!admin && apps.indexOf('worship') < 0) {
      gateShow('이 도구를 쓸 권한이 없습니다', esc(s.name || s.userId) + '님은 <b>찬양·악보 PPT</b>를 쓰도록 지정되어 있지 않습니다.<br>필요하면 교회 관리자에게 요청하세요.', null);
      return false;
    }
    state.user = { id: s.userId, name: s.name || s.userId, admin: admin };
    $('#me').textContent = (s.name || s.userId) + (admin ? ' · 관리자' : '');
    gateHide();
    return true;
  }

  /* ═══════════════ 5. 탭 ═══════════════ */
  function showTab(name) {
    $$('.tabs button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-tab') === name); });
    $$('.tabpane').forEach(function (p) { p.classList.toggle('on', p.id === 'tab-' + name); });
    if (name === 'lyrics') refreshPreview();
    if (name === 'conti') renderConti();
    if (name === 'set') refreshSettings();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ═══════════════ 6. 악보 전조 ═══════════════ */
  var keyList = C.MAJOR_KEYS.concat(C.MINOR_KEYS);

  function fillKeySelects() {
    ['#sKey', '#origKeySel', '#targetKeySel'].forEach(function (sel) {
      var el = $(sel); if (!el) return;
      el.innerHTML = keyList.map(function (k) { return '<option value="' + k + '">' + k + '</option>'; }).join('');
    });
    $('#keyBtns').innerHTML = C.MAJOR_KEYS.map(function (k) { return '<button type="button" data-k="' + k + '">' + k + '</button>'; }).join('');
    var capo = $('#capoSel');
    capo.innerHTML = '<option value="0">카포 없음</option>' + [1,2,3,4,5,6,7].map(function (n) { return '<option value="' + n + '">카포 ' + n + '</option>'; }).join('');
  }

  function spellChoice() {
    var b = $('#spellSeg .on');
    return b ? b.getAttribute('data-spell') : 'auto';
  }

  function spellingMode() {
    var sp = ($('#spellSeg .on') || {}).getAttribute ? $('#spellSeg .on').getAttribute('data-spell') : 'auto';
    if (sp === 'sharp' || sp === 'flat') return sp;
    var t = C.parseKey(state.song.target || state.song.key || 'C');
    return t ? t.mode : 'sharp';
  }

  function semiOffset() {
    var s = state.song;
    if (!s) return 0;
    var d = C.keyOffset(s.key || 'C', s.target || s.key || 'C');
    return d - (Number(s.capo) || 0);
  }

  function renderKeyBox() {
    var s = state.song; if (!s) return;
    var semis = semiOffset();
    var base = s.target || s.key || 'C';
    var play = C.keyAt(base, -(Number(s.capo) || 0));
    $('#keyNowK').textContent = play || '–';
    var bits = [];
    bits.push('원곡 ' + (s.key || '?'));
    if (base !== s.key) bits.push('목표 ' + base);
    bits.push((semis >= 0 ? '+' : '') + semis + '반음');
    if (Number(s.capo)) bits.push('카포 ' + s.capo);
    $('#keyNowD').innerHTML = bits.join(' · ') + '<br><span style="color:#6c7383">표기 ' + (spellingMode() === 'flat' ? '♭ (플랫)' : '♯ (샵)') + '</span>';
    $('#semiVal').textContent = (semis >= 0 ? '+' : '') + semis;
    $('#capoHint').textContent = Number(s.capo)
      ? '카포 ' + s.capo + '를 끼고 <b>' + play + '</b> 자리로 잡습니다. (화면 코드 = 연주 코드)'
      : '카포를 끼우면 그만큼 낮춰 잡은 코드로 보여 줍니다.';
    $('#keyTag').textContent = play || '키';
    $$('#keyBtns button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-k') === (s.target || s.key)); });
    $('#origKeySel').value = s.key || 'C';
    $('#targetKeySel').value = s.target || s.key || 'C';
    if ($('#sKey')) $('#sKey').value = s.target || s.key || 'C';
    if ($('#capoSel')) $('#capoSel').value = String(Number(s.capo) || 0);
    SE.setOpts({ semis: semis, mode: spellChoice(), keyMode: (C.parseKey(base) || { mode: 'sharp' }).mode });
    updateCapoTargetOptions();
  }

  /* 목표 키에 원곡 키와 같은 계열(장/단조)을 기본으로 보여 준다 */
  function updateCapoTargetOptions() {}

  function bindScore() {
    SE.mount($('#stage'), $('#pageTabs'));
    SE.onChange = function (pages, index) {
      if (!state.song) return;
      state.song.score = { pages: pages };
      upsertSong();
      renderBoxList();
      renderFileInfo();
    };
    SE.onSelect = function (box) {
      renderBoxList();
      var ed = $('#boxEditor');
      if (box) { ed.hidden = false; $('#boxText').value = box.orig || ''; }
      else ed.hidden = true;
    };
    SE.onStatus = function (msg) { toast(msg); };

    $('#fScore').addEventListener('change', async function (e) {
      var files = e.target.files;
      if (!files || !files.length) return;
      busy(true, '악보를 불러오는 중…');
      try {
        var n = await SE.addFiles(files);
        toast(n + '쪽 악보를 불러왔습니다. 코드 박스를 확인해 주세요.');
      } catch (err) {
        toast((err && err.message) || '악보를 불러오지 못했습니다', true);
      } finally { busy(false); e.target.value = ''; }
    });

    $('#btnAddBox').addEventListener('click', function () {
      if (!SE.current()) { toast('먼저 악보를 불러와 주세요', true); return; }
      SE.setAddMode(true);
      toast('악보에서 코드가 있어야 할 자리를 탭하세요');
    });
    $('#btnPen').addEventListener('click', function () {
      var on = !$('#btnPen').classList.contains('on');
      $('#btnPen').classList.toggle('on', on);
      $('#penTools').style.display = on ? 'flex' : 'none';
      SE.setPen(on);
      if (on) toast('손가락으로 메모를 그릴 수 있습니다. 다시 누르면 꺼집니다.');
    });
    $('#btnUndo').addEventListener('click', function () {
      if (!SE.undo()) toast('되돌릴 것이 없습니다');
    });
    $('#btnPng').addEventListener('click', async function () {
      if (!SE.current()) { toast('먼저 악보를 불러와 주세요', true); return; }
      busy(true, '그림으로 만드는 중…');
      try {
        var blob = await SE.exportPng();
        if (!blob) throw new Error('그림을 만들지 못했습니다');
        var nm = (state.song.title || '악보') + (semiOffset() ? '_' + C.keyAt(state.song.target || state.song.key, -(Number(state.song.capo) || 0)) : '') + '.png';
        download(blob, nm.replace(/[\\/:*?"<>|]/g, '_'));
        toast('PNG 로 저장했습니다');
      } catch (e) { toast(e.message || '저장하지 못했습니다', true); }
      finally { busy(false); }
    });
    $('#btnPrint').addEventListener('click', async function () {
      if (!SE.current()) { toast('먼저 악보를 불러와 주세요', true); return; }
      busy(true, '인쇄 화면을 여는 중…');
      try {
        var ok = await SE.printAll(state.song.title || '악보');
        if (!ok) toast('팝업이 막혔습니다. 브라우저의 팝업 허용 후 다시 눌러 주세요', true);
      } catch (e) { toast('인쇄 화면을 열지 못했습니다', true); }
      finally { busy(false); }
    });
    $('#btnClearScore').addEventListener('click', async function () {
      if (!SE.current()) return;
      if (!(await modal({ title: '악보를 지울까요?', body: '이 곡에 담긴 악보 사진과 코드 박스가 모두 사라집니다. 되돌릴 수 없습니다.', okText: '지우기', danger: true }))) return;
      SE.clear(); upsertSong();
    });
    $('#btnPatchAll').addEventListener('click', function () {
      SE.sampleAll();
      toast('원본 코드 자리를 배경색으로 다시 가렸습니다');
    });

    $('#semiMinus').addEventListener('click', function () { shiftKey(-1); });
    $('#semiPlus').addEventListener('click', function () { shiftKey(1); });
    $('#keyBtns').addEventListener('click', function (e) {
      var b = e.target.closest('[data-k]'); if (!b) return;
      state.song.target = b.getAttribute('data-k');
      state.song.capo = 0;
      renderKeyBox(); upsertSong();
    });
    $('#origKeySel').addEventListener('change', function () {
      state.song.key = this.value;
      if (!state.song.target) state.song.target = this.value;
      renderKeyBox(); upsertSong();
    });
    $('#targetKeySel').addEventListener('change', function () {
      state.song.target = this.value;
      renderKeyBox(); upsertSong();
    });
    $('#spellSeg').addEventListener('click', function (e) {
      var b = e.target.closest('[data-spell]'); if (!b) return;
      $$('#spellSeg button').forEach(function (x) { x.classList.toggle('on', x === b); });
      renderKeyBox();
    });
    $('#capoSel').addEventListener('change', function () {
      state.song.capo = Number(this.value) || 0;
      renderKeyBox(); upsertSong();
    });
    $('#patchPad').addEventListener('input', function () {
      var names = ['없음', '보통', '넓게', '아주 넓게', '최대'];
      $('#patchPadVal').textContent = names[Number(this.value)] || '보통';
      SE.setOpts({ patchPad: Number(this.value) });
      saveUI({ patchPad: Number(this.value) });
    });
    $('#boxSize').addEventListener('input', function () {
      $('#boxSizeVal').textContent = this.value + '%';
      SE.setOpts({ boxSizePct: Number(this.value) });
    });
    $('#patchSel').addEventListener('change', function () {
      SE.setOpts({ patch: this.value }); persist();
      saveUI({ patch: this.value });
    });
    $('#boxColor').addEventListener('change', function () {
      SE.setOpts({ color: this.value }); saveUI({ color: this.value });
    });
    $('#btnBoxApply').addEventListener('click', function () {
      var box = SE.selected(); if (!box) return;
      SE.setBoxText(box.id, $('#boxText').value);
      toast('코드를 바꿨습니다');
    });
    $('#boxText').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); $('#btnBoxApply').click(); }
    });
    $('#btnBoxDel').addEventListener('click', function () {
      var box = SE.selected(); if (!box) return;
      SE.deleteBox(box.id);
    });
    $('#btnBoxUp').addEventListener('click', function () { var b = SE.selected(); if (b) SE.moveBox(b.id, -1); });
    $('#btnBoxDown').addEventListener('click', function () { var b = SE.selected(); if (b) SE.moveBox(b.id, 1); });
    $('#boxList').addEventListener('click', function (e) {
      var item = e.target.closest('.boxitem'); if (!item) return;
      if (e.target.closest('[data-del]')) { SE.deleteBox(item.dataset.id); return; }
      SE.setSelected(item.dataset.id);
    });
  }

  function shiftKey(d) {
    var s = state.song; if (!s) return;
    var base = s.target || s.key || 'C';
    var next = C.keyAt(base, d);
    if (!next) return;
    s.target = next;
    renderKeyBox(); upsertSong();
  }

  function renderBoxList() {
    var p = SE.current();
    var box = p ? p.boxes : [];
    $('#boxCount').textContent = String(box.length);
    if (!box.length) { $('#boxList').innerHTML = '<span class="hint">아직 없습니다. 악보를 올리고 AI로 읽히거나, ‘코드 박스 추가’로 직접 놓으세요.</span>'; return; }
    $('#boxList').innerHTML = box.map(function (b) {
      var cur = SE.state.opts.semis ? C.transposeLine(b.orig, SE.state.opts.semis, SE.state.opts.mode, SE.state.opts.keyMode) : b.orig;
      return '<div class="boxitem" data-id="' + b.id + '"><b>' + esc(cur) + '</b>' +
        (cur !== b.orig ? '<span class="of">원래 ' + esc(b.orig) + '</span>' : '<span class="of"></span>') +
        '<button data-del="1" title="삭제">✕</button></div>';
    }).join('');
  }

  function renderFileInfo() {
    var p = SE.current();
    var pages = SE.pages();
    if (!p) { $('#fileInfo').textContent = '악보 사진이나 PDF를 올리면 원본 위에 코드가 그려집니다. 코드를 탭해 고치고, 원하는 키로 한 번에 옮기세요.'; return; }
    $('#fileInfo').innerHTML = '📄 ' + pages.length + '쪽 불러옴 · 이 쪽 코드 ' + p.boxes.length + '개 · ' +
      '<b>' + esc(state.song.title || '제목 없음') + '</b>' + (state.song.key ? ' · 원곡 ' + esc(state.song.key) : '');
  }

  /* ═══════════════ 7. AI ═══════════════ */
  async function runAi() {
    if (!AI.hasKey()) {
      showTab('set');
      setTimeout(function () { $('#apiKey').focus(); }, 300);
      toast('설정에서 Gemini API 키를 먼저 넣어 주세요', true);
      return;
    }
    var p = SE.current();
    if (!p) { toast('먼저 악보를 불러와 주세요', true); return; }
    busy(true, 'AI가 악보를 읽는 중… (10~30초)');
    try {
      var pages = SE.pages();
      var r = await AI.readScore(p.src, { pageIndex: SE.state.index, pageCount: pages.length });
      var n = SE.addChords(r.chords, { w: r.w, h: r.h });
      if (r.title && !String(state.song.title || '').trim()) { state.song.title = r.title; $('#sTitle').value = r.title; }
      if (r.key) {
        var pk = C.parseKey(r.key);
        if (pk) { state.song.key = pk.name; state.song.target = pk.name; renderKeyBox(); }
      }
      if (r.lyrics && !String(state.song.lyrics || '').trim()) {
        state.song.lyrics = r.lyrics; $('#sLyrics').value = r.lyrics; buildSectionChips();
        state.song.form = LY.parse(r.lyrics).map(function (s) { return { tag: s.tag, repeat: 1 }; });
        renderForm();
      }
      state.lastAI = r;
      upsertSong(); renderBoxList(); refreshPreview();
      toast('AI가 코드 ' + n + '개' + (r.lyrics ? '와 가사를' : '를') + ' 읽었습니다. 틀린 곳은 탭해서 고치세요.');
    } catch (e) {
      toast((e && e.message) || 'AI가 악보를 읽지 못했습니다', true);
    } finally { busy(false); }
  }

  /* ═══════════════ 8. 가사·PPT ═══════════════ */
  function currentSong() { return state.song; }

  function bindSongFields() {
    $('#sTitle').addEventListener('input', function () {
      state.song.title = this.value; upsertSong(); refreshPreview(); renderPickers();
    });
    $('#sKey').addEventListener('change', function () {
      state.song.key = this.value; state.song.target = this.value;
      renderKeyBox(); upsertSong(); refreshPreview();
    });
    var t = null;
    $('#sLyrics').addEventListener('input', function () {
      state.song.lyrics = this.value;
      clearTimeout(t);
      t = setTimeout(function () {
        buildSectionChips();
        if (!state.song.form.length) state.song.form = LY.parse(state.song.lyrics).map(function (s) { return { tag: s.tag, repeat: 1 }; });
        renderForm(); refreshPreview(); upsertSong();
      }, 350);
    });
    $('#btnFromScore').addEventListener('click', function () {
      var src = (state.lastAI && state.lastAI.lyrics) || '';
      if (!src) { toast('먼저 악보에서 AI로 가사를 읽어 주세요', true); return; }
      state.song.lyrics = src; $('#sLyrics').value = src;
      buildSectionChips();
      state.song.form = LY.parse(src).map(function (s) { return { tag: s.tag, repeat: 1 }; });
      renderForm(); refreshPreview(); upsertSong();
      toast('악보에서 읽은 가사를 넣었습니다');
    });
    $('#btnNewSong').addEventListener('click', async function () {
      if (!(await modal({ title: '새 곡을 시작할까요?', body: '지금 곡은 저장되어 있으면 목록에 남습니다.', okText: '새 곡' }))) return;
      state.song = newSong();
      state.lastAI = null;
      loadSongIntoUI();
      toast('새 곡을 열었습니다');
    });
    $('#btnSaveSong').addEventListener('click', function () {
      if (!String(state.song.title || '').trim() && !String(state.song.lyrics || '').trim()) { toast('제목이나 가사를 먼저 넣어 주세요', true); return; }
      state.song.lyrics = $('#sLyrics').value;
      upsertSong(true);
      toast('곡을 저장했습니다 · 콘티에서 고를 수 있습니다');
    });

    /* 디자인 */
    ['themeSel', 'fontSel', 'sizeRange', 'linesSel', 'chkTitle', 'chkTag', 'chkOutline', 'chkShadow', 'chkAmen'].forEach(function (id) {
      var el = $('#' + id);
      el.addEventListener(el.type === 'range' ? 'input' : 'change', function () {
        readDesignFromUI();
        refreshPreview(); upsertSong();
      });
      if (id === 'sizeRange') el.addEventListener('input', function () { $('#sizeVal').textContent = this.value + 'pt'; });
    });

    $('#btnPptx').addEventListener('click', function () { makePptx([state.song], (state.song.title || '찬양') + '.pptx'); });

    $('#pvPrev').addEventListener('click', function () { goSlide(state.pvIndex - 1); });
    $('#pvNext').addEventListener('click', function () { goSlide(state.pvIndex + 1); });
    $('#btnPresent').addEventListener('click', function () {
      if (!state.pvSlides.length) { toast('먼저 가사를 넣어 주세요', true); return; }
      startPresent(state.pvSlides, state.pvDeckDesign, state.pvIndex);
    });
    $('#pvThumbs').addEventListener('click', function (e) {
      var th = e.target.closest('.th'); if (!th) return;
      goSlide(Number(th.dataset.i));
    });
  }

  function readDesignFromUI() {
    var d = state.song.design || {};
    d.theme = $('#themeSel').value;
    d.font = $('#fontSel').value;
    d.size = Number($('#sizeRange').value);
    d.lines = Number($('#linesSel').value);
    d.title = $('#chkTitle').checked;
    d.tag = $('#chkTag').checked;
    d.outline = $('#chkOutline').checked;
    d.shadow = $('#chkShadow').checked;
    d.amen = $('#chkAmen').checked;
    state.song.design = d;
    saveUI({ design: d });
    $('#sizeVal').textContent = d.size + 'pt';
  }
  function applyDesignToUI() {
    var d = LY.designOf(state.song);
    $('#themeSel').value = d.theme; $('#fontSel').value = d.font;
    $('#sizeRange').value = d.size; $('#sizeVal').textContent = d.size + 'pt';
    $('#linesSel').value = String(d.lines);
    $('#chkTitle').checked = d.title; $('#chkTag').checked = d.tag;
    $('#chkOutline').checked = d.outline; $('#chkShadow').checked = d.shadow;
    $('#chkAmen').checked = d.amen;
  }

  function buildSectionChips() {
    var secs = LY.parse(state.song.lyrics || '');
    var box = $('#secChips');
    if (!secs.length) { box.innerHTML = '<span class="hint">가사를 넣으면 구간이 나타납니다.</span>'; return; }
    box.innerHTML = secs.map(function (s, i) {
      return '<button type="button" class="chipbtn" data-tag="' + esc(s.tag) + '">' + esc(s.tag) + ' <span style="color:#6c7383">' + s.lines.filter(function (l) { return l.trim(); }).length + '줄</span></button>';
    }).join('');
    box.querySelectorAll('[data-tag]').forEach(function (b) {
      b.onclick = function () { addForm(b.getAttribute('data-tag'), 1); };
    });
  }

  function addForm(tag, repeat) {
    state.song.form = state.song.form || [];
    var last = state.song.form[state.song.form.length - 1];
    if (last && last.tag === tag) last.repeat = (last.repeat || 1) + (repeat || 1);
    else state.song.form.push({ tag: tag, repeat: repeat || 1 });
    renderForm(); refreshPreview(); upsertSong();
  }
  function renderForm() {
    var f = state.song.form || [];
    var box = $('#formList');
    if (!f.length) { box.innerHTML = '<span class="hint">왼쪽 구간을 눌러 순서를 만드세요. 예: 1절 → 후렴 → 2절 → 후렴</span>'; }
    else {
      box.innerHTML = f.map(function (x, i) {
        return '<span class="formitem">' + esc(x.tag) + (x.repeat > 1 ? ' <em>×' + x.repeat + '</em>' : '') +
          '<button type="button" data-i="' + i + '" data-op="add" title="한 번 더">＋</button>' +
          '<button type="button" data-i="' + i + '" data-op="x" title="빼기">✕</button></span>';
      }).join('');
    }
    $('#formHint').textContent = f.length ? f.length + '단계 · 슬라이드 ' + state.pvSlides.length + '장' : '';
    box.querySelectorAll('[data-op]').forEach(function (b) {
      b.onclick = function () {
        var i = Number(b.dataset.i);
        var it = state.song.form[i];
        if (b.dataset.op === 'add') it.repeat = Math.min(8, (it.repeat || 1) + 1);
        else if (it.repeat > 1) it.repeat -= 1;
        else state.song.form.splice(i, 1);
        renderForm(); refreshPreview(); upsertSong();
      };
    });
  }
  $('#btnFormPreset') && $('#btnFormPreset').addEventListener('click', function () {
    var secs = LY.parse(state.song.lyrics || '');
    state.song.form = LY.defaultForm(secs);
    renderForm(); refreshPreview(); upsertSong();
  });
  $('#btnFormClear') && $('#btnFormClear').addEventListener('click', function () {
    state.song.form = []; renderForm(); refreshPreview(); upsertSong();
  });

  var bgCache = {};
  function bgUrl(theme) {
    if (bgCache[theme]) return bgCache[theme];
    var cv = LY.themeCanvas(theme, 1280, 720);
    bgCache[theme] = cv.toDataURL('image/jpeg', 0.9);
    return bgCache[theme];
  }

  function refreshPreview() {
    if (!state.song) return;
    var d = LY.designOf(state.song);
    var slides = LY.slidesForSong(state.song);
    state.pvSlides = slides;
    state.pvDeckDesign = d;
    state.pvIndex = Math.max(0, Math.min(state.pvIndex, slides.length - 1));
    paintPreview();
    $('#pvTag').textContent = slides.length + '장';
    $('#formHint').textContent = (state.song.form || []).length ? (state.song.form || []).length + '단계 · 슬라이드 ' + slides.length + '장' : '';
  }

  function paintPreview() {
    var el = $('#pvSlide');
    var d = state.pvDeckDesign || LY.designOf(state.song);
    var s = state.pvSlides[state.pvIndex] || null;
    LY.paint(el, s, d, bgUrl(d.theme));
    $('#pvCount').textContent = (state.pvSlides.length ? (state.pvIndex + 1) : 0) + ' / ' + state.pvSlides.length;
    $('#pvThumbs').innerHTML = state.pvSlides.map(function (sl, i) {
      var lab = sl.kind === 'title' ? '제목' : sl.kind === 'amen' ? '아멘' : (sl.label || '');
      return '<div class="th' + (i === state.pvIndex ? ' on' : '') + '" data-i="' + i + '" style="background-image:url(\'' + bgUrl(d.theme) + '\')">' +
        '<span>' + esc(lab) + '</span></div>';
    }).join('');
  }
  function goSlide(i) {
    if (!state.pvSlides.length) return;
    state.pvIndex = (i + state.pvSlides.length) % state.pvSlides.length;
    paintPreview();
  }

  /* ═══════════════ 9. PPTX ═══════════════ */
  async function makePptx(songs, name) {
    var deck = [];
    var design = null;
    songs.forEach(function (s, si) {
      var d = LY.designOf(s);
      if (si === 0) design = d;
      var sl = LY.slidesForSong(s);
      /* 여러 곡 묶음에서는 곡마다 아멘을 붙이지 않고 마지막에 한 번만 */
      if (songs.length > 1) sl = sl.filter(function (x) { return x.kind !== 'amen'; });
      deck = deck.concat(sl);
    });
    if (songs.length > 1) {
      design = Object.assign({}, design, { title: true });
      deck.push({ kind: 'amen', lines: [] });
    }
    if (!deck.length) { toast('먼저 가사를 넣어 주세요', true); return; }
    busy(true, 'PPTX를 만드는 중… (' + deck.length + '장)');
    try {
      var r = await window.WorshipPptx.build({ slides: deck, design: design, title: name });
      download(r.blob, name.replace(/[\\/:*?"<>|]/g, '_'));
      toast('PPTX ' + r.count + '장을 만들었습니다');
    } catch (e) {
      toast((e && e.message) || 'PPTX를 만들지 못했습니다', true);
    } finally { busy(false); }
  }

  /* ═══════════════ 10. 전체화면 송출 ═══════════════ */
  var pstate = { slides: [], design: null, i: 0, black: false };
  function paintPresent() {
    var p = pstate;
    var frame = $('#pFrame'), txt = $('#pText');
    var th = LY.THEMES[(p.design && p.design.theme) || 'navy'] || LY.THEMES.navy;
    frame.style.backgroundImage = 'url("' + bgUrl((p.design && p.design.theme) || 'navy') + '")';
    var s = p.slides[p.i];
    var w = frame.clientWidth || 960;
    var fs = ((s && s.size) || (p.design && p.design.size) || 40) * ((w / LY.SLW) / 72);
    txt.innerHTML = '';
    txt.style.color = th.text;
    txt.style.fontFamily = LY.fontCss((p.design && p.design.font) || '맑은 고딕');
    txt.style.fontSize = Math.round(fs) + 'px';
    txt.style.lineHeight = '1.3';
    txt.style.textShadow = th.light ? 'none' : '0 3px 16px rgba(0,0,0,.6)';
    txt.style.webkitTextStroke = (p.design && p.design.outline && !th.light) ? (Math.max(1, fs * 0.02).toFixed(1) + 'px rgba(0,0,0,.5)') : '0';
    if (!s) { txt.textContent = ''; }
    else if (s.kind === 'title') {
      txt.innerHTML = '<div style="font-size:' + Math.round(fs * 1.35) + 'px;font-weight:800">' + esc(s.title || '') + '</div>' +
        (s.key ? '<div style="font-size:' + Math.round(fs * 0.5) + 'px;opacity:.85;color:' + th.tag + '">Key ' + esc(s.key) + '</div>' : '');
    } else if (s.kind === 'amen') {
      txt.innerHTML = '<div style="font-size:' + Math.round(fs * 1.45) + 'px;font-weight:800">아멘</div>';
    } else {
      var lab = (p.design && p.design.tag && s.label) ? '<div style="font-size:' + Math.round(fs * 0.4) + 'px;color:' + th.tag + ';margin-bottom:.6em;font-weight:800">' + esc(s.label) + '</div>' : '';
      txt.innerHTML = lab + '<div style="white-space:pre-wrap">' + esc((s.lines || []).join('\n')) + '</div>';
    }
    $('#pCount').textContent = (p.i + 1) + ' / ' + p.slides.length;
  }
  function startPresent(slides, design, start) {
    pstate = { slides: slides, design: design || LY.designOf(state.song), i: start || 0, black: false };
    var el = $('#present');
    el.hidden = false;
    el.classList.remove('black');
    paintPresent();
    try { if (el.requestFullscreen) el.requestFullscreen(); } catch (e) {}
    setTimeout(function () { try { if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(function () {}); } catch (e) {} }, 300);
  }
  function endPresent() {
    var el = $('#present');
    el.hidden = true;
    try { screen.orientation && screen.orientation.lock && screen.orientation.lock('portrait').catch(function () {}); } catch (e) {}
    try { if (document.fullscreenElement) document.exitFullscreen(); } catch (e) {}
  }
  function bindPresent() {
    $('#pNext').onclick = function () { if (pstate.i < pstate.slides.length - 1) { pstate.i++; paintPresent(); } };
    $('#pPrev').onclick = function () { if (pstate.i > 0) { pstate.i--; paintPresent(); } };
    $('#pClose').onclick = endPresent;
    $('#pBlack').onclick = function () { pstate.black = !pstate.black; $('#present').classList.toggle('black', pstate.black); };
    document.addEventListener('keydown', function (e) {
      if ($('#present').hidden) return;
      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') { e.preventDefault(); if (pstate.i < pstate.slides.length - 1) { pstate.i++; paintPresent(); } }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); if (pstate.i > 0) { pstate.i--; paintPresent(); } }
      else if (e.key === 'b' || e.key === 'B') { pstate.black = !pstate.black; $('#present').classList.toggle('black', pstate.black); }
      else if (e.key === 'Escape') endPresent();
    });
    var fr = $('#present');
    var tx = 0, ty = 0;
    fr.addEventListener('touchstart', function (e) { tx = e.touches[0].clientX; ty = e.touches[0].clientY; }, { passive: true });
    fr.addEventListener('touchend', function (e) {
      var x = e.changedTouches[0].clientX, y = e.changedTouches[0].clientY;
      if (Math.abs(x - tx) > 40 && Math.abs(x - tx) > Math.abs(y - ty)) {
        if (x < tx && pstate.i < pstate.slides.length - 1) { pstate.i++; paintPresent(); }
        if (x > tx && pstate.i > 0) { pstate.i--; paintPresent(); }
      } else if (Math.abs(x - tx) < 10 && Math.abs(y - ty) < 10) {
        if (pstate.i < pstate.slides.length - 1) { pstate.i++; paintPresent(); }
      }
    }, { passive: true });
    window.addEventListener('resize', function () { if (!$('#present').hidden) paintPresent(); });
  }

  /* ═══════════════ 11. 콘티 ═══════════════ */
  function newConti() {
    var name = ($('#contiName').value || '').trim();
    if (!name) { toast('콘티 이름을 먼저 적어 주세요', true); $('#contiName').focus(); return; }
    var c = { id: uid(), name: name, songIds: [], createdAt: Date.now(),
      design: Object.assign({}, LY.designOf(state.song || {}), { title: true }) };
    state.conti.unshift(c);
    $('#contiName').value = '';
    persist(); renderConti();
    toast('콘티를 만들었습니다. 아래에서 곡을 추가하세요');
  }

  function renderConti() {
    $('#contiCount').textContent = String(state.conti.length);
    $('#libCount').textContent = String(state.songs.length);
    var box = $('#contiList');
    if (!state.conti.length) box.innerHTML = '<span class="hint">아직 콘티가 없습니다. 위에서 이름을 적고 ‘콘티 만들기’를 눌러 주세요.</span>';
    else {
      box.innerHTML = state.conti.map(function (c) {
        var rows = c.songIds.map(function (id, i) {
          var s = state.songs.filter(function (x) { return x.id === id; })[0];
          if (!s) return '';
          return '<div class="songrow"><b>' + (i + 1) + '</b><span class="t">' + esc(s.title || '제목 없음') + '</span>' +
            '<span class="k">' + esc(s.key || '-') + '</span>' +
            '<button data-act="up" data-c="' + c.id + '" data-i="' + i + '">↑</button>' +
            '<button data-act="down" data-c="' + c.id + '" data-i="' + i + '">↓</button>' +
            '<button data-act="del" data-c="' + c.id + '" data-i="' + i + '">✕</button></div>';
        }).join('');
        var opts = state.songs.filter(function (s) { return c.songIds.indexOf(s.id) < 0; })
          .map(function (s) { return '<option value="' + s.id + '">' + esc(s.title || '제목 없음') + (s.key ? ' · ' + esc(s.key) : '') + '</option>'; }).join('');
        return '<div class="conti"><h4>📋 ' + esc(c.name) + ' <small>' + c.songIds.length + '곡</small>' +
          '<span style="flex:1"></span>' +
          '<button class="btn small" data-act="show" data-c="' + c.id + '">⛶ 송출</button>' +
          '<button class="btn small primary" data-act="pptx" data-c="' + c.id + '">📥 PPTX</button>' +
          '<button class="btn small danger" data-act="rmconti" data-c="' + c.id + '">삭제</button></h4>' +
          (rows || '<div class="hint" style="padding:8px 0">곡이 없습니다.</div>') +
          '<div class="row" style="margin-top:8px"><select data-pick="' + c.id + '" style="flex:1">' +
          (opts ? '<option value="">— 곡 고르기 —</option>' + opts : '<option value="">저장한 곡이 없습니다</option>') +
          '</select><button class="btn small" data-act="add" data-c="' + c.id + '">＋ 추가</button></div></div>';
      }).join('');
    }

    var lib = $('#libList');
    if (!state.songs.length) lib.innerHTML = '<span class="hint">‘가사 → PPT’에서 곡을 저장하면 여기에 쌓입니다.</span>';
    else {
      lib.innerHTML = state.songs.map(function (s) {
        return '<div class="songrow"><b>🎵</b><span class="t">' + esc(s.title || '제목 없음') + '</span>' +
          '<span class="k">' + esc(s.key || '-') + '</span>' +
          '<button data-act="open" data-s="' + s.id + '">열기</button>' +
          '<button data-act="rmsong" data-s="' + s.id + '">✕</button></div>';
      }).join('');
    }
  }

  function findConti(id) { return state.conti.filter(function (c) { return c.id === id; })[0]; }
  function contiSlides(c) {
    var out = [];
    c.songIds.forEach(function (id, idx) {
      var s = state.songs.filter(function (x) { return x.id === id; })[0];
      if (!s) return;
      var t = JSON.parse(JSON.stringify(s));
      t.design = Object.assign({}, c.design || t.design, { amen: false, title: true });
      var sl = LY.slidesForSong(t);
      sl = sl.filter(function (x) { return x.kind !== 'amen'; });
      out = out.concat(sl);
    });
    if (c.design && c.design.amen !== false) out.push({ kind: 'amen', lines: [] });
    return out;
  }

  function bindConti() {
    $('#btnNewConti').addEventListener('click', newConti);
    $('#contiList').addEventListener('click', async function (e) {
      var b = e.target.closest('[data-act]'); if (!b) return;
      var act = b.dataset.act, c = findConti(b.dataset.c);
      if (act === 'add') {
        var sel = document.querySelector('[data-pick="' + b.dataset.c + '"]');
        if (!sel || !sel.value) { toast('추가할 곡을 골라 주세요', true); return; }
        c.songIds.push(sel.value); persist(); renderConti(); return;
      }
      if (act === 'rmconti') {
        if (!(await modal({ title: '콘티를 지울까요?', body: esc(c.name) + ' 콘티만 지웁니다. 곡은 그대로 남습니다.', okText: '지우기', danger: true }))) return;
        state.conti = state.conti.filter(function (x) { return x.id !== c.id; }); persist(); renderConti(); return;
      }
      if (!c) return;
      var i = Number(b.dataset.i);
      if (act === 'up' && i > 0) { var t = c.songIds[i - 1]; c.songIds[i - 1] = c.songIds[i]; c.songIds[i] = t; persist(); renderConti(); }
      else if (act === 'down' && i < c.songIds.length - 1) { var t2 = c.songIds[i + 1]; c.songIds[i + 1] = c.songIds[i]; c.songIds[i] = t2; persist(); renderConti(); }
      else if (act === 'del') { c.songIds.splice(i, 1); persist(); renderConti(); }
      else if (act === 'show') {
        var sl = contiSlides(c);
        if (!sl.length) { toast('콘티에 곡을 먼저 넣어 주세요', true); return; }
        startPresent(sl, c.design || LY.designOf(state.song || {}), 0);
      } else if (act === 'pptx') {
        var songs2 = c.songIds.map(function (id) { return state.songs.filter(function (x) { return x.id === id; })[0]; }).filter(Boolean);
        if (!songs2.length) { toast('콘티에 곡을 먼저 넣어 주세요', true); return; }
        makePptx(songs2, c.name + '.pptx');
      }
    });
    $('#libList').addEventListener('click', async function (e) {
      var b = e.target.closest('[data-act]'); if (!b) return;
      var id = b.dataset.s;
      var s = state.songs.filter(function (x) { return x.id === id; })[0];
      if (!s) return;
      if (b.dataset.act === 'open') {
        state.song = JSON.parse(JSON.stringify(s));
        loadSongIntoUI();
        showTab('lyrics');
      } else if (b.dataset.act === 'rmsong') {
        if (!(await modal({ title: '곡을 지울까요?', body: esc(s.title || '제목 없음') + ' 을(를) 목록에서 지웁니다.', okText: '지우기', danger: true }))) return;
        state.songs = state.songs.filter(function (x) { return x.id !== id; });
        state.conti.forEach(function (c) { c.songIds = c.songIds.filter(function (x) { return x !== id; }); });
        if (state.song && state.song.id === id) { state.song = newSong(); loadSongIntoUI(); }
        persist(); renderConti(); renderPickers();
      }
    });
  }

  /* ═══════════════ 12. 설정 · 동기화 ═══════════════ */
  function refreshSettings() {
    $('#keyState').textContent = AI.hasKey() ? ('키 저장됨 · ' + AI.getModel()) : '키 없음';
    $('#modelSel').value = AI.getModel();
    $('#apiKey').value = '';
    $('#apiKey').placeholder = AI.hasKey() ? '저장된 키가 있습니다 (바꿀 때만 입력)' : 'AQ.… 또는 AIza…';
    $('#syncState').textContent = state.sync.at
      ? ('연결됨 · 마지막 ' + new Date(state.sync.at).toLocaleString('ko-KR'))
      : '아직 연결하지 않았습니다.';
    $('#syncTopTxt').textContent = state.sync.at ? '동기화' : '저장됨';
  }

  function bindSettings() {
    $('#btnKeySave').addEventListener('click', async function () {
      var k = ($('#apiKey').value || '').trim();
      if (!k) { toast('API 키를 입력해 주세요', true); return; }
      if (!/^(AQ\.|AIza)/.test(k)) { toast('AQ. 또는 AIza로 시작하는 키를 넣어 주세요', true); return; }
      AI.setKey(k); AI.setModel($('#modelSel').value);
      $('#apiKey').value = '';
      refreshSettings();
      toast('Gemini API 키를 이 기기에 저장했습니다');
    });
    $('#btnKeyTest').addEventListener('click', async function () {
      var k = ($('#apiKey').value || '').trim();
      if (k) { if (!/^(AQ\.|AIza)/.test(k)) { toast('키 형식을 확인해 주세요', true); return; } AI.setKey(k); }
      if (!AI.hasKey()) { toast('먼저 키를 넣어 주세요', true); return; }
      busy(true, 'AI에 연결해 보는 중…');
      try {
        var t = await AI.test();
        $('#keyState').textContent = '연결됨 · ' + AI.getModel();
        toast('AI 연결 성공: ' + String(t).slice(0, 40));
      } catch (e) { toast('연결 실패 · ' + (e.message || e), true); }
      finally { busy(false); }
    });
    $('#btnKeyClear').addEventListener('click', function () {
      AI.setKey(''); refreshSettings(); toast('API 키를 지웠습니다');
    });
    $('#modelSel').addEventListener('change', function () { AI.setModel(this.value); if (AI.hasKey()) toast('모델을 바꿨습니다'); });

    $('#btnSyncOn').addEventListener('click', connectSync);
    $('#btnSyncPush').addEventListener('click', function () { syncPush(true); });
    $('#btnSyncPull').addEventListener('click', function () { syncPull(true); });
    $('#btnSyncTop').addEventListener('click', function () {
      if ($('#tab-set').classList.contains('on')) { syncPull(true); return; }
      showTab('set');
    });

    $('#btnExport').addEventListener('click', function () {
      var data = JSON.stringify({ app: 'deoksin-worship', v: 1, songs: state.songs, conti: state.conti, savedAt: Date.now() }, null, 0);
      download(new Blob([data], { type: 'application/json' }), '찬양자료_' + new Date().toISOString().slice(0, 10) + '.json');
    });
    $('#fImport').addEventListener('change', async function (e) {
      var f = e.target.files[0]; if (!f) return;
      try {
        var txt = await f.text();
        var d = JSON.parse(txt);
        if (!d || !Array.isArray(d.songs)) throw new Error('찬양 자료 파일이 아닙니다');
        if (!(await modal({ title: '자료를 가져올까요?', body: '이 기기의 곡 ' + state.songs.length + '개를 파일의 곡 ' + d.songs.length + '개로 바꿉니다.', okText: '가져오기' }))) return;
        state.songs = d.songs; state.conti = Array.isArray(d.conti) ? d.conti : [];
        state.song = state.songs[0] ? JSON.parse(JSON.stringify(state.songs[0])) : newSong();
        persist(true); loadSongIntoUI(); renderConti(); renderPickers();
        toast('자료를 가져왔습니다');
      } catch (err) { toast('가져오지 못했습니다 · ' + (err.message || err), true); }
      finally { e.target.value = ''; }
    });
    $('#btnWipe').addEventListener('click', async function () {
      if (!(await modal({ title: '이 기기 자료를 비울까요?', body: '저장한 곡·콘티·악보 사진이 모두 사라집니다. 되돌릴 수 없습니다.', okText: '비우기', danger: true }))) return;
      state.songs = []; state.conti = []; state.song = newSong();
      persist(true); loadSongIntoUI(); renderConti(); renderPickers();
      toast('이 기기 자료를 비웠습니다');
    });
  }

  /* ── 동기화 (교회 시트에 암호문만) ── */
  var SYNC_URL = 'https://script.google.com/macros/s/AKfycbxGfR4B0Em4UcfsIU3A5rMyk2tlCmno5tBUbmnLz_0XakP9OoxcsBgCugvdZrRMdDT7Rg/exec';
  var ITERS = 150000;
  var enc = new TextEncoder(), dec = new TextDecoder();
  function b64b(buf) {
    var u = new Uint8Array(buf), s = '';
    for (var i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function b64u(s) {
    var bin = atob(String(s || '')), u = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
  }
  async function sha256hex(s) {
    var d = await crypto.subtle.digest('SHA-256', enc.encode(s));
    return Array.prototype.map.call(new Uint8Array(d), function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
  }
  async function deriveKey(pw, salt) {
    var km = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: salt, iterations: ITERS, hash: 'SHA-256' }, km,
      { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function aesEnc(key, obj) {
    var iv = crypto.getRandomValues(new Uint8Array(12));
    var ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, enc.encode(JSON.stringify(obj)));
    return { iv: b64b(iv), ct: b64b(ct) };
  }
  async function aesDec(key, box) {
    var pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64u(box.iv) }, key, b64u(box.ct));
    return JSON.parse(dec.decode(pt));
  }
  async function syncApi(body) {
    var r = await fetch(SYNC_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow' });
    var txt = await r.text();
    var j = null;
    try { j = JSON.parse(txt); } catch (e) {}
    if (!j || j.ok === false) throw new Error((j && (j.message || j.error)) || '동기화 서버에 연결하지 못했습니다');
    return j;
  }

  /* 포털이 이 기기에 봉인해 둔 통합 비밀번호를 꺼내 동기화 암호로 쓴다(있을 때만, 조용히) */
  function devKey() {
    return new Promise(function (res) {
      try {
        var rq = indexedDB.open('dkp-dev', 1);
        rq.onupgradeneeded = function () {
          if (!rq.result.objectStoreNames.contains('k')) rq.result.createObjectStore('k');
        };
        rq.onsuccess = function () {
          var db = rq.result;
          try {
            var tx = db.transaction('k', 'readonly');
            var g = tx.objectStore('k').get('dev');
            g.onsuccess = function () { res((g.result && g.result.key) || null); };
            g.onerror = function () { res(null); };
          } catch (e) { res(null); }
        };
        rq.onerror = function () { res(null); };
      } catch (e) { res(null); }
    });
  }
  async function portalPassword() {
    try {
      var box = JSON.parse(localStorage.getItem('dkp.pass.v1') || 'null');
      if (!box || !box.iv || !box.ct) return '';
      var key = await devKey();
      if (!key) return '';
      var pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64u(box.iv) }, key, b64u(box.ct));
      var o = JSON.parse(dec.decode(pt));
      return (o && o.pw) || '';
    } catch (e) { return ''; }
  }

  async function connectSync() {
    var pw = ($('#syncPw').value || '').trim();
    if (pw.length < 4) { toast('동기화 암호를 4자 이상 넣어 주세요', true); return; }
    busy(true, '동기화를 준비하는 중…');
    try {
      state.sync.pw = pw;
      state.sync.slot = (await sha256hex('dkp-worship-v1|' + pw)).slice(0, 48);
      state.sync.at = Date.now();
      $('#syncState').textContent = '연결됨 · 곡 ' + state.songs.length + '개 · 다른 기기와 이어집니다';
      saveUI({ syncAt: state.sync.at });
      toast('동기화에 연결했습니다');
      var got = await syncPull(false);
      if (!got && state.songs.length) await syncPush(false);
    } catch (e) {
      toast((e && e.message) || '연결하지 못했습니다', true);
    } finally { busy(false); }
  }

  function syncPayload() {
    var songs = state.songs.map(function (s) {
      var c = JSON.parse(JSON.stringify(s));
      if (c.score && Array.isArray(c.score.pages)) {
        c.score.pages = c.score.pages.map(function (p) {
          return { w: p.w, h: p.h, boxes: p.boxes || [], strokes: p.strokes || [], img: false };
        });
      }
      return c;
    });
    return { v: 1, songs: songs, conti: state.conti, savedAt: Date.now(), device: deviceName() };
  }

  /* 암호를 입력해 두고 ‘올리기/내려받기’만 눌러도 바로 연결되게 */
  async function ensureSync() {
    if (state.sync.slot && state.sync.pw) return true;
    var pw = ($('#syncPw').value || '').trim() || state.sync.pw;
    if (!pw || pw.length < 4) {
      showTab('set');
      toast('동기화 암호를 넣고 ‘연결’을 눌러 주세요', true);
      return false;
    }
    state.sync.pw = pw;
    state.sync.slot = (await sha256hex('dkp-worship-v1|' + pw)).slice(0, 48);
    return true;
  }

  async function syncPush(manual) {
    if (!(await ensureSync())) return;
    if (state.sync._busy) return;
    state.sync._busy = true;
    try {
      var salt = crypto.getRandomValues(new Uint8Array(16));
      if (state.sync.salt) salt = b64u(state.sync.salt);
      var key = await deriveKey(state.sync.pw, salt);
      var payload = syncPayload();
      var env = { v: 1, salt: b64b(salt), iters: ITERS, box: await aesEnc(key, payload) };
      var raw = JSON.stringify(env);
      var chunks = [];
      for (var i = 0; i < raw.length; i += 38000) chunks.push(raw.slice(i, i + 38000));
      await syncApi({ action: 'push', slot: state.sync.slot, updatedAt: payload.savedAt, savedAt: payload.savedAt, device: payload.device, chunks: chunks });
      state.sync.salt = env.salt;
      state.sync.lastPush = payload.savedAt;
      state.sync.at = Date.now();
      $('#syncState').textContent = '올렸습니다 · ' + new Date().toLocaleTimeString('ko-KR');
      $('#syncTopTxt').textContent = '동기화됨';
      if (manual) toast('다른 기기에서 받을 수 있게 올렸습니다');
    } catch (e) {
      if (manual) toast('올리지 못했습니다 · ' + (e.message || e), true);
    } finally { state.sync._busy = false; }
  }

  async function syncPull(manual) {
    if (!(await ensureSync())) return;
    try {
      var r = await syncApi({ action: 'pull', slot: state.sync.slot });
      if (!r.chunks || !r.chunks.length) {
        if (manual) toast('이 암호로 올려 둔 자료가 없습니다. 암호를 확인하거나 ‘올리기’를 눌러 이 기기 자료를 올려 주세요');
        return false;
      }
      var env = JSON.parse(r.chunks.join(''));
      var key = await deriveKey(state.sync.pw, b64u(env.salt));
      var data = await aesDec(key, env.box);
      if (!data || !Array.isArray(data.songs)) throw new Error('자료를 읽지 못했습니다');
      /* 악보 사진은 기기에 있는 것을 살린다 */
      var byId = {};
      state.songs.forEach(function (s) { byId[s.id] = s; });
      data.songs.forEach(function (s) {
        var local = byId[s.id];
        if (local && local.score && s.score && Array.isArray(local.score.pages)) {
          s.score.pages = (s.score.pages || []).map(function (p, i) {
            var lp = local.score.pages[i];
            return lp && lp.src ? Object.assign({}, p, { src: lp.src }) : p;
          });
        }
      });
      state.songs = data.songs;
      state.conti = Array.isArray(data.conti) ? data.conti : [];
      state.sync.salt = env.salt;
      state.sync.at = Date.now();
      var cur = state.song ? state.songs.filter(function (x) { return x.id === state.song.id; })[0] : null;
      var blank = !state.song || (!String(state.song.title || '').trim() && !String(state.song.lyrics || '').trim());
      if (cur) { state.song = JSON.parse(JSON.stringify(cur)); loadSongIntoUI(); }
      else if (blank && state.songs[0]) { state.song = JSON.parse(JSON.stringify(state.songs[0])); loadSongIntoUI(); }
      persist(true); renderConti(); renderPickers();
      $('#syncState').textContent = '내려받았습니다 · 곡 ' + state.songs.length + '개 · ' + new Date().toLocaleTimeString('ko-KR');
      if (manual) toast('다른 기기의 자료를 받았습니다');
      return true;
    } catch (e) {
      if (manual) toast('내려받지 못했습니다 · ' + (e.message || e), true);
      return false;
    }
  }

  var pushTimer = null;
  function schedulePush() {
    if (!state.sync.slot) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(function () { syncPush(false); }, 6000);
  }

  /* ═══════════════ 13. 곡 불러오기/저장 UI ═══════════════ */
  function loadSongIntoUI() {
    var s = state.song;
    $('#sTitle').value = s.title || '';
    $('#sKey').value = s.key || 'G';
    $('#sLyrics').value = s.lyrics || '';
    $('#semiVal').textContent = '0';
    applyDesignToUI();
    buildSectionChips();
    renderForm();
    SE.clear();
    if (s.score && Array.isArray(s.score.pages) && s.score.pages.length) {
      s.score.pages.forEach(function (p) {
        if (!p.src) return;
        SE.pages().push(p);
      });
      SE.state.index = 0;
      SE.render();
    }
    renderKeyBox();
    refreshPreview();
    renderBoxList();
    renderFileInfo();
    renderPickers();
  }

  function renderPickers() {
    var sel = $('#songPick');
    if (sel) {
      var cur = state.song ? state.song.id : '';
      sel.innerHTML = '<option value="">— 곡 고르기 —</option>' + state.songs.map(function (s) {
        return '<option value="' + s.id + '"' + (s.id === cur ? ' selected' : '') + '>' + esc(s.title || '제목 없음') + (s.key ? ' · ' + s.key : '') + '</option>';
      }).join('');
    }
  }

  function bindMisc() {
    $$('.tabs button').forEach(function (b) {
      b.addEventListener('click', function () { showTab(b.getAttribute('data-tab')); });
    });
    var pick = $('#songPick');
    if (pick) pick.addEventListener('change', function () {
      var s = state.songs.filter(function (x) { return x.id === this.value; })[0];
      if (!s) return;
      state.song = JSON.parse(JSON.stringify(s));
      state.lastAI = null;
      loadSongIntoUI();
    });
    $('#fImport') && null;
    $('#btnAi').addEventListener('click', runAi);
    document.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) {
        if ($('#tab-score').classList.contains('on')) { e.preventDefault(); SE.undo(); }
      }
    });
    window.addEventListener('beforeunload', function () { if (state.song) upsertSong(); });
    var rzTimer = null;
    window.addEventListener('resize', function () {
      clearTimeout(rzTimer);
      rzTimer = setTimeout(function () {
        if ($('#tab-score').classList.contains('on')) SE.render();
      }, 260);
    });
  }

  /* ═══════════════ 14. 시작 ═══════════════ */
  async function boot() {
    fillKeySelects();
    bindMisc(); bindScore(); bindSongFields(); bindConti(); bindSettings(); bindPresent();

    var saved = await dbGet('store');
    if (saved) {
      state.songs = Array.isArray(saved.songs) ? saved.songs : [];
      state.conti = Array.isArray(saved.conti) ? saved.conti : [];
    }
    var ui = loadUI();
    state.song = state.songs.length ? JSON.parse(JSON.stringify(state.songs[0])) : newSong();
    if (ui.design) state.song.design = Object.assign({}, state.song.design, ui.design);
    $('#boxSize').value = ui.boxSizePct || 100;
    $('#boxSizeVal').textContent = (ui.boxSizePct || 100) + '%';
    SE.setOpts({ boxSizePct: ui.boxSizePct || 100 });
    if (ui.patch) { $('#patchSel').value = ui.patch; SE.setOpts({ patch: ui.patch }); }
    if (ui.color) { $('#boxColor').value = ui.color; SE.setOpts({ color: ui.color }); }
    if (ui.patchPad != null) {
      var names = ['없음', '보통', '넓게', '아주 넓게', '최대'];
      $('#patchPad').value = ui.patchPad;
      $('#patchPadVal').textContent = names[ui.patchPad] || '보통';
      SE.setOpts({ patchPad: ui.patchPad });
    }

    loadSongIntoUI();
    renderConti();
    refreshSettings();

    var ok = await checkAccess();
    state.ready = true;
    if (!ok) return;
    /* 처음 여는 분께 한 번만 사용법을 보여 준다 */
    if (!localStorage.getItem('worship.guide.v1')) {
      try { localStorage.setItem('worship.guide.v1', '1'); } catch (e) {}
      modal({
        title: '🎵 찬양 악보·PPT 사용법',
        body: '<div style="font-size:13.5px;line-height:1.75;color:#3a4453">' +
          '<p style="margin:0 0 10px"><b>① 악보 전조</b> — <b>악보 불러오기</b>로 사진·PDF를 올리고, <b>AI로 코드·가사 읽기</b>를 누르면 코드 자리를 찾아 줍니다. 오른쪽에서 <b>키</b>를 고르면 한 번에 옮겨집니다.</p>' +
          '<p style="margin:0 0 10px"><b>② 가사 → PPT</b> — 가사를 붙여넣고 <b>#1절 #후렴</b>처럼 구간을 적은 뒤, 구간을 눌러 <b>송폼 순서</b>를 만듭니다. <b>이 곡 PPTX 만들기</b>로 예배용 파일이 나옵니다.</p>' +
          '<p style="margin:0 0 10px"><b>③ 콘티</b> — 여러 곡을 담아 한 번에 PPTX로 만들고, 그대로 <b>전체화면 송출</b>할 수 있습니다.</p>' +
          '<p style="margin:0 0 10px"><b>④ 기기 간 동기화</b> — 설정에서 <b>동기화 암호</b>를 정하면 곡·콘티가 암호화되어 다른 기기와 이어집니다.</p>' +
          '<p style="margin:0"><b>⑤ 악보→PPT</b> — 악보 사진·PDF를 올리면 오선 사이를 찾아 <b>단별로 나누고</b>, 흰 종이를 지워 예배 배경 위에 악보만 얹은 <b>16:9 슬라이드</b>로 만듭니다. 위쪽에 ♪ 곡 제목이 들어가고, 잘린 곳은 분할선을 끌어 고칠 수 있습니다.</p></div>',
        okText: '시작하기', cancelText: '닫기'
      });
    }
    /* 포털 통합 비밀번호가 이 기기에 봉인돼 있으면 그대로 동기화에 연결한다 */
    portalPassword().then(async function (pp) {
      if (!pp) return;
      state.sync.pw = pp;
      state.sync.slot = (await sha256hex('dkp-worship-v1|' + pp)).slice(0, 48);
      state.sync.at = Date.now();
      syncPull(false);
    });
  }

  window.addEventListener('pageshow', function (ev) { if (ev.persisted) checkAccess().then(function (ok) { if (ok) refreshPreview(); }); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
