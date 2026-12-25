/* ══════════════════════════════════════════════════════════════
   🎵 찬양콘티 — worship.js
   메트로놈(Web Audio) · 예배 모드(전체 화면) · 지시 배지 · 한 번 더/간주/메모 · 페달 키 · BroadcastChannel 미러링 · Wake Lock · QR
   ══════════════════════════════════════════════════════════════ */
window.PC = window.PC || {};
(function () {
  'use strict';
  const PC = window.PC, u = PC.util, M = PC.music;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));

  /* ── 메트로놈 ── */
  const metro = PC.metro = {
    on: false, ctx: null, bpm: 72, beats: 4, beat: 0, timer: null, nextT: 0, onBeat: null,
    start(bpm, beats, onBeat) {
      this.stop();
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { PC.toast('이 기기에서는 메트로놈 소리를 낼 수 없어요', 'err'); return false; }
      try { this.ctx = new AC(); } catch (e) { PC.toast('메트로놈을 시작하지 못했어요', 'err'); return false; }
      this.bpm = bpm || 72; this.beats = beats || 4; this.beat = 0; this.onBeat = onBeat || null; this.on = true;
      this.nextT = this.ctx.currentTime + 0.12;
      this._tick();
      this.timer = setInterval(() => this._tick(), 40);
      try { if (this.ctx.state === 'suspended') this.ctx.resume(); } catch (e) { }
      return true;
    },
    setBpm(bpm, beats) { this.bpm = bpm || this.bpm; if (beats) { this.beats = beats; } },
    _tick() {
      if (!this.on || !this.ctx) return;
      const ahead = this.ctx.currentTime + 0.12;
      while (this.nextT < ahead) {
        const b = this.beat;
        this._click(b === 0, this.nextT);
        const delay = Math.max(0, (this.nextT - this.ctx.currentTime) * 1000);
        setTimeout(() => { if (this.on && this.onBeat) { try { this.onBeat(b, b === 0); } catch (e) { } } }, delay);
        this.beat = (b + 1) % this.beats;
        this.nextT += (60 / this.bpm) * (this.beats === 6 ? 0.5 : 1);
      }
    },
    _click(accent, t) {
      try {
        const o = this.ctx.createOscillator(), g = this.ctx.createGain();
        o.type = 'square'; o.frequency.value = accent ? 1320 : 880;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(accent ? 0.32 : 0.18, t + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
        o.connect(g); g.connect(this.ctx.destination); o.start(t); o.stop(t + 0.08);
      } catch (e) { }
    },
    stop() {
      this.on = false;
      if (this.timer) { clearInterval(this.timer); this.timer = null; }
      try { if (this.ctx && this.ctx.close) this.ctx.close(); } catch (e) { }
      this.ctx = null;
    }
  };

  /* ── 예배 모드 ── */
  const CUES = { build: '↗ 빌드업', down: '↘ 다운', stop: '✋ 스탑', hold: '〰 홀드' };
  const w = PC.worship = {
    active: false, started: false, mirror: false, leader: false, contiId: null, _token: 0,
    songIdx: 0, slotIdx: 0, override: null, seq: [], cue: null, msg: null, repeatPending: false,
    ch: null, cueTimer: null, msgTimer: null, metroOn: false, metroBeats: 4, metroBpm: 72, _pushed: false, _poll: null,
    immersive: false, _immTimer: null
  };
  PC.worshipState = w;

  function cfg() { return PC.state.settings; }
  function el(id) { return document.getElementById(id); }
  function curItem() { const c = PC.findConti(w.contiId); return c ? c.items[w.songIdx] : null; }
  function curSong() { const it = curItem(); return it ? PC.findSong(it.songId) : null; }
  function curSlots() { return w.seq[w.songIdx] || [{ label: '전체' }]; }
  function curSlot() { const s = curSlots(); return s[Math.min(w.slotIdx, s.length - 1)] || { label: '전체' }; }
  function slotPart(label) { const p = M.partOf(label); return p.part || (/^[A-F]$/.test(label) ? label : null); }

  function sheetForSlot(song, label) {
    if (!song.sheets.length) return 0;
    const part = slotPart(label);
    if (part) { const pin = (song.pins || []).find(p => p.label === part && p.sheet < song.sheets.length); if (pin) return pin.sheet; }
    return 0;
  }
  function curSheet() {
    const song = curSong(); if (!song || !song.sheets.length) return 0;
    const n = song.sheets.length;
    if (w.override && w.override.songIdx === w.songIdx && w.override.sheet < n) return w.override.sheet;
    return Math.min(sheetForSlot(song, curSlot().label), n - 1);
  }
  function buildSeq(conti) {
    return conti.items.map(it => {
      const s = PC.findSong(it.songId); if (!s) return [{ label: '전체' }];
      if (s.form && s.form.length) return s.form.map(sl => ({ label: sl.label, runtime: false }));
      return [{ label: '전체' }];
    });
  }

  function pushWorshipHistory() {
    if (w._pushed) return; w._pushed = true;
    w._token = 0;
    PC.hist.acquire(function (t) { if (w.isOpen()) w._token = t; });
  }

  w.open = function (contiId, opts) {
    opts = opts || {};
    const ct = PC.findConti(contiId); if (!ct) { PC.toast('콘티를 찾을 수 없어요', 'err'); return; }
    if (PC.modal.open) PC.modal.close();
    w.contiId = contiId; w.seq = buildSeq(ct); w.songIdx = 0; w.slotIdx = 0; w.override = null;
    w.cue = null; w.msg = null; w.repeatPending = false; w.started = false;
    w.mirror = !!opts.mirror; w.leader = false; w.immersive = false;
    w._pushed = !!opts.noPush;
    const root = el('worship');
    root.hidden = false; root.className = 'worship' + (w.mirror ? ' mirror' : '');
    el('wStart').hidden = w.mirror; el('wEnded').hidden = true;
    el('wCtrl').hidden = w.mirror;
    if (el('wImmHint')) el('wImmHint').hidden = true;
    if (el('wSwipeTip')) el('wSwipeTip').hidden = true;
    PC.plat.setImmersive(false);
    w.active = true;
    if (w.mirror) { w.started = true; startMirror(); }
    else {
      const hideChk = el('wGuideHide');
      if (hideChk) hideChk.checked = !!(PC.state.settings && PC.state.settings.wGuideHide);
      el('wStartTitle').textContent = ct.title + ' · ' + u.dateLabel(ct.date);
      el('wStartSub').textContent = '예배 중에 폰·태블릿을 악보 스탠드로 써요.';
      /* v2.0.0: 역할 — 인도자로 시작은 인도자·관리자만 (찬양팀·사용자는 혼자 보기 / 따라가기) */
      const canLead = !PC.team || !PC.team.loggedIn || PC.team.can('lead');
      const lb0 = el('wStartLeader');
      if (lb0) { lb0.hidden = !canLead; lb0.disabled = !canLead; }
      if (!canLead) el('wStartSub').textContent = '찬양팀·사용자는 혼자 보기로 참여해요 (인도는 인도자·관리자만)';
      if (PC.state.settings && PC.state.settings.wGuideHide) {
        /* 안내를 이미 본 경우: 마지막에 고른 모드로 바로 시작 */
        startLeader(canLead && PC.state.settings.wLastMode !== 'solo');
      } else renderW();
    }
  };
  w.isOpen = function () { return !!el('worship') && !el('worship').hidden; };

  function startLeader(b) {
    if (b && PC.team && PC.team.loggedIn && PC.team.loggedIn() && !PC.team.can('lead')) { PC.toast('인도자로 시작은 인도자·관리자만 할 수 있어요 — 혼자 보기로 시작해요', 'err', 2600); b = false; }
    w.leader = !!b; w.started = true; w.immersive = false;
    try { PC.state.settings.wLastMode = b ? 'leader' : 'solo'; PC.saveState(); } catch (e) { }
    el('wStart').hidden = true;
    applyView(); connect(); renderW(); broadcast();
    if (cfg().wKeepAwake) PC.plat.keepAwake(true);
    pushWorshipHistory();
  }
  function setLeaderMode(b) {
    if (b && PC.team && PC.team.loggedIn && PC.team.loggedIn() && !PC.team.can('lead')) { PC.toast('인도 모드는 인도자·관리자만 쓸 수 있어요', 'err'); b = false; }
    w.leader = !!b;
    if (w.leader) { connect(); }
    else { if (w.cueTimer) { clearTimeout(w.cueTimer); w.cueTimer = null; } }
    applyView(); renderW(); broadcast();
  }
  function startMirror() {
    const ct = PC.findConti(w.contiId);
    el('wBadge').textContent = '인도 중 · 미러링'; el('wBadge').className = 'w-badge';
    applyView(); connect(); renderW();
    const ch = connect(); if (ch) try { ch.postMessage({ type: 'hello' }); } catch (e) { }
    /* localStorage 보조 폴링 (BroadcastChannel 이 막힌 환경) */
    w._poll = setInterval(() => {
      try { const raw = localStorage.getItem('pc_worship_state'); if (!raw) return; const o = JSON.parse(raw); if (!o || !o.st || o.st.contiId !== w.contiId) return; if (u.now() - o.ts < 60000) applyState(o.st); } catch (e) { }
    }, 700);
  }
  function connect() {
    if (w.ch) return w.ch;
    try {
      w.ch = new BroadcastChannel('praise-conti-worship-v1');
      w.ch.onmessage = ev => {
        const m = ev.data || {};
        if (m.type === 'state' && w.mirror) { applyState(m.st); }
        else if (m.type === 'hello' && w.leader) { broadcast(); }
        else if (m.type === 'end' && w.mirror) { ended(); }
      };
    } catch (e) { w.ch = null; }
    return w.ch;
  }
  function ended() {
    el('wEnded').hidden = false;
    if (w._poll) { clearInterval(w._poll); w._poll = null; }
    metro.stop(); w.metroOn = false;
  }
  function snapshot() {
    return {
      contiId: w.contiId, songIdx: w.songIdx, slotIdx: w.slotIdx, override: w.override || null,
      cue: w.cue, msg: w.msg, repeat: !!w.repeatPending,
      seq: w.seq.map(s => s.map(x => ({ label: x.label, runtime: !!x.runtime }))), ts: u.now()
    };
  }
  function broadcast() {
    if (!w.leader || w.mirror) return;
    const st = snapshot();
    if (w.ch) { try { w.ch.postMessage({ type: 'state', st }); } catch (e) { } }
    try { localStorage.setItem('pc_worship_state', JSON.stringify({ st, ts: Date.now() })); } catch (e) { }
  }
  function applyState(st) {
    if (!st || st.contiId !== w.contiId) return;
    w.songIdx = Math.min(st.songIdx || 0, Math.max(0, w.seq.length - 1));
    if (st.seq && st.seq.length === w.seq.length) w.seq = st.seq.map(s => s.map(x => ({ label: x.label, runtime: !!x.runtime })));
    w.slotIdx = Math.min(st.slotIdx || 0, Math.max(0, curSlots().length - 1));
    w.override = st.override || null;
    w.cue = st.cue || null; w.msg = st.msg || null; w.repeatPending = !!st.repeat;
    renderW();
  }
  function commit() { renderW(); broadcast(); }

  /* 화면 설정 반영 */
  function applyView() {
    const root = el('worship'); const c = cfg();
    root.classList.toggle('white-surround', !!c.wWhiteSurround);
    root.classList.toggle('lane-bottom', !c.wLaneTop);
    root.classList.toggle('mirror', w.mirror);
    /* 혼자 보기: 인도자 전용 2줄을 숨겨 악보를 넓게 */
    root.classList.toggle('solo', !!(w.started && !w.leader && !w.mirror));
    /* 몰입형 전체화면: 상단 헤더·전개 띠·하단 제어 바를 숨김 */
    root.classList.toggle('immersive', !!(w.started && w.immersive && !w.mirror));
  }

  /* ── 몰입형 전체화면 (악보를 한 번 탭하면 토글) ── */
  function showImmHint(on) {
    const hint = el('wImmHint'); if (!hint) return;
    if (w._immTimer) { clearTimeout(w._immTimer); w._immTimer = null; }
    if (!on) { hint.hidden = true; return; }
    hint.hidden = false;
    w._immTimer = setTimeout(function () { hint.hidden = true; w._immTimer = null; }, 2200);
  }
  function toggleImmersive(force) {
    if (!w.isOpen() || !w.started || w.mirror) return;
    const next = (force === undefined) ? !w.immersive : !!force;
    if (next === w.immersive) return;
    w.immersive = next;
    applyView();
    PC.plat.setImmersive(next);
    showImmHint(next);
  }
  PC.toggleWorshipImmersive = toggleImmersive;

  /* ── 좌우 스와이프 ── */
  function swipeTip(text, dir) {
    const tip = el('wSwipeTip');
    if (tip) {
      tip.textContent = text; tip.hidden = false;
      if (swipeTip._t) clearTimeout(swipeTip._t);
      swipeTip._t = setTimeout(function () { tip.hidden = true; }, 1400);
    }
    const sh = el('wSheets');
    if (sh) {
      sh.classList.remove('slide-left', 'slide-right');
      try { void sh.offsetWidth; } catch (e) { }
      sh.classList.add(dir < 0 ? 'slide-left' : 'slide-right');
      setTimeout(function () { sh.classList.remove('slide-left', 'slide-right'); }, 280);
    }
  }
  function prevSong() {
    if (w.songIdx > 0) { w.songIdx--; w.slotIdx = 0; w.override = null; commit(); return true; }
    PC.toast('첫 번째 곡이에요'); return false;
  }
  function swipeGo(dir) {
    const mode = cfg().wSwipe || 'song';
    if (mode === 'off') return;
    const ct = PC.findConti(w.contiId); const n = ct ? ct.items.length : 0;
    if (mode === 'part') {
      if (dir < 0) nextPart(); else prevPart();
      const s = curSong();
      swipeTip((dir < 0 ? '다음 파트 ▸ ' : '◂ 이전 파트 ') + (s ? M.dispLabel(curSlot().label, s, s.notation || PC.state.settings.notation) : ''), dir);
      return;
    }
    let moved;
    if (dir < 0) moved = nextSong(); else moved = prevSong();
    if (moved) {
      const s = curSong();
      swipeTip((dir < 0 ? '▶ ' : '◀ ') + (w.songIdx + 1) + '/' + n + ' ' + (s ? s.title : ''), dir);
    }
  }
  /* 스와이프·탭 제스처 처리 (악보 화면) */
  let gesture = null;
  function onStagePointerDown(e) {
    if (!w.isOpen() || !w.started || w.mirror) return;
    if (PC.modal.open) return;
    if (e.target && e.target.closest && e.target.closest('button')) return;
    if (gesture) { gesture.multi = true; return; }
    gesture = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), max: 0, multi: false };
  }
  function onWindowPointerMove(e) {
    if (!gesture || e.pointerId !== gesture.id) return;
    const d = Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y);
    if (d > gesture.max) gesture.max = d;
  }
  function endGesture(e, cancelled) {
    if (!gesture || e.pointerId !== gesture.id) return;
    const g = gesture; gesture = null;
    if (cancelled || g.multi) return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    const adx = Math.abs(dx), ady = Math.abs(dy);
    const dt = performance.now() - g.t;
    /* 가벼운 한 번 탭(이동 < 10px, 짧은 터치) → 몰입형 전체화면 토글 */
    if (adx < 10 && ady < 10 && g.max < 12 && dt < 450) { toggleImmersive(); return; }
    if (cfg().wSwipe === 'off') return;
    /* 세로 스크롤(45° 이상)·핀치·긴 드래그는 무시 */
    if (adx < 56 || adx < ady * 1.25 || g.max > adx * 1.6) return;
    swipeGo(dx < 0 ? -1 : 1);
  }
  function bindGestures() {
    const stageEl = el('wStage'); if (!stageEl) return;
    stageEl.addEventListener('pointerdown', onStagePointerDown, { passive: true });
    window.addEventListener('pointermove', onWindowPointerMove, { passive: true });
    window.addEventListener('pointerup', function (e) { endGesture(e, false); }, { passive: true });
    window.addEventListener('pointercancel', function (e) { endGesture(e, true); }, { passive: true });
  }

  /* 렌더 */
  function renderW() {
    if (!w.isOpen()) return;
    const ct = PC.findConti(w.contiId); if (!ct) return;
    const c = cfg();
    applyView();
    const song = curSong(); const item = curItem();
    const n = ct.items.length;
    el('wPos').textContent = (w.songIdx + 1) + '/' + n;
    if (song) {
      const key = item ? PC.contiKey(item, song) : song.key;
      el('wSongTitle').textContent = song.title;
      el('wKey').textContent = key;
      /* 다음 곡 */
      const ni = w.songIdx + 1 < n ? ct.items[w.songIdx + 1] : null;
      if (ni) { const ns = PC.findSong(ni.songId); el('wNext').textContent = '다음 · ' + (ns ? ns.title : '') + ' (' + (ns ? PC.contiKey(ni, ns) : '') + ')'; }
      else el('wNext').textContent = '마지막 곡이에요';
      /* 배지 */
      const badge = el('wBadge');
      if (w.leader) { badge.textContent = '인도 중'; badge.className = 'w-badge'; }
      else if (w.mirror) { badge.textContent = '인도 중 · 미러링'; badge.className = 'w-badge'; }
      else { badge.textContent = '혼자 보기'; badge.className = 'w-badge solo'; }
      /* 혼자 보기 · 전체화면 클래스 */
      const rootW = el('worship');
      rootW.classList.toggle('solo', !!(w.started && !w.leader && !w.mirror));
      rootW.classList.toggle('immersive', !!(w.started && w.immersive && !w.mirror));
      /* 전개 띠 */
      const notation = song.notation || PC.state.settings.notation;
      el('wLane').innerHTML = curSlots().map((sl, i) =>
        '<button type="button" class="w-chip' + (i === w.slotIdx ? ' on' : '') + (sl.runtime ? ' runtime' : '') + '" data-wslot="' + i + '" style="--pc:' + M.partColor(sl.label, song) + '">' + u.esc(M.dispLabel(sl.label, song, notation)) + '</button>'
      ).join('');
      $$('#wLane .w-chip').forEach(b => b.onclick = () => { if (w.mirror) return; w.slotIdx = +b.dataset.wslot; w.override = null; commit(); });
      /* 악보 */
      renderSheet(song);
    } else {
      el('wLane').innerHTML = ''; el('wSheets').innerHTML = '<div class="empty" style="color:#b9bedc;padding:40px 16px">이 콘티에 곡이 없어요</div>';
      el('wSongTitle').textContent = ct.title; el('wKey').textContent = '';
    }
    /* 지시 배지 */
    const cueEl = el('wCue');
    if (w.cue && CUES[w.cue]) { cueEl.textContent = CUES[w.cue]; cueEl.hidden = false; } else cueEl.hidden = true;
    $$('.w-cuebtn').forEach(b => b.classList.toggle('on', b.dataset.cue === w.cue));
    /* 메모 */
    const msgEl = el('wMsg');
    if (w.msg) { msgEl.textContent = '💬 ' + w.msg; msgEl.hidden = false; } else msgEl.hidden = true;
    el('wRepeat').hidden = !w.repeatPending;
    el('wRepeatBtn').classList.toggle('on', w.repeatPending);
    /* 메트로놈 바 */
    el('wMetro').hidden = !w.metroOn;
    if (w.metroOn) { el('wMetroBpm').textContent = '♩ ' + w.metroBpm; el('wMetroBeats').value = String(w.metroBeats); }
  }

  function renderSheet(song) {
    const c = cfg(); const host = el('wSheets');
    if (!song.sheets.length) {
      host.innerHTML = '<div style="padding:26px 16px;text-align:center;color:' + (c.wWhiteSurround ? '#6b7086' : '#b9bedc') + ';font-size:14px">' +
        '<div style="font-size:34px">🎼</div><b>' + u.esc(song.title) + '</b><br>악보 사진이 없는 곡이에요.<br>' + (song.code ? '<pre style="text-align:left;white-space:pre-wrap;margin-top:10px;font-size:13px;color:#4a4f68">' + u.esc(M.transposeText(song.code, song.key, song.nyKey || song.newKey || song.key)) + '</pre>' : '') + '</div>';
      return;
    }
    const si = curSheet(); const part = slotPart(curSlot().label);
    host.innerHTML = PC.sheetWrapHtml(song, si, { pins: !!c.wShowParts, hotPart: part });
    PC.mountSheets(host, song, { mode: 'worship' });
    if (!c.wShowNotes) { const cv = $('canvas.ink', host); if (cv) cv.style.display = 'none'; }
    /* 인도자 노트 한 줄 */
    const old = $('#wNoteStrip'); if (old) old.remove();
    if (c.wShowNotes && (song.notes || []).length) {
      const notes = song.notes.filter(x => x.tab === 'leader').concat(song.notes.filter(x => x.tab === 'share')).slice(0, 2).map(x => (x.tab === 'leader' ? '🎯 ' : '💬 ') + x.text).join('   ·   ');
      if (notes) { const div = document.createElement('div'); div.id = 'wNoteStrip'; div.textContent = notes; div.style.cssText = 'position:absolute;left:8px;right:8px;bottom:6px;background:rgba(20,22,40,.86);color:#fff;font-size:12.5px;padding:6px 10px;border-radius:10px;z-index:4;pointer-events:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis'; el('wStage').appendChild(div); }
    }
  }

  /* 네비게이션 */
  function nextSong() { const n = w.seq.length; if (w.songIdx + 1 < n) { w.songIdx++; w.slotIdx = 0; w.override = null; commit(); return true; } PC.toast('마지막 곡이에요'); return false; }
  function prevSongSlot() { if (w.songIdx > 0) { w.songIdx--; w.slotIdx = Math.max(0, curSlots().length - 1); w.override = null; commit(); } }
  function nextPart() {
    if (w.repeatPending) { w.repeatPending = false; commit(); return; }
    const slots = curSlots();
    if (w.slotIdx + 1 < slots.length) { w.slotIdx++; w.override = null; commit(); }
    else nextSong();
  }
  function prevPart() { if (w.slotIdx > 0) { w.slotIdx--; w.override = null; commit(); } else prevSongSlot(); }
  function nextPage() {
    const song = curSong(); const n = song ? song.sheets.length : 0; const cs = curSheet();
    if (n > 1 && cs + 1 < n) { w.override = { songIdx: w.songIdx, sheet: cs + 1 }; commit(); }
    else nextSong();
  }
  function prevPage() {
    if (w.override && w.override.songIdx === w.songIdx) { if (w.override.sheet > 0) { w.override = { songIdx: w.songIdx, sheet: w.override.sheet - 1 }; commit(); return; } w.override = null; }
    const song = curSong(); const n = song ? song.sheets.length : 0;
    const cs = curSheet();
    if (n > 1 && cs > 0) { w.override = { songIdx: w.songIdx, sheet: cs - 1 }; commit(); return; }
    prevSongSlot();
  }
  function step(dir) {
    const unit = cfg().pedalUnit;
    if (unit === 'page') { dir > 0 ? nextPage() : prevPage(); } else { dir > 0 ? nextPart() : prevPart(); }
  }

  function toggleCue(kind) {
    if (w.cue === kind) { w.cue = null; } else { w.cue = kind; }
    if (w.cueTimer) { clearTimeout(w.cueTimer); w.cueTimer = null; }
    if (w.cue && cfg().cueAutoClear) { w.cueTimer = setTimeout(() => { w.cue = null; w.cueTimer = null; commit(); }, 5000); }
    commit();
  }
  async function memoModal() {
    const v = await PC.prompt('💬 즉석 메모 (함께 보는 화면에 크게 떠요)', '', '예) 마지막 후렴 한 번 더!');
    if (v == null) return;
    w.msg = v.trim() || null;
    if (w.msgTimer) clearTimeout(w.msgTimer);
    if (w.msg) w.msgTimer = setTimeout(() => { w.msg = null; w.msgTimer = null; commit(); }, 8000);
    commit();
  }
  function interlude() {
    const slots = curSlots();
    slots.splice(w.slotIdx + 1, 0, { label: '간주', runtime: true });
    w.slotIdx++; w.override = null; commit(); PC.toast('간주를 넣었어요');
  }
  function toggleRepeat() { w.repeatPending = !w.repeatPending; commit(); }

  /* 메트로놈 토글 */
  function metroToggle() {
    if (w.metroOn) { metro.stop(); w.metroOn = false; renderW(); return; }
    const song = curSong(); w.metroBpm = (song && song.bpm) || 72; w.metroBeats = w.metroBeats || 4;
    const ok = metro.start(w.metroBpm, w.metroBeats, (beat, accent) => {
      const dot = el('wMetroDot'); if (dot) { dot.classList.add('beat'); dot.style.background = accent ? '#f6a623' : '#3b6fd8'; setTimeout(() => { dot.classList.remove('beat'); dot.style.background = ''; }, 90); }
    });
    w.metroOn = !!ok; renderW();
  }

  /* 예배 모드 설정 시트 */
  function openWSheet() {
    if (!w.started || w.mirror) return;
    const c = cfg(); const song = curSong(); const item = curItem();
    const key = song ? (item ? PC.contiKey(item, song) : song.key) : '';
    const html = '<div class="m-head"><h2>⚙️ 예배 모드 설정</h2><button type="button" class="m-x" data-close>✕</button></div>' +
      '<p class="small muted" style="margin:0 0 8px">함께 보기 · ' + (w.leader ? '지금은 인도자로 보는 중이에요.' : '지금은 혼자 보는 중이에요.') + '</p>' +
      '<p class="small muted" style="margin:2px 0 6px"><b>보기 모드</b> <span style="font-weight:500">— 혼자 보기는 인도자 버튼을 숨기고 악보를 넓게 보여 줘요</span></p>' +
      '<div class="grid2" style="margin-bottom:10px"><button type="button" class="pill' + (w.leader ? ' on' : '') + '" id="wsModeLeader">🎤 인도자 모드</button><button type="button" class="pill' + (!w.leader ? ' on' : '') + '" id="wsModeSolo">🎧 혼자 보기</button></div>' +
      (song ? '<label class="fld"><span>🎹 이 곡 키 바꾸기 (지금 ' + u.esc(key) + ')</span><select id="wsKey">' + M.KEYS.map(k => '<option' + (k === key ? ' selected' : '') + '>' + k + '</option>').join('') + '</select></label>' : '') +
      '<p class="small muted" style="margin:10px 0 6px"><b>악보 화면</b></p>' +
      '<label class="switch-row"><span class="grow">파트 표시<small class="sub2">악보 위 파트 핀 (현재 파트 강조)</small></span><input type="checkbox" id="wsParts"' + (c.wShowParts ? ' checked' : '') + '></label>' +
      '<label class="switch-row"><span class="grow">필기 · 노트<small class="sub2">그린 필기와 메모 보이기</small></span><input type="checkbox" id="wsNotes"' + (c.wShowNotes ? ' checked' : '') + '></label>' +
      '<label class="switch-row"><span class="grow">전개 띠를 위에<small class="sub2">끄면 전개 띠가 악보 아래로</small></span><input type="checkbox" id="wsLaneTop"' + (c.wLaneTop ? ' checked' : '') + '></label>' +
      '<label class="switch-row"><span class="grow">악보 둘레를 흰색으로<small class="sub2">어두운 배경 대신 밝은 여백</small></span><input type="checkbox" id="wsWhite"' + (c.wWhiteSurround ? ' checked' : '') + '></label>' +
      '<label class="switch-row"><span class="grow">지시 배지 5초 자동 유지<small class="sub2">끄면 다시 누를 때까지 떠 있어요</small></span><input type="checkbox" id="wsCueAuto"' + (c.cueAutoClear ? ' checked' : '') + '></label>' +
      '<label class="switch-row"><span class="grow">화면 꺼짐 방지<small class="sub2">예배 모드 동안 화면을 켜 둬요 (지원 기기)</small></span><input type="checkbox" id="wsAwake"' + (c.wKeepAwake ? ' checked' : '') + '></label>' +
      '<p class="small muted" style="margin:10px 0 6px"><b>페달 · 화살표 키로 넘길 때</b></p>' +
      '<div class="grid2" style="margin-bottom:8px"><button type="button" class="pill' + (c.pedalUnit === 'page' ? ' on' : '') + '" id="wsUnitPage">페이지 단위</button>' +
      '<button type="button" class="pill' + (c.pedalUnit === 'part' ? ' on' : '') + '" id="wsUnitPart">파트 단위</button></div>' +
      '<p class="small muted" style="margin:10px 0 6px"><b>손가락 좌우 스와이프</b></p>' +
      '<div class="grid3" style="margin-bottom:8px"><button type="button" class="pill' + ((c.wSwipe || 'song') === 'song' ? ' on' : '') + '" id="wsSwipeSong">다음 곡/이전 곡</button>' +
      '<button type="button" class="pill' + (c.wSwipe === 'part' ? ' on' : '') + '" id="wsSwipePart">다음 파트/이전 파트</button>' +
      '<button type="button" class="pill' + (c.wSwipe === 'off' ? ' on' : '') + '" id="wsSwipeOff">끄기</button></div>' +
      '<p class="fine" style="margin:0">키보드: ←/→ · PageUp/PageDown · Space(다음) · 블루투스 페달(PageUp/PageDown)도 같은 동작이에요. 악보를 가볍게 한 번 탭하면 전체화면으로 크게 보고, 다시 탭하면 돌아와요(전체화면에서도 스와이프·페달 그대로).</p>';
    PC.modal.show(html, { onMount(m) {
      const save = () => { PC.saveState(); applyView(); renderW(); };
      const bindSw = (id, key) => { const e = $('#' + id, m); e.onchange = () => { cfg()[key] = e.checked; save(); if (key === 'wKeepAwake') PC.plat.keepAwake(e.checked && w.started); }; };
      bindSw('wsParts', 'wShowParts'); bindSw('wsNotes', 'wShowNotes'); bindSw('wsLaneTop', 'wLaneTop'); bindSw('wsWhite', 'wWhiteSurround'); bindSw('wsCueAuto', 'cueAutoClear'); bindSw('wsAwake', 'wKeepAwake');
      const ksel = $('#wsKey', m);
      if (ksel) ksel.onchange = () => {
        const it = curItem(); const s = curSong(); if (!it || !s) return;
        const base = s.newKey || s.key; it.key = (ksel.value === base) ? '' : ksel.value; PC.touch(PC.findConti(w.contiId)); PC.saveState(); commit();
      };
      $('#wsUnitPage', m).onclick = () => { cfg().pedalUnit = 'page'; save(); PC.modal.close(); openWSheet(); };
      $('#wsUnitPart', m).onclick = () => { cfg().pedalUnit = 'part'; save(); PC.modal.close(); openWSheet(); };
      $('#wsModeLeader', m).onclick = () => { if (!w.leader) setLeaderMode(true); PC.modal.close(); openWSheet(); };
      $('#wsModeSolo', m).onclick = () => { if (w.leader) setLeaderMode(false); PC.modal.close(); openWSheet(); };
      const sw = (k) => () => { cfg().wSwipe = k; save(); PC.modal.close(); openWSheet(); };
      $('#wsSwipeSong', m).onclick = sw('song'); $('#wsSwipePart', m).onclick = sw('part'); $('#wsSwipeOff', m).onclick = sw('off');
    } });
  }

  /* QR · 링크 공유 */
  function openWShare() {
    const ct = PC.findConti(w.contiId); if (!ct) return;
    const snap = PC.snapshotUrl(ct); /* file://(APK) 에서는 '' — 닫힌 file:// 주소를 만들지 않는다 */
    const mirrorUrl = location.href.split('#')[0] + '#/worship/' + ct.id + '/m';
    const isApk = PC.plat.isApk;
    if (!snap || location.protocol === 'file:') {
      const code = PC.contiCode(ct);
      PC.openQrModal({
        title: '📱 콘티 코드 QR · 공유',
        sub: 'QR(또는 코드)을 다른 기기의 찬양콘티 앱 → 보관함 → 🔑 코드로 콘티 불러오기에 붙여넣으면 이 콘티가 열려요(곡·키·송폼·묵상).',
        url: code,
        note: '실시간으로 같이 넘어가는 건 <b>같은 기기·같은 브라우저의 다른 창(탭)</b>끼리만 돼요(서버 없음). 다른 기기에는 <b>콘티 파일(.pconti)</b>·<b>이미지 카드</b>·<b>텍스트</b>를 보내 주세요.',
        shareText: PC.contiShareText(ct)
      });
      return;
    }
    PC.openQrModal({
      title: '📱 예배 모드 화면 공유 · QR',
      sub: 'QR에는 이 콘티 스냅샷(곡·키·송폼·묵상)이 담겨요. 다른 기기에서 찍으면 그 순간의 콘티를 열어 볼 수 있어요.',
      url: snap,
      note: '실시간으로 같이 넘어가는 건 <b>같은 기기·같은 브라우저의 다른 창(탭)</b>끼리만 돼요(서버 없음). 다른 기기에는 콘티의 <b>이미지 카드</b>나 <b>텍스트</b>를 보내 주세요.' + (isApk ? '' : '<br><button type="button" class="btn sm ghost" id="wsMirrorOpen" style="margin-top:6px">🪟 미러링 창 열기 (같은 기기)</button>'),
      shareText: PC.contiShareText(ct),
      onMount: null
    });
    if (!isApk) setTimeout(() => { const b = $('#wsMirrorOpen'); if (b) b.onclick = () => { window.open(mirrorUrl, '_blank'); }; }, 30);
  }

  /* 닫기 */
  w.close = function (fromPop) {
    if (!w.isOpen()) return;
    if (w.leader) { if (w.ch) { try { w.ch.postMessage({ type: 'end' }); } catch (e) { } } }
    metro.stop(); w.metroOn = false; PC.plat.keepAwake(false);
    w.immersive = false; PC.plat.setImmersive(false);
    if (w._immTimer) { clearTimeout(w._immTimer); w._immTimer = null; }
    if (el('wImmHint')) el('wImmHint').hidden = true;
    if (el('wSwipeTip')) el('wSwipeTip').hidden = true;
    if (w.cueTimer) clearTimeout(w.cueTimer); if (w.msgTimer) clearTimeout(w.msgTimer);
    if (w._poll) { clearInterval(w._poll); w._poll = null; }
    gesture = null;
    el('worship').hidden = true; el('wStart').hidden = true; el('wEnded').hidden = true;
    w.active = false; w.started = false; w.leader = false;
    applyView();
    const wasMirror = w.mirror;
    if (!fromPop) { if (w._pushed) { w._pushed = false; PC.hist.back(); } }
    w._pushed = false; w._token = 0; w.mirror = false;
    if (wasMirror) { if (location.hash.indexOf('#/worship') === 0) PC.ui.go('home'); }
    else { renderW(); }
  };

  /* ── 이벤트 연결 (한 번만) ── */
  let bound = false;
  function bindOnce() {
    if (bound) return; bound = true;
    bindGestures();
    el('wStartLeader').onclick = () => startLeader(true);
    el('wStartSolo').onclick = () => startLeader(false);
    const hideChk = el('wGuideHide');
    if (hideChk) hideChk.onchange = function () {
      PC.state.settings.wGuideHide = !!hideChk.checked; PC.saveState();
      if (hideChk.checked) PC.toast('다음부터는 마지막에 고른 모드로 바로 시작해요');
    };
    el('wClose').onclick = () => w.close(false);
    el('wPrev').onclick = () => step(-1);
    el('wNextPart').onclick = () => nextPart();
    el('wNextSong').onclick = () => nextSong();
    $$('.w-cuebtn').forEach(b => b.onclick = () => toggleCue(b.dataset.cue));
    el('wRepeatBtn').onclick = () => toggleRepeat();
    el('wInterludeBtn').onclick = () => interlude();
    el('wMemoBtn').onclick = () => memoModal();
    el('wGearBtn').onclick = () => openWSheet();
    el('wQrBtn').onclick = () => openWShare();
    el('wMetroBtn').onclick = () => metroToggle();
    el('wMetroMinus').onclick = () => { w.metroBpm = Math.max(40, w.metroBpm - 1); metro.setBpm(w.metroBpm, w.metroBeats); renderW(); };
    el('wMetroPlus').onclick = () => { w.metroBpm = Math.min(220, w.metroBpm + 1); metro.setBpm(w.metroBpm, w.metroBeats); renderW(); };
    el('wMetroBeats').onchange = () => { w.metroBeats = +el('wMetroBeats').value || 4; metro.setBpm(w.metroBpm, w.metroBeats); };
    document.addEventListener('keydown', function (e) {
      if (!w.isOpen() || !w.started || w.mirror || w.leader === undefined) return;
      const t = e.target; if (t && /INPUT|TEXTAREA|SELECT/.test(t.tagName || '')) return;
      if (PC.modal.open) return;
      const k = e.key;
      if (k === 'ArrowRight') { e.preventDefault(); step(1); }
      else if (k === 'ArrowLeft') { e.preventDefault(); step(-1); }
      else if (k === 'PageDown') { e.preventDefault(); step(1); }
      else if (k === 'PageUp') { e.preventDefault(); step(-1); }
      else if (k === ' ' || k === 'Spacebar') { e.preventDefault(); step(1); }
    });
  }
  document.addEventListener('DOMContentLoaded', bindOnce);
  if (document.readyState !== 'loading') bindOnce();
})();
