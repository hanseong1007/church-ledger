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

/* ─────────── 디모데 날짜·주차·부(예배) 도우미 ─────────── */
const SERVICE_LIST = ['주일1부', '주일2부', '주일3부', '수요예배', '새벽기도', '금요기도', '기타'];
const SERVICE_PART = { '주일1부': 1, '주일2부': 2, '주일3부': 3, '수요예배': 4, '새벽기도': 5, '금요기도': 6, '기타': '' };
const BANK_LIST = ['국민은행', '신한은행', '우리은행', '하나은행', '농협은행', '기업은행', '카카오뱅크', '토스뱅크', '케이뱅크', '우체국', '새마을금고', '신협', '계좌이체', '현금'];
function isoWeekOf(dateStr) {
  const s = String(dateStr || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return '';
  const d = new Date(s + 'T00:00:00');
  if (isNaN(d)) return '';
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil((((t - yearStart) / 86400000) + 1) / 7);
}
function yearOfDate(dateStr) {
  const s = String(dateStr || '');
  const m = s.match(/^(\d{4})/);
  return m ? Number(m[1]) : '';
}
function partFromService(svc) {
  const v = SERVICE_PART[String(svc || '')];
  return v == null ? '' : v;
}
function dateNum(dateStr) {
  const d = digits(dateStr);
  return d.length === 8 ? Number(d) : '';
}
function fmtBirth(b) {
  const d = digits(b);
  return d.length === 8 ? d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6, 8) : String(b || '');
}
/* 성별 — '남' / '여' / ''(미지정). 예전 직분 값(집사·권사 등)은 성별로 보지 않는다 */
function normGender(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return '';
  if (/^(남|남자|m|male|man)$/i.test(s)) return '남';
  if (/^(여|여자|f|female|woman)$/i.test(s)) return '여';
  return '';
}
function normBirth(v) {
  if (v == null || v === '') return '';
  if (v instanceof Date && !isNaN(v)) {
    const z = n => String(n).padStart(2, '0');
    return String(v.getFullYear()) + z(v.getMonth() + 1) + z(v.getDate());
  }
  const s = String(v).trim();
  const m = s.match(/^(\d{4})[.\-/]\s*(\d{1,2})[.\-/]\s*(\d{1,2})/);
  if (m) return m[1] + String(m[2]).padStart(2, '0') + String(m[3]).padStart(2, '0');
  const d = digits(s);
  if (d.length === 8) return d;
  if (d.length === 6) return '19' + d;   /* YYMMDD */
  return d.slice(0, 8);
}

/* 무거운 라이브러리(엑셀 1MB · 바코드 판독 330KB)는 필요할 때 한 번만 불러온다 — 첫 화면을 가볍게 */
const _libPromises = {};
function loadVendorScript(globalName, src) {
  if (window[globalName]) return Promise.resolve(window[globalName]);
  if (!_libPromises[globalName]) {
    _libPromises[globalName] = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src; s.async = true;
      s.onload = () => window[globalName] ? res(window[globalName]) : rej(new Error('불러오지 못했습니다: ' + src));
      s.onerror = () => { delete _libPromises[globalName]; rej(new Error('인터넷에 연결한 뒤 다시 시도해 주세요')); };
      document.head.appendChild(s);
    });
  }
  return _libPromises[globalName];
}
const ensureXlsx = () => loadVendorScript('XLSX', 'vendor/xlsx.full.min.js');
const ensureZXing = () => loadVendorScript('ZXing', 'vendor/zxing.min.js');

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
  }

  return { get, set };
})();

/* ─────────── 상태 ─────────── */
/* ─────────── 디모데 재정 헌금목록 (2026-12-20 사진 · cashInputSample.xls 기준) ───────────
   코드 · 항목1~4단계 · 순서는 디모데 「헌금목록」 화면과 엑셀 헌금목록 시트를 그대로 따른다.
   100170(기타(지정선교))은 사진에서 항목1·2가 비어 있고 항목3에만 이름이 있어 그대로 두고,
   화면에 보여 줄 상위 묶음 이름만 group1('특별헌금')에 둔다. */
const DIMODE_ITEMS = [
  { code: '100010', name: '주일헌금', section1: '주일헌금', section2: '', section3: '', section4: '', isGroup: true },
  { code: '100020', name: '십일조헌금', section1: '주일헌금', section2: '십일조헌금', section3: '', section4: '' },
  { code: '100030', name: '주정헌금', section1: '주일헌금', section2: '주정헌금', section3: '', section4: '' },
  { code: '100040', name: '감사헌금', section1: '주일헌금', section2: '감사헌금', section3: '', section4: '' },
  { code: '100050', name: '선교 및 이웃섬김헌금', section1: '주일헌금', section2: '선교 및 이웃섬김헌금', section3: '', section4: '' },
  { code: '100060', name: '절기헌금', section1: '절기헌금', section2: '', section3: '', section4: '', isGroup: true },
  { code: '100070', name: '신년감사헌금', section1: '절기헌금', section2: '신년감사헌금', section3: '', section4: '' },
  { code: '100080', name: '부활감사헌금', section1: '절기헌금', section2: '부활감사헌금', section3: '', section4: '' },
  { code: '100090', name: '맥추감사헌금', section1: '절기헌금', section2: '맥추감사헌금', section3: '', section4: '' },
  { code: '100100', name: '추수감사헌금', section1: '절기헌금', section2: '추수감사헌금', section3: '', section4: '' },
  { code: '100110', name: '성탄감사헌금', section1: '절기헌금', section2: '성탄감사헌금', section3: '', section4: '' },
  { code: '100120', name: '장학헌금', section1: '장학헌금', section2: '', section3: '', section4: '', isGroup: true },
  { code: '100130', name: '장학헌금', section1: '장학헌금', section2: '장학헌금', section3: '', section4: '' },
  { code: '100140', name: '특별헌금', section1: '특별헌금', section2: '', section3: '', section4: '', isGroup: true },
  { code: '100170', name: '기타(지정선교)', section1: '', section2: '', section3: '기타(지정선교)', section4: '', group1: '특별헌금' },
  { code: '100180', name: '부흥성회비', section1: '부흥성회비', section2: '', section3: '', section4: '', isGroup: true },
  { code: '100190', name: '부흥성회비', section1: '부흥성회비', section2: '부흥성회비', section3: '', section4: '' },
  { code: '100200', name: '건축기금', section1: '건축기금', section2: '', section3: '', section4: '', isGroup: true },
  { code: '100210', name: '건축헌금', section1: '건축기금', section2: '건축헌금', section3: '', section4: '' },
  { code: '100220', name: '기타수입', section1: '기타수입', section2: '', section3: '', section4: '', isGroup: true },
  { code: '100230', name: '기타수입', section1: '기타수입', section2: '기타수입', section3: '', section4: '' },
  { code: '100240', name: '목적헌금', section1: '목적헌금', section2: '', section3: '', section4: '' }
];

/* 디모데 엑셀 「헌금목록」 시트 2줄 헤더 · 16열 */
const DIMODE_HEAD1 = ['회계연도', '주', '부', '날짜', '항목1단계', '항목2단계', '항목3단계', '항목4단계', 'ID', '이름', '금액', '배우자', '비고', '계전자', '은행', '생년월일'];
const DIMODE_HEAD2 = ['year', 'week', 'part', 'iodate1', 'section1', 'section2', 'section3', 'section4', 'iopersid', 'iopers', 'money', 'partner', 'etc', 'countman', 'obankName', 'receit'];

/* 예전 기본 항목(2자리 코드 01~06)과 이름 → 디모데 코드 (예전 라벨·기록 호환용) */
const LEGACY_ITEM_MAP = { '01': '100020', '02': '100040', '03': '100010', '04': '100050', '05': '100210', '06': '100060' };
const LEGACY_NAME_MAP = { '십일조': '100020', '감사헌금': '100040', '주일헌금': '100010', '선교헌금': '100050', '건축헌금': '100210', '절기헌금': '100060' };
const OLD_DEFAULT_CODES = ['01', '02', '03', '04', '05', '06'];

const SAMPLE_MEMBERS = [
  ['0001', '박한성', '남', '1구역', ''],
  ['0002', '김은혜', '여', '1구역', ''],
  ['0003', '이준호', '남', '2구역', ''],
  ['0004', '박서연', '여', '2구역', ''],
  ['0005', '최민수', '남', '3구역', ''],
  ['0006', '정하늘', '여', '3구역', ''],
  ['0007', '한지우', '남', '4구역', ''],
  ['0008', '오세훈', '남', '4구역', ''],
  ['0009', '윤가은', '여', '5구역', ''],
  ['0010', '장도현', '남', '5구역', ''],
  ['0011', '임소망', '여', '청년부', ''],
  ['0012', '서지훈', '남', '청년부', '']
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
    version: 2,
    church: '덕신교회',
    members: [],
    items: DIMODE_ITEMS.map((o, i) => ({ ...o, ord: i, upd: 0 })),
    entries: [],
    printFormats: [],
    printQueue: [],
    trash: { member: {}, item: {}, entry: {}, format: {}, queue: {} },
    access: { on: true, names: ['박한성'], admin: '박한성', pin: '', upd: 0 },
    savedAt: 0,
    settings: {
      showMode: 'both',
      presetId: 'a4-3x8',
      custom: { cols: 3, rows: 8, padX: 4, padY: 4, gap: 2 },
      fontScale: 100,
      opts: { name: true, role: true, no: true, item: true, church: true, border: true },
      sound: true,
      target: 'one',
      multiItems: null,        /* 라벨 ‘여러 항목’에서 고른 항목 코드 (null = 전체) */
      multiOrder: 'member',    /* 교인별 묶기 | 항목별 묶기 */
      dimode: { cols: defaultCols(), presets: [], ver: 2, countman: '', bank: '' },
      lastService: '주일1부',
      statItems: [],
      doc: {
        title: '수입내역서',
        sign: ['계수', '재정부', '담임목사'],
        withStats: false,
        formBg: false,
        formTop: 55, formLeft: 18, formWidth: 174, formFont: 9.5,
        itemFilter: [],      /* 인쇄 서식에서 고른 헌금 항목 (빈 배열 = 전체) */
        splitItems: false,   /* 항목별로 따로 페이지 나눠 인쇄(별지 분리) */
        sheet: {             /* 헌금 집계표 (3단 서식 — 교회 종이 서식 사진 맞춤) */
          subtotal: false,   /* 1부·2부 끝부분 합계 줄(1부 계 / 2부 계) 넣기 — 체크박스 */
          overlay: false,    /* 종이 서식 위에 글자만 얹어 인쇄 */
          title: '',         /* 비우면 "항목명 집계표" */
          rows: 24,          /* 한 단 줄 수 (사진 서식 24줄 = 72칸) */
          top: 16, left: 9, width: 192, font: 10.5
        }
      }
    }
  };
}

let S = freshState();
let _itemsMigrated = false;   /* 항목을 디모데 22개로 갈아 끼웠는지 (이번에 한 번 저장·동기화) */

function normItemFields(i) {
  const o = {
    code: String(i.code || '').trim(),
    name: String(i.name || '').trim(),
    section1: String(i.section1 || '').trim(),
    section2: String(i.section2 || '').trim(),
    section3: String(i.section3 || '').trim(),
    section4: String(i.section4 || '').trim(),
    isGroup: !!i.isGroup,
    ord: (i.ord != null && i.ord !== '' && !isNaN(Number(i.ord))) ? Number(i.ord) : null,
    upd: Number(i.upd || 0)
  };
  if (i.group1) o.group1 = String(i.group1);
  return o;
}

/* 항목 정리 — 예전 기본 01~06 항목은 디모데 헌금목록 22개(100010~100240)로 한 번 갈아 끼운다 */
function normalizeItems(rawItems, dmVer, trash) {
  _itemsMigrated = false;
  const list = Array.isArray(rawItems) ? rawItems.filter(i => i && i.name) : [];
  if (dmVer >= 2) {
    let out = list.map(normItemFields);
    /* 디모데 22개가 이미 있으면 예전 2자리 기본 항목(01~06)이 섞여 들어와도 정리한다 */
    if (out.some(i => /^\d{6}$/.test(String(i.code)))) {
      out = out.filter(i => OLD_DEFAULT_CODES.indexOf(String(i.code)) < 0);
    }
    out.forEach((it, idx) => { if (it.ord == null) it.ord = idx; });
    out.sort((a, b) => (a.ord - b.ord) || String(a.code).localeCompare(String(b.code)));
    return out;
  }
  const now = Date.now();
  const dmCodes = {};
  DIMODE_ITEMS.forEach(d => { dmCodes[d.code] = d; });
  const oldByCode = {};
  list.forEach(i => { oldByCode[String(i.code || '')] = i; });
  const out = DIMODE_ITEMS.map((d, idx) => {
    const old = oldByCode[d.code];
    return normItemFields({ ...d, ord: idx, upd: old ? (Number(old.upd || 0) || now) : now });
  });
  let nextOrd = DIMODE_ITEMS.length;
  list.forEach(i => {
    const c = String(i.code || '');
    if (dmCodes[c]) return;
    if (OLD_DEFAULT_CODES.indexOf(c) >= 0) { trash.item[c] = now; return; }
    out.push(normItemFields({ ...i, ord: nextOrd++, upd: Number(i.upd || 0) || now }));
  });
  _itemsMigrated = true;
  return out;
}

