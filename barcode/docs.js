/* ══════════════════════════════════════════════════════════════
   덕신교회 헌금 바코드 — 인쇄 서식 · 통계
   · 수입내역서(첨부 양식 위 인쇄) · 헌금 접수 확인표 · 주간 헌금 보고서
   · 기간 헌금 집계표 · 수입항목별 통계표
   · 인쇄 대기함에 담긴 서식을 그대로 다시 만들어 인쇄
   모든 서식은 브라우저에서만 만들고, 바깥으로 나가는 자료는 없습니다.
   ══════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const BA = window.BarcodeApp;
  if (!BA) { console.warn('BarcodeApp 없음 — docs.js 를 건너뜁니다'); return; }

  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const esc = BA.esc, won = BA.won;
  const state = () => BA.state;

  /* ─────────── 양식 파일 저장소 (IndexedDB) ─────────── */
  const FormStore = (() => {
    const DB = 'deoksin_barcode_files', STORE = 'files';
    let db = null, ready = null;
    function open() {
      if (ready) return ready;
      ready = new Promise(res => {
        if (!('indexedDB' in window)) { res(null); return; }
        let rq;
        try { rq = indexedDB.open(DB, 1); } catch (e) { res(null); return; }
        rq.onupgradeneeded = () => { try { rq.result.createObjectStore(STORE); } catch (e) { } };
        rq.onsuccess = () => { db = rq.result; res(db); };
        rq.onerror = () => res(null);
      });
      return ready;
    }
    async function get(key) {
      const d = await open();
      if (d) {
        try {
          return await new Promise((res, rej) => {
            const tx = d.transaction(STORE, 'readonly');
            const r = tx.objectStore(STORE).get(key);
            r.onsuccess = () => res(r.result || null);
            r.onerror = () => rej(r.error);
          });
        } catch (e) { }
      }
      return null;
    }
    async function set(key, val) {
      const d = await open();
      if (!d) return false;
      try {
        await new Promise((res, rej) => {
          const tx = d.transaction(STORE, 'readwrite');
          tx.objectStore(STORE).put(val, key);
          tx.oncomplete = () => res();
          tx.onerror = () => rej(tx.error);
        });
        return true;
      } catch (e) { return false; }
    }
    async function del(key) {
      const d = await open();
      if (!d) return;
      try {
        await new Promise(res => {
          const tx = d.transaction(STORE, 'readwrite');
          tx.objectStore(STORE).delete(key);
          tx.oncomplete = () => res();
          tx.onerror = () => res();
        });
      } catch (e) { }
    }
    return { get, set, del };
  })();

  let FORM = null;          // {kind:'image'|'pdf', name, dataUrl, at}

  async function loadForm() {
    FORM = await FormStore.get('income-form');
    return FORM;
  }

  function isImage() { return FORM && FORM.kind === 'image' && /^data:image\//.test(FORM.dataUrl || ''); }

  /* ─────────── 공통 ─────────── */
  function church() {
    const s = state();
    return (s.church || '덕신교회').trim() || '덕신교회';
  }
  function docCfg() {
    const s = state();
    const d = (s.settings && s.settings.doc) || {};
    return {
      title: d.title || '수입내역서',
      sign: Array.isArray(d.sign) && d.sign.length === 3 ? d.sign : ['계수', '재정부', '담임목사'],
      withStats: !!d.withStats,
      formBg: !!d.formBg,
      formTop: num(d.formTop, 55),
      formLeft: num(d.formLeft, 18),
      formWidth: num(d.formWidth, 174),
      formFont: num(d.formFont, 9.5),
      itemFilter: Array.isArray(d.itemFilter) ? d.itemFilter.filter(Boolean) : [],
      splitItems: !!d.splitItems,
      sheet: sheetCfg()
    };
  }
  function num(v, d) { const n = Number(v); return isFinite(n) && n > 0 ? n : d; }
  function clampNum(v, min, max, d) {
    const n = Number(v);
    if (!isFinite(n)) return d;
    return Math.min(max, Math.max(min, n));
  }
  /* 헌금 집계표 (3단 서식) 설정 — 교회 종이 서식 사진과 같은 모양 */
  function sheetCfg(over) {
    const d = (state().settings && state().settings.doc) || {};
    const s = Object.assign({}, d.sheet || {}, over || {});
    return {
      subtotal: !!s.subtotal,
      overlay: !!s.overlay,
      title: String(s.title == null ? '' : s.title).trim(),
      rows: Math.round(clampNum(s.rows, 8, 26, 24)),
      top: Math.round(clampNum(s.top, 0, 120, 16) * 10) / 10,
      left: Math.round(clampNum(s.left, 0, 60, 9) * 10) / 10,
      width: Math.round(clampNum(s.width, 120, 205, 192) * 10) / 10,
      font: Math.round(clampNum(s.font, 6, 16, 10.5) * 10) / 10
    };
  }

  /* ─────────── 헌금 항목 고르기 ─────────── */
  function allItemNames() {
    const s = state();
    const names = [];
    const push = n => { const v = String(n || '').trim(); if (v && names.indexOf(v) < 0) names.push(v); };
    (s.items || []).filter(i => !i.isGroup).forEach(i => push(i.name));
    (s.entries || []).forEach(e => push(e.itemName));
    return names;
  }
  function docItemFilter() {
    const d = (state().settings && state().settings.doc) || {};
    const names = allItemNames();
    return (Array.isArray(d.itemFilter) ? d.itemFilter : []).filter(n => names.indexOf(n) >= 0);
  }
  function setDocItemFilter(list) {
    const d = state().settings.doc;
    const names = allItemNames();
    const uniq = Array.from(new Set((list || []).filter(n => names.indexOf(n) >= 0)));
    /* 전부 골랐거나 하나도 안 골랐으면 '전체'와 같으므로 빈 배열로 둔다 */
    d.itemFilter = (uniq.length && uniq.length < names.length) ? uniq : [];
    BA.save();
    renderDocItemPicker();
    updateDocCount();
  }
  function filterByItems(list) {
    const sel = docItemFilter();
    if (!sel.length) return list;
    const set = new Set(sel);
    return list.filter(e => set.has(e.itemName || '기타'));
  }
  function noteOf(sel) {
    if (!sel || !sel.length) return '';
    return sel.length > 3 ? sel.slice(0, 3).join('·') + ' 외 ' + (sel.length - 3) + '가지' : sel.join('·');
  }
  function itemFilterNote() { return noteOf(docItemFilter()); }

  function renderDocItemPicker() {
    const host = $('#docItemChips');
    if (!host) return;
    const names = allItemNames();
    const sel = docItemFilter();
    const on = n => !sel.length || sel.indexOf(n) >= 0;
    host.innerHTML = names.length
      ? names.map(n => `<button type="button" class="itemChip${on(n) ? ' on' : ''}" data-item="${esc(n)}" aria-pressed="${on(n)}">${esc(n)}</button>`).join('')
      : '<span class="emptyNote">헌금 항목이 없습니다.</span>';
    const cnt = $('#docItemCount');
    if (cnt) cnt.textContent = sel.length ? sel.length + '가지 선택' : '전체 ' + names.length + '가지';
    const split = $('#optSplitItems');
    if (split) split.checked = !!docCfg().splitItems;
    renderSheetOpts();
  }

  /* ─────────── 헌금 집계표 설정 (체크박스·제목·줄 수·오프셋 mm) ─────────── */
  let sheetTitleTimer = null;
  function renderSheetOpts() {
    if (!$('#optSheetSubtotal')) return;
    const c = sheetCfg();
    const set = (id, v) => { const el = $(id); if (el && document.activeElement !== el) el.value = v; };
    set('#sheetTitleInput', c.title);
    set('#sheetRows', c.rows);
    set('#sheetTop', c.top); set('#sheetLeft', c.left); set('#sheetWidth', c.width); set('#sheetFont', c.font);
    $('#optSheetSubtotal').checked = c.subtotal;
    if ($('#optSheetOverlay')) $('#optSheetOverlay').checked = c.overlay;
    if ($('#sheetOvFields')) $('#sheetOvFields').hidden = !c.overlay;
  }
  function saveSheet(patch) {
    const d = state().settings.doc;
    d.sheet = Object.assign({}, d.sheet || {}, patch || {});
    BA.save();
    renderSheetOpts();
    refreshSheetPreview();
  }
  /* 미리보기를 열어 둔 채 체크박스·설정을 바꾸면 곧바로 다시 그린다 */
  function refreshSheetPreview() {
    const card = $('#docPreviewCard');
    if (!card || card.hidden || card.dataset.kind !== 'sheet' || card.dataset.qid) return;
    const item = buildKind('sheet');
    if (!item.entries || !item.entries.length) return;
    previewItem(item, false, 'sheet', true);
  }

  function periodText(p) {
    const a = (p && p.rawFrom) || '', b = (p && p.rawTo) || '';
    if (a && b) return a + ' ~ ' + b;
    if (a) return a + ' 이후';
    if (b) return b + ' 이전';
    return '전체 기간';
  }

  function signBlock(lines) {
    const cfg = docCfg();
    const names = lines || cfg.sign;
    return `<div class="signTable"><div class="signCells">` +
      names.map(n => `<div class="signCell"><span class="scLabel">${esc(n)}</span><span class="scLine"></span></div>`).join('') +
      `</div></div>`;
  }

  function summaryOf(entries) {
    const total = entries.reduce((s, e) => s + (+e.amount || 0), 0);
    const count = entries.length;
    const people = new Set(entries.map(e => e.memberNo)).size;
    const items = {}, svcs = {}, days = {};
    entries.forEach(e => {
      const k = e.itemName || '기타';
      items[k] = items[k] || { count: 0, amount: 0 };
      items[k].count++; items[k].amount += (+e.amount || 0);
      const s = e.service || '기타';
      svcs[s] = svcs[s] || { count: 0, amount: 0 };
      svcs[s].count++; svcs[s].amount += (+e.amount || 0);
      const d = e.date || '';
      days[d] = days[d] || { count: 0, amount: 0 };
      days[d].count++; days[d].amount += (+e.amount || 0);
    });
    return {
      total, count, people,
      avg: count ? Math.round(total / count) : 0,
      perPerson: people ? Math.round(total / people) : 0,
      items, svcs, days
    };
  }

  function pct(part, whole) { return whole ? Math.round(part / whole * 1000) / 10 : 0; }

  function rowsByKey(obj, order) {
    return Object.keys(obj).sort((a, b) => {
      if (order === 'date') return a.localeCompare(b);
      return obj[b].amount - obj[a].amount;
    }).map(k => ({ key: k, ...obj[k] }));
  }

  /* ─────────── 헌금 집계표 (3단 6열 서식) ───────────
     교회에서 쓰는 종이 서식(주정헌금 집계표)과 같은 모양.
     · 제목 상자(이중 테두리): {항목명} 집계표 (2026년 12월 20일)
     · 3단 × (성명 | 금액) 6열, 단 사이는 이중 세로선, 한 단 24줄(72칸)
     · 왼쪽 단부터 아래로 채우고, 넘으면 다음 단 → 다음 장
     · 날짜·항목마다 새 장 (항목 선택 칩 · 기간을 따름)
     · [1부·2부 끝부분 합계] 체크 시 1부 명단 끝에 `1부 계`, 2부 명단 끝에 `2부 계`
     · 인쇄된 종이 서식 위에 글자만 얹기(overlay)에서는 선·머리글을 빼고
       날짜·성명·금액만 같은 자리에 인쇄한다. */
  function krDateText(dateStr) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
    if (!m) return String(dateStr || '');
    return (+m[1]) + '년 ' + (+m[2]) + '월 ' + (+m[3]) + '일';
  }
  function sheetPartOf(e) {
    const svc = String(e.service || '').trim();
    if (/1부/.test(svc)) return '1부';
    if (/2부/.test(svc)) return '2부';
    if (/3부/.test(svc)) return '3부';
    return svc || '기타';
  }
  function sheetPartRank(p) {
    if (p === '1부') return 0;
    if (p === '2부') return 1;
    if (p === '3부') return 2;
    return p === '기타' ? 9 : 3;
  }
  /* 명단을 칸 목록으로 — 1부 → 2부 → 3부 → 그 밖 예배 순, 각 부 안은 교인번호 순.
     합계를 넣으면 각 부 명단 바로 뒤에 `{부} 계` 칸을 넣는다. */
  function sheetCellsOf(list, subtotal) {
    const groups = {};
    list.forEach(e => { const k = sheetPartOf(e); (groups[k] = groups[k] || []).push(e); });
    const parts = Object.keys(groups).sort((a, b) =>
      sheetPartRank(a) - sheetPartRank(b) || a.localeCompare(b, 'ko'));
    const byMember = (a, b) =>
      String(a.memberNo || '').localeCompare(String(b.memberNo || '')) ||
      String(a.name || '').localeCompare(String(b.name || ''), 'ko') ||
      (a.ts || 0) - (b.ts || 0);
    const cells = [];
    parts.forEach(p => {
      const rows = groups[p].slice().sort(byMember);
      rows.forEach(e => cells.push({ name: e.name || '', amount: +e.amount || 0, sub: false }));
      if (subtotal) {
        const sum = rows.reduce((s, e) => s + (+e.amount || 0), 0);
        cells.push({ name: p === '기타' ? '합계' : p + ' 계', amount: sum, sub: true });
      }
    });
    return cells;
  }
  function sheetPageHtml(ctx) {
    const cfg = ctx.cfg, R = cfg.rows, cells = ctx.cells;
    const W = cfg.width;
    const gapW = 0.9 * (W / 192);
    const secW = (W - gapW * 2) / 3;
    const nameW = secW * 0.542, amtW = secW - nameW;
    const cols = [nameW, amtW, gapW, nameW, amtW, gapW, nameW, amtW]
      .map(v => v.toFixed(2) + 'mm').join(' ');
    let inner = '';
    for (let r = 0; r <= R; r++) {
      for (let s = 0; s < 3; s++) {
        if (s > 0) inner += `<div class="shGap"></div>`;
        const lastCol = s === 2;
        if (r === 0) {
          inner += `<div class="shCell shHead shName">성 명</div>`
            + `<div class="shCell shHead shAmt${lastCol ? ' shEnd' : ''}">금 액</div>`;
        } else {
          const c = cells[s * R + (r - 1)];
          const cls = c && c.sub ? ' shSub' : '';
          inner += `<div class="shCell shName${cls}">${c ? esc(c.name) : ''}</div>`
            + `<div class="shCell shAmt${lastCol ? ' shEnd' : ''}${cls}">${c ? won(c.amount) : ''}</div>`;
        }
      }
    }
    const overlay = !!cfg.overlay;
    return `<div class="sheetPage${overlay ? ' shOverlay' : ''}" style="padding:${cfg.top}mm 0 0 ${cfg.left}mm;--sh-font:${cfg.font}pt">`
      + `<div class="shWrap" style="width:${W}mm">`
      + `<div class="shTitleBox"><div class="shTitleInner">`
      + `<span class="shTitleMain">${esc(ctx.titleBase)}</span>`
      + `<span class="shTitleOpen"> (</span><span class="shTitleDate">${esc(ctx.dateText)}</span><span class="shTitleClose">)</span>`
      + `</div></div>`
      + `<div class="shGapTop"></div>`
      + `<div class="shGrid" style="grid-template-columns:${cols};grid-template-rows:9.4mm repeat(${R}, 9.6mm)">${inner}</div>`
      + `</div></div>`;
  }
  function sheetPages(entries, period, sheetOver) {
    if (!entries.length) return [];
    const cfg = sheetCfg(sheetOver);
    const groups = {};
    entries.forEach(e => {
      const k = (e.date || '') + '\u0001' + (e.itemName || '기타');
      (groups[k] = groups[k] || []).push(e);
    });
    const keys = Object.keys(groups).sort((a, b) => {
      const A = a.split('\u0001'), B = b.split('\u0001');
      if (A[0] !== B[0]) return A[0].localeCompare(B[0]);
      const sa = groups[a].reduce((s, e) => s + (+e.amount || 0), 0);
      const sb = groups[b].reduce((s, e) => s + (+e.amount || 0), 0);
      return sb - sa || A[1].localeCompare(B[1], 'ko');
    });
    const CAP = cfg.rows * 3;
    const pages = [];
    keys.forEach(k => {
      const parts = k.split('\u0001');
      const date = parts[0], itemName = parts[1];
      const cells = sheetCellsOf(groups[k], cfg.subtotal);
      const base = cfg.title ? cfg.title.replace(/\{항목\}/g, itemName) : (itemName + ' 집계표');
      const dateText = krDateText(date);
      const total = Math.max(1, Math.ceil(cells.length / CAP));
      for (let pi = 0; pi < total; pi++) {
        pages.push(sheetPageHtml({
          titleBase: base, dateText,
          cells: cells.slice(pi * CAP, (pi + 1) * CAP),
          cfg, partNo: pi + 1, partCount: total
        }));
      }
    });
    return pages;
  }

  /* ─────────── 헌금 접수 확인표 ─────────── */
  function slipHtml(e, idx, total) {
    return `<div class="slip">
      <div class="slipTop">
        <span class="slipChurch">${esc(church())}</span>
        <b class="slipTitle">헌금 접수 확인표</b>
        <span class="slipNo">${idx} / ${total}</span>
      </div>
      <table class="slipT">
        <tr><th>성명</th><td class="sName">${esc(e.name)}</td><th>교인번호</th><td class="c">${esc(e.memberNo || '')}</td></tr>
        <tr><th>헌금 종류</th><td>${esc(e.itemName || '')}</td><th>금액</th><td class="num">${won(e.amount)}원</td></tr>
        <tr><th>일자</th><td class="c">${esc(e.date || '')}</td><th>예배</th><td class="c">${esc(e.service || '')}</td></tr>
        <tr><th>적요</th><td colspan="3" class="memo">${esc(e.memo || '')}</td></tr>
      </table>
      <div class="slipFoot"><span>위와 같이 접수하였습니다.</span><span>접수자 ____________ (인)</span></div>
    </div>`;
  }

  function receiptPages(entries) {
    if (!entries.length) return [];
    const PER = 6;
    const pages = [];
    for (let i = 0; i < entries.length; i += PER) {
      const chunk = entries.slice(i, i + PER);
      pages.push(`<div class="reportPage receiptPage"><div class="slipGrid">` +
        chunk.map((e, j) => slipHtml(e, i + j + 1, entries.length)).join('') +
        `</div></div>`);
    }
    return pages;
  }

  /* ─────────── 주간 헌금 보고서 ─────────── */
  function weekStart(dateStr) {
    const d = new Date(dateStr + 'T00:00:00');
    if (isNaN(d)) return dateStr;
    d.setDate(d.getDate() - d.getDay());
    const z = n => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate());
  }
  function addDaysStr(s, n) { return BA.addDays(s, n); }
  function fmtMd(s) { return s ? s.slice(5).replace('-', '/') : ''; }

  function weeklyPages(entries) {
    if (!entries.length) return [];
    const groups = {};
    entries.forEach(e => {
      const k = weekStart(e.date || '');
      (groups[k] = groups[k] || []).push(e);
    });
    const keys = Object.keys(groups).sort();
    const pages = [];
    keys.forEach(k => {
      const list = groups[k].sort((a, b) => (a.date + (a.service || '')).localeCompare(b.date + (b.service || '')));
      const sum = summaryOf(list);
      const end = addDaysStr(k, 6);
      const svcRows = rowsByKey(sum.svcs).map(r =>
        `<tr><td>${esc(r.key)}</td><td class="c">${r.count}</td><td class="num">${won(r.amount)}</td></tr>`).join('');
      const itemRows = rowsByKey(sum.items).map(r =>
        `<tr><td>${esc(r.key)}</td><td class="c">${r.count}</td><td class="num">${won(r.amount)}</td><td class="c">${pct(r.amount, sum.total)}%</td></tr>`).join('');
      const detailAll = list.map((e, i) =>
        `<tr><td class="c">${i + 1}</td><td class="c">${esc(fmtMd(e.date))}</td><td class="c">${esc(e.service || '')}</td><td>${esc(e.name)}</td><td class="c">${esc(e.itemName || '')}</td><td class="num">${won(e.amount)}</td></tr>`);
      const FIRST_CAP = 10, CONT_CAP = 26;
      const firstRows = detailAll.slice(0, FIRST_CAP).join('');

      pages.push(`<div class="reportPage">
        <h1>${esc(church())} 주간 헌금 보고서</h1>
        <p class="rsub">${esc(k)} (주일) ~ ${esc(end)} (토) · ${sum.count}건 · ${sum.people}명 · 총 <b>${won(sum.total)}원</b></p>
        <div class="twoCol">
          <table><thead><tr><th>예배</th><th>건수</th><th>금액</th></tr></thead><tbody>${svcRows}
            <tr class="total"><td>합계</td><td class="c">${sum.count}</td><td class="num">${won(sum.total)}</td></tr></tbody></table>
          <table><thead><tr><th>헌금 종류</th><th>건수</th><th>금액</th><th>비율</th></tr></thead><tbody>${itemRows}
            <tr class="total"><td>합계</td><td class="c">${sum.count}</td><td class="num">${won(sum.total)}</td><td class="c">100%</td></tr></tbody></table>
        </div>
        <table class="detailT"><thead><tr><th>#</th><th>날짜</th><th>예배</th><th>성명</th><th>종류</th><th>금액</th></tr></thead><tbody>${firstRows}</tbody></table>
        <p class="rsub2">건당 평균 ${won(sum.avg)}원 · 1인 평균 ${won(sum.perPerson)}원</p>
        ${signBlock()}
      </div>`);

      if (detailAll.length > FIRST_CAP) {
        for (let i = FIRST_CAP; i < detailAll.length; i += CONT_CAP) {
          pages.push(`<div class="reportPage">
            <h1>${esc(church())} 주간 헌금 보고서 (명세)</h1>
            <p class="rsub">${esc(k)} ~ ${esc(end)} · ${i + 1}–${Math.min(i + CONT_CAP, detailAll.length)}번째</p>
            <table class="detailT"><thead><tr><th>#</th><th>날짜</th><th>예배</th><th>성명</th><th>종류</th><th>금액</th></tr></thead>
              <tbody>${detailAll.slice(i, i + CONT_CAP).join('')}</tbody></table>
          </div>`);
        }
      }
    });
    return pages;
  }

  /* ─────────── 기간 헌금 집계표 ─────────── */
  function reportPages(entries, period) {
    if (!entries.length) return [];
    const sum = summaryOf(entries);
    const itemRows = rowsByKey(sum.items).map(r =>
      `<tr><td>${esc(r.key)}</td><td class="c">${r.count}</td><td class="num">${won(r.amount)}</td><td class="c">${pct(r.amount, sum.total)}%</td></tr>`).join('');
    const svcRows = rowsByKey(sum.svcs).map(r =>
      `<tr><td>${esc(r.key)}</td><td class="c">${r.count}</td><td class="num">${won(r.amount)}</td></tr>`).join('');
    const dateList = rowsByKey(sum.days, 'date');
    const dateCap = dateList.slice(0, 14);
    const dateRows = dateCap.map(r =>
      `<tr><td class="c">${esc(r.key)}</td><td class="c">${r.count}</td><td class="num">${won(r.amount)}</td></tr>`).join('') +
      (dateList.length > dateCap.length ? `<tr><td colspan="3" class="c">… ${dateList.length - dateCap.length}일 더 (아래 명세 참조)</td></tr>` : '');

    const pages = [`<div class="reportPage">
      <h1>${esc(church())} 헌금 집계표</h1>
      <p class="rsub">기간 ${esc(periodText(period))}${itemFilterNote() ? ' · 항목 ' + esc(itemFilterNote()) : ''} · ${sum.count}건 · ${sum.people}명 · 총 <b>${won(sum.total)}원</b> · 출력 ${BA.todayStr()}</p>
      <div class="twoCol">
        <table><thead><tr><th>헌금 종류</th><th>건수</th><th>금액</th><th>비율</th></tr></thead><tbody>${itemRows}
          <tr class="total"><td>합계</td><td class="c">${sum.count}</td><td class="num">${won(sum.total)}</td><td class="c">100%</td></tr></tbody></table>
        <table><thead><tr><th>예배</th><th>건수</th><th>금액</th></tr></thead><tbody>${svcRows || '<tr><td colspan="3" class="c">—</td></tr>'}
          <tr class="total"><td>합계</td><td class="c">${sum.count}</td><td class="num">${won(sum.total)}</td></tr></tbody></table>
      </div>
      <table><thead><tr><th>날짜</th><th>건수</th><th>금액</th></tr></thead><tbody>${dateRows}</tbody></table>
      ${signBlock()}
    </div>`];

    const PER = 26;
    for (let i = 0; i < entries.length; i += PER) {
      const chunk = entries.slice(i, i + PER);
      pages.push(`<div class="reportPage">
        <h1>${esc(church())} 헌금 명세</h1>
        <p class="rsub">기간 ${esc(periodText(period))} · ${i + 1}–${Math.min(i + PER, entries.length)}번째</p>
        <table class="detailT"><thead><tr><th>#</th><th>날짜</th><th>예배</th><th>교인번호</th><th>성명</th><th>종류</th><th>금액</th><th>적요</th></tr></thead><tbody>
          ${chunk.map((e, j) => `<tr><td class="c">${i + j + 1}</td><td class="c">${esc(e.date)}</td><td class="c">${esc(e.service || '')}</td><td class="c">${esc(e.memberNo)}</td><td>${esc(e.name)}</td><td class="c">${esc(e.itemName)}</td><td class="num">${won(e.amount)}</td><td>${esc(e.memo || '')}</td></tr>`).join('')}
        </tbody></table>
      </div>`);
    }
    return pages;
  }

  /* ─────────── 주보 명단 ───────────
     선택한 기간·예배의 헌금 집계 명단을 헌금 종류별로 묶고, 각 종류 안은 가나다순으로 정렬한다.
     · 배우자가 있으면 여자 · 남자 순서(가운뎃점 U+00B7): 장경하 · 박한성
     · 배우자 성별을 모르면 본인 성별 기준(본인 남 → 배우자 · 본인, 본인 여/미지정 → 본인 · 배우자)
     · 배우자가 없으면 본인 이름만
     · 같은 헌금 종류 안에서 같은 부부·같은 분이 여러 번 나와도 한 번만 */
  function bulletinNameOf(e) {
    const s = state();
    const m = (s.members || []).find(x => x.no === e.memberNo) || (s.members || []).find(x => x.name === e.name) || null;
    const self = (m && m.name) || e.name || '';
    const spouse = String((m && m.partner) || e.partner || '').trim();
    if (!spouse) return self;
    const gSelf = BA.normGender ? BA.normGender(m && m.gender) : '';
    const sm = (s.members || []).find(x => x !== m && x.name === spouse) || null;
    const gSp = BA.normGender ? BA.normGender(sm && sm.gender) : '';
    let female = '', male = '';
    if (gSelf === '여') female = self; else if (gSelf === '남') male = self;
    if (gSp === '여') female = spouse; else if (gSp === '남') male = spouse;
    if (female && male) return female + ' · ' + male;
    if (gSelf === '남') return spouse + ' · ' + self;
    if (gSelf === '여') return self + ' · ' + spouse;
    if (gSp === '남') return self + ' · ' + spouse;
    if (gSp === '여') return spouse + ' · ' + self;
    return self + ' · ' + spouse;
  }

  /* 〈온라인〉 분리 옵션 (기본 꺼짐)
     · bank     : 은행명(obankName · 기록의 bank) 값이 있으면 온라인
     · memo     : 적요(memo)에 '온라인' 포함
     · service  : 예배명(service)에 '온라인' 포함
     · bankmemo : 은행명 또는 적요에 '온라인' 포함 */
  function bulOnlineCfg() {
    const el = $('#chkBulOnline');
    const by = $('#bulOnlineBy');
    return { on: !!(el && el.checked), by: (by && by.value) || 'bank' };
  }
  function isOnlineEntry(e, by) {
    const bank = String((e && e.bank) || '').trim();
    const memo = String((e && e.memo) || '');
    const svc = String((e && e.service) || '');
    if (by === 'memo') return memo.indexOf('온라인') >= 0;
    if (by === 'service') return svc.indexOf('온라인') >= 0;
    if (by === 'bankmemo') return bank.indexOf('온라인') >= 0 || memo.indexOf('온라인') >= 0;
    return bank !== '';
  }

  function bulletinGroups(entries, online) {
    const s = state();
    const order = {};
    (s.items || []).forEach((it, i) => { if (it && it.name && order[it.name] == null) order[it.name] = i; });
    const onlineOn = !!(online && online.on);
    const onlineBy = (online && online.by) || 'bank';
    const byItem = {};
    entries.forEach(e => {
      const key = String(e.itemName || '기타').trim() || '기타';
      const g = (byItem[key] = byItem[key] || { itemName: key, names: [], seen: {}, onlineNames: [], seenOnline: {} });
      const nm = bulletinNameOf(e);
      if (!nm) return;
      if (onlineOn && isOnlineEntry(e, onlineBy)) {
        if (!g.seenOnline[nm]) { g.seenOnline[nm] = 1; g.onlineNames.push(nm); }
      } else if (!g.seen[nm]) { g.seen[nm] = 1; g.names.push(nm); }
    });
    const keys = Object.keys(byItem).sort((a, b) => {
      const ao = order[a] != null ? order[a] : 999, bo = order[b] != null ? order[b] : 999;
      return ao - bo || a.localeCompare(b, 'ko');
    });
    const ko = (a, b) => a.localeCompare(b, 'ko');
    return keys.map(k => {
      const g = byItem[k];
      if (!onlineOn) return { itemName: k, names: g.names.slice().sort(ko) };
      /* 온라인으로 한 번이라도 나온 분은 일반 명단에서 빼고 〈온라인〉 줄에만 */
      return {
        itemName: k,
        names: g.names.filter(n => !g.seenOnline[n]).sort(ko),
        onlineNames: g.onlineNames.slice().sort(ko)
      };
    });
  }

  function bulletinService() {
    const el = $('#bulletinService');
    return el && el.value && el.value !== '__all' ? el.value : '';
  }
  function bulletinEntriesFor(p) {
    let list = filterByItems(BA.entriesInRange(p.rawFrom, p.rawTo));
    const svc = bulletinService();
    if (svc) list = list.filter(e => (e.service || '') === svc);
    return list;
  }
  function bulletinCount(groups) {
    return groups.reduce((s, g) => s + g.names.length + ((g.onlineNames && g.onlineNames.length) || 0), 0);
  }

  /* 주보에 붙여넣기 좋은 글자 전체 */
  function bulletinText(entries, period, service, online) {
    const groups = bulletinGroups(entries, online);
    const lines = [
      church() + ' 주보 명단',
      periodText(period) + (service ? ' · ' + service : ' · 전체 예배') + ' · ' + bulletinCount(groups) + '명',
      ''
    ];
    groups.forEach(g => {
      lines.push('♣' + g.itemName);
      if (g.names.length) lines.push(g.names.join(', '));
      if (g.onlineNames && g.onlineNames.length) lines.push('〈온라인〉 ' + g.onlineNames.join(', '));
      lines.push('');
    });
    return lines.join('\n').replace(/\n+$/, '') + '\n';
  }

  function bulletinPages(entries, period, service, online) {
    if (!entries.length) return [];
    const groups = bulletinGroups(entries, online);
    const totalPeople = bulletinCount(groups);
    const CAP = 70;
    const pages = [];
    let rows = [], cnt = 0;
    const flush = () => { if (rows.length) { pages.push(rows); rows = []; cnt = 0; } };
    groups.forEach(g => {
      let gen = g.names.slice();
      let on = (g.onlineNames || []).slice();
      let first = true;
      while (gen.length || on.length) {
        if (CAP - cnt < 10 && rows.length) flush();
        let room = CAP - cnt;
        const row = { itemName: g.itemName + (first ? '' : ' (계속)'), general: [], online: [] };
        if (gen.length) {
          row.general = gen.slice(0, room);
          gen = gen.slice(row.general.length);
          room -= row.general.length; cnt += row.general.length;
        }
        if (on.length && room > 0) {
          row.online = on.slice(0, room);
          on = on.slice(row.online.length);
          room -= row.online.length; cnt += row.online.length;
        }
        rows.push(row);
        first = false;
        if (gen.length || on.length) flush();
      }
    });
    flush();
    return pages.map((pageRows, i) => `<div class="reportPage bulletinPage">
      <h1>${esc(church())} 주보 명단</h1>
      <p class="rsub">${esc(periodText(period))} · ${esc(service || '전체 예배')} · ${groups.length}가지 헌금 · ${totalPeople}명${pages.length > 1 ? ' · ' + (i + 1) + '/' + pages.length + '쪽' : ''}</p>
      <div class="bulList">
        ${pageRows.map(r => `<div class="bulBlock"><div class="bulItem">♣${esc(r.itemName)}</div>${r.general.length ? `<p class="bulNames">${r.general.map(esc).join(', ')}</p>` : ''}${r.online.length ? `<p class="bulNames bulOnline">〈온라인〉 ${r.online.map(esc).join(', ')}</p>` : ''}</div>`).join('')}
      </div>
    </div>`);
  }

  /* 클립보드 복사 — navigator.clipboard 실패 시 textarea + execCommand 폴백 */
  function copyText(text) {
    return new Promise(resolve => {
      const fallback = () => {
        try {
          const ta = document.createElement('textarea');
          ta.value = text; ta.setAttribute('readonly', '');
          ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
          document.body.appendChild(ta);
          ta.focus(); ta.select(); try { ta.setSelectionRange(0, text.length); } catch (e) { }
          const ok = document.execCommand('copy');
          ta.remove();
          resolve(!!ok);
        } catch (e) { resolve(false); }
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => resolve(true)).catch(() => fallback());
      } else fallback();
    });
  }

  /* ─────────── 항목별 수입내역서 (별지 분리) ─────────── */
  /* 고른 헌금 항목마다 새 장으로 나뉜다 — 각 장에 제목([십일조]),
     순번·성명·직분·금액·비고, 소계, 결재란이 따로 인쇄된다. */
  function itemIncomePages(entries, period, useForm) {
    if (!entries.length) return [];
    const cfg = docCfg();
    const form = useForm && isImage();
    const byItem = {};
    entries.forEach(e => {
      const k = e.itemName || '기타';
      (byItem[k] = byItem[k] || []).push(e);
    });
    const names = Object.keys(byItem).sort((a, b) => {
      const A = byItem[a].reduce((s, e) => s + (+e.amount || 0), 0);
      const B = byItem[b].reduce((s, e) => s + (+e.amount || 0), 0);
      return B - A || a.localeCompare(b);
    });
    const pages = [];
    names.forEach(name => {
      const list = byItem[name].slice().sort((a, b) =>
        (a.date + (a.service || '') + (a.memberNo || '')).localeCompare(b.date + (b.service || '') + (b.memberNo || '')));
      const total = list.reduce((s, e) => s + (+e.amount || 0), 0);
      const PER = form ? 22 : 24;
      const chunks = [];
      for (let i = 0; i < list.length; i += PER) chunks.push(list.slice(i, i + PER));

      chunks.forEach((chunk, ci) => {
        const first = ci === 0;
        const last = ci === chunks.length - 1;
        const head = form ? '' : `<h1 class="incChurch">${esc(church())}</h1>
          <div class="incTitle">${esc(cfg.title)} · <span class="incItemName">[${esc(name)}]</span></div>`;
        const tag = form ? `<div class="incItemTag">${esc(cfg.title)} · [${esc(name)}]</div>` : '';
        const meta = `<div class="incMeta${form ? ' small' : ''}">` +
          (form ? '' : `<span>기간 : ${esc(periodText(period))}</span>`) +
          `<span>헌금 항목 : ${esc(name)}</span><span>건수 : ${list.length}건</span><span>출력일 : ${esc(BA.todayStr())}</span></div>`;
        const body = chunk.map((e, i) =>
          `<tr><td class="c">${ci * PER + i + 1}</td><td>${esc(e.name)}</td><td class="c">${esc(e.position || '')}</td><td class="num">${won(e.amount)}</td><td>${esc(e.memo || '')}</td></tr>`).join('');
        const sub = last
          ? `<tr class="sub"><td colspan="3" class="r">소 계 (${list.length}건)</td><td class="num">${won(total)}</td><td></td></tr>`
          : '';
        const cont = (!first && !form) ? `<div class="incTitle small">${esc(cfg.title)} · <span class="incItemName">[${esc(name)}]</span> (계속)</div>` : '';
        const inner = `${first ? head + meta : cont}
          ${tag}
          <table class="incomeT">
            <thead><tr><th style="width:9%">순번</th><th style="width:27%">성명</th><th style="width:13%">직분</th><th style="width:22%">금액</th><th>비고</th></tr></thead>
            <tbody>${body}${sub}</tbody>
          </table>
          ${last ? signBlock() : ''}`;

        if (form) {
          pages.push(`<img class="formImg" src="${FORM.dataUrl}" alt=""><div class="reportPage onForm" style="padding:${cfg.formTop}mm ${cfg.formLeft}mm 0 ${cfg.formLeft}mm;width:${cfg.formWidth + cfg.formLeft * 2}mm;font-size:${cfg.formFont}pt">${inner}</div>`);
        } else {
          pages.push(`<div class="reportPage">${inner}</div>`);
        }
      });
    });
    return pages;
  }

  /* ─────────── 수입내역서 ─────────── */
  function incomePages(entries, period, useForm, split) {
    if (!entries.length) return [];
    const cfg = docCfg();
    if (split == null ? !!cfg.splitItems : !!split) return itemIncomePages(entries, period, useForm);
    const sum = summaryOf(entries);
    const form = useForm && isImage();
    const pages = [];

    /* 일자·예배별 묶음 */
    const groups = {};
    entries.forEach(e => {
      const k = (e.date || '') + '\u0001' + (e.service || '');
      (groups[k] = groups[k] || []).push(e);
    });
    const keys = Object.keys(groups).sort();

    const head = form ? '' : `<h1 class="incChurch">${esc(church())}</h1>
      <div class="incTitle">${esc(cfg.title)}</div>`;
    const meta = form
      ? `<div class="incMeta small"><span>건수 : ${sum.count}건</span><span>출력일 : ${esc(BA.todayStr())}</span></div>`
      : `<div class="incMeta"><span>기간 : ${esc(periodText(period))}</span><span>건수 : ${sum.count}건</span><span>출력일 : ${esc(BA.todayStr())}</span></div>`;

    /* 행 묶음 만들기 (페이지당 줄 수 제한) */
    const PER = 24;
    let rows = [];
    let no = 0;
    keys.forEach(k => {
      const [d, svc] = k.split('\u0001');
      const list = groups[k];
      const gsum = list.reduce((s, e) => s + (+e.amount || 0), 0);
      rows.push({ type: 'group', label: d + (svc ? ' · ' + svc : ''), count: list.length });
      list.sort((a, b) => (a.memberNo || '').localeCompare(b.memberNo || '')).forEach(e => {
        no++;
        rows.push({ type: 'row', no, e });
      });
      rows.push({ type: 'gsub', label: '소 계', amount: gsum });
    });
    rows.push({ type: 'total', label: '총 합계', amount: sum.total, count: sum.count });

    const chunks = [];
    for (let i = 0; i < rows.length; i += PER) chunks.push(rows.slice(i, i + PER));

    chunks.forEach((chunk, pi) => {
      const body = chunk.map(r => {
        if (r.type === 'group') {
          return `<tr class="grpHead"><td colspan="6" class="grpLabel">${esc(r.label)}　<small>${r.count}건</small></td></tr>`;
        }
        if (r.type === 'gsub') {
          return `<tr class="sub"><td colspan="4" class="r">${esc(r.label)}</td><td class="num">${won(r.amount)}</td><td></td></tr>`;
        }
        if (r.type === 'total') {
          return `<tr class="total"><td colspan="4" class="r">${esc(r.label)} (${r.count}건)</td><td class="num">${won(r.amount)}</td><td></td></tr>`;
        }
        const e = r.e;
        return `<tr><td class="c">${r.no}</td><td>${esc(e.name)}</td><td class="c">${esc(e.position || '')}</td><td class="c">${esc(e.itemName || '')}</td><td class="num">${won(e.amount)}</td><td>${esc(e.memo || '')}</td></tr>`;
      }).join('');

      const isFirst = pi === 0;
      const isLast = pi === chunks.length - 1;

      let itemSub = '';
      if (isLast && !form) {
        itemSub = `<table class="itemSubT"><thead><tr><th>헌금 종류</th><th>건수</th><th>금액</th><th>비율</th></tr></thead><tbody>` +
          rowsByKey(sum.items).map(r => `<tr><td>${esc(r.key)}</td><td class="c">${r.count}</td><td class="num">${won(r.amount)}</td><td class="c">${pct(r.amount, sum.total)}%</td></tr>`).join('') +
          `<tr class="total"><td>합계</td><td class="c">${sum.count}</td><td class="num">${won(sum.total)}</td><td class="c">100%</td></tr></tbody></table>`;
      }

      const inner = `${isFirst ? head + meta : (form ? '' : `<div class="incTitle small">${esc(cfg.title)} (계속)</div>`)}
        <table class="incomeT">
          <thead><tr><th style="width:9%">순번</th><th style="width:22%">성명</th><th style="width:12%">직분</th><th style="width:23%">헌금항목</th><th style="width:18%">금액</th><th>비고</th></tr></thead>
          <tbody>${body}</tbody>
        </table>
        ${itemSub}
        ${isLast && !form ? signBlock() : ''}`;

      if (form) {
        pages.push(`<img class="formImg" src="${FORM.dataUrl}" alt=""><div class="reportPage onForm" style="padding:${cfg.formTop}mm ${cfg.formLeft}mm 0 ${cfg.formLeft}mm;width:${cfg.formWidth + cfg.formLeft * 2}mm;font-size:${cfg.formFont}pt">${inner}</div>`);
      } else {
        pages.push(`<div class="reportPage">${inner}</div>`);
      }
    });

    if (cfg.withStats) {
      statsPages(entries, period).forEach(p => pages.push(p));
    }
    return pages;
  }

  /* ─────────── 수입항목별 통계표 ─────────── */
  function barTable(rows, total, labelHead, withCount) {
    return `<table class="statT"><thead><tr><th>${esc(labelHead)}</th><th>건수</th><th>금액</th><th>비율</th><th style="width:34%">분포</th></tr></thead><tbody>` +
      rows.map(r => {
        const p = pct(r.amount, total);
        return `<tr><td>${esc(r.key)}</td><td class="c">${r.count}</td><td class="num">${won(r.amount)}</td><td class="c">${p}%</td>
          <td><span class="pBar"><i style="width:${Math.max(1, p)}%"></i></span></td></tr>`;
      }).join('') +
      `<tr class="total"><td>합계</td><td class="c">${withCount != null ? withCount : rows.reduce((s, r) => s + r.count, 0)}</td><td class="num">${won(total)}</td><td class="c">100%</td><td></td></tr></tbody></table>`;
  }

  function statsPages(entries, period, note) {
    if (!entries.length) return [];
    const sum = summaryOf(entries);
    const noteText = note == null ? itemFilterNote() : note;
    const itemRows = rowsByKey(sum.items);
    const svcRows = rowsByKey(sum.svcs);
    const dayRows = rowsByKey(sum.days, 'date');
    const pages = [`<div class="reportPage">
      <h1>${esc(church())} 수입항목별 통계</h1>
      <p class="rsub">기간 ${esc(periodText(period))}${noteText ? ' · 항목 ' + esc(noteText) : ''} · ${sum.count}건 · ${sum.people}명 · 출력 ${BA.todayStr()}</p>
      <div class="statTiles">
        <div class="tile"><span>총 건수</span><b>${sum.count}건</b></div>
        <div class="tile"><span>총 금액</span><b>${won(sum.total)}원</b></div>
        <div class="tile"><span>헌금한 인원</span><b>${sum.people}명</b></div>
        <div class="tile"><span>건당 평균</span><b>${won(sum.avg)}원</b></div>
        <div class="tile"><span>1인 평균</span><b>${won(sum.perPerson)}원</b></div>
      </div>
      <h2 class="secT">헌금 항목별</h2>
      ${barTable(itemRows, sum.total, '헌금 종류')}
      <h2 class="secT">예배별</h2>
      ${barTable(svcRows, sum.total, '예배')}
    </div>`];

    const PER = 24;
    for (let i = 0; i < dayRows.length; i += PER) {
      const chunk = dayRows.slice(i, i + PER);
      pages.push(`<div class="reportPage">
        <h1>${esc(church())} 날짜별 수입</h1>
        <p class="rsub">기간 ${esc(periodText(period))} · ${dayRows.length}일</p>
        <table class="statT"><thead><tr><th>날짜</th><th>건수</th><th>금액</th><th>비율</th><th style="width:34%">분포</th></tr></thead><tbody>
        ${chunk.map(r => `<tr><td class="c">${esc(r.key)}</td><td class="c">${r.count}</td><td class="num">${won(r.amount)}</td><td class="c">${pct(r.amount, sum.total)}%</td><td><span class="pBar"><i style="width:${Math.max(1, pct(r.amount, sum.total))}%"></i></span></td></tr>`).join('')}
        </tbody></table>
        ${signBlock()}
      </div>`);
    }
    return pages;
  }

  /* ─────────── 인쇄 대기함: 다시 만들기 ─────────── */
  function labelJobsOf(item) {
    const s = state();
    const out = [];
    (item.jobs || []).forEach(j => {
      if (j && j.member && j.item) { out.push({ member: j.member, item: j.item }); return; }
      const m = s.members.find(x => x.no === (j && j.no));
      const it = s.items.find(x => x.code === (j && j.itemCode)) || (BA.itemByCode ? BA.itemByCode(j && j.itemCode) : null);
      if (m && it) out.push({ member: m, item: it });
    });
    return out;
  }

  function pagesFor(item) {
    const list = item.entries || [];
    switch (item.kind) {
      case 'receipt': return receiptPages(list);
      case 'weekly': return weeklyPages(list);
      case 'report': return reportPages(list, item.period);
      case 'sheet': return sheetPages(list, item.period, item.sheet);
      case 'income': return incomePages(list, item.period, item.useForm, item.split);
      case 'stats': return statsPages(list, item.period, item.note);
      case 'bulletin': return bulletinPages(list, item.period, item.service, item.online);
      default: return [];
    }
  }

  function itemSheetCount(item) {
    if (item.kind === 'labels' || item.kind === 'envelope') {
      const jobs = labelJobsOf(item);
      const spec = BA.specFromSnapshot(item.spec);
      return Math.max(1, Math.ceil(jobs.length / spec.perPage));
    }
    return pagesFor(item).length;
  }

  /* 라벨 대기 항목을 인쇄 영역에 채운다 */
  function appendLabelItem(container, item) {
    const jobs = labelJobsOf(item);
    if (!jobs.length) return 0;
    const spec = BA.specFromSnapshot(item.spec);
    return BA.fillGridPages(container, jobs, spec, true);
  }

  function printItems(items, done) {
    const withLabel = items.filter(it => (it.kind === 'labels' || it.kind === 'envelope'));
    const withDoc = items.filter(it => !(it.kind === 'labels' || it.kind === 'envelope'));
    const root = $('#printRoot');
    root.innerHTML = '';
    let holes = 0;
    withLabel.forEach(it => { holes += appendLabelItem(root, it); });
    withDoc.forEach(it => {
      const pages = pagesFor(it);
      holes += pages.length;
      pages.forEach(html => {
        const wrap = document.createElement('div');
        wrap.className = 'page report';
        wrap.innerHTML = html;
        root.appendChild(wrap);
      });
    });
    if (!holes) { BA.toast('인쇄할 내용이 없습니다', 'err'); return; }
    if (done) BA.afterprint(() => done(items));
    BA.doPrint();
  }

  function markPrinted(items) {
    const s = state();
    items.forEach(it => {
      const q = s.printQueue.find(x => x.id === it.id);
      if (q) q.printedAt = Date.now();
    });
    BA.save();
    BA.renderPrintQueue();
  }

  function previewItem(item, fromQueue, kindOverride, noScroll) {
    const box = $('#docScroller');
    if (!box) return;
    const card = $('#docPreviewCard');
    card.hidden = false;
    card.dataset.kind = fromQueue ? 'queue' : (kindOverride || item.kind);
    if (fromQueue) card.dataset.qid = item.id; else delete card.dataset.qid;
    $('#docPreviewTitle').textContent = (item.kind === 'labels' || item.kind === 'envelope')
      ? '라벨 미리보기' : (item.kind === 'sheet' ? '헌금 집계표 미리보기' : (item.kind === 'bulletin' ? '주보 명단 미리보기' : '서식 미리보기'));
    if (item.kind === 'labels' || item.kind === 'envelope') {
      const jobs = labelJobsOf(item);
      const spec = BA.specFromSnapshot(item.spec);
      if (!jobs.length) { box.innerHTML = '<p class="emptyNote">지금 명단에 없는 교인·항목이라 만들 수 없습니다.</p>'; $('#docPageInfo').textContent = '0쪽'; return; }
      const n = BA.fillGridPages(box, jobs, spec, false);
      Array.from(box.children).forEach(ch => {
        const wrap = document.createElement('div');
        wrap.className = 'pvWrap';
        box.insertBefore(wrap, ch);
        wrap.appendChild(ch);
      });
      $('#docPageInfo').textContent = n + '쪽';
      scaleDocPreview();
      if (!noScroll) setTimeout(() => { const c = $('#docPreviewCard'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 50);
      return;
    }
    const pages = pagesFor(item);
    if (!pages.length) { box.innerHTML = '<p class="emptyNote">인쇄할 기록이 없습니다.</p>'; $('#docPageInfo').textContent = '0쪽'; return; }
    box.innerHTML = pages.map(html => `<div class="pvWrap"><div class="pvPage">${html}</div></div>`).join('');
    $('#docPageInfo').textContent = pages.length + '쪽';
    scaleDocPreview();
    if (!noScroll) setTimeout(() => { const c = $('#docPreviewCard'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 50);
  }

  function scaleDocPreview() {
    const scroller = $('#docScroller');
    if (!scroller) return;
    const avail = Math.max(120, scroller.clientWidth - 20);
    const pageW = 210 * 96 / 25.4, pageH = 297 * 96 / 25.4;
    const s = Math.min(1, avail / pageW);
    Array.from(scroller.querySelectorAll('.pvWrap')).forEach(w => {
      w.style.width = (pageW * s) + 'px';
      w.style.height = (pageH * s) + 'px';
      const p = w.firstElementChild;
      if (p) { p.style.transform = `scale(${s})`; p.style.transformOrigin = 'top left'; }
    });
  }

  /* ─────────── 화면: 통계 탭 ─────────── */
  function statItemFilter() {
    const list = (state().settings && state().settings.statItems) || [];
    const names = allItemNames();
    return (Array.isArray(list) ? list : []).filter(n => names.indexOf(n) >= 0);
  }
  function setStatItemFilter(list) {
    const names = allItemNames();
    const uniq = Array.from(new Set((list || []).filter(n => names.indexOf(n) >= 0)));
    state().settings.statItems = (uniq.length && uniq.length < names.length) ? uniq : [];
    BA.save();
    renderStatItemChips();
    renderStats();
  }
  function renderStatItemChips() {
    const host = $('#stItemChips');
    if (!host) return;
    const names = allItemNames();
    const sel = statItemFilter();
    const on = n => !sel.length || sel.indexOf(n) >= 0;
    host.innerHTML = names.length
      ? names.map(n => `<button type="button" class="itemChip${on(n) ? ' on' : ''}" data-item="${esc(n)}" aria-pressed="${on(n)}">${esc(n)}</button>`).join('')
      : '<span class="emptyNote">헌금 항목이 없습니다.</span>';
    const cnt = $('#stItemCount');
    if (cnt) cnt.textContent = sel.length ? sel.length + '가지 선택' : '전체 ' + names.length + '가지';
  }

  function statEntries() {
    const from = $('#stFrom') ? $('#stFrom').value : '';
    const to = $('#stTo') ? $('#stTo').value : '';
    const svc = $('#stService') ? $('#stService').value : '__all';
    const sel = statItemFilter();
    const set = new Set(sel);
    return BA.entriesInRange(from, to).filter(e =>
      (svc === '__all' || (e.service || '') === svc) &&
      (!sel.length || set.has(e.itemName || '기타')));
  }

  function renderStatBars(host, rows, total, unit) {
    if (!host) return;
    if (!rows.length) { host.innerHTML = '<p class="emptyNote">기록이 없습니다.</p>'; return; }
    host.innerHTML = rows.map(r => {
      const p = pct(r.amount, total);
      return `<div class="barRow">
        <span class="barName">${esc(r.key)}</span>
        <span class="barTrack"><i style="width:${Math.max(1, p)}%"></i></span>
        <span class="barAmt">${won(r.amount)}원</span>
        <span class="barPct">${p}%</span>
        <span class="barCnt">${r.count}${esc(unit || '건')}</span>
      </div>`;
    }).join('');
  }

  function renderStats() {
    if (!$('#statTiles')) return;
    renderStatItemChips();
    /* 처음 열면 이번 달을 보여 준다 */
    if (!$('#stFrom').value && !$('#stTo').value) {
      const d = BA.todayStr();
      $('#stFrom').value = d.slice(0, 8) + '01';
      $('#stTo').value = d.slice(0, 8) + '31';
    }
    const list = statEntries();
    const use = summaryOf(list);
    $('#statsTotalCount').textContent = use.count + '건';
    $('#statTiles').innerHTML = `
      <div class="tile"><span>총 건수</span><b>${use.count}건</b></div>
      <div class="tile"><span>총 금액</span><b>${won(use.total)}원</b></div>
      <div class="tile"><span>헌금한 인원</span><b>${use.people}명</b></div>
      <div class="tile"><span>건당 평균</span><b>${won(use.avg)}원</b></div>
      <div class="tile"><span>1인 평균</span><b>${won(use.perPerson)}원</b></div>`;
    const itemRows = rowsByKey(use.items);
    $('#statsItemCount').textContent = itemRows.length + '가지';
    renderStatBars($('#statBars'), itemRows, use.total, '건');
    renderStatBars($('#statSvcBars'), rowsByKey(use.svcs), use.total, '건');
    renderStatBars($('#statDayBars'), rowsByKey(use.days, 'date'), use.total, '건');
    renderEnvelopeSelect();
  }

  function statsPeriod() {
    return { rawFrom: $('#stFrom') ? $('#stFrom').value : '', rawTo: $('#stTo') ? $('#stTo').value : '' };
  }

  /* ─────────── 화면: 문서 카드 · 양식 첨부 ─────────── */
  function docPeriod() {
    return { rawFrom: $('#docFrom') ? $('#docFrom').value : '', rawTo: $('#docTo') ? $('#docTo').value : '' };
  }
  function docEntries() {
    const p = docPeriod();
    if (!$('#docFrom').value && !$('#docTo').value) {
      const d = BA.todayStr();
      $('#docFrom').value = d.slice(0, 8) + '01';
      $('#docTo').value = d.slice(0, 8) + '31';
      return docEntries();
    }
    return BA.entriesInRange(p.rawFrom, p.rawTo);
  }

  function updateDocCount() {
    const el = $('#docCount');
    if (!el) return;
    const all = BA.entriesInRange(($('#docFrom') || {}).value, ($('#docTo') || {}).value);
    const list = filterByItems(all);
    const sel = docItemFilter();
    const pick = sel.length ? ' · 고른 항목: ' + itemFilterNote() : '';
    el.textContent = list.length
      ? list.length + '건 · 총 ' + won(list.reduce((s, e) => s + (+e.amount || 0), 0)) + '원' + pick
      : (sel.length ? '고른 항목에는 이 기간 기록이 없습니다' : '해당 기간에 기록이 없습니다');
  }

  function envelopeItem(item) {
    const s = state();
    const selectable = BA.selectableItems ? BA.selectableItems() : s.items;
    return s.items.find(i => i.code === item) || selectable[0] || s.items[0] || null;
  }

  function labelJobsForEnvelope() {
    const s = state();
    const selectable = BA.selectableItems ? BA.selectableItems() : s.items;
    const code = $('#envItem') ? $('#envItem').value : '';
    if (code === '__all') {
      /* 모든 항목: 한 교인의 항목들을 나란히 (교인별 묶기) */
      const out = [];
      s.members.forEach(m => selectable.forEach(it => out.push({ member: m, item: it })));
      return out;
    }
    const it = selectable.find(i => i.code === code) || s.items.find(i => i.code === code) || selectable[0];
    if (!it) return [];
    return s.members.map(m => ({ member: m, item: it }));
  }

  const ENVELOPE_SPEC = {
    showMode: 'both', presetId: 'a4-2x4', fontScale: 130,
    opts: { name: true, role: true, no: true, item: true, church: true, border: true }
  };

  function buildKind(kind) {
    const s = state();
    const p = docPeriod();
    if (kind === 'envelope') {
      const jobs = labelJobsForEnvelope();
      return { kind: 'envelope', jobs, spec: ENVELOPE_SPEC, period: p, church: s.church, title: '봉투 라벨' };
    }
    if (kind === 'bulletin') {
      const list = bulletinEntriesFor(p);
      return { kind: 'bulletin', entries: list, period: p, church: s.church, title: '주보 명단', service: bulletinService(), online: bulOnlineCfg() };
    }
    /* 'income-items' 는 항목별 별지 분리를 항상 켠 수입내역서입니다. */
    const realKind = kind === 'income-items' ? 'income' : kind;
    const list = filterByItems(BA.entriesInRange(p.rawFrom, p.rawTo));
    const cfg = docCfg();
    const split = realKind === 'income' ? (kind === 'income-items' ? true : !!cfg.splitItems) : false;
    return {
      kind: realKind, entries: list, period: p, church: s.church, title: realKind,
      split,
      itemFilter: docItemFilter().slice(),
      useForm: realKind === 'income' && cfg.formBg && isImage(),
      sheet: realKind === 'sheet' ? sheetCfg() : undefined
    };
  }

  function runDoc(kind, action) {
    if (kind === 'envelope' && !state().members.length) { BA.toast('먼저 교인 명단을 넣어 주세요', 'err'); return; }
    const item = buildKind(kind);
    if (kind !== 'envelope' && (!item.entries || !item.entries.length)) {
      BA.toast(docItemFilter().length ? '고른 헌금 항목에는 이 기간 기록이 없습니다' : '해당 기간에 헌금 기록이 없습니다', 'err');
      return;
    }
    if (kind === 'envelope' && !item.jobs.length) { BA.toast('교인 명단이 없습니다', 'err'); return; }
    if (kind === 'bulletin' && action === 'copy') {
      const text = bulletinText(item.entries, item.period, item.service, item.online);
      copyText(text).then(ok => {
        BA.toast(ok ? '주보 명단을 복사했습니다 · ' + bulletinCount(bulletinGroups(item.entries, item.online)) + '명' : '복사하지 못했습니다. 미리보기에서 직접 선택해 복사해 주세요', ok ? 'ok' : 'err');
      });
      return;
    }
    if (action === 'preview') { previewItem(item, false, kind); return; }
    if (action === 'print') { printItems([item]); return; }
    if (action === 'queue') {
      const qItem = {
        kind: item.kind,
        period: item.period,
        church: item.church,
        entries: item.entries,
        jobs: (item.jobs || []).map(j => j && j.member && j.item ? { no: j.member.no, itemCode: j.item.code } : j),
        spec: item.spec,
        split: !!item.split,
        itemFilter: item.itemFilter || [],
        useForm: !!item.useForm,
        sheet: item.sheet || undefined,
        service: item.service || '',
        online: item.online || null
      };
      qItem.count = (item.kind === 'envelope' || item.kind === 'labels')
        ? (item.jobs || []).length
        : (item.entries || []).length;
      qItem.sheet = itemSheetCount(qItem);
      BA.queueAdd(qItem);
      BA.toast('인쇄 대기함에 담았습니다 · ' + qItem.sheet + '쪽', 'ok');
    }
  }

  /* ─────────── 양식 첨부 패널 ─────────── */
  function renderFormPanel() {
    const pill = $('#formPill'), info = $('#formInfo'), opts = $('#formOpts');
    if (!pill) return;
    const cfg = docCfg();
    if ($('#optFormBg')) $('#optFormBg').checked = !!cfg.formBg;
    if (!FORM) {
      pill.textContent = '없음';
      pill.className = 'pill';
      info.textContent = '아직 첨부한 양식이 없습니다. 첨부하지 않으면 앱이 만든 기본 수입내역서 서식으로 인쇄합니다.';
      if (opts) opts.hidden = true;
      $('#btnFormOpen').hidden = true;
      $('#btnFormRemove').hidden = true;
      return;
    }
    const isPdf = FORM.kind === 'pdf';
    pill.textContent = isPdf ? 'PDF' : '그림';
    pill.className = 'pill live';
    info.innerHTML = `<b>${esc(FORM.name || '양식')}</b> · ${clockText(FORM.at)}${isPdf ? ' · PDF 양식은 <b>양식 PDF 열기</b>로 원본을 그대로 인쇄합니다.' : ' · 아래에서 위치와 글자 크기를 맞춰 인쇄하세요.'}`;
    $('#btnFormOpen').hidden = !isPdf;
    $('#btnFormRemove').hidden = false;
    if (opts) opts.hidden = false;
    if ($('#optFormBg')) { $('#optFormBg').checked = !!cfg.formBg; $('#optFormBg').disabled = isPdf; }
  }

  function clockText(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  function readFormFile(file) {
    return new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(fr.result);
      fr.onerror = rej;
      fr.readAsDataURL(file);
    });
  }

  async function handleFormFile(file) {
    if (!file) return;
    const isPdf = /pdf$/i.test(file.type) || /\.pdf$/i.test(file.name);
    const isImg = /^image\//.test(file.type);
    if (!isPdf && !isImg) { BA.toast('그림(JPG·PNG)이나 PDF 파일만 올릴 수 있습니다', 'err'); return; }
    if (file.size > 6 * 1024 * 1024) { BA.toast('파일이 너무 큽니다 (6MB 이하)', 'err'); return; }
    try {
      const dataUrl = await readFormFile(file);
      FORM = { kind: isPdf ? 'pdf' : 'image', name: file.name, dataUrl, at: Date.now() };
      const ok = await FormStore.set('income-form', FORM);
      if (!ok) { BA.toast('양식을 저장하지 못했습니다 (저장 공간 확인)', 'err'); return; }
      const d = state().settings.doc;
      d.formBg = !isPdf;
      BA.save();
      renderFormPanel();
      BA.toast(isPdf ? 'PDF 양식을 붙였습니다 · 양식 PDF 열기로 인쇄' : '양식을 붙였습니다 · 양식 위에 인쇄를 켜 보세요', 'ok');
    } catch (e) {
      BA.toast('양식을 읽지 못했습니다', 'err');
    }
  }

  function openFormPdf() {
    if (!FORM || FORM.kind !== 'pdf') return;
    try {
      const b64 = String(FORM.dataUrl).split(',')[1] || '';
      const bin = atob(b64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([arr], { type: 'application/pdf' }));
      const w = window.open(url, '_blank');
      if (w) { try { w.opener = null; } catch (e) {} } else BA.toast('팝업이 막혔습니다. 브라우저에서 팝업을 허용해 주세요', 'err');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) { BA.toast('PDF를 열지 못했습니다', 'err'); }
  }

  /* ─────────── 이벤트 연결 ─────────── */
  function bind() {
    /* 인쇄 기간 */
    ['#docFrom', '#docTo'].forEach(sel => {
      const el = $(sel);
      if (el) el.addEventListener('change', updateDocCount);
    });
    /* 주보 명단 〈온라인〉 분리 옵션 — 미리보기가 열려 있으면 바로 다시 그림 */
    ['#chkBulOnline', '#bulOnlineBy'].forEach(sel => {
      const el = $(sel);
      if (!el) return;
      el.addEventListener('change', () => {
        const c = $('#docPreviewCard');
        if (c && !c.hidden && c.dataset.kind === 'bulletin') previewItem(buildKind('bulletin'), false, 'bulletin', true);
      });
    });
    $$('[data-dperiod]').forEach(b => b.addEventListener('click', () => {
      const p = b.dataset.dperiod, d = BA.todayStr();
      if (p === 'today') { $('#docFrom').value = d; $('#docTo').value = d; }
      if (p === 'week') { const day = new Date(d + 'T00:00:00').getDay(); $('#docFrom').value = BA.addDays(d, -day); $('#docTo').value = BA.addDays(d, 6 - day); }
      if (p === 'month') { $('#docFrom').value = d.slice(0, 8) + '01'; $('#docTo').value = d.slice(0, 8) + '31'; }
      if (p === 'all') { $('#docFrom').value = ''; $('#docTo').value = ''; }
      updateDocCount();
    }));

    /* 헌금 항목 고르기 (인쇄 서식) */
    const chips = $('#docItemChips');
    if (chips) {
      chips.addEventListener('click', e => {
        const b = e.target.closest('button[data-item]');
        if (!b) return;
        const name = b.dataset.item;
        const cur = docItemFilter();
        if (!cur.length) setDocItemFilter([name]);                 /* 전체 → 그 항목만 */
        else if (cur.indexOf(name) >= 0) setDocItemFilter(cur.filter(x => x !== name));
        else setDocItemFilter(cur.concat([name]));
      });
    }
    if ($('#btnDocItemAll')) $('#btnDocItemAll').addEventListener('click', () => setDocItemFilter([]));
    if ($('#optSplitItems')) $('#optSplitItems').addEventListener('change', e => {
      state().settings.doc.splitItems = e.target.checked;
      BA.save();
      BA.toast(e.target.checked ? '항목별로 새 페이지에 나눠 인쇄합니다' : '한 장에 이어서 인쇄합니다', 'ok');
    });

    /* 헌금 집계표 (3단 서식) — 1부·2부 합계 체크박스 · 종이 서식 위 인쇄 · 제목 · 줄 수 · 오프셋 */
    if ($('#optSheetSubtotal')) $('#optSheetSubtotal').addEventListener('change', e => {
      saveSheet({ subtotal: !!e.target.checked });
      BA.toast(e.target.checked ? '1부·2부 끝부분에 합계 줄(1부 계 / 2부 계)을 넣습니다' : '합계 줄 없이 명단만 인쇄합니다', 'ok');
    });
    if ($('#optSheetOverlay')) $('#optSheetOverlay').addEventListener('change', e => {
      saveSheet({ overlay: !!e.target.checked });
      BA.toast(e.target.checked ? '종이 서식 위에 날짜·성명·금액만 얹어 인쇄합니다' : '서식 표까지 함께 인쇄합니다', 'ok');
    });
    if ($('#sheetTitleInput')) {
      $('#sheetTitleInput').addEventListener('input', e => {
        const d = state().settings.doc;
        d.sheet = Object.assign({}, d.sheet || {}, { title: e.target.value.slice(0, 24) });
        BA.save();
        clearTimeout(sheetTitleTimer);
        sheetTitleTimer = setTimeout(refreshSheetPreview, 220);
      });
      $('#sheetTitleInput').addEventListener('change', () => { renderSheetOpts(); refreshSheetPreview(); });
    }
    if ($('#sheetRows')) $('#sheetRows').addEventListener('change', e => {
      saveSheet({ rows: Math.round(clampNum(e.target.value, 8, 26, 24)) });
    });
    [['#sheetTop', 'top'], ['#sheetLeft', 'left'], ['#sheetWidth', 'width'], ['#sheetFont', 'font']].forEach(pair => {
      const el = $(pair[0]);
      if (el) el.addEventListener('change', () => {
        const p = {}; p[pair[1]] = Number(el.value);
        saveSheet(p);
      });
    });
    if ($('#btnDocItemLabel')) $('#btnDocItemLabel').addEventListener('click', () => {
      const sel = docItemFilter();
      if (sel.length !== 1) { BA.toast('라벨로 만들 항목을 한 가지 골라 주세요', 'err'); return; }
      const it = state().items.find(i => i.name === sel[0] && !i.isGroup) || state().items.find(i => i.name === sel[0]);
      if (!it) { BA.toast('항목 관리에 없는 이름입니다. 항목 관리에서 코드를 붙여 주세요', 'err'); return; }
      BA.goTab('labels');
      const tm = $('#targetMode');
      if (tm) { tm.value = 'all'; tm.dispatchEvent(new Event('change')); }
      const pick = $('#itemPickAll');
      if (pick) pick.value = it.code;
      BA.toast('라벨 탭에서 [' + sel[0] + '] 항목을 골랐습니다 · 인쇄 또는 담기를 누르세요', 'ok');
    });

    /* 문서 카드 */
    const docList = $('#docList');
    if (docList) {
      docList.addEventListener('click', e => {
        const btn = e.target.closest('button[data-act]');
        if (!btn) return;
        const card = btn.closest('.docCard');
        if (!card) return;
        runDoc(card.dataset.doc, btn.dataset.act);
      });
    }

    /* 봉투 항목 고르기 */
    const env = $('#envItem');
    if (env) env.addEventListener('change', () => { });

    /* 양식 */
    if ($('#btnFormUpload')) $('#btnFormUpload').addEventListener('click', () => $('#formFile').click());
    if ($('#formFile')) $('#formFile').addEventListener('change', e => {
      const f = e.target.files && e.target.files[0];
      if (f) handleFormFile(f);
      e.target.value = '';
    });
    if ($('#btnFormOpen')) $('#btnFormOpen').addEventListener('click', openFormPdf);
    if ($('#btnFormRemove')) $('#btnFormRemove').addEventListener('click', () => {
      BA.openModal({
        title: '첨부 양식 삭제',
        body: `<div class="mSum"><b>${esc(FORM ? FORM.name : '')}</b> 양식을 지웁니다. 기본 서식으로 돌아갑니다.</div>`,
        actions: [
          { label: '취소', cls: 'ghost' },
          {
            label: '지우기', cls: 'danger', onClick: async () => {
              await FormStore.del('income-form');
              FORM = null;
              state().settings.doc.formBg = false;
              BA.save(); renderFormPanel(); BA.closeModal(); BA.toast('지웠습니다', 'ok');
            }
          }
        ]
      });
    });

    /* 수입내역서 설정 */
    const bindDoc = (sel, fn, ev) => {
      const el = $(sel);
      if (el) el.addEventListener(ev || 'change', () => { fn(el); BA.save(); });
    };
    bindDoc('#docTitle', el => { state().settings.doc.title = el.value.trim() || '수입내역서'; });
    bindDoc('#docSign1', el => { state().settings.doc.sign[0] = el.value.trim(); });
    bindDoc('#docSign2', el => { state().settings.doc.sign[1] = el.value.trim(); });
    bindDoc('#docSign3', el => { state().settings.doc.sign[2] = el.value.trim(); });
    bindDoc('#optIncomeStats', el => { state().settings.doc.withStats = el.checked; });
    bindDoc('#optFormBg', el => { state().settings.doc.formBg = el.checked; });
    bindDoc('#formTop', el => { state().settings.doc.formTop = Number(el.value) || 55; });
    bindDoc('#formLeft', el => { state().settings.doc.formLeft = Number(el.value) || 18; });
    bindDoc('#formWidth', el => { state().settings.doc.formWidth = Number(el.value) || 174; });
    bindDoc('#formFont', el => { state().settings.doc.formFont = Number(el.value) || 9.5; });
    const dc = $('#docChurch');
    if (dc) dc.addEventListener('input', () => {
      state().church = dc.value;
      const other = $('#churchName'); if (other) other.value = dc.value;
      const other2 = $('#churchNameSetting'); if (other2) other2.value = dc.value;
      const bt = $('#brandTitle'); if (bt) bt.textContent = (dc.value || '덕신교회') + ' 헌금 바코드';
      BA.save();
    });

    /* 통계 */
    ['#stFrom', '#stTo'].forEach(sel => { const el = $(sel); if (el) el.addEventListener('change', renderStats); });
    if ($('#stService')) $('#stService').addEventListener('change', renderStats);
    const stChips = $('#stItemChips');
    if (stChips) {
      stChips.addEventListener('click', e => {
        const b = e.target.closest('button[data-item]');
        if (!b) return;
        const name = b.dataset.item;
        const cur = statItemFilter();
        if (!cur.length) setStatItemFilter([name]);
        else if (cur.indexOf(name) >= 0) setStatItemFilter(cur.filter(x => x !== name));
        else setStatItemFilter(cur.concat([name]));
      });
    }
    if ($('#btnStItemAll')) $('#btnStItemAll').addEventListener('click', () => setStatItemFilter([]));
    $$('[data-speriod]').forEach(b => b.addEventListener('click', () => {
      const p = b.dataset.speriod, d = BA.todayStr();
      if (p === 'today') { $('#stFrom').value = d; $('#stTo').value = d; }
      if (p === 'week') { const day = new Date(d + 'T00:00:00').getDay(); $('#stFrom').value = BA.addDays(d, -day); $('#stTo').value = BA.addDays(d, 6 - day); }
      if (p === 'month') { $('#stFrom').value = d.slice(0, 8) + '01'; $('#stTo').value = d.slice(0, 8) + '31'; }
      if (p === 'all') { $('#stFrom').value = ''; $('#stTo').value = ''; }
      renderStats();
    }));
    const printStats = () => {
      const list = statEntries();
      if (!list.length) { BA.toast('해당 조건에 헌금 기록이 없습니다', 'err'); return; }
      const pages = statsPages(list, statsPeriod(), noteOf(statItemFilter()));
      baPrintPages(pages);
    };
    if ($('#btnStatsPrint')) $('#btnStatsPrint').addEventListener('click', printStats);
    if ($('#btnStatsQueue')) $('#btnStatsQueue').addEventListener('click', () => {
      const list = statEntries();
      if (!list.length) { BA.toast('해당 조건에 헌금 기록이 없습니다', 'err'); return; }
      const item = { kind: 'stats', entries: list, period: statsPeriod(), church: state().church, count: list.length, note: noteOf(statItemFilter()) };
      item.sheet = statsPages(list, item.period, item.note).length;
      BA.queueAdd(item);
      BA.toast('통계표를 인쇄 대기함에 담았습니다 · ' + item.sheet + '쪽', 'ok');
    });

    /* 미리보기 창의 지금 인쇄 */
    if ($('#btnDocPrintNow')) $('#btnDocPrintNow').addEventListener('click', () => {
      const kind = $('#docPreviewCard').dataset.kind;
      if (kind === 'queue' && $('#docPreviewCard').dataset.qid) {
        const q = state().printQueue.find(x => x.id === $('#docPreviewCard').dataset.qid);
        if (q) printItems([q]);
        return;
      }
      if (kind) runDoc(kind, 'print');
    });

    window.addEventListener('resize', () => { if ($('#docPreviewCard') && !$('#docPreviewCard').hidden) scaleDocPreview(); });
  }

  function baPrintPages(pages) {
    if (!pages || !pages.length) { BA.toast('인쇄할 내용이 없습니다', 'err'); return; }
    const root = $('#printRoot');
    root.innerHTML = pages.map(html => `<div class="page report">${html}</div>`).join('');
    BA.doPrint();
  }

  /* ─────────── 바깥에서 부르는 것 ─────────── */
  function previewQueueItem(q) {
    BA.goTab('print');
    previewItem(q, true);
  }
  function printQueueItem(q) { printItems([q], markPrinted); }
  function printQueueAll() {
    const items = state().printQueue.slice().sort((a, b) => (a.at || 0) - (b.at || 0));
    if (!items.length) { BA.toast('대기함이 비었습니다', 'err'); return; }
    printItems(items, (done) => {
      BA.openModal({
        title: '인쇄를 마쳤나요?',
        body: `<div class="mSum">대기함 <b>${done.length}개</b>를 인쇄했습니다.<br>인쇄한 항목을 대기함에서 비울까요?</div>`,
        actions: [
          { label: '그대로 두기', cls: 'ghost' },
          {
            label: '인쇄한 것 비우기', cls: 'primary', onClick: () => {
              done.forEach(it => BA.markDel('queue', it.id));
              const s = state();
              s.printQueue = s.printQueue.filter(x => !done.some(d => d.id === x.id));
              BA.save(); BA.renderPrintQueue(); BA.closeModal(); BA.toast('대기함을 비웠습니다', 'ok');
            }
          }
        ]
      });
    });
  }

  function printKind(kind) {
    if (kind === 'report') {
      const p = { rawFrom: $('#expFrom') ? $('#expFrom').value : '', rawTo: $('#expTo') ? $('#expTo').value : '' };
      const list = BA.entriesInRange(p.rawFrom, p.rawTo);
      if (!list.length) { BA.toast('해당 기간에 기록이 없습니다', 'err'); return; }
      baPrintPages(reportPages(list, p));
      return;
    }
    runDoc(kind, 'print');
  }

  function onDataChange() {
    renderDocItemPicker();
    renderStatItemChips();
    updateDocCount();
    const tab = document.querySelector('#app').dataset.tab;
    if (tab === 'stats') renderStats();
    renderEnvelopeSelect();
  }

  function init() {
    bind();
    renderEnvelopeSelect();
    renderDocItemPicker();
    renderStatItemChips();
    if ($('#docFrom') && !$('#docFrom').value) {
      const d = BA.todayStr();
      $('#docFrom').value = d.slice(0, 8) + '01';
      $('#docTo').value = d.slice(0, 8) + '31';
    }
    loadForm().then(() => { renderFormPanel(); updateDocCount(); }).catch(() => { });
    renderStats();
    renderSheetOpts();
    updateDocCount();
  }

  function renderEnvelopeSelect() {
    const sel = $('#envItem');
    if (!sel) return;
    const s = state();
    const keep = sel.value;
    const its = BA.selectableItems ? BA.selectableItems() : s.items;
    sel.innerHTML = its.map(i => `<option value="${esc(i.code)}">${esc(i.code)} ${esc(i.name)}</option>`).join('')
      + '<option value="__all">모든 항목 (교인 × 항목)</option>';
    if (keep && Array.from(sel.options).some(o => o.value === keep)) sel.value = keep;
  }

  /* 명단·항목이 바뀌면 봉투 항목 목록도 새로 */
  const origRenderAll = null;

  window.BarcodeDocs = {
    init,
    renderStats, renderFormPanel, onDataChange,
    renderDocFilters() { renderDocItemPicker(); },
    renderDocItemPicker, renderStatItemChips,
    renderEnvelopeSelect,
    previewQueueItem, printQueueItem, printQueueAll, printKind,
    pagesFor, receiptPages, weeklyPages, reportPages, sheetPages, incomePages, itemIncomePages, statsPages,
    bulletinPages, bulletinGroups, bulletinNameOf, bulletinText, copyText, bulOnlineCfg, isOnlineEntry,
    sheetCfg, renderSheetOpts, refreshSheetPreview,
    summaryOf,
    get form() { return FORM; }
  };
})();
