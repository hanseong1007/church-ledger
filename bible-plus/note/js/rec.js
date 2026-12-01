/* ============================================================================
   rec.js — 설교 음성 녹음 · 실시간 한국어 받아쓰기 (모두 무료)
   ----------------------------------------------------------------------------
   · 기기는 마이크를 하나만 쓸 수 있습니다. 녹음(MediaRecorder)과
     받아쓰기(SpeechRecognizer/Web Speech)를 함께 켜면 한쪽이 늘 실패하므로,
     방식을 [🎙 녹음만] [📝 받아쓰기만] [🎙📝 동시] 중 하나로 고르게 하고
     쓸 수 없는 방식은 이유를 보여 주며 막습니다. (2026-12-01, 1.0.3)
       - 전용 앱(안드로이드 음성인식)과 휴대폰 브라우저: '동시' 를 막습니다.
       - 컴퓨터 크롬처럼 둘을 함께 쓸 수 있는 곳에서만 '동시' 를 엽니다.
   · 받아쓰기: 웹은 브라우저 내장 음성인식(ko-KR). 앱(WebView)에는 이 기능이
     없어 안드로이드 음성인식기를 다리로 잇습니다
     (window.DeoksinBible.startSpeech → window.__deoksinSpeech 콜백).
   · 녹음: MediaRecorder 로 실제 소리를 녹음해 **이 기기(IndexedDB)** 에만 둡니다.
     구글 시트에는 글·필기만 암호화되어 오르고, 소리 파일은 올리지 않습니다.
   · 재생 시간: WebM 은 audio.duration 이 Infinity 로 잡히므로, 녹음할 때 잰
     실제 시간(note.audio.dur)을 먼저 쓰고 isFinite 로 걸러 'Infinity:NaN' 이
     화면에 나오지 않게 합니다.
   ========================================================================== */
