/* ══════════════════════════════════════════════════════════════
   🎵 찬양콘티 — song.js
   Song List · 곡 추가/수정 · 곡 상세(송폼 편집 · 파트 찍기 · 필기 · 노트 · 전조 계산기 · BPM/메트로놈)
   ══════════════════════════════════════════════════════════════ */
window.PC = window.PC || {};
PC.screens = PC.screens || {};
(function () {
  'use strict';
  const PC = window.PC, u = PC.util, M = PC.music;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const screen = () => document.getElementById('screen');

  /* v2.0.0: 역할별 권한 — 곡 작성·편집은 인도자·관리자, 필기·노트는 찬양팀까지 */
  function canEditSong() {
    if (PC.team && PC.team.loggedIn && PC.team.loggedIn() && !PC.team.can('edit')) { PC.toast('곡 편집은 인도자·관리자만 할 수 있어요', 'err'); return false; }
    return true;
  }
  function canContribSong() {
    if (PC.team && PC.team.loggedIn && PC.team.loggedIn() && !PC.team.can('contribute')) { PC.toast('필기·노트 작성은 찬양팀·인도자·관리자만 할 수 있어요', 'err'); return false; }
    return true;
  }

  /* 송폼 슬롯 색 도우미 */
  function slotColor(song, label) { return M.partColor(label, song); }
  function slotStyle(song, label) { return 'style="--pc:' + slotColor(song, label) + '"'; }

  /* ══════════════ 곡 추가 임시저장(Draft) — 브라우저·유튜브에 다녀와도 입력 내용 보존 ══════════════ */
  const DRAFT_KEY = 'pc_add_song_draft';
  const songDraft = PC.songDraft = {
    KEY: DRAFT_KEY,
    read() {
      try { const raw = localStorage.getItem(DRAFT_KEY); if (!raw) return null; const d = JSON.parse(raw); return (d && typeof d === 'object') ? d : null; } catch (e) { return null; }
    },
    write(d) {
      try { d.at = u.now(); d.v = 1; localStorage.setItem(DRAFT_KEY, JSON.stringify(d)); return true; } catch (e) { return false; }
    },
    clear() { try { localStorage.removeItem(DRAFT_KEY); } catch (e) { } },
    meaningful(d) {
      if (!d) return false;
      return !!(String(d.title || '').trim() || String(d.artist || '').trim() || String(d.ytUrl || '').trim() || String(d.textChords || '').trim() || (d.selectedPages && d.selectedPages.length));
    },
    has() { return songDraft.meaningful(songDraft.read()); }
  };
  /* 앱이 다시 열리거나(프로세스 재시작) 돌아왔을 때 임시저장이 있으면 곡 추가 화면을 그대로 다시 연다 */
  PC.restoreSongDraftIfAny = function (force) {
    if (PC.modal.open || PC.worship.isOpen && PC.worship.isOpen()) return false;
    if (location.hash && location.hash.indexOf('#/worship') === 0) return false;
    if (!songDraft.has()) return false;
    if (force === false) return false;
    const d = songDraft.read();
    /* 콘티의 '＋ 새 곡 만들기'로 열었던 화면이면 다시 열어도 그 콘티에 바로 담기도록 contiId 를 넘긴다 */
    openSongModal({ restore: true, contiId: (d && d.contiId) || undefined });
    return true;
  };

  /* ══════════════════ Song List ══════════════════ */
  const listUI = { q: '', filter: 'all', sort: 'recent' };
  PC.songListUI = listUI;

  PC.screens.songs = function () {
    const st = PC.state;
    let songs = st.songs.slice();
    if (listUI.filter === 'ok') songs = songs.filter(s => s.status === 'ok');
    else if (listUI.filter === 'check') songs = songs.filter(s => s.status === 'check');
    else if (listUI.filter === 'nosheet') songs = songs.filter(s => !s.sheets.length && !s.code);
    songs = songs.filter(s => M.matchSearch(s, listUI.q));
    songs.sort((a, b) => listUI.sort === 'title' ? a.title.localeCompare(b.title, 'ko') : (b.updatedAt || 0) - (a.updatedAt || 0));

    const cnt = { all: st.songs.length, ok: st.songs.filter(s => s.status === 'ok').length, check: st.songs.filter(s => s.status === 'check').length, nosheet: st.songs.filter(s => !s.sheets.length && !s.code).length };
    let h = '';
    h += '<div class="topbar"><div class="ttl"><h1>Song List</h1><p>곡 보관함 · ' + cnt.all + '곡</p></div>' +
      '<button type="button" class="btn primary sm" id="btnAddSongTop">＋ 곡 추가</button></div>';
    h += '<div class="searchbar"><input type="text" id="songSearch" placeholder="곡명 · 아티스트 · 키 · 초성 (ㅇㅎ)" value="' + u.att(listUI.q) + '" autocomplete="off">' +
      '<button type="button" class="btn ghost sm" id="songSortBtn" title="정렬">' + (listUI.sort === 'title' ? '가나다' : '최근순') + '</button></div>';
    h += '<div class="filters">' +
      ['all|전체 ', 'ok|✓ 완료 ', 'check|⚠ 검토 필요 ', 'nosheet|악보 없음 '].map(f => {
        const k = f.split('|')[0];
        return '<button type="button" class="pill' + (listUI.filter === k ? ' on' : '') + '" data-sfilter="' + k + '">' + f.split('|')[1] + cnt[k] + '</button>';
      }).join('') + '</div>';

    if (!st.songs.length) {
      h += '<div class="card empty"><span class="big-ico">🎼</span>아직 등록한 곡이 없어요.<br>오른쪽 아래 <b>＋</b> 버튼으로 첫 곡을 추가해 보세요.</div>';
    } else if (!songs.length) {
      h += '<div class="card empty"><span class="big-ico">🔎</span>조건에 맞는 곡이 없어요.<br>검색어나 필터를 바꿔 보세요.</div>';
    } else {
      h += '<div id="songList">' + songs.map(s => {
        const notation = s.notation || st.settings.notation;
        const chips = (s.form || []).slice(0, 10).map(sl => '<span class="pchip sm" style="--pc:' + slotColor(s, sl.label) + '">' + u.esc(M.dispLabel(sl.label, s, notation)) + '</span>').join('');
        return '<button type="button" class="songitem" data-song="' + s.id + '">' +
          '<div class="si-main"><div class="si-title">' + u.esc(s.title) + '</div>' +
          '<div class="si-sub">' + (s.artist ? '<span>' + u.esc(s.artist) + '</span>' : '') +
          '<span>♩ ' + (s.bpm || 72) + '</span><span>' + (s.sheets.length ? '악보 ' + s.sheets.length + '장' : (s.code ? '텍스트 코드' : '악보 없음')) + '</span>' +
          (s.status === 'ok' ? '<span class="chip green" style="padding:1px 6px">✓ 완료</span>' : '<span class="chip amber" style="padding:1px 6px">⚠ 검토 필요</span>') +
          '</div>' + (chips ? '<div class="si-chips">' + chips + '</div>' : '') + '</div>' +
          '<span class="keybadge">' + u.esc(s.newKey || s.key) + '</span></button>';
      }).join('') + '</div>';
    }
    return h;
  };

  PC.bindSongs = function () {
    const scr = screen();
    const inp = $('#songSearch', scr);
    if (inp) {
      inp.addEventListener('input', u.debounce(() => { listUI.q = inp.value; PC.rerenderListOnly(); }, 120));
    }
    const sortBtn = $('#songSortBtn', scr);
    if (sortBtn) sortBtn.onclick = () => { listUI.sort = listUI.sort === 'title' ? 'recent' : 'title'; PC.render(); };
    $$('[data-sfilter]', scr).forEach(b => b.onclick = () => { listUI.filter = b.dataset.sfilter; PC.render(); });
    const addTop = $('#btnAddSongTop', scr); if (addTop) addTop.onclick = () => openSongModal({});
    $$('[data-song]', scr).forEach(b => b.onclick = () => PC.ui.go('song', b.dataset.song));
  };
  /* 검색어 입력 중 목록만 다시 그려 포커스 유지 */
  PC.rerenderListOnly = function () {
    const scr = screen(); const cur = $('#songSearch', scr); if (!cur) return PC.render();
    const pos = cur.selectionStart; const val = cur.value;
    const old = $('#songList', scr) || $('#songListEmpty', scr);
    const tmp = document.createElement('div'); tmp.innerHTML = PC.screens.songs();
    const nl = $('#songList', tmp) || document.createElement('div');
    if ($('#songList', scr)) { $('#songList', scr).replaceWith(nl); }
    else { const em = scr.querySelector('.card.empty'); if (em) em.replaceWith(nl); }
    const inp2 = $('#songSearch', scr); if (inp2) { inp2.value = val; try { inp2.focus(); inp2.setSelectionRange(pos, pos); } catch (e) { } }
  };

  /* ══════════════════ 악보 이미지 처리 ══════════════════ */
  function loadImage(src) {
    return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('사진을 읽지 못했어요')); im.src = src; });
  }
  async function fileToSheet(file) {
    let dataUrl;
    if (typeof file === 'string') dataUrl = file;
    else dataUrl = await u.blobToDataUrl(file);
    const im = await loadImage(dataUrl);
    /* v1.3.0: 최대 가로 1400px · WebP(지원 시) / JPEG 품질 0.82 → 용량 1/5~1/10, 선명함 유지 */
    const MAXW = 1400, QUALITY = 0.82;
    let w = im.naturalWidth || im.width, hgt = im.naturalHeight || im.height;
    if (!w || !hgt) throw new Error('사진 크기를 읽지 못했어요');
    const scale = w > MAXW ? MAXW / w : 1;
    const cw = Math.round(w * scale), ch = Math.round(hgt * scale);
    const c = document.createElement('canvas'); c.width = cw; c.height = ch;
    const ctx = c.getContext('2d'); ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, cw, ch); ctx.drawImage(im, 0, 0, cw, ch);
    let out = '';
    try { out = c.toDataURL('image/webp', QUALITY); } catch (e) { out = ''; }
    if (!out || out.indexOf('data:image/webp') !== 0) out = c.toDataURL('image/jpeg', QUALITY);
    /* IndexedDB `praise_conti_img_db`(APK 는 네이티브 파일)로 분리 저장 → 참조 idb:img_xxxx */
    const id = await PC.imgStore.put(out);
    return { id, w: cw, h: ch, preview: out };
  }
  PC.fileToSheet = fileToSheet;

  /* ══════════════════ 곡 추가 / 정보 수정 모달 ══════════════════ */
  function ytFieldHtml(yt) {
    const url = yt ? (M.ytId(yt) ? 'https://youtu.be/' + M.ytId(yt) : yt) : '';
    return '<div class="card tight" style="box-shadow:none;border:1.5px solid var(--line);margin-bottom:10px">' +
      '<div class="row" style="margin-bottom:6px"><b style="font-size:13.5px">▶ 원곡 링크</b><span class="spacer"></span>' +
      '<button type="button" class="tool-btn" data-ytmode="none">영상 없이</button>' +
      '<button type="button" class="tool-btn" data-ytmode="link">링크 직접 입력</button>' +
      '<button type="button" class="tool-btn" data-ytmode="search">유튜브 검색 열기</button></div>' +
      '<input type="text" id="asYt" placeholder="https://youtu.be/… 또는 유튜브 주소" value="' + u.att(url) + '" autocomplete="off">' +
      '<p class="fine" style="margin:6px 0 0">제목을 입력한 뒤 <b>유튜브 검색 열기</b>를 누르면 유튜브에서 바로 찾아드려요. 주소를 붙여넣어도 돼요.</p>' +
      '</div>';
  }
  function sheetAreaHtml() {
    return '<div class="card tight" style="box-shadow:none;border:1.5px dashed #c8cce0;margin-bottom:10px;text-align:center">' +
      '<div id="asSheetThumbs" class="row wrap" style="justify-content:center;gap:8px;margin-bottom:8px"></div>' +
      '<div style="font-weight:800;margin:2px 0 8px">악보 사진을 추가해 주세요</div>' +
      '<div class="row" style="justify-content:center;margin-bottom:8px">' +
      '<button type="button" class="btn sm ghost" id="asFindSheet">🔎 이 곡 악보 찾아보기</button></div>' +
      '<div id="asFindPanel" hidden style="text-align:left;margin-bottom:10px"></div>' +
      '<div class="grid3" style="margin-bottom:6px">' +
      '<button type="button" class="btn sm" id="asBtnCam" style="flex-direction:column;min-height:64px"><span style="font-size:20px">📷</span>Camera</button>' +
      '<button type="button" class="btn sm" id="asBtnFile" style="flex-direction:column;min-height:64px"><span style="font-size:20px">🖼️</span>Photos &amp; Files</button>' +
      '<button type="button" class="btn sm" id="asBtnPaste" style="flex-direction:column;min-height:64px"><span style="font-size:20px">📋</span>Paste</button>' +
      '</div>' +
      /* v1.2.0: 송폼 자동 분석을 켜면 저장 전에 오선 단을 찾아 핀을 준비한다 */
      '<div class="autopin-row" style="justify-content:center;margin:2px 0 6px">' +
      '<button type="button" class="btn sm primary" id="asAutoPin" disabled>✨ 자동 파트 배치</button>' +
      '<span class="fine" id="asAutoPinHint" style="flex:initial">악보를 넣고 송폼 자동 분석을 켜면 오선 단을 찾아 핀을 함께 놓아요.</span></div>' +
      '<p class="fine" style="margin:0">Paste를 꾹 누르면 복사해 둔 악보 사진이 바로 붙어요 · 여러 장 선택하면 2장짜리 곡도 OK</p>' +
      '<input type="file" id="asFile" accept="image/*" multiple hidden>' +
      '<input type="file" id="asCam" accept="image/*" capture="environment" hidden>' +
      '</div>';
  }

  function openSongModal(opts) {
    opts = opts || {};
    if (PC.team && PC.team.loggedIn && PC.team.loggedIn() && !PC.team.can('edit')) { PC.toast('곡 추가·수정은 인도자·관리자만 할 수 있어요', 'err'); return; }
    const edit = opts.song || null;
    const isAdd = !edit;
    /* 임시저장 복원: 앱이 다시 열렸거나(opts.restore) 저장된 draft 가 있으면 그대로 채운다 */
    const draft0 = isAdd ? songDraft.read() : null;
    const restored = isAdd && songDraft.meaningful(draft0) && (opts.restore || opts.useDraft !== false);
    const d0 = restored ? draft0 : {};
    /* 이 곡 추가 화면이 어느 콘티에서 열렸는지 — 저장하면 그 콘티에 바로 담는다 */
    const contiId = opts.contiId || (isAdd ? (d0.contiId || null) : null) || null;
    const html =
      '<div class="m-head"><h2>' + (edit ? '곡 정보 수정' : '곡 추가') + '</h2><button type="button" class="m-x" data-close>✕</button></div>' +
      (isAdd ? '<div id="asDraftChip" class="draft-chip"' + (restored ? '' : ' hidden') + '><span>🔄 이전 작성 내용 복원됨</span><button type="button" id="asDraftReset">초기화</button></div>' : '') +
      (edit ? '' : '<label class="switch-row"><span class="grow">송폼 자동 분석<small class="sub2" id="asAutoSub">켜면 곡명·키로 추천 송폼(A-B-A-B-C-B)을 바로 만들어요. 끄면 악보와 링크만 저장해요.</small></span><input type="checkbox" id="asAuto"' + (d0.autoForm === false ? '' : ' checked') + '></label>') +
      '<div class="card tight" style="box-shadow:none;border:1.5px solid var(--line);margin-bottom:10px">' +
      '<div class="fld"><span>제목</span><input type="text" id="asTitle" placeholder="곡 제목을 입력하세요" value="' + u.att(edit ? edit.title : (d0.title || '')) + '" autocomplete="off"></div>' +
      '<div class="fld"><span>아티스트</span><input type="text" id="asArtist" placeholder="아티스트명" value="' + u.att(edit ? edit.artist : (d0.artist || '')) + '" autocomplete="off"></div>' +
      '<div class="row" style="gap:10px">' +
      '<label class="fld" style="flex:1;margin-bottom:0"><span>원곡 키</span><select id="asKey">' + M.KEYS.map(k => '<option' + ((edit ? edit.key : (d0.key || 'C')) === k ? ' selected' : '') + '>' + k + '</option>').join('') + '</select></label>' +
      '<label class="fld" style="flex:1;margin-bottom:0"><span>BPM</span><input type="number" id="asBpm" min="40" max="220" value="' + (edit ? edit.bpm : (d0.bpm || 72)) + '"></label>' +
      '<button type="button" class="btn sm" id="asTap" style="align-self:flex-end;min-height:44px">탭 템포</button>' +
      '</div><p class="fine" id="asTapHint" style="margin:6px 0 0;min-height:16px">탭 템포: 박자에 맞춰 4번 눌러 주세요</p>' +
      '</div>' +
      ytFieldHtml(edit ? edit.yt : (d0.ytUrl || '')) +
      sheetAreaHtml() +
      (isAdd ? '<div class="card tight" style="box-shadow:none;border:1.5px solid var(--line);margin-bottom:10px"><label class="fld" style="margin:0"><span>📝 텍스트 코드·가사 메모 (선택)</span><textarea id="asCode" placeholder="A  E/G#  F#m7  D&#10;새벽마다 흘러오는 맑은 샘물" style="min-height:72px">' + u.esc(d0.textChords || '') + '</textarea></label></div>' : '') +
      '<p class="fine" id="asHint" style="margin:0 0 8px"></p>' +
      (edit ? '' : '<button type="button" class="btn primary big" id="asSave">곡 저장</button>');

    let pending = edit ? edit.sheets.map(s => ({ id: s.id, w: s.w || 0, h: s.h || 0 })) : ((d0.selectedPages || []).filter(p => p && p.id).map(p => ({ id: p.id, w: p.w || 0, h: p.h || 0 })));
    let pendingUrls = {};
    let pendingPins = null; /* v1.2.0: 곡 추가 화면에서 미리 찾아 둔 자동 파트 핀 */
    let savedFlag = false;

    let card = null;
    PC.modal.show(html, { onMount: function (c) { card = c; bind(); }, onClose: function () {
      /* 명시적으로 취소(✕·뒤로가기·바깥 탭)한 경우에만 임시저장 삭제 — 저장 성공 시엔 이미 지워져 있음 */
      if (isAdd && !savedFlag) { songDraft.clear(); try { pending.forEach(p => { if (p && p.id) PC.blobs.del(p.id); }); } catch (e) { } }
    } });
    function resetToBlank() {
      songDraft.clear();
      try { pending.forEach(p => { if (p && p.id) PC.blobs.del(p.id); }); } catch (e) { }
      pending = []; pendingUrls = {}; pendingPins = null;
    }
    function bind() {
      const titleEl = $('#asTitle', card), artistEl = $('#asArtist', card), keyEl = $('#asKey', card), bpmEl = $('#asBpm', card);
      const autoEl = $('#asAuto', card);
      const ytEl = $('#asYt', card);
      const codeEl = $('#asCode', card);
      const draftChip = $('#asDraftChip', card);
      const hint = $('#asHint', card);
      /* 입력할 때마다 즉시 localStorage 에 임시저장 */
      function saveDraft() {
        if (!isAdd || savedFlag || !titleEl) return;
        songDraft.write({
          title: titleEl.value, artist: artistEl.value, key: keyEl.value, bpm: bpmEl.value,
          ytUrl: ytEl ? ytEl.value : '', autoForm: autoEl ? !!autoEl.checked : true,
          memo: '', textChords: codeEl ? codeEl.value : '', contiId: contiId || null,
          selectedPages: pending.map(s => ({ id: s.id, w: s.w || 0, h: s.h || 0 }))
        });
      }
      [titleEl, artistEl, keyEl, bpmEl, ytEl, codeEl].forEach(el => { if (!el) return; el.addEventListener('input', saveDraft); el.addEventListener('change', saveDraft); });
      if (autoEl) autoEl.addEventListener('change', saveDraft);
      const draftReset = $('#asDraftReset', card);
      if (draftReset) draftReset.onclick = function () {
        resetToBlank();
        titleEl.value = ''; artistEl.value = ''; keyEl.value = 'C'; bpmEl.value = 72; if (ytEl) ytEl.value = ''; if (autoEl) autoEl.checked = true; if (codeEl) codeEl.value = '';
        if (draftChip) draftChip.hidden = true;
        renderThumbs(); refreshHint(); PC.toast('입력 내용을 초기화했어요');
      };
      function refreshHint() {
        if (!hint) return;
        const isAuto = autoEl ? autoEl.checked : false;
        hint.textContent = isAuto
          ? '저장하면 추천 송폼이 만들어져요. 실제로 부른 순서와 맞는지 곡 화면에서 확인해 주세요.'
          : (pending.length ? '악보와 링크만 저장하고 바로 끝내요. 송폼은 곡 화면에서 만들 수 있어요.' : '악보 사진이 있으면 저장할 수 있어요 — 아직 없어도 제목만으로 저장할 수 있어요.');
      }
      if (autoEl) autoEl.addEventListener('change', function () { if (!autoEl.checked) pendingPins = null; refreshHint(); updateAutoPinBtn(); });
      refreshHint();

      /* 탭 템포 */
      let taps = [];
      const tapBtn = $('#asTap', card), tapHint = $('#asTapHint', card);
      tapBtn.onclick = function () {
        const t = performance.now();
        if (taps.length && t - taps[taps.length - 1] > 2000) taps = [];
        taps.push(t); if (taps.length > 6) taps.shift();
        if (taps.length >= 2) {
          const gaps = []; for (let i = 1; i < taps.length; i++) gaps.push(taps[i] - taps[i - 1]);
          const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
          const bpm = Math.round(60000 / avg);
          if (bpm >= 40 && bpm <= 220) { bpmEl.value = bpm; tapHint.textContent = '탭 템포: ♩ ' + bpm + ' (' + taps.length + '번 탭)'; }
        } else tapHint.textContent = '탭 템포: 계속 박자에 맞춰 눌러 주세요…';
      };

      /* 유튜브 링크 방식 */
      $$('[data-ytmode]', card).forEach(b => b.onclick = function () {
        const mode = b.dataset.ytmode;
        if (mode === 'none') { ytEl.value = ''; ytEl.placeholder = '영상 없이 저장돼요'; PC.toast('영상 없이 저장해요'); }
        else if (mode === 'link') { ytEl.focus(); ytEl.placeholder = 'https://youtu.be/…'; }
        else {
          const q = (titleEl.value.trim() + ' ' + artistEl.value.trim()).trim();
          PC.plat.openUrl('https://www.youtube.com/results?search_query=' + encodeURIComponent(q || '찬양'));
        }
      });

      /* 악보 찾아보기 — 모달을 바꿔치지 않고 이 화면 안에서 펼쳐 입력 내용을 지킨다 */
      const findBtn = $('#asFindSheet', card), findPanel = $('#asFindPanel', card);
      findBtn.onclick = function () {
        const q = (titleEl.value.trim() + ' ' + (artistEl.value.trim() ? artistEl.value.trim() + ' ' : '') + '악보 코드').trim();
        if (!findPanel.hidden) { findPanel.hidden = true; return; }
        findPanel.innerHTML = '<p class="small muted" style="margin:0 0 8px">검색어: <b>' + u.esc(q) + '</b><br>브라우저에서 악보 사진을 <b>길게 눌러 복사</b>한 뒤 이 앱으로 돌아와 <b>Paste</b>를 누르면 바로 붙어요. 저장한 사진은 <b>Photos &amp; Files</b>로도 추가돼요.</p>' +
          '<div class="grid2"><button type="button" class="btn primary" id="fsNaver">네이버 이미지 검색</button>' +
          '<button type="button" class="btn ghost" id="fsGoogle">구글 이미지 검색</button></div>' +
          '<div class="row" style="margin-top:6px;justify-content:flex-end"><button type="button" class="btn sm ghost" id="fsClose">닫기</button></div>';
        findPanel.hidden = false;
        $('#fsGoogle', findPanel).onclick = () => PC.plat.openUrl('https://www.google.com/search?tbm=isch&q=' + encodeURIComponent(q));
        $('#fsNaver', findPanel).onclick = () => PC.plat.openUrl('https://search.naver.com/search.naver?where=image&query=' + encodeURIComponent(q));
        $('#fsClose', findPanel).onclick = () => { findPanel.hidden = true; };
        saveDraft();
      };

      /* 악보 추가 */
      function updateAutoPinBtn() {
        const btn = $('#asAutoPin', card), hint = $('#asAutoPinHint', card);
        if (!btn) return;
        const can = isAdd && pending.length > 0 && !!(autoEl && autoEl.checked);
        btn.disabled = !can;
        btn.textContent = pendingPins ? '✨ 자동 파트 배치 다시' : '✨ 자동 파트 배치';
        if (hint) hint.textContent = pendingPins ? ('핀 ' + pendingPins.length + '개 준비됨 — 저장하면 함께 담겨요 · 핀은 저장 후 끌어 미세 조정')
          : (!isAdd ? '' : (!autoEl || !autoEl.checked ? '송폼 자동 분석을 켜면 자동 파트 배치를 쓸 수 있어요' : (pending.length ? '눌러서 오선 단을 찾아 핀을 함께 놓아요' : '악보를 넣으면 오선 단을 찾아 핀을 함께 놓아요')));
      }
      function renderThumbs() {
        const host = $('#asSheetThumbs', card);
        host.innerHTML = pending.map((s, i) => '<div style="position:relative">' +
          '<img src="' + (pendingUrls[s.id] || '') + '" alt="악보 ' + (i + 1) + '" style="width:74px;height:96px;object-fit:cover;border-radius:10px;border:1.5px solid var(--line);display:block">' +
          '<button type="button" data-rmthumb="' + i + '" aria-label="빼기" style="position:absolute;top:-6px;right:-6px;width:24px;height:24px;border-radius:50%;border:none;background:#d94a3f;color:#fff;font-weight:800">✕</button>' +
          (pending.length > 1 ? '<span class="sheet-tag" style="left:4px;top:auto;bottom:4px;padding:1px 6px">' + (i + 1) + '</span>' : '') + '</div>').join('');
        $$('[data-rmthumb]', host).forEach(b => b.onclick = async function () {
          const i = +b.dataset.rmthumb; const rm = pending.splice(i, 1)[0];
          if (rm && !edit) { try { await PC.blobs.del(rm.id); } catch (e) { } }
          pendingPins = null;
          renderThumbs(); refreshHint(); saveDraft();
        });
        refreshHint(); updateAutoPinBtn();
        if (isAdd && pending.length) saveDraft();
      }
      const autoPinBtn = $('#asAutoPin', card);
      if (autoPinBtn) autoPinBtn.onclick = async function () {
        if (!pending.length) { PC.toast('먼저 악보 사진을 넣어 주세요', 'err'); return; }
        const btn = autoPinBtn; btn.disabled = true; btn.textContent = '오선 찾는 중…';
        try {
          const systems = [];
          for (let i = 0; i < pending.length; i++) {
            let src = pendingUrls[pending[i].id];
            if (!src) { try { src = await PC.blobs.get(pending[i].id); if (src) pendingUrls[pending[i].id] = src; } catch (e) { } }
            if (!src) continue;
            const r = await PC.autoParts.detectFromSrc(src);
            r.systems.forEach(s => systems.push({ sheet: i, top: s.top, bottom: s.bottom, x: s.x }));
          }
          if (!systems.length) { pendingPins = null; PC.toast('오선을 찾지 못했어요 — 저장 후 파트 찍기에서 핀을 직접 찍어 주세요', 'err'); updateAutoPinBtn(); return; }
          const formLabels = (autoEl && autoEl.checked) ? M.suggestForm((titleEl.value || '').trim(), (artistEl.value || '').trim()) : ['A', 'B'];
          let letters = []; formLabels.forEach(l => { const p = M.partOf(l); if (p.part && letters.indexOf(p.part) < 0) letters.push(p.part); });
          if (!letters.length) letters = ['A', 'B'];
          pendingPins = PC.autoParts.planPins(systems, letters);
          PC.toast('오선 ' + systems.length + '단 감지 · 핀 ' + pendingPins.length + '개 준비 — 저장하면 함께 담겨요', 'ok', 3000);
        } catch (e) { pendingPins = null; PC.toast('자동 배치를 하지 못했어요', 'err'); }
        updateAutoPinBtn(); refreshHint();
      };
      async function addSheets(files) {
        for (const f of files) {
          try { const sh = await fileToSheet(f); pending.push({ id: sh.id, w: sh.w, h: sh.h }); pendingUrls[sh.id] = sh.preview; pendingPins = null; }
          catch (e) { PC.toast(e.message || '사진을 읽지 못했어요', 'err'); }
        }
        renderThumbs();
      }
      for (const sh of pending) { const cu = PC.imgStore.url(sh.id); if (cu) pendingUrls[sh.id] = cu; else PC.blobs.get(sh.id).then(url => { if (url) { pendingUrls[sh.id] = url; renderThumbs(); } }); }
      if (pending.length) renderThumbs();
      updateAutoPinBtn();

      const fileIn = $('#asFile', card), camIn = $('#asCam', card);
      $('#asBtnFile', card).onclick = () => fileIn.click();
      $('#asBtnCam', card).onclick = () => camIn.click();
      fileIn.onchange = () => { if (fileIn.files && fileIn.files.length) addSheets(Array.from(fileIn.files)); fileIn.value = ''; };
      camIn.onchange = () => { if (camIn.files && camIn.files.length) addSheets(Array.from(camIn.files)); camIn.value = ''; };
      function pasteText(t) {
        const s = String(t || '').trim(); if (!s) { PC.toast('클립보드에 사진이 없어요', 'err'); return; }
        if (M.ytId(s) || /^https?:\/\//i.test(s)) {
          if (ytEl && !ytEl.value.trim()) { ytEl.value = s; saveDraft(); PC.toast('복사한 링크를 원곡 링크에 붙여넣었어요'); return; }
        }
        if (titleEl && !titleEl.value.trim() && s.length <= 60) { titleEl.value = s; saveDraft(); PC.toast('복사한 글을 제목에 붙여넣었어요'); return; }
        if (codeEl) { codeEl.value = (codeEl.value ? codeEl.value + '\n' : '') + s; saveDraft(); PC.toast('복사한 글을 텍스트 코드·가사 메모에 붙여넣었어요'); return; }
        PC.toast('클립보드에 사진이 없어요', 'err');
      }
      $('#asBtnPaste', card).onclick = async function () {
        try {
          /* 안드로이드 WebView: 네이티브 ClipboardManager 로 이미지(content URI)·텍스트 모두 읽기 */
          const native = PC.plat.readClipboard ? PC.plat.readClipboard() : null;
          if (native) {
            if (native.type === 'image' && native.dataUrl) { await addSheets([native.dataUrl]); PC.toast('붙여넣었어요 (1장)'); return; }
            if (native.type === 'text' && native.text) { pasteText(native.text); return; }
            if (native.type === 'none') { PC.toast('클립보드에 사진이 없어요 — 악보 사진을 길게 눌러 복사해 보세요', 'err'); return; }
            throw new Error(native.message || '클립보드를 읽지 못했어요 — Photos & Files를 눌러 주세요');
          }
          if (!navigator.clipboard || !navigator.clipboard.read) throw new Error('이 기기에서는 붙여넣기 버튼을 지원하지 않아요. Photos & Files를 눌러 주세요.');
          const items = await navigator.clipboard.read();
          let added = 0, textPasted = false;
          for (const it of items) {
            const type = it.types.find(t => t.indexOf('image/') === 0);
            if (type) { const blob = await it.getType(type); await addSheets([blob]); added++; }
            else if (!added && it.types.indexOf('text/plain') >= 0) { const t = await it.getType('text/plain'); pasteText(await t.text()); textPasted = true; }
          }
          if (added) PC.toast('붙여넣었어요 (' + added + '장)');
          else if (!textPasted) PC.toast('클립보드에 사진이 없어요', 'err');
        } catch (e) { PC.toast((e && e.message) || '붙여넣지 못했어요 — Photos & Files를 눌러 주세요', 'err'); }
      };

      /* 저장 */
      const saveBtn = $('#asSave', card);
      if (saveBtn) saveBtn.onclick = async function () {
        const title = titleEl.value.trim();
        if (!title) { PC.toast('곡 제목을 입력해 주세요', 'err'); titleEl.focus(); return; }
        const key = keyEl.value, bpm = u.clamp(parseInt(bpmEl.value, 10) || 72, 40, 220);
        const yt = M.ytId(ytEl.value) || ytEl.value.trim();
        const autoMode = autoEl ? autoEl.checked : false;
        const now = u.now();
        const song = PC.normSong({
          id: u.uid('s'), title, artist: artistEl.value.trim(), key, bpm, yt,
          code: codeEl ? codeEl.value.trim() : '',
          sheets: pending.map(s => ({ id: s.id, w: s.w, h: s.h })),
          pins: (autoMode && pendingPins && pendingPins.length) ? pendingPins.map(p => ({ id: u.uid('p'), label: p.label, sheet: Math.min(p.sheet, Math.max(0, pending.length - 1)), x: p.x, y: p.y })) : [],
          form: autoMode ? M.suggestForm(title, artistEl.value.trim()).map(l => ({ id: u.uid('sl'), label: l })) : [],
          status: autoMode ? 'check' : 'ok', notation: PC.state.settings.notation, createdAt: now, updatedAt: now
        });
        PC.state.songs.push(song);
        PC.saveState();
        savedFlag = true; songDraft.clear();
        PC.modal.close();
        PC.toast(autoMode ? '저장했어요 · 추천 송폼을 확인해 보세요' : '저장했어요', 'ok');
        if (opts.onSaved) opts.onSaved(song);
        else if (contiId && PC.addSongToConti) { Promise.resolve(PC.addSongToConti(contiId, song)).then(ok => { if (!ok) PC.ui.go('song', song.id); }); }
        else PC.ui.go('song', song.id);
      };

      if (edit) bindEditCard(card, edit, pending, pendingUrls, renderThumbs);
    }
  }
  PC.openSongModal = openSongModal;

  /* 곡 정보 수정 모달의 저장 버튼 */
  function bindEditCard(card, song, pending, pendingUrls, renderThumbs) {
    const head = card.querySelector('.m-head h2');
    const foot = document.createElement('button');
    foot.type = 'button'; foot.className = 'btn primary big'; foot.id = 'asSaveEdit'; foot.textContent = '수정 저장';
    card.appendChild(foot);
    foot.onclick = function () {
      const title = $('#asTitle', card).value.trim();
      if (!title) { PC.toast('곡 제목을 입력해 주세요', 'err'); return; }
      song.title = title;
      song.artist = $('#asArtist', card).value.trim();
      song.key = $('#asKey', card).value;
      song.bpm = u.clamp(parseInt($('#asBpm', card).value, 10) || 72, 40, 220);
      const yv = $('#asYt', card).value.trim();
      song.yt = M.ytId(yv) || yv;
      song.sheets = pending.map(s => ({ id: s.id, w: s.w, h: s.h }));
      if (song.newKey && u.esc(song.newKey) === song.key) song.newKey = null;
      PC.touch(song); PC.saveState();
      PC.modal.close(); PC.toast('수정했어요', 'ok'); PC.render();
    };
  }

  /* ══════════════════ 악보 렌더 도우미 (곡 상세 · PDF · 예배 모드 공용) ══════════════════ */
  function pinsHtml(song, si, opts) {
    opts = opts || {};
    const hot = opts.hotPart || null;
    return (song.pins || []).filter(p => p.sheet === si).map(p => {
      let cls = 'pin';
      if (hot) cls += (p.label === hot) ? ' hot' : ' dim';
      if (opts.selPin === p.id) cls += ' sel';
      return '<button type="button" class="' + cls + '" data-pin="' + p.id + '" data-label="' + u.att(p.label) + '" style="left:' + (p.x * 100).toFixed(2) + '%;top:' + (p.y * 100).toFixed(2) + '%;--pc:' + slotColor(song, p.label) + '" tabindex="-1">' + u.esc(p.label) + '</button>';
    }).join('');
  }
  PC.pinsHtml = pinsHtml;

  function paintInk(cv, song, si) {
    if (!cv) return;
    const ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, cv.width, cv.height);
    const W = cv.width, H = cv.height;
    const strokes = (song.strokes || []).filter(s => s.sheet === si);
    for (const st of strokes) {
      const pts = st.pts || []; if (!pts.length) continue;
      const mode = st.mode || 'pen';
      ctx.save();
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      const baseW = Math.max(1, (st.size || 5) / 1000 * W);
      if (mode === 'hl') { ctx.globalAlpha = 0.32; ctx.lineWidth = baseW * 2.6; ctx.strokeStyle = st.color || '#ffe066'; ctx.globalCompositeOperation = 'source-over'; }
      else if (mode === 'er') { ctx.globalCompositeOperation = 'destination-out'; ctx.lineWidth = baseW * 2.4; ctx.strokeStyle = 'rgba(0,0,0,1)'; ctx.globalAlpha = 1; }
      else { ctx.globalAlpha = 1; ctx.lineWidth = baseW; ctx.strokeStyle = st.color || '#d94a3f'; ctx.globalCompositeOperation = 'source-over'; }
      ctx.beginPath();
      ctx.moveTo(pts[0][0] * W, pts[0][1] * H);
      if (pts.length === 1) { ctx.lineTo(pts[0][0] * W + 0.5, pts[0][1] * H + 0.5); }
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0] * W, pts[i][1] * H);
      ctx.stroke();
      ctx.restore();
    }
  }
  PC.paintInk = paintInk;

  function sheetWrapHtml(song, si, opts) {
    opts = opts || {};
    const sh = song.sheets[si]; if (!sh) return '';
    return '<div class="sheet-wrap' + (opts.margin ? ' margin' : '') + (opts.noBorder ? ' no-border' : '') + (opts.drawing ? ' drawing' : '') + '" data-sheet="' + si + '">' +
      '<img class="score" alt="악보 ' + (si + 1) + '" loading="lazy" decoding="async">' +
      '<canvas class="ink"></canvas>' +
      '<div class="pins">' + (opts.pins === false ? '' : pinsHtml(song, si, opts)) + '</div>' +
      '</div>';
  }
  PC.sheetWrapHtml = sheetWrapHtml;

  /* 악보 DOM 에 이미지·필기 캔버스·핀 상호작용 연결 (v1.2.0: 그리기 모드에서만 touch-action: none) */
  function mountSheets(root, song, opts) {
    opts = opts || {};
    const mode = opts.mode || 'view';
    const wraps = $$('.sheet-wrap', root);
    wraps.forEach(wrap => {
      const si = +wrap.dataset.sheet; const sh = song.sheets[si]; if (!sh) return;
      const img = $('img.score', wrap), cv = $('canvas.ink', wrap);
      if (mode === 'draw') wrap.classList.add('drawing'); else wrap.classList.remove('drawing');
      const setUrl = url => { if (!url) return; if (img.src !== url) img.src = url; };
      const cached = PC.imgStore.url(sh.id);
      if (cached) setUrl(cached);
      else PC.blobs.get(sh.id).then(url => { if (url) setUrl(url); else { img.alt = '악보 이미지를 찾을 수 없어요'; } });

      const fit = () => {
        const r = wrap.getBoundingClientRect(); if (r.width < 5) return;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const cw = Math.round(r.width * dpr), chh = Math.round(r.height * dpr);
        if (cw < 2 || chh < 2) return;
        if (cv.width !== cw || cv.height !== chh) { cv.width = cw; cv.height = chh; }
        paintInk(cv, song, si);
      };
      if (window.ResizeObserver) { const ro = new ResizeObserver(() => fit()); ro.observe(wrap); }
      if (img.complete) fit(); else img.addEventListener('load', fit);
      setTimeout(fit, 60); setTimeout(fit, 300);

      if (opts.onPinDown) $$('.pin', wrap).forEach(p => { p.style.pointerEvents = 'auto'; p.addEventListener('pointerdown', e => opts.onPinDown(e, p, wrap)); });
      else $$('.pin', wrap).forEach(p => { p.style.pointerEvents = 'none'; });
      if (opts.onPointDown) wrap.addEventListener('pointerdown', e => opts.onPointDown(e, wrap, cv, si));
    });
  }
  PC.mountSheets = mountSheets;

  /* ══════════════════ 자동 파트 배치 v1.2.0 (온디바이스 오선 단 감지 — Canvas 가로 잉크 투영) ══════════════════
     정직한 범위: 오선 줄(3~7줄 묶음)의 위치만 찾습니다. 가사·마디 판독은 AI 없이 불가하므로
     송폼 순서(A·B·C)대로 각 단 시작 위치에 핀을 놓고, 사용자가 핀을 끌어 미세 조정합니다. */
  const autoParts = PC.autoParts = {
    MAXW: 720,
    /* 픽셀 배열에서 오선 단 목록을 찾는다 — 반환: [{top, bottom, x}] (0~1 비율) */
    analyzePixels(data, W, H, TH) {
      const th = TH || 218;
      const GAP = Math.max(2, Math.round(W / 240));        /* 안티에일리어싱으로 생긴 1~3px 틈을 메운다 */
      const MIN_RUN = 0.42 * W;                            /* 가로로 이미지 폭의 42% 이상 이어진 줄 = 오선 줄 */
      const maxThick = Math.max(3, Math.round(H * 0.012)); /* 너무 두꺼우면 색 막대·제목 배경 등 */
      const lineRows = [];
      let cur = null;
      for (let y = 0; y < H; y++) {
        const base = y * W * 4;
        let runStart = -1, lastInk = -1, best = 0, bestStart = 0;
        for (let x = 0; x < W; x++) {
          const i = base + x * 4;
          const l = (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000;
          const ink = data[i + 3] > 40 && l < th;
          if (ink) { if (runStart < 0) runStart = x; lastInk = x; }
          else if (runStart >= 0 && x - lastInk > GAP) {
            const len = lastInk - runStart + 1;
            if (len > best) { best = len; bestStart = runStart; }
            runStart = -1;
          }
        }
        if (runStart >= 0) { const len = lastInk - runStart + 1; if (len > best) { best = len; bestStart = runStart; } }
        if (best >= MIN_RUN) {
          if (cur && y - cur.y1 <= 1) { cur.y1 = y; if (bestStart < cur.left) cur.left = bestStart; }
          else { if (cur) lineRows.push(cur); cur = { y0: y, y1: y, left: bestStart }; }
        }
      }
      if (cur) lineRows.push(cur);
      /* 두꺼운 덩어리(색 막대·채운 배경 등)는 오선 줄이 아니다 */
      const lines = lineRows.filter(g => (g.y1 - g.y0 + 1) <= maxThick).map(g => ({ y: (g.y0 + g.y1) / 2, left: g.left / W }));
      if (lines.length < 3) return [];
      /* 오선 한 줄 안 간격 추정 — 이웃 줄 간격의 중앙값 */
      const gaps = [];
      for (let i = 1; i < lines.length; i++) gaps.push(lines[i].y - lines[i - 1].y);
      gaps.sort((a, b) => a - b);
      const step = Math.max(2, gaps[Math.floor(gaps.length / 2)] || 6);
      /* 3~7줄을 한 오선으로 묶는다 — 간격이 step*1.55 보다 크면 다음 오선 */
      const staves = [];
      let grp = [lines[0]];
      const flush = () => {
        if (grp.length >= 3) {
          const top = grp[0].y, bottom = grp[grp.length - 1].y;
          if (bottom - top <= H * 0.15) staves.push({ top, bottom, left: Math.min.apply(null, grp.map(l => l.left)) });
        }
        grp = [];
      };
      for (let i = 1; i < lines.length; i++) {
        const gap = lines[i].y - lines[i - 1].y;
        if (grp.length < 7 && gap <= step * 1.55 && gap >= step * 0.45) grp.push(lines[i]);
        else { flush(); grp = [lines[i]]; }
      }
      flush();
      if (!staves.length) return [];
      /* 큰보표(피아노 두 단)처럼 가까운 오선은 한 단으로 합친다 */
      const hs = staves.map(s => s.bottom - s.top).sort((a, b) => a - b);
      const staffH = Math.max(4, hs[Math.floor(hs.length / 2)]);
      const out = [];
      for (const s of staves) {
        const last = out[out.length - 1];
        if (last && s.top - last.bottom < staffH * 2.2) { last.bottom = s.bottom; last.left = Math.min(last.left, s.left); }
        else out.push({ top: s.top, bottom: s.bottom, left: s.left });
      }
      return out.map(s => ({ top: s.top / H, bottom: s.bottom / H, x: Math.max(0.005, s.left - 0.012) }));
    },
    async detectFromSrc(src) {
      const t0 = performance.now();
      let im;
      try { im = await loadImage(src); } catch (e) { return { systems: [], ms: 0 }; }
      const natW = im.naturalWidth || im.width, natH = im.naturalHeight || im.height;
      if (!natW || !natH) return { systems: [], ms: 0 };
      const scale = Math.min(1, autoParts.MAXW / natW);
      const W = Math.max(60, Math.round(natW * scale)), H = Math.max(60, Math.round(natH * scale));
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
      ctx.drawImage(im, 0, 0, W, H);
      let data; try { data = ctx.getImageData(0, 0, W, H).data; } catch (e) { return { systems: [], ms: 0 }; }
      /* 종이 밝기 추정(밝은 쪽 75%)에서 임계값을 정해 사진·스캔 모두에서 오선을 잡는다 */
      const hist = new Uint32Array(26); let cnt = 0;
      for (let i = 0; i < data.length; i += 4 * 17) {
        const l = (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000;
        hist[Math.min(25, Math.floor(l / 10))]++; cnt++;
      }
      let acc = 0, p75 = 250;
      for (let k = 0; k < 26; k++) { acc += hist[k]; if (acc >= cnt * 0.75) { p75 = k * 10 + 5; break; } }
      const TH = Math.max(110, Math.min(236, p75 - 22));
      const systems = autoParts.analyzePixels(data, W, H, TH);
      return { systems, ms: Math.round((performance.now() - t0) * 10) / 10 };
    },
    /* 송폼의 파트 글자(A·B·C…)를 단 시작 위치에 고르게 배치 */
    planPins(systems, letters) {
      const pins = []; if (!systems.length || !letters.length) return pins;
      const n = systems.length, L = letters.length, used = {};
      for (let i = 0; i < L; i++) {
        const idx = L === 1 ? 0 : (n >= L ? Math.round(i * (n - 1) / (L - 1)) : i % n);
        const s = systems[idx];
        const k = used[idx] = (used[idx] || 0) + 1;
        pins.push({
          label: letters[i], sheet: s.sheet || 0,
          x: Math.round(u.clamp(s.x, 0.006, 0.6) * 1000) / 1000,
          y: Math.round(u.clamp(s.top - 0.006 + (k - 1) * 0.035, 0.004, 0.97) * 1000) / 1000
        });
      }
      return pins;
    },
    lettersFor(song) {
      let letters = M.partLetters((song && song.form) || []);
      if (!letters.length) letters = ['A', 'B'];
      return letters;
    },
    /* 곡의 모든 장에서 오선 단을 찾아 핀 계획을 돌려준다 */
    async analyzeSong(song) {
      const t0 = performance.now();
      const systems = [];
      for (let si = 0; si < song.sheets.length; si++) {
        const sh = song.sheets[si]; if (!sh) continue;
        let src = PC.imgStore.url(sh.id); if (!src) { try { src = await PC.blobs.get(sh.id); } catch (e) { } }
        if (!src) continue;
        const r = await autoParts.detectFromSrc(src);
        r.systems.forEach(s => systems.push({ sheet: si, top: s.top, bottom: s.bottom, x: s.x }));
      }
      const letters = autoParts.lettersFor(song);
      const pins = autoParts.planPins(systems, letters).map(p => ({ id: u.uid('p'), label: p.label, sheet: p.sheet, x: p.x, y: p.y }));
      return { systems: systems.length, pins, letters, ms: Math.round((performance.now() - t0) * 10) / 10 };
    }
  };

  /* ══════════════════ 곡 상세 ══════════════════ */
  const ui = {
    songId: null, vk: 'orig', tab: 'view', pinLabel: null, selSlot: null, selPin: null,
    tool: 'pen', color: '#d94a3f', hlColor: '#ffe066', size: 5, margin: false
  };
  PC.curSongUI = ui;
  let hist = { songId: null, undo: [], redo: [] };
  function pushHist(song) {
    if (hist.songId !== song.id) hist = { songId: song.id, undo: [], redo: [] };
    hist.undo.push(JSON.stringify(song.strokes)); if (hist.undo.length > 30) hist.undo.shift(); hist.redo = [];
  }
  function undoStrokes(song) { if (hist.songId !== song.id || !hist.undo.length) return; hist.redo.push(JSON.stringify(song.strokes)); song.strokes = JSON.parse(hist.undo.pop()); PC.touch(song); PC.saveState(); refreshInk(song); }
  function redoStrokes(song) { if (hist.songId !== song.id || !hist.redo.length) return; hist.undo.push(JSON.stringify(song.strokes)); song.strokes = JSON.parse(hist.redo.pop()); PC.touch(song); PC.saveState(); refreshInk(song); }
  function refreshInk(song) {
    const scr = screen(); if (!scr) return;
    const sheets = $('#sheets', scr); if (!sheets) return;
    const wraps = $$('.sheet-wrap', sheets);
    wraps.forEach(w => { const si = +w.dataset.sheet; paintInk($('canvas.ink', w), song, si); });
    const ub = $('#btnInkUndo', scr), rb = $('#btnInkRedo', scr);
    if (ub) ub.disabled = !(hist.songId === song.id && hist.undo.length);
    if (rb) rb.disabled = !(hist.songId === song.id && hist.redo.length);
  }

  function curKey(song) {
    if (ui.vk === 'new' && song.newKey) return song.newKey;
    return song.key;
  }

  /* ── 곡 상세 화면을 구역별로 나눈다 (v1.2.0: 탭·송폼·메모 변경 때 악보 전체를 다시 그리지 않기 위해) ── */
  function topHtml(song) {
    const key = curKey(song);
    const ytId = M.ytId(song.yt);
    let h = '';
    /* 상단 */
    h += '<div class="topbar">' +
      '<button type="button" class="iconbtn" data-go="songs" aria-label="뒤로">‹</button>' +
      '<div class="ttl"><h1 id="songTitle">' + u.esc(song.title) + '</h1><p>' + u.esc(song.artist || '아티스트 없음') + '</p></div>' +
      '<button type="button" class="iconbtn" id="btnSongEdit" title="곡 정보 수정" aria-label="곡 정보 수정">✎</button>' +
      '<button type="button" class="iconbtn" id="btnSongMenu" title="더보기" aria-label="더보기">⋯</button>' +
      '</div>';
    /* 키 · BPM · 자동 저장 */
    h += '<div class="card tight">' +
      '<div class="row wrap" style="gap:8px">' +
      '<span class="keybadge" id="keyBadge">' + u.esc(key) + '</span>' +
      '<button type="button" class="btn sm ghost" id="btnTranspose">＋ 전조</button>' +
      '<button type="button" class="btn sm ghost" id="btnBpm">♩ <span id="bpmVal">' + (song.bpm || 72) + '</span></button>' +
      '<span class="spacer"></span>' +
      '<span class="small" id="autoSaved" style="color:var(--green);font-weight:700">✓ 자동 저장됨</span>' +
      '</div>' +
      (song.newKey ? '<div class="row" style="margin-top:8px" id="keyTabs">' +
        '<button type="button" class="pill' + (ui.vk === 'orig' ? ' on' : '') + '" data-vk="orig">원본 ' + u.esc(song.key) + '</button>' +
        '<button type="button" class="pill' + (ui.vk === 'new' ? ' on' : '') + '" data-vk="new">' + u.esc(song.newKey) + '키 (변경)</button>' +
        '<span class="small muted" style="align-self:center">' + (ui.vk === 'new' ? '변경 키로 보는 중 — 텍스트 코드표가 자동 전조돼요' : '원본 키로 보는 중') + '</span></div>' : '') +
      '</div>';

    /* 원곡 영상 — v1.3.0: 화면 안 인라인 재생(songform-builder 스타일).
       닫힌 카드(썸네일+원곡 영상+›) → 누르면 그 자리에 16:9 플레이어가 펼쳐지며 즉시 재생,
       아래에 좌측 '유튜브에서 보기' / 우측 '접기' 두 링크만.
       APK(file://)는 메인 WebView 에 iframe 을 넣지 않고(오류 153 원인) 네이티브 자식 WebView 를
       placeholder 좌표에 맞춰 올린다(PraiseConti.showInlineYouTube / syncInlineYouTubeRect / hideInlineYouTube). */
    if (ytId) {
      h += '<div class="card tight yt-card" id="ytCard" role="button" tabindex="0" aria-label="원곡 영상 재생" aria-expanded="false">' +
        '<div class="yt-thumb"><img class="yt-thumb-img" src="https://img.youtube.com/vi/' + u.att(ytId) + '/hqdefault.jpg" alt="" decoding="async" referrerpolicy="no-referrer"><span class="yt-play">▶</span></div>' +
        '<div class="yt-info"><b>원곡 영상</b><span class="small muted">눌러서 여기서 바로 들어보세요</span></div>' +
        '<span class="yt-chev" aria-hidden="true">›</span>' +
        '</div>' +
        '<div id="ytEmbedWrap" class="yt-inline" hidden>' +
        '<div class="yt-inline-slot" id="ytInlineSlot"><div id="ytEmbed" class="yt-embed"></div></div>' +
        '<div class="yt-inline-links">' +
        '<button type="button" class="yt-link" id="ytOpenExt">유튜브에서 보기</button>' +
        '<button type="button" class="yt-link" id="ytClose">접기</button></div>' +
        '<p class="yt-block-note" id="ytBlockNote" hidden>이 영상은 올린 사람이 다른 곳에서의 재생(임베드)을 막아 두었어요. <b>유튜브에서 보기</b>로 바로 열 수 있어요.</p>' +
        '</div>';
    } else {
      h += '<div class="card tight" id="ytCard" style="display:flex;align-items:center;gap:10px">' +
        '<div style="width:74px;height:48px;border-radius:10px;background:#eef0f7;color:var(--sub);display:flex;align-items:center;justify-content:center;font-size:20px;flex:none">▶</div>' +
        '<div style="flex:1;min-width:0"><b style="display:block">원곡 영상 없음</b><span class="small muted">유튜브 링크를 추가해 두면 여기서 바로 들어요</span></div>' +
        '<button type="button" class="btn sm ghost" id="ytAdd">링크 추가</button></div>';
    }
    h += '<div class="card tight" id="loopRow" style="display:flex;align-items:center;gap:10px;cursor:pointer">' +
      '<span style="font-size:18px">🔁</span><div style="flex:1;min-width:0"><b style="display:block">구간 연습</b><span class="small muted">파트 하나만 반복해서 들어요</span></div>' +
      '<span class="small muted" id="loopChev">›</span></div>' +
      '<div class="notice gray2" id="loopHint" hidden style="margin:-6px 0 12px">파트 하나만 반복해서 들어요 — 아래 <b>전개 띠의 파트를 누르면</b> 그 파트 핀만 크게 강조돼요. 유튜브 앱의 구간 반복(반복 재생)과 함께 쓰면 좋아요.</div>';
    return h;
  }

  function formSecHtml(song) {
    const st = PC.state;
    const notation = song.notation || st.settings.notation;
    let h = '';
    /* 송폼 편집기 */
    h += '<div class="sec-h"><h2>송폼 · 전개</h2><span class="small muted">' + (song.form.length ? song.form.length + '개 파트' : '아직 없음') + '</span></div>';
    h += '<div class="card">';
    h += '<div class="row wrap" style="margin-bottom:10px;gap:6px">' +
      '<button type="button" class="pill' + (notation === 'ABC' ? ' on' : '') + '" data-notation="ABC">A·B·C</button>' +
      '<button type="button" class="pill' + (notation === 'VCH' ? ' on' : '') + '" data-notation="VCH">Verse·Chorus</button>' +
      '<span class="spacer"></span>' +
      '<button type="button" class="btn sm ghost" id="btnPartEdit">🎨 파트 이름·색</button></div>';
    if (song.form.length) {
      h += '<div class="lane" id="lane">' + song.form.map(sl =>
        '<button type="button" class="slot' + (ui.selSlot === sl.id ? ' sel' : '') + (notation === 'VCH' ? ' vch' : '') + '" data-slot="' + sl.id + '" ' + slotStyle(song, sl.label) + '>' + u.esc(M.dispLabel(sl.label, song, notation)) + '</button>'
      ).join('') + '</div>';
      h += '<div class="slot-tools" id="slotTools">' + (ui.selSlot ? (
        '<button type="button" class="tool-btn" id="slotLeft">‹ 앞으로</button>' +
        '<button type="button" class="tool-btn" id="slotRight">뒤로 ›</button>' +
        '<button type="button" class="tool-btn" id="slotDel" style="color:#b42318">✕ 삭제</button>'
      ) : '<span class="fine">블록을 누르고 끌어서 순서를 바꿔요 · 누르면 앞/뒤·삭제 버튼이 나와요</span>') + '</div>';
    } else {
      h += '<p class="fine" style="margin:4px 0 8px">전개가 아직 없어요. 아래에서 파트를 추가하거나 <b>추천 송폼</b>으로 시작해 보세요.</p>';
    }
    h += '<div class="slot-add" style="margin-top:8px">' +
      '<button type="button" class="btn sm ghost" id="btnAddSlot">＋ 파트 추가</button>' +
      '<button type="button" class="btn sm ghost" id="btnSuggestForm">✨ 추천 송폼</button></div>';
    h += '</div>';
    /* 상태 */
    h += '<div class="card tight" id="statusCard">' +
      '<div class="row">' +
      (song.status === 'check'
        ? '<span class="chip amber">⚠ 검토 필요</span><span class="small muted grow">자동 추천 송폼이에요. 실제로 부른 순서와 맞는지 확인해 주세요.</span>'
        : '<span class="chip green">✓ 확인 완료</span><span class="small muted grow">송폼을 확인했어요.</span>') +
      '<button type="button" class="btn sm ' + (song.status === 'check' ? 'primary' : 'ghost') + '" id="btnStatusToggle">' + (song.status === 'check' ? '확인 완료' : '검토 필요로') + '</button>' +
      '</div></div>';
    return h;
  }

  /* 악보 카드 위쪽 도구(탭·노트·핀 도구·필기 도구) — 악보(#sheets)와 분리해 이 부분만 다시 그린다 */
  function sheetToolsHtml(song) {
    let h = '';
    h += '<div class="tabs-scroll" role="tablist">' +
      '<button type="button" class="pill' + (ui.tab === 'share' ? ' on' : '') + '" data-stab="share">공유 필기</button>' +
      '<button type="button" class="pill' + (ui.tab === 'leader' ? ' on' : '') + '" data-stab="leader">인도자 노트</button>' +
      '<button type="button" class="pill' + (ui.tab === 'draw' ? ' on' : '') + '" data-stab="draw">필기</button>' +
      '<button type="button" class="pill' + (ui.tab === 'pin' ? ' on' : '') + '" data-stab="pin">파트 찍기</button>' +
      '<button type="button" class="pill' + (ui.tab === 'view' ? ' on' : '') + '" data-stab="view">악보</button>' +
      '</div>';
    if (ui.tab === 'share' || ui.tab === 'leader') {
      const tn = ui.tab; const notes = song.notes.filter(n => n.tab === tn);
      h += '<div class="notes-list" id="notesPanel" data-ntab="' + tn + '" style="margin-bottom:8px">' +
        (notes.length ? notes.map(n => '<div class="note" data-note="' + n.id + '"><span class="ntext">' + u.esc(n.text) + '</span><button type="button" class="nx" data-delnote="' + n.id + '" aria-label="삭제">✕</button></div>').join('')
          : '<p class="fine" style="margin:0 0 6px">' + (tn === 'share' ? '팀과 함께 보는 메모를 적어 보세요 (예: 2절 앞에서 드럼 브레이크)' : '인도자만 보는 메모를 적어 보세요 (예: 1절 후렴 두 번)') + '</p>') +
        '<textarea id="noteInput" placeholder="메모를 입력하고 추가를 눌러 주세요" style="min-height:56px"></textarea>' +
        '<button type="button" class="btn sm primary" id="noteAdd" style="margin-top:6px">노트 추가</button></div>';
    }
    if (ui.tab === 'pin') {
      const letters = M.partLetters(song.form); if (!letters.length) ['A', 'B'].forEach(l => { if (letters.indexOf(l) < 0) letters.push(l); });
      if (!ui.pinLabel || letters.indexOf(ui.pinLabel) < 0) ui.pinLabel = letters[0];
      h += '<div class="autopin-row">' +
        '<button type="button" class="btn sm primary" id="btnAutoPin">✨ 자동 파트 배치</button>' +
        '<span class="fine" id="autoPinHint">악보의 오선 단을 자동으로 찾아 ' + u.esc(letters.join('·')) + ' 핀을 단 시작에 놓아요. 가사·마디 판독은 AI 없이 불가하므로 배치 후 핀을 끌어 미세 조정하세요.</span></div>';
      h += '<div class="draw-tools" id="pinTools">' +
        '<span class="small" style="font-weight:700">찍을 파트</span>' +
        letters.map(l => '<button type="button" class="tool-btn' + (ui.pinLabel === l ? ' on' : '') + '" data-pinlabel="' + l + '" style="' + slotStyle(song, l) + ';' + (ui.pinLabel === l ? 'opacity:1;' : 'background:#fff;color:var(--ink)') + '">' + u.esc(l) + '</button>').join('') +
        '<span class="spacer"></span>' +
        '<button type="button" class="tool-btn" id="pinDel" ' + (ui.selPin ? '' : 'disabled') + ' style="color:#b42318">선택한 핀 삭제</button>' +
        '</div>' +
        '<p class="fine" style="margin:-2px 0 8px">악보를 탭하면 그 위치에 파트 핀을 찍어요. 핀을 끌어 옮길 수 있고, 누르면 선택돼요. 예배 모드에서 현재 파트 핀만 크게 빛나요.</p>';
    }
    if (ui.tab === 'draw') {
      const cols = ['#d94a3f', '#1b1f3b', '#3b6fd8', '#16a34a'];
      const hcols = ['#ffe066', '#ff9eb5', '#a5d8ff'];
      h += '<div class="draw-tools" id="drawTools">' +
        '<button type="button" class="tool-btn' + (ui.tool === 'pen' ? ' on' : '') + '" data-tool="pen">✏️ 펜</button>' +
        '<button type="button" class="tool-btn' + (ui.tool === 'hl' ? ' on' : '') + '" data-tool="hl">🖍️ 형광펜</button>' +
        '<button type="button" class="tool-btn' + (ui.tool === 'er' ? ' on' : '') + '" data-tool="er">🧽 지우개</button>' +
        (ui.tool === 'hl' ? hcols : cols).map(c => '<button type="button" class="swatch' + ((ui.tool === 'hl' ? ui.hlColor : ui.color) === c ? ' on' : '') + '" data-dcolor="' + c + '" style="background:' + c + '" aria-label="색"></button>').join('') +
        '<input type="range" class="size-range" id="drawSize" min="2" max="14" value="' + ui.size + '" aria-label="굵기">' +
        '<button type="button" class="tool-btn" id="btnInkUndo">↩ 되돌리기</button>' +
        '<button type="button" class="tool-btn" id="btnInkRedo">↪ 다시</button>' +
        '<button type="button" class="tool-btn" id="btnInkClear" style="color:#b42318">🧹 전체 지우기</button>' +
        '</div>';
    }
    return h;
  }

  function sheetsInnerHtml(song) {
    return song.sheets.map((sh, i) => '<div class="sheet-card">' +
      '<div class="sheet-bar"><span class="sheet-num">악보 ' + (i + 1) + (song.sheets.length > 1 ? ' / ' + song.sheets.length : '') + '</span><span class="spacer"></span>' +
      '<button type="button" class="iconbtn sm" data-rmsheet="' + i + '" title="이 장 빼기" aria-label="이 장 빼기">✕</button></div>' +
      '<div class="sheet-wrap' + (ui.margin ? ' margin' : '') + (ui.tab === 'draw' ? ' drawing' : '') + '" data-sheet="' + i + '">' +
      '<img class="score" alt="악보 ' + (i + 1) + '" loading="lazy" decoding="async"><canvas class="ink"></canvas><div class="pins">' + pinsHtml(song, i, { selPin: ui.selPin }) + '</div>' +
      '</div></div>').join('');
  }

  function sheetsAreaHtml(song, withSheets) {
    let h = withSheets ? ('<div id="sheets">' + sheetsInnerHtml(song) + '</div>') : '';
    if (!song.sheets.length) {
      h += '<div class="empty" style="padding:14px"><span class="big-ico">🖼️</span>아직 악보 사진이 없어요.<br><b>+ 장 추가</b>로 악보 사진을 넣어 주세요.</div>';
    }
    h += '<div class="row wrap" style="margin-top:8px;gap:6px">' +
      '<button type="button" class="btn sm ghost" id="btnAddSheet">＋ 장 추가</button>' +
      '<button type="button" class="btn sm ghost" id="btnMargin">' + (ui.margin ? '여백 빼기' : '여백 넣기') + '</button>' +
      '<input type="file" id="sheetFileAdd" accept="image/*" multiple hidden>' +
      '<input type="file" id="sheetCamAdd" accept="image/*" capture="environment" hidden>' +
      '</div>';
    return h;
  }

  function codeSecHtml(song) {
    let h = '';
    h += '<div class="sec-h"><h2>텍스트 코드 · 가사 메모</h2><span class="small muted">자동 전조</span></div>';
    h += '<div class="card">' +
      '<label class="fld" style="margin-bottom:6px"><span>코드와 가사를 적어 두면 키를 바꿀 때 코드가 자동으로 변환돼요 (악보 이미지 안의 코드는 바뀌지 않아요)</span>' +
      '<textarea id="codeInput" placeholder="A  E/G#  F#m7  D&#10;새벽마다 흘러오는 맑은 샘물" style="min-height:96px">' + u.esc(song.code) + '</textarea></label>' +
      (song.newKey ? '<div class="small" style="font-weight:700;margin:4px 0 4px">' + u.esc(song.newKey) + '키 자동 전조 미리보기</div><pre class="pre" id="codePreview">' + u.esc(M.transposeText(song.code, song.key, song.newKey)) + '</pre>'
        : (song.code ? '<p class="fine" style="margin:2px 0 0">＋ 전조로 다른 키를 정하면 여기에 바뀐 코드가 보여요.</p>' : '')) +
      '</div>';
    return h;
  }

  function bottomHtml() {
    return '<div class="sticky-actions">' +
      '<div class="grid2"><button type="button" class="btn ghost" id="btnSongShare">🔗 카톡/링크 공유</button>' +
      '<button type="button" class="btn ghost" id="btnSongPdf">📄 PDF로 보기</button></div>' +
      '<div class="grid2"><button type="button" class="btn ghost" id="btnOtherKey">🎹 다른 키로 보기</button>' +
      '<button type="button" class="btn primary" id="btnAddToConti">＋ 콘티에 추가</button></div>' +
      '</div>';
  }

  function songHTML(song) {
    let h = '';
    h += '<div id="songTop">' + topHtml(song) + '</div>';
    h += '<div id="formSec">' + formSecHtml(song) + '</div>';
    h += '<div id="sheetSec"><div class="sec-h"><h2>악보 · 필기 · 파트</h2><span class="small muted">' + song.sheets.length + '장</span></div>';
    h += '<div class="card"><div id="sheetToolsHost">' + sheetToolsHtml(song) + '</div><div id="sheetsArea">' + sheetsAreaHtml(song, true) + '</div></div></div>';
    h += '<div id="codeSec">' + codeSecHtml(song) + '</div>';
    h += bottomHtml();
    return h;
  }

  PC.screens.song = function (id) {
    const song = PC.findSong(id);
    const scr = screen();
    if (!song) { PC.ui.go('songs'); return; }
    if (ui.songId !== id) { ui.songId = id; ui.vk = 'orig'; ui.tab = 'view'; ui.selSlot = null; ui.selPin = null; }
    if (ui.vk === 'new' && !song.newKey) ui.vk = 'orig';
    scr.innerHTML = songHTML(song);
    bindSong(song);
    if (PC.team && PC.team.loggedIn && PC.team.loggedIn() && !PC.team.can('edit')) {
      try { PC.toast('찬양팀·사용자는 보기·필기·노트만 쓸 수 있어요', 'ok', 2200); } catch (e) { }
    }
  };

  /* ── 구역별 다시 그리기 (악보 DOM·이미지는 그대로 두어 재디코딩·깜빡임을 없앤다) ── */
  function boundSong() { return ui.songId ? PC.findSong(ui.songId) : null; }
  function refreshForm(song) {
    song = song || boundSong(); if (!song) return;
    const scr = screen(); const el = $('#formSec', scr); if (!el) { PC.render(); return; }
    el.innerHTML = formSecHtml(song);
    bindForm(song);
  }
  function refreshSheetTools(song) {
    song = song || boundSong(); if (!song) return;
    const scr = screen(); const host = $('#sheetToolsHost', scr); if (!host) { PC.render(); return; }
    host.innerHTML = sheetToolsHtml(song);
    bindSheetTools(song);
    applySheetMode(song);
  }
  function refreshPins(song) {
    song = song || boundSong(); if (!song) return;
    const scr = screen();
    $$('#sheets .sheet-wrap', scr).forEach(wrap => {
      const si = +wrap.dataset.sheet; const pinsEl = $('.pins', wrap); if (!pinsEl) return;
      pinsEl.innerHTML = pinsHtml(song, si, { selPin: ui.selPin });
    });
  }
  function makePinDown(song) {
    return function (e, pinEl, wrap) {
      if (ui.tab !== 'pin') return;
      e.stopPropagation(); e.preventDefault();
      const pid = pinEl.dataset.pin; const pin = song.pins.find(p => p.id === pid); if (!pin) return;
      const r = wrap.getBoundingClientRect(); const sx = e.clientX, sy = e.clientY; let moved = false;
      try { pinEl.setPointerCapture(e.pointerId); } catch (err) { }
      const mv = ev => {
        const dx = ev.clientX - sx, dy = ev.clientY - sy;
        if (!moved && Math.abs(dx) + Math.abs(dy) > 6) { moved = true; ui.selPin = pid; }
        if (!moved) return;
        pin.x = Math.round(u.clamp((ev.clientX - r.left) / r.width, 0, 0.96) * 1000) / 1000;
        pin.y = Math.round(u.clamp((ev.clientY - r.top) / r.height, 0, 1) * 1000) / 1000;
        pinEl.style.left = (pin.x * 100).toFixed(2) + '%'; pinEl.style.top = (pin.y * 100).toFixed(2) + '%';
      };
      const up = ev => {
        try { pinEl.releasePointerCapture(e.pointerId); } catch (err) { }
        pinEl.removeEventListener('pointermove', mv); pinEl.removeEventListener('pointerup', up); pinEl.removeEventListener('pointercancel', up);
        if (moved) { PC.touch(song); PC.saveState(); refreshSheetTools(song); }
        else { ui.selPin = (ui.selPin === pid ? null : pid); refreshSheetTools(song); }
      };
      pinEl.addEventListener('pointermove', mv); pinEl.addEventListener('pointerup', up); pinEl.addEventListener('pointercancel', up);
    };
  }
  function bindPins(song) {
    const scr = screen();
    $$('#sheets .sheet-wrap', scr).forEach(wrap => {
      $$('.pin', wrap).forEach(p => {
        p.style.pointerEvents = ui.tab === 'pin' ? 'auto' : 'none';
        if (ui.tab === 'pin' && !p.__pcBound) { p.__pcBound = true; p.addEventListener('pointerdown', e => makePinDown(song)(e, p, wrap)); }
      });
    });
  }
  function applySheetMode(song) {
    const scr = screen();
    $$('#sheets .sheet-wrap', scr).forEach(w => w.classList.toggle('drawing', ui.tab === 'draw'));
    refreshPins(song);
    bindPins(song);
    refreshInk(song);
  }

  /* ══════════════════ 화면 안 유튜브 플레이어 (v1.3.0 — 오류 153 없이 인라인 재생) ══════════════════
     · 브라우저: 카드를 누르면 그 자리에 16:9 youtube-nocookie iframe 이 펼쳐지며 즉시 재생
     · APK(file://): 메인 WebView 에 iframe 을 넣지 않는다(오류 153 원인).
       대신 placeholder(#ytInlineSlot)의 실제 화면 좌표(getBoundingClientRect()×density)에
       네이티브 자식 WebView 를 올리고(PraiseConti.showInlineYouTube), 스크롤·리사이즈마다
       좌표를 실시간 동기화(syncInlineYouTubeRect), 접기·화면 이동·onPause·뒤로가기 때 제거(hideInlineYouTube). */
  const ytInline = PC.ytInline = {
    _state: null,          /* { ytId, title } | null */
    _raf: 0,
    _listening: false,
    _onScroll: null,
    isOpen() { return !!ytInline._state; },
    open(ytId, title) {
      const scr = screen();
      const card = $('#ytCard', scr), wrap = $('#ytEmbedWrap', scr);
      if (!card || !wrap) return false;
      if (ytInline._state && ytInline._state.ytId === ytId) { ytInline.close(); return false; }
      ytInline.close();
      ytInline._state = { ytId: ytId, title: title || '' };
      card.hidden = true; card.setAttribute('aria-expanded', 'true');
      wrap.hidden = false;
      const note = $('#ytBlockNote', scr); if (note) note.hidden = true;
      const ext = $('#ytOpenExt', scr); if (ext) ext.classList.remove('emph');
      const embed = $('#ytEmbed', scr);
      const native = PC.plat.showInlineYouTube(ytId, title || '');
      if (!native && embed) {
        /* 브라우저(또는 새 브리지가 없는 환경): 같은 화면에서 16:9 iframe 즉시 재생 */
        embed.innerHTML = '<iframe src="https://www.youtube-nocookie.com/embed/' + encodeURIComponent(ytId) +
          '?autoplay=1&playsinline=1&rel=0&modestbranding=1" title="원곡 영상" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>';
      }
      if (native) {
        ytInline._listen(true);
        ytInline.sync();
        requestAnimationFrame(function () { ytInline.sync(); });
        setTimeout(function () { ytInline.sync(); }, 120);
        setTimeout(function () { ytInline.sync(); }, 420);
      }
      return true;
    },
    close() {
      const st = ytInline._state;
      if (!st) return false;
      ytInline._state = null;
      ytInline._listen(false);
      const scr = screen();
      const card = $('#ytCard', scr), wrap = $('#ytEmbedWrap', scr), embed = $('#ytEmbed', scr);
      if (embed) embed.innerHTML = '';
      if (wrap) wrap.hidden = true;
      if (card) { card.hidden = false; card.setAttribute('aria-expanded', 'false'); }
      if (PC.plat.isApk) PC.plat.hideInlineYouTube();
      return true;
    },
    /* 네이티브 자식 WebView 만 즉시 제거 (Java onPause 등) */
    hideNative() { if (PC.plat.isApk) PC.plat.hideInlineYouTube(); },
    _listen(on) {
      if (on === ytInline._listening) return;
      ytInline._listening = on;
      if (!ytInline._onScroll) ytInline._onScroll = function () { ytInline.sync(); };
      const fn = ytInline._onScroll;
      if (on) {
        window.addEventListener('scroll', fn, { passive: true, capture: true });
        window.addEventListener('resize', fn);
        document.addEventListener('scroll', fn, { passive: true, capture: true });
        try { if (window.visualViewport) { window.visualViewport.addEventListener('resize', fn); window.visualViewport.addEventListener('scroll', fn); } } catch (e) { }
      } else {
        window.removeEventListener('scroll', fn, { passive: true, capture: true });
        window.removeEventListener('resize', fn);
        document.removeEventListener('scroll', fn, { passive: true, capture: true });
        try { if (window.visualViewport) { window.visualViewport.removeEventListener('resize', fn); window.visualViewport.removeEventListener('scroll', fn); } } catch (e) { }
      }
    },
    /* placeholder 의 화면 좌표(CSS px × density)를 네이티브 자식 WebView 에 전달 */
    sync() {
      if (!ytInline._state || !PC.plat.isApk) return;
      if (ytInline._raf) return;
      ytInline._raf = requestAnimationFrame(function () {
        ytInline._raf = 0;
        if (!ytInline._state) return;
        const slot = document.getElementById('ytInlineSlot');
        if (!slot || !slot.isConnected) return;
        const r = slot.getBoundingClientRect();
        const d = window.devicePixelRatio || 1;
        const visible = r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight;
        PC.plat.syncInlineYouTubeRect(Math.round(r.left * d), Math.round(r.top * d), Math.round(r.width * d), Math.round(r.height * d), visible);
      });
    },
    /* 영상 소유자가 임베드를 막은 경우(onError 101/150/153)에만 안내 + '유튜브에서 보기' 강조 */
    onError(code) {
      const scr = screen(); if (!scr) return;
      const note = $('#ytBlockNote', scr), ext = $('#ytOpenExt', scr);
      if (note) { note.hidden = false; note.setAttribute('data-code', String(code == null ? '' : code)); }
      if (ext) ext.classList.add('emph');
    }
  };
  /* Java(MainActivity) 가 네이티브 자식 WebView 의 IFrame API onError 를 받으면 호출 */
  PC.onInlineYouTubeError = function (code) { ytInline.onError(code); };
  /* Java 가 뒤로가기로 인라인을 접을 때 호출 */
  PC.onInlineYouTubeHidden = function () { try { ytInline.close(); } catch (e) { } };

  /* ── 상단(헤더·키·유튜브·구간 연습) 바인딩 ── */
  function bindTop(song) {
    const scr = screen();
    $$('[data-go]', scr).forEach(b => b.onclick = () => PC.ui.go(b.dataset.go, b.dataset.id));
    $('#btnSongEdit', scr).onclick = () => { if (!canEditSong()) return; openSongModal({ song }); };
    $('#btnSongMenu', scr).onclick = function () {
      PC.modal.show('<div class="m-head"><h2>곡 메뉴</h2><button type="button" class="m-x" data-close>✕</button></div>' +
        '<div class="stack"><button type="button" class="btn ghost big" id="smEdit">✎ 곡 정보 수정</button>' +
        '<button type="button" class="btn ghost big" id="smCopyCode">📋 텍스트 코드 복사</button>' +
        '<button type="button" class="btn danger big" id="smDel">🗑 이 곡 삭제</button></div>', { onMount(c) {
          $('#smEdit', c).onclick = () => { if (!canEditSong()) { PC.modal.close(); return; } PC.modal.close(); openSongModal({ song }); };
          $('#smCopyCode', c).onclick = () => { PC.modal.close(); PC.plat.copy(M.transposeText(song.code, song.key, curKey(song)) || (song.title + ' [' + curKey(song) + ']')); };
          $('#smDel', c).onclick = async () => {
            if (!canEditSong()) { PC.modal.close(); return; }
            PC.modal.close();
            const ok = await PC.confirm('곡 삭제', '"' + song.title + '"을(를) 삭제할까요?\n콘티에서도 함께 빠집니다.', '삭제', true);
            if (!ok) return;
            const idx = PC.state.songs.findIndex(s => s.id === song.id); if (idx < 0) return;
            const removedSongs = PC.state.songs.splice(idx, 1)[0];
            const removedItems = [];
            PC.state.contis.forEach(c => { c.items = c.items.filter(it => { if (it.songId === song.id) { removedItems.push({ cid: c.id, it }); return false; } return true; }); });
            PC.saveState();
            PC.ui.go('songs');
            PC.undoToast('곡을 삭제했어요', function () {
              PC.state.songs.splice(idx, 0, removedSongs);
              removedItems.forEach(r => { const c = PC.findConti(r.cid); if (c) c.items.push(r.it); });
              PC.saveState(); PC.render();
            });
          };
        } });
    };
    $$('[data-vk]', scr).forEach(b => b.onclick = () => { ui.vk = b.dataset.vk; PC.render(); });
    $('#btnTranspose', scr).onclick = () => openKeyCalc(song);
    $('#btnBpm', scr).onclick = () => openBpmModal(song);
    /* 영상 — v1.3.0: 화면 안 인라인 재생 */
    const ytId = M.ytId(song.yt);
    if (ytId) {
      const ytCard = $('#ytCard', scr);
      const timg = $('.yt-thumb-img', scr); if (timg) timg.onerror = function () { timg.style.display = 'none'; };
      ytCard.onclick = function (e) {
        if (e.target && e.target.closest && e.target.closest('button')) return;
        ytInline.open(ytId, song.title);
      };
      ytCard.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ytInline.open(ytId, song.title); } };
      const extBtn = $('#ytOpenExt', scr); if (extBtn) extBtn.onclick = function (e) { e.stopPropagation(); PC.plat.openYouTube(ytId); };
      const closeBtn = $('#ytClose', scr); if (closeBtn) closeBtn.onclick = function (e) { e.stopPropagation(); ytInline.close(); };
    } else {
      $('#ytAdd', scr).onclick = async function () {
        const v = await PC.prompt('원곡 유튜브 링크', '', 'https://youtu.be/…');
        if (v == null) return; song.yt = M.ytId(v) || v.trim(); PC.touch(song); PC.saveState(); PC.render();
      };
    }
    /* 구간 연습 안내 */
    $('#loopRow', scr).onclick = function () { const el = $('#loopHint', scr); el.hidden = !el.hidden; $('#loopChev', scr).textContent = el.hidden ? '›' : '⌄'; };
  }

  /* ── 송폼 영역 바인딩 ── */
  function bindForm(song) {
    const scr = screen();
    $$('[data-notation]', scr).forEach(b => b.onclick = () => { if (!canEditSong()) return; song.notation = b.dataset.notation; PC.touch(song); PC.saveState(); refreshForm(song); });
    $('#btnPartEdit', scr).onclick = () => { if (!canEditSong()) return; openPartEdit(song); };
    const lane = $('#lane', scr);
    if (lane) bindLane(song, lane, refreshForm);
    $('#btnAddSlot', scr).onclick = () => { if (!canEditSong()) return; openAddSlot(song); };
    $('#btnSuggestForm', scr).onclick = async function () {
      if (!canEditSong()) return;
      if (song.form.length) { const ok = await PC.confirm('추천 송폼', '지금 전개를 추천 송폼으로 바꿀까요?', '바꾸기'); if (!ok) return; }
      song.form = M.suggestForm(song.title, song.artist).map(l => ({ id: u.uid('sl'), label: l })); song.status = 'check'; ui.selSlot = null;
      PC.touch(song); PC.saveState(); refreshForm(song);
    };
    $('#btnStatusToggle', scr).onclick = function () { if (!canEditSong()) return; song.status = song.status === 'check' ? 'ok' : 'check'; PC.touch(song); PC.saveState(); refreshForm(song); PC.toast(song.status === 'ok' ? '✓ 확인 완료로 표시했어요' : '⚠ 검토 필요로 되돌렸어요'); };
  }

  /* ── 악보 카드 도구(탭·노트·핀 도구·필기 도구) 바인딩 ── */
  function bindSheetTools(song) {
    const scr = screen();
    $$('[data-stab]', scr).forEach(b => b.onclick = () => { ui.tab = b.dataset.stab; ui.selPin = null; refreshSheetTools(song); });
    const notesPanel = $('#notesPanel', scr);
    if (notesPanel) {
      const tn = notesPanel.dataset.ntab;
      $('#noteAdd', scr).onclick = function () {
        if (!canContribSong()) return;
        const ta = $('#noteInput', scr); const text = ta.value.trim(); if (!text) { ta.focus(); return; }
        song.notes.push({ id: u.uid('n'), tab: tn, text, at: u.now() }); PC.touch(song); PC.saveState(); refreshSheetTools(song);
      };
      $$('[data-delnote]', scr).forEach(b => b.onclick = function () {
        if (!canContribSong()) return;
        song.notes = song.notes.filter(n => n.id !== b.dataset.delnote); PC.touch(song); PC.saveState(); refreshSheetTools(song); });
    }
    if (ui.tab === 'pin') {
      $$('[data-pinlabel]', scr).forEach(b => b.onclick = () => { ui.pinLabel = b.dataset.pinlabel; refreshSheetTools(song); });
      const del = $('#pinDel', scr);
      if (del) del.onclick = function () { if (!ui.selPin) return; song.pins = song.pins.filter(p => p.id !== ui.selPin); ui.selPin = null; PC.touch(song); PC.saveState(); refreshSheetTools(song); };
      const ap = $('#btnAutoPin', scr);
      if (ap) ap.onclick = function () { runAutoPin(song, ap); };
    }
    if (ui.tab === 'draw') {
      $$('[data-tool]', scr).forEach(b => b.onclick = () => { ui.tool = b.dataset.tool; refreshSheetTools(song); });
      $$('[data-dcolor]', scr).forEach(b => b.onclick = () => { if (ui.tool === 'hl') ui.hlColor = b.dataset.dcolor; else ui.color = b.dataset.dcolor; refreshSheetTools(song); });
      const sr = $('#drawSize', scr); if (sr) sr.oninput = () => { ui.size = +sr.value; };
      $('#btnInkUndo', scr).onclick = () => undoStrokes(song);
      $('#btnInkRedo', scr).onclick = () => redoStrokes(song);
      $('#btnInkClear', scr).onclick = function () { if (!canContribSong()) return; pushHist(song); song.strokes = []; PC.touch(song); PC.saveState(); refreshInk(song); PC.toast('필기를 모두 지웠어요'); };
    }
  }

  /* ── 자동 파트 배치 실행 ── */
  async function runAutoPin(song, btn) {
    if (!song.sheets.length) { PC.toast('먼저 악보 사진을 넣어 주세요', 'err'); return; }
    if (btn) { btn.disabled = true; btn.textContent = '오선 찾는 중…'; }
    try {
      const r = await PC.autoParts.analyzeSong(song);
      if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = '✨ 자동 파트 배치'; }
      if (!r.systems) { PC.toast('오선을 찾지 못했어요 — 핀을 직접 찍어 주세요', 'err'); return; }
      song.pins = r.pins; ui.selPin = null; PC.touch(song); PC.saveState();
      refreshSheetTools(song);
      PC.toast('오선 ' + r.systems + '단 감지 · 핀 ' + r.pins.length + '개 배치 (' + r.ms + 'ms) — 핀을 끌어 미세 조정하세요', 'ok', 3400);
    } catch (e) {
      if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = '✨ 자동 파트 배치'; }
      PC.toast('자동 배치를 하지 못했어요: ' + ((e && e.message) || e), 'err');
    }
  }

  /* ── 악보 영역(#sheets·장 추가·여백) 바인딩 ── */
  function bindSheetArea(song) {
    const scr = screen();
    /* 장 추가/여백 */
    const mg = $('#btnMargin', scr);
    if (mg) mg.onclick = () => {
      ui.margin = !ui.margin;
      $$('#sheets .sheet-wrap', scr).forEach(w => w.classList.toggle('margin', ui.margin));
      $$('#sheetsArea .sheet-wrap', scr).forEach(w => w.classList.toggle('margin', ui.margin));
      mg.textContent = ui.margin ? '여백 빼기' : '여백 넣기';
    };
    const addBtn = $('#btnAddSheet', scr);
    if (addBtn) addBtn.onclick = () => { if (!canEditSong()) return; const fi = $('#sheetFileAdd', scr); if (fi) fi.click(); };
    const fileIn = $('#sheetFileAdd', scr);
    if (fileIn) fileIn.onchange = async function () {
      if (!canEditSong()) { this.value = ''; return; }
      const files = Array.from(this.files || []); this.value = '';
      if (!files.length) return;
      for (const f of files) { try { const sh = await fileToSheet(f); song.sheets.push({ id: sh.id, w: sh.w, h: sh.h }); } catch (e) { PC.toast(e.message, 'err'); } }
      PC.touch(song); PC.saveState(); refreshSheets(song); PC.toast('악보 ' + files.length + '장을 추가했어요', 'ok');
    };
    bindSheets(song);
  }

  /* #sheets 안(악보 목록·✕·핀·필기) — 악보가 바뀔 때만 전체를 다시 그린다 */
  function refreshSheets(song) {
    const scr = screen(); const host = $('#sheets', scr);
    if (!host) { PC.render(); return; }
    host.innerHTML = sheetsInnerHtml(song);
    const secH = $('#sheetSec .sec-h .small.muted', scr); if (secH) secH.textContent = song.sheets.length + '장';
    bindSheets(song);
  }
  function bindSheets(song) {
    const scr = screen();
    $$('[data-rmsheet]', scr).forEach(b => b.onclick = function (e) {
      e.stopPropagation();
      if (!canEditSong()) return;
      const i = +b.dataset.rmsheet; const rm = song.sheets[i]; if (!rm) return;
      song.sheets.splice(i, 1);
      song.pins = song.pins.filter(p => p.sheet !== i).map(p => { if (p.sheet > i) p.sheet--; return p; });
      song.strokes = song.strokes.filter(s => s.sheet !== i).map(s => { if (s.sheet > i) s.sheet--; return s; });
      PC.touch(song); PC.saveState(); refreshSheets(song);
      PC.undoToast('악보 1장을 뺐어요', function () { song.sheets.splice(i, 0, rm); PC.touch(song); PC.saveState(); refreshSheets(song); });
    });
    const sheetsEl = $('#sheets', scr);
    const mode = ui.tab === 'pin' ? 'pin' : (ui.tab === 'draw' ? 'draw' : 'view');
    if (sheetsEl) sheetsEl.className = '';
    mountSheets(sheetsEl || scr, song, { mode, selPin: ui.selPin, onPointDown: makePointDown(song) });
    applySheetMode(song);
  }
  function makePointDown(song) {
    return function (e, wrap, cv, si) {
      if (ui.tab !== 'pin' && ui.tab !== 'draw') return;
      if (e.target && e.target.closest && (e.target.closest('.pin') || e.target.closest('.sheet-bar'))) return;
      if (ui.tab === 'pin') {
        /* v1.2.0: 파트 찍기에서도 세로 스크롤 허용 — 손가락이 거의 안 움직인 '탭'일 때만 핀을 찍는다 */
        const sx = e.clientX, sy = e.clientY, pid = e.pointerId;
        let moved = false;
        const mv = ev => { if (ev.pointerId === pid && Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) > 9) moved = true; };
        const up = ev => {
          window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
          if (ev.pointerId !== pid || ev.type === 'pointercancel' || moved) return;
          const r = wrap.getBoundingClientRect();
          const x = u.clamp((ev.clientX - r.left) / r.width, 0, 1), y = u.clamp((ev.clientY - r.top) / r.height, 0, 1);
          const p = { id: u.uid('p'), label: ui.pinLabel || 'A', sheet: si, x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 };
          song.pins.push(p); ui.selPin = p.id; PC.touch(song); PC.saveState(); refreshSheetTools(song);
        };
        window.addEventListener('pointermove', mv, { passive: true }); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
      } else if (ui.tab === 'draw') {
        e.preventDefault();
        startStroke(song, e, wrap, cv, si);
      }
    };
  }

  /* 필기 시작 */
  function startStroke(song, e, wrap, cv, si) {
    if (!canContribSong()) return;
    const r = wrap.getBoundingClientRect();
    const pt = ev => [Math.round(u.clamp((ev.clientX - r.left) / r.width, 0, 1) * 1000) / 1000, Math.round(u.clamp((ev.clientY - r.top) / r.height, 0, 1) * 1000) / 1000];
    const st = { id: u.uid('st'), sheet: si, mode: ui.tool, color: ui.tool === 'hl' ? ui.hlColor : ui.color, size: ui.size, pts: [pt(e)] };
    pushHist(song); /* before change snapshot already in undo stack */
    song.strokes.push(st); paintInk(cv, song, si);
    let last = [e.clientX, e.clientY];
    const mv = ev => {
      const dx = ev.clientX - last[0], dy = ev.clientY - last[1];
      if (dx * dx + dy * dy < 6) return;
      last = [ev.clientX, ev.clientY]; st.pts.push(pt(ev)); paintInk(cv, song, si);
    };
    const up = ev => {
      window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      if (st.pts.length === 0) { song.strokes.pop(); }
      PC.touch(song); PC.saveState(); refreshInk(song);
    };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    /* undo 스택: 방금 pushHist 는 스트로크 추가 전 상태 */
    hist.redo = [];
  }

  /* ── 코드 메모 영역 바인딩 ── */
  function bindCode(song) {
    const scr = screen();
    const codeInp = $('#codeInput', scr); if (!codeInp) return;
    codeInp.addEventListener('input', u.debounce(function () {
      song.code = codeInp.value; const pv = $('#codePreview', scr);
      if (pv) pv.textContent = M.transposeText(song.code, song.key, song.newKey);
      PC.touch(song); PC.saveState();
      const as = $('#autoSaved', scr); if (as) { as.textContent = '✓ 자동 저장됨'; }
    }, 250));
  }

  /* ── 하단 버튼 바인딩 ── */
  function bindBottom(song) {
    const scr = screen();
    $('#btnAddToConti', scr).onclick = () => PC.openContiPicker(song);
    $('#btnOtherKey', scr).onclick = () => openKeyCalc(song);
    $('#btnSongShare', scr).onclick = () => PC.shareSongModal(song, curKey(song));
    $('#btnSongPdf', scr).onclick = () => PC.ui.go('pdf', 'song/' + song.id);
  }

  function bindSong(song) {
    bindTop(song);
    bindForm(song);
    bindSheetTools(song);
    bindSheetArea(song);
    bindCode(song);
    bindBottom(song);
  }
  /* ── 송폼 블록 드래그/선택 ── */
  function bindLane(song, lane, refresh) {
    const rf = refresh || PC.render; /* v1.2.0: 송폼만 다시 그린다 (악보 재렌더링 방지) */
    const slots = $$('.slot', lane);
    slots.forEach(el => {
      el.addEventListener('click', () => { const id = el.dataset.slot; ui.selSlot = (ui.selSlot === id ? null : id); rf(); });
      el.addEventListener('pointerdown', e => {
        if (e.button === 1 || e.button === 2) return;
        const id = el.dataset.slot; const sx = e.clientX, sy = e.clientY; let dragging = false, drop = null;
        const mv = ev => {
          const dx = ev.clientX - sx, dy = ev.clientY - sy;
          if (!dragging && Math.abs(dx) + Math.abs(dy) < 10) return;
          if (!dragging) { dragging = true; el.classList.add('dragging'); }
          drop = null;
          $$('.slot', lane).forEach(o => o.classList.remove('drop-before', 'drop-after'));
          const target = document.elementFromPoint(ev.clientX, ev.clientY);
          const tslot = target && target.closest ? target.closest('.slot') : null;
          if (tslot && tslot !== el) {
            const r = tslot.getBoundingClientRect(); const before = ev.clientX < r.left + r.width / 2;
            tslot.classList.add(before ? 'drop-before' : 'drop-after'); drop = { id: tslot.dataset.slot, before };
          }
        };
        const up = () => {
          window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
          el.classList.remove('dragging');
          $$('.slot', lane).forEach(o => o.classList.remove('drop-before', 'drop-after'));
          if (!dragging) return;
          e.preventDefault();
          if (!drop || drop.id === id) { rf(); return; }
          const from = song.form.findIndex(s => s.id === id); const moved = song.form.splice(from, 1)[0];
          let to = song.form.findIndex(s => s.id === drop.id); if (to < 0) to = song.form.length; if (!drop.before) to += 1;
          song.form.splice(to, 0, moved); ui.selSlot = moved.id; PC.touch(song); PC.saveState(); rf();
        };
        window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
      });
    });
    const sl = $('#slotLeft'), sr = $('#slotRight'), sd = $('#slotDel');
    if (sl) sl.onclick = () => { if (!canEditSong()) return; moveSel(-1); };
    if (sr) sr.onclick = () => { if (!canEditSong()) return; moveSel(1); };
    if (sd) sd.onclick = function () { if (!canEditSong()) return; const i = song.form.findIndex(s => s.id === ui.selSlot); if (i < 0) return; song.form.splice(i, 1); ui.selSlot = null; PC.touch(song); PC.saveState(); rf(); };
    function moveSel(d) {
      const i = song.form.findIndex(s => s.id === ui.selSlot); if (i < 0) return;
      const j = i + d; if (j < 0 || j >= song.form.length) return;
      const t = song.form[i]; song.form[i] = song.form[j]; song.form[j] = t; PC.touch(song); PC.saveState(); rf();
    }
  }

  function openPartEdit(song) {
    if (!canEditSong()) return;
    const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
    const html = '<div class="m-head"><h2>🎨 파트 이름 · 색</h2><button type="button" class="m-x" data-close>✕</button></div>' +
      '<p class="fine" style="margin:0 0 10px">파트마다 이름(예: 1절, 후렴)과 색을 바꿀 수 있어요. Verse·Chorus 표기에서 이름이 쓰여요.</p>' +
      letters.map(L => { const ov = (song.parts || {})[L] || {}; return '<div class="row" style="margin-bottom:8px">' +
        '<span class="pchip" style="--pc:' + (ov.color || M.PART_COLORS[L]) + ';width:34px;height:34px;font-size:15px">' + L + '</span>' +
        '<input type="text" data-pname="' + L + '" value="' + u.att(ov.name || '') + '" placeholder="' + (M.VCH_NAME[L] || '') + '">' +
        '<input type="color" data-pcolor="' + L + '" value="' + (ov.color || M.PART_COLORS[L]) + '"></div>'; }).join('') +
      '<div class="m-foot"><button type="button" class="btn ghost" id="peReset">기본값으로</button><button type="button" class="btn primary" id="peSave">저장</button></div>';
    PC.modal.show(html, { onMount(c) {
      $('#peReset', c).onclick = () => { song.parts = {}; PC.touch(song); PC.saveState(); PC.modal.close(); PC.render(); };
      $('#peSave', c).onclick = () => {
        const parts = {};
        letters.forEach(L => { const nm = $('[data-pname="' + L + '"]', c).value.trim(); const col = $('[data-pcolor="' + L + '"]', c).value; if (nm || col !== M.PART_COLORS[L]) parts[L] = { name: nm, color: col }; });
        song.parts = parts; PC.touch(song); PC.saveState(); PC.modal.close(); PC.render(); PC.toast('파트 이름·색을 저장했어요', 'ok');
      };
    } });
  }

  function openAddSlot(song) {
    if (!canEditSong()) return;
    const cntA = song.form.filter(sl => /^A\d*$/.test(sl.label)).length;
    const letters = ['A', 'B', 'C', 'D', 'E', 'F']; const specials = ['전주', '간주', '후주', '태그'];
    const html = '<div class="m-head"><h2>＋ 파트 추가</h2><button type="button" class="m-x" data-close>✕</button></div>' +
      '<p class="fine" style="margin:0 0 8px">추가할 파트를 누르면 전개 끝에 붙어요.</p>' +
      '<div class="slot-add" style="margin-bottom:10px">' + letters.map(L => '<button type="button" class="slot" data-add="' + L + '" style="--pc:' + M.partColor(L, song) + '">' + L + (L === 'A' && cntA >= 1 ? (cntA + 1) : '') + '</button>').join('') + '</div>' +
      '<div class="slot-add">' + specials.map(S => '<button type="button" class="slot" data-add="' + S + '" style="--pc:' + M.partColor(S, song) + '">' + S + '</button>').join('') + '</div>';
    PC.modal.show(html, { onMount(c) {
      $$('[data-add]', c).forEach(b => b.onclick = () => {
        const v = b.dataset.add;
        let label = v;
        if (v === 'A') { const nums = song.form.map(sl => /^A(\d+)$/.exec(sl.label)).filter(Boolean).map(m => +m[1]); const n = Math.max(cntA, nums.length ? Math.max.apply(null, nums) : 0) + 1; label = 'A' + n; }
        const slot = { id: u.uid('sl'), label };
        song.form.push(slot); ui.selSlot = slot.id; PC.touch(song); PC.saveState(); PC.modal.close(); PC.render();
      });
    } });
  }

  /* ── 전조(키 바꾸기) 계산기 ── */
  function openKeyCalc(song) {
    if (!canEditSong()) return;
    const target0 = song.newKey || song.key;
    function diaText(k) { return k + ': ' + M.diatonic(k).map(d => d.chord).join('  '); }
    const html = '<div class="m-head"><h2>🎹 + 전조 · 키 바꾸기</h2><button type="button" class="m-x" data-close>✕</button></div>' +
      '<div class="row" style="margin-bottom:10px"><span class="small muted">원본 키</span><span class="keybadge sm solid">' + u.esc(song.key) + '</span>' +
      '<span class="small muted" style="margin-left:6px">→ 목표 키</span><span class="keybadge sm solid" id="tkBadge">' + u.esc(target0) + '</span></div>' +
      '<div class="row" style="margin-bottom:10px"><button type="button" class="btn sm ghost grow" id="tkDown">− 1반음</button>' +
      '<select id="tkTarget" style="flex:2">' + M.KEYS.map(k => '<option' + (k === target0 ? ' selected' : '') + '>' + k + '</option>').join('') + '</select>' +
      '<button type="button" class="btn sm ghost grow" id="tkUp">＋ 1반음</button></div>' +
      '<div class="notice gray2" id="tkMap" style="margin-bottom:10px"></div>' +
      '<label class="fld"><span>텍스트 코드·가사 메모 (여기 적은 코드는 자동으로 전조돼요)</span><textarea id="tkCode" style="min-height:90px">' + u.esc(song.code) + '</textarea></label>' +
      '<div class="fld"><span>코드 변환 미리보기 (' + u.esc(target0) + '키)</span><pre class="pre" id="tkPreview"></pre></div>' +
      '<div class="m-foot"><button type="button" class="btn ghost" id="tkReset">원본 키로</button><button type="button" class="btn primary" id="tkSave">이 키로 저장</button></div>';
    PC.modal.show(html, { onMount(c) {
      const sel = $('#tkTarget', c), code = $('#tkCode', c), pv = $('#tkPreview', c), badge = $('#tkBadge', c), map = $('#tkMap', c);
      function refresh() {
        const t = sel.value; badge.textContent = t;
        map.innerHTML = '원본 <b>' + u.esc(diaText(song.key)) + '</b><br>목표 <b>' + u.esc(diaText(t)) + '</b>';
        pv.textContent = M.transposeText(code.value, song.key, t) || '(텍스트 코드를 적으면 여기에 변환된 코드가 보여요)';
      }
      sel.onchange = refresh; code.oninput = refresh;
      $('#tkDown', c).onclick = () => { sel.selectedIndex = (sel.selectedIndex + 11) % 12; refresh(); };
      $('#tkUp', c).onclick = () => { sel.selectedIndex = (sel.selectedIndex + 1) % 12; refresh(); };
      refresh();
      $('#tkReset', c).onclick = () => { sel.value = song.key; refresh(); };
      $('#tkSave', c).onclick = () => {
        const t = sel.value; song.code = code.value;
        song.newKey = (t === song.key) ? null : t;
        PC.touch(song); PC.saveState(); PC.modal.close(); ui.vk = song.newKey ? 'new' : 'orig'; PC.render();
        PC.toast(song.newKey ? '변경 키 ' + song.newKey + '(으)로 저장했어요' : '원본 키로 되돌렸어요', 'ok');
      };
    } });
  }
  PC.openKeyCalc = openKeyCalc;

  /* ── BPM · 메트로놈 모달 ── */
  function openBpmModal(song) {
    if (!canEditSong()) return;
    const html = '<div class="m-head"><h2>♩ BPM · 메트로놈</h2><button type="button" class="m-x" data-close>✕</button></div>' +
      '<div class="row" style="margin-bottom:10px"><input type="number" id="bmVal" min="40" max="220" value="' + (song.bpm || 72) + '" style="flex:1">' +
      '<button type="button" class="btn sm ghost" id="bmTap">탭 템포</button>' +
      '<select id="bmBeats" style="width:84px"><option value="4">4/4</option><option value="3">3/4</option><option value="6">6/8</option></select></div>' +
      '<p class="fine" id="bmHint" style="margin:0 0 8px">탭 템포: 박자에 맞춰 4번 눌러 주세요</p>' +
      '<div class="row" style="margin-bottom:10px"><button type="button" class="btn amber grow" id="bmMetro">▶ 메트로놈 시작</button><span class="w-metro-dot" id="bmDot" style="background:#cfd3e8;width:18px;height:18px"></span></div>' +
      '<p class="fine" style="margin:0 0 10px">메트로놈은 기기 안에서 소리로만 만들어요(인터넷 없음). 강박(첫 박)은 높은 소리로 구분해요.</p>' +
      '<div class="m-foot"><button type="button" class="btn ghost" data-close>닫기</button><button type="button" class="btn primary" id="bmSave">BPM 저장</button></div>';
    PC.modal.show(html, { onMount(c) {
      const v = $('#bmVal', c), hint = $('#bmHint', c), dot = $('#bmDot', c), mbtn = $('#bmMetro', c), beats = $('#bmBeats', c);
      let taps = [];
      $('#bmTap', c).onclick = function () {
        const t = performance.now(); if (taps.length && t - taps[taps.length - 1] > 2000) taps = [];
        taps.push(t); if (taps.length > 6) taps.shift();
        if (taps.length >= 2) { let sum = 0; for (let i = 1; i < taps.length; i++) sum += taps[i] - taps[i - 1]; const bpm = Math.round(60000 / (sum / (taps.length - 1))); if (bpm >= 40 && bpm <= 220) { v.value = bpm; hint.textContent = '탭 템포: ♩ ' + bpm; if (PC.metro.on) PC.metro.setBpm(bpm, +beats.value); } }
        else hint.textContent = '탭 템포: 계속 눌러 주세요…';
      };
      beats.onchange = () => { if (PC.metro.on) PC.metro.setBpm(+v.value || 72, +beats.value); };
      v.oninput = () => { if (PC.metro.on) PC.metro.setBpm(+v.value || 72, +beats.value); };
      mbtn.onclick = function () {
        if (PC.metro.on) { PC.metro.stop(); mbtn.textContent = '▶ 메트로놈 시작'; return; }
        PC.metro.start(+v.value || 72, +beats.value, (beat, accent) => { if (!dot.isConnected) return; dot.style.background = accent ? '#f6a623' : '#3b6fd8'; dot.style.transform = 'scale(1.35)'; setTimeout(() => { dot.style.background = '#cfd3e8'; dot.style.transform = 'none'; }, 90); });
        mbtn.textContent = '■ 메트로놈 정지';
      };
      $('#bmSave', c).onclick = () => { song.bpm = u.clamp(parseInt(v.value, 10) || 72, 40, 220); PC.touch(song); PC.saveState(); PC.modal.close(); PC.render(); PC.toast('♩ ' + song.bpm + ' 저장했어요', 'ok'); };
    }, onClose() { PC.metro.stop(); } });
  }

  /* ── 다른 곳에서 쓰는 곡 정보 편집기 열기 ── */
  PC.openSongEdit = function (song) { openSongModal({ song }); };
  PC.curSongUI = ui;
})();
