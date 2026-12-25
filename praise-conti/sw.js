/* ══════════════════════════════════════════════════════════════
   🎵 찬양콘티 — PWA 서비스워커 (v2.0.0)
   /praise-conti/ 아래 파일만 오프라인 캐시합니다. (다른 앱·외부 요청은 건드리지 않음)
   ══════════════════════════════════════════════════════════════ */
const CACHE = 'praise-conti-v2.0.0';
const ASSETS = [
  './', './index.html', './app.css?v=2.0.0', './manifest.json',
  './js/core.js?v=2.0.0', './js/imgstore.js?v=2.0.0', './js/music.js?v=2.0.0', './js/samples.js?v=2.0.0',
  './js/song.js?v=2.0.0', './js/conti.js?v=2.0.0', './js/pdf.js?v=2.0.0', './js/worship.js?v=2.0.0',
  './js/sync.js?v=2.0.0', './js/team.js?v=2.0.0', './js/app.js?v=2.0.0',
  './vendor/pako.min.js', './vendor/qrcode.js', './vendor/pdf-lib.min.js',
  './icons/apple-touch-icon.png', './icons/favicon-32.png', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(ASSETS); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k.indexOf('praise-conti-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url; try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;                       /* /exec(구글 시트) 등 외부 요청은 그대로 */
  const scopePath = new URL('./', self.location).pathname;
  if (url.pathname.indexOf(scopePath) !== 0) return;                      /* 이 앱 폴더 밖은 건드리지 않음 */
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        if (res && res.status === 200 && res.type === 'basic') { const cp = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, cp); }); }
        return res;
      }).catch(function () { return caches.match('./index.html'); });
    })
  );
});
