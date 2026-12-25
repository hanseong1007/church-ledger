/*! ChurchReceiptScan v1.4.0 — 덕신교회 「🧾 영수증 촬영 → 서식 자동 채우기」 공용 모듈
 *  금전출납부(/church-ledger/) · 부서업무 회계(/church-ledger/edu/) 두 앱이 같은 파일을 쓴다.
 *
 *  ▸ APK 안(네이티브 Google ML Kit)
 *      window.ChurchLedger.scanReceipt(콜백이름)  (부서업무 앱은 window.DeoksinEdu, 포털은 window.DeoksinPortal)
 *      을 부르면 앱의 네이티브 영수증 촬영 화면(카메라 + 가이드 네모 + [사진 선택])이 열리고,
 *      ML Kit 한국어 글자 인식 결과와 압축한 영수증 사진(dataURL)을 window[콜백이름](JSON문자열) 로 돌려준다.
 *      → 받은 줄(lines)을 아래 파서로 풀어 「인식 결과 확인·수정」 창을 띄운다.
 *  ▸ 일반 브라우저(휴대폰 웹·PC)
 *      카메라 화면(영수증 가이드 네모)에서 촬영하거나 앨범·파일에서 사진을 고르고
 *      → 무료 OCR(Tesseract.js, 한국어+영어, 이 기기 안에서만) → 파서 → 「인식 결과 확인·수정」 창
 *      → [적용]을 누르면 callback(결과) 으로 입력 서식에 채울 값과 압축 영수증 사진을 돌려준다.
 *
 *  파서가 찾는 값: 거래일(YYYY-MM-DD) · 합계 금액 · 상호명 · 주요 품목 · 결제수단 · 항목 추천
 *  의존: vendor/tesseract/* (tesseract.min.js·worker.min.js·tesseract-core-simd-lstm.wasm(.js)·lang/*.gz)
 *
 *  ▸ 📚 영수증 내역서 보관함 (v1.3.0 · 2026-12-25)
 *      IndexedDB(deoksin_receipt_archive_v1)에 인식한 영수증 내역서(사진·품목·원문 포함)를 저장한다.
 *      · 확인 모달 [💾 내역서만 저장] → status 'draft'(임시 보관)
 *      · 확인 모달 [✓ 회계 입력에 불러오기] → status 'applied'(입력 반영됨) 자동 보관
 *      · ReceiptScan.openArchive(opts, onLoad) → 검색·상세·수정·삭제·인쇄·JSON 백업/복원·CSV
 *      · ☁️ 구글 시트 암호화 동기화 (v1.3.0) — 다른 기기·다른 담당자와 함께 보고 고칩니다.
 *          호스트 앱이 window.ReceiptArchiveHost = { app, url, token, userName, loggedIn, chunkSize, seal?, open? }
 *          를 정의하면 자동으로 연결됩니다. 저장/수정/삭제는 이 기기에 먼저 반영되고 뒤에서 조용히 올라가며,
 *          보관함을 열 때·주기적으로·장부 동기화(sync_all/doc_pull)에 곁들여 바뀐 것만 내려받습니다.
 *          같은 id 는 updatedAt 이 큰 쪽이 이기고, 삭제는 deletedAt tombstone 으로 남아 되살아나지 않습니다.
 *
 *  ▸ 🧾 영수증 확인 팝업 (v1.4.0 · 2026-12-25)
 *      장부(금전출납부·부서업무 회계)에서 첨부한 영수증 사진/썸네일을 누르면 ReceiptScan.openReceiptViewer(opts) 가
 *      보관함의 내역서(사진·품목·합계·작성자·동기화 상태)를 팝업으로 보여줍니다.
 *      · 명시적 연결(archiveId 또는 이 기기의 entryId↔archiveId 지도)을 먼저 찾고,
 *        없으면 같은 날짜·같은 금액의 보관함 내역서를 적요(상호명)·앱·최신 수정 순으로 고릅니다(여러 건이면 전환 가능).
 *      · 보관함에 연결된 내역서가 없으면 사진만 크게 보는 팝업 + “보관함에 연결된 내역서가 없어요.” 안내.
 *      · 사진을 누르면 전체 화면 확대·이동(핀치/휠/버튼/두 번 탭) 라이트박스가 열립니다.
 *      · [내역서 수정] 은 보관함의 해당 내역서 편집 화면으로, [인쇄] 는 A4 영수증 내역서 인쇄로 이어집니다.
 */
