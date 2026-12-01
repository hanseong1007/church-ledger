/* ============================================================================
   bridge.js — 통합 앱(bible-plus) 안에서 열린 하위 화면(통독·설교노트)이
   바깥 껍데기(shell)와 안드로이드 앱 기능을 그대로 쓰게 잇는 다리.

   · 안드로이드 앱(WebView)은 껍데기 창에만 DeoksinBible 다리를 넣는다.
     하위 화면은 이 파일을 통해 껍데기의 다리를 부른다.
   · 인쇄(window.open('', '_blank') + document.write), 파일 내려받기(blob/data),
     공유는 웹뷰에서 그대로는 동작하지 않으므로 껍데기의 다리로 넘긴다.
   · 앱이 아닌 브라우저에서 열었을 때는 아무것도 바꾸지 않는다.
   ========================================================================== */
(function (g) {
  'use strict';
  var PARENT = (g.parent && g.parent !== g) ? g.parent : null;
  if (!PARENT) return;

  /* ── 껍데기 안에서 열렸다는 표시 + 하단 탭 숨김(껍데기 탭이 대신한다) ── */
  try {
    g.document.documentElement.classList.add('bp-embedded');
    var st = g.document.createElement('style');
    st.id = 'bp-embedded-style';
    st.textContent =
      'html.bp-embedded nav.tabbar{display:none!important}' +
      'html.bp-embedded .view{padding-bottom:16px!important}' +
      'html.bp-embedded .tabbar{display:none!important}';
    (g.document.head || g.document.documentElement).appendChild(st);
  } catch (e) {}

  /* ── 껍데기가 알려 주는 지금 보고 있는 탭(강조 표시용) ── */
  try { g.document.documentElement.setAttribute('data-bp-embed', '1'); } catch (e) {}

  function bridge() {
    try { return PARENT.DeoksinBible || null; } catch (e) { return null; }
  }

  /* ── 안드로이드 다리(DeoksinBible) — 앱 안일 때만 생긴다 ───────────── */
  var PROXY = null;
  function makeProxy() {
    if (PROXY) return PROXY;
    var names = ['saveBase64', 'saveDataUrl', 'printPage', 'printHtml', 'openUrl', 'share',
      'reload', 'setPlaying', 'speak', 'stopSpeak', 'canSpeak', 'appName',
      'speechSupported', 'startSpeech', 'stopSpeech'];
    var o = {};
    names.forEach(function (k) {
      o[k] = function () {
        var b = bridge();
        if (!b || typeof b[k] !== 'function') {
          if (k === 'canSpeak' || k === 'speechSupported') return false;
          return null;
        }
        try { return b[k].apply(b, arguments); } catch (e) { return null; }
      };
    });
    PROXY = o;
    return o;
  }
  try {
    Object.defineProperty(g, 'DeoksinBible', {
      configurable: true,
      get: function () { return bridge() ? makeProxy() : undefined; }
    });
  } catch (e) {}

  /* ── 웹뷰에서 안 되는 것들: 인쇄 · 새 창 · 내려받기 · 공유 ─────────── */
  function nameFromHref(h) {
    var s = String(h || ''), i = s.lastIndexOf('/'), n = i >= 0 ? s.slice(i + 1) : s;
    try { n = decodeURIComponent(n); } catch (e) {}
    return n || 'download';
  }

  function installWebViewHooks() {
    if (!bridge()) return;
    if (g.__bpHooksInstalled) return;
    g.__bpHooksInstalled = 1;

    /* blob 주소가 지워지기 전에 Blob 을 붙잡아 둔다 */
    var blobs = {};
    try {
      var origCreate = g.URL.createObjectURL;
      g.URL.createObjectURL = function (b) {
        var u = origCreate.call(g.URL, b);
        try { blobs[u] = b; } catch (e) {}
        return u;
      };
    } catch (e) {}

    function deliver(nm, b) {
      if (!b) return false;
      try {
        var fr = new g.FileReader();
        fr.onload = function () {
          var d = String(fr.result || ''), k = d.indexOf(',');
          if (k > 0) { try { bridge().saveBase64(nm, b.type || '', d.slice(k + 1)); } catch (e) {} }
        };
        fr.readAsDataURL(b);
        return true;
      } catch (e) { return false; }
    }

    /* <a download> 로 만든 blob:/data: 파일 저장 */
    g.document.addEventListener('click', function (ev) {
      try {
        var el = ev.target;
        while (el && el.nodeType === 1 && el.tagName !== 'A') el = el.parentNode;
        if (!el || el.nodeType !== 1 || el.tagName !== 'A') return;
        var href = el.href || '';
        var nm = el.getAttribute('download') || nameFromHref(href);
        if (href.indexOf('blob:') === 0) {
          ev.preventDefault();
          var stored = blobs[href];
          if (stored && deliver(nm, stored)) return;
          fetch(href).then(function (r) { return r.blob(); })
            .then(function (b) { deliver(nm, b); }).catch(function () {});
          return;
        }
        if (href.indexOf('data:') === 0 && el.hasAttribute('download')) {
          ev.preventDefault();
          try { bridge().saveDataUrl(href, nm); } catch (e) {}
          return;
        }
      } catch (e) {}
    }, true);

    /* 공유 */
    try {
      if (!g.navigator.share) {
        g.navigator.share = function (d) {
          var t = '';
          try { t = (d && (d.text || d.title || d.url)) || ''; } catch (e) {}
          if (t) { try { bridge().share(String(t)); } catch (e) {} }
          return Promise.resolve();
        };
      }
    } catch (e) {}

    /* 화면 인쇄 */
    try { g.print = function () { try { bridge().printPage(); } catch (e) {} }; } catch (e) {}

    /* window.open('', '_blank') + document.write 로 만드는 인쇄 문서 */
    function printWindow(jobName) {
      var html = '', done = false;
      var win = { closed: false, location: { href: 'about:blank' } };
      function finish() {
        if (done) return;
        done = true;
        if (html && html.length) { try { bridge().printHtml(html, jobName || ''); } catch (e) {} }
      }
      var doc = {
        open: function () { html = ''; return doc; },
        write: function () {
          for (var i = 0; i < arguments.length; i++) {
            var v = arguments[i]; html += (v == null ? '' : String(v));
          }
          return doc;
        },
        writeln: function () {
          for (var i = 0; i < arguments.length; i++) {
            var v = arguments[i]; html += (v == null ? '' : String(v));
          }
          html += '\n';
          return doc;
        },
        close: function () { finish(); return doc; },
        get body() { return null; }
      };
      win.document = doc;
      win.focus = function () {}; win.blur = function () {};
      win.addEventListener = function () {}; win.removeEventListener = function () {};
      win.print = function () { finish(); };
      win.close = function () { win.closed = true; };
      return win;
    }

    try {
      var origOpen = g.open;
      g.open = function (url, name, specs) {
        var target = (url == null) ? '' : String(url);
        if (!target || target === 'about:blank') return printWindow(name);
        var abs = target;
        try { abs = new g.URL(target, g.location.href).href; } catch (e) {}
        if (/^https?:/i.test(abs)) {
          try { bridge().openUrl(abs); } catch (e) {}
          return null;
        }
        try { return origOpen ? origOpen.call(g, url, name, specs) : null; } catch (e) { return null; }
      };
    } catch (e) {}
  }

  if (g.document.readyState === 'loading') {
    g.document.addEventListener('DOMContentLoaded', installWebViewHooks);
  } else {
    installWebViewHooks();
  }
  /* 껍데기가 나중에 다리를 갖게 되는 경우(새로고침 직후 등)를 위해 한 번 더 */
  g.addEventListener('load', installWebViewHooks);
})(window);