function normalizeState(raw) {
  const base = freshState();
  _itemsMigrated = false;
  if (!raw || typeof raw !== 'object') return base;
  const st = { ...base, ...raw };
  st.settings = { ...base.settings, ...(raw.settings || {}) };
  st.settings.opts = { ...base.settings.opts, ...((raw.settings || {}).opts || {}) };
  st.settings.custom = { ...base.settings.custom, ...((raw.settings || {}).custom || {}) };
  st.settings.doc = { ...base.settings.doc, ...((raw.settings || {}).doc || {}) };
  {
    const rawSheet = ((raw.settings || {}).doc || {}).sheet;
    st.settings.doc.sheet = { ...base.settings.doc.sheet, ...(rawSheet && typeof rawSheet === 'object' ? rawSheet : {}) };
  }
  const mi = (raw.settings || {}).multiItems;
  st.settings.multiItems = Array.isArray(mi) ? mi.map(c => String(c)) : null;
  st.settings.multiOrder = ((raw.settings || {}).multiOrder === 'item') ? 'item' : 'member';
  if (!Array.isArray(st.settings.doc.sign) || st.settings.doc.sign.length !== 3) st.settings.doc.sign = base.settings.doc.sign.slice();
  const dm = (raw.settings || {}).dimode || {};
  st.settings.dimode = {
    cols: Array.isArray(dm.cols) && dm.cols.length ? dm.cols : defaultCols(),
    presets: Array.isArray(dm.presets) ? dm.presets : [],
    ver: Number(dm.ver || 0),
    countman: String(dm.countman || ''),
    bank: String(dm.bank || '')
  };
  st.members = Array.isArray(raw.members) ? raw.members.filter(m => m && m.name) : [];
  st.members.forEach(m => {
    m.no = String(m.no || '');
    m.partner = String(m.partner || '');
    m.birth = normBirth(m.birth || '');
    m.gender = normGender(m.gender);
    /* 예전 ‘직분’ 칸에 남/여를 적어 둔 경우만 성별로 옮긴다 — 집사·권사 같은 직분은 그대로 보존 */
    if (!m.gender && normGender(m.position)) { m.gender = normGender(m.position); m.position = ''; }
    if (!m.upd) m.upd = 0;
  });
  st.entries = Array.isArray(raw.entries) ? raw.entries : [];
  st.printFormats = Array.isArray(raw.printFormats) ? raw.printFormats.filter(f => f && f.name) : [];
  st.printQueue = Array.isArray(raw.printQueue) ? raw.printQueue.filter(q => q && q.id && q.kind) : [];
  st.trash = (raw.trash && typeof raw.trash === 'object') ? raw.trash : {};
  ['member', 'item', 'entry', 'format', 'queue'].forEach(k => {
    if (!st.trash[k] || typeof st.trash[k] !== 'object') st.trash[k] = {};
  });
  st.items = normalizeItems(raw.items, Number(dm.ver || 0), st.trash);
  st.settings.dimode.ver = 2;
  /* 너무 오래된 삭제 표시는 버린다(180일) */
  const cutoff = Date.now() - 180 * 24 * 3600 * 1000;
  ['member', 'item', 'entry', 'format', 'queue'].forEach(k => {
    Object.keys(st.trash[k]).forEach(id => { if (!(+st.trash[k][id] > cutoff)) delete st.trash[k][id]; });
  });
  st.church = raw.church || base.church;
  st.access = normalizeAccess(raw.access, base.access);
  return st;
}

/* 입장 명단 — 이름이 곧 입장 암호입니다 */
function normalizeAccess(raw, base) {
  const a = (raw && typeof raw === 'object') ? raw : {};
  const admin = String(a.admin || base.admin || '박한성').trim() || '박한성';
  let names = Array.isArray(a.names) ? a.names.map(n => String(n || '').trim()).filter(Boolean) : [];
  names = Array.from(new Set(names));
  if (!names.length) names = [admin];
  if (names.indexOf(admin) < 0) names.unshift(admin);
  return {
    on: a.on === false ? false : true,
    names: names.slice(0, 300),
    admin: admin,
    pin: String(a.pin || ''),
    upd: Number(a.upd || 0)
  };
}

/* ─────────── 저장 상태 · 즉시 저장 ─────────── */
const LS_KEY = 'deoksin_barcode';
let saveTimer = null, saveSeq = 0;

const two2 = n => String(n).padStart(2, '0');
function clockLabel(ts) {
  if (!ts) return '—';
  const d = new Date(ts), n = new Date();
  const t = two2(d.getHours()) + ':' + two2(d.getMinutes());
  return (d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate())
    ? t : (d.getMonth() + 1) + '/' + d.getDate() + ' ' + t;
}

function renderSaveBadge(kind) {
  const el = $('#saveState');
  if (!el) return;
  el.classList.toggle('saving', kind === 'saving');
  el.classList.toggle('err', kind === 'err');
  if (kind === 'saving') el.textContent = '저장 중…';
  else if (kind === 'err') el.textContent = '저장 실패 — 저장 공간을 확인하세요';
  else if (S.savedAt) el.textContent = '저장됨 · ' + clockLabel(S.savedAt);
  else el.textContent = '아직 저장 전';
}

/* localStorage 거울은 바로(닫아도 남게), IndexedDB는 잠깐 모아 씀 */
function saveLocalMirror() {
  try {
    const raw = JSON.stringify(S);
    if (raw.length < 3.5 * 1024 * 1024) { localStorage.setItem(LS_KEY, raw); return true; }
  } catch (e) { }
  return false;
}

function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  const seq = ++saveSeq;
  S.savedAt = Date.now();       // 저장본에도 시각이 남도록 먼저 찍는다
  saveLocalMirror();
  renderSaveBadge('saving');
  return Store.set(JSON.parse(JSON.stringify(S))).then(() => {
    if (seq === saveSeq) { renderSaveBadge('saved'); renderStorageInfo(); }
    if (window.BarcodeSync) { try { window.BarcodeSync.onLocalSave(); } catch (e) { } }
  }).catch(() => { if (seq === saveSeq) renderSaveBadge('err'); });
}

function save(now) {
  clearTimeout(saveTimer);
  saveLocalMirror();
  renderSaveBadge('saving');
  saveTimer = setTimeout(saveNow, now ? 0 : 220);
}

/* 지운 것을 표시해 둠(다른 기기와 합칠 때 되살아나지 않게) */
function markDel(kind, id) {
  if (!S.trash || typeof S.trash !== 'object') S.trash = {};
  if (!S.trash[kind] || typeof S.trash[kind] !== 'object') S.trash[kind] = {};
  S.trash[kind][String(id)] = Date.now();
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
  if (name === 'scan') {
    /* 스캔 탭에 들어오면 카메라·스캐너 영역은 기본으로 접어 둔다 */
    const cd = $('#camDetails');
    if (cd && cd.open) cd.open = false;
  }
  if (name === 'records' && window.BarcodeRecords) window.BarcodeRecords.render();
  if (name === 'labels') renderLabelSelectors();
  if (name === 'export') { updateExportCount(); renderSyncCard(); }
  if (name === 'members') renderMembers();
  if (name === 'print') { renderPrintQueue(); renderFormats(); if (window.BarcodeDocs) { window.BarcodeDocs.renderFormPanel(); window.BarcodeDocs.renderDocFilters(); } }
  if (name === 'stats' && window.BarcodeDocs) window.BarcodeDocs.renderStats();
}

/* ─────────── 교인 명단 렌더 ─────────── */
function memberMatches(m, q) {
  if (!q) return true;
  const s = (m.name + ' ' + (m.no || '') + ' ' + (m.gender || '') + ' ' + (m.group || '') + ' ' + (m.partner || '') + ' ' + (m.birth || '') + ' ' + (m.note || '')).toLowerCase();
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
  list.innerHTML = ms.map(m => {
    const line1 = [m.gender, m.group].filter(Boolean).join(' · ');
    const line2 = [m.partner ? '배우자 ' + m.partner : '', m.birth ? '생 ' + fmtBirth(m.birth) : ''].filter(Boolean).join(' · ');
    const note = String(m.note || '').trim();
    return `
    <div class="memberRow" data-no="${esc(m.no)}">
      <span class="mNo">${esc(m.no)}</span>
      <div class="mMain"><b>${esc(m.name)}${m.gender ? `<span class="mSex">${esc(m.gender)}</span>` : ''}</b><small>${esc(line1 || (line2 || note ? '' : '—'))}</small>${line2 ? `<small class="mSub2">${esc(line2)}</small>` : ''}${note ? `<small class="mNote">비고(연말정산등록) · <b>${esc(note)}</b></small>` : ''}</div>
      <div class="mAct">
        <button type="button" data-act="label" title="라벨 만들기">🏷️</button>
        <button type="button" data-act="edit" title="수정">✏️</button>
        <button type="button" data-act="del" title="삭제">🗑</button>
      </div>
    </div>`;
  }).join('');
}

function itemPathText(it) {
  const path = [it.section1, it.section2, it.section3, it.section4].filter(Boolean).join(' › ');
  if (it.group1 && !it.section1) return it.group1 + ' › ' + (path || it.name);
  return path || it.name;
}
function selectableItems() { return S.items.filter(i => !i.isGroup); }
function itemByCode(code) {
  const c = String(code == null ? '' : code).trim();
  if (!c) return null;
  let it = S.items.find(i => i.code === c);
  if (!it && LEGACY_ITEM_MAP[c]) it = S.items.find(i => i.code === LEGACY_ITEM_MAP[c]);
  return it || null;
}
function itemSections(it) {
  if (!it) return { section1: '', section2: '', section3: '', section4: '' };
  return { section1: it.section1 || '', section2: it.section2 || '', section3: it.section3 || '', section4: it.section4 || '' };
}
function resolveEntryItem(e) {
  if (!e) return null;
  let it = itemByCode(e.itemCode);
  if (!it && e.itemName) {
    const nm = String(e.itemName).trim();
    it = S.items.find(i => i.name === nm) || null;
    if (!it && LEGACY_NAME_MAP[nm]) it = S.items.find(i => i.code === LEGACY_NAME_MAP[nm]) || null;
    if (!it) it = S.items.find(i => i.name.indexOf(nm) >= 0 && nm.length >= 2) || null;
  }
  return it || null;
}
/* 기록 하나를 디모데 엑셀 16열 값으로 (화면·내보내기 공용) */
function entryDimode(e) {
  const m = findMember(e.memberNo) || S.members.find(x => x.name === e.name) || null;
  const it = resolveEntryItem(e);
  const date = String(e.date || '');
  const year = (e.year !== '' && e.year != null) ? Number(e.year) : yearOfDate(date);
  let week = (e.week !== '' && e.week != null) ? Number(e.week) : isoWeekOf(date);
  if (isNaN(week)) week = '';
  const partRaw = (e.part !== '' && e.part != null) ? e.part : partFromService(e.service);
  const part = (partRaw === '' || partRaw == null) ? '' : Number(partRaw);
  const s1 = it ? (it.section1 || '') : (e.section1 || '');
  const s2 = it ? (it.section2 || '') : (e.section2 || '');
  const s3 = it ? (it.section3 || '') : (e.section3 || '');
  const s4 = it ? (it.section4 || '') : (e.section4 || '');
  const idNum = parseInt(digits(e.memberNo), 10);
  const partner = (e.partner !== undefined && e.partner !== null) ? String(e.partner) : (m ? (m.partner || '') : '');
  const birthRaw = (e.birth !== undefined && e.birth !== null && e.birth !== '') ? digits(e.birth) : (m ? (m.birth || '') : '');
  const birth = birthRaw ? digits(birthRaw).slice(0, 8) : '';
  /* 이름(iopers) — 교인 명단의 비고(연말정산등록) 값이 있으면 그 값, 없으면 원래 교인 이름
     비고(etc) — 기록의 적요(memo)만 */
  const memNote = m ? String(m.note || '').trim() : '';
  const memoEtc = String(e.memo || '').trim();
  const origName = e.name || (m ? (m.name || '') : '');
  return {
    year: year === '' || isNaN(year) ? '' : year,
    week,
    part: part === '' || isNaN(part) ? '' : part,
    iodate1: dateNum(date),
    section1: s1, section2: s2, section3: s3, section4: s4,
    iopersid: isNaN(idNum) ? '' : idNum,
    iopers: memNote || origName,
    money: Number(e.amount) || 0,
    partner: partner || '',
    etc: memoEtc,
    countman: e.countman || '',
    obankName: e.bank || '',
    receit: birth ? Number(birth) : ''
  };
}

function renderItems() {
  const list = $('#itemList');
  const all = S.items;
  $('#itemCount').textContent = all.length + '개 · 입력 항목 ' + selectableItems().length + '개';
  if (!all.length) { list.innerHTML = '<p class="emptyNote">헌금 항목이 없습니다. 아래에서 추가하세요.</p>'; return; }
  list.innerHTML = all.map((it, idx) => `
    <div class="itemRow${it.isGroup ? ' group' : ''}" data-code="${esc(it.code)}">
      <span class="iCode">${esc(it.code)}</span>
      <span class="iName">${esc(it.name)}${it.isGroup ? ' <em class="iGroupTag">상위 분류</em>' : ''}${itemPathText(it) !== it.name ? `<small class="iPath">${esc(itemPathText(it))}</small>` : ''}</span>
      <span class="iAct">
        <button type="button" data-act="up" title="위로" ${idx === 0 ? 'disabled' : ''}>▲</button>
        <button type="button" data-act="dn" title="아래로" ${idx === all.length - 1 ? 'disabled' : ''}>▼</button>
        <button type="button" data-act="edit" title="수정">✏️</button>
        <button type="button" data-act="del" title="삭제">🗑</button>
      </span>
    </div>`).join('');
}

/* 항목 추가·수정 — 디모데 코드·이름·항목1~4단계·상위 분류 */
function editItem(code) {
  const it = code ? S.items.find(x => x.code === code) : null;
  const v = it || { code: '', name: '', section1: '', section2: '', section3: '', section4: '', isGroup: false };
  openModal({
    title: it ? '헌금 항목 수정' : '헌금 항목 추가',
    body: `
      <div class="grid2">
        <label class="field"><span>디모데 코드 (6자리)</span><input id="itCode" type="text" inputmode="numeric" maxlength="6" value="${esc(v.code)}" placeholder="예: 100020"></label>
        <label class="field"><span>표시 이름</span><input id="itName" type="text" maxlength="24" value="${esc(v.name)}" placeholder="예: 십일조헌금"></label>
        <label class="field"><span>항목1단계</span><input id="itS1" type="text" maxlength="20" value="${esc(v.section1 || '')}"></label>
        <label class="field"><span>항목2단계</span><input id="itS2" type="text" maxlength="20" value="${esc(v.section2 || '')}"></label>
        <label class="field"><span>항목3단계</span><input id="itS3" type="text" maxlength="20" value="${esc(v.section3 || '')}"></label>
        <label class="field"><span>항목4단계</span><input id="itS4" type="text" maxlength="20" value="${esc(v.section4 || '')}"></label>
      </div>
      <label class="switchLine" style="margin-top:10px"><input type="checkbox" id="itGroup" ${v.isGroup ? 'checked' : ''}><span>상위 분류 (라벨·바코드 선택에서 숨김)</span></label>
      <p class="hintLine">항목1~4단계는 디모데 엑셀의 <b>항목1단계~항목4단계</b> 열에 그대로 들어갑니다. 코드를 바꾸면 이미 만든 라벨·기록은 새 코드로 찾지 못합니다.</p>`,
    actions: [
      { label: '취소', cls: 'ghost' },
      {
        label: it ? '저장' : '추가', cls: 'primary', onClick: () => {
          const nc = digits($('#itCode').value);
          if (nc.length !== 6) { toast('디모데 코드는 6자리 숫자로 넣어 주세요 (예: 100020)', 'err'); return; }
          const nm = $('#itName').value.trim() || $('#itS4').value.trim() || $('#itS3').value.trim() || $('#itS2').value.trim() || $('#itS1').value.trim();
          if (!nm) { toast('표시 이름을 넣어 주세요', 'err'); return; }
          if (S.items.some(x => x.code === nc && (!it || x.code !== it.code))) { toast('이미 쓰는 코드입니다', 'err'); return; }
          if (it && nc !== it.code) markDel('item', it.code);
          const obj = {
            code: nc, name: nm,
            section1: $('#itS1').value.trim(), section2: $('#itS2').value.trim(),
            section3: $('#itS3').value.trim(), section4: $('#itS4').value.trim(),
            isGroup: $('#itGroup').checked, upd: Date.now()
          };
          if (it && it.group1) obj.group1 = it.group1;
          if (it) Object.assign(it, obj);
          else { obj.ord = S.items.reduce((m, x) => Math.max(m, x.ord != null ? x.ord : -1), -1) + 1; S.items.push(obj); }
          save(); renderItems(); renderLabelSelectors(); updateExportCount();
          closeModal(); toast(it ? '수정했습니다' : '항목을 추가했습니다', 'ok');
        }
      }
    ]
  });
}

