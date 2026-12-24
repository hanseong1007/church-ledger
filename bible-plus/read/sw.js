/* 성경통독 서비스워커 — 화면은 네트워크 먼저(실패하면 캐시),
   본문 팩(text/…/책.bin)은 한 번 받으면 바뀌지 않으므로 캐시 먼저 */
var CACHE = 'bible-plus-read-v8';
var TEXT_CACHE = 'bible-plus-text-v2';
var FILES = ['./', 'index.html', 'style.css', 'canon.js', 'lunar.js', 'plans.js', 'store.js', 'app.js', 'talk.js', 'talk.css', 'manifest.json', 'icons/icon-192.png', 'icons/icon-512.png',
  /* 본문 해설(3줄 요약·절 해설)과 사전 — 오프라인에서도 열리게 함께 받아 둔다 */
  '../study/study.css', '../study/comment.js', '../study/data-dict.js', '../study/data-comment.js'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES).catch(function () {}); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    /* 내 캐시(통독 화면 bible-plus-read-… · 본문 팩 bible-plus-text-…)만 지운다 — 껍데기·노트 캐시는 그대로 둔다 */
    return Promise.all(keys.filter(function (k) {
      return (k.indexOf('bible-plus-read-') === 0 && k !== CACHE) || (k.indexOf('bible-plus-text-') === 0 && k !== TEXT_CACHE);
    }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.hostname.indexOf('script.google.com') >= 0 || url.hostname.indexOf('googleusercontent.com') >= 0) return;
  /* 성경 음성(대한성서공회·성경플랫폼 서명 MP3)은 캐시하지 않고 브라우저에 맡긴다 */
  if (url.hostname.indexOf('bskorea.or.kr') >= 0) return;
  if (url.hostname.indexOf('cloudfront.net') >= 0) return;
  /* 66권 분할 본문 팩 — 캐시 먼저 (없으면 받아서 저장) */
  if (url.pathname.indexOf('/bible/text/') >= 0 || /\/text\/[A-Z0-9]{3,4}\/[A-Z0-9]{3}\.bin$/.test(url.pathname)) {
    e.respondWith(caches.match(e.request).then(function (hit) {
      if (hit) return hit;
      return fetch(e.request).then(function (res) {
        if (res && res.ok) { var copy = res.clone(); caches.open(TEXT_CACHE).then(function (c) { c.put(e.request, copy).catch(function () {}); }); }
        return res;
      });
    }));
    return;
  }
  e.respondWith(
    fetch(e.request).then(function (res) {
      var copy = res.clone();
      caches.open(CACHE).then(function (c) { c.put(e.request, copy).catch(function () {}); });
      return res;
    }).catch(function () { return caches.match(e.request).then(function (r) { return r || caches.match('index.html'); }); })
  );
});
