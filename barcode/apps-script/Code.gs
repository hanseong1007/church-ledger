/**
 * ══════════════════════════════════════════════════════════════════════
 *  덕신교회 헌금 바코드 — 구글 시트 암호화 동기화 (Google Apps Script)
 *
 *  무엇을 하나요
 *   · 폰에서 스캔한 헌금 집계·교인 명단·인쇄 대기함·내 서식을 한 덩어리로
 *     올리고( push ) 받아 갑니다( get ). 올라오는 자료는 앱에서 AES-GCM 으로
 *     암호화된 글자(enc1:…)만 이 시트에 저장합니다. 시트를 열어도 내용은 보이지 않습니다.
 *   · 이 파일은 앱 [☁️ 동기화 설정 → Code.gs 전문 보기]에 들어 있는 것과 같습니다.
 *
 *  준비 (한 번만)
 *   1) 구글 드라이브에서 새 스프레드시트를 만들고 이름을 '덕신교회 헌금 바코드 동기화'로 정합니다.
 *   2) 그 시트에서 [확장 프로그램 → Apps Script] 를 열고 이 코드를 붙여 넣고 저장합니다.
 *   3) 아래 KEY_TO_SET 에 원하는 동기화 암호를 적고 저장한 뒤, 함수 목록에서 setup() 을 한 번 실행합니다(권한 승인).
 *   4) [배포 → 새 배포 → 웹 앱] · 실행: 나 · 액세스: 모든 사용자 → 나온 /exec 주소를 앱에 넣습니다.
 *
 *  코드를 고친 뒤에는 [배포 → 배포 관리 → 편집 → 새 버전] 으로 다시 배포해야 반영됩니다.
 *  동기화 암호를 바꾸면 폰·PC 앱의 동기화 암호도 같이 바꿔야 합니다.
 * ══════════════════════════════════════════════════════════════════════
 */

var PROP_KEY = 'barcode-key';       // 동기화 암호(스크립트 속성)
var PROP_SHEET = 'barcode-sheet';   // 시트 ID(스크립트 속성)
var SHEET_NAME = '동기화';
var CHUNK = 45000;                  // 시트 한 칸에 들어가는 글자 수 (한도 50,000)
var MAX_BYTES = 4500000;            // 암호문 최대 길이

/* ↓ 원하는 동기화 암호를 여기에 적고, 함수 목록에서 setup() 을 한 번 실행하세요. */
var KEY_TO_SET = '';

/** 편집기에서 이 함수를 실행하면 KEY_TO_SET 의 암호와 시트가 준비됩니다. */
function setup() {
  var key = String(KEY_TO_SET || '').trim();
  if (!key) throw new Error("KEY_TO_SET 에 원하는 동기화 암호를 먼저 적고 저장해 주세요");
  PropertiesService.getScriptProperties().setProperty(PROP_KEY, key);
  book_();
  return '동기화 암호와 시트를 준비했습니다. 폰·PC 앱의 [⚙️ 설정]에 같은 암호를 넣으세요.';
}

/** 편집기에서 이 함수를 한 번 실행하면 동기화 암호가 정해집니다. */
function setKey(암호) {
  var key = String(암호 || '').trim();
  if (!key) throw new Error("setKey('원하는-암호') 처럼 암호를 넣어 실행해 주세요");
  PropertiesService.getScriptProperties().setProperty(PROP_KEY, key);
  return '동기화 암호를 저장했습니다. 폰·PC 앱의 [⚙️ 설정 → 동기화 암호]에도 같은 값을 넣으세요.';
}

/** 지금 상태 확인용 (편집기에서 실행) */
function check() {
  var doc = read_();
  return {
    sheet: SpreadsheetApp.getActiveSpreadsheet() ? SpreadsheetApp.getActiveSpreadsheet().getId() : prop_(PROP_SHEET),
    keySet: !!prop_(PROP_KEY),
    rev: doc.rev,
    updatedAt: doc.updatedAt,
    bytes: doc.data ? doc.data.length : 0
  };
}

function doGet(e) {
  return out_({ ok: true, app: 'deoksin-barcode', message: '동기화 서버가 살아 있습니다. 자료는 앱에서 주고받습니다.' });
}

function doPost(e) {
  var body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { }
  var action = body.action || 'get';

  var key = prop_(PROP_KEY);
  if (!key) return out_({ ok: false, message: '동기화 암호가 아직 정해지지 않았습니다 — Apps Script 편집기에서 setKey(암호)를 한 번 실행해 주세요' });
  if (String(body.key || '') !== key) return out_({ ok: false, message: '동기화 암호가 맞지 않습니다' });

  if (action === 'get') {
    var doc = read_();
    return out_({
      ok: true,
      rev: doc.rev,
      updatedAt: doc.updatedAt,
      data: doc.data,
      bytes: doc.data ? doc.data.length : 0
    });
  }

  if (action !== 'push') return out_({ ok: false, message: '알 수 없는 요청입니다' });

  var data = String(body.data || '');
  if (!data) return out_({ ok: false, message: '올릴 자료가 비었습니다' });
  if (data.indexOf('enc1:') !== 0) return out_({ ok: false, message: '암호화되지 않은 자료는 받지 않습니다' });
  if (data.length > MAX_BYTES) return out_({ ok: false, message: '자료가 너무 큽니다' });

  var lock = LockService.getScriptLock();
  try { lock.waitLock(25000); }
  catch (err) { return out_({ ok: false, message: '지금 다른 기기가 올리는 중입니다. 잠시 뒤 다시' }); }

  try {
    var cur = read_();
    var rev = Number(body.rev || 0);
    var force = !!body.force;
    // 다른 기기가 먼저 올렸으면 그 자료를 돌려보내 앱이 합친 뒤 다시 올리게 합니다.
    if (!force && rev !== cur.rev) {
      return out_({ ok: false, conflict: true, rev: cur.rev, updatedAt: cur.updatedAt, data: cur.data });
    }
    var now = Date.now();
    write_({ rev: cur.rev + 1, updatedAt: now, data: data });
    return out_({ ok: true, rev: cur.rev + 1, updatedAt: now, bytes: data.length });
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

function book_() {
  var id = prop_(PROP_SHEET);
  if (id) {
    try { return SpreadsheetApp.openById(id); } catch (err) { }
  }
  var ss = null;
  try { ss = SpreadsheetApp.getActiveSpreadsheet(); } catch (err) { ss = null; }
  if (!ss) {
    var it = DriveApp.getFilesByName('덕신교회 헌금 바코드 동기화');
    if (it.hasNext()) ss = SpreadsheetApp.open(it.next());
  }
  if (!ss) ss = SpreadsheetApp.create('덕신교회 헌금 바코드 동기화');
  PropertiesService.getScriptProperties().setProperty(PROP_SHEET, ss.getId());
  return ss;
}

function sheet_() {
  var ss = book_();
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.getRange('A1').setValue('덕신교회 헌금 바코드 동기화 (자동 관리 — 직접 고치지 마세요)');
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

  var last = sh.getLastRow();
  if (last >= 5) sh.getRange(5, 1, last - 4, 1).clearContent();

  sh.getRange('A2').setValue(doc.rev);
  sh.getRange('A3').setValue(doc.updatedAt);
  sh.getRange('A4').setValue('아래는 암호화된 자료입니다 (여러 줄)');
  sh.getRange(5, 1, parts.length, 1).setValues(parts);
}
