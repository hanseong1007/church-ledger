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
    }
  };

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
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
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
    var th = THEMES[opt.theme] || THEMES.navy;
    var w = canvas.width = 1080, h = canvas.height = 1920;
    var ctx = canvas.getContext('2d');
    var t = Math.max(0, Math.min(1, opt.t || 0));          /* 이 컷 안에서의 진행 */
    var all = Math.max(0, Math.min(1, opt.allT || 0));      /* 전체 진행 */
    var cut = opt.cut || {};
    var style = opt.style || 'bold';

    if (opt.motion) motionBG(ctx, w, h, opt.motion, opt.bgTime || 0, th);
    else bg(ctx, w, h, th);
    glow(ctx, w * (0.3 + 0.4 * t), h * 0.28, 780, th.glow);
    glow(ctx, w * 0.5, h * 0.92, 640, 'rgba(0,0,0,.35)');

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
      var hy = 860 - ((hl.length - 1) * 118) / 2 + rise;
      if (style === 'gold') ctx.fillStyle = th.accent;
      hl.forEach(function (ln, i) { ctx.fillText(ln, w / 2, hy + i * 118); });

      if (cut.sub) {
        ctx.fillStyle = style === 'gold' ? th.text : th.sub;
        ctx.font = '600 46px ' + SANS;
        var sb = fitLines(wrap(ctx, cut.sub, w - 230), 4);
        sb.forEach(function (ln, i) {
          ctx.fillText(ln, w / 2, hy + (hl.length - 1) * 118 + 130 + i * 66);
        });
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
          theme: opt.theme, style: opt.style, label: opt.label,
          motion: opt.motion, bgTime: el / 1000,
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
    var th = THEMES[opt.theme] || THEMES.navy;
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
    var hy = h - 600 - ((hl.length - 1) * (titleSize * 1.18)) / 2;
    hl.forEach(function (ln, i2) {
      ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 18;
      ctx.fillText(ln, w / 2, hy + i2 * titleSize * 1.18);
      ctx.shadowBlur = 0;
    });

    if (cut.sub) {
      ctx.fillStyle = 'rgba(255,255,255,.88)';
      ctx.font = '600 42px ' + SANS;
      var sb = fitLines(wrap(ctx, cut.sub, w - 200), 3);
      sb.forEach(function (ln, i3) { ctx.fillText(ln, w / 2, hy + (hl.length - 1) * titleSize * 1.18 + 96 + i3 * 58); });
    }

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
          t: local, fit: opt.fit, theme: opt.theme, style: opt.style,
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
    drawVerseCard: drawVerseCard,
    drawCoverCard: drawCoverCard,
    drawCut: drawCut,
    record: record,
    recordVideo: recordVideo,
    drawVideoFrame: drawVideoFrame,
    motionBG: motionBG,
    ytEmbed: ytEmbed,
    pickMime: pickMime
  };
})();