/* ─────────── 교인 추가/수정 ─────────── */
function editMember(no, after) {
  const m = no ? S.members.find(x => x.no === no) : null;
  const v = m || { no: nextNo(), name: '', partner: '', birth: '', gender: '', group: '', note: '' };
  const gSel = normGender(v.gender);
  const gBtn = g => `<button type="button" role="radio" data-g="${g}" aria-checked="${gSel === g}" class="${gSel === g ? 'on' : ''}">${g || '미지정'}</button>`;
  openModal({
    title: m ? '교인 수정' : '교인 추가',
    body: `
      <div class="grid2">
        <label class="field"><span>ID · 교인번호</span><input id="fNo" type="text" inputmode="numeric" maxlength="6" value="${esc(v.no)}"></label>
        <label class="field"><span>이름 *</span><input id="fName" type="text" maxlength="20" value="${esc(v.name)}"></label>
        <label class="field"><span>배우자</span><input id="fPartner" type="text" maxlength="20" value="${esc(v.partner || '')}" placeholder="배우자 이름"></label>
        <label class="field"><span>생년월일</span><input id="fBirth" type="text" inputmode="numeric" maxlength="10" value="${esc(v.birth || '')}" placeholder="예: 19800102"></label>
      </div>
      <div class="field block"><span>성별</span>
        <div class="genderSeg" id="fGender" role="radiogroup" aria-label="성별">${gBtn('')}${gBtn('남')}${gBtn('여')}</div>
      </div>
      <label class="field block"><span>구역·부서</span><input id="fGroup" type="text" maxlength="20" value="${esc(v.group || '')}" placeholder="1구역·청년부"></label>
      <label class="field block"><span>비고(연말정산등록)</span><input id="fNote" type="text" maxlength="60" value="${esc(v.note || '')}" placeholder="예: 연말정산 등록"></label>
      <p class="hintLine">ID·이름·배우자·생년월일은 디모데 엑셀의 <b>ID(iopersid)·이름(iopers)·배우자(partner)·생년월일(receit)</b> 열로 들어갑니다. 생년월일은 8자리(19800102)로 적어 주세요. <b>성별</b>은 주보 명단의 부부 표기, <b>비고(연말정산등록)</b> 값이 있으면 디모데 엑셀 <b>이름(iopers)</b> 열에 그 값으로 들어갑니다(없으면 교인 이름).</p>`,
    actions: [
      { label: '취소', cls: 'ghost' },
      {
        label: m ? '저장' : '추가', cls: 'primary', onClick: () => {
          const name = $('#fName').value.trim();
          if (!name) { toast('이름을 입력해 주세요', 'err'); return; }
          let num = digits($('#fNo').value).slice(0, 6);
          if (!num) num = nextNo();
          num = pad4(parseInt(num, 10) || (parseInt(nextNo(), 10)));
          const clash = S.members.find(x => x.no === num && (!m || x.no !== m.no));
          if (clash) { toast('교인번호 ' + num + '은(는) ' + clash.name + '님이 쓰고 있습니다', 'err'); return; }
          const birthRaw = digits($('#fBirth').value);
          if (birthRaw && birthRaw.length !== 8) { toast('생년월일은 8자리(예: 19800102)로 넣어 주세요', 'err'); $('#fBirth').focus(); return; }
          const gOn = $('#fGender button.on');
          const obj = {
            no: num, name,
            partner: $('#fPartner').value.trim(),
            birth: birthRaw,
            gender: gOn ? gOn.dataset.g : '',
            group: $('#fGroup').value.trim(),
            note: $('#fNote').value.trim(),
            upd: Date.now()
          };
          if (m) Object.assign(m, obj); else S.members.push(obj);
          S.members.sort((a, b) => a.no.localeCompare(b.no));
          save(); renderMembers(); renderLabelSelectors(); updateExportCount();
          closeModal();
          if (typeof after === 'function') { try { after(S.members.find(x => x.no === num) || m || obj); } catch (e) { } }
          toast((m ? '수정했습니다' : name + '님을 추가했습니다'), 'ok');
        }
      }
    ],
    onOpen: () => {
      const b = $('#fBirth');
      if (b) b.addEventListener('input', () => { const d = digits(b.value).slice(0, 8); if (b.value !== d) b.value = d; });
      const gs = $('#fGender');
      if (gs) gs.addEventListener('click', e => {
        const btn = e.target.closest('button[data-g]'); if (!btn) return;
        $$('#fGender button').forEach(x => { x.classList.toggle('on', x === btn); x.setAttribute('aria-checked', String(x === btn)); });
      });
      setTimeout(() => { const f = $('#fName'); if (f) f.focus(); }, 120);
    }
  });
}