(function (global) {
  'use strict';

  var VERSION = '1.4.0';
  var SCRIPT_BASE = (function () {
    try {
      var s = document.currentScript;
      if (s && s.src) return s.src.replace(/[^\/]+$/i, '');
    } catch (e) {}
    try {
      var p = String(location.pathname || '/').replace(/index\.html?$/i, '');
      if (p.charAt(p.length - 1) !== '/') p += '/';
      return location.origin + p;
    } catch (e2) {}
    return '';
  })();
  function asset(p) { return SCRIPT_BASE + p; }

  /* ══════════════════════════════════════════════════════════════════
     1. 글자 다듬기 도구
     ══════════════════════════════════════════════════════════════════ */

  function toHalf(s) {
    return String(s == null ? '' : s)
      .replace(/[\uFF01-\uFF5E]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0); })
      .replace(/\u3000/g, ' ');
  }
  function digits(s) { return toHalf(s).replace(/\D/g, ''); }
  function pad2(n) { n = String(n); return n.length < 2 ? '0' + n : n; }
  function comp(s) { return String(s == null ? '' : s).replace(/\s+/g, '').replace(/[·,.\/\-()\[\]]/g, ''); }

  function cleanLine(s) {
    return toHalf(s)
      .replace(/[\u200b-\u200d\ufeff\u00a0]/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[\s|ㅣ•·*※"'“”‘’「」<>]+/, '')
      .replace(/[\s|ㅣ*※"'“”‘’「」<>]+$/, '')
      .trim();
  }

  function normLines(linesOrText) {
    var raw = [];
    if (Object.prototype.toString.call(linesOrText) === '[object Array]') {
      for (var a = 0; a < linesOrText.length; a++) raw.push(String(linesOrText[a] == null ? '' : linesOrText[a]));
    } else {
      raw = String(linesOrText == null ? '' : linesOrText).split(/\r?\n/);
    }
    var out = [];
    for (var i = 0; i < raw.length; i++) {
      var s = cleanLine(raw[i]);
      if (s) out.push(s);
    }
    return out;
  }

  /* ══════════════════════════════════════════════════════════════════
     2. 금액 찾기
     ══════════════════════════════════════════════════════════════════ */

  /* 금액·날짜·번호처럼 금액이 아닌 숫자를 지운 줄을 만든다.
     — 사업자번호·전화번호·카드번호·날짜·시간·용량(100g, 2L, 3개)·
       상품코드/바코드(210025, 8801043065030)를 금액으로 오인하지 않게 한다.
     — OCR 이 '210025a12,800' · '21002512,800' 처럼 코드와 금액을 붙여 읽은 것도 나눈다. */
  function prepNumLine(line) {
    var s = toHalf(line);
    s = s.replace(/[₩￦]/g, ' ').replace(/원/g, ' ');
    /* 가린 카드번호 4679-14**-****-**** */
    s = s.replace(/[\d*]{4,6}\s*-\s*[\d*]{2,4}\s*-\s*[\d*]{4}\s*-\s*[\d*]{2,4}/g, function (m) { return /\*/.test(m) ? ' ' : m; });
    /* 카드번호 1234-5678-9012(-3456) */
    s = s.replace(/\d{4}\s*-\s*\d{4}\s*-\s*\d{4}\s*(?:-\s*\d{4})?/g, ' ');
    /* 사업자등록번호(123-45-67890)·전화(010-1234-5678) */
    s = s.replace(/\d{2,4}\s*-\s*\d{2,4}\s*-\s*\d{4,6}/g, ' ');
    /* 날짜 2026-12-20 / 26-12-13 / 26.12.13 / 2026년 12월 20일 */
    s = s.replace(/(?:19|20)\d{2}\s*[년.\/\-]\s*\d{1,2}\s*[월.\/\-]\s*\d{1,2}\s*일?/g, ' ');
    s = s.replace(/(^|[^\d])(\d{2})\s*[.\/\-]\s*(\d{1,2})\s*[.\/\-]\s*(\d{1,2})(?![\d\-\/.])/g, '$1 ');
    s = s.replace(/\d{1,2}\s*월\s*\d{1,2}\s*일/g, ' ');
    /* 시간 14:35(:20) */
    s = s.replace(/\d{1,2}\s*:\s*\d{2}(?:\s*:\s*\d{2})?/g, ' ');
    /* 코드가 금액에 붙어 읽힌 것: 21002512,800 → 210025 12,800 · 210025a12,800 → 12,800 */
    s = s.replace(/(\d{3,12})(\d{1,3}(?:,\d{3})+)(?!\d)/g, '$1 $2');
    s = s.replace(/(^|\s)\d{3,13}[A-Za-z#@](?=\s*\d)/g, '$1 ');
    /* 구분자 없는 긴 숫자(카드번호·승인번호·바코드) */
    s = s.replace(/(^|[^\d])(\d{11,})(?!\d)/g, '$1 ');
    /* 용량·수량 단위가 붙은 숫자 */
    s = s.replace(/\d+(?:\.\d+)?\s*(?:kg|g|mg|ml|L|ℓ|%|개|봉|팩|입|포|매|병|캔|박스)(?![가-힣A-Za-z])/gi, ' ');
    /* 금액에 쉼표가 있는 줄에서는 쉼표 없는 4~12자리 숫자를 상품코드로 본다: 210025 12,800 1 12,800 */
    if (/(^|[^\d])\d{1,3}(?:,\d{3})+/.test(s)) {
      s = s.replace(/(^|\s)\d{4,12}(?=\s|$)/g, '$1 ');
    } else {
      s = s.replace(/(^|\s)\d{7,12}(?=\s|$)/g, '$1 ');
    }
    return s;
  }

  function amountsIn(line) {
    var s = prepNumLine(line);
    var out = [], m;
    var re = /(^|[^\d,.])(\d{1,3}(?:,\d{3})+|\d{2,9})(?![\d,])/g;
    while ((m = re.exec(s))) {
      var raw = m[2];
      var v = Number(raw.replace(/,/g, ''));
      if (!isFinite(v) || v < 100 || v > 99999999) continue;
      out.push({ value: v, raw: raw, index: m.index });
      if (m[0].length === 0) re.lastIndex++;
    }
    return out;
  }

  /* 합계로 보이는 줄 — 점수가 높을수록 합계일 가능성이 크다 */
  var TOTAL_STRONG = /(합\s*계\s*금\s*액|총\s*합\s*계\s*금\s*액|총\s*합\s*계|총\s*금\s*액|총\s*액|결\s*제\s*금\s*액|승\s*인\s*금\s*액|청\s*구\s*금\s*액|받\s*을\s*금\s*액|영\s*수\s*증\s*금\s*액|판\s*매\s*금\s*액|매\s*출\s*액|총\s*거\s*래\s*금\s*액|거\s*래\s*금\s*액|합\s*계|총\s*계)/;
  var TOTAL_MED = /(결\s*제\s*금\s*액|승인\s*금액|청구\s*금액|받을\s*금액|영수증\s*금액|판매\s*금액|매출\s*액|금\s*액)/;
  var TOTAL_WEAK = /(받\s*은\s*금\s*액|받은\s*금액|현\s*금|카\s*드|거\s*스\s*름\s*돈|잔\s*돈)/;
  var SUBTOTAL_LINE = /(부\s*가\s*세|세\s*액|봉\s*사\s*료|공\s*급\s*가\s*액|과\s*세\s*표\s*준|과세\s*물품|면세\s*물품|면\s*세|소\s*계|물품\s*합계|상품\s*합계|과세\s*합계|수\s*량|단\s*가)/;
  var TAX_BASE_RE = /(공\s*급\s*가\s*액|공\s*급\s*대\s*가|과\s*세\s*물\s*품|과\s*세\s*합\s*계|과\s*세\s*표\s*준)/;
  var VAT_RE = /(부\s*가\s*세|VAT|세\s*액)/i;
  var EXEMPT_RE = /(면\s*세\s*물\s*품|면\s*세\s*금\s*액|면\s*세)/;
  var PAY_RE = /(신\s*용\s*카\s*드|체\s*크\s*카\s*드|카\s*드\s*지\s*불|현\s*금\s*지\s*불|현\s*금\s*매\s*출|계\s*좌\s*이\s*체|결\s*제\s*수\s*단|현\s*금|카\s*드)/;

  function pickTotal(lines, itemsSum, itemCount) {
    var best = null;          // {value, score, order}
    var received = 0, change = 0, payMax = 0, taxBase = 0, vat = 0, exempt = 0;
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i];
      var amts = amountsIn(ln);
      if (!amts.length) continue;
      var maxV = 0;
      for (var k = 0; k < amts.length; k++) if (amts[k].value > maxV) maxV = amts[k].value;
      if (!maxV) continue;

      var isReceived = /(받\s*은\s*금\s*액|받은\s*금액|투입\s*금액|현금\s*투입)/.test(ln);
      var isChange = /(거\s*스\s*름\s*돈|잔\s*돈|거스름)/.test(ln);
      if (isReceived) received = Math.max(received, maxV);
      if (isChange) change = Math.max(change, maxV);
      if (!isReceived && !isChange && PAY_RE.test(ln) &&
          !/(영\s*수\s*증|전\s*표|번\s*호|매\s*출\s*표|승\s*인\s*번\s*호|사\s*용\s*내\s*역|내\s*역|포\s*인\s*트|적\s*립)/.test(ln)) {
        payMax = Math.max(payMax, maxV);
      }
      if (TAX_BASE_RE.test(ln) && !/부\s*가\s*세/.test(ln)) taxBase = Math.max(taxBase, maxV);
      if (VAT_RE.test(ln) && !EXEMPT_RE.test(ln)) vat = Math.max(vat, maxV);
      if (EXEMPT_RE.test(ln) && !VAT_RE.test(ln) && !TAX_BASE_RE.test(ln)) exempt = Math.max(exempt, maxV);

      var score = 0;
      if (TOTAL_STRONG.test(ln)) score = 5;
      else if (TOTAL_MED.test(ln)) score = 3;
      else if (TOTAL_WEAK.test(ln)) score = 1;
      if (score > 0 && SUBTOTAL_LINE.test(ln) && !/(합\s*계\s*금\s*액|총\s*합\s*계|총\s*금\s*액|총\s*액)/.test(ln)) {
        score = Math.min(score, 2);
      }
      if (score === 0) continue;
      if (!best || score > best.score || (score === best.score && maxV > best.value)) {
        best = { value: maxV, score: score, order: i };
      }
    }

    /* 후보들의 '표'를 모아 가장 많이 지지받는 값을 고른다.
       — 합계 줄(23,660) + 품목 합(23,660) + 과세물품+부가세+면세물품(23,660) + 결제 줄(23,660)이
         서로 맞으면 그 값을 택한다. 합계 줄 숫자를 OCR 이 흘려도 다른 단서가 같은 값을 가리키면 살아난다. */
    var votes = {};
    function add(v, w, tag) {
      if (!(v >= 100 && v <= 99999999)) return;
      var key = String(v);
      if (!votes[key]) votes[key] = { value: v, w: 0, total: false };
      votes[key].w += w;
      if (tag === 'total') votes[key].total = true;
    }
    if (best && best.score >= 3) add(best.value, 3, 'total');
    else if (best && best.score >= 1) add(best.value, 1.5, 'label');
    if (itemsSum > 0 && itemCount > 0) add(itemsSum, 2, 'items');
    if (taxBase > 0 && vat > 0) add(taxBase + vat + (exempt || 0), 2, 'tax');
    else if (exempt > 0 && taxBase === 0 && vat === 0) add(exempt, 1, 'exempt');
    if (payMax) add(payMax, 1.5, 'pay');
    if (received && change && received > change) add(received - change, 1.5, 'net');

    var keys = Object.keys(votes);
    if (keys.length) {
      keys.sort(function (a, b) {
        var A = votes[a], B = votes[b];
        if (Math.abs(B.w - A.w) > 1e-9) return B.w - A.w;
        if (A.total !== B.total) return A.total ? -1 : 1;
        return B.value - A.value;
      });
      return votes[keys[0]].value;
    }

    if (received && change && received > change) return received - change;
    if (payMax) return payMax;

    /* 합계 표시를 못 찾으면 — 전체에서 가장 큰 금액을 합계로 본다 */
    var fallback = 0;
    for (var j = 0; j < lines.length; j++) {
      var l2 = lines[j];
      if (/(사\s*업\s*자|등\s*록\s*번\s*호|전\s*화|TEL|FAX|휴\s*대\s*폰|카\s*드\s*번\s*호|승\s*인\s*번\s*호|가\s*맹\s*점\s*번\s*호|포\s*인\s*트|잔\s*액|누\s*적|고\s*객|회\s*원)/i.test(l2)) continue;
      var a2 = amountsIn(l2);
      for (var q = 0; q < a2.length; q++) if (a2[q].value > fallback) fallback = a2[q].value;
    }
    return fallback || 0;
  }

  /* ══════════════════════════════════════════════════════════════════
     3. 날짜 찾기
     ══════════════════════════════════════════════════════════════════ */

  function validYmd(y, mo, d) {
    y = +y; mo = +mo; d = +d;
    if (!(y >= 2000 && y <= 2099 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) return '';
    var dt = new Date(y, mo - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return '';
    return y + '-' + pad2(mo) + '-' + pad2(d);
  }

  function parseDateText(t, curYear, strictYear) {
    if (!t) return '';
    var s = toHalf(t).replace(/\s+/g, ' ');
    var m = /(20\d{2})\s*[년.\-\/]\s*(\d{1,2})\s*[월.\-\/]\s*(\d{1,2})\s*일?/.exec(s);
    if (m) return validYmd(m[1], m[2], m[3]);
    m = /(20\d{2})(\d{2})(\d{2})(?!\d)/.exec(s);
    if (m) { var v0 = validYmd(m[1], m[2], m[3]); if (v0) return v0; }
    /* 두 자리 연도: 26-12-13 · 26.12.13 · 26/12/13 · 26년 12월 13일 */
    m = /(^|[^\d.\-\/])(\d{2})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/.exec(s);
    if (m) { var v3 = validYmd('20' + m[2], m[3], m[4]); if (v3) return v3; }
    m = /(^|[^\d])(\d{2})\s*[.\-\/]\s*(\d{1,2})\s*[.\-\/]\s*(\d{1,2})(?![\d.\-\/]?\d)/.exec(s);
    if (m) {
      var yy = 2000 + Number(m[2]);
      var cy0 = Number(curYear) || new Date().getFullYear();
      /* 사업자번호(416-81-84295)·전화(061-726-3388)·카드번호(4679-… )는 앞뒤 숫자 모양 때문에 걸러진다 */
      var v2 = validYmd(yy, m[3], m[4]);
      if (v2 && Math.abs(cy0 - yy) <= 10) return v2;
    }
    if (strictYear) return '';
    /* 연도가 없는 날짜는 전화번호(010-1234-5678)·사업자번호 같은 줄에서 잘못 읽지 않게 */
    if (/\d{2,4}\s*-\s*\d{3,4}\s*-\s*\d{4}/.test(s)) return '';
    var yr = Number(curYear) || new Date().getFullYear();
    m = /(\d{1,2})\s*월\s*(\d{1,2})\s*일/.exec(s);
    if (m) { var v4 = validYmd(yr, m[1], m[2]); if (v4) return v4; }
    m = /(^|[^\d])(\d{1,2})\s*[.\-\/]\s*(\d{1,2})(?![\d])/.exec(s);
    if (m) { var v5 = validYmd(yr, m[2], m[3]); if (v5) return v5; }
    return '';
  }

  var DATE_LABEL = /(거\s*래\s*일\s*시|거\s*래\s*일|판\s*매\s*일|매\s*출\s*일|결\s*제\s*일|승\s*인\s*일\s*시|승\s*인\s*일|일\s*자|일\s*시|날\s*짜|DATE)/i;

  function pickDate(lines, curYear) {
    var i, d;
    for (i = 0; i < lines.length; i++) {
      if (!DATE_LABEL.test(lines[i])) continue;
      d = parseDateText(lines[i], curYear);
      if (d) return { date: d, labeled: true };
      /* 라벨 줄 다음 줄에 날짜만 있는 경우 */
      if (i + 1 < lines.length) {
        d = parseDateText(lines[i + 1], curYear);
        if (d) return { date: d, labeled: true };
      }
    }
    for (i = 0; i < lines.length; i++) {
      d = parseDateText(lines[i], curYear, true);
      if (d) return { date: d, labeled: false };
    }
    /* 연도 없이 적힌 날짜(12.20 / 12월 20일)는 날짜처럼 생긴 줄에서만 */
    for (i = 0; i < lines.length; i++) {
      var ln2 = toHalf(lines[i]).trim();
      if (/(사\s*업\s*자|등\s*록|전\s*화|TEL|FAX|휴\s*대|카\s*드|승\s*인|가\s*맹\s*점\s*번\s*호)/i.test(ln2)) continue;
      if (!/(^\d{1,2}\s*[.\-\/]\s*\d{1,2}(\s|$))|(^\d{1,2}\s*월\s*\d{1,2}\s*일)/.test(ln2)) continue;
      d = parseDateText(ln2, curYear, false);
      if (d) return { date: d, labeled: false };
    }
    return { date: '', labeled: false };
  }

  /* ══════════════════════════════════════════════════════════════════
     4. 상호명 찾기
     ══════════════════════════════════════════════════════════════════ */

  var MERCHANT_LABEL = /(상\s*호\s*명|가\s*맹\s*점\s*명|매\s*장\s*명|업\s*체\s*명|상\s*호|가\s*맹\s*점|판\s*매\s*자|공\s*급\s*자|매\s*장|점\s*포\s*명)/;
  var MERCHANT_BAD = /(영\s*수\s*증|매\s*출\s*표|매출\s*전표|신\s*용\s*카\s*드|체\s*크\s*카\s*드|현\s*금\s*영\s*수\s*증|카\s*드\s*전\s*표|사\s*업\s*자|등\s*록\s*번\s*호|대\s*표\s*자|대\s*표|전\s*화|TEL|FAX|주\s*소|일\s*자|날\s*짜|시\s*간|거\s*래\s*번\s*호|승\s*인\s*번\s*호|카\s*드\s*번\s*호|합\s*계|금\s*액|부\s*가\s*세|세\s*액|단\s*가|수\s*량|품\s*명|상\s*품\s*명|항\s*목|감\s*사\s*합\s*니\s*다|이\s*용\s*해|주\s*문\s*서|테\s*이\s*블|포\s*장|배\s*달|www\.|\.com|@|http)/i;
  var MERCHANT_SUFFIX = /(마\s*트|상\s*회|상\s*사|식\s*당|카\s*페|커\s*피|분\s*식|김\s*밥|편\s*의\s*점|약\s*국|농\s*원|베\s*이\s*커\s*리|제\s*과|빵\s*집|떡\s*집|치\s*킨|피\s*자|국\s*밥|수\s*산|축\s*산|농\s*협|축\s*협|슈\s*퍼|스\s*토\s*어|센\s*터|문\s*구|마\s*트|주\s*유\s*소|약\s*국|병\s*원|의\s*원|교\s*회|학\s*원|서\s*점|상\s*점|도\s*매|유\s*통|식\s*품|푸\s*드|치\s*과\s*방|미\s*용\s*실|세\s*탁\s*소|인\s*쇄|복\s*사|프린트|충\s*전\s*소|주\s*차\s*장)/;

  function looksLikeName(s) {
    s = cleanLine(s);
    if (s.length < 2 || s.length > 34) return false;
    if (MERCHANT_BAD.test(s)) return false;
    if (/[:：;；]/.test(s)) return false;
    var h = s.replace(/[\s()\[\]{}주식회사유한회사㈜]/g, '');
    if (h.length < 2) return false;
    var hangul = (h.match(/[가-힣]/g) || []).length;
    var alpha = (h.match(/[A-Za-z]/g) || []).length;
    var num = (h.match(/\d/g) || []).length;
    if (num > Math.max(2, h.length * 0.3)) return false;
    if (hangul < 2 && alpha < 3) return false;
    if (hangul + alpha < h.length * 0.6) return false;
    return true;
  }

  function cleanMerchantVal(v) {
    var s = cleanLine(v);
    s = s.replace(/^[\s:：;；.\-·•|_~]+/, '');
    /* 뒤에 붙은 사업자번호·대표·전화 등은 자른다 */
    s = s.replace(/\s*(사\s*업\s*자|등\s*록\s*번\s*호|대\s*표|전\s*화|TEL|FAX|주\s*소|\d{2,4}-\d{2,4}-\d{4,6}).*$/i, '').trim();
    s = s.replace(/[,\s]+$/, '');
    if (s.length > 40) s = s.slice(0, 40).trim();
    return s;
  }

  function pickMerchant(lines) {
    var i, j;
    /* ① 라벨이 있는 줄 (상호명 · 가맹점명 · 매장명 …) */
    var labeledGood = '';
    for (i = 0; i < lines.length; i++) {
      var ln = lines[i];
      var m = MERCHANT_LABEL.exec(ln);
      if (!m) continue;
      var at = m.index + m[0].length;
      var tail = cleanLine(ln.slice(at));
      /* '가맹점번호' 처럼 번호 항목은 상호명이 아니다 */
      if (/^(번\s*호|NO\.?|ID|코\s*드)/i.test(tail)) continue;
      tail = tail.replace(/^[\s:：;；=]+/, '');
      var val = cleanMerchantVal(tail);
      if (val.length >= 2 && !MERCHANT_BAD.test(val) && looksLikeName(val)) {
        if (!labeledGood) labeledGood = val;
      } else if (!val && i + 1 < lines.length && looksLikeName(lines[i + 1])) {
        if (!labeledGood) labeledGood = cleanMerchantVal(lines[i + 1]);
      }
    }
    /* ② 영수증 위쪽 줄에서 이름처럼 생긴 줄 고르기 */
    var pool = lines.slice(0, Math.min(lines.length, 10));
    var best = '', bestScore = -1;
    for (j = 0; j < pool.length; j++) {
      var s = pool[j];
      if (!looksLikeName(s)) continue;
      var score = 0;
      if (MERCHANT_SUFFIX.test(s)) score += 5;
      if (/\(주\)|㈜|주식회사|유한회사/.test(s)) score += 2;
      if (j === 0) score += 1.5;
      else if (j <= 2) score += 1.5;
      else score -= (j * 0.15);
      /* 머리글 같은 부드러운 문장은 낮게 */
      if (/합니다|하세요|입니다|됩니다|있습니다|환영|오신| Thank/i.test(s)) score -= 4;
      if (score > bestScore) { bestScore = score; best = s; }
    }
    var top = best ? cleanMerchantVal(best) : '';
    /* ③ 교차 보조 — 하단 「가맹점명 : …」 이 또렷하면 윗줄 OCR 오타((주연안에스…)를 덮어쓴다 */
    if (labeledGood) return labeledGood;
    return top;
  }

  /* ══════════════════════════════════════════════════════════════════
     5. 주요 품목 찾기
     ══════════════════════════════════════════════════════════════════ */

  var ITEM_BAD = /(합\s*계|총\s*금|총\s*액|총\s*수|결\s*제|승\s*인|받\s*은|거\s*스\s*름|잔\s*돈|부\s*가\s*세|세\s*액|과\s*세|면\s*세|봉\s*사\s*료|공\s*급\s*가|할\s*인|에\s*누\s*리|현\s*금|카\s*드|포\s*인\s*트|적\s*립|잔\s*액|누\s*적|단\s*가|수\s*량|금\s*액|상\s*품\s*명|품\s*명|품\s*목|번호|사\s*업\s*자|등\s*록|대\s*표|주\s*소|전\s*화|TEL|FAX|일\s*자|날\s*짜|시\s*간|거\s*래|주\s*문|테\s*이\s*블|포\s*장|배\s*달|영\s*수\s*증|매\s*출\s*표|매출\s*전표|영\s*수|감\s*사\s*합\s*니\s*다|이\s*용\s*해|쿠\s*폰|할\s*인\s*금\s*액|봉사료|반\s*품|교\s*환|안\s*내)/;
  var ITEM_HEADER_WORD = /(상\s*품\s*명|품\s*명|품\s*목\s*명|메\s*뉴\s*명|상\s*품\s*내\s*역|구\s*매\s*내\s*역|주\s*문\s*내\s*역)/;
  var ITEM_STOP = /(합\s*계|총\s*합\s*계|총\s*금\s*액|총\s*액|총\s*금|결\s*제\s*금|승\s*인\s*금|받\s*을\s*금|받\s*은\s*금|거\s*스\s*름|잔\s*돈|부\s*가\s*세|세\s*액|과\s*세\s*물|면\s*세\s*물|봉\s*사\s*료|공\s*급\s*가|에\s*누\s*리|현\s*금\s*영|신\s*용\s*카\s*드|체\s*크\s*카\s*드|현\s*금\s*지|카\s*드\s*지|포\s*인\s*트|적\s*립|잔\s*액|누\s*적|사\s*업\s*자|등\s*록\s*번|대\s*표\s*자|주\s*소|전\s*화\s*번|가\s*맹\s*점|고\s*객|영\s*수\s*증|매\s*출\s*표|매\s*출\s*전\s*표|감\s*사\s*합\s*니|이\s*용\s*해|쿠\s*폰|할\s*인|반\s*품|교\s*환)/;

  function isItemHeaderLine(ln) {
    var t = toHalf(ln);
    if (ITEM_HEADER_WORD.test(t)) return true;
    var n = 0;
    if (/단\s*가/.test(t)) n++;
    if (/수\s*량/.test(t)) n++;
    if (/금\s*액/.test(t)) n++;
    if (n >= 2 && !amountsIn(t).length) return true;
    return false;
  }

  function cleanItemName(s) {
    s = toHalf(s).replace(/_/g, ' ').replace(/[\[\]|#]/g, ' ').replace(/\s+/g, ' ').trim();
    s = s.replace(/^[\s\-*×xX#]+/, '');
    s = s.replace(/^\d{1,3}\s*[.)\]]\s*/, '');
    s = s.replace(/\s+[*xX×]\s*\d+\s*$/, '');
    s = s.replace(/[,\s\]:;#*]+$/, '');
    return s.trim();
  }

  /* 이름 줄에서 끝에 붙은 숫자(단가·수량·금액)를 떼어 낸다.
     '생수 2L 2 1,000 2,000' → name '생수 2L', nums [2, 1000, 2000] */
  function splitItemLine(line) {
    var s = toHalf(line).replace(/\s+/g, ' ').trim();
    s = s.replace(/\s+#\s*$/, '');
    var tail = [];
    var guard = 0;
    while (guard++ < 8) {
      var m = /(?:^|\s)([\-*]\s*)?(\d{1,3}(?:,\d{3})+|\d{1,7})(\s*원)?\s*$/.exec(s);
      if (!m) break;
      var before = s.slice(0, m.index).trim();
      if (!before) break;
      tail.unshift(Number(m[2].replace(/,/g, '')));
      s = before;
    }
    return { name: cleanItemName(s), nums: tail };
  }

  /* 품목 상세 줄에서 숫자 토큰만 뽑는다 (코드·바코드·날짜·전화·단위는 prepNumLine 이 지운다) */
  function detailNumTokens(line) {
    var s = prepNumLine(line);
    var out = [], m;
    var re = /(\d{1,3}(?:,\d{3})+|\d+)/g;
    while ((m = re.exec(s))) {
      var raw = m[1];
      var v = Number(raw.replace(/,/g, ''));
      if (!isFinite(v) || v <= 0) continue;
      out.push({ value: v, raw: raw, comma: raw.indexOf(',') >= 0 });
      if (m[0].length === 0) re.lastIndex++;
    }
    return out;
  }

  /* 숫자 [단가, 수량, 금액] 또는 [수량, 금액] 등을 단가·수량·합계로 나눈다 */
  function assignAmounts(valsIn, order) {
    var vals = [];
    for (var i = 0; i < valsIn.length; i++) {
      var v = typeof valsIn[i] === 'number' ? valsIn[i] : valsIn[i].value;
      if (v > 0) vals.push(v);
    }
    if (vals.length > 3) vals = vals.slice(vals.length - 3);
    if (!vals.length) return null;
    if (vals.length === 1) return { unitPrice: vals[0], qty: 1, amount: vals[0] };
    if (vals.length === 2) {
      var a = vals[0], b = vals[1];
      if (a <= 99 && b >= 100 && b % a === 0) return { unitPrice: b / a, qty: a, amount: b };
      if (a === b) return { unitPrice: a, qty: 1, amount: b };
      if (a >= 100 && b >= 100) {
        if (a < b && b % a === 0) return { unitPrice: a, qty: b / a, amount: b };
        return { unitPrice: a, qty: 1, amount: b };
      }
      if (a <= 99) return { unitPrice: Math.round(b / a), qty: a, amount: b };
      return { unitPrice: a, qty: 1, amount: b };
    }
    var x = vals[0], y = vals[1], z = vals[2];
    var unit, qty;
    if (order && order[0] === 'qty') { qty = x; unit = y; } else { unit = x; qty = y; }
    /* 수량이 100 이상이거나 단가가 100 미만이면 두 값이 뒤바뀐 것으로 본다 */
    if (qty >= 100 && unit <= 99) { var t = qty; qty = unit; unit = t; }
    var ok = (unit * qty === z);
    if (!ok && unit * qty === z) ok = true;
    if (!ok) {
      var u2 = qty, q2 = unit;
      if (u2 * q2 === z && q2 <= 999) { unit = u2; qty = q2; ok = true; }
    }
    if (!ok && qty > 0 && z % qty === 0) unit = Math.round(z / qty);
    else if (!ok && unit > 0 && z % unit === 0) qty = Math.round(z / unit);
    return { unitPrice: Math.round(unit), qty: Math.round(qty), amount: Math.round(z) };
  }

  function makeItemsText(items) {
    if (!items || !items.length) return '';
    var names = [];
    for (var i = 0; i < items.length; i++) if (items[i] && items[i].name) names.push(items[i].name);
    if (!names.length) return '';
    return names.slice(0, 3).join(', ') + (names.length > 3 ? ' 외 ' + (names.length - 3) + '품목' : '');
  }

  /**
   * 품목별 [{name, unitPrice, qty, amount}] 추출
   *  - 2줄 품목: `001 청)딸기 국내산` + 다음 줄 `210025 12,800 1 12,800`
   *  - 1줄 품목: `생수 2L 2 1,000 2,000`
   */
  function extractItems(lines) {
    var items = [], seen = {};
    var order = ['unit', 'qty', 'amount'];
    var headerIdx = -1, i;
    var orderSet = false;
    /* 표 머리글에서 '단가·수량' 열 순서를 읽는다 (찢어진 '단가 수량' 조각도 참고) */
    for (i = 0; i < lines.length; i++) {
      var hl = toHalf(lines[i]);
      if (/단\s*가/.test(hl) && /수\s*량/.test(hl)) {
        if (!orderSet) {
          if (hl.search(/수\s*량/) < hl.search(/단\s*가/)) order = ['qty', 'unit', 'amount'];
          orderSet = true;
        }
        if (ITEM_HEADER_WORD.test(hl) || /금\s*액/.test(hl)) { headerIdx = i; break; }
      }
    }
    if (headerIdx < 0) {
      for (i = 0; i < lines.length; i++) {
        if (ITEM_HEADER_WORD.test(toHalf(lines[i]))) { headerIdx = i; break; }
      }
    }
    var start = headerIdx >= 0 ? headerIdx + 1 : 0;
    var pending = null;

    function closePending() {
      if (!pending) return;
      var p = pending;
      pending = null;
      var toks = p.detailToks.length ? p.detailToks : p.nameNums;
      var asg = assignAmounts(toks, order);
      if (!asg || !(asg.amount >= 100)) return;
      var nm = p.name;
      if (!nm) return;
      if (nm.length < 2 && !/^[가-힣A-Za-z]$/.test(nm)) return;
      if (ITEM_BAD.test(nm)) return;
      var key = comp(nm) + '|' + asg.amount;
      if (!comp(nm) || seen[key]) return;
      seen[key] = 1;
      items.push({ name: nm, unitPrice: asg.unitPrice, qty: asg.qty, amount: asg.amount });
    }

    for (i = start; i < lines.length; i++) {
      var ln = cleanLine(lines[i]);
      if (!ln) continue;
      if (/^[\-=_~*·\s]+$/.test(ln)) continue;
      var stripped = ln.replace(/^[\s|]+/, '').replace(/[\s|]+$/, '');
      if (isItemHeaderLine(stripped)) continue;

      /* ① 번호 붙은 품목 줄: 001 청)딸기 국내산 */
      var im = /^(\d{1,3})\s*[.)\]]?\s+(.+)$/.exec(stripped);
      if (im && /[가-힣A-Za-z]{2,}/.test(im[2]) && !ITEM_STOP.test(im[2])) {
        closePending();
        var sp = splitItemLine(im[2]);
        pending = { name: sp.name, nameNums: sp.nums, detailToks: [] };
        if (items.length >= 40) break;
        continue;
      }
      /* ② 합계·세금·결제·가맹점 줄이 나오면 품목 영역 끝 (품목을 하나도 못 읽었으면 그냥 건너뛴다) */
      if (ITEM_STOP.test(stripped)) {
        if (items.length) { closePending(); break; }
        pending = null;
        continue;
      }

      var dt = detailNumTokens(stripped);
      var sp2 = splitItemLine(stripped);
      var nameH = (sp2.name.match(/[가-힣]/g) || []).length;
      var nameA = (sp2.name.match(/[A-Za-z]/g) || []).length;
      var numericish = (nameH < 2 && nameA < 2);

      if (numericish) {
        /* ③ 상세 줄: 210025 12,800 1 12,800 / 8801045851945 1,400 2 2,800 */
        if (pending && dt.length) pending.detailToks = pending.detailToks.concat(dt);
        continue;
      }
      /* ④ 이름이 있는 줄 — 한 줄 품목이거나 2줄 품목의 이름 줄 */
      if (ITEM_BAD.test(ln)) continue;
      if (sp2.name.length < 2) continue;
      var hasAmount = dt.length && dt[dt.length - 1].value >= 100;
      if (hasAmount || !pending || pending.detailToks.length || pending.nameNums.length) closePending();
      if (hasAmount) {
        var nm2 = sp2.name;
        if (!nm2 || nm2.length > 60) continue;
        var asg2 = assignAmounts(dt, order);
        if (!asg2 || !(asg2.amount >= 100)) continue;
        var key2 = comp(nm2) + '|' + asg2.amount;
        if (!comp(nm2) || seen[key2]) continue;
        seen[key2] = 1;
        items.push({ name: nm2, unitPrice: asg2.unitPrice, qty: asg2.qty, amount: asg2.amount });
      } else {
        pending = { name: sp2.name, nameNums: sp2.nums, detailToks: [] };
      }
      if (items.length >= 40) break;
    }
    closePending();
    return items;
  }

  /* ══════════════════════════════════════════════════════════════════
     6. 결제수단 · 항목 추천
     ══════════════════════════════════════════════════════════════════ */

  function pickMethod(lines, rawText) {
    var t = String(rawText || lines.join(' '));
    if (/(현\s*금\s*영\s*수\s*증|현\s*금\s*결\s*제|현\s*금\s*매\s*출|현\s*금)/.test(t) && !/(신\s*용|체\s*크|카\s*드\s*결\s*제|카드\s*매출|카\s*드\s*번\s*호)/.test(t)) return '현금';
    if (/(계\s*좌\s*이\s*체|계좌\s*송금|이\s*체\s*결\s*제|무통장|송\s*금)/.test(t)) return '계좌이체';
    if (/(신\s*용\s*카\s*드|체\s*크\s*카\s*드|카\s*드\s*결\s*제|카드\s*매출|카\s*드\s*번\s*호|매\s*출\s*전\s*표|카\s*드)/.test(t)) return '카드';
    return '';
  }

  /* 의미 분류 — 각 분류마다 [부서업무 항목 후보], [금전출납부(일반) 항목 후보] */
  var CAT_RULES = [
    { key: 'worship', re: /(헌\s*금|십\s*일\s*조|주\s*정\s*헌\s*금|감\s*사\s*헌\s*금|주\s*일\s*헌\s*금|특\s*별\s*헌\s*금|찬\s*조\s*금|선\s*교\s*헌\s*금|구\s*제\s*헌\s*금|전\s*년\s*도\s*이\s*월\s*금|지\s*원\s*금|이자\s*수입)/,
      edu: ['주정헌금', '헌금', '감사헌금', '주일헌금', '특별헌금', '찬조금', '지원금', '기타수입'],
      root: ['주일헌금', '십일조', '감사헌금', '헌금', '특별', '선교', '구제'] },
    { key: 'birthday', re: /(생\s*일\s*잔\s*치|생\s*일\s*파\s*티|생\s*일\s*상|생\s*일\s*선\s*물|생\s*일)/,
      edu: ['생일잔치(교사,아동)', '간식비'],
      root: ['행사', '식비', '친교'] },
    { key: 'comfort', re: /(축\s*하|위\s*로|병\s*문\s*안|조\s*의|경\s*조|축\s*의|부\s*의|화\s*환|문\s*상)/,
      edu: ['축하 및 위로', '선물·상품'],
      root: ['기타', '행사'] },
    { key: 'craft', re: /(만\s*들\s*기|공\s*예|체\s*험\s*키\s*트|키\s*트|특\s*별\s*활\s*동|미\s*술\s*재\s*료|재\s*료\s*비|물\s*감|클\s*레\s*이|점\s*토|비\s*즈|퍼\s*니|반\s*짝\s*이)/,
      edu: ['특별활동 재료비', '교육자료'],
      root: ['비품', '행사', '기타'] },
    { key: 'education', re: /(교\s*재|교\s*과\s*서|문\s*제\s*집|참\s*고\s*서|학\s*습\s*지|지\s*도\s*서|교\s*사\s*용|공\s*과\s*책|성\s*경\s*책|동\s*화\s*책|그\s*림\s*책|도\s*서|교\s*구|보\s*드\s*게\s*임|퍼\s*즐|학\s*용\s*품|노\s*트|공\s*책|색\s*연\s*필|크\s*레\s*파\s*스|크\s*레\s*용|연\s*필|지\s*우\s*개|필\s*통|가\s*방|학\s*원\s*비|교\s*육\s*자\s*료)/,
      edu: ['교육자료', '공과(상/하반기)', '특별활동 재료비'],
      root: ['비품', '기타'] },
    { key: 'office', re: /(복\s*사\s*용\s*지|복\s*사\s*지|복\s*사|프\s*린\s*트|인\s*쇄|출\s*력|토\s*너|잉\s*크|카\s*트\s*리\s*지|사\s*무\s*용\s*품|사\s*무|비\s*품|문\s*구|청\s*소|휴\s*지|물\s*티\s*슈|소\s*독|세\s*제|쓰\s*레\s*기\s*봉\s*투|테\s*이\s*프|스\s*테\s*이\s*플\s*러|클\s*립|파\s*일|바\s*인\s*더|가\s*위|사무용\s*풀|접착제|A4)/i,
      edu: ['환경정리 및 비품', '기타지출'],
      root: ['인쇄', '비품', '사무', '기타'] },
    { key: 'event', re: /(행\s*사|풍\s*선|파\s*티\s*용\s*품|데\s*코|꾸\s*미\s*기|축\s*제|성\s*탄|크\s*리\s*스\s*마\s*스|어\s*린\s*이\s*날|수\s*련\s*회|캠\s*프|바\s*자|달\s*란\s*트|경\s*품|트\s*로\s*피|메\s*달|상\s*장|현\s*수\s*막|배\s*너|판\s*넬|장\s*식|무\s*대|음\s*향)/,
      edu: ['행사물품', '축하 및 위로', '특별활동 재료비', '기타지출'],
      root: ['행사', '기타'] },
    { key: 'gift', re: /(선\s*물|답\s*례\s*품|상\s*품\s*권|꽃\s*다\s*발|꽃\s*바\s*구\s*니|화\s*분)/,
      edu: ['선물·상품', '축하 및 위로'],
      root: ['행사', '기타'] },
    { key: 'transport', re: /(주\s*유|주\s*유\s*소|휘\s*발\s*유|경\s*유|주\s*차|버\s*스|택\s*시|기\s*차|KTX|교\s*통\s*카\s*드|톨\s*게\s*이\s*트|하\s*이\s*패\s*스|운\s*임)/i,
      edu: ['교통비', '기타지출'],
      root: ['차량', '유류', '기타'] },
    { key: 'meal', re: /(식\s*당|음\s*식\s*점|식\s*사|점\s*심|저\s*녁|식\s*대|국\s*밥|김\s*밥|분\s*식|떡\s*볶\s*이|순\s*대|치\s*킨|피\s*자|햄\s*버\s*거|돈\s*가\s*스|돈\s*까\s*스|삼\s*겹\s*살|갈\s*비|백\s*반|한\s*정\s*식|배\s*달|도\s*시\s*락|찬\s*조|커\s*피|카\s*페|아\s*메\s*리\s*카\s*노|라\s*떼)/,
      edu: ['간식·식비', '간식비'],
      root: ['식비', '친교'] },
    { key: 'snack', re: /(과\s*자|스\s*낵|젤\s*리|사\s*탕|초\s*콜\s*릿|초\s*코|아\s*이\s*스\s*크\s*림|빙\s*과|음\s*료|주\s*스|사\s*이\s*다|콜\s*라|우\s*유|요\s*구\s*르\s*트|빵|케\s*이\s*크|케\s*익|도\s*넛|쿠\s*키|떡|과\s*일|바\s*나\s*나|사\s*과|귤|포\s*도|딸\s*기|수\s*박|참\s*외|방\s*울\s*토\s*마\s*토|간\s*식|다\s*과|팝\s*콘|라\s*면)/,
      edu: ['간식비', '간식·식비'],
      root: ['식비', '친교'] }
  ];

  function normCatList(cats) {
    var out = [];
    if (!cats) return out;
    for (var i = 0; i < cats.length; i++) {
      var c = cats[i];
      if (typeof c === 'string') out.push({ value: c, label: c });
      else if (c && (c.value != null || c.label != null)) out.push({ value: String(c.value != null ? c.value : c.label), label: String(c.label != null ? c.label : c.value) });
    }
    return out;
  }

  /* 금액·날짜를 뺀 글자에서 분류 규칙에 맞는 것들을 순서대로 모은다 */
  function matchCatKeys(parsed) {
    var itemTxt = (parsed.items || []).map(function (x) { return x && x.name ? x.name : (typeof x === 'string' ? x : ''); }).join(' ');
    var t = [parsed.merchant || '', itemTxt, parsed.rawText || ''].join(' ');
    var keys = [];
    for (var i = 0; i < CAT_RULES.length; i++) {
      if (CAT_RULES[i].re.test(t)) keys.push(CAT_RULES[i].key);
    }
    return keys;
  }

  /**
   * 항목 추천 — options.categories(문자열 배열 또는 {value,label})에서 고른다.
   * options.app = 'edu' | 'root' | 'generic'  · options.default = 못 찾았을 때
   */
  function pickCategory(parsed, options) {
    options = options || {};
    var cats = normCatList(options.categories);
    if (!cats.length) return '';
    var app = options.app || 'generic';
    var keys = (parsed && parsed.catKeys && parsed.catKeys.length) ? parsed.catKeys : matchCatKeys(parsed || {});
    var i, k, j, r, cand, cat;
    for (i = 0; i < keys.length; i++) {
      r = null;
      for (k = 0; k < CAT_RULES.length; k++) if (CAT_RULES[k].key === keys[i]) { r = CAT_RULES[k]; break; }
      if (!r) continue;
      cand = r[app] || r.root || r.edu || [];
      for (j = 0; j < cand.length; j++) {
        var kw = comp(cand[j]).toLowerCase();
        if (!kw) continue;
        for (var c = 0; c < cats.length; c++) {
          var label = comp(cats[c].label).toLowerCase();
          var value = comp(cats[c].value).toLowerCase();
          if (label === kw || value === kw) return cats[c].value;
        }
        for (var c2 = 0; c2 < cats.length; c2++) {
          var label2 = comp(cats[c2].label).toLowerCase();
          var value2 = comp(cats[c2].value).toLowerCase();
          if (label2.indexOf(kw) >= 0 || value2.indexOf(kw) >= 0 || kw.indexOf(label2) >= 0) return cats[c2].value;
        }
      }
    }
    /* 규칙에 없어도 항목 이름 글자가 영수증에 있으면 그것을 고른다 */
    var it2 = ((parsed && parsed.items) || []).map(function (x) { return x && x.name ? x.name : (typeof x === 'string' ? x : ''); }).join(' ');
    var text = comp([parsed && parsed.merchant, it2, parsed && parsed.rawText].join(' ')).toLowerCase();
    for (var c3 = 0; c3 < cats.length; c3++) {
      var l3 = comp(cats[c3].label).toLowerCase();
      if (l3.length >= 2 && text.indexOf(l3) >= 0) return cats[c3].value;
    }
    if (options.default) return options.default;
    for (var c4 = 0; c4 < cats.length; c4++) {
      if (/기\s*타/.test(cats[c4].label) || /기\s*타/.test(cats[c4].value)) return cats[c4].value;
    }
    return cats[cats.length - 1].value;
  }

  /* ══════════════════════════════════════════════════════════════════
     7. 영수증 파서 — 줄글 → {date, amount, merchant, items, itemMemo, …}
     ══════════════════════════════════════════════════════════════════ */

  /**
   * @param {string[]|string} linesOrText  ML Kit·Tesseract 이 읽은 줄(또는 줄바꿈 글자)
   * @param {object} [opts]  { year: 2026, categories: [...], app: 'edu'|'root', defaultCategory }
   */
  function parseReceipt(linesOrText, opts) {
    opts = opts || {};
    var lines = normLines(linesOrText);
    var rawText = lines.join('\n');
    var curYear = opts.year || new Date().getFullYear();

    var dt = pickDate(lines, curYear);
    var merchant = pickMerchant(lines);
    var items = extractItems(lines);
    var itemsSum = 0;
    for (var ii = 0; ii < items.length; ii++) itemsSum += Number(items[ii].amount) || 0;
    var amount = pickTotal(lines, itemsSum, items.length);
    var method = pickMethod(lines, rawText);
    var itemsText = makeItemsText(items);

    var out = {
      date: dt.date || '',
      dateLabeled: !!dt.labeled,
      amount: Number(amount) || 0,
      merchant: merchant || '',
      items: items,
      itemsText: itemsText,
      method: method,
      lines: lines,
      rawText: rawText
    };
    out.catKeys = matchCatKeys(out);
    out.catKey = out.catKeys[0] || '';
    out.category = pickCategory(out, opts);
    return out;
  }

  /* ══════════════════════════════════════════════════════════════════
     8. 작은 도구 — 스타일 · 요소 · 글자
     ══════════════════════════════════════════════════════════════════ */

  var ACCENT = '#1c6b4b', ACCENT_D = '#124b34', ACCENT_SOFT = '#e8f2ec';

  var CSS = '' +
    '.rcs-mask{position:fixed;inset:0;z-index:4200;background:rgba(10,22,17,.62);display:flex;align-items:center;justify-content:center;padding:10px;box-sizing:border-box;font-family:inherit;line-height:1.45}' +
    '.rcs-sheet{background:#fff;color:#1b2a24;width:100%;max-width:500px;max-height:97vh;max-height:97dvh;overflow:auto;border-radius:20px;box-shadow:0 18px 50px rgba(0,0,0,.35);display:flex;flex-direction:column}' +
    '.rcs-head{display:flex;align-items:center;gap:8px;padding:13px 15px;border-bottom:1px solid #e3ece7;position:sticky;top:0;background:#fff;z-index:6}' +
    '.rcs-head b{font-size:15.5px;flex:1;min-width:0;line-height:1.3}' +
    '.rcs-head .rcs-sub{font-weight:700;font-size:11px;color:#5d7168;margin-left:4px;background:#eef4f1;border-radius:999px;padding:2px 8px;vertical-align:1px;white-space:nowrap}' +
    '.rcs-x{border:0;background:#eef3f0;color:#345;border-radius:10px;height:34px;padding:0 12px;font-size:12.5px;font-weight:800;cursor:pointer}' +
    '.rcs-body{padding:13px 15px 4px}' +
    '.rcs-stage{position:relative;background:#0a120e;border-radius:15px;overflow:hidden;aspect-ratio:3/4;max-height:60vh;margin:0 auto;width:100%;min-height:220px}' +
    '.rcs-stage video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}' +
    '.rcs-guide{position:absolute;left:6%;right:6%;top:8%;bottom:8%;border:3px solid #fff;border-radius:12px;box-shadow:0 0 0 9999px rgba(0,0,0,.5);pointer-events:none;box-sizing:border-box}' +
    '.rcs-guide i{position:absolute;width:22px;height:22px;border:4px solid #ffc15e;border-radius:6px;box-sizing:border-box}' +
    '.rcs-guide i:nth-child(1){left:-5px;top:-5px;border-right:0;border-bottom:0}' +
    '.rcs-guide i:nth-child(2){right:-5px;top:-5px;border-left:0;border-bottom:0}' +
    '.rcs-guide i:nth-child(3){left:-5px;bottom:-5px;border-right:0;border-top:0}' +
    '.rcs-guide i:nth-child(4){right:-5px;bottom:-5px;border-left:0;border-top:0}' +
    '.rcs-guide span{position:absolute;left:50%;transform:translateX(-50%);bottom:8px;white-space:nowrap;background:rgba(0,0,0,.62);color:#fff;font-size:11px;font-weight:800;padding:4px 10px;border-radius:999px;max-width:94%;overflow:hidden;text-overflow:ellipsis}' +
    '.rcs-fb{position:absolute;inset:0;display:none;align-items:center;justify-content:center;text-align:center;color:#fff;font-size:12.5px;line-height:1.5;padding:18px}' +
    '.rcs-stage.off video,.rcs-stage.off .rcs-guide{display:none}' +
    '.rcs-stage.off .rcs-fb{display:flex}' +
    '.rcs-proc{position:absolute;inset:0;background:rgba(6,16,12,.8);color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;font-size:13px;font-weight:700;text-align:center;padding:16px;z-index:5}' +
    '.rcs-proc[hidden]{display:none}' +
    '.rcs-spin{width:30px;height:30px;border:3px solid rgba(255,255,255,.3);border-top-color:#ffc15e;border-radius:50%;animation:rcs-rot .8s linear infinite}' +
    '@keyframes rcs-rot{to{transform:rotate(360deg)}}' +
    '.rcs-msg{margin:9px 2px 0;font-size:12.5px;color:#3c5148;line-height:1.45;min-height:18px}' +
    '.rcs-btns{display:flex;gap:8px;margin-top:10px}' +
    '.rcs-btn{flex:1;display:inline-flex;align-items:center;justify-content:center;gap:6px;height:48px;border-radius:13px;border:1.5px solid #cfdad4;background:#fff;color:#1b2a24;font-size:14.5px;font-weight:800;cursor:pointer;text-align:center;padding:0 10px;box-sizing:border-box;margin:0}' +
    '.rcs-btn.primary{background:ACCENT;border-color:ACCENT;color:#fff}' +
    '.rcs-btn:disabled{opacity:.45}' +
    '.rcs-note{font-size:11px;color:#6a7f75;margin:9px 2px 0;line-height:1.45}' +
    '.rcs-field{margin:9px 0 0}' +
    '.rcs-field label{display:block;font-size:12px;font-weight:800;color:#39504a;margin:0 0 4px}' +
    '.rcs-field input,.rcs-field select{width:100%;box-sizing:border-box;height:44px;border:1.5px solid #cfdad4;border-radius:11px;padding:0 11px;font-size:15px;font-weight:700;color:#1b2a24;background:#fff;margin:0}' +
    '.rcs-field input:focus,.rcs-field select:focus{outline:none;border-color:ACCENT;box-shadow:0 0 0 3px rgba(28,107,75,.12)}' +
    '.rcs-grid2{display:grid;grid-template-columns:1fr 1fr;gap:8px}' +
    '.rcs-thumb{display:flex;gap:10px;align-items:center;margin:2px 0 2px;background:#f5f8f6;border:1px solid #e0e9e4;border-radius:12px;padding:8px}' +
    '.rcs-thumb img{width:58px;height:76px;object-fit:cover;border-radius:8px;border:1px solid #d7e2dc;background:#fff;flex:0 0 auto}' +
    '.rcs-thumb .t{font-size:11.5px;color:#5d7168;line-height:1.45;min-width:0}' +
    '.rcs-thumb .t b{display:block;font-size:12.5px;color:#1b2a24}' +
    '.rcs-picks{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}' +
    '.rcs-pick{border:1px solid #cfe0d8;background:#f2f8f5;color:#1b6a50;border-radius:999px;padding:4px 10px;font-size:11.5px;font-weight:800;cursor:pointer}' +
    '.rcs-items-box{margin:12px 0 2px;background:#f7faf8;border:1px solid #e0e9e4;border-radius:12px;padding:9px 9px 7px}' +
    '.rcs-items-head{display:flex;align-items:center;justify-content:space-between;gap:6px;margin:0 0 7px}' +
    '.rcs-items-head b{font-size:12.5px;color:#39504a}' +
    '.rcs-ihint{font-weight:600;font-size:10.5px;color:#7a8f85}' +
    '.rcs-add{border:1px solid #cfe0d8;background:#fff;color:#1b6a50;border-radius:999px;padding:5px 11px;font-size:11.5px;font-weight:800;cursor:pointer;white-space:nowrap}' +
    '.rcs-ithead,.rcs-item{display:grid;grid-template-columns:minmax(0,1fr) 32px 60px 64px 24px;gap:4px;align-items:center}' +
    '.rcs-ithead{font-size:10.5px;font-weight:800;color:#6a7f75;padding:0 1px 3px}' +
    '.rcs-ithead span:nth-child(2),.rcs-ithead span:nth-child(3),.rcs-ithead span:nth-child(4){text-align:right}' +
    '.rcs-item{padding:4px 0;border-top:1px dashed #e1ebe5}' +
    '.rcs-item input{width:100%;box-sizing:border-box;height:36px;border:1.5px solid #d7e2dc;border-radius:8px;padding:0 5px;font-size:12px;font-weight:700;color:#1b2a24;background:#fff;margin:0;text-align:right;min-width:0}' +
    '.rcs-item input[data-f="name"]{text-align:left;font-size:12.5px}' +
    '.rcs-item input:focus{outline:none;border-color:ACCENT;box-shadow:0 0 0 2px rgba(28,107,75,.12)}' +
    '.rcs-idx{border:0;background:#fdeeea;color:#b23a2b;border-radius:8px;width:24px;height:36px;font-size:15px;font-weight:800;cursor:pointer;padding:0;line-height:1}' +
    '.rcs-empty{font-size:11.5px;color:#6a7f75;padding:9px 2px;border-top:1px dashed #e1ebe5}' +
    '.rcs-sumrow{display:flex;justify-content:flex-end;align-items:baseline;gap:5px;font-size:12px;color:#39504a;padding:8px 2px 1px;border-top:1.5px solid #dfe9e4;font-weight:800}' +
    '.rcs-sumrow b{font-size:16px;color:#1b2a24}' +
    '.rcs-err{margin:8px 2px 0;font-size:12px;font-weight:700;color:#b23a2b;min-height:0;display:none}' +
    '.rcs-raw{margin:11px 0 4px;font-size:11.5px;color:#5d7168}' +
    '.rcs-raw summary{cursor:pointer;font-weight:700}' +
    '.rcs-raw pre{margin:6px 0 0;white-space:pre-wrap;word-break:break-all;font-size:11px;background:#f4f7f5;border:1px solid #dde7e1;border-radius:9px;padding:8px;max-height:170px;overflow:auto;color:#2a3b34}' +
    '.rcs-foot{display:flex;gap:8px;padding:11px 15px 15px;position:sticky;bottom:0;background:#fff;border-top:1px solid #e3ece7}' +
    '.rcs-wait{position:fixed;inset:0;z-index:4300;background:rgba(8,20,14,.55);display:flex;align-items:center;justify-content:center;padding:16px}' +
    '.rcs-wait .box{background:#fff;border-radius:16px;max-width:320px;width:100%;padding:22px 18px;text-align:center;box-shadow:0 18px 46px rgba(0,0,0,.32)}' +
    '.rcs-wait b{font-size:14.5px;color:#1b2a24}' +
    '.rcs-wait p{font-size:12px;color:#5d7168;margin:7px 0 0}' +
    '.rcs-wait .rcs-spin{margin:0 auto 10px;border-color:rgba(20,60,45,.18);border-top-color:ACCENT}' +
    '.rcp-badge{display:inline-block;min-width:18px;text-align:center;background:ACCENT;color:#fff;border-radius:999px;font-size:11px;font-weight:800;padding:2px 6px;line-height:1.25;vertical-align:1px}' +
    '.rcs-foot.col{flex-direction:column;gap:8px}' +
    '.rcs-frow{display:flex;gap:8px;width:100%}' +
    '.rcs-foot-hint{font-size:11px;color:#6a7f75;text-align:center;line-height:1.45}' +
    '.rcs-btn.soft{background:#fff7e6;border-color:#f0c36a;color:#7a4d00}' +
    '.rcs-btn.danger{background:#fdeeea;border-color:#f0b5aa;color:#b23a2b}' +
    '.rcs-btn.sm{height:42px;font-size:12.5px;border-radius:11px;padding:0 8px}' +
    '.rcs-mask.top{z-index:4400}' +
    '.rcs-toast{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:4600;background:#16261f;color:#fff;font-size:13px;font-weight:700;padding:11px 16px;border-radius:999px;box-shadow:0 8px 24px rgba(0,0,0,.3);max-width:90vw;text-align:center}' +
    '.rcs-choice{background:#fff;border-radius:18px;max-width:360px;width:100%;padding:18px 16px 14px;box-shadow:0 18px 46px rgba(0,0,0,.35);color:#1b2a24}' +
    '.rcs-choice b{display:block;font-size:15px;margin-bottom:6px}' +
    '.rcs-choice p{margin:0 0 12px;font-size:12.5px;color:#4f645b;line-height:1.55;white-space:pre-line}' +
    '.rcs-choice .rcs-btn{height:44px;font-size:13.5px}' +
    '.rcs-arc-sheet{max-width:560px}' +
    '.rcs-arc-bar{display:grid;grid-template-columns:minmax(0,1fr) 128px;gap:6px;margin:0 0 8px}' +
    '.rcs-arc-bar input{height:40px;border:1.5px solid #cfdad4;border-radius:10px;padding:0 10px;font-size:13px;font-weight:600;min-width:0;width:100%;box-sizing:border-box;margin:0;background:#fff;color:#1b2a24}' +
    '.rcs-arc-chips{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:9px}' +
    '.rcs-arc-chip{border:1.5px solid #cfdad4;background:#fff;border-radius:999px;padding:6px 11px;font-size:12px;font-weight:800;color:#39504a;cursor:pointer}' +
    '.rcs-arc-chip.on{background:ACCENT;border-color:ACCENT;color:#fff}' +
    '.rcs-arc-tools{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px;padding-top:10px;border-top:1px solid #e3ece7}' +
    '.rcs-arc-tools .rcs-btn{flex:1 1 auto;height:40px;font-size:12px;border-radius:10px;padding:0 8px}' +
    '.rcs-arc-card{display:flex;gap:10px;align-items:center;width:100%;text-align:left;border:1px solid #e0e9e4;background:#fff;border-radius:13px;padding:9px;margin:0 0 7px;cursor:pointer;box-sizing:border-box;font-family:inherit}' +
    '.rcs-arc-card:active{background:#f4f8f6}' +
    '.rcs-arc-card .ph{width:52px;height:66px;border-radius:8px;object-fit:cover;background:#eef3f0;border:1px solid #d7e2dc;flex:0 0 auto;display:flex;align-items:center;justify-content:center;font-size:22px}' +
    '.rcs-arc-card .in{flex:1;min-width:0;display:block}' +
    '.rcs-arc-card .t1{display:flex;align-items:center;gap:5px;font-size:13.5px;font-weight:800;color:#1b2a24;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.rcs-arc-card .t1 .nm{overflow:hidden;text-overflow:ellipsis;min-width:0}' +
    '.rcs-arc-card .t2{display:block;font-size:11.5px;color:#5d7168;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.rcs-arc-card .amt{font-size:13.5px;font-weight:900;color:#1b2a24;text-align:right;white-space:nowrap}' +
    '.rcs-arc-st{display:inline-block;font-size:10px;font-weight:800;border-radius:999px;padding:2px 7px;white-space:nowrap;flex:0 0 auto}' +
    '.rcs-arc-st.draft{background:#fff3d6;color:#8a5a00}' +
    '.rcs-arc-st.applied{background:#e3f4ea;color:#1c6b4b}' +
    '.rcs-arc-empty{text-align:center;padding:30px 12px;color:#5d7168;font-size:13px;line-height:1.65}' +
    '.rcs-arc-empty b{color:#1b2a24}' +
    '.rcs-arc-dtop{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 6px}' +
    '.rcs-arc-back{border:0;background:#eef3f0;border-radius:10px;height:34px;padding:0 11px;font-size:12.5px;font-weight:800;color:#345;cursor:pointer}' +
    '.rcs-arc-photo{width:100%;max-height:260px;object-fit:contain;background:#0f1a15;border-radius:12px;display:block}' +
    '.rcs-arc-sync{flex:0 0 auto;font-size:10px;font-weight:800;color:#31574a;background:#e9f3ee;border-radius:999px;padding:3px 7px;white-space:nowrap;max-width:46%;overflow:hidden;text-overflow:ellipsis}' +
    '.rcs-arc-sync.pending{background:#fff3d6;color:#8a5a00}' +
    '.rcs-arc-sync.off{background:#f1f3f2;color:#6a7f75}' +
    '.rcs-arc-sync.err{background:#fde9e6;color:#b23a32}' +
    '.rcs-foot .rcs-frow.det{justify-content:space-between}' +
    '.rcs-foot .rcs-frow.det .rcs-btn{flex:0 1 auto;font-size:12.5px;padding:0 9px;height:44px;white-space:nowrap}' +
    /* 🧾 영수증 확인 팝업 (v1.4.0) */
    '.rcs-cue{display:inline-flex;align-items:center;gap:3px;margin-top:6px;font-size:11px;font-weight:800;color:ACCENT;background:#f1f7f4;border:1px solid #d7e5de;border-radius:999px;padding:3px 9px;line-height:1.3;cursor:zoom-in;white-space:nowrap}' +
    '.rcs-pv-sheet{max-width:560px}' +
    '.rcs-pv-photo{display:block;position:relative;width:100%;border:0;padding:0;margin:0;border-radius:14px;overflow:hidden;background:#0f1a15;cursor:zoom-in;font-family:inherit;text-align:left}' +
    '.rcs-pv-photo img{display:block;width:100%;max-height:300px;object-fit:contain;background:#0f1a15}' +
    '.rcs-pv-photo:active img{opacity:.86}' +
    '.rcs-pv-zoom{position:absolute;right:8px;bottom:8px;display:inline-flex;align-items:center;gap:4px;background:rgba(9,20,15,.8);color:#fff;font-size:11.5px;font-weight:800;border-radius:999px;padding:5px 10px;line-height:1.2;pointer-events:none}' +
    '.rcs-pv-top{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 7px}' +
    '.rcs-pv-link{font-size:11px;font-weight:700;color:#5d7168;text-align:right}' +
    '.rcs-pv-alts{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:0 0 8px;font-size:11.5px;color:#5d7168;font-weight:700}' +
    '.rcs-pv-alt{border:1.5px solid #cfdad4;background:#fff;border-radius:999px;padding:5px 10px;font-size:11.5px;font-weight:800;color:#39504a;cursor:pointer;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:inherit}' +
    '.rcs-pv-alt.on{background:ACCENT;border-color:ACCENT;color:#fff}' +
    '.rcs-pv-tiles{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin:10px 0 0}' +
    '.rcs-pv-tile{background:#f6f9f7;border:1px solid #e1ebe5;border-radius:11px;padding:7px 9px;min-width:0}' +
    '.rcs-pv-tile span{display:block;font-size:10.5px;font-weight:800;color:#6a7f75;letter-spacing:.2px}' +
    '.rcs-pv-tile b{display:block;font-size:13px;color:#1b2a24;margin-top:1px;word-break:break-word;line-height:1.35}' +
    '.rcs-pv-tile.total{background:#f1f8f4;border-color:#cfe3d8}' +
    '.rcs-pv-tile.total b{font-size:17px;font-weight:900;color:ACCENT}' +
    '.rcs-pv-tile.wide{grid-column:1 / -1}' +
    '.rcs-pv-itbox{margin:11px 0 0;background:#f7faf8;border:1px solid #e0e9e4;border-radius:12px;padding:9px 10px 6px}' +
    '.rcs-pv-ithead{display:flex;align-items:center;justify-content:space-between;gap:6px;margin:0 0 6px;font-size:12.5px;font-weight:800;color:#39504a}' +
    '.rcs-pv-ithead small{font-weight:700;font-size:10.5px;color:#7a8f85}' +
    '.rcs-pv-tbl{width:100%;border-collapse:collapse;font-size:12px;table-layout:fixed}' +
    '.rcs-pv-tbl th{font-size:10.5px;font-weight:800;color:#6a7f75;text-align:right;padding:0 3px 5px;border-bottom:1px solid #dfe9e4}' +
    '.rcs-pv-tbl th:first-child{text-align:left;width:auto}' +
    '.rcs-pv-tbl th:nth-child(2){width:34px}.rcs-pv-tbl th:nth-child(3){width:66px}.rcs-pv-tbl th:nth-child(4){width:76px}' +
    '.rcs-pv-tbl td{padding:6px 3px;border-top:1px dashed #e1ebe5;vertical-align:top;color:#1b2a24;word-break:break-word}' +
    '.rcs-pv-tbl td.r{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}' +
    '.rcs-pv-tbl td.c{text-align:center;font-variant-numeric:tabular-nums}' +
    '.rcs-pv-tbl td.nm{font-weight:700}' +
    '.rcs-pv-tbl tr:first-child td{border-top:0}' +
    '.rcs-pv-tbl tfoot td{border-top:1.5px solid #dfe9e4;font-weight:900;padding-top:8px;font-size:13px}' +
    '.rcs-pv-tbl tfoot td.r{color:ACCENT}' +
    '.rcs-pv-note{margin:11px 0 0;padding:11px 12px;background:#f6f9f7;border:1px dashed #cfded7;border-radius:12px;text-align:center;font-size:12.5px;color:#4f645b;line-height:1.55}' +
    '.rcs-pv-note b{display:block;color:#1b2a24;font-size:13.5px;margin-bottom:2px}' +
    '.rcs-pv-meta{margin:9px 2px 0;font-size:11.5px;color:#5d7168;line-height:1.5;text-align:center}' +
    '.rcs-lb{position:fixed;inset:0;z-index:4450;background:rgba(4,10,7,.97);display:flex;flex-direction:column;padding:calc(8px + env(safe-area-inset-top,0px)) 8px calc(10px + env(safe-area-inset-bottom,0px));box-sizing:border-box;font-family:inherit}' +
    '.rcs-lb-bar{display:flex;align-items:center;gap:8px;color:#fff;padding:2px 4px 8px;flex:0 0 auto}' +
    '.rcs-lb-bar b{font-size:12.5px;font-weight:700;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.rcs-lb-x{border:1px solid rgba(255,255,255,.3);background:rgba(255,255,255,.12);color:#fff;border-radius:10px;height:36px;padding:0 12px;font-size:12.5px;font-weight:800;cursor:pointer;flex:0 0 auto}' +
    '.rcs-lb-stage{flex:1;min-height:0;position:relative;overflow:hidden;touch-action:none;display:flex;align-items:center;justify-content:center;border-radius:10px;background:#000}' +
    '.rcs-lb-stage img{max-width:100%;max-height:100%;user-select:none;-webkit-user-select:none;touch-action:none;will-change:transform;transform-origin:center center;display:block}' +
    '.rcs-lb-tools{display:flex;gap:6px;justify-content:center;padding:9px 0 0;flex:0 0 auto}' +
    '.rcs-lb-tools button{border:1px solid rgba(255,255,255,.28);background:rgba(255,255,255,.1);color:#fff;border-radius:999px;height:36px;padding:0 13px;font-size:12.5px;font-weight:800;cursor:pointer}' +
    '.rcs-lb-hint{text-align:center;color:rgba(255,255,255,.68);font-size:11px;padding:7px 0 0;line-height:1.4;flex:0 0 auto}';

  function injectStyle(accent) {
    if (accent) ACCENT = accent;
    var st = document.getElementById('rcs-style');
    if (st) { st.textContent = CSS.replace(/ACCENT/g, ACCENT); return; }
    st = document.createElement('style');
    st.id = 'rcs-style';
    st.textContent = CSS.replace(/ACCENT/g, ACCENT);
    document.head.appendChild(st);
  }

  function escHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function todayStr() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function fmtWon(n) {
    var v = Math.round(Number(n) || 0);
    return v ? v.toLocaleString('ko-KR') : '';
  }

  var seq = 0;
  function validCbName(n) { return /^[A-Za-z_$][A-Za-z0-9_$.]*$/.test(n); }

  /* ══════════════════════════════════════════════════════════════════
     9. 그림 도구 — 자르기 · OCR 준비 · 압축
     ══════════════════════════════════════════════════════════════════ */

  function clampRect(r, W, H) {
    var x = Math.max(0, Math.round(r.x)), y = Math.max(0, Math.round(r.y));
    var x2 = Math.min(W, Math.round(r.x + r.w)), y2 = Math.min(H, Math.round(r.y + r.h));
    return { x: x, y: y, w: Math.max(1, x2 - x), h: Math.max(1, y2 - y) };
  }

  function cropCanvas(src, rect, targetW) {
    var r = clampRect(rect, src.width, src.height);
    var out = document.createElement('canvas');
    var sc = targetW ? Math.max(0.2, targetW / r.w) : 1;
    out.width = Math.max(1, Math.round(r.w * sc));
    out.height = Math.max(1, Math.round(r.h * sc));
    var ctx = out.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    if (ctx.imageSmoothingQuality) ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, out.width, out.height);
    return out;
  }

  function imageToCanvas(img, maxSide) {
    var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
    var sc = Math.min(1, (maxSide || 2000) / Math.max(w, h));
    var cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(w * sc));
    cv.height = Math.max(1, Math.round(h * sc));
    var ctx = cv.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.drawImage(img, 0, 0, cv.width, cv.height);
    return cv;
  }

  /* OCR 하기 좋게: 회색조 + 명암 늘이기 (열전사 영수증의 흐린 글자까지 살짝 살린다) */
  function prepForOcr(srcCanvas, targetW) {
    var w = srcCanvas.width, h = srcCanvas.height;
    var sc = targetW ? Math.max(0.2, Math.min(2, targetW / w)) : 1;
    var cw = Math.max(1, Math.round(w * sc)), ch = Math.max(1, Math.round(h * sc));
    var cv = document.createElement('canvas');
    cv.width = cw; cv.height = ch;
    var ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    if (ctx.imageSmoothingQuality) ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(srcCanvas, 0, 0, cw, ch);
    try {
      var img = ctx.getImageData(0, 0, cw, ch);
      var d = img.data, n = cw * ch;
      var min = 255, max = 0;
      for (var i = 0; i < n; i++) {
        var g = (d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114) | 0;
        if (g < min) min = g;
        if (g > max) max = g;
        d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = g;
      }
      var span = Math.max(1, max - min);
      if (span < 210) {
        for (var j = 0; j < n; j++) {
          var v = Math.max(0, Math.min(255, (d[j * 4] - min) * 255 / span));
          d[j * 4] = d[j * 4 + 1] = d[j * 4 + 2] = v;
        }
      }
      ctx.putImageData(img, 0, 0);
    } catch (e) { /* 픽셀 처리를 못해도 원본 그림으로 계속 */ }
    return cv;
  }

  /* 첨부용 영수증 사진 — dataURL(base64 문자열) 길이가 maxLen 을 넘지 않게 줄인다 */
  function shrinkCanvasToDataUrl(srcCanvas, maxLen) {
    maxLen = maxLen || 42000;
    var w0 = srcCanvas.width, h0 = srcCanvas.height;
    if (!w0 || !h0) return null;
    var sides = [900, 800, 700, 620, 540, 460, 400, 340];
    var quals = [0.74, 0.64, 0.54, 0.45, 0.37, 0.31];
    var best = null;
    for (var s = 0; s < sides.length; s++) {
      var max = Math.min(sides[s], Math.max(w0, h0));
      var k = max / Math.max(w0, h0);
      var w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
      var cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      var ctx = cv.getContext('2d');
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h);
      ctx.drawImage(srcCanvas, 0, 0, w, h);
      for (var q = 0; q < quals.length; q++) {
        var url;
        try { url = cv.toDataURL('image/jpeg', quals[q]); } catch (e) { url = null; }
        if (!url) break;
        if (!best || url.length < best.dataUrl.length) best = { dataUrl: url, w: w, h: h };
        if (url.length <= maxLen) return { dataUrl: url, w: w, h: h };
      }
    }
    return best;
  }

  /* ══════════════════════════════════════════════════════════════════
     10. OCR — Tesseract.js (무료 · 이 기기 안에서만)
     ══════════════════════════════════════════════════════════════════ */

  var ocrWorkers = {}, ocrLoadings = {}, ocrScriptLoading = null, ocrProgress = null;

  function loadScript(src) {
    return new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = src; s.async = true;
      s.onload = function () { res(); };
      s.onerror = function () { rej(new Error('OCR 프로그램을 불러오지 못했습니다 · 인터넷 연결을 확인해 주세요')); };
      document.head.appendChild(s);
    });
  }

  /* 한국어 모델('kor')을 먼저 쓴다 — 숫자·한글이 섞인 영수증에서 kor+eng 보다 훨씬 또렷하게 읽힌다.
     영수증에 영문 상호가 섞여 결과가 약하면 kor+eng 로 한 번 더 읽어 더 나은 쪽을 고른다. */
  function getOcrWorker(lang) {
    lang = lang || 'kor';
    if (ocrWorkers[lang]) return Promise.resolve(ocrWorkers[lang]);
    if (ocrLoadings[lang]) return ocrLoadings[lang];
    var start = Promise.resolve();
    if (!global.Tesseract) {
      if (!ocrScriptLoading) ocrScriptLoading = loadScript(asset('vendor/tesseract/tesseract.min.js'));
      start = ocrScriptLoading.catch(function (err) { ocrScriptLoading = null; throw err; });
    }
    ocrLoadings[lang] = start.then(function () {
      return global.Tesseract.createWorker(lang, 1, {
        workerPath: asset('vendor/tesseract/worker.min.js'),
        corePath: asset('vendor/tesseract/'),
        langPath: asset('vendor/tesseract/lang'),
        gzip: true,
        logger: function (m) {
          if (!ocrProgress || !m) return;
          var st = String(m.status || '');
          if (/recognizing|loading language|initializing|loading tesseract/i.test(st)) {
            ocrProgress(st, Number(m.progress) || 0);
          }
        }
      });
    }).then(function (w) {
      return w.setParameters({ preserve_interword_spaces: '1', tessedit_pageseg_mode: '6' }).catch(function () {}).then(function () {
        ocrWorkers[lang] = w; ocrLoadings[lang] = null; return w;
      });
    }, function (err) { ocrLoadings[lang] = null; throw err; });
    return ocrLoadings[lang];
  }

  function ocrLinesFrom(data) {
    var out = [];
    if (data) {
      if (data.lines && data.lines.length) {
        for (var i = 0; i < data.lines.length; i++) {
          var t = cleanLine(data.lines[i].text || '');
          if (t) out.push(t);
        }
      }
      if (!out.length && data.text) {
        var parts = String(data.text).split(/\r?\n/);
        for (var j = 0; j < parts.length; j++) {
          var s = cleanLine(parts[j]);
          if (s) out.push(s);
        }
      }
    }
    return out;
  }

  function ocrPass(worker, canvas, psm) {
    return worker.setParameters({ tessedit_pageseg_mode: String(psm) }).catch(function () {}).then(function () {
      return worker.recognize(canvas);
    }).then(function (r) { return ocrLinesFrom(r && r.data); });
  }

  function scoreParse(r) {
    if (!r) return -1;
    return (r.date && r.dateLabeled ? 3 : r.date ? 1 : 0) + (r.amount ? 3 : 0) + (r.merchant ? 2 : 0) +
      Math.min(3, (r.items || []).length);
  }

  /* ══════════════════════════════════════════════════════════════════
     11. 네이티브 다리(APK) — ChurchLedger/DeoksinEdu/DeoksinPortal.scanReceipt(callbackName)
     ══════════════════════════════════════════════════════════════════ */

  function nativeBridge() {
    try {
      var names = ['ChurchLedger', 'DeoksinEdu', 'DeoksinPortal', 'DeoksinBible'];
      for (var i = 0; i < names.length; i++) {
        var b = global[names[i]];
        if (b && typeof b.scanReceipt === 'function') return b;
      }
    } catch (e) {}
    return null;
  }
  function hasNative() { return !!nativeBridge(); }

  function showWaiting(text, sub) {
    var wait = document.createElement('div');
    wait.className = 'rcs-wait';
    wait.innerHTML = '<div class="box"><div class="rcs-spin"></div><b>' + escHtml(text || '영수증을 읽는 중…') + '</b>' +
      (sub ? '<p>' + escHtml(sub) + '</p>' : '') + '</div>';
    document.body.appendChild(wait);
    return wait;
  }

  /* dataURL 이 너무 길면(42,000자 초과) 그림을 다시 줄여 시트 한 칸 한도 안에 넣는다 */
  function shrinkDataUrl(dataUrl, maxLen) {
    return new Promise(function (res) {
      try {
        var img = new Image();
        img.onload = function () {
          try {
            var cv = document.createElement('canvas');
            cv.width = img.naturalWidth || img.width;
            cv.height = img.naturalHeight || img.height;
            cv.getContext('2d').drawImage(img, 0, 0);
            var s = shrinkCanvasToDataUrl(cv, maxLen || 41500);
            res(s ? { dataUrl: s.dataUrl, w: s.w, h: s.h } : null);
          } catch (e) { res(null); }
        };
        img.onerror = function () { res(null); };
        img.src = dataUrl;
      } catch (e) { res(null); }
    });
  }

  function scanNative(opts, cb) {
    injectStyle(opts.accent);
    var bridge = nativeBridge();
    var cbName = '__rcsNative_' + (++seq) + '_' + Date.now();
    if (!validCbName(cbName)) cbName = '__rcsNativeCb';
    var wait = showWaiting('앱 카메라(ML Kit)로 영수증을 읽는 중…', '영수증이 가이드 네모 안에 들어오게 맞춰 주세요.');
    var done = false;
    function cleanup() {
      try { delete global[cbName]; } catch (e) { global[cbName] = undefined; }
      if (wait && wait.parentNode) wait.parentNode.removeChild(wait);
    }
    global[cbName] = function (payload) {
      if (done) return;
      done = true;
      cleanup();
      var j = {};
      try { j = typeof payload === 'string' ? JSON.parse(payload) : (payload || {}); } catch (e) { j = {}; }
      if (!j || j.cancelled || j.cancel) { cb(null); return; }
      if (j.error) { alertBox('🧾 영수증 촬영', String(j.error)); cb(null); return; }
      var lines = (Object.prototype.toString.call(j.lines) === '[object Array]') ? j.lines : String(j.text || '').split(/\r?\n/);
      var parsed = parseReceipt(lines, opts);
      parsed.source = 'mlkit';
      var img = null;
      if (j.image && /^data:image\//.test(String(j.image))) {
        img = { dataUrl: String(j.image), w: Number(j.w) || 0, h: Number(j.h) || 0 };
      }
      if (img && img.dataUrl.length > 41500) {
        shrinkDataUrl(img.dataUrl, 41500).then(function (small) {
          if (small) img = small;
          openConfirm(parsed, img, opts, cb);
        });
        return;
      }
      openConfirm(parsed, img, opts, cb);
    };
    try {
      bridge.scanReceipt(cbName);
    } catch (e) {
      done = true; cleanup();
      alertBox('🧾 영수증 촬영', '앱 카메라를 열지 못했습니다 · ' + ((e && e.message) || ''));
      cb(null);
    }
  }

  /* ══════════════════════════════════════════════════════════════════
     12. 인식 결과 확인·수정 창
     ══════════════════════════════════════════════════════════════════ */

  function openConfirm(parsed, image, opts, cb) {
    injectStyle(opts.accent);
    var cats = normCatList(opts.categories);
    var app = opts.app || 'generic';
    var recCat = pickCategory(parsed, { categories: cats, app: app, default: opts.defaultCategory || '' });
    var today = opts.today || todayStr();
    var escH = escHtml;

    /* 품목 목록 — [{name, qty, unitPrice, amount}] */
    var items = [];
    (parsed.items || []).forEach(function (it) {
      if (!it) return;
      if (typeof it === 'string') it = { name: it, qty: 1, unitPrice: 0, amount: 0 };
      var qty = Number(it.qty) || 1;
      var unit = Number(it.unitPrice) || 0;
      var amt = Number(it.amount) || 0;
      if (!amt && unit) amt = unit * qty;
      items.push({ name: String(it.name || ''), qty: qty, unitPrice: unit, amount: amt });
    });

    var root = document.createElement('div');
    root.className = 'rcs-mask';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', '영수증 인식 결과');

    var thumbHtml = '';
    if (image && image.dataUrl) {
      thumbHtml = '<div class="rcs-thumb"><img src="' + image.dataUrl + '" alt="촬영한 영수증">' +
        '<div class="t"><b>📎 영수증 사진도 함께 첨부됩니다</b>아래 값을 확인하고 고친 뒤 [✓ 회계 입력에 불러오기]를 누르세요.' +
        (image.w ? ' (' + image.w + '×' + image.h + ')' : '') + '</div></div>';
    }
    var catOpts = cats.map(function (c) {
      return '<option value="' + escH(c.value) + '"' + (String(c.value) === String(recCat) ? ' selected' : '') + '>' + escH(c.label) + '</option>';
    }).join('');
    var targetHtml = '';
    if (opts.targets && opts.targets.length) {
      targetHtml = '<div class="rcs-field"><label for="rcs-target">' + escH(opts.targetLabel || '채울 곳') + '</label><select id="rcs-target">' +
        opts.targets.map(function (t) {
          return '<option value="' + escH(t.value) + '"' + (String(t.value) === String(opts.targetDefault || '') ? ' selected' : '') + '>' + escH(t.label) + '</option>';
        }).join('') + '</select></div>';
    }
    var modeHtml = '';
    if (opts.fillModes && opts.fillModes.length) {
      modeHtml = '<div class="rcs-field"><label for="rcs-mode">' + escH(opts.modeLabel || '채우기 방식') + '</label><select id="rcs-mode">' +
        opts.fillModes.map(function (m) {
          return '<option value="' + escH(m.value) + '"' + (String(m.value) === String(opts.modeDefault || opts.fillModes[0].value) ? ' selected' : '') + '>' + escH(m.label) + '</option>';
        }).join('') + '</select></div>';
    }
    var dateVal = parsed.date || today;

    root.innerHTML = '' +
      '<div class="rcs-sheet">' +
        '<div class="rcs-head"><b>🧾 영수증 인식 결과 <span class="rcs-sub">' + (parsed.source === 'mlkit' ? 'ML Kit' : '이 기기 OCR') + '</span></b>' +
          '<button type="button" class="rcs-x" data-rcs="cancel">닫기</button></div>' +
        '<div class="rcs-body">' +
          thumbHtml +
          '<div class="rcs-grid2">' +
            '<div class="rcs-field"><label for="rcs-date">거래일</label><input id="rcs-date" type="date" value="' + escH(dateVal) + '"></div>' +
            '<div class="rcs-field"><label for="rcs-total">총합계(원)</label><input id="rcs-total" type="text" inputmode="numeric" autocomplete="off" value="" placeholder="0"></div>' +
          '</div>' +
          '<div class="rcs-field"><label for="rcs-merchant">매장(상호명)</label><input id="rcs-merchant" type="text" autocomplete="off" value="' + escH(parsed.merchant || '') + '" placeholder="예: 이마트24 조례점"></div>' +
          '<div class="rcs-grid2">' +
            '<div class="rcs-field"><label for="rcs-cat">항목 추천</label><select id="rcs-cat">' + catOpts + '</select></div>' +
            '<div class="rcs-field"><label for="rcs-method">결제수단</label><select id="rcs-method">' +
              ['', '카드', '현금', '계좌이체', '영수증', '기타'].map(function (m) {
                return '<option value="' + m + '"' + (m === (parsed.method || '') ? ' selected' : '') + '>' + (m || '선택 안 함') + '</option>';
              }).join('') + '</select></div>' +
          '</div>' +
          '<div class="rcs-items-box">' +
            '<div class="rcs-items-head"><b>품목 <span class="rcs-icount">0</span>개 <span class="rcs-ihint">(수량 × 단가 → 합계)</span></b>' +
              '<button type="button" class="rcs-add" data-rcs="add">＋ 품목 추가</button></div>' +
            '<div class="rcs-ithead"><span>품목명</span><span>수량</span><span>단가</span><span>합계</span><span></span></div>' +
            '<div class="rcs-items" data-rcs="items"></div>' +
            '<div class="rcs-sumrow"><span>품목 합계</span><b data-rcs="sum">0</b><span>원</span></div>' +
          '</div>' +
          modeHtml +
          targetHtml +
          '<div class="rcs-err" data-rcs="err"></div>' +
          '<details class="rcs-raw"><summary>인식한 글자 원문 보기 (' + ((parsed.lines || []).length) + '줄)</summary><pre data-rcs="raw"></pre></details>' +
        '</div>' +
        '<div class="rcs-foot col">' +
          '<div class="rcs-frow">' +
            '<button type="button" class="rcs-btn" data-rcs="cancel">취소</button>' +
            '<button type="button" class="rcs-btn soft" data-rcs="saveonly">💾 내역서만 저장</button>' +
          '</div>' +
          '<button type="button" class="rcs-btn primary" data-rcs="ok">✓ 회계 입력에 불러오기</button>' +
          '<div class="rcs-foot-hint">✓ 를 누르면 내역서가 📚 보관함에 자동 저장됩니다 · 💾 는 장부 입력 없이 보관만</div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(root);

    function $(n) { return root.querySelector('[data-rcs="' + n + '"]'); }
    var dateEl = root.querySelector('#rcs-date');
    var amtEl = root.querySelector('#rcs-total');
    var merEl = root.querySelector('#rcs-merchant');
    var catEl = root.querySelector('#rcs-cat');
    var metEl = root.querySelector('#rcs-method');
    var tgtEl = root.querySelector('#rcs-target');
    var modeEl = root.querySelector('#rcs-mode');
    var errEl = $('err');
    var itemsEl = $('items');
    var sumEl = $('sum');
    var totalManual = false;
    $('raw').textContent = parsed.rawText || '';

    function fmt(n) { n = Math.round(Number(n) || 0); return n ? n.toLocaleString('ko-KR') : ''; }
    function digitsOf(s) { return String(s == null ? '' : s).replace(/[^\d]/g, '').slice(0, 9); }
    function sumItems() { var s = 0; for (var i = 0; i < items.length; i++) s += Number(items[i].amount) || 0; return s; }

    function rowHtml(it, idx) {
      return '<div class="rcs-item" data-i="' + idx + '">' +
        '<input data-f="name" type="text" autocomplete="off" value="' + escH(it.name || '') + '" placeholder="품목명" aria-label="품목명">' +
        '<input data-f="qty" type="text" inputmode="numeric" autocomplete="off" value="' + escH(String(it.qty || 1)) + '" aria-label="수량">' +
        '<input data-f="unitPrice" type="text" inputmode="numeric" autocomplete="off" value="' + escH(fmt(it.unitPrice)) + '" placeholder="0" aria-label="단가">' +
        '<input data-f="amount" type="text" inputmode="numeric" autocomplete="off" value="' + escH(fmt(it.amount)) + '" placeholder="0" aria-label="합계">' +
        '<button type="button" class="rcs-idx" data-rcs="del" data-i="' + idx + '" aria-label="품목 삭제">×</button>' +
      '</div>';
    }
    function renderItems() {
      if (!items.length) {
        itemsEl.innerHTML = '<div class="rcs-empty">인식된 품목이 없습니다 · [＋ 품목 추가]로 직접 넣을 수 있습니다.</div>';
      } else {
        var h = '';
        for (var i = 0; i < items.length; i++) h += rowHtml(items[i], i);
        itemsEl.innerHTML = h;
      }
      var ic = root.querySelector('.rcs-icount');
      if (ic) ic.textContent = String(items.length);
    }
    function refreshTotal(force) {
      var sum = sumItems();
      if (!totalManual || force) { amtEl.value = fmt(sum); totalManual = false; }
      sumEl.textContent = fmt(sum) || '0';
    }

    itemsEl.addEventListener('input', function (e) {
      var inp = e.target && e.target.getAttribute && e.target.getAttribute('data-f') ? e.target : null;
      if (!inp) return;
      var row = inp.parentNode;
      var idx = Number(row.getAttribute('data-i'));
      var it = items[idx];
      if (!it) return;
      var f = inp.getAttribute('data-f');
      if (f === 'name') { it.name = String(inp.value || '').trim(); errEl.style.display = 'none'; return; }
      var v = digitsOf(inp.value);
      if (f === 'qty') {
        it.qty = v ? Number(v) : 1;
        inp.value = v ? String(it.qty) : '';
        it.amount = Math.round((Number(it.unitPrice) || 0) * it.qty);
        var amEl0 = row.querySelector('[data-f="amount"]');
        if (amEl0) amEl0.value = fmt(it.amount);
      } else if (f === 'unitPrice') {
        it.unitPrice = Number(v) || 0;
        inp.value = fmt(it.unitPrice);
        it.amount = Math.round(it.unitPrice * (Number(it.qty) || 1));
        var amEl1 = row.querySelector('[data-f="amount"]');
        if (amEl1) amEl1.value = fmt(it.amount);
      } else if (f === 'amount') {
        it.amount = Number(v) || 0;
        inp.value = fmt(it.amount);
        if (it.qty > 0 && it.amount % it.qty === 0) {
          it.unitPrice = it.amount / it.qty;
          var upEl = row.querySelector('[data-f="unitPrice"]');
          if (upEl) upEl.value = fmt(it.unitPrice);
        }
      }
      totalManual = false;
      refreshTotal(true);
      errEl.style.display = 'none';
    });
    itemsEl.addEventListener('click', function (e) {
      var t = e.target;
      var b = t && t.getAttribute && t.getAttribute('data-rcs') === 'del' ? t : null;
      if (!b) return;
      var idx = Number(b.getAttribute('data-i'));
      if (idx >= 0 && idx < items.length) {
        items.splice(idx, 1);
        totalManual = false;
        renderItems();
        refreshTotal(true);
        errEl.style.display = 'none';
      }
    });
    $('add').addEventListener('click', function () {
      items.push({ name: '', qty: 1, unitPrice: 0, amount: 0 });
      totalManual = false;
      renderItems();
      refreshTotal(true);
      var rows = itemsEl.querySelectorAll('.rcs-item');
      var last = rows[rows.length - 1];
      if (last) { try { last.querySelector('[data-f="name"]').focus(); } catch (e) {} }
      try { itemsEl.lastChild.scrollIntoView({ block: 'nearest' }); } catch (e2) {}
    });

    amtEl.addEventListener('input', function () {
      var v = digitsOf(this.value);
      this.value = v ? Number(v).toLocaleString('ko-KR') : '';
      totalManual = true;
      errEl.style.display = 'none';
    });

    renderItems();
    refreshTotal(true);
    if (parsed.amount) { amtEl.value = fmt(parsed.amount); totalManual = true; }

    function tipWarn(msg) {
      errEl.style.display = 'block';
      errEl.textContent = msg || '영수증 글자를 또렷하게 읽지 못했습니다 · 값을 확인하고 직접 고쳐 주세요.';
    }
    if (!parsed.merchant && !parsed.amount && !parsed.date && !(parsed.items || []).length) tipWarn();
    if (!parsed.amount && !items.length) {
      var note = document.createElement('div');
      note.className = 'rcs-note';
      note.textContent = '금액을 찾지 못했습니다 · 품목을 넣거나 총합계를 직접 적어 주세요.';
      amtEl.parentNode.appendChild(note);
    }
    if (!parsed.date) {
      var note2 = document.createElement('div');
      note2.className = 'rcs-note';
      note2.textContent = '날짜를 찾지 못해 오늘 날짜로 두었습니다 · 다르면 고쳐 주세요.';
      dateEl.parentNode.appendChild(note2);
    }

    function collectValues(requireAmount) {
      var cleanItems = [];
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        var nm = String(it.name || '').trim();
        var qty = Math.max(1, Number(it.qty) || 1);
        var unit = Math.max(0, Math.round(Number(it.unitPrice) || 0));
        var amt = Math.round(Number(it.amount) || 0);
        if (!amt && unit) amt = unit * qty;
        if (!nm && !amt) continue;
        cleanItems.push({ name: nm || ('품목 ' + (cleanItems.length + 1)), qty: qty, unitPrice: unit || Math.round(amt / qty), amount: amt });
      }
      var amount = Number(digitsOf(amtEl.value)) || 0;
      if (!amount && cleanItems.length) amount = cleanItems.reduce(function (s, x) { return s + (Number(x.amount) || 0); }, 0);
      var date = String(dateEl.value || '').trim();
      if (requireAmount && !amount) {
        errEl.style.display = 'block';
        errEl.textContent = '금액을 확인해 주세요 · 총합계나 품목을 적어 주세요.';
        try { amtEl.focus(); } catch (e) {}
        return null;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) date = today;
      return {
        date: date,
        amount: amount,
        merchant: String(merEl.value || '').trim(),
        items: cleanItems,
        itemsText: makeItemsText(cleanItems),
        category: catEl ? String(catEl.value || '') : '',
        method: metEl ? String(metEl.value || '') : '',
        target: tgtEl ? String(tgtEl.value || '') : '',
        mode: modeEl ? String(modeEl.value || '') : '',
        image: image || null,
        source: parsed.source || 'ocr',
        rawText: parsed.rawText || '',
        lines: parsed.lines || []
      };
    }

    function doClose(cancel) {
      document.removeEventListener('keydown', onKey);
      if (root.parentNode) root.parentNode.removeChild(root);
      if (cancel) cb(null);
    }
    function hasDraftContent() {
      if (image && image.dataUrl) return true;
      if (items.length) return true;
      if (String(merEl.value || '').trim()) return true;
      if (Number(digitsOf(amtEl.value)) || 0) return true;
      return false;
    }
    function tryCancel() {
      if (document.getElementById('rcs-choice')) return;
      if (!hasDraftContent()) { doClose(true); return; }
      showChoice({
        title: '영수증 내역서를 닫을까요?',
        msg: '닫기 전에 📚 보관함에 임시 저장해 두면\n나중에 언제든 다시 불러올 수 있습니다.',
        buttons: [
          { value: 'save', label: '💾 임시 저장하고 닫기', primary: true },
          { value: 'discard', label: '그냥 닫기' },
          { value: 'back', label: '계속 편집' }
        ]
      }, function (val) {
        if (val === 'back') return;
        if (val === 'save') {
          var v = collectValues(false);
          if (v) {
            var rec = recordFromValues(v, app, 'draft');
            archivePut(rec).then(function () { refreshBadges(); archiveSyncSoon(); rcsToast('📚 보관함에 임시 저장했습니다'); }).catch(function () { rcsToast('보관함에 저장하지 못했습니다'); });
          }
        }
        doClose(true);
      });
    }
    function onKey(e) { if (e.key === 'Escape') { if (document.getElementById('rcs-choice')) return; tryCancel(); } }
    document.addEventListener('keydown', onKey);
    root.addEventListener('click', function (e) { if (e.target === root) { if (!document.getElementById('rcs-choice')) tryCancel(); } });
    var cancels = root.querySelectorAll('[data-rcs="cancel"]');
    for (var ci = 0; ci < cancels.length; ci++) cancels[ci].addEventListener('click', tryCancel);

    $('saveonly').addEventListener('click', function () {
      var v = collectValues(false);
      if (!v) return;
      if (!v.amount && !v.items.length && !v.merchant && !(v.image && v.image.dataUrl)) {
        errEl.style.display = 'block';
        errEl.textContent = '보관할 내용이 없습니다 · 금액·상호·품목·사진 중 하나는 있어야 합니다.';
        return;
      }
      var rec = recordFromValues(v, app, 'draft');
      archivePut(rec).then(function () { refreshBadges(); archiveSyncSoon(); rcsToast('📚 보관함에 임시 저장했습니다'); }).catch(function () { rcsToast('보관함에 저장하지 못했습니다 · 저장 공간을 확인해 주세요'); });
      doClose(true);
    });

    $('ok').addEventListener('click', function () {
      var out = collectValues(true);
      if (!out) return;
      var rec = recordFromValues(out, app, 'applied');
      out.archiveId = rec.id;   /* v1.4.0 — 장부 저장 시 보관함 내역서와 바로 연결할 수 있게 */
      archivePut(rec).then(function () { refreshBadges(); archiveSyncSoon(); rcsToast('📚 보관함에 저장했습니다 (입력 반영됨)'); }).catch(function () {});
      doClose(false);
      cb(out);
    });
    setTimeout(function () { try { if (!parsed.amount && !items.length) amtEl.focus(); } catch (e) {} }, 80);
  }

  function alertBox(title, txt) {
    injectStyle();
    var root = document.createElement('div');
    root.className = 'rcs-mask';
    root.innerHTML = '<div class="rcs-sheet" style="max-width:360px"><div class="rcs-body" style="padding:18px 16px 6px">' +
      '<b style="font-size:14px">' + escHtml(title || '알림') + '</b><p class="rcs-msg" style="white-space:pre-wrap"></p></div>' +
      '<div class="rcs-foot"><button type="button" class="rcs-btn primary">확인</button></div></div>';
    root.querySelector('.rcs-msg').textContent = txt;
    root.querySelector('button').addEventListener('click', function () { if (root.parentNode) root.parentNode.removeChild(root); });
    document.body.appendChild(root);
  }

  /* ══════════════════════════════════════════════════════════════════
     13. 웹 카메라 화면(영수증 가이드) + 사진 선택 → OCR → 확인 창
     ══════════════════════════════════════════════════════════════════ */

  function guideToVideoRect(video, stage, guide) {
    var sr = stage.getBoundingClientRect(), gr = guide.getBoundingClientRect();
    var vw = video.videoWidth || sr.width, vh = video.videoHeight || sr.height;
    var scale = Math.max(sr.width / vw, sr.height / vh);
    var dispW = vw * scale, dispH = vh * scale;
    var offX = sr.left + (sr.width - dispW) / 2, offY = sr.top + (sr.height - dispH) / 2;
    return clampRect({
      x: (gr.left - offX) / scale, y: (gr.top - offY) / scale,
      w: gr.width / scale, h: gr.height / scale
    }, vw, vh);
  }

  function openCam(opts, cb) {
    injectStyle(opts.accent);
    var root = document.createElement('div');
    root.className = 'rcs-mask';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', '영수증 촬영');
    root.innerHTML = '' +
      '<div class="rcs-sheet">' +
        '<div class="rcs-head"><b>🧾 영수증 촬영 <span class="rcs-sub">날짜·금액·상호 자동 입력</span></b>' +
          '<button type="button" class="rcs-x" data-rcs="close">닫기</button></div>' +
        '<div class="rcs-body">' +
          '<div class="rcs-stage" data-rcs="stage">' +
            '<video data-rcs="video" playsinline muted autoplay aria-label="영수증 카메라 화면"></video>' +
            '<div class="rcs-guide" data-rcs="guide" aria-hidden="true"><i></i><i></i><i></i><i></i><span>영수증 전체가 네모 안에 들어오게 맞춰 주세요</span></div>' +
            '<div class="rcs-fb" data-rcs="fb">카메라를 켜는 중…</div>' +
            '<div class="rcs-proc" data-rcs="proc" hidden><div class="rcs-spin"></div><span data-rcs="procmsg">영수증을 읽는 중…</span></div>' +
          '</div>' +
          '<p class="rcs-msg" data-rcs="msg">카메라를 준비하는 중…</p>' +
          '<div class="rcs-btns">' +
            '<button type="button" class="rcs-btn primary" data-rcs="shot" disabled>📸 촬영</button>' +
            '<label class="rcs-btn" for="rcs-file">🖼️ 사진 선택</label>' +
            '<input id="rcs-file" type="file" accept="image/*" data-rcs="file" hidden>' +
          '</div>' +
          '<p class="rcs-note">영수증을 평평하게 펴서 네모 안에 맞춘 뒤 [📸 촬영]을 누르세요. 카메라가 안 되면 [🖼️ 사진 선택]으로 앨범·파일에서 고르면 됩니다. 글자 인식은 이 기기 안에서만 하고 사진은 어디로도 보내지 않습니다.</p>' +
        '</div>' +
      '</div>';
    document.body.appendChild(root);

    function $(n) { return root.querySelector('[data-rcs="' + n + '"]'); }
    var stage = $('stage'), video = $('video'), guide = $('guide'), msg = $('msg'),
        proc = $('proc'), procmsg = $('procmsg'), shotBtn = $('shot');
    var stream = null, closed = false;

    function stopStream() {
      if (stream) { try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {} }
      stream = null;
      try { video.pause(); video.srcObject = null; } catch (e) {}
    }
    function end() {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey);
      stopStream();
      if (root.parentNode) root.parentNode.removeChild(root);
    }
    function onKey(e) { if (e.key === 'Escape') end(); }
    document.addEventListener('keydown', onKey);
    $('close').addEventListener('click', end);
    root.addEventListener('click', function (e) { if (e.target === root) end(); });

    function setProc(txt) {
      if (txt) { proc.hidden = false; procmsg.textContent = txt; }
      else proc.hidden = true;
    }
    function failCam(txt) {
      stage.classList.add('off');
      $('fb').textContent = txt;
      shotBtn.disabled = true;
      msg.textContent = '아래 [🖼️ 사진 선택]으로 앨범·파일에서 영수증 사진을 고를 수 있습니다.';
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      failCam('이 브라우저에서는 카메라를 열 수 없습니다.');
    } else {
      var req;
      try {
        req = navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }
        });
      } catch (e) { failCam('카메라를 열지 못했습니다.'); }
      if (req) {
        req.then(function (s) {
          if (closed) { try { s.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {} return; }
          stream = s;
          try { video.srcObject = s; } catch (e) {}
          var pr = video.play(); if (pr && pr.catch) pr.catch(function () {});
          shotBtn.disabled = false;
          msg.textContent = '영수증 전체가 네모 안에 들어오게 맞추고 [📸 촬영]을 누르세요.';
        }, function (err) {
          var n = (err && err.name) || '';
          var t = '카메라를 열지 못했습니다.';
          if (n === 'NotAllowedError' || n === 'SecurityError') t = '카메라 권한이 꺼져 있습니다. 주소창의 자물쇠에서 카메라를 허용하거나, 아래 [🖼️ 사진 선택]을 눌러 주세요.';
          else if (n === 'NotFoundError' || n === 'OverconstrainedError') t = '이 기기에서 카메라를 찾지 못했습니다.';
          else if (n === 'NotReadableError') t = '다른 앱이 카메라를 쓰고 있습니다. 그 앱을 닫고 다시 여세요.';
          failCam(t);
        });
      }
    }

    function finishWith(parsed, image) {
      end();
      if (!parsed) { cb(null); return; }
      openConfirm(parsed, image, opts, cb);
    }

    function runOcr(fullCanvas, ocrCanvas) {
      var prep = prepForOcr(ocrCanvas, 1600);
      /* 첨부 사진은 가이드 안쪽(또는 고른 사진 전체)을 줄여서 만든다 */
      var img = shrinkCanvasToDataUrl(fullCanvas, 42000);
      ocrProgress = function (st, p) {
        var pc = Math.round((p || 0) * 100);
        if (/loading language|initializing|loading tesseract/i.test(st)) setProc('글자 인식 준비 중…' + (pc > 0 ? ' ' + pc + '%' : ''));
        else setProc('영수증 글자를 읽는 중…' + (pc > 0 ? ' ' + pc + '%' : ''));
      };
      setProc('영수증 글자를 읽는 중…');
      getOcrWorker('kor').then(function (w) {
        return ocrPass(w, prep, 6).then(function (lines1) {
          var res1 = parseReceipt(lines1, opts);
          res1.source = 'ocr';
          /* 금액·날짜·상호·품목까지 다 읽혔으면 그대로 */
          if (res1.amount && res1.date && res1.merchant && (res1.items || []).length) return res1;
          /* 글자가 덜 읽혔으면 같은 한국어 모델로 한 번 더(PSM 4) + 한국어+영어 모델로도 */
          setProc('다시 읽는 중…');
          return ocrPass(w, prep, 4).then(function (lines2) {
            var res2 = parseReceipt(lines2, opts);
            res2.source = 'ocr';
            var best = scoreParse(res2) > scoreParse(res1) ? res2 : res1;
            if (best.amount && best.date && best.merchant && (best.items || []).length) return best;
            return getOcrWorker('kor+eng').then(function (w2) {
              return ocrPass(w2, prep, 6);
            }, function () { return []; }).then(function (lines3) {
              if (!lines3 || !lines3.length) return best;
              var res3 = parseReceipt(lines3, opts);
              res3.source = 'ocr';
              return scoreParse(res3) > scoreParse(best) ? res3 : best;
            });
          }, function () { return res1; });
        });
      }).then(function (res) {
        ocrProgress = null;
        setProc(null);
        finishWith(res, img);
      }, function (err) {
        ocrProgress = null;
        setProc(null);
        end();
        alertBox('🧾 영수증 촬영', '글자 인식(OCR)을 하지 못했습니다 · ' + ((err && err.message) || '다시 시도해 주세요.'));
        cb(null);
      });
    }

    shotBtn.addEventListener('click', function () {
      if (!stream || !video.videoWidth) { msg.textContent = '카메라 화면을 아직 받지 못했습니다 · [🖼️ 사진 선택]을 눌러 주세요.'; return; }
      setProc('사진을 정리하는 중…');
      var vw = video.videoWidth, vh = video.videoHeight;
      var sc = Math.min(1, 2000 / Math.max(vw, vh));
      var full = document.createElement('canvas');
      full.width = Math.max(1, Math.round(vw * sc)); full.height = Math.max(1, Math.round(vh * sc));
      full.getContext('2d').drawImage(video, 0, 0, full.width, full.height);
      /* 가이드 네모 안쪽만 잘라 글자를 읽는다 */
      var gr = guideToVideoRect(video, stage, guide);
      var grs = clampRect({ x: gr.x * sc, y: gr.y * sc, w: gr.w * sc, h: gr.h * sc }, full.width, full.height);
      var gcv = document.createElement('canvas');
      gcv.width = grs.w; gcv.height = grs.h;
      gcv.getContext('2d').drawImage(full, grs.x, grs.y, grs.w, grs.h, 0, 0, grs.w, grs.h);
      runOcr(gcv, gcv);
    });

    $('file').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!f) return;
      setProc('사진을 여는 중…');
      function useImg(img) {
        var full = imageToCanvas(img, 2200);
        if (img && img.close) { try { img.close(); } catch (e2) {} }
        runOcr(full, full);
      }
      if (global.createImageBitmap) {
        global.createImageBitmap(f, { imageOrientation: 'from-image' }).then(useImg, function () { viaImg(); });
      } else viaImg();
      function viaImg() {
        var url = URL.createObjectURL(f);
        var img = new Image();
        img.onload = function () { URL.revokeObjectURL(url); useImg(img); };
        img.onerror = function () {
          URL.revokeObjectURL(url);
          setProc(null);
          msg.textContent = '사진을 열지 못했습니다 · 다른 사진을 골라 주세요.';
        };
        img.src = url;
      }
    });
  }

  /* ══════════════════════════════════════════════════════════════════
     15. 📚 영수증 내역서 보관함 — IndexedDB(deoksin_receipt_archive_v1)
     ══════════════════════════════════════════════════════════════════ */

  var ARCHIVE_DB = 'deoksin_receipt_archive_v1';
  var ARCHIVE_STORE = 'receipts';
  var ARCHIVE_COUNT_KEY = 'deoksin_receipt_archive_count_v1';
  var archiveDbP = null;
  var APP_LABEL = { root: '금전출납부', edu: '부서업무', generic: '영수증 촬영' };
  var STATUS_LABEL = { draft: '임시 보관', applied: '입력 반영됨' };

  function openArchiveDb() {
    if (archiveDbP) return archiveDbP;
    archiveDbP = new Promise(function (res, rej) {
      if (!global.indexedDB) { rej(new Error('IndexedDB를 지원하지 않는 브라우저입니다')); return; }
      var rq;
      try { rq = global.indexedDB.open(ARCHIVE_DB, 1); } catch (e) { rej(e); return; }
      rq.onupgradeneeded = function () {
        try {
          var db = rq.result;
          if (!db.objectStoreNames.contains(ARCHIVE_STORE)) db.createObjectStore(ARCHIVE_STORE, { keyPath: 'id' });
        } catch (e) {}
      };
      rq.onsuccess = function () {
        var db = rq.result;
        try { db.onversionchange = function () { try { db.close(); } catch (e) {} archiveDbP = null; }; } catch (e) {}
        res(db);
      };
      rq.onerror = function () { rej(rq.error || new Error('보관함을 열지 못했습니다')); };
      rq.onblocked = function () { rej(new Error('보관함이 다른 창에서 열려 있습니다')); };
    });
    archiveDbP.catch(function () { archiveDbP = null; });
    return archiveDbP;
  }
  /* 모든 기록(삭제 tombstone 포함) — 동기화·병합용 내부 전용 */
  function archiveAllRaw() {
    return openArchiveDb().then(function (db) {
      return new Promise(function (res, rej) {
        var rq = db.transaction(ARCHIVE_STORE, 'readonly').objectStore(ARCHIVE_STORE).getAll();
        rq.onsuccess = function () { res(rq.result || []); };
        rq.onerror = function () { rej(rq.error); };
      });
    });
  }
  /* 보관함 화면·백업용 — 삭제(deletedAt tombstone)된 기록은 빼고 돌려줍니다 */
  function archiveAll() {
    return archiveAllRaw().then(function (list) {
      var out = [];
      for (var i = 0; i < list.length; i++) { if (!list[i].deletedAt && !list[i]._del) out.push(list[i]); }
      return out;
    });
  }
  function archivePut(rec) {
    return openArchiveDb().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction(ARCHIVE_STORE, 'readwrite');
        tx.objectStore(ARCHIVE_STORE).put(rec);
        tx.oncomplete = function () { res(rec); };
        tx.onerror = function () { rej(tx.error); };
        tx.onabort = function () { rej(tx.error || new Error('저장이 취소되었습니다')); };
      });
    });
  }
  function archivePutMany(list) {
    return openArchiveDb().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction(ARCHIVE_STORE, 'readwrite');
        var os = tx.objectStore(ARCHIVE_STORE);
        for (var i = 0; i < list.length; i++) os.put(list[i]);
        tx.oncomplete = function () { res(list.length); };
        tx.onerror = function () { rej(tx.error); };
        tx.onabort = function () { rej(tx.error || new Error('복원이 취소되었습니다')); };
      });
    });
  }
  function archiveDelete(id) {
    return openArchiveDb().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction(ARCHIVE_STORE, 'readwrite');
        tx.objectStore(ARCHIVE_STORE).delete(id);
        tx.oncomplete = function () { res(true); };
        tx.onerror = function () { rej(tx.error); };
      });
    });
  }
  function setCachedCount(n) {
    try { global.localStorage.setItem(ARCHIVE_COUNT_KEY, String(n)); } catch (e) {}
  }
  function cachedCount() {
    try { return Number(global.localStorage.getItem(ARCHIVE_COUNT_KEY)) || 0; } catch (e) { return 0; }
  }
  function updateBadgesDom(n) {
    var els = document.querySelectorAll('[data-rcp-badge]');
    for (var i = 0; i < els.length; i++) els[i].textContent = String(n);
  }
  function refreshBadges() {
    injectStyle();
    return archiveAll().then(function (list) {
      setCachedCount(list.length);
      updateBadgesDom(list.length);
      return list.length;
    }).catch(function () { return cachedCount(); });
  }

  function newArchiveId() {
    return 'rcp-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  }
  function pad2n(n) { return n < 10 ? '0' + n : '' + n; }
  function fmtDateTime(ms) {
    var t = Number(ms) || 0;
    if (!t) return '-';
    var d = new Date(t);
    return d.getFullYear() + '-' + pad2n(d.getMonth() + 1) + '-' + pad2n(d.getDate()) + ' ' + pad2n(d.getHours()) + ':' + pad2n(d.getMinutes());
  }
  function normItemsArr(items) {
    var out = [];
    for (var i = 0; i < (items || []).length; i++) {
      var it = items[i] || {};
      var qty = Math.max(1, Number(it.qty) || 1);
      var unit = Math.max(0, Math.round(Number(it.unitPrice) || 0));
      var amt = Math.round(Number(it.amount) || 0);
      if (!amt && unit) amt = unit * qty;
      var nm = String(it.name || '').trim();
      if (!nm && !amt) continue;
      out.push({ name: nm || ('품목 ' + (out.length + 1)), qty: qty, unitPrice: unit || Math.round(amt / qty), amount: amt });
    }
    return out;
  }
  /* 삭제는 무겁운 사진·원문을 빼고 deletedAt tombstone 으로 남깁니다 — 다른 기기에서도 지워지고 되살아나지 않게 */
  function tombstoneOf(rec, by) {
    var now = Date.now();
    var user = String(by || '').trim();
    return {
      id: rec.id, date: rec.date || '', amount: Math.round(Number(rec.amount) || 0), merchant: rec.merchant || '',
      status: rec.status === 'applied' ? 'applied' : 'draft', app: rec.app || 'generic',
      savedAt: Number(rec.savedAt) || now, updatedAt: now,
      createdBy: rec.createdBy || '', updatedBy: user || rec.updatedBy || '',
      deletedAt: now, deletedBy: user || rec.deletedBy || '',
      _dirty: true
    };
  }
  function recordFromValues(v, app, status, base) {
    var now = Date.now();
    var user = archiveUserName();
    var items = normItemsArr((v && v.items) || []);
    var amount = Math.round(Number(v && v.amount) || 0);
    return {
      id: (base && base.id) || newArchiveId(),
      date: String((v && v.date) || todayStr()),
      amount: amount,
      merchant: String((v && v.merchant) || '').trim(),
      category: String((v && v.category) || ''),
      method: String((v && v.method) || ''),
      items: items,
      itemsText: makeItemsText(items),
      image: v && v.image && v.image.dataUrl ? { dataUrl: String(v.image.dataUrl), w: Number(v.image.w) || 0, h: Number(v.image.h) || 0 } : null,
      rawText: String((v && v.rawText) || ''),
      lines: (v && v.lines) || [],
      source: (v && v.source) || 'ocr',
      status: status === 'applied' ? 'applied' : 'draft',
      app: String(app || 'generic'),
      savedAt: (base && base.savedAt) || now,
      updatedAt: now,
      appliedAt: status === 'applied' ? now : ((base && base.appliedAt) || null),
      createdBy: (base && base.createdBy) || user || '',
      updatedBy: user || (base && base.updatedBy) || '',
      _dirty: true
    };
  }

  /* ══════════════════════════════════════════════════════════════════
     13.5 ☁️ 보관함 구글 시트 동기화 (v1.3.0 · 2026-12-25)
     · 호스트 앱이 window.ReceiptArchiveHost = { app, url, token, userName, loggedIn,
         chunkSize, chunkUnit:'bytes'|'chars', seal?, open? } 를 정의하면 자동으로 연결된다.
     · 저장·수정·삭제는 이 기기(IndexedDB)에 즉시 반영하고, 뒤에서 조용히 암호화해 올린다.
     · 보관함을 열 때 / 장부 동기화에 곁들여(sync_all·doc_pull 의 arcRows) / 주기적으로
       바뀐 것만 받아와 id 기준 updatedAt 최신본으로 병합한다.
     ══════════════════════════════════════════════════════════════════ */
  var SYNC_META_KEY = 'deoksin_receipt_archive_sync_v1';
  var SYNC_FIELDS = ['id', 'date', 'amount', 'merchant', 'category', 'method', 'items', 'itemsText', 'image', 'rawText', 'lines',
    'source', 'status', 'app', 'savedAt', 'updatedAt', 'appliedAt', 'createdBy', 'updatedBy', 'deletedAt', 'deletedBy'];
  var SYNC = {
    cfg: null, busy: false, busyP: null, again: false, state: 'off', lastAt: 0, err: '',
    fails: 0, retryTimer: null, soonTimer: null, contTimer: null, watchTimer: null,
    wasLogged: false, serverOldAt: 0, pollMs: 120000, chunkSize: 34000, chunkUnit: 'bytes', openUi: null
  };

  function archiveAutoConfigure() {
    try {
      if (!SYNC.cfg && global.ReceiptArchiveHost) archiveConfigureSync(global.ReceiptArchiveHost);
    } catch (e) {}
  }
  function archiveConfigureSync(cfg) {
    if (!cfg) { SYNC.cfg = null; SYNC.state = 'off'; return SYNC; }
    SYNC.cfg = cfg;
    SYNC.chunkSize = Math.max(4000, Number(cfg.chunkSize) || 34000);
    SYNC.chunkUnit = cfg.chunkUnit === 'chars' ? 'chars' : 'bytes';
    SYNC.pollMs = Math.max(15000, Number(cfg.pollMs) || 120000);
    startArchiveWatch();
    return SYNC;
  }
  function archiveLoggedIn() {
    var c = SYNC.cfg;
    if (!c) return false;
    try { return typeof c.loggedIn === 'function' ? !!c.loggedIn() : true; } catch (e) { return false; }
  }
  function archiveUserName() {
    var c = SYNC.cfg;
    try { if (c && typeof c.userName === 'function') return String(c.userName() || '').trim(); } catch (e) {}
    return '';
  }
  function archiveAppName() {
    try { return String((SYNC.cfg && SYNC.cfg.app) || 'root'); } catch (e) { return 'root'; }
  }
  function metaKeyOf(app) { return SYNC_META_KEY + '_' + String(app || 'root'); }
  function loadSyncMeta(app) {
    try {
      var m = JSON.parse(global.localStorage.getItem(metaKeyOf(app)) || 'null');
      if (m && typeof m === 'object') return m;
    } catch (e) {}
    return { since: 0, lastPullAt: 0 };
  }
  function saveSyncMeta(app, m) {
    try { global.localStorage.setItem(metaKeyOf(app), JSON.stringify(m)); } catch (e) {}
  }
  /* 호스트 앱(장부 동기화)이 arc_since 로 넘길 마지막 위치 */
  function archivePullCursor(app) {
    var m = loadSyncMeta(app || archiveAppName());
    return Number(m.since) || 0;
  }
  function hostUrl() {
    var u = SYNC.cfg && SYNC.cfg.url;
    try { return String(typeof u === 'function' ? (u() || '') : (u || '')); } catch (e) { return ''; }
  }
  function hostToken() {
    var t = SYNC.cfg && SYNC.cfg.token;
    try { return String(typeof t === 'function' ? (t() || '') : (t || '')); } catch (e) { return ''; }
  }
  function hostPost(payload, ms) {
    var url = hostUrl();
    var token = hostToken();
    if (!url || !token) return Promise.reject(new Error('login_required'));
    var body = {};
    for (var k in payload) if (Object.prototype.hasOwnProperty.call(payload, k)) body[k] = payload[k];
    body.token = token;
    var opt = { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), cache: 'no-store', redirect: 'follow' };
    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var timer = null;
    if (ctrl) { opt.signal = ctrl.signal; timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, ms || 25000); }
    return fetch(url, opt).then(function (res) {
      clearTimeout(timer);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.text();
    }).then(function (t) {
      try { return JSON.parse(t); } catch (e) { throw new Error('bad_response'); }
    }).catch(function (err) {
      clearTimeout(timer);
      if (err && err.name === 'AbortError') throw new Error('timeout');
      throw err;
    });
  }
  function archiveEncodeStr(str) {
    var c = SYNC.cfg;
    if (c && typeof c.seal === 'function') return Promise.resolve(c.seal(str)).then(function (s) { return String(s == null ? '' : s); });
    return Promise.resolve(String(str == null ? '' : str));
  }
  function archiveDecodeStr(str) {
    var c = SYNC.cfg;
    if (c && typeof c.open === 'function') return Promise.resolve(c.open(str)).then(function (s) { return String(s == null ? '' : s); });
    return Promise.resolve(String(str == null ? '' : str));
  }
  function archiveSanitizeRecord(rec) {
    var o = {};
    for (var i = 0; i < SYNC_FIELDS.length; i++) {
      var k = SYNC_FIELDS[i];
      if (rec[k] !== undefined && rec[k] !== null) o[k] = rec[k];
    }
    if (!o.updatedAt) o.updatedAt = Number(rec.updatedAt) || Date.now();
    return o;
  }
  function archiveSplitChunks(s, limit, unit) {
    s = String(s == null ? '' : s);
    if (!s) return [];
    if (unit !== 'bytes') {
      var out = [];
      for (var i = 0; i < s.length; i += limit) out.push(s.slice(i, i + limit));
      return out;
    }
    var enc = null;
    try { enc = new TextEncoder(); } catch (e) {}
    function blen(str) {
      if (enc) return enc.encode(str).length;
      try { return unescape(encodeURIComponent(str)).length; } catch (e2) { return str.length * 2; }
    }
    var arr = Array.from ? Array.from(s) : s.split('');
    var res = [], cur = '', curB = 0;
    for (var k = 0; k < arr.length; k++) {
      var b = blen(arr[k]);
      if (curB + b > limit && cur) { res.push(cur); cur = ''; curB = 0; }
      cur += arr[k]; curB += b;
    }
    if (cur) res.push(cur);
    return res;
  }

  function pullArcPage(since, cur) {
    var payload = { action: 'arc_pull', since: Number(since) || 0 };
    if (cur) payload.cur = cur;
    return hostPost(payload, 30000).then(function (d) {
      if (!d || d.ok !== true) {
        var e = (d && (d.error || '')) || '';
        if (e === 'unauthorized' || e === 'must_change_password') throw new Error('unauthorized');
        if (e === 'unknown_action') throw new Error('server_old');
        throw new Error(e || 'pull_failed');
      }
      if (d.arc !== 1) throw new Error('server_old');
      return d;
    });
  }
  function groupArcRows(rows) {
    var map = {};
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (!r || !r.id) continue;
      var id = String(r.id);
      var u = Number(r.updatedAt) || 0;
      var g = map[id];
      if (!g || u > g.u) g = map[id] = { id: id, u: u, deleted: false, rows: [] };
      if (u === g.u) {
        if (r.deleted === true) g.deleted = true;
        g.rows.push(r);
      }
    }
    var out = [];
    for (var k in map) if (Object.prototype.hasOwnProperty.call(map, k)) out.push(map[k]);
    return out;
  }
  function decodeArcPackages(pkgs) {
    var out = [];
    var chain = Promise.resolve();
    pkgs.forEach(function (pkg) {
      chain = chain.then(function () {
        pkg.rows.sort(function (a, b) { return (Number(a.idx) || 0) - (Number(b.idx) || 0); });
        var joined = '';
        for (var i = 0; i < pkg.rows.length; i++) joined += String(pkg.rows[i].data == null ? '' : pkg.rows[i].data);
        if (!joined) {
          if (pkg.deleted) out.push({ id: pkg.id, updatedAt: pkg.u, deletedAt: pkg.u, deletedBy: '', _dirty: false });
          return;
        }
        return archiveDecodeStr(joined).then(function (txt) {
          var rec = null;
          try { rec = JSON.parse(txt); } catch (e) { rec = null; }
          if (!rec || typeof rec !== 'object') return;
          rec.id = rec.id || pkg.id;
          rec.updatedAt = Number(rec.updatedAt) || pkg.u;
          if (pkg.deleted && !rec.deletedAt) rec.deletedAt = pkg.u;
          out.push(rec);
        }).catch(function () {});
      });
    });
    return chain.then(function () { return out; });
  }
  /* 원격 기록을 로컬(IndexedDB)과 병합 — 같은 id 는 updatedAt 이 큰 쪽이 이긴다 */
  function archiveMergeRemote(remotes) {
    if (!remotes || !remotes.length) return Promise.resolve({ changed: 0 });
    return archiveAllRaw().then(function (locals) {
      var byId = {};
      for (var i = 0; i < locals.length; i++) byId[locals[i].id] = locals[i];
      var puts = [];
      var now = Date.now();
      for (var j = 0; j < remotes.length; j++) {
        var rem = remotes[j];
        if (!rem || !rem.id) continue;
        var loc = byId[rem.id];
        var ru = Number(rem.updatedAt) || 0;
        var lu = loc ? (Number(loc.updatedAt) || 0) : -1;
        if (!loc || ru > lu) {
          var next = Object.assign({}, rem, { _dirty: false, _syncAt: now });
          puts.push(next);
          byId[rem.id] = next;
        }
      }
      if (!puts.length) return { changed: 0 };
      return archivePutMany(puts).then(function () {
        refreshBadges();
        notifyArchiveUi(true);
        return { changed: puts.length };
      });
    });
  }
  function ingestArcRows(rows) {
    if (!rows || !rows.length) return Promise.resolve({ changed: 0 });
    var pkgs = groupArcRows(rows);
    return decodeArcPackages(pkgs).then(function (remotes) { return archiveMergeRemote(remotes); });
  }
  function archivePushRecord(rec) {
    var json = JSON.stringify(archiveSanitizeRecord(rec));
    return archiveEncodeStr(json).then(function (box) {
      var chunks = archiveSplitChunks(box, SYNC.chunkSize, SYNC.chunkUnit);
      if (!chunks.length) chunks = [''];
      if (chunks.length > 24) throw new Error('too_big');
      var body = {
        action: 'arc_push', id: rec.id, updatedAt: Number(rec.updatedAt) || Date.now(), deleted: !!rec.deletedAt,
        author: String(rec.deletedBy || rec.updatedBy || rec.createdBy || archiveUserName() || '').slice(0, 60), chunks: chunks
      };
      return hostPost(body, 30000).then(function (d) {
        if (!d || d.ok !== true) {
          var e = (d && (d.error || '')) || '';
          if (e === 'unauthorized' || e === 'must_change_password') throw new Error('unauthorized');
          if (e === 'unknown_action') throw new Error('server_old');
          if (e === 'chunk_big') {
            var mx = Number(d.max) || 0;
            var shr = Math.max(4000, Math.min(Math.floor(SYNC.chunkSize * 0.7), mx ? mx - 200 : 0));
            if (shr < SYNC.chunkSize) { SYNC.chunkSize = shr; return archivePushRecord(rec); }
          }
          throw new Error(e || 'push_failed');
        }
        if (d.arc !== 1) throw new Error('server_old');
        return d;
      });
    });
  }
  function archivePullAll() {
    var app = archiveAppName();
    var meta = loadSyncMeta(app);
    var since = Number(meta.since) || 0;
    var cur = null, pages = 0, maxS = 0;
    var collected = [];
    function step() {
      return pullArcPage(since, cur).then(function (d) {
        var rows = Array.isArray(d.rows) ? d.rows : [];
        for (var i = 0; i < rows.length; i++) { collected.push(rows[i]); maxS = Math.max(maxS, Number(rows[i].savedAt) || 0); }
        pages++;
        if (d.hasMore && d.next && pages < 30) { cur = d.next; return step(); }
        if (maxS > since) meta.since = maxS;
        meta.lastPullAt = Date.now();
        saveSyncMeta(app, meta);
        return ingestArcRows(collected);
      });
    }
    return step();
  }
  function archivePushDirty() {
    return archiveAllRaw().then(function (list) {
      var dirty = [];
      for (var i = 0; i < list.length; i++) {
        var r = list[i];
        /* _dirty: 이 기기에서 바꾼 기록 · 아직 한 번도 시트로 안 올라간(v1.2.0 시절) 기록도 첫 동기화에 올린다 */
        if (r._dirty === true || (!r._syncAt && (Number(r.updatedAt) || 0) > 0)) dirty.push(r);
      }
      if (!dirty.length) return { pushed: 0 };
      var n = 0;
      var chain = Promise.resolve();
      dirty.forEach(function (rec) {
        chain = chain.then(function () {
          return archivePushRecord(rec).then(function (res) {
            rec._dirty = false; rec._syncAt = Date.now();
            return archivePut(rec).then(function () {
              n++;
              if (res && res.stale) return archivePullAll();   /* 다른 기기가 더 최신을 올렸음 → 다시 받아온다 */
            });
          });
        });
      });
      return chain.then(function () { if (n) notifyArchiveUi(false); return { pushed: n }; });
    });
  }
  /* 장부 동기화(sync_all · doc_pull) 응답에 곁들여 온 보관함 행을 받습니다 */
  function archiveApplyRows(rows, extra) {
    archiveAutoConfigure();
    rows = Array.isArray(rows) ? rows : [];
    extra = extra || {};
    if (!SYNC.cfg) return Promise.resolve(false);
    return ingestArcRows(rows).then(function () {
      var app = archiveAppName();
      var meta = loadSyncMeta(app);
      var maxS = 0;
      for (var i = 0; i < rows.length; i++) maxS = Math.max(maxS, Number(rows[i].savedAt) || 0);
      if (extra && extra.hasMore) {
        if (!SYNC.contTimer) SYNC.contTimer = setTimeout(function () { SYNC.contTimer = null; archiveSyncTick('continue'); }, 250);
        return true;
      }
      if (maxS > (Number(meta.since) || 0)) meta.since = maxS;
      meta.lastPullAt = Date.now();
      saveSyncMeta(app, meta);
      if (SYNC.state !== 'syncing' && SYNC.state !== 'pending' && SYNC.state !== 'offline') {
        SYNC.state = 'ok'; SYNC.lastAt = Date.now(); archiveUpdateSyncUi();
      }
      return true;
    }).catch(function () { return false; });
  }
  function scheduleArchiveRetry(ms) {
    if (SYNC.retryTimer) clearTimeout(SYNC.retryTimer);
    SYNC.retryTimer = setTimeout(function () { SYNC.retryTimer = null; archiveSyncTick('retry'); }, ms);
  }
  /* 바뀐 것을 내려받고(증분) 안 올라간 것을 올린다 — 조용히 */
  function archiveSyncTick(reason) {
    archiveAutoConfigure();
    if (!SYNC.cfg) return Promise.resolve(false);
    if (!archiveLoggedIn()) { SYNC.state = 'login'; archiveUpdateSyncUi(); return Promise.resolve(false); }
    if (SYNC.busy) { SYNC.again = true; return SYNC.busyP || Promise.resolve(false); }
    if (SYNC.retryTimer) { clearTimeout(SYNC.retryTimer); SYNC.retryTimer = null; }
    SYNC.busy = true;
    SYNC.state = 'syncing'; archiveUpdateSyncUi();
    var p = archivePullAll().then(function () { return archivePushDirty(); }).then(function () {
      SYNC.lastAt = Date.now(); SYNC.fails = 0; SYNC.err = ''; SYNC.state = 'ok';
      archiveUpdateSyncUi();
      return true;
    }).catch(function (err) {
      var m = String((err && err.message) || err || '');
      SYNC.err = m;
      if (m === 'login_required' || m === 'unauthorized' || m === 'must_change_password') {
        SYNC.state = 'login'; SYNC.fails = 0; archiveUpdateSyncUi(); return false;
      }
      if (m === 'server_old') {
        SYNC.state = 'oldserver'; SYNC.serverOldAt = Date.now(); archiveUpdateSyncUi();
        SYNC.busy = false; SYNC.busyP = null;
        scheduleArchiveRetry(180000); return false;
      }
      SYNC.fails++;
      var net = /Failed to fetch|NetworkError|Load failed|timeout|HTTP 5\d\d|network/i.test(m);
      SYNC.state = net ? 'offline' : 'err';
      archiveUpdateSyncUi();
      scheduleArchiveRetry(SYNC.fails >= 4 ? 60000 : (net ? Math.min(30000, 5000 * SYNC.fails) : 15000));
      return false;
    }).then(function (r) {
      SYNC.busy = false; SYNC.busyP = null;
      if (SYNC.again) { SYNC.again = false; setTimeout(function () { archiveSyncTick('again'); }, 150); }
      return r;
    });
    SYNC.busyP = p;
    return p;
  }
  /* 저장 직후 — 상태만 '동기화 대기' 로 바꾸고 잠시 뒤 조용히 올린다 */
  function archiveSyncSoon(ms) {
    archiveAutoConfigure();
    if (!SYNC.cfg) return;
    if (!archiveLoggedIn()) { if (SYNC.state !== 'login') { SYNC.state = 'login'; archiveUpdateSyncUi(); } return; }
    if (SYNC.state === 'ok' || SYNC.state === 'off') { SYNC.state = 'pending'; archiveUpdateSyncUi(); }
    if (SYNC.soonTimer) clearTimeout(SYNC.soonTimer);
    SYNC.soonTimer = setTimeout(function () { SYNC.soonTimer = null; archiveSyncTick('soon'); }, ms == null ? 700 : ms);
  }
  function archiveSyncReset() {
    SYNC.wasLogged = false; SYNC.busy = false; SYNC.busyP = null; SYNC.again = false; SYNC.fails = 0;
    SYNC.state = 'off'; SYNC.err = '';
    if (SYNC.retryTimer) { clearTimeout(SYNC.retryTimer); SYNC.retryTimer = null; }
    if (SYNC.soonTimer) { clearTimeout(SYNC.soonTimer); SYNC.soonTimer = null; }
    if (SYNC.contTimer) { clearTimeout(SYNC.contTimer); SYNC.contTimer = null; }
    archiveUpdateSyncUi();
  }
  function syncAgoText(ms) {
    var t = Number(ms) || 0;
    if (!t) return '방금';
    var s = Math.round((Date.now() - t) / 1000);
    if (s < 10) return '방금';
    if (s < 60) return s + '초 전';
    if (s < 3600) return Math.round(s / 60) + '분 전';
    return Math.round(s / 3600) + '시간 전';
  }
  function archiveSyncStatusText() {
    if (!SYNC.cfg) return '';
    if (!archiveLoggedIn()) return '🔒 로그인하면 동기화';
    if (SYNC.state === 'syncing') return '☁️ 동기화 중…';
    if (SYNC.state === 'ok') return '☁️ 동기화됨 · ' + syncAgoText(SYNC.lastAt);
    if (SYNC.state === 'pending') return '☁️ 동기화 대기';
    if (SYNC.state === 'offline') return '⚠️ 오프라인 · 이 기기에 저장됨';
    if (SYNC.state === 'oldserver') return '☁️ 시트 연결 대기';
    if (SYNC.state === 'err') return '⚠️ 동기화 지연 · 이 기기에 저장됨';
    if (SYNC.state === 'login') return '🔒 로그인하면 동기화';
    return '☁️ 동기화 준비';
  }
  function archiveUpdateSyncUi() {
    var els = document.querySelectorAll('[data-arc="sync"]');
    for (var i = 0; i < els.length; i++) {
      var txt = archiveSyncStatusText();
      if (!txt) { els[i].style.display = 'none'; continue; }
      els[i].style.display = '';
      els[i].textContent = txt;
      var cls = 'rcs-arc-sync';
      if (SYNC.state === 'pending' || SYNC.state === 'syncing') cls += ' pending';
      else if (SYNC.state === 'offline' || SYNC.state === 'err') cls += ' err';
      else if (SYNC.state === 'login' || SYNC.state === 'off' || SYNC.state === 'oldserver') cls += ' off';
      els[i].className = cls;
    }
  }
  function notifyArchiveUi(reload) {
    var ui = SYNC.openUi;
    if (ui && typeof ui.onSync === 'function') { try { ui.onSync(!!reload); } catch (e) {} }
    archiveUpdateSyncUi();
  }
  function archiveSyncStatus() {
    var meta = loadSyncMeta(archiveAppName());
    return {
      configured: !!SYNC.cfg, loggedIn: archiveLoggedIn(), state: SYNC.state, lastAt: SYNC.lastAt, err: SYNC.err,
      fails: SYNC.fails, since: Number(meta.since) || 0, chunkSize: SYNC.chunkSize, chunkUnit: SYNC.chunkUnit,
      text: archiveSyncStatusText()
    };
  }
  function startArchiveWatch() {
    if (SYNC.watchTimer) return;
    SYNC.watchTimer = setInterval(function () {
      try {
        if (document.hidden) return;
        archiveAutoConfigure();
        if (!SYNC.cfg) return;
        var logged = archiveLoggedIn();
        if (logged && !SYNC.wasLogged) { SYNC.wasLogged = true; archiveSyncSoon(700); }
        if (!logged && SYNC.wasLogged) {
          SYNC.wasLogged = false; SYNC.state = 'login';
          if (SYNC.retryTimer) { clearTimeout(SYNC.retryTimer); SYNC.retryTimer = null; }
        }
        archiveUpdateSyncUi();
        if (logged && !SYNC.busy && !SYNC.retryTimer && !SYNC.soonTimer && Date.now() - SYNC.lastAt > SYNC.pollMs) {
          if (SYNC.state === 'oldserver' && Date.now() - SYNC.serverOldAt < 180000) return;
          archiveSyncTick('poll');
        }
      } catch (e) {}
    }, 4000);
    try {
      global.addEventListener('online', function () { if (SYNC.cfg && archiveLoggedIn()) archiveSyncSoon(300); });
      document.addEventListener('visibilitychange', function () {
        if (document.hidden || !SYNC.cfg || !archiveLoggedIn()) return;
        if (Date.now() - SYNC.lastAt > Math.min(SYNC.pollMs, 20000)) archiveSyncSoon(500);
      });
    } catch (e) {}
  }

  var rcsToastTimer = null;
  function rcsToast(msg) {
    var el = document.getElementById('rcs-toast');
    if (!el) { el = document.createElement('div'); el.id = 'rcs-toast'; el.className = 'rcs-toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = msg;
    el.style.display = 'block';
    clearTimeout(rcsToastTimer);
    rcsToastTimer = setTimeout(function () { el.style.display = 'none'; }, 2800);
  }

  /* 작은 선택 창 — buttons: [{value, label, primary, danger}] · cb(value) */
  function showChoice(opts, cb) {
    injectStyle();
    var old = document.getElementById('rcs-choice');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var root = document.createElement('div');
    root.id = 'rcs-choice';
    root.className = 'rcs-mask top';
    var bs = (opts.buttons || []).map(function (b) {
      return '<button type="button" class="rcs-btn' + (b.primary ? ' primary' : '') + (b.danger ? ' danger' : '') + '" data-v="' + escHtml(b.value) + '">' + escHtml(b.label) + '</button>';
    }).join('');
    root.innerHTML = '<div class="rcs-choice" role="dialog" aria-modal="true"><b>' + escHtml(opts.title || '') + '</b><p>' + escHtml(opts.msg || '') + '</p>' +
      '<div class="rcs-frow" style="flex-direction:column;gap:7px">' + bs + '</div></div>';
    document.body.appendChild(root);
    function done(v) { document.removeEventListener('keydown', onKey); if (root.parentNode) root.parentNode.removeChild(root); cb(v); }
    function onKey(e) { if (e.key === 'Escape') done('back'); }
    document.addEventListener('keydown', onKey);
    root.addEventListener('click', function (e) {
      var t = e.target && e.target.closest ? e.target.closest('[data-v]') : null;
      if (t) { done(t.getAttribute('data-v')); return; }
      if (e.target === root) done('back');
    });
  }

  function downloadText(txt, filename, mime) {
    var blob = new Blob([txt], { type: (mime || 'text/plain') + ';charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename; a.style.display = 'none';
    document.body.appendChild(a);
    try { a.click(); } catch (e) {}
    setTimeout(function () { try { a.parentNode.removeChild(a); URL.revokeObjectURL(url); } catch (e2) {} }, 1500);
  }
  function csvCell(v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; }

  function buildArchivePrintHtml(r) {
    r = r || {};
    var rows = '';
    var items = r.items || [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i] || {};
      rows += '<tr><td class="c">' + (i + 1) + '</td><td>' + escHtml(it.name || '') + '</td><td class="r">' + (Number(it.qty) || 1) + '</td><td class="r">' + (fmtWon(it.unitPrice) || '0') + '</td><td class="r">' + (fmtWon(it.amount) || '0') + '</td></tr>';
    }
    if (!rows) rows = '<tr><td colspan="5" class="c">품목 내역 없음</td></tr>';
    else rows += '<tr class="tot"><td colspan="4" class="r">합계</td><td class="r">' + (fmtWon(r.amount) || '0') + '</td></tr>';
    var photo = (r.image && r.image.dataUrl) ? '<div class="ph"><img src="' + r.image.dataUrl + '" alt="영수증 사진"><div class="cap">첨부 영수증 사진' + (r.image.w ? ' (' + r.image.w + '×' + r.image.h + ')' : '') + '</div></div>' : '';
    return '<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>영수증 내역서 · ' + escHtml(r.merchant || r.date || '') + '</title><style>' +
      '@page{size:A4;margin:12mm 11mm}' +
      'body{font-family:"Malgun Gothic","Apple SD Gothic Neo",sans-serif;color:#111;margin:0}' +
      'h1{font-size:16pt;text-align:center;margin:0 0 1.5mm;letter-spacing:2px}' +
      '.sub{text-align:center;font-size:8.5pt;color:#666;margin:0 0 5mm}' +
      'table{border-collapse:collapse;width:100%;font-size:9.5pt;table-layout:fixed}' +
      'th,td{border:1px solid #333;padding:1.6mm 2mm;vertical-align:middle;word-break:break-all}' +
      'th{background:#f2f2f2;font-weight:700;text-align:center}' +
      'td.r{text-align:right;font-variant-numeric:tabular-nums} td.c{text-align:center}' +
      'table.info th{width:24mm;background:#f5f5f5} table.info td{font-weight:700}' +
      'tr.tot td{font-weight:800;background:#fafafa}' +
      '.big{font-size:14pt;font-weight:900;text-align:right;margin:2.5mm 0 0}' +
      '.ph{margin-top:5mm;text-align:center;page-break-inside:avoid;break-inside:avoid}' +
      '.ph img{max-width:100%;max-height:160mm;border:1px solid #bbb;object-fit:contain}' +
      '.ph .cap{font-size:8pt;color:#777;margin-top:1.5mm}' +
      'h2{font-size:10.5pt;margin:5mm 0 1.5mm;padding-bottom:1mm;border-bottom:1.5pt solid #333}' +
      '</style></head><body>' +
      '<h1>영수증 내역서</h1>' +
      '<p class="sub">덕신교회 · ' + (r.status === 'applied' ? '입력 반영됨' : '임시 보관') + ' · ' + escHtml(fmtDateTime(r.savedAt)) + '</p>' +
      '<table class="info"><tr><th>거래일</th><td>' + escHtml(r.date || '-') + '</td><th>결제수단</th><td>' + escHtml(r.method || '-') + '</td></tr>' +
      '<tr><th>상호명</th><td colspan="3">' + escHtml(r.merchant || '-') + '</td></tr>' +
      '<tr><th>항목</th><td colspan="3">' + escHtml(r.category || '-') + '</td></tr>' +
      '<tr><th>총합계</th><td colspan="3">' + (fmtWon(r.amount) || '0') + '원</td></tr></table>' +
      '<h2>품목 상세 (' + items.length + '개)</h2>' +
      '<table><colgroup><col style="width:10mm"><col><col style="width:15mm"><col style="width:26mm"><col style="width:30mm"></colgroup>' +
      '<thead><tr><th>No</th><th>품목명</th><th>수량</th><th>단가</th><th>합계</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<p class="big">총합계 ' + (fmtWon(r.amount) || '0') + '원</p>' + photo +
      '</body></html>';
  }
  function printArchiveRecord(r) {
    var html = buildArchivePrintHtml(r);
    var doc = html.replace('</body>', '<scr' + 'ipt>window.addEventListener("load",function(){setTimeout(function(){try{window.print()}catch(e){}},400)});</scr' + 'ipt></body>');
    var w = null;
    try { w = global.open('', '_blank'); } catch (e) { w = null; }
    if (w && w.document) {
      try { w.document.open(); w.document.write(doc); w.document.close(); try { w.focus(); } catch (e2) {} return true; } catch (e3) {}
    }
    try {
      var fr = document.createElement('iframe');
      fr.setAttribute('aria-hidden', 'true');
      fr.style.cssText = 'position:fixed;left:-10000px;top:0;width:820px;height:1160px;border:0;opacity:0';
      document.body.appendChild(fr);
      var d = fr.contentWindow.document; d.open(); d.write(doc); d.close();
      setTimeout(function () { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (e4) {} }, 700);
      setTimeout(function () { try { fr.parentNode.removeChild(fr); } catch (e5) {} }, 60000);
      return true;
    } catch (e6) { rcsToast('인쇄 창을 열지 못했습니다'); return false; }
  }

  /**
   * 📚 영수증 보관함 열기
   * @param {object} opts { app:'root'|'edu', categories:[...], accent, allowItemsMode:true }
   * @param {function} onLoad  [✓ 회계 입력에 불러오기] → onLoad(scan 결과와 같은 모양 + archiveId + archiveLoadMode)
   */
  function openArchive(opts, onLoad) {
    opts = opts || {};
    injectStyle(opts.accent);
    archiveAutoConfigure();
    /* 로그인하지 않은 상태에서는 보관함을 열지 않습니다 (동기화·열람 차단) */
    if (SYNC.cfg && typeof SYNC.cfg.loggedIn === 'function' && !archiveLoggedIn()) {
      rcsToast('로그인 후 영수증 보관함을 사용할 수 있습니다');
      return;
    }
    var app = opts.app || 'generic';
    var cats = normCatList(opts.categories).map(function (c) { return c.value; });
    var st = { all: [], q: '', month: '', status: '', view: 'list', cur: null, dItems: [], dTotalManual: false, openId: String(opts.openId || '') };

    var root = document.createElement('div');
    root.className = 'rcs-mask';
    root.id = 'rcs-archive';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', '영수증 보관함');
    root.innerHTML = '<div class="rcs-sheet rcs-arc-sheet">' +
      '<div class="rcs-head"><b data-arc="title">📚 영수증 보관함</b><span class="rcs-arc-sync" data-arc="sync" style="display:none"></span><button type="button" class="rcs-x" data-arc="close">닫기</button></div>' +
      '<div class="rcs-body" data-arc="body"></div>' +
      '</div>';
    document.body.appendChild(root);
    var body = root.querySelector('[data-arc="body"]');
    var titleEl = root.querySelector('[data-arc="title"]');
    var syncEl = root.querySelector('[data-arc="sync"]');

    function close() {
      document.removeEventListener('keydown', onKey);
      if (SYNC.openUi === myUi) SYNC.openUi = null;
      if (root.parentNode) root.parentNode.removeChild(root);
    }
    function onKey(e) { if (e.key === 'Escape') { if (document.getElementById('rcs-choice')) return; close(); } }
    document.addEventListener('keydown', onKey);
    root.addEventListener('click', function (e) { if (e.target === root && !document.getElementById('rcs-choice')) close(); });
    root.querySelector('[data-arc="close"]').addEventListener('click', close);

    /* 다른 기기·담당자가 바꾼 내용이 내려오면 목록을 다시 읽음 (상세 편집 중이면 건드리지 않음) */
    function reloadFromDb() {
      return archiveAll().then(function (list) {
        st.all = (list || []).sort(bySavedDesc);
        setCachedCount(st.all.length);
        updateBadgesDom(st.all.length);
        if (st.view === 'list') { renderList(); }
        else if (st.cur) {
          var now = findById(st.cur.id);
          if (!now) { renderList(); }
        }
      }).catch(function () {});
    }
    var myUi = { onSync: function (reload) { if (reload) reloadFromDb(); archiveUpdateSyncUi(); } };
    SYNC.openUi = myUi;
    archiveUpdateSyncUi();

    function findById(id) { for (var i = 0; i < st.all.length; i++) if (st.all[i].id === id) return st.all[i]; return null; }
    function bySavedDesc(a, b) { return (Number(b.savedAt) || 0) - (Number(a.savedAt) || 0) || String(b.date || '').localeCompare(String(a.date || '')); }
    function filtered() {
      var q = String(st.q || '').trim().toLowerCase();
      return st.all.filter(function (r) {
        if (st.status && r.status !== st.status) return false;
        if (st.month && String(r.date || '').slice(0, 7) !== st.month) return false;
        if (q) {
          var names = (r.items || []).map(function (i) { return i && i.name ? i.name : ''; }).join(' ');
          var hay = [r.merchant, r.category, r.method, r.itemsText, names, r.amount, r.date].join(' ').toLowerCase();
          if (hay.indexOf(q) < 0) return false;
        }
        return true;
      });
    }

    function load() {
      body.innerHTML = '<div class="rcs-arc-empty"><div class="rcs-spin" style="margin:0 auto 10px;border-color:rgba(20,60,45,.18);border-top-color:' + ACCENT + '"></div>보관함을 불러오는 중…</div>';
      archiveAll().then(function (list) {
        st.all = (list || []).sort(bySavedDesc);
        setCachedCount(st.all.length);
        updateBadgesDom(st.all.length);
        renderList();
        /* v1.4.0 — 영수증 확인 팝업의 [내역서 수정] 으로 열면 그 내역서 편집 화면을 바로 보여줍니다 */
        if (st.openId) {
          var wantId = st.openId; st.openId = '';
          var wantRec = findById(wantId);
          if (wantRec) openDetail(wantRec);
        }
        /* 보관함을 열 때 원격에 바뀐 것이 있으면 받아옵니다 (조용히·뒤에서) */
        if (SYNC.cfg && archiveLoggedIn()) archiveSyncTick('open');
      }).catch(function (e) {
        body.innerHTML = '<div class="rcs-arc-empty"><b>보관함을 열지 못했습니다</b><br>이 기기의 저장 공간(IndexedDB)을 쓸 수 없습니다.<br>' + escHtml((e && e.message) || '') + '</div>';
      });
    }

    function chipsHtml() {
      var d = 0, a = 0;
      for (var i = 0; i < st.all.length; i++) { if (st.all[i].status === 'applied') a++; else d++; }
      function chip(v, label) { return '<button type="button" class="rcs-arc-chip' + (st.status === v ? ' on' : '') + '" data-arc="status" data-v="' + v + '">' + label + '</button>'; }
      return chip('', '전체 ' + st.all.length) + chip('draft', '임시 보관 ' + d) + chip('applied', '입력 반영됨 ' + a) +
        ((st.q || st.month || st.status) ? '<button type="button" class="rcs-arc-chip" data-arc="clear">✕ 조건 지우기</button>' : '');
    }
    function cardHtml(r) {
      var ph = (r.image && r.image.dataUrl) ? '<img class="ph" src="' + r.image.dataUrl + '" alt="영수증 사진" loading="lazy">' : '<span class="ph">🧾</span>';
      var sc = r.status === 'applied' ? 'applied' : 'draft';
      var n = (r.items || []).length;
      var t2 = escHtml(r.date || '') + ' · ' + escHtml(r.category || '항목 없음') + (r.method ? ' · ' + escHtml(r.method) : '') + (n ? ' · 품목 ' + n + '개' : '');
      var who = (r.createdBy ? '작성 ' + escHtml(r.createdBy) : '') + (r.updatedBy && r.updatedBy !== r.createdBy ? (r.createdBy ? ' (수정 ' : '수정 ') + escHtml(r.updatedBy) + (r.createdBy ? ')' : '') : '');
      var t3 = (who ? '✍️ ' + who + ' · ' : '') + escHtml(APP_LABEL[r.app] || '영수증') + ' · 저장 ' + escHtml(fmtDateTime(r.savedAt));
      return '<button type="button" class="rcs-arc-card" data-arc="open" data-id="' + escHtml(r.id) + '">' + ph +
        '<span class="in"><span class="t1"><span class="rcs-arc-st ' + sc + '">' + STATUS_LABEL[sc] + '</span><span class="nm">' + escHtml(r.merchant || '(상호 없음)') + '</span></span>' +
        '<span class="t2">' + t2 + '</span><span class="t2">' + t3 + '</span></span>' +
        '<span class="amt">' + (fmtWon(r.amount) || '0') + '원</span></button>';
    }
    function listAreaHtml(list) {
      if (!st.all.length) return '<div class="rcs-arc-empty">📚 보관된 영수증 내역서가 없습니다<br><b>🧾 영수증 촬영</b> → <b>💾 내역서만 저장</b>으로 찍어 둔 내역서를 보관해 보세요.</div>';
      if (!list.length) return '<div class="rcs-arc-empty">조건에 맞는 내역서가 없습니다<br>검색어나 필터를 바꿔 보세요.</div>';
      var h = '';
      for (var i = 0; i < list.length; i++) h += cardHtml(list[i]);
      return h;
    }
    function paintList() {
      var chipsEl = body.querySelector('[data-arc="chips"]');
      if (chipsEl) chipsEl.innerHTML = chipsHtml();
      var wrap = body.querySelector('[data-arc="listwrap"]');
      if (wrap) wrap.innerHTML = listAreaHtml(filtered());
    }
    function renderList() {
      st.view = 'list';
      st.cur = null;
      titleEl.innerHTML = '📚 영수증 보관함 <span class="rcs-sub">' + st.all.length + '건</span>';
      body.innerHTML =
        '<div class="rcs-arc-bar"><input id="rcs-arc-q" data-arc="q" type="search" autocomplete="off" placeholder="🔍 상호·항목·품목 검색" value="' + escHtml(st.q) + '" aria-label="영수증 검색">' +
        '<input id="rcs-arc-month" data-arc="month" type="month" value="' + escHtml(st.month) + '" aria-label="거래 월"></div>' +
        '<div class="rcs-arc-chips" data-arc="chips"></div>' +
        '<div data-arc="listwrap"></div>' +
        '<div class="rcs-arc-tools">' +
          '<button type="button" class="rcs-btn" data-arc="json">📤 JSON 백업</button>' +
          '<button type="button" class="rcs-btn" data-arc="restore">📥 JSON 복원</button>' +
          '<button type="button" class="rcs-btn" data-arc="csv">📄 CSV 내려받기</button>' +
          '<input type="file" accept=".json,application/json" data-arc="restorefile" hidden>' +
        '</div>' +
        '<p class="rcs-note" style="text-align:center">' + (SYNC.cfg
          ? '보관함은 로그인한 교회 계정으로 암호화되어 구글 시트에 자동 동기화됩니다 · 다른 기기·담당자와 함께 보고 고칩니다.'
          : '보관함은 이 기기(브라우저) 안에 저장됩니다 · 기기를 바꾸려면 JSON 백업/복원을 쓰세요.') + '</p>';
      body.querySelector('[data-arc="q"]').addEventListener('input', function () { st.q = this.value || ''; paintList(); });
      body.querySelector('[data-arc="month"]').addEventListener('change', function () { st.month = this.value || ''; paintList(); });
      body.querySelector('[data-arc="restorefile"]').addEventListener('change', onRestoreFile);
      paintList();
      archiveUpdateSyncUi();
    }

    function doBackup() {
      var list = st.all.slice().sort(bySavedDesc);
      var payload = { app: 'deoksin-receipt-archive', version: 1, exportedAt: new Date().toISOString(), count: list.length, records: list };
      downloadText(JSON.stringify(payload), '영수증보관함_백업_' + todayStr().replace(/-/g, '') + '.json', 'application/json');
      rcsToast('📤 JSON 백업 파일을 내려받았습니다 (' + list.length + '건)');
    }
    function doCsv() {
      var list = st.all.slice().sort(bySavedDesc);
      var head = ['번호', '거래일', '상호명', '항목', '결제수단', '총합계', '품목수', '품목상세', '상태', '저장시각', '앱'];
      var lines = [head.map(csvCell).join(',')];
      for (var i = 0; i < list.length; i++) {
        var r = list[i];
        var detail = (r.items || []).map(function (it) { return (it.name || '') + ' ' + (Number(it.qty) || 1) + 'x' + (fmtWon(it.unitPrice) || '0') + '=' + (fmtWon(it.amount) || '0'); }).join(' / ');
        lines.push([i + 1, r.date, r.merchant, r.category, r.method, r.amount, (r.items || []).length, detail, STATUS_LABEL[r.status] || r.status, fmtDateTime(r.savedAt), APP_LABEL[r.app] || r.app].map(csvCell).join(','));
      }
      downloadText('\uFEFF' + lines.join('\r\n'), '영수증보관함_' + todayStr().replace(/-/g, '') + '.csv', 'text/csv');
      rcsToast('📄 CSV 파일을 내려받았습니다 (' + list.length + '건)');
    }
    function onRestoreFile(e) {
      var f = e.target.files && e.target.files[0];
      try { e.target.value = ''; } catch (er) {}
      if (!f) return;
      var rd = new FileReader();
      rd.onload = function () {
        var parsed;
        try { parsed = JSON.parse(String(rd.result || '')); } catch (er) { rcsToast('JSON 파일을 읽지 못했습니다'); return; }
        var recs = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.records) ? parsed.records : null);
        if (!recs) { rcsToast('영수증 보관함 백업 파일이 아닙니다'); return; }
        var clean = [];
        for (var i = 0; i < recs.length; i++) {
          var r = recs[i];
          if (!r || typeof r !== 'object') continue;
          var it = normItemsArr(r.items || []);
          clean.push({
            id: r.id ? String(r.id) : newArchiveId(),
            date: /^\d{4}-\d{2}-\d{2}$/.test(String(r.date || '')) ? String(r.date) : '',
            amount: Math.round(Number(r.amount) || 0),
            merchant: String(r.merchant || ''),
            category: String(r.category || ''),
            method: String(r.method || ''),
            items: it,
            itemsText: String(r.itemsText || makeItemsText(it) || ''),
            image: r.image && r.image.dataUrl ? { dataUrl: String(r.image.dataUrl), w: Number(r.image.w) || 0, h: Number(r.image.h) || 0 } : null,
            rawText: String(r.rawText || ''),
            lines: Array.isArray(r.lines) ? r.lines : [],
            source: String(r.source || 'restore'),
            status: r.status === 'applied' ? 'applied' : 'draft',
            app: String(r.app || 'generic'),
            savedAt: Number(r.savedAt) || Date.now(),
            updatedAt: Date.now(),
            appliedAt: Number(r.appliedAt) || null,
            createdBy: String(r.createdBy || ''),
            updatedBy: archiveUserName() || String(r.updatedBy || ''),
            _dirty: true
          });
        }
        if (!clean.length) { rcsToast('복원할 내역서가 없습니다'); return; }
        var ids = {};
        for (var j = 0; j < st.all.length; j++) ids[st.all[j].id] = 1;
        var added = 0;
        for (var k = 0; k < clean.length; k++) if (!ids[clean[k].id]) added++;
        var updated = clean.length - added;
        showChoice({
          title: 'JSON 백업 복원',
          msg: '내역서 ' + clean.length + '건을 복원할까요?\n새로 추가 ' + added + '건 · 덮어쓰기 ' + updated + '건',
          buttons: [{ value: 'ok', label: '📥 복원하기', primary: true }, { value: 'back', label: '취소' }]
        }, function (v) {
          if (v !== 'ok') return;
          archivePutMany(clean).then(function () { return archiveAll(); }).then(function (list) {
            st.all = (list || []).sort(bySavedDesc);
            setCachedCount(st.all.length);
            updateBadgesDom(st.all.length);
            renderList();
            archiveSyncSoon();
            rcsToast('📥 ' + clean.length + '건을 복원했습니다');
          }).catch(function () { rcsToast('복원하지 못했습니다'); });
        });
      };
      rd.onerror = function () { rcsToast('파일을 읽지 못했습니다'); };
      rd.readAsText(f, 'utf-8');
    }

    /* ── 상세 보기 · 수정 ─────────────────────────────────────────── */
    function dSum() { var s = 0; for (var i = 0; i < st.dItems.length; i++) s += Number(st.dItems[i].amount) || 0; return s; }
    function dDigits(s) { return String(s == null ? '' : s).replace(/[^\d]/g, '').slice(0, 9); }
    function openDetail(rec) {
      st.view = 'detail';
      st.cur = rec;
      st.dItems = normItemsArr(rec.items || []).map(function (it) { return { name: it.name, qty: it.qty, unitPrice: it.unitPrice, amount: it.amount }; });
      st.dTotalManual = !!rec.amount;
      paintDetail();
      try { root.querySelector('.rcs-sheet').scrollTop = 0; } catch (e) {}
    }
    function paintDetail() {
      var r = st.cur;
      if (!r) { renderList(); return; }
      var sc = r.status === 'applied' ? 'applied' : 'draft';
      titleEl.innerHTML = '🧾 영수증 내역서 <span class="rcs-sub">' + (STATUS_LABEL[sc] || '') + '</span>';
      var catOpts = cats.slice();
      if (r.category && catOpts.indexOf(r.category) < 0) catOpts.push(r.category);
      if (!r.category) catOpts.unshift('');
      var catSel = '<select id="rcs-arc-cat" data-arc="f-cat">' + catOpts.map(function (c) { return '<option value="' + escHtml(c) + '"' + (c === (r.category || '') ? ' selected' : '') + '>' + escHtml(c || '선택 안 함') + '</option>'; }).join('') + '</select>';
      var metOpts = ['', '카드', '현금', '계좌이체', '영수증', '기타'];
      if (r.method && metOpts.indexOf(r.method) < 0) metOpts.push(r.method);
      var metSel = '<select id="rcs-arc-method" data-arc="f-method">' + metOpts.map(function (m) { return '<option value="' + escHtml(m) + '"' + (m === (r.method || '') ? ' selected' : '') + '>' + escHtml(m || '선택 안 함') + '</option>'; }).join('') + '</select>';
      var h = '';
      h += '<div class="rcs-arc-dtop"><button type="button" class="rcs-arc-back" data-arc="back">← 목록으로</button><span class="rcs-arc-st ' + sc + '">' + (STATUS_LABEL[sc] || '') + '</span></div>';
      if (r.image && r.image.dataUrl) {
        h += '<div style="margin:6px 0 2px"><img class="rcs-arc-photo" src="' + r.image.dataUrl + '" alt="영수증 원본 사진"><div class="rcs-note" style="text-align:center">원본 영수증 사진' + (r.image.w ? ' · ' + r.image.w + '×' + r.image.h : '') + '</div></div>';
      } else {
        h += '<div class="rcs-arc-empty" style="padding:14px">📷 첨부된 영수증 사진이 없습니다</div>';
      }
      h += '<div class="rcs-grid2"><div class="rcs-field"><label for="rcs-arc-date">거래일</label><input id="rcs-arc-date" data-arc="f-date" type="date" value="' + escHtml(r.date || '') + '"></div>' +
        '<div class="rcs-field"><label for="rcs-arc-amount">총합계(원)</label><input id="rcs-arc-amount" data-arc="f-amount" type="text" inputmode="numeric" autocomplete="off" value="' + escHtml(fmtWon(r.amount)) + '" placeholder="0"></div></div>';
      h += '<div class="rcs-field"><label for="rcs-arc-merchant">매장(상호명)</label><input id="rcs-arc-merchant" data-arc="f-merchant" type="text" autocomplete="off" value="' + escHtml(r.merchant || '') + '" placeholder="예: 이마트24 조례점"></div>';
      h += '<div class="rcs-grid2"><div class="rcs-field"><label for="rcs-arc-cat">항목</label>' + catSel + '</div><div class="rcs-field"><label for="rcs-arc-method">결제수단</label>' + metSel + '</div></div>';
      h += '<div class="rcs-items-box"><div class="rcs-items-head"><b>품목 <span class="rcs-icount">' + st.dItems.length + '</span>개 <span class="rcs-ihint">(수량 × 단가 → 합계)</span></b>' +
        '<button type="button" class="rcs-add" data-arc="d-add">＋ 품목 추가</button></div>' +
        '<div class="rcs-ithead"><span>품목명</span><span>수량</span><span>단가</span><span>합계</span><span></span></div>' +
        '<div class="rcs-items" data-arc="d-items"></div>' +
        '<div class="rcs-sumrow"><span>품목 합계</span><b data-arc="d-sum">0</b><span>원</span></div></div>';
      h += '<div class="rcs-note">' + escHtml(APP_LABEL[r.app] || '영수증') + '에서 저장' +
        (r.createdBy ? ' · 작성 ' + escHtml(r.createdBy) : '') +
        ' · 처음 저장 ' + escHtml(fmtDateTime(r.savedAt)) +
        (r.updatedBy && r.updatedBy !== r.createdBy ? ' · 고친 사람 ' + escHtml(r.updatedBy) : '') +
        (r.updatedAt && r.updatedAt !== r.savedAt ? ' · 고친 때 ' + escHtml(fmtDateTime(r.updatedAt)) : '') +
        (r.appliedAt ? ' · 입력 반영 ' + escHtml(fmtDateTime(r.appliedAt)) : '') + '</div>';
      if (r.rawText) h += '<details class="rcs-raw"><summary>인식한 글자 원문 보기 (' + ((r.lines && r.lines.length) || 0) + '줄)</summary><pre>' + escHtml(r.rawText) + '</pre></details>';
      h += '<div class="rcs-foot col" style="margin:14px -15px 0;padding:11px 15px 14px">';
      if (opts.allowItemsMode) {
        h += '<div class="rcs-field" style="margin:0"><label for="rcs-arc-loadmode">회계 입력으로 불러올 때</label><select id="rcs-arc-loadmode" data-arc="f-loadmode">' +
          '<option value="single">① 장부 입력칸 1줄로 불러오기 (총합계)</option>' +
          '<option value="items"' + (st.dItems.length ? '' : ' disabled') + '>② 대량 입력 — 품목별 여러 줄로 불러오기 (' + st.dItems.length + '줄)</option></select></div>';
      }
      h += '<div class="rcs-frow det">' +
        '<button type="button" class="rcs-btn sm danger" data-arc="del">🗑️ 삭제</button>' +
        '<button type="button" class="rcs-btn sm" data-arc="save">💾 수정 저장</button>' +
        '<button type="button" class="rcs-btn sm" data-arc="print">🖨️ 내역서 인쇄</button>' +
        '</div>' +
        '<button type="button" class="rcs-btn primary" data-arc="load">✓ 회계 입력에 불러오기</button>' +
        '</div>';
      body.innerHTML = h;

      var itemsEl = body.querySelector('[data-arc="d-items"]');
      var amtEl = body.querySelector('[data-arc="f-amount"]');
      var sumEl = body.querySelector('[data-arc="d-sum"]');
      var cntEl = body.querySelector('.rcs-icount');
      function dRow(it, idx) {
        return '<div class="rcs-item" data-i="' + idx + '">' +
          '<input data-f="name" type="text" autocomplete="off" value="' + escHtml(it.name || '') + '" placeholder="품목명" aria-label="품목명">' +
          '<input data-f="qty" type="text" inputmode="numeric" autocomplete="off" value="' + escHtml(String(it.qty || 1)) + '" aria-label="수량">' +
          '<input data-f="unitPrice" type="text" inputmode="numeric" autocomplete="off" value="' + escHtml(fmtWon(it.unitPrice)) + '" placeholder="0" aria-label="단가">' +
          '<input data-f="amount" type="text" inputmode="numeric" autocomplete="off" value="' + escHtml(fmtWon(it.amount)) + '" placeholder="0" aria-label="합계">' +
          '<button type="button" class="rcs-idx" data-arc="d-del" data-i="' + idx + '" aria-label="품목 삭제">×</button></div>';
      }
      function dRender() {
        if (!st.dItems.length) itemsEl.innerHTML = '<div class="rcs-empty">품목이 없습니다 · [＋ 품목 추가]로 넣을 수 있습니다.</div>';
        else { var x = ''; for (var i = 0; i < st.dItems.length; i++) x += dRow(st.dItems[i], i); itemsEl.innerHTML = x; }
        if (cntEl) cntEl.textContent = String(st.dItems.length);
      }
      function dRefresh(force) {
        var s = dSum();
        if (!st.dTotalManual || force) { amtEl.value = fmtWon(s); st.dTotalManual = false; }
        if (sumEl) sumEl.textContent = fmtWon(s) || '0';
      }
      itemsEl.addEventListener('input', function (e) {
        var inp = e.target && e.target.getAttribute && e.target.getAttribute('data-f') ? e.target : null;
        if (!inp) return;
        var row = inp.parentNode;
        var idx = Number(row.getAttribute('data-i'));
        var it = st.dItems[idx];
        if (!it) return;
        var f = inp.getAttribute('data-f');
        if (f === 'name') { it.name = String(inp.value || '').trim(); return; }
        var v = dDigits(inp.value);
        if (f === 'qty') {
          it.qty = v ? Number(v) : 1;
          inp.value = v ? String(it.qty) : '';
          it.amount = Math.round((Number(it.unitPrice) || 0) * it.qty);
          var a0 = row.querySelector('[data-f="amount"]'); if (a0) a0.value = fmtWon(it.amount);
        } else if (f === 'unitPrice') {
          it.unitPrice = Number(v) || 0;
          inp.value = fmtWon(it.unitPrice);
          it.amount = Math.round(it.unitPrice * (Number(it.qty) || 1));
          var a1 = row.querySelector('[data-f="amount"]'); if (a1) a1.value = fmtWon(it.amount);
        } else if (f === 'amount') {
          it.amount = Number(v) || 0;
          inp.value = fmtWon(it.amount);
          if (it.qty > 0 && it.amount % it.qty === 0) {
            it.unitPrice = it.amount / it.qty;
            var u1 = row.querySelector('[data-f="unitPrice"]'); if (u1) u1.value = fmtWon(it.unitPrice);
          }
        }
        st.dTotalManual = false;
        dRefresh(true);
      });
      itemsEl.addEventListener('click', function (e) {
        var b = e.target && e.target.getAttribute && e.target.getAttribute('data-arc') === 'd-del' ? e.target : null;
        if (!b) return;
        var idx = Number(b.getAttribute('data-i'));
        if (idx >= 0 && idx < st.dItems.length) {
          st.dItems.splice(idx, 1);
          st.dTotalManual = false;
          dRender();
          dRefresh(true);
        }
      });
      amtEl.addEventListener('input', function () {
        var v = dDigits(this.value);
        this.value = v ? Number(v).toLocaleString('ko-KR') : '';
        st.dTotalManual = true;
      });
      dRender();
      dRefresh(true);
      if (r.amount) { amtEl.value = fmtWon(r.amount); st.dTotalManual = true; }
      archiveUpdateSyncUi();
    }

    function readDetail() {
      var r = st.cur;
      var date = String((body.querySelector('[data-arc="f-date"]') || {}).value || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) date = r.date || todayStr();
      var amount = Number(dDigits((body.querySelector('[data-arc="f-amount"]') || {}).value)) || 0;
      if (!amount && st.dItems.length) { for (var i = 0; i < st.dItems.length; i++) amount += Number(st.dItems[i].amount) || 0; }
      var merchant = String((body.querySelector('[data-arc="f-merchant"]') || {}).value || '').trim();
      var category = String((body.querySelector('[data-arc="f-cat"]') || {}).value || '');
      var method = String((body.querySelector('[data-arc="f-method"]') || {}).value || '');
      var modeEl = body.querySelector('[data-arc="f-loadmode"]');
      return {
        values: {
          date: date, amount: amount, merchant: merchant, category: category, method: method,
          items: st.dItems, image: r.image || null, rawText: r.rawText || '', lines: r.lines || [], source: r.source || 'archive'
        },
        mode: modeEl ? String(modeEl.value || 'single') : 'single'
      };
    }
    function saveDetail(rec) {
      archivePut(rec).then(function () {
        for (var i = 0; i < st.all.length; i++) if (st.all[i].id === rec.id) { st.all[i] = rec; break; }
        st.cur = rec;
        paintDetail();
        archiveSyncSoon();
        rcsToast('💾 수정 내용을 저장했습니다');
      }).catch(function () { rcsToast('저장하지 못했습니다 · 저장 공간을 확인해 주세요'); });
    }

    function action(a, t) {
      if (a === 'status') { st.status = t.getAttribute('data-v') || ''; paintList(); return; }
      if (a === 'clear') { st.q = ''; st.month = ''; st.status = ''; renderList(); return; }
      if (a === 'open') { var rec = findById(t.getAttribute('data-id')); if (rec) openDetail(rec); return; }
      if (a === 'json') { doBackup(); return; }
      if (a === 'restore') { var rf = body.querySelector('[data-arc="restorefile"]'); if (rf) rf.click(); return; }
      if (a === 'csv') { doCsv(); return; }
      if (a === 'back') { renderList(); return; }
      if (!st.cur) return;
      if (a === 'd-add') {
        st.dItems.push({ name: '', qty: 1, unitPrice: 0, amount: 0 });
        st.dTotalManual = false;
        paintDetail();
        try { var rows = body.querySelectorAll('[data-arc="d-items"] .rcs-item'); var last = rows[rows.length - 1]; if (last) last.querySelector('[data-f="name"]').focus(); } catch (e) {}
        return;
      }
      if (a === 'save') {
        var rd = readDetail();
        var rec1 = recordFromValues(rd.values, st.cur.app, st.cur.status, st.cur);
        saveDetail(rec1);
        return;
      }
      if (a === 'print') { printArchiveRecord(st.cur); return; }
      if (a === 'del') {
        var cur = st.cur;
        showChoice({
          title: '영수증 내역서를 삭제할까요?',
          msg: (cur.merchant || '(상호 없음)') + ' · ' + (fmtWon(cur.amount) || '0') + '원\n삭제하면 되돌릴 수 없습니다.',
          buttons: [{ value: 'del', label: '🗑️ 삭제', danger: true, primary: true }, { value: 'back', label: '취소' }]
        }, function (v) {
          if (v !== 'del') return;
          /* 삭제 tombstone(deletedAt) 을 남겨 다른 기기에서도 지워지고 되살아나지 않게 */
          var tomb = tombstoneOf(cur, archiveUserName());
          archivePut(tomb).then(function () {
            st.all = st.all.filter(function (x) { return x.id !== cur.id; });
            setCachedCount(st.all.length);
            updateBadgesDom(st.all.length);
            st.cur = null;
            renderList();
            archiveSyncSoon();
            rcsToast('🗑️ 내역서를 삭제했습니다');
          }).catch(function () { rcsToast('삭제하지 못했습니다'); });
        });
        return;
      }
      if (a === 'load') {
        var rr = readDetail();
        if (!rr.values.amount && !rr.values.items.length && !rr.values.merchant) { rcsToast('불러올 내용이 없습니다'); return; }
        var rec2 = recordFromValues(rr.values, st.cur.app, 'applied', st.cur);
        var mode = rr.mode;
        archivePut(rec2).then(function () {
          for (var i = 0; i < st.all.length; i++) if (st.all[i].id === rec2.id) { st.all[i] = rec2; break; }
          updateBadgesDom(st.all.length);
          archiveSyncSoon();
        }).catch(function () {});
        close();
        var res = {
          date: rec2.date, amount: rec2.amount, merchant: rec2.merchant,
          items: rec2.items, itemsText: rec2.itemsText,
          category: rec2.category, method: rec2.method,
          target: '', mode: mode === 'items' ? 'items' : 'total',
          image: rec2.image || null, source: rec2.source || 'archive',
          rawText: rec2.rawText || '', lines: rec2.lines || [],
          archiveId: rec2.id, archiveLoadMode: mode === 'items' ? 'items' : 'single'
        };
        if (typeof onLoad === 'function') onLoad(res);
        return;
      }
    }
    body.addEventListener('click', function (e) {
      var t = e.target && e.target.closest ? e.target.closest('[data-arc]') : null;
      if (!t || !body.contains(t)) return;
      action(t.getAttribute('data-arc'), t);
    });

    load();
  }

  /* ══════════════════════════════════════════════════════════════════
     13.7 🧾 영수증 확인 팝업 · 크게 보기 라이트박스 (v1.4.0 · 2026-12-25)
     ══════════════════════════════════════════════════════════════════ */
  var LINK_KEY = 'deoksin_receipt_entry_links_v1';
  var ESC_STACK = [];
  function pushEsc(fn) { ESC_STACK.push(fn); }
  function popEsc(fn) {
    for (var i = ESC_STACK.length - 1; i >= 0; i--) { if (ESC_STACK[i] === fn) { ESC_STACK.splice(i, 1); break; } }
  }
  try {
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || !ESC_STACK.length) return;
      e.stopPropagation(); e.preventDefault();
      var top = ESC_STACK[ESC_STACK.length - 1];
      if (typeof top === 'function') top();
    }, true);
  } catch (e0) {}

  /* 장부 기록 id ↔ 보관함 내역서 id (이 기기 지도 · 서버 스키마를 건드리지 않는 선택 필드) */
  function archiveLinkMap() {
    try { var m = JSON.parse(global.localStorage.getItem(LINK_KEY) || '{}'); return m && typeof m === 'object' ? m : {}; } catch (e) { return {}; }
  }
  function archiveLinkKey(app, entryId) { return String(app || 'root') + ':' + String(entryId || ''); }
  function archiveLinkGet(app, entryId) {
    if (!entryId) return '';
    var m = archiveLinkMap();
    return String(m[archiveLinkKey(app, entryId)] || '');
  }
  function archiveLinkSet(app, entryId, archiveId) {
    if (!entryId) return;
    var m = archiveLinkMap();
    var k = archiveLinkKey(app, entryId);
    if (archiveId) m[k] = String(archiveId); else delete m[k];
    var keys = Object.keys(m);
    if (keys.length > 600) { for (var i = 0; i < keys.length - 500; i++) delete m[keys[i]]; }
    try { global.localStorage.setItem(LINK_KEY, JSON.stringify(m)); } catch (e) {}
  }
  function archiveLinkRemove(app, entryId) { archiveLinkSet(app, entryId, null); }

  function normMatchTxt(s) {
    return String(s == null ? '' : s).replace(/\s+/g, '').replace(/[·,.\/\-()\[\]（）]/g, '').toLowerCase();
  }
  function memoTokenHit(merchant, memoN) {
    if (!merchant || !memoN) return 0;
    var toks = String(merchant).split(/[\s·,.\/\-()\[\]（）]+/);
    var hit = 0, seen = {};
    for (var i = 0; i < toks.length; i++) {
      var t = normMatchTxt(toks[i]);
      if (t.length < 2 || seen[t]) continue;
      seen[t] = 1;
      if (memoN.indexOf(t) >= 0) hit++;
    }
    return hit;
  }
  /**
   * 장부 기록과 보관함 내역서를 잇는 후보 목록 (첫 번째가 대표).
   * q: { archiveId, entryId, app, date, amount, memo }
   *   1) 명시적 archiveId / 이 기기의 entryId↔archiveId 지도
   *   2) 같은 날짜 + 같은 금액 → 적요(상호명) 토큰 일치 · 같은 앱 · 최근 수정 순
   */
  function matchArchiveList(all, q) {
    q = q || {};
    var live = [];
    for (var i = 0; i < (all || []).length; i++) { var it = all[i]; if (it && !it.deletedAt && !it._del) live.push(it); }
    var byId = {};
    for (var j = 0; j < live.length; j++) byId[live[j].id] = live[j];
    var explicit = null;
    var qid = q.archiveId || (q.entryId ? archiveLinkGet(q.app, q.entryId) : '');
    if (qid && byId[qid]) explicit = byId[qid];
    var d = String(q.date || '').slice(0, 10);
    var amt = Math.abs(Math.round(Number(q.amount) || 0));
    var memoN = normMatchTxt(q.memo || '');
    var cands = [];
    if (d && amt) {
      for (var k = 0; k < live.length; k++) {
        var r = live[k];
        if (String(r.date || '').slice(0, 10) !== d) continue;
        if (Math.abs(Math.round(Number(r.amount) || 0)) !== amt) continue;
        cands.push(r);
      }
    }
    function sc(r) {
      var sameApp = (q.app && r.app === q.app) ? 1 : 0;
      return memoTokenHit(r.merchant || '', memoN) * 10 + sameApp * 3;
    }
    cands.sort(function (a, b) { return (sc(b) - sc(a)) || ((Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0)); });
    var out = [];
    if (explicit) out.push(explicit);
    for (var n = 0; n < cands.length; n++) { if (!explicit || cands[n].id !== explicit.id) out.push(cands[n]); }
    return out;
  }
  function fmtDateDot(d) {
    var p = String(d || '').split('-');
    if (p.length < 3) return String(d || '-');
    return p[0] + '. ' + Number(p[1]) + '. ' + Number(p[2]) + '.';
  }
  function authorTextOf(r) {
    var c = String((r && r.createdBy) || '').trim(), u = String((r && r.updatedBy) || '').trim();
    if (!c && !u) return '알 수 없음';
    if (c && u && u !== c) return c + ' (수정 ' + u + ')';
    return c || u;
  }
  function viewerSyncText() {
    var t = '';
    try { t = archiveSyncStatusText(); } catch (e) {}
    return t || '이 기기에 저장';
  }

  /**
   * 🧾 영수증 확인 팝업 — 장부에 첨부된 영수증 사진을 누르면 보관함 내역서와 함께 보여줍니다.
   * opts: { app, entryId, archiveId, date, amount, memo, category, method, image, accent, categories,
   *         allowItemsMode, onEdit, onOpenArchive, onLoad }
   */
  function openReceiptViewer(opts) {
    opts = opts || {};
    injectStyle(opts.accent);
    archiveAutoConfigure();
    var app = opts.app || 'generic';
    var root = document.createElement('div');
    root.className = 'rcs-mask top';
    root.id = 'rcs-pv';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', '영수증 확인');
    root.innerHTML = '<div class="rcs-sheet rcs-pv-sheet">' +
      '<div class="rcs-head"><b data-pv="title">🧾 영수증 확인</b><span class="rcs-arc-sync" data-arc="sync" style="display:none"></span><button type="button" class="rcs-x" data-pv="close">닫기</button></div>' +
      '<div class="rcs-body" data-pv="body"></div>' +
      '<div class="rcs-foot col" data-pv="foot"></div>' +
      '</div>';
    var prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.body.appendChild(root);
    var body = root.querySelector('[data-pv="body"]');
    var foot = root.querySelector('[data-pv="foot"]');
    var titleEl = root.querySelector('[data-pv="title"]');
    var st = { matches: [], idx: 0, closed: false, rec: null, imgSrc: '' };

    function escFn() { close(); }
    function close() {
      if (st.closed) return;
      st.closed = true;
      popEsc(escFn);
      if (root.parentNode) root.parentNode.removeChild(root);
      document.body.style.overflow = prevOverflow || '';
    }
    function photoHtml(src) {
      return '<button type="button" class="rcs-pv-photo" data-pv="zoom" aria-label="영수증 사진 크게 보기">' +
        '<img src="' + src + '" alt="영수증 사진">' +
        '<span class="rcs-pv-zoom">🔍 눌러서 크게 보기</span></button>';
    }
    function explicitIdNow() {
      var qid = opts.archiveId || (opts.entryId ? archiveLinkGet(app, opts.entryId) : '');
      if (!qid) return '';
      for (var i = 0; i < st.matches.length; i++) if (st.matches[i].id === qid) return qid;
      return '';
    }
    function paint() {
      var rec = st.matches[st.idx] || null;
      st.rec = rec;
      var imgSrc = (rec && rec.image && rec.image.dataUrl) || opts.image || '';
      st.imgSrc = imgSrc;
      if (!rec) {
        titleEl.textContent = '🧾 영수증 사진';
        var h0 = '';
        if (imgSrc) h0 += photoHtml(imgSrc);
        else h0 += '<div class="rcs-arc-empty" style="padding:16px">📷 첨부된 영수증 사진이 없습니다</div>';
        h0 += '<div class="rcs-pv-note"><b>보관함에 연결된 내역서가 없어요.</b>사진만 첨부된 기록입니다. 사진을 눌러 크게 확대해 볼 수 있어요.</div>';
        var meta = [];
        if (opts.date) meta.push('거래일 ' + escHtml(fmtDateDot(opts.date)));
        if (Number(opts.amount)) meta.push((fmtWon(Math.abs(Number(opts.amount))) || '0') + '원');
        if (opts.category) meta.push(escHtml(opts.category));
        if (opts.memo) meta.push(escHtml(String(opts.memo).slice(0, 40)));
        if (meta.length) h0 += '<div class="rcs-pv-meta">장부 기록 · ' + meta.join(' · ') + '</div>';
        body.innerHTML = h0;
        foot.innerHTML = '<div class="rcs-frow">' +
          '<button type="button" class="rcs-btn" data-pv="archive">📚 보관함 열기</button>' +
          '<button type="button" class="rcs-btn primary" data-pv="close">닫기</button></div>';
        return;
      }
      titleEl.textContent = '🧾 영수증 확인';
      var sc = rec.status === 'applied' ? 'applied' : 'draft';
      var items = normItemsArr(rec.items || []);
      var sum = 0;
      for (var i = 0; i < items.length; i++) sum += Number(items[i].amount) || 0;
      var exId = explicitIdNow();
      var h = '';
      h += '<div class="rcs-pv-top"><span class="rcs-arc-st ' + sc + '">' + (STATUS_LABEL[sc] || '') + '</span>' +
           '<span class="rcs-pv-link">' + (exId && exId === rec.id ? '🔗 연결된 보관함 내역서' : '같은 날짜·금액의 보관함 내역서') + '</span></div>';
      if (st.matches.length > 1) {
        h += '<div class="rcs-pv-alts"><span>같은 날짜·금액 내역서 ' + st.matches.length + '건</span>';
        for (var a = 0; a < st.matches.length; a++) {
          var mr = st.matches[a];
          h += '<button type="button" class="rcs-pv-alt' + (a === st.idx ? ' on' : '') + '" data-pv="alt" data-i="' + a + '">' + escHtml(mr.merchant || '(상호 없음)') + '</button>';
        }
        h += '</div>';
      }
      if (imgSrc) h += photoHtml(imgSrc);
      else h += '<div class="rcs-arc-empty" style="padding:14px">📷 첨부된 영수증 사진이 없습니다</div>';
      h += '<div class="rcs-pv-tiles">' +
        '<div class="rcs-pv-tile"><span>거래일</span><b>' + escHtml(fmtDateDot(rec.date)) + '</b></div>' +
        '<div class="rcs-pv-tile total"><span>총합계</span><b>' + (fmtWon(rec.amount) || '0') + '원</b></div>' +
        '<div class="rcs-pv-tile wide"><span>매장 (상호명)</span><b>' + escHtml(rec.merchant || '(상호 없음)') + '</b></div>' +
        '<div class="rcs-pv-tile"><span>결제수단</span><b>' + escHtml(rec.method || '-') + '</b></div>' +
        '<div class="rcs-pv-tile"><span>항목</span><b>' + escHtml(rec.category || '-') + '</b></div>' +
        '<div class="rcs-pv-tile"><span>작성자</span><b>' + escHtml(authorTextOf(rec)) + '</b></div>' +
        '<div class="rcs-pv-tile"><span>동기화 상태</span><b>' + escHtml(viewerSyncText()) + '</b></div>' +
        '</div>';
      h += '<div class="rcs-pv-itbox"><div class="rcs-pv-ithead"><span>🧾 품목 내역 ' + items.length + '개</span><small>수량 × 단가 → 합계</small></div>';
      if (items.length) {
        h += '<table class="rcs-pv-tbl"><thead><tr><th>품목명</th><th>수량</th><th>단가</th><th>합계</th></tr></thead><tbody>';
        for (var t = 0; t < items.length; t++) {
          var it = items[t];
          h += '<tr><td class="nm">' + escHtml(it.name || '') + '</td><td class="c">' + (Number(it.qty) || 1) + '</td>' +
               '<td class="r">' + (fmtWon(it.unitPrice) || '0') + '</td><td class="r">' + (fmtWon(it.amount) || '0') + '</td></tr>';
        }
        h += '</tbody><tfoot><tr><td colspan="3">품목 합계</td><td class="r">' + (fmtWon(sum) || '0') + '원</td></tr></tfoot></table>';
      } else {
        h += '<div class="rcs-empty" style="border-top:0">품목 내역이 저장되어 있지 않아요.</div>';
      }
      h += '</div>';
      h += '<div class="rcs-pv-meta">보관함 저장 ' + escHtml(fmtDateTime(rec.savedAt)) +
           (rec.updatedAt && rec.updatedAt !== rec.savedAt ? ' · 고친 때 ' + escHtml(fmtDateTime(rec.updatedAt)) : '') + '</div>';
      body.innerHTML = h;
      foot.innerHTML = '<div class="rcs-frow">' +
        '<button type="button" class="rcs-btn" data-pv="edit">✏️ 내역서 수정</button>' +
        '<button type="button" class="rcs-btn" data-pv="print">🖨️ 인쇄</button></div>' +
        '<button type="button" class="rcs-btn primary" data-pv="close">닫기</button>';
    }
    function editFromViewer(rec) {
      close();
      var o = { app: app, categories: opts.categories || [], accent: opts.accent, openId: rec.id, allowItemsMode: !!opts.allowItemsMode };
      if (typeof opts.onEdit === 'function') { try { opts.onEdit(rec, o); return; } catch (e) {} }
      openArchive(o, opts.onLoad);
    }
    function openArchiveFromViewer() {
      close();
      if (typeof opts.onOpenArchive === 'function') { try { opts.onOpenArchive(); return; } catch (e) {} }
      openArchive({ app: app, categories: opts.categories || [], accent: opts.accent, allowItemsMode: !!opts.allowItemsMode }, opts.onLoad);
    }
    root.addEventListener('click', function (e) {
      if (e.target === root) { close(); return; }
      var t = e.target && e.target.closest ? e.target.closest('[data-pv]') : null;
      if (!t) return;
      var a = t.getAttribute('data-pv');
      if (a === 'close') { close(); return; }
      if (a === 'zoom') {
        openLightbox(st.imgSrc, st.rec ? ((st.rec.merchant || '영수증') + ' · ' + fmtDateDot(st.rec.date)) : (opts.date ? fmtDateDot(opts.date) + ' 영수증 사진' : '영수증 사진'));
        return;
      }
      if (a === 'alt') { st.idx = Number(t.getAttribute('data-i')) || 0; paint(); try { root.querySelector('.rcs-sheet').scrollTop = 0; } catch (e2) {} return; }
      if (a === 'edit' && st.rec) { editFromViewer(st.rec); return; }
      if (a === 'print' && st.rec) { printArchiveRecord(st.rec); return; }
      if (a === 'archive') { openArchiveFromViewer(); return; }
    });

    pushEsc(escFn);
    body.innerHTML = '<div class="rcs-arc-empty"><div class="rcs-spin" style="margin:0 auto 10px;border-color:rgba(20,60,45,.18);border-top-color:' + ACCENT + '"></div>영수증을 확인하는 중…</div>';
    foot.innerHTML = '<button type="button" class="rcs-btn primary" data-pv="close">닫기</button>';
    archiveAll().then(function (list) {
      if (st.closed) return;
      st.matches = matchArchiveList(list, { archiveId: opts.archiveId, entryId: opts.entryId, app: app, date: opts.date, amount: opts.amount, memo: opts.memo });
      st.idx = 0;
      paint();
      try { archiveUpdateSyncUi(); } catch (e3) {}
      /* 다른 기기·담당자가 바꾼 내역서가 있으면 조용히 받아 둡니다 */
      if (SYNC.cfg && archiveLoggedIn()) archiveSyncTick('viewer');
    }).catch(function () {
      if (st.closed) return;
      st.matches = []; st.idx = 0; paint();
    });
  }

  /** 영수증 사진 전체 화면 크게 보기 — 핀치·휠·버튼 확대, 끌어서 이동, 두 번 탭 원래 크기. */
  function openLightbox(src, caption) {
    if (!src) return;
    injectStyle();
    var lb = document.createElement('div');
    lb.className = 'rcs-lb';
    lb.id = 'rcs-lightbox';
    lb.setAttribute('role', 'dialog');
    lb.setAttribute('aria-modal', 'true');
    lb.setAttribute('aria-label', '영수증 사진 크게 보기');
    lb.innerHTML = '<div class="rcs-lb-bar"><b>' + escHtml(caption || '영수증 사진') + '</b><button type="button" class="rcs-lb-x" data-lb="close">닫기</button></div>' +
      '<div class="rcs-lb-stage" data-lb="stage"><img data-lb="img" src="' + src + '" alt="영수증 사진 크게 보기" draggable="false"></div>' +
      '<div class="rcs-lb-tools"><button type="button" data-lb="out">− 축소</button><button type="button" data-lb="in">＋ 확대</button><button type="button" data-lb="reset">100%</button></div>' +
      '<div class="rcs-lb-hint">두 손가락·휠·버튼으로 확대 · 끌어서 이동 · 두 번 탭 원래 크기</div>';
    document.body.appendChild(lb);
    var stage = lb.querySelector('[data-lb="stage"]');
    var img = lb.querySelector('[data-lb="img"]');
    var sc = 1, tx = 0, ty = 0, MIN = 1, MAX = 6;
    var pointers = {}, startDist = 1, startSc = 1, startMid = null, startTx = 0, startTy = 0;
    var downPos = null, downTime = 0, moved = false, downOnImg = false, lastTap = 0, closed = false;
    function clamp() {
      var sw = stage.clientWidth || 1, sh = stage.clientHeight || 1;
      var iw = img.clientWidth || sw, ih = img.clientHeight || sh;
      var mx = Math.max(0, (iw * sc - sw) / 2);
      var my = Math.max(0, (ih * sc - sh) / 2);
      tx = Math.max(-mx, Math.min(mx, tx));
      ty = Math.max(-my, Math.min(my, ty));
    }
    function apply() {
      clamp();
      img.style.transform = 'translate(' + tx.toFixed(2) + 'px,' + ty.toFixed(2) + 'px) scale(' + sc.toFixed(3) + ')';
    }
    function setScale(ns, cx, cy) {
      ns = Math.max(MIN, Math.min(MAX, ns));
      var k = ns / sc;
      tx = tx * k + (cx || 0) * (1 - k);
      ty = ty * k + (cy || 0) * (1 - k);
      sc = ns;
      if (sc <= 1.001) { sc = 1; tx = 0; ty = 0; }
      apply();
    }
    function close() {
      if (closed) return;
      closed = true;
      popEsc(escFn);
      if (lb.parentNode) lb.parentNode.removeChild(lb);
    }
    function escFn() { close(); }
    pushEsc(escFn);
    lb.addEventListener('click', function (e) {
      var t = e.target && e.target.closest ? e.target.closest('[data-lb]') : null;
      if (!t) return;
      var a = t.getAttribute('data-lb');
      if (a === 'close') close();
      else if (a === 'in') setScale(sc * 1.4, 0, 0);
      else if (a === 'out') setScale(sc / 1.4, 0, 0);
      else if (a === 'reset') { sc = 1; tx = 0; ty = 0; apply(); }
    });
    stage.addEventListener('wheel', function (e) {
      e.preventDefault();
      var r = stage.getBoundingClientRect();
      var cx = e.clientX - (r.left + r.width / 2), cy = e.clientY - (r.top + r.height / 2);
      setScale(sc * (e.deltaY < 0 ? 1.2 : 1 / 1.2), cx, cy);
    }, { passive: false });
    stage.addEventListener('pointerdown', function (e) {
      try { stage.setPointerCapture(e.pointerId); } catch (er) {}
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      var ids = Object.keys(pointers);
      if (ids.length === 1) {
        downPos = { x: e.clientX, y: e.clientY }; downTime = Date.now(); moved = false;
        downOnImg = (e.target === img);
        startTx = tx; startTy = ty;
      } else if (ids.length === 2) {
        var p1 = pointers[ids[0]], p2 = pointers[ids[1]];
        startDist = Math.hypot(p1.x - p2.x, p1.y - p2.y) || 1;
        startSc = sc; startTx = tx; startTy = ty;
        startMid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
        moved = true;
      }
    });
    stage.addEventListener('pointermove', function (e) {
      if (!pointers[e.pointerId]) return;
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      var ids = Object.keys(pointers);
      if (ids.length === 1) {
        if (!downPos) return;
        var dx = e.clientX - downPos.x, dy = e.clientY - downPos.y;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;
        if (sc > 1.001 && moved) { tx = startTx + dx; ty = startTy + dy; apply(); }
      } else if (ids.length >= 2 && startMid) {
        var p1 = pointers[ids[0]], p2 = pointers[ids[1]];
        var d = Math.hypot(p1.x - p2.x, p1.y - p2.y) || 1;
        var mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
        var ns = Math.max(MIN, Math.min(MAX, startSc * d / startDist));
        sc = ns;
        if (sc <= 1.001) { sc = 1; tx = 0; ty = 0; }
        else { tx = startTx + (mid.x - startMid.x); ty = startTy + (mid.y - startMid.y); }
        apply();
      }
    });
    function endPointer(e) {
      if (!pointers[e.pointerId]) return;
      var n = Object.keys(pointers).length;
      delete pointers[e.pointerId];
      try { stage.releasePointerCapture(e.pointerId); } catch (er) {}
      if (n === 1 && e.type !== 'pointercancel') {
        var dt = Date.now() - downTime;
        if (!moved && dt < 350) {
          if (downOnImg) {
            var now = Date.now();
            if (now - lastTap < 340) {
              var r = stage.getBoundingClientRect();
              var cx = e.clientX - (r.left + r.width / 2), cy = e.clientY - (r.top + r.height / 2);
              if (sc > 1.05) { sc = 1; tx = 0; ty = 0; apply(); }
              else setScale(2.6, cx, cy);
              lastTap = 0;
            } else lastTap = now;
          } else if (sc <= 1.001) {
            close();
          }
        }
      }
      if (Object.keys(pointers).length === 1) {
        var rest = pointers[Object.keys(pointers)[0]];
        downPos = { x: rest.x, y: rest.y }; startTx = tx; startTy = ty; downTime = Date.now(); moved = true;
      } else {
        downPos = null;
      }
    }
    stage.addEventListener('pointerup', endPointer);
    stage.addEventListener('pointercancel', endPointer);
    img.addEventListener('dragstart', function (e) { e.preventDefault(); });
    img.addEventListener('load', function () { apply(); });
    if (img.complete) apply();
  }

  /* ══════════════════════════════════════════════════════════════════
     14. 공개 API
     ══════════════════════════════════════════════════════════════════ */

  /**
   * 영수증 촬영 → OCR → 확인·수정 → cb(결과 | null)
   * 결과: { date, amount, merchant, itemsText, items, category, method, target, image:{dataUrl,w,h}, source }
   * @param {object} [opts]  { app:'edu'|'root', categories:[...], defaultCategory, targets:[{value,label}], targetDefault, targetLabel, accent }
   * @param {function} cb
   */
  function scan(opts, cb) {
    if (typeof opts === 'function') { cb = opts; opts = {}; }
    opts = opts || {};
    cb = cb || function () {};
    if (hasNative()) { scanNative(opts, cb); return; }
    openCam(opts, cb);
  }

  global.ReceiptScan = {
    version: VERSION,
    scan: scan,
    openArchive: openArchive,
    /* 🧾 영수증 확인 팝업 · 장부↔보관함 연결 (v1.4.0) */
    openReceiptViewer: openReceiptViewer,
    openLightbox: openLightbox,
    archiveLinkSet: archiveLinkSet,
    archiveLinkGet: archiveLinkGet,
    archiveLinkRemove: archiveLinkRemove,
    matchArchiveList: matchArchiveList,
    archiveList: archiveAll,
    archiveCount: refreshBadges,
    cachedCount: cachedCount,
    refreshBadges: refreshBadges,
    /* ☁️ 보관함 구글 시트 동기화 (v1.3.0) */
    configureArchiveSync: archiveConfigureSync,
    archiveSyncSoon: archiveSyncSoon,
    archiveSyncTick: archiveSyncTick,
    archiveSyncReset: archiveSyncReset,
    archiveSyncStatus: archiveSyncStatus,
    archivePullCursor: archivePullCursor,
    archiveApplyRows: archiveApplyRows,
    archivePullAll: archivePullAll,
    archiveTombstoneOf: tombstoneOf,
    parseReceipt: parseReceipt,
    pickCategory: pickCategory,
    shrinkCanvasToDataUrl: shrinkCanvasToDataUrl,
    prepForOcr: prepForOcr,
    hasNative: hasNative,
    nativeBridgeName: function () {
      var names = ['ChurchLedger', 'DeoksinEdu', 'DeoksinPortal', 'DeoksinBible'];
      for (var i = 0; i < names.length; i++) {
        try { if (global[names[i]] && typeof global[names[i]].scanReceipt === 'function') return names[i]; } catch (e) {}
      }
      return '';
    },
    /* 시험용 */
    __debug: {
      amountsIn: amountsIn,
      pickTotal: pickTotal,
      pickDate: pickDate,
      pickMerchant: pickMerchant,
      extractItems: extractItems,
      pickMethod: pickMethod,
      matchCatKeys: matchCatKeys,
      parseDateText: parseDateText,
      buildArchivePrintHtml: buildArchivePrintHtml,
      recordFromValues: recordFromValues,
      matchArchiveList: matchArchiveList,
      memoTokenHit: memoTokenHit,
      splitChunks: archiveSplitChunks,
      sanitizeRecord: archiveSanitizeRecord,
      groupRows: groupArcRows,
      syncStatus: archiveSyncStatus,
      assetBase: function () { return SCRIPT_BASE; }
    }
  };

  /* 스타일은 앱이 뜨자마자 넣어 둔다(건수 배지·보관함 버튼 모양) · 처음 열리면 건수 배지 갱신 */
  try {
    if (document.head) injectStyle();
  } catch (e) {}
  try {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { refreshBadges(); archiveAutoConfigure(); });
    else setTimeout(function () { refreshBadges(); archiveAutoConfigure(); }, 0);
  } catch (e) {}
})(window);
