/* 악보 작업대 — 원본 위에 코드 박스를 얹고, 전조하고, 그림으로 내보낸다.
   박스 좌표는 악보 그림 크기에 대한 비율(0~1)로 저장해 화면·인쇄 크기가 달라도 같은 자리에 놓인다. */
(function (global) {
  'use strict';
  var C = global.Chords;

  var S = {
    pages: [],            /* [{src, w, h, boxes:[], strokes:[]}] */
    index: 0,
    opts: { semis: 0, mode: 'auto', keyMode: 'sharp', boxSizePct: 100, patch: 'auto', patchPad: 1, color: '#11305a' },
    selected: null,
    pen: false,
    addMode: false,
    undoStack: [],
    stage: null, tabs: null,
    onChange: null, onSelect: null, onStatus: null,
    _imgCache: {}
  };

  function $(s, r) { return (r || document).querySelector(s); }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function escHtml(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function uid() { return 'b' + Math.random().toString(36).slice(2, 9); }

  function page() { return S.pages[S.index] || null; }

  function snapshot() {
    var p = page(); if (!p) return;
    S.undoStack.push(JSON.stringify({ boxes: p.boxes, strokes: p.strokes }));
    if (S.undoStack.length > 60) S.undoStack.shift();
    if (S.onStatus) S.onStatus();
  }
  function undo() {
    if (!S.undoStack.length) return false;
    var p = page(); if (!p) return false;
    var prev = JSON.parse(S.undoStack.pop());
    p.boxes = prev.boxes; p.strokes = prev.strokes;
    if (S.selected && !p.boxes.some(function (b) { return b.id === S.selected; })) S.selected = null;
    render(); emit();
    return true;
  }

  function emit() {
    if (S.onChange) S.onChange(S.pages, S.index);
    if (S.onSelect) S.onSelect(S.selected ? getBox(S.selected) : null);
  }
  function getBox(id) {
    var p = page(); if (!p) return null;
    for (var i = 0; i < p.boxes.length; i++) if (p.boxes[i].id === id) return p.boxes[i];
    return null;
  }

  /* ── 배경색 재기 (원본 코드를 자연스럽게 덮기 위해 주변색 평균) ── */
  function sampleBg(p, box) {
    if (!S._imgCache[p.src]) return '#ffffff';
    var img = S._imgCache[p.src];
    var cw = 240, ch = Math.max(1, Math.round(cw * (img.naturalHeight / img.naturalWidth)));
    var cv = sampleBg._cv || (sampleBg._cv = document.createElement('canvas'));
    cv.width = cw; cv.height = ch;
    var cx = cv.getContext('2d', { willReadFrequently: true });
    cx.drawImage(img, 0, 0, cw, ch);
    var pad = 2;
    var x0 = clamp(Math.round(box.x * cw) - pad, 0, cw - 1);
    var x1 = clamp(Math.round((box.x + box.w) * cw) + pad, 0, cw - 1);
    var y0 = clamp(Math.round(box.y * ch) - pad, 0, ch - 1);
    var y1 = clamp(Math.round((box.y + box.h) * ch) + pad, 0, ch - 1);
    var pts = [], i, x, y, d, w = x1 - x0 + 1, h = y1 - y0 + 1;
    try {
      if (w < 2 || h < 2) throw 0;
      d = cx.getImageData(x0, y0, w, h).data;
      /* 테두리 고리만 모은다 (글자 속은 빼고) */
      for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
        if (x > 1 && x < w - 2 && y > 1 && y < h - 2) continue;
        i = (y * w + x) * 4;
        pts.push([d[i], d[i + 1], d[i + 2]]);
      }
    } catch (e) { return '#ffffff'; }
    if (!pts.length) return '#ffffff';
    var r = [], g = [], b = [];
    pts.forEach(function (p2) { r.push(p2[0]); g.push(p2[1]); b.push(p2[2]); });
    function med(a) { a.sort(function (m, n) { return m - n; }); return a[Math.floor(a.length / 2)]; }
    var rr = med(r), gg = med(g), bb = med(b);
    /* 아주 밝으면 흰색에 가깝게 정리 */
    if (rr > 240 && gg > 240 && bb > 240) return '#ffffff';
    return '#' + [rr, gg, bb].map(function (v) { return ('0' + v.toString(16)).slice(-2); }).join('');
  }

  function ensureBg() {
    var p = page(); if (!p) return;
    var need = p.boxes.some(function (b) { return !b.bg; });
    if (!need) return;
    var run = function () {
      p.boxes.forEach(function (b) { if (!b.bg) b.bg = sampleBg(p, b); });
      render();
    };
    if (S._imgCache[p.src]) run();
    else {
      var im = new Image();
      im.onload = function () { S._imgCache[p.src] = im; run(); };
      im.onerror = function () { p.boxes.forEach(function (b) { if (!b.bg) b.bg = '#ffffff'; }); render(); };
      im.src = p.src;
    }
  }

  /* ── 화면 그리기 ── */
  function render() {
    var stage = S.stage; if (!stage) return;
    var p = page();
    stage.innerHTML = '';
    if (!p) {
      var e = el('div', 'empty');
      e.innerHTML = '<div class="big">🎼</div><b>악보를 불러와 주세요</b><span class="hint">사진(JPG·PNG) 또는 PDF · 여러 장도 됩니다.<br>AI 키를 넣어 두면 코드 위치와 가사까지 자동으로 읽어 옵니다.</span>';
      stage.appendChild(e);
      renderTabs(); emit(); return;
    }
    var wrap = el('div', 'pg' + (S.pen ? ' draw' : ''));
    wrap.id = 'pgWrap';
    var cv = el('canvas', 'img');
    var nw = p.w || 1000, nh = p.h || 1400;
    var maxW = Math.min(2400, nw);
    var sc = maxW / nw;
    cv.width = Math.round(nw * sc); cv.height = Math.round(nh * sc);
    var cx = cv.getContext('2d');
    cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
    var im = S._imgCache[p.src];
    if (im && im.complete) cx.drawImage(im, 0, 0, cv.width, cv.height);
    else {
      var ld = new Image();
      ld.onload = function () { S._imgCache[p.src] = ld; render(); };
      ld.src = p.src;
    }
    wrap.appendChild(cv);

    var penCv = el('canvas', 'pen');
    penCv.width = cv.width; penCv.height = cv.height;
    penCv.style.pointerEvents = 'none';
    wrap.appendChild(penCv);
    drawPen(penCv, p);

    /* 코드 박스 */
    p.boxes.forEach(function (b) {
      var h = el('div', 'hit' + (S.selected === b.id ? ' sel' : ''));
      h.dataset.id = b.id;
      h.style.left = (b.x * 100) + '%';
      h.style.top = (b.y * 100) + '%';
      h.style.width = (b.w * 100) + '%';
      h.style.height = (b.h * 100) + '%';
      if (b.patch !== 'none') {
        var col = b.patch === 'white' ? '#ffffff' : (b.bg || '#ffffff');
        h.style.background = col;
        h.style.boxShadow = '0 0 0 ' + (2 * (S.opts.patchPad == null ? 1 : S.opts.patchPad)) + 'px ' + col;
      }
      var w = el('div', 'cw');
      w.textContent = renderedText(b);
      h.appendChild(w);
      var hd = el('div', 'hdl');
      h.appendChild(hd);
      wrap.appendChild(h);
    });

    stage.appendChild(wrap);
    sizeFonts();
    bindPointer(wrap, p);
    ensureBg();
    renderTabs();
    emit();
  }

  function sizeFonts() {
    var wrap = $('#pgWrap'); if (!wrap) return;
    var pw = wrap.getBoundingClientRect().width || 1;
    var p = page(); if (!p) return;
    p.boxes.forEach(function (b) {
      var h = wrap.querySelector('.hit[data-id="' + b.id + '"] .cw');
      if (!h) return;
      var base = (b.size || 0.022) * pw * (S.opts.boxSizePct / 100);
      h.style.fontSize = base.toFixed(2) + 'px';
      h.style.lineHeight = '1';
    });
  }

  function renderedText(b) {
    if (!b.orig) return '';
    if (!S.opts.semis) return b.orig;
    return C.transposeLine(b.orig, S.opts.semis, S.opts.mode, S.opts.keyMode);
  }

  function drawPen(cv, p) {
    var cx = cv.getContext('2d');
    cx.clearRect(0, 0, cv.width, cv.height);
    cx.lineCap = 'round'; cx.lineJoin = 'round';
    (p.strokes || []).forEach(function (s) {
      cx.strokeStyle = s.color || '#d02b2b';
      cx.lineWidth = Math.max(1, (s.width || 0.008) * cv.width);
      cx.beginPath();
      s.pts.forEach(function (pt, i) {
        var x = pt[0] * cv.width, y = pt[1] * cv.height;
        if (i === 0) cx.moveTo(x, y); else cx.lineTo(x, y);
      });
      cx.stroke();
    });
  }

  function bindPointer(wrap, p) {
    var dragging = null;
    var pd = function (ev) { ev.preventDefault(); };
    wrap.addEventListener('pointerdown', function (ev) {
      if (ev.button !== undefined && ev.button !== 0) return;
      var t = ev.target;
      var hit = t.closest ? t.closest('.hit') : null;
      var rect = wrap.getBoundingClientRect();
      var nx = (ev.clientX - rect.left) / rect.width;
      var ny = (ev.clientY - rect.top) / rect.height;

      if (S.pen) {
        snapshot();
        var stroke = { color: (document.getElementById('penColor') || {}).value || '#d02b2b',
          width: Number((document.getElementById('penWidth') || {}).value || 0.008), pts: [[nx, ny]] };
        p.strokes = p.strokes || []; p.strokes.push(stroke);
        dragPen = stroke;
        var pcv = wrap.querySelector('canvas.pen');
        drawPen(pcv, p);
        return;
      }
      if (S.addMode) {
        snapshot();
        var size = 0.024;
        var box = { id: uid(), orig: 'G', x: clamp(nx - 0.03, 0, 0.9), y: clamp(ny - 0.015, 0, 0.96),
          w: 0.06, h: 0.03, size: size, color: S.opts.color, patch: S.opts.patch };
        p.boxes.push(box);
        S.selected = box.id; S.addMode = false;
        render(); ensureBg();
        if (S.onSelect) S.onSelect(box);
        return;
      }
      if (!hit) { S.selected = null; render(); return; }
      S.selected = hit.dataset.id;
      var b = getBox(hit.dataset.id);
      if (!b) return;
      var isHandle = t.classList && t.classList.contains('hdl');
      snapshot();
      dragging = { id: b.id, mode: isHandle ? 'resize' : 'move', x0: nx, y0: ny, b0: { x: b.x, y: b.y, w: b.w, h: b.h } };
      hit.classList.add('sel');
      if (S.onSelect) S.onSelect(b);
      try { wrap.setPointerCapture(ev.pointerId); } catch (e) {}
    });

    var dragPen = null;
    wrap.addEventListener('pointermove', function (ev) {
      var rect = wrap.getBoundingClientRect();
      var nx = (ev.clientX - rect.left) / rect.width;
      var ny = (ev.clientY - rect.top) / rect.height;
      if (dragPen) {
        dragPen.pts.push([nx, ny]);
        drawPen(wrap.querySelector('canvas.pen'), p);
        return;
      }
      if (!dragging) return;
      var b = getBox(dragging.id); if (!b) return;
      var dx = nx - dragging.x0, dy = ny - dragging.y0;
      if (dragging.mode === 'move') {
        b.x = clamp(dragging.b0.x + dx, 0, 1 - b.w);
        b.y = clamp(dragging.b0.y + dy, 0, 1 - b.h);
      } else {
        b.w = clamp(dragging.b0.w + dx, 0.008, 1 - b.x);
        b.h = clamp(dragging.b0.h + dy, 0.006, 1 - b.y);
      }
      var hit = wrap.querySelector('.hit[data-id="' + b.id + '"]');
      if (hit) {
        hit.style.left = (b.x * 100) + '%'; hit.style.top = (b.y * 100) + '%';
        hit.style.width = (b.w * 100) + '%'; hit.style.height = (b.h * 100) + '%';
      }
      /* 박스를 옮기면 주변색도 다시 잰다 */
      if (dragging.mode === 'resize') b.bg = '';
    });

    var end = function (ev) {
      if (dragPen) { dragPen = null; emit(); return; }
      if (dragging) {
        var b = getBox(dragging.id);
        if (b && !b.bg) b.bg = sampleBg(p, b);
        var hit = wrap.querySelector('.hit[data-id="' + dragging.id + '"]');
        if (hit && b) {
          if (b.patch !== 'none') {
            var col = b.patch === 'white' ? '#ffffff' : (b.bg || '#fff');
            hit.style.background = col; hit.style.boxShadow = '0 0 0 ' + (2 * (S.opts.patchPad == null ? 1 : S.opts.patchPad)) + 'px ' + col;
          }
        }
        dragging = null; emit();
      }
    };
    wrap.addEventListener('pointerup', end);
    wrap.addEventListener('pointercancel', end);
    wrap.addEventListener('pointerleave', function () {});
    wrap.addEventListener('dblclick', pd);
  }

  function renderTabs() {
    var t = S.tabs; if (!t) return;
    t.innerHTML = '';
    if (S.pages.length < 2) return;
    S.pages.forEach(function (p, i) {
      var b = el('button', i === S.index ? 'on' : '', (i + 1) + '쪽');
      b.type = 'button';
      b.onclick = function () { S.index = i; S.selected = null; S.undoStack = []; render(); };
      t.appendChild(b);
    });
  }

  /* ── 내보내기 ── */
  function renderToCanvas(p, maxW) {
    return new Promise(function (res) {
      var im = new Image();
      im.onload = function () {
        var w = Math.min(maxW || im.naturalWidth, im.naturalWidth * 2);
        var k = w / im.naturalWidth;
        var h = Math.round(im.naturalHeight * k);
        var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        var cx = cv.getContext('2d');
        cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h);
        cx.drawImage(im, 0, 0, w, h);
        (p.boxes || []).forEach(function (b) {
          if (b.patch !== 'none') {
            cx.fillStyle = b.patch === 'white' ? '#ffffff' : (b.bg || '#ffffff');
            var pad = 0.0035 * (S.opts.patchPad == null ? 1 : S.opts.patchPad) * w;
            cx.fillRect(b.x * w - pad, b.y * h - pad, b.w * w + pad * 2, b.h * h + pad * 2);
          }
          var txt = renderedText(b);
          if (!txt) return;
          var fs = (b.size || 0.022) * w * (S.opts.boxSizePct / 100);
          cx.font = '800 ' + fs.toFixed(1) + 'px "Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR",sans-serif';
          cx.fillStyle = b.color || S.opts.color || '#11305a';
          cx.textAlign = 'center'; cx.textBaseline = 'middle';
          cx.fillText(txt, (b.x + b.w / 2) * w, (b.y + b.h / 2) * h);
        });
        cx.lineCap = 'round'; cx.lineJoin = 'round';
        (p.strokes || []).forEach(function (s) {
          cx.strokeStyle = s.color || '#d02b2b';
          cx.lineWidth = Math.max(1, (s.width || 0.008) * w);
          cx.beginPath();
          s.pts.forEach(function (pt, i) {
            var x = pt[0] * w, y = pt[1] * h;
            if (i === 0) cx.moveTo(x, y); else cx.lineTo(x, y);
          });
          cx.stroke();
        });
        res(cv);
      };
      im.onerror = function () { res(null); };
      im.src = p.src;
    });
  }

  async function exportPng() {
    var p = page(); if (!p) return null;
    var cv = await renderToCanvas(p, 2400);
    if (!cv) return null;
    var blob = await new Promise(function (r) { cv.toBlob(r, 'image/png'); });
    return blob;
  }

  async function printAll(title) {
    if (!S.pages.length) return;
    var imgs = [];
    for (var i = 0; i < S.pages.length; i++) {
      var cv = await renderToCanvas(S.pages[i], 1654);
      imgs.push(cv ? cv.toDataURL('image/jpeg', 0.92) : S.pages[i].src);
    }
    var w = window.open('', '_blank');
    var html = '<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>' + escHtml(title || '악보') + '</title>' +
      '<style>@page{size:A4 portrait;margin:10mm}body{margin:0;font-family:sans-serif}' +
      '.sheet{page-break-after:always;display:flex;align-items:flex-start;justify-content:center}' +
      '.sheet:last-child{page-break-after:auto}.sheet img{width:100%;max-height:277mm;object-fit:contain}' +
      '.tip{padding:8px;font-size:12px;color:#555;text-align:center}@media print{.tip{display:none}}</style></head><body>' +
      '<div class="tip">인쇄 대화상자에서 ‘PDF로 저장’을 고르면 PDF 파일이 됩니다.</div>' +
      imgs.map(function (u) { return '<div class="sheet"><img src="' + u + '"></div>'; }).join('') +
      '<script>window.onload=function(){setTimeout(function(){window.print();},350);};<\/script></body></html>';
    if (!w) return false;
    w.document.open(); w.document.write(html); w.document.close();
    return true;
  }

  /* ── 불러오기 ── */
  function loadImageFile(file) {
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onload = function () {
        var im = new Image();
        im.onload = function () {
          S._imgCache[fr.result] = im;
          res({ src: fr.result, w: im.naturalWidth, h: im.naturalHeight, boxes: [], strokes: [] });
        };
        im.onerror = function () { rej(new Error('그림을 읽지 못했습니다')); };
        im.src = fr.result;
      };
      fr.onerror = function () { rej(new Error('파일을 읽지 못했습니다')); };
      fr.readAsDataURL(file);
    });
  }

  /* PDF 도구(320KB)는 PDF를 골랐을 때만 불러온다 — 첫 화면을 가볍게 */
  let _pdfPromise = null;
  function ensurePdfJs() {
    if (global.pdfjsLib) return Promise.resolve(global.pdfjsLib);
    if (!_pdfPromise) {
      _pdfPromise = new Promise(function (res, rej) {
        var s = document.createElement('script');
        s.src = 'lib/pdf.min.js'; s.async = true;
        s.onload = function () { global.pdfjsLib ? res(global.pdfjsLib) : rej(new Error('PDF 도구를 불러오지 못했습니다 (인터넷 연결 후 다시 시도)')); };
        s.onerror = function () { _pdfPromise = null; rej(new Error('PDF 도구를 불러오지 못했습니다 (인터넷 연결 후 다시 시도)')); };
        document.head.appendChild(s);
      });
    }
    return _pdfPromise;
  }

  async function loadPdfFile(file, onProgress) {
    await ensurePdfJs();
    global.pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js';
    var buf = await file.arrayBuffer();
    var pdf = await global.pdfjsLib.getDocument({ data: buf }).promise;
    var out = [];
    for (var i = 1; i <= pdf.numPages; i++) {
      if (onProgress) onProgress(i, pdf.numPages);
      var pg = await pdf.getPage(i);
      var vp = pg.getViewport({ scale: 2 });
      var cv = document.createElement('canvas');
      cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
      var cx = cv.getContext('2d');
      cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
      await pg.render({ canvasContext: cx, viewport: vp }).promise;
      var url = cv.toDataURL('image/jpeg', 0.92);
      out.push({ src: url, w: cv.width, h: cv.height, boxes: [], strokes: [] });
    }
    return out;
  }

  async function addFiles(files) {
    var added = [];
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      if (/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name)) {
        var pages = await loadPdfFile(f, function (n, total) { if (S.onStatus) S.onStatus('PDF ' + n + '/' + total + '쪽 그리는 중…'); });
        added = added.concat(pages);
      } else if (/^image\//.test(f.type)) {
        added.push(await loadImageFile(f));
      }
    }
    if (!added.length) return 0;
    S.pages = S.pages.concat(added);
    S.index = S.pages.length - added.length;
    S.undoStack = [];
    render();
    return added.length;
  }

  /* AI가 읽은 코드를 현재 쪽에 얹기 */
  function addChords(chords, dims) {
    var p = page(); if (!p) return 0;
    var W = (dims && dims.w) || p.w, H = (dims && dims.h) || p.h;
    snapshot();
    var n = 0;
    (chords || []).forEach(function (c) {
      var x = c.x / W, y = c.y / H, w = c.w / W, h = c.h / H;
      if (!isFinite(x) || !isFinite(y) || !isFinite(w) || !isFinite(h) || w <= 0 || h <= 0) return;
      /* 같은 자리에 이미 박스가 있으면 겹쳐 넣지 않는다 */
      var dup = p.boxes.some(function (b) { return Math.abs(b.x - x) < 0.012 && Math.abs(b.y - y) < 0.012; });
      if (dup) return;
      p.boxes.push({
        id: uid(), orig: String(c.text).trim(), x: clamp(x, 0, 1), y: clamp(y, 0, 1),
        w: clamp(w, 0.01, 1 - clamp(x, 0, 1)), h: clamp(h, 0.008, 1 - clamp(y, 0, 1)),
        size: clamp(h * 1.15, 0.008, 0.06), color: S.opts.color, patch: S.opts.patch
      });
      n++;
    });
    S.selected = null;
    render(); ensureBg();
    return n;
  }

  function addBoxCentered() {
    var p = page(); if (!p) { if (S.onStatus) S.onStatus('먼저 악보를 불러와 주세요'); return; }
    snapshot();
    var b = { id: uid(), orig: 'G', x: 0.45, y: 0.2, w: 0.07, h: 0.032, size: 0.024,
      color: S.opts.color, patch: S.opts.patch };
    p.boxes.push(b);
    S.selected = b.id;
    render(); ensureBg();
    if (S.onSelect) S.onSelect(b);
  }

  function setBoxText(id, text) {
    var b = getBox(id); if (!b) return;
    snapshot();
    var t = String(text || '').trim();
    /* 지금 전조된 상태에서 고친 코드는 '원곡 기준'으로 되돌려 저장한다 */
    b.orig = S.opts.semis ? C.transposeLine(t, -S.opts.semis, S.opts.mode, S.opts.keyMode) : t;
    render(); emit();
  }
  function moveBox(id, dir) {
    var p = page(); if (!p) return;
    var i = p.boxes.findIndex(function (b) { return b.id === id; });
    var j = i + dir;
    if (i < 0 || j < 0 || j >= p.boxes.length) return;
    snapshot();
    var t = p.boxes[i]; p.boxes[i] = p.boxes[j]; p.boxes[j] = t;
    render();
  }
  function deleteBox(id) {
    var p = page(); if (!p) return;
    var i = p.boxes.findIndex(function (b) { return b.id === id; });
    if (i < 0) return;
    snapshot();
    p.boxes.splice(i, 1);
    S.selected = null;
    render(); emit();
  }

  function setOpts(o) {
    var redraw = false;
    Object.keys(o || {}).forEach(function (k) {
      if (S.opts[k] !== o[k]) { S.opts[k] = o[k]; redraw = true; }
    });
    if (!redraw) return;
    /* 글자색·가리기 방식은 새로 놓는 박스의 기본값이자, 지금 박스에도 바로 반영 */
    if ('color' in o || 'patch' in o) {
      var p = page();
      if (p) p.boxes.forEach(function (b) {
        if (S.selected === b.id) { if ('color' in o) b.color = o.color; if ('patch' in o) b.patch = o.patch; }
      });
    }
    render();
  }

  global.ScoreEditor = {
    state: S,
    set onChange(fn) { S.onChange = fn; },
    get onChange() { return S.onChange; },
    set onSelect(fn) { S.onSelect = fn; },
    get onSelect() { return S.onSelect; },
    set onStatus(fn) { S.onStatus = fn; },
    get onStatus() { return S.onStatus; },
    mount: function (stage, tabs) { S.stage = stage; S.tabs = tabs; render(); },
    render: render,
    addFiles: addFiles,
    addChords: addChords,
    addBoxCentered: addBoxCentered,
    setOpts: setOpts,
    setPage: function (i) { if (i >= 0 && i < S.pages.length) { S.index = i; S.selected = null; render(); } },
    pages: function () { return S.pages; },
    current: page,
    clear: function () { S.pages = []; S.index = 0; S.selected = null; S.undoStack = []; render(); },
    undo: undo,
    canUndo: function () { return S.undoStack.length > 0; },
    setSelected: function (id) { S.selected = id; render(); },
    selected: function () { return S.selected ? getBox(S.selected) : null; },
    setBoxText: setBoxText, moveBox: moveBox, deleteBox: deleteBox,
    exportPng: exportPng, printAll: printAll,
    sampleAll: function () { var p = page(); if (!p) return; p.boxes.forEach(function (b) { b.bg = ''; }); ensureBg(); render(); },
    setPen: function (on) { S.pen = !!on; S.addMode = false; render(); },
    setAddMode: function (on) { S.addMode = !!on; S.pen = false; render(); }
  };
})(window);
