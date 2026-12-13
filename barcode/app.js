/* ══════════════════════════════════════════════════════════════
   덕신교회 헌금 바코드
   · 교인 명단(엑셀 업로드) · QR/Code128 생성 · A4 라벨 인쇄
   · 폰 카메라·사진·USB 스캐너 인식 · 금액 입력 집계
   · 디모데 재정 엑셀 / 금전출납부 CSV / 집계표 인쇄 / 백업
   외부 유료 API 없음 — 모든 라이브러리는 vendor/에 내장
   ══════════════════════════════════════════════════════════════ */
(function () {
'use strict';

/* ─────────── 기본 도구 ─────────── */
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const pad4 = n => String(n).padStart(4, '0');
const won = n => (Number(n) || 0).toLocaleString('ko-KR');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const digits = s => String(s == null ? '' : s).replace(/[^\d]/g, '');
const todayStr = () => { const d = new Date(), z = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()); };
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); const z = x => String(x).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()); };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* 토스트 */
let toastTimer = null;
function toast(msg, kind) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast' + (kind ? ' ' + kind : '');
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, kind === 'err' ? 3600 : 2300);
}

/* 모달 */
let modalActions = [];
function openModal(opts) {
  $('#modalTitle').textContent = opts.title || '';
  $('#modalBody').innerHTML = opts.body || '';
  const foot = $('#modalFoot');
  foot.innerHTML = '';
  modalActions = opts.actions || [{ label: '닫기', cls: 'ghost' }];
  modalActions.forEach((a, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn ' + (a.cls || '');
    b.textContent = a.label;
    b.dataset.idx = i;
    foot.appendChild(b);
  });
  $('#modal').hidden = false;
  if (opts.onOpen) opts.onOpen($('#modalBody'));
}
function closeModal() { $('#modal').hidden = true; }

/* 소리 */
let audioCtx = null;
function beep(kind) {
  if (!S.settings.sound) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const t = audioCtx.currentTime;
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(kind === 'warn' ? 440 : 1180, t);
    if (kind === 'warn') o.frequency.setValueAtTime(320, t + 0.1);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (kind === 'warn' ? 0.3 : 0.16));
    o.connect(g); g.connect(audioCtx.destination);
    o.start(t); o.stop(t + (kind === 'warn' ? 0.32 : 0.18));
  } catch (e) { /* 소리 실패는 무시 */ }
}

/* 파일 내려받기 */
function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1500);
}

/* ─────────── 저장소 (IndexedDB + localStorage 거울) ─────────── */
const Store = (() => {
  const DB_NAME = 'deoksin_barcode';
  const STORE = 'kv';
  const KEY = 'state';
  let db = null, ready = null;

  function openDB() {
    if (ready) return ready;
    ready = new Promise(resolve => {
      if (!('indexedDB' in window)) { resolve(null); return; }
      let req;
      try { req = indexedDB.open(DB_NAME, 1); } catch (e) { resolve(null); return; }
      req.onupgradeneeded = () => { try { req.result.createObjectStore(STORE); } catch (e) { } };
      req.onsuccess = () => { db = req.result; resolve(db); };
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    });
    return ready;
  }

  async function get() {
    const d = await openDB();
    if (d) {
      try {
        const v = await new Promise((res, rej) => {
          const tx = d.transaction(STORE, 'readonly');
          const r = tx.objectStore(STORE).get(KEY);
          r.onsuccess = () => res(r.result);
          r.onerror = () => rej(r.error);
        });
        if (v) return v;
      } catch (e) { }
    }
    // localStorage 거울
    try { const raw = localStorage.getItem(DB_NAME); if (raw) return JSON.parse(raw); } catch (e) { }
    return null;
  }

  async function set(obj) {
    const d = await openDB();
    if (d) {
      try {
        await new Promise((res, rej) => {
          const tx = d.transaction(STORE, 'readwrite');
          tx.objectStore(STORE).put(obj, KEY);
          tx.oncomplete = () => res();
          tx.onerror = () => rej(tx.error);
        });
      } catch (e) { }
    }
    try {
      const raw = JSON.stringify(obj);
      if (raw.length < 3.5 * 1024 * 1024) localStorage.setItem(DB_NAME, raw);
    } catch (e) { }
    S.savedAt = Date.now();
  }

  return { get, set };
})();

/* ─────────── 상태 ─────────── */
const DEFAULT_ITEMS = [
  { code: '01', name: '십일조' },
  { code: '02', name: '감사헌금' },
  { code: '03', name: '주일헌금' },
  { code: '04', name: '선교헌금' },
  { code: '05', name: '건축헌금' },
  { code: '06', name: '절기헌금' }
];

const SAMPLE_MEMBERS = [
  ['0001', '박한성', '집사', '1구역', ''],
  ['0002', '김은혜', '권사', '1구역', ''],
  ['0003', '이준호', '장로', '2구역', ''],
  ['0004', '박서연', '집사', '2구역', ''],
  ['0005', '최민수', '성도', '3구역', ''],
  ['0006', '정하늘', '성도', '3구역', ''],
  ['0007', '한지우', '집사', '4구역', ''],
  ['0008', '오세훈', '성도', '4구역', ''],
  ['0009', '윤가은', '권사', '5구역', ''],
  ['0010', '장도현', '성도', '5구역', ''],
  ['0011', '임소망', '성도', '청년부', ''],
  ['0012', '서지훈', '성도', '청년부', '']
];

const EXPORT_COLS = [
  { key: 'date', label: '헌금일자' },
  { key: 'no', label: '교인번호' },
  { key: 'name', label: '성명' },
  { key: 'position', label: '직분' },
  { key: 'group', label: '구역' },
  { key: 'item', label: '헌금종류' },
  { key: 'amount', label: '금액' },
  { key: 'memo', label: '비고' },
  { key: 'service', label: '예배' }
];

function defaultCols() {
  return EXPORT_COLS.map(c => ({ key: c.key, label: c.label, on: c.key !== 'service' }));
}

function freshState() {
  return {
    version: 1,
    church: '덕신교회',
    members: [],
    items: DEFAULT_ITEMS.map(o => ({ ...o })),
    entries: [],
    savedAt: 0,
    settings: {
      showMode: 'both',
      presetId: 'a4-3x8',
      custom: { cols: 3, rows: 8, padX: 4, padY: 4, gap: 2 },
      fontScale: 100,
      opts: { name: true, role: true, no: true, item: true, church: true, border: true },
      sound: true,
      target: 'one',
      dimode: { cols: defaultCols(), presets: [] },
      lastService: '주일1부'
    }
  };
}

let S = freshState();

function normalizeState(raw) {
  const base = freshState();
  if (!raw || typeof raw !== 'object') return base;
  const st = { ...base, ...raw };
  st.settings = { ...base.settings, ...(raw.settings || {}) };
  st.settings.opts = { ...base.settings.opts, ...((raw.settings || {}).opts || {}) };
  st.settings.custom = { ...base.settings.custom, ...((raw.settings || {}).custom || {}) };
  const dm = (raw.settings || {}).dimode || {};
  st.settings.dimode = { cols: Array.isArray(dm.cols) && dm.cols.length ? dm.cols : defaultCols(), presets: Array.isArray(dm.presets) ? dm.presets : [] };
  st.members = Array.isArray(raw.members) ? raw.members.filter(m => m && m.name) : [];
  st.items = Array.isArray(raw.items) && raw.items.length ? raw.items.filter(i => i && i.name) : base.items;
  st.entries = Array.isArray(raw.entries) ? raw.entries : [];
  st.church = raw.church || base.church;
  return st;
}

let saveTimer = null;
function save(now) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    Store.set(JSON.parse(JSON.stringify(S))).catch(() => { });
  }, now ? 0 : 220);
}

function nextNo() {
  let max = 0;
  S.members.forEach(m => { const n = parseInt(m.no, 10); if (n > max) max = n; });
  return pad4(max + 1);
}

/* ─────────── 탭 ─────────── */
function goTab(name) {
  $$('.tab').forEach(t => { t.hidden = t.dataset.tab !== name; });
  $('#app').dataset.tab = name;
  $$('#tabbar button').forEach(b => b.classList.toggle('on', b.dataset.go === name));
  window.scrollTo(0, 0);
  if (name === 'labels') renderLabelSelectors();
  if (name === 'export') updateExportCount();
  if (name === 'members') renderMembers();
}

/* ─────────── 교인 명단 렌더 ─────────── */
function memberMatches(m, q) {
  if (!q) return true;
  const s = (m.name + ' ' + (m.no || '') + ' ' + (m.position || '') + ' ' + (m.group || '') + ' ' + (m.phone || '')).toLowerCase();
  return s.indexOf(q.toLowerCase()) >= 0;
}

function memberSearchQuery() { return ($('#memberSearch').value || '').trim(); }

function filteredMembers() { const q = memberSearchQuery(); return S.members.filter(m => memberMatches(m, q)); }

function renderMembers() {
  const list = $('#memberList');
  const ms = filteredMembers();
  $('#memberCount').textContent = S.members.length + '명';
  const nh = $('#noMemberHint'); if (nh) nh.hidden = S.members.length > 0;
  if (!S.members.length) {
    list.innerHTML = '<p class="emptyNote">아직 교인이 없습니다.<br>엑셀을 올리거나 <b>교인 추가</b>로 시작하세요.</p>';
    return;
  }
  if (!ms.length) { list.innerHTML = '<p class="emptyNote">찾는 교인이 없습니다.</p>'; return; }
  list.innerHTML = ms.map(m => `
    <div class="memberRow" data-no="${esc(m.no)}">
      <span class="mNo">${esc(m.no)}</span>
      <div class="mMain"><b>${esc(m.name)}</b><small>${esc([m.position, m.group, m.phone].filter(Boolean).join(' · ') || '—')}</small></div>
      <div class="mAct">
        <button type="button" data-act="label" title="라벨 만들기">🏷️</button>
        <button type="button" data-act="edit" title="수정">✏️</button>
        <button type="button" data-act="del" title="삭제">🗑</button>
      </div>
    </div>`).join('');
}

function renderItems() {
  const list = $('#itemList');
  $('#itemCount').textContent = S.items.length + '개';
  if (!S.items.length) { list.innerHTML = '<p class="emptyNote">헌금 항목이 없습니다. 아래에서 추가하세요.</p>'; return; }
  list.innerHTML = S.items.map(it => `
    <div class="itemRow" data-code="${esc(it.code)}">
      <span class="iCode">${esc(it.code)}</span>
      <span class="iName">${esc(it.name)}</span>
      <button type="button" data-act="edit" title="이름 수정">✏️</button>
      <button type="button" data-act="del" title="삭제">🗑</button>
    </div>`).join('');
}

