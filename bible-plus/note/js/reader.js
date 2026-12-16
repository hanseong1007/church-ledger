/* ============================================================================
   reader.js — 성경 읽기 · 역본 비교 · 찾기 · 글자 크기(핀치 줌)
   ========================================================================== */
(function (g) {
  'use strict';
  var S = {
    book: 'GEN', ch: 1, ver: 'NKRV',
    compare: false, cmp: [], cross: false,     /* cross: 절별 교차 보기 */
    focus: null                                /* {v1,v2} 강조 */
  };
  var view = null;
  var sizeSave = null;

  function settings() { return App.settings(); }
  function readerSize() { return settings().readerSize || 19; }
  function setReaderSize(px) {
    var s = settings();
    s.readerSize = U.clamp(Math.round(px), 13, 46);
    App.saveSettings();
    document.documentElement.style.setProperty('--reader', s.readerSize + 'px');
  }

  function versionsForMenu() {
    var out = [{ id: 'NKRV', name: '개역개정' }, { id: 'NKT', name: '새한글' }];
    (App.userVersions() || []).forEach(function (v) { out.push({ id: v.id, name: v.abbr || v.name }); });
    return out;
  }
  function verName(id) {
    if (id === 'NKRV') return '개역개정';
    if (id === 'NKT') return '새한글';
    var m = (App.userVersions() || []).filter(function (v) { return v.id === id; })[0];
    return m ? (m.abbr || m.name) : id;
  }

  /* ── 본문 그리기 ────────────────────────────────────────────────────── */
  function hlClass(hl) { return hl ? ' hl' + hl : ''; }

  function verseHtml(t, n, m) {
    m = m || {};
    var cls = 'v' + (m.mark ? ' mark' : '') + hlClass(m.hl);
    var memo = (m.memo || '').trim() ? '<span class="memo">' + U.esc(m.memo) + '</span>' : '';
    var x = (g.Comment && g.Comment.hasVerse(S.book, S.ch, n)) ? g.Comment.verse(S.book, S.ch, n) : '';
    return '<div class="' + cls + '" id="v' + n + '" data-v="' + n + '">' +
      '<span class="vn">' + n + '</span>' + U.esc(t) + memo +
      (x ? '<button class="vxc" data-xv="' + n + '" title="이 절 해설">📖</button>' : '') +
      (x ? '<div class="vx" id="vx' + n + '" hidden><span class="vx-ic">📖</span>' + U.esc(x) + '</div>' : '') +
      '</div>';
  }

  function render() {
    var s = settings();
    var bk = U.bookById(S.book);
    view = U.$('#view');
    App.setTitle((bk ? bk.kr : '') + ' ' + S.ch);

    var vers = versionsForMenu();
    var verBtns = vers.slice(0, 4).map(function (v) {
      return '<button data-ver="' + v.id + '" class="' + (S.ver === v.id ? 'on' : '') + '">' + U.esc(v.name) + '</button>';
    }).join('');
    if (vers.length > 4) verBtns += '<button data-ver="__more">⋯</button>';

    var bar = '<div class="readbar">' +
      '<button class="ref-btn" id="btnRef">' + U.esc(bk.kr) + ' ' + S.ch + '<small>▾</small></button>' +
      '<div class="ver-sel">' + verBtns + '</div>' +
      '<span class="grow"></span>' +
      '<button class="icon-btn' + (S.compare ? ' on' : '') + '" id="btnCmp" title="역본 비교">⇄</button>' +
      '<button class="icon-btn" id="btnTheme" title="화면 테마">🎨</button>' +
      '<button class="icon-btn" id="btnA" title="글자 크기">A</button>' +
      '<button class="icon-btn" id="btnFind" title="찾기">🔍</button>' +
      '</div>';

    view.innerHTML = bar +
      (S.compare ? '<div class="cmp-wrap" id="cmpWrap"></div>' : '<div class="passage zoomable" id="passage"></div>') +
      '<div class="nav-foot"><button class="btn ghost" id="btnPrev">‹ 이전</button>' +
      '<button class="btn line" id="btnNote">✍️ 설교노트</button>' +
      '<button class="btn" id="btnNext">다음 ›</button></div>' +
      '<div class="fz-bar" id="fzBar" hidden>' +
      '<button class="btn sm ghost" id="fzMinus">A−</button>' +
      '<input type="range" id="fzRange" min="13" max="46" step="1" value="' + readerSize() + '">' +
      '<button class="btn sm ghost" id="fzPlus">A+</button>' +
      '<span class="small muted" id="fzVal">' + readerSize() + '</span>' +
      '</div>';

    wireBar();

    if (S.compare) renderCompare();
    else renderChapter();
    wireNav();
    App.scrollTop(0);
  }

  function wireBar() {
    U.$('#btnRef').onclick = pickBookChapter;
    U.$('#btnFind').onclick = function () { App.go('#/search'); };
    U.$('#btnTheme').onclick = themeSheet;
    U.$('#btnA').onclick = function () {
      var b = U.$('#fzBar'); b.hidden = !b.hidden;
    };
    U.$('#btnCmp').onclick = function () {
      if (!S.compare) {
        S.compare = true;
        if (S.cmp.length < 2) S.cmp = [S.ver, S.ver === 'NKRV' ? 'NKT' : 'NKRV'];
        if (S.cmp[0] === S.cmp[1]) S.cmp[1] = S.ver === 'NKRV' ? 'NKT' : 'NKRV';
      } else S.compare = false;
      render();
    };
    U.$$('.ver-sel button').forEach(function (b) {
      b.onclick = function () {
        var v = b.getAttribute('data-ver');
        if (v === '__more') { pickVersion(); return; }
        if (S.compare) { pickCompareVersion(v); return; }
        S.ver = v; App.saveSettings('ver', v); render();
      };
    });
    var rng = U.$('#fzRange');
    if (rng) {
      rng.oninput = function () { setReaderSize(+rng.value); U.$('#fzVal').textContent = rng.value; };
    }
    U.$('#fzMinus').onclick = function () { setReaderSize(readerSize() - 1); syncFz(); };
    U.$('#fzPlus').onclick = function () { setReaderSize(readerSize() + 1); syncFz(); };
  }
  function syncFz() {
    var r = U.$('#fzRange'); if (r) r.value = readerSize();
    var v = U.$('#fzVal'); if (v) v.textContent = readerSize();
  }

  /* ── 화면 테마 빠른 바꿈(종이·크림·다크·큰글씨) ──────────────────────── */
  var THEMES = [
    { id: 'cream', icon: '🍦', name: '크림', desc: '밝고 따뜻하게' },
    { id: 'sepia', icon: '📜', name: '종이', desc: '눈이 편한 미색' },
    { id: 'dark', icon: '🌙', name: '다크', desc: '밤에 읽기' },
    { id: 'light', icon: '☀️', name: '밝게', desc: '기본 흰 화면' }
  ];
  function themeSheet() {
    var s = settings();
    var big = readerSize() >= 26;
    var html = '<div class="hd"><h3>화면 테마</h3><button class="icon-btn" id="thClose">✕</button></div>' +
      THEMES.map(function (t) {
        return '<button class="opt' + (s.theme === t.id && !big ? ' on' : '') + '" data-t="' + t.id + '">' +
          '<i>' + t.icon + '</i><span><b>' + t.name + '</b>' +
          '<span class="tiny muted" style="display:block">' + t.desc + '</span></span></button>';
      }).join('') +
      '<div class="card" style="box-shadow:none;padding:10px 4px 0">' +
        '<div class="row"><b class="small grow">큰글씨</b>' +
        '<button class="chip' + (big ? ' on' : '') + '" id="thBig">' + (big ? '켜짐 · ' + readerSize() + 'px' : '켜기') + '</button></div>' +
        '<p class="tiny muted" style="margin:6px 0 0">글자를 크게 하고 줄 간격을 넓혀 읽습니다(26px).</p>' +
      '</div>';
    var b = U.sheet(html);
    U.$('#thClose', b).onclick = U.closeSheet;
    U.$$('[data-t]', b).forEach(function (el) {
      el.onclick = function () {
        App.saveSettings('theme', el.getAttribute('data-t'));
        if (big) setReaderSize(19);
        U.closeSheet(); render();
        U.toast('화면을 ' + (el.querySelector('b') ? el.querySelector('b').textContent : '') + '(으)로 바꿨습니다');
      };
    });
    U.$('#thBig', b).onclick = function () {
      setReaderSize(big ? 19 : 26);
      U.closeSheet(); render();
      U.toast(big ? '글자 크기를 되돌렸습니다' : '큰글씨로 바꿨습니다');
    };
  }

  function wireNav() {
    U.$('#btnPrev').onclick = function () { stepChapter(-1); };
    U.$('#btnNext').onclick = function () { stepChapter(1); };
    U.$('#btnNote').onclick = function () { Notes.newNote({ book: S.book, ch: S.ch, v1: S.focus ? S.focus.v1 : null, v2: S.focus ? S.focus.v2 : null }); };
    var el = U.$('#passage') || U.$('#cmpWrap');
    if (el) {
      pinch(el);
      swipe(el);
      if (U.$('#passage')) U.on(el, 'click', '.v', function (e, t) {
        var v = +t.getAttribute('data-v');
        verseSheet(v);
      });
    }
  }

  function stepChapter(d) {
    var bk = U.bookById(S.book);
    var ch = S.ch + d;
    if (ch < 1) {
      var i = U.bookIndex(S.book);
      if (i <= 0) { U.toast('첫 장입니다'); return; }
      var pb = BIBLE_BOOKS[i - 1];
      App.go('#/read/' + pb.id + '/' + pb.n);
      return;
    }
    if (ch > bk.n) {
      var j = U.bookIndex(S.book);
      if (j >= BIBLE_BOOKS.length - 1) { U.toast('마지막 장입니다'); return; }
      App.go('#/read/' + BIBLE_BOOKS[j + 1].id + '/1');
      return;
    }
    App.go('#/read/' + S.book + '/' + ch);
  }

  function renderChapter() {
    var p = U.$('#passage');
    p.innerHTML = '<div class="muted small">본문을 불러오는 중…</div>';
    var bk = U.bookById(S.book);
    Promise.all([Text.chapter(S.ver, S.book, S.ch), Marks.chapterMarks(S.book, S.ch)]).then(function (r) {
      var verses = r[0] || [], marks = r[1] || {};
      if (!verses.length) {
        p.innerHTML = '<div class="card"><b>' + U.esc(bk.kr) + ' ' + S.ch + '장</b>을 이 역본에서 열 수 없습니다.<br>' +
          '<span class="small muted">' + U.esc(verName(S.ver)) + '에 이 장이 없거나, 본문 열쇠를 받지 못했습니다.</span>' +
          '<button class="btn block mt14" id="fbVer">개역개정으로 열기</button></div>';
        var fb = U.$('#fbVer');
        if (fb) fb.onclick = function () {
          S.ver = 'NKRV'; App.saveSettings('ver', 'NKRV'); render();
        };
        return;
      }
      var html = (g.Study ? Study.bannerHtml(S.book, S.ch, verses, bk.kr) : '') +
        '<h2>' + U.esc(bk.kr) + ' ' + S.ch + '장 <small>' + U.esc(verName(S.ver)) + ' · ' + verses.length + '절</small></h2>' +
        '<div class="verses">' + verses.map(function (t, i) { return verseHtml(t, i + 1, marks[i + 1]); }).join('') + '</div>';
      p.innerHTML = html;
      if (g.Study) {
        Study.bannerWire(p, { book: S.book, ch: S.ch, bookName: bk.kr, verses: verses });
        U.$$('.vxc', p).forEach(function (btn) {
          btn.addEventListener('click', function (e) {
            e.stopPropagation();
            var n = btn.getAttribute('data-xv');
            var box = U.$('#vx' + n, p);
            if (!box) return;
            box.hidden = !box.hidden;
            btn.classList.toggle('on', !box.hidden);
          });
        });
      }
      if (S.focus) {
        var e = U.$('#v' + S.focus.v1, p);
        if (e) {
          e.classList.add('accent');
          e.scrollIntoView({ block: 'center' });
          setTimeout(function () { e.classList.remove('accent'); }, 2600);
        }
      }
    });
  }

  /* ── 비교 모드 ──────────────────────────────────────────────────────── */
  function renderCompare() {
    var w = U.$('#cmpWrap');
    var cmp = S.cmp.length ? S.cmp : [S.ver, S.ver === 'NKRV' ? 'NKT' : 'NKRV'];
    var vers = versionsForMenu();
    var head = '<div class="card" style="padding:10px">' +
      '<div class="row wrap" style="gap:6px">' +
      cmp.map(function (v, i) {
        return '<span class="chip on" data-cmp="' + i + '">' + U.esc(verName(v)) + ' ✕</span>';
      }).join('') +
      (cmp.length < 3 ? '<span class="chip" id="cmpAdd">+ 역본</span>' : '') +
      '<span class="grow"></span>' +
      '<span class="chip' + (S.cross ? ' on' : '') + '" id="cmpMode">' + (S.cross ? '절별 교차' : '나란히') + '</span>' +
      '</div></div>';
    w.innerHTML = head + '<div id="cmpBody"><div class="muted small">불러오는 중…</div></div>';

    U.$$('[data-cmp]', w).forEach(function (c) {
      c.onclick = function () {
        var i = +c.getAttribute('data-cmp');
        if (cmp.length <= 1) return;
        cmp.splice(i, 1); S.cmp = cmp; render();
      };
    });
    if (U.$('#cmpAdd', w)) U.$('#cmpAdd').onclick = function () {
      U.sheet('<h3>비교할 역본 더하기</h3>' + versionsForMenu().map(function (v) {
        return '<button class="opt" data-v="' + v.id + '"><i>📖</i>' + U.esc(v.name) + '</button>';
      }).join(''));
        U.$$('#sheetBody .opt').forEach(function (b) {
          b.onclick = function () {
            var v = b.getAttribute('data-v');
            if (cmp.indexOf(v) < 0 && cmp.length < 3) cmp.push(v);
            S.cmp = cmp; U.closeSheet(); render();
          };
        });
    };
    U.$('#cmpMode', w).onclick = function () { S.cross = !S.cross; render(); };

    Promise.all(cmp.map(function (v) { return Text.chapter(v, S.book, S.ch); })).then(function (all) {
      var body = U.$('#cmpBody');
      var maxLen = Math.max.apply(null, all.map(function (a) { return (a || []).length; }));
      if (!maxLen) { body.innerHTML = '<div class="card muted">이 장의 본문이 없습니다.</div>'; return; }
      var narrow = window.innerWidth < 760 || cmp.length > 2;
      if (S.cross || narrow) {
        var rows = [];
        for (var i = 0; i < maxLen; i++) {
          rows.push('<div class="cr"><div class="num">' + (i + 1) + '</div><div class="tx">' +
            all.map(function (a, k) {
              var t = (a || [])[i];
              return t ? '<div><b>' + U.esc(verName(cmp[k])) + '</b>' + U.esc(t) + '</div>' : '';
            }).join('') + '</div></div>');
        }
        body.innerHTML = '<div class="cross card" style="padding:6px 14px">' + rows.join('') + '</div>';
      } else {
        body.innerHTML = '<div class="cmp-grid ' + (cmp.length === 3 ? 'three' : 'two') + '">' +
          cmp.map(function (v, k) {
            return '<div class="cmp-col"><h4>' + U.esc(verName(v)) + ' · ' + U.bookById(S.book).kr + ' ' + S.ch + '</h4>' +
              (all[k] || []).map(function (t, i) {
                return '<div class="v"><span class="vn">' + (i + 1) + '</span>' + U.esc(t) + '</div>';
              }).join('') + '</div>';
          }).join('') + '</div>';
      }
    });
  }

  /* ── 절 메뉴 ────────────────────────────────────────────────────────── */
  function verseSheet(v) {
    Marks.get(S.book, S.ch, v).then(function (m) {
      m = m || {};
      var t = U.$('#v' + v);
      var txt = t ? t.textContent.replace(/^\d+/, '').trim() : '';
      var html = '<div class="hd"><h3>' + U.esc(U.bookById(S.book).kr) + ' ' + S.ch + ':' + v + '</h3>' +
        '<button class="icon-btn" id="shClose">✕</button></div>' +
        (g.Study ? Study.verseSheetHtml(S.book, S.ch, v) : '') +
        '<div class="verse-box" style="margin:0 0 10px">' + U.esc(txt) + '</div>' +
        '<div class="row wrap" style="gap:8px;margin-bottom:10px">' +
        [1, 2, 3, 4, 5].map(function (c) {
          return '<button class="swatch" data-hl="' + c + '" style="width:34px;height:34px;background:' +
            ['#ffe45a', '#8ce08c', '#ffafbe', '#96c8ff', '#cdaaff'][c - 1] + (m.hl === c ? ';outline:3px solid var(--brand)' : '') + '"></button>';
        }).join('') +
        (m.hl ? '<button class="chip" data-hl="0">지우기</button>' : '') +
        '</div>' +
        '<button class="opt" data-act="mark"><i>' + (m.mark ? '🔖' : '☆') + '</i>' + (m.mark ? '북마크 해제' : '북마크') + '</button>' +
        '<button class="opt" data-act="memo"><i>📝</i>구절 메모' + ((m.memo || '').trim() ? ' (있음)' : '') + '</button>' +
        '<button class="opt" data-act="copy"><i>📋</i>본문 복사</button>' +
        '<button class="opt" data-act="card"><i>🖼️</i>말씀 카드 만들기</button>' +
        '<button class="opt" data-act="note"><i>✍️</i>이 절로 설교노트 쓰기</button>' +
        '<button class="opt" data-act="compare"><i>⇄</i>다른 역본과 비교</button>';
      var b = U.sheet(html);
      U.$('#shClose', b).onclick = U.closeSheet;
      U.$$('[data-id]', b).forEach(function (el) {
        el.onclick = function () { Study.entrySheet(el.getAttribute('data-id')); };
      });
      U.$$('[data-hl]', b).forEach(function (el) {
        el.onclick = function () {
          var c = +el.getAttribute('data-hl');
          Marks.toggleHl(S.book, S.ch, v, c).then(function () {
            U.closeSheet(); render1(v);
          });
        };
      });
      U.$$('[data-act]', b).forEach(function (el) {
        el.onclick = function () {
          var a = el.getAttribute('data-act');
          U.closeSheet();
          if (a === 'mark') Marks.toggleBookmark(S.book, S.ch, v).then(function () { render1(v); });
          else if (a === 'memo') memoSheet(v, m.memo || '');
          else if (a === 'copy') copyText(txt);
          else if (a === 'card') Extras.verseCard({ book: S.book, ch: S.ch, v1: v, v2: v, text: txt, ver: S.ver });
          else if (a === 'note') Notes.newNote({ book: S.book, ch: S.ch, v1: v, v2: v });
          else if (a === 'compare') {
            S.compare = true; S.cmp = [S.ver, S.ver === 'NKRV' ? 'NKT' : 'NKRV']; render();
          }
        };
      });
    });
  }

  function render1(v) {
    /* 그 절만 다시 그린다(스크롤 유지) */
    var top = U.$('#view').scrollTop;
    if (S.compare) renderCompare();
    else renderChapter();
    setTimeout(function () { U.$('#view').scrollTop = top; var e = U.$('#v' + v); if (e) e.scrollIntoView({ block: 'center' }); }, 60);
  }

  function memoSheet(v, cur) {
    var b = U.sheet('<h3>' + U.esc(U.bookById(S.book).kr) + ' ' + S.ch + ':' + v + ' 메모</h3>' +
      '<textarea class="input" id="memoTx" rows="4" placeholder="이 구절에 남길 생각">' + U.esc(cur) + '</textarea>' +
      '<div class="row mt8"><button class="btn ghost grow" id="memoCancel">취소</button>' +
      '<button class="btn grow" id="memoSave">저장</button></div>');
    U.$('#memoTx', b).focus();
    U.$('#memoCancel', b).onclick = U.closeSheet;
    U.$('#memoSave', b).onclick = function () {
      var t = U.$('#memoTx', b).value;
      Marks.setMemo(S.book, S.ch, v, t).then(function () { U.closeSheet(); render1(v); U.toast('메모를 저장했습니다'); });
    };
  }

  function copyText(t) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(t).then(function () { U.toast('복사했습니다'); }, fallback);
    } else fallback();
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = t; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); U.toast('복사했습니다'); } catch (e) { U.toast('복사할 수 없습니다'); }
      document.body.removeChild(ta);
    }
  }

  /* ── 책·장 고르기 ───────────────────────────────────────────────────── */
  function pickBookChapter() {
    var html = '<div class="hd"><h3>책 · 장 고르기</h3><button class="icon-btn" id="pbClose">✕</button></div>' +
      '<div class="row" style="gap:6px;margin-bottom:8px">' +
      '<input class="input" id="pbJump" placeholder="요 3:16 처럼 쳐도 됩니다">' +
      '<button class="btn sm" id="pbGo">이동</button></div>' +
      '<div class="chips" id="pbTabs"><span class="chip on" data-ot="all">전체</span>' +
      '<span class="chip" data-ot="ot">구약</span><span class="chip" data-ot="nt">신약</span></div>' +
      '<div id="pbBooks" style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px"></div>';
    var b = U.sheet(html);
    U.$('#pbClose', b).onclick = U.closeSheet;
    function drawBooks(filter) {
      var list = BIBLE_BOOKS.filter(function (x) {
        return filter === 'all' || (filter === 'ot' ? x.ot : !x.ot);
      });
      U.$('#pbBooks', b).innerHTML = list.map(function (x) {
        return '<button class="chip" data-b="' + x.id + '" style="justify-content:center;padding:9px 4px;font-size:13px">' + U.esc(x.kr) + '</button>';
      }).join('');
      U.$$('#pbBooks [data-b]', b).forEach(function (el) {
        el.onclick = function () { drawChapters(el.getAttribute('data-b')); };
      });
    }
    function drawChapters(bookId) {
      var bk = U.bookById(bookId);
      var html = '<div class="hd"><h3>' + U.esc(bk.kr) + '</h3><button class="icon-btn" id="pbBack">‹</button></div>' +
        '<div style="display:grid;grid-template-columns:repeat(5,1fr);gap:6px">' +
        Array.from({ length: bk.n }, function (_, i) {
          return '<button class="chip" data-c="' + (i + 1) + '" style="justify-content:center;padding:10px 0">' + (i + 1) + '</button>';
        }).join('') + '</div>';
      var body = U.$('#sheetBody');
      body.innerHTML = html;
      U.$('#pbBack', body).onclick = function () { U.sheet(html0()); };
      U.$$('[data-c]', body).forEach(function (el) {
        el.onclick = function () {
          var ch = +el.getAttribute('data-c');
          U.closeSheet(); App.go('#/read/' + bookId + '/' + ch);
        };
      });
    }
    function html0() { return html; }
    U.$$('#pbTabs .chip', b).forEach(function (c) {
      c.onclick = function () {
        U.$$('#pbTabs .chip', b).forEach(function (x) { x.classList.remove('on'); });
        c.classList.add('on'); drawBooks(c.getAttribute('data-ot'));
      };
    });
    U.$('#pbGo', b).onclick = function () {
      var r = U.parseRef(U.$('#pbJump', b).value);
      if (!r) { U.toast('"요 3:16" 처럼 적어 주세요'); return; }
      U.closeSheet(); App.go('#/read/' + r.book + '/' + r.ch, r.v1);
    };
    U.$('#pbJump', b).addEventListener('keydown', function (e) { if (e.key === 'Enter') U.$('#pbGo', b).click(); });
    drawBooks('all');
  }

  function pickVersion() {
    var b = U.sheet('<h3>역본 고르기</h3>' + versionsForMenu().map(function (v) {
      return '<button class="opt' + (S.ver === v.id ? ' on' : '') + '" data-v="' + v.id + '"><i>📖</i>' + U.esc(v.name) + '</button>';
    }).join(''));
    U.$$('.opt', b).forEach(function (el) {
      el.onclick = function () { S.ver = el.getAttribute('data-v'); App.saveSettings('ver', S.ver); U.closeSheet(); render(); };
    });
  }

  function pickCompareVersion(clicked) {
    var b = U.sheet('<h3>' + U.esc(verName(clicked)) + ' 을(를) 어느 자리에?</h3>' +
      S.cmp.map(function (v, i) {
        return '<button class="opt" data-i="' + i + '"><i>' + (i + 1) + '</i>' + U.esc(verName(v)) + ' 자리에 넣기</button>';
      }).join('') +
      '<button class="opt" data-i="add"><i>＋</i>한 칸 더 (최대 3개)</button>');
    U.$$('.opt', b).forEach(function (el) {
      el.onclick = function () {
        var i = el.getAttribute('data-i');
        if (i === 'add') { if (S.cmp.length < 3) S.cmp.push(clicked); }
        else { S.cmp[+i] = clicked; }
        U.closeSheet(); render();
      };
    });
  }

  /* ── 핀치 줌 ────────────────────────────────────────────────────────── */
  function pinch(el) {
    var startDist = 0, startSize = 0, active = false;
    var badge = null;
    function dist(t) {
      var dx = t[0].clientX - t[1].clientX, dy = t[0].clientY - t[1].clientY;
      return Math.sqrt(dx * dx + dy * dy);
    }
    function showBadge() {
      if (!badge) {
        badge = U.el('div', 'fz-badge');
        document.body.appendChild(badge);
      }
      badge.textContent = '글자 ' + readerSize() + 'px';
      badge.style.opacity = '1';
      clearTimeout(badge._t);
      badge._t = setTimeout(function () { badge.style.opacity = '0'; }, 900);
    }
    el.addEventListener('touchstart', function (e) {
      if (e.touches.length === 2) {
        active = true; startDist = dist(e.touches); startSize = readerSize();
      }
    }, { passive: true });
    el.addEventListener('touchmove', function (e) {
      if (!active || e.touches.length !== 2) return;
      var d = dist(e.touches);
      if (!startDist) return;
      var next = startSize * (d / startDist);
      setReaderSize(next);
      showBadge();
      if (e.cancelable) e.preventDefault();
    }, { passive: false });
    el.addEventListener('touchend', function (e) {
      if (active && e.touches.length < 2) {
        active = false;
        syncFz();
        if (App.onSizeChanged) App.onSizeChanged();
      }
    });
    el.addEventListener('wheel', function (e) {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setReaderSize(readerSize() - e.deltaY * 0.03);
      showBadge();
      syncFz();
    }, { passive: false });
  }

  /* 옆으로 밀어 장 넘기기 */
  function swipe(el) {
    var x0 = 0, y0 = 0, t0 = 0;
    el.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) return;
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now();
    }, { passive: true });
    el.addEventListener('touchend', function (e) {
      if (!e.changedTouches.length) return;
      var dx = e.changedTouches[0].clientX - x0;
      var dy = e.changedTouches[0].clientY - y0;
      if (Date.now() - t0 > 700) return;
      if (Math.abs(dx) > 70 && Math.abs(dy) < 50) stepChapter(dx < 0 ? 1 : -1);
    }, { passive: true });
  }

  function open(book, ch, focusV) {
    S.book = book || 'GEN';
    var bk = U.bookById(S.book) || BIBLE_BOOKS[0];
    S.ch = U.clamp(+ch || 1, 1, bk.n);
    S.focus = focusV ? { v1: focusV, v2: focusV } : null;
    var s = settings();
    if (s.ver) S.ver = s.ver;
    App.saveSettings('lastRef', S.book + '.' + S.ch);
    render();
  }

  /* ── 찾기 ───────────────────────────────────────────────────────────── */
  function searchView() {
    App.setTitle('본문 찾기');
    var s = settings();
    view = U.$('#view');
    var vers = versionsForMenu();
    view.innerHTML = '<div class="searchbox">' +
      '<input class="input" id="q" placeholder="낱말·구절 (예: 사랑, 태초에)" value="' + U.esc(App.searchQ || '') + '">' +
      '<button class="btn sm" id="go">찾기</button></div>' +
      '<div class="wrap" style="padding-top:0">' +
      '<div class="chips" id="fVer">' + vers.slice(0, 5).map(function (v) {
        return '<span class="chip' + (App.searchVer === v.id ? ' on' : '') + '" data-v="' + v.id + '">' + U.esc(v.name) + '</span>';
      }).join('') + '</div>' +
      '<div class="chips" id="fScope"><span class="chip on" data-s="all">전체</span><span class="chip" data-s="ot">구약</span>' +
      '<span class="chip" data-s="nt">신약</span></div>' +
      '<div class="list" id="resList"><div class="li muted small">낱말을 넣고 찾기를 누르세요.</div></div></div>';
    var qEl = U.$('#q');
    var go = function () {
      var q = qEl.value.trim();
      if (!q) return;
      App.searchQ = q;
      var ver = App.searchVer || 'NKRV';
      var scopeEl = U.$('#fScope .chip.on');
      var scope = { testament: scopeEl ? scopeEl.getAttribute('data-s') : 'all' };
      var list = U.$('#resList');
      list.innerHTML = '<div class="li muted small">찾는 중… <span id="pg">0 / 66권</span></div>';
      Text.search(ver, q, scope, function (i, n, hits) {
        var p = U.$('#pg');
        if (p) p.textContent = i + ' / ' + n + '권 · ' + hits + '군데';
      }).then(function (res) {
        if (!res.length) { list.innerHTML = '<div class="li muted">찾는 말이 없습니다.</div>'; return; }
        var words = q.split(/\s+/).filter(Boolean);
        list.innerHTML = '<div class="li muted small">' + res.length + '군데' + (res.length > 400 ? ' (앞 400군데)' : '') + '</div>' +
          res.slice(0, 400).map(function (r) {
            var t = U.esc(r.text);
            words.forEach(function (w) { t = t.replace(new RegExp(U.esc(w), 'g'), '<mark>' + U.esc(w) + '</mark>'); });
            return '<div class="res" data-b="' + r.book + '" data-c="' + r.ch + '" data-v="' + r.v + '">' +
              '<b>' + U.esc(U.bookById(r.book).kr) + ' ' + r.ch + ':' + r.v + '</b><p>' + t + '</p></div>';
          }).join('');
        U.$$('.res', list).forEach(function (el) {
          el.onclick = function () {
            App.go('#/read/' + el.getAttribute('data-b') + '/' + el.getAttribute('data-c'), +el.getAttribute('data-v'));
          };
        });
      });
    };
    U.$('#go').onclick = go;
    qEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
    U.$$('#fVer .chip').forEach(function (c) {
      c.onclick = function () {
        U.$$('#fVer .chip').forEach(function (x) { x.classList.remove('on'); });
        c.classList.add('on'); App.searchVer = c.getAttribute('data-v');
      };
    });
    U.$$('#fScope .chip').forEach(function (c) {
      c.onclick = function () {
        U.$$('#fScope .chip').forEach(function (x) { x.classList.remove('on'); });
        c.classList.add('on');
      };
    });
    if (App.searchQ) go();
  }

  g.Reader = {
    S: S, open: open, render: render, searchView: searchView,
    verName: verName, versionsForMenu: versionsForMenu,
    setSize: setReaderSize, size: readerSize, syncFz: syncFz
  };
})(window);
