/* ============================================================================
   hymn.js — 새찬송가 645장
   · 색인: 장·제목·주제·조·박자·초성
   · 내장 반주(공개 도메인 곡조 9곡) 재생 + 악보(SVG) 그리기
   · 내 MIDI 를 붙이면 그 곡도 반주·악보가 된다
   · 내 악보(PDF·사진)·음원(mp3·m4a)을 곡에 붙여 앱에서 바로 보고 듣는다
   ========================================================================== */
(function (g) {
  'use strict';
  var BOOK = (g.HYMN_BOOK && g.HYMN_BOOK.hymns) || [];
  var BYNO = {};
  BOOK.forEach(function (h) { BYNO[h.n] = h; });

  var MY = null;                     /* {n: {fav, lyrics, at}} */
  var MEDIA = {};                    /* n → [{id,name,type,size}] */
  var state = { q: '', theme: '', fav: false };
  var audioCtx = null, playing = null;

  function settings() { return App.settings(); }

  function loadMine() {
    if (MY) return Promise.resolve(MY);
    return DB.get('kv', 'hymnMine').then(function (m) { MY = m || {}; return MY; });
  }
  function saveMine() { return DB.put('kv', 'hymnMine', MY); }

  function loadMedia() {
    return DB.keys('media').then(function (ks) {
      MEDIA = {};
      ks.forEach(function (k) {
        var p = String(k).split(':');
        if (p[0] !== 'hymn') return;
        var n = +p[1];
        (MEDIA[n] = MEDIA[n] || []).push({ id: k, name: p[2] || 'file' });
      });
      return MEDIA;
    });
  }

  /* ── 목록 ───────────────────────────────────────────────────────────── */
  function listView() {
    App.setTitle('찬송가');
    var v = U.$('#view');
    v.innerHTML = '<div class="searchbox">' +
      '<input class="input" id="hq" placeholder="장 수·제목·초성 (예: 305, 은혜, ㄴㄱㅇ)" value="' + U.esc(state.q) + '">' +
      '<button class="icon-btn' + (state.fav ? ' on' : '') + '" id="hfav" title="즐겨찾기만">★</button></div>' +
      '<div class="wrap" style="padding-top:0"><div class="chips" id="hThemes"></div>' +
      '<div class="list" id="hList"></div></div>';

    var themes = ['전체'].concat((g.HYMN_BOOK && g.HYMN_BOOK.themes) || []);
    U.$('#hThemes').innerHTML = themes.map(function (t) {
      return '<span class="chip' + ((t === '전체' && !state.theme) || state.theme === t ? ' on' : '') + '" data-th="' + U.esc(t) + '">' + U.esc(t) + '</span>';
    }).join('');
    U.$$('#hThemes .chip').forEach(function (c) {
      c.onclick = function () {
        var t = c.getAttribute('data-th');
        state.theme = (t === '전체') ? '' : t;
        U.$$('#hThemes .chip').forEach(function (x) { x.classList.toggle('on', x === c); });
        draw();
      };
    });
    U.$('#hfav').onclick = function () {
      state.fav = !state.fav;
      this.classList.toggle('on', state.fav);
      draw();
    };
    U.$('#hq').addEventListener('input', U.debounce(function () {
      state.q = this.value.trim(); draw();
    }, 120));
    loadMine().then(draw);
  }

  function draw() {
    var box = U.$('#hList');
    if (!box) return;
    var q = state.q, list = BOOK;
    if (state.theme) list = list.filter(function (h) { return h.th === state.theme; });
    if (state.fav) list = list.filter(function (h) { return MY && MY[h.n] && MY[h.n].fav; });
    if (q) {
      if (/^\d+$/.test(q)) {
        list = list.filter(function (h) { return String(h.n).indexOf(q) === 0 || h.t.indexOf(q) >= 0; });
      } else if (U.isChosung(q)) {
        var pat = q.replace(/[^ㄱ-ㅎ]/g, '');
        list = list.filter(function (h) {
          var ch = h.ch || U.chosung(h.t);
          return ch.indexOf(pat) >= 0;
        });
      } else {
        list = list.filter(function (h) { return h.t.replace(/\s/g, '').indexOf(q.replace(/\s/g, '')) >= 0 || h.th.indexOf(q) >= 0; });
      }
    }
    box.innerHTML = list.length ? list.map(function (h) {
      var mine = MY && MY[h.n] || {};
      return '<div class="hymn-item" data-n="' + h.n + '">' +
        '<div class="no">' + h.n + '</div><div class="tt"><b>' + U.esc(h.t) + '</b>' +
        '<span>' + U.esc(h.th) + ' · ' + U.esc(h.k) + ' ' + U.esc(h.m) +
        (h.tune !== undefined ? ' · 🎵 내장 반주' : '') + (mine.lyrics ? ' · 가사' : '') + '</span></div>' +
        (mine.fav ? '<span>★</span>' : '<span class="muted">›</span>') + '</div>';
    }).join('') : '<div class="li muted">해당하는 찬송가가 없습니다.</div>';
    U.$$('.hymn-item', box).forEach(function (el) {
      el.onclick = function () { App.go('#/hymn/' + el.getAttribute('data-n')); };
    });
  }

  /* ── 한 곡 ──────────────────────────────────────────────────────────── */
  function detail(n) {
    var h = BYNO[n];
    if (!h) { U.toast('찬송가 번호를 찾을 수 없습니다'); return; }
    loadMine().then(function () {
      var mine = MY[n] || {};
      App.setTitle(n + '장 ' + h.t);
      var v = U.$('#view');
      var tune = (h.tune !== undefined) ? g.HYMN_TUNES[h.tune] : null;
      v.innerHTML = '<div class="hymn-head"><div class="no">새찬송가 ' + h.n + '장</div>' +
        '<h2>' + U.esc(h.t) + '</h2>' +
        '<div class="meta"><span>' + U.esc(h.th) + '</span><span>' + U.esc(h.k) + '</span><span>' + U.esc(h.m) + '</span>' +
        (tune ? '<span>곡조 ' + U.esc(tune.name) + '</span>' : '') + '</div></div>' +
        '<div class="wrap">' +
        '<div class="row" style="gap:8px;margin-bottom:10px">' +
        '<button class="btn ghost grow" id="hFav">' + (mine.fav ? '★ 즐겨찾기' : '☆ 즐겨찾기') + '</button>' +
        '<button class="btn ghost grow" id="hPrint">🖨️ 인쇄</button>' +
        '<button class="btn ghost grow" id="hShare">🔗 링크</button></div>' +

        (tune ? '<div class="card"><h3>🎵 내장 반주 · 악보</h3>' +
          '<div class="player"><button class="btn" id="hPlay">▶ 재생</button>' +
          '<div class="tempo"><span>빠르기</span><input type="range" id="hTempo" min="50" max="180" value="100">' +
          '<span id="hTempoV">100%</span></div></div>' +
          '<div class="row" style="gap:6px;margin:8px 0">' +
          '<span class="chip on" id="hInst">피아노</span><span class="chip" id="hLoop">반복</span>' +
          '<span class="grow"></span><button class="linkbtn" id="hScoreToggle">악보 접기</button></div>' +
          '<div class="score" id="hScore"></div>' +
          '<p class="tiny muted" style="margin:6px 0 0">공개 도메인 곡조(Open Hymnal Project)로 만든 참고용 반주입니다. 실제 예배 반주는 아래에 내 음원·악보를 붙여 쓰세요.</p>' +
          '</div>' : '') +

        '<div class="card"><h3>가사</h3>' +
        '<textarea class="input" id="hLyrics" rows="8" style="font-family:var(--serif);font-size:15px;line-height:1.9" ' +
        'placeholder="찬송가 가사를 직접 옮겨 적으세요. 내 기기와 시트에만 저장되며 다른 사람에게 공개되지 않습니다.">' + U.esc(mine.lyrics || '') + '</textarea>' +
        '<div class="tiny muted mt8">찬송가공회 저작권 때문에 가사는 기본으로 넣지 않았습니다. 직접 쓴 가사는 내 계정에만 저장됩니다.</div>' +
        '</div>' +

        '<div class="card"><h3>내 악보 · 내 음원</h3>' +
        '<div id="hAttach"><div class="small muted">불러오는 중…</div></div>' +
        '<div class="row wrap mt8" style="gap:8px">' +
        '<button class="btn sm ghost" id="hUpAudio">🎧 음원 올리기</button>' +
        '<button class="btn sm ghost" id="hUpScore">📄 악보 올리기</button>' +
        '<button class="btn sm ghost" id="hUpMidi">🎼 MIDI 올리기</button>' +
        '</div><input type="file" id="hFile" hidden></div>' +

        '<div class="card"><h3>바로 열기</h3>' +
        '<div class="row wrap" style="gap:8px">' +
        '<a class="btn sm line" target="_blank" rel="noopener" href="https://www.youtube.com/results?search_query=' +
        encodeURIComponent('새찬송가 ' + n + '장 ' + h.t + ' 찬양') + '">▶ 유튜브 찬양</a>' +
        '<a class="btn sm line" target="_blank" rel="noopener" href="https://www.google.com/search?q=' +
        encodeURIComponent('새찬송가 ' + n + '장 ' + h.t + ' 악보') + '">🔎 악보 찾기</a>' +
        '<a class="btn sm line" target="_blank" rel="noopener" href="https://play.google.com/store/search?q=' +
        encodeURIComponent('찬송가') + '&c=apps">📱 찬송가 앱</a></div>' +
        '<p class="tiny muted" style="margin:8px 0 0">찬송가공회 공식 앱·유튜브에서 645장 어느 곡이든 바로 들을 수 있습니다.</p></div>' +
        '<div style="height:20px"></div></div>';

      U.$('#hFav').onclick = function () {
        var m = MY[n] || (MY[n] = {});
        m.fav = !m.fav;
        saveMine();
        Sync.save('hymn', 'h' + n, m);
        detail(n);
      };
      U.$('#hPrint').onclick = function () { printHymn(n); };
      U.$('#hShare').onclick = function () { shareLink(n); };
      var ly = U.$('#hLyrics');
      ly.addEventListener('input', U.debounce(function () {
        var m = MY[n] || (MY[n] = {});
        m.lyrics = ly.value;
        saveMine();
        Sync.save('hymn', 'h' + n, m);
      }, 700));

      drawAttach(n);
      U.$('#hUpAudio').onclick = function () { pickFile(n, 'audio'); };
      U.$('#hUpScore').onclick = function () { pickFile(n, 'score'); };
      U.$('#hUpMidi').onclick = function () { pickFile(n, 'midi'); };

      if (tune) wirePlayer(n, h, tune);
    });
  }

  function shareLink(n) {
    var url = location.href.split('#')[0] + '#/hymn/' + n;
    if (g.DeoksinBible && g.DeoksinBible.share) {
      try { g.DeoksinBible.share('새찬송가 ' + n + '장 — ' + BYNO[n].t + '\n' + url); return; } catch (e) {}
    }
    if (navigator.share) {
      navigator.share({ text: '새찬송가 ' + n + '장 — ' + BYNO[n].t + '\n' + url }).catch(function () {});
    } else {
      U.sheet('<h3>링크</h3><input class="input" value="' + U.esc(url) + '" readonly><button class="btn block mt8" id="cp">복사</button>');
      U.$('#cp').onclick = function () {
        var i = U.$('.input'); i.select(); document.execCommand('copy'); U.closeSheet(); U.toast('복사했습니다');
      };
    }
  }

  /* ── 재생 (Web Audio) ───────────────────────────────────────────────── */
  function ctx() {
    if (!audioCtx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AC();
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }

  function playMelody(notes, opts) {
    stop();
    var ac = ctx();
    var tempo = (opts && opts.tempo) || 100;             /* 100% = 4분음표 90 */
    var bpm = 90 * tempo / 100;
    var secPerBeat = 60 / bpm;
    var t0 = ac.currentTime + 0.15;
    var master = ac.createGain();
    master.gain.value = 0.9;
    master.connect(ac.destination);
    var nodes = [];
    var t = t0;
    var inst = (opts && opts.inst) || 'piano';
    notes.forEach(function (nd) {
      var midi = nd[0], beats = nd[1];
      var dur = beats * secPerBeat;
      if (midi > 0) {
        var f = 440 * Math.pow(2, (midi - 69) / 12);
        var g = ac.createGain();
        var o1 = ac.createOscillator();
        var o2 = ac.createOscillator();
        if (inst === 'organ') {
          o1.type = 'sine'; o2.type = 'sine';
          o2.frequency.value = f * 2;
          var g2 = ac.createGain(); g2.gain.value = 0.35; o2.connect(g2); g2.connect(g);
        } else {
          o1.type = 'triangle'; o2.type = 'sine';
          o2.frequency.value = f * 2;
          var g3 = ac.createGain(); g3.gain.value = 0.22; o2.connect(g3); g3.connect(g);
        }
        o1.frequency.value = f;
        var peak = inst === 'organ' ? 0.16 : 0.24;
        var atk = inst === 'organ' ? 0.02 : 0.008;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(peak, t + atk);
        g.gain.exponentialRampToValueAtTime(peak * 0.6, t + Math.max(0.08, dur * 0.5));
        g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.12, dur * 0.98));
        o1.connect(g); g.connect(master);
        o1.start(t); o2.start(t);
        o1.stop(t + Math.max(0.14, dur)); o2.stop(t + Math.max(0.14, dur));
        nodes.push(o1, o2);
      }
      t += dur;
    });
    playing = { nodes: nodes, master: master, end: t, timer: null };
    return { end: t - ac.currentTime, beats: notes.reduce(function (a, x) { return a + x[1]; }, 0) };
  }

  function stop() {
    if (playing) {
      try { playing.nodes.forEach(function (o) { o.stop(); }); } catch (e) {}
      try { playing.master.disconnect(); } catch (e) {}
      clearTimeout(playing.timer);
      playing = null;
    }
  }

  function wirePlayer(n, h, tune) {
    var wrap = U.$('#hScore');
    drawScore(wrap, tune.notes, tune);
    var tempoV = U.$('#hTempoV');
    var inst = 'piano', loop = false;
    U.$('#hTempo').oninput = function () { tempoV.textContent = this.value + '%'; };
    U.$('#hInst').onclick = function () {
      inst = inst === 'piano' ? 'organ' : 'piano';
      this.textContent = inst === 'piano' ? '피아노' : '오르간';
      if (playing) startPlay();
    };
    U.$('#hLoop').onclick = function () { loop = !loop; this.classList.toggle('on', loop); };
    U.$('#hScoreToggle').onclick = function () {
      var s = U.$('#hScore');
      s.hidden = !s.hidden;
      this.textContent = s.hidden ? '악보 펴기' : '악보 접기';
    };
    U.$('#hPlay').onclick = function () {
      if (playing) { stop(); this.textContent = '▶ 재생'; return; }
      startPlay();
    };
    function startPlay() {
      var btn = U.$('#hPlay');
      var tempo = +U.$('#hTempo').value;
      var info = playMelody(tune.notes, { tempo: tempo, inst: inst });
      if (btn) btn.textContent = '■ 멈춤';
      playing.timer = setTimeout(function () {
        if (loop) { startPlay(); return; }
        stop();
        var b2 = U.$('#hPlay'); if (b2) b2.textContent = '▶ 재생';
      }, Math.max(300, (info.end + 0.3) * 1000));
    }
  }

  /* ── 악보 그리기 (SVG) ──────────────────────────────────────────────── */
  var LET = ['C', 'C', 'D', 'D', 'E', 'F', 'F', 'G', 'G', 'A', 'A', 'B'];
  var ALT = [0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0];

  function diatonicOf(midi) {
    var pc = ((midi % 12) + 12) % 12;
    var oct = Math.floor(midi / 12) - 1;
    var letter = LET[pc];
    var stepIdx = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 }[letter];
    return { d: oct * 7 + stepIdx, acc: ALT[pc] };
  }

  function drawScore(box, notes, meta) {
    if (!box) return;
    var W = 1000, lineGap = 9, staffH = lineGap * 4;
    var marginL = 58, marginR = 18, top0 = 54;
    var mm = ((meta && meta.meter) || '4/4').split('/');
    var num = parseFloat(mm[0]) || 4, den = parseFloat(mm[1]) || 4;
    var bpm = num * (4 / den);                    /* 한 마디의 4분음표 수 */
    /* 한 줄에 넣을 마디 수 — 4/4 는 4, 3/4 는 5, 6/8 은 3 */
    var perLine = Math.max(2, Math.min(6, Math.round(16 / bpm)));
    var beatsPerLine = perLine * bpm;

    /* 쉼표/음표를 줄 경계에서 자른다 */
    var lines = [], cur = [], acc = 0;
    notes.forEach(function (nd) {
      var left = nd[1];
      while (left > 1e-6) {
        var room = beatsPerLine - acc;
        var take = Math.min(left, room);
        cur.push([nd[0], take]);
        acc += take; left -= take;
        if (acc >= beatsPerLine - 1e-6) { lines.push(cur); cur = []; acc = 0; }
      }
    });
    if (cur.length) lines.push(cur);
    if (!lines.length) lines.push([]);

    var lineH = 96, H = top0 + lines.length * lineH + 20;
    var svg = ['<svg viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg" font-family="Georgia,serif">'];

    lines.forEach(function (ln, li) {
      var yTop = top0 + li * lineH - 24;
      var yBot = yTop + staffH;
      for (var l = 0; l < 5; l++) {
        svg.push('<line x1="' + marginL + '" y1="' + (yTop + l * lineGap) + '" x2="' + (W - marginR) +
          '" y2="' + (yTop + l * lineGap) + '" stroke="#333" stroke-width="0.9"/>');
      }
      if (li === 0) {
        svg.push('<text x="' + (marginL - 40) + '" y="' + (yBot + 6) + '" font-size="52" fill="#222">𝄞</text>');
        svg.push('<text x="' + (marginL + 6) + '" y="' + (yTop + lineGap * 1.55) + '" font-size="17" font-weight="700" fill="#222">' + num + '</text>');
        svg.push('<text x="' + (marginL + 6) + '" y="' + (yTop + lineGap * 3.45) + '" font-size="17" font-weight="700" fill="#222">' + den + '</text>');
      }
      var x0 = marginL + (li === 0 ? 40 : 18);
      var usable = W - marginR - x0 - 4;
      var pxPerBeat = usable / beatsPerLine;
      var beat = 0;
      /* 마디 줄 */
      for (var m = 1; m <= perLine; m++) {
        var bx = x0 + m * bpm * pxPerBeat;
        if (bx > W - marginR - 2) break;
        svg.push('<line x1="' + bx + '" y1="' + yTop + '" x2="' + bx + '" y2="' + yBot +
          '" stroke="#333" stroke-width="' + (m === perLine ? 1.4 : 0.9) + '"/>');
      }
      ln.forEach(function (nd) {
        var cx = x0 + beat * pxPerBeat;
        var dur = nd[1];
        beat += dur;
        if (!nd[0]) {                                  /* 쉼표 */
          if (dur >= 1) svg.push('<rect x="' + (cx + 3) + '" y="' + (yTop + lineGap * 2 - 5) + '" width="' + Math.min(16, 6 + dur * 4) + '" height="3" fill="#999"/>');
          else svg.push('<circle cx="' + (cx + 6) + '" cy="' + (yTop + lineGap * 2) + '" r="3" fill="#999"/>');
          return;
        }
        var dt = diatonicOf(nd[0]);
        var steps = dt.d - (4 * 7 + 2);                /* E4 = 0 */
        var y = yBot - steps * (lineGap / 2);
        /* 덧줄 */
        if (steps < 0) {
          for (var s2 = -2; s2 >= steps; s2 -= 2) {
            var ly = yBot - s2 * (lineGap / 2);
            svg.push('<line x1="' + (cx - 7) + '" y1="' + ly + '" x2="' + (cx + 14) + '" y2="' + ly + '" stroke="#333" stroke-width="0.9"/>');
          }
        } else if (steps > 8) {
          for (var s3 = 10; s3 <= steps; s3 += 2) {
            var ly2 = yBot - s3 * (lineGap / 2);
            svg.push('<line x1="' + (cx - 7) + '" y1="' + ly2 + '" x2="' + (cx + 14) + '" y2="' + ly2 + '" stroke="#333" stroke-width="0.9"/>');
          }
        }
        var open = dur >= 1.9;
        svg.push('<ellipse cx="' + (cx + 4) + '" cy="' + y + '" rx="5" ry="3.6" fill="' + (open ? 'none' : '#111') +
          '" stroke="#111" stroke-width="' + (open ? '1.5' : '0.6') + '"/>');
        var up = steps < 4;
        var sx = up ? cx + 8.4 : cx - 0.4;
        var sy2 = up ? y - 30 : y + 30;
        if (dur < 3.9) {
          svg.push('<line x1="' + sx + '" y1="' + y + '" x2="' + sx + '" y2="' + sy2 + '" stroke="#111" stroke-width="1.3"/>');
          if (dur < 0.9 && dur >= 0.4) {              /* 8분음표 */
            svg.push('<path d="M' + sx + ' ' + sy2 + ' q 11 ' + (up ? 9 : -9) + ' 0 17" fill="none" stroke="#111" stroke-width="1.6"/>');
          } else if (dur < 0.4) {                     /* 16분음표 */
            svg.push('<path d="M' + sx + ' ' + sy2 + ' q 11 ' + (up ? 9 : -9) + ' 0 15" fill="none" stroke="#111" stroke-width="1.6"/>');
            svg.push('<path d="M' + sx + ' ' + (sy2 + (up ? 8 : -8)) + ' q 11 ' + (up ? 9 : -9) + ' 0 15" fill="none" stroke="#111" stroke-width="1.6"/>');
          }
        }
        /* 점표 — 점이 붙은 길이(1.5 · 0.75 · 0.375)일 때만 */
        var fr = dur - Math.floor(dur);
        if (Math.abs(fr - 0.5) < 0.02 || Math.abs(fr - 0.75) < 0.02 || Math.abs(fr - 0.375) < 0.02) {
          svg.push('<circle cx="' + (cx + 13) + '" cy="' + (y - 1) + '" r="1.8" fill="#111"/>');
        }
        if (dt.acc === 1) svg.push('<text x="' + (cx - 9) + '" y="' + (y + 4.5) + '" font-size="13" fill="#111">♯</text>');
        else if (dt.acc === -1) svg.push('<text x="' + (cx - 9) + '" y="' + (y + 4.5) + '" font-size="13" fill="#111">♭</text>');
      });
    });
    svg.push('</svg>');
    box.innerHTML = svg.join('');
  }

  /* ── 첨부(내 악보·음원) ─────────────────────────────────────────────── */
  function pickFile(n, kind) {
    var inp = U.$('#hFile');
    inp.value = '';
    if (kind === 'midi') inp.accept = '.mid,.midi,audio/midi';
    else if (kind === 'audio') inp.accept = 'audio/*,.mp3,.m4a,.wav,.ogg';
    else inp.accept = 'image/*,application/pdf';
    inp.onchange = function () {
      var f = inp.files && inp.files[0];
      if (!f) return;
      if (kind === 'midi') return importMidi(n, f);
      var id = 'hymn:' + n + ':' + f.name;
      DB.put('media', id, f).then(function () {
        U.toast('붙였습니다: ' + f.name);
        drawAttach(n);
      });
    };
    inp.click();
  }

  function drawAttach(n) {
    var box = U.$('#hAttach');
    if (!box) return;
    loadMedia().then(function () {
      var arr = MEDIA[n] || [];
      if (!arr.length) { box.innerHTML = '<div class="small muted">아직 붙인 파일이 없습니다.</div>'; return; }
      box.innerHTML = arr.map(function (f) {
        return '<div class="attach"><span>' + (/\.(mp3|m4a|wav|ogg)$/i.test(f.name) ? '🎧' :
          /\.(mid|midi)$/i.test(f.name) ? '🎼' : '📄') + '</span>' +
          '<span class="nm">' + U.esc(f.name) + '</span>' +
          '<button class="linkbtn" data-open="' + U.esc(f.id) + '">열기</button>' +
          '<button class="linkbtn" data-del="' + U.esc(f.id) + '">삭제</button></div>';
      }).join('');
      U.$$('[data-open]', box).forEach(function (b) {
        b.onclick = function () { openMedia(b.getAttribute('data-open'), n); };
      });
      U.$$('[data-del]', box).forEach(function (b) {
        b.onclick = function () {
          if (!confirm('이 파일을 지울까요?')) return;
          DB.del('media', b.getAttribute('data-del')).then(function () { drawAttach(n); });
        };
      });
    });
  }

  function openMedia(id, n) {
    DB.get('media', id).then(function (f) {
      if (!f) return;
      if (f instanceof Blob) {
        if (/\.(mid|midi)$/i.test(f.name)) { importMidiBlob(n, f); return; }
        var url = URL.createObjectURL(f);
        if (/\.(mp3|m4a|wav|ogg)$/i.test(f.name)) {
          var b = U.sheet('<div class="hd"><h3>' + U.esc(f.name) + '</h3><button class="icon-btn" id="mClose">✕</button></div>' +
            '<audio controls autoplay src="' + url + '" style="width:100%;margin:8px 0"></audio>' +
            '<p class="tiny muted">화면을 끄면 멈출 수 있습니다. 예배 중에는 화면을 켜 두세요.</p>');
          U.$('#mClose', b).onclick = function () { U.closeSheet(); URL.revokeObjectURL(url); };
          return;
        }
        /* PDF·사진은 새 탭에서 크게 */
        var w = window.open(url, '_blank');
        if (w) { try { w.opener = null; } catch (e) {} } else U.toast('팝업이 막혔습니다. 다시 눌러 주세요');
        setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
      }
    });
  }

  /* MIDI → 선율 */
  function importMidi(n, file) { importMidiBlob(n, file); }

  function importMidiBlob(n, file) {
    file.arrayBuffer().then(function (buf) {
      var notes = midiToNotes(buf);
      if (!notes || notes.length < 8) { U.toast('MIDI 에서 선율을 찾지 못했습니다'); return; }
      var id = 'hymn:' + n + ':midi:' + file.name;
      var rec = { name: file.name, notes: notes };
      DB.put('media', id, rec).then(function () {
        DB.put('kv', 'midi:' + n, rec).then(function () {
          U.toast('MIDI 반주를 붙였습니다 — 악보와 반주를 이 곡에서 씁니다');
          detail(n);
          setTimeout(function () { drawMidiCard(n, rec); }, 350);
        });
      });
    }).catch(function () { U.toast('MIDI 파일을 읽지 못했습니다'); });
  }

  function drawMidiCard(n, rec) {
    App.setTitle(n + '장 ' + BYNO[n].t);
  }

  function midiToNotes(buf) {
    var dv = new DataView(buf);
    function str(o, l) { var s = ''; for (var i = 0; i < l; i++) s += String.fromCharCode(dv.getUint8(o + i)); return s; }
    if (str(0, 4) !== 'MThd') return null;
    var hlen = dv.getUint32(4);
    var ntrk = dv.getUint16(10);
    var division = dv.getUint16(12);
    var ppq = (division & 0x8000) ? null : division;
    if (!ppq) return null;
    var off = 8 + hlen;
    var on = {};                   /* key(track,pitch) → {tick, vel} */
    var evs = [];
    var tempo = 500000;
    for (var t = 0; t < ntrk && off < buf.byteLength; t++) {
      if (str(off, 4) !== 'MTrk') { off += 4; continue; }
      var len = dv.getUint32(off + 4);
      var p = off + 8, end = p + len, tick = 0, rs = 0;
      while (p < end) {
        var v = dv.getUint8(p++);
        var delta = 0;
        while (v & 0x80) { delta = (delta << 7) | (v & 0x7f); v = dv.getUint8(p++); }
        delta = (delta << 7) | v;
        tick += delta;
        var status = dv && dv.getUint8(p);
        if (status & 0x80) p++;
        else status = rs;
        rs = status;
        var hi = status & 0xf0;
        if (hi === 0x90) {
          var note = dv.getUint8(p), vel = dv.getUint8(p + 1); p += 2;
          if (vel > 0) on[t + ':' + note] = { tick: tick, vel: vel, note: note };
          else {
            var k = on[t + ':' + note];
            if (k) { evs.push({ s: k.tick, e: tick, note: note, vel: k.vel }); delete on[t + ':' + note]; }
          }
        } else if (hi === 0x80) {
          var note2 = dv.getUint8(p); p += 2;
          var k2 = on[t + ':' + note2];
          if (k2) { evs.push({ s: k2.tick, e: tick, note: note2, vel: k2.vel }); delete on[t + ':' + note2]; }
        } else if (hi === 0xa0 || hi === 0xb0 || hi === 0xe0) p += 2;
        else if (hi === 0xc0 || hi === 0xd0) p += 1;
        else if (status === 0xff) {
          var type = dv.getUint8(p++);
          var vlen = 0, b;
          do { b = dv.getUint8(p++); vlen = (vlen << 7) | (b & 0x7f); } while (b & 0x80);
          var dstart = p;
          if (type === 0x51 && vlen === 3) tempo = (dv.getUint8(p) << 16) | (dv.getUint8(p + 1) << 8) | dv.getUint8(p + 2);
          p += vlen;
        } else if (status === 0xf0 || status === 0xf7) {
          var vl = 0, bb;
          do { bb = dv.getUint8(p++); vl = (vl << 7) | (bb & 0x7f); } while (bb & 0x80);
          p += vl;
        } else break;
      }
      off = end;
    }
    if (!evs.length) return null;
    /* 가장 높은 성부(선율)를 시간축으로 훑는다 */
    evs.sort(function (a, b) { return a.s - b.s || b.note - a.note; });
    var endTick = evs.reduce(function (a, e) { return Math.max(a, e.e); }, 0);
    var tickPerBeat = ppq;
    var out = [], cursor = 0;
    var used = [];
    evs.forEach(function (e) { e.used = false; });
    var t2 = 0;
    while (t2 < endTick) {
      var cand = null;
      for (var i = 0; i < evs.length; i++) {
        var e = evs[i];
        if (e.used) continue;
        if (e.s <= t2 + 1) {
          if (!cand || e.note > cand.note) cand = e;
        } else break;
      }
      if (cand) {
        cand.used = true;
        var durTicks = Math.max(1, cand.e - t2);
        var beats = Math.round(durTicks / tickPerBeat * 8) / 8;
        if (beats < 0.125) beats = 0.125;
        if (beats > 8) beats = 8;
        out.push([cand.note, beats]);
        t2 += durTicks;
        if (out.length > 400) break;
      } else {
        var next = null;
        for (var j = 0; j < evs.length; j++) if (!evs[j].used) { next = evs[j]; break; }
        if (!next) break;
        var gap = Math.round((next.s - t2) / tickPerBeat * 8) / 8;
        if (gap > 0) out.push([0, Math.min(gap, 4)]);
        t2 = next.s;
      }
    }
    return out;
  }

  /* ── 인쇄 ───────────────────────────────────────────────────────────── */
  function printHymn(n) {
    var h = BYNO[n];
    var mine = MY[n] || {};
    var tune = (h.tune !== undefined) ? g.HYMN_TUNES[h.tune] : null;
    var scoreSvg = '';
    if (tune) {
      var tmp = U.el('div');
      drawScore(tmp, tune.notes, tune);
      scoreSvg = tmp.innerHTML;
    }
    var imgs = (MEDIA[n] || []).filter(function (f) { return /\.(pdf|png|jpg|jpeg|webp)$/i.test(f.name); });
    var html = '<!doctype html><html><head><meta charset="utf-8"><title>찬송가 ' + n + '장</title>' +
      '<style>@page{size:A4;margin:14mm}body{font-family:\'Malgun Gothic\',sans-serif;margin:0}' +
      'h1{font-size:22px;margin:0 0 4px}.sub{color:#666;font-size:12px;margin-bottom:12px}' +
      '.ly{white-space:pre-wrap;font-family:\'Nanum Myeongjo\',\'Batang\',serif;font-size:14px;line-height:2}' +
      'svg{width:100%;height:auto}</style></head><body>' +
      '<h1>' + n + '장 ' + U.esc(h.t) + '</h1><div class="sub">' + U.esc(h.th) + ' · ' + U.esc(h.k) + ' · ' + U.esc(h.m) + '</div>' +
      scoreSvg +
      '<div class="ly">' + U.esc(mine.lyrics || '') + '</div>' +
      (imgs.length ? '<p style="color:#888;font-size:11px">붙여 둔 악보 파일은 앱의 「내 악보」에서 열어 인쇄하세요: ' + U.esc(imgs.map(function (f) { return f.name; }).join(', ')) + '</p>' : '') +
      '</body></html>';
    Notes.openPrint(html);
  }

  /* ── 원격 반영 ──────────────────────────────────────────────────────── */
  function applyRemote(docs) {
    return loadMine().then(function () {
      docs.forEach(function (d) {
        var n = +String(d.id).replace(/^h/, '');
        if (!n) return;
        if (d.deleted) delete MY[n]; else MY[n] = d.doc;
      });
      return saveMine();
    });
  }

  g.Hymn = {
    listView: listView, detail: detail, applyRemote: applyRemote,
    _state: function () { return state; }, _draw: function () { return draw(); },
    byNo: function (n) { return BYNO[n]; }, stop: stop,
    midiToNotes: midiToNotes, drawScore: drawScore
  };
})(window);
