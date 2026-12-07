/* ══════════════════════════════════════════════════════════════════════
   덕신교회 주보 · 말씀
   탭1 주보 · 탭2 설교 요약·나눔지 · 탭3 말씀카드·숏츠 · ⚙️ 관리자
   ══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  /* ─────────── 상수 ─────────── */
  var APP_VERSION = '1.2.1';
  /* 덕신교회 통합포털 계정 확인용(금전출납부 서버). 관리자 로그인에만 씁니다. */
  var LEDGER_URL = 'https://script.google.com/macros/s/AKfycbwyS5AWgCcTvLmvIHcpI_r_AoBE8Xx_mSvz_q_KJyg0nuyqHBP_xBJdhS1V1-F2kaHR/exec';
  var K_DATA = 'djubo.data.v1';
  var K_ADMIN = 'djubo.admin.v1';
  var K_SYNC = 'djubo.sync.v1';
  /* 유튜브 자막 도우미(Cloudflare Pages 함수). 깃허브 페이지에서 열어도 부를 수 있게 주소를 박아 둡니다. */
  var YT_API = 'https://deoksin-church.pages.dev/api/yt-transcript';
  var IDLE_MS = 30 * 60 * 1000;

  var DEFAULTS = JSON.parse(JSON.stringify(window.DJUBO || {}));
  var state = {
    data: null,
    bid: '',
    tab: 'bulletin',
    admin: null,
    lastAct: Date.now(),
    draft: null,
    admPane: 'basic',
    card: { theme: 'navy', vi: 0 },
    shorts: {
      theme: 'navy', style: 'bold', perCut: 4000, cuts: [], playing: false, blob: null, ext: 'webm',
      bg: 'motion', motion: 'light', fit: 'fill', audio: 'keep',
      videoName: '', videoUrl: '', videoDur: 0, clip: { start: 0, end: 30 },
      ytHl: [], ytIdx: 0, msg: '', busy: false,
      /* AutoClip (12-07) */
      preset: 'classic', layout: 'classic', anim: 'fade',
      hl: [], hlCut: 1, hlMsg: '',
      refPalette: null, refName: '', refMsg: '', refColor: '#6f7686', refBusy: false,
      coverTitle: '', coverBlob: null, metaKind: 'youtube',
      /* 자막 꾸미기·워터마크·은혜 구간 (12-08) */
      subSize: 'normal', subPos: 'bottom', subBox: 'shadow', wm: true, wmSub: true,
      moments: [], momentDur: 45, momentMsg: '', segments: [], momentsEst: false, ytEst: false,
      evPreset: 'friend', evRatio: '1x1', evMsg: '', evText: ''
    },
    ocr: { cache: {}, busy: false, report: null, raw: '', msg: '' },
    yt: { msg: '', color: '#6f7686' },
    manuscript: '',
    cardSub: 'card'
  };

  /* ─────────── 작은 도구 ─────────── */
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function jget(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function jset(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function num(v) { return String(v == null ? '' : v).replace(/[^0-9]/g, ''); }
  function toast(msg) {
    var t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    requestAnimationFrame(function () { t.classList.add('show'); });
    clearTimeout(toast._t);
    toast._t = setTimeout(function () {
      t.classList.remove('show');
      setTimeout(function () { t.hidden = true; }, 240);
    }, 2600);
  }

  function copyText(txt) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(txt).then(function () { return true; }).catch(function () { return legacyCopy(txt); });
    }
    return Promise.resolve(legacyCopy(txt));
  }
  function legacyCopy(txt) {
    try {
      var ta = document.createElement('textarea');
      ta.value = txt;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, ta.value.length);
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (e) { return false; }
  }
  function download(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1200);
  }
  function dataURLtoBlob(d) {
    var p = d.split(','), m = p[0].match(/:(.*?);/), b = atob(p[1]);
    var u = new Uint8Array(b.length);
    for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
    return new Blob([u], { type: m ? m[1] : 'image/png' });
  }
  function hasShareFiles() {
    try { return !!(navigator.canShare && navigator.canShare({ files: [new File([new Blob(['x'])], 'x.png', { type: 'image/png' })] })); }
    catch (e) { return false; }
  }

  /* ─────────── 데이터 ─────────── */
  function loadData() {
    var saved = jget(K_DATA, null);
    if (saved && Array.isArray(saved.bulletins) && saved.bulletins.length) {
      state.data = {
        church: saved.church || clone(DEFAULTS.church),
        verses: (saved.verses && saved.verses.length) ? saved.verses : clone(DEFAULTS.verses),
        bulletins: saved.bulletins,
        syncUrl: saved.syncUrl || DEFAULTS.syncUrl || '',
        syncKey: saved.syncKey || '',
        updatedAt: saved.updatedAt || 0
      };
    } else {
      state.data = {
        church: clone(DEFAULTS.church),
        verses: clone(DEFAULTS.verses),
        bulletins: clone(DEFAULTS.bulletins),
        syncUrl: DEFAULTS.syncUrl || '',
        syncKey: DEFAULTS.syncKey || '',
        updatedAt: 0
      };
    }
    var sync = jget(K_SYNC, null);
    if (sync && sync.url) { state.data.syncUrl = state.data.syncUrl || sync.url; state.data.syncKey = state.data.syncKey || sync.key || ''; }
    state.bid = newestId();
  }
  function newestId() {
    var list = state.data.bulletins.slice().sort(function (a, b) { return String(b.date || b.id).localeCompare(String(a.date || a.id)); });
    return list.length ? list[0].id : '';
  }
  function bulletin() {
    var list = state.data.bulletins;
    for (var i = 0; i < list.length; i++) if (list[i].id === state.bid) return list[i];
    return list[0];
  }
  function saveData(msg) {
    var ok = jset(K_DATA, state.data);
    if (!ok) { toast('이 기기 저장 공간이 꽉 찼습니다 · 사진을 줄여 보세요'); return false; }
    if (msg) toast(msg);
    return true;
  }
  function setPath(obj, path, val) {
    var parts = String(path).split('.');
    var cur = obj;
    for (var i = 0; i < parts.length - 1; i++) {
      var k = parts[i];
      if (cur[k] == null) cur[k] = /^\d+$/.test(parts[i + 1]) ? [] : {};
      cur = cur[k];
    }
    cur[parts[parts.length - 1]] = val;
  }
  function getPath(obj, path) {
    return String(path).split('.').reduce(function (o, k) { return (o == null ? undefined : o[k]); }, obj);
  }

  /* 교회 밖(구글 시트)에서 온 주보를 받아 옵니다 — 없으면 내장 주보 그대로 */
  function pullRemote(silent) {
    var url = state.data.syncUrl;
    if (!url) return Promise.resolve(false);
    var ctl = window.AbortController ? new AbortController() : null;
    var tm = setTimeout(function () { if (ctl) ctl.abort(); }, 7000);
    return fetch(url + (url.indexOf('?') >= 0 ? '&' : '?') + 'action=get&v=' + Date.now(), { cache: 'no-store', signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        clearTimeout(tm);
        var d = j && (j.data || j);
        if (!d || !Array.isArray(d.bulletins) || !d.bulletins.length) return false;
        state.data.church = d.church || state.data.church;
        state.data.verses = (d.verses && d.verses.length) ? d.verses : state.data.verses;
        state.data.bulletins = d.bulletins;
        state.data.updatedAt = d.updatedAt || Date.now();
        jset(K_DATA, state.data);
        state.bid = newestId();
        renderAll();
        if (!silent) toast('구글 시트에서 최신 주보를 받았습니다');
        return true;
      })
      .catch(function () { clearTimeout(tm); if (!silent) toast('시트에 연결하지 못했습니다 · 이 기기 주보를 보여 줍니다'); return false; });
  }

  /* ─────────── 탭 ─────────── */
  function setTab(t) {
    state.tab = t;
    document.body.setAttribute('data-tab', t);
    $$('.tabbar .tab').forEach(function (b) { b.classList.toggle('on', b.dataset.tab === t); });
    $('#view-bulletin').hidden = t !== 'bulletin';
    $('#view-sermon').hidden = t !== 'sermon';
    $('#view-card').hidden = t !== 'card';
    if (t === 'sermon') renderSermon();
    if (t === 'card') renderCardView();
    window.scrollTo(0, 0);
  }

  /* ─────────── 주보 렌더 ─────────── */
  function renderAll() {
    renderCover();
    renderFeed();
    renderEndbar();
    if (state.tab === 'sermon') renderSermon();
  }

  function adventArt() {
    /* 대림절 촛불 그림 — 가지·잎·열매를 코드로 그립니다 */
    var petals = '', needles = '';
    function branch(cx, cy, ex, ey, cxp, cyp, n) {
      var s = '<path d="M' + cx + ' ' + cy + den(cx, cy, cxp, cyp, ex, ey) + '" fill="none" stroke="#2f5b3f" stroke-width="3" stroke-linecap="round"/>';
      for (var i = 1; i <= n; i++) {
        var t = i / (n + 1);
        var x = q(cx, cxp, ex, t), y = q(cy, cyp, ey, t);
        var dx = qd(cx, cxp, ex, t), dy = qd(cy, cyp, ey, t);
        var len = 18 - i * 0.7;
        var nx = -dy, ny = dx;
        var m = Math.sqrt(nx * nx + ny * ny) || 1;
        s += '<path d="M' + r1(x) + ' ' + r1(y) + ' l' + r1(nx / m * len) + ' ' + r1(ny / m * len - 6) + '" stroke="#3c7350" stroke-width="2.2" stroke-linecap="round"/>';
        s += '<path d="M' + r1(x) + ' ' + r1(y) + ' l' + r1(-nx / m * len) + ' ' + r1(-ny / m * len - 6) + '" stroke="#3c7350" stroke-width="2.2" stroke-linecap="round"/>';
      }
      return s;
    }
    function q(a, b, c, t) { return (1 - t) * (1 - t) * a + 2 * (1 - t) * t * b + t * t * c; }
    function qd(a, b, c, t) { return 2 * (1 - t) * (b - a) + 2 * t * (c - b); }
    function r1(v) { return Math.round(v * 10) / 10; }
    function den(x1, y1, cx, cy, x2, y2) { return ' Q' + cx + ' ' + cy + ' ' + x2 + ' ' + y2; }
    needles += branch(120, 286, 34, 176, 84, 236, 12);
    needles += branch(300, 286, 386, 176, 336, 236, 12);
    petals = '<circle cx="96" cy="206" r="6.4" fill="#a8453f"/><circle cx="112" cy="196" r="5.6" fill="#b95047"/>' +
      '<circle cx="86" cy="194" r="5" fill="#9c3f3a"/><circle cx="104" cy="216" r="5.2" fill="#b95047"/>' +
      '<circle cx="324" cy="206" r="6.4" fill="#a8453f"/><circle cx="308" cy="196" r="5.6" fill="#b95047"/>' +
      '<circle cx="334" cy="194" r="5" fill="#9c3f3a"/><circle cx="316" cy="216" r="5.2" fill="#b95047"/>';

    return '<svg viewBox="0 0 420 300" role="img" aria-label="대림절 촛불">' +
      '<defs>' +
      '<linearGradient id="cndA" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b498d2"/><stop offset=".42" stop-color="#7d5ca8"/><stop offset="1" stop-color="#4a2e6c"/></linearGradient>' +
      '<linearGradient id="cndB" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c0a8da"/><stop offset=".45" stop-color="#8a68b5"/><stop offset="1" stop-color="#523476"/></linearGradient>' +
      '<radialGradient id="flameG"><stop offset="0" stop-color="#fffce8"/><stop offset=".38" stop-color="#ffe19a"/><stop offset=".72" stop-color="#ffb43f"/><stop offset="1" stop-color="#ff9b21" stop-opacity="0"/></radialGradient>' +
      '<radialGradient id="haloG"><stop offset="0" stop-color="#ffe3a4" stop-opacity=".65"/><stop offset="1" stop-color="#ffe3a4" stop-opacity="0"/></radialGradient>' +
      '</defs>' +
      '<ellipse cx="150" cy="292" rx="120" ry="12" fill="#000" opacity=".22"/>' +
      needles + petals +
      '<circle cx="152" cy="104" r="86" fill="url(#haloG)"/>' +
      '<circle cx="258" cy="78" r="80" fill="url(#haloG)"/>' +
      /* 왼쪽(짧은) 초 */
      '<rect x="112" y="140" width="76" height="146" rx="12" fill="url(#cndA)"/>' +
      '<ellipse cx="150" cy="140" rx="38" ry="10" fill="#8e6bb4"/>' +
      '<ellipse cx="150" cy="140" rx="38" ry="10" fill="none" stroke="#c7b0e0" stroke-width="1.4" opacity=".6"/>' +
      '<path d="M150 140 q -7 -13 0 -24" fill="none" stroke="#2d2118" stroke-width="3.4" stroke-linecap="round"/>' +
      '<path d="M150 116 c -18 -18 -9 -44 0 -54 c 9 10 18 36 0 54 z" fill="url(#flameG)"/>' +
      /* 오른쪽(긴) 초 */
      '<rect x="220" y="112" width="78" height="174" rx="12" fill="url(#cndB)"/>' +
      '<ellipse cx="259" cy="112" rx="39" ry="10" fill="#9975bd"/>' +
      '<ellipse cx="259" cy="112" rx="39" ry="10" fill="none" stroke="#d1bde7" stroke-width="1.4" opacity=".6"/>' +
      '<path d="M259 112 q 7 -14 0 -26" fill="none" stroke="#2d2118" stroke-width="3.4" stroke-linecap="round"/>' +
      '<path d="M259 86 c -19 -19 -10 -47 0 -58 c 10 11 19 39 0 58 z" fill="url(#flameG)"/>' +
      '</svg>';
  }

  function renderCover() {
    var b = bulletin();
    if (!b) return;
    var s = b.sermon || {};
    $('#cover').innerHTML =
      '<div class="cover-art">' + adventArt() + '</div>' +
      '<div class="cover-inner">' +
      '<span class="cover-season">✦ ' + esc(b.season || '주일예배') + '</span>' +
      '<p class="cover-date">' + esc(b.dateLong || b.dateLabel || '') + '</p>' +
      '<div class="cover-rule"></div>' +
      '<h1>' + esc(s.title || '') + '</h1>' +
      '<p class="cover-pass">' + esc(s.passage || '') + '</p>' +
      (b.coverLine ? '<p class="cover-line">' + esc(b.coverLine) + '</p>' : '') +
      '</div>' +
      '<div class="cover-actions">' +
      '<button class="cbtn gold" data-act="share" type="button">📤 주보 공유</button>' +
      '<button class="cbtn ev" data-act="ev" type="button">💌 카톡전도</button>' +
      '<button class="cbtn" data-act="sermon" type="button">📖 설교 요약·나눔</button>' +
      '</div>';
    $$('#cover [data-act]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (btn.dataset.act === 'share') openShare();
        else if (btn.dataset.act === 'ev') openEvangelize();
        else setTab('sermon');
      });
    });
  }

  function cardHTML(n, title, sub, body, note) {
    return '<section class="card" id="c' + n + '" data-n="' + n + '">' +
      '<div class="card-head"><div class="cnum">' + n + '</div><div><h2>' + esc(title) + '</h2>' +
      (sub ? '<div class="sub">' + esc(sub) + '</div>' : '') + '</div></div>' + body +
      (note ? '<p class="card-note">' + esc(note) + '</p>' : '') + '</section>';
  }

  function renderFeed() {
    var b = bulletin(); if (!b) return;
    var w = b.worship || { services: [], rows: [] };
    var html = '';

    /* 1 · 주일예배 */
    var c1 = '<div class="svc">' + (w.services || []).map(function (s) {
      return '<div class="s"><b>' + esc(s.name) + '</b><small>' + esc(s.time) + '</small></div>';
    }).join('') + '</div><div class="wrows">' + (w.rows || []).map(function (r) {
      var lb = '<div class="lb">' + (r.star ? '<span class="star">※</span>' : '') + esc(r.label) + '</div>';
      if (r.common != null && r.common !== '') {
        return '<div class="wrow common' + (r.strong ? ' strong' : '') + '">' + lb + '<div class="vv">' + esc(r.common) + '</div></div>';
      }
      return '<div class="wrow' + (r.strong ? ' strong' : '') + '">' + lb +
        '<div class="vv">' + esc(r.v1 || '') + '</div><div class="vv">' + esc(r.v2 || '') + '</div></div>';
    }).join('') + '</div>';
    html += cardHTML(1, '주일예배', b.season + ' · ' + (b.dateLabel || ''), c1);

    /* 2 · 수요·새벽 */
    var m = b.midweek || { services: [], rows: [], dawnRows: [] };
    var c2 = '<div class="svc">' + (m.services || []).map(function (s) {
      return '<div class="s"><b>' + esc(s.name) + '</b><small>' + esc(s.time) + '</small></div>';
    }).join('') + '</div>';
    c2 += '<div class="wrows">' + (m.rows || []).map(function (r) {
      return '<div class="wrow common"><div class="lb">' + esc(r.label) + '</div><div class="vv">' + esc(r.wed || '') + '</div></div>';
    }).join('') + '</div>';
    if ((m.dawnRows || []).length) {
      c2 += '<div class="sched" style="margin-top:10px">' + m.dawnRows.map(function (r) {
        return '<div class="sr"><div class="d">' + esc(r.label) + '</div><div class="w">' + esc(r.text) + '</div></div>';
      }).join('') + '</div>';
    }
    html += cardHTML(2, '수요 · 새벽 기도회', '한 주의 한가운데, 말씀 앞에', c2);

    /* 3 · 12월 일정 */
    var sc = b.schedule || { rows: [], note: '', quote: '', quoteNote: '' };
    var c3 = '<div class="sched">' + (sc.rows || []).map(function (r) {
      return '<div class="sr"><div class="d">' + esc(r.date) + '</div><div class="w">' + esc(r.what) + '</div></div>';
    }).join('') + '</div>';
    if (sc.note) c3 += '<p class="card-note" style="text-align:center;margin-top:10px">' + esc(sc.note) + '</p>';
    if (sc.quote) {
      c3 += '<div class="quote"><b>대림절 묵상</b><br>' + esc(sc.quote) +
        (sc.quoteNote ? '<br><span style="color:#6b6479">' + esc(sc.quoteNote) + '</span>' : '') + '</div>';
    }
    html += cardHTML(3, sc.title || '12월 교회 중요 일정', '성도님들의 많은 기도와 참여 부탁드립니다', c3);

    /* 4 · 교회소식 */
    var c4 = (b.news || []).map(function (g) {
      return '<div class="newsgrp"><h3><span class="no">' + esc(g.no) + '</span>' + esc(g.title) + '</h3><ol>' +
        (g.items || []).map(function (t) {
          var parts = String(t).split(' — ');
          return '<li>' + esc(parts[0]) + (parts[1] ? '<span class="subline">— ' + esc(parts[1]) + '</span>' : '') + '</li>';
        }).join('') + '</ol></div>';
    }).join('');
    html += cardHTML(4, '교회소식', '예배 · 알림 · 모임 · 교우소식', c4);

    /* 5 · 봉사위원 + 다음 주 말씀 */
    var me = b.members || { cols: [], rows: [] };
    var c5 = '<table class="serve-t"><thead><tr><th></th>' +
      (me.cols || []).map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') +
      '</tr></thead><tbody>' + (me.rows || []).map(function (r) {
        return '<tr><th>' + esc(r.label) + '</th>' + (r.v || []).map(function (v) { return '<td>' + esc(v || '') + '</td>'; }).join('') + '</tr>';
      }).join('') + '</tbody></table>';
    var ns = b.nextSermon || {};
    if (ns.title) {
      c5 += '<div class="acct" style="border-style:solid;border-color:#e3dbc6;background:#fbf8ef">' +
        '<div class="bank" style="color:#8a6f32">다음 주 말씀 · ' + esc(ns.date || '') + '</div>' +
        '<div class="num" style="font-family:inherit;font-size:14.5px">' + esc(ns.title) + '</div>' +
        '<div class="own">' + esc(ns.passage || '') + '</div></div>';
    }
    html += cardHTML(5, me.title || '다음 주 봉사위원', me.dateLabel || '', c5);

    /* 6 · 예배시간 · 오시는 길 */
    var inf = b.info || { times: [], parking: [], sns: [] };
    var ch = state.data.church || {};
    var c6 = '<div class="info-grid">' + (inf.times || []).map(function (t) {
      return '<div class="ig"><span>' + esc(t.label) + '</span><b>' + esc(t.time) + '</b></div>';
    }).join('') + '</div>';
    if ((inf.parking || []).length) {
      c6 += '<div class="quote" style="background:#f7f7f0;border-color:#e6e2d0;color:#4d4a3c">' +
        '<b style="color:#6c6033">주차 안내</b><br>' + inf.parking.map(function (p) {
          return '[' + esc(p.when) + '] ' + esc(p.text);
        }).join('<br>') + '</div>';
    }
    c6 += '<dl class="kv"><dt>전화</dt><dd><a href="tel:' + esc(num(ch.tel)) + '">' + esc(ch.tel) + '</a> · 팩스 ' + esc(ch.fax) + '</dd>' +
      '<dt>주소</dt><dd>' + esc(ch.addr) + '</dd>' +
      '<dt>홈페이지</dt><dd><a href="' + esc(ch.site) + '" target="_blank" rel="noopener">' + esc(String(ch.site || '').replace(/^https?:\/\//, '')) + '</a></dd></dl>';
    c6 += '<div class="tags">' +
      '<a class="tag gold" href="https://map.naver.com/p/search/' + encodeURIComponent(ch.mapQuery || '') + '" target="_blank" rel="noopener">🗺️ 네이버지도</a>' +
      '<a class="tag" href="https://map.kakao.com/?q=' + encodeURIComponent(ch.mapQuery || '') + '" target="_blank" rel="noopener">📍 카카오맵</a>' +
      (inf.sns || []).map(function (s) {
        return '<a class="tag" href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.icon) + ' ' + esc(s.name) + '</a>';
      }).join('') + '</div>';
    var ac = ch.account || {};
    if (ac.number) {
      c6 += '<div class="acct"><div class="bank">헌금 계좌 · ' + esc(ac.bank) + '</div>' +
        '<div class="num">' + esc(ac.number) + '</div>' +
        '<div class="own">예금주 ' + esc(ac.holder) + '</div>' +
        '<div class="copy"><button class="btn mini" id="copyAcct" type="button">📋 계좌번호 복사</button></div></div>' +
        '<p class="card-note">헌금 후 기부자 이름을 사무실로 알려 주시기 바랍니다.</p>';
    }
    html += cardHTML(6, '예배시간 · 오시는 길', '처음 오신 분도 환영합니다', c6);

    /* 7 · 원본 주보 사진 */
    if ((b.photos || []).length) {
      var c7 = '<div class="thumbs">' + b.photos.map(function (p, i) {
        var label = (b.photoLabels && b.photoLabels[i]) || ((i + 1) + '장');
        return '<button class="thumb" data-photo="' + i + '" type="button"><img src="' + esc(p) + '" alt="주보 ' + esc(label) + '" loading="lazy"><span>' + esc(label) + '</span></button>';
      }).join('') + '</div>';
      html += cardHTML(7, '원본 주보 보기', '손에 든 주보 그대로', c7, b.photoNote || '');
    }

    /* 8 · 지난 주보 */
    var list = state.data.bulletins.slice().sort(function (a, b2) { return String(b2.date).localeCompare(String(a.date)); });
    var c8 = '<div class="archive">' + list.map(function (x, i) {
      var d = String(x.date || '').split('-');
      var cur = (x.id === state.bid);
      return '<button class="arc' + (cur ? ' on' : '') + '" data-bid="' + esc(x.id) + '" type="button">' +
        '<span class="ad">' + esc(d[1] || '') + '.' + esc(d[2] || '') + '</span>' +
        '<span class="at"><b>' + esc((x.sermon && x.sermon.title) || '(제목 없음)') + '</b>' +
        '<small>' + esc(x.season || '') + ' · ' + esc(x.dateLabel || '') + '</small></span>' +
        (i === 0 ? '<span class="now">이번 주</span>' : (cur ? '<span class="now">보는 중</span>' : '')) + '</button>';
    }).join('') + '</div>';
    if (list.length < 2) {
      c8 += '<p class="card-note">지난 주보는 관리자가 새 주보를 저장할 때마다 이곳에 쌓입니다.</p>';
    }
    html += cardHTML(8, '지난 주보', '주일별 말씀 다시 보기', c8);

    $('#feed').innerHTML = html;
    $$('#feed [data-photo]').forEach(function (t) {
      t.addEventListener('click', function () { openPhotos(Number(t.dataset.photo)); });
    });
    $$('#feed [data-bid]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.dataset.bid;
        if (id === state.bid) return;
        state.bid = id;
        renderAll();
        window.scrollTo(0, 0);
        toast((bulletin().dateLabel || '') + ' 주보를 보고 있습니다');
      });
    });
    var ca = $('#copyAcct');
    if (ca) ca.addEventListener('click', function () {
      copyText((ac.number || '').replace(/[^0-9-]/g, '')).then(function (ok) {
        toast(ok ? '계좌번호를 복사했습니다' : '복사하지 못했습니다');
      });
    });
    buildRail();
    spy();
  }

  function renderEndbar() {
    var ch = state.data.church || {};
    $('#endbar').innerHTML =
      '<div class="row"><button class="btn primary" id="endShare" type="button">📤 주보 공유</button>' +
      '<button class="btn" id="endEv" type="button">💌 카톡전도</button>' +
      '<button class="btn" id="endSermon" type="button">📖 설교·나눔</button></div>' +
      '<a class="portal" href="../portal/">🏠 통합포털로 돌아가기</a>' +
      '<p class="foot">' + esc(ch.full || '덕신교회') + ' · ' + esc(ch.pastor || '') + '<br>' +
      '교인 공유용 · 주보는 주일마다 새로 올라갑니다</p>';
    $('#endShare').addEventListener('click', openShare);
    if ($('#endEv')) $('#endEv').addEventListener('click', openEvangelize);
    $('#endSermon').addEventListener('click', function () { setTab('sermon'); });
  }

  function buildRail() {
    var cards = $$('#feed .card');
    $('#rail').innerHTML = cards.map(function (c) {
      return '<button type="button" data-go="' + c.id + '">' + c.dataset.n + '</button>';
    }).join('');
    $('#rail').hidden = !cards.length;
    $$('#rail button').forEach(function (b) {
      b.addEventListener('click', function () {
        var el = document.getElementById(b.dataset.go);
        if (!el) return;
        var top = el.getBoundingClientRect().top + window.pageYOffset - 74;
        window.scrollTo({ top: top, behavior: 'smooth' });
      });
    });
  }

  var spyTick = false, spyBound = false;
  function spy() {
    if (spyBound) return;
    spyBound = true;
    window.addEventListener('scroll', function () {
      if (spyTick) return;
      spyTick = true;
      requestAnimationFrame(function () {
        spyTick = false;
        var cards = $$('#feed .card');
        if (!cards.length || state.tab !== 'bulletin') return;
        var cover = $('#cover');
        var railEl = $('#rail');
        if (cover && railEl) railEl.classList.toggle('show', window.pageYOffset > cover.offsetTop + cover.offsetHeight - 140);
        var best = 0, bestD = 1e9;
        cards.forEach(function (c, i) {
          var d = Math.abs(c.getBoundingClientRect().top - 80);
          if (d < bestD) { bestD = d; best = i; }
        });
        $$('#rail button').forEach(function (b, i) { b.classList.toggle('on', i === best); });
      });
    }, { passive: true });
  }

  /* ─────────── 사진 보기 ─────────── */
  function openPhotos(start) {
    var b = bulletin();
    var list = b.photos || [];
    $('#photoTitle').textContent = (b.dateLabel || '') + ' 주보';
    $('#photoStage').innerHTML = list.map(function (p, i) {
      var label = (b.photoLabels && b.photoLabels[i]) || ((i + 1) + '장');
      return '<img src="' + esc(p) + '" alt="주보 ' + esc(label) + '"' + (i === start ? '' : ' loading="lazy"') + '>';
    }).join('');
    $('#photoNote').textContent = b.photoNote || '';
    $('#photoWrap').hidden = false;
    document.body.style.overflow = 'hidden';
  }

  /* ─────────── 공유 ─────────── */
  function shareUrl() {
    return location.origin + location.pathname.replace(/index\.html$/, '');
  }
  function kakaoText() {
    var b = bulletin(), s = b.sermon || {};
    return '[덕신교회 주보] ' + (b.season || '') + '\n' +
      (b.dateLong || b.dateLabel || '') + ' · ' + (s.title || '') + ' (' + (s.passage || '') + ')\n\n' +
      '이번 주 주보와 설교 요약·나눔 질문을 한 번에 볼 수 있어요.\n' +
      '📰 ' + shareUrl() + '\n\n' +
      '— 덕신교회 · ' + (state.data.church.tel || '');
  }
  function sermonText() {
    var b = bulletin(), s = b.sermon || {};
    var t = '[' + (b.season || '') + ' 설교 요약]\n' + (s.title || '') + '\n' + (s.passage || '') + ' · ' + (s.preacher || '') + '\n\n';
    t += '▪ 한 줄 요약\n' + (s.summary || []).join('\n') + '\n\n';
    t += '▪ 핵심 3포인트\n' + (s.points || []).map(function (p, i) { return (i + 1) + '. ' + p.title + ' — ' + p.text; }).join('\n') + '\n\n';
    t += '▪ 나눔 질문\n' + (s.questions || []).map(function (q, i) { return (i + 1) + '. ' + q; }).join('\n') + '\n\n';
    t += '▪ 이번 주 기도\n' + (s.prayer || '') + '\n\n';
    t += '— 덕신교회 주보 ' + (b.dateLabel || '') + ' · ' + shareUrl();
    return t;
  }
  function openShare() {
    $('#shareSub').textContent = (bulletin().dateLabel || '') + ' 주보를 교인에게 보내 보세요.';
    $('#shareWrap').hidden = false;
    document.body.style.overflow = 'hidden';
  }
  function closeShare() {
    $('#shareWrap').hidden = true;
    document.body.style.overflow = '';
  }

  /* ══════════════════════════════════════════════════════════════════
     카톡전도 (12-08) — 멘트 4종 · 초대 카드 이미지 · ?evangelize=1 페이지
     ══════════════════════════════════════════════════════════════════ */
  var EV_PRESETS = [
    { key: 'friend', label: '지인·친구 안부형', emoji: '🙂', sub: '오랜만에 안부와 함께' },
    { key: 'comfort', label: '위로·힘이 되는 말씀형', emoji: '🤍', sub: '지친 마음에 조용히' },
    { key: 'invite', label: '예배·새가족 초대형', emoji: '⛪', sub: '처음 오는 분께' },
    { key: 'grace', label: '은혜 나눔형', emoji: '✨', sub: '말씀의 은혜를 나누고 싶을 때' }
  ];

  function evBaseUrl() {
    return location.origin + location.pathname.replace(/index\.html$/, '');
  }

  /* 지인이 누르는 전도 전용 주소 (관리자·주보 메뉴 대신 초대 화면) */
  function evLink(id) {
    var base = evBaseUrl();
    return base + (base.indexOf('?') >= 0 ? '&' : '?') + 'evangelize=1&id=' + encodeURIComponent(id || bulletin().id || '');
  }

  function evVerse() {
    var b = bulletin(), s = b.sermon || {};
    var vs = state.data.verses || [];
    var book = String(s.passage || '').split(/[\s,:]/)[0];
    for (var i = 0; i < vs.length; i++) {
      if (book && String(vs[i].ref || '').indexOf(book) === 0) return vs[i];
    }
    return vs[0] || { ref: s.passage || '', text: '' };
  }

  function evFirstSentence(t) {
    var m = String(t || '').match(/^[^.?!。]{10,140}[.?!。]/);
    return m ? m[0] : String(t || '').slice(0, 130);
  }

  function evTimes(b) {
    return ((b.info && b.info.times) || []).slice(0, 4);
  }

  function evMessage(kind) {
    var b = bulletin(), s = b.sermon || {}, ch = state.data.church || {};
    var v = evVerse();
    var title = s.title || '이번 주 말씀';
    var pass = s.passage || '';
    var link = evLink(b.id);
    var short = evFirstSentence((s.summary || [])[0] || '');
    var pts = (s.points || []).slice(0, 2);
    var times = evTimes(b).slice(0, 2).map(function (t) { return t.label + ' ' + t.time; });
    var worship = times.length ? times.join(' · ') : '주일예배 1부 오전 9:00 · 2부 오전 11:00';
    var verseLine = v.ref ? '📖 ' + v.ref + '\n“' + v.text + '”' : '📖 ' + pass;

    if (kind === 'comfort') {
      return '힘든 하루 보내고 계신가요? 오늘 이 말씀이 문득 생각났습니다.\n\n' +
        verseLine + '\n\n' +
        (short ? short + '\n\n' : '') +
        '‘' + title + '’ — 이 말씀에 오늘 하루가 감싸이길 바랍니다.\n' +
        link;
    }
    if (kind === 'invite') {
      return '이번 주일, 함께 예배드리면 좋겠습니다 😊\n\n' +
        '[' + (b.season || '주일예배') + '] ' + (b.dateLong || b.dateLabel || '') + '\n' +
        '설교 · ' + title + (pass ? ' (' + pass + ')' : '') + '\n\n' +
        '⛪ ' + (ch.full || ch.name || '덕신교회') + '\n' +
        worship + '\n' +
        (ch.addr ? ch.addr + '\n' : '') + '\n' +
        '처음 오셔도 어색하지 않게 안내해 드릴게요. 편하게 오세요!\n' +
        link;
    }
    if (kind === 'grace') {
      return '오늘 말씀 나눔이 있어서 보냅니다.\n\n' +
        verseLine + '\n\n' +
        (short ? short + '\n' : '') +
        (pts.length ? '\n' + pts.map(function (p) { return '▸ ' + p.title + ' — ' + p.text; }).join('\n') + '\n' : '') +
        '\n은혜가 되면 가까운 분께도 전해 주세요 :)\n' + link;
    }
    return '안녕하세요 🙂 요즘 잘 지내시죠?\n' +
      '오늘 덕신교회에서 나눈 말씀이 마음에 남아서 살짝 보내 봅니다.\n\n' +
      verseLine + '\n\n' +
      (short ? short + '\n\n' : '') +
      (pass ? '‘' + title + '’ — ' + pass + ' 말씀으로 드린 주일 설교였습니다.\n' : '') +
      '바쁘시면 잠깐만 읽어 보세요. 마음에 닿으면 좋겠습니다.\n' +
      link;
  }

  function openEvangelize() {
    state.shorts.evText = evMessage(state.shorts.evPreset);
    $('#evWrap').hidden = false;
    document.body.style.overflow = 'hidden';
    renderEvBody();
  }
  function closeEvangelize() {
    $('#evWrap').hidden = true;
    document.body.style.overflow = '';
  }

  function paintEvCard() {
    var cv = $('#evCanvas');
    if (!cv) return;
    var b = bulletin(), s = b.sermon || {};
    window.SHORTS.drawInviteCard(cv, {
      ratio: state.shorts.evRatio,
      theme: 'navy',
      church: state.data.church,
      sermon: s,
      verse: evVerse(),
      season: b.season,
      summary: evFirstSentence((s.summary || [])[0] || ''),
      times: evTimes(b).slice(0, 3),
      greeting: '이 말씀이 오늘 마음에 닿았다면',
      url: 'deoksin-church.pages.dev/jubo'
    });
  }

  function renderEvBody() {
    var box = $('#evBody');
    if (!box) return;
    var st = state.shorts;
    if (!st.evText) st.evText = evMessage(st.evPreset);
    box.innerHTML =
      '<div class="evpresets" id="evPresets">' + EV_PRESETS.map(function (p) {
        return '<button class="evpreset' + (st.evPreset === p.key ? ' on' : '') + '" type="button" data-evp="' + p.key + '">' +
          '<span>' + p.emoji + '</span><b>' + esc(p.label) + '</b><i>' + esc(p.sub) + '</i></button>';
      }).join('') + '</div>' +
      '<label class="field-mini" style="margin-top:10px"><span>보낼 멘트 · 고쳐도 됩니다</span>' +
      '<textarea id="evText" rows="7" style="font-size:12.8px;line-height:1.6">' + esc(st.evText) + '</textarea></label>' +
      '<div class="row2"><button class="btn primary" id="evCopy" type="button">📋 멘트+링크 복사</button>' +
      '<button class="btn dark" id="evShare" type="button">📤 바로 공유하기</button></div>' +
      '<div class="evcardbox"><div class="evcard-h"><b>💌 말씀·초대 카드</b><span class="pill" id="evRatioPill">' + (st.evRatio === '1x1' ? '1:1 정사각' : '9:16 세로') + '</span></div>' +
      '<div class="evratios" id="evRatios">' +
      '<button type="button" data-evratio="1x1"' + (st.evRatio === '1x1' ? ' class="on"' : '') + '>1:1 정사각</button>' +
      '<button type="button" data-evratio="9x16"' + (st.evRatio === '9x16' ? ' class="on"' : '') + '>9:16 세로</button></div>' +
      '<div class="canvas-hold' + (st.evRatio === '1x1' ? '' : ' vertical') + '"><canvas id="evCanvas"></canvas></div>' +
      '<div class="row2"><button class="btn primary" id="evSave" type="button">📥 이미지 저장</button>' +
      '<button class="btn" id="evShareImg" type="button">📲 이미지 공유</button></div>' +
      '<p class="hint">카톡에 사진으로 보내거나 상태 메시지·인스타 스토리에 올려 보세요.</p></div>' +
      '<div class="evlink"><b>전도 링크</b><button class="btn mini" id="evLinkCopy" type="button">복사</button>' +
      '<span>' + esc(evLink()) + '</span></div>' +
      '<p class="hint">링크를 누른 분에게는 주보·관리자 메뉴 없이 <b>초대 인사 + 오늘의 말씀 + 1분 설교 요약 + 예배시간·위치</b>만 깔끔하게 열립니다.</p>';

    paintEvCard();

    $$('#evPresets [data-evp]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        st.evPreset = btn.dataset.evp;
        st.evText = evMessage(st.evPreset);
        $$('#evPresets [data-evp]').forEach(function (x) { x.classList.toggle('on', x === btn); });
        var ta = $('#evText');
        if (ta) ta.value = st.evText;
      });
    });
    var ta = $('#evText');
    if (ta) ta.addEventListener('input', function () { st.evText = ta.value; });

    $('#evCopy').addEventListener('click', function () {
      copyText(st.evText || evMessage(st.evPreset)).then(function (ok) {
        toast(ok ? '멘트를 복사했습니다 · 카톡에 붙여 넣으세요' : '복사하지 못했습니다');
      });
    });
    $('#evShare').addEventListener('click', function () {
      var txt = st.evText || evMessage(st.evPreset);
      if (navigator.share) navigator.share({ title: '덕신교회 ' + (bulletin().season || '주일예배'), text: txt }).catch(function () {});
      else copyText(txt).then(function (ok) { toast(ok ? '복사했습니다 · 카톡에 붙여 넣으세요' : '복사하지 못했습니다'); });
    });
    $$('#evRatios [data-evratio]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        st.evRatio = btn.dataset.evratio === '9x16' ? '9x16' : '1x1';
        renderEvBody();
      });
    });
    $('#evLinkCopy').addEventListener('click', function () {
      copyText(evLink()).then(function (ok) { toast(ok ? '전도 링크를 복사했습니다' : '복사하지 못했습니다'); });
    });
    $('#evSave').addEventListener('click', function () {
      var cv = $('#evCanvas');
      if (!cv) return;
      cv.toBlob(function (blob) {
        if (!blob) return toast('그림을 만들지 못했습니다');
        download(blob, '덕신교회-전도카드-' + (bulletin().date || '') + '.png');
        toast('전도 카드를 저장했습니다');
      }, 'image/png');
    });
    $('#evShareImg').addEventListener('click', function () {
      var cv = $('#evCanvas');
      if (!cv) return;
      cv.toBlob(function (blob) {
        if (!blob) return;
        var f = new File([blob], '덕신교회-전도카드.png', { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [f] })) {
          navigator.share({ files: [f], title: '덕신교회 전도 카드', text: evLink() }).catch(function () {});
        } else {
          download(blob, '덕신교회-전도카드.png');
          toast('공유를 지원하지 않아 저장했습니다');
        }
      }, 'image/png');
    });
  }

  /* ?evangelize=1&id=... — 지인이 링크로 열었을 때 보는 전도 전용 화면 */
  function renderEvangelizePage(id) {
    if (id && state.data.bulletins.some(function (x) { return x.id === id; })) state.bid = id;
    var b = bulletin(), s = b.sermon || {}, ch = state.data.church || {};
    var v = evVerse();
    var times = evTimes(b);
    var page = $('#evPage');
    if (!page) return;
    document.body.classList.add('ev-mode');
    document.body.setAttribute('data-tab', 'ev');
    page.hidden = false;
    page.innerHTML =
      '<header class="evtop"><span class="evtop-brand">덕신교회</span>' +
      '<a class="evtop-all" href="./">전체 주보 보기 →</a></header>' +
      '<div class="evhero">' +
      '<span class="evkick">✦ ' + esc(b.season || '주일예배') + ' · ' + esc(b.dateLong || b.dateLabel || '') + '</span>' +
      '<h1>이 말씀 한 조각,<br>함께 나누고 싶었습니다</h1>' +
      '<p class="evlead">바쁜 하루 중에 잠깐 멈춰 읽어 보세요. 오늘 덕신교회가 나눈 말씀입니다.</p>' +
      '</div>' +
      '<div class="evverse">' +
      '<div class="evverse-ref">' + esc(v.ref || s.passage || '') + '</div>' +
      '<p class="evverse-text">' + esc(v.text || '') + '</p>' +
      '<div class="evverse-rule"></div>' +
      '<div class="evverse-title">' + esc(s.title || '') + '<span>' + esc(s.passage || '') + '</span></div>' +
      '</div>' +
      '<section class="evblk"><h2>📖 1분 설교 요약</h2>' +
      (s.summary || []).map(function (p) { return '<p class="evpara">' + esc(p) + '</p>'; }).join('') +
      ((s.points || []).length ? '<div class="evpoints">' + s.points.map(function (p, i) {
        return '<div class="evpt"><span>' + (i + 1) + '</span><div><b>' + esc(p.title) + '</b><p>' + esc(p.text) + '</p></div></div>';
      }).join('') + '</div>' : '') +
      '</section>' +
      '<section class="evblk"><h2>⛪ 예배 시간 · 오시는 길</h2>' +
      '<div class="evtimes">' + times.map(function (t) {
        return '<div class="evtime"><span>' + esc(t.label) + '</span><b>' + esc(t.time) + '</b></div>';
      }).join('') + '</div>' +
      '<dl class="evinfo"><dt>교회</dt><dd>' + esc(ch.full || ch.name || '덕신교회') + '</dd>' +
      '<dt>주소</dt><dd>' + esc(ch.addr || '') + '</dd>' +
      '<dt>전화</dt><dd><a href="tel:' + esc(num(ch.tel)) + '">' + esc(ch.tel || '') + '</a></dd></dl>' +
      '<div class="evmaps">' +
      '<a class="tag gold" href="https://map.naver.com/p/search/' + encodeURIComponent(ch.mapQuery || '') + '" target="_blank" rel="noopener">🗺️ 네이버지도</a>' +
      '<a class="tag" href="https://map.kakao.com/?q=' + encodeURIComponent(ch.mapQuery || '') + '" target="_blank" rel="noopener">📍 카카오맵</a>' +
      '</div></section>' +
      '<section class="evblk"><h2>🖼️ 오늘의 말씀 카드</h2>' +
      '<div class="canvas-hold"><canvas id="evPageCanvas" width="1080" height="1350"></canvas></div>' +
      '<div class="row2"><button class="btn primary" id="evPageSave" type="button">📥 카드 저장</button>' +
      '<button class="btn" id="evPageShare" type="button">📲 카드 공유</button></div></section>' +
      '<div class="evacts">' +
      '<button class="btn dark wide" id="evPageShareText" type="button">💌 이 말씀 카톡으로 나누기</button>' +
      '<a class="btn primary wide" href="./">📰 전체 주보 보기</a>' +
      '</div>' +
      '<p class="evfoot">' + esc(ch.full || '덕신교회') + ' · ' + esc(ch.pastor || '') + '<br>' +
      '이 화면은 교인·지인을 초대하려고 만든 전도용 페이지입니다.</p>';

    /* 카드 그리기 */
    var cv = $('#evPageCanvas');
    if (cv) {
      window.SHORTS.drawVerseCard(cv, {
        text: v.text, ref: v.ref, tag: v.tag || '', theme: 'navy',
        churchName: ch.name || '덕신교회', dateLabel: b.dateLabel || ''
      });
    }
    var save = $('#evPageSave');
    if (save) save.addEventListener('click', function () {
      cv.toBlob(function (blob) {
        if (!blob) return;
        download(blob, '덕신교회-말씀카드-' + (b.date || '') + '.png');
        toast('말씀카드를 저장했습니다');
      }, 'image/png');
    });
    var shareImg = $('#evPageShare');
    if (shareImg) shareImg.addEventListener('click', function () {
      cv.toBlob(function (blob) {
        if (!blob) return;
        var f = new File([blob], '덕신교회-말씀카드.png', { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [f] })) {
          navigator.share({ files: [f], title: '덕신교회 말씀카드' }).catch(function () {});
        } else {
          download(blob, '덕신교회-말씀카드.png');
          toast('공유를 지원하지 않아 저장했습니다');
        }
      }, 'image/png');
    });
    var shareTxt = $('#evPageShareText');
    if (shareTxt) shareTxt.addEventListener('click', function () {
      var txt = evMessage('friend');
      if (navigator.share) navigator.share({ title: '덕신교회 ' + (b.season || '주일예배'), text: txt }).catch(function () {});
      else copyText(txt).then(function (ok) { toast(ok ? '멘트를 복사했습니다' : '복사하지 못했습니다'); });
    });
  }

  function renderSermon() {
    var b = bulletin(), s = b.sermon || {};
    var v = $('#view-sermon');
    v.innerHTML =
      '<div class="sermon-hero">' +
      '<div class="kick">이번 주 설교</div>' +
      '<h1>' + esc(s.title || '') + '</h1>' +
      '<p class="pass">' + esc(s.passage || '') + '</p>' +
      '<div class="meta"><span>' + esc(s.preacher || '') + '</span><span>' + esc(b.season || '') + '</span><span>' + esc(b.dateLabel || '') + '</span></div>' +
      (s.video ? '<div class="acts" style="margin-top:10px"><a class="btn gold" href="' + esc(s.video) + '" target="_blank" rel="noopener" style="width:100%">▶ 설교 영상 보기</a></div>' : '') +
      '<div class="acts"><button class="btn gold" data-copy="all" type="button">📋 전체 복사</button>' +
      '<button class="btn" id="sermonShare" type="button">📲 카톡 공유</button></div>' +
      '</div>' +
      '<p class="tip">이 요약은 주보의 설교 제목·본문으로 만든 기본 예시입니다. 관리자 → 설교에서 원고를 붙여 넣고 [요약·나눔지 만들기]를 누르면 이 내용이 바뀝니다.</p>' +
      '<div class="blk"><div class="blk-h"><h2><span class="ic">📝</span>설교 요약</h2>' +
      '<button class="btn mini" data-copy="summary" type="button">복사</button></div>' +
      (s.summary || []).map(function (p) { return '<p class="para">' + esc(p) + '</p>'; }).join('') + '</div>' +
      '<div class="blk"><div class="blk-h"><h2><span class="ic">🎯</span>핵심 3포인트</h2>' +
      '<button class="btn mini" data-copy="points" type="button">복사</button></div><div class="points">' +
      (s.points || []).map(function (p, i) {
        return '<div class="pt"><span class="pn">' + (i + 1) + '</span><div><b>' + esc(p.title) + '</b><p>' + esc(p.text) + '</p></div></div>';
      }).join('') + '</div></div>' +
      '<div class="blk"><div class="blk-h"><h2><span class="ic">💬</span>구역 · 소그룹 나눔 질문</h2>' +
      '<button class="btn mini" data-copy="questions" type="button">복사</button></div><ol class="qlist">' +
      (s.questions || []).map(function (q) { return '<li>' + esc(q) + '</li>'; }).join('') + '</ol></div>' +
      '<div class="blk"><div class="blk-h"><h2><span class="ic">🙏</span>한 주 적용 기도문</h2>' +
      '<button class="btn mini" data-copy="prayer" type="button">복사</button></div>' +
      '<div class="prayer">' + esc(s.prayer || '') + '</div></div>' +
      '<div class="endbar"><div class="row"><button class="btn primary" id="sermonShare2" type="button">📲 카톡으로 나눔지 보내기</button>' +
      '<button class="btn" id="sermonCard" type="button">🎬 숏츠 만들기</button></div>' +
      '<a class="portal" href="../portal/">🏠 통합포털로 돌아가기</a></div>';

    $$('#view-sermon [data-copy]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var kind = btn.dataset.copy, txt = '';
        if (kind === 'all') txt = sermonText();
        else if (kind === 'summary') txt = (s.summary || []).join('\n\n');
        else if (kind === 'points') txt = (s.points || []).map(function (p, i) { return (i + 1) + '. ' + p.title + '\n' + p.text; }).join('\n\n');
        else if (kind === 'questions') txt = (s.questions || []).map(function (q, i) { return (i + 1) + '. ' + q; }).join('\n');
        else if (kind === 'prayer') txt = s.prayer || '';
        copyText(txt).then(function (ok) { toast(ok ? '복사했습니다 · 카톡에 붙여 넣으세요' : '복사하지 못했습니다'); });
      });
    });
    function shareSermon() {
      var txt = sermonText();
      if (navigator.share) {
        navigator.share({ title: s.title || '덕신교회 설교 요약', text: txt }).catch(function () {});
      } else {
        copyText(txt).then(function (ok) { toast(ok ? '나눔지를 복사했습니다 · 카톡에 붙여 넣으세요' : '복사하지 못했습니다'); });
      }
    }
    $('#sermonShare').addEventListener('click', shareSermon);
    $('#sermonShare2').addEventListener('click', shareSermon);
    $('#sermonCard').addEventListener('click', function () {
      state.cardSub = 'shorts';
      setTab('card');
    });
  }

  /* ─────────── 말씀카드 · 숏츠 ─────────── */
  function defaultCuts() {
    var b = bulletin(), s = b.sermon || {};
    return [
      { kind: 'cover', title: s.title || '', sub: '생명을 택하고, 하나 되게', passage: s.passage || '' },
      { label: '01 · 말씀', title: '생명을 택하라', sub: '복과 저주가 아니라 생명이 우리 앞에 있습니다 (신 30:19)' },
      { label: '02 · 공동체', title: '사랑으로 하나 되어', sub: '겸손과 온유와 오래 참음으로 서로 용납하며 (엡 4:2)' },
      { label: '03 · 삶', title: '부르심에 합당하게', sub: '교회의 비전은 삶의 자리에서 증명됩니다 (엡 4:1)' },
      { label: '초대', title: '함께 기도해 주세요', sub: '대림절 제2주 · 덕신교회' }
    ];
  }
  function ensureShorts() {
    if (!state.shorts.cuts.length) state.shorts.cuts = defaultCuts();
  }

  function shortRef(ref) {
    return String(ref || '').replace(/(\d+:\d+)-\d+/, '$1');
  }

  /* ─────────── AutoClip 도우미 (12-07) ─────────── */
  function presetName() {
    var arr = (window.AUTOCLIP && window.AUTOCLIP.PRESETS) || [];
    var p = arr.filter(function (x) { return x.key === state.shorts.preset; })[0];
    return p ? p.label : '직접 설정';
  }

  function applyPreset(key) {
    var arr = (window.AUTOCLIP && window.AUTOCLIP.PRESETS) || [];
    var p = arr.filter(function (x) { return x.key === key; })[0];
    if (!p) return;
    var st = state.shorts;
    st.preset = p.key;
    if (window.SHORTS.THEMES[p.theme]) st.theme = p.theme;
    st.style = p.style;
    st.layout = p.layout;
    st.anim = p.anim;
    renderCardView();
    toast(p.label + ' 프리셋을 적용했습니다');
  }

  function savedStylesHtml() {
    var arr = window.AUTOCLIP.loadStyles();
    if (!arr.length) return '<p class="hint" style="margin:0">아직 저장한 스타일이 없습니다.</p>';
    return arr.map(function (s) {
      var th = s.theme || {};
      var bg = (th.bg && th.bg.length) ? th.bg : ['#888', '#444'];
      return '<span class="styleitem">' +
        '<button class="style-chip' + (state.shorts.theme === s.id ? ' on' : '') + '" type="button" data-style="' + esc(s.id) + '">' +
        '<i style="background:linear-gradient(160deg,' + esc(bg[0]) + ',' + esc(bg[1]) + ')"></i>' + esc(s.name) + '</button>' +
        '<button class="sdel" type="button" data-delstyle="' + esc(s.id) + '" aria-label="스타일 삭제">✕</button></span>';
    }).join('');
  }

  function hlSource() {
    var b = bulletin(), d = state.draft || b;
    var sm = (d && d.sermon) || b.sermon || {};
    return {
      ytHl: state.shorts.ytHl || [],
      manuscript: sm.manuscript || state.manuscript || '',
      summary: sm.summary || [],
      points: sm.points || []
    };
  }

  function renderHighlights(force) {
    var box = $('#hlSent');
    if (!box) return;
    if (force || !state.shorts.hl || !state.shorts.hl.length) {
      state.shorts.hl = window.AUTOCLIP.recommend(hlSource());
    }
    if (!state.shorts.hl.length) {
      box.innerHTML = '<span class="hlsent-empty">원고나 설교 요약이 있으면 여기에 좋은 문장을 골라 드립니다. 먼저 [🤖 설교 요약으로 컷 채우기]를 눌러 보세요.</span>';
      return;
    }
    box.innerHTML = state.shorts.hl.map(function (h, i) {
      var hook = window.AUTOCLIP.hookOf(h.text);
      return '<button class="hlsent-chip" type="button" data-hl2="' + i + '">' +
        '<b>' + esc(hook) + '</b><span>' + esc(h.text) + '</span>' +
        '<em>' + esc(h.label || '') + '</em></button>';
    }).join('');
    $$('#hlSent [data-hl2]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var h = state.shorts.hl[Number(btn.dataset.hl2)];
        if (!h) return;
        var st = state.shorts;
        var i = Math.max(0, Math.min(st.cuts.length - 1, Number(st.hlCut) || 0));
        var c = st.cuts[i];
        if (!c) return;
        c.hook = window.AUTOCLIP.hookOf(h.text);
        c.sub = h.text;
        if (!c.title) c.title = c.hook;
        st.layout = 'autoclip';
        st.preset = 'custom';
        renderCardView();
        toast((i + 1) + '번 컷에 넣었습니다 · AutoClip 연출로 바꿨습니다');
      });
    });
  }

  /* ─────────── 자막 꾸미기 · 워터마크 (12-08) ─────────── */
  function shortOpts() {
    var st = state.shorts, b = bulletin(), s = (b && b.sermon) || {};
    return {
      subScale: st.subSize === 'small' ? 0.84 : st.subSize === 'large' ? 1.2 : 1,
      subPos: st.subPos || 'bottom',
      subBox: st.subBox || 'shadow',
      wm: !!st.wm,
      wmSub: !!st.wmSub,
      wmLine: [(s.title || ''), String(s.passage || '').split(',')[0]].filter(Boolean).join(' · ')
    };
  }
  function paintShort(cv, o) { window.SHORTS.drawCut(cv, Object.assign({}, o, shortOpts())); }
  function paintClip(ctx, o) { window.SHORTS.drawVideoFrame(ctx, 1080, 1920, Object.assign({}, o, shortOpts())); }

  /* ─────────── 은혜 구간 다중 추천 (12-08) ─────────── */
  function momentsSource() {
    var b = bulletin(), d = state.draft || b;
    var sm = (d && d.sermon) || {};
    return {
      segments: state.shorts.segments || [],
      sermon: {
        summary: sm.summary || [], points: sm.points || [],
        manuscript: sm.manuscript || state.manuscript || '',
        prayer: sm.prayer || ''
      }
    };
  }

  /* ─────────── 예상 구간 (자막 타임코드 없이 유튜브 주소만 있을 때) 12-08 ─────────── */
  /* 유튜브 주소만 있으면 설교 흐름(도입 · 핵심 · 결단 · 기도 · 초대)에 맞춰 겹치지 않게 예상 시간을 잡습니다.
     덕신교회 주일 영상은 예배 전체가 올라와 설교가 뒤쪽(약 47분~ 끝)에 있으므로,
     길이를 모를 때는 75분 영상의 뒤 37%를 설교로 보고 그 안에서 나누며, 두 칸으로 바로잡을 수 있습니다. */
  var MOM_ROLE_SPAN = { intro: 0.02, core: 0.30, call: 0.60, pray: 0.82, invite: 0.96 };
  var MOM_EST_DUR = 75 * 60;      /* 영상 길이를 모를 때 기준(주일 예배 영상 약 75분) */
  var MOM_EST_SERMON = 0.63;      /* 그중 설교가 시작하는 자리 */
  var K_YTDUR = 'djubo.ytdur.v1'; /* 영상별 길이·설교 시작을 이 기기에 기억 */

  function ytDurMap() { return jget(K_YTDUR, {}) || {}; }
  function ytDurRec(id) {
    if (!id) return null;
    var v = ytDurMap()[id];
    if (v == null) return null;
    if (typeof v === 'number') return { dur: v };          /* 예전에 숫자로 저장한 값 */
    return { dur: Number(v.dur) || 0, serm: Number(v.serm) || 0, sermSet: !!v.sermSet };
  }
  function saveYtDur(id, patch) {
    if (!id) return;
    var m = ytDurMap();
    var cur = ytDurRec(id) || {};
    m[id] = { dur: Math.max(0, Math.round(patch.dur != null ? patch.dur : (cur.dur || 0))),
              serm: Math.max(0, Math.round(patch.serm != null ? patch.serm : (cur.serm || 0))),
              sermSet: patch.sermSet != null ? !!patch.sermSet : !!cur.sermSet };
    jset(K_YTDUR, m);
  }

  /* 실제로 아는 영상 길이 (모르면 0) */
  function videoDurBasis() {
    var st = state.shorts;
    if (st.videoDur && isFinite(st.videoDur) && st.videoDur > 60) return st.videoDur;
    var rec = ytDurRec(ytIdOfIt());
    return (rec && rec.dur > 60) ? rec.dur : 0;
  }

  /* 예상 구간의 바탕 : 영상 전체 길이와 설교가 시작하는 자리(초) */
  function estWindow() {
    var st = state.shorts;
    var known = (st.videoDur && isFinite(st.videoDur) && st.videoDur > 60) ? st.videoDur : 0;
    var rec = ytDurRec(ytIdOfIt());
    var dur = known || (rec && rec.dur > 60 ? rec.dur : MOM_EST_DUR);
    var s0;
    if (rec && rec.sermSet) s0 = rec.serm;
    else if (known && !ytIdOfIt()) s0 = 0;                       /* 올린 영상 파일은 설교만 담긴 경우가 많음 */
    else s0 = Math.round(dur * MOM_EST_SERMON / 15) * 15;
    var minSpan = Math.max(300, (Number(st.momentDur) || 45) * 4);
    if (s0 > dur - minSpan) s0 = Math.max(0, dur - minSpan);
    return { dur: dur, start: Math.max(0, s0) };
  }

  /* 자막 시간이 없는 구간에 예상 시간을 붙입니다 (자막이 있으면 그대로 둡니다) */
  function applyEstimates(list) {
    var st = state.shorts;
    var hasVideo = !!ytIdOfIt() || !!(st.videoUrl && (st.videoDur || 0) > 60);
    var win = estWindow();
    var span = Math.max(60, win.dur - win.start);
    var taken = [], prev = -1, anyEst = false;
    var gap = Math.max(45, Number(st.momentDur) || 45);
    (list || []).forEach(function (m, i) {
      if (m.rawStart === undefined) m.rawStart = (m.start == null ? null : m.start);
      if (m.rawStart != null) {
        m.start = m.rawStart; m.est = false;
        taken.push(m.start);
        if (m.start > prev) prev = m.start;
        return;
      }
      if (!hasVideo) { m.start = null; m.est = false; return; }
      var f = MOM_ROLE_SPAN[m.role];
      if (f == null) f = (list.length > 1) ? 0.04 + 0.92 * (i / (list.length - 1)) : 0.45;
      var t = win.start + Math.round(span * f / 15) * 15;
      var guard = 0;
      while (guard < 60 && (t < prev + gap || taken.some(function (x) { return Math.abs(x - t) < gap; }))) {
        t += 15; guard++;
      }
      var lim = Math.max(win.start, win.dur - Math.max(60, Number(st.momentDur) || 45));
      if (t > lim) t = Math.max(0, Math.round(lim / 15) * 15);
      m.start = t; m.est = true; anyEst = true;
      taken.push(t); prev = t;
    });
    return anyEst;
  }

  function ensureMoments(force) {
    var st = state.shorts;
    if (force || !st.moments || !st.moments.length || st.momentsBid !== state.bid) {
      st.moments = window.AUTOCLIP.moments(momentsSource()) || [];
      st.momentsBid = state.bid;
      st.ytEst = false;
    }
    st.momentsEst = applyEstimates(st.moments);
    return st.moments;
  }

  function momentTimeText(m) {
    var st = state.shorts;
    if (m.start == null) return '원고만 · ' + st.momentDur + '초 설정';
    var end = window.AUTOCLIP.momentEnd(m, st.momentDur, videoDurBasis());
    var range = window.JUBO_YT.mmss(m.start) + '~' + window.JUBO_YT.mmss(end);
    return (m.est ? '예상 구간 · ' : '자막 일치 · ') + range;
  }

  /* 예상 구간으로 맞춰 둔 이유와 영상 길이·설교 시작 조절 */
  function estNoteHtml() {
    var id = ytIdOfIt();
    var win = estWindow();
    var rec = ytDurRec(id);
    var known = videoDurBasis();
    var mins = Math.max(1, Math.round(win.dur / 60));
    var smins = Math.max(0, Math.round(win.start / 60));
    return '<b>📐 자막 타임코드가 아직 없어 <u>예상 구간</u>으로 맞춰 두었습니다</b>' +
      '<span>카드를 누르면 유튜브 영상이 그 시간부터 바로 열립니다.' +
      (known ? ' (영상 길이 ' + window.JUBO_YT.mmss(known) + ' 기준)' : ' · 주일 예배 영상(약 75분)은 설교가 뒤쪽에 있어 뒤 37%를 설교로 봅니다.') + '</span>' +
      '<label class="estdur"><span>영상 길이</span>' +
      '<input type="number" id="ytDurMin" min="3" max="300" step="1" value="' + mins + '" inputmode="numeric">분' +
      '<span>설교 시작</span>' +
      '<input type="number" id="ytSermMin" min="0" max="299" step="1" value="' + smins + '" inputmode="numeric">분</label>' +
      '<span class="estsrc">' + (rec && rec.sermSet ? '직접 맞춘 값 · ' : '') + (id ? esc(id) : '올린 영상') + '</span>';
  }

  function momentListHtml() {
    var st = state.shorts;
    var list = ensureMoments(false);
    if (!list.length) {
      return '<span class="hlsent-empty">원고나 설교 요약이 있으면 은혜로운 구간을 찾아 드립니다. 관리자 → 설교에서 원고를 넣거나 [🤖 설교 요약으로 컷 채우기]를 먼저 눌러 보세요.</span>';
    }
    return list.map(function (m, i) {
      return '<button class="momcard' + (m.est ? ' est' : '') + '" type="button" data-mom="' + i + '">' +
        '<span class="mhead"><b class="mrole r-' + esc(m.role || 'core') + '">' + esc(m.label || '말씀') + '</b>' +
        '<i class="mtime' + (m.est ? ' est' : '') + '">' + esc(momentTimeText(m)) + '</i></span>' +
        '<p>' + esc(m.text) + '</p>' +
        '<em>' + esc(m.hint || '') + '</em></button>';
    }).join('');
  }

  function applyMoment(i) {
    var st = state.shorts, m = (st.moments || [])[i];
    if (!m) return;
    var idx = Math.max(0, Math.min(st.cuts.length - 1, Number(st.hlCut) || 0));
    var c = st.cuts[idx];
    if (!c) return;
    c.hook = m.hook || window.AUTOCLIP.hookOf(m.text);
    c.sub = m.text;
    if (!c.title) c.title = c.hook;
    st.layout = 'autoclip';
    st.preset = 'custom';
    var msg = '', jump = false;
    if (m.start != null) {
      var end = window.AUTOCLIP.momentEnd(m, st.momentDur, videoDurBasis());
      st.clip = { start: m.start, end: end };
      st.ytIdx = -1;
      st.ytEst = !!m.est;
      jump = !!ytIdOfIt();
      var range = window.JUBO_YT.mmss(m.start) + '~' + window.JUBO_YT.mmss(end);
      msg = m.label + (m.est ? ' 예상 구간 ' : ' ') + range + ' (' + st.momentDur + '초) ' +
        (m.est ? '으로 유튜브 영상을 맞췄습니다' : '구간과 자막을 넣었습니다');
    } else if (ytIdOfIt() || st.videoUrl) {
      var s0 = st.clip.start || 0;
      st.clip = { start: s0, end: s0 + st.momentDur };
      st.ytIdx = -1;
      msg = m.label + ' 자막을 넣고 구간 길이를 ' + st.momentDur + '초로 맞췄습니다';
    } else {
      msg = m.label + ' 자막을 ' + (idx + 1) + '번 컷에 넣었습니다';
    }
    renderCardView();
    if (jump) focusYtBox();
    toast(msg);
  }

  /* 구간을 고르면 9:16 유튜브 플레이어로 화면을 옮겨 바로 재생되게 */
  function focusYtBox() {
    var el = $('#ytBox');
    if (!el) return;
    try { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    catch (e) { try { el.scrollIntoView(); } catch (e2) {} }
    el.classList.add('flash');
    setTimeout(function () { el.classList.remove('flash'); }, 1800);
  }

  /* ─────────── 업로드 도우미 : 제목 3안·설명글·해시태그 (12-08) ─────────── */
  function upKit() {
    var b = bulletin(), d = state.draft || b;
    var sm = (d && d.sermon) || b.sermon || {};
    var c0 = state.shorts.cuts[0] || {};
    var m0 = (state.shorts.moments || [])[0] || {};
    return window.AUTOCLIP.uploadKit({
      sermon: sm, church: state.data.church, season: b.season, dateLabel: b.dateLabel,
      hook: c0.hook || m0.hook || c0.title || '', url: shareUrl()
    });
  }

  function paintUploadKit() {
    var box = $('#upList');
    if (!box) return;
    var kit = upKit();
    state.shorts.upKit = kit;
    box.innerHTML = kit.titles.map(function (t, i) {
      return '<div class="upitem"><span class="upno">' + (i + 1) + '안</span><b>' + esc(t) + '</b>' +
        '<button class="btn mini" type="button" data-uptitle="' + i + '">복사</button></div>';
    }).join('');
    var desc = $('#upDesc');
    if (desc) desc.textContent = kit.description;
    $$('#upList [data-uptitle]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        copyText(kit.titles[Number(btn.dataset.uptitle)] || '').then(function (ok) {
          toast(ok ? '제목을 복사했습니다 · 붙여 넣으세요' : '복사하지 못했습니다');
        });
      });
    });
  }

  function metaText(kind) {
    var b = bulletin(), d = state.draft || b;
    var sm = (d && d.sermon) || b.sermon || {};
    var second = state.shorts.cuts[1] || {};
    return window.AUTOCLIP.publishCopy(kind || state.shorts.metaKind, {
      sermon: sm,
      season: b.season,
      dateLabel: b.dateLabel,
      church: state.data.church,
      hook: state.shorts.cuts[0] && state.shorts.cuts[0].hook || second.hook || '',
      url: 'https://deoksin-church.pages.dev/jubo/?tab=card'
    });
  }

  function paintCover() {
    var cv = $('#coverCanvas');
    if (!cv) return;
    var st = state.shorts, b = bulletin(), s = b.sermon || {};
    var c0 = st.cuts[0] || {}, c1 = st.cuts[1] || {};
    window.AUTOCLIP.drawCover(cv, {
      theme: st.theme,
      title: st.coverTitle || c0.title || s.title || '이번 주 말씀',
      sub: c1.sub || c0.sub || '',
      passage: c0.passage || s.passage || '',
      season: b.season,
      dateLabel: b.dateLabel,
      churchName: state.data.church.name
    });
  }

  function renderCardView() {
    var b = bulletin();
    ensureShorts();
    var v = $('#view-card');
    var verses = state.data.verses || [];
    var sel = verses[state.card.vi] || verses[0] || { ref: '', text: '' };
    var themes = window.SHORTS.THEMES;

    v.innerHTML =
      '<div class="seg"><button type="button" data-sub="card"' + (state.cardSub === 'card' ? ' class="on"' : '') + '>🖼️ 말씀카드</button>' +
      '<button type="button" data-sub="shorts"' + (state.cardSub === 'shorts' ? ' class="on"' : '') + '>🎬 숏츠 스튜디오</button></div>' +
      '<div id="paneCard"' + (state.cardSub === 'card' ? '' : ' hidden') + '>' +
      '<div class="blk"><div class="blk-h"><h2><span class="ic">✍️</span>구절 고르기</h2>' +
      '<button class="btn mini" id="addVerse" type="button">＋ 직접 쓰기</button></div>' +
      '<div class="pick">' + verses.map(function (x, i) {
        return '<button type="button" data-vi="' + i + '"' + (i === state.card.vi ? ' class="on"' : '') + '>' + esc(shortRef(x.ref)) + '</button>';
      }).join('') + '</div>' +
      '<div class="canvas-hold"><span class="badge">1080 × 1350</span><canvas id="cardCanvas" width="1080" height="1350"></canvas></div>' +
      '<div class="themes" id="cardThemes">' + Object.keys(themes).map(function (k) {
        var th = themes[k];
        return '<button class="theme' + (state.card.theme === k ? ' on' : '') + '" type="button" data-theme="' + k + '">' +
          '<i style="background:linear-gradient(160deg,' + th.bg[0] + ',' + th.bg[1] + ')"></i>' + esc(th.name) + '</button>';
      }).join('') + '</div>' +
      '<div class="row2"><button class="btn primary" id="saveCard" type="button">🖼️ PNG 저장</button>' +
      '<button class="btn" id="shareCard" type="button">📲 공유</button></div>' +
      '<p class="card-note">휴대폰 갤러리에 저장되면 카톡·인스타에 그대로 올릴 수 있습니다.</p></div></div>' +

      '<div id="paneShorts"' + (state.cardSub === 'shorts' ? '' : ' hidden') + '>' +
      ytLinkHtml() +
      '<div class="blk"><div class="blk-h"><h2><span class="ic">⚡</span>AutoClip 프리셋</h2>' +
      '<span class="pill" id="presetPill">' + esc(presetName()) + '</span></div>' +
      '<div class="presetrow" id="presetRow">' + window.AUTOCLIP.PRESETS.map(function (p) {
        return '<button class="preset' + (state.shorts.preset === p.key ? ' on' : '') + '" type="button" data-preset="' + p.key + '">' +
          '<b>' + esc(p.label) + '</b><i>' + esc(p.sub) + '</i></button>';
      }).join('') + '</div>' +
      '<p class="hint">한 번 누르면 글씨 테마·자막 연출·등장 효과가 함께 바뀝니다. 아래에서 하나씩 바꿔도 됩니다.</p></div>' +
      '<div class="blk"><div class="blk-h"><h2><span class="ic">✍️</span>설교 자막 컷</h2><span class="pill" id="fmtPill">—</span></div>' +
      '<div class="row2" style="margin-bottom:8px"><button class="btn ghost" id="fillCuts" type="button">🤖 설교 요약으로 컷 채우기</button>' +
      '<button class="btn ghost" id="addCut" type="button">＋ 컷 추가</button></div>' +
      '<div class="cutlist" id="cutList"></div>' +
      '<p class="hint" style="margin-top:8px">유튜브 주소를 넣고 원고를 자동으로 채우면, 요약·핵심 포인트에서 숏츠 3~5컷 문구가 함께 만들어집니다.</p>' +
      '</div>' +
      '<div class="blk"><div class="blk-h"><h2><span class="ic">🎯</span>은혜 구간 추천</h2>' +
      '<span class="hbtns"><span class="pill" id="momPill">' + (state.shorts.moments ? state.shorts.moments.length : 0) + '곳</span>' +
      '<button class="btn mini" id="reMom" type="button" aria-label="은혜 구간 다시 찾기">↻</button></span></div>' +
      '<div class="durseg" id="momDur">' + [30, 45, 60].map(function (d) {
        return '<button type="button" data-dur="' + d + '"' + (Number(state.shorts.momentDur) === d ? ' class="on"' : '') + '>' + d + '초</button>';
      }).join('') + '</div>' +
      '<div class="momlist" id="momList">' + momentListHtml() + '</div>' +
      '<div class="momest" id="momEst"></div>' +
      '<p class="hint">유튜브 자막이나 설교 원고에서 도입·핵심 말씀·결단·기도·초대 구간 3~5곳을 찾아 드립니다. 카드를 누르면 그 구간 시간과 자막이 바로 들어갑니다. ' +
      '유튜브 주소가 있으면 예상 구간으로 바로 연결되고, [🎬 유튜브 설교에서 원고·요약 자동 채우기]를 실행하면 자막의 정확한 시각으로 맞춰집니다.</p></div>' +
      '<div class="blk"><div class="blk-h"><h2><span class="ic">✨</span>하이라이트 추천</h2>' +
      '<button class="btn mini" id="reHl" type="button">↻ 새로 찾기</button></div>' +
      '<div class="hlsent" id="hlSent"><span class="hlsent-empty">문장을 찾는 중…</span></div>' +
      '<label class="field-mini" style="margin-top:8px"><span>넣을 컷</span><select id="hlCut">' +
      state.shorts.cuts.map(function (c, i) {
        var nm = String(c.title || (c.kind === 'cover' ? '표지' : '컷')).slice(0, 16);
        return '<option value="' + i + '"' + (Number(state.shorts.hlCut) === i ? ' selected' : '') + '>' + (i + 1) + '번 · ' + esc(nm) + '</option>';
      }).join('') +
      '</select></label>' +
      '<p class="hint">원고·요약·유튜브 자막에서 쇼츠에 쓸 문장을 골라 둡니다. 누르면 그 컷의 위 훅 제목과 아래 자막으로 바로 들어갑니다.</p></div>' +
      '<div class="blk"><div class="blk-h"><h2><span class="ic">🎬</span>9:16 미리보기</h2></div>' +
      '<div class="canvas-hold vertical"><span class="badge">1080 × 1920</span><canvas id="shortCanvas" width="1080" height="1920"></canvas></div>' +
      '<video id="clipVideo" playsinline preload="metadata" style="display:none"></video>' +
      '<div class="bgpick" id="bgPick">' +
      '<button type="button" data-bg="motion"' + (state.shorts.bg === 'motion' ? ' class="on"' : '') + '>✨ 움직이는 배경</button>' +
      '<button type="button" data-bg="video"' + (state.shorts.bg === 'video' ? ' class="on"' : '') + '>🎞️ 내 영상</button>' +
      '<button type="button" data-bg="plain"' + (state.shorts.bg === 'plain' ? ' class="on"' : '') + '>🎨 색 배경</button>' +
      '</div>' +
      (state.shorts.bg === 'motion' ?
        '<div class="motionpick" id="motionPick">' +
        '<button type="button" data-motion="light"' + (state.shorts.motion === 'light' ? ' class="on"' : '') + '>은혜의 빛</button>' +
        '<button type="button" data-motion="candle"' + (state.shorts.motion === 'candle' ? ' class="on"' : '') + '>촛불 모션</button>' +
        '<button type="button" data-motion="stars"' + (state.shorts.motion === 'stars' ? ' class="on"' : '') + '>별빛 입자</button>' +
        '</div>' +
        '<p class="hint">영상 파일 없이도 빛·불꽃·입자가 실제로 움직이는 영상 숏츠를 만듭니다.</p>' : '') +
      (state.shorts.bg === 'video' ?
        '<div class="clipbox">' +
        '<label class="btn ghost wide" style="display:flex">🎞️ 설교 영상 파일 올리기 (mp4·mov·webm)<input type="file" id="clipIn" accept="video/*" hidden></label>' +
        '<div class="msg" id="clipInfo" style="color:#6f7686">' + esc(state.shorts.videoName || '올린 영상이 없습니다') + ((state.shorts.videoDur && isFinite(state.shorts.videoDur)) ? ' · ' + window.JUBO_YT.mmss(state.shorts.videoDur) : '') + '</div>' +
        '<div class="grid2"><label class="fld"><span>시작 (초)</span><input type="number" id="clipStart" min="0" step="1" value="' + Math.round(state.shorts.clip.start || 0) + '"></label>' +
        '<label class="fld"><span>끝 (초)</span><input type="number" id="clipEnd" min="1" step="1" value="' + Math.round(state.shorts.clip.end || 30) + '"></label></div>' +
        '<div class="grid2"><label class="fld"><span>화면 채우기</span><select id="clipFit">' +
        '<option value="fill"' + (state.shorts.fit === 'fill' ? ' selected' : '') + '>꽉 채우기 (가운데 잘림)</option>' +
        '<option value="blur"' + (state.shorts.fit === 'blur' ? ' selected' : '') + '>블러 배경 + 원본 그대로</option>' +
        '</select></label>' +
        '<label class="fld"><span>소리</span><select id="clipAudio">' +
        '<option value="keep"' + (state.shorts.audio === 'keep' ? ' selected' : '') + '>원본 설교 음성 넣기</option>' +
        '<option value="mute"' + (state.shorts.audio === 'mute' ? ' selected' : '') + '>무음</option>' +
        '</select></label></div>' +
        '<p class="hint">영상 구간만큼 실제로 재생하며 화면+음성+자막을 한 파일로 만듭니다. 휴대폰에서는 화면을 켜 두세요.</p>' +
        '</div>' : '') +
      '<div class="row2" style="margin-bottom:9px"><button class="btn dark" id="playShort" type="button">▶ 미리보기</button>' +
      '<button class="btn" id="fullShort" type="button">🔎 크게 보기</button></div>' +
      '<div class="field-mini"><span>글씨 테마</span><div class="themes" id="shortThemes">' + Object.keys(themes).map(function (k) {
        var th = themes[k];
        return '<button class="theme' + (state.shorts.theme === k ? ' on' : '') + '" type="button" data-theme="' + k + '">' +
          '<i style="background:linear-gradient(160deg,' + th.bg[0] + ',' + th.bg[1] + ')"></i>' + esc(th.name) + '</button>';
      }).join('') + '</div></div>' +
      '<div class="row2"><label class="field-mini"><span>자막 크기</span><select id="shortSubSize">' +
      '<option value="small"' + (state.shorts.subSize === 'small' ? ' selected' : '') + '>작게</option>' +
      '<option value="normal"' + (state.shorts.subSize === 'normal' ? ' selected' : '') + '>보통</option>' +
      '<option value="large"' + (state.shorts.subSize === 'large' ? ' selected' : '') + '>크게</option>' +
      '</select></label>' +
      '<label class="field-mini"><span>자막 위치</span><select id="shortSubPos">' +
      '<option value="bottom"' + (state.shorts.subPos === 'bottom' ? ' selected' : '') + '>하단 (기본)</option>' +
      '<option value="mid"' + (state.shorts.subPos === 'mid' ? ' selected' : '') + '>가운데</option>' +
      '<option value="top"' + (state.shorts.subPos === 'top' ? ' selected' : '') + '>상단 (제목은 아래로)</option>' +
      '</select></label></div>' +
      '<div class="row2"><label class="field-mini"><span>자막 배경</span><select id="shortSubBox">' +
      '<option value="shadow"' + (state.shorts.subBox === 'shadow' ? ' selected' : '') + '>그림자</option>' +
      '<option value="box"' + (state.shorts.subBox === 'box' ? ' selected' : '') + '>반투명 박스</option>' +
      '<option value="outline"' + (state.shorts.subBox === 'outline' ? ' selected' : '') + '>뜨렷한 외곽선</option>' +
      '</select></label>' +
      '<label class="field-mini"><span>워터마크</span><select id="shortWm">' +
      '<option value="full"' + (state.shorts.wm && state.shorts.wmSub ? ' selected' : '') + '>덕신교회 + 제목·본문</option>' +
      '<option value="name"' + (state.shorts.wm && !state.shorts.wmSub ? ' selected' : '') + '>덕신교회만</option>' +
      '<option value="off"' + (!state.shorts.wm ? ' selected' : '') + '>끄기</option>' +
      '</select></label></div>' +
      '<div class="row2"><label class="field-mini"><span>자막 스타일</span><select id="shortStyle">' +
      '<option value="bold"' + (state.shorts.style === 'bold' ? ' selected' : '') + '>굵은 흰 글씨</option>' +
      '<option value="gold"' + (state.shorts.style === 'gold' ? ' selected' : '') + '>골드 강조</option>' +
      '<option value="light"' + (state.shorts.style === 'light' ? ' selected' : '') + '>가벼운 글씨</option>' +
      '</select></label>' +
      '<label class="field-mini"><span>컷당 길이</span><select id="shortSpeed">' +
      '<option value="3000"' + (state.shorts.perCut === 3000 ? ' selected' : '') + '>3초 (빠르게)</option>' +
      '<option value="4000"' + (state.shorts.perCut === 4000 ? ' selected' : '') + '>4초 (보통)</option>' +
      '<option value="5000"' + (state.shorts.perCut === 5000 ? ' selected' : '') + '>5초 (천천히)</option>' +
      '</select></label></div>' +
      '<div class="row2"><label class="field-mini"><span>자막 연출</span><select id="shortLayout">' +
      '<option value="classic"' + (state.shorts.layout === 'classic' ? ' selected' : '') + '>기본 (가운데 큰 글씨)</option>' +
      '<option value="autoclip"' + (state.shorts.layout === 'autoclip' ? ' selected' : '') + '>AutoClip (상단 훅 + 하단 자막)</option>' +
      '</select></label>' +
      '<label class="field-mini"><span>등장 효과</span><select id="shortAnim">' +
      '<option value="fade"' + (state.shorts.anim === 'fade' ? ' selected' : '') + '>한 번에</option>' +
      '<option value="seq"' + (state.shorts.anim === 'seq' ? ' selected' : '') + '>순차 등장</option>' +
      '</select></label></div>' +
      '</div>' +
      '<div class="blk"><div class="blk-h"><h2><span class="ic">🎨</span>쇼츠 스타일 복제</h2></div>' +
      '<label class="btn ghost wide uploadbtn">🖼️ 참고 쇼츠 사진·영상 올리기<input type="file" id="refIn" accept="image/*,video/*" hidden></label>' +
      '<div class="msg" id="refMsg" style="color:' + state.shorts.refColor + '">' +
      esc(state.shorts.refMsg || '마음에 드는 쇼츠 화면을 올리면 색을 뽑아 9:16 테마로 바로 만들어 드립니다.') + '</div>' +
      (state.shorts.refPalette ?
        '<div class="palrow">' + state.shorts.refPalette.colors.map(function (c) {
          return '<i style="background:' + esc(c) + '" title="' + esc(c) + '"></i>';
        }).join('') + '</div>' +
        '<div class="row2"><input type="text" id="refName" value="' + esc(state.shorts.refName) + '" placeholder="스타일 이름" autocapitalize="off">' +
        '<button class="btn" id="saveStyle" type="button">💾 내 스타일로 저장</button></div>' : '') +
      '<div class="stylelist" id="savedStyles">' + savedStylesHtml() + '</div>' +
      '<p class="hint">저장한 스타일은 이 기기에 남아 다음 주에도 그대로 씁니다. ' +
      (window.AUTOCLIP.hasGemKey()
        ? '무료 Gemini 키가 켜져 있어 분위기·자막 배치 추천도 함께 받습니다(참고 사진이 Gemini로 한 번 전송됩니다).'
        : '사진은 브라우저 안에서만 읽고 어디로도 보내지 않습니다.') + '</p></div>' +
      '<div class="blk"><div class="blk-h"><h2><span class="ic">💾</span>영상 만들기</h2></div>' +
      '<button class="btn primary wide" id="makeVideo" type="button">🎥 영상 만들기' +
      (state.shorts.bg === 'video' ? ' (영상 구간+음성+자막)' : ' (약 ' + Math.round(state.shorts.cuts.length * state.shorts.perCut / 1000) + '초)') + '</button>' +
      '<div class="msg" id="vidMsg" style="color:#6f7686"></div>' +
      '<div id="vidOut" hidden><div class="row2"><button class="btn primary" id="saveVid" type="button">⬇ 영상 저장</button>' +
      '<button class="btn" id="shareVid" type="button">📲 공유</button></div></div>' +
      '<p class="card-note">만들어진 영상은 유튜브 숏츠·인스타 릴스에 올릴 수 있습니다. 화면을 벗어나거나 잠그면 녹화가 끊깁니다.</p></div>' +
      '<div class="blk"><div class="blk-h"><h2><span class="ic">🖼️</span>쇼츠 커버 (9:16)</h2><span class="pill">1080 × 1920</span></div>' +
      '<div class="canvas-hold vertical"><span class="badge">1080 × 1920</span><canvas id="coverCanvas" width="1080" height="1920"></canvas></div>' +
      '<label class="field-mini"><span>커버 제목</span><input type="text" id="coverTitle" value="' + esc(state.shorts.coverTitle) + '" placeholder="비우면 첫 컷 제목으로 만듭니다"></label>' +
      '<div class="row2"><button class="btn primary" id="saveCover" type="button">⬇ 커버 PNG 저장</button>' +
      '<button class="btn" id="shareCover" type="button">📲 커버 공유</button></div>' +
      '<p class="card-note">지금 고른 테마·제목·본문이 그대로 담깁니다. 유튜브 쇼츠·릴스 썸네일로 바로 쓰세요.</p></div>' +
      '<div class="blk"><div class="blk-h"><h2><span class="ic">📤</span>업로드 도우미</h2><span class="pill">제목 3안</span></div>' +
      '<div class="uplist" id="upList"></div>' +
      '<p class="hint" style="margin:10px 0 4px"><b>설명글</b></p>' +
      '<div class="prayer" id="upDesc" style="font-family:inherit;font-size:12.4px;white-space:pre-wrap;max-height:210px;overflow:auto"></div>' +
      '<div class="row2" style="margin-top:8px"><button class="btn ghost" id="copyUpDesc" type="button">📋 설명글 복사</button>' +
      '<button class="btn ghost" id="copyUpTags" type="button">#️⃣ 해시태그 복사</button></div>' +
      '<p class="hint">제목·설명을 그대로 복사해 유튜브 숏츠·인스타 릴스에 붙여 넣으면 됩니다.</p></div>' +
      '<div class="blk"><div class="blk-h"><h2><span class="ic">#️⃣</span>게시 문구·해시태그</h2>' +
      '<button class="btn mini" id="copyMeta" type="button">복사</button></div>' +
      '<div class="metaseg" id="metaSeg">' +
      [['youtube', '유튜브 쇼츠'], ['instagram', '인스타 릴스'], ['kakao', '카톡 공유']].map(function (m) {
        return '<button type="button" data-mk="' + m[0] + '"' + (state.shorts.metaKind === m[0] ? ' class="on"' : '') + '>' + m[1] + '</button>';
      }).join('') + '</div>' +
      '<div class="prayer" id="metaText" style="font-family:inherit;font-size:12.8px;white-space:pre-wrap"></div>' +
      '<div class="row2" style="margin-top:8px"><button class="btn" id="shareMeta" type="button">📲 공유하기</button>' +
      '<button class="btn ghost" id="copyTags" type="button">#️⃣ 해시태그만 복사</button></div>' +
      '<p class="hint">복사해서 유튜브·인스타·카톡에 그대로 붙여 넣으면 됩니다.</p></div>' +
      '</div>';

    $$('#view-card .seg [data-sub]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.cardSub = btn.dataset.sub;
        renderCardView();
      });
    });

    if (state.cardSub === 'card') {
      var cv = $('#cardCanvas');
      var vsel = (state.data.verses || [])[state.card.vi] || { ref: '', text: '' };
      function paint() {
        vsel = (state.data.verses || [])[state.card.vi] || { ref: '', text: '' };
        window.SHORTS.drawVerseCard(cv, {
          text: vsel.text, ref: vsel.ref, tag: vsel.tag, theme: state.card.theme,
          churchName: state.data.church.name, dateLabel: bulletin().dateLabel
        });
      }
      paint();
      $$('#paneCard [data-vi]').forEach(function (btn) {
        btn.addEventListener('click', function () { state.card.vi = Number(btn.dataset.vi); renderCardView(); });
      });
      $$('#cardThemes [data-theme]').forEach(function (btn) {
        btn.addEventListener('click', function () { state.card.theme = btn.dataset.theme; renderCardView(); });
      });
      $('#saveCard').addEventListener('click', function () {
        cv.toBlob(function (blob) {
          if (!blob) return toast('그림을 만들지 못했습니다');
          download(blob, '덕신교회-말씀카드-' + (vsel.ref.replace(/[^\w가-힣]/g, '') || 'verse') + '.png');
          toast('말씀카드를 저장했습니다');
        }, 'image/png');
      });
      $('#shareCard').addEventListener('click', function () {
        cv.toBlob(function (blob) {
          if (!blob) return;
          var file = new File([blob], '덕신교회-말씀카드.png', { type: 'image/png' });
          if (navigator.canShare && navigator.canShare({ files: [file] })) {
            navigator.share({ files: [file], title: '덕신교회 말씀카드', text: vsel.ref }).catch(function () {});
          } else {
            download(blob, '덕신교회-말씀카드.png');
            toast('공유를 지원하지 않아 저장했습니다');
          }
        }, 'image/png');
      });
      $('#addVerse').addEventListener('click', function () {
        var ref = prompt('구절 (예: 시편 23:1)');
        if (!ref) return;
        var text = prompt('구절 내용을 붙여 넣어 주세요');
        if (!text) return;
        state.data.verses.push({ ref: ref, text: text, tag: '' });
        state.card.vi = state.data.verses.length - 1;
        saveData();
        renderCardView();
      });
    } else {
      renderShortsPane();
    }
  }

  function ytLinkHtml() {
    var b = bulletin();
    var d = state.draft || b;
    var url = String((d.sermon && d.sermon.video) || (b.sermon && b.sermon.video) || '').trim();
    var id = ytIdOf(url);
    var st = state.shorts;
    if (!id) {
      return '<div class="abox"><h4><span class="ic">🎥</span>설교 영상 연결</h4>' +
        '<p class="hint" style="margin-top:0">관리자 → <b>기본</b> 탭에 설교 유튜브 주소를 넣으면, 여기서 설교 영상의 추천 구간을 잡아 세로 화면으로 바로 재생할 수 있습니다.</p></div>';
    }
    var hl = st.ytHl || [];
    var cur = hl[st.ytIdx] || { start: st.clip.start || 0, end: st.clip.end || ((st.clip.start || 0) + 30) };
    var chips = hl.map(function (h, i) {
      return '<button class="hlchip' + (i === st.ytIdx ? ' on' : '') + '" type="button" data-hl="' + i + '">' +
        window.JUBO_YT.mmss(h.start) + '~' + window.JUBO_YT.mmss(h.end) + ' · ' + esc((h.title || '').slice(0, 12)) + '</button>';
    }).join('');
    var cap = (st.cuts[0] || {});
    return '<div class="abox" id="ytBox"><h4><span class="ic">🎥</span>설교 영상 연결 <span class="pill' + (st.ytEst ? ' est' : '') + '">' + (st.ytEst ? '예상 ' : '') + window.JUBO_YT.mmss(cur.start) + '~' + window.JUBO_YT.mmss(cur.end) + '</span></h4>' +
      '<div class="yt9x16">' +
      '<div class="yt9x16-vid"><iframe src="' + esc(window.JUBO_YT.embedUrl(id, cur.start, cur.end, true)) + '" title="설교 영상" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen loading="lazy"></iframe></div>' +
      '<div class="yt9x16-cap"><b>' + esc(cap.title || (d.sermon && d.sermon.title) || '설교') + '</b><span>' + esc(cap.sub || (d.sermon && d.sermon.passage) || '') + '</span></div>' +
      '</div>' +
      '<div class="grid2" style="margin-top:8px">' +
      '<label class="fld"><span>시작 (초)</span><input type="number" id="ytStart" min="0" step="1" value="' + Math.round(cur.start) + '"></label>' +
      '<label class="fld"><span>끝 (초)</span><input type="number" id="ytEnd" min="1" step="1" value="' + Math.round(cur.end) + '"></label></div>' +
      (chips ? '<div class="hlrow">' + chips + '</div>' : '<p class="hint">아래 <b>은혜 구간 추천</b>에서 카드를 누르면 그 시간으로 유튜브 영상이 바로 열립니다. [🎬 유튜브 설교에서 원고·요약 자동 채우기]를 실행하면 자막의 정확한 시각으로 맞춰집니다.</p>') +
      '<div class="row2" style="margin-top:8px"><button class="btn dark" id="ytPlay" type="button">▶ 이 구간 재생</button>' +
      '<button class="btn ghost" id="ytOpen" type="button">🔗 유튜브에서 열기</button></div>' +
      '<p class="hint" style="margin-top:8px">유튜브 영상은 이 화면에서 <b>구간 재생·공유</b>까지 됩니다. <b>파일(MP4/WebM)로 저장</b>하려면 아래 <b>[내 영상]</b>에서 설교 영상 파일을 올려 주세요. (유튜브는 정책상 앱에서 원본을 내려받아 다시 만드는 것을 허용하지 않습니다.)</p>' +
      '</div>';
  }

  function renderShortsPane() {
    var list = $('#cutList');
    if (!list) return;
    var st = state.shorts, b = bulletin();
    list.innerHTML = st.cuts.map(function (c, i) {
      return '<div class="cutrow" data-ci="' + i + '">' +
        '<span class="cn">' + (i + 1) + '</span>' +
        '<div class="ci"><input type="text" class="c-title" value="' + esc(c.title || '') + '" placeholder="큰 글씨">' +
        '<input type="text" class="c-sub" value="' + esc(c.sub || '') + '" placeholder="작은 글씨 (설명)">' +
        (st.layout === 'autoclip' ? '<input type="text" class="c-hook" value="' + esc(c.hook || '') + '" placeholder="상단 훅 제목 (비우면 큰 글씨)">' : '') +
        '</div>' +
        '<button class="del" type="button" data-del="' + i + '" aria-label="컷 삭제">✕</button></div>';
    }).join('');
    $$('#cutList .c-title').forEach(function (inp, i) {
      inp.addEventListener('input', function () { state.shorts.cuts[i].title = inp.value; });
    });
    $$('#cutList .c-sub').forEach(function (inp, i) {
      inp.addEventListener('input', function () { state.shorts.cuts[i].sub = inp.value; });
    });
    $$('#cutList .c-hook').forEach(function (inp, i) {
      inp.addEventListener('input', function () { state.shorts.cuts[i].hook = inp.value; });
    });
    $$('#cutList [data-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (state.shorts.cuts.length <= 2) return toast('컷은 두 개 이상이어야 합니다');
        state.shorts.cuts.splice(Number(btn.dataset.del), 1);
        renderCardView();
      });
    });
    $('#addCut').addEventListener('click', function () {
      if (state.shorts.cuts.length >= 6) return toast('컷은 6개까지 넣을 수 있습니다');
      state.shorts.cuts.push({ label: '말씀', title: '', sub: '' });
      renderCardView();
    });
    var fillCut = $('#fillCuts');
    if (fillCut) fillCut.addEventListener('click', function () {
      admSession() ? null : null;
      var d = state.data.bulletins.filter(function (x) { return x.id === state.bid; })[0] || bulletin();
      state.shorts.cuts = cutsFromSermon(d.sermon || {}, d);
      renderCardView();
      toast('이번 설교 요약으로 숏츠 ' + state.shorts.cuts.length + '컷을 채웠습니다');
    });

    $$('#shortThemes [data-theme]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.shorts.theme = btn.dataset.theme;
        state.shorts.preset = 'custom';
        renderCardView();
      });
    });
    $('#shortStyle').addEventListener('change', function (e) { state.shorts.style = e.target.value; state.shorts.preset = 'custom'; previewShort(); });
    $('#shortSpeed').addEventListener('change', function (e) { state.shorts.perCut = Number(e.target.value); });
    if ($('#shortLayout')) $('#shortLayout').addEventListener('change', function (e) {
      state.shorts.layout = e.target.value;
      state.shorts.preset = 'custom';
      renderCardView();
    });
    if ($('#shortAnim')) $('#shortAnim').addEventListener('change', function (e) {
      state.shorts.anim = e.target.value;
      state.shorts.preset = 'custom';
      previewShort();
    });

    /* 자막 꾸미기 · 워터마크 (12-08) */
    if ($('#shortSubSize')) $('#shortSubSize').addEventListener('change', function () {
      state.shorts.subSize = this.value; previewShort();
    });
    if ($('#shortSubPos')) $('#shortSubPos').addEventListener('change', function () {
      state.shorts.subPos = this.value; previewShort();
      toast('자막을 ' + (this.value === 'top' ? '상단' : this.value === 'mid' ? '가운데' : '하단') + '에 놓았습니다');
    });
    if ($('#shortSubBox')) $('#shortSubBox').addEventListener('change', function () {
      state.shorts.subBox = this.value; previewShort();
    });
    if ($('#shortWm')) $('#shortWm').addEventListener('change', function () {
      var v = this.value;
      state.shorts.wm = v !== 'off';
      state.shorts.wmSub = v === 'full';
      previewShort();
      toast(v === 'off' ? '워터마크를 껐습니다' : (v === 'full' ? '덕신교회 + 제목·본문 워터마크' : '덕신교회 워터마크'));
    });

    /* AutoClip 프리셋 */
    $$('#presetRow [data-preset]').forEach(function (btn) {
      btn.addEventListener('click', function () { applyPreset(btn.dataset.preset); });
    });

    /* 은혜 구간 추천 (12-08) */
    ensureMoments(false);
    if ($('#momPill')) $('#momPill').textContent = (state.shorts.moments || []).length + '곳';
    var estBox = $('#momEst');
    if (estBox) {
      estBox.innerHTML = state.shorts.momentsEst ? estNoteHtml() : '';
      estBox.hidden = !state.shorts.momentsEst;
      var durIn = $('#ytDurMin');
      if (durIn) durIn.addEventListener('change', function () {
        var mins = Math.max(3, Math.min(300, Math.round(Number(this.value) || 0)));
        var id = ytIdOfIt();
        var sermSet = !!(ytDurRec(id) || {}).sermSet;
        /* 길이를 바꾸면 설교 시작도 같은 비율로 따라가게 (직접 맞춘 값은 그대로) */
        saveYtDur(id, sermSet ? { dur: mins * 60 } : { dur: mins * 60, serm: Math.round(mins * 60 * MOM_EST_SERMON / 15) * 15 });
        renderCardView();
        toast('영상 길이 ' + mins + '분으로 예상 구간을 다시 맞췄습니다');
      });
      var sermIn = $('#ytSermMin');
      if (sermIn) sermIn.addEventListener('change', function () {
        var mins = Math.max(0, Math.min(299, Math.round(Number(this.value) || 0)));
        saveYtDur(ytIdOfIt(), { serm: mins * 60, sermSet: true });
        renderCardView();
        toast(mins ? '설교 시작 ' + mins + '분으로 예상 구간을 다시 맞췄습니다' : '처음부터 설교로 보고 구간을 맞췄습니다');
      });
    }
    $$('#momDur [data-dur]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.shorts.momentDur = Number(btn.dataset.dur) || 45;
        renderCardView();
        toast(btn.dataset.dur + '초 길이로 맞췄습니다 · 카드를 눌러 적용하세요');
      });
    });
    if ($('#reMom')) $('#reMom').addEventListener('click', function () {
      ensureMoments(true);
      renderCardView();
      toast('은혜 구간을 다시 찾았습니다');
    });
    var momList = $('#momList');
    if (momList) momList.addEventListener('click', function (e) {
      var t = e.target;
      var b = (t && t.closest) ? t.closest('[data-mom]') : null;
      if (!b) return;
      applyMoment(Number(b.dataset.mom));
    });

    /* 하이라이트 추천 */
    renderHighlights(false);
    if ($('#reHl')) $('#reHl').addEventListener('click', function () { renderHighlights(true); toast('새 문장을 골랐습니다'); });
    if ($('#hlCut')) $('#hlCut').addEventListener('change', function () { state.shorts.hlCut = Number(this.value) || 0; });

    /* 참고 화면으로 스타일 복제 */
    var refIn = $('#refIn');
    if (refIn) refIn.addEventListener('change', function () {
      var f = refIn.files && refIn.files[0];
      if (!f) return;
      var isVid = /^video\//.test(f.type) || /\.(mp4|mov|m4v|webm)$/i.test(f.name);
      if (!/^image\//.test(f.type) && !isVid) return toast('사진이나 영상 파일을 골라 주세요');
      state.shorts.refBusy = true;
      state.shorts.refMsg = '색을 뽑는 중…';
      state.shorts.refColor = '#6f7686';
      var msgEl = $('#refMsg');
      if (msgEl) { msgEl.textContent = '색을 뽑는 중…'; msgEl.style.color = '#6f7686'; }
      var job = isVid ? window.AUTOCLIP.fileToFrame(f) : window.AUTOCLIP.fileToImage(f);
      job.then(function (res) {
        var pal = window.AUTOCLIP.paletteFromSource(res.img);
        try { URL.revokeObjectURL(res.url); } catch (e) {}
        if (!pal) {
          state.shorts.refBusy = false;
          state.shorts.refMsg = '이 화면에서는 색을 읽지 못했습니다. 다른 사진으로 해 보세요.';
          state.shorts.refColor = '#b4463b';
          if (msgEl) { msgEl.textContent = state.shorts.refMsg; msgEl.style.color = '#b4463b'; }
          return;
        }
        var name = state.shorts.refName || ('내 스타일 ' + (window.AUTOCLIP.loadStyles().length + 1));
        var th = window.AUTOCLIP.themeFromPalette(pal, name);
        window.SHORTS.registerTheme('ref', th);
        state.shorts.theme = 'ref';
        state.shorts.preset = 'custom';
        state.shorts.refPalette = pal;
        state.shorts.refName = name;
        state.shorts.refBusy = false;
        state.shorts.refMsg = (pal.dark ? '어두운 화면' : '밝은 화면') + ' · 강조색 ' + pal.accent + ' · 바로 적용했습니다';
        state.shorts.refColor = '#3f7a52';
        renderCardView();
        toast('참고 화면 색으로 쇼츠 테마를 만들었습니다');
        /* 무료 Gemini 키가 있으면 분위기·자막 배치도 한 줄 보태기 */
        window.AUTOCLIP.aiHint(res.img, { sermonTitle: (bulletin().sermon || {}).title }).then(function (h) {
          if (!h) return;
          var tip = 'AI 추천 · ' + (h.mood || '') + (h.font ? ' / ' + h.font : '') + (h.layout ? ' / ' + h.layout : '');
          state.shorts.refMsg = tip;
          var el = $('#refMsg');
          if (el) { el.textContent = tip; el.style.color = '#3f7a52'; }
          if (h.hook && state.shorts.cuts[1]) state.shorts.cuts[1].hook = state.shorts.cuts[1].hook || h.hook;
        }).catch(function () {});
      }).catch(function (e) {
        state.shorts.refBusy = false;
        state.shorts.refMsg = (e && e.message) || '파일을 열지 못했습니다';
        state.shorts.refColor = '#b4463b';
        var el2 = $('#refMsg');
        if (el2) { el2.textContent = state.shorts.refMsg; el2.style.color = '#b4463b'; }
      });
    });
    if ($('#saveStyle')) $('#saveStyle').addEventListener('click', function () {
      var pal = state.shorts.refPalette;
      if (!pal) return toast('먼저 참고 화면을 올려 주세요');
      var nm = ($('#refName') && $('#refName').value.trim()) || state.shorts.refName || '내 스타일';
      var th = JSON.parse(JSON.stringify(window.SHORTS.themeOf('ref')));
      th.name = nm;
      var id = window.AUTOCLIP.addStyle(nm, th, pal);
      window.SHORTS.removeTheme('ref');
      window.AUTOCLIP.registerSaved();
      state.shorts.theme = id;
      state.shorts.preset = 'custom';
      state.shorts.refMsg = '"' + nm + '" 스타일을 저장했습니다 · 위 목록에서 다시 고를 수 있습니다';
      state.shorts.refColor = '#3f7a52';
      renderCardView();
      toast('스타일 "' + nm + '"을 저장했습니다');
    });
    $$('#savedStyles [data-style]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.shorts.theme = btn.dataset.style;
        state.shorts.preset = 'custom';
        renderCardView();
        toast('내 스타일을 적용했습니다');
      });
    });
    $$('#savedStyles [data-delstyle]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.dataset.delstyle;
        window.AUTOCLIP.removeStyle(id);
        window.SHORTS.removeTheme(id);
        if (state.shorts.theme === id) state.shorts.theme = 'navy';
        renderCardView();
        toast('스타일을 지웠습니다');
      });
    });

    var fmt = window.SHORTS.pickMime();
    $('#fmtPill').textContent = fmt.mime ? ('영상 형식 · ' + (fmt.ext === 'mp4' ? 'MP4' : 'WebM')) : '영상 만들기 미지원';

    /* 배경 고르기 */
    $$('#bgPick [data-bg]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.shorts.bg = btn.dataset.bg;
        renderCardView();
      });
    });
    if ($('#motionPick')) {
      $$('#motionPick [data-motion]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          state.shorts.motion = btn.dataset.motion;
          renderCardView();
        });
      });
    }
    var clipIn = $('#clipIn');
    if (clipIn) clipIn.addEventListener('change', function () {
      var f = clipIn.files && clipIn.files[0];
      if (!f) return;
      if (!/^video\//.test(f.type) && !/\.(mp4|mov|m4v|webm)$/i.test(f.name)) return toast('영상 파일(mp4·mov·webm)을 골라 주세요');
      if (state.shorts.videoUrl) { try { URL.revokeObjectURL(state.shorts.videoUrl); } catch (e) {} }
      state.shorts.videoUrl = URL.createObjectURL(f);
      state.shorts.videoName = f.name;
      state.shorts.bg = 'video';
      state.shorts.clip = { start: 0, end: 30 };
      renderCardView();
      toast('영상을 올렸습니다 · 구간을 정해 주세요');
    });
    if ($('#clipStart')) {
      $('#clipStart').addEventListener('change', function () {
        state.shorts.clip.start = Math.max(0, Number(this.value) || 0);
        previewShort();
      });
      $('#clipEnd').addEventListener('change', function () {
        state.shorts.clip.end = Math.max(1, Number(this.value) || 30);
        previewShort();
      });
      var fitSel = $('#clipFit');
      if (fitSel) fitSel.addEventListener('change', function () { state.shorts.fit = this.value; previewShort(); });
      var audioSel = $('#clipAudio');
      if (audioSel) audioSel.addEventListener('change', function () { state.shorts.audio = this.value; });
    }

    /* 유튜브 구간 */
    var ytPlay = $('#ytPlay');
    if (ytPlay) {
      $('#ytStart').addEventListener('change', function () {
        state.shorts.clip.start = Math.max(0, Number(this.value) || 0);
        state.shorts.ytIdx = -1;
        state.shorts.ytEst = false;
        renderCardView();
      });
      $('#ytEnd').addEventListener('change', function () {
        state.shorts.clip.end = Math.max(1, Number(this.value) || 30);
        state.shorts.ytIdx = -1;
        state.shorts.ytEst = false;
        renderCardView();
      });
      $$('#view-card [data-hl]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var i = Number(btn.dataset.hl);
          state.shorts.ytIdx = i;
          state.shorts.ytEst = false;
          state.shorts.clip = { start: state.shorts.ytHl[i].start, end: state.shorts.ytHl[i].end };
          renderCardView();
        });
      });
      ytPlay.addEventListener('click', function () {
        window.open(window.JUBO_YT.embedUrl(ytIdOfIt(), state.shorts.clip.start, state.shorts.clip.end, false)
          .replace('/embed/', '/watch?v='), '_blank', 'noopener');
      });
      $('#ytOpen').addEventListener('click', function () {
        window.open('https://www.youtube.com/watch?v=' + ytIdOfIt() + '&t=' + Math.round(state.shorts.clip.start) + 's', '_blank', 'noopener');
      });
    }

    $('#metaText').textContent = metaText();
    $$('#metaSeg [data-mk]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.shorts.metaKind = btn.dataset.mk;
        $$('#metaSeg [data-mk]').forEach(function (x) { x.classList.toggle('on', x === btn); });
        $('#metaText').textContent = metaText();
      });
    });
    $('#copyMeta').addEventListener('click', function () {
      copyText(metaText()).then(function (ok) { toast(ok ? '게시 문구를 복사했습니다' : '복사하지 못했습니다'); });
    });
    if ($('#copyTags')) $('#copyTags').addEventListener('click', function () {
      var b = bulletin();
      var tags = window.AUTOCLIP.hashtags({ sermon: (state.draft || b).sermon || b.sermon, season: b.season }, 14).join(' ');
      copyText(tags).then(function (ok) { toast(ok ? '해시태그를 복사했습니다' : '복사하지 못했습니다'); });
    });

    /* 업로드 도우미 : 제목 3안·설명글 (12-08) */
    paintUploadKit();
    if ($('#copyUpDesc')) $('#copyUpDesc').addEventListener('click', function () {
      copyText(upKit().description).then(function (ok) { toast(ok ? '설명글을 복사했습니다 · 붙여 넣으세요' : '복사하지 못했습니다'); });
    });
    if ($('#copyUpTags')) $('#copyUpTags').addEventListener('click', function () {
      copyText(upKit().tags.join(' ')).then(function (ok) { toast(ok ? '해시태그를 복사했습니다' : '복사하지 못했습니다'); });
    });
    if ($('#shareMeta')) $('#shareMeta').addEventListener('click', function () {
      var txt = metaText();
      if (navigator.share) navigator.share({ title: '덕신교회 숏츠', text: txt }).catch(function () {});
      else copyText(txt).then(function (ok) { toast(ok ? '복사했습니다 · 붙여 넣으세요' : '복사하지 못했습니다'); });
    });

    /* 쇼츠 커버 */
    paintCover();
    if ($('#coverTitle')) $('#coverTitle').addEventListener('input', function () {
      state.shorts.coverTitle = this.value;
      paintCover();
    });
    if ($('#saveCover')) $('#saveCover').addEventListener('click', function () {
      var cv = $('#coverCanvas');
      if (!cv) return;
      cv.toBlob(function (blob) {
        if (!blob) return toast('그림을 만들지 못했습니다');
        download(blob, '덕신교회-숏츠커버-' + bulletin().date + '.png');
        toast('쇼츠 커버를 저장했습니다');
      }, 'image/png');
    });
    if ($('#shareCover')) $('#shareCover').addEventListener('click', function () {
      var cv = $('#coverCanvas');
      if (!cv) return;
      cv.toBlob(function (blob) {
        if (!blob) return;
        var f = new File([blob], '덕신교회-숏츠커버.png', { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [f] })) {
          navigator.share({ files: [f], title: '덕신교회 숏츠 커버' }).catch(function () {});
        } else {
          download(blob, '덕신교회-숏츠커버.png');
          toast('공유를 지원하지 않아 저장했습니다');
        }
      }, 'image/png');
    });

    previewShort();
    $('#playShort').addEventListener('click', playPreview);
    $('#fullShort').addEventListener('click', openFs);
    $('#makeVideo').addEventListener('click', makeVideo);
  }

  function ytIdOfIt() {
    var b = bulletin(), d = state.draft || b;
    return ytIdOf((d.sermon && d.sermon.video) || (b.sermon && b.sermon.video) || '');
  }

  function clipVideoEl() { return $('#clipVideo'); }

  function previewShort() {
    var cv = $('#shortCanvas');
    if (!cv) return;
    var st = state.shorts, b = bulletin();
    var cut = st.cuts[0] || {};
    var ctx = cv.getContext('2d');
    if (st.bg === 'video') {
      var v = clipVideoEl();
      if (v && st.videoUrl && v.getAttribute('src') !== st.videoUrl) {
        v.setAttribute('src', st.videoUrl);
        v.onloadedmetadata = function () {
          st.videoDur = v.duration || 0;
          if (!st.clip.end || st.clip.end > st.videoDur) st.clip.end = Math.min(st.videoDur || 30, 30);
          try { v.currentTime = st.clip.start || 0; } catch (e) {}
          var info = $('#clipInfo');
          if (info) info.textContent = st.videoName + ' · ' + window.JUBO_YT.mmss(st.videoDur);
        };
      }
      cv.width = 1080; cv.height = 1920;
      paintClip(ctx, {
        video: v, cut: cut, index: 0, cutCount: st.cuts.length, t: st.layout === 'autoclip' ? 1 : 0.5,
        allT: st.layout === 'autoclip' ? 0.14 : 0,
        fit: st.fit, theme: st.theme, style: st.style, layout: st.layout, anim: st.anim,
        churchName: state.data.church.name, season: b.season, dateLabel: b.dateLabel
      });
      if (v && Math.abs((v.currentTime || 0) - (st.clip.start || 0)) > 0.2) {
        try { v.currentTime = st.clip.start || 0; } catch (e) {}
      }
    } else {
      paintShort(cv, {
        cut: cut, index: 0, cutCount: st.cuts.length, t: st.layout === 'autoclip' ? 1 : 0.55,
        allT: st.layout === 'autoclip' ? 0.14 : 0,
        theme: st.theme, style: st.style, layout: st.layout, anim: st.anim,
        motion: st.bg === 'motion' ? st.motion : null, bgTime: 1.2,
        label: (b.season || '') + ' · ' + (b.dateLabel || ''),
        churchName: state.data.church.name, season: b.season, dateLabel: b.dateLabel
      });
    }
  }

  function drawPreview(t) {
    var cv = $('#shortCanvas');
    if (!cv) return;
    var cuts = state.shorts.cuts;
    var n = cuts.length || 1;
    if (!t && !state.shorts.playing) t = 0.5 / n;
    var idx = Math.min(n - 1, Math.floor(t * n));
    var b = bulletin();
    paintShort(cv, {
      cut: cuts[idx], index: idx, cutCount: n,
      t: (t * n) - idx, allT: t,
      theme: state.shorts.theme, style: state.shorts.style,
      layout: state.shorts.layout, anim: state.shorts.anim,
      motion: state.shorts.bg === 'motion' ? state.shorts.motion : null,
      bgTime: (t * n * state.shorts.perCut) / 1000,
      label: (b.season || '') + ' · ' + (b.dateLabel || ''),
      churchName: state.data.church.name, season: b.season, dateLabel: b.dateLabel
    });
  }

  function playPreview() {
    if (state.shorts.playing) return;
    state.shorts.playing = true;
    var btn = $('#playShort');
    btn.textContent = '⏸ 재생 중…';
    var st = state.shorts, b = bulletin();
    var total = st.cuts.length * st.perCut;
    var t0 = performance.now();

    if (st.bg === 'video') {
      var v = clipVideoEl();
      var cv = $('#shortCanvas');
      var ctx = cv.getContext('2d');
      if (!v || !st.videoUrl) { state.shorts.playing = false; btn.textContent = '▶ 미리보기'; return toast('설교 영상 파일을 먼저 올려 주세요'); }
      var start = st.clip.start, end = Math.min(st.clip.end, v.duration || st.clip.end);
      var dur = Math.max(1, end - start);
      var per = dur / st.cuts.length;
      try { v.currentTime = start; } catch (e) {}
      v.play().catch(function () {});
      (function loop() {
        if (!state.shorts.playing || !$('#shortCanvas')) return;
        var pos = v.currentTime - start;
        var p = Math.max(0, Math.min(1, pos / dur));
        var idx = Math.min(st.cuts.length - 1, Math.floor(pos / per));
        paintClip(ctx, {
          video: v, cut: st.cuts[idx], index: idx, cutCount: st.cuts.length, t: (pos - idx * per) / per,
          allT: p, fit: st.fit, theme: st.theme, style: st.style, layout: st.layout, anim: st.anim,
          churchName: state.data.church.name, season: b.season, dateLabel: b.dateLabel
        });
        if (v.currentTime >= end - 0.05 || v.ended) {
          v.pause();
          state.shorts.playing = false;
          btn.textContent = '▶ 미리보기';
          return;
        }
        requestAnimationFrame(loop);
      })();
      return;
    }

    function frame(now) {
      var p = Math.min(1, (now - t0) / total);
      drawPreview(p);
      if (p < 1 && state.shorts.playing) requestAnimationFrame(frame);
      else {
        state.shorts.playing = false;
        btn.textContent = '▶ 미리보기';
        if (state.cardSub !== 'shorts') return;
        previewShort();
      }
    }
    requestAnimationFrame(frame);
  }

  function openFs() {
    var cv = $('#fsCanvas');
    var b = bulletin();
    var st = state.shorts;
    var cuts = st.cuts;
    $('#fsWrap').hidden = false;
    document.body.style.overflow = 'hidden';
    var total = cuts.length * st.perCut, t0 = performance.now();
    (function loop(now) {
      if ($('#fsWrap').hidden) return;
      var p = Math.min(1, (now - t0) / total);
      var idx = Math.min(cuts.length - 1, Math.floor(p * cuts.length));
      paintShort(cv, {
        cut: cuts[idx], index: idx, cutCount: cuts.length,
        t: (p * cuts.length) - idx, allT: p,
        theme: st.theme, style: st.style, layout: st.layout, anim: st.anim,
        motion: st.bg === 'motion' ? st.motion : null,
        bgTime: (now - t0) / 1000,
        label: (b.season || '') + ' · ' + (b.dateLabel || ''),
        churchName: state.data.church.name, season: b.season, dateLabel: b.dateLabel
      });
      requestAnimationFrame(loop);
    })(performance.now());
  }

  function makeVideo() {
    var btn = $('#makeVideo'), msg = $('#vidMsg');
    if (btn.disabled) return;
    var st = state.shorts, b = bulletin();
    btn.disabled = true;
    msg.style.color = '#6f7686';
    $('#vidOut').hidden = true;

    var common = {
      cuts: st.cuts, perCut: st.perCut, theme: st.theme, style: st.style,
      layout: st.layout, anim: st.anim,
      label: (b.season || '') + ' · ' + (b.dateLabel || ''),
      churchName: state.data.church.name, season: b.season, dateLabel: b.dateLabel,
      subPos: shortOpts().subPos, subScale: shortOpts().subScale, subBox: shortOpts().subBox,
      wm: shortOpts().wm, wmSub: shortOpts().wmSub, wmLine: shortOpts().wmLine,
      onProgress: function (p, idx) {
        msg.textContent = '만드는 중… ' + Math.round(p * 100) + '% (' + (idx + 1) + '/' + st.cuts.length + '컷)';
      }
    };

    var job;
    if (st.bg === 'video') {
      var v = clipVideoEl();
      if (!v || !st.videoUrl) {
        btn.disabled = false;
        msg.style.color = '#b4463b';
        msg.textContent = '설교 영상 파일을 먼저 올려 주세요';
        return;
      }
      msg.textContent = '영상과 자막을 합치는 중… (영상 길이만큼 걸립니다)';
      job = window.SHORTS.recordVideo(Object.assign({}, common, {
        video: v, clip: st.clip, fit: st.fit, audio: st.audio
      }));
    } else {
      msg.textContent = '배경과 자막을 그리는 중…';
      job = window.SHORTS.record(Object.assign({}, common, {
        motion: st.bg === 'motion' ? st.motion : null
      }));
    }

    job.then(function (res) {
      state.shorts.blob = res.blob;
      state.shorts.ext = res.ext;
      msg.style.color = '#3f7a52';
      msg.textContent = '완성했습니다 · ' + (res.ext === 'mp4' ? 'MP4' : 'WebM') + ' · ' + Math.round(res.blob.size / 1024) + 'KB' +
        (res.withAudio ? ' · 설교 음성 포함' : '');
      $('#vidOut').hidden = false;
      btn.disabled = false;
      toast('영상이 만들어졌습니다 · 저장해 보세요');
    }).catch(function (e) {
      msg.style.color = '#b4463b';
      msg.textContent = (e && e.message) || '영상을 만들지 못했습니다';
      btn.disabled = false;
    });

    $('#saveVid').onclick = function () {
      if (!state.shorts.blob) return;
      download(state.shorts.blob, '덕신교회-숏츠-' + bulletin().date + '.' + state.shorts.ext);
      toast('영상 파일을 저장했습니다');
    };
    $('#shareVid').onclick = function () {
      if (!state.shorts.blob) return;
      var f = new File([state.shorts.blob], '덕신교회-숏츠.' + state.shorts.ext, { type: state.shorts.blob.type });
      if (navigator.canShare && navigator.canShare({ files: [f] })) {
        navigator.share({ files: [f], title: '덕신교회 숏츠' }).catch(function () {});
      } else {
        download(state.shorts.blob, '덕신교회-숏츠.' + state.shorts.ext);
      }
    };
  }

  /* ══════════════════════════════════════════════════════════════════
     유튜브 설교 → 원고·요약·숏츠 자동 채우기
     ══════════════════════════════════════════════════════════════════ */
  function ytIdOf(url) { return window.JUBO_YT.id(url); }

  function setYtMsg(text, color) {
    state.yt.msg = text || '';
    state.yt.color = color || '#6f7686';
    ['#ytMsg', '#ytMsg2'].forEach(function (sel) {
      var el = $(sel);
      if (!el) return;
      el.textContent = text || '';
      el.style.color = color || '#6f7686';
    });
  }

  /* /api/yt-transcript 부르기 (실패해도 던지지 않고 이유를 돌려줍니다) */
  function ytFetch(id) {
    if (!id) return Promise.resolve({ ok: false, reason: 'NO_ID' });
    var url = YT_API + '?v=' + encodeURIComponent(id) + '&t=' + Date.now();
    var ctl = window.AbortController ? new AbortController() : null;
    var tm = setTimeout(function () { if (ctl) ctl.abort(); }, 25000);
    return fetch(url, { cache: 'no-store', signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.json(); })
      .then(function (j) { clearTimeout(tm); return j || { ok: false, reason: 'EMPTY' }; })
      .catch(function () { clearTimeout(tm); return { ok: false, reason: 'NETWORK' }; });
  }

  /* 영상 설명글 읽기 — 이 기기(집·휴대폰 회선)에서 직접 읽습니다.
     서버(Cloudflare)에서는 읽기 도우미가 몫당 호출 제한에 걸리기 때문입니다. */
  function readerDesc(id) {
    var ctl = window.AbortController ? new AbortController() : null;
    var tm = setTimeout(function () { if (ctl) ctl.abort(); }, 18000);
    return fetch('https://r.jina.ai/https://www.youtube.com/watch?v=' + id, { signal: ctl ? ctl.signal : undefined })
      .then(function (r) { clearTimeout(tm); return r.ok ? r.text() : ''; })
      .then(function (body) {
        if (!body || /Sign in to confirm/i.test(body)) return null;
        var titleM = body.match(/^Title:\s*(.+)$/m);
        var title = titleM ? titleM[1].replace(/\s*-\s*YouTube\s*$/, '').trim() : '';
        var m = body.match(/설교[\s\S]{0,600}?/);
        var desc = '';
        if (m) {
          desc = m[0].split('\n').filter(function (l) {
            return /설교|본문|제목|설\s*교\s*자|자\s*[:：]/.test(l);
          }).slice(0, 4).join(' ');
        }
        return { title: title, description: desc };
      })
      .catch(function () { clearTimeout(tm); return null; });
  }

  function geminiCall(key, body) {
    var models = ['gemini-2.5-flash', 'gemini-2.0-flash'];
    function attempt(i) {
      if (i >= models.length) return Promise.reject(new Error('AI 응답을 받지 못했습니다 (키·인터넷 확인)'));
      return fetch('https://generativelanguage.googleapis.com/v1beta/models/' + models[i] + ':generateContent?key=' + encodeURIComponent(key), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      }).then(function (r) {
        if (!r.ok) {
          if (r.status === 400 || r.status === 404 || r.status === 429) return attempt(i + 1);
          throw new Error('AI 응답 오류 (' + r.status + ')');
        }
        return r.json();
      }).then(function (j) {
        if (!j) return attempt(i + 1);
        var t = j.candidates && j.candidates[0] && j.candidates[0].content &&
          j.candidates[0].content.parts && j.candidates[0].content.parts[0] &&
          j.candidates[0].content.parts[0].text;
        if (!t) return attempt(i + 1);
        return t;
      });
    }
    return attempt(0);
  }

  /* 유튜브 영상에서 설교 받아쓰기 (Gemini 무료 키) */
  function aiVideoTranscript(videoUrl, key) {
    var prompt = '이 영상은 한국 교회의 주일 설교입니다. 설교 부분을 빠짐없이 받아쓰기해 주세요.\n' +
      '형식: 한 줄에 하나씩 "[분:초] 들은 문장" (예: [12:35] 오늘 우리는 이 말씀 앞에 섰습니다).\n' +
      '찬양·기도·광고·인사말은 빼고 설교 내용만. 요약하지 말고 들은 그대로 옮겨 주세요.';
    return geminiCall(key, {
      contents: [{
        parts: [
          { file_data: { file_uri: videoUrl } },
          { text: prompt }
        ]
      }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 8192 },
      safetySettings: []
    }).then(function (text) {
      var segs = window.JUBO_YT.parseStamped(text);
      var plainText = segs.length ? segs.map(function (x) { return x.text; }).join(' ') : String(text || '');
      return { text: plainText.trim(), segments: segs };
    });
  }

  /* 설교 본문과 같은 책의 구절을 말씀카드 기본값으로 */
  function pickVerseForSermon(passage) {
    var vs = state.data.verses || [];
    var book = String(passage || '').split(/[\s,]/)[0];
    if (!book) return;
    for (var i = 0; i < vs.length; i++) {
      if (String(vs[i].ref || '').indexOf(book) === 0) { state.card.vi = i; return; }
    }
  }

  /* 숏츠에 쓸 업로드 문구·해시태그 (설교에 맞춰 자동) */
  function shortMetaText() {
    var b = bulletin(), d = state.draft || b;
    var sm = (d && d.sermon) || b.sermon || {};
    var first = String(sm.passage || '').split(/[\s,]/)[0] || '말씀';
    var tags = ['#덕신교회', '#주일설교', '#' + first.replace(/\s/g, ''), '#말씀', '#shorts'];
    if (b.season) tags.splice(2, 0, '#' + String(b.season).replace(/\s/g, ''));
    var pts = (sm.points || []).map(function (p) { return p.title; }).filter(Boolean).slice(0, 2);
    var line = pts.length ? ('· ' + pts.join(' · ')) : '';
    return '[' + (b.season || '') + '] ' + (sm.title || '') + '\n' +
      (sm.passage || '') + ' ' + line + '\n\n' + tags.join(' ') + '\n— 덕신교회 · ' + (b.dateLabel || '');
  }

  /* 원고를 받았을 때: 원고·요약·포인트·나눔·기도·숏츠 컷까지 한 번에 */
  function applyManuscriptAndSummary(text, opts) {
    opts = opts || {};
    var d = state.draft;
    if (!d) return Promise.resolve(false);
    text = String(text || '').trim();
    if (text.length < 40) return Promise.resolve(false);
    if (text.length > 60000) text = text.slice(0, 60000);
    d.sermon.manuscript = text;
    state.manuscript = text;

    var out = makeSermonLocal(text, d.sermon);
    applySermon(out);
    pickVerseForSermon(d.sermon.passage);
    if (opts.segments && opts.segments.length) {
      state.shorts.segments = opts.segments;
      state.shorts.ytHl = window.JUBO_YT.highlights(opts.segments, d.sermon, 45);
      state.shorts.ytIdx = 0;
      state.shorts.moments = [];        /* 자막이 생겼으니 은혜 구간을 다시 찾습니다 */
      state.shorts.momentsBid = '';
    }

    var key = (jget('djubo.gem', '') || '').trim();
    var finish = function (note) {
      admRender();
      setYtMsg(note, '#3f7a52');
      var s2 = d.sermon;
      toast('원고 ' + text.length.toLocaleString() + '자 · 요약 ' + (s2.summary || []).length + '문단 · ' +
        '포인트 ' + (s2.points || []).length + ' · 나눔 ' + (s2.questions || []).length +
        ' · 기도문 · 숏츠 ' + state.shorts.cuts.length + '컷을 채웠습니다');
      return true;
    };

    if (!key) return Promise.resolve(finish('요약·나눔지·숏츠 문구까지 채웠습니다 (Gemini 키를 넣으면 더 자연스럽게 다듬습니다)'));
    setYtMsg('AI가 요약을 다듬는 중…');
    return aiSermon(text, key, d.sermon).then(function (ai) {
      applySermon(ai);
      pickVerseForSermon(d.sermon.passage);
      return finish('AI가 다듬은 요약·나눔지·숏츠 문구까지 채웠습니다');
    }).catch(function () {
      return finish('요약·나눔지·숏츠 문구를 채웠습니다 (AI 다듬기는 건너뛰었습니다)');
    });
  }

  /* 버튼 하나로: 유튜브 → 원고 → 요약 → 숏츠 */
  function autoFromYoutube(opt) {
    opt = opt || {};
    var d = state.draft;
    if (!d) return Promise.resolve(false);
    var url = String(d.sermon.video || '').trim();
    if (!url && opt.askUrl !== false) {
      var typed = prompt('설교 영상(유튜브) 주소를 넣어 주세요', 'https://youtu.be/');
      if (!typed || !ytIdOf(typed)) { toast('유튜브 주소를 확인해 주세요'); return Promise.resolve(false); }
      d.sermon.video = typed.trim();
      url = d.sermon.video;
    }
    var id = ytIdOf(url);
    if (!id) { toast('유튜브 주소를 확인해 주세요'); return Promise.resolve(false); }
    var key = (jget('djubo.gem', '') || '').trim();

    var got = [];
    var info = '';
    var res = {};
    setYtMsg('유튜브 영상을 확인하는 중…');
    return ytFetch(id).then(function (r0) {
      res = r0 || {};
      return window.JUBO_YT.parseDesc(res.description || '', res.title || '');
    }).then(function (p0) {
      var p = p0;
      if ((!p.title && !p.passage) || !(res.title || '').length) {
        setYtMsg('영상 설명글을 읽는 중…');
        return readerDesc(id).then(function (extra) {
          if (extra && (extra.description || extra.title)) {
            var p2 = window.JUBO_YT.parseDesc(extra.description || '', res.title || extra.title || '');
            if (!p.title && p2.title) p.title = p2.title;
            if (!p.passage && p2.passage) p.passage = p2.passage;
            if (!p.preacher && p2.preacher) p.preacher = p2.preacher;
            if (!res.title && extra.title) res.title = extra.title;
          }
          return p;
        });
      }
      return p;
    }).then(function (p) {
      if (p.title) { d.sermon.title = p.title; got.push('제목'); }
      if (p.passage) { d.sermon.passage = p.passage; got.push('본문'); }
      if (p.preacher) { d.sermon.preacher = p.preacher; got.push('설교자'); }
      info = got.length ? '영상 정보로 ' + got.join('·') + '을 채웠습니다. ' : '';

      if (res.ok && res.text && res.text.length >= 40) {
        setYtMsg(info + '자막 ' + res.text.length.toLocaleString() + '자를 받았습니다 · 요약을 만드는 중…');
        return applyManuscriptAndSummary(res.text, { segments: res.segments || [] });
      }

      if (!key) {
        var why = res.reason === 'NO_CAPTION' ? '이 영상에는 아직 자막이 없습니다.' : '유튜브가 서버에서 자막 내려받는 것을 막았습니다(봇 확인).';
        setYtMsg(info + why + ' 원고까지 자동으로 채우려면 아래 [Gemini API 키]에 무료 키를 한 번만 넣어 주세요(aistudio.google.com/apikey, 카드 등록 없이 무료). 급하면 휴대폰 유튜브 앱 → 영상 → ⋯ → [스크립트] → 전체 복사해 원고 칸에 붙여 넣고 [요약·나눔지 만들기]를 누르세요.', '#b4761f');
        admRender();
        toast(info ? (info + '원고는 자동으로 못 채웠습니다') : '원고를 자동으로 받아오지 못했습니다');
        return false;
      }

      setYtMsg(info + 'AI가 영상에서 설교를 받아쓰는 중… (1~2분 걸립니다)');
      return aiVideoTranscript(url, key).then(function (r) {
        if (!r.text || r.text.length < 40) throw new Error('영상에서 설교를 읽지 못했습니다');
        setYtMsg('받아쓴 원고 ' + r.text.length.toLocaleString() + '자 · 요약을 만드는 중…');
        return applyManuscriptAndSummary(r.text, { segments: r.segments || [] });
      }).catch(function (e) {
        setYtMsg(info + '받아쓰기에 실패했습니다: ' + ((e && e.message) || '알 수 없는 오류') +
          ' — 유튜브 앱 [스크립트]를 복사해 원고 칸에 붙여 넣어 주세요.', '#b4463b');
        admRender();
        return false;
      });
    });
  }

  /* ══════════════════════════════════════════════════════════════════
     주보 사진 → OCR → 주보 칸 자동 채우기 (무료 Tesseract.js)
     ══════════════════════════════════════════════════════════════════ */
  var TESS_CDN = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      if (document.querySelector('script[data-src="' + src + '"]')) return resolve(true);
      var el = document.createElement('script');
      el.src = src;
      el.async = true;
      el.setAttribute('data-src', src);
      el.onload = function () { resolve(true); };
      el.onerror = function () { reject(new Error('내려받지 못했습니다: ' + src)); };
      document.head.appendChild(el);
    });
  }
  function loadTesseract() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    return loadScript(TESS_CDN).then(function () {
      if (!window.Tesseract) throw new Error('OCR 프로그램을 불러오지 못했습니다 (인터넷 확인)');
      return window.Tesseract;
    });
  }

  /* 사진을 OCR에 알맞게 (회색 + 살짝 진하게 + 충분한 크기) */
  function prepForOcr(dataUrl) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        var w = img.width, h = img.height;
        var scale = Math.min(2, Math.max(1, 1600 / Math.max(1, w)));
        var c = document.createElement('canvas');
        c.width = Math.round(w * scale); c.height = Math.round(h * scale);
        var ctx = c.getContext('2d');
        ctx.filter = 'grayscale(1) contrast(1.2)';
        ctx.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.92));
      };
      img.onerror = function () { resolve(dataUrl); };
      img.src = dataUrl;
    });
  }

  function ocrOne(worker, dataUrl, onProgress) {
    return worker.recognize(dataUrl).then(function (res) {
      if (onProgress) onProgress(1);
      return (res && res.data && res.data.text) || '';
    });
  }

  /* Gemini Vision으로 주보 사진을 한 번에 읽기 (키가 있을 때만) */
  function aiReadPhotos() {
    var d = state.draft;
    if (!d) return Promise.resolve(false);
    var photos = (d.photos || []).filter(function (p) { return /^data:image\//.test(String(p)); });
    if (!photos.length) { toast('먼저 주보 사진을 넣어 주세요'); return Promise.resolve(false); }
    var key = (jget('djubo.gem', '') || '').trim();
    if (!key) {
      toast('Gemini API 키를 [설교] 탭에 넣어 주세요 (무료)');
      return Promise.resolve(false);
    }
    var msgEl = $('#ocrMsg');
    function say(t, c) { if (msgEl) { msgEl.textContent = t; msgEl.style.color = c || '#6f7686'; } }
    say('AI가 주보 사진을 읽는 중… (10~40초)');

    var parts = [{ text:
      '너는 한국 교회 주보 사진을 읽어 정리하는 도우미다. 아래 사진들은 한 주보의 여러 장이다.\n' +
      '읽은 내용을 다음 JSON 하나로만 답하라(모르는 값은 빈 문자열/빈 배열).\n' +
      '{"date":"YYYY-MM-DD","season":"대림절 제2주","sermon":{"title":"","passage":"책 30:19-20, 책 4:1-6","preacher":""},' +
      '"worship":{"rows":[{"label":"인도","v1":"","v2":""},{"label":"송영기도","common":""}]},' +
      '"midweek":{"rows":[{"label":"찬송","wed":""}],"dawnRows":[{"label":"12.7 (월)","text":"사 46:1-13"}]},' +
      '"schedule":{"rows":[{"date":"12월 12일 (토)","what":"세례입교 문답"}],"quote":"","quoteNote":"","note":""},' +
      '"news":[{"no":"①","title":"예배","items":["..."]}],' +
      '"members":{"rows":[{"label":"기도","v":["","",""]}]},' +
      '"nextSermon":{"date":"12/13","passage":"누가복음 1:46-55","title":"마리아의 노래"}}\n' +
      '규칙: ① 예배순서는 주보 표 그대로(1부= v1, 2부= v2, 한 칸이면 common). ② 교회소식은 ①②③ 묶음과 1. 2. 3. 항목 그대로. ' +
      '③ 성경 책 이름은 줄임말이면 정식 이름으로(신→신명기, 엡→에베소서). ④ **헌금자 명단(향기로운 예물·십일조·감사헌금 등에 적힌 성도 이름)은 절대 넣지 말 것**. ⑤ 사진이 흐려 확실치 않으면 넣지 말 것.'
    }];
    photos.slice(0, 6).forEach(function (p) {
      var m = String(p).match(/^data:(image\/[a-z+]+);base64,(.*)$/);
      if (m) parts.push({ inline_data: { mime_type: m[1], data: m[2] } });
    });

    return geminiCall(key, {
      contents: [{ parts: parts }],
      generationConfig: { temperature: 0.1, responseMimeType: 'application/json', maxOutputTokens: 8192 }
    }).then(function (txt) {
      var json = String(txt || '').match(/\{[\s\S]*\}/);
      if (!json) throw new Error('AI 응답을 읽지 못했습니다');
      var j = JSON.parse(json[0]);
      var parsed = {
        date: j.date || '', dateLabel: '', dateLong: '', season: j.season || '',
        sermon: { title: (j.sermon && j.sermon.title) || '', passage: (j.sermon && j.sermon.passage) || '', preacher: (j.sermon && j.sermon.preacher) || '' },
        worship: { rows: (j.worship && j.worship.rows) || [] },
        midweek: { rows: (j.midweek && j.midweek.rows) || [], dawnRows: (j.midweek && j.midweek.dawnRows) || [] },
        schedule: j.schedule || { rows: [] },
        news: j.news || [],
        members: j.members || { rows: [] },
        nextSermon: j.nextSermon || null
      };
      if (parsed.date && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date)) {
        var d2 = window.JUBO_OCR ? null : null;
        var p2 = parsed.date.split('-');
        parsed.dateLabel = p2[0] + '. ' + Number(p2[1]) + '. ' + Number(p2[2]) + '.';
        var days = ['주일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];
        var dt = new Date(parsed.date + 'T09:00:00');
        parsed.dateLong = p2[0] + '년 ' + Number(p2[1]) + '월 ' + Number(p2[2]) + '일 ' + days[dt.getDay()];
      }
      /* 헌금자 명단 묶음이 섞여 들어오면 통째로 버리기 */
      var OFFER_T = /(향기로운\s*예물|십일조|감사\s*헌금|건축\s*헌금|선교\s*헌금|헌금자\s*명단)/;
      parsed.news = (parsed.news || []).filter(function (g) {
        return !OFFER_T.test((g.title || '') + ' ' + (g.items || []).join(' '));
      });
      var changed = applyParsedBulletin(parsed);
      state.ocr.report = { changed: changed, removed: 0, counts: { ai: 1 } };
      admRender();
      toast(changed.length ? ('AI가 ' + changed.join('·') + ' 칸을 채웠습니다') : 'AI가 읽은 내용을 칸으로 나누지 못했습니다');
      return true;
    }).catch(function (e) {
      say('AI 읽기에 실패했습니다: ' + ((e && e.message) || '알 수 없는 오류') + ' — 무료 OCR 결과를 그대로 쓰셔도 됩니다.', '#b4463b');
      return false;
    });
  }

  function runPhotoOcr(opt) {
    opt = opt || {};
    var d = state.draft;
    if (!d) return Promise.resolve(false);
    var photos = (d.photos || []).filter(Boolean);
    if (!photos.length) { toast('먼저 주보 사진을 넣어 주세요'); return Promise.resolve(false); }
    if (state.ocr.busy) return Promise.resolve(false);
    state.ocr.busy = true;
    var msgEl = $('#ocrMsg');
    function say(t, color) { if (opt.silent) return; if (msgEl) { msgEl.textContent = t; msgEl.style.color = color || '#6f7686'; } }

    say('글자를 읽는 준비 중… (처음 한 번은 OCR 자료를 내려받습니다)');
    return loadTesseract().then(function (T) {
      return T.createWorker('kor+eng', 1, {
        logger: function (m) {
          if (m.status === 'recognizing text' && m.progress) say('사진에서 글자를 읽는 중… ' + Math.round(state.ocr.pageProgress * 100) + '%');
        }
      });
    }).then(function (worker) {
      var texts = [];
      var chain = Promise.resolve();
      photos.forEach(function (ph, i) {
        chain = chain.then(function () {
          state.ocr.pageProgress = i / photos.length;
          say('사진 ' + (i + 1) + '/' + photos.length + ' 읽는 중…');
          var key = String(ph).slice(0, 64) + ':' + String(ph).length;
          if (state.ocr.cache[key]) { texts.push(state.ocr.cache[key]); return null; }
          return prepForOcr(ph).then(function (prep) {
            return ocrOne(worker, prep, function () {
              state.ocr.pageProgress = (i + 0.6) / photos.length;
            });
          }).then(function (text) {
            state.ocr.cache[key] = text;
            var head = String(text).replace(/\s+/g, '').slice(0, 90);
            var dup = texts.some(function (t) {
              return t && head && String(t).replace(/\s+/g, '').slice(0, 90) === head;
            });
            if (!dup) texts.push(text);
          });
        });
      });
      return chain.then(function () {
        say('읽은 글을 주보 칸에 나누는 중…');
        return worker.terminate().then(function () { return texts; }).catch(function () { return texts; });
      });
    }).then(function (texts) {
      var parsed = window.JUBO_OCR.parse(texts);
      state.ocr.raw = parsed.raw;
      var changed = applyParsedBulletin(parsed);
      state.ocr.report = { changed: changed, removed: parsed.offeringLinesRemoved, counts: parsed.counts };
      state.ocr.busy = false;
      admRender();
      var r = state.ocr.report;
      toast(changed.length ? (changed.join('·') + ' 칸을 채웠습니다' + (r.removed ? ' · 헌금 명단 ' + r.removed + '줄 제외' : ''))
        : '읽은 내용을 주보 칸으로 나누지 못했습니다 · 아래 읽은 글을 확인해 주세요');
      return true;
    }).catch(function (e) {
      state.ocr.busy = false;
      say((e && e.message) || '사진을 읽지 못했습니다', '#b4463b');
      admRender();
      return false;
    });
  }

  /* 읽은 내용을 초안(draft)에 반영 — 저장 전이라 되돌릴 수 있습니다 */
  function applyParsedBulletin(p) {
    var d = state.draft;
    var changed = [];
    if (!d || !p) return changed;

    if (p.date) { d.date = p.date; d.dateLabel = p.dateLabel || d.dateLabel; d.dateLong = p.dateLong || d.dateLong; d.id = p.date; changed.push('날짜'); }
    if (p.season) { d.season = p.season; changed.push('절기'); }
    if (p.sermon.title) { d.sermon.title = p.sermon.title; changed.push('설교 제목'); }
    if (p.sermon.passage) { d.sermon.passage = p.sermon.passage; changed.push('본문'); }

    if (p.worship.rows.length) {
      p.worship.rows.forEach(function (row) {
        var hit = (d.worship.rows || []).filter(function (r) { return r.label === row.label; })[0];
        if (hit) {
          if (row.common != null) { hit.common = row.common; delete hit.v1; delete hit.v2; }
          else { hit.v1 = row.v1; hit.v2 = row.v2; delete hit.common; }
        } else {
          d.worship.rows.push(row);
        }
      });
      changed.push('예배순서 ' + p.worship.rows.length + '줄');
    }
    if (p.midweek.rows.length) {
      p.midweek.rows.forEach(function (row) {
        var hit = (d.midweek.rows || []).filter(function (r) { return r.label === row.label; })[0];
        if (hit) hit.wed = row.wed;
        else d.midweek.rows.push({ label: row.label, wed: row.wed, dawn: '' });
      });
      changed.push('수요기도회 ' + p.midweek.rows.length + '줄');
    }
    if (p.midweek.dawnRows.length) { d.midweek.dawnRows = p.midweek.dawnRows; changed.push('새벽기도회 ' + p.midweek.dawnRows.length + '일'); }
    if (p.schedule.rows.length) {
      var seen = {};
      d.schedule.rows = p.schedule.rows.filter(function (r) {
        var k = r.date + '|' + r.what;
        if (seen[k]) return false;
        seen[k] = 1; return true;
      });
      changed.push('일정 ' + d.schedule.rows.length + '개');
    }
    if (p.schedule.quote) { d.schedule.quote = p.schedule.quote; changed.push('묵상 인용'); }
    if (p.schedule.quoteNote) d.schedule.quoteNote = p.schedule.quoteNote;
    if (p.schedule.note) d.schedule.note = p.schedule.note;
    if (p.news.length) {
      d.news = p.news;
      changed.push('소식 ' + p.news.reduce(function (n, g) { return n + g.items.length; }, 0) + '항목');
    }
    if (p.members.rows.length) { d.members.rows = p.members.rows; changed.push('봉사위원'); }
    if (p.nextSermon && p.nextSermon.title) {
      d.nextSermon = { date: p.nextSermon.date || d.nextSermon.date, passage: p.nextSermon.passage || '', title: p.nextSermon.title };
      changed.push('다음 주 말씀');
    }
    return changed;
  }

  /* ─────────── 관리자 ─────────── */
  function adminSession() {
    var s = null;
    try { s = JSON.parse(sessionStorage.getItem(K_ADMIN) || 'null'); } catch (e) { s = null; }
    if (!s || !s.exp || s.exp < Date.now()) return null;
    return s;
  }
  function openGate() {
    var s = adminSession();
    if (s) return openAdmin(s);
    $('#gateWrap').hidden = false;
    $('#gateMsg').textContent = '';
    setTimeout(function () { $('#gateId').focus(); }, 60);
  }
  function closeGate() { $('#gateWrap').hidden = true; $('#gatePw').value = ''; $('#gateMsg').textContent = ''; }

  function adminLogin(id, pw) {
    var ctl = window.AbortController ? new AbortController() : null;
    var tm = setTimeout(function () { if (ctl) ctl.abort(); }, 20000);
    return fetch(LEDGER_URL, {
      method: 'POST', cache: 'no-store', redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'login', id: id, pw: pw }),
      signal: ctl ? ctl.signal : undefined
    }).then(function (r) { return r.json(); }).then(function (j) {
      clearTimeout(tm);
      return j || { ok: false };
    }).catch(function (e) { clearTimeout(tm); return { ok: false, message: '서버에 연결하지 못했습니다' }; });
  }

  function openAdmin(sess) {
    state.admin = sess;
    closeGate();
    state.draft = clone(bulletin());
    state.admPane = 'basic';
    $('#adminWrap').hidden = false;
    $('#adminWho').textContent = sess.id + ' · 관리자';
    document.body.style.overflow = 'hidden';
    $$('#adminTabs .atab').forEach(function (b) {
      b.classList.toggle('on', b.dataset.pane === state.admPane);
    });
    admRender();
  }
  function closeAdmin() {
    $('#adminWrap').hidden = true;
    document.body.style.overflow = '';
    state.draft = null;
  }

  function admCollect() {
    var root = $('#adminBody'), d = state.draft;
    if (!root || !d) return;
    $$('[data-path]', root).forEach(function (el) {
      if (el.closest('[data-nocollect]')) return;
      var v = el.type === 'checkbox' ? el.checked : el.value;
      if (el.dataset.list === '1') v = String(v).split(/\n/).map(function (s) { return s.trim(); }).filter(function (s) { return s !== ''; });
      else if (el.dataset.list === 'para') v = String(v).split(/\n\s*\n/).map(function (s) { return s.trim(); }).filter(function (s) { return s !== ''; });
      setPath(d, el.dataset.path, v);
    });
    /* 예배 순서 줄 — 공동 체크에 따라 칸을 옮깁니다 */
    $$('.wrow-edit', root).forEach(function (row, i) {
      var r = (d.worship.rows || [])[i];
      if (!r) return;
      r.label = row.querySelector('.wl').value;
      var common = row.querySelector('.wc').checked;
      var a = row.querySelector('.w1').value, b2 = row.querySelector('.w2').value;
      if (common) { r.common = a; delete r.v1; delete r.v2; }
      else { r.v1 = a; r.v2 = b2; delete r.common; }
    });
    $$('.mww-edit', root).forEach(function (row, i) {
      var r = (d.midweek.rows || [])[i];
      if (!r) return;
      r.label = row.querySelector('.wl').value;
      r.wed = row.querySelector('.w1').value;
    });
    $$('.serve-edit', root).forEach(function (row, i) {
      var r = (d.members.rows || [])[i];
      if (!r) return;
      r.label = row.querySelector('.sl').value;
      r.v = $$('.sv', row).map(function (x) { return x.value; });
    });
  }

  function admRender() {
    var pane = state.admPane, d = state.draft;
    var body = $('#adminBody');
    if (!d) return;
    $$('#adminTabs .atab').forEach(function (b) { b.classList.toggle('on', b.dataset.pane === pane); });
    var h = '';

    if (pane === 'basic') {
      h += '<div class="abox"><h4>주보 기본 정보</h4>' +
        '<div class="grid2"><label class="fld"><span>날짜</span><input type="date" data-path="date" value="' + esc(d.date) + '"></label>' +
        '<label class="fld"><span>절기</span><input type="text" data-path="season" value="' + esc(d.season) + '"></label></div>' +
        '<div class="grid2"><label class="fld"><span>표시 날짜</span><input type="text" data-path="dateLabel" value="' + esc(d.dateLabel) + '"></label>' +
        '<label class="fld"><span>긴 날짜</span><input type="text" data-path="dateLong" value="' + esc(d.dateLong) + '"></label></div>' +
        '<label class="fld"><span>표지 한 줄</span><input type="text" data-path="coverLine" value="' + esc(d.coverLine) + '"></label>' +
        '</div>';
      h += '<div class="abox"><h4>이번 주 설교</h4>' +
        '<label class="fld"><span>설교 제목</span><input type="text" data-path="sermon.title" value="' + esc(d.sermon.title) + '"></label>' +
        '<div class="grid2"><label class="fld"><span>본문</span><input type="text" data-path="sermon.passage" value="' + esc(d.sermon.passage) + '"></label>' +
        '<label class="fld"><span>설교자</span><input type="text" data-path="sermon.preacher" value="' + esc(d.sermon.preacher) + '"></label></div>' +
        '<label class="fld"><span>설교 영상(유튜브) 주소 — 넣으면 원고·요약·숏츠까지 자동으로 채웁니다</span><input type="url" data-path="sermon.video" value="' + esc(d.sermon.video || '') + '" placeholder="https://youtu.be/..."></label>' +
        '<button class="btn dark wide" id="ytFill1" type="button" style="margin-top:8px">🎬 유튜브에서 원고·요약 자동 채우기</button>' +
        '<div class="msg" id="ytMsg" style="color:' + (state.yt.color || '#6f7686') + '">' + esc(state.yt.msg || '') + '</div>' +
        '<p class="hint" style="margin-top:4px">한 번 누르면 ① 영상 설명글에서 제목·본문·설교자를 읽고 ② 자막(또는 AI 받아쓰기)으로 원고를 채우고 ③ 요약·포인트·나눔·기도문과 숏츠 문구까지 만듭니다.</p>' +
        '</div>';
      h += '<div class="abox"><h4>다음 주 말씀</h4><div class="grid2">' +
        '<label class="fld"><span>날짜</span><input type="text" data-path="nextSermon.date" value="' + esc(d.nextSermon.date) + '"></label>' +
        '<label class="fld"><span>본문</span><input type="text" data-path="nextSermon.passage" value="' + esc(d.nextSermon.passage) + '"></label></div>' +
        '<label class="fld"><span>제목</span><input type="text" data-path="nextSermon.title" value="' + esc(d.nextSermon.title) + '"></label></div>';
      h += '<div class="abox"><h4>새 주보</h4><p class="hint">새 주보를 만들면 지금 주보는 [지난 주보]에 그대로 남습니다.</p>' +
        '<button class="btn ghost wide" id="admNew" type="button">＋ 새 주보 만들기</button></div>';
    }

    if (pane === 'worship') {
      h += '<div class="abox"><h4>주일예배 <span class="pill">1·2부</span></h4><p class="hint">공동 항목은 왼쪽 칸에 적고 [공동]을 체크하세요.</p>';
      h += (d.worship.rows || []).map(function (r, i) {
        return '<div class="wrow-edit" data-i="' + i + '">' +
          '<div class="wr-top"><input class="wl" type="text" value="' + esc(r.label) + '" placeholder="항목">' +
          '<label class="chk"><input class="wc" type="checkbox"' + (r.common != null ? ' checked' : '') + '> 공동</label>' +
          '<button class="rm" type="button" data-delrow="' + i + '">✕</button></div>' +
          '<div class="wr-bot' + (r.common != null ? ' solo' : '') + '"><input class="w1" type="text" value="' + esc(r.common != null ? r.common : r.v1 || '') + '" placeholder="1부">' +
          '<input class="w2" type="text" value="' + esc(r.v2 || '') + '" placeholder="2부"' + (r.common != null ? ' style="display:none"' : '') + '></div></div>';
      }).join('');
      h += '<button class="aadd" type="button" data-addrow="worship">＋ 항목 추가</button></div>';

      h += '<div class="abox"><h4>수요기도회</h4>' +
        (d.midweek.rows || []).map(function (r, i) {
          return '<div class="mww-edit arow2"><input class="wl" type="text" value="' + esc(r.label) + '">' +
            '<input class="w1" type="text" value="' + esc(r.wed || '') + '">' +
            '<button class="rm" type="button" data-delrow="midweek:' + i + '">✕</button></div>';
        }).join('') + '<button class="aadd" type="button" data-addrow="midweek">＋ 항목 추가</button></div>';

      h += '<div class="abox"><h4>새벽기도회 본문</h4>' +
        (d.midweek.dawnRows || []).map(function (r, i) {
          return '<div class="arow"><input type="text" data-path="midweek.dawnRows.' + i + '.label" value="' + esc(r.label) + '">' +
            '<input type="text" data-path="midweek.dawnRows.' + i + '.text" value="' + esc(r.text) + '">' +
            '<button class="rm" type="button" data-delrow="dawn:' + i + '">✕</button></div>';
        }).join('') + '<button class="aadd" type="button" data-addrow="dawn">＋ 줄 추가</button></div>';
    }

    if (pane === 'schedule') {
      h += '<div class="abox"><h4>12월 일정</h4>' +
        '<label class="fld"><span>제목</span><input type="text" data-path="schedule.title" value="' + esc(d.schedule.title) + '"></label>' +
        (d.schedule.rows || []).map(function (r, i) {
          return '<div class="arow"><input type="text" data-path="schedule.rows.' + i + '.date" value="' + esc(r.date) + '">' +
            '<input type="text" data-path="schedule.rows.' + i + '.what" value="' + esc(r.what) + '">' +
            '<button class="rm" type="button" data-delrow="sched:' + i + '">✕</button></div>';
        }).join('') + '<button class="aadd" type="button" data-addrow="sched">＋ 일정 추가</button></div>' +
        '<div class="abox"><h4>묵상 글</h4>' +
        '<label class="fld"><span>위 문구</span><input type="text" data-path="schedule.note" value="' + esc(d.schedule.note) + '"></label>' +
        '<label class="fld"><span>인용</span><textarea data-path="schedule.quote">' + esc(d.schedule.quote) + '</textarea></label>' +
        '<label class="fld"><span>덧붙임</span><textarea data-path="schedule.quoteNote">' + esc(d.schedule.quoteNote) + '</textarea></label></div>';
    }

    if (pane === 'news') {
      h += '<div class="abox"><h4>교회소식</h4><p class="hint">줄 하나가 항목 하나입니다. ‘— ’ 뒤는 작은 설명으로 나옵니다.</p>';
      h += (d.news || []).map(function (g, i) {
        return '<div class="abox" style="background:#fbf8ef;box-shadow:none">' +
          '<div class="arow"><input type="text" data-path="news.' + i + '.no" value="' + esc(g.no) + '" style="max-width:64px">' +
          '<input type="text" data-path="news.' + i + '.title" value="' + esc(g.title) + '">' +
          '<button class="rm" type="button" data-delrow="news:' + i + '">✕</button></div>' +
          '<textarea data-path="news.' + i + '.items" data-list="1" rows="4">' + esc((g.items || []).join('\n')) + '</textarea></div>';
      }).join('');
      h += '<button class="aadd" type="button" data-addrow="news">＋ 소식 묶음 추가</button></div>';
    }

    if (pane === 'serve') {
      h += '<div class="abox"><h4>다음 주 봉사위원</h4>' +
        '<label class="fld"><span>제목</span><input type="text" data-path="members.title" value="' + esc(d.members.title) + '"></label>' +
        '<label class="fld"><span>날짜</span><input type="text" data-path="members.dateLabel" value="' + esc(d.members.dateLabel) + '"></label>' +
        (d.members.rows || []).map(function (r, i) {
          return '<div class="serve-edit arow" style="grid-template-columns:70px 1fr">' +
            '<input class="sl" type="text" value="' + esc(r.label) + '">' +
            '<div class="g">' + (r.v || ['', '', '']).map(function (v) {
              return '<input class="sv" type="text" value="' + esc(v) + '">';
            }).join('') + '</div></div>';
        }).join('') +
        '<p class="hint" style="margin-top:8px">칸 이름은 주보 편집(기본)에서 다루지 않고, 세 칸(1부·2부·수요) 순서대로 적습니다.</p></div>';
    }

    if (pane === 'info') {
      var ch = state.data.church;
      h += '<div class="abox"><h4>교회 안내</h4>' +
        '<div class="grid2"><label class="fld"><span>전화</span><input type="text" id="chTel" value="' + esc(ch.tel) + '"></label>' +
        '<label class="fld"><span>팩스</span><input type="text" id="chFax" value="' + esc(ch.fax) + '"></label></div>' +
        '<label class="fld"><span>주소</span><input type="text" id="chAddr" value="' + esc(ch.addr) + '"></label>' +
        '<label class="fld"><span>지도 검색어</span><input type="text" id="chMap" value="' + esc(ch.mapQuery) + '"></label>' +
        '<div class="grid2"><label class="fld"><span>은행</span><input type="text" id="chBank" value="' + esc(ch.account.bank) + '"></label>' +
        '<label class="fld"><span>계좌번호</span><input type="text" id="chAccount" value="' + esc(ch.account.number) + '"></label></div>' +
        '<label class="fld"><span>예금주</span><input type="text" id="chHolder" value="' + esc(ch.account.holder) + '"></label></div>';
      h += '<div class="abox"><h4>예배 시간</h4>' + (d.info.times || []).map(function (t, i) {
        return '<div class="arow"><input type="text" data-path="info.times.' + i + '.label" value="' + esc(t.label) + '">' +
          '<input type="text" data-path="info.times.' + i + '.time" value="' + esc(t.time) + '">' +
          '<button class="rm" type="button" data-delrow="time:' + i + '">✕</button></div>';
      }).join('') + '<button class="aadd" type="button" data-addrow="time">＋ 시간 추가</button></div>';
    }

    if (pane === 'photo') {
      h += '<div class="abox"><h4>주보 사진</h4><p class="hint">⚠️ 헌금자 명단(성도 이름)이 담긴 장은 올리지 마세요. 사진은 이 기기 저장 공간을 많이 씁니다 — 한 장에 200KB 안팎으로 줄여 넣습니다.</p>' +
        '<div class="thumbs">' + (d.photos || []).map(function (p, i) {
          return '<span class="thumb"><img src="' + esc(p) + '" alt="주보 사진 ' + (i + 1) + '">' +
            '<button class="rm" type="button" data-delphoto="' + i + '" style="position:absolute;right:4px;top:4px;background:#fff;border-radius:8px;padding:0 6px">✕</button>' +
            '<span>' + (i + 1) + '장</span></span>';
        }).join('') + '</div>' +
        '<label class="btn ghost wide" style="margin-top:10px;display:flex">📷 사진 넣기<input type="file" id="photoIn" accept="image/*" multiple hidden></label>' +
        '<label class="fld" style="margin-top:10px"><span>사진 설명</span><input type="text" data-path="photoNote" value="' + esc(d.photoNote || '') + '"></label>' +
        '<div class="ocr-box"><h4>🪄 주보 사진에서 내용 자동 채우기</h4>' +
        '<p class="hint" style="margin-top:2px">사진을 넣으면 바로 읽습니다. 날짜·절기·예배순서·수요/새벽·일정·소식·봉사·다음 주 말씀을 채우고, <b>헌금자 명단(성도 이름)은 넣지 않고 걸러 냅니다.</b></p>' +
        '<button class="btn dark wide" id="ocrRun" type="button">🪄 주보 이미지에서 내용 자동 채우기</button>' +
        '<button class="btn ghost wide" id="ocrAi" type="button" style="margin-top:6px">✨ AI로 더 정확히 읽기 (Gemini 키)</button>' +
        '<div class="msg" id="ocrMsg" style="color:#6f7686">' + esc(state.ocr.msg || '') + '</div>' +
        ocrReportHTML() +
        (state.ocr.raw ? '<button class="btn ghost wide" id="ocrRawToggle" type="button" style="margin-top:8px">📄 읽은 글 보기 / 접기</button>' +
          '<pre id="ocrRaw" class="ocr-raw" hidden>' + esc(state.ocr.raw) + '</pre>' : '') +
        '</div></div>';
    }

    if (pane === 'sermon') {
      if (d.sermon.manuscript) state.manuscript = d.sermon.manuscript;
      h += '<div class="abox"><h4>설교 원고로 요약·나눔지 만들기</h4>' +
        '<p class="hint">원고를 붙여 넣고 [요약·나눔지 만들기]를 누르면 이 기기에서 바로 만듭니다(무료). Gemini 키를 넣으면 더 자연스럽게 다듬습니다.</p>' +
        '<button class="btn dark wide" id="ytFill2" type="button" style="margin-bottom:8px">🎬 유튜브 설교에서 원고·요약 자동 채우기</button>' +
        (d.sermon.video ? '<p class="hint" style="margin:-2px 0 6px">영상 · <a href="' + esc(d.sermon.video) + '" target="_blank" rel="noopener">' + esc(d.sermon.video) + '</a></p>' : '') +
        '<div class="msg" id="ytMsg2" style="color:' + (state.yt.color || '#6f7686') + ';margin-bottom:6px">' + esc(state.yt.msg || '') + '</div>' +
        '<textarea id="manuscript" data-path="sermon.manuscript" rows="6" placeholder="설교 원고나 메모를 붙여 넣으세요">' + esc(d.sermon.manuscript || state.manuscript) + '</textarea>' +
        '<div class="grid2" style="margin-top:8px"><button class="btn primary" id="genLocal" type="button">🧩 요약·나눔지 만들기</button>' +
        '<button class="btn dark" id="genAi" type="button">✨ AI로 다듬기</button></div>' +
        '<p class="hint" style="margin-top:6px">키가 없으면? <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> 에서 무료로 받아 붙여 넣으세요 (카드 등록 없음).</p>' +
        '<label class="fld" style="margin-top:9px"><span>Gemini API 키 (선택 · 이 기기에만 저장)</span><input type="password" id="gemKey" value="' + esc(jget('djubo.gem', '') || '') + '" placeholder="AIza..."></label>' +
        '<div class="msg" id="genMsg" style="color:#6f7686"></div></div>' +
        '<div class="abox"><h4>설교 요약</h4><textarea data-path="sermon.summary" data-list="para" rows="6">' + esc((d.sermon.summary || []).join('\n\n')) + '</textarea>' +
        '<p class="hint">문단은 빈 줄 하나로 나눕니다.</p></div>' +
        '<div class="abox"><h4>핵심 3포인트</h4>' + (d.sermon.points || []).map(function (p, i) {
          return '<div class="arow"><input type="text" data-path="sermon.points.' + i + '.title" value="' + esc(p.title) + '">' +
            '<button class="rm" type="button" data-delrow="point:' + i + '">✕</button></div>' +
            '<textarea data-path="sermon.points.' + i + '.text" rows="2" style="margin-bottom:8px">' + esc(p.text) + '</textarea>';
        }).join('') + '</div>' +
        '<div class="abox"><h4>나눔 질문</h4><textarea data-path="sermon.questions" data-list="1" rows="6">' + esc((d.sermon.questions || []).join('\n')) + '</textarea>' +
        '<p class="hint">한 줄에 질문 하나입니다.</p></div>' +
        '<div class="abox"><h4>적용 기도문</h4><textarea data-path="sermon.prayer" rows="5">' + esc(d.sermon.prayer) + '</textarea></div>';
    }

    if (pane === 'sync') {
      h += '<div class="abox"><h4>구글 시트 동기화 <span class="pill ' + (state.data.syncUrl ? '' : 'warn') + '">' + (state.data.syncUrl ? '연결됨' : '아직 설정 안 함') + '</span></h4>' +
        '<p class="hint">여기에 주소를 넣으면, 이 기기에서 저장한 주보가 구글 시트(Apps Script)에 올라가고 모든 교인이 같은 주보를 봅니다. 설정하지 않아도 이 앱에 들어 있는 주보로 그대로 동작합니다.</p>' +
        '<label class="fld"><span>Apps Script 웹 앱 주소</span><input type="text" id="syncUrlIn" value="' + esc(state.data.syncUrl || '') + '" placeholder="https://script.google.com/macros/s/.../exec"></label>' +
        '<label class="fld"><span>공유 암호(올릴 때만 씀)</span><input type="text" id="syncKeyIn" value="' + esc(state.data.syncKey || '') + '" placeholder="아무 문자열이나 정하세요"></label>' +
        '<div class="row2"><button class="btn primary" id="syncPush" type="button">☁️ 시트에 올리기</button>' +
        '<button class="btn ghost" id="syncPull" type="button">⬇ 시트에서 받기</button></div>' +
        '<div class="msg" id="syncMsg" style="color:#6f7686"></div>' +
        '<p class="hint" style="margin-top:8px">준비물: 스프레드시트 → 확장 프로그램 → Apps Script 에 아래 코드를 붙여 넣고 [배포 → 웹 앱 → 액세스: 모든 사용자] 로 배포한 뒤, 그 주소를 위에 넣습니다.</p>' +
        '<button class="btn ghost wide" id="showCode" type="button">📄 Apps Script 코드 보기</button>' +
        '<pre id="codeBox" hidden style="margin-top:8px;background:#0f1828;color:#dfe6f2;padding:10px;border-radius:10px;font-size:10.5px;overflow:auto;max-height:260px"></pre></div>' +
        '<div class="abox"><h4>파일로 주고받기</h4><div class="row2">' +
        '<button class="btn ghost" id="expJson" type="button">⬇ JSON 내보내기</button>' +
        '<label class="btn ghost" style="display:flex">⬆ JSON 가져오기<input type="file" id="impJson" accept=".json,application/json" hidden></label></div>' +
        '<p class="hint" style="margin-top:8px">이 기기의 주보만 저장돼 있습니다. 다른 기기로 옮길 때 쓰세요.</p></div>' +
        '<div class="abox"><h4>그 밖에</h4><p class="hint">앱 버전 ' + APP_VERSION + ' · 저장된 주보 ' + state.data.bulletins.length + '개</p>' +
        '<button class="btn ghost wide" id="resetData" type="button">이 기기 편집 내용 비우기(내장 주보로)</button></div>';
    }

    body.innerHTML = h;
    bindAdminEvents(pane);
  }

  function ocrReportHTML() {
    var r = state.ocr.report;
    if (!r) return '';
    var rows = [];
    if (r.changed && r.changed.length) {
      rows.push('<div class="ocr-ok">✔ 채운 칸 · ' + esc(r.changed.join(' · ')) + '</div>');
    } else {
      rows.push('<div class="ocr-warn">읽은 내용을 칸으로 나누지 못했습니다 · [읽은 글 보기]로 확인해 주세요</div>');
    }
    if (r.removed) {
      rows.push('<div class="ocr-warn">🔒 헌금자 명단(성도 이름)으로 보이는 ' + r.removed + '줄은 어떤 칸에도 넣지 않고 지웠습니다</div>');
    }
    rows.push('<p class="hint" style="margin-top:6px">저장을 누르기 전까지는 이 화면 안에만 있습니다 · [예배]·[일정]·[소식] 탭에서 확인하고 고쳐 주세요.</p>');
    return '<div class="ocr-report">' + rows.join('') + '</div>';
  }

  function bindAdminEvents(pane) {
    var body = $('#adminBody');
    $$('[data-delrow]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        admCollect();
        var spec = String(b.dataset.delrow).split(':');
        var kind = spec[0], i = Number(spec[1]);
        if (kind === 'worship') state.draft.worship.rows.splice(i, 1);
        else if (kind === 'midweek') state.draft.midweek.rows.splice(i, 1);
        else if (kind === 'dawn') state.draft.midweek.dawnRows.splice(i, 1);
        else if (kind === 'sched') state.draft.schedule.rows.splice(i, 1);
        else if (kind === 'news') state.draft.news.splice(i, 1);
        else if (kind === 'time') state.draft.info.times.splice(i, 1);
        else if (kind === 'point') state.draft.sermon.points.splice(i, 1);
        admRender();
      });
    });
    $$('[data-addrow]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        admCollect();
        var k = b.dataset.addrow;
        if (k === 'worship') state.draft.worship.rows.push({ label: '새 항목', common: '' });
        if (k === 'midweek') state.draft.midweek.rows.push({ label: '항목', wed: '' });
        if (k === 'dawn') state.draft.midweek.dawnRows.push({ label: '', text: '' });
        if (k === 'sched') state.draft.schedule.rows.push({ date: '', what: '' });
        if (k === 'news') state.draft.news.push({ no: String(state.draft.news.length + 1), title: '새 소식', items: [''] });
        if (k === 'time') state.draft.info.times.push({ label: '', time: '' });
        admRender();
      });
    });
    $$('.wrow-edit .wc', body).forEach(function (box) {
      box.addEventListener('change', function () {
        var row = box.closest('.wrow-edit');
        var w2 = row.querySelector('.w2');
        if (w2) w2.style.display = box.checked ? 'none' : '';
        var bot = row.querySelector('.wr-bot');
        if (bot) bot.classList.toggle('solo', box.checked);
      });
    });
    var ph = $('#photoIn');
    if (ph) ph.addEventListener('change', function () {
      var files = Array.prototype.slice.call(ph.files || []);
      if (!files.length) return;
      var jobs = files.map(function (f) { return resizeImage(f, 1400, 0.75); });
      Promise.all(jobs).then(function (urls) {
        admCollect();
        state.draft.photos = (state.draft.photos || []).concat(urls);
        state.ocr.report = null;
        admRender();
        toast(urls.length + '장을 넣었습니다 · 내용을 자동으로 읽습니다');
        runPhotoOcr();
      }).catch(function () { toast('사진을 읽지 못했습니다'); });
    });
    var ob = $('#ocrRun');
    if (ob) ob.addEventListener('click', function () { admCollect(); runPhotoOcr(); });
    var oa = $('#ocrAi');
    if (oa) oa.addEventListener('click', function () { admCollect(); aiReadPhotos(); });
    var ot = $('#ocrRawToggle');
    if (ot) ot.addEventListener('click', function () {
      var box = $('#ocrRaw');
      if (box) box.hidden = !box.hidden;
    });
    $$('[data-delphoto]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        admCollect();
        state.draft.photos.splice(Number(b.dataset.delphoto), 1);
        admRender();
      });
    });
    var nb = $('#admNew');
    if (nb) nb.addEventListener('click', newBulletin);

    var yf1 = $('#ytFill1');
    if (yf1) yf1.addEventListener('click', function () { admCollect(); autoFromYoutube(); });

    if (pane === 'sermon') {
      var yf2 = $('#ytFill2');
      if (yf2) yf2.addEventListener('click', function () { admCollect(); autoFromYoutube(); });
      $('#manuscript').addEventListener('input', function (e) { state.manuscript = e.target.value; });
      $('#genLocal').addEventListener('click', function () {
        var txt = $('#manuscript').value.trim();
        state.manuscript = txt;
        if (txt.length < 40) return toast('설교 원고를 40자 이상 붙여 넣어 주세요');
        admCollect();
        var out = makeSermonLocal(txt, state.draft.sermon);
        applySermon(out);
        $('#genMsg').style.color = '#3f7a52';
        $('#genMsg').textContent = '요약·나눔지를 만들었습니다 · 아래에서 다듬으세요';
        admRender();
        $('#genMsg').style.color = '#3f7a52';
        $('#genMsg').textContent = '요약·나눔지를 만들었습니다 · 아래에서 다듬으세요';
      });
      $('#genAi').addEventListener('click', function () {
        var txt = $('#manuscript').value.trim();
        state.manuscript = txt;
        var key = $('#gemKey').value.trim();
        if (txt.length < 40) return toast('설교 원고를 40자 이상 붙여 넣어 주세요');
        if (!key) return toast('Gemini API 키를 넣어 주세요 (무료 발급 가능)');
        jset('djubo.gem', key);
        var msg = $('#genMsg');
        msg.style.color = '#6f7686';
        msg.textContent = 'AI가 다듬는 중…';
        aiSermon(txt, key, state.draft.sermon).then(function (out) {
          admCollect();
          applySermon(out);
          admRender();
          var m2 = $('#genMsg');
          m2.style.color = '#3f7a52';
          m2.textContent = 'AI 요약을 넣었습니다 · 아래에서 다듬으세요';
          document.getElementById('gemKey').value = key;
        }).catch(function (e) {
          var m2 = $('#genMsg');
          m2.style.color = '#b4463b';
          m2.textContent = (e && e.message) || 'AI 요청에 실패했습니다 (키·인터넷 확인)';
        });
      });
    }

    if (pane === 'sync') {
      $('#showCode').addEventListener('click', function () {
        var box = $('#codeBox');
        box.hidden = !box.hidden;
        if (!box.hidden && !box.textContent) {
          fetch('apps-script/Code.gs').then(function (r) { return r.text(); }).then(function (t) { box.textContent = t; })
            .catch(function () { box.textContent = '코드를 불러오지 못했습니다 · 저장소의 jubo/apps-script/Code.gs 를 보세요.'; });
        }
      });
      $('#syncPush').addEventListener('click', function () {
        admCollect();
        var url = $('#syncUrlIn').value.trim();
        var key = $('#syncKeyIn').value.trim();
        state.data.syncUrl = url; state.data.syncKey = key;
        jset(K_SYNC, { url: url, key: key });
        saveData();
        var msg = $('#syncMsg');
        if (!url) { msg.style.color = '#b4463b'; msg.textContent = 'Apps Script 주소를 넣어 주세요'; return; }
        msg.style.color = '#6f7686'; msg.textContent = '올리는 중…';
        syncPush(url, key).then(function () {
          msg.style.color = '#3f7a52'; msg.textContent = '구글 시트에 올렸습니다 · 이제 모든 교인이 같은 주보를 봅니다';
        }).catch(function (e) {
          msg.style.color = '#b4463b'; msg.textContent = (e && e.message) || '올리지 못했습니다';
        });
      });
      $('#syncPull').addEventListener('click', function () {
        var url = $('#syncUrlIn').value.trim();
        state.data.syncUrl = url;
        saveData();
        pullRemote(false);
      });
      $('#expJson').addEventListener('click', function () {
        admCollect();
        var blob = new Blob([JSON.stringify({ bulletins: [state.draft] }, null, 2)], { type: 'application/json' });
        download(blob, '덕신주보-' + (state.draft.date || 'data') + '.json');
      });
      $('#impJson').addEventListener('change', function (e) {
        var f = e.target.files && e.target.files[0];
        if (!f) return;
        var fr = new FileReader();
        fr.onload = function () {
          try {
            var j = JSON.parse(fr.result);
            var b = j.bulletins ? j.bulletins[0] : j;
            if (!b || !b.date) throw new Error('주보 형식이 아닙니다');
            if (!confirm('불러온 주보로 이번 주보를 바꿀까요?')) return;
            var idx = state.data.bulletins.findIndex(function (x) { return x.id === state.bid; });
            b.id = b.id || b.date;
            if (idx >= 0) state.data.bulletins[idx] = b; else state.data.bulletins.push(b);
            state.bid = b.id;
            saveData('가져왔습니다');
            state.draft = clone(bulletin());
            admRender();
            renderAll();
          } catch (err) { toast('가져오지 못했습니다 · ' + (err.message || '')); }
        };
        fr.readAsText(f);
      });
      $('#resetData').addEventListener('click', function () {
        if (!confirm('이 기기에 저장한 편집 내용을 지우고 내장 주보로 돌아갈까요?')) return;
        localStorage.removeItem(K_DATA);
        loadData(); renderAll(); closeAdmin();
        toast('내장 주보로 돌아왔습니다');
      });
    }
  }

  function resizeImage(file, maxW, q) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () {
        var img = new Image();
        img.onload = function () {
          var w = img.width, h = img.height;
          if (w > maxW) { h = Math.round(h * maxW / w); w = maxW; }
          var c = document.createElement('canvas');
          c.width = w; c.height = h;
          c.getContext('2d').drawImage(img, 0, 0, w, h);
          resolve(c.toDataURL('image/jpeg', q));
        };
        img.onerror = reject;
        img.src = fr.result;
      };
      fr.onerror = reject;
      fr.readAsDataURL(file);
    });
  }

  function newBulletin() {
    admCollect();
    var d = state.draft;
    var next = prompt('새 주보 날짜 (예: 2026-12-13)', '');
    if (!next) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(next)) return toast('날짜는 2026-12-13 처럼 넣어 주세요');
    if (state.data.bulletins.some(function (x) { return x.id === next; })) return toast('같은 날짜의 주보가 이미 있습니다');
    var nd = clone(d);
    nd.id = next; nd.date = next;
    var p = next.split('-');
    nd.dateLabel = p[0] + '. ' + Number(p[1]) + '. ' + Number(p[2]) + '.';
    var days = ['일', '월', '화', '수', '목', '금', '토'];
    var dt = new Date(next + 'T09:00:00');
    nd.dateLong = p[0] + '년 ' + Number(p[1]) + '월 ' + Number(p[2]) + '일 ' + days[dt.getDay()] + '일';
    nd.sermon.title = ''; nd.sermon.passage = ''; nd.sermon.summary = ['']; nd.sermon.questions = ['']; nd.sermon.prayer = '';
    nd.news = [{ no: '①', title: '예배', items: [''] }, { no: '②', title: '알림', items: [''] }];
    nd.schedule.rows = [];
    nd.members.rows = (nd.members.rows || []).map(function (r) { return { label: r.label, v: ['', '', ''] }; });
    nd.photos = [];
    state.data.bulletins.push(nd);
    saveData();
    state.bid = nd.id;
    state.draft = clone(nd);
    renderAll();
    admRender();
    toast('새 주보를 만들었습니다 · 내용을 채워 주세요');
  }

  /* ── 설교 요약(무료 규칙 기반) ─────────────────── */
  var STOP = ('그리고 그러나 그래서 그러면 것이 것을 하는 하시는 우리 여러 이는 은는 이가 을를 에서 에게 으로 로써 또한 하지만 있는 있으니 있습니 그가 저가 나는 너희 말씀 주님 예수 하나님 성경 오늘 이번 다시 모든 사람 때에 대한 통해 위해 이것 저것 그런 이런 어떤 더욱 정말 참으로').split(/\s+/);
  function makeSermonLocal(text, cur) {
    var clean = text.replace(/\s+/g, ' ').trim();
    var sents = clean.split(/(?<=[.!?。])\s+|(?<=다\.)\s*/).map(function (s) { return s.trim(); }).filter(function (s) { return s.length > 14; });
    if (sents.length < 3) sents = clean.split(/(?<=[.!?。])/).map(function (s) { return s.trim(); }).filter(Boolean);

    var freq = {};
    sents.join(' ').replace(/[^가-힣]/g, ' ').split(/\s+/).forEach(function (w) {
      if (w.length < 2 || STOP.indexOf(w) >= 0) return;
      freq[w] = (freq[w] || 0) + 1;
    });
    var keys = Object.keys(freq).sort(function (a, b) { return freq[b] - freq[a]; }).slice(0, 8);

    function score(s) { var n = 0; keys.forEach(function (k, i) { if (s.indexOf(k) >= 0) n += (9 - i); }); return n + Math.min(6, s.length / 40); }
    var ranked = sents.map(function (s, i) { return { s: s, i: i, v: score(s) }; }).sort(function (a, b) { return b.v - a.v; });

    var top = ranked.slice(0, Math.min(9, ranked.length)).sort(function (a, b) { return a.i - b.i; });
    var paras = [];
    var chunk = Math.ceil(top.length / 3);
    for (var i = 0; i < 3; i++) {
      var part = top.slice(i * chunk, (i + 1) * chunk).map(function (x) { return x.s; }).join(' ');
      if (part) paras.push(part);
    }
    if (!paras.length) paras = [clean.slice(0, 400)];

    var pts = ranked.slice(0, 3).map(function (x, i) {
      var kw = keys.find(function (k) { return x.s.indexOf(k) >= 0; }) || (cur.title || '말씀');
      return { title: kw + ' — ' + ['첫째', '둘째', '셋째'][i], text: x.s.length > 90 ? x.s.slice(0, 88) + '…' : x.s };
    });
    while (pts.length < 3) pts.push({ title: '말씀 붙들기', text: '' });

    var k0 = keys[0] || '은혜', k1 = keys[1] || '믿음', k2 = keys[2] || '사랑';
    var LQ = '\u201C', RQ = '\u201D';
    var qs = [
      '이번 말씀에서 말하는 ' + LQ + k0 + RQ + '은(는) 내 삶에서 어떤 모습으로 나타나고 있나요?',
      LQ + k1 + RQ + '을(를) 가로막는 것은 무엇이며, 이번 주에 어떻게 바꿀 수 있을까요?',
      LQ + k2 + RQ + '에 비추어 볼 때, 우리 구역이 함께 기도할 한 가지는 무엇인가요?',
      '들으신 말씀 중 마음에 남는 한 문장은 무엇이며, 왜 그 문장이었나요?',
      '이번 주 말씀을 삶의 자리(가정·일터·교회)에서 어떻게 적용할 수 있을까요?'
    ];
    var prayer = LQ + k0 + RQ + '을 붙들게 하시는 하나님, 이번 주 들은 말씀이 머리에서 그치지 않고 삶의 자리에서 열매 맺게 하소서. ' +
      LQ + k1 + RQ + '이 약해질 때 붙드시고, ' + LQ + k2 + RQ + '으로 공동체를 세우게 하소서. 예수님의 이름으로 기도합니다. 아멘.';

    return { summary: paras, points: pts, questions: qs, prayer: prayer };
  }

  function applySermon(out) {
    if (!out) return;
    if (out.summary && out.summary.length) state.draft.sermon.summary = out.summary;
    if (out.points && out.points.length) state.draft.sermon.points = out.points.slice(0, 3);
    if (out.questions && out.questions.length) state.draft.sermon.questions = out.questions;
    if (out.prayer) state.draft.sermon.prayer = out.prayer;
    /* 요약과 함께 숏츠 컷도 이번 설교에 맞게 다시 만듭니다 */
    state.shorts.cuts = cutsFromSermon(state.draft.sermon, bulletin());
  }

  /* 설교 요약 → 숏츠 3~5컷 (표지 + 핵심 3 + 초대) */
  function cutsFromSermon(s, b) {
    var pts = (s.points || []).slice(0, 3);
    var cuts = [{
      kind: 'cover', title: s.title || '이번 주 말씀',
      sub: (pts[0] && pts[0].title) ? pts[0].title : '이번 주 설교',
      passage: s.passage || ''
    }];
    pts.forEach(function (p, i) {
      cuts.push({
        label: '0' + (i + 1) + ' · ' + (p.title || '말씀'),
        title: p.title || '',
        sub: (p.text || '').slice(0, 60)
      });
    });
    cuts.push({ label: '초대', title: '말씀 앞에 함께 서요', sub: ((b && b.season) || '') + ' · ' + state.data.church.name });
    return cuts;
  }

  function aiSermon(text, key, cur) {
    var model = 'gemini-2.0-flash';
    var prompt = '너는 한국 교회의 설교 요약 도우미다. 아래 설교 원고를 읽고 교인 나눔용 요약을 JSON으로만 답하라.\n' +
      '형식: {"summary":["문단1","문단2","문단3"],"points":[{"title":"짧은제목","text":"한두 문장"}],"questions":["질문1","질문2","질문3","질문4","질문5"],"prayer":"한 문단 기도문"}\n' +
      '조건: 성경적 어조, 과장 없이 원고 내용만, 각 문단 2~4문장, 질문은 삶에 적용되는 것으로.\n' +
      '설교 제목: ' + (cur.title || '') + ' / 본문: ' + (cur.passage || '') + '\n원고:\n' + text.slice(0, 12000);
    return fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent?key=' + encodeURIComponent(key), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.6, responseMimeType: 'application/json' }
      })
    }).then(function (r) {
      if (!r.ok) throw new Error('AI 응답 오류 (' + r.status + ')');
      return r.json();
    }).then(function (j) {
      var t = j && j.candidates && j.candidates[0] && j.candidates[0].content &&
        j.candidates[0].content.parts && j.candidates[0].content.parts[0].text;
      if (!t) throw new Error('AI 응답이 비었습니다');
      var m = t.match(/\{[\s\S]*\}/);
      return JSON.parse(m ? m[0] : t);
    });
  }

  function syncPush(url, key) {
    return fetch(url, {
      method: 'POST', cache: 'no-store', redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'put', key: key,
        data: {
          church: state.data.church, verses: state.data.verses,
          /* 기기에서 고른 사진(data:)은 용량 때문에 올리지 않습니다 */
          bulletins: state.data.bulletins.map(function (b) {
            var c = clone(b);
            c.photos = (c.photos || []).filter(function (p) { return String(p).indexOf('data:') !== 0; });
            return c;
          }),
          updatedAt: Date.now()
        }
      })
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j || j.ok !== true) throw new Error((j && j.message) || '시트가 받지 않았습니다 (암호 확인)');
      return j;
    });
  }

  /* ─────────── 초기화 ─────────── */
  function init() {
    loadData();
    renderAll();

    /* ?evangelize=1 (또는 #evangelize=1) — 지인이 여는 전도 전용 화면 */
    var evOn = false, evId = '';
    try {
      var q = new URLSearchParams(location.search);
      evOn = q.get('evangelize') === '1';
      evId = q.get('id') || '';
    } catch (e) {}
    if (!evOn && /evangelize=1/.test(location.hash || '')) {
      evOn = true;
      var hm = String(location.hash || '').match(/id=([^&]+)/);
      if (hm) evId = decodeURIComponent(hm[1]);
    }
    if (evOn) {
      renderEvangelizePage(evId);
      if ('serviceWorker' in navigator) {
        window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
      }
      return;
    }

    var wantTab = '';
    try { wantTab = (new URLSearchParams(location.search).get('tab') || '').trim(); } catch (e) {}
    setTab(['bulletin', 'sermon', 'card'].indexOf(wantTab) >= 0 ? wantTab : 'bulletin');

    $$('.tabbar .tab').forEach(function (b) {
      b.addEventListener('click', function () { setTab(b.dataset.tab); });
    });
    $('#btnShare').addEventListener('click', openShare);
    if ($('#btnEv')) $('#btnEv').addEventListener('click', openEvangelize);
    $$('[data-close="ev"]').forEach(function (el) { el.addEventListener('click', closeEvangelize); });
    $('#btnAdmin').addEventListener('click', openGate);

    /* 공유 시트 */
    $$('[data-close="share"]').forEach(function (el) { el.addEventListener('click', closeShare); });
    $('#shLink').addEventListener('click', function () {
      copyText(shareUrl()).then(function (ok) { toast(ok ? '주보 링크를 복사했습니다' : '복사하지 못했습니다'); });
    });
    $('#shText').addEventListener('click', function () {
      copyText(kakaoText()).then(function (ok) { toast(ok ? '카톡에 붙여 넣을 문구를 복사했습니다' : '복사하지 못했습니다'); });
    });
    $('#shShare').addEventListener('click', function () {
      var txt = kakaoText();
      if (navigator.share) {
        navigator.share({ title: '덕신교회 주보', text: txt, url: shareUrl() }).catch(function () {});
      } else {
        copyText(txt).then(function (ok) { toast(ok ? '문구를 복사했습니다 · 카톡에 붙여 넣으세요' : '복사하지 못했습니다'); });
      }
    });
    $('#shCard').addEventListener('click', function () {
      var c = document.createElement('canvas');
      var b = bulletin(), s = b.sermon || {};
      window.SHORTS.drawCoverCard(c, {
        title: s.title, passage: s.passage, season: b.season,
        dateLong: b.dateLong, dateLabel: b.dateLabel, coverLine: b.coverLine
      });
      c.toBlob(function (blob) {
        if (!blob) return toast('그림을 만들지 못했습니다');
        var f = new File([blob], '덕신교회-주보-' + b.date + '.png', { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [f] })) {
          navigator.share({ files: [f], title: '덕신교회 주보' }).catch(function () {
            download(blob, '덕신교회-주보-' + b.date + '.png');
          });
        } else {
          download(blob, '덕신교회-주보-' + b.date + '.png');
          toast('표지 카드를 저장했습니다');
        }
      }, 'image/png');
    });

    /* 사진 보기 닫기 */
    $$('[data-close="photo"]').forEach(function (b) {
      b.addEventListener('click', function () {
        $('#photoWrap').hidden = true;
        document.body.style.overflow = '';
      });
    });

    /* 관리자 로그인 */
    $$('[data-close="gate"]').forEach(function (b) { b.addEventListener('click', closeGate); });
    $('#gateBtn').addEventListener('click', function () {
      var id = $('#gateId').value.trim().toLowerCase();
      var pw = $('#gatePw').value;
      var msg = $('#gateMsg');
      if (!id || !pw) { msg.textContent = '아이디와 비밀번호를 넣어 주세요'; return; }
      msg.style.color = '#6f7686';
      msg.textContent = '확인 중…';
      $('#gateBtn').disabled = true;
      adminLogin(id, pw).then(function (j) {
        $('#gateBtn').disabled = false;
        if (!j || j.ok !== true || !j.user) {
          msg.style.color = '#b4463b';
          msg.textContent = (j && j.message) || '아이디 또는 비밀번호가 맞지 않습니다';
          $('#gatePw').value = '';
          return;
        }
        if (j.user.role !== 'admin') {
          msg.style.color = '#b4463b';
          msg.textContent = '관리자 계정만 열 수 있습니다';
          return;
        }
        var sess = { id: j.user.id, name: j.user.name || j.user.id, token: j.token, exp: Date.now() + IDLE_MS };
        try { sessionStorage.setItem(K_ADMIN, JSON.stringify(sess)); } catch (e) {}
        msg.textContent = '';
        openAdmin(sess);
      });
    });
    $('#gatePw').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('#gateBtn').click(); });

    /* 관리자 화면 */
    $('#admClose').addEventListener('click', closeAdmin);
    $$('#adminTabs .atab').forEach(function (b) {
      b.addEventListener('click', function () {
        admCollect();
        state.admPane = b.dataset.pane;
        admRender();
      });
    });
    $('#admSave').addEventListener('click', function () {
      admCollect();
      var idx = state.data.bulletins.findIndex(function (x) { return x.id === state.bid; });
      var d = state.draft;
      var prevVideo = ((state.data.bulletins[idx] || {}).sermon || {}).video || '';
      var videoIsNew = !!(d.sermon.video && d.sermon.video !== prevVideo);
      d.id = d.date || d.id;
      if (idx >= 0) state.data.bulletins[idx] = d; else state.data.bulletins.push(d);
      state.bid = d.id;
      state.data.bulletins.sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
      /* 교회 안내는 state.data.church 로 옮깁니다 */
      saveData('저장했습니다');
      renderAll();
      admRender();
      if (videoIsNew && !d.sermon.manuscript) {
        toast('영상 주소를 등록했습니다 · 원고를 자동으로 받아오는 중…');
        setTab('sermon');
        autoFromYoutube({ askUrl: false });
      }
    });
    /* 안내 화면의 교회 정보는 저장할 때 state.data.church 로 */
    document.addEventListener('input', function (e) {
      var t = e.target;
      if (!t || !t.id) return;
      var ch = state.data.church;
      if (t.id === 'chTel') ch.tel = t.value;
      if (t.id === 'chFax') ch.fax = t.value;
      if (t.id === 'chAddr') ch.addr = t.value;
      if (t.id === 'chMap') ch.mapQuery = t.value;
      if (t.id === 'chBank') ch.account.bank = t.value;
      if (t.id === 'chAccount') ch.account.number = t.value;
      if (t.id === 'chHolder') ch.account.holder = t.value;
    });

    /* 30분 미사용 자동 잠금 */
    ['click', 'keydown', 'touchstart', 'scroll'].forEach(function (ev) {
      document.addEventListener(ev, function () { state.lastAct = Date.now(); }, true);
    });
    setInterval(function () {
      if (!state.admin) return;
      if (Date.now() - state.lastAct > IDLE_MS) {
        state.admin = null;
        try { sessionStorage.removeItem(K_ADMIN); } catch (e) {}
        if (!$('#adminWrap').hidden) closeAdmin();
        toast('30분 동안 사용하지 않아 관리자 화면을 잠갔습니다');
      }
    }, 30000);

    /* 숏츠 전체화면 닫기 */
    $$('[data-close="fs"]').forEach(function (b) {
      b.addEventListener('click', function () {
        $('#fsWrap').hidden = true;
        document.body.style.overflow = '';
      });
    });

    /* 밖에서 온 주보가 있으면 조용히 받아 옵니다 */
    if (state.data.syncUrl) pullRemote(true);

    /* 서비스 워커 */
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js').catch(function () {});
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
