/**
 * ══════════════════════════════════════════════════════════════════════
 *  부부기도 365 — 구글 시트 암호화 동기화 (Google Apps Script)
 *
 *  무엇을 하나요
 *   · 남편·아내의 기기가 아이디(계정) · 책자 · 읽음 · 묵상 나눔 · 마지막 읽은 시각을
 *     한 덩어리로 올리고 받아 갑니다. 올라오는 자료는 앱에서 AES-GCM 으로
 *     암호화된 글자만 이 시트에 저장합니다(시트를 열어도 내용은 보이지 않습니다).
 *   · 사진은 올리지 않습니다(각 기기에 그대로).
 *
 *  준비 (한 번만)
 *   1) 구글 스프레드시트를 새로 만들고 [확장 프로그램 → Apps Script] 를 엽니다.
 *   2) 아래 코드를 통째로 붙여 넣고 저장합니다.
 *   3) [프로젝트 설정 → 스크립트 속성] 에  prayer-key  =  (원하는 공유 암호)  를 넣습니다.
 *      · 부부기도 365 앱 [책장 → ☁️ 동기화]의 '공유 암호'와 같은 값이어야 합니다.
 *      (또는 아래 KEY_TO_SET 을 원하는 값으로 고친 뒤 saveKey() 를 한 번 실행)
 *   4) [배포 → 새 배포 → 유형: 웹 앱]
 *      · 실행 계정: 나
 *      · 액세스 권한: 모든 사용자
 *   5) 나온 웹 앱 주소(…/exec)를 앱 [책장 → ☁️ 동기화]에 넣고 [저장하고 동기화].
 *
 *  주의
 *   · 코드를 고친 뒤에는 [배포 → 배포 관리 → 편집 → 새 버전] 으로 다시 배포해야 반영됩니다.
 *   · 공유 암호를 잊으면 앱에서 새 암호로 다시 올리면 됩니다(이전 자료는 읽지 못함).
 * ══════════════════════════════════════════════════════════════════════
 */

var SHEET_NAME = '동기화';
var CHUNK = 45000;                 // 시트 한 칸에 들어가는 글자 수 (한도 50,000)
var PROP_KEY = 'prayer-key';
var MAX_BYTES = 4500000;           // 암호문 최대 길이

/* 편집기에서 saveKey() 를 한 번 실행하면 이 값이 스크립트 속성에 들어갑니다. */
var KEY_TO_SET = '부부기도-공유암호';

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

function sheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.getRange('A1').setValue('부부기도 365 동기화 (자동 관리 — 직접 고치지 마세요)');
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
