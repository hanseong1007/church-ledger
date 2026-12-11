/* 악보 → PPT 탭 — 사진·PDF를 올리면 단별로 나눠 16:9 예배 슬라이드를 만든다.
   슬라이드 그리기는 js/scorecore.js 가 맡고, 여기서는 화면·분할선·내보내기를 다룬다. */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var C = window.ScoreCore;

  var S = {
    pages: [], idx: 0, slides: [], cur: 0,
    theme: 'sunset',
    units: '2',
    pad: 4,
    wash: 78,
    num: false,
    titleOn: true,
    ready: false,
    busy: false,
    timer: null
  };

  function toast(msg, err) {
    var t = $('#toast');
    if (!t) return;
    t.textContent = msg;
    t.className = 'toast show' + (err ? ' err' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.className = 'toast'; }, 3600);
  }
  function opts() {
    return {
      title: ($('#pptTitle').value || '').trim(),
      titleOn: $('#pptTitleOn').checked,
      theme: S.theme,
      units: S.units,
      pad: S.pad,
      wash: S.wash,
      num: $('#pptNum').checked,
      total: S.slides.length
    };
  }

  /* ── 배경 테마 단추 ──────────────────────────────────────── */
  function renderThemes() {
    var host = $('#pptThemes');
    if (!host) return;
    host.innerHTML = '';
    Object.keys(C.THEMES).forEach(function (k) {
      var th = C.THEMES[k];
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('data-th', k);
      if (k === S.theme) b.className = 'on';
      var style = th.bg ? 'background-image:url(img/' + th.bg + ')' : 'background:' + (th.bgColor || '#eee');
      b.innerHTML = '<i style="' + style + '"></i><span>' + th.label + '</span>';
      b.addEventListener('click', function () {
        S.theme = k;
        renderThemes();
        refresh(true);
      });
      host.appendChild(b);
    });
  }

  /* ── 원본 + 분할선 ───────────────────────────────────────── */
  function renderStage() {
    var host = $('#pptStage');
    if (!host) return;
    if (!S.pages.length) {
      host.innerHTML = '<div class="empty"><div class="big">🎼</div><b>악보를 불러와 주세요</b><span>사진(JPG·PNG) 또는 PDF · 여러 장도 됩니다.</span></div>';
      $('#pptPages').innerHTML = '';
      $('#pptSegTag').textContent = '0단';
      return;
    }
    var p = S.pages[S.idx];
    host.innerHTML = '';
    var wrap = document.createElement('div');
    wrap.className = 'pptimgwrap';
    var img = document.createElement('img');
    img.src = p.src;
    img.alt = '악보 ' + (S.idx + 1) + '쪽';
    wrap.appendChild(img);
    (p.lines || []).forEach(function (y, i) {
      var line = document.createElement('div');
      line.className = 'pptline';
      line.style.top = (y * 100) + '%';
      line.innerHTML = '<span class="grip"></span><button class="kill" type="button" title="분할선 지우기">✕</button><span class="n">' + (i + 2) + '단</span>';
      line.querySelector('.kill').addEventListener('click', function (e) {
        e.stopPropagation();
        C.removeLine(p, i);
        afterSplit();
      });
      bindDrag(line.querySelector('.grip'), wrap, p, i);
      wrap.appendChild(line);
    });
    host.appendChild(wrap);

    /* 사진 빈 곳을 누르면 그 자리에 분할선 */
    wrap.addEventListener('click', function (e) {
      if (e.target.closest('.pptline')) return;
      var r = wrap.getBoundingClientRect();
      var ny = (e.clientY - r.top) / r.height;
      var added = C.addLineAt(p, ny);
      if (added != null) afterSplit();
    });

    /* 쪽 단추 */
    var tabs = $('#pptPages');
    tabs.innerHTML = '';
    S.pages.forEach(function (pg, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = i === S.idx ? 'on' : '';
      b.textContent = (i + 1) + '쪽';
      b.addEventListener('click', function () { S.idx = i; renderStage(); });
      tabs.appendChild(b);
    });
    var segs = (p.segs || []).length;
    $('#pptSegTag').textContent = (S.idx + 1) + '쪽 · ' + segs + '단';
  }

  function bindDrag(grip, wrap, p, i) {
    var dragging = false;
    function moveTo(clientY) {
      var r = wrap.getBoundingClientRect();
      var ny = (clientY - r.top) / r.height;
      var moved = C.moveLine(p, i, ny);
      if (moved == null) return;
      var el = grip.parentNode;
      el.style.top = (moved * 100) + '%';
      scheduleSlides();
    }
    grip.addEventListener('pointerdown', function (e) {
      dragging = true;
      grip.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    grip.addEventListener('pointermove', function (e) {
      if (dragging) moveTo(e.clientY);
    });
    grip.addEventListener('pointerup', function (e) {
      if (!dragging) return;
      dragging = false;
      try { grip.releasePointerCapture(e.pointerId); } catch (x) {}
      afterSplit();
    });
    grip.addEventListener('pointercancel', function () { dragging = false; });
  }

  function afterSplit() {
    var p = S.pages[S.idx];
    if (p) $('#pptSegTag').textContent = (S.idx + 1) + '쪽 · ' + (p.segs || []).length + '단';
    var lines = p ? p.lines.slice() : [];
    /* 선 DOM만 다시 그린다 (사진은 그대로) */
    var wrap = $('#pptStage .pptimgwrap');
    if (wrap) {
      Array.prototype.slice.call(wrap.querySelectorAll('.pptline')).forEach(function (n) { n.remove(); });
      lines.forEach(function (y, i) {
        var line = document.createElement('div');
        line.className = 'pptline';
        line.style.top = (y * 100) + '%';
        line.innerHTML = '<span class="grip"></span><button class="kill" type="button" title="분할선 지우기">✕</button><span class="n">' + (i + 2) + '단</span>';
        line.querySelector('.kill').addEventListener('click', function (e) {
          e.stopPropagation();
          C.removeLine(p, i);
          afterSplit();
        });
        bindDrag(line.querySelector('.grip'), wrap, p, i);
        wrap.appendChild(line);
      });
    }
    buildSlides(true);
  }

  /* ── 슬라이드 만들기 · 미리보기 ──────────────────────────── */
  function buildSlides(repaint) {
    if (!S.pages.length) {
      S.slides = []; S.cur = 0;
      $('#pptCount').textContent = '0장';
      $('#pptPos').textContent = '0 / 0';
      var cv = $('#pptPreview');
      var x = cv.getContext('2d');
      x.fillStyle = '#0c1220'; x.fillRect(0, 0, cv.width, cv.height);
      x.fillStyle = '#5b6478'; x.font = '600 26px "Malgun Gothic",sans-serif'; x.textAlign = 'center';
      x.fillText('악보를 불러오면 여기에 16:9 슬라이드가 보입니다', cv.width / 2, cv.height / 2);
      $('#pptThumbs').innerHTML = '';
      return;
    }
    var o = opts();
    S.slides = C.buildSlides(S.pages, o);
    o.total = S.slides.length;
    if (S.cur >= S.slides.length) S.cur = Math.max(0, S.slides.length - 1);
    $('#pptCount').textContent = S.slides.length + '장';
    paintPreview();
    paintThumbs();
    if (repaint) toast(S.slides.length + '장 슬라이드를 만들었습니다');
  }

  function scheduleSlides() {
    clearTimeout(S.timer);
    S.timer = setTimeout(function () { buildSlides(false); }, 160);
  }

  function paintPreview() {
    var cv = $('#pptPreview');
    var o = opts();
    var slide = S.slides[S.cur];
    $('#pptPos').textContent = S.slides.length ? (S.cur + 1) + ' / ' + S.slides.length : '0 / 0';
    var x = cv.getContext('2d');
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, cv.width, cv.height);
    if (!slide) return;
    var out = C.renderSlide(slide, S.pages, o, cv.width);
    x.drawImage(out, 0, 0);
  }

  function paintThumbs() {
    var host = $('#pptThumbs');
    host.innerHTML = '';
    S.slides.forEach(function (s, i) {
      var d = document.createElement('div');
      d.className = 'th' + (i === S.cur ? ' on' : '');
      var cv = document.createElement('canvas');
      cv.width = 192; cv.height = 108;
      var oo = opts();
      cv.getContext('2d').drawImage(C.renderSlide(s, S.pages, oo, 192), 0, 0);
      d.appendChild(cv);
      var n = document.createElement('span');
      n.textContent = i + 1;
      d.appendChild(n);
      d.addEventListener('click', function () { S.cur = i; paintPreview(); paintThumbs(); });
      host.appendChild(d);
    });
  }

  function refresh(rebuild) {
    renderStage();
    if (rebuild !== false) buildSlides(false);
  }

  /* ── 불러오기 ────────────────────────────────────────────── */
  async function addFiles(files) {
    if (!files || !files.length || S.busy) return;
    S.busy = true;
    try {
      toast('악보를 읽는 중…');
      var pages = await C.loadFiles(Array.prototype.slice.call(files), function (i, n) {
        toast('PDF ' + i + '/' + n + '쪽 그리는 중…');
      });
      if (!pages.length) { toast('쓸 수 있는 파일이 없습니다', true); return; }
      S.pages = S.pages.concat(pages);
      S.idx = S.pages.length - pages.length;
      C.releaseAll(S.pages);
      for (var i = 0; i < S.pages.length; i++) {
        await C.ready(S.pages[i]);
        C.analyze(S.pages[i]);
      }
      S.cur = 0;
      refresh(true);
      toast(S.pages.length + '쪽 악보 · ' + S.slides.length + '장 슬라이드');
    } catch (e) {
      toast('불러오기 실패: ' + e.message, true);
    } finally {
      S.busy = false;
    }
  }

  async function fromScoreTab() {
    var SE = window.ScoreEditor;
    var pages = SE && SE.pages ? SE.pages() : [];
    if (!pages.length) { toast('악보 전조 탭에 올린 악보가 없습니다', true); return; }
    S.busy = true;
    try {
      var list = pages.map(function (p) { return { src: p.src, w: p.w, h: p.h, img: null, lines: null }; });
      list.forEach(C.prepare);
      for (var i = 0; i < list.length; i++) {
        await C.ready(list[i]);
        C.analyze(list[i]);
      }
      S.pages = list; S.idx = 0; S.cur = 0;
      refresh(true);
      toast('악보 전조 탭의 ' + list.length + '쪽을 가져왔습니다');
    } finally { S.busy = false; }
  }

  function clearAll() {
    S.pages = []; S.slides = []; S.idx = 0; S.cur = 0;
    C.releaseAll(S.pages);
    renderStage(); buildSlides(false);
    toast('비웠습니다');
  }

  /* ── PPTX 내보내기 ───────────────────────────────────────── */
  async function exportPptx() {
    if (!S.slides.length) { toast('먼저 악보를 불러와 주세요', true); return; }
    var btn = $('#btnScorePptx');
    btn.disabled = true;
    try {
      var o = opts();
      var imgs = [];
      for (var i = 0; i < S.slides.length; i++) {
        toast('슬라이드 ' + (i + 1) + '/' + S.slides.length + ' 그리는 중…');
        imgs.push(await C.slideJpeg(S.slides[i], S.pages, o, 2560));
      }
      var th = C.THEMES[S.theme] || C.THEMES.sunset;
      toast('PPTX 만드는 중…');
      var r = await window.WorshipPptx.buildImages(imgs, { bg: th.dark || S.theme === 'dark' || S.theme === 'night' ? '#0B0F14' : '#FFFFFF', title: o.title || '악보' });
      var name = (o.title || '악보슬라이드').replace(/[\\/:*?"<>|]/g, '').trim() || '악보슬라이드';
      var d = new Date();
      var stamp = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
      var a = document.createElement('a');
      a.href = URL.createObjectURL(r.blob);
      a.download = name + '_악보_' + stamp + '.pptx';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
      toast('PPTX 완성 — ' + r.count + '장');
    } catch (e) {
      toast('내보내기 실패: ' + e.message, true);
    } finally {
      btn.disabled = false;
    }
  }

  /* ── 시작 ────────────────────────────────────────────────── */
  function init() {
    if (S.ready) return;
    S.ready = true;
    C.init({ assetBase: 'img/' });
    renderThemes();

    $('#fPptScore').addEventListener('change', function (e) {
      addFiles(e.target.files);
      e.target.value = '';
    });
    $('#btnPptFromScore').addEventListener('click', fromScoreTab);
    $('#btnPptClear').addEventListener('click', clearAll);
    $('#btnPptAuto').addEventListener('click', function () {
      if (!S.pages.length) { toast('먼저 악보를 불러와 주세요', true); return; }
      S.pages.forEach(function (p) { C.resetLines(p); });
      S.idx = 0;
      refresh(true);
    });
    $('#btnLineAdd').addEventListener('click', function () {
      var p = S.pages[S.idx];
      if (!p) { toast('먼저 악보를 불러와 주세요', true); return; }
      var y = C.addLineAtLargestGap(p);
      if (y == null) { toast('더 나눌 빈 곳을 찾지 못했습니다', true); return; }
      afterSplit();
    });
    $('#btnLineReset').addEventListener('click', function () {
      var p = S.pages[S.idx];
      if (!p) return;
      C.resetLines(p);
      afterSplit();
    });
    $('#pptUnits').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-u]');
      if (!b) return;
      S.units = b.getAttribute('data-u');
      Array.prototype.slice.call(this.querySelectorAll('button')).forEach(function (x) {
        x.classList.toggle('on', x.getAttribute('data-u') === S.units);
      });
      buildSlides(false);
    });
    $('#pptTitle').addEventListener('input', scheduleSlides);
    $('#pptTitleOn').addEventListener('change', function () { buildSlides(false); });
    $('#pptNum').addEventListener('change', function () { buildSlides(false); });
    $('#pptWash').addEventListener('input', function () {
      S.wash = Number(this.value);
      $('#pptWashVal').textContent = S.wash + '%';
      scheduleSlides();
    });
    $('#pptPad').addEventListener('input', function () {
      var v = Number(this.value);
      S.pad = v;
      $('#pptPadVal').textContent = v <= 3 ? '좁게' : (v <= 5 ? '보통' : '넓게');
      scheduleSlides();
    });
    $('#pptPrev').addEventListener('click', function () {
      if (!S.slides.length) return;
      S.cur = (S.cur - 1 + S.slides.length) % S.slides.length;
      paintPreview(); paintThumbs();
    });
    $('#pptNext').addEventListener('click', function () {
      if (!S.slides.length) return;
      S.cur = (S.cur + 1) % S.slides.length;
      paintPreview(); paintThumbs();
    });
    $('#btnScorePptx').addEventListener('click', exportPptx);
    $('#btnPptBg').addEventListener('click', function () { $('#pptBgFile').click(); });
    $('#pptBgFile').addEventListener('change', async function (e) {
      var f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!f) return;
      var url = await new Promise(function (res) {
        var fr = new FileReader();
        fr.onload = function () { res(fr.result); };
        fr.readAsDataURL(f);
      });
      var img = await C.loadImage(url);
      C.setCustomBg(img);
      if (!C.THEMES.custom) C.THEMES.custom = { label: '내 사진', bg: null, wash: '#FFF8EA', ink: '#14181f', gold: '#B0701F', dark: false };
      S.theme = 'custom';
      renderThemes();
      buildSlides(false);
      toast('내 배경 사진을 넣었습니다');
    });

    /* 탭을 처음 열 때 크기·제목을 맞춘다 */
    var tabBtn = document.querySelector('.tabs button[data-tab="scorepp"]');
    if (tabBtn) tabBtn.addEventListener('click', function () {
      var t = $('#sTitle');
      if ($('#pptTitle') && !$('#pptTitle').value && t && t.value) $('#pptTitle').value = t.value;
      if (S.pages.length) { renderStage(); buildSlides(false); }
      else buildSlides(false);
    });

    buildSlides(false);
  }

  window.ScorePpt = { init: init, open: function () { init(); } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