/* ─────────── 교인 추가/수정 ─────────── */
function editMember(no) {
  const m = no ? S.members.find(x => x.no === no) : null;
  const v = m || { no: nextNo(), name: '', position: '', group: '', phone: '', note: '' };
  openModal({
    title: m ? '교인 수정' : '교인 추가',
    body: `
      <div class="grid2">
        <label class="field"><span>교인번호</span><input id="fNo" type="text" inputmode="numeric" maxlength="6" value="${esc(v.no)}"></label>
        <label class="field"><span>성명 *</span><input id="fName" type="text" maxlength="20" value="${esc(v.name)}"></label>
        <label class="field"><span>직분</span><input id="fPos" type="text" maxlength="20" value="${esc(v.position || '')}" placeholder="집사·권사·성도"></label>
        <label class="field"><span>구역·부서</span><input id="fGroup" type="text" maxlength="20" value="${esc(v.group || '')}" placeholder="1구역·청년부"></label>
      </div>
      <label class="field block"><span>연락처</span><input id="fPhone" type="tel" maxlength="20" value="${esc(v.phone || '')}"></label>
      <label class="field block"><span>비고</span><input id="fNote" type="text" maxlength="60" value="${esc(v.note || '')}"></label>`,
    actions: [
      { label: '취소', cls: 'ghost' },
      {
        label: m ? '저장' : '추가', cls: 'primary', onClick: () => {
          const name = $('#fName').value.trim();
          if (!name) { toast('성명을 입력해 주세요', 'err'); return; }
          let num = digits($('#fNo').value).slice(0, 6);
          if (!num) num = nextNo();
          num = pad4(parseInt(num, 10) || (parseInt(nextNo(), 10)));
          const clash = S.members.find(x => x.no === num && (!m || x.no !== m.no));
          if (clash) { toast('교인번호 ' + num + '은(는) ' + clash.name + '님이 쓰고 있습니다', 'err'); return; }
          const obj = {
            no: num, name,
            position: $('#fPos').value.trim(),
            group: $('#fGroup').value.trim(),
            phone: $('#fPhone').value.trim(),
            note: $('#fNote').value.trim()
          };
          if (m) Object.assign(m, obj); else S.members.push(obj);
          S.members.sort((a, b) => a.no.localeCompare(b.no));
          save(); renderMembers(); renderLabelSelectors(); updateExportCount();
          closeModal();
          toast((m ? '수정했습니다' : name + '님을 추가했습니다'), 'ok');
        }
      }
    ],
    onOpen: () => { setTimeout(() => { const f = $('#fName'); if (f) f.focus(); }, 120); }
  });
}

/* ─────────── 엑셀 업로드 ─────────── */
const HEADER_RULES = [
  { key: 'no', re: /(교인\s*번호|교적\s*번호|회원\s*번호|성도\s*번호|번호|코드|no\.?|id)/i },
  { key: 'name', re: /(성\s*명|이\s*름|성\s*함|교인\s*명|name)/i },
  { key: 'position', re: /(직\s*분|직\s*책|직\s*위|position)/i },
  { key: 'group', re: /(구\s*역|부\s*서|소\s*속|반\s*이름|구역명|부서명|group|team)/i },
  { key: 'phone', re: /(연\s*락|전\s*화|휴대|핸드폰|모바일|phone|tel|mobile)/i },
  { key: 'note', re: /(비\s*고|메\s*모|note|memo)/i },
  { key: 'skip', re: /(헌\s*금|금\s*액|생\s*일|주\s*소|성\s*별|나\s*이|입\s*사|등\s*록|메\s*일|e-?mail)/i }
];

function matchHeader(cell) {
  const s = String(cell == null ? '' : cell).replace(/\s+/g, ' ').trim();
  if (!s || s.length > 16) return null;
  for (const r of HEADER_RULES) if (r.re.test(s)) return r.key;
  return null;
}

function rowsFromWorkbook(wb) {
  const sheetName = wb.SheetNames[0];
  const ws = wb.Sheets[sheetName];
  return XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: false, defval: '' });
}

function analyseSheet(rows) {
  let headerRow = -1, map = {}, best = 0;
  for (let i = 0; i < Math.min(rows.length, 8); i++) {
    const cand = {};
    rows[i].forEach((cell, ci) => {
      const k = matchHeader(cell);
      if (k) cand[ci] = k;
    });
    const uniq = new Set(Object.values(cand).filter(k => k !== 'skip'));
    if (uniq.size > best && uniq.size >= 2) { best = uniq.size; headerRow = i; map = cand; }
  }
  const out = [];
  let positional = false;

  if (headerRow >= 0) {
    for (let i = headerRow + 1; i < rows.length; i++) {
      const row = rows[i]; const rec = {};
      Object.keys(map).forEach(ci => { if (map[ci] !== 'skip') rec[map[ci]] = String(row[ci] == null ? '' : row[ci]).trim(); });
      if (rec.name) out.push(rec);
    }
  } else {
    positional = true;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i].map(c => String(c == null ? '' : c).trim());
      if (row.filter(Boolean).length < 2) continue;
      const rec = {};
      // A열이 1~6자리 숫자면 교인번호, 아니면 성명
      if (/^\d{1,6}$/.test(row[0])) { rec.no = row[0]; rec.name = row[1]; rec.position = row[2] || ''; rec.group = row[3] || ''; }
      else { rec.name = row[0]; rec.position = row[1] || ''; rec.group = row[2] || ''; rec.phone = /^[0-9\-+ ]{7,}$/.test(row[3] || '') ? row[3] : ''; rec.note = /^[0-9\-+ ]{7,}$/.test(row[3] || '') ? (row[4] || '') : (row[3] || ''); }
      if (rec.name && rec.name.replace(/\s/g, '').length >= 2 && !/^(성명|이름)$/.test(rec.name)) out.push(rec);
    }
  }
  return { records: out, headerRow, positional };
}

function importRecords(records) {
  let added = 0, updated = 0;
  const used = new Set(S.members.map(m => m.no));
  records.forEach(r => {
    const name = (r.name || '').trim();
    if (!name) return;
    let no = digits(r.no || '').slice(0, 6);
    if (no) no = pad4(parseInt(no, 10));
    let exist = no ? S.members.find(m => m.no === no) : null;
    if (!exist) exist = S.members.find(m => m.name === name && (r.group ? m.group === r.group : true));
    if (exist) {
      exist.name = name;
      if (r.position) exist.position = r.position;
      if (r.group) exist.group = r.group;
      if (r.phone) exist.phone = r.phone;
      if (r.note) exist.note = r.note;
      updated++;
    } else {
      if (!no || used.has(no)) {
        let n = 1; while (used.has(pad4(n))) n++;
        no = pad4(n);
      }
      used.add(no);
      S.members.push({ no, name, position: r.position || '', group: r.group || '', phone: r.phone || '', note: r.note || '' });
      added++;
    }
  });
  S.members.sort((a, b) => a.no.localeCompare(b.no));
  save();
  renderMembers(); renderLabelSelectors(); updateExportCount();
  return { added, updated };
}

async function handleExcel(file) {
  try {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array', cellDates: true });
    const rows = rowsFromWorkbook(wb);
    if (!rows.length) { toast('시트에 내용이 없습니다', 'err'); return; }
    const { records, positional } = analyseSheet(rows);
    if (!records.length) {
      toast('성명 열을 찾지 못했습니다. 양식을 받아 열 이름을 맞춰 주세요', 'err');
      return;
    }
    const head = records.slice(0, 12);
    const body = head.map(r => `<tr><td>${esc(r.no || '')}</td><td>${esc(r.name || '')}</td><td>${esc(r.position || '')}</td><td>${esc(r.group || '')}</td><td>${esc(r.phone || '')}</td></tr>`).join('');
    openModal({
      title: '엑셀 명단 확인',
      body: `
        <div class="mSum"><b>${esc(file.name)}</b><br>읽은 사람 <b>${records.length}명</b> · 지금 등록된 교인 ${S.members.length}명</div>
        ${positional ? '<p class="warnList">머리글(성명·직분…)을 찾지 못해 첫 열부터 순서대로 넣었습니다. 아래 표를 꼭 확인해 주세요.</p>' : ''}
        <div class="importPreview"><table><thead><tr><th>번호</th><th>성명</th><th>직분</th><th>구역</th><th>연락처</th></tr></thead><tbody>${body}</tbody></table></div>
        <p class="hintLine">같은 교인번호가 있으면 그 교인 정보를 새 값으로 고칩니다.</p>`,
      actions: [
        { label: '취소', cls: 'ghost' },
        {
          label: '명단에 넣기', cls: 'primary', onClick: () => {
            const r = importRecords(records);
            closeModal();
            toast(`새로 ${r.added}명 · 고친 사람 ${r.updated}명`, 'ok');
          }
        }
      ]
    });
  } catch (e) {
    console.error(e);
    toast('엑셀을 읽지 못했습니다: ' + (e && e.message ? e.message : e), 'err');
  }
}

