/* ══════════════════════════════════════════════════════════════
   🎵 찬양콘티 — worship.js (v2.0.1)
   메트로놈(Web Audio) · 예배 모드(전체 화면) · 지시 배지 · 한 번 더/간주/메모 · 페달 키 · BroadcastChannel 미러링 · Wake Lock · QR
   v2.0.1: 전체화면 꽉 채우기(흰 배경 · 100dvh · safe-area) · 구글 시트 live:<참여코드> 크로스-기기 실시간 따라가기(인도자 push / 팀원 poll)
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
    immersive: false, _immTimer: null,
    /* v2.0.1: 크로스-기기 실시간 따라가기 (live:<콘티 joinCode> 채널) */
    follow: false, _liveDeb: null, _livePushing: false, _liveQueued: null, _liveTimer: null, _liveToken: 0,
    _liveLastTs: 0, _liveRev: null, _liveStatus: '', _hbTimer: null, _followTipT: null
  };
  PC.worshipState = w;
  const LIVE_KEY_PREFIX = 'live:';
  const LIVE_PUSH_DEBOUNCE_MS = 350;     /* 인도자 변경 → 350ms 디바운스로 묶어 push */
  const LIVE_POLL_MS = 2000;             /* 팀원 화면: ~2초 간격 폴링 (응답 시간 위에 +0~300ms) */
  const LIVE_HEARTBEAT_MS = 8000;        /* 인도자: 예배 모드가 열려 있는 동안 8초마다 살아 있음 표시 */
  const LIVE_FRESH_MS = 25000;           /* 이보다 오래된 live 상태는 지난 예배 기록으로 보고 건너뜀 */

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
    w.follow = false; w._liveLastTs = 0; w._liveRev = null; w._liveStatus = ''; w._livePushing = false; w._liveQueued = null;
    stopFollow(); stopHeartbeat();
    if (w._liveDeb) { clearTimeout(w._liveDeb); w._liveDeb = null; }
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
    /* v2.0.1: 인도자는 live:<joinCode> 로 push(하트비트 포함) · 팀원/혼자 보기는 📡 인도자 따라가기 시작 */
    if (w.leader) { w.follow = false; stopFollow(); startHeartbeat(); }
    else { stopHeartbeat(); startFollowIfNeeded(); }
    updateFollowUi();
    if (cfg().wKeepAwake) PC.plat.keepAwake(true);
    pushWorshipHistory();
  }
  function setLeaderMode(b) {
    if (b && PC.team && PC.team.loggedIn && PC.team.loggedIn() && !PC.team.can('lead')) { PC.toast('인도 모드는 인도자·관리자만 쓸 수 있어요', 'err'); b = false; }
    w.leader = !!b;
    if (w.leader) { connect(); stopFollow(); w.follow = false; startHeartbeat(); }
    else { if (w.cueTimer) { clearTimeout(w.cueTimer); w.cueTimer = null; } stopHeartbeat(); startFollowIfNeeded(); }
    applyView(); renderW(); broadcast(); updateFollowUi();
  }
  function startMirror() {
    const ct = PC.findConti(w.contiId);
    el('wBadge').textContent = '인도 중 · 미러링'; el('wBadge').className = 'w-badge';
    w.follow = false; stopFollow(); updateFollowUi();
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
    scheduleLivePush();   /* v2.0.1: 다른 기기(팀원)도 따라오게 live:<joinCode> 로 350ms 디바운스 push */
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

  /* ══════════ v2.0.1: 구글 시트(/exec) live:<콘티 joinCode> — 무료 크로스-기기 실시간 예배 모드 연동 ══════════
     · 인도자(leader): 곡·파트·사인·메모가 바뀔 때마다 350ms 디바운스로 작은 상태(암호화 AES-GCM)를 push (8초마다 하트비트)
     · 팀원(viewer): '📡 인도자 따라가기' 가 켜져 있으면 ~2초 간격으로 가볍게 폴링 → 인도자가 바꿔곡·사인을 따라감
     · 화면이 백그라운드로 가면 폴링을 멈춰 배터리를 아끼고, 돌아오면 바로 다시 확인한다.
     · 채널 암호 = 콘티 참여코드 (code:<참여코드>·team:<팀코드> 와 같은 방식 — 코드를 아는 팀원만 읽을 수 있음) */
  function contiJoinCode() { const ct = PC.findConti(w.contiId); return ct ? u.normCode(ct.joinCode || '') : ''; }
  function liveKey(code) { return LIVE_KEY_PREFIX + code; }
  function liveAvailable() { return !!(PC.sync && PC.sync.kvGet && PC.sync.kvPush); }
  function livePayload() {
    return {
      v: 1, type: 'pclive', contiId: w.contiId, joinCode: contiJoinCode(),
      songIdx: w.songIdx, slotIdx: w.slotIdx, override: w.override || null,
      cue: w.cue || null, msg: w.msg || null, repeat: !!w.repeatPending,
      seq: w.seq.map(s => s.map(x => ({ label: x.label, runtime: !!x.runtime }))),
      ended: false, ts: u.now()
    };
  }
  function scheduleLivePush() {
    if (!w.leader || w.mirror || !w.started) return;
    if (!contiJoinCode() || !liveAvailable()) return;
    if (w._liveDeb) clearTimeout(w._liveDeb);
    w._liveDeb = setTimeout(function () { w._liveDeb = null; queueLivePush(null); }, LIVE_PUSH_DEBOUNCE_MS);
  }
  async function queueLivePush(payload) {
    const isEnd = !!(payload && payload.ended);
    if (w.mirror) return;
    if (!w.leader && !isEnd) return;   /* 닫을 때 보내는 'ended' 알림은 리더를 내린 뒤에도 보낸다 */
    if (w._livePushing) { w._liveQueued = payload || true; return; }
    const code = contiJoinCode(); if (!code || !liveAvailable()) return;
    w._livePushing = true;
    const p = payload || livePayload();
    try {
      await PC.sync.kvPush(liveKey(code), code, p, { force: true, ms: 12000 });
      w._liveStatus = 'ok'; w._liveSentAt = u.now();
    } catch (e) { w._liveStatus = 'err'; }
    w._livePushing = false;
    if (w._liveQueued) { const q = w._liveQueued; w._liveQueued = null; queueLivePush(q === true ? null : q); }
    updateFollowUi();
  }
  function startHeartbeat() {
    stopHeartbeat();
    if (!w.leader || w.mirror || !liveAvailable()) return;
    w._hbTimer = setInterval(function () {
      if (!w.isOpen() || !w.leader || !w.started || document.hidden) return;
      queueLivePush(null);
    }, LIVE_HEARTBEAT_MS);
  }
  function stopHeartbeat() { if (w._hbTimer) { clearInterval(w._hbTimer); w._hbTimer = null; } }
  function followAvailable() { return !!(w.started && !w.leader && !w.mirror && contiJoinCode() && liveAvailable()); }
  function startFollowIfNeeded() {
    if (!followAvailable() || cfg().wFollow === false) { w.follow = false; stopFollow(); updateFollowUi(); return; }
    w.follow = true; w._liveLastTs = 0; w._liveRev = null; w._liveStatus = 'polling';
    scheduleFollowPoll(300);
    updateFollowUi();
  }
  function startFollow(silent) {
    if (!followAvailable()) { if (!silent) PC.toast('이 콘티에는 참여코드가 없어 따라갈 수 없어요', 'err'); return false; }
    w.follow = true; w._liveLastTs = 0; w._liveRev = null; w._liveStatus = 'polling';
    scheduleFollowPoll(120);
    updateFollowUi();
    return true;
  }
  function stopFollow() {
    w._liveToken++;
    if (w._liveTimer) { clearTimeout(w._liveTimer); w._liveTimer = null; }
  }
  function scheduleFollowPoll(ms) {
    if (w._liveTimer) clearTimeout(w._liveTimer);
    const token = ++w._liveToken;
    w._liveTimer = setTimeout(function () { w._liveTimer = null; followPoll(token); }, ms);
  }
  async function followPoll(token) {
    if (token !== w._liveToken || !w.follow || !w.isOpen() || !w.started || w.leader || w.mirror) return;
    if (document.hidden) return;   /* 백그라운드: 폴링 일시 정지 — visibilitychange 에서 다시 시작 */
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { w._liveStatus = 'err'; updateFollowUi(); if (token === w._liveToken && w.follow && w.isOpen()) scheduleFollowPoll(5000); return; }
    const code = contiJoinCode(); if (!code || !liveAvailable()) return;
    let wait = LIVE_POLL_MS;
    try {
      const got = await PC.sync.kvGet(liveKey(code), code, { ms: 9000 });
      if (token !== w._liveToken || !w.follow || !w.isOpen()) return;
      w._liveStatus = 'ok';
      if (got && got.payload) {
        const p = got.payload;
        const revNow = Number(got.rev || 0);
        const first = (w._liveRev === null);
        const changed = !first && revNow !== w._liveRev;
        w._liveRev = revNow;
        const upd = Number(got.updatedAt || 0);
        const fresh = upd > 0 && Math.abs(Date.now() - upd) < LIVE_FRESH_MS;
        if (p.type === 'pclive' && p.joinCode === code) {
          if (p.ended) { w._liveStatus = 'ended'; }
          else if (fresh || changed) {
            const ts = Number(p.ts || 0);
            if (!w._liveLastTs || ts > w._liveLastTs) { w._liveLastTs = ts; applyLiveState(p); }
          }
        }
      } else if (w._liveStatus === 'ok') w._liveStatus = 'wait';
    } catch (e) {
      w._liveStatus = 'err';
      wait = 4500;
    }
    updateFollowUi();
    if (token === w._liveToken && w.follow && w.isOpen()) scheduleFollowPoll(wait + Math.floor(Math.random() * 300));
  }
  function sameLiveState(p) {
    if ((p.songIdx || 0) !== w.songIdx || (p.slotIdx || 0) !== w.slotIdx) return false;
    if (JSON.stringify(p.override || null) !== JSON.stringify(w.override || null)) return false;
    if ((p.cue || null) !== (w.cue || null)) return false;
    if ((p.msg || null) !== (w.msg || null)) return false;
    if (!!p.repeat !== !!w.repeatPending) return false;
    if (p.seq && p.seq.length === w.seq.length) {
      const mine = w.seq.map(s => s.map(x => ({ label: x.label, runtime: !!x.runtime })));
      if (JSON.stringify(p.seq) !== JSON.stringify(mine)) return false;
    }
    return true;
  }
  function applyLiveState(p) {
    if (!p || p.type !== 'pclive') return false;
    const code = contiJoinCode();
    if (p.joinCode !== code && p.contiId !== w.contiId) return false;
    if (sameLiveState(p)) return false;
    const prevSong = w.songIdx, prevCue = w.cue, prevSlot = w.slotIdx;
    if (p.seq && p.seq.length === w.seq.length) w.seq = p.seq.map(s => s.map(x => ({ label: x.label, runtime: !!x.runtime })));
    w.songIdx = Math.min(Math.max(0, Number(p.songIdx) || 0), Math.max(0, w.seq.length - 1));
    w.slotIdx = Math.min(Math.max(0, Number(p.slotIdx) || 0), Math.max(0, curSlots().length - 1));
    w.override = p.override || null;
    w.cue = p.cue || null; w.msg = p.msg || null; w.repeatPending = !!p.repeat;
    renderW();
    const n = w.seq.length;
    if (w.songIdx !== prevSong) { const s = curSong(); flashFollowTip('📡 인도자 곡 → ' + (w.songIdx + 1) + '/' + n + ' ' + (s ? s.title : '')); }
    else if (w.cue !== prevCue && w.cue && CUES[w.cue]) flashFollowTip('📡 인도자 사인 · ' + CUES[w.cue]);
    else if (w.slotIdx !== prevSlot) { const s = curSong(); flashFollowTip('📡 인도자 파트 · ' + (s ? M.dispLabel(curSlot().label, s, s.notation || PC.state.settings.notation) : '')); }
    return true;
  }
  function flashFollowTip(text) {
    const tip = el('wFollowTip'); if (!tip || !text) return;
    tip.textContent = text; tip.hidden = false;
    if (w._followTipT) clearTimeout(w._followTipT);
    w._followTipT = setTimeout(function () { tip.hidden = true; w._followTipT = null; }, 2200);
  }
  function updateFollowUi() {
    const btn = el('wFollowBtn'); if (!btn) return;
    const can = !!(w.started && !w.leader && !w.mirror && contiJoinCode() && liveAvailable());
    btn.hidden = !can;
    if (!can) return;
    const err = w._liveStatus === 'err';
    btn.className = 'w-followbtn ' + (w.follow ? (err ? 'on err' : 'on') : 'off');
    btn.textContent = w.follow ? ('📡 따라가기 ' + (err ? '⚠' : 'ON')) : '📡 따라가기 OFF';
    btn.title = w.follow
      ? (err ? '구글 시트에 연결하지 못했어요 — 다시 시도하는 중' : '인도자가 바꾸면 약 1~2초 안에 따라가요')
      : '눌러서 인도자 따라가기 켜기 (약 1~2초 간격)';
  }
  function toggleFollow() {
    if (w.leader || w.mirror || !contiJoinCode()) return;
    if (w.follow) {
      w.follow = false; stopFollow();
      try { cfg().wFollow = false; PC.saveState(); } catch (e) { }
      updateFollowUi();
      PC.toast('인도자 따라가기를 껐어요 — 이제 내 화면은 내가 넘겨요');
    } else {
      if (startFollow(false)) {
        try { cfg().wFollow = true; PC.saveState(); } catch (e) { }
        PC.toast('📡 인도자 따라가기 켜짐 — 약 1~2초마다 인도자 화면을 확인해요', 'ok', 2600);
      }
    }
  }

  /* 화면 설정 반영 */
  function applyView() {
    const root = el('worship'); const c = cfg();
    root.classList.toggle('white-surround', !!c.wWhiteSurround);
    root.classList.toggle('lane-bottom', !c.wLaneTop);
    root.classList.toggle('mirror', w.mirror);
    /* 혼자 보기: 인도자 전용 2줄을 숨겨 악보를 넓게 */
    root.classList.toggle('solo', !!(w.started && !w.leader && !w.mirror));
    /* 몰입형 전체화면: 상단 헤더·전개 띠·하단 제어 바를 숨김 */
    const imm = !!(w.started && w.immersive && !w.mirror);
    root.classList.toggle('immersive', imm);
    /* v2.0.1: 전체화면이면 body 도 흰 배경(컷아웃·시스템바 영역까지 흰색) */
    try { document.body.classList.toggle('worship-immersive', imm); } catch (e) { }
    /* v2.0.1: 전체화면 악보 채우기 방식 — fill(꽉 채우기·기본) · cover(세로 꽉 채우기·비율 유지·중앙) · fit(원본 비율) */
    const fit = c.wImmFit || 'fill';
    root.classList.toggle('fit-fill', fit === 'fill');
    root.classList.toggle('fit-cover', fit === 'cover');
    root.classList.toggle('fit-orig', fit === 'fit');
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
    /* v2.0.1: 사인 배지와 메모가 겹치지 않게 — 둘 다 있으면 메모를 배지 아래로 내린다 */
    const stg = el('wStage'); if (stg) stg.classList.toggle('has-cue', !cueEl.hidden);
    el('wRepeat').hidden = !w.repeatPending;
    el('wRepeatBtn').classList.toggle('on', w.repeatPending);
    /* 메트로놈 바 */
    el('wMetro').hidden = !w.metroOn;
    if (w.metroOn) { el('wMetroBpm').textContent = '♩ ' + w.metroBpm; el('wMetroBeats').value = String(w.metroBeats); }
    /* v2.0.1: 전체화면 채우기 토글 라벨 · 인도자 따라가기 버튼 */
    const fb = el('wFitBtn');
    if (fb) { const fit = c.wImmFit || 'fill'; fb.textContent = fit === 'fill' ? '⤡ 원본 비율' : '⤢ 꽉 채우기'; }
    updateFollowUi();
  }

  /* ── v2.0.1: 전체화면 악보 꽉 채우기 ↔ 원본 비율 원탭 토글 ── */
  function toggleImmFit() {
    const c = cfg();
    c.wImmFit = ((c.wImmFit || 'fill') === 'fill') ? 'fit' : 'fill';
    try { PC.saveState(); } catch (e) { }
    applyView(); renderW();
    const fb = el('wFitBtn');
    if (fb) { try { fb.blur(); } catch (e) { } }
  }
  PC.toggleWorshipFit = toggleImmFit;

  function renderSheet(song) {
    const c = cfg(); const host = el('wSheets');
    if (!song.sheets.length) {
      host.innerHTML = '<div style="padding:26px 16px;text-align:center;color:' + (c.wWhiteSurround ? '#6b7086' : '#b9bedc') + ';font-size:14px">' +
        '<div style="font-size:34px">🎼</div><b>' + u.esc(song.title) + '</b><br>악보 사진이 없는 곡이에요.<br>' + (song.code ? '<pre style="text-align:left;white-space:pre-wrap;margin-top:10px;font-size:13px;color:#4a4f68">' + u.esc(M.transposeText(song.code, song.key, song.nyKey || song.newKey || song.key)) + '</pre>' : '') + '</div>';
      return;
    }
    const si = curSheet(); const part = slotPart(curSlot().label);
    host.innerHTML = PC.sheetWrapHtml(song, si, { pins: !!c.wShowParts, hotPart: part });
    /* v2.0.1: 세로 꽉 채우기(비율 유지)에서 악보 원본 비율(aspect-ratio)을 쓴다 */
    const wr0 = host.querySelector('.sheet-wrap');
    if (wr0) { const sh0 = song.sheets[si]; if (sh0 && sh0.w && sh0.h) wr0.style.setProperty('--sheet-ar', sh0.w + ' / ' + sh0.h); }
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
      '<p class="small muted" style="margin:10px 0 6px"><b>전체화면 악보 채우기</b> <span style="font-weight:500">— 기본 꽉 채우기(흰 배경·화면 가득). 전체화면에서 오른쪽 아래 버튼으로도 바로 바꿔요</span></p>' +
      '<div class="grid3" style="margin-bottom:8px"><button type="button" class="pill' + ((c.wImmFit || 'fill') === 'fill' ? ' on' : '') + '" id="wsFitFill">⤢ 꽉 채우기</button>' +
      '<button type="button" class="pill' + (c.wImmFit === 'cover' ? ' on' : '') + '" id="wsFitCover">세로 꽉 채우기</button>' +
      '<button type="button" class="pill' + (c.wImmFit === 'fit' ? ' on' : '') + '" id="wsFitOrig">원본 비율</button></div>' +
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
      const fitSw = (k) => () => { cfg().wImmFit = k; save(); PC.modal.close(); openWSheet(); };
      $('#wsFitFill', m).onclick = fitSw('fill'); $('#wsFitCover', m).onclick = fitSw('cover'); $('#wsFitOrig', m).onclick = fitSw('fit');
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
        note: '다른 기기가 <b>같은 콘티 참여코드</b>로 들어와 예배 모드를 열면 <b>📡 인도자 따라가기</b>로 곡·사인을 약 1~2초 간격으로 따라가요(구글 시트 /exec 무료 연결). 오프라인일 때는 <b>같은 기기·같은 브라우저의 다른 창(탭)</b>끼리만 즉시 연동돼요. 콘티 파일(.pconti)·이미지 카드·텍스트는 단톡방 전송용이에요.',
        shareText: PC.contiShareText(ct)
      });
      return;
    }
    PC.openQrModal({
      title: '📱 예배 모드 화면 공유 · QR',
      sub: 'QR에는 이 콘티 스냅샷(곡·키·송폼·묵상)이 담겨요. 다른 기기에서 찍으면 그 순간의 콘티를 열어 볼 수 있어요.',
      url: snap,
      note: '다른 기기가 <b>같은 콘티 참여코드</b>로 들어와 예배 모드를 열면 <b>📡 인도자 따라가기</b>로 곡·사인을 약 1~2초 간격으로 따라가요(구글 시트 /exec 무료 연결). 오프라인일 때는 <b>같은 기기·같은 브라우저의 다른 창(탭)</b>끼리만 즉시 연동돼요. 콘티의 이미지 카드·텍스트는 단톡방 전송용이에요.' + (isApk ? '' : '<br><button type="button" class="btn sm ghost" id="wsMirrorOpen" style="margin-top:6px">🪟 미러링 창 열기 (같은 기기)</button>'),
      shareText: PC.contiShareText(ct),
      onMount: null
    });
    if (!isApk) setTimeout(() => { const b = $('#wsMirrorOpen'); if (b) b.onclick = () => { window.open(mirrorUrl, '_blank'); }; }, 30);
  }

  /* 닫기 */
  w.close = function (fromPop) {
    if (!w.isOpen()) return;
    if (w._liveDeb) { clearTimeout(w._liveDeb); w._liveDeb = null; }
    w._liveQueued = null;
    if (w.leader) {
      if (w.ch) { try { w.ch.postMessage({ type: 'end' }); } catch (e) { } }
      /* v2.0.1: 다른 기기의 팀원 화면에 '예배 모드 끝남'을 알린다 (fire-and-forget) */
      if (contiJoinCode() && liveAvailable()) queueLivePush(Object.assign(livePayload(), { ended: true }));
    }
    stopFollow(); stopHeartbeat(); w.follow = false;
    if (w._followTipT) { clearTimeout(w._followTipT); w._followTipT = null; }
    if (el('wFollowTip')) el('wFollowTip').hidden = true;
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
    updateFollowUi();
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
    /* v2.0.1: 📡 인도자 따라가기 토글 · 전체화면 꽉 채우기 ↔ 원본 비율 토글 */
    if (el('wFollowBtn')) el('wFollowBtn').onclick = () => toggleFollow();
    if (el('wFitBtn')) el('wFitBtn').onclick = () => toggleImmFit();
    /* 백그라운드로 가면 폴링 일시 정지(배터리 절약), 돌아오면 바로 다시 확인 */
    document.addEventListener('visibilitychange', function () {
      if (!w.isOpen() || !w.started || !w.follow || w.leader || w.mirror) return;
      if (document.hidden) { w._liveToken++; if (w._liveTimer) { clearTimeout(w._liveTimer); w._liveTimer = null; } }
      else scheduleFollowPoll(150);
    });
    window.addEventListener('online', function () {
      if (w.isOpen() && w.started && w.follow && !w.leader && !w.mirror) scheduleFollowPoll(150);
    });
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
