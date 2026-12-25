/* ══════════════════════════════════════════════════════════════
   🎵 찬양콘티 — conti.js
   콘티 상세(예배 순서) · 키 흐름/브리지 추천 · 단톡방 텍스트 · 이미지 카드 · 유튜브 플레이리스트 · 역할 · 스냅샷 링크 · QR
   ══════════════════════════════════════════════════════════════ */
window.PC = window.PC || {};
PC.screens = PC.screens || {};
(function () {
  'use strict';
  const PC = window.PC, u = PC.util, M = PC.music;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const screen = () => document.getElementById('screen');

  const ROLES = ['인도', '싱어', '일렉', '통기타', '베이스', '키보드', '신디', '드럼', '퍼커션', '음향'];
  /* “이번 주 함께하나요?” 참여 카드의 편집 상태 (콘티별) */
  let attEdit = { cid: null, id: null, name: '', roles: [] }; let attOpen = true;

  function contiKey(it, song) { return it.key || (song && song.newKey) || (song && song.key) || 'C'; }
  PC.contiKey = contiKey;

  function nextSundayISO() { return u.todayISO(u.nextSunday()); }

  function newConti(opts) {
    opts = opts || {};
    const c = PC.normConti({ id: u.uid('c'), title: opts.title || '새 콘티', date: opts.date || nextSundayISO(), items: [], teamMsg: '', roles: [], people: '', createdAt: u.now(), updatedAt: u.now() });
    PC.state.contis.push(c);
    try { if (PC.team && PC.team.ensureJoinCodes) PC.team.ensureJoinCodes(PC.state); } catch (e) { }
    PC.saveState(); return c;
  }
  PC.newConti = newConti;

  PC.openNewContiModal = function () {
    if (PC.team && PC.team.loggedIn && PC.team.loggedIn() && !PC.team.can('edit')) { PC.toast('새 콘티 만들기는 인도자·관리자만 할 수 있어요', 'err'); return; }
    const html = '<div class="m-head"><h2>＋ 새 콘티 만들기</h2><button type="button" class="m-x" data-close>✕</button></div>' +
      '<label class="fld"><span>콘티 제목</span><input type="text" id="ncTitle" value="주일예배 콘티"></label>' +
      '<label class="fld"><span>예배 날짜</span><input type="date" id="ncDate" value="' + nextSundayISO() + '"></label>' +
      '<div class="m-foot"><button type="button" class="btn ghost" data-close>취소</button><button type="button" class="btn primary" id="ncOk">만들기</button></div>';
    PC.modal.show(html, { onMount(c) {
      $('#ncOk', c).onclick = () => {
        const title = $('#ncTitle', c).value.trim() || '새 콘티'; const date = $('#ncDate', c).value || nextSundayISO();
        const ct = newConti({ title, date }); PC.modal.close(); PC.ui.go('conti', ct.id);
      };
    } });
  };

  /* 팀 이름 · 팀 코드 (오프라인 단독 앱 — 서버 방이 아니라 같은 팀을 가리키는 표식) */
  function teamName() { return (PC.state && PC.state.settings && PC.state.settings.teamName) || '덕신'; }
  PC.teamName = teamName;
  function teamCode(name) {
    const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let h = 2166136261; const s = String(name || '덕신');
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    let out = ''; let x = h || 1;
    for (let i = 0; i < 6; i++) { out += ALPH[(x + i * 7) % ALPH.length]; x = Math.imul(x ^ (x >>> 13), 2654435761) >>> 0; }
    return out;
  }
  PC.teamCode = teamCode;

  /* ── 콘티 공유 텍스트 (toast용 옵션: form 곡 진행 · msg 나눔 · yt 플레이리스트) ── */
  function shareText(ct, opts) {
    opts = Object.assign({ form: true, msg: true, yt: true }, opts || {});
    const notation = PC.state.settings.notation;
    let lines = ['🎵 ' + ct.title, '📅 ' + u.dateFull(ct.date) + ' · ' + teamName(), ''];
    ct.items.forEach((it, i) => {
      const s = PC.findSong(it.songId); if (!s) return;
      const key = contiKey(it, s);
      const form = (s.form || []).map(sl => M.dispLabel(sl.label, s, s.notation || notation)).join(' ');
      lines.push((i + 1) + '. ' + s.title + (s.artist ? ' · ' + s.artist : '') + '  [' + key + ']');
      if (opts.form && form) lines.push('   ' + form);
      if (it.meditation) lines.push('   💭 ' + it.meditation);
    });
    const keys = ct.items.map(it => { const s = PC.findSong(it.songId); return s ? contiKey(it, s) : null; }).filter(Boolean);
    const ytIds = ct.items.map(it => { const s = PC.findSong(it.songId); return s ? M.ytId(s.yt) : ''; }).filter(Boolean);
    if (keys.length > 1) lines.push('', '키 흐름: ' + keys.join(' → '));
    if (opts.yt && ytIds.length) lines.push('', '▶ 유튜브 플레이리스트: https://www.youtube.com/watch_videos?video_ids=' + ytIds.join(','));
    if (opts.msg && ct.teamMsg) lines.push('', '이번 주 나눔: ' + ct.teamMsg);
    if (ct.roles && ct.roles.length) lines.push('내 역할: ' + ct.roles.join(', '));
    const attList = (ct.attendees || []).map(a => a.name + (a.roles && a.roles.length ? '(' + a.roles.join('·') + ')' : '')).filter(Boolean);
    const memoPeople = String(ct.people || '').trim();
    if (attList.length) lines.push('함께하는 사람: ' + attList.join(', ') + (memoPeople ? ', ' + memoPeople : ''));
    else if (memoPeople) lines.push('함께하는 사람: ' + memoPeople);
    return lines.join('\n');
  }
  PC.contiShareText = shareText;

  /* ── 스냅샷 링크 (#s= pako 압축) ── */
  function b64url(bytes) { let bin = ''; for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]); return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function unb64url(s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const bin = atob(s); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }
  function contiDoc(ct) {
    const notation = PC.state.settings.notation;
    const doc = { t: ct.title, d: ct.date, m: ct.teamMsg || '', r: ct.roles || [], p: ct.people || '', s: [] };
    ct.items.forEach(it => {
      const s = PC.findSong(it.songId); if (!s) return;
      doc.s.push({ n: s.title, a: s.artist || '', k: contiKey(it, s), f: (s.form || []).map(sl => M.dispLabel(sl.label, s, s.notation || notation)), b: s.bpm || 72, me: it.meditation || '', y: M.ytId(s.yt) || '' });
    });
    return doc;
  }
  function encodeSnapshot(ct) {
    const json = JSON.stringify(contiDoc(ct));
    const comp = pako.deflateRaw(json, { level: 9 });
    return '1' + b64url(comp);
  }
  /* file://(APK) 에서는 절대 file:///android_asset/... 링크를 만들지 않는다 — 빈 문자열 */
  function snapshotUrl(ct) {
    if (location.protocol === 'file:') return '';
    return location.href.split('#')[0] + '#s=' + encodeSnapshot(ct);
  }
  function decodeSnapshot(str) {
    if (!str || str.charAt(0) !== '1') throw new Error('알 수 없는 링크예요');
    const bytes = unb64url(str.slice(1));
    const json = pako.inflateRaw(bytes, { to: 'string' });
    const doc = JSON.parse(json); if (!doc || !doc.t) throw new Error('링크를 읽지 못했어요');
    return doc;
  }
  PC.snapshotUrl = snapshotUrl;

  /* ── 콘티 코드 (PCONTI1:… pako 압축) — 카톡에 코드만 붙여넣고 앱에서 불러오기 ── */
  const CODE_PREFIX = 'PCONTI1:';
  function contiCode(ct) { return CODE_PREFIX + b64url(pako.deflateRaw(JSON.stringify(contiDoc(ct)), { level: 9 })); }
  function decodeContiCode(text) {
    let s = String(text || '').trim();
    const i = s.indexOf(CODE_PREFIX);
    if (i >= 0) s = s.slice(i + CODE_PREFIX.length);
    s = s.replace(/\s+/g, '');
    if (!s) throw new Error('콘티 코드가 비어 있어요');
    let json;
    try { json = pako.inflateRaw(unb64url(s), { to: 'string' }); }
    catch (e) { throw new Error('콘티 코드를 읽지 못했어요 — 코드가 잘렸는지 확인해 주세요'); }
    let doc; try { doc = JSON.parse(json); } catch (e) { throw new Error('콘티 코드를 읽지 못했어요'); }
    if (!doc || !doc.t) throw new Error('콘티 코드가 아니에요');
    return doc;
  }
  PC.contiCode = contiCode;
  PC.importSnapshot = function (doc) {
    const now = u.now();
    const ct = PC.normConti({ id: u.uid('c'), title: doc.t, date: doc.d || u.todayISO(), teamMsg: doc.m || '', roles: doc.r || [], people: doc.p || '', createdAt: now, updatedAt: now, items: [] });
    (doc.s || []).forEach(x => {
      const song = PC.normSong({
        id: u.uid('s'), title: x.n, artist: x.a || '', key: x.k || 'C', bpm: x.b || 72, yt: x.y || '', newKey: null,
        form: (x.f || []).map(l => ({ id: u.uid('sl'), label: l })), sheets: [], pins: [], strokes: [], notes: [], code: '', status: 'ok',
        notation: PC.state.settings.notation, createdAt: now, updatedAt: now
      });
      PC.state.songs.push(song);
      ct.items.push({ uid: u.uid('it'), songId: song.id, key: '', meditation: x.me || '' });
    });
    PC.state.contis.push(ct); PC.saveState(true);
    return ct;
  };
  PC.importContiCode = function (text) { return PC.importSnapshot(decodeContiCode(text)); };

  /* ── 콘티 파일(.pconti) — 콘티 JSON + 곡 + (선택) 악보 이미지 묶음 ── */
  async function buildPconti(ct, withImages) {
    const songs = [];
    const images = {};
    ct.items.forEach(it => {
      const s = PC.findSong(it.songId); if (!s) return;
      const copy = JSON.parse(JSON.stringify(s)); delete copy._url;
      songs.push({ song: copy, key: it.key || '', meditation: it.meditation || '' });
    });
    if (withImages) {
      for (const x of songs) for (const sh of (x.song.sheets || [])) {
        if (images[sh.id]) continue;
        const d = await PC.blobs.get(sh.id); if (d) images[sh.id] = d;
      }
    }
    return { app: 'praise-conti', type: 'pconti', version: 1, exportedAt: new Date().toISOString(), conti: JSON.parse(JSON.stringify(ct)), songs, images };
  }
  PC.buildPconti = buildPconti;
  PC.pcontiName = function (ct) { return '찬양콘티_' + String(ct.title || '콘티').replace(/[\\/:*?"<>|]/g, '') + '_' + (ct.date || u.todayISO()) + '.pconti'; };
  PC.importPconti = async function (text) {
    let doc;
    try { doc = JSON.parse(String(text || '')); } catch (e) { throw new Error('콘티 파일을 읽지 못했어요'); }
    if (!doc || doc.app !== 'praise-conti' || doc.type !== 'pconti' || !doc.conti) throw new Error('찬양콘티 .pconti 파일이 아니에요');
    const now = u.now();
    const base = PC.normConti(JSON.parse(JSON.stringify(doc.conti)));
    base.id = u.uid('c'); base.createdAt = base.createdAt || now; base.updatedAt = now;
    base.items = [];
    const newsongs = [];
    (doc.songs || []).forEach(x => {
      const s = PC.normSong(Object.assign({}, x.song || {}, { id: u.uid('s'), createdAt: now, updatedAt: now }));
      delete s._url;
      newsongs.push(s);
      base.items.push({ uid: u.uid('it'), songId: s.id, key: x.key || '', meditation: x.meditation || '' });
    });
    /* v1.3.0: .pconti 안의 악보 이미지 → IndexedDB(image store) 로 옮기고 sheets[].id 를 새 참조(idb:img_…)로 */
    try { await PC.imgStore.importImages(doc.images || {}, newsongs); } catch (e) { }
    try { await PC.imgStore.migrateState({ songs: newsongs }); } catch (e) { }
    newsongs.forEach(s => PC.state.songs.push(s));
    PC.state.contis.push(base); PC.saveState(true);
    return base;
  };
  /* 콘티 코드 입력 모달 (홈·보관함에서 엶) */
  PC.openContiCodeModal = function () {
    const html = '<div class="m-head"><h2>🔑 코드로 콘티 불러오기</h2><button type="button" class="m-x" data-close>✕</button></div>' +
      '<p class="small muted" style="margin:0 0 8px">카톡 등으로 받은 <b>PCONTI1:</b> 로 시작하는 콘티 코드를 붙여넣으면 콘티·곡·송폼이 그대로 만들어져요.</p>' +
      '<textarea id="ccInput" placeholder="PCONTI1:…" style="min-height:110px;font-size:12.5px"></textarea>' +
      '<div class="m-foot"><button type="button" class="btn ghost" data-close>취소</button><button type="button" class="btn primary" id="ccOk">불러오기</button></div>';
    PC.modal.show(html, { onMount(c) {
      $('#ccOk', c).onclick = function () {
        try { const ct = PC.importContiCode($('#ccInput', c).value); PC.modal.close(); PC.toast('콘티를 불러왔어요 (' + ct.items.length + '곡)', 'ok'); PC.ui.go('conti', ct.id); }
        catch (e) { PC.toast((e && e.message) || '콘티 코드를 읽지 못했어요', 'err'); }
      };
    } });
  };

  /* ── QR 모달 ── */
  PC.openQrModal = function (opts) {
    let qrSvg = '';
    const url = opts.url || '';
    let tooLong = url.length > 1100;
    try {
      if (!tooLong && typeof window.qrcode === 'function') {
        const qr = window.qrcode(0, 'L'); qr.addData(url); qr.make();
        qrSvg = qr.createSvgTag({ cellSize: 5, margin: 2, scalable: true });
      }
    } catch (e) { tooLong = true; }
    const html = '<div class="m-head"><h2>' + u.esc(opts.title || '📱 QR · 링크 공유') + '</h2><button type="button" class="m-x" data-close>✕</button></div>' +
      (opts.sub ? '<p class="small muted" style="margin:0 0 10px">' + u.esc(opts.sub) + '</p>' : '') +
      (qrSvg && !tooLong ? '<div class="qrbox" id="qrBox">' + qrSvg + '</div>' : '<div class="notice amber2" style="margin-bottom:8px">담을 내용이 많아 QR 한 장에 다 들어가지 않아요. 아래 <b>링크 복사</b>로 보내 주세요.</div>') +
      '<div class="fld" style="margin-top:10px"><span>링크</span><textarea id="qrUrl" readonly style="min-height:64px;font-size:12px">' + u.esc(url) + '</textarea></div>' +
      (opts.note ? '<p class="fine" style="margin:0 0 8px">' + opts.note + '</p>' : '') +
      '<div class="m-foot"><button type="button" class="btn ghost" id="qrCopy">📋 링크 복사</button>' + (opts.shareText ? '<button type="button" class="btn primary" id="qrShare">공유</button>' : '') + '</div>';
    PC.modal.show(html, { onMount(c) {
      $('#qrCopy', c).onclick = () => PC.plat.copy(url);
      const sh = $('#qrShare', c); if (sh) sh.onclick = () => PC.plat.shareText(opts.shareText);
    } });
  };

  /* ── 콘티 공유 모달 (단톡방 텍스트 · 이미지 카드 · .pconti 파일 · 콘티 코드) ── */
  PC.openShareContiModal = function (ct) {
    const text = shareText(ct);
    const fileProto = location.protocol === 'file:';
    const html = '<div class="m-head"><h2>💬 단톡방에 콘티 보내기</h2><button type="button" class="m-x" data-close>✕</button></div>' +
      '<div class="cs-opts">' +
      '<label class="cs-opt"><span>곡 진행 포함</span><input type="checkbox" id="csOptForm" checked></label>' +
      '<label class="cs-opt"><span>이번 주 나눔 포함</span><input type="checkbox" id="csOptMsg" checked></label>' +
      '<label class="cs-opt"><span>유튜브 플레이리스트 포함</span><input type="checkbox" id="csOptYt" checked></label>' +
      '</div>' +
      '<div class="kko-wrap"><div class="kko-bubble" id="ctShareText"></div></div>' +
      '<p class="fine" style="margin:6px 0 0">카카오톡 노란 말풍선에 이 모습 그대로 보내져요. <b>보내기</b>를 누르면 카톡에서 단톡방을 고를 수 있어요.</p>' +
      '<div class="grid2" style="margin-top:10px"><button type="button" class="btn primary" id="csShare">💬 보내기</button><button type="button" class="btn dark" id="csCopy">📋 글 복사</button></div>' +
      '<div class="grid3" style="margin-top:8px">' +
      '<button type="button" class="btn sm ghost nowrap" id="csCard">🖼️ 이미지 카드</button>' +
      '<button type="button" class="btn sm ghost nowrap" id="csFile">📦 .pconti 파일</button>' +
      '<button type="button" class="btn sm ghost nowrap" id="csCode">🔑 콘티 코드</button>' +
      '</div>' +
      (fileProto ? '' : '<div class="row" style="margin-top:8px"><button type="button" class="btn sm ghost grow" id="csSnap">🔗 스냅샷 링크 복사</button></div>') +
      '<label class="switch-row" style="margin-top:8px"><span class="grow">.pconti 파일에 악보 사진도 담기<small class="sub2">끄면 가볍게 보내요 (사진은 앱에서만 보이고 파일엔 빠짐)</small></span><input type="checkbox" id="csWithImg" checked></label>' +
      '<p class="fine" style="margin:8px 0 0">' + (fileProto ? '.pconti 파일·콘티 코드는 <b>찬양콘티 앱 → 보관함 → 🔑 코드로 콘티 불러오기 / 📦 콘티 파일 불러오기</b>로 열려요. 서버 없는 단독 앱이라 링크로 바로 열리지는 않아요.' : '스냅샷 링크는 이 콘티 내용을 링크 안에 압축해 담아요(악보 사진은 빠짐). 브라우저에서 열면 그 내용 그대로 보여요.') + '</p>';
    PC.modal.show(html, { onMount(c) {
      const bubble = $('#ctShareText', c);
      const opt = () => ({ form: $('#csOptForm', c).checked, msg: $('#csOptMsg', c).checked, yt: $('#csOptYt', c).checked });
      function refresh() { bubble.textContent = shareText(ct, opt()); }
      ['#csOptForm', '#csOptMsg', '#csOptYt'].forEach(sel => { $(sel, c).onchange = refresh; });
      refresh();
      $('#csCopy', c).onclick = () => PC.plat.copy(shareText(ct, opt()));
      $('#csShare', c).onclick = () => PC.plat.shareText(shareText(ct, opt()));
      $('#csCard', c).onclick = () => { PC.modal.close(); openCardModal(ct); };
      $('#csCode', c).onclick = () => {
        const code = contiCode(ct);
        PC.plat.copy(code);
        PC.toast('콘티 코드를 복사했어요 (' + code.length + '자) — 카톡에 붙여넣어 보내세요', 'ok', 3200);
      };
      $('#csFile', c).onclick = async function () {
        try {
          const withImages = $('#csWithImg', c).checked;
          PC.toast('콘티 파일을 준비하는 중…');
          const doc = await buildPconti(ct, withImages);
          const json = JSON.stringify(doc);
          await PC.plat.shareFile(PC.pcontiName(ct), 'application/x-pconti', new Blob([json], { type: 'application/x-pconti' }));
          PC.toast('콘티 파일을 보낼 준비를 했어요 (' + Math.max(1, Math.round(json.length / 1024)) + 'KB)', 'ok');
        } catch (e) { PC.toast('콘티 파일을 만들지 못했어요: ' + (e.message || e), 'err'); }
      };
      const snapBtn = $('#csSnap', c);
      if (snapBtn) snapBtn.onclick = () => { const url = snapshotUrl(ct); if (!url || url.indexOf('file:') === 0) { PC.toast('스냅샷 링크를 만들 수 없어요 — 콘티 코드를 보내 주세요', 'err'); return; } PC.plat.copy(url); PC.toast('스냅샷 링크를 복사했어요 (' + url.length + '자)'); };
    } });
  };

  /* ── 이미지 카드 (PNG) ── */
  async function buildCardCanvas(ct) {
    const W = 1080, PAD = 64;
    const notation = PC.state.settings.notation;
    const items = ct.items.map((it, i) => { const s = PC.findSong(it.songId); return s ? { i: i + 1, s, key: contiKey(it, s), it, form: (s.form || []).map(sl => M.dispLabel(sl.label, s, s.notation || notation)) } : null; }).filter(Boolean);
    const itemH = it => 132 + (it.form.length ? 54 : 0) + (it.it.meditation ? 46 : 0);
    const attLine = (ct.attendees || []).map(a => a.name + (a.roles && a.roles.length ? '(' + a.roles.join('·') + ')' : '')).filter(Boolean).join(', ');
    const H = 300 + items.reduce((a, it) => a + itemH(it), 0) + 120 + (attLine ? 62 : 0);
    const c = document.createElement('canvas'); c.width = W; c.height = H; const ctx = c.getContext('2d');
    ctx.fillStyle = '#f4f5fa'; ctx.fillRect(0, 0, W, H);
    /* 헤더 */
    ctx.fillStyle = '#1b1f3b'; rrect(ctx, PAD - 20, 48, W - (PAD - 20) * 2, 190, 36); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '800 58px ' + FONT; ctx.textBaseline = 'alphabetic';
    ctx.fillText(clip(ctx, ct.title, W - 260), PAD + 14, 132);
    ctx.fillStyle = '#c9cdf0'; ctx.font = '600 32px ' + FONT; ctx.fillText(u.dateFull(ct.date), PAD + 14, 186);
    const dd = u.dday(ct.date);
    if (dd) { ctx.font = '800 28px ' + FONT; const tw = ctx.measureText(dd).width; ctx.fillStyle = '#f6a623'; rrect(ctx, W - PAD - tw - 46, 92, tw + 46, 54, 27); ctx.fill(); ctx.fillStyle = '#231a05'; ctx.fillText(dd, W - PAD - tw - 23, 129); }
    /* 곡들 */
    let y = 290;
    items.forEach(it => {
      const hh = itemH(it);
      ctx.fillStyle = '#fff'; rrect(ctx, PAD - 20, y, W - (PAD - 20) * 2, hh - 18, 28); ctx.fill();
      ctx.fillStyle = '#6b7086'; ctx.font = '800 30px ' + FONT; ctx.fillText(String(it.i), PAD + 6, y + 62);
      ctx.fillStyle = '#1b1f3b'; ctx.font = '800 46px ' + FONT; ctx.fillText(clip(ctx, it.s.title, W - 330), PAD + 56, y + 64);
      /* 키 배지 */
      ctx.font = '800 34px ' + FONT; const kw = Math.max(64, ctx.measureText(it.key).width + 36);
      ctx.strokeStyle = '#1b1f3b'; ctx.lineWidth = 4; rrect(ctx, W - PAD - kw - 4, y + 22, kw, 54, 16); ctx.stroke();
      ctx.fillStyle = '#1b1f3b'; ctx.fillText(it.key, W - PAD - kw + 14, y + 60);
      ctx.fillStyle = '#6b7086'; ctx.font = '600 28px ' + FONT; ctx.fillText(clip(ctx, it.s.artist || '', W - 300), PAD + 56, y + 102);
      let yy = y + 118;
      if (it.form.length) {
        let x = PAD + 6;
        ctx.font = '800 26px ' + FONT;
        it.form.slice(0, 12).forEach(lb => {
          const tw = ctx.measureText(lb).width + 26;
          if (x + tw > W - PAD) return;
          ctx.fillStyle = M.partColor(lb, it.s); rrect(ctx, x, yy, tw, 36, 10); ctx.fill();
          ctx.fillStyle = '#fff'; ctx.fillText(lb, x + 13, yy + 27); x += tw + 8;
        });
        yy += 54;
      }
      if (it.it.meditation) { ctx.fillStyle = '#4a4f68'; ctx.font = '600 28px ' + FONT; ctx.fillText(clip(ctx, '💭 ' + it.it.meditation, W - PAD * 2), PAD + 6, yy + 26); }
      y += hh;
    });
    if (attLine) {
      ctx.fillStyle = '#1b1f3b'; ctx.font = '700 28px ' + FONT;
      ctx.fillText(clip(ctx, '🙋 함께: ' + attLine, W - PAD * 2), PAD, y + 34);
    }
    /* 푸터 */
    ctx.fillStyle = '#8a8fa6'; ctx.font = '700 28px ' + FONT; ctx.fillText('🎵 찬양콘티 · 예배 찬양 콘티', PAD, H - 42);
    ctx.textAlign = 'right'; ctx.fillText(items.length + '곡', W - PAD, H - 42); ctx.textAlign = 'left';
    return c;
  }
  const FONT = "'Noto Sans CJK KR','Noto Sans KR','Malgun Gothic',sans-serif";
  function rrect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function clip(ctx, text, maxW) { let t = String(text || ''); if (ctx.measureText(t).width <= maxW) return t; while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1); return t + '…'; }
  PC.buildCardCanvas = buildCardCanvas;

  async function openCardModal(ct) {
    const c = await buildCardCanvas(ct);
    const dataUrl = c.toDataURL('image/png');
    const name = '찬양콘티_' + (ct.title || '콘티').replace(/[\\/:*?"<>|]/g, '') + '_' + (ct.date || u.todayISO()) + '.png';
    const html = '<div class="m-head"><h2>🖼️ 콘티 이미지 카드</h2><button type="button" class="m-x" data-close>✕</button></div>' +
      '<img class="cardprev" id="cardPrev" alt="콘티 카드 미리보기" src="' + dataUrl + '">' +
      '<div class="grid2" style="margin-top:12px"><button type="button" class="btn ghost" id="cdSave">💾 저장</button><button type="button" class="btn primary" id="cdShare">💬 공유</button></div>';
    PC.modal.show(html, { onMount(m) {
      $('#cdSave', m).onclick = () => PC.plat.saveFile(name, 'image/png', dataUrl).then(() => PC.toast('이미지 카드를 저장했어요', 'ok'));
      $('#cdShare', m).onclick = () => PC.plat.shareFile(name, 'image/png', dataUrl);
    } });
  }
  PC.openCardModal = openCardModal;

  /* ── 곡 공유 모달 ── */
  PC.shareSongModal = function (song, key) {
    const notation = song.notation || PC.state.settings.notation;
    const lines = ['🎵 ' + song.title + (song.artist ? ' · ' + song.artist : ''), '키 ' + key + ' · ♩ ' + (song.bpm || 72)];
    const form = (song.form || []).map(sl => M.dispLabel(sl.label, song, notation)).join(' ');
    if (form) lines.push('송폼: ' + form);
    if (M.ytId(song.yt)) lines.push('▶ https://youtu.be/' + M.ytId(song.yt));
    const code = M.transposeText(song.code || '', song.key, key);
    if (code) lines.push('', code);
    const text = lines.join('\n');
    const html = '<div class="m-head"><h2>🔗 곡 공유</h2><button type="button" class="m-x" data-close>✕</button></div>' +
      '<pre class="pre" id="ssText">' + u.esc(text) + '</pre>' +
      '<div class="grid2" style="margin-top:10px"><button type="button" class="btn ghost" id="ssCopy">📋 복사</button><button type="button" class="btn primary" id="ssShare">💬 카톡/공유</button></div>' +
      '<div class="grid2" style="margin-top:8px"><button type="button" class="btn ghost" id="ssCode">🎹 찬양반주기용 코드 복사</button><button type="button" class="btn ghost" id="ssPdf">📄 PDF로 보기</button></div>' +
      '<p class="fine" style="margin:10px 0 0">찬양반주기 앱의 코드 입력 칸에 붙여넣으면 그대로 반주할 수 있어요.</p>';
    PC.modal.show(html, { onMount(c) {
      $('#ssCopy', c).onclick = () => PC.plat.copy(text);
      $('#ssShare', c).onclick = () => PC.plat.shareText(text);
      $('#ssCode', c).onclick = () => PC.plat.copy(code || ('[' + key + '] ' + song.title));
      $('#ssPdf', c).onclick = () => { PC.modal.close(); PC.ui.go('pdf', 'song/' + song.id); };
    } });
  };

  /* ── 콘티에 곡 추가 (곡 선택 / 새 곡) ── */
  PC.openContiPicker = function (song) {
    if (PC.team && PC.team.loggedIn && PC.team.loggedIn() && !PC.team.can('edit')) { PC.toast('콘티에 곡 담기는 인도자·관리자만 할 수 있어요', 'err'); return; }
    if (!PC.state.contis.length) {
      PC.confirm('콘티가 없어요', '"' + song.title + '"을(를) 담을 새 콘티를 만들까요?', '새 콘티 만들기').then(ok => {
        if (!ok) return;
        const c = newConti({ title: '주일예배 콘티', date: nextSundayISO() });
        c.items.push({ uid: u.uid('it'), songId: song.id, key: '', meditation: '' }); PC.touch(c); PC.saveState();
        PC.ui.go('conti', c.id);
      });
      return;
    }
    const html = '<div class="m-head"><h2>＋ 콘티에 추가</h2><button type="button" class="m-x" data-close>✕</button></div>' +
      '<p class="small muted" style="margin:0 0 8px">"' + u.esc(song.title) + '"을(를) 어느 콘티에 담을까요?</p>' +
      '<div class="stack">' + PC.state.contis.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '')).map(c =>
        '<button type="button" class="songitem" data-pickconti="' + c.id + '"><div class="si-main"><div class="si-title">' + u.esc(c.title) + '</div><div class="si-sub"><span>' + u.esc(u.dateLabel(c.date)) + '</span><span>' + c.items.length + '곡</span></div></div><span class="chip">담기 ›</span></button>').join('') +
      '<button type="button" class="btn ghost big" id="pickNew">＋ 새 콘티에 담기</button></div>';
    PC.modal.show(html, { onMount(c) {
      $$('[data-pickconti]', c).forEach(b => b.onclick = async () => {
        const ct = PC.findConti(b.dataset.pickconti); if (!ct) return;
        if (ct.items.some(it => it.songId === song.id)) {
          const ok = await PC.confirm('이미 콘티에 있는 곡이에요', '"' + song.title + '"이(가) "' + ct.title + '"에 이미 들어 있어요.\n한 번 더 추가할까요?', '한 번 더 추가');
          if (!ok) return;
        }
        ct.items.push({ uid: u.uid('it'), songId: song.id, key: '', meditation: '' }); PC.touch(ct); PC.saveState();
        PC.modal.close(); PC.toast('"' + ct.title + '"에 담았어요 (' + ct.items.length + '곡)', 'ok', 3200);
      });
      $('#pickNew', c).onclick = () => {
        const ct = newConti({ title: '주일예배 콘티', date: nextSundayISO() });
        ct.items.push({ uid: u.uid('it'), songId: song.id, key: '', meditation: '' }); PC.touch(ct); PC.saveState();
        PC.modal.close(); PC.ui.go('conti', ct.id);
      };
    } });
  };

  /* ══════════════════ 콘티 상세 화면 ══════════════════ */
  PC.screens.conti = function (id) {
    const ct = PC.findConti(id); const scr = screen();
    if (!ct) { PC.ui.go('home'); return; }
    const canEdit = !PC.team || !PC.team.loggedIn || PC.team.can('edit');
    const canContrib = !PC.team || !PC.team.loggedIn || PC.team.can('contribute');
    const notation = PC.state.settings.notation;
    let h = '';
    /* 상단 */
    h += '<div class="topbar">' +
      '<button type="button" class="iconbtn" data-go="home" aria-label="홈으로">‹</button>' +
      '<div class="ttl"><input type="text" class="conti-title-input" id="ctTitle" value="' + u.att(ct.title) + '" aria-label="콘티 제목">' +
      '<input type="date" class="conti-date-input" id="ctDate" value="' + u.att(ct.date) + '" aria-label="예배 날짜"></div>' +
      '<button type="button" class="btn primary sm" id="ctShare">🔗 공유하기</button></div>';

    /* 이번 주 나눔 (팀 메시지) */
    h += '<div class="team-box" id="teamBox"><div class="row" style="margin-bottom:6px"><b style="font-size:13.5px">💬 이번 주 나눔</b><span class="small muted">팀에게 이번 주 말씀과 한마디를 남겨 보세요</span></div>' +
      '<textarea id="ctTeamMsg" placeholder="예) 이번 주는 \'은혜\'를 주제로 함께 찬양해요">' + u.esc(ct.teamMsg) + '</textarea></div>';

    /* 팀 공유 카드 */
    const syncOn = !!(PC.sync && PC.sync.configured && PC.sync.configured());
    h += teamShareCardHtml(ct, syncOn);

    /* 이번 주 함께하나요? — 팀원 참여 카드 */
    if (attEdit.cid !== ct.id) attEdit = { cid: ct.id, id: null, name: '', roles: [] };
    const att = ct.attendees || [];
    h += '<div class="card" id="attCard">' +
      '<div class="row" style="margin-bottom:4px"><b>🙋 이번 주 함께하나요?</b><span class="spacer"></span>' + (attEdit.id ? '<span class="chip blue">✏️ 수정 중</span>' : '') + '</div>' +
      '<p class="fine" style="margin:0 0 8px">이름과 악기를 남기면 인도자가 누가 오는지 알 수 있어요.' + (syncOn ? ' 구글 시트 동기화가 연결돼 있어 팀원과도 이어져요.' : ' 지금은 이 기기에 저장되고, 단톡방 글·이미지 카드에도 함께 들어가요.') + '</p>' +
      '<label class="fld" style="margin-bottom:6px"><input type="text" id="attName" placeholder="이름(팀원들이 알아볼 이름)" value="' + u.att(attEdit.name || '') + '" autocomplete="off"></label>' +
      '<div class="role-chips" style="margin-bottom:8px">' + ROLES.map(r => '<button type="button" class="role-chip' + (attEdit.roles.indexOf(r) >= 0 ? ' on' : '') + '" data-attrole="' + r + '">' + r + '</button>').join('') + '</div>' +
      '<div class="row"><button type="button" class="btn primary grow" id="attSave">' + (attEdit.id ? '✏️ 수정 저장' : '🙋 남기기') + '</button>' + (attEdit.id ? '<button type="button" class="btn ghost" id="attCancel">취소</button>' : '') + '</div>' +
      '<div class="hr"></div>' +
      '<button type="button" class="att-head" id="attToggle"><b>함께하는 사람 · ' + att.length + '명</b><span class="small muted">' + (attOpen ? '⌄' : '›') + '</span></button>' +
      (attOpen ? (att.length ? att.map(a => '<div class="att-row"><span class="att-name">👤 ' + u.esc(a.name) + '</span><span class="att-roles">' + u.esc((a.roles || []).join(' · ')) + '</span><button type="button" class="iconbtn sm" data-attedit="' + a.id + '" aria-label="수정">✎</button><button type="button" class="iconbtn sm" data-attdel="' + a.id + '" aria-label="삭제">🗑</button></div>').join('') : '<p class="fine" style="margin:4px 0 0">아직 남긴 사람이 없어요.</p>') : '') +
      '</div>';

    /* 키 흐름 */
    const keys = ct.items.map(it => { const s = PC.findSong(it.songId); return s ? contiKey(it, s) : null; }).filter(Boolean);
    if (keys.length) {
      h += '<div class="card tight"><div class="kf-row">' + '<span class="small muted" style="font-weight:600">키 흐름</span>' +
        keys.map((k, i) => (i ? '<span class="kf-arrow">→</span>' : '') + '<span class="keybadge sm' + (i === 0 ? ' solid' : '') + '">' + u.esc(k) + '</span>').join('') +
        '</div>';
      for (let i = 1; i < keys.length; i++) {
        const info = M.bridgeTips(keys[i - 1], keys[i]);
        if (info.diff === 0) { h += '<div class="bridge" style="background:#f1f2f8;border-color:var(--line);color:var(--sub)">' + i + '→' + (i + 1) + ' ' + u.esc(keys[i - 1]) + ' → ' + u.esc(keys[i]) + ' · 같은 키라 바로 이어가요</div>'; continue; }
        h += '<div class="bridge"><b>' + u.esc(keys[i - 1]) + ' → ' + u.esc(keys[i]) + '</b> · ' + u.esc(info.label) + '<br>' + info.tips.map(t => '🎹 ' + u.esc(t)).join('<br>') + '</div>';
      }
      h += '</div>';
    }

    /* 곡 카드 */
    h += '<div class="sec-h"><h2>예배 순서 · ' + ct.items.length + '곡</h2><span class="small muted">⟡ 끌거나 ▲▼로 순서를 바꿔요</span></div>';
    if (!ct.items.length) {
      h += '<div class="card empty"><span class="big-ico">🎵</span>아직 곡이 없어요.<br>아래 <b>＋ 곡 추가</b>로 이번 예배 찬양을 담아 보세요.</div>';
    }
    ct.items.forEach((it, idx) => {
      const s = PC.findSong(it.songId); if (!s) return;
      const key = contiKey(it, s);
      const ntn = s.notation || notation;
      const chips = (s.form || []).map(sl => '<span class="pchip sm" style="--pc:' + M.partColor(sl.label, s) + '">' + u.esc(M.dispLabel(sl.label, s, ntn)) + '</span>').join('');
      h += '<div class="itembox" data-item="' + it.uid + '" data-idx="' + idx + '">' +
        '<div class="grab"><span style="font-size:14px;letter-spacing:-2px">⠿</span>' +
        '<button type="button" class="grabbtn" data-move="-1" data-uid="' + it.uid + '" ' + (idx === 0 ? 'disabled' : '') + ' aria-label="위로">▲</button>' +
        '<button type="button" class="grabbtn" data-move="1" data-uid="' + it.uid + '" ' + (idx === ct.items.length - 1 ? 'disabled' : '') + ' aria-label="아래로">▼</button></div>' +
        '<div class="ib-main">' +
        '<div class="row" style="gap:6px"><b style="color:var(--sub);font-size:13px">' + (idx + 1) + '</b><div class="ib-title" data-opensong="' + s.id + '" style="cursor:pointer;flex:1">' + u.esc(s.title) + '</div>' +
        '<button type="button" class="keybadge sm" data-itkey="' + it.uid + '" title="키 바꾸기">' + u.esc(key) + '</button>' +
        '<button type="button" class="dlbtn" data-dlsong="' + s.id + '" data-dlkey="' + u.att(key) + '" title="이 곡 악보만 PDF/JPG로 저장" aria-label="이 곡 악보만 저장">⬇</button></div>' +
        '<div class="row wrap" style="gap:6px;margin-top:2px"><span class="small muted">' + u.esc(s.artist || '') + '</span>' +
        (s.status === 'ok' ? '<span class="chip green" style="padding:1px 7px">✓ 완료</span>' : '<span class="chip amber" style="padding:1px 7px">⚠ 검토 필요</span>') + '</div>' +
        (chips ? '<div class="row wrap" style="gap:3px;margin-top:6px">' + chips + '</div>' : '') +
        (it.meditation ? '<div class="small" style="margin-top:6px;color:#3d4270;background:#f3f2fb;border-radius:10px;padding:6px 8px">💭 ' + u.esc(it.meditation) + '</div>' : '') +
        '<div class="row" style="margin-top:0"><button type="button" class="more" data-medit="' + it.uid + '" style="border:none;background:transparent;color:var(--blue);font-weight:700;font-size:12.5px;padding:6px 0">' + (it.meditation ? '💭 곡 묵상 고치기' : '＋ 곡 묵상 적기') + '</button><span class="spacer"></span>' +
        '<button type="button" class="more" data-delitem="' + it.uid + '" style="border:none;background:transparent;color:#b42318;font-weight:700;font-size:12.5px;padding:6px 2px">빼기</button></div>' +
        '</div></div>';
    });

    /* 유튜브 플레이리스트 */
    const ytIds = ct.items.map(it => { const s = PC.findSong(it.songId); return s ? M.ytId(s.yt) : ''; }).filter(Boolean);
    if (ytIds.length) {
      const plUrl = 'https://www.youtube.com/watch_videos?video_ids=' + ytIds.join(',');
      h += '<div class="card pl-card" id="plCard">' +
        '<div class="pl-ico">▶</div>' +
        '<div style="flex:1;min-width:0"><b class="pl-title">유튜브 플레이리스트로 듣기</b><div class="small muted">' + ytIds.length + '곡 · 콘티 순서대로 한 번에</div></div>' +
        '<div class="pl-btns"><button type="button" class="btn sm primary" id="plOpen">듣기</button><button type="button" class="btn sm dark nowrap" id="plCopy">링크 복사</button></div></div>';
      h += '<input type="hidden" id="plUrl" value="' + u.att(plUrl) + '">';
    }

    /* 역할 */
    h += '<div class="card">' +
      '<div class="row" style="margin-bottom:8px"><b>🙋 이번 콘티에서 내 역할</b><span class="spacer"></span><span class="small muted">최대 4개</span></div>' +
      '<div class="role-chips">' + ROLES.map(r => '<button type="button" class="role-chip' + (ct.roles.indexOf(r) >= 0 ? ' on' : '') + '" data-role="' + r + '">' + r + '</button>').join('') + '</div>' +
      '<label class="fld" style="margin:12px 0 0"><span>함께하는 사람 메모 (자유롭게)</span><input type="text" id="ctPeople" value="' + u.att(ct.people) + '" placeholder="예: 지민(인도), 은호(기타), 소망(드럼)"></label>' +
      '</div>';

    /* 하단 고정 버튼 */
    h += '<div class="sticky-actions">' +
      '<button type="button" class="btn primary big" id="ctAddSong">＋ 곡 추가</button>' +
      '<div class="grid2"><button type="button" class="btn ghost" id="ctPdf">📄 PDF로 악보 보기</button>' +
      '<button type="button" class="btn amber" id="ctWorship">▶ 예배 모드</button></div></div>';

    scr.innerHTML = h;
    bindConti(ct);
  };

  function bindConti(ct) {
    const scr = screen();
    const canEdit = !PC.team || !PC.team.loggedIn || PC.team.can('edit');
    const canContrib = !PC.team || !PC.team.loggedIn || PC.team.can('contribute');
    const needEdit = function () { if (canEdit) return false; PC.toast('이 작업은 인도자·관리자만 할 수 있어요', 'err'); return true; };
    const needContrib = function () { if (canContrib) return false; PC.toast('이 콘티는 보기만 할 수 있어요', 'err'); return true; };
    $$('[data-go]', scr).forEach(b => b.onclick = () => PC.ui.go(b.dataset.go));
    const titleInp = $('#ctTitle', scr); titleInp.onchange = () => { if (needEdit()) { titleInp.value = ct.title; return; } ct.title = titleInp.value.trim() || '새 콘티'; PC.touch(ct); PC.saveState(); };
    const dateInp = $('#ctDate', scr); dateInp.onchange = () => { if (needEdit()) { dateInp.value = ct.date; return; } ct.date = dateInp.value || u.todayISO(); PC.touch(ct); PC.saveState(); };
    $('#ctShare', scr).onclick = () => PC.openShareContiModal(ct);
    $('#ctSendTalk', scr).onclick = () => PC.openShareContiModal(ct);
    $('#ctCopyText', scr).onclick = () => PC.plat.copy(shareText(ct));
    $('#ctCard', scr).onclick = () => openCardModal(ct);
    const invBtn = $('#ctInvite', scr); if (invBtn) invBtn.onclick = () => PC.openInviteModal(ct);
    const jcCopy = $('#ctJoinCopy', scr); if (jcCopy) jcCopy.onclick = () => { if (ct.joinCode) PC.plat.copy(ct.joinCode); };
    const jcRe = $('#ctJoinReissue', scr); if (jcRe) jcRe.onclick = async function () {
      const ok = await PC.confirm('참여코드 재발급', '"' + ct.title + '"의 콘티 참여코드를 새로 만들까요?\n지금 코드로는 더 이상 들어올 수 없어요.', '재발급');
      if (!ok) return;
      const nc = PC.team.reissueContiCode(ct);
      if (nc) { PC.toast('새 콘티 참여코드: ' + nc, 'ok', 3200); PC.render(); }
    };
    const teamInp = $('#ctTeamName', scr), teamCodeEl = $('#ctTeamCode', scr);
    if (teamInp) teamInp.onchange = () => {
      if (!canEdit) { teamInp.value = teamName(); return; }
      const v = teamInp.value.trim() || '덕신'; teamInp.value = v;
      PC.state.settings.teamName = v; if (PC.state.team) PC.state.team.name = v; PC.saveState();
      PC.toast('팀 이름을 "' + v + '"로 저장했어요');
    };
    const codeCopy = $('#ctCodeCopy', scr);
    if (codeCopy) codeCopy.onclick = () => {
      const tn = teamName(), code = (PC.state.team && PC.state.team.code) || teamCodeOf(tn);
      PC.plat.copy('[찬양콘티 초대] ' + tn + ' · 팀 초대코드 ' + code + '\n앱 첫 화면의 🔑 참여코드 칸에 넣으면 바로 참여돼요.');
    };
    const team = $('#ctTeamMsg', scr);
    team.addEventListener('input', u.debounce(() => { if (!canContrib) return; ct.teamMsg = team.value; PC.touch(ct); PC.saveState(); }, 250));
    /* 키 흐름 다시 계산 표시 */
    PC.reloadConti = function () { PC.screens.conti(ct.id); };

    $$('[data-opensong]', scr).forEach(b => b.onclick = () => PC.ui.go('song', b.dataset.opensong));
    $$('[data-itkey]', scr).forEach(b => b.onclick = () => openItemKey(ct, b.dataset.itkey));
    $$('[data-medit]', scr).forEach(b => b.onclick = async function () {
      if (needContrib()) return;
      const it = ct.items.find(x => x.uid === b.dataset.medit); if (!it) return;
      const v = await PC.prompt('💭 곡 묵상', it.meditation, '이 곡에서 나누고 싶은 한마디', true);
      if (v == null) return; it.meditation = v.trim(); PC.touch(ct); PC.saveState(); PC.render();
    });
    $$('[data-delitem]', scr).forEach(b => b.onclick = function () {
      if (needEdit()) return;
      const i = ct.items.findIndex(x => x.uid === b.dataset.delitem); if (i < 0) return;
      const rm = ct.items.splice(i, 1)[0]; PC.touch(ct); PC.saveState(); PC.render();
      PC.undoToast('콘티에서 뺐어요', function () { ct.items.splice(i, 0, rm); PC.touch(ct); PC.saveState(); PC.render(); });
    });
    $$('[data-move]', scr).forEach(b => b.onclick = function () {
      if (needEdit()) return;
      const i = ct.items.findIndex(x => x.uid === b.dataset.uid); const d = +b.dataset.move; const j = i + d;
      if (i < 0 || j < 0 || j >= ct.items.length) return;
      const t = ct.items[i]; ct.items[i] = ct.items[j]; ct.items[j] = t; PC.touch(ct); PC.saveState(); PC.render();
    });
    /* 끌어서 순서 바꾸기 */
    $$('.itembox .grab', scr).forEach(g => g.addEventListener('pointerdown', e => {
      if (e.target.closest('.grabbtn') || !canEdit) return;
      const box = g.closest('.itembox'); const uid = box.dataset.item; let dragging = false, over = null;
      const sx = e.clientX, sy = e.clientY;
      const mv = ev => {
        if (!dragging && Math.abs(ev.clientY - sy) + Math.abs(ev.clientX - sx) < 10) return;
        if (!dragging) { dragging = true; box.style.opacity = '0.5'; }
        over = null; $$('.itembox', scr).forEach(o => o.classList.remove('drag-over'));
        const el = document.elementFromPoint(ev.clientX, ev.clientY); const tb = el && el.closest ? el.closest('.itembox') : null;
        if (tb && tb !== box) { tb.classList.add('drag-over'); over = tb.dataset.item; }
      };
      const up = () => {
        window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
        box.style.opacity = ''; $$('.itembox', scr).forEach(o => o.classList.remove('drag-over'));
        if (!dragging || !over) return;
        const from = ct.items.findIndex(x => x.uid === uid), to = ct.items.findIndex(x => x.uid === over);
        if (from < 0 || to < 0) return;
        const moved = ct.items.splice(from, 1)[0]; ct.items.splice(to, 0, moved); PC.touch(ct); PC.saveState(); PC.render();
      };
      window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    }));
    /* 플레이리스트 */
    const plOpen = $('#plOpen', scr), plCopy = $('#plCopy', scr);
    if (plOpen) { const url = $('#plUrl', scr).value; plOpen.onclick = () => PC.plat.openUrl(url); plCopy.onclick = () => PC.plat.copy(url); }
    /* 역할 */
    $$('[data-role]', scr).forEach(b => b.onclick = function () {
      if (needContrib()) return;
      const r = b.dataset.role; const i = ct.roles.indexOf(r);
      if (i >= 0) ct.roles.splice(i, 1);
      else if (ct.roles.length >= 4) { PC.toast('역할은 최대 4개까지 고를 수 있어요'); return; }
      else ct.roles.push(r);
      PC.touch(ct); PC.saveState(); PC.render();
    });
    const ppl = $('#ctPeople', scr); if (ppl) ppl.addEventListener('input', u.debounce(() => { if (!canContrib) return; ct.people = ppl.value; PC.touch(ct); PC.saveState(); }, 250));
    /* 참여 카드: 남기기 · 수정 · 삭제 */
    const attToggle = $('#attToggle', scr); if (attToggle) attToggle.onclick = () => { attOpen = !attOpen; PC.render(); };
    $$('[data-attrole]', scr).forEach(b => b.onclick = () => {
      if (needContrib()) return;
      const r = b.dataset.attrole; const i = attEdit.roles.indexOf(r);
      if (i >= 0) attEdit.roles.splice(i, 1); else attEdit.roles.push(r);
      const nm = $('#attName', scr); if (nm) attEdit.name = nm.value;
      PC.render();
    });
    const attSaveBtn = $('#attSave', scr);
    if (attSaveBtn) attSaveBtn.onclick = function () {
      if (needContrib()) return;
      const nmEl = $('#attName', scr); const name = (nmEl && nmEl.value || '').trim();
      if (!name) { PC.toast('이름을 입력해 주세요', 'err'); if (nmEl) nmEl.focus(); return; }
      ct.attendees = ct.attendees || [];
      if (attEdit.id) {
        const a = ct.attendees.find(x => x.id === attEdit.id);
        if (a) { a.name = name; a.roles = attEdit.roles.slice(); a.at = u.now(); }
        PC.toast(name + '님 참여를 수정했어요', 'ok');
      } else {
        ct.attendees.push({ id: u.uid('at'), name, roles: attEdit.roles.slice(), at: u.now() });
        PC.toast(name + '님 참여를 남겼어요', 'ok');
      }
      attEdit = { cid: ct.id, id: null, name: '', roles: [] }; attOpen = true;
      PC.touch(ct); PC.saveState(); PC.render();
    };
    const attCancelBtn = $('#attCancel', scr); if (attCancelBtn) attCancelBtn.onclick = () => { attEdit = { cid: ct.id, id: null, name: '', roles: [] }; PC.render(); };
    $$('[data-attedit]', scr).forEach(b => b.onclick = function () {
      const a = (ct.attendees || []).find(x => x.id === b.dataset.attedit); if (!a) return;
      attEdit = { cid: ct.id, id: a.id, name: a.name, roles: (a.roles || []).slice() }; PC.render();
    });
    $$('[data-attdel]', scr).forEach(b => b.onclick = function () {
      if (needContrib()) return;
      const i = (ct.attendees || []).findIndex(x => x.id === b.dataset.attdel); if (i < 0) return;
      const rm = ct.attendees.splice(i, 1)[0]; PC.touch(ct); PC.saveState(); PC.render();
      PC.undoToast('참여 명단에서 뺐어요', function () { ct.attendees.splice(i, 0, rm); PC.touch(ct); PC.saveState(); PC.render(); });
    });
    /* 곡 카드 ↓ : 이 곡 악보만 바로 저장 */
    $$('[data-dlsong]', scr).forEach(b => b.onclick = function () {
      const s = PC.findSong(b.dataset.dlsong); if (s) openSongDownloadModal(s, b.dataset.dlkey || s.newKey || s.key);
    });
    /* 하단 */
    $('#ctAddSong', scr).onclick = () => { if (needEdit()) return; openPickSongForConti(ct); };
    $('#ctPdf', scr).onclick = () => PC.ui.go('pdf', ct.id);
    $('#ctWorship', scr).onclick = () => PC.worship.open(ct.id);
  }

  /* ── 콘티 상세의 팀 공유 카드 (팀 이름 · 초대코드 · 콘티 참여코드 · 초대·앱 보내기) ── */
  function teamShareCardHtml(ct, syncOn) {
    const tn = teamName();
    const teamCode = (PC.state.team && PC.state.team.code) || teamCodeOf(tn);
    const canInvite = !PC.team || !PC.team.loggedIn || PC.team.can('invite');
    const canCode = !PC.team || !PC.team.loggedIn || PC.team.can('contiCode');
    const canEdit = !PC.team || !PC.team.loggedIn || PC.team.can('edit');
    return '<div class="team-share" id="teamShareCard">' +
      '<div class="ts-top"><div class="ts-ico">👥</div><div style="flex:1;min-width:0"><b class="ts-title">우리 팀 찬양 콘티</b>' +
      '<div class="ts-team"><span class="small muted">팀 이름</span><input type="text" id="ctTeamName" value="' + u.att(tn) + '" maxlength="20" aria-label="팀 이름"' + (canEdit ? '' : ' disabled') + '></div></div></div>' +
      '<p class="ts-sub">단톡방에 콘티를 보내면 팀원들이 앱 없이도 순서·키를 바로 보고, 앱이 있으면 <b>참여코드</b>로 그대로 들어와요.</p>' +
      '<div class="ts-main"><button type="button" class="btn primary grow" id="ctSendTalk">💬 단톡방에 콘티 보내기</button>' +
      '<button type="button" class="btn dark" id="ctCopyText">복사</button></div>' +
      '<div class="grid2" style="margin-top:8px"><button type="button" class="ts-card-btn" id="ctCard" style="margin:0">🖼️ 이미지 카드</button>' +
      '<button type="button" class="ts-card-btn" id="ctInvite" style="margin:0">✉️ 초대 · 앱 보내기</button></div>' +
      '<div class="ts-code"><div><span class="small muted">🔑 이 콘티 참여코드</span><b id="ctJoinCode">' + u.esc(ct.joinCode || '') + '</b></div>' +
      '<button type="button" class="btn sm ghost" id="ctJoinCopy">복사</button>' + (canCode ? '<button type="button" class="btn sm ghost" id="ctJoinReissue">재발급</button>' : '') + '</div>' +
      '<p class="fine" style="margin:2px 0 0">이 코드를 앱의 <b>🔑 참여코드</b> 칸에 넣으면 바로 이 콘티로 들어와요.</p>' +
      (canInvite ? '<div class="ts-code"><div><span class="small muted">팀 초대코드</span><b id="ctTeamCode">' + u.esc(teamCode) + '</b></div>' +
      '<button type="button" class="btn sm ghost" id="ctCodeCopy">복사</button></div>' : '') +
      '<p class="fine ts-note">' +
      (syncOn ? '<b>구글 시트 동기화 연결됨</b> — 설정에서 끄거나 바꿀 수 있어요.' : '팀 초대코드는 앱 첫 화면의 참여코드 칸에 넣으면 <b>팀에 바로 참여</b>(찬양팀)해요. 팀 동기화는 로그인하면 자동으로 해요.') + '</p>' +
      '</div>';
  }
  function teamCodeOf(name) {
    const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let h = 2166136261; const s = String(name || '덕신');
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    let out = ''; let x = h || 1;
    for (let i = 0; i < 6; i++) { out += ALPH[(x + i * 7) % ALPH.length]; x = Math.imul(x ^ (x >>> 13), 2654435761) >>> 0; }
    return out;
  }

  /* 곡 하나만 PDF / JPG 로 저장 */
  function openSongDownloadModal(song, key) {
    const html = '<div class="m-head"><h2>⬇ 이 곡 악보만 저장</h2><button type="button" class="m-x" data-close>✕</button></div>' +
      '<p class="small muted" style="margin:0 0 10px"><b>' + u.esc(song.title) + '</b> [' + u.esc(key) + '] · 악보 ' + song.sheets.length + '장' + (song.sheets.length ? '' : ' — 악보 사진이 없어요') + '</p>' +
      '<div class="grid2"><button type="button" class="btn primary big" id="dlPdf">📄 PDF로 저장</button><button type="button" class="btn ghost big" id="dlJpg">🖼️ JPG로 저장</button></div>' +
      '<p class="fine" style="margin:8px 0 0">파트 표시·필기 포함은 PDF 화면 설정을 따라요. Downloads/찬양콘티 폴더에 저장돼요.</p>';
    PC.modal.show(html, { onMount(c) {
      const run = async (fmt, btn) => {
        const old = btn.textContent; btn.disabled = true; btn.textContent = '만드는 중…';
        try { const r = await PC.downloadSong(song.id, key, fmt); PC.toast((fmt === 'pdf' ? 'PDF' : 'JPG ' + r.pages + '장') + '을 저장했어요', 'ok'); PC.modal.close(); }
        catch (e) { PC.toast((e && e.message) || '저장하지 못했어요', 'err'); btn.disabled = false; btn.textContent = old; }
      };
      $('#dlPdf', c).onclick = function () { run('pdf', this); };
      $('#dlJpg', c).onclick = function () { run('jpg', this); };
    } });
  }

  function openItemKey(ct, uid) {
    const it = ct.items.find(x => x.uid === uid); if (!it) return;
    const s = PC.findSong(it.songId); if (!s) return;
    const base = s.newKey || s.key;
    const html = '<div class="m-head"><h2>🔑 이 곡 키</h2><button type="button" class="m-x" data-close>✕</button></div>' +
      '<p class="small muted" style="margin:0 0 10px">곡 기본 키: <b>' + u.esc(base) + '</b>' + (s.newKey ? ' (원본 ' + u.esc(s.key) + ')' : '') + '</p>' +
      '<div class="slot-add" style="margin-bottom:10px">' + M.KEYS.map(k => '<button type="button" class="slot' + (!it.key && k === base ? ' sel' : '') + (it.key === k ? ' sel' : '') + '" data-k="' + k + '" style="--pc:' + (k === base ? '#1b1f3b' : '#3b6fd8') + '">' + k + '</button>').join('') + '</div>' +
      '<div class="m-foot"><button type="button" class="btn ghost" id="ikReset">곡 기본 키로</button><button type="button" class="btn ghost" data-close>닫기</button></div>';
    PC.modal.show(html, { onMount(c) {
      $$('[data-k]', c).forEach(b => b.onclick = () => { it.key = (b.dataset.k === base) ? '' : b.dataset.k; PC.touch(ct); PC.saveState(); PC.modal.close(); PC.render(); });
      $('#ikReset', c).onclick = () => { it.key = ''; PC.touch(ct); PC.saveState(); PC.modal.close(); PC.render(); };
    } });
  }

  /* 곡을 콘티에 담는다 — ＋ 곡 추가(기존 곡 선택 · 새 곡 저장 · 임시저장 복원)에서 함께 쓴다 */
  async function addSongToConti(contiOrId, song) {
    if (PC.team && PC.team.loggedIn && PC.team.loggedIn() && !PC.team.can('edit')) { PC.toast('콘티에 곡 담기는 인도자·관리자만 할 수 있어요', 'err'); return false; }
    const ct = (typeof contiOrId === 'string') ? PC.findConti(contiOrId) : contiOrId;
    if (!ct || !song) return false;
    if (ct.items.some(it => it.songId === song.id)) {
      const ok = await PC.confirm('이미 콘티에 있는 곡이에요', '"' + song.title + '"이(가) 이 콘티에 이미 있어요.\n한 번 더 추가할까요?', '한 번 더 추가');
      if (!ok) return false;
    }
    ct.items.push({ uid: u.uid('it'), songId: song.id, key: '', meditation: '' }); PC.touch(ct); PC.saveState(); PC.modal.close(); PC.ui.go('conti', ct.id); PC.toast('"' + song.title + '"을(를) 담았어요', 'ok');
    return true;
  }
  PC.addSongToConti = addSongToConti;

  function openPickSongForConti(ct) {
    if (PC.team && PC.team.loggedIn && PC.team.loggedIn() && !PC.team.can('edit')) { PC.toast('콘티에 곡 담기는 인도자·관리자만 할 수 있어요', 'err'); return; }
    const songs = PC.state.songs.slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    const html = '<div class="m-head"><h2>＋ 콘티에 곡 추가</h2><button type="button" class="m-x" data-close>✕</button></div>' +
      '<button type="button" class="btn primary big" id="pkNew" style="margin-bottom:10px">＋ 새 곡 만들기</button>' +
      (songs.length ? '<div class="searchbar"><input type="text" id="pkSearch" placeholder="곡명 · 아티스트 · 초성 검색"></div><div id="pkList">' + songs.map(s =>
        '<button type="button" class="songitem" data-pksong="' + s.id + '"><div class="si-main"><div class="si-title">' + u.esc(s.title) + '</div><div class="si-sub"><span>' + u.esc(s.artist || '') + '</span><span>♩ ' + (s.bpm || 72) + '</span></div></div><span class="keybadge">' + u.esc(s.newKey || s.key) + '</span></button>').join('') + '</div>'
        : '<p class="fine">아직 곡이 없어요. <b>새 곡 만들기</b>로 첫 곡을 추가해 보세요.</p>');
    PC.modal.show(html, { onMount(c) {
      const add = song => addSongToConti(ct, song);
      /* ＋ 새 곡 만들기 → 곡 추가 모달(전역 PC.openSongModal) → 저장하면 onSaved 로 이 콘티에 바로 담긴다 */
      $('#pkNew', c).onclick = () => { PC.modal.close(); PC.openSongModal({ onSaved: add, contiId: ct.id }); };
      const srch = $('#pkSearch', c);
      if (srch) srch.addEventListener('input', u.debounce(() => {
        const q = srch.value; const list = $('#pkList', c);
        list.innerHTML = songs.filter(s => M.matchSearch(s, q)).map(s =>
          '<button type="button" class="songitem" data-pksong="' + s.id + '"><div class="si-main"><div class="si-title">' + u.esc(s.title) + '</div><div class="si-sub"><span>' + u.esc(s.artist || '') + '</span></div></div><span class="keybadge">' + u.esc(s.newKey || s.key) + '</span></button>').join('') || '<p class="fine">검색 결과가 없어요.</p>';
        $$('[data-pksong]', c).forEach(b => b.onclick = () => { const s = PC.findSong(b.dataset.pksong); if (s) add(s); });
      }, 120));
      $$('[data-pksong]', c).forEach(b => b.onclick = () => { const s = PC.findSong(b.dataset.pksong); if (s) add(s); });
    } });
  }
  PC.openPickSongForConti = openPickSongForConti;
})();
