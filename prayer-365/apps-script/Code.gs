/**
 * ══════════════════════════════════════════════════════════════════════
 *  3040챌린지 — 구글 시트 암호화 동기화 (Google Apps Script)
 *
 *  무엇을 하나요
 *   · 가족의 기기가 이름(계정) · 책자 · 읽음 · 묵상 나눔 · 마지막 읽은 시각을
 *     한 덩어리로 올리고 받아 갑니다. 올라오는 자료는 앱에서 AES-GCM 으로
 *     암호화된 글자만 이 시트에 저장합니다(시트를 열어도 내용은 보이지 않습니다).
 *   · 사진은 올리지 않습니다(각 기기에 그대로).
 *
 *  이 파일은 이미 배포된 시트에 그대로 맞춰 둔 것입니다.
 *   · 시트 ID : 아래 SHEET_ID (탭 이름 '동기화')
 *   · 공유 암호: 아래 KEY_TO_SET (= 스크립트 속성 prayer-key)
 *   · 웹 앱 주소(…/exec)는 앱(prayer-365/sync.js)에 기본값으로 들어 있습니다.
 *
 *  코드를 고친 뒤에는 [배포 → 배포 관리 → 편집 → 새 버전] 으로 다시 배포해야 반영됩니다.
 *  공유 암호를 바꾸면 앱 [책장 → ☁️ 동기화]의 공유 암호도 같이 바꿔야 합니다.
 * ══════════════════════════════════════════════════════════════════════
 */

var SHEET_ID = '1NEXJx8v-S4wVmKZxetoiWpMf9BW2D-072Xgswkqhl18';   // 3040챌린지 동기화
var SHEET_NAME = '동기화';
var CHUNK = 45000;                 // 시트 한 칸에 들어가는 글자 수 (한도 50,000)
var PROP_KEY = 'prayer-key';
var MAX_BYTES = 4500000;           // 암호문 최대 길이

/* 편집기에서 saveKey() 를 한 번 실행하면 이 값이 스크립트 속성에 들어갑니다. */
var KEY_TO_SET = 'deoksin3040';

function doGet(e) {
  var p = (e && e.parameter) || {};
  var action = p.action || 'get';
  if (action !== 'get') return out_({ ok: false, message: '알 수 없는 요청입니다' });

  var key = prop_(PROP_KEY);
  if (!key) return out_({ ok: false, message: '스크립트 속성 prayer-key 를 먼저 정해 주세요' });
  if (String(p.key || '') !== key) return out_({ ok: false, message: '공유 암호가 맞지 않습니다' });

  var doc = read_();
  return out_({
    ok: true,
    rev: doc.rev,
    updatedAt: doc.updatedAt,
    data: doc.data,
    bytes: doc.data ? doc.data.length : 0
  });
}

function doPost(e) {
  var body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { }
  if (body.action !== 'push') return out_({ ok: false, message: '알 수 없는 요청입니다' });

  var key = prop_(PROP_KEY);
  if (!key) return out_({ ok: false, message: '스크립트 속성 prayer-key 를 먼저 정해 주세요' });
  if (String(body.key || '') !== key) return out_({ ok: false, message: '공유 암호가 맞지 않습니다' });

  var data = String(body.data || '');
  if (!data) return out_({ ok: false, message: '올릴 자료가 비었습니다' });
  if (data.length > MAX_BYTES) return out_({ ok: false, message: '자료가 너무 큽니다' });

  var lock = LockService.getScriptLock();
  try { lock.waitLock(25000); }
  catch (err) { return out_({ ok: false, message: '지금 다른 기기가 올리는 중입니다. 잠시 뒤 다시' }); }

  try {
    var doc = read_();
    var rev = Number(body.rev || 0);
    // 다른 기기가 먼저 올렸으면, 그 자료를 돌려보내 앱이 합친 뒤 다시 올리게 합니다.
    if (rev !== doc.rev) {
      return out_({ ok: false, conflict: true, rev: doc.rev, updatedAt: doc.updatedAt, data: doc.data });
    }
    var now = Date.now();
    write_({ rev: doc.rev + 1, updatedAt: now, data: data });
    return out_({ ok: true, rev: doc.rev + 1, updatedAt: now, bytes: data.length });
  } finally {
    lock.releaseLock();
  }
}

/* ── 시트 저장소 ──────────────────────────────────────────────── */
function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function prop_(name) {
  return PropertiesService.getScriptProperties().getProperty(name) || '';
}

/** 편집기에서 한 번 실행: KEY_TO_SET 을 prayer-key 로 저장합니다. */
function saveKey() {
  if (!KEY_TO_SET) throw new Error('KEY_TO_SET 에 공유 암호를 먼저 적어 주세요');
  PropertiesService.getScriptProperties().setProperty(PROP_KEY, KEY_TO_SET);
  return '공유 암호를 저장했습니다. 앱의 [동기화 → 공유 암호]에도 같은 값을 넣으세요.';
}

/** 연결 확인용: 편집기에서 실행하면 지금 저장된 판을 알려 줍니다. */
function check() {
  var doc = read_();
  return { rev: doc.rev, updatedAt: doc.updatedAt, bytes: doc.data ? doc.data.length : 0, keySet: !!prop_(PROP_KEY) };
}

function book_() {
  return SpreadsheetApp.openById(SHEET_ID);
}

function sheet_() {
  var ss = book_();
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.getRange('A1').setValue('3040챌린지 동기화 (자동 관리 — 직접 고치지 마세요)');
    sh.getRange('A1').setFontWeight('bold');
    sh.setColumnWidth(1, 900);
  }
  return sh;
}

function read_() {
  var sh = sheet_();
  var rev = Number(sh.getRange('A2').getValue() || 0);
  var updatedAt = Number(sh.getRange('A3').getValue() || 0);
  var last = sh.getLastRow();
  var data = '';
  if (last >= 5) {
    var vals = sh.getRange(5, 1, last - 4, 1).getValues();
    data = vals.map(function (r) { return r[0] ? String(r[0]) : ''; }).join('');
  }
  return { rev: rev, updatedAt: updatedAt, data: data };
}

function write_(doc) {
  var sh = sheet_();
  var parts = [];
  var text = String(doc.data || '');
  for (var i = 0; i < text.length; i += CHUNK) parts.push([text.slice(i, i + CHUNK)]);
  if (!parts.length) parts = [['']];

  // 지난 내용은 지우고 새로 씁니다
  var last = sh.getLastRow();
  if (last >= 5) sh.getRange(5, 1, last - 4, 1).clearContent();

  sh.getRange('A2').setValue(doc.rev);
  sh.getRange('A3').setValue(doc.updatedAt);
  sh.getRange('A4').setValue('아래는 암호화된 자료입니다 (여러 줄)');
  sh.getRange(5, 1, parts.length, 1).setValues(parts);
}