/* ─────────── 엑셀 업로드 ─────────── */
const HEADER_RULES = [
  { key: 'no', re: /(교인\s*번호|교적\s*번호|회원\s*번호|성도\s*번호|번호|코드|no\.?|id)/i },
  { key: 'name', re: /(성\s*명|이\s*름|성\s*함|교인\s*명|name)/i },
  { key: 'partner', re: /(배\s*우\s*자|배우자\s*명|partner|spouse)/i },
  { key: 'birth', re: /(생\s*년\s*월\s*일|생\s*일|출\s*생\s*일|birth|receit)/i },
  { key: 'gender', re: /(성\s*별|gender|sex)/i },
  { key: 'position', re: /(직\s*분|직\s*책|직\s*위|position)/i },
  { key: 'group', re: /(구\s*역|부\s*서|소\s*속|반\s*이름|구역명|부서명|group|team)/i },
  /* 연락처는 이제 받지 않는다 — 예전 양식에 열이 있어도 조용히 건너뛴다 */
  { key: 'skip', re: /(연\s*락|전\s*화|휴대|핸드폰|모바일|phone|tel|mobile)/i },
  { key: 'note', re: /(비\s*고|메\s*모|연\s*말\s*정\s*산|note|memo|etc)/i },
  { key: 'skip', re: /(헌\s*금|금\s*액|주\s*소|나\s*이|입\s*사|등\s*록|메\s*일|e-?mail)/i }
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
      Object.keys(map).forEach(ci => {
        const k = map[ci];
        if (k === 'skip') return;
        rec[k] = k === 'birth' ? normBirth(row[ci]) : String(row[ci] == null ? '' : row[ci]).trim();
      });
      /* 성별 열은 남/여만 쓴다. 예전 양식의 ‘직분’ 열에 남/여가 들어 있으면 성별로 보고,
         집사·권사 같은 직분은 position 에 안전하게 보관한다. */
      rec.gender = normGender(rec.gender);
      if (!rec.gender && normGender(rec.position)) { rec.gender = normGender(rec.position); rec.position = ''; }
      if (rec.name) out.push(rec);
    }
  } else {
    positional = true;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i].map(c => String(c == null ? '' : c).trim());
      if (row.filter(Boolean).length < 2) continue;
      const rec = {};
      // A열이 1~6자리 숫자면 교인번호, 아니면 성명
      if (/^\d{1,6}$/.test(row[0])) {
        rec.no = row[0]; rec.name = row[1];
        if (normGender(row[2])) { rec.gender = normGender(row[2]); rec.group = row[3] || ''; }
        else { rec.position = row[2] || ''; rec.group = row[3] || ''; }
      } else {
        rec.name = row[0];
        if (normGender(row[1])) rec.gender = normGender(row[1]); else rec.position = row[1] || '';
        rec.group = row[2] || '';
        rec.note = /^[0-9\-+ ]{7,}$/.test(row[3] || '') ? (row[4] || '') : (row[3] || '');
      }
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
      if (r.gender) exist.gender = r.gender;
      if (r.position) exist.position = r.position;
      if (r.group) exist.group = r.group;
      if (r.note) exist.note = r.note;
      if (r.partner) exist.partner = r.partner;
      if (r.birth) exist.birth = normBirth(r.birth);
      exist.upd = Date.now();
      updated++;
    } else {
      if (!no || used.has(no)) {
        let n = 1; while (used.has(pad4(n))) n++;
        no = pad4(n);
      }
      used.add(no);
      S.members.push({ no, name, partner: r.partner || '', birth: normBirth(r.birth || ''), gender: r.gender || '', position: r.position || '', group: r.group || '', note: r.note || '', upd: Date.now() });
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
    await ensureXlsx();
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
    const body = head.map(r => `<tr><td>${esc(r.no || '')}</td><td>${esc(r.name || '')}</td><td>${esc(r.partner || '')}</td><td>${esc(r.birth || '')}</td><td>${esc(r.gender || '')}</td><td>${esc(r.group || '')}</td><td>${esc(r.note || '')}</td></tr>`).join('');
    openModal({
      title: '엑셀 명단 확인',
      body: `
        <div class="mSum"><b>${esc(file.name)}</b><br>읽은 사람 <b>${records.length}명</b> · 지금 등록된 교인 ${S.members.length}명</div>
        ${positional ? '<p class="warnList">머리글(성명·성별…)을 찾지 못해 첫 열부터 순서대로 넣었습니다. 아래 표를 꼭 확인해 주세요.</p>' : ''}
        <div class="importPreview"><table><thead><tr><th>ID</th><th>이름</th><th>배우자</th><th>생년월일</th><th>성별</th><th>구역</th><th>비고(연말정산등록)</th></tr></thead><tbody>${body}</tbody></table></div>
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

async function downloadTemplate() {
  try { await ensureXlsx(); } catch (e) { toast('엑셀 도구를 불러오지 못했습니다. 인터넷에 연결한 뒤 다시 시도해 주세요', 'err'); return; }
  const aoa = [
    ['ID(교인번호)', '이름', '배우자', '생년월일', '성별', '구역', '비고(연말정산등록)'],
    ['0001', '홍길동', '홍길순', '19800102', '남', '1구역', ''],
    ['0002', '김은혜', '', '', '여', '1구역', ''],
    ['0003', '이준호', '', '', '남', '2구역', '연말정산 등록']
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [{ wch: 13 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 7 }, { wch: 10 }, { wch: 20 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '교인명단');
  XLSX.writeFile(wb, '덕신교회_교인명단_양식.xlsx');
  toast('양식을 내려받았습니다', 'ok');
}

async function exportMembers() {
  if (!S.members.length) { toast('내보낼 교인이 없습니다', 'err'); return; }
  try { await ensureXlsx(); } catch (e) { toast('엑셀 도구를 불러오지 못했습니다. 인터넷에 연결한 뒤 다시 시도해 주세요', 'err'); return; }
  const aoa = [['ID(교인번호)', '이름', '배우자', '생년월일', '성별', '구역', '비고(연말정산등록)']];
  S.members.forEach(m => aoa.push([m.no || '', m.name || '', m.partner || '', m.birth || '', normGender(m.gender), m.group || '', m.note || '']));
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [{ wch: 13 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 7 }, { wch: 10 }, { wch: 20 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '교인명단');
  XLSX.writeFile(wb, `덕신교회_교인명단_${todayStr()}.xlsx`);
  toast(`교인 ${S.members.length}명 명단을 내려받았습니다`, 'ok');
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
  'a4-2x4': { cols: 2, rows: 4, padX: 6, padY: 8, gap: 3 },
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

function currentSpec(st0) {
  const st = st0 || S.settings;
  let p = PRESETS[st.presetId];
  if (!p) {
    const c = st.custom || { cols: 3, rows: 8, padX: 0, padY: 0, gap: 0 };
    p = { cols: +c.cols || 3, rows: +c.rows || 8, padX: +c.padX || 0, padY: +c.padY || 0, gap: +c.gap || 0 };
  }
  const cols = Math.max(1, Math.min(6, p.cols));
  const rows = Math.max(1, Math.min(20, p.rows));
  const padX = Math.max(0, p.padX), padY = Math.max(0, p.padY), gap = Math.max(0, p.gap);
  const lw = (210 - padX * 2 - gap * (cols - 1)) / cols;
  const lh = (297 - padY * 2 - gap * (rows - 1)) / rows;
  const scale = (st.fontScale || 100) / 100;
  const o = st.opts || {};
  const showMode = st.showMode || 'both';
  const fMd = Math.max(2.1, Math.min(lh * 0.16, lw * 0.16, 6.2)) * scale;
  /* 글자 크기를 키우더라도 교인번호·직분 줄이 이름 자리를 너무 잗아먹지 않게 한도 */
  const fXs = Math.max(1.5, Math.min(fMd * 0.58, lh * 0.115));

  /* 라벨 안쪽 실제 여유 (style.css 의 .label padding·margin 과 맞춰 둔다) */
  const padH = 3.2, padV = 2.4, topGap = 0.5, barGap = 1.5;
  const hasTop = !!(o.church || o.item);
  const topH = hasTop ? fXs * 1.45 : 0;                       // 위 줄(교회명·항목명)
  const barH = showMode === 'qr' ? 0 : Math.max(2.6, Math.min(lh * 0.19, 7.6));
  const bodyH = Math.max(3, lh - padV - (hasTop ? topH + topGap : 0) - (barH ? barH + barGap : 0));
  const availW = Math.max(6, lw - padH);
  const qr = showMode === 'bar' ? 0
    : Math.max(6, Math.min(bodyH - 0.4, availW * 0.38, 44));
  const infoW = Math.max(6, availW - (qr ? qr + 1.6 : 0));    // 이름·직분·번호가 들어가는 폭
  return {
    cols, rows, padX, padY, gap, lw, lh, fMd, fXs, qr, barH, topH, topGap, barGap, padH, padV,
    infoW, infoH: bodyH, availW, hasTop,
    perPage: cols * rows, showMode, opts: o, fontScale: st.fontScale || 100
  };
}

/* ─────────── 글자 폭·이름 맞춤 (mm) ─────────── */
/* 한 글자가 차지하는 대략의 폭(em). 한글·한자·전각은 1em, 영문·숫자·기호는 그보다 좌게. */
function emWidth(text) {
  let w = 0;
  for (const ch of String(text == null ? '' : text)) {
    const c = ch.codePointAt(0);
    if (c >= 0x2E80 && c <= 0xA4CF) w += 1;                 // 한글 자모·한자·전각기호
    else if (c >= 0xAC00 && c <= 0xD7A3) w += 1;            // 한글 음절
    else if (c >= 0xFF00 && c <= 0xFF60) w += 1;            // 전각 영문
    else if (ch === ' ') w += 0.3;
    else if (ch >= 'A' && ch <= 'Z') w += 0.66;
    else if (ch >= '0' && ch <= '9') w += 0.56;
    else if (ch >= 'a' && ch <= 'z') w += 0.56;
    else w += 0.42;
  }
  return Math.max(w, 0.6);
}

const NAME_LINE_H = 1.14;   // .lbName line-height 와 맞춤
const LBL_LINE_H = 1.22;    // .lbRole / .lbNo 한 줄 높이 (글자 크기 대비)

/**
 * 이름을 … 없이 다 보이게: 폭에 맞춰 최대 2줄까지 두고,
 * 그래도 넘치면 글자 크기를 필요한 만큼만 줄인다.
 * 실제 글자 폭을 화면에서 한 번 재어 보므로 글꼴·기기 차이에도 잘리지 않는다.
 * (짧은 이름은 원래 크기 그대로)
 */
let _measureHost = null;
function measureHost() {
  if (_measureHost && document.body.contains(_measureHost)) return _measureHost;
  _measureHost = document.createElement('div');
  _measureHost.style.cssText = 'position:absolute;left:-99999px;top:0;width:220mm;visibility:hidden;pointer-events:none;contain:layout style;';
  document.body.appendChild(_measureHost);
  return _measureHost;
}

/* 이름 한 줄 상자의 높이(mm)와 가로 넘침(px)을 실제 레이아웃으로 잰다 */
function measureName(text, fontMm, widthMm) {
  try {
    const host = measureHost();
    const d = document.createElement('div');
    d.style.cssText = 'position:static;width:' + widthMm + 'mm;font-size:' + fontMm + 'mm;line-height:' + NAME_LINE_H
      + ';font-weight:800;letter-spacing:-.2px;white-space:normal;word-break:keep-all;overflow-wrap:anywhere;overflow:hidden;text-align:left;';
    d.textContent = text;
    host.appendChild(d);
    const hmm = d.getBoundingClientRect().height / (96 / 25.4);
    const over = d.scrollWidth - d.clientWidth;
    host.removeChild(d);
    if (!(hmm > 0.05)) return null;          /* 잴 수 없는 화면(인쇄 전용 등) */
    return { hmm: hmm, over: over };
  } catch (e) { return null; }
}

function fitName(name, availW, availH, baseF) {
  const minF = Math.max(1.9, baseF * 0.4);
  let f = baseF, tries = 0;
  while (f >= minF - 1e-6 && tries < 8) {
    const m = measureName(name, f, availW);
    if (!m) break;                                        /* 잴 수 없으면 아래 계산으로 */
    if (m.over <= 0.5 && m.hmm <= availH + 0.2) return { font: f, h: m.hmm };
    if (m.over > 0.5) f = Math.max(minF, f * 0.9);          /* 가로로 넘침 → 줄임 */
    else f = Math.max(minF, (availH / m.hmm) * f * 0.98);   /* 높이 넘침 → 맞춤 */
    tries++;
  }
  /* 마지막 확인 */
  const last = measureName(name, f, availW);
  if (last && last.over <= 0.5 && last.hmm <= availH + 0.2) return { font: f, h: last.hmm };

  /* 잴 수없는 환경(인쇄 전용 등): 글자 폭을 어림해 고른다 */
  const em = emWidth(name);
  for (let g = baseF; g >= minF - 1e-6; g -= 0.05) {
    const lines = Math.max(1, Math.ceil((em * g) / availW - 1e-6));
    if (lines > 2) continue;
    const h = lines * g * NAME_LINE_H;
    if (h > availH) continue;
    return { font: g, h: h };
  }
  const g2 = Math.max(minF, Math.min(baseF, (availW * 2) / em));
  return { font: g2, h: Math.min(availH, 2 * g2 * NAME_LINE_H) };
}

/** 직분·구역·위 줄 글자: 폭에 맞춰 줄이고, 너무 작아지지 않게 한도를 둔다 */
function fitSmallText(text, availW, baseF, minRatio) {
  const f = Math.min(baseF, availW / emWidth(text));
  return Math.max(baseF * (minRatio == null ? 0.66 : minRatio), f);
}


/* 라벨 하나 만들기 */
function buildLabel(member, item, spec) {
  const o = spec.opts || S.settings.opts;
  const showMode = spec.showMode || S.settings.showMode;
  const label = document.createElement('div');
  label.className = 'label mode-' + showMode + (o.border ? ' bordered' : '');
  label.style.width = '100%';
  label.style.height = spec.lh + 'mm';
  label.style.setProperty('--f-md', spec.fMd.toFixed(2) + 'mm');
  label.style.setProperty('--f-xs', spec.fXs.toFixed(2) + 'mm');

  const church = (S.church || '').trim();
  const itemName = (item && item.name) || '';
  // 위 줄
  if (o.church || o.item) {
    const top = document.createElement('div');
    top.className = 'lbTop';
    const topText = (o.church ? church : '') + (o.item ? itemName : '');
    if (topText) {
      const topF = fitSmallText(topText, spec.lw - spec.padH - 1.0, spec.fXs, 0.62);
      top.style.fontSize = topF.toFixed(2) + 'mm';
    }
    if (o.church) {
      const c = document.createElement('span');
      c.className = 'lbChurch';
      c.textContent = church;
      top.appendChild(c);
    }
    if (o.item) {
      const it = document.createElement('span');
      it.className = 'lbItem';
      it.textContent = itemName;
      top.appendChild(it);
    }
    label.appendChild(top);
  }

  const body = document.createElement('div');
  body.className = 'lbBody';

  if (showMode !== 'bar') {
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

  /* 이름·직분·번호가 들어갈 높이를 먼저 잡고, 그 안에 맞추어 이름 글자 크기를 정한다.
     → 이름이 길어도 … 으로 잘리지 않고, 교인번호가 아래 바코드와 겹치지 않는다. */
  const parts = (o.name ? 1 : 0) + (o.role ? 1 : 0) + (o.no ? 1 : 0);
  const smallH = parts > 1 ? (o.role ? 1 : 0) * spec.fXs * LBL_LINE_H + (o.no ? 1 : 0) * spec.fXs * LBL_LINE_H : 0;
  const gapsH = parts > 1 ? (parts - 1) * 0.3 : 0;
  const availH = Math.max(2, (spec.infoH || spec.lh) - smallH - gapsH);

  if (o.name) {
    const n = document.createElement('div');
    n.className = 'lbName';
    n.textContent = member.name;
    const fit = fitName(member.name, spec.infoW || (spec.lw - spec.padH), availH, spec.fMd);
    n.style.fontSize = fit.font.toFixed(2) + 'mm';
    n.style.lineHeight = String(NAME_LINE_H);
    info.appendChild(n);
  }
  if (o.role) {
    const r = document.createElement('div');
    r.className = 'lbRole';
    const roleText = [normGender(member.gender), member.group].filter(Boolean).join(' · ');
    r.textContent = roleText || ' ';
    if (roleText) r.style.fontSize = fitSmallText(roleText, spec.infoW || (spec.lw - spec.padH), spec.fXs, 0.7).toFixed(2) + 'mm';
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

  if (showMode !== 'qr') {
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
  fillSelect($('#itemPickMember'), selectableItems(), i => i.code, i => `${i.code} ${i.name}`, { value: '__all', label: '모든 입력 항목' });
  fillSelect($('#itemPickAll'), selectableItems(), i => i.code, i => `${i.code} ${i.name}`);
  fillSelect($('#itemPickGroup'), selectableItems(), i => i.code, i => `${i.code} ${i.name}`);
  const groups = Array.from(new Set(ms.map(m => m.group || '—'))).sort();
  fillSelect($('#groupPick'), groups, g => g, g => g + (g === '—' ? ' (구역 없음)' : ''));
  fillSelect($('#groupPickMulti'), groups, g => g, g => g + (g === '—' ? ' (구역 없음)' : ''));
  renderLabelItemChips();
  if (typeof renderScanItemSelect === 'function') renderScanItemSelect();
  applyTargetUI();
}

/* ─────────── 라벨: 여러 항목 고르기 ─────────── */
function multiItemCodes() {
  const all = selectableItems().map(i => i.code);
  const sel = S.settings.multiItems;
  if (!Array.isArray(sel)) return all;                 /* 처음에는 전체 선택 */
  return all.filter(c => sel.indexOf(c) >= 0);
}

function setMultiItems(codes) {
  const all = selectableItems().map(i => i.code);
  const uniq = all.filter(c => codes.indexOf(c) >= 0);
  S.settings.multiItems = (uniq.length === all.length) ? null : uniq;   /* 전체면 null 로 */
  save();
  renderLabelItemChips();
  updateLabelCount();
  schedulePreview();
}

function renderLabelItemChips() {
  const host = $('#labelItemChips');
  if (!host) return;
  const its = selectableItems();
  const sel = multiItemCodes();
  host.innerHTML = its.length
    ? its.map(i => `<button type="button" class="itemChip${sel.indexOf(i.code) >= 0 ? ' on' : ''}" data-code="${esc(i.code)}" aria-pressed="${sel.indexOf(i.code) >= 0}">${esc(i.name)}</button>`).join('')
    : '<span class="emptyNote">헌금 항목이 없습니다. 명단 탭에서 항목을 먼저 넣어 주세요.</span>';
  const cnt = $('#multiItemCount');
  if (cnt) {
    cnt.textContent = !its.length ? '0개'
      : (sel.length === its.length ? '전체 ' + its.length + '개' : sel.length + '개 선택');
  }
}

function labelJobCount() {
  return jobsForLabels(true).length;
}

function updateLabelCount() {
  const el = $('#labelCount');
  if (!el) return;
  if (!S.members.length) { el.textContent = '0칸'; return; }
  const n = labelJobCount();
  const spec = currentSpec();
  el.textContent = n ? (n + '칸 · ' + Math.ceil(n / spec.perPage) + '쪽') : '0칸';
}

function applyTargetUI() {
  const t = $('#targetMode').value;
  S.settings.target = t;
  const multi = t === 'allMulti' || t === 'groupMulti';
  $('#targetOne').hidden = t !== 'one';
  $('#targetAll').hidden = t !== 'all';
  $('#scopeAll').hidden = !(t === 'all' || t === 'allMulti');
  $('#targetMulti').hidden = !multi;
  $('#multiGroupBox').hidden = t !== 'groupMulti';
  $('#targetGroup').hidden = t !== 'group';
  $$('#multiOrder button').forEach(b => b.classList.toggle('on', b.dataset.order === (S.settings.multiOrder === 'item' ? 'item' : 'member')));
  updateLabelCount();
}

function jobsForLabels(quiet) {
  const t = $('#targetMode').value;
  const jobs = [];
  const err = msg => { if (!quiet) toast(msg, 'err'); return jobs; };
  if (!S.members.length) return err('먼저 교인 명단을 넣어 주세요');
  const itemByCode = code => S.items.find(i => i.code === code);

  if (t === 'one') {
    const m = S.members.find(x => x.no === $('#memberPick').value);
    if (!m) return err('교인을 골라 주세요');
    const pick = $('#itemPickMember').value;
    const its = pick === '__all' ? selectableItems() : [itemByCode(pick)].filter(Boolean);
    its.forEach(it => jobs.push({ member: m, item: it }));
  } else if (t === 'all') {
    const it = itemByCode($('#itemPickAll').value);
    if (!it) return err('헌금 항목을 골라 주세요');
    const scope = $('#memberScope').value;
    const ms = scope === 'filtered' ? filteredMembers() : S.members;
    ms.forEach(m => jobs.push({ member: m, item: it }));
  } else if (t === 'allMulti' || t === 'groupMulti') {
    /* 전체 교인 · 여러 항목 / 구역·부서별 · 여러 항목 */
    const codes = multiItemCodes();
    const its = S.items.filter(i => codes.indexOf(i.code) >= 0);
    if (!its.length) return err('헌금 항목을 하나 이상 골라 주세요');
    let ms;
    if (t === 'groupMulti') {
      const g = $('#groupPickMulti').value;
      ms = S.members.filter(m => (m.group || '—') === g);
      if (!ms.length) return err('그 구역·부서에 교인이 없습니다');
    } else {
      ms = $('#memberScope').value === 'filtered' ? filteredMembers() : S.members;
      if (!ms.length) return err('검색된 교인이 없습니다 — 검색어를 지우거나 교인 범위를 바꿔 주세요');
    }
    if (S.settings.multiOrder === 'item') {
      its.forEach(it => ms.forEach(m => jobs.push({ member: m, item: it })));
    } else {
      ms.forEach(m => its.forEach(it => jobs.push({ member: m, item: it })));
    }
  } else {
    const g = $('#groupPick').value;
    const it = itemByCode($('#itemPickGroup').value);
    if (!it) return err('헌금 항목을 골라 주세요');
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

/* 저장해 둔 서식 스냅숏으로 규격 만들기 */
function specFromSnapshot(snap) {
  const s = snap || {};
  return currentSpec({
    showMode: s.showMode || 'both',
    presetId: s.presetId || 'a4-3x8',
    custom: s.custom || S.settings.custom,
    fontScale: s.fontScale || 100,
    opts: { ...S.settings.opts, ...(s.opts || {}) }
  });
}

/* 미리보기·인쇄 공용: 라벨 페이지 채우기 */
function fillGridPages(scroller, jobs, spec, forPrint) {
  scroller.innerHTML = '';
  const pages = paginate(jobs.length, spec.perPage);
  pages.forEach(range => {
    let host;
    if (forPrint) {
      host = document.createElement('div');
      host.className = 'page';
    } else {
      const wrap = document.createElement('div');
      wrap.className = 'pvWrap';
      host = document.createElement('div');
      host.className = 'pvPage';
      wrap.appendChild(host);
      scroller.appendChild(wrap);
    }
    const inner = document.createElement('div');
    inner.className = 'pInner';
    inner.style.padding = `${spec.padY}mm ${spec.padX}mm`;
    inner.style.gap = `${spec.gap}mm`;
    inner.style.gridTemplateColumns = `repeat(${spec.cols}, 1fr)`;
    inner.style.gridAutoRows = `${spec.lh}mm`;
    for (let i = range[0]; i < range[1]; i++) inner.appendChild(buildLabel(jobs[i].member, jobs[i].item, spec));
    host.appendChild(inner);
    if (forPrint) scroller.appendChild(host);
  });
  return pages.length;
}

function renderPreview() {
  const jobs = jobsForLabels();
  if (!jobs.length) return;
  if (jobs.length > 1500) { toast('한 번에 1,500칸까지만 미리 볼 수 있습니다', 'err'); return; }
  previewJobs = jobs;
  const spec = currentSpec();
  const n = fillGridPages($('#previewScroller'), jobs, spec, false);

  $('#previewCard').hidden = false;
  $('#pageInfo').textContent = n + '쪽';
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
  fillGridPages(root, jobs, spec, true);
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
  if (n) {
    it = S.items.find(i => i.code === n) || S.items.find(i => i.code === pad2(n)) || null;
    if (!it && LEGACY_ITEM_MAP[n]) it = S.items.find(i => i.code === LEGACY_ITEM_MAP[n]) || null;
  }
  if (!it) it = S.items.find(i => i.name === t) || null;
  if (!it && LEGACY_NAME_MAP[t]) it = S.items.find(i => i.code === LEGACY_NAME_MAP[t]) || null;
  if (!it) it = S.items.find(i => i.name.indexOf(t) >= 0 && t.length >= 2) || null;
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
    const m1 = raw.match(/^(\d{2,6})\s*[-_/ ]\s*(\d{1,6})$/);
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

/* 헌금 종류 고정 — 고른 항목과 🔒 고정 상태를 localStorage 에 남져 새로고침·다음 교인 조회·집계 추가 뒤에도 유지 */
const SCAN_ITEM_LS = 'deoksin_barcode_scan_item';
let scanItemState = { code: '', locked: true };
function loadScanItemState() {
  try {
    const o = JSON.parse(localStorage.getItem(SCAN_ITEM_LS) || 'null');
    if (o && typeof o === 'object') scanItemState = { code: String(o.code || ''), locked: o.locked !== false };
  } catch (e) { }
  if (!itemByCode(scanItemState.code)) scanItemState.code = '';
}
function saveScanItemState() { try { localStorage.setItem(SCAN_ITEM_LS, JSON.stringify(scanItemState)); } catch (e) { } }
function selectedScanItem() { return itemByCode(scanItemState.code) || selectableItems()[0] || null; }
function renderScanItemSelect(valueOverride) {
  const sel = $('#scanItemSelect'); if (!sel) return;
  const its = selectableItems();
  sel.innerHTML = its.map(x => `<option value="${esc(x.code)}">${esc(x.code)} ${esc(x.name)}</option>`).join('');
  const want = valueOverride != null ? String(valueOverride) : scanItemState.code;
  const has = c => c && its.some(x => x.code === c);
  if (has(want)) sel.value = want;
  else if (has(scanItemState.code)) sel.value = scanItemState.code;
  else if (its.length) sel.value = its[0].code;
  const chk = $('#chkLockItem'); if (chk) chk.checked = !!scanItemState.locked;
}
function scanItemWarn(show) { const w = $('#scanItemWarn'); if (w) w.hidden = !show; }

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

  // 라벨의 항목을 못 찾았을 때만 경고하고, 아래 ‘헌금 종류’ 선택값으로 고르게 한다
  const it = item || null;
  current = {
    member, item: it, raw: text, format: format || '',
    needItem: !it, manual: false,
    partner: member.partner || '', birth: member.birth || '',
    dupDay: it ? existsToday(member.no, it.code, $('#entryDate').value || todayStr()) : false
  };
  renderScanResult();
  beep(current.dupDay ? 'warn' : 'ok');
  if (navigator.vibrate) { try { navigator.vibrate(current.dupDay ? [60, 50, 60] : 45); } catch (e) { } }
}

/* 숫자패드·수동 교인번호 조회 — 라벨 항목이 없으니 ‘헌금 종류’ 선택값(고정 포함)을 그대로 쓴다.
   수동 조회에서는 ‘라벨의 항목을 찾지 못했습니다’ 경고를 띄우지 않는다. */
function lookupMemberById(raw) {
  const d = digits(raw);
  if (!d) { toast('교인번호를 입력해 주세요', 'err'); const inp = $('#idPadInput'); if (inp) inp.focus(); return; }
  const typed = pad4(parseInt(d, 10));
  const m = findMember(d);
  if (!m) {
    beep('warn'); setScanStatus('명단에 없음', 'err');
    toast('교인번호 ' + typed + '이(가) 명단에 없습니다. 명단 탭에서 번호를 확인해 주세요', 'err');
    return;
  }
  const it = selectedScanItem();
  current = {
    member: m, item: it, raw: '교인번호 ' + typed, format: 'KEYPAD', manual: true,
    needItem: !it,
    partner: m.partner || '', birth: m.birth || '',
    dupDay: it ? existsToday(m.no, it.code, $('#entryDate').value || todayStr()) : false
  };
  const inp = $('#idPadInput'); if (inp) inp.value = '';
  setScanStatus('조회됨', 'live');
  renderScanResult();
  beep(current.dupDay ? 'warn' : 'ok');
  if (navigator.vibrate) { try { navigator.vibrate(current.dupDay ? [60, 50, 60] : 45); } catch (e) { } }
  setTimeout(() => { const c = $('#resultCard'); if (c && c.scrollIntoView) c.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 40);
}

function renderScanResult(keepAmount) {
  const box = $('#scanResult');
  if (!current) {
    box.className = 'scanResult empty';
    box.innerHTML = '<p class="muted">아직 인식된 라벨이 없습니다.<br>교인번호를 누르고 조회하거나 라벨을 스캔하면 교인과 헌금 항목이 자동으로 나타납니다.</p>';
    $('#amountBox').hidden = true;
    amtDigits = '';
    const inp = $('#amountInput'); if (inp) { inp.value = ''; inp.dataset.raw = ''; }
    scanItemWarn(false);
    renderScanItemSelect();          /* 고정해 둔 헌금 종류로 되돌린다 */
    return;
  }
  const m = current.member, it = current.item;
  const secPath = it ? itemPathText(it) : '';
  box.className = 'scanResult';
  box.innerHTML = `
    <div class="who">
      <span class="no">${esc(m.no)}</span>
      <div style="min-width:0">
        <b>${esc(m.name)}${m.gender ? `<span class="genderTag">${esc(m.gender)}</span>` : ''}</b>
        <span class="role">${esc([m.gender, m.group].filter(Boolean).join(' · ') || '')}</span>
      </div>
    </div>
    <div class="noteLine${m.note ? '' : ' empty'}" id="scanNoteLine">
      <span class="noteLabel">비고(연말정산등록)</span>
      <b class="noteVal" id="scanNoteVal">${m.note ? esc(m.note) : '없음'}</b>
      <button type="button" class="noteEdit" id="btnScanNoteEdit" data-no="${esc(m.no)}" title="비고(연말정산등록) 수정" aria-label="비고(연말정산등록) 수정">✏️</button>
    </div>
    <div class="what">
      ${it ? `<span class="item">${esc(it.name)}</span>` : '<span class="item" style="background:#fff6e8;color:#b4551b;border-color:#f3dfb8">항목 확인</span>'}
      <span class="code">${esc(current.raw)}</span>
    </div>
    ${it && secPath && secPath !== it.name ? `<div class="dmPath">📂 ${esc(secPath)}</div>` : ''}
    <div class="grid2 dmScanRow">
      <label class="field"><span>배우자</span><input id="scanPartner" type="text" maxlength="20" value="${esc(current.partner || '')}" placeholder="배우자 (선택)"></label>
      <label class="field"><span>생년월일</span><input id="scanBirth" type="text" inputmode="numeric" maxlength="8" value="${esc(current.birth || '')}" placeholder="YYYYMMDD"></label>
    </div>
    ${current.dupDay ? `<div class="dup">⚠️ ${esc($('#entryDate').value || todayStr())}에 같은 교인·같은 항목이 이미 있습니다. 중복이면 추가하지 마세요.</div>` : ''}`;
  $('#amountBox').hidden = false;
  if (keepAmount) { const inp = $('#amountInput'); inp.value = amtDigits ? won(amtDigits) : ''; }
  else setAmount('');
  scanItemWarn(!!current.needItem);
  renderScanItemSelect(it ? it.code : null);
  const pEl = $('#scanPartner'), bEl = $('#scanBirth');
  if (pEl) pEl.addEventListener('input', () => { if (current) current.partner = pEl.value; });
  if (bEl) bEl.addEventListener('input', () => {
    const d = digits(bEl.value).slice(0, 8); if (bEl.value !== d) bEl.value = d;
    if (current) current.birth = d;
  });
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
  if (!current) { toast('먼저 교인번호를 조회하거나 라벨을 스캔해 주세요', 'err'); return; }
  const amount = readAmount();
  if (!amount) { toast('금액을 입력해 주세요', 'err'); $('#amountInput').focus(); return; }
  const date = $('#entryDate').value || todayStr();
  const service = $('#entryService').value;
  const memo = $('#scanMemo').value.trim();
  const m = current.member;
  let it = current.item;
  if (!it) {
    const pick = $('#scanItemSelect');
    it = pick ? itemByCode(pick.value) : null;
    if (!it) { toast('헌금 항목을 골라 주세요', 'err'); return; }
  }
  const sec = itemSections(it);
  const yearRaw = digits(($('#entryYear') || {}).value || '');
  const weekRaw = digits(($('#entryWeek') || {}).value || '');
  const partRaw = digits(($('#entryPart') || {}).value || '');
  const year = yearRaw ? Number(yearRaw) : yearOfDate(date);
  const week = weekRaw ? Number(weekRaw) : isoWeekOf(date);
  const part = partRaw ? Number(partRaw) : partFromService(service);
  const countman = (($('#entryCountman') || {}).value || '').trim();
  const bank = (($('#entryBank') || {}).value || '').trim();
  const partner = String(current.partner != null ? current.partner : (($('#scanPartner') || {}).value || '')).trim();
  const birth = digits(current.birth != null ? current.birth : (($('#scanBirth') || {}).value || '')).slice(0, 8);
  S.entries.push({
    id: uid(),
    date, service,
    memberNo: m.no, name: m.name, position: m.position || '', gender: m.gender || '', group: m.group || '',
    itemCode: it.code, itemName: it.name,
    section1: sec.section1, section2: sec.section2, section3: sec.section3, section4: sec.section4,
    year, week, part: part === '' ? '' : part,
    partner, birth, countman, bank,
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
  if ($('#camDetails') && $('#camDetails').open) $('#usbInput').focus();
}

/* ─────────── 집계 목록 ─────────── */
function entriesOf(date) {
  return S.entries
    .filter(e => e.date === date)
    .sort((a, b) => (b.ts || 0) - (a.ts || 0));
}

/* 헌금 종류별 그룹 펼침 상태 — 메모리에만 기억한다(앱을 새로 열면 모두 접힘) */
const entryGroupOpen = {};
function entryGroupName(e) { return e.itemName || '기타'; }

function renderEntries() {
  const date = $('#entryDate').value || todayStr();
  const list = entriesOf(date);
  $('#todayCount').textContent = list.length + '건';
  const total = list.reduce((s, e) => s + (+e.amount || 0), 0);

  /* 헌금 종류별 그룹 */
  const groups = {};
  list.forEach(e => { const k = entryGroupName(e); (groups[k] = groups[k] || []).push(e); });
  const names = Object.keys(groups);

  /* 전체 합계 배지 */
  $('#todaySummary').innerHTML = list.length
    ? `<span class="chip total" id="todayTotal">전체 합계 <b>${won(total)}원</b></span>` +
      `<span class="chip">${list.length}건 · ${names.length}가지</span>`
    : '';

  if (!list.length) {
    $('#entryList').innerHTML = '<p class="emptyNote">이 날짜에 기록이 없습니다.</p>';
    if (window.BarcodeDocs && window.BarcodeDocs.onDataChange) { try { window.BarcodeDocs.onDataChange(); } catch (e) { } }
    return;
  }

  /* 항목 순서(명단 항목 순서)대로 그룹을 늘어놓는다 — 목록에 없는 항목은 뒤에 가나다순 */
  const rank = {};
  (S.items || []).forEach((it, i) => { const nm = it && it.name; if (nm && !(nm in rank)) rank[nm] = i; });
  names.sort((a, b) => {
    const ra = (a in rank) ? rank[a] : 9999, rb = (b in rank) ? rank[b] : 9999;
    return ra - rb || String(a).localeCompare(String(b), 'ko');
  });

  $('#entryList').innerHTML = names.map((nm, i) => {
    const rows = groups[nm];
    const sum = rows.reduce((s, e) => s + (+e.amount || 0), 0);
    const open = !!entryGroupOpen[nm];
    const head = `${i + 1}. ${esc(nm)} <i class="egDot">·</i> <b class="egCnt">${rows.length}건</b> <i class="egDot">·</i> <b class="egSum">${won(sum)}원</b>`;
    const body = rows.map(e => `
        <div class="entryRow" data-id="${e.id}">
          <span class="eNo">${esc(e.memberNo)}</span>
          <div class="eName">${esc(e.name)}<small>${esc([e.service, e.memo].filter(Boolean).join(' · '))}</small></div>
          <span class="eAmt">${won(e.amount)}</span>
          <button class="del" type="button" data-act="del" title="삭제">✕</button>
        </div>`).join('');
    return `
    <div class="entryGroup${open ? ' open' : ''}" data-group="${esc(nm)}">
      <button class="egHead" type="button" data-act="toggle" aria-expanded="${open ? 'true' : 'false'}">
        <span class="egTitle">${head}</span>
        <span class="egArrow" aria-hidden="true">${open ? '▴' : '▾'}</span>
      </button>
      <div class="egRows"${open ? '' : ' hidden'}>${body}
      </div>
    </div>`;
  }).join('');
  if (window.BarcodeDocs && window.BarcodeDocs.onDataChange) { try { window.BarcodeDocs.onDataChange(); } catch (e) { } }
}

function bankOptionsHtml() { return BANK_LIST.map(b => `<option value="${esc(b)}"></option>`).join(''); }

function editEntry(id) {
  const e = S.entries.find(x => x.id === id);
  if (!e) return;
  const d = entryDimode(e);
  const cur = resolveEntryItem(e);
  let its = selectableItems();
  if (cur && its.indexOf(cur) < 0) its = [cur].concat(its);
  const curCode = cur ? cur.code : '';
  const svc = SERVICE_LIST.indexOf(e.service) >= 0 ? e.service : '주일1부';
  const itemOpts = its.map(i => `<option value="${esc(i.code)}"${i.code === curCode ? ' selected' : ''}>${esc(i.code)} ${esc(i.name)}</option>`).join('')
    + (cur ? '' : `<option value="" selected>${esc(e.itemName || '항목')} (목록에 없음)</option>`);
  openModal({
    title: '기록 수정',
    body: `
      <div class="mSum"><b>${esc(e.name)}</b> · ${esc(e.itemName)} · ${esc(e.date)}</div>
      <div class="grid2">
        <label class="field"><span>날짜</span><input id="eDate" type="date" value="${esc(e.date || todayStr())}"></label>
        <label class="field"><span>예배</span>
          <select id="eSvc">${SERVICE_LIST.map(s => `<option${s === svc ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select>
        </label>
        <label class="field"><span>금액</span><input id="eAmt" type="text" inputmode="numeric" value="${won(e.amount)}"></label>
        <label class="field"><span>헌금 항목</span><select id="eItem">${itemOpts}</select></label>
      </div>
      <div class="hintLine" id="eItemPath">📂 ${esc(cur ? itemPathText(cur) : e.itemName || '')}</div>
      <div class="grid2">
        <label class="field"><span>회계연도</span><input id="eYear" type="number" min="2000" max="2100" value="${esc(d.year)}"></label>
        <label class="field"><span>주</span><input id="eWeek" type="number" min="1" max="53" value="${esc(d.week)}"></label>
        <label class="field"><span>부</span><input id="ePart" type="number" min="1" max="20" value="${esc(d.part)}"></label>
        <label class="field"><span>계전자</span><input id="eCountman" type="text" maxlength="20" value="${esc(e.countman || '')}"></label>
        <label class="field"><span>배우자</span><input id="ePartner" type="text" maxlength="20" value="${esc(d.partner)}"></label>
        <label class="field"><span>생년월일</span><input id="eBirth" type="text" inputmode="numeric" maxlength="8" value="${esc(e.birth !== undefined ? digits(e.birth).slice(0, 8) : d.receit)}" placeholder="YYYYMMDD"></label>
        <label class="field" style="grid-column:1/-1"><span>은행 (계좌이체 등)</span><input id="eBank" type="text" list="bankListEdit" maxlength="20" value="${esc(e.bank || '')}"></label>
      </div>
      <datalist id="bankListEdit">${bankOptionsHtml()}</datalist>
      <label class="field block"><span>비고</span><input id="eMemo" type="text" maxlength="40" value="${esc(e.memo || '')}"></label>`,
    actions: [
      { label: '취소', cls: 'ghost' },
      {
        label: '저장', cls: 'primary', onClick: () => {
          const a = parseInt(digits($('#eAmt').value), 10) || 0;
          if (!a) { toast('금액을 입력해 주세요', 'err'); return; }
          e.amount = a;
          e.date = $('#eDate').value || e.date;
          e.service = $('#eSvc').value;
          const sel = $('#eItem');
          const it = sel && sel.value ? itemByCode(sel.value) : null;
          if (it) {
            const sec = itemSections(it);
            e.itemCode = it.code; e.itemName = it.name;
            e.section1 = sec.section1; e.section2 = sec.section2; e.section3 = sec.section3; e.section4 = sec.section4;
          }
          e.memo = $('#eMemo').value.trim();
          const yr = digits($('#eYear').value); e.year = yr ? Number(yr) : '';
          const wk = digits($('#eWeek').value); e.week = wk ? Number(wk) : '';
          const pt = digits($('#ePart').value); e.part = pt ? Number(pt) : '';
          e.countman = ($('#eCountman').value || '').trim();
          e.bank = ($('#eBank').value || '').trim();
          e.partner = ($('#ePartner').value || '').trim();
          e.birth = digits($('#eBirth').value).slice(0, 8);
          e.upd = Date.now();
          save(); renderEntries(); updateExportCount();
          closeModal();
          toast('수정했습니다', 'ok');
        }
      }
    ],
    onOpen: () => {
      const dt = $('#eDate'), sv = $('#eSvc'), bw = $('#eBirth');
      if (dt) dt.addEventListener('change', () => {
        if ($('#eYear')) $('#eYear').value = yearOfDate(dt.value);
        if ($('#eWeek')) $('#eWeek').value = isoWeekOf(dt.value);
      });
      if (sv) sv.addEventListener('change', () => { if ($('#ePart')) $('#ePart').value = partFromService(sv.value); });
      if (bw) bw.addEventListener('input', () => { const d = digits(bw.value).slice(0, 8); if (bw.value !== d) bw.value = d; });
      const sel = $('#eItem');
      if (sel) sel.addEventListener('change', () => {
        const it = itemByCode(sel.value);
        const p = $('#eItemPath'); if (p) p.textContent = '📂 ' + (it ? itemPathText(it) : '');
      });
    }
  });
}

/* ─────────── 내보내기: 열 구성 ─────────── */
function renderColEditor() {
  const list = $('#colList');
  if (!list) return;
  const cols = S.settings.dimode.cols;
  list.innerHTML = cols.map((c, i) => `
    <div class="colRow" data-i="${i}">
      <input type="checkbox" data-act="on" ${c.on ? 'checked' : ''} aria-label="${esc(c.label)} 사용">
      <span class="ckey">${esc(c.key)}</span>
      <input type="text" data-act="label" value="${esc(c.label)}" maxlength="14">
      <button class="cbtn" type="button" data-act="up" ${i === 0 ? 'disabled' : ''}>↑</button>
      <button class="cbtn" type="button" data-act="dn" ${i === cols.length - 1 ? 'disabled' : ''}>↓</button>
    </div>`).join('');
  if ($('#colStat')) $('#colStat').textContent = cols.filter(c => c.on).length + '열 사용';
}

function renderPresetSelect() {
  const sel = $('#dimodePreset');
  if (!sel) return;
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
  $('#expCount').textContent = n ? `${n}건 · 디모데 「헌금목록」 16열(2줄 헤더)로 내보낼 수 있습니다` : '아직 내보낼 기록이 없습니다';
}

/* ─────────── 디모데 「헌금목록」 양식 (cashInputSample.xls와 같은 2줄 헤더 · 16열) ─────────── */
const DIMODE_COL_W = [9, 5, 4, 11, 14, 14, 14, 14, 7, 14, 11, 12, 16, 10, 12, 11];
function dimodeRowOf(e) {
  const d = entryDimode(e);
  return [d.year, d.week, d.part, d.iodate1, d.section1, d.section2, d.section3, d.section4, d.iopersid, d.iopers, d.money, d.partner, d.etc, d.countman, d.obankName, d.receit];
}
function dimodeAoa(entries) {
  const aoa = [DIMODE_HEAD1.slice(), DIMODE_HEAD2.slice()];
  entries.forEach(e => aoa.push(dimodeRowOf(e)));
  return aoa;
}
function dimodeSheetOf(entries) {
  const aoa = dimodeAoa(entries);
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = DIMODE_COL_W.map(w => ({ wch: w }));
  /* 금액(K열, 0부터 10)은 천단위 구분 숫자 서식 */
  for (let r = 2; r < aoa.length; r++) {
    const cell = ws[XLSX.utils.encode_cell({ r, c: 10 })];
    if (cell && typeof cell.v === 'number') cell.z = '#,##0';
  }
  return ws;
}

async function buildExcel() {
  try { await ensureXlsx(); } catch (e) { toast('엑셀 도구를 불러오지 못했습니다. 인터넷에 연결한 뒤 다시 시도해 주세요', 'err'); return; }
  const entries = exportRangeEntries();
  if (!entries.length) { toast('해당 기간에 기록이 없습니다', 'err'); return; }

  const ws = dimodeSheetOf(entries);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '헌금목록');

  if ($('#optSummarySheet') && $('#optSummarySheet').checked) {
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
  toast(`${entries.length}건 디모데 엑셀을 만들었습니다`, 'ok');
}

function buildDimodeCsv() {
  const entries = exportRangeEntries();
  if (!entries.length) { toast('해당 기간에 기록이 없습니다', 'err'); return; }
  const rows = dimodeAoa(entries);
  const csv = '\ufeff' + rows.map(r => r.map(v => {
    const s = String(v == null ? '' : v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }).join(',')).join('\r\n');
  saveBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `디모데헌금목록_${$('#expFrom').value || 'all'}_${$('#expTo').value || todayStr()}.csv`);
  toast('디모데 헌금목록 CSV를 내려받았습니다', 'ok');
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

/* 집계표 인쇄 — 서식은 docs.js 가 만든다 */
function printReport() {
  if (window.BarcodeDocs) window.BarcodeDocs.printKind('report');
  else toast('인쇄 서식을 불러오지 못했습니다', 'err');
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
function syncDimodeAutoFields() {
  const date = ($('#entryDate') && $('#entryDate').value) || todayStr();
  const svc = ($('#entryService') && $('#entryService').value) || '주일1부';
  const set = (sel, v) => { const el = $(sel); if (el && document.activeElement !== el) el.value = (v == null ? '' : v); };
  set('#entryYear', yearOfDate(date));
  set('#entryWeek', isoWeekOf(date));
  set('#entryPart', partFromService(svc));
}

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
  $$('#multiOrder button').forEach(b => b.classList.toggle('on', b.dataset.order === (st.multiOrder === 'item' ? 'item' : 'member')));
  renderLabelItemChips();
  $('#entryService').value = st.lastService || '주일1부';
  $('#entryDate').value = $('#entryDate').value || todayStr();
  const gateName = (window.BarcodeGate && window.BarcodeGate.name) || '';
  const dmCfg = st.dimode || {};
  const cmEl = $('#entryCountman');
  if (cmEl && document.activeElement !== cmEl) cmEl.value = dmCfg.countman || gateName || (S.access && S.access.admin) || '';
  const bkEl = $('#entryBank');
  if (bkEl && document.activeElement !== bkEl) bkEl.value = dmCfg.bank || '';
  syncDimodeAutoFields();
  const doc = st.doc || {};
  if ($('#docChurch')) $('#docChurch').value = S.church || '';
  if ($('#docTitle')) $('#docTitle').value = doc.title || '수입내역서';
  const sign = Array.isArray(doc.sign) ? doc.sign : ['계수', '재정부', '담임목사'];
  ['#docSign1', '#docSign2', '#docSign3'].forEach((sel, i) => { if ($(sel)) $(sel).value = sign[i] || ''; });
  if ($('#optIncomeStats')) $('#optIncomeStats').checked = !!doc.withStats;
  if ($('#optFormBg')) $('#optFormBg').checked = !!doc.formBg;
  if ($('#formTop')) $('#formTop').value = doc.formTop != null ? doc.formTop : 55;
  if ($('#formLeft')) $('#formLeft').value = doc.formLeft != null ? doc.formLeft : 18;
  if ($('#formWidth')) $('#formWidth').value = doc.formWidth != null ? doc.formWidth : 174;
  if ($('#formFont')) $('#formFont').value = doc.formFont != null ? doc.formFont : 9.5;
  renderColEditor();
  renderPresetSelect();
}

function renderAll() {
  $('#noMemberHint').hidden = S.members.length > 0;
  loadScanItemState();
  renderScanItemSelect();
  renderMembers(); renderItems(); renderLabelSelectors();
  renderEntries(); renderColEditor(); renderPresetSelect(); updateExportCount();
  renderPrintQueue(); renderFormats(); renderSaveBadge('saved'); renderStorageInfo();
  if (window.BarcodeDocs) { window.BarcodeDocs.renderStats(); window.BarcodeDocs.renderFormPanel(); window.BarcodeDocs.renderEnvelopeSelect(); window.BarcodeDocs.renderDocFilters(); }
  if (window.BarcodeRecords) { try { window.BarcodeRecords.render(); } catch (e) { } }
  renderSyncCard();
}

function renderStorageInfo() {
  const el = $('#storageInfo');
  if (el) el.textContent = storageSummary();
}

function storageSummary() {
  const last = S.savedAt ? new Date(S.savedAt) : null;
  const t = last ? `${String(last.getHours()).padStart(2, '0')}:${String(last.getMinutes()).padStart(2, '0')}` : '—';
  return `교인 ${S.members.length}명 · 항목 ${S.items.length}개 · 집계 ${S.entries.length}건 · 인쇄 대기함 ${S.printQueue.length}개 · 마지막 저장 ${t}`;
}

/* ─────────── 인쇄 대기함 ─────────── */
const QUEUE_KIND_LABEL = {
  labels: '🏷️ 라벨',
  envelope: '✉️ 봉투 라벨',
  receipt: '🧾 접수 확인표',
  weekly: '📊 주간 보고서',
  report: '🧮 기간 집계표',
  sheet: '📋 헌금 집계표',
  income: '📄 수입내역서',
  stats: '📈 항목별 통계',
  bulletin: '📋 주보 명단'
};

function dateRange(fromEl, toEl) {
  const from = (fromEl && fromEl.value) || '';
  const to = (toEl && toEl.value) || '';
  return { from: from || '0000-01-01', to: to || '9999-12-31', rawFrom: from, rawTo: to };
}

function entriesInRange(from, to) {
  const f = from || '0000-01-01', t = to || '9999-12-31';
  return S.entries.filter(e => e.date >= f && e.date <= t)
    .sort((a, b) => (a.date + (a.service || '') + (a.memberNo || '')).localeCompare(b.date + (b.service || '') + (b.memberNo || '')));
}

function queueAdd(item) {
  const q = {
    id: uid(),
    at: Date.now(),
    printedAt: 0,
    ...item
  };
  S.printQueue.push(q);
  save(); renderPrintQueue();
  return q;
}

function queueRemove(id) {
  markDel('queue', id);
  S.printQueue = S.printQueue.filter(q => q.id !== id);
  save(); renderPrintQueue();
}

function queueTitle(q) {
  const base = QUEUE_KIND_LABEL[q.kind] || q.kind;
  const split = q.split && q.kind === 'income' ? ' (항목별 따로)' : '';
  const items = Array.isArray(q.itemFilter) && q.itemFilter.length ? ' · ' + q.itemFilter.join('·') : '';
  return base + split + items + (q.period && q.period.rawFrom ? ' · ' + q.period.rawFrom + '~' + q.period.rawTo : '');
}

function renderPrintQueue() {
  const list = $('#queueList');
  if (!list) return;
  const n = S.printQueue.length;
  $('#queueCount').textContent = n + '개';
  const btnAll = $('#btnQueuePrintAll'), btnClear = $('#btnQueueClear');
  if (btnAll) btnAll.disabled = !n;
  if (btnClear) btnClear.disabled = !n;
  if (!n) {
    list.innerHTML = '<p class="emptyNote">대기함이 비었습니다.<br>라벨 탭이나 추가 서식에서 <b>담기</b>를 누르면 여기에 모입니다.</p>';
    return;
  }
  list.innerHTML = S.printQueue.slice().sort((a, b) => (a.at || 0) - (b.at || 0)).map(q => `
    <div class="qRow" data-id="${esc(q.id)}">
      <div class="qMain">
        <b>${esc(queueTitle(q))}</b>
        <small>${esc((q.count ? q.count + '칸 · ' : '') + (q.sheet ? q.sheet + '쪽 · ' : '') + clockLabel(q.at) + (q.printedAt ? ' · 인쇄 ' + clockLabel(q.printedAt) : ''))}</small>
      </div>
      <div class="qAct">
        <button type="button" data-act="preview" title="미리보기">👀</button>
        <button type="button" data-act="print" title="인쇄">🖨</button>
        <button type="button" data-act="del" title="빼기">🗑</button>
      </div>
    </div>`).join('');
}

/* 라벨 탭에서 지금 고른 라벨들을 인쇄 대기함에 담기 */
function queueCurrentLabels() {
  const jobs = jobsForLabels();
  if (!jobs.length) return;
  if (jobs.length > 3000) { toast('한 번에 3,000칸까지 담을 수 있습니다', 'err'); return; }
  const spec = labelSnapshot();
  queueAdd({
    kind: 'labels',
    count: jobs.length,
    spec,
    church: S.church,
    sheetTitle: formatPresetName(spec),
    jobs: jobs.map(j => ({ no: j.member.no, itemCode: j.item.code }))
  });
  toast(jobs.length + '칸을 인쇄 대기함에 담았습니다 · 인쇄함 탭에서 확인', 'ok');
}

/* ─────────── 내 서식 ─────────── */
function labelSnapshot() {
  const st = S.settings;
  return {
    showMode: st.showMode,
    presetId: PRESETS[st.presetId] ? st.presetId : 'custom',
    custom: { ...st.custom },
    fontScale: st.fontScale,
    opts: { ...st.opts }
  };
}

function formatPresetName(snap) {
  const sp = specFromSnapshot(snap);
  const base = PRESETS[snap.presetId] ? ($('#preset option[value="' + snap.presetId + '"]') || {}).textContent : null;
  const size = (base || (sp.cols + '열 · ' + sp.rows + '줄')).trim();
  const parts = [size];
  if (snap.showMode === 'qr') parts.push('QR만');
  else if (snap.showMode === 'bar') parts.push('막대만');
  if (snap.fontScale !== 100) parts.push(snap.fontScale + '%');
  return parts.join(' · ');
}

function renderFormats() {
  const list = $('#formatList');
  if (!list) return;
  const n = S.printFormats.length;
  $('#formatCount').textContent = n + '개';
  const now = $('#formatNow');
  if (now) now.textContent = '지금 설정: ' + formatPresetName(labelSnapshot());
  if (!n) {
    list.innerHTML = '<p class="emptyNote">저장한 서식이 없습니다.<br>라벨 규격·글자 크기를 맞춘 뒤 <b>내 서식으로 저장</b>을 누르세요.</p>';
    return;
  }
  list.innerHTML = S.printFormats.slice().sort((a, b) => (b.at || 0) - (a.at || 0)).map(f => `
    <div class="fmtRow" data-id="${esc(f.id)}">
      <div class="fmtMain"><b>${esc(f.name)}</b><small>${esc(formatPresetName(f))}</small></div>
      <div class="fmtAct">
        <button type="button" data-act="load" class="btn small primary">불러오기</button>
        <button type="button" data-act="del" title="삭제">🗑</button>
      </div>
    </div>`).join('');
}

function saveCurrentFormat() {
  const snap = labelSnapshot();
  openModal({
    title: '내 서식으로 저장',
    body: `<label class="field block"><span>서식 이름</span><input id="fmtName" type="text" maxlength="24" placeholder="예: 주일 헌금 라벨"></label>
      <div class="mSum">${esc(formatPresetName(snap))}</div>`,
    actions: [
      { label: '취소', cls: 'ghost' },
      {
        label: '저장', cls: 'primary', onClick: () => {
          const name = $('#fmtName').value.trim();
          if (!name) { toast('이름을 넣어 주세요', 'err'); return; }
          const old = S.printFormats.find(f => f.name === name);
          if (old) { markDel('format', old.id); S.printFormats = S.printFormats.filter(f => f.id !== old.id); }
          S.printFormats.push({ id: uid(), name, at: Date.now(), ...snap });
          save(); renderFormats(); closeModal(); toast('서식을 저장했습니다', 'ok');
        }
      }
    ],
    onOpen: () => setTimeout(() => { const f = $('#fmtName'); if (f) f.focus(); }, 120)
  });
}

function applyFormat(f) {
  const st = S.settings;
  st.showMode = f.showMode || st.showMode;
  st.presetId = f.presetId === 'custom' ? 'custom' : (PRESETS[f.presetId] ? f.presetId : 'custom');
  if (f.custom) st.custom = { ...st.custom, ...f.custom };
  st.fontScale = f.fontScale || 100;
  if (f.opts) st.opts = { ...st.opts, ...f.opts };
  save(); applySettingsToUI(); goTab('labels'); schedulePreview(); renderFormats();
  toast('“' + f.name + '” 서식을 불러왔습니다', 'ok');
}

/* ─────────── 동기화 카드 ─────────── */
function renderSyncCard() {
  if (window.BarcodeSync) { try { window.BarcodeSync.render(); return; } catch (e) { } }
  const pill = $('#syncPill'); if (pill) { pill.textContent = '연결 안 됨'; pill.className = 'pill'; }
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
    const Z = await ensureZXing();
    const hints = new Map();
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
  await ensureZXing();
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
  /* 교인번호 숫자패드 · 직접 조회 */
  const idInp = $('#idPadInput');
  if (idInp) {
    idInp.addEventListener('input', () => { const d = digits(idInp.value).slice(0, 6); if (idInp.value !== d) idInp.value = d; });
    idInp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); lookupMemberById(idInp.value); } });
  }
  if ($('#btnIdGo')) $('#btnIdGo').addEventListener('click', () => lookupMemberById($('#idPadInput').value));
  if ($('#idPad')) $('#idPad').addEventListener('click', e => {
    const b = e.target.closest('button[data-idkey]');
    if (!b || !idInp) return;
    const k = b.dataset.idkey;
    if (k === 'back') idInp.value = digits(idInp.value).slice(0, -1);
    else if (k === 'clear') idInp.value = '';
    else idInp.value = (digits(idInp.value) + k).slice(0, 6);
  });
  /* 접는 카메라 영역 — 접으면 카메라를 끈다 */
  const camDet = $('#camDetails');
  if (camDet) camDet.addEventListener('toggle', () => {
    const st = $('#camSumState'); if (st) st.textContent = camDet.open ? '접기 ▴' : '펼치기 ▾';
    if (!camDet.open) stopCamera();
  });
  /* 헌금 종류 고정 — 고른 항목·🔒 상태를 localStorage 에 저장해 유지 */
  const scanItemSel = $('#scanItemSelect');
  if (scanItemSel) scanItemSel.addEventListener('change', () => {
    scanItemState.code = scanItemSel.value; saveScanItemState();
    if (!current) return;
    const it = itemByCode(scanItemSel.value);
    if (!it) return;
    current.item = it; current.needItem = false;
    current.dupDay = existsToday(current.member.no, it.code, $('#entryDate').value || todayStr());
    renderScanResult(true);
  });
  const chkLock = $('#chkLockItem');
  if (chkLock) chkLock.addEventListener('change', () => {
    scanItemState.locked = !!chkLock.checked; saveScanItemState();
    toast(chkLock.checked ? '헌금 종류를 고정했습니다 — 다음 교인 조회에도 유지됩니다' : '헌금 종류 고정을 풀었습니다', 'ok');
  });
  /* 방금 인식 카드의 비고(연말정산등록) 수정 버튼 */
  if ($('#scanResult')) $('#scanResult').addEventListener('click', e => {
    const btn = e.target.closest('#btnScanNoteEdit');
    if (!btn || !current) return;
    editMember(btn.dataset.no, mem => {
      if (!current) return;
      if (mem) current.member = mem;
      renderScanResult(true);
    });
  });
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
  $('#entryDate').addEventListener('change', () => { syncDimodeAutoFields(); renderEntries(); if (current) current.dupDay = existsToday(current.member.no, current.item.code, $('#entryDate').value); renderScanResult(); });
  $('#entryService').addEventListener('change', e => { S.settings.lastService = e.target.value; save(); syncDimodeAutoFields(); });
  const eCountmanEl = $('#entryCountman');
  if (eCountmanEl) eCountmanEl.addEventListener('change', () => { S.settings.dimode.countman = eCountmanEl.value.trim(); save(); });
  const eBankEl = $('#entryBank');
  if (eBankEl) eBankEl.addEventListener('change', () => { S.settings.dimode.bank = eBankEl.value.trim(); save(); });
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
            S.entries.filter(x => x.date === d).forEach(x => markDel('entry', x.id));
            S.entries = S.entries.filter(x => x.date !== d);
            save(); renderEntries(); updateExportCount(); if (window.BarcodeDocs) window.BarcodeDocs.renderStats();
            closeModal(); toast('지웠습니다', 'ok');
          }
        }
      ]
    });
  });
  $('#entryList').addEventListener('click', e => {
    /* 헌금 종류 그룹 헤더 — 누를 때마다 펼침/접힘 */
    const head = e.target.closest('.egHead');
    if (head) {
      const grp = head.closest('.entryGroup');
      const nm = grp && grp.dataset.group;
      if (!nm) return;
      entryGroupOpen[nm] = !entryGroupOpen[nm];
      renderEntries();
      return;
    }
    const row = e.target.closest('.entryRow');
    if (!row) return;
    if (e.target.closest('[data-act="del"]')) {
      markDel('entry', row.dataset.id);
      S.entries = S.entries.filter(x => x.id !== row.dataset.id);
      save(); renderEntries(); updateExportCount();
      if (window.BarcodeDocs) window.BarcodeDocs.renderStats();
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
  const btnExportMembers = $('#btnExportMembers');
  if (btnExportMembers) btnExportMembers.addEventListener('click', exportMembers);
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
              markDel('member', no);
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
            SAMPLE_MEMBERS.forEach(([no, name, gender, group]) => {
              if (!S.members.find(m => m.no === no)) {
                S.members.push({ no, name, gender, group, note: '', upd: Date.now() }); n++;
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
            S.members.forEach(m => markDel('member', m.no));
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
    const idx = S.items.findIndex(x => x.code === code);
    if (act.dataset.act === 'up' && idx > 0) {
      [S.items[idx - 1], S.items[idx]] = [S.items[idx], S.items[idx - 1]];
      S.items.forEach((x, i) => { x.ord = i; x.upd = Date.now(); });
      save(); renderItems(); renderLabelSelectors(); toast('항목 순서를 위로 옮겼습니다', 'ok'); return;
    }
    if (act.dataset.act === 'dn' && idx >= 0 && idx < S.items.length - 1) {
      [S.items[idx + 1], S.items[idx]] = [S.items[idx], S.items[idx + 1]];
      S.items.forEach((x, i) => { x.ord = i; x.upd = Date.now(); });
      save(); renderItems(); renderLabelSelectors(); toast('항목 순서를 아래로 옮겼습니다', 'ok'); return;
    }
    if (act.dataset.act === 'edit') { editItem(code); return; }
    if (act.dataset.act === 'del') {
      const it = S.items.find(x => x.code === code);
      if (!it) return;
      openModal({
        title: '항목 삭제',
        body: `<div class="mSum"><b>${esc(it.name)}</b> (${esc(it.code)}) 항목을 지웁니다. 이미 집계된 기록은 그대로 남습니다.</div>`,
        actions: [
          { label: '취소', cls: 'ghost' },
          {
            label: '지우기', cls: 'danger', onClick: () => {
              markDel('item', code);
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
  ['#memberPick', '#itemPickMember', '#itemPickAll', '#itemPickGroup', '#memberScope', '#groupPick', '#groupPickMulti'].forEach(sel => {
    const el = $(sel); if (el) el.addEventListener('change', () => { updateLabelCount(); schedulePreview(); });
  });
  /* 라벨: 여러 항목 고르기 */
  if ($('#labelItemChips')) $('#labelItemChips').addEventListener('click', e => {
    const b = e.target.closest('button[data-code]');
    if (!b) return;
    const code = b.dataset.code;
    const cur = multiItemCodes();
    setMultiItems(cur.indexOf(code) >= 0 ? cur.filter(c => c !== code) : cur.concat([code]));
  });
    if ($('#btnLabelItemAll')) $('#btnLabelItemAll').addEventListener('click', () => setMultiItems(selectableItems().map(i => i.code)));
  if ($('#btnLabelItemNone')) $('#btnLabelItemNone').addEventListener('click', () => setMultiItems([]));
  if ($('#multiOrder')) $('#multiOrder').addEventListener('click', e => {
    const b = e.target.closest('button[data-order]');
    if (!b) return;
    S.settings.multiOrder = b.dataset.order === 'item' ? 'item' : 'member';
    save();
    $$('#multiOrder button').forEach(x => x.classList.toggle('on', x === b));
    updateLabelCount();
    schedulePreview();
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
  /* 예전 열 구성 편집기(프리셋)는 디모데 「헌금목록」 16열 고정 양식으로 바뀌었다 — 남아 있을 때만 연결 */
  if ($('#colList')) {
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
  }
  $('#btnExcel').addEventListener('click', buildExcel);
  const btnDimodeCsv = $('#btnDimodeCsv');
  if (btnDimodeCsv) btnDimodeCsv.addEventListener('click', buildDimodeCsv);
  $('#btnCsv').addEventListener('click', buildCsv);
  $('#btnJson').addEventListener('click', buildJson);
  $('#btnReport').addEventListener('click', printReport);
  if ($('#btnSavePreset')) {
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
  }
  if ($('#dimodePreset')) {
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
  }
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
            S.members.forEach(m => markDel('member', m.no));
            S.items.forEach(i => markDel('item', i.code));
            S.entries.forEach(e => markDel('entry', e.id));
            S.printQueue.forEach(q => markDel('queue', q.id));
            S.printFormats.forEach(f => markDel('format', f.id));
            const ch = S.church, trash = S.trash;
            S = freshState(); S.church = ch; S.trash = trash; S.savedAt = Date.now();
            applySettingsToUI(); save(true); renderAll(); closeModal(); toast('모두 지웠습니다', 'ok');
          }
        }
      ]
    });
  });

  // 모달
  $('#modalClose').addEventListener('click', closeModal);  $('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
  $('#modalFoot').addEventListener('click', e => {
    const b = e.target.closest('button[data-idx]');
    if (!b) return;
    const a = modalActions[+b.dataset.idx];
    if (a && a.onClick) a.onClick();
    else closeModal();
  });
  $('#btnGoMembers').addEventListener('click', () => goTab('members'));
  $('#btnHelp').addEventListener('click', showHelp);

  /* ── 저장·동기화 상태바 ── */
  $('#btnSaveNow').addEventListener('click', () => {
    saveNow().then(() => {
      toast(`저장했습니다 · 교인 ${S.members.length}명 · 집계 ${S.entries.length}건`, 'ok');
    });
  });
  $('#btnSyncChip').addEventListener('click', () => {
    if (!window.BarcodeSync) { goTab('export'); return; }
    if (!window.BarcodeSync.cfg || !window.BarcodeSync.cfg.key) { window.BarcodeSync.openSetup(); return; }
    window.BarcodeSync.syncNow().then(r => {
      if (r && r.ok) return;
      if (r && r.needSetup) return;
      /* 연결이 안 되면 이유를 보여 주고 바로 설정을 열 수 있게 */
      const msg = (r && r.msg) || '연결을 확인해 주세요';
      openModal({
        title: '☁️ 동기화',
        body: `<div class="mSum">지금 동기화하지 못했습니다.<br><b>${esc(msg)}</b></div>
          <p class="hintLine">전화기·PC가 인터넷에 연결되어 있는지 확인하고, 계속 안 되면 <b>설정</b>에서 주소·암호를 확인해 주세요.</p>`,
        actions: [
          { label: '닫기', cls: 'ghost' },
          { label: '⚙️ 설정', cls: 'primary', onClick: () => { closeModal(); window.BarcodeSync.openSetup(); } }
        ]
      });
    });
  });

  /* ── 인쇄 대기함 ── */
  $('#btnQueueLabels').addEventListener('click', queueCurrentLabels);
  $('#btnSaveFormat').addEventListener('click', saveCurrentFormat);
  $('#formatList').addEventListener('click', e => {
    const row = e.target.closest('.fmtRow');
    if (!row) return;
    const f = S.printFormats.find(x => x.id === row.dataset.id);
    if (!f) return;
    const act = e.target.closest('[data-act]');
    if (!act) { applyFormat(f); return; }
    if (act.dataset.act === 'load') applyFormat(f);
    if (act.dataset.act === 'del') {
      openModal({
        title: '서식 삭제',
        body: `<div class="mSum"><b>${esc(f.name)}</b> 서식을 지웁니다. 지금 화면 설정은 그대로입니다.</div>`,
        actions: [
          { label: '취소', cls: 'ghost' },
          {
            label: '지우기', cls: 'danger', onClick: () => {
              markDel('format', f.id);
              S.printFormats = S.printFormats.filter(x => x.id !== f.id);
              save(); renderFormats(); closeModal(); toast('지웠습니다', 'ok');
            }
          }
        ]
      });
    }
  });
  $('#queueList').addEventListener('click', e => {
    const row = e.target.closest('.qRow');
    if (!row) return;
    const q = S.printQueue.find(x => x.id === row.dataset.id);
    if (!q) return;
    const act = e.target.closest('[data-act]');
    if (!act) { if (window.BarcodeDocs) window.BarcodeDocs.previewQueueItem(q); return; }
    if (act.dataset.act === 'preview' && window.BarcodeDocs) window.BarcodeDocs.previewQueueItem(q);
    if (act.dataset.act === 'print' && window.BarcodeDocs) window.BarcodeDocs.printQueueItem(q);
    if (act.dataset.act === 'del') queueRemove(q.id);
  });
  $('#btnQueuePrintAll').addEventListener('click', () => {
    if (!S.printQueue.length) { toast('대기함이 비었습니다', 'err'); return; }
    if (window.BarcodeDocs) window.BarcodeDocs.printQueueAll();
  });
  $('#btnQueueClear').addEventListener('click', () => {
    const n = S.printQueue.length;
    if (!n) { toast('대기함이 이미 비었습니다', 'err'); return; }
    openModal({
      title: '대기함 비우기',
      body: `<div class="mSum">인쇄 대기함의 <b>${n}개</b>를 모두 뺀다.<br>대기함은 비우지만 명단·집계 기록은 그대로입니다.</div>`,
      actions: [
        { label: '취소', cls: 'ghost' },
        {
          label: '비우기', cls: 'danger', onClick: () => {
            S.printQueue.forEach(q => markDel('queue', q.id));
            S.printQueue = [];
            save(); renderPrintQueue(); closeModal(); toast('비웠습니다', 'ok');
          }
        }
      ]
    });
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { saveLocalMirror(); if (saveTimer) saveNow(); }
  });
  window.addEventListener('beforeunload', saveLocalMirror);
  window.addEventListener('pagehide', saveLocalMirror);

  document.addEventListener('visibilitychange', () => { if (document.hidden) stopCamera(); });
}

function addItem() {
  const code = digits($('#newItemCode').value);
  const name = $('#newItemName').value.trim();
  if (!name) { toast('항목 이름을 넣어 주세요', 'err'); return; }
  if (code.length !== 6) { toast('디모데 코드는 6자리 숫자로 넣어 주세요 (예: 100020)', 'err'); return; }
  if (S.items.some(x => x.code === code)) { toast('이미 쓰는 코드입니다', 'err'); return; }
  const ord = S.items.reduce((m, x) => Math.max(m, x.ord != null ? x.ord : -1), -1) + 1;
  S.items.push({ code, name, section1: name, section2: '', section3: '', section4: '', isGroup: false, ord, upd: Date.now() });
  save(); renderItems(); renderLabelSelectors();
  $('#newItemCode').value = ''; $('#newItemName').value = '';
  toast('항목을 추가했습니다', 'ok');
}

function showHelp() {
  openModal({
    title: '이렇게 쓰세요',
    body: `
      <ul>
        <li><b>1. 명단</b> — 엑셀을 올리거나 <b>교인 추가</b>. ID(교인번호)·이름·배우자·생년월일·성별·구역·비고(연말정산등록)를 넣습니다. 교인번호가 없으면 자동으로 붙습니다.</li>
        <li><b>2. 라벨</b> — 대상(한 교인의 여러 항목 · 전체 교인의 여러 항목 · 구역별)을 고르고 항목을 체크한 뒤 <b>미리보기</b> → <b>인쇄</b>. A4 라벨지에 맞춰 칸이 나뉘고, 이름이 길어도 잘리지 않게 글자 크기가 자동으로 맞춰집니다. 인쇄 화면에서 <b>여백 없음·배율 100%</b>로 두세요.</li>
        <li><b>3. 스캔</b> — 라벨을 카메라로 비추면 교인과 항목이 자동으로 잡히고, 금액을 눌러 <b>집계에 추가</b>합니다. 사진으로 읽기, USB 스캐너도 됩니다.</li>
        <li><b>4. 인쇄함</b> — 라벨을 <b>나중에 인쇄할 서식에 담기</b>으로 모아 두었다가 PC에서 한꺼번에 인쇄합니다. <b>헌금 집계표(3단 서식)·수입내역서·헌금 접수 확인표·주간 보고서·항목별 통계표</b>도 여기서 프린트하고, 맞춘 규격은 <b>내 서식</b>으로 저장합니다. <b>헌금 집계표</b>는 교회 종이 서식과 같은 3단(성명·금액 × 3열, 한 단 24줄) 모양에 항목명·날짜·명단이 자동으로 들어가고, <b>1부·2부 끝부분 합계 넣기(1부 계 / 2부 계)</b>를 체크박스로 켜고 끌 수 있으며 <b>인쇄된 종이 서식 위에 글자만</b> 얹어 인쇄할 수도 있습니다. 교회 수입내역서 양식 그림이 있으면 <b>양식 위에 인쇄</b>할 수 있습니다.</li>
        <li><b>5. 통계</b> — 기간·예배·항목별 건수·금액·비율을 막대그래프로 보여 주고 A4로 인쇄합니다.</li>
        <li><b>6. 내보내기</b> — 디모데 재정의 <b>「헌금목록」 시트</b>(2줄 헤더 한글+영문 · 16열: year~receit)로 그대로 내려받습니다. 헌금 항목에 맞춘 항목1~4단계·회계연도·주·부·계전자·은행·배우자·생년월일이 모두 들어갑니다. 여기서 <b>폰↔PC 동기화</b>(암호화 구글 시트)도 연결합니다.</li>
        <li><b>7. 내역</b> — 저장된 헌금 기록을 <b>주간 전체</b>나 <b>선택 항목</b>(기간·예배·항목·성도명)으로 불러와 바로 고치고 지우고 다시 저장합니다.</li>
      </ul>
      <div class="mSum">QR에는 <b>이름|항목|교인번호</b>, 막대 바코드에는 <b>교인번호-항목코드</b>가 들어 있습니다. 둘 다 폰 카메라로 읽힙니다.</div>
      <p class="hintLine">앱을 열면 <b>이름</b>을 넣고 들어갑니다. 들어올 수 있는 이름은 관리자가 <b>🔐 관리자</b> 메뉴에서 더하거나 지우며, 그 명단도 다른 기기와 함께 동기화됩니다.</p>
      <p class="hintLine">자료는 이 기기에 저장되고, 위 <b>저장됨 · 시각</b>으로 저장 상태를 확인할 수 있습니다. 기기를 바꾸기 전에 ☁️ 동기화나 <b>백업 파일 저장</b>을 해 두세요.</p>`,
    actions: [{ label: '알겠습니다', cls: 'primary' }]
  });
}

/* ─────────── 바꿔치기 · 다른 모듈과의 연결 ─────────── */
window.BarcodeApp = {
  get state() { return S; },
  replaceState(st) { S = normalizeState(st); _itemsMigrated = false; applySettingsToUI(); save(true); renderAll(); },
  saveNow, save, markDel,
  renderAll, renderSaveBadge, renderStorageInfo, renderSyncCard,
  renderPrintQueue, renderFormats, renderEntries, updateExportCount,
  applySettingsToUI,
  toast, openModal, closeModal,
  esc, won, digits, pad4, todayStr, addDays, uid, clockLabel,
  currentSpec, specFromSnapshot, buildLabel, labelSnapshot, formatPresetName,
  fillGridPages, paginate, PRESETS,
  entriesInRange, exportRangeEntries, queueAdd, goTab,
  normalizeAccess,
  itemByCode, findItemByCode: itemByCode, selectableItems, itemPathText, itemSections, entryDimode, bankOptionsHtml,
  normGender, findMember, lookupMemberById,
  SERVICE_LIST, syncDimodeAutoFields, yearOfDate, isoWeekOf, partFromService, dateNum, fmtBirth, normBirth,
  setPrintRoot(html) { const r = $('#printRoot'); r.innerHTML = html; },
  doPrint() { setTimeout(() => window.print(), 120); },
  afterprint(fn) { window.addEventListener('afterprint', fn, { once: true }); }
};

/* ─────────── 시작 ─────────── */
async function init() {
  initQR();
  loadScanItemState();
  const raw = await Store.get();
  S = normalizeState(raw);
  const migrated = _itemsMigrated;
  _itemsMigrated = false;
  /* 이름 입장 잠금 — 들어야 나머지 화면을 그립니다 */
  if (window.BarcodeGate) {
    try { await window.BarcodeGate.guard(); } catch (e) { console.warn(e); }
  }
  applySettingsToUI();
  bind();
  renderAll();
  if (migrated) save(true);   /* 예전 항목을 디모데 22개로 갈아 끼운 것을 이 기기에 저장·동기화 */
  $('#saveState') && renderSaveBadge(S.savedAt ? 'saved' : 'idle');
  const qt = new URLSearchParams(location.search).get('t');
  goTab(['scan', 'records', 'members', 'labels', 'print', 'stats', 'export'].indexOf(qt) >= 0 ? qt : 'scan');
  if (window.BarcodeDocs && window.BarcodeDocs.init) { try { window.BarcodeDocs.init(); } catch (e) { console.warn(e); } }
  if (window.BarcodeSync) { try { window.BarcodeSync.init(); } catch (e) { console.warn(e); } }
  if (window.BarcodeRecords) { try { window.BarcodeRecords.init(); } catch (e) { console.warn(e); } }
  if (window.BarcodeGate) { try { window.BarcodeGate.afterEnter(); } catch (e) { } }

  // 서비스워커 (https/localhost에서만)
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    try {
      navigator.serviceWorker.register('sw.js').catch(() => { });
    } catch (e) { }
  }
}

document.addEventListener('DOMContentLoaded', init);
})();
