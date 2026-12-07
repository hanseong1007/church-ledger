/* 덕신교회 주보 · 말씀 서비스워커
   · 주보는 교회 안에서도 전파가 약합니다. 한 번 열어 두면 오프라인에서도 보이게 합니다.
   · 화면 파일은 '네트워크 먼저'(새 주보가 바로 보이게), 실패하면 저장된 사본. */
var CACHE = 'djubo-v5';
var FILES = [
  './', 'index.html', 'style.css', 'app.js', 'shorts.js', 'autoclip.js', 'yt.js', 'ocr.js', 'data.js', 'manifest.json',
  'icons/icon-192.png', 'icons/icon-512.png',
  'photos/2026-12-06-p1.jpg', 'photos/2026-12-06-p2.jpg', 'photos/2026-12-06-p4.jpg'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return c.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); })).catch(function () {});
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) {
      return k.indexOf('djubo-') === 0 && k !== CACHE;
    }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;
  e.respondWith(
    fetch(req).then(function (res) {
      if (res && res.ok) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
      }
      return res;
    }).catch(function () {
      return caches.match(req).then(function (hit) {
        return hit || caches.match('index.html');
      });
    })
  );
});
