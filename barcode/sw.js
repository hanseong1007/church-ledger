/* 덕신교회 헌금 바코드 서비스워커
   · 화면·스크립트(index.html, app.js, style.css) : 네트워크 먼저 — 새 버전이 바로 보이게
   · vendor 라이브러리·아이콘 : 저장된 것 먼저 + 뒤에서 갱신 — 오프라인에서도 열리게 */
var CACHE = 'church-barcode-v10';
var CORE = [
  './', 'index.html', 'style.css', 'app.js', 'docs.js', 'sync.js', 'records.js', 'gate.js', 'manifest.json',
  'vendor/qrcode.min.js', 'vendor/JsBarcode.all.min.js', 'vendor/zxing.min.js', 'vendor/xlsx.full.min.js',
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
      return k.indexOf('church-barcode-') === 0 && k !== CACHE;
    }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;

  var isAsset = /\.(png|jpe?g|svg|gif|webp|ico)$/i.test(url.pathname) || url.pathname.indexOf('/vendor/') >= 0;

  if (isAsset) {
    // 저장본 먼저 + 뒤에서 새것으로 갱신
    e.respondWith(
      caches.match(req).then(function (hit) {
        var net = fetch(req).then(function (res) {
          if (res && res.ok) {
            var copy = res.clone();
            caches.open(CACHE).then(function (c) { c.put(req, copy); });
          }
          return res;
        }).catch(function () { return hit; });
        return hit || net;
      })
    );
    return;
  }

  // 문서·스크립트·스타일은 네트워크 먼저
  e.respondWith(
    fetch(req).then(function (res) {
      if (res && res.ok) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
      }
      return res;
    }).catch(function () {
      return caches.match(req).then(function (hit) { return hit || caches.match('./index.html'); });
    })
  );
});
