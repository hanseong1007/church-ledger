/* 3040챌린지 서비스워커
   · 화면 파일은 '네트워크 먼저' — 새 기도문이 바로 보이게
   · 사진은 '저장된 것 먼저' — 한 번 본 사진은 오프라인에서도 */
var CACHE = 'prayer365-v11';
var CORE = [
  './', 'index.html', 'style.css', 'app.js', 'auth.js', 'sync.js', 'notify.js',
  'vendor/xlsx.full.min.js', 'vendor/jszip.min.js', 'data/books.js', 'manifest.json',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return c.addAll(CORE.map(function (f) { return new Request(f, { cache: 'reload' }); })).catch(function () { });
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) {
      return k.indexOf('prayer365-') === 0 && k !== CACHE;
    }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;

  var isImage = /\.(png|jpe?g|webp|svg|gif)$/i.test(url.pathname) || req.destination === 'image';
  if (isImage) {
    e.respondWith(
      caches.match(req).then(function (hit) {
        if (hit) return hit;
        return fetch(req).then(function (res) {
          if (res && res.ok) {
            var copy = res.clone();
            caches.open(CACHE).then(function (c) { c.put(req, copy); });
          }
          return res;
        }).catch(function () { return new Response('', { status: 504 }); });
      })
    );
    return;
  }

  e.respondWith(
    fetch(req).then(function (res) {
      if (res && res.ok && (req.mode === 'navigate' || /\.(?:css|js|json|webmanifest)$/.test(url.pathname))) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
      }
      return res;
    }).catch(function () {
      return caches.match(req).then(function (hit) {
        return hit || caches.match('index.html');
      });
    })
  );
});