function downloadTemplate() {
  const aoa = [
    ['교인번호', '성명', '직분', '구역', '연락처', '비고'],
    ['0001', '박한성', '집사', '1구역', '010-0000-0001', ''],
    ['0002', '김은혜', '권사', '1구역', '010-0000-0002', ''],
    ['0003', '이준호', '장로', '2구역', '', '고정헌금']
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [{ wch: 10 }, { wch: 12 }, { wch: 10 }, { wch: 12 }, { wch: 16 }, { wch: 16 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '교인명단');
  XLSX.writeFile(wb, '덕신교회_교인명단_양식.xlsx');
  toast('양식을 내려받았습니다', 'ok');
}

/* ─────────── 바코드 만들기 ─────────── */
let QR_READY = false;
function initQR() {
  try {
    if (window.qrcode && qrcode.stringToBytesFuncs && qrcode.stringToBytesFuncs['UTF-8']) {
      qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
      QR_READY = true;
    }
  } catch (e) { console.warn('QR 라이브러리 준비 실패', e); }
}

function qrCodeOf(member, item) {
  const text = [member.name, item.name, member.no].join('|');
  return { text, svg: qrSvg(text) };
}

function qrSvg(text) {
  if (!QR_READY) return '';
  try {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    return qr.createSvgTag({ cellSize: 4, margin: 8 });
  } catch (e) {
    console.warn('QR 생성 실패', e);
    return '';
  }
}

function barCodeOf(member, item) {
  const text = member.no + '-' + item.code;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  try {
    JsBarcode(svg, text, {
      format: 'CODE128',
      width: 2, height: 64, margin: 6,
      displayValue: false,
      background: '#ffffff', lineColor: '#000000'
    });
    return { text, svg };
  } catch (e) {
    console.warn('바코드 생성 실패', text, e);
    return { text, svg: null };
  }
}

/* 라벨 규격 */
const PRESETS = {
  'a4-2x5': { cols: 2, rows: 5, padX: 3, padY: 3, gap: 0 },
  'a4-2x8': { cols: 2, rows: 8, padX: 3, padY: 3, gap: 1 },
  'a4-3x8': { cols: 3, rows: 8, padX: 4, padY: 4, gap: 2 },
  'a4-3x10': { cols: 3, rows: 10, padX: 4, padY: 3, gap: 1.5 },
  'a4-4x10': { cols: 4, rows: 10, padX: 3, padY: 3, gap: 1.5 },
  'a4-4x13': { cols: 4, rows: 13, padX: 3, padY: 2, gap: 1 },
  'a4-5x13': { cols: 5, rows: 13, padX: 2.5, padY: 2, gap: 1 }
};

function updateSizeInfo() {
  const sp = currentSpec();
  const el = $('#sizeInfo');
  if (el) el.textContent = `칸 크기 ${sp.lw.toFixed(1)} × ${sp.lh.toFixed(1)}mm · 한 장에 ${sp.perPage}칸`;
}

function currentSpec() {
  const st = S.settings;
  let p = PRESETS[st.presetId];
  if (!p) {
    const c = st.custom;
    p = { cols: +c.cols || 3, rows: +c.rows || 8, padX: +c.padX || 0, padY: +c.padY || 0, gap: +c.gap || 0 };
  }
  const cols = Math.max(1, Math.min(6, p.cols));
  const rows = Math.max(1, Math.min(16, p.rows));
  const padX = Math.max(0, p.padX), padY = Math.max(0, p.padY), gap = Math.max(0, p.gap);
  const lw = (210 - padX * 2 - gap * (cols - 1)) / cols;
  const lh = (297 - padY * 2 - gap * (rows - 1)) / rows;
  const scale = (st.fontScale || 100) / 100;
  const o = st.opts;
  const fMd = Math.max(2.1, Math.min(lh * 0.16, lw * 0.16, 6.2)) * scale;
  const fXs = Math.max(1.5, fMd * 0.58);
  const topH = (o.church || o.item) ? fXs * 1.5 : 0;      // 위 줄 높이
  const barH = st.showMode === 'qr' ? 0 : Math.max(2.6, Math.min(lh * 0.2, 8));
  const inside = lh - 2.4 - topH - (barH ? 0.8 : 0);      // 라벨 안쪽 남는 높이
  const qr = st.showMode === 'bar' ? 0
    : Math.max(6, Math.min(inside - barH, lw * 0.38, 44));
  return { cols, rows, padX, padY, gap, lw, lh, fMd, fXs, qr, barH, topH, perPage: cols * rows };
}

/* 라벨 하나 만들기 */
function buildLabel(member, item, spec) {
  const st = S.settings;
  const o = st.opts;
  const label = document.createElement('div');
  label.className = 'label mode-' + st.showMode + (o.border ? ' bordered' : '');
  label.style.width = '100%';
  label.style.height = spec.lh + 'mm';
  label.style.setProperty('--f-md', spec.fMd.toFixed(2) + 'mm');
  label.style.setProperty('--f-xs', spec.fXs.toFixed(2) + 'mm');

  const church = (S.church || '').trim();
  // 위 줄
  if (o.church || o.item) {
    const top = document.createElement('div');
    top.className = 'lbTop';
    if (o.church) {
      const c = document.createElement('span');
      c.className = 'lbChurch';
      c.textContent = church;
      top.appendChild(c);
    }
    if (o.item) {
      const it = document.createElement('span');
      it.className = 'lbItem';
      it.textContent = item.name;
      top.appendChild(it);
    }
    label.appendChild(top);
  }

  const body = document.createElement('div');
  body.className = 'lbBody';

  if (st.showMode !== 'bar') {
    const qbox = document.createElement('div');
    qbox.className = 'lbQr';
    qbox.style.width = spec.qr + 'mm';
    qbox.style.height = spec.qr + 'mm';
    const q = qrCodeOf(member, item);
    if (q.svg) qbox.innerHTML = q.svg;
    body.appendChild(qbox);
  }

  const info = document.createElement('div');
  info.className = 'lbInfo';
  if (o.name) {
    const n = document.createElement('div');
    n.className = 'lbName';
    n.textContent = member.name;
    info.appendChild(n);
  }
  if (o.role) {
    const r = document.createElement('div');
    r.className = 'lbRole';
    r.textContent = [member.position, member.group].filter(Boolean).join(' · ') || ' ';
    info.appendChild(r);
  }
  if (o.no) {
    const no = document.createElement('div');
    no.className = 'lbNo';
    no.textContent = member.no;
    info.appendChild(no);
  }
  body.appendChild(info);
  label.appendChild(body);

  if (st.showMode !== 'qr') {
    const barBox = document.createElement('div');
    barBox.className = 'lbBar';
    barBox.style.height = spec.barH + 'mm';
    const b = barCodeOf(member, item);
    if (b.svg) {
      const svg = b.svg;
      svg.setAttribute('preserveAspectRatio', 'none');
      svg.removeAttribute('width');
      svg.removeAttribute('height');
      svg.style.width = '100%';
      svg.style.height = '100%';
      barBox.appendChild(svg);
    }
    label.appendChild(barBox);
  }
  return label;
}

/* ─────────── 라벨 대상 고르기 ─────────── */
function fillSelect(sel, items, valueKey, labelFn, first) {
  const prev = sel.value;
  sel.innerHTML = '';
  if (first) {
    const o = document.createElement('option');
    o.value = first.value; o.textContent = first.label;
    sel.appendChild(o);
  }
  items.forEach(it => {
    const o = document.createElement('option');
    o.value = valueKey(it);
    o.textContent = labelFn(it);
    sel.appendChild(o);
  });
  if (prev && Array.from(sel.options).some(o => o.value === prev)) sel.value = prev;
}

function renderLabelSelectors() {
  const ms = S.members;
  fillSelect($('#memberPick'), ms, m => m.no, m => `${m.no} · ${m.name}${m.group ? ' (' + m.group + ')' : ''}`);
  fillSelect($('#itemPickMember'), S.items, i => i.code, i => `${i.code} ${i.name}`, { value: '__all', label: '모든 항목' });
  fillSelect($('#itemPickAll'), S.items, i => i.code, i => `${i.code} ${i.name}`);
  fillSelect($('#itemPickGroup'), S.items, i => i.code, i => `${i.code} ${i.name}`);
  const groups = Array.from(new Set(ms.map(m => m.group || '—'))).sort();
  fillSelect($('#groupPick'), groups, g => g, g => g + (g === '—' ? ' (구역 없음)' : ''));
  applyTargetUI();
}

function applyTargetUI() {
  const t = $('#targetMode').value;
  S.settings.target = t;
  $('#targetOne').hidden = t !== 'one';
  $('#targetAll').hidden = t !== 'all';
  $('#targetGroup').hidden = t !== 'group';
}

function jobsForLabels() {
  const t = $('#targetMode').value;
  const jobs = [];
  if (!S.members.length) { toast('먼저 교인 명단을 넣어 주세요', 'err'); return jobs; }
  const itemByCode = code => S.items.find(i => i.code === code);

  if (t === 'one') {
    const m = S.members.find(x => x.no === $('#memberPick').value);
    if (!m) { toast('교인을 골라 주세요', 'err'); return jobs; }
    const pick = $('#itemPickMember').value;
    const its = pick === '__all' ? S.items : [itemByCode(pick)].filter(Boolean);
    its.forEach(it => jobs.push({ member: m, item: it }));
  } else if (t === 'all') {
    const it = itemByCode($('#itemPickAll').value);
    if (!it) { toast('헌금 항목을 골라 주세요', 'err'); return jobs; }
    const scope = $('#memberScope').value;
    const ms = scope === 'filtered' ? filteredMembers() : S.members;
    ms.forEach(m => jobs.push({ member: m, item: it }));
  } else {
    const g = $('#groupPick').value;
    const it = itemByCode($('#itemPickGroup').value);
    if (!it) { toast('헌금 항목을 골라 주세요', 'err'); return jobs; }
    S.members.filter(m => (m.group || '—') === g).forEach(m => jobs.push({ member: m, item: it }));
  }
  return jobs;
}

/* ─────────── 미리보기 ─────────── */
let previewJobs = [];

function paginate(n, per) {
  const pages = [];
  for (let i = 0; i < n; i += per) pages.push([i, Math.min(i + per, n)]);
  return pages;
}

function renderPreview() {
  const jobs = jobsForLabels();
  if (!jobs.length) return;
  if (jobs.length > 1500) { toast('한 번에 1,500칸까지만 미리 볼 수 있습니다', 'err'); return; }
  previewJobs = jobs;
  const spec = currentSpec();
  const scroller = $('#previewScroller');
  scroller.innerHTML = '';
  const pages = paginate(jobs.length, spec.perPage);

  pages.forEach(range => {
    const wrap = document.createElement('div');
    wrap.className = 'pvWrap';
    const page = document.createElement('div');
    page.className = 'pvPage';
    const inner = document.createElement('div');
    inner.className = 'pInner';
    inner.style.padding = `${spec.padY}mm ${spec.padX}mm`;
    inner.style.gap = `${spec.gap}mm`;
    inner.style.gridTemplateColumns = `repeat(${spec.cols}, 1fr)`;
    inner.style.gridAutoRows = `${spec.lh}mm`;
    for (let i = range[0]; i < range[1]; i++) {
      inner.appendChild(buildLabel(jobs[i].member, jobs[i].item, spec));
    }
    page.appendChild(inner);
    wrap.appendChild(page);
    scroller.appendChild(wrap);
  });

  $('#previewCard').hidden = false;
  $('#pageInfo').textContent = pages.length + '쪽';
  $('#labelCount').textContent = jobs.length + '칸';
  scalePreview();

  // 스크롤해서 보여 주기
  setTimeout(() => { const c = $('#previewCard'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60);
}

let previewTimer = null;
function schedulePreview() {
  if ($('#previewCard').hidden) return;
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => { try { renderPreview(); } catch (e) { } }, 260);
}

function scalePreview() {
  const scroller = $('#previewScroller');
  if (!scroller) return;
  const avail = Math.max(120, scroller.clientWidth - 20);
  const pageW = 210 * 96 / 25.4;
  const pageH = 297 * 96 / 25.4;
  const s = Math.min(1, avail / pageW);
  $$('.pvWrap', scroller).forEach(w => {
    w.style.width = (pageW * s) + 'px';
    w.style.height = (pageH * s) + 'px';
    const p = w.firstElementChild;
    if (p) { p.style.transform = `scale(${s})`; p.style.transformOrigin = 'top left'; }
  });
}

/* ─────────── 인쇄 ─────────── */
function printLabels() {
  const jobs = jobsForLabels();
  if (!jobs.length) return;
  if (jobs.length > 3000) { toast('한 번에 3,000칸까지 인쇄할 수 있습니다', 'err'); return; }
  const spec = currentSpec();
  const root = $('#printRoot');
  root.innerHTML = '';
  const pages = paginate(jobs.length, spec.perPage);
  pages.forEach(range => {
    const page = document.createElement('div');
    page.className = 'page';
    const inner = document.createElement('div');
    inner.className = 'pInner';
    inner.style.padding = `${spec.padY}mm ${spec.padX}mm`;
    inner.style.gap = `${spec.gap}mm`;
    inner.style.gridTemplateColumns = `repeat(${spec.cols}, 1fr)`;
    inner.style.gridAutoRows = `${spec.lh}mm`;
    for (let i = range[0]; i < range[1]; i++) inner.appendChild(buildLabel(jobs[i].member, jobs[i].item, spec));
    page.appendChild(inner);
    root.appendChild(page);
  });
  $('#labelCount').textContent = jobs.length + '칸';
  setTimeout(() => window.print(), 120);
}

/* ─────────── 스캔: 코드 해석 ─────────── */
function findMember(noOrName) {
  const t = String(noOrName || '').trim();
  if (!t) return null;
  const n = digits(t);
  let m = null;
  if (n) {
    const p = pad4(parseInt(n, 10));
    m = S.members.find(x => x.no === p) || null;
  }
  if (!m) m = S.members.find(x => x.name === t) || S.members.find(x => x.name.replace(/\s/g, '') === t.replace(/\s/g, '')) || null;
  return m;
}

function findItem(codeOrName) {
  const t = String(codeOrName || '').trim();
  if (!t) return null;
  const n = digits(t);
  let it = null;
  if (n) it = S.items.find(i => i.code === pad2(n)) || null;
  if (!it) it = S.items.find(i => i.name === t) || S.items.find(i => i.name.indexOf(t) >= 0 && t.length >= 2) || null;
  return it;
}

function pad2(n) { return String(n).padStart(2, '0'); }

/**
 * 라벨 코드 해석
 *  QR  : 이름|항목|교인번호
 *  1D  : 교인번호-항목코드  (0001-01)
 *  그 밖에 교인번호만, 이름만 와도 최대한 맞춘다.
 */
function parseCode(text) {
  const raw = String(text || '').replace(/\s+/g, ' ').trim();
  if (!raw) return null;
  let member = null, item = null;

  if (raw.indexOf('|') >= 0) {
    const parts = raw.split('|').map(p => p.trim()).filter(p => p !== '');
    // 교인번호: 마지막의 숫자 조각
    const noPart = parts.slice().reverse().find(p => /^\d{2,6}$/.test(p));
    if (noPart) member = findMember(noPart);
    if (!member) {
      const nm = parts.find(p => !/^\d+$/.test(p) && !findItem(p));
      if (nm) member = findMember(nm);
    }
    const itPart = parts.find(p => findItem(p) && p !== (member && member.name));
    if (itPart) item = findItem(itPart);
    if (!item && parts.length >= 2) {
      const cand = parts.filter(p => p !== noPart && p !== (member && member.name));
      if (cand.length) item = findItem(cand[0]);
    }
  } else {
    const m1 = raw.match(/^(\d{2,6})\s*[-_/ ]\s*(\d{1,3})$/);
    if (m1) {
      member = findMember(m1[1]);
      item = findItem(m1[2]);
    } else if (/^\d{2,6}$/.test(raw)) {
      member = findMember(raw);
    } else {
      member = findMember(raw);
    }
  }

  if (!member && !item) return null;
  const noGuess = raw.indexOf('|') >= 0
    ? (raw.split('|').map(p => p.trim()).reverse().find(p => /^\d{2,6}$/.test(p)) || '')
    : (raw.match(/^(\d{2,6})/) ? raw.match(/^(\d{2,6})/)[1] : '');
  return { member, item, raw, noGuess };
}

/* ─────────── 스캔 결과 처리 ─────────── */
let current = null;
let lastScan = { text: '', at: 0 };
let amtDigits = '';

function existsToday(memberNo, itemCode, date) {
  return S.entries.some(e => e.date === date && e.memberNo === memberNo && e.itemCode === itemCode);
}

function handleCode(text, format) {
  const now = Date.now();
  if (text === lastScan.text && now - lastScan.at < 4000) return; // 카메라 연속 인식 방지
  lastScan = { text, at: now };

  const parsed = parseCode(text);
  if (!parsed) {
    beep('warn');
    toast('이 라벨을 명단에서 찾지 못했습니다: ' + text, 'err');
    return;
  }
  const { member, item } = parsed;
  if (!member) {
    beep('warn');
    const no = parsed.noGuess ? pad4(parsed.noGuess) : '';
    toast(no
      ? '교인번호 ' + no + '이(가) 명단에 없습니다. 명단 탭에서 번호를 확인해 주세요'
      : '교인을 찾지 못했습니다 (' + text + ')', 'err');
    setScanStatus('명단에 없음', 'err');
    return;
  }
  if (amtDigits && amtDigits !== '') {
    // 입력 중인 금액 보호
    beep('warn');
    toast('먼저 입력 중인 금액을 추가해 주세요', 'err');
    return;
  }

  // 항목을 못 찾았으면 비워 두고 결과 카드에서 고르게 한다
  const it = item || (S.items.length === 1 ? S.items[0] : null);
  current = {
    member, item: it, raw: text, format: format || '',
    needItem: !it,
    dupDay: it ? existsToday(member.no, it.code, $('#entryDate').value || todayStr()) : false
  };
  renderScanResult();
  beep(current.dupDay ? 'warn' : 'ok');
  if (navigator.vibrate) { try { navigator.vibrate(current.dupDay ? [60, 50, 60] : 45); } catch (e) { } }
}

function renderScanResult() {
  const box = $('#scanResult');
  if (!current) {
    box.className = 'scanResult empty';
    box.innerHTML = '<p class="muted">아직 인식된 라벨이 없습니다.<br>라벨을 스캔하면 교인과 헌금 항목이 자동으로 나타납니다.</p>';
    $('#amountBox').hidden = true;
    amtDigits = '';
    const inp = $('#amountInput'); if (inp) { inp.value = ''; inp.dataset.raw = ''; }
    return;
  }
  const m = current.member, it = current.item;
  box.className = 'scanResult';
  box.innerHTML = `
    <div class="who">
      <span class="no">${esc(m.no)}</span>
      <div style="min-width:0">
        <b>${esc(m.name)}</b>
        <span class="role">${esc([m.position, m.group].filter(Boolean).join(' · ') || '')}</span>
      </div>
    </div>
    <div class="what">
      ${it ? `<span class="item">${esc(it.name)}</span>` : '<span class="item" style="background:#fff6e8;color:#b4551b;border-color:#f3dfb8">항목 확인</span>'}
      <span class="code">${esc(current.raw)}</span>
    </div>
    ${current.needItem ? `<label class="field block"><span>라벨의 항목을 명단에서 찾지 못했습니다 — 골라 주세요</span>
        <select id="scanItemPick">${S.items.map(x => `<option value="${esc(x.code)}">${esc(x.code)} ${esc(x.name)}</option>`).join('')}</select></label>` : ''}
    ${current.dupDay ? `<div class="dup">⚠️ ${esc($('#entryDate').value || todayStr())}에 같은 교인·같은 항목이 이미 있습니다. 중복이면 추가하지 마세요.</div>` : ''}`;
  $('#amountBox').hidden = false;
  setAmount('');
  setTimeout(() => { if (window.innerWidth > 720) $('#amountInput').focus(); }, 80);
}

function setAmount(d) {
  amtDigits = digits(d).replace(/^0+(?=\d)/, '').slice(0, 12);
  const inp = $('#amountInput');
  inp.value = amtDigits ? won(amtDigits) : '';
  inp.dataset.raw = amtDigits;
}

function readAmount() {
  const inp = $('#amountInput');
  return parseInt(digits(inp.value), 10) || 0;
}

function addEntry() {
  if (!current) { toast('먼저 라벨을 스캔해 주세요', 'err'); return; }
  const amount = readAmount();
  if (!amount) { toast('금액을 입력해 주세요', 'err'); $('#amountInput').focus(); return; }
  const date = $('#entryDate').value || todayStr();
  const service = $('#entryService').value;
  const memo = $('#scanMemo').value.trim();
  const m = current.member;
  let it = current.item;
  if (!it) {
    const pick = $('#scanItemPick');
    it = pick ? S.items.find(x => x.code === pick.value) : null;
    if (!it) { toast('헌금 항목을 골라 주세요', 'err'); return; }
  }
  S.entries.push({
    id: uid(),
    date, service,
    memberNo: m.no, name: m.name, position: m.position || '', group: m.group || '',
    itemCode: it.code, itemName: it.name,
    amount, memo,
    raw: current.raw,
    ts: Date.now()
  });
  save();
  renderEntries(); updateExportCount();
  toast(`${m.name} · ${it.name} ${won(amount)}원 추가`, 'ok');
  current = null;
  renderScanResult();
  $('#scanMemo').value = '';
  lastScan = { text: lastScan.text, at: Date.now() };
  $('#usbInput').focus();
}

/* ─────────── 집계 목록 ─────────── */
function entriesOf(date) {
  return S.entries
    .filter(e => e.date === date)
    .sort((a, b) => (b.ts || 0) - (a.ts || 0));
}

function renderEntries() {
  const date = $('#entryDate').value || todayStr();
  const list = entriesOf(date);
  $('#todayCount').textContent = list.length + '건';
  const total = list.reduce((s, e) => s + (+e.amount || 0), 0);
  const byItem = {};
  list.forEach(e => { byItem[e.itemName] = (byItem[e.itemName] || 0) + (+e.amount || 0); });

  const chips = Object.keys(byItem).map(k => `<span class="chip">${esc(k)} <b>${won(byItem[k])}</b></span>`).join('');
  $('#todaySummary').innerHTML = (chips || '') + `<span class="chip total">합계 <b>${won(total)}원</b></span>`;

  if (!list.length) {
    $('#entryList').innerHTML = '<p class="emptyNote">이 날짜에 기록이 없습니다.</p>';
    return;
  }
  $('#entryList').innerHTML = list.map(e => `
    <div class="entryRow" data-id="${e.id}">
      <span class="eNo">${esc(e.memberNo)}</span>
      <div class="eName">${esc(e.name)}<small>${esc([e.service, e.memo].filter(Boolean).join(' · '))}</small></div>
      <span class="eItem">${esc(e.itemName)}</span>
      <span class="eAmt">${won(e.amount)}</span>
      <button class="del" type="button" data-act="del" title="삭제">✕</button>
    </div>`).join('');
}

function editEntry(id) {
  const e = S.entries.find(x => x.id === id);
  if (!e) return;
  openModal({
    title: '기록 수정',
    body: `
      <div class="mSum"><b>${esc(e.name)}</b> · ${esc(e.itemName)} · ${esc(e.date)}</div>
      <label class="field block"><span>금액</span><input id="eAmt" type="text" inputmode="numeric" value="${won(e.amount)}"></label>
      <label class="field block"><span>예배</span>
        <select id="eSvc">${['주일1부', '주일2부', '주일3부', '수요예배', '새벽기도', '금요기도', '기타'].map(s => `<option${s === e.service ? ' selected' : ''}>${s}</option>`).join('')}</select>
      </label>
      <label class="field block"><span>적요</span><input id="eMemo" type="text" maxlength="40" value="${esc(e.memo || '')}"></label>`,
    actions: [
      { label: '취소', cls: 'ghost' },
      {
        label: '저장', cls: 'primary', onClick: () => {
          const a = parseInt(digits($('#eAmt').value), 10) || 0;
          if (!a) { toast('금액을 입력해 주세요', 'err'); return; }
          e.amount = a;
          e.service = $('#eSvc').value;
          e.memo = $('#eMemo').value.trim();
          save(); renderEntries(); updateExportCount();
          closeModal();
          toast('수정했습니다', 'ok');
        }
      }
    ]
  });
}

/* ─────────── 내보내기: 열 구성 ─────────── */
function renderColEditor() {
  const cols = S.settings.dimode.cols;
  const list = $('#colList');
  list.innerHTML = cols.map((c, i) => `
    <div class="colRow" data-i="${i}">
      <input type="checkbox" data-act="on" ${c.on ? 'checked' : ''} aria-label="${esc(c.label)} 사용">
      <span class="ckey">${esc(c.key)}</span>
      <input type="text" data-act="label" value="${esc(c.label)}" maxlength="14">
      <button class="cbtn" type="button" data-act="up" ${i === 0 ? 'disabled' : ''}>↑</button>
      <button class="cbtn" type="button" data-act="dn" ${i === cols.length - 1 ? 'disabled' : ''}>↓</button>
    </div>`).join('');
  $('#colStat').textContent = cols.filter(c => c.on).length + '열 사용';
}

function renderPresetSelect() {
  const sel = $('#dimodePreset');
  const ps = S.settings.dimode.presets;
  sel.innerHTML = '<option value="">저장된 프리셋…</option>' +
    ps.map((p, i) => `<option value="${i}">${esc(p.name)}</option>`).join('');
}

function exportRows(entries, cols) {
  const on = cols.filter(c => c.on);
  return entries.map(e => on.map(c => {
    switch (c.key) {
      case 'date': return e.date;
      case 'no': return e.memberNo;
      case 'name': return e.name;
      case 'position': return e.position || '';
      case 'group': return e.group || '';
      case 'item': return e.itemName;
      case 'amount': return +e.amount || 0;
      case 'memo': return e.memo || '';
      case 'service': return e.service || '';
      default: return '';
    }
  }));
}

function exportRangeEntries() {
  const from = $('#expFrom').value || '0000-01-01';
  const to = $('#expTo').value || '9999-12-31';
  return S.entries
    .filter(e => e.date >= from && e.date <= to)
    .sort((a, b) => (a.date + (a.memberNo || '')).localeCompare(b.date + (b.memberNo || '')));
}

function updateExportCount() {
  const n = exportRangeEntries().length;
  $('#expCount').textContent = n ? `${n}건 내보낼 수 있습니다` : '아직 내보낼 기록이 없습니다';
}

function buildExcel() {
  const entries = exportRangeEntries();
  if (!entries.length) { toast('해당 기간에 기록이 없습니다', 'err'); return; }
  const cols = S.settings.dimode.cols;
  const on = cols.filter(c => c.on);
  if (!on.length) { toast('내보낼 열을 하나 이상 골라 주세요', 'err'); return; }

  const aoa = [on.map(c => c.label || c.key)];
  exportRows(entries, cols).forEach(r => aoa.push(r));

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = on.map(c => ({ wch: c.key === 'amount' ? 12 : (c.key === 'memo' ? 22 : (c.key === 'date' ? 12 : 12)) }));
  // 금액 열 숫자 서식
  const amtIdx = on.findIndex(c => c.key === 'amount');
  if (amtIdx >= 0) {
    for (let r = 1; r < aoa.length; r++) {
      const addr = XLSX.utils.encode_cell({ r, c: amtIdx });
      const cell = ws[addr];
      if (cell && typeof cell.v === 'number') cell.z = '#,##0';
    }
  }
  ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: aoa.length - 1, c: on.length - 1 } }) };

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '헌금내역');

  if ($('#optSummarySheet').checked) {
    const byItem = {}, bySvc = {};
    entries.forEach(e => {
      byItem[e.itemName] = (byItem[e.itemName] || 0) + (+e.amount || 0);
      bySvc[e.service || '기타'] = (bySvc[e.service || '기타'] || 0) + (+e.amount || 0);
    });
    const s1 = [['헌금종류', '금액']].concat(Object.keys(byItem).map(k => [k, byItem[k]]));
    s1.push(['합계', entries.reduce((s, e) => s + (+e.amount || 0), 0)]);
    s1.push([], ['예배', '금액']);
    Object.keys(bySvc).forEach(k => s1.push([k, bySvc[k]]));
    const ws2 = XLSX.utils.aoa_to_sheet(s1);
    ws2['!cols'] = [{ wch: 16 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(wb, ws2, '집계');
  }

  const from = $('#expFrom').value || 'all';
  const to = $('#expTo').value || todayStr();
  XLSX.writeFile(wb, `디모데헌금_${from}_${to}.xlsx`);
  toast(`${entries.length}건 엑셀을 만들었습니다`, 'ok');
}

/* 금전출납부 CSV */
function buildCsv() {
  const entries = exportRangeEntries();
  if (!entries.length) { toast('해당 기간에 기록이 없습니다', 'err'); return; }
  const rows = [['일자', '적요', '수입', '지출', '비고', '헌금종류', '성명', '교인번호']];
  entries.forEach(e => {
    rows.push([
      e.date,
      `${e.itemName} ${e.name}${e.service ? ' (' + e.service + ')' : ''}`,
      e.amount, 0,
      e.memo || '',
      e.itemName, e.name, e.memberNo
    ]);
  });
  const total = entries.reduce((s, e) => s + (+e.amount || 0), 0);
  rows.push(['', '합계', total, 0, '', '', '', '']);
  const csv = '\ufeff' + rows.map(r => r.map(v => {
    const s = String(v == null ? '' : v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }).join(',')).join('\r\n');
  saveBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `헌금출납_${$('#expFrom').value || 'all'}_${$('#expTo').value || todayStr()}.csv`);
  toast('CSV를 내려받았습니다', 'ok');
}

function buildJson() {
  const entries = exportRangeEntries();
  if (!entries.length) { toast('해당 기간에 기록이 없습니다', 'err'); return; }
  const data = { church: S.church, from: $('#expFrom').value, to: $('#expTo').value, entries };
  saveBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `헌금_${$('#expFrom').value || 'all'}_${$('#expTo').value || todayStr()}.json`);
  toast('JSON을 내려받았습니다', 'ok');
}

