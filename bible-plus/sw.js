/* 덕신 성경통독노트 껍데기 서비스워커
   · 껍데기 파일(index·shell.js·css·아이콘)만 저장한다.
   · read/ · note/ (통독·설교노트 화면)과 text/ (본문 팩)은 각자 화면의
     서비스워커·앱 캐시가 맡으므로 여기서는 손대지 않는다. */
var CACHE = 'bible-plus-shell-v6';
var FILES = ['./', 'index.html', 'shell.css', 'shell.js', 'bridge.js', 'manifest.json',
  'icons/icon-192.png', 'icons/icon-512.png',
  /* 성경 공부(사전·지도·휴즈·큐티)자료도 함께 받아 둔다 */
  'study/study.css', 'study/study.js', 'study/comment.js', 'study/data-dict.js',
  'study/data-comment.js', 'study/data-map.js', 'study/data-quiz.js', 'study/data-qt.js'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return c.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); })).catch(function () {});
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) {
      return k.indexOf('bible-plus-shell-') === 0 && k !== CACHE;
    }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;
  /* 하위 화면·본문 팩은 각자에게 맡긴다 */
  if (/\/(read|note|text)\//.test(url.pathname)) return;
  e.respondWith(
    caches.match(req).then(function (hit) {
      var net = fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
        }
        return res;
      }).catch(function () { return hit; });
      return hit || net;
    })
  );
});
