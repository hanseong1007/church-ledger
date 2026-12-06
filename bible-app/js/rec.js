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
    segs: [], applied: 0, interim: '',     /* 확정 문장 · 노트에 넣은 수 · 임시 문장 */
    finals: '', level: 0, lastErr: '', lastHeard: 0,
    meter: null, meterActive: false, ac: null, ana: null, pulseT: null,
    wd: null, wdN: 0,
    /* 이어쓰기·재연결 상태 (2026-12-06) */
    lastFinalAt: 0, lastSegAt: 0, lastSegFromInterim: false,
    srActive: false, nativeLive: false, netErrRun: 0,
    backoffT: null, overT: null, okT: null, statusOverride: '', nudgeAt: 0,
    wake: null, visBound: false,
    audio: null, blob: null, url: '', replaying: false
  };

  /* ── 이어쓰기 규칙 ───────────────────────────────────────────────────────
     · 말한 그대로 즉시 적는다. 1~2초 호흡마다 줄을 바꾸지 않는다.
     · 짧은 끊김·재연결 사이로 이어지는 말은 빈칸으로 붙여 한 흐름으로 잇고,
       5초 이상 조용했다가 다시 말할 때만 새 줄(문단)로 나눈다.
     ─────────────────────────────────────────────────────────────────────── */
  var PAUSE_NEWLINE = 5000;   /* 이만큼 조용했다가 말하면 새 문단 */
  var WD_TICK = 6000;         /* 지킴이가 다시 보는 간격 */
  var WD_SILENT = 18000;      /* 이만큼 아무 신호도 없으면 엔진이 멈춘 것으로 본다 */
  var WD_LIVE = 45000;        /* 앱 음성인식이 살아 있는데 신호만 없을 때 넛지 간격 */

  function cleanTxt(t) { return String(t || '').replace(/\s+/g, ' ').trim(); }

  function buildFinals() {
    var out = '';
    for (var i = 0; i < st.segs.length; i++) {
      var s = st.segs[i];
      if (i) out += s.nl ? '\n' : ' ';
      out += s.t;
    }
    st.finals = out;
  }

  /* 이번에 들어갈 조각이 새 줄로 시작해야 하는지 */
  function nlFor(now) {
    if (st.segs.length) return (now - (st.lastFinalAt || now)) >= PAUSE_NEWLINE;
    return !!(st.note && String(st.note.text || '').trim());
  }

  function syncTextInputs() {
    if (!st.note) return;
    var txt = st.note.text || '';
    var ta = $('#kbText'), m = $('#edText');
    if (ta) {
      var focused = (document.activeElement === ta);
      var atEnd = true;
      try { atEnd = (ta.selectionStart >= ta.value.length); } catch (e) {}
      if (!focused || atEnd) {
        ta.value = txt;
        if (st.editor && st.editor.mode === 'keyboard') {
          try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch (e) {}
          if (typeof Notes.fitKb === 'function') Notes.fitKb();
        }
      }
    }
    if (m) {
      var mf = (document.activeElement === m);
      if (!mf || m.selectionStart >= m.value.length) m.value = txt;
    }
    var cnt = $('#kbCount');
    if (cnt) cnt.textContent = txt.trim().length.toLocaleString('ko-KR') + '자';
    if (typeof Notes.memoCount === 'function') Notes.memoCount();
  }

  /* 녹음 중 화면이 꺼져 마이크가 멈추지 않게 (지원하는 브라우저만) */
  function keepAwake(on) {
    try {
      if (on) {
        if (!st.wake && navigator.wakeLock && navigator.wakeLock.request) {
          navigator.wakeLock.request('screen').then(function (s) { st.wake = s; }, function () {});
        }
      } else if (st.wake) {
        try { st.wake.release(); } catch (e) {}
        st.wake = null;
      }
    } catch (e) {}
  }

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
      '<div class="rec-attach" id="recAttach" hidden>' +
      '<span class="tiny muted" id="recAttachInfo">노트에 0자</span>' +
      '<span class="grow"></span>' +
      '<button class="kb-mini" id="recSee" title="설교노트의 글 칸을 봅니다">👀 보기</button>' +
      '<button class="btn sm line" id="recPush" title="받아쓰기한 글을 설교노트에 넣습니다">📝 노트에 넣기</button></div>' +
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
    $('#recPush').onclick = pushToNote;
    $('#recSee').onclick = function () {
      if (Notes && Notes.showTextNote) Notes.showTextNote();
    };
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
    st.segs = []; st.applied = 0; st.interim = ''; st.finals = '';
    st.lastFinalAt = 0; st.lastSegAt = 0; st.lastSegFromInterim = false;
    st.netErrRun = 0; st.statusOverride = ''; st.nudgeAt = 0;
    if (!st.visBound && typeof document !== 'undefined' && document.addEventListener) {
      st.visBound = true;
      document.addEventListener('visibilitychange', onVisible);
    }
    updateAttach();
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
    var at = $('#recAttach');
    if (at) at.hidden = (st.mode === 'rec');
    updateAttach();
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

  /* ── 상태·오류 관리 (2026-12-06) ─────────────────────────────────────────
     · 무음·못 알아들음·인식기 바쁨·잠깐의 연결 끊김은 설교 받아쓰기의 정상 흐름.
       빨간 에러를 띄우지 않고 '듣는 중'을 유지한 채 조용히 다시 붙는다.
     · 마이크 권한(9·not-allowed)·언어 미지원(12·13)만 분명히 안내하고 멈춘다.
     · 진짜 연결이 돌아오면(lastErr·배너) 자동으로 지운다.
     ─────────────────────────────────────────────────────────────────────── */
  var NET_MSG = '🌐 인터넷 연결을 확인해 주세요. 연결되면 받아쓰기가 저절로 이어집니다.';

  function listenText() {
    if (st.mode === 'rec') return '● 녹음 중… 소리를 녹음하고 있습니다.';
    if (st.mode === 'both') return '🎤📝 듣는 중… 말하면 글로 적고 함께 녹음합니다.';
    return '🎤 듣는 중… 말하면 글로 적습니다.';
  }

  function paintListening() {
    if (!st.running || st.sttStop || st.sttFatal) return;
    if (st.statusOverride) { showStatus('listening', st.statusOverride); return; }
    showStatus('listening', listenText());
  }

  function setOverride(msg, ms) {
    st.statusOverride = msg || '';
    if (st.overT) { clearTimeout(st.overT); st.overT = null; }
    if (msg && ms) st.overT = setTimeout(function () { st.statusOverride = ''; paintListening(); }, ms);
    paintListening();
  }

  /* 잠시 뒤에도 조용하면 '연결이 살아 있다'로 보고 실패 횟수를 되돌린다 */
  function markHealthySoon() {
    if (st.okT) clearTimeout(st.okT);
    st.okT = setTimeout(function () {
      st.okT = null;
      st.netErrRun = 0; st.sttErrRun = 0; st.restarts = 0;
      if (st.running && !st.sttStop && !st.sttFatal) {
        st.lastErr = ''; st.statusOverride = '';
        if (st.overT) { clearTimeout(st.overT); st.overT = null; }
        paintListening();
      }
    }, 3000);
  }
  function stopHealthy() { if (st.okT) { clearTimeout(st.okT); st.okT = null; } }

  /* 실제로 다시 이어졌을 때 — 에러 배너를 즉시 지운다.
     세션이 새로 열린 것만으로는(연결이 아직 흔들리는 중) '연결 다시 잡는 중' 안내를
     지우지 않고, 실제로 글이 들어오거나 3초쯤 조용할 때 지운다. */
  function recovered(fromStart) {
    /* 5회 이상 이어진 네트워크 문제는 '새 세션이 열렸다'는 것만으로 지우지 않는다.
       실제로 글이 들어오거나 3초쯤 건강하면 그때 지운다. */
    if (fromStart && st.netErrRun >= 5) {
      st.lastErr = NET_MSG;
      showStatus('error', NET_MSG);
      return;
    }
    st.lastErr = '';
    if (!fromStart || !st.netErrRun) {
      st.statusOverride = '';
      if (st.overT) { clearTimeout(st.overT); st.overT = null; }
    }
    paintListening();
  }

  /* 일시적인 연결 끊김 — 1~4회는 조용히, 5회째부터만 안내(그래도 계속 재시도) */
  function netFail() {
    st.netErrRun++;
    stopHealthy();
    st.lastErr = '';
    if (st.netErrRun >= 5) {
      st.lastErr = NET_MSG;
      showStatus('error', NET_MSG);
    } else {
      setOverride('🌐 연결 다시 잡는 중… (저절로 다시 연결합니다)', 0);
    }
  }

  /* 마이크를 다른 앱이 쓰는 등 — 안내는 하되 계속 다시 붙어 본다 */
  function micFail(msg) {
    st.lastErr = msg || '마이크를 열지 못했습니다. 다른 앱이 마이크를 쓰고 있으면 끄고 다시 시작해 주세요.';
    showStatus('error', st.lastErr);
  }

  function fatalErr(msg) {
    st.sttFatal = true;
    clearWatchdog(); stopHealthy();
    if (st.running) stop();
    st.lastErr = msg;
    showError(msg);
  }

  /* 다음 재연결까지 쉬는 시간 — 네트워크가 흔들리면 점점 길게 */
  function restartDelay() {
    if (st.netErrRun > 0) return Math.min(2000, 400 * Math.pow(2, Math.min(3, st.netErrRun - 1)));
    if (st.sttErrRun > 2) return 500;
    return 140;
  }

  function scheduleRestart(fn) {
    st.restarts++;
    var wait = restartDelay();
    if (st.restarts >= 400) {          /* 아주 길게 붙였다 끊겼다 해도 멈추지 않는다 */
      st.restarts = 1;
      wait = 2500;
    }
    if (st.backoffT) clearTimeout(st.backoffT);
    st.backoffT = setTimeout(function () {
      st.backoffT = null;
      if (!st.sttStop && !st.sttFatal && st.running) fn();
    }, wait);
  }

  function setLevel(v) {
    var box = $('#recLvlBox'), i = $('#recLvl');
    if (!box || !i) return;
    if (!isFinite(v)) v = 0;
    if (v <= 0 && !st.meterActive) { box.hidden = true; return; }
    box.hidden = false;
    i.style.width = Math.max(st.meterActive ? 3 : 4, Math.min(100, v)) + '%';
  }

  /* ── 마이크 입력 세기 ──────────────────────────────────────────────────
     · 앱(안드로이드)은 음성인식기가 보내는 level 을 그대로 씁니다.
     · 웹에서 마이크를 직접 잡고 있을 때(녹음+받아쓰기)는 AnalyserNode 로 잽니다.
     · 마이크를 하나만 쓸 수 있는 곳에서는 음성인식과 부딪히지 않도록 잡지 않고,
       말소리를 알아들은 순간에만 막대를 잠깐 채워 '소리가 들어가고 있다'를 보여 줍니다.
   ─────────────────────────────────────────────────────────────────────── */
  function stopMeter() {
    st.meterActive = false;
    if (st.lvlT) { clearInterval(st.lvlT); st.lvlT = null; }
    if (st.meter) { clearInterval(st.meter); st.meter = null; }
    if (st.ana) { try { st.ana.disconnect(); } catch (e) {} st.ana = null; }
    if (st.ac) { try { st.ac.close(); } catch (e) {} st.ac = null; }
  }

  function startMeter(stream) {
    try {
      var AC = g.AudioContext || g.webkitAudioContext;
      if (!AC || !stream) return false;
      stopMeter();
      st.ac = new AC();
      if (st.ac.state === 'suspended') { try { st.ac.resume(); } catch (e) {} }
      var src = st.ac.createMediaStreamSource(stream);
      st.ana = st.ac.createAnalyser();
      st.ana.fftSize = 1024;
      src.connect(st.ana);
      var buf = new Uint8Array(st.ana.fftSize);
      st.meterActive = true;
      st.meter = setInterval(function () {
        if (!st.ana) return;
        st.ana.getByteTimeDomainData(buf);
        var peak = 0;
        for (var i = 0; i < buf.length; i++) {
          var d = buf[i] - 128; if (d < 0) d = -d;
          if (d > peak) peak = d;
        }
        setLevel(Math.min(100, Math.round(peak * 2.2)));
      }, 110);
      return true;
    } catch (e) { stopMeter(); return false; }
  }

  /* 말소리를 알아들은 순간 막대를 잠깐 채운다(마이크를 따로 잡지 못하는 곳) */
  function pulse() {
    if (st.meterActive) return;
    setLevel(70);
    if (st.pulseT) clearTimeout(st.pulseT);
    st.pulseT = setTimeout(function () { if (!st.meterActive) setLevel(0); }, 900);
  }

  /* ── 지킴이 ────────────────────────────────────────────────────────────
     설교 중에는 수십 초를 조용히 듣기만 하는 게 정상입니다.
     · 살아 있는 세션(srActive·nativeLive)은 절대 abort·재시작하지 않습니다.
     · 엔진이 정말 죽어 onend 조차 안 올 때만, 에러 없이 조용히 다시 붙입니다.
     ─────────────────────────────────────────────────────────────────────── */
  function clearWatchdog() { if (st.wd) { clearTimeout(st.wd); st.wd = null; } }

  function armWatchdog() {
    clearWatchdog();
    if (!st.running) return;
    st.lastHeard = Date.now();
    st.wd = setTimeout(watchdog, WD_TICK);
  }

  function watchdog() {
    st.wd = null;
    if (!st.running || st.sttStop || st.sttFatal) return;
    st.wd = setTimeout(watchdog, WD_TICK);
    var silent = Date.now() - (st.lastHeard || 0);
    if (silent < WD_SILENT) return;
    /* 듣고 있는 세션은 건드리지 않는다 (긴 침묵도 정상) */
    if (st.srActive) return;
    if (st.nativeLive && silent < WD_LIVE) return;
    if (Date.now() - (st.nudgeAt || 0) < 15000) return;
    st.nudgeAt = Date.now();
    st.lastHeard = Date.now();
    /* 조용히 다시 붙인다 — 화면에는 아무 에러도 띄우지 않는다 */
    if (st.sr) {
      try { st.sr.start(); } catch (e) {}
    } else if (g.DeoksinBible && g.DeoksinBible.startSpeech) {
      try { g.DeoksinBible.startSpeech(); st.nativeLive = true; } catch (e) {}
    }
  }

  /* 화면이 꺼졌다 켜지며 음성인식이 죽어 있으면 조용히 다시 붙인다 */
  function onVisible() {
    if (typeof document !== 'undefined' && document.hidden) return;
    if (!st.running || st.sttStop || st.sttFatal) return;
    if (st.mode === 'rec') return;
    st.lastHeard = 0;
    clearWatchdog();
    st.wd = setTimeout(watchdog, 900);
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
    updateAttach();                      /* 아직 안 넣은 임시 문장도 바로 알려 준다 */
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

    st.segs = []; st.applied = 0; st.interim = ''; st.finals = '';
    st.restarts = 0; st.sttErrRun = 0; st.sttFatal = false; st.wdN = 0;
    st.sttStop = false; st.replaying = false; st.lastErr = '';
    st.lastFinalAt = 0; st.lastSegAt = 0; st.lastSegFromInterim = false;
    st.srActive = false; st.nativeLive = false; st.netErrRun = 0;
    st.statusOverride = ''; st.nudgeAt = 0;
    if (st.overT) { clearTimeout(st.overT); st.overT = null; }
    if (st.backoffT) { clearTimeout(st.backoffT); st.backoffT = null; }
    stopHealthy();
    st.running = true; st.startedAt = Date.now(); st.dur = 0;
    st.lastHeard = Date.now();
    keepAwake(true);
    drawLive('');
    setLevel(0);
    updateAttach();
    /* 받아쓰기한 글이 노트 어디로 들어가는지 바로 보이게 글 칸을 펴 둔다 */
    if (typeof Notes.foldTextNote === 'function') Notes.foldTextNote(false);
    /* 누르는 즉시 화면이 바뀌어야 '반응이 없다'고 느끼지 않습니다. */
    if (sttWanted) showStatus('listening', '🎤 마이크 준비 중… 잠시만요');
    else showStatus('listening', '● 녹음 준비 중…');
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
    if (sttWanted) { startStt(); armWatchdog(); }

    if (mode === 'rec') showStatus('listening', '● 녹음 중… 소리를 녹음하고 있습니다.');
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
    clearWatchdog();
    keepAwake(false);
    stopStt();                       /* 남은 임시 문장은 여기서 확정되어 노트로 간다 */
    stopRec();
    stopMeter();
    setLevel(0);
    var s = $('#recStart'), p = $('#recStop');
    if (s) s.hidden = false;
    if (p) p.hidden = true;
    var box = $('#recStatus');
    st.lastErr = '';
    updateAttach();
    if (box) {
      showStatus('idle', '멈췄습니다. ' + clock(st.dur) + ' 동안 ' +
        (st.mode === 'rec' ? '녹음했습니다.' : '받아쓰기했습니다.') +
        (st.note && (st.note.text || '').trim() ? ' · 노트에 ' + (st.note.text || '').trim().length.toLocaleString('ko-KR') + '자' : ''));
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
      if (st.mode === 'both') startMeter(stream);   /* 같은 마이크를 재사용해 세기를 잽니다 */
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

  /* 오류는 netFail(연결) · micFail(마이크 점유) · fatalErr(권한·언어) 로 나누어 다룹니다 */

  function startStt() {
    var c = caps();
    st.sttStop = false;
    st.sttFatal = false;
    st.netErrRun = 0;
    st.sttErrRun = 0;
    st.lastHeard = Date.now();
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
      st.srActive = true;
      st.lastHeard = Date.now();
      st.wdN = 0;
      if (st.sttStop) return;
      recovered(true);            /* 에러 배너를 지우고 '듣는 중'으로 */
      markHealthySoon();
    };
    sr.onaudiostart = function () {
      st.srActive = true;
      st.lastHeard = Date.now();
      if (!st.sttStop) paintListening();
    };
    sr.onspeechstart = function () { st.lastHeard = Date.now(); pulse(); };
    sr.onspeechend = function () { if (!st.meterActive) setLevel(0); };
    sr.onresult = function (e) {
      var inter = '';
      for (var i = e.resultIndex; i < e.results.length; i++) {
        var r = e.results[i];
        if (r.isFinal) addFinal(r[0].transcript);
        else inter += r[0].transcript;
      }
      st.lastHeard = Date.now();
      st.wdN = 0;
      st.interim = inter;
      recovered();                /* 실제로 글이 들어오면 에러 표시를 즉시 지운다 */
      st.restarts = 0;
      st.sttErrRun = 0;
      markHealthySoon();
      if (inter) pulse();
      drawLive(inter);
    };
    sr.onerror = function (e) {
      if (st.sttStop) return;                     /* 멈춘 뒤 늦게 오는 오류는 무시 */
      var err = (e && e.error) || '';
      st.sttErrRun++;
      st.lastHeard = Date.now();
      stopHealthy();
      if (err === 'aborted') return;
      if (err === 'no-speech') { paintListening(); return; }
      if (err === 'network') { netFail(); return; }
      if (err === 'audio-capture') { micFail(WEB_ERR['audio-capture']); return; }
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        fatalErr(WEB_ERR[err] || '마이크·음성인식 권한을 허용해 주세요.');
        return;
      }
      if (err === 'language-not-supported') {
        fatalErr('한국어 음성인식을 쓸 수 없습니다. 휴대폰의 음성인식 언어에 한국어를 추가해 주세요.');
        return;
      }
      /* 그 밖의 잠깐 오류는 조용히 다시 붙인다 */
      paintListening();
    };
    sr.onend = function () {
      st.srActive = false;
      /* 끝나기 직전에 잡힌 임시 문장을 잃지 않게 확정한다 */
      if (st.interim) finalizeInterim();
      if (st.sttStop || st.sttFatal || !st.running) return;
      /* 말이 없거나 잠깐 끊겨 저절로 끝나면 곧바로 다시 붙는다 */
      scheduleRestart(function () { try { sr.start(); } catch (e) {} });
    };
    st.sr = sr;
    try { sr.start(); } catch (e) {
      showError('받아쓰기를 시작하지 못했습니다. 다시 시도해 주세요.');
    }
  }

  function stopStt(quiet) {
    /* 아직 final 이 안 된 임시 문장도 버리지 않고 노트로 넘긴다 */
    if (st.interim) finalizeInterim();
    st.sttStop = true;
    st.srActive = false;
    st.nativeLive = false;
    st.statusOverride = '';
    if (st.overT) { clearTimeout(st.overT); st.overT = null; }
    if (st.backoffT) { clearTimeout(st.backoffT); st.backoffT = null; }
    stopHealthy();
    if (st.sr) {
      try { st.sr.stop(); } catch (e) {}
      try { st.sr.abort && st.sr.abort(); } catch (e) {}
      st.sr = null;
    }
    if (g.DeoksinBible && g.DeoksinBible.stopSpeech) {
      try { g.DeoksinBible.stopSpeech(); } catch (e) {}
    }
    stopMeter();
    st.meterActive = false;
    setLevel(0);
    if (!quiet) drawLive('');
  }

  /* 안드로이드 오류 코드 → 안내 문구
     · 9·12·13 만 정말 멈추는 오류입니다(권한·언어).
     · 2·4·11 은 네트워크 흔들림 — 조용히 다시 붙습니다.
     · 1·6·7·8·10·14·15(무음·못 알아들음·인식기 바쁨)와 3(마이크 점유)은
       화면에 에러를 띄우지 않고 '듣는 중'을 유지합니다. */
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
  var NATIVE_FATAL = { 9: 1, 12: 1, 13: 1 };
  var NATIVE_NET = { 2: 1, 4: 1, 11: 1 };

  function nativeErr(code, text) {
    var msg = text || NATIVE_ERR[code] || '';
    if (NATIVE_FATAL[code]) { fatalErr(msg); return; }
    if (NATIVE_NET[code]) { netFail(); return; }
    if (code === 3) { micFail(msg); return; }          /* 마이크 점유 — 안내만, 계속 다시 붙는다 */
    if (code === 8) { st.sttErrRun = Math.max(st.sttErrRun, 3); }   /* 인식기 바쁨 — 500ms 쉬었다 */
    paintListening();                                   /* 무음·못 알아들음 등은 그냥 계속 듣는다 */
  }

  /* 앱(안드로이드) 음성인식 다리 */
  function startNativeStt() {
    st.sttStop = false;
    st.nativeLive = false;
    g.__deoksinSpeech = function (payload) {
      var o = payload;
      if (typeof o === 'string') { try { o = JSON.parse(o); } catch (e) { return; } }
      if (!o || !o.type) return;
      if (o.type === 'start' || o.type === 'ready' || o.type === 'listening') {
        st.nativeLive = true;
        st.lastHeard = Date.now();
        if (!st.sttStop) { recovered(true); markHealthySoon(); }
        return;
      }
      if (o.type === 'partial') {
        st.nativeLive = true;
        st.lastHeard = Date.now(); st.wdN = 0;
        st.interim = o.text || '';
        recovered();
        st.restarts = 0; st.sttErrRun = 0;
        markHealthySoon();
        pulse();
        drawLive(o.text || '');
      } else if (o.type === 'final') {
        st.nativeLive = true;
        st.lastHeard = Date.now(); st.wdN = 0;
        recovered();
        st.restarts = 0; st.sttErrRun = 0;
        markHealthySoon();
        addFinal(o.text || '');
        drawLive('');
      } else if (o.type === 'level') {
        var v = +o.text;
        st.lastHeard = Date.now();
        setLevel(isFinite(v) ? Math.round(Math.max(0, Math.min(1, (v + 2) / 12)) * 100) : 0);
      } else if (o.type === 'error') {
        if (st.sttStop) return;                    /* 멈춘 뒤에 늦게 오는 오류는 무시 */
        st.lastHeard = Date.now();
        stopHealthy();
        nativeErr(+o.code || 0, o.text);
      } else if (o.type === 'end') {
        st.nativeLive = false;
        /* 세션이 끝나며 남은 임시 문장을 버리지 않는다 */
        if (st.interim) finalizeInterim();
        if (st.sttStop || st.sttFatal || !st.running) return;
        /* 앱은 말이 끊기면 세션이 끝나므로 곧바로 다시 붙어야 다음 말을 놓치지 않는다 */
        scheduleRestart(function () {
          try { g.DeoksinBible.startSpeech(); st.nativeLive = true; } catch (e) {}
        });
      }
    };
    try { g.DeoksinBible.startSpeech(); st.nativeLive = true; } catch (e) {
      showError('음성인식을 시작하지 못했습니다. 앱을 다시 열어 보세요.');
    }
  }

  /* 확정된 문장을 노트에 잇는다 — 말한 그대로, 흐름을 끊지 않고 */
  function addFinal(txt, fromInterim) {
    txt = cleanTxt(txt);
    if (!txt) return;
    var now = Date.now();
    var last = st.segs.length ? st.segs[st.segs.length - 1] : null;

    /* 재연결 직전에 확정한 임시 문장이 final 로 또 들어오는 중복을 막는다 */
    if (last && st.lastSegFromInterim && (now - st.lastSegAt) < 12000) {
      if (txt === last.t) {                     /* 같은 문장이 또 왔다 */
        st.interim = '';
        st.lastHeard = now;
        drawLive('');
        return;
      }
      if (txt.length > last.t.length && txt.indexOf(last.t) === 0) {
        /* 앞서 넣은 토막이 더 긴 문장으로 확정됐다 — 그 토막을 이것으로 바꾼다 */
        replaceTail(last, txt);
        st.interim = '';
        st.lastHeard = now;
        drawLive('');
        return;
      }
    }

    var nl = nlFor(now);
    var seg = { t: txt, nl: nl, applied: false };
    st.segs.push(seg);
    st.lastFinalAt = now; st.lastSegAt = now;
    st.lastSegFromInterim = !!fromInterim;
    st.interim = '';
    buildFinals();

    var auto = $('#optAuto');
    if (auto && !auto.checked) { updateAttach(); drawLive(''); return; }
    if (!st.note) { updateAttach(); drawLive(''); return; }
    /* '글 자동 입력'을 껐다 켠 사이에 쌓인 문장도 빠뜨리지 않고 함께 넣는다 */
    for (var k = st.applied; k < st.segs.length - 1; k++) {
      appendText(st.segs[k].t, st.segs[k].nl);
      st.segs[k].applied = true;
    }
    appendText(txt, nl);
    seg.applied = true;
    st.applied = st.segs.length;
    updateAttach();
    drawLive('');
  }

  /* 방금 넣은 토막을 더 긴 문장으로 바꿔 끼운다(중복 없이 자연스럽게) */
  function replaceTail(seg, txt) {
    var old = seg.t;
    seg.t = txt;
    st.lastSegAt = Date.now();
    st.lastSegFromInterim = false;
    buildFinals();
    if (seg.applied && st.note) {
      var cur = st.note.text || '';
      if (old && cur.slice(-old.length) === old) {
        st.note.text = cur.slice(0, cur.length - old.length) + txt;
        st.editor.dirty = true;
        syncTextInputs();
        Notes.autosave();
      }
    }
    updateAttach();
  }

  /* 노트에 아직 넣지 않은 문장 — 확정된 것 + 화면에만 있던 임시 문장 */
  function pendingText() {
    var out = '';
    for (var i = st.applied; i < st.segs.length; i++) {
      var s = st.segs[i];
      if (out) out += s.nl ? '\n' : ' ';
      out += s.t;
    }
    var last = cleanTxt(st.interim);
    if (last) out += (out ? ' ' : '') + last;
    return out.trim();
  }

  /* 멈추기 직전에 남은 임시 문장도 버리지 않고 노트로 넘긴다 */
  function finalizeInterim() {
    var t = cleanTxt(st.interim);
    st.interim = '';
    if (!t) { updateAttach(); drawLive(''); return; }
    addFinal(t, true);
    drawLive('');
  }

  /* 받아쓰기한 글을 노트 본문(note.text)에 실제로 넣는다
     nl=true  → 새 줄(문단)로 시작
     nl=false → 빈칸으로 이어 붙인다(짧은 호흡·재연결 사이의 이어짐) */
  function appendText(txt, nl) {
    if (!st.note) return;
    var cur = st.note.text || '';
    var sep = !cur ? '' : (nl ? '\n' : (/[\s]$/.test(cur) ? '' : ' '));
    st.note.text = cur + sep + txt;
    st.editor.dirty = true;
    syncTextInputs();
    Notes.autosave();
  }

  /* [📝 노트에 넣기] — 자동 입력을 껐거나 임시 문장만 남았을 때 한 번에 넣는다 */
  function pushToNote() {
    if (!st.note) return;
    var t = pendingText();
    if (!t) {
      U.toast('아직 노트에 넣을 받아쓰기가 없습니다');
      updateAttach();
      return;
    }
    /* 사용자가 직접 누른 것이므로 '글 자동 입력' 설정과 상관없이 넣는다 */
    for (var i = st.applied; i < st.segs.length; i++) {
      var s = st.segs[i];
      appendText(s.t, s.nl);
      s.applied = true;
    }
    var it = cleanTxt(st.interim);
    if (it) {
      var nl = st.segs.length ? false : nlFor(Date.now());
      st.segs.push({ t: it, nl: nl, applied: true });
      appendText(it, nl);
      st.interim = '';
    }
    st.applied = st.segs.length;
    buildFinals();
    drawLive('');
    updateAttach();
    if (typeof Notes.showTextNote === 'function') Notes.showTextNote();
    U.toast('📝 노트에 ' + t.length.toLocaleString('ko-KR') + '자를 넣었습니다');
  }

  /* 패널 안의 '노트에 N자' 표시 */
  function updateAttach() {
    var el = $('#recAttachInfo');
    if (!el || !st.note) return;
    var txt = String(st.note.text || '').trim();
    var pend = pendingText();
    if (txt) {
      var tail = txt.slice(-36).replace(/\n/g, ' ');
      el.innerHTML = '노트에 <b>' + txt.length.toLocaleString('ko-KR') + '자</b>' +
        (pend ? ' · 넣을 글 ' + pend.length.toLocaleString('ko-KR') + '자' : '') +
        ' · …' + U.esc(tail);
    } else {
      el.innerHTML = pend
        ? '받아쓰기 <b>' + pend.length.toLocaleString('ko-KR') + '자</b>가 아직 노트에 안 들어갔습니다'
        : '아직 노트에 들어간 글이 없습니다';
    }
    if (typeof Notes.memoCount === 'function') Notes.memoCount();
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
