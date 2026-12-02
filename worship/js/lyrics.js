/* 가사 → 예배 슬라이드
   - 구간(#1절·#후렴…)과 송폼 순서로 슬라이드 목록을 만든다.
   - 화면 미리보기와 PPTX가 같은 목록·같은 배경을 쓴다. */
(function (global) {
  'use strict';

  var SLW = 13.333333, SLH = 7.5;

  var THEMES = {
    navy:   { name: '깊은 남색', text: '#ffffff', tag: '#e7d9b8', light: false },
    black:  { name: '검정',      text: '#ffffff', tag: '#d9cfae', light: false },
    cross:  { name: '남색 + 십자가', text: '#ffffff', tag: '#e7d9b8', light: false },
    warm:   { name: '따뜻한 빛',  text: '#fff8ec', tag: '#ffd9a0', light: false },
    nature: { name: '자연',      text: '#ffffff', tag: '#dff0d8', light: false },
    light:  { name: '밝은 배경',  text: '#1b2434', tag: '#8a6d2f', light: true },
    kids:   { name: '유치부·주일학교', text: '#ffffff', tag: '#fff3b0', light: false }
  };

  /* ── 배경 그리기 (미리보기와 PPTX가 같은 그림을 쓴다) ── */
  function themeCanvas(theme, w, h) {
    w = w || 1920; h = h || 1080;
    var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    var x = cv.getContext('2d');
    var g, i;
    function grad(y0, y1, stops) {
      var gg = x.createLinearGradient(0, y0, 0, y1);
      stops.forEach(function (s) { gg.addColorStop(s[0], s[1]); });
      return gg;
    }
    if (theme === 'black') {
      x.fillStyle = '#000'; x.fillRect(0, 0, w, h);
      var rg = x.createRadialGradient(w / 2, h * 0.42, 10, w / 2, h * 0.42, h * 0.95);
      rg.addColorStop(0, 'rgba(40,50,70,.55)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = rg; x.fillRect(0, 0, w, h);
    } else if (theme === 'cross') {
      x.fillStyle = grad(0, h, [[0, '#1b2c4d'], [0.55, '#0e1a30'], [1, '#070d19']]); x.fillRect(0, 0, w, h);
      var r2 = x.createRadialGradient(w * 0.5, h * 0.36, 20, w * 0.5, h * 0.36, h * 0.8);
      r2.addColorStop(0, 'rgba(194,160,88,.22)'); r2.addColorStop(1, 'rgba(194,160,88,0)');
      x.fillStyle = r2; x.fillRect(0, 0, w, h);
      x.save();
      x.globalAlpha = 0.30; x.strokeStyle = '#e7d9b8'; x.lineCap = 'round';
      x.lineWidth = w * 0.012;
      x.beginPath(); x.moveTo(w * 0.5, h * 0.20); x.lineTo(w * 0.5, h * 0.80); x.stroke();
      x.beginPath(); x.moveTo(w * 0.40, h * 0.34); x.lineTo(w * 0.60, h * 0.34); x.stroke();
      x.restore();
      var vg = x.createRadialGradient(w / 2, h / 2, h * 0.35, w / 2, h / 2, h * 0.95);
      vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.45)');
      x.fillStyle = vg; x.fillRect(0, 0, w, h);
    } else if (theme === 'warm') {
      x.fillStyle = grad(0, h, [[0, '#3a1f12'], [0.45, '#20120c'], [1, '#0d0705']]); x.fillRect(0, 0, w, h);
      var rg2 = x.createRadialGradient(w * 0.5, h * 0.18, 10, w * 0.5, h * 0.18, h * 0.9);
      rg2.addColorStop(0, 'rgba(255,196,120,.45)'); rg2.addColorStop(0.4, 'rgba(226,140,70,.16)'); rg2.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = rg2; x.fillRect(0, 0, w, h);
      /* 작은 빛 입자 */
      for (i = 0; i < 70; i++) {
        x.globalAlpha = 0.06 + Math.random() * 0.18;
        x.fillStyle = '#ffd9a0';
        var rr = Math.random() * w * 0.003 + 1;
        x.beginPath(); x.arc(Math.random() * w, Math.random() * h * 0.8, rr, 0, Math.PI * 2); x.fill();
      }
      x.globalAlpha = 1;
    } else if (theme === 'nature') {
      x.fillStyle = grad(0, h, [[0, '#16324a'], [0.5, '#2b5f63'], [1, '#123a34']]); x.fillRect(0, 0, w, h);
      /* 하늘 빛 */
      var rg3 = x.createRadialGradient(w * 0.72, h * 0.18, 10, w * 0.72, h * 0.18, h * 0.7);
      rg3.addColorStop(0, 'rgba(255,236,190,.35)'); rg3.addColorStop(1, 'rgba(255,236,190,0)');
      x.fillStyle = rg3; x.fillRect(0, 0, w, h);
      /* 언덕 */
      x.fillStyle = 'rgba(12,44,38,.85)';
      x.beginPath(); x.moveTo(0, h * 0.82);
      for (i = 0; i <= 20; i++) {
        var px = (i / 20) * w;
        x.lineTo(px, h * 0.82 + Math.sin(i * 0.9) * h * 0.02 - (i / 20) * h * 0.03);
      }
      x.lineTo(w, h); x.lineTo(0, h); x.closePath(); x.fill();
      x.fillStyle = 'rgba(6,28,26,.9)';
      x.beginPath(); x.moveTo(0, h * 0.9);
      for (i = 0; i <= 16; i++) {
        var px2 = (i / 16) * w;
        x.lineTo(px2, h * 0.9 - Math.sin(i * 1.3 + 1) * h * 0.018);
      }
      x.lineTo(w, h); x.lineTo(0, h); x.closePath(); x.fill();
    } else if (theme === 'light') {
      x.fillStyle = grad(0, h, [[0, '#fffdf6'], [0.6, '#f7f1e2'], [1, '#efe6d2']]); x.fillRect(0, 0, w, h);
      var rg4 = x.createRadialGradient(w * 0.5, h * 0.1, 10, w * 0.5, h * 0.1, h);
      rg4.addColorStop(0, 'rgba(255,255,255,.9)'); rg4.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = rg4; x.fillRect(0, 0, w, h);
      x.strokeStyle = 'rgba(194,160,88,.35)'; x.lineWidth = w * 0.0012;
      x.strokeRect(w * 0.035, h * 0.05, w * 0.93, h * 0.9);
    } else if (theme === 'kids') {
      x.fillStyle = grad(0, h, [[0, '#2f7fd0'], [0.55, '#35a7c8'], [1, '#5fc7a8']]); x.fillRect(0, 0, w, h);
      var cols = ['#fff3b0', '#ffe08a', '#ffffff', '#ff9fb2', '#a9e5ff'];
      for (i = 0; i < 46; i++) {
        x.globalAlpha = 0.35 + Math.random() * 0.5;
        x.fillStyle = cols[i % cols.length];
        var cx0 = Math.random() * w, cy0 = Math.random() * h * 0.85;
        var rr2 = Math.random() * w * 0.006 + w * 0.001;
        x.beginPath(); x.arc(cx0, cy0, rr2, 0, Math.PI * 2); x.fill();
      }
      x.globalAlpha = 1;
      /* 아래쪽 물결 */
      x.fillStyle = 'rgba(255,255,255,.18)';
      x.beginPath(); x.moveTo(0, h * 0.88);
      for (i = 0; i <= 12; i++) x.lineTo((i / 12) * w, h * 0.88 + Math.sin(i * 1.2) * h * 0.02);
      x.lineTo(w, h); x.lineTo(0, h); x.closePath(); x.fill();
    } else { /* navy */
      x.fillStyle = grad(0, h, [[0, '#22375c'], [0.5, '#122039'], [1, '#070d19']]); x.fillRect(0, 0, w, h);
      var rg5 = x.createRadialGradient(w * 0.5, h * 0.28, 10, w * 0.5, h * 0.28, h * 0.95);
      rg5.addColorStop(0, 'rgba(120,160,220,.18)'); rg5.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = rg5; x.fillRect(0, 0, w, h);
      var vg2 = x.createRadialGradient(w / 2, h / 2, h * 0.4, w / 2, h / 2, h);
      vg2.addColorStop(0, 'rgba(0,0,0,0)'); vg2.addColorStop(1, 'rgba(0,0,0,.42)');
      x.fillStyle = vg2; x.fillRect(0, 0, w, h);
    }
    return cv;
  }

  var FONT_CSS = {
    '맑은 고딕': '"Malgun Gothic","맑은 고딕","Apple SD Gothic Neo","Noto Sans KR",sans-serif',
    '나눔고딕': '"NanumGothic","나눔고딕","Malgun Gothic","Noto Sans KR",sans-serif',
    'Noto Sans KR': '"Noto Sans KR","Noto Sans CJK KR","Malgun Gothic",sans-serif',
    '바탕': '"Batang","바탕","NanumMyeongjo",serif',
    '나눔명조': '"NanumMyeongjo","나눔명조","Batang",serif'
  };
  function fontCss(name) { return FONT_CSS[name] || FONT_CSS['맑은 고딕']; }

  /* ── 가사 나누기 ── */
  function parse(text) {
    var lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
    var secs = [], cur = null;
    var TAG = /^\s*(?:#|\[)?\s*(1절|2절|3절|4절|5절|후렴|후렴절|브릿지|브리지|엔딩|인트로|간주|마지막|도입|전주|후주|refrain|bridge|intro|ending|verse\s*\d*|chorus)\s*(?:\])?\s*[:：]?\s*$/i;
    function push(tag) { if (cur && (cur.lines.join('').trim() || cur.tag)) secs.push(cur); cur = { tag: tag, lines: [] }; }
    lines.forEach(function (ln) {
      var m = TAG.exec(ln);
      if (m) { push(m[1]); return; }
      if (!cur) cur = { tag: (secs.length + 1) + '절', lines: [] };
      cur.lines.push(ln.replace(/\s+$/, ''));
    });
    if (cur && (cur.lines.join('').trim() || secs.length === 0)) secs.push(cur);
    /* 앞뒤 빈 줄 정리 */
    secs.forEach(function (s) {
      while (s.lines.length && !s.lines[0].trim()) s.lines.shift();
      while (s.lines.length && !s.lines[s.lines.length - 1].trim()) s.lines.pop();
    });
    return secs.filter(function (s) { return s.lines.length || s.tag; });
  }

  function normTag(t) {
    var s = String(t || '').trim();
    if (/^후렴/i.test(s)) return '후렴';
    if (/^브[릿리]지/i.test(s)) return '브릿지';
    if (/^엔딩|마지막/i.test(s)) return '엔딩';
    if (/^인트로|전주|도입/i.test(s)) return '인트로';
    if (/^간주/i.test(s)) return '간주';
    if (/^chorus/i.test(s)) return '후렴';
    if (/^bridge/i.test(s)) return '브릿지';
    if (/^ending/i.test(s)) return '엔딩';
    if (/^verse/i.test(s)) return '1절';
    return s;
  }

  /* 가사를 몇 줄씩 끊어 슬라이드로 */
  function chunk(lines, per) {
    var out = [], cur = [];
    per = Math.max(1, per || 4);
    var countLines = 0;
    lines.forEach(function (ln) {
      if (!ln.trim()) {
        if (cur.length) { out.push(cur); cur = []; }
        return;
      }
      cur.push(ln);
      if (cur.length >= per) { out.push(cur); cur = []; }
    });
    if (cur.length) out.push(cur);
    return out;
  }

  /* 글자 폭 어림 — PPTX·미리보기가 같은 크기로 줄어들게 */
  function widthPt(line, size) {
    var w = 0;
    for (var i = 0; i < line.length; i++) {
      var c = line[i], code = line.charCodeAt(i);
      if (code >= 0xAC00 && code <= 0xD7A3) w += 1.0;
      else if (/[A-Z]/.test(c)) w += 0.68;
      else if (/[a-z]/.test(c)) w += 0.52;
      else if (/[0-9]/.test(c)) w += 0.56;
      else if (c === ' ') w += 0.30;
      else w += 0.5;
    }
    return w * size;
  }
  /* 한 장에 들어가도록 크기를 줄인다 (상자 11.5in × 5.5in 기준) */
  function fitLyric(lines, base) {
    var maxW = 11.5 * 72, maxH = 5.5 * 72, size = base;
    while (size > 14) {
      var widest = 0;
      lines.forEach(function (l) { widest = Math.max(widest, widthPt(l, size)); });
      if (widest <= maxW && lines.length * size * 1.35 <= maxH) break;
      size -= 1;
    }
    return size;
  }

  function designOf(song) {
    var d = (song && song.design) || {};
    return {
      theme: d.theme || 'navy', font: d.font || '맑은 고딕', size: Number(d.size) || 40,
      lines: Number(d.lines) || 4, title: d.title !== false, tag: d.tag !== false,
      outline: d.outline !== false, shadow: d.shadow !== false, amen: d.amen !== false
    };
  }

  /* 한 곡 → 슬라이드 목록 */
  function slidesForSong(song) {
    var d = designOf(song);
    var secs = parse(song.lyrics || '');
    var byTag = {};
    secs.forEach(function (s) { var t = normTag(s.tag); if (!byTag[t]) byTag[t] = s; byTag[s.tag] = s; });

    var form = Array.isArray(song.form) && song.form.length ? song.form : defaultForm(secs);
    var out = [];
    if (d.title && (song.title || '').trim()) {
      out.push({ kind: 'title', title: song.title, key: song.target || song.key || '', tag: '', lines: [] });
    }
    var seq = 0;
    form.forEach(function (f) {
      var s = byTag[normTag(f.tag)] || byTag[f.tag];
      if (!s || !s.lines.length) return;
      var rep = Math.max(1, Math.min(8, Number(f.repeat) || 1));
      for (var r = 0; r < rep; r++) {
        var parts = chunk(s.lines, d.lines);
        parts.forEach(function (pl, pi) {
          seq++;
          out.push({
            kind: 'lyric', songTitle: song.title, tag: s.tag + (rep > 1 ? ' ' + (r + 1) + '회' : ''),
            label: s.tag + (rep > 1 ? ' (' + (r + 1) + ')' : ''),
            lines: pl, size: fitLyric(pl, d.size), no: seq, last: pi === parts.length - 1 && r === rep - 1
          });
        });
      }
    });
    if (!out.some(function (s) { return s.kind === 'lyric'; }) && secs.length) {
      /* 송폼이 비어 있으면 그냥 순서대로 */
      secs.forEach(function (s) {
        chunk(s.lines, d.lines).forEach(function (pl) {
          out.push({ kind: 'lyric', songTitle: song.title, tag: s.tag, label: s.tag, lines: pl, size: fitLyric(pl, d.size) });
        });
      });
    }
    if (d.amen) out.push({ kind: 'amen', title: '아멘', lines: [] });
    return out;
  }

  function defaultForm(secs) {
    var tags = secs.map(function (s) { return { tag: s.tag, repeat: 1 }; });
    var hasChorus = tags.some(function (t) { return normTag(t.tag) === '후렴'; });
    if (!hasChorus) return tags;
    /* 1절 → 후렴 → 2절 → 후렴 → … */
    var verses = tags.filter(function (t) { return /절/.test(normTag(t.tag)); });
    var chorus = tags.filter(function (t) { return normTag(t.tag) === '후렴'; });
    var etc = tags.filter(function (t) { return verses.indexOf(t) < 0 && chorus.indexOf(t) < 0; });
    var out = [];
    verses.forEach(function (v) { out.push(v); out.push({ tag: chorus[0].tag, repeat: 1 }); });
    if (!verses.length) out = out.concat(chorus);
    return out.concat(etc);
  }

  /* 미리보기 그리기 */
  function paint(el, slide, design, bgUrl) {
    var th = THEMES[design.theme] || THEMES.navy;
    el.style.backgroundImage = bgUrl ? 'url("' + bgUrl + '")' : 'none';
    var w = el.clientWidth || 640, h = el.clientHeight || w * 9 / 16;
    var pxPerPt = (w / SLW) / 72;
    var fs = Math.max(9, (slide && slide.size ? slide.size : design.size) * pxPerPt);
    el.innerHTML = '';
    if (!slide) { el.innerHTML = '<div class="titleslide"><b>곡을 골라 주세요</b><span>가사를 넣으면 슬라이드가 만들어집니다</span></div>'; return; }
    if (slide.kind === 'title') {
      var d = document.createElement('div');
      d.className = 'titleslide';
      var b = document.createElement('b');
      b.textContent = slide.title;
      b.style.color = th.text; b.style.fontFamily = fontCss(design.font);
      b.style.fontSize = Math.round(fs * 1.35) + 'px';
      if (design.outline && !th.light) b.style.textShadow = '0 3px 12px rgba(0,0,0,.5)';
      var sp = document.createElement('span');
      sp.textContent = (slide.key ? 'Key ' + slide.key : '');
      sp.style.color = th.tag; sp.style.fontFamily = fontCss(design.font);
      d.appendChild(b);
      if (sp.textContent) d.appendChild(sp);
      el.appendChild(d);
      return;
    }
    if (slide.kind === 'amen') {
      var a = document.createElement('div');
      a.className = 'titleslide';
      var t = document.createElement('b');
      t.textContent = '아멘';
      t.style.color = th.text; t.style.fontFamily = fontCss(design.font);
      t.style.fontSize = Math.round(fs * 1.45) + 'px';
      a.appendChild(t); el.appendChild(a);
      return;
    }
    if (design.tag) {
      var lab = document.createElement('div');
      lab.className = 'tagline'; lab.textContent = slide.tag || '';
      lab.style.color = th.tag; lab.style.fontFamily = fontCss(design.font);
      el.appendChild(lab);
    }
    var wrap = document.createElement('div');
    wrap.className = 'lyr';
    var p = document.createElement('p');
    p.className = 'lines';
    p.textContent = (slide.lines || []).join('\n');
    p.style.color = th.text;
    p.style.fontFamily = fontCss(design.font);
    p.style.fontSize = Math.round(fs) + 'px';
    p.style.lineHeight = '1.28';
    if (design.shadow && !th.light) p.style.textShadow = '0 3px 14px rgba(0,0,0,.6)';
    if (design.outline) {
      p.style.webkitTextStroke = th.light ? '0' : (Math.max(1, fs * 0.02).toFixed(1) + 'px rgba(0,0,0,.55)');
      p.style.paintOrder = 'stroke fill';
    }
    wrap.appendChild(p);
    el.appendChild(wrap);
  }

  global.WorshipLyrics = {
    THEMES: THEMES, SLW: SLW, SLH: SLH,
    themeCanvas: themeCanvas, fontCss: fontCss,
    parse: parse, normTag: normTag, chunk: chunk,
    designOf: designOf, slidesForSong: slidesForSong, defaultForm: defaultForm,
    paint: paint
  };
})(window);