/* 집계표 인쇄 */
function printReport() {
  const entries = exportRangeEntries();
  if (!entries.length) { toast('해당 기간에 기록이 없습니다', 'err'); return; }
  const from = $('#expFrom').value || (entries[0] && entries[0].date) || '';
  const to = $('#expTo').value || todayStr();
  const total = entries.reduce((s, e) => s + (+e.amount || 0), 0);

  const byItem = {}, bySvc = {}, byDate = {};
  entries.forEach(e => {
    byItem[e.itemName] = (byItem[e.itemName] || 0) + (+e.amount || 0);
    bySvc[e.service || '기타'] = (bySvc[e.service || '기타'] || 0) + (+e.amount || 0);
    byDate[e.date] = (byDate[e.date] || 0) + (+e.amount || 0);
  });

  const itemRows = Object.keys(byItem).map(k => `<tr><td>${esc(k)}</td><td class="num">${won(byItem[k])}</td></tr>`).join('');
  const svcRows = Object.keys(bySvc).map(k => `<tr><td>${esc(k)}</td><td class="num">${won(bySvc[k])}</td></tr>`).join('');
  const dateRows = Object.keys(byDate).sort().map(k => `<tr><td class="c">${esc(k)}</td><td class="num">${won(byDate[k])}</td></tr>`).join('');

  const detailRows = entries.map((e, i) => `<tr><td class="c">${i + 1}</td><td class="c">${esc(e.date)}</td><td class="c">${esc(e.service || '')}</td><td class="c">${esc(e.memberNo)}</td><td>${esc(e.name)}</td><td class="c">${esc(e.itemName)}</td><td class="num">${won(e.amount)}</td><td>${esc(e.memo || '')}</td></tr>`);

  const PER = 22;
  const detailPages = [];
  for (let i = 0; i < detailRows.length; i += PER) {
    const chunk = detailRows.slice(i, i + PER).join('');
    const last = i + PER >= detailRows.length;
    detailPages.push(`
      <div class="page report">
        <div class="reportPage">
          <h1>${esc(S.church || '')} 헌금 명세</h1>
          <p class="rsub">기간 ${esc(from)} ~ ${esc(to)} · ${entries.length}건 · ${i + 1}–${Math.min(i + PER, detailRows.length)}번째</p>
          <table><thead><tr><th>#</th><th>날짜</th><th>예배</th><th>교인번호</th><th>성명</th><th>종류</th><th>금액</th><th>적요</th></tr></thead>
            <tbody>${chunk}${last ? `<tr class="total"><td colspan="6" class="c">합계</td><td class="num">${won(total)}</td><td></td></tr>` : ''}</tbody></table>
          ${last ? '<div class="signLine"><span>담당 ___________</span><span>확인 ___________</span></div>' : ''}
        </div>
      </div>`);
  }

  const root = $('#printRoot');
  root.innerHTML = `
    <div class="page report">
      <div class="reportPage">
        <h1>${esc(S.church || '')} 헌금 집계표</h1>
        <p class="rsub">기간 ${esc(from)} ~ ${esc(to)} · ${entries.length}건 · 총 ${won(total)}원 · 출력 ${todayStr()}</p>
        <table><thead><tr><th style="width:40%">헌금 종류</th><th>금액</th></tr></thead>
          <tbody>${itemRows}<tr class="total"><td>합계</td><td class="num">${won(total)}</td></tr></tbody></table>
        <table><thead><tr><th style="width:40%">예배</th><th>금액</th></tr></thead>
          <tbody>${svcRows || '<tr><td colspan="2" class="c">—</td></tr>'}</tbody></table>
        <table><thead><tr><th style="width:40%">날짜</th><th>금액</th></tr></thead>
          <tbody>${dateRows}</tbody></table>
      </div>
    </div>` + detailPages.join('');
  setTimeout(() => window.print(), 120);
}

