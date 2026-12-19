/* 덕신교회 찬양 앱 — 오프라인에서도 열리게 하는 서비스 워커
   화면(HTML)·스크립트는 바뀌면 바로 새것을 쓰도록 '네트워크 먼저',
   라이브러리·아이콘은 한 번 받으면 캐시에서 바로 씁니다. */
var CACHE = 'worship-v1.2.1';
var CORE = [
  './', './index.html', './css/app.css',
  './js/chords.js', './js/ai.js', './js/lyrics.js', './js/score.js', './js/scorecore.js', './js/scoreppt.js', './js/pptx.js', './js/pptx-base.js', './js/app.js',
  './img/score-bg-sunset.jpg', './img/score-bg-dawn.jpg', './img/score-bg-chapel.jpg', './img/score-bg-night.jpg',
  './lib/jszip.min.js', './lib/pdf.min.js', './lib/pdf.worker.min.js', './manifest.json',
  './icons/icon-192.png', './icons/icon-512.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return Promise.all(CORE.map(function (u) { return c.add(new Request(u, { cache: 'reload' })).catch(function () {}); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('worship-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;

  var isCode = /\.(html|js|css|json)$/i.test(url.pathname) || url.pathname.endsWith('/');
  if (isCode) {
    e.respondWith(fetch(req).then(function (r) {
      var copy = r.clone();
      caches.open(CACHE).then(function (c) { c.put(req, copy); });
      return r;
    }).catch(function () {
      return caches.match(req).then(function (m) { return m || caches.match('./index.html'); });
    }));
    return;
  }
  e.respondWith(caches.match(req).then(function (m) {
    return m || fetch(req).then(function (r) {
      var copy = r.clone();
      caches.open(CACHE).then(function (c) { c.put(req, copy); });
      return r;
    });
  }));
});