(function (g) {
  'use strict';

  var MODE_KEY = 'ba.recMode';

  var st = {
    note: null, editor: null,
    mode: 'stt',
    running: false,                        /* '시작' ~ '멈춤' */
    mr: null, chunks: [], stream: null,
    startedAt: 0, dur: 0, timer: null,
    sr: null, sttStop: true, sttFatal: false, sttErrRun: 0, restarts: 0,
    finals: '', level: 0, lastErr: '',
    audio: null, blob: null, url: '', replaying: false
  };

  function $(s, r) { return U.$(s, r); }

  /* ── 쓸 수 있는 기능 알아보기 ─────────────────────────────────────────── */
  function nativeSpeech() {
    return !!(g.DeoksinBible && g.DeoksinBible.startSpeech
      && g.DeoksinBible.speechSupported && g.DeoksinBible.speechSupported());
  }
  function webSpeech() { return !!(g.SpeechRecognition || g.webkitSpeechRecognition); }
  function inApp() { return !!(g.DeoksinBible && g.DeoksinBible.startSpeech); }
  function isPhone() {
    var ua = (navigator && navigator.userAgent) || '';
    return /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  }
  function caps() {
    var rec = !!(g.MediaRecorder && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    var stt = webSpeech() ? 'web' : (nativeSpeech() ? 'native' : null);
    /* 휴대폰(앱·브라우저)은 마이크를 하나만 쓸 수 있어 함께 켤 수 없습니다. */
    var both = !!(rec && stt === 'web' && !isPhone());
    return { rec: rec, stt: stt, both: both };
  }

  function avail(mode, c) {
    c = c || caps();
    if (mode === 'rec') return c.rec;
    if (mode === 'stt') return !!c.stt;
    if (mode === 'both') return c.both;
    return false;
  }

  function savedMode() {
    try { return localStorage.getItem(MODE_KEY) || ''; } catch (e) { return ''; }
  }

  function pickMode(c) {
    var m = savedMode();
    if (avail(m, c)) return m;
    if (c.stt) return 'stt';
    if (c.rec) return 'rec';
    return 'stt';
  }

  /* ── 패널 그리기 ─────────────────────────────────────────────────────── */
  function open(editor, note) {
    st.editor = editor; st.note = note;
    var p = $('#recPanel');
    if (!p) return;
    if (!p.hidden) { close(); return; }
    var c = caps();
    p.hidden = false;
    p.innerHTML =
      '<div class="rec-head"><span class="ttl">🎙️ 설교 녹음 · 받아쓰기</span><span class="grow"></span>' +
      '<button class="kb-mini" id="recClose">닫기</button></div>' +
      '<div class="rec-modes" role="radiogroup" aria-label="녹음 방식">' +
      '<button class="rec-mode" data-mode="rec" role="radio">🎙 녹음만</button>' +
      '<button class="rec-mode" data-mode="stt" role="radio">📝 받아쓰기만</button>' +
      '<button class="rec-mode" data-mode="both" role="radio">🎙📝 동시</button>' +
      '</div>' +
      '<div class="tiny muted" id="recModeHint" style="margin:2px 0 6px;line-height:1.5"></div>' +
      '<div class="rec-status" id="recStatus" hidden><span class="dot"></span>' +
      '<span class="txt" id="recStatusTxt"></span>' +
      '<span class="rec-lvl" id="recLvlBox" hidden><i id="recLvl"></i></span></div>' +
      '<div class="rec-live" id="recLive"><span class="muted">‘시작’을 누르고 말하면 여기에 받아쓰기가 됩니다.</span></div>' +
      '<div class="row" style="gap:6px;margin-top:8px;align-items:center;flex-wrap:wrap">' +
      '<button class="btn sm" id="recStart">● 시작</button>' +
      '<button class="btn sm line" id="recStop" hidden>■ 멈춤</button>' +
      '<label class="rec-chk" style="margin-left:2px"><input type="checkbox" id="optAuto" checked> 글 자동 입력</label>' +
      '<span class="grow"></span><span class="tiny muted" id="recClock">0:00</span></div>' +
      /* 🔖 구간 북마크 — 녹음·재생 중 1탭으로 지금 위치를 찍는다 */
      '<div class="bm-bar">' +
      '<button class="btn sm bm-add" id="recBm" title="지금 위치를 북마크(03:15)">🔖 북마크</button>' +
      '<span class="tiny muted" id="recBmAt">0:00</span>' +
      '<span class="grow"></span>' +
      '<button class="kb-mini" id="recFix" title="받아쓰기 용어 교정">✍️ 교정</button>' +
      '<button class="kb-mini" id="recPara" title="문단 정리">¶ 문단</button>' +
      '</div>' +
      '<div class="bm-edit" id="recBmEdit" hidden>' +
      '<span class="tiny bm-time" id="recBmT">0:00</span>' +
      '<input class="input bm-memo" id="recBmMemo" placeholder="한 줄 메모 (비워도 됩니다)" maxlength="80">' +
      '<button class="btn sm" id="recBmSave">저장</button>' +
      '<button class="kb-mini" id="recBmCancel">취소</button></div>' +
      '<div class="bm-list" id="recBms"></div>' +
      '<div class="rec-player" id="recPlayer" hidden>' +
      '<button class="tool" id="rpPlay" title="재생">▶</button>' +
      '<button class="kb-mini" id="rpBack">−10초</button>' +
      '<button class="kb-mini" id="rpFwd">+10초</button>' +
      '<span class="tiny" id="rpTime">0:00 / 0:00</span>' +
      '<span class="grow"></span>' +
      '<button class="kb-mini rate" data-rate="1">1.0x</button>' +
      '<button class="kb-mini rate" data-rate="1.25">1.25x</button>' +
      '<button class="kb-mini rate" data-rate="1.5">1.5x</button>' +
      '<button class="kb-mini" id="rpDown">내려&amp;받기</button>' +
      '<button class="kb-mini" id="rpDict" title="저장된 녹음을 들려주며 받아쓰기">🔁 들으며 받아쓰기</button>' +
      '</div>' +
      '<div class="tiny muted" id="recInfo" style="margin-top:6px"></div>';

    $('#recClose').onclick = close;
    $('#recStart').onclick = start;
    $('#recStop').onclick = stop;
    U.$$('.rec-mode', p).forEach(function (b) {
      b.onclick = function () {
        if (b.disabled) {
          U.toast(hintFor(b.getAttribute('data-mode'), c));
          return;
        }
        setMode(b.getAttribute('data-mode'), c);
      };
    });
    $('#rpPlay').onclick = togglePlay;
    $('#rpBack').onclick = function () { seekBy(-10); };
    $('#rpFwd').onclick = function () { seekBy(10); };
    $('#rpDown').onclick = downloadAudio;
    $('#rpDict').onclick = replayAndStt;
    $('#recBm').onclick = startBookmark;
    $('#recBmSave').onclick = saveBookmark;
    $('#recBmCancel').onclick = function () { hideBmEdit(); };
    $('#recBmMemo').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); saveBookmark(); }
    });
    $('#recFix').onclick = function () { tidyText('terms'); };
    $('#recPara').onclick = function () { tidyText('para'); };
    U.$$('.rate', p).forEach(function (b) {
      b.onclick = function () {
        if (!st.audio) return;
        st.audio.playbackRate = +b.getAttribute('data-rate');
        U.$$('.rate', p).forEach(function (x) { x.classList.toggle('on', x === b); });
      };
    });
    setMode(pickMode(c), c);
    loadAudio();
    drawBms();
    var sb0 = $('#sRec');
    if (sb0 && Array.isArray(st.note.bookmarks) && st.note.bookmarks.length) {
      sb0.textContent = '🎙️ 녹음·받아쓰기 · 🔖 ' + st.note.bookmarks.length;
    }
  }

  /* ── 🔖 구간 북마크 ─────────────────────────────────────────────────── */
  function bmPos() {
    if (st.running) return st.dur || 0;
    if (st.audio && isFinite(st.audio.currentTime)) return st.audio.currentTime;
    return 0;
  }

  function paintBmAt() {
    var el = $('#recBmAt');
    if (el) el.textContent = clock(bmPos());
  }

  var pendingBmT = 0;

  function startBookmark() {
    if (!st.note) return;
    pendingBmT = bmPos();
    var box = $('#recBmEdit');
    if (!box) return;
    if (!box.hidden) { saveBookmark(); return; }   /* 두 번 누르면 그대로 저장 */
    box.hidden = false;
    var t = $('#recBmT'); if (t) t.textContent = clock(pendingBmT);
    var m = $('#recBmMemo');
    if (m) { m.value = ''; try { m.focus(); } catch (e) {} }
  }

  function hideBmEdit() {
    var box = $('#recBmEdit');
    if (box) box.hidden = true;
  }

  function saveBookmark() {
    if (!st.note) return;
    var memo = '';
    var m = $('#recBmMemo');
    if (m) memo = m.value;
    hideBmEdit();
    st.note.bookmarks = Clova.addBookmark(st.note.bookmarks, pendingBmT, memo);
    st.editor.dirty = true;
    Notes.save(st.note).then(function () { drawBms(); });
    U.toast('🔖 ' + clock(pendingBmT) + (memo ? ' · ' + memo : '') + ' 북마크했습니다');
  }

  function drawBms() {
    var box = $('#recBms');
    if (!box || !st.note) return;
    var list = Array.isArray(st.note.bookmarks) ? st.note.bookmarks : [];
    /* 노트 위 단추에도 북마크 개수를 보여 준다 */
    var sb = $('#sRec');
    if (sb) sb.textContent = '🎙️ 녹음·받아쓰기' + (list.length ? ' · 🔖 ' + list.length : '');
    if (!list.length) { box.innerHTML = ''; box.hidden = true; return; }
    box.hidden = false;
    box.innerHTML = '<div class="bm-head">🔖 북마크 ' + list.length + '개 <span class="tiny muted">— 누르면 그 위치로 갑니다</span></div>' +
      list.map(function (b, i) {
        return '<div class="bm-row" data-i="' + i + '">' +
          '<button class="bm-go" data-i="' + i + '" title="이 위치로">' + clock(b.t) + '</button>' +
          '<span class="bm-memo" data-i="' + i + '">' + U.esc(b.memo || '(메모 없음)') + '</span>' +
          '<button class="bm-del" data-i="' + i + '" title="지우기" aria-label="북마크 지우기">✕</button></div>';
      }).join('');
    U.$$('.bm-go,.bm-memo', box).forEach(function (el) {
      el.onclick = function () { jumpTo(+el.getAttribute('data-i')); };
    });
    U.$$('.bm-del', box).forEach(function (el) {
      el.onclick = function (e) {
        e.stopPropagation();
        st.note.bookmarks = Clova.removeBookmark(st.note.bookmarks, +el.getAttribute('data-i'));
        st.editor.dirty = true;
        Notes.save(st.note).then(drawBms);
      };
    });
  }

  function jumpTo(i) {
    var list = (st.note && st.note.bookmarks) || [];
    var b = list[i];
    if (!b) return;
    if (!st.audio) {
      if (!st.note.audio) { U.toast('이 노트에 녹음 파일이 없어 위치로 갈 수 없습니다'); return; }
      loadAudio();
      U.toast('녹음을 불러오는 중입니다. 잠시 뒤 다시 눌러 주세요');
      return;
    }
    try { st.audio.playbackRate = st.audio.playbackRate || 1; } catch (e) {}
    try {
      st.audio.currentTime = Math.max(0, +b.t || 0);
      st.audio.play().catch(function () {});
      var p = $('#rpPlay'); if (p) p.textContent = '❚❚';
      paintTime(); paintBmAt();
      U.toast('🔖 ' + clock(b.t) + ' 로 이동');
    } catch (e) { U.toast('이 위치로 이동하지 못했습니다'); }
  }

  /* ── ✍️ 받아쓰기 교정 · ¶ 문단 정리 ─────────────────────────────────── */
  function tidyText(what) {
    if (!st.note) return;
    var src = st.note.text || '';
    if (!src.trim()) { U.toast('먼저 받아쓰기나 글이 있어야 합니다'); return; }
    var out, msg;
    if (what === 'terms') {
      var r = Clova.fixTerms(src);
      if (!r.count) { U.toast('고칠 낱말을 찾지 못했습니다 (이미 바른 표기입니다)'); return; }
      out = r.text;
      msg = '낱말 ' + r.count + '곳을 바르게 고칩니다.\n\n' +
        r.hits.slice(0, 6).map(function (h) { return '· ' + h.pair + ' (' + h.n + ')'; }).join('\n') +
        (r.hits.length > 6 ? '\n· …외 ' + (r.hits.length - 6) + '가지' : '') + '\n\n노트의 글을 바꿀까요?';
    } else {
      out = Clova.tidy(src);
      if (out === src) { U.toast('이미 문단이 잘 나뉘어 있습니다'); return; }
      msg = '받아쓰기로 끊긴 줄을 잇고 3문장씩 문단으로 나눕니다.\n\n노트의 글을 바꿀까요?';
    }
    if (!g.confirm(msg)) return;
    st.note.text = out;
    st.editor.dirty = true;
    var ta = $('#kbText'), mm = $('#edText');
    if (ta) ta.value = out;
    if (mm) mm.value = out;
    Notes.autosave();
    drawLive('');
    U.toast(what === 'terms' ? '✍️ 낱말을 바르게 고쳤습니다' : '¶ 문단을 정리했습니다');
  }

  function hintFor(mode, c) {
    c = c || caps();
    if (mode === 'rec') {
      return c.rec ? '소리만 녹음합니다. 받아쓰기는 하지 않습니다.'
        : '이 기기에서는 녹음을 쓸 수 없습니다.';
    }
    if (mode === 'stt') {
      if (c.stt) return '말한 것을 글로 적습니다. 녹음은 하지 않습니다.';
      return inApp()
        ? '이 기기에는 음성인식이 없습니다. 플레이스토어에서 Google 앱을 설치하면 받아쓰기를 쓸 수 있어요.'
        : '이 브라우저에서는 받아쓰기를 쓸 수 없습니다. 크롬(안드로이드)이나 전용 앱에서 쓰실 수 있어요.';
    }
    if (c.both) return '녹음과 받아쓰기를 함께 합니다.';
    if (c.stt === 'native') {
      return '앱에서는 마이크를 하나만 쓸 수 있어 녹음과 받아쓰기를 함께 하지 못합니다. ' +
        '받아쓰기로 적은 글은 노트에 그대로 남고, 소리 녹음이 필요하면 [🎙 녹음만] 으로 따로 하세요.';
    }
    return '휴대폰에서는 마이크를 하나만 쓸 수 있어 함께 하지 못합니다. 녹음과 받아쓰기를 따로 해 주세요.';
  }

  function setMode(mode, c, quiet) {
    c = c || caps();
    st.mode = avail(mode, c) ? mode : (c.stt ? 'stt' : (c.rec ? 'rec' : mode));
    var p = $('#recPanel');
    if (p) {
      U.$$('.rec-mode', p).forEach(function (b) {
        var m = b.getAttribute('data-mode');
        var ok = avail(m, c);
        b.classList.toggle('on', m === st.mode);
        b.disabled = !ok;
        b.setAttribute('aria-checked', m === st.mode ? 'true' : 'false');
        b.title = ok ? '' : hintFor(m, c);
      });
    }
    var hint = $('#recModeHint');
    if (hint) {
      var text = hintFor(st.mode, c);
      if (!c.both && c.stt && c.stt !== 'native' && st.mode !== 'both') {
        text += ' 휴대폰은 마이크를 하나만 쓸 수 있어 [🎙📝 동시]는 쓸 수 없습니다.';
      }
      hint.textContent = text;
    }
    var auto = $('#optAuto');
    if (auto && auto.parentNode) auto.parentNode.style.display = (st.mode === 'rec' ? 'none' : '');
    try { localStorage.setItem(MODE_KEY, st.mode); } catch (e) {}
    if (!quiet && st.running) {
      stop();
      showStatus('idle', '방식을 바꿨습니다. ‘시작’을 다시 눌러 주세요.');
    } else if (!st.finals) {
      drawLive('');
    }
  }

  function close() {
    if (st.running) stop();
    var p = $('#recPanel');
    if (p) p.hidden = true;
    stopStt(true);
    if (st.audio) { try { st.audio.pause(); } catch (e) {} }
  }

  /* ── 상태 표시 ───────────────────────────────────────────────────────── */
  function showStatus(kind, text) {
    var box = $('#recStatus'), t = $('#recStatusTxt');
    if (!box || !t) return;
    if (!text) { box.hidden = true; return; }
    box.hidden = false;
    box.classList.toggle('listening', kind === 'listening');
    box.classList.toggle('error', kind === 'error');
    box.classList.toggle('idle', kind === 'idle');
    t.textContent = text;
  }

  function showError(text) { if (text) showStatus('error', text); }

  function setLevel(v) {
    var box = $('#recLvlBox'), i = $('#recLvl');
    if (!box || !i) return;
    if (!isFinite(v) || v <= 0) { box.hidden = true; return; }
    box.hidden = false;
    i.style.width = Math.max(4, Math.min(100, v)) + '%';
  }

  function badge(txt) {
    var b = $('#recBadge');
    if (!b) return;
    if (!txt) { b.hidden = true; return; }
    b.hidden = false; b.textContent = txt;
  }

  /* Infinity·NaN 이 화면에 나오지 않게 하는 시계 */
  function clock(sec) {
    sec = +sec;
    if (!isFinite(sec) || sec < 0) sec = 0;
    sec = Math.round(sec);
    var m = Math.floor(sec / 60), s = sec % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  function live() { return $('#recLive'); }

  function drawLive(interim) {
    var b = live();
    if (!b) return;
    var f = st.finals ? U.esc(st.finals).replace(/\n/g, '<br>') : '';
    var t = interim ? '<span class="itm">' + U.esc(interim) + '</span>' : '';
    if (!f && !t) {
      b.innerHTML = '<span class="muted">' + (st.mode === 'rec'
        ? '녹음만 합니다. 받아쓰기는 하지 않아요.'
        : '말하면 여기에 받아쓰기가 됩니다.') + '</span>';
      return;
    }
    b.innerHTML = f + (t ? (f ? ' ' : '') + t : '');
    b.scrollTop = b.scrollHeight;
  }

  /* ── 시작 / 멈춤 ─────────────────────────────────────────────────────── */
  function start() {
    if (!st.note) return;
    if (st.running) return;
    var c = caps();
    if (!avail(st.mode, c)) {
      var fallback = c.stt ? 'stt' : (c.rec ? 'rec' : null);
      if (!fallback) { U.toast('이 기기에서는 녹음도 받아쓰기도 쓸 수 없습니다'); return; }
      var was = st.mode;
      setMode(fallback, c, true);
      U.toast((was === 'both' ? '동시' : '고른 방식') + ' 대신 ' +
        (fallback === 'stt' ? '받아쓰기' : '녹음') + '로 시작합니다');
    }
    var mode = st.mode;
    var recWanted = (mode === 'rec' || mode === 'both');
    var sttWanted = (mode === 'stt' || mode === 'both');

    st.finals = ''; st.restarts = 0; st.sttErrRun = 0; st.sttFatal = false;
    st.sttStop = false; st.replaying = false; st.lastErr = '';
    st.running = true; st.startedAt = Date.now(); st.dur = 0;
    drawLive('');
    setLevel(0);
    var s = $('#recStart'), p = $('#recStop');
    if (s) s.hidden = true;
    if (p) p.hidden = false;
    if ($('#recClock')) $('#recClock').textContent = '0:00';
    if (st.timer) clearInterval(st.timer);
    st.timer = setInterval(tick, 500);
    tick();

    if (recWanted) {
      startRec().catch(function (err) {
        var m = (err && (err.name || err.message)) || '';
        if (st.mr) return;
        showError(/NotAllowed|Permission/i.test(m)
          ? '마이크 권한을 허용해 주세요. (설정 > 앱 > 권한 > 마이크)'
          : '녹음을 시작하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
        if (!sttWanted) stop();
      });
    }
    if (sttWanted) startStt();

    if (mode === 'rec') showStatus('listening', '● 녹음 중… 소리를 녹음하고 있습니다.');
    else if (mode === 'stt') showStatus('listening', '🎤 듣는 중… 말하면 글로 적습니다.');
    else showStatus('listening', '🎤 듣는 중… · ● 녹음 중…');
  }

  function tick() {
    st.dur = Math.max(0, (Date.now() - st.startedAt) / 1000);
    var t = clock(st.dur);
    var ck = $('#recClock'); if (ck) ck.textContent = t;
    var what = st.mode === 'rec' ? '녹음 ' : (st.mode === 'stt' ? '받아쓰기 ' : '녹음·받아쓰기 ');
    badge('● ' + what + t);
    paintBmAt();
  }

  function stop() {
    if (!st.running && !st.mr) return;
    if (st.startedAt) st.dur = Math.max(st.dur, (Date.now() - st.startedAt) / 1000);
    st.running = false;
    st.sttStop = true;
    if (st.timer) { clearInterval(st.timer); st.timer = null; }
    badge('');
    stopStt();
    stopRec();
    setLevel(0);
    var s = $('#recStart'), p = $('#recStop');
    if (s) s.hidden = false;
    if (p) p.hidden = true;
    var box = $('#recStatus');
    st.lastErr = '';
    if (box) {
      showStatus('idle', '멈췄습니다. ' + clock(st.dur) + ' 동안 ' +
        (st.mode === 'rec' ? '녹음했습니다.' : '받아쓰기했습니다.'));
    }
  }

  /* ── 녹음 (MediaRecorder) ───────────────────────────────────────────── */
  function pickMime() {
    var list = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
    for (var i = 0; i < list.length; i++) {
      try { if (!g.MediaRecorder.isTypeSupported || g.MediaRecorder.isTypeSupported(list[i])) return list[i]; } catch (e) {}
    }
    return '';
  }

  function startRec() {
    return navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      st.stream = stream;
      var mime = pickMime();
      var opt = mime ? { mimeType: mime } : {};
      try { st.mr = new g.MediaRecorder(stream, opt); } catch (e) { st.mr = new g.MediaRecorder(stream); }
      st.chunks = [];
      st.mr.ondataavailable = function (e) { if (e.data && e.data.size) st.chunks.push(e.data); };
      st.mr.onstop = saveAudio;
      st.mr.start(1000);
    });
  }

  function stopRec() {
    if (!st.mr) { releaseStream(); return; }
    try { st.mr.stop(); } catch (e) { st.mr = null; releaseStream(); }
  }

  function releaseStream() {
    if (st.stream) {
      try { st.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
      st.stream = null;
    }
  }

  function saveAudio() {
    var mr = st.mr;
    st.mr = null;
    releaseStream();
    if (!st.chunks.length || !st.note) return;
    var mime = (mr && mr.mimeType) || 'audio/webm';
    var blob = new g.Blob(st.chunks, { type: mime });
    st.chunks = [];
    var dur = isFinite(st.dur) ? st.dur : 0;
    var key = 'audio:' + st.note.id;
    DB.put('media', key, blob).then(function () {
      st.note.audio = { mime: mime, size: blob.size, dur: Math.round(dur * 10) / 10, at: new Date().toISOString() };
      if (st.note.audioName !== undefined) delete st.note.audioName;
      Notes.save(st.note).then(function () {
        U.toast('녹음 ' + clock(dur) + ' 저장 (이 기기)');
        loadAudio();
      });
    });
  }

  /* ── 재생기 ─────────────────────────────────────────────────────────── */
  /* WebM 은 duration 이 Infinity 로 오므로, 잰 시간(note.audio.dur)을 먼저 씁니다. */
  function durOf() {
    var d = st.audio ? st.audio.duration : 0;
    if (isFinite(d) && d > 0) return d;
    var saved = st.note && st.note.audio ? +st.note.audio.dur : 0;
    return (isFinite(saved) && saved > 0) ? saved : 0;
  }

  function paintTime() {
    var t = $('#rpTime');
    if (!t) return;
    var cur = st.audio && isFinite(st.audio.currentTime) ? st.audio.currentTime : 0;
    t.textContent = clock(cur) + ' / ' + clock(durOf());
    paintBmAt();
  }

  function loadAudio() {
    var box = $('#recPlayer'), info = $('#recInfo');
    if (!box || !st.note) return;
    if (!st.note.audio) {
      box.hidden = true;
      if (info) info.textContent = '녹음 파일은 이 기기에만 저장됩니다. 구글 시트에는 글·필기만 암호화되어 오릅니다.';
      return;
    }
    DB.get('media', 'audio:' + st.note.id).then(function (blob) {
      if (!blob) {
        box.hidden = true;
        if (info) info.textContent = '이 기기에 녹음 파일이 없습니다(녹음은 기기 저장이라 다른 기기로는 오지 않습니다).';
        return;
      }
      st.blob = blob;
      if (st.url) { try { URL.revokeObjectURL(st.url); } catch (e) {} }
      st.url = URL.createObjectURL(blob);
      if (st.audio) { try { st.audio.pause(); } catch (e) {} }
      st.audio = new Audio(st.url);
      st.audio.preload = 'metadata';
      st.audio.addEventListener('loadedmetadata', paintTime);
      st.audio.addEventListener('durationchange', paintTime);
      st.audio.ontimeupdate = paintTime;
      st.audio.onended = function () {
        var b = $('#rpPlay'); if (b) b.textContent = '▶';
        paintTime();
        if (st.replaying) { st.replaying = false; stop(); }
      };
      box.hidden = false;
      var b = $('#rpPlay'); if (b) b.textContent = '▶';
      paintTime();
      drawBms();
      var saved = st.note.audio.dur ? clock(st.note.audio.dur) : clock(durOf());
      if (info) info.textContent = '녹음 ' + saved + ' · ' + fmtSize(st.note.audio.size) + ' · 이 기기에만 저장';
    });
  }

  function fmtSize(n) {
    if (!n) return '';
    if (n < 1024 * 1024) return Math.round(n / 1024) + 'KB';
    return (n / 1024 / 1024).toFixed(1) + 'MB';
  }

  function togglePlay() {
    if (!st.audio) { U.toast('녹음 파일이 없습니다'); return; }
    var b = $('#rpPlay');
    if (st.audio.paused) {
      st.replaying = false;
      st.audio.play().catch(function () { U.toast('재생하지 못했습니다'); });
      if (b) b.textContent = '❚❚';
    } else {
      st.audio.pause();
      if (b) b.textContent = '▶';
    }
  }

  function seekBy(sec) {
    if (!st.audio) return;
    var d = durOf();
    var cur = isFinite(st.audio.currentTime) ? st.audio.currentTime : 0;
    st.audio.currentTime = U.clamp(cur + sec, 0, d || cur + sec);
    paintTime();
  }

  function downloadAudio() {
    if (!st.blob) { U.toast('내려받을 녹음이 없습니다'); return; }
    var ext = /mp4|m4a/.test(st.blob.type) ? 'm4a' : (/ogg/.test(st.blob.type) ? 'ogg' : 'webm');
    var base = (st.note.title || '설교녹음') + (st.note.date ? '_' + st.note.date : '');
    var name = base.replace(/[\\/:*?"<>|]/g, '') + '.' + ext;
    if (g.DeoksinBible && g.DeoksinBible.saveDataUrl) {
      var rd = new FileReader();
      rd.onload = function () { try { g.DeoksinBible.saveDataUrl(rd.result, name); } catch (e) {} };
      rd.readAsDataURL(st.blob);
      return;
    }
    var a = document.createElement('a');
    a.href = st.url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    U.toast('녹음 파일을 내려받았습니다');
  }

  /* 저장된 녹음을 스피커로 들려주며 받아쓰기(마이크가 그 소리를 듣습니다) */
  function replayAndStt() {
    if (st.running) { U.toast('지금 녹음·받아쓰기 중입니다. 먼저 멈춰 주세요'); return; }
    if (!st.audio) { U.toast('녹음 파일이 없습니다'); return; }
    var c = caps();
    if (!c.stt) { U.toast('이 기기에서는 받아쓰기를 쓸 수 없습니다'); return; }
    setMode('stt', c, true);
    start();
    st.replaying = true;
    try { st.audio.currentTime = 0; st.audio.play(); } catch (e) {}
    var b = $('#rpPlay'); if (b) b.textContent = '❚❚';
    showStatus('listening', '🎤 녹음을 들려주며 받아쓰는 중… (소리를 크게 해 주세요)');
  }

  /* ── 받아쓰기 — 웹 음성인식 ─────────────────────────────────────────── */
  var WEB_ERR = {
    'not-allowed': '마이크·음성인식 권한을 허용해 주세요.',
    'service-not-allowed': '이 브라우저에서는 음성인식을 쓸 수 없습니다. 크롬 최신 버전으로 열어 주세요.',
    'audio-capture': '마이크를 열지 못했습니다. 다른 앱이 마이크를 쓰고 있으면 끄고 다시 시작해 주세요.',
    'network': '음성인식 서버에 연결하지 못했습니다. 잠시 뒤 다시 시도합니다.',
    'language-not-supported': '한국어 음성인식을 쓸 수 없습니다.',
    'bad-grammar': '음성인식을 시작하지 못했습니다. 다시 시도해 주세요.',
    'aborted': ''
  };

  function sttFailed(text, fatal) {
    if (fatal) {
      st.sttFatal = true;
      st.sttStop = true;
    }
    if (text) {
      st.lastErr = text;
      showError(text);
    } else if (!st.sttFatal && !st.lastErr) {
      showStatus('listening', '🎤 듣는 중… (말소리를 기다립니다)');
    }
  }

  function startStt() {
    var c = caps();
    st.sttStop = false;
    if (c.stt === 'native') return startNativeStt();
    var SR = g.SpeechRecognition || g.webkitSpeechRecognition;
    if (!SR) {
      showError('이 브라우저에서는 받아쓰기를 쓸 수 없습니다. 크롬(안드로이드)이나 전용 앱에서 쓰실 수 있어요.');
      return;
    }
    var sr = new SR();
    sr.lang = 'ko-KR';
    sr.continuous = true;
    sr.interimResults = true;
    sr.maxAlternatives = 1;
    sr.onstart = function () {
      if (!st.sttStop && !st.lastErr) showStatus('listening', '🎤 듣는 중… 말하면 글로 적습니다.');
    };
    sr.onaudiostart = function () {
      if (!st.sttStop && !st.lastErr) showStatus('listening', '🎤 듣는 중… 말하면 글로 적습니다.');
    };
    sr.onspeechstart = function () { setLevel(65); };
    sr.onspeechend = function () { setLevel(0); };
    sr.onresult = function (e) {
      var inter = '';
      for (var i = e.resultIndex; i < e.results.length; i++) {
        var r = e.results[i];
        if (r.isFinal) addFinal(r[0].transcript);
        else inter += r[0].transcript;
      }
      st.sttErrRun = 0;
      st.lastErr = '';
      if (inter) showStatus('listening', '🎤 듣는 중…');
      drawLive(inter);
    };
    sr.onerror = function (e) {
      if (st.sttStop) return;                     /* 멈춘 뒤 늦게 오는 오류는 무시 */
      var err = (e && e.error) || '';
      st.sttErrRun++;
      if (err === 'no-speech') {
        if (!st.lastErr) showStatus('listening', '🎤 듣는 중… (말소리를 기다립니다)');
        return;
      }
      if (err === 'aborted') return;
      var msg = WEB_ERR[err];
      if (msg === undefined) msg = '받아쓰기가 멈췄습니다(' + err + '). 잠시 뒤 다시 시도합니다.';
      sttFailed(msg, err === 'not-allowed' || err === 'service-not-allowed'
        || err === 'language-not-supported');
    };
    sr.onend = function () {
      /* 말이 없어 저절로 끝나면 세션 동안 다시 붙입니다 */
      if (st.sttStop || st.sttFatal || !st.running) return;
      if (st.restarts >= 400) {
        showError('받아쓰기가 자꾸 끊깁니다. ‘멈춤’을 누른 뒤 다시 시작해 주세요.');
        return;
      }
      st.restarts++;
      var wait = st.sttErrRun > 3 ? 1500 : 350;
      setTimeout(function () {
        if (!st.sttStop && !st.sttFatal && st.running) {
          try { sr.start(); } catch (e) {}
        }
      }, wait);
    };
    st.sr = sr;
    try { sr.start(); } catch (e) {
      showError('받아쓰기를 시작하지 못했습니다. 다시 시도해 주세요.');
    }
  }

  function stopStt(quiet) {
    st.sttStop = true;
    if (st.sr) {
      try { st.sr.stop(); } catch (e) {}
      try { st.sr.abort && st.sr.abort(); } catch (e) {}
      st.sr = null;
    }
    if (g.DeoksinBible && g.DeoksinBible.stopSpeech) {
      try { g.DeoksinBible.stopSpeech(); } catch (e) {}
    }
    setLevel(0);
    if (!quiet) drawLive('');
  }

  /* 안드로이드 오류 코드 → 안내 문구 */
  var NATIVE_ERR = {
    1: '음성인식이 조용해서 잠시 멈췄습니다.',
    2: '음성인식 서버에 연결하지 못했습니다. 잠시 뒤 다시 시도합니다.',
    3: '마이크를 열지 못했습니다. 다른 앱이 마이크를 쓰고 있으면 끄고 다시 시작해 주세요.',
    4: '음성인식 서버에서 오류가 났습니다.',
    5: '음성인식을 시작하지 못했습니다.',
    6: '음성인식이 조용해서 잠시 멈췄습니다.',
    7: '말소리를 알아듣지 못했습니다.',
    8: '음성인식이 사용 중입니다. 잠시 뒤 다시 시작합니다.',
    9: '마이크 권한이 필요합니다. 설정 > 앱 > 성경노트 > 권한에서 허용해 주세요.',
    10: '잠시 뒤 다시 시작합니다.',
    11: '음성인식 연결이 끊겼습니다. 잠시 뒤 다시 시도합니다.',
    12: '이 기기에서 한국어 음성인식을 쓸 수 없습니다.',
    13: '한국어 음성인식 언어가 설치되어 있지 않습니다.',
    14: '말소리를 알아듣지 못했습니다.',
    15: '너무 일찍 멈췄습니다.'
  };

  /* 앱(안드로이드) 음성인식 다리 */
  function startNativeStt() {
    st.sttStop = false;
    g.__deoksinSpeech = function (payload) {
      var o = payload;
      if (typeof o === 'string') { try { o = JSON.parse(o); } catch (e) { return; } }
      if (!o || !o.type) return;
      if (o.type === 'partial') {
        st.sttErrRun = 0; st.lastErr = '';
        showStatus('listening', '🎤 듣는 중…');
        drawLive(o.text || '');
      } else if (o.type === 'final') {
        st.sttErrRun = 0; st.lastErr = '';
        addFinal(o.text || '');
        drawLive('');
        showStatus('listening', '🎤 듣는 중… 말하면 글로 적습니다.');
      } else if (o.type === 'level') {
        var v = +o.text;
        setLevel(isFinite(v) ? Math.round(Math.max(0, Math.min(1, (v + 2) / 12)) * 100) : 0);
      } else if (o.type === 'error') {
        if (st.sttStop) return;                    /* 멈춘 뒤에 늦게 오는 오류는 무시 */
        var code = +o.code || 0;
        st.sttErrRun++;
        var msg = o.text || NATIVE_ERR[code] || '';
        sttFailed(msg, code === 9 || code === 12 || code === 13);
      } else if (o.type === 'end') {
        if (st.sttStop || st.sttFatal || !st.running) return;
        if (st.restarts >= 400) {
          showError('받아쓰기가 자꾸 끊깁니다. ‘멈춤’을 누른 뒤 다시 시작해 주세요.');
          return;
        }
        st.restarts++;
        var wait = st.sttErrRun > 3 ? 1500 : 400;
        setTimeout(function () {
          if (!st.sttStop && !st.sttFatal && st.running) {
            try { g.DeoksinBible.startSpeech(); } catch (e) {}
          }
        }, wait);
      }
    };
    try { g.DeoksinBible.startSpeech(); } catch (e) {
      showError('음성인식을 시작하지 못했습니다. 앱을 다시 열어 보세요.');
    }
  }

  /* 확정된 문장을 노트에 잇는다 */
  function addFinal(txt) {
    txt = String(txt || '').trim();
    if (!txt) return;
    st.finals = (st.finals ? st.finals + '\n' : '') + txt;
    var auto = $('#optAuto');
    if (auto && !auto.checked) return;
    if (!st.note) return;
    var cur = st.note.text || '';
    var sep = !cur ? '' : (/\n$/.test(cur) ? '' : '\n');
    st.note.text = cur + sep + txt;
    st.editor.dirty = true;
    var ta = $('#kbText'), m = $('#edText');
    if (ta) {
      ta.value = st.note.text;
      if (st.editor.mode === 'keyboard') {
        try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch (e) {}
        if (typeof Notes.fitKb === 'function') Notes.fitKb();
        var cnt = $('#kbCount');
        if (cnt) cnt.textContent = st.note.text.trim().length.toLocaleString('ko-KR') + '자';
      }
    }
    if (m && m.value !== st.note.text) m.value = st.note.text;
    Notes.autosave();
  }

  function isRecording() { return st.running; }

  g.Rec = {
    open: open, close: close, caps: caps, isRecording: isRecording,
    stop: stop, loadAudio: loadAudio, drawBms: drawBms,
    addBookmark: function () { startBookmark(); },
    position: function () { return bmPos(); },
    mode: function () { return st.mode; },
    setMode: function (m) { setMode(m); }
  };
})(window);