/* ─────────── 백업/복원 ─────────── */
function backupAll() {
  const data = { app: 'deoksin-barcode', exportedAt: new Date().toISOString(), state: S };
  saveBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `덕신교회헌금백업_${todayStr()}.json`);
  toast('백업 파일을 저장했습니다', 'ok');
}

async function restoreAll(file) {
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    const st = data.state || data;
    if (!st || (!Array.isArray(st.members) && !Array.isArray(st.entries))) {
      toast('백업 파일이 아닙니다', 'err'); return;
    }
    const nm = (st.members || []).length, ne = (st.entries || []).length;
    openModal({
      title: '백업 되살리기',
      body: `<div class="mSum">교인 <b>${nm}명</b> · 집계 <b>${ne}건</b> · 교회 <b>${esc(st.church || '—')}</b><br>지금 앱에 있는 자료를 이 백업으로 <b>바꿉니다</b>.</div>`,
      actions: [
        { label: '취소', cls: 'ghost' },
        {
          label: '되살리기', cls: 'primary', onClick: () => {
            S = normalizeState(st);
            applySettingsToUI(); save(true); renderAll();
            closeModal(); toast('백업을 되살렸습니다', 'ok');
          }
        }
      ]
    });
  } catch (e) {
    toast('되살리지 못했습니다: ' + (e.message || e), 'err');
  }
}

