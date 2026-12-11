/* 예배용 .pptx 만들기 — 파워포인트가 만든 16:9 빈 문서 서식을 바탕으로 슬라이드만 채운다.
   배경은 테마 그림(1920×1080) 한 장을 모든 슬라이드가 함께 쓴다. */
(function (global) {
  'use strict';
  var EMU = 914400;                     /* 1 inch */
  var SLW = 13.333333, SLH = 7.5;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c];
    });
  }
  function emu(inch) { return Math.round(inch * EMU); }

  /* 글자 폭 어림 (한글 1em, 영문·숫자는 좁게) */
  function textWidthPt(line, size) {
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

  /* 상자 안에 들어가도록 글자 크기를 줄인다 */
  function fitSize(lines, base, boxWIn, boxHIn, lineFactor) {
    var maxW = boxWIn * 72, maxH = boxHIn * 72;
    var size = base;
    lineFactor = lineFactor || 1.3;
    while (size > 14) {
      var widest = 0;
      lines.forEach(function (l) { widest = Math.max(widest, textWidthPt(l, size)); });
      var tall = Math.max(1, lines.length) * size * lineFactor;
      if (widest <= maxW && tall <= maxH) break;
      size -= 1;
    }
    return size;
  }

  function runXml(text, o) {
    var rpr = '<a:rPr lang="ko-KR" sz="' + Math.round(o.size * 100) + '"' + (o.bold ? ' b="1"' : '') + ' dirty="0">';
    var inner = '';
    if (o.outline) {
      inner += '<a:ln w="' + Math.round(o.size * 40) + '"><a:solidFill><a:srgbClr val="000000"><a:alpha val="52000"/></a:srgbClr></a:solidFill></a:ln>';
    }
    inner += '<a:solidFill><a:srgbClr val="' + o.color.replace('#', '').toUpperCase() + '"/></a:solidFill>';
    if (o.shadow) {
      inner += '<a:effectLst><a:outerShdw blurRad="' + Math.round(o.size * 900) + '" dist="' + Math.round(o.size * 700) +
        '" dir="2700000" algn="ctr" rotWithShape="0"><a:srgbClr val="000000"><a:alpha val="48000"/></a:srgbClr></a:outerShdw></a:effectLst>';
    }
    inner += '<a:latin typeface="' + esc(o.font) + '"/><a:ea typeface="' + esc(o.font) + '"/><a:cs typeface="' + esc(o.font) + '"/>';
    rpr += inner + '</a:rPr>';
    return '<a:r>' + rpr + '<a:t>' + esc(text) + '</a:t></a:r>';
  }

  function paraXml(text, o) {
    return '<a:p><a:pPr algn="' + (o.align || 'ctr') + '"><a:lnSpc><a:spcPct val="' + (o.lnSpc || 128000) + '"/></a:lnSpc></a:pPr>' +
      runXml(text, o) + '</a:p>';
  }

  var SID = 2;
  function textBox(o) {
    SID++;
    var paras = (o.lines && o.lines.length ? o.lines : ['']).map(function (l) {
      return paraXml(l === '' ? ' ' : l, {
        size: o.size, bold: !!o.bold, color: o.color, font: o.font,
        outline: !!o.outline, shadow: !!o.shadow, align: o.align, lnSpc: o.lnSpc
      });
    }).join('');
    return '<p:sp><p:nvSpPr><p:cNvPr id="' + SID + '" name="Text ' + SID + '"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>' +
      '<p:spPr><a:xfrm><a:off x="' + emu(o.x) + '" y="' + emu(o.y) + '"/><a:ext cx="' + emu(o.w) + '" cy="' + emu(o.h) + '"/></a:xfrm>' +
      '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>' +
      '<p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="' + (o.anchor || 'ctr') + '" anchorCtr="1" rtlCol="0"/>' +
      '<a:lstStyle/>' + paras + '</p:txBody></p:sp>';
  }

  function slideXml(c, bgRid) {
    var shapes = '';
    if (c.kind === 'title') {
      var ts = Math.min(72, Math.max(34, Math.round((c.baseSize || 40) * 1.35)));
      shapes += textBox({ x: 0.8, y: 1.55, w: 11.73, h: 2.7, lines: [c.title], size: ts, bold: true,
        color: c.textColor, font: c.font, outline: c.outline, shadow: c.shadow, align: 'ctr' });
      if (c.key) {
        shapes += textBox({ x: 0.8, y: 4.45, w: 11.73, h: 0.75, lines: ['Key ' + c.key], size: 22,
          color: c.tagColor, font: c.font, align: 'ctr' });
      }
    } else if (c.kind === 'amen') {
      shapes += textBox({ x: 0.8, y: 2.1, w: 11.73, h: 2.6, lines: ['아멘'], size: 60, bold: true,
        color: c.textColor, font: c.font, outline: c.outline, shadow: c.shadow, align: 'ctr' });
    } else {
      if (c.tagText) {
        shapes += textBox({ x: 0.65, y: 0.3, w: 5.0, h: 0.5, lines: [c.tagText], size: 16, bold: true,
          color: c.tagColor, font: c.font, align: 'l' });
      }
      shapes += textBox({ x: 0.75, y: 0.85, w: 11.83, h: 5.75, lines: c.lines, size: c.size, bold: true,
        color: c.textColor, font: c.font, outline: c.outline, shadow: c.shadow, align: 'ctr', lnSpc: 130000 });
    }
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
      '<p:cSld><p:bg><p:bgPr><a:blipFill dpi="0" rotWithShape="1"><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></a:blipFill><a:effectLst/></p:bgPr></p:bg>' +
      '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
      '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
      shapes + '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>';
  }

  var SLIDE_REL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout7.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/bg1.jpg"/>' +
    '</Relationships>';

  function parseXml(s) { return new DOMParser().parseFromString(s, 'application/xml'); }
  function serXml(d) { return new XMLSerializer().serializeToString(d); }
  function ns(el, name) { return el.getElementsByTagNameNS('*', name); }

  async function canvasJpg(cv) {
    var blob = await new Promise(function (r) { cv.toBlob(r, 'image/jpeg', 0.93); });
    return new Uint8Array(await blob.arrayBuffer());
  }

  async function build(deck) {
    var base = global.__PPTX_BASE;
    if (!base) throw new Error('PPTX 서식을 불러오지 못했습니다');
    if (!global.JSZip) throw new Error('PPTX 도구를 불러오지 못했습니다');
    var zip = new JSZip();
    var slides = deck.slides || [];
    if (!slides.length) throw new Error('만들 슬라이드가 없습니다');
    var d = deck.design || {};

    Object.keys(base).forEach(function (k) {
      if (/^ppt\/slides\//.test(k)) return;        /* 기본 슬라이드는 쓰지 않는다 */
      zip.file(k, base[k]);
    });

    /* 배경 그림 */
    var bgCv = global.WorshipLyrics.themeCanvas(d.theme || 'navy', 1920, 1080);
    zip.file('ppt/media/bg1.jpg', await canvasJpg(bgCv));

    /* 슬라이드 */
    slides.forEach(function (s, i) {
      var c = {
        kind: s.kind, title: s.title || s.songTitle || '', key: s.key || '',
        lines: s.lines || [], size: s.size || d.size || 40, baseSize: d.size || 40,
        textColor: (d.theme === 'light' ? '#1b2434' : '#ffffff'),
        tagColor: (d.theme === 'light' ? '#8a6d2f' : (d.theme === 'kids' ? '#fff3b0' : '#e7d9b8')),
        font: d.font || '맑은 고딕', outline: d.outline !== false, shadow: d.shadow !== false,
        tagText: d.tag !== false ? (s.tag || '') : ''
      };
      if (s.kind === 'lyric' && d.tag !== false && s.label) c.tagText = s.label;
      zip.file('ppt/slides/slide' + (i + 1) + '.xml', slideXml(c, 'rId2'));
      zip.file('ppt/slides/_rels/slide' + (i + 1) + '.xml.rels', SLIDE_REL);
    });

    /* 내용 형식 */
    var ct = parseXml(base['[Content_Types].xml']);
    var ctRoot = ct.documentElement;
    Array.prototype.slice.call(ns(ct, 'Override')).forEach(function (o) {
      if (/^\/ppt\/slides\/slide\d+\.xml$/.test(o.getAttribute('PartName') || '')) o.parentNode.removeChild(o);
    });
    var hasJpg = Array.prototype.slice.call(ns(ct, 'Default')).some(function (e) {
      return (e.getAttribute('Extension') || '').toLowerCase() === 'jpg';
    });
    if (!hasJpg) {
      var def = parseXml('<Default xmlns="http://schemas.openxmlformats.org/package/2006/content-types" Extension="jpg" ContentType="image/jpeg"/>').documentElement;
      ctRoot.insertBefore(ct.importNode(def, true), ctRoot.firstChild);
    }
    slides.forEach(function (_, i) {
      var o = parseXml('<Override xmlns="http://schemas.openxmlformats.org/package/2006/content-types" PartName="/ppt/slides/slide' + (i + 1) +
        '.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>').documentElement;
      ctRoot.appendChild(ct.importNode(o, true));
    });
    zip.file('[Content_Types].xml', serXml(ct));

    /* 패키지 관계 — 빠진 부분(썸네일·프린터 설정)의 관계는 지운다 */
    var rels = parseXml(base['_rels/.rels']);
    Array.prototype.slice.call(ns(rels, 'Relationship')).forEach(function (r) {
      if (/thumbnail\.jpeg$/i.test(r.getAttribute('Target') || '')) r.parentNode.removeChild(r);
    });
    zip.file('_rels/.rels', serXml(rels));

    /* 발표 문서 */
    var pres = parseXml(base['ppt/presentation.xml']);
    var sldSz = ns(pres, 'sldSz')[0];
    if (sldSz) { sldSz.setAttribute('cx', '12192000'); sldSz.setAttribute('cy', '6858000'); sldSz.setAttribute('type', 'screen16x9'); }
    var presRels = parseXml(base['ppt/_rels/presentation.xml.rels']);
    var maxRid = 0;
    Array.prototype.slice.call(ns(presRels, 'Relationship')).forEach(function (r) {
      var id = r.getAttribute('Id') || '';
      var m = /^rId(\d+)$/.exec(id);
      if (m) maxRid = Math.max(maxRid, Number(m[1]));
      if (/printerSettings/.test(r.getAttribute('Type') || '') || /\/slide$/.test(r.getAttribute('Type') || '')) {
        r.parentNode.removeChild(r);
      }
    });
    var ridOf = [];
    slides.forEach(function (_, i) {
      var rid = 'rId' + (++maxRid);
      ridOf.push(rid);
      var rel = parseXml('<Relationship xmlns="http://schemas.openxmlformats.org/package/2006/relationships" Id="' + rid +
        '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide' + (i + 1) + '.xml"/>').documentElement;
      presRels.documentElement.appendChild(presRels.importNode(rel, true));
    });
    var idLst = ns(pres, 'sldIdLst')[0];
    if (!idLst) {
      idLst = parseXml('<p:sldIdLst xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>').documentElement;
      var anchor = ns(pres, 'sldSz')[0];
      anchor.parentNode.insertBefore(pres.importNode(idLst, true), anchor);
      idLst = ns(pres, 'sldIdLst')[0];
    }
    while (idLst.firstChild) idLst.removeChild(idLst.firstChild);
    slides.forEach(function (_, i) {
      var e = parseXml('<p:sldId xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" id="' + (256 + i) +
        '" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="' + ridOf[i] + '"/>').documentElement;
      idLst.appendChild(pres.importNode(e, true));
    });
    zip.file('ppt/presentation.xml', serXml(pres));
    zip.file('ppt/_rels/presentation.xml.rels', serXml(presRels));

    /* 코어 속성 — 제목·만든 시각 */
    try {
      var core = parseXml(base['docProps/core.xml']);
      var titleEl = ns(core, 'title')[0];
      if (titleEl) titleEl.textContent = deck.title || '덕신교회 찬양';
      zip.file('docProps/core.xml', serXml(core));
    } catch (e) {}

    var blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
    return { blob: blob, count: slides.length };
  }

  /* ── 그림 슬라이드 덱 (악보 → PPT) ───────────────────────────
     슬라이드 한 장이 16:9 그림 한 장(1920×1080)으로 꽉 차게 들어간다. */
  function picXml(id, rid, name) {
    return '<p:pic><p:nvPicPr><p:cNvPr id="' + id + '" name="' + esc(name) + '"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>' +
      '<p:blipFill><a:blip r:embed="' + rid + '"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>' +
      '<p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="12192000" cy="6858000"/></a:xfrm>' +
      '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>';
  }

  function imageSlideXml(rid, bgHex, name) {
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
      '<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="' + String(bgHex || '000000').replace('#', '').toUpperCase() + '"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>' +
      '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
      '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
      picXml(2, rid, name) + '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>';
  }

  function imageRels() {
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout7.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/score1.jpg"/>' +
      '</Relationships>';
  }

  async function buildImages(images, opt) {
    opt = opt || {};
    var base = global.__PPTX_BASE;
    if (!base) throw new Error('PPTX 서식을 불러오지 못했습니다');
    if (!global.JSZip) throw new Error('PPTX 도구를 불러오지 못했습니다');
    if (!images || !images.length) throw new Error('만들 슬라이드가 없습니다');
    var zip = new JSZip();
    Object.keys(base).forEach(function (k) {
      if (/^ppt\/slides\/|^ppt\/media\//.test(k)) return;      /* 기본 슬라이드·그림은 쓰지 않는다 */
      zip.file(k, base[k]);
    });

    images.forEach(function (im, i) {
      var n = i + 1;
      zip.file('ppt/media/score' + n + '.jpg', im.data);
      zip.file('ppt/slides/slide' + n + '.xml', imageSlideXml('rId2', opt.bg || '0B0F14', '악보 ' + n));
      zip.file('ppt/slides/_rels/slide' + n + '.xml.rels', imageRels().replace(/score1\.jpg/, 'score' + n + '.jpg'));
    });

    /* 내용 형식 */
    var ct = parseXml(base['[Content_Types].xml']);
    var ctRoot = ct.documentElement;
    Array.prototype.slice.call(ns(ct, 'Override')).forEach(function (o) {
      if (/^\/ppt\/(slides\/slide\d+\.xml|media\/)/.test(o.getAttribute('PartName') || '')) o.parentNode.removeChild(o);
    });
    var hasJpg = Array.prototype.slice.call(ns(ct, 'Default')).some(function (e) {
      return (e.getAttribute('Extension') || '').toLowerCase() === 'jpg';
    });
    if (!hasJpg) {
      var def = parseXml('<Default xmlns="http://schemas.openxmlformats.org/package/2006/content-types" Extension="jpg" ContentType="image/jpeg"/>').documentElement;
      ctRoot.insertBefore(ct.importNode(def, true), ctRoot.firstChild);
    }
    images.forEach(function (_, i) {
      var o = parseXml('<Override xmlns="http://schemas.openxmlformats.org/package/2006/content-types" PartName="/ppt/slides/slide' + (i + 1) +
        '.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>').documentElement;
      ctRoot.appendChild(ct.importNode(o, true));
    });
    zip.file('[Content_Types].xml', serXml(ct));

    /* 패키지 관계 — 썸네일 관계는 지운다 */
    var rels = parseXml(base['_rels/.rels']);
    Array.prototype.slice.call(ns(rels, 'Relationship')).forEach(function (r) {
      if (/thumbnail\.jpeg$/i.test(r.getAttribute('Target') || '')) r.parentNode.removeChild(r);
    });
    zip.file('_rels/.rels', serXml(rels));

    /* 발표 문서 */
    var pres = parseXml(base['ppt/presentation.xml']);
    var sldSz = ns(pres, 'sldSz')[0];
    if (sldSz) { sldSz.setAttribute('cx', '12192000'); sldSz.setAttribute('cy', '6858000'); sldSz.setAttribute('type', 'screen16x9'); }
    var presRels = parseXml(base['ppt/_rels/presentation.xml.rels']);
    var maxRid = 0;
    Array.prototype.slice.call(ns(presRels, 'Relationship')).forEach(function (r) {
      var m = /^rId(\d+)$/.exec(r.getAttribute('Id') || '');
      if (m) maxRid = Math.max(maxRid, Number(m[1]));
      var type = r.getAttribute('Type') || '';
      if (/printerSettings/.test(type) || /\/slide$/.test(type)) r.parentNode.removeChild(r);
    });
    var ridOf = [];
    images.forEach(function (_, i) {
      var rid = 'rId' + (++maxRid);
      ridOf.push(rid);
      var rel = parseXml('<Relationship xmlns="http://schemas.openxmlformats.org/package/2006/relationships" Id="' + rid +
        '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide' + (i + 1) + '.xml"/>').documentElement;
      presRels.documentElement.appendChild(presRels.importNode(rel, true));
    });
    var idLst = ns(pres, 'sldIdLst')[0];
    if (!idLst) {
      idLst = parseXml('<p:sldIdLst xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>').documentElement;
      var anchor = ns(pres, 'sldSz')[0];
      anchor.parentNode.insertBefore(pres.importNode(idLst, true), anchor);
      idLst = ns(pres, 'sldIdLst')[0];
    }
    while (idLst.firstChild) idLst.removeChild(idLst.firstChild);
    images.forEach(function (_, i) {
      var e = parseXml('<p:sldId xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" id="' + (256 + i) +
        '" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="' + ridOf[i] + '"/>').documentElement;
      idLst.appendChild(pres.importNode(e, true));
    });
    zip.file('ppt/presentation.xml', serXml(pres));
    zip.file('ppt/_rels/presentation.xml.rels', serXml(presRels));

    try {
      var core = parseXml(base['docProps/core.xml']);
      var titleEl = ns(core, 'title')[0];
      if (titleEl) titleEl.textContent = opt.title || '덕신교회 악보';
      zip.file('docProps/core.xml', serXml(core));
    } catch (e) {}

    var blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
    return { blob: blob, count: images.length };
  }

  global.WorshipPptx = { build: build, buildImages: buildImages, fitSize: fitSize, textWidthPt: textWidthPt };
})(window);
