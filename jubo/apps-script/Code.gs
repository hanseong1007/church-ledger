/**
 * ══════════════════════════════════════════════════════════════════════
 *  덕신교회 주보 · 말씀 — 구글 시트 동기화 (Apps Script)
 *  주보 앱의 [관리자 → 동기화]에서 이 주소로 주보를 올리고, 교인 기기는
 *  같은 주소에서 최신 주보를 받아 갑니다.
 *
 *  준비
 *   1) 구글 스프레드시트를 새로 만들고 [확장 프로그램 → Apps Script] 를 엽니다.
 *   2) 아래 코드를 통째로 붙여 넣고 저장합니다.
 *   3) [프로젝트 설정 → 스크립트 속성] 에  jubo-key  =  (원하는 암호)  를 넣습니다.
 *      · 주보 앱 [관리자 → 동기화]의 '공유 암호'와 같은 값이어야 합니다.
 *   4) [배포 → 새 배포 → 유형: 웹 앱]
 *      · 실행 계정: 나
 *      · 액세스 권한: 모든 사용자 (교인 누구나 읽어야 하므로)
 *   5) 나온 '웹 앱 주소(…/exec)'를 주보 앱 [관리자 → 동기화]에 넣고 [시트에 올리기].
 *
 *  주의
 *   · 주보 사진 중 관리자가 기기에서 고른 사진(data:)은 용량 때문에 올리지 않습니다.
 *   · 헌금자 명단은 주보 앱에 넣지 않습니다(교인 공유용).
 * ══════════════════════════════════════════════════════════════════════
 */

var SHEET_NAME = '주보';
var CHUNK = 45000;   /* 한 칸에 들어가는 글자 수(시트 셀 한도 50,000) */

function doGet(e) {
  var action = (e && e.parameter && e.parameter.action) || 'get';
  if (action !== 'get') return out_({ ok: false, message: '알 수 없는 요청입니다' });
  var data = readJson_();
  if (!data) return out_({ ok: false, message: '아직 올린 주보가 없습니다' });
  return out_({ ok: true, data: data });
}

function doPost(e) {
  var body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) {}
  if (body.action !== 'put') return out_({ ok: false, message: '알 수 없는 요청입니다' });

  var key = PropertiesService.getScriptProperties().getProperty('jubo-key') || '';
  if (!key) return out_({ ok: false, message: '스크립트 속성 jubo-key 를 먼저 정해 주세요' });
  if (String(body.key || '') !== key) return out_({ ok: false, message: '공유 암호가 맞지 않습니다' });

  var data = body.data;
  if (!data || !data.bulletins || !data.bulletins.length) return out_({ ok: false, message: '주보 내용이 비었습니다' });

  var text = JSON.stringify(data);
  if (text.length > 4000000) return out_({ ok: false, message: '주보가 너무 큽니다 (사진을 줄여 주세요)' });
  writeJson_(text);
  return out_({ ok: true, updatedAt: Date.now(), bytes: text.length });
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function sheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.getRange('A1').setValue('덕신교회 주보 데이터 (자동 관리 — 직접 고치지 마세요)');
    sh.getRange('A1').setFontWeight('bold');
  }
  return sh;
}

function readJson_() {
  var sh = sheet_();
  var last = sh.getLastRow();
  if (last < 2) return null;
  var vals = sh.getRange(2, 1, last - 1, 1).getValues();
  var text = vals.map(function (r) { return r[0] ? String(r[0]) : ''; }).join('');
  if (!text) return null;
  try { return JSON.parse(text); } catch (e) { return null; }
}

function writeJson_(text) {
  var sh = sheet_();
  var last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, 1).clearContent();
  var parts = [];
  for (var i = 0; i < text.length; i += CHUNK) parts.push([text.substr(i, CHUNK)]);
  sh.getRange(2, 1, parts.length, 1).setValues(parts);
  sh.getRange(parts.length + 3, 1).setValue('마지막 저장: ' + new Date());
}
