/* ══════════════════════════════════════════════════════════════
   🎵 찬양콘티 — pdf.js
   PDF로 악보 보기 · 150DPI 캔버스 렌더 → pdf-lib 내보내기 · JPG 저장 · 공유 · 인쇄
   가로로 2장씩 / 두 장짜리 곡은 펼친 면에 / 파트 표시 / 필기 포함
   ══════════════════════════════════════════════════════════════ */
window.PC = window.PC || {};
PC.screens = PC.screens || {};
(function () {
  'use strict';
  const PC = window.PC, u = PC.util, M = PC.music;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const FONT = "'Noto Sans CJK KR','Noto Sans KR','Malgun Gothic',sans-serif";

  const PORT = [1240, 1754], LAND = [1754, 1240];
  const pui = { grid2: false, spread: true, parts: true, draw: true };
  PC.pdfUI = pui;

  /* 대상 → 곡 목록 */
  function targetItems(target) {
    if (target.type === 'song') {
      const s = PC.findSong(target.id); if (!s) return { title: s ? '' : '', date: '', items: [], single: true };
      const k = target.key || s.newKey || s.key;
      return { title: (s.title || '곡') + ' ' + k + '키', date: '', items: [{ song: s, key: k, medit: '' }], single: true };
    }
    const ct = PC.findConti(target.id); if (!ct) return { title: '', date: '', items: [], single: false };
    const items = ct.items.map(it => { const s = PC.findSong(it.songId); return s ? { song: s, key: PC.contiKey(it, s), medit: it.meditation || '', it } : null; }).filter(Boolean);
    return { title: ct.title, date: ct.date, items, single: false, conti: ct };
  }

  function targetFromRoute(rest) {
    if (rest && rest.indexOf('song/') === 0) return { type: 'song', id: rest.slice(5) };
    return { type: 'conti', id: rest };
  }
  function routeOf(target) { return target.type === 'song' ? 'song/' + target.id : target.id; }

  /* 페이지 구성 */
  function buildPages(items, opts) {
    const units = [];
    items.forEach((it, idx) => {
      const n = it.song.sheets.length; if (!n) return;
      if (opts.spread && n === 2) units.push({ spread: true, slots: [{ it, idx, si: 0 }, { it, idx, si: 1 }] });
      else for (let si = 0; si < n; si++) units.push({ spread: false, slots: [{ it, idx, si }] });
    });
    const pages = [];
    if (opts.grid2) {
      for (const un of units) {
        if (un.spread) { pages.push({ landscape: true, slots: un.slots.slice(), fill: 2 }); continue; }
        let cur = pages.length ? pages[pages.length - 1] : null;
        if (cur && cur.fill < 2) { cur.slots.push(un.slots[0]); cur.fill++; }
        else cur = pages[pages.length] = { landscape: true, slots: [un.slots[0]], fill: 1 };
      }
    } else {
      for (const un of units) pages.push({ landscape: un.spread, slots: un.slots.slice(), fill: un.slots.length });
    }
    return pages;
  }
  PC.pdfBuildPages = buildPages;

  function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function fitText(ctx, text, maxW) { let t = String(text || ''); if (ctx.measureText(t).width <= maxW) return t; while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1); return t + '…'; }

  /* 슬롯 필기 레이어 */
  function strokeLayer(w, h, strokes, iw, ih) {
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
    const ctx = c.getContext('2d');
    for (const st of strokes) {
      const pts = st.pts || []; if (!pts.length) continue;
      const mode = st.mode || 'pen';
      ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      const baseW = Math.max(1, (st.size || 5) / 1000 * iw);
      if (mode === 'hl') { ctx.globalAlpha = 0.34; ctx.lineWidth = baseW * 2.6; ctx.strokeStyle = st.color || '#ffe066'; }
      else if (mode === 'er') { ctx.globalCompositeOperation = 'destination-out'; ctx.lineWidth = baseW * 2.4; ctx.strokeStyle = '#000'; ctx.globalAlpha = 1; }
      else { ctx.lineWidth = baseW; ctx.strokeStyle = st.color || '#d94a3f'; ctx.globalAlpha = 1; }
      ctx.beginPath(); ctx.moveTo(pts[0][0] * iw, pts[0][1] * ih);
      if (pts.length === 1) ctx.lineTo(pts[0][0] * iw + 0.5, pts[0][1] * ih + 0.5);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0] * iw, pts[i][1] * ih);
      ctx.stroke(); ctx.restore();
    }
    return c;
  }

  async function renderPage(page, opts) {
    const W = page.landscape ? LAND[0] : PORT[0], H = page.landscape ? LAND[1] : PORT[1];
    const c = document.createElement('canvas'); c.width = W; c.height = H; const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
    const m = 52, gap = 34;
    const n = page.slots.length;
    for (let i = 0; i < page.slots.length; i++) {
      const slot = page.slots[i];
      let sr;
      if (n === 1) sr = { x: m, y: m, w: W - m * 2, h: H - m * 2 };
      else { const w2 = (W - m * 2 - gap) / 2; sr = { x: m + i * (w2 + gap), y: m, w: w2, h: H - m * 2 }; }
      await drawSlot(ctx, sr, slot, opts);
      if (i === 0 && n === 2) { ctx.strokeStyle = '#d7d9e6'; ctx.lineWidth = 2; ctx.setLineDash([8, 10]); ctx.beginPath(); ctx.moveTo(sr.x + sr.w + gap / 2, m); ctx.lineTo(sr.x + sr.w + gap / 2, H - m); ctx.stroke(); ctx.setLineDash([]); }
    }
    /* 페이지 번호 */
    ctx.fillStyle = '#9aa0b8'; ctx.font = '600 22px ' + FONT; ctx.textAlign = 'center';
    ctx.fillText((opts.pageNo || '') , W / 2, H - 18); ctx.textAlign = 'left';
    return c;
  }
  PC.pdfRenderPage = renderPage;

  function drawSlot(ctx, sr, slot, opts) {
    const song = slot.it.song, sh = song.sheets[slot.si]; if (!sh) return;
    const notation = song.notation || PC.state.settings.notation;
    const hdrH = opts.parts ? 104 : 70;
    /* 제목 */
    ctx.fillStyle = '#1b1f3b'; ctx.textBaseline = 'alphabetic'; ctx.font = '800 38px ' + FONT;
    const keyTxt = slot.it.key || 'C';
    ctx.font = '800 32px ' + FONT; const kw = Math.max(58, ctx.measureText(keyTxt).width + 30);
    const maxTitleW = sr.w - kw - 36;
    ctx.font = '800 38px ' + FONT;
    ctx.fillText(fitText(ctx, (slot.idx + 1) + '. ' + song.title, maxTitleW), sr.x + 4, sr.y + 42);
    /* 키 배지 */
    ctx.strokeStyle = '#1b1f3b'; ctx.lineWidth = 3.5; roundRect(ctx, sr.x + sr.w - kw, sr.y + 8, kw, 46, 12); ctx.stroke();
    ctx.fillStyle = '#1b1f3b'; ctx.font = '800 30px ' + FONT; ctx.fillText(keyTxt, sr.x + sr.w - kw + 13, sr.y + 40);
    if (opts.parts) {
      /* 전개 칩 */
      let cx = sr.x + 4; const cy = sr.y + 54;
      ctx.font = '800 23px ' + FONT;
      (song.form || []).forEach(sl2 => {
        const lb = M.dispLabel(sl2.label, song, notation); const tw = ctx.measureText(lb).width + 20;
        if (cx + tw > sr.x + sr.w) return;
        ctx.fillStyle = M.partColor(sl2.label, song); roundRect(ctx, cx, cy, tw, 32, 9); ctx.fill();
        ctx.fillStyle = '#ffffff'; ctx.fillText(lb, cx + 10, cy + 23); cx += tw + 6;
      });
    }
    ctx.strokeStyle = '#e2e1ee'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(sr.x, sr.y + hdrH - 8); ctx.lineTo(sr.x + sr.w, sr.y + hdrH - 8); ctx.stroke();

    /* 악보 이미지 */
    const area = { x: sr.x, y: sr.y + hdrH, w: sr.w, h: sr.h - hdrH };
    return PC.img.load(sh.id).then(img => {
      const iw0 = img.naturalWidth || sh.w || 1000, ih0 = img.naturalHeight || sh.h || 1320;
      const sc = Math.min(area.w / iw0, area.h / ih0); const iw = iw0 * sc, ih = ih0 * sc;
      const ox = area.x + (area.w - iw) / 2, oy = area.y + (area.h - ih) / 2;
      ctx.fillStyle = '#ffffff'; ctx.fillRect(ox, oy, iw, ih);
      ctx.drawImage(img, ox, oy, iw, ih);
      /* 필기 */
      if (opts.draw) {
        const strokes = (song.strokes || []).filter(s => s.sheet === slot.si);
        if (strokes.length) { const layer = strokeLayer(iw, ih, strokes, iw, ih); ctx.drawImage(layer, ox, oy); }
      }
      /* 파트 핀 */
      if (opts.parts) {
        const pins = (song.pins || []).filter(p => p.sheet === slot.si);
        pins.forEach(p => {
          const px = ox + p.x * iw, py = oy + p.y * ih;
          const fs = Math.max(22, iw * 0.034);
          ctx.font = '900 ' + fs + 'px ' + FONT;
          const bw = Math.max(fs * 1.9, ctx.measureText(p.label).width + fs * 0.9), bh = fs * 1.8;
          ctx.fillStyle = M.partColor(p.label, song); roundRect(ctx, px, py - bh / 2, bw, bh, bh * 0.32); ctx.fill();
          ctx.fillStyle = '#fff'; ctx.fillText(p.label, px + (bw - ctx.measureText(p.label).width) / 2, py + fs * 0.42);
        });
      }
    }).catch(() => {
      ctx.fillStyle = '#9aa0b8'; ctx.font = '600 30px ' + FONT; ctx.fillText('악보 이미지를 불러올 수 없어요', area.x + 20, area.y + 60);
    });
  }

  async function renderAllPages(target, opts) {
    const info = targetItems(target);
    const pages = buildPages(info.items, opts);
    const canvases = [];
    for (let i = 0; i < pages.length; i++) { const pg = pages[i]; pg._no = i + 1; canvases.push(await renderPage(pg, Object.assign({}, opts, { pageNo: info.single ? '' : (i + 1) + ' / ' + pages.length }))); }
    return { info, pages, canvases };
  }

  /* ── PDF bytes ── */
  async function buildPdf(target) {
    const opts = Object.assign({}, pui);
    const { info, pages, canvases } = await renderAllPages(target, opts);
    if (!canvases.length) throw new Error('내보낼 악보가 없어요');
    const PL = window.PDFLib; const doc = await PL.PDFDocument.create();
    for (let i = 0; i < canvases.length; i++) {
      const jpg = canvases[i].toDataURL('image/jpeg', 0.86);
      const img = await doc.embedJpg(u.dataUrlToBytes(jpg));
      const pg = doc.addPage(pages[i].landscape ? [841.89, 595.28] : [595.28, 841.89]);
      pg.drawImage(img, { x: 0, y: 0, width: pg.getWidth(), height: pg.getHeight() });
    }
    const bytes = await doc.save();
    const safe = String(info.title || '찬양콘티').replace(/[\\/:*?"<>|]/g, '').trim() || '찬양콘티';
    const name = '찬양콘티_' + safe + (info.date ? '_' + info.date : '') + '.pdf';
    return { bytes, name, pageCount: canvases.length, info };
  }

  /* ══════════════════ PDF 화면 ══════════════════ */
  PC.screens.pdf = function (rest) {
    const target = targetFromRoute(rest); const scr = document.getElementById('screen');
    const info = targetItems(target);
    if (!info.items.length) { scr.innerHTML = '<div class="topbar"><button type="button" class="iconbtn" data-go="home">‹</button><div class="ttl"><h1>PDF로 악보 보기</h1></div></div><div class="card empty"><span class="big-ico">📄</span>보여 줄 곡이 없어요.</div>'; bindTop(); return; }
    const keys = info.items.map(it => it.key); const uniq = Array.from(new Set(keys));
    const keyLabel = info.single ? ('곡 키 ' + keys[0]) : (uniq.length === 1 ? '원본 ' + keys[0] + '키' : '곡별 지정 (' + uniq.join(', ') + ')');
    const notation = PC.state.settings.notation;
    let h = '';
    h += '<div class="topbar"><button type="button" class="iconbtn" data-go="' + (info.single ? 'song/' + target.id : 'conti/' + target.id) + '" data-voice="1">‹</button>' +
      '<div class="ttl"><h1>PDF로 악보 보기</h1><p>' + u.esc(info.title) + (info.date ? ' · ' + u.esc(u.dateLabel(info.date)) : '') + '</p></div></div>';
    h += '<div class="pdf-top"><span>보는 키 · <b id="pdfKeyLabel">' + u.esc(keyLabel) + '</b></span><button type="button" class="btn sm ghost" id="pdfKeyBtn">키 바꾸기</button></div>';

    h += '<div class="card tight">' +
      '<label class="switch-row" style="margin-bottom:6px"><span class="grow">가로로 2장씩<small class="sub2">가로 A4 한 장에 악보 2장을 나란히</small></span><input type="checkbox" id="tgGrid"' + (pui.grid2 ? ' checked' : '') + '></label>' +
      '<label class="switch-row" style="margin-bottom:6px"><span class="grow">두 장짜리 곡은 펼친 면에<small class="sub2">2장짜리 곡은 좌우 펼침면으로</small></span><input type="checkbox" id="tgSpread"' + (pui.spread ? ' checked' : '') + '></label>' +
      '<label class="switch-row" style="margin-bottom:6px"><span class="grow">파트 표시 (A·B·C)<small class="sub2">전개 칩과 악보 위 파트 핀</small></span><input type="checkbox" id="tgParts"' + (pui.parts ? ' checked' : '') + '></label>' +
      '<label class="switch-row" style="margin-bottom:0"><span class="grow">필기 포함<small class="sub2">악보에 그린 펜·형광펜</small></span><input type="checkbox" id="tgDraw"' + (pui.draw ? ' checked' : '') + '></label>' +
      '</div>';

    h += '<div class="sec-h"><h2>미리보기</h2><span class="small muted" id="pdfPageInfo"></span></div>';
    h += '<div class="pdf-prev" id="pdfPrev">' + info.items.map((it, idx) => {
      const s = it.song; const ntn = s.notation || notation;
      const chips = (s.form || []).map(sl => '<span class="pchip sm" style="--pc:' + M.partColor(sl.label, s) + '">' + u.esc(M.dispLabel(sl.label, s, ntn)) + '</span>').join('');
      let inner = '<div class="pcard card tight" data-pcard="' + s.id + '"><div class="pcard-head"><span class="keybadge sm">' + u.esc(it.key) + '</span><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + (idx + 1) + '. ' + u.esc(s.title) + '</span></div>' +
        (pui.parts && chips ? '<div class="row wrap" style="gap:3px;margin-bottom:6px">' + chips + '</div>' : '');
      if (!s.sheets.length) inner += '<p class="fine">악보 사진이 없어요.</p>';
      inner += s.sheets.map((sh, si) => '<div class="sheet-card" data-psheet="' + si + '" data-psong="' + s.id + '">' +
        PC.sheetWrapHtml(s, si, { pins: pui.parts, noBorder: true }) + '</div>').join('');
      inner += '</div>';
      return inner;
    }).join('') + '</div>';

    h += '<div class="stack" style="margin-top:6px">' +
      '<button type="button" class="btn primary big" id="pdfDl">⬇ PDF 다운로드</button>' +
      '<div class="grid2"><button type="button" class="btn ghost" id="pdfShare">🔗 공유하기</button><button type="button" class="btn ghost" id="pdfJpg">🖼️ 이미지(JPG)로 저장</button></div>' +
      '<button type="button" class="btn ghost big" id="pdfPrint">🖨 인쇄</button>' +
      '</div>';
    h += '<p class="fine center" style="margin:10px 0 0">PDF는 150DPI로 그려 한글·파트 배지·필기가 그대로 들어가요. 100% 기기 안에서 만들어요.</p>';

    scr.innerHTML = h;
    bindPdf(target, info);

    function bindTop() { $$('[data-go]', scr).forEach(b => b.onclick = () => PC.ui.go(b.dataset.go, b.dataset.voice ? undefined : b.dataset.id)); }
    function bindPdf(target, info) {
      $$('[data-go]', scr).forEach(b => b.onclick = () => { const v = b.dataset.go; if (v.indexOf('/') >= 0) { const p = v.split('/'); PC.ui.go(p[0], p[1]); } else PC.ui.go(v); });
      /* 미리보기 악보 이미지·필기·핀 마운트 */
      info.items.forEach(it => { const s = it.song; const card = $('#pdfPrev [data-pcard="' + s.id + '"]', scr); if (card) PC.mountSheets(card, s, { mode: 'view' }); });
      $$('#pdfPrev .pin', scr).forEach(p => { p.style.display = ''; });
      /* 페이지 수 안내 */
      const pages = buildPages(info.items, pui); const pi = $('#pdfPageInfo', scr); if (pi) pi.textContent = pages.length + '쪽 (' + pages.map(p => p.landscape ? '가로' : '세로').join('·') + ')';
      /* 토글 */
      const bindTg = (id, key) => { const el = $(id, scr); el.onchange = () => { pui[key] = el.checked; PC.render(); }; };
      bindTg('#tgGrid', 'grid2'); bindTg('#tgSpread', 'spread'); bindTg('#tgParts', 'parts'); bindTg('#tgDraw', 'draw');
      /* 키 바꾸기 */
      $('#pdfKeyBtn', scr).onclick = () => openPdfKeyModal(target, info);
      /* 버튼들 */
      const busy = (btn, on, txt) => { if (on) { btn.dataset.t = btn.textContent; btn.textContent = txt; btn.disabled = true; } else { btn.textContent = btn.dataset.t || btn.textContent; btn.disabled = false; } };
      $('#pdfDl', scr).onclick = async function () {
        const b = this; busy(b, true, 'PDF 만드는 중…');
        try { const r = await buildPdf(target); PC.lastPdf = r; await PC.plat.saveFile(r.name, 'application/pdf', new Blob([r.bytes], { type: 'application/pdf' })); PC.toast('PDF를 저장했어요 (' + r.pageCount + '쪽)', 'ok'); }
        catch (e) { PC.toast('PDF를 만들지 못했어요: ' + (e.message || e), 'err'); }
        busy(b, false);
      };
      $('#pdfShare', scr).onclick = async function () {
        const b = this; busy(b, true, '준비 중…');
        try { const r = await buildPdf(target); PC.lastPdf = r; await PC.plat.shareFile(r.name, 'application/pdf', new Blob([r.bytes], { type: 'application/pdf' })); }
        catch (e) { PC.toast('공유하지 못했어요: ' + (e.message || e), 'err'); }
        busy(b, false);
      };
      $('#pdfJpg', scr).onclick = async function () {
        const b = this; busy(b, true, 'JPG 만드는 중…');
        try {
          const opts = Object.assign({}, pui);
          const { info: inf, canvases } = await renderAllPages(target, opts);
          if (!canvases.length) throw new Error('내보낼 악보가 없어요');
          const safe = String(inf.title || '찬양콘티').replace(/[\\/:*?"<>|]/g, '').trim() || '찬양콘티';
          for (let i = 0; i < canvases.length; i++) {
            const blob = await new Promise(res => canvases[i].toBlob(res, 'image/jpeg', 0.9));
            await PC.plat.saveFile('찬양콘티_' + safe + (inf.date ? '_' + inf.date : '') + (canvases.length > 1 ? '_p' + (i + 1) : '') + '.jpg', 'image/jpeg', blob);
          }
          PC.toast('JPG ' + canvases.length + '장을 저장했어요', 'ok');
        } catch (e) { PC.toast('JPG를 만들지 못했어요: ' + (e.message || e), 'err'); }
        busy(b, false);
      };
      $('#pdfPrint', scr).onclick = async function () {
        const b = this; busy(b, true, '인쇄 준비 중…');
        try {
          const opts = Object.assign({}, pui);
          const { canvases } = await renderAllPages(target, opts);
          const area = document.getElementById('printArea');
          area.innerHTML = canvases.map(c => '<img alt="인쇄 페이지" src="' + c.toDataURL('image/jpeg', 0.9) + '">').join('');
          document.body.classList.add('printing');
          let restored = false; const restore = () => { if (restored) return; restored = true; document.body.classList.remove('printing'); window.removeEventListener('afterprint', restore); };
          window.addEventListener('afterprint', restore);
          PC.plat.print();
          setTimeout(restore, 5000);
        } catch (e) { PC.toast('인쇄할 수 없어요: ' + (e.message || e), 'err'); }
        busy(b, false);
      };
    }
  };

  function openPdfKeyModal(target, info) {
    const rows = info.items.map((it, i) => {
      const s = it.song; const base = target.type === 'song' ? s.key : (s.newKey || s.key);
      const cur = it.key;
      return '<div class="row" style="margin-bottom:8px;gap:8px"><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:700">' + (i + 1) + '. ' + u.esc(s.title) + '</span>' +
        '<select data-kk="' + s.id + '" style="width:110px">' + M.KEYS.map(k => '<option' + (k === cur ? ' selected' : '') + '>' + k + '</option>').join('') + '</select></div>';
    }).join('');
    const html = '<div class="m-head"><h2>🔑 보는 키 바꾸기</h2><button type="button" class="m-x" data-close>✕</button></div>' +
      '<p class="small muted" style="margin:0 0 10px">' + (target.type === 'song' ? '이 곡을 볼 키를 고르세요. 텍스트 코드표도 함께 전조돼요.' : '곡마다 이 콘티에서 볼 키를 고르세요.') + '</p>' + rows +
      '<div class="m-foot"><button type="button" class="btn primary" id="pkSave">적용</button></div>';
    PC.modal.show(html, { onMount(c) {
      $('#pkSave', c).onclick = () => {
        $$('[data-kk]', c).forEach(sel => {
          const s = PC.findSong(sel.dataset.kk); if (!s) return; const k = sel.value;
          if (target.type === 'song') { s.newKey = (k === s.key) ? null : k; PC.touch(s); }
          else { const it = info.conti.items.find(x => x.songId === s.id); if (it) { const base = s.newKey || s.key; it.key = (k === base) ? '' : k; } PC.touch(info.conti); }
        });
        PC.saveState(); PC.modal.close(); PC.render();
      };
    } });
  }

  PC.pdfBuildPdf = buildPdf;
  PC.pdfRenderAll = renderAllPages;

  /* ── 콘티 곡 카드의 ↓ 버튼: 이 곡 악보만 PDF 또는 JPG 로 바로 저장 ── */
  PC.downloadSong = async function (songId, key, fmt) {
    const target = { type: 'song', id: songId, key: key || '' };
    const single = (targetItems(target).items || [])[0];
    if (!single) throw new Error('곡을 찾을 수 없어요');
    if (!single.song.sheets.length) throw new Error('이 곡에는 악보 사진이 없어요');
    if (fmt === 'jpg') {
      const opts = Object.assign({}, pui);
      const { info: inf, canvases } = await renderAllPages(target, opts);
      if (!canvases.length) throw new Error('내보낼 악보가 없어요');
      const safe = String(inf.title || '찬양콘티').replace(/[\\/:*?"<>|]/g, '').trim() || '찬양콘티';
      for (let i = 0; i < canvases.length; i++) {
        const blob = await new Promise(res => canvases[i].toBlob(res, 'image/jpeg', 0.9));
        await PC.plat.saveFile('찬양콘티_' + safe + (canvases.length > 1 ? '_p' + (i + 1) : '') + '.jpg', 'image/jpeg', blob);
      }
      return { format: 'jpg', pages: canvases.length };
    }
    const r = await buildPdf(target); PC.lastPdf = r;
    await PC.plat.saveFile(r.name, 'application/pdf', new Blob([r.bytes], { type: 'application/pdf' }));
    return { format: 'pdf', pages: r.pageCount, name: r.name };
  };
})();
