/* ============================================================================
   config.js — 배포할 때 채우는 값
   ========================================================================== */
var SYNC_URL = 'https://script.google.com/macros/s/AKfycbyBm3PWDXhzyo7c1GVCmSWyFgwBP7-l7R-rc3ZNQosnAPrlMXaeRYWAW0PAa2F9zmSl/exec';

/* 시험할 때만 ?sync=주소 로 바꿔 쓴다.
   단, 내 컴퓨터(localhost)에서 열었을 때만 — 공유 링크(?share=…)에 붙은 남의 서버
   주소로 접속 정보가 새지 않게 하기 위해서다. */
(function () {
  try {
    var q = new URLSearchParams(location.search).get('sync');
    var local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    if (q && local) { localStorage.setItem('ba.sync', q); SYNC_URL = q; return; }
    if (SYNC_URL) return;
    var saved = localStorage.getItem('ba.sync');
    if (saved) SYNC_URL = saved;
  } catch (e) {}
})();

var APP_ID = 'bible-app';
var APP_VERSION = '1.0.4';
