/* 성경노트 서비스 워커 — 앱 껍데기만 저장해 두고, 본문·자료는 앱이 따로 캐시한다 */
var CACHE = 'bible-plus-note-v14';
var FILES = [
  './', 'index.html', 'css/app.css',
  'js/config.js', 'js/util.js', 'js/db.js', 'js/marks.js', 'js/sync.js', 'js/text.js',
  'js/versions.js', 'js/reader.js', 'js/notes.js', 'js/hymn.js', 'js/extras.js', 'js/app.js',
  'js/canon.js', 'js/clova.js', 'js/rec.js', 'js/sum.js', 'js/share.js', 'js/hand.js',
  'data/hymns.js', 'data/tunes.js', 'manifest.json',
  'icons/icon-192.png', 'icons/icon-512.png',
  '../study/study.css', '../study/study.js', '../study/comment.js',
  '../study/data-dict.js', '../study/data-comment.js', '../study/data-map.js',
  '../study/data-quiz.js', '../study/data-qt.js'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return c.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); }))
      .catch(function () {});
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    /* 내 캐시(bible-plus-note-…)만 지운다 — 껍데기·통독 캐시까지 지우면 오프라인에서 빈 화면이 된다 */
    return Promise.all(ks.filter(function (k) { return k.indexOf('bible-plus-note-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;              /* 서버·CDN 은 그대로 */
  if (/\/text\/.+\.bin$/.test(url.pathname)) return;        /* 본문 팩은 앱이 직접 관리 */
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
});
