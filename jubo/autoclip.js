/* ══════════════════════════════════════════════════════════════════════
   덕신교회 주보 · 말씀 — AutoClip (쇼츠 도우미)
   · 참고 쇼츠 사진·영상에서 색을 뽑아 9:16 테마로 (스타일 복제)
   · AutoClip 스타일 프리셋 · 하이라이트 문장 추천
   · 쇼츠 커버(1080×1920) · 게시 문구·해시태그
   모두 브라우저 안에서만 돕니다. 서버·구독 없음. Gemini 키는 있으면 보조로만.
   ══════════════════════════════════════════════════════════════════════ */
(function (root) {
  'use strict';

  var STORE = 'djubo.styles.v1';      /* 내가 저장한 쇼츠 스타일 */
  var GEM = 'djubo.gem';              /* 관리자 화면에서 넣은 무료 Gemini 키 */

  /* ── AutoClip 프리셋 (테마 + 자막 연출 + 등장 효과) ─────────────── */
  var PRESETS = [
    { key: 'classic', label: '기본 네이비', sub: '지금까지 쓰던 차분한 말씀 숏츠', theme: 'navy', style: 'bold', layout: 'classic', anim: 'fade' },
    { key: 'viral', label: '바이럴 노랑', sub: '상단 훅 + 노란 형광 강조', theme: 'viral', style: 'bold', layout: 'autoclip', anim: 'seq' },
    { key: 'cinema', label: '시네마 큰 제목', sub: '영화 예고편 같은 대형 타이틀', theme: 'cinema', style: 'light', layout: 'autoclip', anim: 'fade' },
    { key: 'warm', label: '따뜻한 묵상 카드', sub: '아이보리 배경 + 차분한 자막', theme: 'warm', style: 'gold', layout: 'autoclip', anim: 'seq' },
    { key: 'dawn', label: '새벽 남색', sub: '새벽 기도회 느낌의 남색', theme: 'dawn', style: 'bold', layout: 'classic', anim: 'fade' }
  ];

  /* ── 색 도구 ──────────────────────────────────────────────────── */
  function rgbHex(r, g, b) {
    function h(v) { v = Math.max(0, Math.min(255, Math.round(v))); return ('0' + v.toString(16)).slice(-2); }
    return '#' + h(r) + h(g) + h(b);
  }
  function hexRgb(hex) {
    var s = String(hex || '').replace('#', '');
    if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
    return { r: parseInt(s.slice(0, 2), 16) || 0, g: parseInt(s.slice(2, 4), 16) || 0, b: parseInt(s.slice(4, 6), 16) || 0 };
  }
  function rgba(hex, a) { var c = hexRgb(hex); return 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',' + a + ')'; }
  function lum(hex) {
    var c = hexRgb(hex);
    function f(v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  }
  function rgb2hsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b);
    var h = 0, s = 0, l = (max + min) / 2;
    if (max !== min) {
      var d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = ((g - b) / d) % 6;
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60; if (h < 0) h += 360;
    }
    return { h: h, s: s, l: l };
  }
  function hsl2rgb(h, s, l) {
    h = ((h % 360) + 360) % 360; s = Math.max(0, Math.min(1, s)); l = Math.max(0, Math.min(1, l));
    var c = (1 - Math.abs(2 * l - 1)) * s;
    var x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    var m = l - c / 2;
    var r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
  }
  function mix(hex, target, amt) {
    var a = hexRgb(hex), b = hexRgb(target);
    return rgbHex(a.r + (b.r - a.r) * amt, a.g + (b.g - a.g) * amt, a.b + (b.b - a.b) * amt);
  }
  /* 배경과 잘 보이도록 밝기만 조절 */
  function readable(hex, against) {
    var c = hexRgb(hex), hsl = rgb2hsl(c.r, c.g, c.b);
    var diff = Math.abs(lum(hex) - lum(against));
    var guard = 0;
    while (diff < 0.28 && guard < 24) {
      hsl.l += (lum(against) < 0.5 ? 0.035 : -0.035);
      hsl.l = Math.max(0.08, Math.min(0.92, hsl.l));
      var n = hsl2rgb(hsl.h, Math.max(hsl.s, 0.55), hsl.l);
      hex = rgbHex(n.r, n.g, n.b);
      var nd = Math.abs(lum(hex) - lum(against));
      if (nd <= diff) break;
      diff = nd; guard++;
    }
    return hex;
  }

  /* ── 참고 이미지·영상 → 팔레트 ───────────────────────────────── */
  function paletteFromSource(src) {
    var cv = document.createElement('canvas');
    cv.width = 64; cv.height = 64;
    var ctx = cv.getContext('2d', { willReadFrequently: true });
    try { ctx.drawImage(src, 0, 0, 64, 64); } catch (e) { return null; }
    var d;
    try { d = ctx.getImageData(0, 0, 64, 64).data; } catch (e) { return null; }

    var map = {}, total = 0, sumL = 0;
    for (var i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 48) continue;
      var r = d[i], g = d[i + 1], b = d[i + 2];
      var key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      var e = map[key] || (map[key] = { n: 0, r: 0, g: 0, b: 0 });
      e.n++; e.r += r; e.g += g; e.b += b; total++;
      sumL += (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    }
    if (!total) return null;

    var list = Object.keys(map).map(function (k) {
      var e = map[k];
      return { n: e.n, r: e.r / e.n, g: e.g / e.n, b: e.b / e.n, hex: rgbHex(e.r / e.n, e.g / e.n, e.b / e.n) };
    }).sort(function (a, b) { return b.n - a.n; });

    var dominant = list[0].hex;
    var avgL = sumL / total;

    var accent = null, bestScore = -1;
    list.slice(0, 40).forEach(function (c) {
      var hsl = rgb2hsl(c.r, c.g, c.b);
      var contrast = Math.abs(lum(c.hex) - lum(dominant));
      var share = Math.min(0.35, c.n / total);
      var score = hsl.s * 2.4 + contrast * 1.3 + share * 0.8;
      if (hsl.s > 0.15 && score > bestScore) { bestScore = score; accent = c.hex; }
    });
    if (!accent) {
      var dh = rgb2hsl.apply(null, [hexRgb(dominant).r, hexRgb(dominant).g, hexRgb(dominant).b]);
      var na = hsl2rgb(avgL < 0.5 ? 44 : 32, 0.78, avgL < 0.5 ? 0.68 : 0.42);
      accent = rgbHex(na.r, na.g, na.b);
    }

    /* 보조색 : 주된 색과 확실히 다른 색 */
    var secondary = null;
    for (var j = 1; j < Math.min(30, list.length); j++) {
      var h1 = rgb2hsl(hexRgb(dominant).r, hexRgb(dominant).g, hexRgb(dominant).b);
      var c2 = list[j], h2 = rgb2hsl(c2.r, c2.g, c2.b);
      var hueDiff = Math.abs(h1.h - h2.h);
      if (hueDiff > 180) hueDiff = 360 - hueDiff;
      if (hueDiff > 35 || Math.abs(h1.l - h2.l) > 0.25) { secondary = c2.hex; break; }
    }
    if (!secondary) secondary = mix(dominant, avgL < 0.5 ? '#ffffff' : '#000000', 0.3);

    var swatches = [dominant, accent, secondary].concat(list.slice(1, 6).map(function (x) { return x.hex; }));
    var uniq = [];
    swatches.forEach(function (h) { if (uniq.indexOf(h) < 0) uniq.push(h); });

    return {
      dark: avgL < 0.5, dominant: dominant, accent: readable(accent, avgL < 0.5 ? dominant : mix(dominant, '#ffffff', 0.4)),
      secondary: secondary, colors: uniq.slice(0, 6), brightness: avgL
    };
  }

  /* 팔레트 → 숏츠 테마 (SHORTS.THEMES 와 같은 모양) */
  function themeFromPalette(p, name) {
    var dark = p.dark;
    var bg1 = dark ? mix(p.dominant, '#ffffff', 0.10) : mix(p.dominant, '#ffffff', 0.24);
    var bg2 = dark ? mix(p.dominant, '#000000', 0.62) : mix(p.dominant, '#000000', 0.07);
    var accent = p.accent;
    var markerText = lum(accent) > 0.5 ? '#16130d' : '#fffdf6';
    return {
      name: name || '내 스타일',
      bg: [bg1, bg2],
      accent: accent,
      text: dark ? '#fffdf6' : '#241f17',
      sub: dark ? 'rgba(255,253,246,.72)' : 'rgba(45,38,26,.72)',
      frame: rgba(accent, dark ? 0.5 : 0.42),
      glow: rgba(accent, dark ? 0.2 : 0.16),
      chip: rgba(accent, 0.16),
      marker: accent,
      markerText: markerText,
      heroScale: 1.04,
      custom: true,
      from: 'clone'
    };
  }

  /* ── 저장한 스타일 (localStorage) ─────────────────────────────── */
  function loadStyles() {
    try {
      var raw = localStorage.getItem(STORE);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }
  function saveStyles(arr) {
    try { localStorage.setItem(STORE, JSON.stringify(arr.slice(0, 12))); return true; } catch (e) { return false; }
  }
  function addStyle(name, theme, palette) {
    var arr = loadStyles();
    var id = 'my' + Date.now().toString(36);
    arr.unshift({ id: id, name: name, theme: theme, palette: palette || null, at: Date.now() });
    saveStyles(arr);
    return id;
  }
  function removeStyle(id) {
    saveStyles(loadStyles().filter(function (s) { return s.id !== id; }));
  }

  /* 저장한 스타일을 SHORTS 테마 목록에 올립니다 */
  function registerSaved() {
    if (!root.SHORTS || !root.SHORTS.registerTheme) return;
    loadStyles().forEach(function (s) {
      if (!s || !s.theme) return;
      var th = JSON.parse(JSON.stringify(s.theme));
      th.name = s.name || th.name;
      th.custom = true;
      root.SHORTS.registerTheme(s.id, th);
    });
  }

  /* ── 파일 → 이미지/영상 ───────────────────────────────────────── */
  function fileToImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { resolve({ img: img, url: url }); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('사진을 열지 못했습니다')); };
      img.src = url;
    });
  }
  function fileToFrame(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var v = document.createElement('video');
      v.muted = true; v.playsInline = true; v.preload = 'metadata';
      var done = false;
      function finish() {
        if (done) return; done = true;
        try {
          var cv = document.createElement('canvas');
          var w = v.videoWidth || 720, h = v.videoHeight || 1280;
          var s = Math.min(1, 720 / Math.max(w, h));
          cv.width = Math.round(w * s); cv.height = Math.round(h * s);
          cv.getContext('2d').drawImage(v, 0, 0, cv.width, cv.height);
          resolve({ img: cv, url: url });
        } catch (e) { URL.revokeObjectURL(url); reject(e); }
      }
      v.onloadeddata = function () { try { v.currentTime = Math.min(0.4, (v.duration || 1) / 3); } catch (e) { finish(); } };
      v.onseeked = finish;
      v.onerror = function () { URL.revokeObjectURL(url); reject(new Error('영상을 열지 못했습니다')); };
      setTimeout(finish, 2500);
      v.src = url;
    });
  }

  function shrinkDataURL(img, max) {
    var w = img.naturalWidth || img.width || 720;
    var h = img.naturalHeight || img.height || 1280;
    var s = Math.min(1, (max || 720) / Math.max(w, h));
    var cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(w * s));
    cv.height = Math.max(1, Math.round(h * s));
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    return cv.toDataURL('image/jpeg', 0.82);
  }

  /* ── Gemini(무료 키) 보조 : 분위기·자막 배치 추천 ─────────────── */
  function gemKey() {
    try {
      var raw = localStorage.getItem(GEM);
      if (!raw) return '';
      var v = JSON.parse(raw);
      return typeof v === 'string' ? v.trim() : '';
    } catch (e) { return ''; }
  }

  function aiHint(img, opts) {
    var key = gemKey();
    if (!key) return Promise.resolve(null);
    var dataUrl;
    try { dataUrl = shrinkDataURL(img, 720); } catch (e) { return Promise.resolve(null); }
    var base = dataUrl.split(',')[1] || '';
    var mime = (dataUrl.match(/^data:([^;]+)/) || [])[1] || 'image/jpeg';
    var prompt = '너는 한국 교회 유튜브 쇼츠 편집 도우미다. 첨부한 참고 쇼츠 화면을 보고 아래 JSON만 답하라.\n' +
      '{"mood":"한 단어 분위기","hook":"상단에 올릴 짧은 훅 문구 제안(20자 이내)","sub":"하단 자막 문구 제안(35자 이내)","font":"글씨 느낌(굵은 고딕·명조 등)","layout":"자막 배치 한 줄 설명","accent":"#RRGGBB 강조색"}';
    if (opts && opts.sermonTitle) prompt += '\n이번 설교 제목: ' + opts.sermonTitle;
    return fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=' + encodeURIComponent(key), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }, { inlineData: { mimeType: mime, data: base } }] }],
        generationConfig: { temperature: 0.5, responseMimeType: 'application/json' }
      })
    }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      var t = j && j.candidates && j.candidates[0] && j.candidates[0].content &&
        j.candidates[0].content.parts && j.candidates[0].content.parts[0].text;
      if (!t) return null;
      var m = t.match(/\{[\s\S]*\}/);
      return m ? JSON.parse(m[0]) : null;
    }).catch(function () { return null; });
  }

  /* ── 하이라이트 문장 추천 ─────────────────────────────────────── */
  var KEYWORDS = ['주님', '하나님', '우리', '여러분', '사랑', '생명', '믿음', '소망', '은혜',
    '말씀', '교회', '함께', '부르심', '복', '기도', '마음', '가정', '십자가', '성령', '기쁨'];

  function splitSentences(text) {
    var t = String(text || '').replace(/\s+/g, ' ').trim();
    var out = [], buf = '';
    for (var i = 0; i < t.length; i++) {
      var ch = t[i];
      buf += ch;
      if (/[.!?。]/.test(ch) && (i + 1 >= t.length || t[i + 1] === ' ')) {
        out.push(buf.trim()); buf = '';
      }
    }
    if (buf.trim()) out.push(buf.trim());
    return out.filter(function (s) { return s.length >= 8; });
  }

  function scoreSentence(s, idx) {
    var n = s.length, sc = 0;
    if (n >= 18 && n <= 46) sc += 1.1;
    if (n > 70) sc -= 1.2;
    if (n < 14) sc -= 0.8;
    if (/(하라|하십시오|합니다|입니다|됩니다|주세요|ㅂ니다|까|세|라)$/.test(s.replace(/["'”’)]+$/, ''))) sc += 0.9;
    var hits = 0;
    KEYWORDS.forEach(function (k) { if (s.indexOf(k) >= 0 && hits < 3) { hits++; } });
    sc += hits * 0.8;
    if (idx === 0) sc += 0.5;
    if (/[‘’“”"]/.test(s)) sc += 0.2;
    return sc;
  }

  function recommend(opt) {
    opt = opt || {};
    var cands = [];
    function add(text, label, kind) {
      var t = String(text || '').replace(/\s+/g, ' ').replace(/^[\s"'“”‘’]+|[\s"'“”‘’]+$/g, '').trim();
      if (t.length < 10) return;
      cands.push({ text: t, label: label, kind: kind || 'sentence' });
    }

    /* 1) 유튜브 자막에서 잡은 구간 문장 */
    (opt.ytHl || []).forEach(function (h) {
      add(h.text, '영상 ' + (h.title || ''), 'video');
    });
    /* 2) 설교 원고 */
    splitSentences(opt.manuscript).forEach(function (s) { add(s, '원고', 'manuscript'); });
    /* 3) 요약 문단 */
    (opt.summary || []).forEach(function (p) {
      splitSentences(p).forEach(function (s) { add(s, '요약', 'summary'); });
    });
    /* 4) 핵심 포인트 */
    (opt.points || []).forEach(function (p) {
      if (p && p.title) add(p.title, '포인트', 'point');
      if (p && p.text) add(p.text, '포인트', 'point');
    });

    var seen = {}, scored = [];
    cands.forEach(function (c, i) {
      var sig = c.text.replace(/[^가-힣0-9]/g, '').slice(0, 12);
      if (!sig || seen[sig]) return;
      seen[sig] = 1;
      scored.push({ text: c.text, label: c.label, kind: c.kind, score: scoreSentence(c.text, i) + (c.kind === 'video' ? 0.4 : 0) });
    });
    scored.sort(function (a, b) { return b.score - a.score; });
    return scored.slice(0, 5);
  }

  /* 자막에 넣기 좋은 짧은 훅 */
  function hookOf(text) {
    var t = String(text || '').replace(/^[\s"'“”‘’]+|[\s"'“”‘’]+$/g, '').replace(/\s+/g, ' ').trim();
    var first = t.split(/[,·，、]/)[0].trim();
    if (first.length >= 8 && first.length <= 24) return first;
    if (t.length <= 22) return t;
    var cut = t.slice(0, 21);
    var sp = cut.lastIndexOf(' ');
    if (sp > 8) cut = cut.slice(0, sp);
    return cut.replace(/[,.。]$/, '') + '…';
  }

  /* ── 게시 문구·해시태그 ───────────────────────────────────────── */
  function firstSentence(t) {
    var m = String(t || '').match(/^[^.?!。]{10,120}[.?!。]/);
    return m ? m[0] : String(t || '').slice(0, 110);
  }

  function hashtags(ctx, max) {
    var sm = ctx.sermon || {}, pass = String(sm.passage || '').split(/[\s,]/)[0] || '';
    var list = ['#덕신교회', '#주일설교'];
    if (ctx.season) list.push('#' + String(ctx.season).replace(/[\s·]/g, ''));
    if (pass) list.push('#' + pass.replace(/[^가-힣]/g, ''));
    list = list.concat(['#말씀', '#성경', '#은혜', '#신앙', '#기도', '#교회', '#shorts', '#릴스', '#쇼츠', '#reels']);
    var out = [];
    list.forEach(function (t) { if (t && t.length > 1 && out.indexOf(t) < 0) out.push(t); });
    return out.slice(0, max || 12);
  }

  function publishCopy(kind, ctx) {
    ctx = ctx || {};
    var sm = ctx.sermon || {};
    var name = (ctx.church && ctx.church.name) || '덕신교회';
    var title = sm.title || '이번 주 말씀';
    var pass = sm.passage || '';
    var url = ctx.url || 'https://deoksin-church.pages.dev/jubo/';
    var pts = (sm.points || []).map(function (p) { return p && p.title; }).filter(Boolean).slice(0, 3);
    var sum = firstSentence((sm.summary || [])[0] || '');
    var head = ctx.hook || '';

    if (kind === 'youtube') {
      var ytTitle = (head ? head + ' | ' : '') + title + ' · ' + name + (ctx.season ? ' ' + ctx.season : '');
      if (ytTitle.length > 95) ytTitle = ytTitle.slice(0, 94) + '…';
      return ytTitle + '\n\n' +
        (pass ? '📖 ' + pass + '\n' : '') +
        (sum ? '\n' + sum + '\n' : '') +
        (pts.length ? '\n' + pts.map(function (p) { return '▸ ' + p; }).join('\n') + '\n' : '') +
        '\n주일예배 말씀 · ' + name + (ctx.dateLabel ? ' · ' + ctx.dateLabel : '') +
        '\n' + url +
        '\n\n' + hashtags(ctx, 3).join(' ');
    }

    if (kind === 'instagram') {
      var tag = hashtags(ctx, 14).join(' ');
      return '✨ ' + (head || title) + '\n\n' +
        (pass ? '📖 ' + pass + ', 말씀을 다시 새깁니다.\n\n' : '') +
        (sum ? sum + '\n\n' : '') +
        (pts.length ? pts.map(function (p) { return '· ' + p; }).join('\n') + '\n\n' : '') +
        '주일마다 말씀으로 한걸음. ' + name + '\n' +
        '프로필 링크에서 주보와 말씀카드를 보실 수 있어요.\n\n' +
        tag;
    }

    /* 카톡 공유 */
    return '[' + (ctx.season || '주일 말씀') + '] ' + title + '\n' +
      (pass ? pass + '\n' : '') +
      (pts.length ? '· ' + pts.join(' · ') + '\n' : '') +
      '\n' + name + ' 주보·말씀 보러 가기\n' + url;
  }

  /* ── 쇼츠 커버(1080×1920) ─────────────────────────────────────── */
  /* 영문·기호를 걷어낸 한글·숫자만 (문장 비교용) */
  function normText(s) { return String(s || '').replace(/[^가-힣0-9]/g, ''); }

  /* ── 은혜 구간(핵심 말씀) 다중 후보 추천 — 12-08 ──────────────── */
  var ROLE_LABEL = { intro: '도입', core: '핵심 말씀', call: '결단·적용', pray: '기도', invite: '초대' };
  var ROLE_HINT = {
    intro: '마음을 여는 첫 문장',
    core: '이번 주 가장 은혜로운 문장',
    call: '오늘의 결단으로 이어지는 말',
    pray: '함께 기도로 나누는 구간',
    invite: '예배로 초대하는 마무리'
  };

  /* 자막 토막을 문장 후보로 묶기 (짧은 토막은 다음 토막과 합칩니다) */
  function segmentSentences(segments) {
    var rows = [];
    (segments || []).forEach(function (s) {
      var txt = String(s.text || '').replace(/\s+/g, ' ').trim();
      if (!txt) return;
      var last = rows[rows.length - 1];
      if (last && normText(last.text).length < 18) {
        last.text += ' ' + txt;
        last.dur += (s.dur || 0);
      } else {
        rows.push({ text: txt, start: s.start || 0, dur: s.dur || 0 });
      }
    });
    return rows.filter(function (r) { return normText(r.text).length >= 8; });
  }

  /* 설교 하나에서 은혜 구간 3~5곳 (역할·문장·시작 시간) */
  function moments(opt) {
    opt = opt || {};
    var sm = opt.sermon || {};
    var win = [];

    var rows = segmentSentences(opt.segments || []);
    if (rows.length) {
      rows.forEach(function (r, i) { win.push({ text: r.text, start: r.start, idx: i, total: rows.length }); });
    } else {
      var lines = [];
      (sm.summary || []).forEach(function (p) {
        splitSentences(p).forEach(function (x) { lines.push(x); });
      });
      (sm.points || []).forEach(function (p) {
        if (p && p.title) lines.push(p.title);
        if (p && p.text) splitSentences(p.text).forEach(function (x) { lines.push(x); });
      });
      splitSentences(sm.manuscript || '').forEach(function (x) { lines.push(x); });
      var seen = {};
      lines = lines.filter(function (v) {
        var k = normText(v).slice(0, 14);
        if (!k || seen[k]) return false;
        seen[k] = 1; return true;
      });
      lines.forEach(function (t, i) { win.push({ text: t, start: null, idx: i, total: lines.length }); });
    }

    var used = {}, out = [];
    function take(pred) {
      var best = null, bestSc = -1e9;
      win.forEach(function (w) {
        var k = normText(w.text).slice(0, 14);
        if (used[k]) return;
        if (!pred(w)) return;
        var sc = scoreSentence(w.text, w.idx);
        if (sc > bestSc) { bestSc = sc; best = w; }
      });
      if (best) used[normText(best.text).slice(0, 14)] = 1;
      return best;
    }
    function add(role, w) {
      if (!w || !w.text) return;
      out.push({
        role: role, label: ROLE_LABEL[role] || '말씀', hint: ROLE_HINT[role] || '',
        text: String(w.text || '').trim(), hook: hookOf(w.text),
        start: w.start == null ? null : Math.max(0, Math.round(w.start - 2))
      });
    }

    add('intro', take(function (w) {
      if (w.total <= 4) return w.idx === 0;
      return w.idx <= Math.max(1, Math.floor(w.total * 0.2));
    }));
    add('core', take(function () { return true; }));
    add('call', take(function (w) {
      return /(하라|하십시오|하세요|됩시다|합시다|택하|결단|순종|믿으|나아가|세워|살아)/.test(w.text);
    }));
    add('pray', take(function (w) { return /(기도|아멘|간구|긍휼|불쌍히|함께 기도)/.test(w.text); }));

    /* 기도 문장이 원고에 없으면 주보의 기도문으로 채웁니다 */
    if (!out.some(function (o) { return o.role === 'pray'; }) && sm.prayer) {
      var pr = splitSentences(sm.prayer)[0];
      if (pr) add('pray', { text: pr, start: null });
    }

    add('invite', take(function (w) {
      return w.idx >= Math.max(0, w.total - Math.max(2, Math.ceil(w.total * 0.18)));
    }));

    /* 역할이 모자라면 점수 높은 문장으로 3개까지 채움 */
    if (out.length < 3) {
      var rest = win.slice().filter(function (w) { return !used[normText(w.text).slice(0, 14)]; })
        .sort(function (a, b) { return scoreSentence(b.text, b.idx) - scoreSentence(a.text, a.idx); });
      while (out.length < 3 && rest.length) add('core', rest.shift());
    }
    return out.slice(0, 5);
  }

  /* 고른 길이(30·45·60초)로 구간 끝 시각 */
  function momentEnd(m, dur, videoDur) {
    if (!m || m.start == null) return null;
    var d = Math.max(10, Math.min(90, Number(dur) || 45));
    var end = m.start + d;
    if (videoDur && isFinite(videoDur) && videoDur > 0) {
      end = Math.min(end, Math.max(m.start + 5, videoDur - 1));
    }
    return Math.round(end);
  }

  /* ── 업로드 도우미 : 제목 3안 · 설명글 · 해시태그 ──────────────── */
  function clipText(s, n) {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    return s.length > n ? s.slice(0, n - 1) + '…' : s;
  }

  function uploadKit(ex) {
    ex = ex || {};
    var sm = ex.sermon || {};
    var name = (ex.church && ex.church.name) || '덕신교회';
    var title = sm.title || '이번 주 말씀';
    var pass = String(sm.passage || '').trim();
    var firstPass = pass.split(/[,·]/)[0].trim();
    var season = ex.season || '';
    var hook = ex.hook ? hookOf(ex.hook) : '';
    var pts = (sm.points || []).map(function (p) { return p && p.title; }).filter(Boolean).slice(0, 3);
    var sum = firstSentence((sm.summary || [])[0] || '');
    var url = ex.url || 'https://deoksin-church.pages.dev/jubo/';
    var tags = hashtags(ex, 12);

    var titles = [
      clipText(title + (firstPass ? ' (' + firstPass + ')' : '') + ' | ' + name + ' 주일설교', 95),
      clipText((hook ? hook + ' — ' : '') + title, 95),
      clipText((season ? '[' + season + '] ' : '') + (firstPass || '주일 말씀') + ' · ' + title, 95)
    ].filter(function (t, i, a) { return t && a.indexOf(t) === i; });
    while (titles.length < 3) titles.push(clipText(title + ' · ' + name, 95));

    var desc = (pass ? '📖 ' + pass + '\n' : '') +
      '「' + title + '」\n' +
      (sum ? '\n' + sum + '\n' : '') +
      (pts.length ? '\n' + pts.map(function (p) { return '▸ ' + p; }).join('\n') + '\n' : '') +
      '\n' + name + ' 주일예배' + (ex.dateLabel ? ' · ' + ex.dateLabel : '') +
      '\n1분 설교 요약과 주보 → ' + url +
      '\n\n' + tags.slice(0, 6).join(' ');

    return { titles: titles.slice(0, 3), description: desc, tags: tags };
  }

  var SANS = '"Noto Sans KR","Noto Sans CJK KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif';
  var SERIF = '"Noto Serif KR","Noto Serif CJK KR","Nanum Myeongjo",serif';

  function wrapLines(ctx, text, maxW) {
    var out = [], line = '', chars = String(text || '').split(''), lastSpace = -1;
    for (var i = 0; i < chars.length; i++) {
      var test = line + chars[i];
      if (ctx.measureText(test).width > maxW && line) {
        if (chars[i] === ' ' || lastSpace < 0) { out.push(line); line = chars[i] === ' ' ? '' : chars[i]; }
        else { out.push(line.slice(0, lastSpace)); line = line.slice(lastSpace + 1) + chars[i]; }
        lastSpace = line.lastIndexOf(' ');
      } else {
        line = test;
        if (chars[i] === ' ') lastSpace = line.length - 1;
      }
    }
    if (line) out.push(line);
    return out;
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawCover(canvas, opt) {
    opt = opt || {};
    var th = (root.SHORTS && root.SHORTS.themeOf(opt.theme)) || null;
    if (!th) {
      th = { bg: ['#16243f', '#0d1526'], accent: '#d9bd7c', text: '#fffdf6', sub: 'rgba(238,228,205,.72)', frame: 'rgba(194,160,88,.55)', glow: 'rgba(226,193,126,.22)', chip: 'rgba(194,160,88,.16)' };
    }
    var w = canvas.width = 1080, h = canvas.height = 1920;
    var ctx = canvas.getContext('2d');

    var g = ctx.createLinearGradient(0, 0, w * 0.4, h);
    g.addColorStop(0, th.bg[0]); g.addColorStop(1, th.bg[1]);
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);

    var gl = ctx.createRadialGradient(w / 2, h * 0.22, 0, w / 2, h * 0.22, w * 0.8);
    gl.addColorStop(0, th.glow); gl.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gl; ctx.fillRect(0, 0, w, h);

    /* 위·아래 여백의 빛 */
    var gl2 = ctx.createRadialGradient(w / 2, h * 0.95, 0, w / 2, h * 0.95, w * 0.75);
    gl2.addColorStop(0, th.glow); gl2.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gl2; ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = th.frame; ctx.lineWidth = 2;
    ctx.strokeRect(52, 52, w - 104, h - 104);
    ctx.strokeStyle = 'rgba(255,255,255,.14)'; ctx.lineWidth = 1;
    ctx.strokeRect(62, 62, w - 124, h - 124);

    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';

    /* 위 : 교회 이름 */
    ctx.fillStyle = th.accent;
    ctx.font = '800 30px ' + SANS;
    try { ctx.letterSpacing = '9px'; } catch (e) {}
    ctx.fillText(opt.churchName || '덕신교회', w / 2, 180);
    try { ctx.letterSpacing = '0px'; } catch (e) {}

    /* 절기 칩 */
    if (opt.season) {
      ctx.font = '800 30px ' + SANS;
      var cw = ctx.measureText(opt.season).width + 64;
      ctx.fillStyle = th.chip;
      roundRect(ctx, w / 2 - cw / 2, 250, cw, 64, 32); ctx.fill();
      ctx.strokeStyle = th.frame; ctx.lineWidth = 2;
      roundRect(ctx, w / 2 - cw / 2, 250, cw, 64, 32); ctx.stroke();
      ctx.fillStyle = th.accent;
      ctx.fillText(opt.season, w / 2, 283);
    }

    /* 제목 — 크게, 두세 줄 */
    var title = String(opt.title || '').trim();
    var size = 112;
    var lines;
    do {
      ctx.font = '900 ' + size + 'px ' + SANS;
      lines = wrapLines(ctx, title, w - 180);
      if (lines.length <= 3) break;
      size -= 8;
    } while (size > 58);
    if (lines.length > 3) { lines = lines.slice(0, 3); lines[2] = lines[2].replace(/\s*\S*$/, '') + '…'; }
    var lineH = Math.round(size * 1.2);
    var ty = 760 - ((lines.length - 1) * lineH) / 2;
    ctx.fillStyle = th.text;
    lines.forEach(function (ln, i) { ctx.fillText(ln, w / 2, ty + i * lineH); });

    /* 구분선 */
    var dy = ty + (lines.length - 1) * lineH + lineH * 0.85;
    ctx.strokeStyle = th.frame; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(w / 2 - 78, dy); ctx.lineTo(w / 2 + 78, dy); ctx.stroke();

    /* 본문 */
    if (opt.passage) {
      ctx.fillStyle = th.accent;
      ctx.font = '700 40px ' + SERIF;
      var pl = wrapLines(ctx, opt.passage, w - 240);
      pl.slice(0, 2).forEach(function (ln, i) { ctx.fillText(ln, w / 2, dy + 74 + i * 54); });
    }

    /* 한 줄 요약 (첫 컷 자막) */
    if (opt.sub) {
      ctx.fillStyle = th.sub;
      ctx.font = '600 38px ' + SANS;
      var sl = wrapLines(ctx, opt.sub, w - 220);
      sl.slice(0, 3).forEach(function (ln, i) { ctx.fillText(ln, w / 2, h - 620 + i * 54); });
    }

    /* 아래 : 날짜·교회 */
    ctx.fillStyle = th.text;
    ctx.font = '800 34px ' + SANS;
    ctx.fillText(opt.dateLabel || '', w / 2, h - 300);

    ctx.fillStyle = th.sub;
    ctx.font = '600 26px ' + SANS;
    ctx.fillText('주보 · 말씀 · 유튜브 쇼츠', w / 2, h - 236);
    ctx.fillText('대한예수교장로회 덕신교회', w / 2, h - 186);

    /* 아래 작은 십자가 표시 */
    ctx.fillStyle = th.accent;
    var cbx = w / 2, cby = h - 120, cbh = 54, cbw = 9;
    ctx.fillRect(cbx - cbw / 2, cby - cbh / 2, cbw, cbh);
    ctx.fillRect(cbx - 20, cby - 8, 40, cbw);
    return canvas;
  }

  root.AUTOCLIP = {
    PRESETS: PRESETS,
    hasGemKey: function () { return !!gemKey(); },
    paletteFromSource: paletteFromSource,
    themeFromPalette: themeFromPalette,
    loadStyles: loadStyles,
    addStyle: addStyle,
    removeStyle: removeStyle,
    registerSaved: registerSaved,
    fileToImage: fileToImage,
    fileToFrame: fileToFrame,
    aiHint: aiHint,
    recommend: recommend,
    moments: moments,
    momentEnd: momentEnd,
    uploadKit: uploadKit,
    ROLE_LABEL: ROLE_LABEL,
    hookOf: hookOf,
    publishCopy: publishCopy,
    hashtags: hashtags,
    drawCover: drawCover
  };

  /* 저장해 둔 내 스타일을 바로 테마 목록에 올립니다 (app.js 보다 먼저 실행됨) */
  try { registerSaved(); } catch (e) {}
})(typeof window !== 'undefined' ? window : this);