/* ─────────── 설정 반영 ─────────── */
function applySettingsToUI() {
  const st = S.settings;
  $('#churchName').value = S.church || '';
  $('#churchNameSetting').value = S.church || '';
  $('#brandTitle').textContent = (S.church || '덕신교회') + ' 헌금 바코드';

  $$('#showMode button').forEach(b => b.classList.toggle('on', b.dataset.mode === st.showMode));
  $('#preset').value = PRESETS[st.presetId] ? st.presetId : 'custom';
  $('#customGrid').hidden = !!PRESETS[st.presetId];
  $('#cols').value = st.custom.cols;
  $('#rows').value = st.custom.rows;
  $('#padX').value = st.custom.padX;
  $('#padY').value = st.custom.padY;
  $('#gap').value = st.custom.gap;
  $('#fontScale').value = st.fontScale;
  $('#fontVal').textContent = st.fontScale + '%';
  updateSizeInfo();

  $('#optName').checked = !!st.opts.name;
  $('#optRole').checked = !!st.opts.role;
  $('#optNo').checked = !!st.opts.no;
  $('#optItem').checked = !!st.opts.item;
  $('#optChurch').checked = !!st.opts.church;
  $('#optBorder').checked = !!st.opts.border;
  $('#chkSound').checked = !!st.sound;

  $('#targetMode').value = st.target || 'one';
  $('#entryService').value = st.lastService || '주일1부';
  $('#entryDate').value = $('#entryDate').value || todayStr();
  renderColEditor();
  renderPresetSelect();
}

function renderAll() {
  $('#noMemberHint').hidden = S.members.length > 0;
  renderMembers(); renderItems(); renderLabelSelectors();
  renderEntries(); renderColEditor(); renderPresetSelect(); updateExportCount();
  $('#storageInfo').textContent = storageSummary();
}

function storageSummary() {
  const last = S.savedAt ? new Date(S.savedAt) : null;
  const t = last ? `${String(last.getHours()).padStart(2, '0')}:${String(last.getMinutes()).padStart(2, '0')}` : '—';
  return `교인 ${S.members.length}명 · 집계 ${S.entries.length}건 · 마지막 저장 ${t}`;
}

/* ─────────── 카메라·스캔 ─────────── */
let camStream = null, zxingControls = null, zxingReader = null, detectTimer = null, detector = null;
let scanBusy = false;

function setScanStatus(text, kind) {
  const el = $('#scanStatus');
  el.textContent = text;
  el.className = 'pill' + (kind ? ' ' + kind : '');
}

async function startCamera() {
  const video = $('#cam');
  const wrap = $('#camWrap');
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    toast('이 브라우저에서는 카메라를 쓸 수 없습니다. 사진으로 읽기를 이용해 주세요', 'err');
    return;
  }
  try {
    camStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
      audio: false
    });
  } catch (e) {
    console.warn(e);
    const msg = (e && e.name === 'NotAllowedError') ? '카메라 권한이 거부되었습니다. 브라우저 설정에서 허용해 주세요'
      : (e && e.name === 'NotFoundError') ? '카메라를 찾지 못했습니다'
        : '카메라를 열지 못했습니다';
    toast(msg, 'err');
    setScanStatus('카메라 오류', 'err');
    return;
  }
  video.srcObject = camStream;
  try { await video.play(); } catch (e) { }
  wrap.classList.add('on');
  $('#btnCamStop').hidden = false;
  setScanStatus('스캔 중', 'live');

  const formats = ['qr_code', 'code_128', 'code_39', 'ean_13', 'itf', 'codabar'];
  if ('BarcodeDetector' in window) {
    try {
      const supported = await window.BarcodeDetector.getSupportedFormats();
      const use = formats.filter(f => supported.indexOf(f) >= 0);
      if (use.length) {
        detector = new window.BarcodeDetector({ formats: use });
        detectLoop();
        return;
      }
    } catch (e) { console.warn('BarcodeDetector 사용 불가', e); }
  }
  // ZXing 폴백
  try {
    const hints = new Map();
    const Z = window.ZXing;
    hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [
      Z.BarcodeFormat.QR_CODE, Z.BarcodeFormat.CODE_128, Z.BarcodeFormat.CODE_39,
      Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.ITF
    ]);
    hints.set(Z.DecodeHintType.TRY_HARDER, true);
    zxingReader = new Z.BrowserMultiFormatReader(hints, 250);
    zxingControls = zxingReader.decodeFromVideoElement(video, (result, err) => {
      if (result) handleCode(result.getText(), String(result.getBarcodeFormat()));
    });
    startCamFallback();
  } catch (e) {
    console.warn('ZXing 시작 실패', e);
    toast('스캔 엔진을 시작하지 못했습니다. 사진으로 읽기를 이용해 주세요', 'err');
  }
}

function detectLoop() {
  const video = $('#cam');
  const loop = async () => {
    if (!camStream) return;
    if (!scanBusy && video.readyState >= 2 && detector) {
      scanBusy = true;
      try {
        const results = await detector.detect(video);
        if (results && results.length) {
          const r = results[0];
          handleCode(r.rawValue, r.format);
        }
      } catch (e) { /* 프레임 오류 무시 */ }
      scanBusy = false;
    }
    detectTimer = setTimeout(loop, 220);
  };
  loop();
}

/* ZXing 영상 인식이 놓칠 때를 대비한 보조 스캔 (1.2초마다 한 장씩) */
let camFallback = null;

function startCamFallback() {
  stopCamFallback();
  const tick = async () => {
    if (!camStream) return;
    const video = $('#cam');
    try {
      if (video.readyState >= 2 && video.videoWidth) {
        const w = Math.min(960, video.videoWidth);
        const h = Math.round(w * video.videoHeight / video.videoWidth);
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        cv.getContext('2d').drawImage(video, 0, 0, w, h);
        let r = await zxingTryUrl(cv.toDataURL('image/jpeg', 0.85), false);
        if (!r) {
          const half = document.createElement('canvas');
          half.width = Math.round(w / 2); half.height = Math.round(h / 2);
          half.getContext('2d').drawImage(video, 0, 0, half.width, half.height);
          r = await zxingTryUrl(half.toDataURL('image/jpeg', 0.85), false);
        }
        if (r) handleCode(r.getText(), String(r.getBarcodeFormat()));
      }
    } catch (e) { /* 프레임 오류 무시 */ }
    camFallback = setTimeout(tick, 1200);
  };
  camFallback = setTimeout(tick, 700);
}

function stopCamFallback() {
  clearTimeout(camFallback);
  camFallback = null;
}

function stopCamera() {
  clearTimeout(detectTimer); detectTimer = null;
  stopCamFallback();
  try { if (zxingControls && zxingControls.stop) zxingControls.stop(); } catch (e) { }
  try { if (zxingReader && zxingReader.reset) zxingReader.reset(); } catch (e) { }
  zxingControls = null; zxingReader = null; detector = null;
  if (camStream) { camStream.getTracks().forEach(t => t.stop()); camStream = null; }
  const v = $('#cam'); try { v.pause(); } catch (e) { } v.srcObject = null;
  $('#camWrap').classList.remove('on');
  $('#btnCamStop').hidden = true;
  setScanStatus('대기');
}

/* 이미지 -> 캔버스 변형(축소·확대·이진화) 데이터 URL
   ZXing은 사진 한 장을 그대로 못 읽는 경우가 있어 여러 판본으로 시도한다. */
function imageVariantUrl(img, scale, bin) {
  const w0 = img.naturalWidth || img.width, h0 = img.naturalHeight || img.height;
  const cap = 1600;
  let sc = scale;
  if (Math.max(w0, h0) * sc > cap) sc = cap / Math.max(w0, h0);
  const w = Math.max(1, Math.round(w0 * sc)), h = Math.max(1, Math.round(h0 * sc));
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, w, h);
  if (bin) {
    const d = g.getImageData(0, 0, w, h), p = d.data;
    for (let i = 0; i < p.length; i += 4) {
      const v = (p[i] * 0.299 + p[i + 1] * 0.587 + p[i + 2] * 0.114) < 150 ? 0 : 255;
      p[i] = p[i + 1] = p[i + 2] = v;
    }
    g.putImageData(d, 0, 0);
  }
  return cv.toDataURL('image/png');
}

function loadImageEl(src) {
  return new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = src;
  });
}

function zxingHints(single) {
  const Z = window.ZXing;
  const h = new Map();
  h.set(Z.DecodeHintType.POSSIBLE_FORMATS, single
    ? [Z.BarcodeFormat.CODE_128]
    : [Z.BarcodeFormat.QR_CODE, Z.BarcodeFormat.CODE_128, Z.BarcodeFormat.CODE_39,
       Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.ITF, Z.BarcodeFormat.CODABAR]);
  h.set(Z.DecodeHintType.TRY_HARDER, true);
  return h;
}

async function zxingTryUrl(url, single) {
  const Z = window.ZXing;
  const reader = new Z.BrowserMultiFormatReader(zxingHints(single));
  try {
    const r = await reader.decodeFromImageUrl(url);
    try { reader.reset(); } catch (e) { }
    return r || null;
  } catch (e) {
    try { reader.reset(); } catch (e2) { }
    return null;
  }
}

