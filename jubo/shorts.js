/* ══════════════════════════════════════════════════════════════════════
   말씀카드 · 숏츠 — 브라우저 안에서 그리는 캔버스 (외부 API 없이 동작)
   · 말씀카드 : 1080×1350 PNG
   · 숏츠     : 1080×1920 (9:16) 미리보기 + MediaRecorder 로 영상 파일
   ══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var THEMES = {
    navy: {
      name: '네이비·골드',
      bg: ['#16243f', '#0d1526'],
      accent: '#d9bd7c', text: '#fffdf6', sub: 'rgba(238,228,205,.72)',
      frame: 'rgba(194,160,88,.55)', glow: 'rgba(226,193,126,.22)', chip: 'rgba(194,160,88,.16)'
    },
    advent: {
      name: '대림절 자주',
      bg: ['#3d2b62', '#171029'],
      accent: '#e3bd79', text: '#fbf6ff', sub: 'rgba(226,214,244,.72)',
      frame: 'rgba(214,170,120,.5)', glow: 'rgba(255,214,150,.2)', chip: 'rgba(214,170,120,.16)'
    },
    dawn: {
      name: '새벽 남색',
      bg: ['#1b3a58', '#07131f'],
      accent: '#a9cbe4', text: '#f1f8ff', sub: 'rgba(207,229,244,.72)',
      frame: 'rgba(169,203,228,.45)', glow: 'rgba(150,200,240,.2)', chip: 'rgba(169,203,228,.14)'
    },
    cream: {
      name: '아이보리',
      bg: ['#fdf9ef', '#efe3c6'],
      accent: '#9a7226', text: '#2b2519', sub: 'rgba(74,64,42,.72)',
      frame: 'rgba(154,114,38,.45)', glow: 'rgba(255,255,255,.8)', chip: 'rgba(154,114,38,.12)'
    },

    /* ── AutoClip 스타일 프리셋 (12-07) ──────────────────────
       marker : 형광펜처럼 글자 뒤에 깔리는 강조색
       heroScale : AutoClip 연출에서 상단 훅 글씨 크기 배율 */
    viral: {
      name: '바이럴 노랑',
      bg: ['#121216', '#050507'],
      accent: '#ffe100', text: '#ffffff', sub: 'rgba(255,255,255,.8)',
      frame: 'rgba(255,225,0,.42)', glow: 'rgba(255,225,0,.16)', chip: 'rgba(255,225,0,.14)',
      marker: '#ffe100', markerText: '#141414', heroScale: 1.06
    },
    cinema: {
      name: '시네마',
      bg: ['#05080c', '#0d1a24'],
      accent: '#9fdcff', text: '#ffffff', sub: 'rgba(226,242,255,.74)',
      frame: 'rgba(159,220,255,.32)', glow: 'rgba(90,170,220,.2)', chip: 'rgba(159,220,255,.12)',
      heroScale: 1.36
    },
    warm: {
      name: '따뜻한 묵상',
      bg: ['#fdf6ea', '#eedcc0'],
      accent: '#a85f33', text: '#2b2118', sub: 'rgba(58,44,30,.72)',
      frame: 'rgba(168,95,51,.4)', glow: 'rgba(255,255,255,.75)', chip: 'rgba(168,95,51,.14)',
      marker: 'rgba(235,186,112,.62)', markerText: '#2b2118', heroScale: 1.03
    }
  };

  /* 테마 이름으로 찾기 — 내가 저장한 스타일도 같은 자리에서 씁니다 */
  function themeOf(key) { return THEMES[key] || THEMES.navy; }
  function registerTheme(key, th) { if (key && th) THEMES[key] = th; }
  function removeTheme(key) { if (key && THEMES[key] && THEMES[key].custom) delete THEMES[key]; }

  var SANS = '"Noto Sans KR","Noto Sans CJK KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif';
  var SERIF = '"Noto Serif KR","Noto Serif CJK KR","Nanum Myeongjo",serif';

  function bg(ctx, w, h, th) {
    var g = ctx.createLinearGradient(0, 0, w * 0.35, h);
    g.addColorStop(0, th.bg[0]);
    g.addColorStop(1, th.bg[1]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  /* ── 움직이는 배경 (영상 없이도 진짜 동영상처럼) ── */
  function seed(i) { var x = Math.sin(i * 12.9898) * 43758.5453; return x - Math.floor(x); }

  function motionBG(ctx, w, h, kind, time, th) {
    var t = time || 0;
    bg(ctx, w, h, th);
    if (kind === 'candle') {
      /* 촛불 — 아래에서 타오르는 세 개의 불꽃 */
      var base = h * 0.94;
      glow(ctx, w * 0.5, base - 160, 760, 'rgba(255,176,64,.26)');
      for (var c = 0; c < 3; c++) {
        var cx = w * (0.26 + c * 0.24);
        var hgt = (c === 1 ? 210 : 150) + Math.sin(t * 3.1 + c * 2) * 26 + Math.sin(t * 7.7 + c) * 12;
        var sway = Math.sin(t * 1.7 + c * 1.3) * 14;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(cx, base);
        ctx.bezierCurveTo(cx - 44, base - hgt * 0.45, cx + sway - 26, base - hgt * 0.8, cx + sway, base - hgt);
        ctx.bezierCurveTo(cx + sway + 26, base - hgt * 0.8, cx + 44, base - hgt * 0.45, cx, base);
        var fg = ctx.createLinearGradient(cx, base - hgt, cx, base);
        fg.addColorStop(0, 'rgba(255,250,220,.98)');
        fg.addColorStop(0.45, 'rgba(255,196,86,.92)');
        fg.addColorStop(1, 'rgba(255,126,26,.2)');
        ctx.fillStyle = fg;
        ctx.fill();
        ctx.restore();
        glow(ctx, cx + sway * 0.4, base - hgt * 0.55, 190, 'rgba(255,206,120,.35)');
      }
      ctx.fillStyle = 'rgba(0,0,0,.22)';
      ctx.fillRect(0, base, w, h - base);
      return;
    }
    if (kind === 'stars' || kind === 'particles') {
      /* 떠오르는 빛 입자 */
      for (var i = 0; i < 70; i++) {
        var sx = seed(i) * w;
        var speed = 0.16 + seed(i + 100) * 0.5;
        var yy = h - ((t * speed * 220 + seed(i + 7) * h) % (h + 120));
        var r = 3 + seed(i + 33) * 12;
        var al = 0.16 + seed(i + 51) * 0.5;
        glow(ctx, sx + Math.sin(t * 0.9 + i) * 18, yy, r * 3.2, 'rgba(255,236,190,' + (al * 0.5).toFixed(3) + ')');
        ctx.beginPath();
        ctx.arc(sx, yy, r * 0.55, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,247,222,' + al.toFixed(3) + ')';
        ctx.fill();
      }
      return;
    }
    /* 은혜의 빛 — 회전하는 빛줄기 */
    ctx.save();
    ctx.translate(w * 0.5, h * 0.18);
    for (var k = 0; k < 9; k++) {
      var ang = (k / 9) * Math.PI * 2 + t * 0.22;
      var len = h * 1.1;
      ctx.save();
      ctx.rotate(ang);
      var lg = ctx.createLinearGradient(0, 0, 0, len);
      lg.addColorStop(0, 'rgba(255,238,196,' + (0.1 + 0.06 * Math.sin(t * 1.4 + k)) + ')');
      lg.addColorStop(1, 'rgba(255,238,196,0)');
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-90, len);
      ctx.lineTo(90, len);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
    glow(ctx, w * 0.5, h * 0.2, 720, th.glow);
    glow(ctx, w * (0.5 + Math.sin(t * 0.4) * 0.18), h * 0.72, 620, 'rgba(255,226,168,.12)');
  }

  function glow(ctx, x, y, r, color) {
    var g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, transparentOf(color));
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  /* 같은 색의 투명 색 — 흰 빛에서 회색 테가 생기지 않게 (밝은 테마) */
  function transparentOf(color) {
    var c = String(color || '');
    var m = c.match(/rgba?\(([^)]+)\)/);
    if (m) {
      var p = m[1].split(',');
      if (p.length >= 3) return 'rgba(' + p[0].trim() + ',' + p[1].trim() + ',' + p[2].trim() + ',0)';
    }
    var h = c.replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    return isFinite(r) && isFinite(g) && isFinite(b) ? 'rgba(' + r + ',' + g + ',' + b + ',0)' : 'rgba(0,0,0,0)';
  }

  function frame(ctx, w, h, th, inset) {
    inset = inset || 46;
    ctx.strokeStyle = th.frame;
    ctx.lineWidth = 2;
    ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2);
    ctx.strokeStyle = 'rgba(255,255,255,.14)';
    ctx.lineWidth = 1;
    ctx.strokeRect(inset + 8, inset + 8, w - (inset + 8) * 2, h - (inset + 8) * 2);
  }

  /* 한글은 단어 단위로 끊고, 한 단어가 길면 글자 단위로 끊는다 */
  function wrap(ctx, text, maxW) {
    var out = [], line = '';
    var chars = String(text || '').split('');
    var lastSpace = -1;
    for (var i = 0; i < chars.length; i++) {
      var test = line + chars[i];
      if (ctx.measureText(test).width > maxW && line) {
        if (chars[i] === ' ' || lastSpace < 0) {
          out.push(line);
          line = chars[i] === ' ' ? '' : chars[i];
        } else {
          out.push(line.slice(0, lastSpace));
          line = line.slice(lastSpace + 1) + chars[i];
        }
        lastSpace = line.lastIndexOf(' ');
      } else {
        line = test;
        if (chars[i] === ' ') lastSpace = line.length - 1;
      }
    }
    if (line) out.push(line);
    return out;
  }

  function fitLines(lines, max) {
    if (lines.length <= max) return lines;
    var cut = lines.slice(0, max);
    cut[max - 1] = cut[max - 1].replace(/[\s,·]+$/, '') + '…';
    return cut;
  }

  /* ── AutoClip 연출 도우미 ──────────────────────────────────── */
  function clamp01(v) { v = Number(v) || 0; return v < 0 ? 0 : v > 1 ? 1 : v; }

  function hexLum(hex) {
    var s = String(hex || '').replace('#', '');
    if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
    var r = parseInt(s.slice(0, 2), 16) || 0, g = parseInt(s.slice(2, 4), 16) || 0, b = parseInt(s.slice(4, 6), 16) || 0;
    function f(v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  }
  function isLightTheme(th) { return hexLum(th.bg && th.bg[0]) > 0.55; }

  /* "*강조*" 표시가 있으면 그 말만, 없으면 그 줄에서 가장 긴 낱말을 강조 */
  function emphasisOf(text) {
    var token = '';
    var plain = String(text || '').replace(/\*([^*]{1,40})\*/g, function (m, g) { if (!token) token = g; return g; });
    return { plain: plain, token: token };
  }
  function autoToken(line) {
    var toks = String(line || '').split(' ');
    var best = '', bestScore = 0;
    toks.forEach(function (tk, i) {
      var c = tk.replace(/[^가-힣A-Za-z0-9]/g, '');
      if (c.length < 2) return;
      var sc = c.length + (i === toks.length - 1 ? 1.2 : 0) + (/[!?]$/.test(tk) ? 0.8 : 0);
      if (sc > bestScore) { bestScore = sc; best = tk; }
    });
    return best;
  }

  /* 한 줄을 강조어와 함께 그리기 (가운데 정렬 유지) */
  function drawRichLine(ctx, line, token, cx, y, size, color, th, useMarker) {
    if (!line) return;
    var idx = token ? line.indexOf(token) : -1;
    ctx.textAlign = 'center';
    if (idx < 0) { ctx.fillStyle = color; ctx.fillText(line, cx, y); return; }
    var before = line.slice(0, idx), after = line.slice(idx + token.length);
    var wb = ctx.measureText(before).width, wt = ctx.measureText(token).width, wa = ctx.measureText(after).width;
    var sx = cx - (wb + wt + wa) / 2;
    var tx = sx + wb;
    ctx.textAlign = 'left';
    if (before) { ctx.fillStyle = color; ctx.fillText(before, sx, y); }
    if (useMarker && th.marker) {
      var padX = size * 0.14, padY = size * 0.2;
      ctx.fillStyle = th.marker;
      roundRect(ctx, tx - padX, y - size * 0.5 - padY, wt + padX * 2, size + padY * 2, size * 0.18);
      ctx.fill();
      ctx.fillStyle = th.markerText || '#141414';
    } else {
      ctx.fillStyle = th.accent || color;
    }
    ctx.fillText(token, tx, y);
    if (after) { ctx.fillStyle = color; ctx.fillText(after, tx + wt, y); }
    ctx.textAlign = 'center';
  }

  /* ── 자막 꾸미기 (크기 · 위치 · 배경) — 12-08 ──────────────── */
  var SUB_SCALE = { small: 0.84, normal: 1, large: 1.2 };
  function subScaleOf(v) { return SUB_SCALE[v] || 1; }

  /* 자막 뒤 상자 — '박스' 스타일 */
  function drawSubBg(ctx, line, cx, y, size, light) {
    var wLine = ctx.measureText(line).width;
    var padX = size * 0.38, padY = size * 0.24;
    ctx.save();
    ctx.shadowBlur = 0;
    ctx.fillStyle = light ? 'rgba(255,252,244,.88)' : 'rgba(0,0,0,.48)';
    roundRect(ctx, cx - wLine / 2 - padX, y - size * 0.58 - padY, wLine + padX * 2, size * 1.16 + padY * 2, size * 0.22);
    ctx.fill();
    ctx.restore();
  }

  /* 자막 그림자 — 그림자(기본) · 박스 · 외곽선 */
  function subShadow(ctx, style, light) {
    if (style === 'box') {
      ctx.shadowColor = 'rgba(0,0,0,0)';
      ctx.shadowBlur = 0;
    } else if (style === 'outline') {
      ctx.shadowColor = light ? 'rgba(255,255,255,.95)' : 'rgba(0,0,0,.95)';
      ctx.shadowBlur = 16;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
    } else {
      ctx.shadowColor = light ? 'rgba(255,255,255,.8)' : 'rgba(0,0,0,.55)';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
    }
  }

  /* 자막 한 줄 (상자·강조·그림자를 한 번에) */
  function drawSubLine(ctx, line, token, cx, y, size, color, th, light, style) {
    if (!line) return;
    ctx.font = '800 ' + size + 'px ' + SANS;
    if (style === 'box') drawSubBg(ctx, line, cx, y, size, light);
    subShadow(ctx, style, light);
    drawRichLine(ctx, line, token, cx, y, size, color, th, false);
    ctx.shadowBlur = 0;
  }

  /* 워터마크 — 덕신교회 (+ 설교 제목·본문) */
  function drawWatermark(ctx, w, h, opt, th, light) {
    if (!opt.wm) return;
    var name = opt.churchName || '덕신교회';
    var line = opt.wmSub ? String(opt.wmLine || '') : '';
    ctx.save();
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.globalAlpha = 0.85;
    ctx.shadowColor = light ? 'rgba(255,255,255,.8)' : 'rgba(0,0,0,.6)';
    ctx.shadowBlur = 10;
    ctx.font = '800 30px ' + SANS;
    ctx.fillStyle = light ? 'rgba(36,31,23,.66)' : 'rgba(255,255,255,.78)';
    ctx.fillText(name, w - 62, 108);
    if (line) {
      if (line.length > 26) line = line.slice(0, 25) + '…';
      ctx.font = '700 21px ' + SANS;
      ctx.fillStyle = th.accent;
      ctx.fillText(line, w - 62, 143);
    }
    ctx.restore();
  }

  /* 순차 등장 — 줄마다 조금씩 늦게 나타나게 */
  function seqAlpha(t, threshold) { return clamp01((t - threshold) / 0.13); }

  /* AutoClip 한 컷의 글자 부분 (배경·영상 위에 얹습니다) */
  function drawAutoClipText(ctx, w, h, opt, th) {
    var cut = opt.cut || {};
    var t = clamp01(opt.t);
    var allT = clamp01(opt.allT);
    var seq = opt.anim === 'seq';
    var light = isLightTheme(th);

    /* 위·아래 어둡게(밝은 테마는 밝게) — 글씨가 배경·영상에 묻히지 않게 */
    var topC = light ? 'rgba(255,250,240,.42)' : 'rgba(0,0,0,.62)';
    var topZ = light ? 'rgba(255,250,240,0)' : 'rgba(0,0,0,0)';
    var gt = ctx.createLinearGradient(0, 0, 0, h * 0.5);
    gt.addColorStop(0, topC); gt.addColorStop(1, topZ);
    ctx.fillStyle = gt; ctx.fillRect(0, 0, w, h * 0.5);
    var botC = light ? 'rgba(255,250,240,.82)' : 'rgba(0,0,0,.92)';
    var midC = light ? 'rgba(255,250,240,.24)' : 'rgba(0,0,0,.3)';
    var gb = ctx.createLinearGradient(0, h * 0.42, 0, h);
    gb.addColorStop(0, topZ);
    gb.addColorStop(0.38, midC);
    gb.addColorStop(1, botC);
    ctx.fillStyle = gb; ctx.fillRect(0, h * 0.42, w, h * 0.58);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    /* 자막 위치 : 하단(기본) · 가운데 · 상단 (상단이면 제목·훅은 아래로 내려 겹치지 않게) */
    var sPos = opt.subPos || 'bottom';
    var sScale = subScaleOf(opt.subScale);
    var sBox = opt.subBox || 'shadow';

    var ease = 1 - Math.pow(1 - Math.min(1, t / 0.3), 3);
    var rise = (1 - ease) * 44;
    var a0 = clamp01(t / 0.14);

    /* 위 : 작은 표시 (절기·번호) */
    if (cut.label) {
      ctx.globalAlpha = a0;
      ctx.font = '800 30px ' + SANS;
      var lw = ctx.measureText(cut.label).width + 62;
      var labTop = (sPos === 'top') ? 1012 : 176;
      ctx.fillStyle = light ? 'rgba(255,255,255,.7)' : 'rgba(0,0,0,.42)';
      roundRect(ctx, w / 2 - lw / 2, labTop + rise, lw, 62, 31); ctx.fill();
      ctx.strokeStyle = th.frame; ctx.lineWidth = 2;
      roundRect(ctx, w / 2 - lw / 2, labTop + rise, lw, 62, 31); ctx.stroke();
      ctx.fillStyle = th.accent;
      ctx.fillText(cut.label, w / 2, labTop + 32 + rise);
      ctx.globalAlpha = 1;
    }

    /* 위 : 훅 제목 (AutoClip 대표 자리) */
    var hookSrc = emphasisOf(cut.hook || cut.title || '');
    var hook = hookSrc.plain;
    var hSize = Math.round(94 * (th.heroScale || 1));
    var hLines;
    do {
      ctx.font = '900 ' + hSize + 'px ' + SANS;
      hLines = wrap(ctx, hook, w - 160);
      if (hLines.length <= 3) break;
      hSize -= 8;
    } while (hSize > 52);
    hLines = fitLines(hLines, 3);
    var hLineH = Math.round(hSize * 1.2);
    var hTop = (sPos === 'top') ? 1156 : 320;
    var hTok = hookSrc.token || autoToken(hLines[0] || '');
    ctx.font = '900 ' + hSize + 'px ' + SANS;
    ctx.globalAlpha = a0;
    hLines.forEach(function (ln, i) {
      ctx.shadowColor = light ? 'rgba(255,255,255,.7)' : 'rgba(0,0,0,.5)';
      ctx.shadowBlur = 16;
      drawRichLine(ctx, ln, i === 0 ? hTok : '', w / 2, hTop + rise + i * hLineH, hSize,
        opt.style === 'gold' ? th.accent : th.text, th, !!th.marker && opt.marker !== false);
      ctx.shadowBlur = 0;
    });
    ctx.globalAlpha = 1;

    /* 아래 : 굵은 자막 */
    var subSrc = emphasisOf(cut.sub || '');
    var sub = subSrc.plain;
    if (sub) {
      var sSize = Math.round(66 * sScale);
      var sLines;
      do {
        ctx.font = '800 ' + sSize + 'px ' + SANS;
        sLines = wrap(ctx, sub, w - 180);
        if (sLines.length <= 3) break;
        sSize -= 5;
      } while (sSize > 40);
      sLines = fitLines(sLines, 4);
      var sLineH = Math.round(sSize * 1.34);
      var sBottom = sPos === 'bottom' ? 1630
        : sPos === 'mid' ? Math.round(1080 + (sLines.length - 1) * sLineH / 2)
        : 300 + (sLines.length - 1) * sLineH;
      var sTop = sBottom - (sLines.length - 1) * sLineH;
      var sTok = subSrc.token || autoToken(sLines[0] || '');
      var totalChars = 0;
      sLines.forEach(function (l) { totalChars += l.length; });
      ctx.font = '800 ' + sSize + 'px ' + SANS;
      var acc = 0;
      sLines.forEach(function (ln, i) {
        var th0 = seq ? (0.14 + 0.6 * (acc / Math.max(1, totalChars))) : 0.1;
        acc += ln.length;
        var al = clamp01((t - th0) / 0.13);
        if (al <= 0) return;
        ctx.globalAlpha = al;
        drawSubLine(ctx, ln, i === 0 ? sTok : '', w / 2, sTop + i * sLineH + (1 - al) * 16, sSize,
          light ? '#241f17' : '#ffffff', th, light, sBox);
        ctx.globalAlpha = 1;
      });
    }

    /* 아래 : 진행 바 (컷 전체가 아니라 영상 전체 진행) */
    var pad = 60, barY = 1686, barH = 8;
    ctx.fillStyle = light ? 'rgba(0,0,0,.14)' : 'rgba(255,255,255,.2)';
    roundRect(ctx, pad, barY, w - pad * 2, barH, barH / 2); ctx.fill();
    if (allT > 0) {
      ctx.fillStyle = th.accent;
      roundRect(ctx, pad, barY, Math.max(barH * 2, (w - pad * 2) * allT), barH, barH / 2); ctx.fill();
    }

    /* 맨 아래 : 교회·날짜 */
    ctx.font = '800 32px ' + SANS;
    ctx.fillStyle = light ? 'rgba(36,31,23,.8)' : 'rgba(255,255,255,.86)';
    ctx.fillText((opt.churchName || '덕신교회') + (opt.season ? ' · ' + opt.season : ''), w / 2, 1774);
    ctx.fillStyle = th.accent;
    ctx.font = '700 27px ' + SANS;
    ctx.fillText(opt.dateLabel || '', w / 2, 1824);
  }
  function drawMark(ctx, cx, cy, r, th) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = th.chip;
    ctx.fill();
    ctx.strokeStyle = th.frame;
    ctx.lineWidth = 2;
    ctx.stroke();
    /* 십자가 */
    ctx.fillStyle = th.accent;
    var bw = r * 0.16, bh = r * 0.92;
    ctx.fillRect(cx - bw / 2, cy - bh / 2, bw, bh);
    ctx.fillRect(cx - r * 0.4, cy - r * 0.12, r * 0.8, bw);
    ctx.restore();
  }

  /* ── 말씀카드 1080×1350 ─────────────────────────── */
  function drawVerseCard(canvas, opt) {
    var th = THEMES[opt.theme] || THEMES.navy;
    var w = canvas.width = 1080, h = canvas.height = 1350;
    var ctx = canvas.getContext('2d');

    bg(ctx, w, h, th);
    glow(ctx, w / 2, h * 0.18, w * 0.72, th.glow);
    frame(ctx, w, h, th, 52);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    /* 위 : 교회 이름 */
    ctx.fillStyle = th.accent;
    ctx.font = '700 26px ' + SANS;
    ctx.save();
    ctx.letterSpacing = '8px';
    ctx.fillText(opt.churchName || '덕신교회', w / 2, 128);
    ctx.restore();
    ctx.strokeStyle = th.frame;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(w / 2 - 58, 166);
    ctx.lineTo(w / 2 + 58, 166);
    ctx.stroke();

    /* 본문 */
    var text = opt.text || '';
    var size = text.length <= 34 ? 66 : text.length <= 60 ? 58 : text.length <= 95 ? 50 : text.length <= 140 ? 44 : 39;
    var lineH = Math.round(size * 1.62);
    ctx.font = '600 ' + size + 'px ' + SERIF;
    ctx.fillStyle = th.text;
    var lines = fitLines(wrap(ctx, text, w - 220), 12);
    var startY = 560 - ((lines.length - 1) * lineH) / 2;
    lines.forEach(function (ln, i) {
      ctx.fillText(ln, w / 2, startY + i * lineH);
    });

    /* 구절 */
    ctx.fillStyle = th.accent;
    ctx.font = '800 36px ' + SANS;
    ctx.fillText('— ' + (opt.ref || '') + ' —', w / 2, 900);

    /* 아래 : 날짜 */
    if (opt.tag) {
      ctx.font = '700 26px ' + SANS;
      ctx.fillStyle = th.chip;
      var tw = ctx.measureText(opt.tag).width + 56;
      roundRect(ctx, w / 2 - tw / 2, 970, tw, 56, 28);
      ctx.fill();
      ctx.fillStyle = th.sub;
      ctx.fillText(opt.tag, w / 2, 999);
    }

    ctx.fillStyle = th.sub;
    ctx.font = '600 25px ' + SANS;
    ctx.fillText(opt.dateLabel || '', w / 2, h - 168);

    drawMark(ctx, w / 2, h - 238, 34, th);

    ctx.fillStyle = th.sub;
    ctx.font = '600 22px ' + SANS;
    ctx.fillText('대한예수교장로회 덕신교회', w / 2, h - 108);

    return canvas;
  }

  /* ── 카톡전도 초대 카드 (1:1 · 9:16) ─────────────── */
  function drawInviteCard(canvas, opt) {
    opt = opt || {};
    var square = opt.ratio === '1x1';
    var th = themeOf(opt.theme || 'navy');
    var w = canvas.width = 1080, h = canvas.height = square ? 1080 : 1920;
    var ctx = canvas.getContext('2d');
    var church = opt.church || {};
    var sm = opt.sermon || {};
    var verse = opt.verse || {};
    var k = square ? 0.86 : 1;               /* 정사각은 글씨·간격을 조금만 줄입니다 */

    bg(ctx, w, h, th);
    glow(ctx, w / 2, h * 0.2, w * 0.78, th.glow);
    glow(ctx, w / 2, h * 0.94, w * 0.7, th.glow);
    frame(ctx, w, h, th, square ? 40 : 52);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    /* 위 : 교회 이름 · 표시 · 절기 */
    var yName = square ? 80 : 138;
    ctx.fillStyle = th.accent;
    ctx.font = '800 ' + Math.round(28 * k) + 'px ' + SANS;
    ctx.save();
    try { ctx.letterSpacing = square ? '6px' : '9px'; } catch (e) {}
    ctx.fillText(church.name || '덕신교회', w / 2, yName);
    ctx.restore();

    drawMark(ctx, w / 2, yName + Math.round(58 * k), Math.round(34 * k), th);

    var chip = opt.season || '';
    var yChip = yName + Math.round(96 * k);
    if (chip) {
      var chh = Math.round(46 * k);
      ctx.font = '800 ' + Math.round(25 * k) + 'px ' + SANS;
      var cw = ctx.measureText(chip).width + Math.round(48 * k);
      ctx.fillStyle = th.chip;
      roundRect(ctx, w / 2 - cw / 2, yChip, cw, chh, chh / 2); ctx.fill();
      ctx.strokeStyle = th.frame; ctx.lineWidth = 2;
      roundRect(ctx, w / 2 - cw / 2, yChip, cw, chh, chh / 2); ctx.stroke();
      ctx.fillStyle = th.accent;
      ctx.fillText(chip, w / 2, yChip + chh / 2 + 1);
    }

    /* 초대 인사 */
    ctx.fillStyle = th.sub;
    ctx.font = '600 ' + Math.round(29 * k) + 'px ' + SANS;
    ctx.fillText(opt.greeting || '이 말씀이 오늘 마음에 닿았다면', w / 2,
      yChip + (chip ? Math.round(84 * k) : 0));

    /* 말씀 본문 — 위에서부터 차곡차곡 */
    var text = String(verse.text || '');
    var size = Math.round((text.length <= 40 ? 56 : text.length <= 74 ? 48 : text.length <= 110 ? 42 : 37) * k);
    var lineH = Math.round(size * 1.72);
    var maxLines = square ? 5 : 6;
    ctx.font = '600 ' + size + 'px ' + SERIF;
    var lines = fitLines(wrap(ctx, text, w - (square ? 200 : 250)), maxLines);
    var yVerse = square ? 336 : Math.round(800 - ((lines.length - 1) * lineH) / 2);
    ctx.fillStyle = th.text;
    lines.forEach(function (ln, i) { ctx.fillText(ln, w / 2, yVerse + i * lineH); });
    var yLast = yVerse + (lines.length - 1) * lineH;

    /* 구절 */
    var refY = yLast + Math.round(76 * k);
    ctx.fillStyle = th.accent;
    ctx.font = '800 ' + Math.round(33 * k) + 'px ' + SANS;
    ctx.fillText('— ' + (verse.ref || sm.passage || '') + ' —', w / 2, refY);

    /* 한 줄 요약 */
    var sum = String(opt.summary || '').trim();
    if (sum) {
      ctx.fillStyle = th.sub;
      ctx.font = '600 ' + Math.round(28 * k) + 'px ' + SANS;
      var sl = fitLines(wrap(ctx, sum, w - (square ? 230 : 230)), square ? 2 : 3);
      sl.forEach(function (ln, i) { ctx.fillText(ln, w / 2, refY + Math.round((62 + i * 40) * k)); });
    }

    /* 예배 시간 */
    var times = (opt.times || []).slice(0, square ? 2 : 4);
    if (times.length) {
      var ty = square ? 764 : h - 500;
      ctx.font = '800 ' + Math.round(25 * k) + 'px ' + SANS;
      var labels = times.map(function (t) { return t.label + ' ' + t.time; });
      var widths = [], total = 0;
      labels.forEach(function (t) { var c = ctx.measureText(t).width + Math.round(36 * k); widths.push(c); total += c; });
      var gap = Math.round(13 * k);
      total += gap * (labels.length - 1);
      var x0 = w / 2 - total / 2;
      var chH = Math.round(48 * k);
      labels.forEach(function (t, i) {
        var cwid = widths[i];
        ctx.fillStyle = th.chip;
        roundRect(ctx, x0, ty - chH / 2, cwid, chH, chH / 2); ctx.fill();
        ctx.fillStyle = th.accent;
        ctx.fillText(t, x0 + cwid / 2, ty + 1);
        x0 += cwid + gap;
      });
    }

    /* 말씀 제목 · 주소 · 전화 */
    ctx.fillStyle = th.text;
    ctx.font = '800 ' + Math.round(31 * k) + 'px ' + SANS;
    ctx.fillText(sm.title || opt.title || '이번 주 말씀', w / 2, h - (square ? 236 : 390));

    ctx.fillStyle = th.sub;
    ctx.font = '600 ' + Math.round(24 * k) + 'px ' + SANS;
    var addr = String(church.addr || '');
    if (addr.length > 38) addr = addr.slice(0, 37) + '…';
    if (addr) ctx.fillText(addr, w / 2, h - (square ? 186 : 330));
    var last = (church.tel ? '☎ ' + church.tel + '  ·  ' : '') + (opt.url || '');
    if (last) ctx.fillText(last, w / 2, h - (square ? 146 : 278));

    ctx.fillStyle = th.accent;
    ctx.font = '700 ' + Math.round(22 * k) + 'px ' + SANS;
    ctx.fillText(church.full || '대한예수교장로회 덕신교회', w / 2, h - (square ? 92 : 210));
    return canvas;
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

  /* ── 주보 표지 카드 1080×1350 (공유용) ───────────── */
  function drawCoverCard(canvas, opt) {
    var th = THEMES.navy;
    var w = canvas.width = 1080, h = canvas.height = 1350;
    var ctx = canvas.getContext('2d');
    bg(ctx, w, h, th);
    glow(ctx, w / 2, 300, 620, 'rgba(226,193,126,.26)');
    glow(ctx, w / 2, 1060, 620, 'rgba(120,90,170,.28)');
    frame(ctx, w, h, th, 50);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.fillStyle = th.accent;
    ctx.font = '700 26px ' + SANS;
    ctx.save(); ctx.letterSpacing = '10px';
    ctx.fillText('DEOKSIN CHURCH', w / 2, 140);
    ctx.restore();

    drawMark(ctx, w / 2, 268, 56, th);

    /* 절기 칩 */
    var chip = opt.season || '';
    if (chip) {
      ctx.font = '800 30px ' + SANS;
      var cw = ctx.measureText(chip).width + 64;
      ctx.fillStyle = th.chip;
      roundRect(ctx, w / 2 - cw / 2, 366, cw, 66, 33);
      ctx.fill();
      ctx.strokeStyle = th.frame; ctx.lineWidth = 2;
      roundRect(ctx, w / 2 - cw / 2, 366, cw, 66, 33);
      ctx.stroke();
      ctx.fillStyle = th.accent;
      ctx.fillText(chip, w / 2, 400);
    }

    ctx.fillStyle = th.sub;
    ctx.font = '600 31px ' + SANS;
    ctx.fillText(opt.dateLong || '', w / 2, 500);

    /* 제목 */
    ctx.font = '900 76px ' + SANS;
    ctx.fillStyle = th.text;
    var tLines = fitLines(wrap(ctx, opt.title || '', w - 220), 3);
    var ty = 640 - ((tLines.length - 1) * 92) / 2;
    tLines.forEach(function (ln, i) { ctx.fillText(ln, w / 2, ty + i * 92); });

    ctx.strokeStyle = th.frame; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(w / 2 - 70, ty + (tLines.length - 1) * 92 + 82);
    ctx.lineTo(w / 2 + 70, ty + (tLines.length - 1) * 92 + 82); ctx.stroke();

    ctx.fillStyle = th.accent;
    ctx.font = '700 30px ' + SERIF;
    var pLines = fitLines(wrap(ctx, opt.passage || '', w - 260), 2);
    pLines.forEach(function (ln, i) { ctx.fillText(ln, w / 2, 872 + i * 44); });

    ctx.fillStyle = th.sub;
    ctx.font = '600 28px ' + SANS;
    ctx.fillText(opt.coverLine || '', w / 2, 1000);

    ctx.fillStyle = th.text;
    ctx.font = '800 30px ' + SANS;
    ctx.fillText('덕신교회 주보 · 말씀', w / 2, h - 150);
    ctx.fillStyle = th.sub;
    ctx.font = '600 22px ' + SANS;
    ctx.fillText('deoksin-church.pages.dev/jubo', w / 2, h - 108);
    return canvas;
  }

  /* ── 숏츠 한 컷 1080×1920 ──────────────────────── */
  function drawCut(canvas, opt) {
    var th = themeOf(opt.theme);
    var w = canvas.width = 1080, h = canvas.height = 1920;
    var ctx = canvas.getContext('2d');
    var t = Math.max(0, Math.min(1, opt.t || 0));          /* 이 컷 안에서의 진행 */
    var all = Math.max(0, Math.min(1, opt.allT || 0));      /* 전체 진행 */
    var cut = opt.cut || {};
    var style = opt.style || 'bold';

    /* AutoClip 연출 — 상단 훅 + 하단 굵은 자막 + 하단 진행 바 */
    if (opt.layout === 'autoclip') {
      if (opt.motion) motionBG(ctx, w, h, opt.motion, opt.bgTime || 0, th);
      else bg(ctx, w, h, th);
      glow(ctx, w * (0.3 + 0.4 * t), h * 0.28, 780, th.glow);
      drawWatermark(ctx, w, h, opt, th, isLightTheme(th));
      drawAutoClipText(ctx, w, h, opt, th);
      return canvas;
    }

    if (opt.motion) motionBG(ctx, w, h, opt.motion, opt.bgTime || 0, th);
    else bg(ctx, w, h, th);
    glow(ctx, w * (0.3 + 0.4 * t), h * 0.28, 780, th.glow);
    glow(ctx, w * 0.5, h * 0.92, 640, 'rgba(0,0,0,.35)');
    drawWatermark(ctx, w, h, opt, th, isLightTheme(th));

    /* 위쪽 진행 막대 (컷 수만큼) */
    var n = opt.cutCount || 1, idx = opt.index || 0;
    var pad = 56, gap = 10;
    var segW = (w - pad * 2 - gap * (n - 1)) / n;
    for (var i = 0; i < n; i++) {
      var x = pad + i * (segW + gap);
      ctx.fillStyle = 'rgba(255,255,255,.18)';
      roundRect(ctx, x, 74, segW, 6, 3); ctx.fill();
      var fill = i < idx ? 1 : i > idx ? 0 : t;
      if (fill > 0) {
        ctx.fillStyle = th.accent;
        roundRect(ctx, x, 74, Math.max(6, segW * fill), 6, 3); ctx.fill();
      }
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    var ease = 1 - Math.pow(1 - Math.min(1, t / 0.35), 3);
    var rise = (1 - ease) * 46;
    ctx.globalAlpha = Math.min(1, t / 0.16);

    if (cut.kind === 'cover') {
      drawMark(ctx, w / 2, 470 + rise, 86, th);

      ctx.fillStyle = th.accent;
      ctx.font = '800 32px ' + SANS;
      ctx.save(); ctx.letterSpacing = '6px';
      ctx.fillText(opt.label || '덕신교회 주보', w / 2, 640 + rise);
      ctx.restore();

      ctx.fillStyle = th.text;
      ctx.font = '900 104px ' + SANS;
      var tl = fitLines(wrap(ctx, cut.title || '', w - 180), 3);
      var ty = 880 - ((tl.length - 1) * 122) / 2 + rise;
      tl.forEach(function (ln, i) { ctx.fillText(ln, w / 2, ty + i * 122); });

      if (cut.sub) {
        ctx.fillStyle = th.accent;
        ctx.font = '700 44px ' + SANS;
        var sl = fitLines(wrap(ctx, cut.sub, w - 260), 2);
        sl.forEach(function (ln, i) {
          ctx.fillText(ln, w / 2, ty + (tl.length - 1) * 122 + 130 + i * 60);
        });
      }
      if (cut.passage) {
        ctx.fillStyle = th.sub;
        ctx.font = '600 34px ' + SERIF;
        ctx.fillText(cut.passage, w / 2, h - 420);
      }
    } else {
      if (cut.label) {
        ctx.fillStyle = th.chip;
        ctx.font = '800 30px ' + SANS;
        var lw = ctx.measureText(cut.label).width + 60;
        roundRect(ctx, w / 2 - lw / 2, 300 + rise, lw, 64, 32); ctx.fill();
        ctx.fillStyle = th.accent;
        ctx.fillText(cut.label, w / 2, 333 + rise);
      }

      ctx.fillStyle = th.text;
      ctx.font = (style === 'light' ? '800 ' : '900 ') + '96px ' + SANS;
      var hl = fitLines(wrap(ctx, cut.title || '', w - 190), 4);
      /* 자막 위치 : 하단(기본) · 가운데 · 상단으로 글자 뭉치를 옮깁니다 */
      var cPos = opt.subPos || 'bottom';
      var cShift = cPos === 'top' ? -470 : cPos === 'mid' ? 40 : 0;
      var hy = 860 - ((hl.length - 1) * 118) / 2 + rise + cShift;
      if (style === 'gold') ctx.fillStyle = th.accent;
      hl.forEach(function (ln, i) { ctx.fillText(ln, w / 2, hy + i * 118); });

      if (cut.sub) {
        ctx.fillStyle = style === 'gold' ? th.text : th.sub;
        var cSize = Math.round(46 * subScaleOf(opt.subScale));
        ctx.font = '600 ' + cSize + 'px ' + SANS;
        var sb = fitLines(wrap(ctx, cut.sub, w - 230), 4);
        var seqMode = opt.anim === 'seq';
        var tChar = 0;
        sb.forEach(function (l) { tChar += l.length; });
        var accC = 0;
        sb.forEach(function (ln, i) {
          var th0 = seqMode ? (0.16 + 0.62 * (accC / Math.max(1, tChar))) : 0;
          accC += ln.length;
          var al = clamp01((t - th0) / 0.13);
          if (al <= 0) return;
          ctx.globalAlpha = al;
          var sy = hy + (hl.length - 1) * 118 + 130 + i * (cSize * 1.44) + (1 - al) * 14;
          if (opt.subBox === 'box') drawSubBg(ctx, ln, w / 2, sy, cSize, isLightTheme(th));
          subShadow(ctx, opt.subBox, isLightTheme(th));
          ctx.fillStyle = style === 'gold' ? th.text : th.sub;
          ctx.font = '600 ' + cSize + 'px ' + SANS;
          ctx.fillText(ln, w / 2, sy);
          ctx.shadowBlur = 0;
          ctx.globalAlpha = 1;
        });
        ctx.shadowBlur = 0;
      }
    }

    ctx.globalAlpha = 1;

    /* 아래 : 교회 표시 */
    ctx.fillStyle = th.sub;
    ctx.font = '700 30px ' + SANS;
    ctx.fillText((opt.churchName || '덕신교회') + ' · ' + (opt.season || ''), w / 2, h - 190);
    ctx.fillStyle = th.accent;
    ctx.font = '700 26px ' + SANS;
    ctx.fillText(opt.dateLabel || '', w / 2, h - 138);
    ctx.strokeStyle = th.frame; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(w / 2 - 60, h - 100); ctx.lineTo(w / 2 + 60, h - 100); ctx.stroke();
    return canvas;
  }

  /* ── 영상 만들기 ──────────────────────────────── */
  function pickMime() {
    if (typeof MediaRecorder === 'undefined') return '';
    var list = [
      { mime: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4' },
      { mime: 'video/mp4', ext: 'mp4' },
      { mime: 'video/webm;codecs=vp9', ext: 'webm' },
      { mime: 'video/webm;codecs=vp8', ext: 'webm' },
      { mime: 'video/webm', ext: 'webm' }
    ];
    for (var i = 0; i < list.length; i++) {
      try { if (MediaRecorder.isTypeSupported(list[i].mime)) return list[i]; } catch (e) {}
    }
    return { mime: '', ext: 'webm' };
  }

  function record(opt) {
    return new Promise(function (resolve, reject) {
      if (typeof MediaRecorder === 'undefined') return reject(new Error('이 브라우저는 영상 만들기를 지원하지 않습니다. 휴대폰의 크롬·사파리에서 해 보세요.'));
      if (!HTMLCanvasElement.prototype.captureStream) return reject(new Error('이 브라우저는 캔버스 녹화를 지원하지 않습니다.'));

      var canvas = document.createElement('canvas');
      canvas.width = 1080; canvas.height = 1920;
      var mime = pickMime();
      var stream = canvas.captureStream(30);
      var chunks = [];
      var rec;
      try {
        rec = new MediaRecorder(stream, mime.mime ? { mimeType: mime.mime, videoBitsPerSecond: 6000000 } : undefined);
      } catch (e) { return reject(e); }

      var cuts = opt.cuts || [];
      var perCut = opt.perCut || 4000;         /* 컷당 밀리초 */
      var total = cuts.length * perCut;
      var t0 = 0;

      function frame(now) {
        if (!t0) t0 = now;
        var el = now - t0;
        var p = Math.min(1, el / total);
        var idx = Math.min(cuts.length - 1, Math.floor(el / perCut));
        var local = Math.min(1, (el - idx * perCut) / perCut);
        drawCut(canvas, {
          cut: cuts[idx], index: idx, cutCount: cuts.length, t: local, allT: p,
          theme: opt.theme, style: opt.style, label: opt.label, layout: opt.layout, anim: opt.anim,
          motion: opt.motion, bgTime: el / 1000,
          subPos: opt.subPos, subScale: opt.subScale, subBox: opt.subBox,
          wm: opt.wm, wmSub: opt.wmSub, wmLine: opt.wmLine,
          churchName: opt.churchName, season: opt.season, dateLabel: opt.dateLabel
        });
        if (opt.onProgress) opt.onProgress(p, idx);
        if (el < total) requestAnimationFrame(frame);
        else setTimeout(function () { try { rec.stop(); } catch (e) {} }, 260);
      }

      rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = function () {
        try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
        var type = (chunks[0] && chunks[0].type) || mime.mime || 'video/webm';
        var blob = new Blob(chunks, { type: type });
        resolve({ blob: blob, ext: /mp4/.test(type) ? 'mp4' : 'webm', type: type });
      };
      rec.onerror = function (e) { reject(e.error || new Error('녹화 중 문제가 생겼습니다')); };
      rec.start(200);
      requestAnimationFrame(frame);
    });
  }

  /* ── 설교 영상 위에 자막을 얹은 9:16 프레임 ────────── */
  function drawVideoFrame(ctx, w, h, opt) {
    var th = themeOf(opt.theme);
    var v = opt.video;
    var cut = opt.cut || {};
    var t = Math.max(0, Math.min(1, opt.t || 0));
    var style = opt.style || 'bold';

    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);

    if (v && v.videoWidth) {
      var vw = v.videoWidth, vh = v.videoHeight;
      if (opt.fit === 'blur') {
        /* 블러 배경 + 가운데 원본 */
        var sB = Math.max(w / vw, h / vh) * 1.12;
        ctx.save();
        ctx.filter = 'blur(34px) brightness(.55)';
        ctx.drawImage(v, (w - vw * sB) / 2, (h - vh * sB) / 2, vw * sB, vh * sB);
        ctx.restore();
        var sC = Math.min(w / vw, h / vh);
        ctx.drawImage(v, (w - vw * sC) / 2, (h - vh * sC) / 2, vw * sC, vh * sC);
      } else {
        var sF = Math.max(w / vw, h / vh);
        ctx.drawImage(v, (w - vw * sF) / 2, (h - vh * sF) / 2, vw * sF, vh * sF);
      }
    } else {
      bg(ctx, w, h, th);
    }

    /* AutoClip 연출은 영상 위에 상단 훅 + 하단 자막을 얹습니다 */
    if (opt.layout === 'autoclip') {
      drawWatermark(ctx, w, h, opt, th, false);
      drawAutoClipText(ctx, w, h, opt, th);
      return;
    }

    /* 아래쪽 어둡게 — 자막이 잘 보이도록 */
    var gr = ctx.createLinearGradient(0, h * 0.45, 0, h);
    gr.addColorStop(0, 'rgba(0,0,0,0)');
    gr.addColorStop(0.55, 'rgba(0,0,0,.5)');
    gr.addColorStop(1, 'rgba(0,0,0,.86)');
    ctx.fillStyle = gr;
    ctx.fillRect(0, h * 0.45, w, h * 0.55);

    /* 위쪽 진행 막대 */
    var n = opt.cutCount || 1, idx = opt.index || 0;
    var pad = 56, gap = 10, segW = (w - pad * 2 - gap * (n - 1)) / n;
    for (var i = 0; i < n; i++) {
      var x = pad + i * (segW + gap);
      ctx.fillStyle = 'rgba(255,255,255,.2)';
      roundRect(ctx, x, 74, segW, 6, 3); ctx.fill();
      var fill = i < idx ? 1 : i > idx ? 0 : t;
      if (fill > 0) {
        ctx.fillStyle = th.accent;
        roundRect(ctx, x, 74, Math.max(6, segW * fill), 6, 3); ctx.fill();
      }
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (cut.label) {
      ctx.font = '800 30px ' + SANS;
      var lw = ctx.measureText(cut.label).width + 60;
      ctx.fillStyle = 'rgba(0,0,0,.45)';
      roundRect(ctx, w / 2 - lw / 2, h - 770, lw, 62, 31); ctx.fill();
      ctx.fillStyle = th.accent;
      ctx.fillText(cut.label, w / 2, h - 738);
    }

    var titleSize = String(cut.title || '').length > 22 ? 78 : 92;
    ctx.fillStyle = style === 'gold' ? th.accent : '#ffffff';
    ctx.font = '900 ' + titleSize + 'px ' + SANS;
    var hl = fitLines(wrap(ctx, cut.title || '', w - 160), 3);
    var vPos = opt.subPos || 'bottom';
    var vShift = vPos === 'top' ? -640 : vPos === 'mid' ? -300 : 0;
    var hy = h - 600 - ((hl.length - 1) * (titleSize * 1.18)) / 2 + vShift;
    hl.forEach(function (ln, i2) {
      ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 18;
      ctx.fillText(ln, w / 2, hy + i2 * titleSize * 1.18);
      ctx.shadowBlur = 0;
    });

    if (cut.sub) {
      var vSize = Math.round(42 * subScaleOf(opt.subScale));
      ctx.fillStyle = 'rgba(255,255,255,.9)';
      ctx.font = '600 ' + vSize + 'px ' + SANS;
      var sb = fitLines(wrap(ctx, cut.sub, w - 200), 3);
      sb.forEach(function (ln, i3) {
        var sy = hy + (hl.length - 1) * titleSize * 1.18 + 96 + i3 * (vSize * 1.4);
        if (opt.subBox === 'box') drawSubBg(ctx, ln, w / 2, sy, vSize, false);
        subShadow(ctx, opt.subBox, false);
        ctx.fillStyle = 'rgba(255,255,255,.92)';
        ctx.font = '600 ' + vSize + 'px ' + SANS;
        ctx.fillText(ln, w / 2, sy);
        ctx.shadowBlur = 0;
      });
    }

    drawWatermark(ctx, w, h, opt, th, false);

    ctx.fillStyle = 'rgba(255,255,255,.7)';
    ctx.font = '700 28px ' + SANS;
    ctx.fillText((opt.churchName || '덕신교회') + ' · ' + (opt.season || ''), w / 2, h - 150);
    ctx.fillStyle = th.accent;
    ctx.font = '700 24px ' + SANS;
    ctx.fillText(opt.dateLabel || '', w / 2, h - 104);
  }

  function audioStream(video) {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      if (!video._acNode) {
        var ac = new AC();
        var src = ac.createMediaElementSource(video);
        var dest = ac.createMediaStreamDestination();
        src.connect(dest);                 /* 녹화에만 담고, 스피커로는 내보내지 않습니다 */
        video._acNode = { ac: ac, dest: dest };
      }
      if (video._acNode.ac.state === 'suspended') video._acNode.ac.resume();
      return video._acNode.dest.stream;
    } catch (e) { return null; }
  }

  /* ── 설교 영상 파일로 숏츠 만들기 (화면 + 원본 음성 + 자막) ── */
  function recordVideo(opt) {
    return new Promise(function (resolve, reject) {
      if (typeof MediaRecorder === 'undefined') return reject(new Error('이 브라우저는 영상 만들기를 지원하지 않습니다.'));
      if (!HTMLCanvasElement.prototype.captureStream) return reject(new Error('이 브라우저는 캔버스 녹화를 지원하지 않습니다.'));
      var video = opt.video;
      if (!video) return reject(new Error('설교 영상 파일을 먼저 올려 주세요'));

      var canvas = document.createElement('canvas');
      canvas.width = 1080; canvas.height = 1920;
      var ctx = canvas.getContext('2d');
      var mime = pickMime();
      var stream = canvas.captureStream(30);

      var wantAudio = opt.audio !== 'mute';
      var audioTrack = null;
      if (wantAudio) {
        try { video.muted = false; video.volume = 1; } catch (e) {}
        var aStream = audioStream(video);
        if (aStream && aStream.getAudioTracks().length) {
          audioTrack = aStream.getAudioTracks()[0];
          stream.addTrack(audioTrack);
        }
      } else {
        try { video.muted = true; } catch (e) {}
      }

      var rec;
      try {
        rec = new MediaRecorder(stream, mime.mime ? { mimeType: mime.mime, videoBitsPerSecond: 6500000, audioBitsPerSecond: 128000 } : undefined);
      } catch (e) { return reject(e); }

      var cuts = (opt.cuts && opt.cuts.length) ? opt.cuts : [{ title: '' }];
      var start = Math.max(0, Number(opt.clip && opt.clip.start) || 0);
      var end = Number(opt.clip && opt.clip.end) || (start + 30);
      if (video.duration && isFinite(video.duration)) end = Math.min(end, video.duration);
      if (end - start < 2) end = Math.min(start + 2, video.duration || start + 2);
      var dur = end - start;
      var per = dur / cuts.length;
      var chunks = [];
      var stopped = false;

      function finish() {
        if (stopped) return;
        stopped = true;
        try { video.pause(); } catch (e) {}
        setTimeout(function () { try { rec.stop(); } catch (e) { resolve({ blob: new Blob(chunks, { type: mime.mime || 'video/webm' }), ext: 'webm', type: mime.mime }); } }, 220);
      }

      rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = function () {
        try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
        var type = (chunks[0] && chunks[0].type) || mime.mime || 'video/webm';
        resolve({ blob: new Blob(chunks, { type: type }), ext: /mp4/.test(type) ? 'mp4' : 'webm', type: type, withAudio: !!audioTrack });
      };
      rec.onerror = function (e) { reject(e.error || new Error('녹화 중 문제가 생겼습니다')); };

      function draw() {
        var pos = video.currentTime - start;
        var p = Math.max(0, Math.min(1, pos / dur));
        var idx = Math.min(cuts.length - 1, Math.floor(pos / per));
        var local = Math.max(0, Math.min(1, (pos - idx * per) / per));
        drawVideoFrame(ctx, 1080, 1920, {
          video: video, cut: cuts[idx], index: idx, cutCount: cuts.length,
          t: local, allT: p, fit: opt.fit, theme: opt.theme, style: opt.style,
          layout: opt.layout, anim: opt.anim,
          subPos: opt.subPos, subScale: opt.subScale, subBox: opt.subBox,
          wm: opt.wm, wmSub: opt.wmSub, wmLine: opt.wmLine,
          churchName: opt.churchName, season: opt.season, dateLabel: opt.dateLabel
        });
        if (opt.onProgress) opt.onProgress(p, idx);
      }

      function loop() {
        if (stopped) return;
        draw();
        if (video.currentTime >= end - 0.02 || video.ended) { finish(); return; }
        requestAnimationFrame(loop);
      }

      function begin() {
        rec.start(200);
        video.play().then(function () { requestAnimationFrame(loop); }).catch(function () {
          /* 소리 때문에 재생이 막히면 음소거로 한 번 더 */
          try {
            video.muted = true;
            video.play().then(function () { requestAnimationFrame(loop); }).catch(function (e2) { finish(); reject(e2); });
          } catch (e3) { finish(); reject(e3); }
        });
      }

      try {
        video.pause();
        if (Math.abs(video.currentTime - start) > 0.15) {
          video.addEventListener('seeked', function once() {
            video.removeEventListener('seeked', once);
            begin();
          });
          video.currentTime = start;
        } else begin();
      } catch (e) { reject(e); }
    });
  }

  /* ── 유튜브 구간 되풀이 재생용 주소 ── */
  function ytEmbed(id, start, end, mute) {
    return 'https://www.youtube.com/embed/' + encodeURIComponent(id) +
      '?start=' + Math.round(start || 0) + (end ? '&end=' + Math.round(end) : '') +
      '&autoplay=' + (mute ? 1 : 0) + '&mute=' + (mute ? 1 : 0) +
      '&loop=' + (end ? 0 : 1) + (end ? '' : '&playlist=' + encodeURIComponent(id)) +
      '&rel=0&modestbranding=1&playsinline=1';
  }

  window.SHORTS = {
    THEMES: THEMES,
    themeOf: themeOf,
    registerTheme: registerTheme,
    removeTheme: removeTheme,
    drawVerseCard: drawVerseCard,
    drawCoverCard: drawCoverCard,
    drawInviteCard: drawInviteCard,
    drawCut: drawCut,
    record: record,
    recordVideo: recordVideo,
    drawVideoFrame: drawVideoFrame,
    motionBG: motionBG,
    ytEmbed: ytEmbed,
    pickMime: pickMime
  };
})();
