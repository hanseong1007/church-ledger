/* ══════════════════════════════════════════════════════════════════════
   덕신교회 헌금 바코드 — 저장 내역 (불러와서 바로 고치기)

   · 주간 전체 불러오기 : 주일(일)~토요일 한 주에 저장된 내역을 전부 불러옵니다.
   · 선택 항목 불러오기 : 기간·예배·헌금 항목(여러 개)·성도명으로 골라 불러옵니다.
   · 불러온 목록에서 교인·항목·금액·예배·날짜·메모를 고치거나 지웁니다.
     고치면 곧바로 이 기기에 저장되고, [☁️ 지금 동기화]로 구글 시트에 조용히 올립니다.
   ══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const BA = window.BarcodeApp;
  if (!BA) { console.warn('BarcodeApp 없음 — records.js 를 건너뜁니다'); return; }

  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const esc = BA.esc, won = BA.won, digits = BA.digits;
  const S = () => BA.state;
  const SERVICES = ['주일1부', '주일2부', '주일3부', '수요예배', '새벽기도', '금요기도', '기타'];

  /* 불러온 목록 — id 로 기억해 두면 날짜를 고쳐도 목록에서 사라지지 않습니다 */
  const VIEW = { ids: [], label: '', sort: 'date', ready: false, item: '' };
  let base = null;          /* 되돌리기용 스냅숏 (고치기 전 내역) */
  const touched = {};       /* 이번에 고친 id */
  const deleted = [];       /* 이번에 지운 id */
  const picked = {};        /* 체크한 id */

  const z2 = n => String(n).padStart(2, '0');
  const fmtMd = s => (s ? s.slice(5).replace('-', '/') : '');
  const WD = ['일', '월', '화', '수', '목', '금', '토'];

  function weekStart(dateStr) {
    const d = new Date((dateStr || BA.todayStr()) + 'T00:00:00');
    if (isNaN(d)) return BA.todayStr();
    d.setDate(d.getDate() - d.getDay());
    return d.getFullYear() + '-' + z2(d.getMonth() + 1) + '-' + z2(d.getDate());
  }
  function weekday(s) {
    const d = new Date(s + 'T00:00:00');
    return isNaN(d) ? '' : WD[d.getDay()];
  }
  function rangeText(start) {
    const end = BA.addDays(start, 6);
    return fmtMd(start) + '(' + weekday(start) + ') ~ ' + fmtMd(end) + '(' + weekday(end) + ')';
  }

  /* ─────────── 항목 목록 (지운 항목 이름도 되살려 고를 수 있게) ─────────── */
  function itemOptions() {
    const out = [], seen = {};
    (S().items || []).filter(i => i && i.name && !i.isGroup).forEach(i => {
      if (!i.name || seen[i.name]) return;
      seen[i.name] = 1; out.push({ code: i.code, name: i.name });
    });
    (S().entries || []).forEach(e => {
      const nm = e.itemName || '기타';
      if (seen[nm]) return;
      seen[nm] = 1; out.push({ code: e.itemCode || '', name: nm });
    });
    return out;
  }

  /* ─────────── 주간 목록 ─────────── */
  function weekGroups() {
    const g = {};
    (S().entries || []).forEach(e => {
      const k = weekStart(e.date || BA.todayStr());
      (g[k] = g[k] || []).push(e);
    });
    return Object.keys(g).sort().reverse().map(k => ({
      start: k,
      count: g[k].length,
      total: g[k].reduce((s, e) => s + (+e.amount || 0), 0)
    }));
  }

  function renderWeekList() {
    const host = $('#wkList');
    if (!host) return;
    const groups = weekGroups();
    if (!groups.length) {
      host.innerHTML = '<p class="emptyNote">아직 저장된 헌금 내역이 없습니다.<br>스캔 탭에서 헌금을 집계하면 여기에 주별로 나타납니다.</p>';
      const c = $('#wkListCount'); if (c) c.textContent = '0주';
      return;
    }
    const show = groups.slice(0, 12);
    host.innerHTML = show.map(g => `
      <button type="button" class="wkItem" data-week="${g.start}">
        <span class="wkRange">${esc(rangeText(g.start))}</span>
        <span class="wkSum"><b>${g.count}건</b> · ${won(g.total)}원</span>
        <span class="wkGo">불러오기 ›</span>
      </button>`).join('');
    const c = $('#wkListCount');
    if (c) c.textContent = groups.length + '주';
  }

  function currentAnchor() {
    const el = $('#wkAnchor');
    return (el && el.value) || BA.todayStr();
  }

  function paintWeekText() {
    const el = $('#wkText');
    if (!el) return;
    const start = weekStart(currentAnchor());
    el.innerHTML = `<b>${esc(rangeText(start))}</b>`;
    const pill = $('#wkState');
    const n = (S().entries || []).filter(e => e.date >= start && e.date <= BA.addDays(start, 6)).length;
    if (pill) {
      pill.textContent = n ? n + '건 있음' : '기록 없음';
      pill.className = 'pill' + (n ? ' live' : '');
    }
  }

  /* ─────────── 불러오기 ─────────── */
  function uniqueIds(list) {
    const seen = {}, out = [];
    list.forEach(e => { if (e && e.id && !seen[e.id]) { seen[e.id] = 1; out.push(e.id); } });
    return out;
  }

  function startFresh() {
    base = JSON.parse(JSON.stringify(S().entries || []));
    Object.keys(touched).forEach(k => delete touched[k]);
    deleted.length = 0;
    Object.keys(picked).forEach(k => delete picked[k]);
    /* 새로 불러오면 헌금 종류 칩 필터·교인 이름 검색은 초기화 */
    VIEW.item = '';
    const ns = $('#recNameSearch'); if (ns) ns.value = '';
  }

  function loadWeek(anchor) {
    const start = weekStart(anchor || currentAnchor());
    const end = BA.addDays(start, 6);
    const list = (S().entries || []).filter(e => e.date >= start && e.date <= end);
    startFresh();
    VIEW.ids = uniqueIds(list);
    VIEW.label = '📅 ' + rangeText(start) + ' 주간 전체';
    VIEW.ready = true;
    if ($('#wkAnchor')) $('#wkAnchor').value = anchor || BA.todayStr();
    render();
    const n = VIEW.ids.length;
    BA.toast(n ? `${rangeText(start)} · ${n}건을 불러왔습니다` : `${rangeText(start)}에는 저장된 기록이 없습니다`, n ? 'ok' : 'err');
    if (n) scrollToResult();
  }

  function pickFilters() {
    const from = ($('#pkFrom') || {}).value || '';
    const to = ($('#pkTo') || {}).value || '';
    const svc = ($('#pkService') || {}).value || '__all';
    const q = (($('#pkName') || {}).value || '').trim().toLowerCase();
    const items = $$('#pkItems .itemChip.on').map(b => b.dataset.name);
    return { from, to, svc, q, items };
  }

  function applyPick() {
    const f = pickFilters();
    const set = new Set(f.items);
    const list = (S().entries || []).filter(e => {
      if (f.from && (e.date || '') < f.from) return false;
      if (f.to && (e.date || '') > f.to) return false;
      if (f.svc !== '__all' && (e.service || '') !== f.svc) return false;
      if (set.size && !set.has(e.itemName || '기타')) return false;
      if (f.q) {
        const hay = ((e.name || '') + ' ' + (e.memberNo || '') + ' ' + (e.position || '') + ' ' + (e.group || '')).toLowerCase();
        if (hay.indexOf(f.q) < 0) return false;
      }
      return true;
    });
    startFresh();
    VIEW.ids = uniqueIds(list);
    const bits = [];
    if (f.from || f.to) bits.push((f.from ? fmtMd(f.from) : '처음') + '~' + (f.to ? fmtMd(f.to) : '오늘'));
    if (f.svc !== '__all') bits.push(f.svc);
    if (set.size) bits.push(f.items.join('·'));
    if (f.q) bits.push('“' + f.q + '”');
    VIEW.label = '🔎 선택 항목' + (bits.length ? ' — ' + bits.join(' · ') : ' — 전체 기간');
    VIEW.ready = true;
    render();
    const n = VIEW.ids.length;
    BA.toast(n ? `${n}건을 불러왔습니다` : '조건에 맞는 기록이 없습니다', n ? 'ok' : 'err');
    if (n) scrollToResult();
  }

  function clearPick() {
    if ($('#pkFrom')) $('#pkFrom').value = '';
    if ($('#pkTo')) $('#pkTo').value = '';
    if ($('#pkService')) $('#pkService').value = '__all';
    if ($('#pkName')) $('#pkName').value = '';
    $$('#pkItems .itemChip').forEach(b => { b.classList.add('on'); b.setAttribute('aria-pressed', 'true'); });
    paintPickCount();
  }

  function scrollToResult() {
    const card = $('#recCard');
    if (!card) return;
    setTimeout(() => { try { card.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) { } }, 60);
  }

  /* ─────────── 화면 그리기 ─────────── */
  function rowsOf() {
    const map = {};
    (S().entries || []).forEach(e => { map[e.id] = e; });
    const rows = VIEW.ids.map(id => map[id]).filter(Boolean);
    if (VIEW.sort === 'name') rows.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ko') || (a.date || '').localeCompare(b.date || ''));
    else if (VIEW.sort === 'amount') rows.sort((a, b) => (+b.amount || 0) - (+a.amount || 0));
    else rows.sort((a, b) => (a.date + (a.service || '') + (a.memberNo || '')).localeCompare(b.date + (b.service || '') + (b.memberNo || '')));
    return rows;
  }

  /* ─────────── 내역 필터 · 검색 (v14) ─────────── */
  function nameQuery() {
    const el = $('#recNameSearch');
    return ((el && el.value) || '').trim().toLowerCase();
  }

  /* 헌금 종류 칩 필터 + 교인 이름 검색을 함께(두 조건 동시) 적용한 보이는 행 */
  function visibleRows() {
    const q = nameQuery(), item = VIEW.item || '';
    return rowsOf().filter(e => {
      if (item && (e.itemName || '기타') !== item) return false;
      if (q && String(e.name || '').toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  }

  function renderFilterBox(allRows, rows, q, itemSel) {
    const host = $('#recChips');
    if (!host) return;
    /* 칩 개수·합계는 이름 검색은 반영하되 헌금 종류 필터 자체는 빼고 센다 (다른 종류로 바로 옮겨 다닐 수 있게) */
    const nameBase = allRows.filter(e => !q || String(e.name || '').toLowerCase().indexOf(q) >= 0);
    const agg = {};
    nameBase.forEach(e => {
      const k = e.itemName || '기타';
      if (!agg[k]) agg[k] = { cnt: 0, sum: 0 };
      agg[k].cnt++; agg[k].sum += (+e.amount || 0);
    });
    if (itemSel && !agg[itemSel]) agg[itemSel] = { cnt: 0, sum: 0 };   /* 골라 둔 칩은 계속 보이게(0건) */
    const rank = {};
    (S().items || []).forEach((it, i) => { const nm = it && it.name; if (nm && !(nm in rank)) rank[nm] = i; });
    const names = Object.keys(agg).sort((a, b) => {
      const ra = (a in rank) ? rank[a] : 9999, rb = (b in rank) ? rank[b] : 9999;
      return ra - rb || String(a).localeCompare(String(b), 'ko');
    });
    const baseSum = nameBase.reduce((s, e) => s + (+e.amount || 0), 0);
    host.innerHTML =
      `<button type="button" class="recChip${itemSel ? '' : ' on'}" data-item="" aria-pressed="${itemSel ? 'false' : 'true'}">전체 <b>${nameBase.length}건</b> · ${won(baseSum)}원</button>` +
      names.map(nm => {
        const a = agg[nm];
        const on = itemSel === nm;
        return `<button type="button" class="recChip${on ? ' on' : ''}" data-item="${esc(nm)}" aria-pressed="${on ? 'true' : 'false'}">${esc(nm)} <b>${a.cnt}건</b> · ${won(a.sum)}원</button>`;
      }).join('');

    const filterTotal = rows.reduce((s, e) => s + (+e.amount || 0), 0);
    const stat = $('#recFilterStat');
    if (stat) {
      stat.textContent = (q || itemSel)
        ? `표시 ${rows.length}건 · 합계 ${won(filterTotal)}원 / 불러온 전체 ${allRows.length}건`
        : `전체 ${allRows.length}건 · 합계 ${won(filterTotal)}원`;
    }
    const clr = $('#btnRecNameClear');
    if (clr) clr.hidden = !q;
    const foot = $('#recFilterFoot');
    if (foot) foot.hidden = !(q || itemSel);
  }

  function summaryHtml(rows) {
    if (!rows.length) return '';
    const total = rows.reduce((s, e) => s + (+e.amount || 0), 0);
    const byItem = {};
    rows.forEach(e => { const k = e.itemName || '기타'; byItem[k] = (byItem[k] || 0) + (+e.amount || 0); });
    const people = new Set(rows.map(e => e.memberNo || e.name || '')).size;
    const chips = Object.keys(byItem).map(k => `<span class="chip">${esc(k)} <b>${won(byItem[k])}</b></span>`).join('');
    const changed = changedCount();
    return chips +
      `<span class="chip total">합계 <b>${won(total)}원</b></span>` +
      `<span class="chip">${rows.length}건 · ${people}명</span>` +
      (changed ? `<span class="chip edited">이번에 ${changed}건 고침</span>` : '');
  }

  function changedCount() {
    return Object.keys(touched).filter(id => (S().entries || []).some(e => e.id === id)).length + deleted.length;
  }

  function render() {
    if (!$('#recList')) return;
    paintWeekText();
    renderWeekList();
    renderItemChips();
    paintPickCount();

    const card = $('#recCard');
    const listHost = $('#recList');
    const allRows = rowsOf();
    const q = nameQuery(), itemSel = VIEW.item || '';
    const filtering = !!(q || itemSel);
    const rows = visibleRows();

    const fbox = $('#recFilterBox');
    if (fbox) fbox.hidden = !VIEW.ready;
    renderFilterBox(allRows, rows, q, itemSel);

    const cnt = $('#recCount');
    if (cnt) cnt.textContent = rows.length + '건';
    const src = $('#recSource');
    if (src) src.textContent = VIEW.ready ? VIEW.label : '아직 불러오지 않았습니다. 위에서 주간 전체나 선택 항목으로 불러와 주세요.';
    const sum = $('#recSummary');
    if (sum) sum.innerHTML = summaryHtml(rows);

    if (!VIEW.ready) {
      listHost.innerHTML = `<div class="recEmpty">
        <b>저장된 내역을 불러오면 여기에서 바로 고칠 수 있습니다.</b>
        <ul>
          <li><b>주간 전체 불러오기</b> — 주일~토요일 한 주를 통째로</li>
          <li><b>선택 항목 불러오기</b> — 항목·예배·성도명으로 골라서</li>
        </ul>
        <p>행을 누르면 교인·항목·금액·예배·날짜·메모를 고칠 수 있고, ✕로 지울 수 있습니다.</p>
      </div>`;
    } else if (!rows.length) {
      listHost.innerHTML = filtering
        ? '<p class="emptyNote">조건에 맞는 내역이 없습니다. 헌금 종류 칩이나 교인 이름 검색을 바꿔 보세요.</p>'
        : '<p class="emptyNote">불러온 기록이 없습니다. 위에서 다른 주간이나 조건으로 다시 불러와 주세요.</p>';
    } else {
      listHost.innerHTML = rows.map(e => {
        const on = !!picked[e.id];
        const t = !!touched[e.id];
        const mm = (S().members || []).find(x => x.no === e.memberNo) || (S().members || []).find(x => x.name === e.name);
        const gEnd = (mm && BA.normGender(mm.gender)) || BA.normGender(e.gender) || '';
        const sub = [fmtMd(e.date) + '(' + weekday(e.date) + ')', e.service, [gEnd, e.group].filter(Boolean).join(' '), e.memo].filter(Boolean).join(' · ');
        return `<div class="recRow${on ? ' on' : ''}${t ? ' edited' : ''}" data-id="${e.id}">
          <label class="recChk" title="골라서 지우기"><input type="checkbox" data-act="pick"${on ? ' checked' : ''} aria-label="${esc(e.name)} 선택"></label>
          <div class="recMain">
            <div class="recTop">
              <b class="recName">${esc(e.name)}</b>
              <span class="recItem">${esc(e.itemName || '기타')}</span>
              <span class="recAmt">${won(e.amount)}<small>원</small></span>
            </div>
            <div class="recSub">${esc(sub)}${t ? '<i class="recFlag">고침</i>' : ''}</div>
          </div>
          <div class="recBtns">
            <button type="button" data-act="edit" title="고치기" aria-label="고치기">✏️</button>
            <button type="button" data-act="del" class="del" title="지우기" aria-label="지우기">✕</button>
          </div>
        </div>`;
      }).join('');
    }

    const all = $('#recAll');
    if (all) {
      const ids = rows.map(e => e.id);
      const on = ids.filter(id => picked[id]).length;
      all.checked = ids.length > 0 && on === ids.length;
      all.indeterminate = on > 0 && on < ids.length;
      all.disabled = !ids.length;
    }
    $$('#recSort button').forEach(b => b.classList.toggle('on', b.dataset.sort === VIEW.sort));
    renderBar(rows);
    if (card) card.classList.toggle('hasEdits', changedCount() > 0);
  }

  function renderBar(rows) {
    const bar = $('#recBar');
    if (!bar) return;
    const n = changedCount();
    bar.hidden = n === 0;
    const t = $('#recBarText');
    if (t) t.textContent = `이번에 ${n}건 고쳤습니다`;
    const sel = $('#recSelCount');
    if (sel) {
      const c = rows.filter(e => picked[e.id]).length;
      sel.textContent = c ? c + '건 고름' : '';
    }
  }

  function renderItemChips() {
    const host = $('#pkItems');
    if (!host) return;
    const opts = itemOptions();
    const keep = {};
    $$('#pkItems .itemChip.on').forEach(b => { keep[b.dataset.name] = 1; });
    const first = !host.dataset.drawn;
    host.innerHTML = opts.length
      ? opts.map(o => {
        const on = first || keep[o.name];
        return `<button type="button" class="itemChip${on ? ' on' : ''}" data-name="${esc(o.name)}" aria-pressed="${on}">${esc(o.name)}</button>`;
      }).join('')
      : '<span class="emptyNote">헌금 항목이 없습니다.</span>';
    host.dataset.drawn = '1';
    paintPickCount();
  }

  function paintPickCount() {
    const on = $$('#pkItems .itemChip.on').length;
    const all = $$('#pkItems .itemChip').length;
    const text = on && on < all ? on + '가지 선택' : '전체 ' + all + '가지';
    ['#pickCount', '#pkItemCount'].forEach(sel => {
      const el = $(sel);
      if (el) el.textContent = text;
    });
  }

  /* ─────────── 고치기 ─────────── */
  function ensureBase() { if (!base) base = JSON.parse(JSON.stringify(S().entries || [])); }

  function touch(id) {
    ensureBase();
    touched[id] = 1;
  }

  function memberByName(name) {
    const nm = String(name || '').trim();
    if (!nm) return null;
    return (S().members || []).find(m => m.name === nm) || null;
  }
  function memberByNo(no) {
    const v = String(no || '').trim();
    if (!v) return null;
    return (S().members || []).find(m => String(m.no) === v) || null;
  }

  function editEntry(id) {
    const e = (S().entries || []).find(x => x.id === id);
    if (!e) return;
    const d = BA.entryDimode(e);
    const items = (S().items || []);
    const curIt = BA.itemByCode(e.itemCode) || items.find(i => i.name === e.itemName);
    const curCode = curIt ? curIt.code : '';
    const opts = items.filter(i => !i.isGroup || i.code === curCode);
    const hasCur = opts.some(o => o.code === curCode);
    const itemOpts = opts.map(o => `<option value="${esc(o.code)}"${o.code === curCode ? ' selected' : ''}>${esc(o.code)} ${esc(o.name)}</option>`).join('')
      + (hasCur ? '' : `<option value="" selected>${esc(e.itemName || '기타')}</option>`);
    const svc = SERVICES.indexOf(e.service) >= 0 ? e.service : (e.service ? '__keep' : '주일1부');
    const svcOpts = SERVICES.map(s => `<option${s === svc ? ' selected' : ''}>${esc(s)}</option>`).join('') +
      (svc === '__keep' ? `<option selected>${esc(e.service)}</option>` : '');
    const dl = (S().members || []).map(m => `<option value="${esc(m.name)}">${esc((m.no || '') + ' ' + (m.gender || '') + ' ' + (m.group || '')).trim()}</option>`).join('');
    const birthVal = (e.birth !== undefined && e.birth !== null) ? digits(e.birth).slice(0, 8) : digits(d.receit);

    BA.openModal({
      title: '기록 고치기',
      body: `
        <div class="mSum">저장된 기록입니다. 고친 뒤 <b>저장</b>을 누르면 이 기기에 바로 저장되고, 동기화가 켜져 있으면 시트에도 함께 올라갑니다.</div>
        <div class="grid2">
          <label class="field"><span>날짜</span><input id="rDate" type="date" value="${esc(e.date || BA.todayStr())}"></label>
          <label class="field"><span>예배</span><select id="rSvc">${svcOpts}</select></label>
          <label class="field"><span>성도명</span><input id="rName" type="text" list="recMemberList" value="${esc(e.name || '')}" autocomplete="off"></label>
          <label class="field"><span>교인번호</span><input id="rNo" type="text" inputmode="numeric" value="${esc(e.memberNo || '')}"></label>
        </div>
        <datalist id="recMemberList">${dl}</datalist>
        <div class="grid2">
          <label class="field"><span>헌금 항목</span><select id="rItem">${itemOpts}</select></label>
          <label class="field"><span>금액</span><input id="rAmt" type="text" inputmode="numeric" value="${won(e.amount)}"></label>
        </div>
        <div class="quickRow" id="rQuick">
          <button type="button" data-amt="10000">1만</button>
          <button type="button" data-amt="30000">3만</button>
          <button type="button" data-amt="50000">5만</button>
          <button type="button" data-amt="100000">10만</button>
          <button type="button" data-amt="1000000">100만</button>
          <button type="button" data-amt="500000">50만</button>
        </div>
        <div class="grid2">
          <label class="field"><span>회계연도</span><input id="rYear" type="number" min="2000" max="2100" value="${esc(d.year)}"></label>
          <label class="field"><span>주</span><input id="rWeek" type="number" min="1" max="53" value="${esc(d.week)}"></label>
          <label class="field"><span>부</span><input id="rPart" type="number" min="1" max="20" value="${esc(d.part)}"></label>
          <label class="field"><span>계전자</span><input id="rCountman" type="text" maxlength="20" value="${esc(e.countman || '')}"></label>
          <label class="field"><span>배우자</span><input id="rPartner" type="text" maxlength="20" value="${esc(d.partner)}"></label>
          <label class="field"><span>생년월일</span><input id="rBirth" type="text" inputmode="numeric" maxlength="8" value="${esc(birthVal)}" placeholder="YYYYMMDD"></label>
        </div>
        <label class="field block"><span>은행 (계좌이체 등)</span><input id="rBank" type="text" list="bankListRec" maxlength="20" value="${esc(e.bank || '')}"></label>
        <datalist id="bankListRec">${BA.bankOptionsHtml ? BA.bankOptionsHtml() : ''}</datalist>
        <label class="field block"><span>비고 (선택)</span><input id="rMemo" type="text" maxlength="40" value="${esc(e.memo || '')}"></label>`,
      actions: [
        { label: '취소', cls: 'ghost' },
        { label: '지우기', cls: 'ghost danger', onClick: () => { BA.closeModal(); removeEntries([e.id]); } },
        {
          label: '저장', cls: 'primary', onClick: () => {
            const amt = parseInt(digits($('#rAmt').value), 10) || 0;
            if (!amt) { BA.toast('금액을 넣어 주세요', 'err'); $('#rAmt').focus(); return; }
            const name = ($('#rName').value || '').trim();
            if (!name) { BA.toast('성도명을 넣어 주세요', 'err'); $('#rName').focus(); return; }
            const date = $('#rDate').value || e.date;
            const before = JSON.stringify([e.date, e.name, e.memberNo, e.itemCode, e.itemName, e.amount, e.service, e.memo, e.year, e.week, e.part, e.partner, e.birth, e.countman, e.bank]);
            e.date = date;
            e.name = name;
            e.memberNo = ($('#rNo').value || '').trim();
            /* 교인 명단에 있는 분이면 직분·구역도 함께 맞춘다 */
            const m = memberByNo(e.memberNo) || memberByName(name);
            if (m) {
              e.memberNo = String(m.no || e.memberNo || '');
              e.name = m.name || e.name;
              e.position = m.position || '';
              e.gender = m.gender || '';
              e.group = m.group || '';
            }
            const sel = $('#rItem');
            const it = sel && sel.value ? BA.itemByCode(sel.value) : null;
            if (it) {
              const sec = BA.itemSections ? BA.itemSections(it) : { section1: it.section1 || '', section2: it.section2 || '', section3: it.section3 || '', section4: it.section4 || '' };
              e.itemCode = it.code; e.itemName = it.name;
              e.section1 = sec.section1; e.section2 = sec.section2; e.section3 = sec.section3; e.section4 = sec.section4;
            } else if (sel && !sel.value) {
              /* 목록에 없는 예전 항목 — 이름 그대로 둔다 */
            }
            e.amount = amt;
            e.service = $('#rSvc').value;
            e.memo = ($('#rMemo').value || '').trim();
            const yr = digits($('#rYear').value); e.year = yr ? Number(yr) : '';
            const wk = digits($('#rWeek').value); e.week = wk ? Number(wk) : '';
            const pt = digits($('#rPart').value); e.part = pt ? Number(pt) : '';
            e.partner = ($('#rPartner').value || '').trim();
            e.birth = digits($('#rBirth').value).slice(0, 8);
            e.countman = ($('#rCountman').value || '').trim();
            e.bank = ($('#rBank').value || '').trim();
            e.upd = Date.now();
            const after = JSON.stringify([e.date, e.name, e.memberNo, e.itemCode, e.itemName, e.amount, e.service, e.memo, e.year, e.week, e.part, e.partner, e.birth, e.countman, e.bank]);
            BA.closeModal();
            if (before === after) { BA.toast('바뀐 것이 없습니다'); render(); return; }
            touch(e.id);
            BA.save();
            afterDataChanged();
            BA.toast('고쳤습니다 · ' + e.name + ' ' + e.itemName + ' ' + won(e.amount) + '원', 'ok');
          }
        }
      ],
      onOpen: () => {
        const q = $('#rQuick');
        if (q) q.addEventListener('click', ev => {
          const b = ev.target.closest('button[data-amt]');
          if (!b) return;
          $('#rAmt').value = won(b.dataset.amt);
        });
        const nm = $('#rName'), no = $('#rNo');
        const fillMember = m => {
          if (!m) return;
          if (no) no.value = m.no || '';
          if ($('#rPartner')) $('#rPartner').value = m.partner || '';
          if ($('#rBirth')) $('#rBirth').value = m.birth || '';
        };
        if (nm) nm.addEventListener('change', () => {
          const m = memberByName(nm.value);
          if (m) fillMember(m);
        });
        if (no) no.addEventListener('change', () => {
          const m = memberByNo(no.value);
          if (m) { if (nm) nm.value = m.name || nm.value; fillMember(m); }
        });
        const dt = $('#rDate'), sv = $('#rSvc'), bw = $('#rBirth');
        if (dt) dt.addEventListener('change', () => {
          if ($('#rYear')) $('#rYear').value = BA.yearOfDate ? BA.yearOfDate(dt.value) : (dt.value || '').slice(0, 4);
          if ($('#rWeek') && BA.isoWeekOf) $('#rWeek').value = BA.isoWeekOf(dt.value);
        });
        if (sv) sv.addEventListener('change', () => { if ($('#rPart')) $('#rPart').value = BA.partFromService ? BA.partFromService(sv.value) : $('#rPart').value; });
        if (bw) bw.addEventListener('input', () => { const d = digits(bw.value).slice(0, 8); if (bw.value !== d) bw.value = d; });
      }
    });
  }

  function afterDataChanged() {
    try { BA.renderEntries(); } catch (e) { }
    try { BA.updateExportCount(); } catch (e) { }
    if (window.BarcodeDocs && window.BarcodeDocs.onDataChange) { try { window.BarcodeDocs.onDataChange(); } catch (e) { } }
    if (window.BarcodeDocs && window.BarcodeDocs.renderStats) { try { window.BarcodeDocs.renderStats(); } catch (e) { } }
    render();
  }

  /* ─────────── 지우기 ─────────── */
  function removeEntries(ids) {
    const list = ids.map(id => (S().entries || []).find(e => e.id === id)).filter(Boolean);
    if (!list.length) return;
    const total = list.reduce((s, e) => s + (+e.amount || 0), 0);
    const names = list.slice(0, 4).map(e => e.name + ' ' + e.itemName).join(', ') + (list.length > 4 ? ' …' : '');
    BA.openModal({
      title: '기록 지우기',
      body: `<div class="mSum">${list.length}건(<b>${won(total)}원</b>)을 지웁니다.<br><span class="muted">${esc(names)}</span></div>
        <p class="hintLine">지운 기록은 다른 기기에서도 지워집니다. 잘못 지웠으면 아래 <b>되돌리기</b>로 이번에 고친 내용을 통째로 되살릴 수 있습니다.</p>`,
      actions: [
        { label: '취소', cls: 'ghost' },
        {
          label: '지우기', cls: 'danger', onClick: () => {
            ensureBase();
            list.forEach(e => {
              BA.markDel('entry', e.id);
              const i = (S().entries || []).findIndex(x => x.id === e.id);
              if (i >= 0) S().entries.splice(i, 1);
              delete picked[e.id];
              delete touched[e.id];
              if (deleted.indexOf(e.id) < 0) deleted.push(e.id);
            });
            BA.closeModal();
            BA.save();
            afterDataChanged();
            BA.toast(list.length + '건을 지웠습니다', 'ok');
          }
        }
      ]
    });
  }

  function undoAll() {
    if (!base) { BA.toast('되돌릴 것이 없습니다'); return; }
    const back = JSON.parse(JSON.stringify(base));
    /* 이번에 지우거나 고친 기록의 삭제 표시를 풀어야 다른 기기에서도 살아납니다 */
    deleted.forEach(id => { if (S().trash && S().trash.entry) delete S().trash.entry[String(id)]; });
    Object.keys(touched).forEach(id => { if (S().trash && S().trash.entry) delete S().trash.entry[String(id)]; });
    S().entries = back;
    deleted.length = 0;
    Object.keys(touched).forEach(k => delete touched[k]);
    base = null;
    BA.save();
    afterDataChanged();
    BA.toast('이번에 고친 내용을 되돌렸습니다', 'ok');
  }

  /* ─────────── 저장 · 동기화 ─────────── */
  function saveAndSync() {
    const p = BA.saveNow();
    const done = () => {
      if (window.BarcodeSync && window.BarcodeSync.syncNow) {
        window.BarcodeSync.syncNow({ quiet: true }).then(r => {
          if (r && r.ok) {
            BA.toast('저장하고 시트에 올렸습니다 · 집계 ' + (S().entries || []).length + '건', 'ok');
          } else if (r && r.needSetup) {
            /* 설정 창은 동기화 모듈이 띄운다 */
          } else {
            BA.toast('이 기기에 저장했습니다 · 시트 동기화는 ' + ((r && r.msg) || '연결을 확인해 주세요'), 'err');
          }
          render();
        });
      } else {
        BA.toast('저장했습니다', 'ok');
      }
    };
    if (p && p.then) p.then(done).catch(done); else done();
  }

  /* ─────────── 이벤트 ─────────── */
  function bind() {
    const anchor = $('#wkAnchor');
    if (anchor) {
      anchor.value = BA.todayStr();
      anchor.addEventListener('change', paintWeekText);
    }
    const prev = $('#wkPrev'), next = $('#wkNext');
    if (prev) prev.addEventListener('click', () => {
      const s = BA.addDays(weekStart(currentAnchor()), -7);
      if (anchor) anchor.value = s;
      paintWeekText();
    });
    if (next) next.addEventListener('click', () => {
      const s = BA.addDays(weekStart(currentAnchor()), 7);
      if (anchor) anchor.value = s;
      paintWeekText();
    });
    const load = $('#btnLoadWeek');
    if (load) load.addEventListener('click', () => loadWeek(currentAnchor()));
    const thisWeek = $('#btnLoadThisWeek');
    if (thisWeek) thisWeek.addEventListener('click', () => {
      if (anchor) anchor.value = BA.todayStr();
      loadWeek(BA.todayStr());
    });
    const wkList = $('#wkList');
    if (wkList) wkList.addEventListener('click', e => {
      const b = e.target.closest('[data-week]');
      if (!b) return;
      if (anchor) anchor.value = b.dataset.week;
      loadWeek(b.dataset.week);
    });

    /* 선택 항목 */
    const chips = $('#pkItems');
    if (chips) chips.addEventListener('click', e => {
      const b = e.target.closest('.itemChip');
      if (!b) return;
      b.classList.toggle('on');
      b.setAttribute('aria-pressed', b.classList.contains('on') ? 'true' : 'false');
      paintPickCount();
    });
    const allChips = $('#btnPkItemAll');
    if (allChips) allChips.addEventListener('click', () => {
      const list = $$('#pkItems .itemChip');
      const every = list.every(b => b.classList.contains('on'));
      list.forEach(b => { b.classList.toggle('on', !every); b.setAttribute('aria-pressed', !every ? 'true' : 'false'); });
      paintPickCount();
    });
    const run = $('#btnLoadPick');
    if (run) run.addEventListener('click', applyPick);
    const clr = $('#btnClearPick');
    if (clr) clr.addEventListener('click', clearPick);
    const name = $('#pkName');
    if (name) name.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); applyPick(); } });
    $$('.quickRow[data-pkperiod] button').forEach(b => b.addEventListener('click', () => {
      const k = b.dataset.pkperiod;
      const t = BA.todayStr();
      const f = $('#pkFrom'), to = $('#pkTo');
      if (!f || !to) return;
      const ws = weekStart(t);
      if (k === 'week') { f.value = ws; to.value = BA.addDays(ws, 6); }
      else if (k === 'month') { f.value = t.slice(0, 8) + '01'; to.value = t.slice(0, 8) + '31'; }
      else if (k === 'today') { f.value = t; to.value = t; }
      else { f.value = ''; to.value = ''; }
    }));

    /* 결과 목록 */
    const list = $('#recList');
    if (list) list.addEventListener('click', e => {
      const row = e.target.closest('.recRow');
      if (!row) return;
      const id = row.dataset.id;
      const act = e.target.closest('[data-act]');
      if (act) {
        if (act.dataset.act === 'del') { removeEntries([id]); return; }
        if (act.dataset.act === 'edit') { editEntry(id); return; }
        return;
      }
      if (e.target.closest('.recChk')) return;   /* 체크상자는 그대로 */
      editEntry(id);
    });
    if (list) list.addEventListener('change', e => {
      const row = e.target.closest('.recRow');
      if (!row) return;
      if (e.target.matches('[data-act="pick"]')) {
        if (e.target.checked) picked[row.dataset.id] = 1; else delete picked[row.dataset.id];
        row.classList.toggle('on', e.target.checked);
        renderBar(visibleRows());
        const all = $('#recAll'), rows = visibleRows();
        const ids = rows.map(r => r.id), on = ids.filter(i => picked[i]).length;
        if (all) { all.checked = ids.length > 0 && on === ids.length; all.indeterminate = on > 0 && on < ids.length; }
      }
    });
    const all = $('#recAll');
    if (all) all.addEventListener('change', () => {
      const rows = visibleRows();
      rows.forEach(r => { if (all.checked) picked[r.id] = 1; else delete picked[r.id]; });
      render();
    });
    const sort = $('#recSort');
    if (sort) sort.addEventListener('click', e => {
      const b = e.target.closest('button[data-sort]');
      if (!b) return;
      VIEW.sort = b.dataset.sort;
      render();
    });
    /* 헌금 종류 칩 필터 — 다시 누르거나 `전체` 칩을 누르면 전체로 복귀 */
    const recChips = $('#recChips');
    if (recChips) recChips.addEventListener('click', e => {
      const b = e.target.closest('.recChip');
      if (!b) return;
      const nm = b.dataset.item || '';
      VIEW.item = (nm && VIEW.item === nm) ? '' : nm;
      render();
    });
    /* 교인 이름 검색 — 입력 즉시 필터 */
    const recName = $('#recNameSearch');
    if (recName) recName.addEventListener('input', () => render());
    const recNameClear = $('#btnRecNameClear');
    if (recNameClear) recNameClear.addEventListener('click', () => {
      if (recName) { recName.value = ''; recName.focus(); }
      render();
    });
    const recFilterReset = $('#btnRecFilterReset');
    if (recFilterReset) recFilterReset.addEventListener('click', () => {
      VIEW.item = '';
      if (recName) recName.value = '';
      render();
    });
    const delSel = $('#btnRecDelSel');
    if (delSel) delSel.addEventListener('click', () => {
      const ids = Object.keys(picked).filter(id => (S().entries || []).some(e => e.id === id));
      if (!ids.length) { BA.toast('먼저 지울 기록을 체크해 주세요', 'err'); return; }
      removeEntries(ids);
    });
    const undo = $('#btnRecUndo');
    if (undo) undo.addEventListener('click', undoAll);
    const save = $('#btnRecSave');
    if (save) save.addEventListener('click', saveAndSync);
    const barUndo = $('#recBarUndo');
    if (barUndo) barUndo.addEventListener('click', undoAll);
    const barSave = $('#recBarSave');
    if (barSave) barSave.addEventListener('click', saveAndSync);
  }

  function init() {
    if (!$('#tab-records')) return;
    bind();
    render();
  }

  window.BarcodeRecords = {
    init, render,
    loadWeek,
    visibleRows,
    setItemFilter(nm) { VIEW.item = nm || ''; render(); },
    get view() { return VIEW; }
  };
})();