/* 사진·화면 한 장을 여러 방법으로 읽기 */
async function decodeImageDeep(img) {
  const w = img.naturalWidth || img.width;
  const small = Math.max(w, img.naturalHeight || img.height) < 900;
  const urls = [];
  try { urls.push(img.src); } catch (e) { }
  urls.push(imageVariantUrl(img, small ? 2 : 0.5, false));  // 절반(또는 작은 사진 2배)
  urls.push(imageVariantUrl(img, small ? 2 : 0.5, true));   // 위 판본 이진화
  urls.push(imageVariantUrl(img, 1, true));                 // 원본 크기 이진화
  urls.push(imageVariantUrl(img, 1.5, false));              // 살짝 확대

  for (const u of urls) {
    let r = await zxingTryUrl(u, false);
    if (r) return r;
  }
  // 1D만 집중해서 한 번 더 (큐알이 섞여 있을 때)
  for (const u of urls.slice(0, 3)) {
    let r = await zxingTryUrl(u, true);
    if (r) return r;
  }
  return null;
}

async function decodePhoto(file) {
  setScanStatus('사진 읽는 중');
  let text = null, fmt = '';

  // 1) BarcodeDetector (안드로이드 크롬 등)
  if ('BarcodeDetector' in window) {
    try {
      const bmp = await createImageBitmap(file);
      const det = new window.BarcodeDetector({ formats: ['qr_code', 'code_128', 'code_39', 'ean_13', 'itf', 'codabar'] });
      const res = await det.detect(bmp);
      if (res && res.length) { text = res[0].rawValue; fmt = res[0].format; }
    } catch (e) { /* 다음 방법 */ }
  }

  // 2) ZXing — 여러 판본으로 시도
  let objUrl = null;
  if (!text) {
    try {
      objUrl = URL.createObjectURL(file);
      const img = await loadImageEl(objUrl);
      const result = await decodeImageDeep(img);
      if (result) { text = result.getText(); fmt = String(result.getBarcodeFormat()); }
    } catch (e) { console.warn(e); } finally {
      if (objUrl) setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
    }
  }

  if (!text) {
    setScanStatus('인식 실패', 'err');
    toast('사진에서 바코드를 찾지 못했습니다. 밝게, 라벨을 크게 찍어 주세요', 'err');
    return;
  }
  setScanStatus('스캔 중', 'live');
  lastScan = { text: '', at: 0 };
  handleCode(text, fmt);
}

/* ─────────── 이벤트 연결 ─────────── */
function bind() {
  $('#tabbar').addEventListener('click', e => {
    const b = e.target.closest('button[data-go]');
    if (b) goTab(b.dataset.go);
  });

  // 스캔
  $('#btnCamStart').addEventListener('click', startCamera);
  $('#btnCamStop').addEventListener('click', stopCamera);
  $('#btnPhoto').addEventListener('click', () => $('#photoFile').click());
  $('#photoFile').addEventListener('change', e => {
    const f = e.target.files && e.target.files[0];
    if (f) decodePhoto(f);
    e.target.value = '';
  });
  $('#btnUsbGo').addEventListener('click', () => { const v = $('#usbInput').value.trim(); if (v) { handleCode(v, 'USB'); $('#usbInput').value = ''; } });
  $('#usbInput').addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const v = e.target.value.trim();
      if (v) { handleCode(v, 'USB'); e.target.value = ''; }
    }
  });
  $('#chkSound').addEventListener('change', e => { S.settings.sound = e.target.checked; save(); });
  $('#amountInput').addEventListener('input', e => {
    const d = digits(e.target.value);
    e.target.value = d ? won(d) : '';
  });
  $$('.quickRow [data-amt]').forEach(b => b.addEventListener('click', () => setAmount(b.dataset.amt)));
  $('#keypad').addEventListener('click', e => {
    const b = e.target.closest('button[data-key]');
    if (!b) return;
    const k = b.dataset.key;
    if (k === 'back') setAmount(amtDigits.slice(0, -1));
    else setAmount((amtDigits + k).slice(0, 12));
  });
  $('#btnAddEntry').addEventListener('click', addEntry);
  $('#scanMemo').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addEntry(); } });
  $('#entryDate').addEventListener('change', () => { renderEntries(); if (current) current.dupDay = existsToday(current.member.no, current.item.code, $('#entryDate').value); renderScanResult(); });
  $('#entryService').addEventListener('change', e => { S.settings.lastService = e.target.value; save(); });
  $('#btnClearToday').addEventListener('click', () => {
    const d = $('#entryDate').value;
    const n = entriesOf(d).length;
    if (!n) { toast('지울 기록이 없습니다', 'err'); return; }
    openModal({
      title: '기록 비우기',
      body: `<div class="mSum">${esc(d)}의 기록 <b>${n}건</b>을 지웁니다. 되돌릴 수 없습니다.</div>`,
      actions: [
        { label: '취소', cls: 'ghost' },
        {
          label: '지우기', cls: 'danger', onClick: () => {
            S.entries = S.entries.filter(x => x.date !== d);
            save(); renderEntries(); updateExportCount(); closeModal(); toast('지웠습니다', 'ok');
          }
        }
      ]
    });
  });
  $('#entryList').addEventListener('click', e => {
    const row = e.target.closest('.entryRow');
    if (!row) return;
    if (e.target.closest('[data-act="del"]')) {
      S.entries = S.entries.filter(x => x.id !== row.dataset.id);
      save(); renderEntries(); updateExportCount();
      toast('삭제했습니다', 'ok');
      return;
    }
    editEntry(row.dataset.id);
  });

  // 명단
  $('#btnUpload').addEventListener('click', () => $('#excelFile').click());
  $('#excelFile').addEventListener('change', e => {
    const f = e.target.files && e.target.files[0];
    if (f) handleExcel(f);
    e.target.value = '';
  });
  $('#btnTemplate').addEventListener('click', downloadTemplate);
  $('#btnAddMember').addEventListener('click', () => editMember(null));
  $('#memberSearch').addEventListener('input', renderMembers);
  $('#memberList').addEventListener('click', e => {
    const row = e.target.closest('.memberRow');
    if (!row) return;
    const no = row.dataset.no;
    const act = e.target.closest('[data-act]');
    if (!act) { editMember(no); return; }
    if (act.dataset.act === 'edit') editMember(no);
    if (act.dataset.act === 'label') {
      goTab('labels');
      $('#targetMode').value = 'one';
      applyTargetUI();
      renderLabelSelectors();
      $('#memberPick').value = no;
      $('#itemPickMember').value = '__all';
      setTimeout(() => renderPreview(), 80);
    }
    if (act.dataset.act === 'del') {
      const m = S.members.find(x => x.no === no);
      openModal({
        title: '교인 삭제',
        body: `<div class="mSum"><b>${esc(m ? m.name : no)}</b>(${esc(no)}) 님을 명단에서 지웁니다.<br>이미 집계된 기록은 그대로 남습니다.</div>`,
        actions: [
          { label: '취소', cls: 'ghost' },
          {
            label: '지우기', cls: 'danger', onClick: () => {
              S.members = S.members.filter(x => x.no !== no);
              save(); renderMembers(); renderLabelSelectors(); closeModal(); toast('지웠습니다', 'ok');
            }
          }
        ]
      });
    }
  });
  $('#btnSample').addEventListener('click', () => {
    openModal({
      title: '체험용 샘플 명단',
      body: `<div class="mSum">샘플 교인 <b>${SAMPLE_MEMBERS.length}명</b>을 넣습니다. 이미 있는 교인번호는 건너뜁니다.</div>`,
      actions: [
        { label: '취소', cls: 'ghost' },
        {
          label: '넣기', cls: 'primary', onClick: () => {
            let n = 0;
            SAMPLE_MEMBERS.forEach(([no, name, position, group, phone]) => {
              if (!S.members.find(m => m.no === no)) {
                S.members.push({ no, name, position, group, phone, note: '' }); n++;
              }
            });
            S.members.sort((a, b) => a.no.localeCompare(b.no));
            save(); renderMembers(); renderLabelSelectors(); closeModal();
            toast(n + '명을 넣었습니다', 'ok');
          }
        }
      ]
    });
  });
  $('#btnWipeMembers').addEventListener('click', () => {
    if (!S.members.length) { toast('명단이 이미 비어 있습니다', 'err'); return; }
    openModal({
      title: '명단 전체 지우기',
      body: `<div class="mSum">교인 <b>${S.members.length}명</b>을 모두 지웁니다. 집계 기록은 남습니다.</div>`,
      actions: [
        { label: '취소', cls: 'ghost' },
        {
          label: '모두 지우기', cls: 'danger', onClick: () => {
            S.members = []; save(); renderMembers(); renderLabelSelectors(); closeModal(); toast('지웠습니다', 'ok');
          }
        }
      ]
    });
  });

  // 항목
  $('#btnAddItem').addEventListener('click', addItem);
  $('#newItemCode').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addItem(); } });
  $('#newItemName').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addItem(); } });
  $('#itemList').addEventListener('click', e => {
    const row = e.target.closest('.itemRow');
    if (!row) return;
    const code = row.dataset.code;
    const act = e.target.closest('[data-act]');
    if (!act) return;
    if (act.dataset.act === 'edit') {
      const it = S.items.find(x => x.code === code);
      openModal({
        title: '항목 이름 수정',
        body: `<label class="field block"><span>코드</span><input id="itCode" type="text" maxlength="2" inputmode="numeric" value="${esc(it.code)}"></label>
               <label class="field block"><span>이름</span><input id="itName" type="text" maxlength="12" value="${esc(it.name)}"></label>
               <p class="hintLine">코드를 바꾸면 이미 만든 라벨의 막대 바코드와 달라집니다.</p>`,
        actions: [
          { label: '취소', cls: 'ghost' },
          {
            label: '저장', cls: 'primary', onClick: () => {
              const nc = pad2(digits($('#itCode').value)).slice(-2);
              const nm = $('#itName').value.trim();
              if (!nm) { toast('이름을 넣어 주세요', 'err'); return; }
              if (nc !== it.code && S.items.some(x => x.code === nc)) { toast('이미 쓰는 코드입니다', 'err'); return; }
              it.code = nc; it.name = nm;
              save(); renderItems(); renderLabelSelectors(); closeModal(); toast('수정했습니다', 'ok');
            }
          }
        ]
      });
    }
    if (act.dataset.act === 'del') {
      const it = S.items.find(x => x.code === code);
      openModal({
        title: '항목 삭제',
        body: `<div class="mSum"><b>${esc(it.name)}</b> 항목을 지웁니다. 이미 집계된 기록은 그대로 남습니다.</div>`,
        actions: [
          { label: '취소', cls: 'ghost' },
          {
            label: '지우기', cls: 'danger', onClick: () => {
              S.items = S.items.filter(x => x.code !== code);
              save(); renderItems(); renderLabelSelectors(); closeModal(); toast('지웠습니다', 'ok');
            }
          }
        ]
      });
    }
  });

  // 라벨
  $('#targetMode').addEventListener('change', () => { applyTargetUI(); renderLabelSelectors(); schedulePreview(); });
  ['#memberPick', '#itemPickMember', '#itemPickAll', '#itemPickGroup', '#memberScope', '#groupPick'].forEach(sel => {
    const el = $(sel); if (el) el.addEventListener('change', schedulePreview);
  });
  $('#showMode').addEventListener('click', e => {
    const b = e.target.closest('button[data-mode]');
    if (!b) return;
    S.settings.showMode = b.dataset.mode; save();
    $$('#showMode button').forEach(x => x.classList.toggle('on', x === b));
    schedulePreview();
  });
  ['#optName', '#optRole', '#optNo', '#optItem', '#optChurch', '#optBorder'].forEach(sel => {
    $(sel).addEventListener('change', e => {
      const key = sel.replace('#opt', '').toLowerCase();
      S.settings.opts[key] = e.target.checked; save(); schedulePreview();
    });
  });
  $('#preset').addEventListener('change', e => {
    S.settings.presetId = e.target.value; save();
    $('#customGrid').hidden = e.target.value !== 'custom';
    updateSizeInfo(); schedulePreview();
  });
  ['#cols', '#rows', '#padX', '#padY', '#gap'].forEach(sel => {
    $(sel).addEventListener('change', e => {
      const k = sel.replace('#', '');
      S.settings.custom[k] = Math.max(0, Number(e.target.value) || 0);
      S.settings.presetId = 'custom';
      $('#preset').value = 'custom';
      $('#customGrid').hidden = false;
      save(); updateSizeInfo();
    });
  });
  $('#fontScale').addEventListener('input', e => {
    S.settings.fontScale = Number(e.target.value) || 100;
    $('#fontVal').textContent = S.settings.fontScale + '%';
    save(); updateSizeInfo(); schedulePreview();
  });
  $('#churchName').addEventListener('input', e => {
    S.church = e.target.value;
    $('#churchNameSetting').value = S.church;
    $('#brandTitle').textContent = (S.church || '덕신교회') + ' 헌금 바코드';
    save();
  });
  $('#churchNameSetting').addEventListener('input', e => {
    S.church = e.target.value;
    $('#churchName').value = S.church;
    $('#brandTitle').textContent = (S.church || '덕신교회') + ' 헌금 바코드';
    save();
  });
  $('#btnPreview').addEventListener('click', renderPreview);
  $('#btnPrint').addEventListener('click', printLabels);
  window.addEventListener('resize', () => { if (!$('#previewCard').hidden) scalePreview(); });

  // 내보내기
  $('#expFrom').addEventListener('change', updateExportCount);
  $('#expTo').addEventListener('change', updateExportCount);
  $$('.quickRow.period [data-period]').forEach(b => b.addEventListener('click', () => {
    const p = b.dataset.period, d = todayStr();
    if (p === 'today') { $('#expFrom').value = d; $('#expTo').value = d; }
    if (p === 'week') { const day = new Date(d + 'T00:00:00').getDay(); $('#expFrom').value = addDays(d, -day); $('#expTo').value = addDays(d, 6 - day); }
    if (p === 'month') { $('#expFrom').value = d.slice(0, 8) + '01'; $('#expTo').value = d.slice(0, 8) + '31'; }
    if (p === 'all') { $('#expFrom').value = ''; $('#expTo').value = ''; }
    updateExportCount();
  }));
  $('#colList').addEventListener('click', e => {
    const row = e.target.closest('.colRow'); if (!row) return;
    const i = +row.dataset.i, cols = S.settings.dimode.cols;
    if (e.target.dataset.act === 'up' && i > 0) { [cols[i - 1], cols[i]] = [cols[i], cols[i - 1]]; }
    if (e.target.dataset.act === 'dn' && i < cols.length - 1) { [cols[i + 1], cols[i]] = [cols[i], cols[i + 1]]; }
    save(); renderColEditor();
  });
  $('#colList').addEventListener('change', e => {
    const row = e.target.closest('.colRow'); if (!row) return;
    const i = +row.dataset.i, cols = S.settings.dimode.cols;
    if (e.target.dataset.act === 'on') { cols[i].on = e.target.checked; save(); renderColEditor(); }
    if (e.target.dataset.act === 'label') { cols[i].label = e.target.value.slice(0, 14); save(); renderColEditor(); }
  });
  $('#btnExcel').addEventListener('click', buildExcel);
  $('#btnCsv').addEventListener('click', buildCsv);
  $('#btnJson').addEventListener('click', buildJson);
  $('#btnReport').addEventListener('click', printReport);
  $('#btnSavePreset').addEventListener('click', () => {
    openModal({
      title: '열 구성 프리셋 저장',
      body: `<label class="field block"><span>프리셋 이름</span><input id="presetName" type="text" maxlength="24" placeholder="예: 디모데 기본"></label>`,
      actions: [
        { label: '취소', cls: 'ghost' },
        {
          label: '저장', cls: 'primary', onClick: () => {
            const name = $('#presetName').value.trim();
            if (!name) { toast('이름을 넣어 주세요', 'err'); return; }
            S.settings.dimode.presets = S.settings.dimode.presets.filter(p => p.name !== name);
            S.settings.dimode.presets.push({ name, cols: S.settings.dimode.cols.map(c => ({ ...c })) });
            save(); renderPresetSelect(); closeModal(); toast('프리셋을 저장했습니다', 'ok');
          }
        }
      ]
    });
  });
  $('#dimodePreset').addEventListener('change', e => {
    const i = e.target.value;
    if (i === '') return;
    const p = S.settings.dimode.presets[+i];
    if (!p) return;
    S.settings.dimode.cols = p.cols.map(c => ({ ...c }));
    save(); renderColEditor();
    toast('프리셋을 불러왔습니다', 'ok');
  });
  $('#btnDelPreset').addEventListener('click', () => {
    const i = $('#dimodePreset').value;
    if (i === '') { toast('지울 프리셋을 골라 주세요', 'err'); return; }
    S.settings.dimode.presets.splice(+i, 1);
    save(); renderPresetSelect(); toast('지웠습니다', 'ok');
  });
  $('#btnBackup').addEventListener('click', backupAll);
  $('#btnRestore').addEventListener('click', () => $('#restoreFile').click());
  $('#restoreFile').addEventListener('change', e => {
    const f = e.target.files && e.target.files[0];
    if (f) restoreAll(f);
    e.target.value = '';
  });
  $('#btnResetAll').addEventListener('click', () => {
    openModal({
      title: '모든 자료 지우기',
      body: `<div class="mSum">교인 <b>${S.members.length}명</b> · 집계 <b>${S.entries.length}건</b>을 모두 지웁니다.<br>되돌릴 수 없으니 먼저 <b>백업</b>을 받아 두세요.</div>`,
      actions: [
        { label: '취소', cls: 'ghost' },
        {
          label: '모두 지우기', cls: 'danger', onClick: () => {
            S = freshState(); S.savedAt = Date.now();
            applySettingsToUI(); save(true); renderAll(); closeModal(); toast('모두 지웠습니다', 'ok');
          }
        }
      ]
    });
  });

  // 모달
  $('#modalClose').addEventListener('click', closeModal);
  $('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
  $('#modalFoot').addEventListener('click', e => {
    const b = e.target.closest('button[data-idx]');
    if (!b) return;
    const a = modalActions[+b.dataset.idx];
    if (a && a.onClick) a.onClick();
    else closeModal();
  });
  $('#btnGoMembers').addEventListener('click', () => goTab('members'));
  $('#btnHelp').addEventListener('click', showHelp);

  document.addEventListener('visibilitychange', () => { if (document.hidden) stopCamera(); });
}

function addItem() {
  const code = pad2(digits($('#newItemCode').value)).slice(-2);
  const name = $('#newItemName').value.trim();
  if (!name) { toast('항목 이름을 넣어 주세요', 'err'); return; }
  let c = code === '00' ? '' : code;
  if (!c || S.items.some(x => x.code === c)) {
    let n = 1; while (S.items.some(x => x.code === pad2(n))) n++;
    c = pad2(n);
  }
  if (S.items.some(x => x.name === name)) { toast('같은 이름의 항목이 있습니다', 'err'); return; }
  S.items.push({ code: c, name });
  save(); renderItems(); renderLabelSelectors();
  $('#newItemCode').value = ''; $('#newItemName').value = '';
  toast('항목을 추가했습니다', 'ok');
}

function showHelp() {
  openModal({
    title: '이렇게 쓰세요',
    body: `
      <ul>
        <li><b>1. 명단</b> — 엑셀을 올리거나 <b>교인 추가</b>. 교인번호가 없으면 자동으로 붙습니다.</li>
        <li><b>2. 라벨</b> — 교인·항목을 고르고 <b>미리보기</b> → <b>인쇄</b>. A4 라벨지에 맞춰 칸이 나뉩니다. 인쇄 화면에서 <b>여백 없음·배율 100%</b>로 두세요.</li>
        <li><b>3. 스캔</b> — 라벨을 카메라로 비추면 교인과 항목이 자동으로 잡히고, 금액을 눌러 <b>집계에 추가</b>합니다. 사진으로 읽기, USB 스캐너도 됩니다.</li>
        <li><b>4. 내보내기</b> — 디모데 재정에 올릴 엑셀을 만듭니다. 열 이름·순서는 디모데 양식에 맞게 바꿔 <b>프리셋</b>으로 저장하세요.</li>
      </ul>
      <div class="mSum">QR에는 <b>이름|항목|교인번호</b>, 막대 바코드에는 <b>교인번호-항목코드</b>가 들어 있습니다. 둘 다 폰 카메라로 읽힙니다.</div>
      <p class="hintLine">자료는 이 기기 브라우저에만 저장됩니다. 기기를 바꾸거나 브라우저를 지우기 전에 <b>백업 파일 저장</b>을 해 두세요.</p>`,
    actions: [{ label: '알겠습니다', cls: 'primary' }]
  });
}

/* ─────────── 시작 ─────────── */
async function init() {
  initQR();
  const raw = await Store.get();
  S = normalizeState(raw);
  applySettingsToUI();
  bind();
  renderAll();
  const qt = new URLSearchParams(location.search).get('t');
  goTab(['scan', 'members', 'labels', 'export'].indexOf(qt) >= 0 ? qt : 'scan');

  // 서비스워커 (https/localhost에서만)
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    try {
      navigator.serviceWorker.register('sw.js').catch(() => { });
    } catch (e) { }
  }
}

document.addEventListener('DOMContentLoaded', init);
})();
