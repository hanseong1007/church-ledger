/* ============================================================================
   notes.js — 설교노트 (날짜·본문 자동 불러오기·제목·설교자 + 펜 필기)
   필기는 벡터 스트로크로 저장한다(확대해도 선명, A4 인쇄·PNG·PDF 로 내보냄).
   ========================================================================== */
(function (g) {
  'use strict';
  var PW = 1000, PH = 1414;                 /* A4 비율의 논리 좌표 */
  var NOTES = null;
  var editor = null;                        /* 열려 있는 편집기 상태 */
  var undoStack = [], redoStack = [];

  var COLORS = ['#1b1b1b', '#c0392b', '#2b6cb0', '#2f855a', '#b7791f', '#805ad5', '#0987a0', '#8a8f98'];
  /* 키보드 모드에서 바로 넣는 설교 틀 */
  var INSERTS = {
    t1: '\n【제목】 ',
    t3: '\n· ',
    ex: '\n[예화] ',
    ap: '\n[적용] ',
    pg: '\n[기도제목] '
  };
  var PENS = [
    { id: 'pen', name: '만년필', icon: '🖋️' },
    { id: 'ball', name: '볼펜', icon: '🖊️' },
    { id: 'hl', name: '형광펜', icon: '🖍️' },
    { id: 'brush', name: '붓', icon: '🖌️' },
    { id: 'pencil', name: '연필', icon: '✏️' },
    { id: 'eraser', name: '획 지우개', icon: '🧽' },
    { id: 'pixel', name: '지우개', icon: '◻️' }
  ];

  function settings() { return App.settings(); }

  /* ── 저장소 ─────────────────────────────────────────────────────────── */
  function list() {
    if (NOTES) return Promise.resolve(NOTES);
    return DB.all('notes').then(function (arr) {
      arr = (arr || []).filter(function (n) { return n && !n.deleted; });
      arr.sort(function (a, b) { return (b.date || b.updatedAt || '').localeCompare(a.date || a.updatedAt || ''); });
      NOTES = arr;
      return NOTES;
    });
  }
  function refreshList() { NOTES = null; return list(); }

  function save(note) {
    note.updatedAt = new Date().toISOString();
    return DB.put('notes', note.id, note).then(function () {
      var small = {
        id: note.id, date: note.date, title: note.title, preacher: note.preacher,
        ref: note.ref, refText: note.refText, updatedAt: note.updatedAt, mode: note.mode,
        preview: (note.text || '').slice(0, 60), chars: (note.text || '').trim().length,
        pages: (note.pages || []).length,
        strokes: (note.pages || []).reduce(function (a, p) { return a + (p.strokes || []).length; }, 0)
      };
      Sync.save('note', note.id, note);       /* 서버에는 전체(암호화) */
      NOTES = null;
      return small;
    });
  }

  function remove(id) {
    return DB.del('notes', id).then(function () {
      Sync.save('note', id, null, true);
      DB.del('media', 'audio:' + id);
      NOTES = null;
    });
  }

  function applyRemote(docs) {
    var ps = docs.map(function (d) {
      if (d.deleted) return DB.del('notes', d.id);
      return DB.put('notes', d.id, d.doc);
    });
    return Promise.all(ps).then(function () { NOTES = null; });
  }

  /* ── 목록 화면 ──────────────────────────────────────────────────────── */
  function listView() {
    App.setTitle('설교노트');
    var v = U.$('#view');
    App.setActs('<button class="icon-btn" id="noteNew" title="새 노트">＋</button>' +
      '<button class="icon-btn" id="noteFind" title="찾기">🔍</button>');
    U.$('#noteNew').onclick = function () { newNote({}); };
    U.$('#noteFind').onclick = function () { findSheet(); };
    v.innerHTML = '<div class="wrap"><div class="searchbox" style="padding:0 0 10px">' +
      '<input class="input" id="nq" placeholder="제목·설교자·본문으로 찾기">' +
      '</div><div id="noteList"><div class="muted small">불러오는 중…</div></div></div>';

    list().then(function (arr) {
      drawList(arr);
    });
    U.$('#nq').addEventListener('input', U.debounce(function () {
      var q = U.$('#nq').value.trim();
      list().then(function (arr) {
        if (!q) return drawList(arr);
        var low = q.toLowerCase();
        drawList(arr.filter(function (n) {
          return ((n.title || '') + ' ' + (n.preacher || '') + ' ' + (n.refText || '') + ' ' + (n.text || '') + ' ' + (n.date || '')).toLowerCase().indexOf(low) >= 0;
        }));
      });
    }, 180));
  }

  function drawList(arr) {
    var box = U.$('#noteList');
    if (!box) return;
    if (!arr.length) {
      box.innerHTML = '<div class="card center"><div style="font-size:34px">✍️</div>' +
        '<b>아직 설교노트가 없습니다</b><p class="small muted">오른쪽 위 ＋ 로 새 노트를 시작하세요.<br>날짜와 본문, 설교자를 적으면 본문이 자동으로 들어옵니다.</p>' +
        '<button class="btn" id="emptyNew">새 설교노트</button></div>';
      var b = U.$('#emptyNew'); if (b) b.onclick = function () { newNote({}); };
      return;
    }
    var byMonth = {}, order = [];
    arr.forEach(function (n) {
      var m = (n.date || n.updatedAt || '').slice(0, 7);
      if (!byMonth[m]) { byMonth[m] = []; order.push(m); }
      byMonth[m].push(n);
    });
    box.innerHTML = order.map(function (m) {
      return '<div class="small muted" style="margin:14px 2px 6px;font-weight:700">' + m.replace('-', '년 ') + '월</div>' +
        '<div class="list">' + byMonth[m].map(function (n) {
          var pg = (n.pages || []).length, st = (n.pages || []).reduce(function (a, p) { return a + (p.strokes || []).length; }, 0);
          var chars = (n.text || '').trim().length;
          var parts = [];
          if (chars) parts.push('글 ' + chars.toLocaleString('ko-KR') + '자');
          if (st) parts.push('필기 ' + pg + '쪽 · 획 ' + st);
          var sum = parts.join(' · ') || (n.preview ? U.esc(n.preview) : '내용 없음');
          return '<div class="li note-card"' + (n.mode === 'keyboard' ? ' data-mode="keyboard"' : '') + ' data-id="' + n.id + '">' +
            '<div class="t"><b>' + U.esc(n.title || '(제목 없음)') + '</b>' +
            '<span>' + U.esc(U.fmtDate(n.date)) + (n.preacher ? ' · ' + U.esc(n.preacher) : '') +
            (n.refText ? ' · ' + U.esc(n.refText) : '') +
            (n.share && n.share.code ? ' · 🔗 공유 중' : '') + (n.audio ? ' · 🎙 녹음' : '') + '</span>' +
            '<span>' + sum + '</span></div>' +
            '<span class="muted">›</span></div>';
        }).join('') + '</div>';
    }).join('');
    U.$$('.note-card', box).forEach(function (el) {
      el.onclick = function () { openEditor(el.getAttribute('data-id')); };
    });
  }

  function findSheet() {
    U.sheet('<h3>설교노트 찾기</h3>' +
      '<div class="field"><label>낱말</label><input class="input" id="fq" placeholder="제목·설교자·본문·내용"></div>' +
      '<div class="field"><label>설교자</label><input class="input" id="fp" placeholder="예: 김목사"></div>' +
      '<button class="btn block mt8" id="fgo">찾기</button>');
    U.$('#fgo').onclick = function () {
      var q = U.$('#fq').value.trim().toLowerCase(), p = U.$('#fp').value.trim().toLowerCase();
      U.closeSheet();
      list().then(function (arr) {
        App.setTitle('설교노트 찾기');
        var res = arr.filter(function (n) {
          var hay = ((n.title || '') + ' ' + (n.refText || '') + ' ' + (n.text || '')).toLowerCase();
          return (!q || hay.indexOf(q) >= 0) && (!p || (n.preacher || '').toLowerCase().indexOf(p) >= 0);
        });
        U.$('#view').innerHTML = '<div class="wrap"><div class="row"><button class="linkbtn" id="back">‹ 설교노트</button>' +
          '<span class="grow"></span><span class="small muted">' + res.length + '개</span></div><div id="noteList"></div></div>';
        U.$('#back').onclick = listView;
        drawList(res);
      });
    };
  }

  /* ── 새 노트 ────────────────────────────────────────────────────────── */
  function newNote(pref) {
    var ref = null;
    if (pref && pref.book) ref = { book: pref.book, ch: pref.ch, v1: pref.v1 || null, v2: pref.v2 || null };
    var note = {
      id: U.uid('n_'), date: U.today(), title: '', preacher: '',
      ref: ref, refText: ref ? U.refText(ref) : '', version: Reader.S.ver || 'NKRV',
      verseText: '', text: '', pages: [newPage()],
      mode: settings().noteMode === 'keyboard' ? 'keyboard' : 'pen',
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    };
    openEditorDoc(note, true);
  }

  function newPage(bg) {
    return { bg: bg || settings().noteBg || 'line', strokes: [] };
  }

  function openEditor(id) {
    DB.get('notes', id).then(function (n) {
      if (!n) { U.toast('노트를 찾을 수 없습니다'); return; }
      openEditorDoc(n, false);
    });
  }

  /* ── 편집기 ─────────────────────────────────────────────────────────── */
  function openEditorDoc(note, isNew) {
    editor = {
      note: note, page: 0, tool: 'pen', color: COLORS[0], width: 2.4,
      penOnly: !!settings().penOnly, zoom: 1, dirty: isNew, pan: false,
      mode: note.mode === 'keyboard' ? 'keyboard' : 'pen',
      kbSize: +note.kbSize || +settings().noteKbSize || 17,
      inkHidden: false
    };
    undoStack = []; redoStack = [];
    var el = U.el('div', 'editor');
    el.innerHTML =
      '<div class="ed-top">' +
      '<button class="icon-btn" id="edClose" title="닫기">‹</button>' +
      '<input class="input" id="edTitle" placeholder="설교 제목" style="border:0;background:transparent;font-weight:700;font-size:16px;padding:6px" value="' + U.esc(note.title) + '">' +
      '<button class="icon-btn" id="edSave" title="저장">💾</button>' +
      '<button class="icon-btn" id="edMore" title="더보기">⋯</button>' +
      '</div>' +
      '<div class="ed-mode" id="edMode">' +
      '<button class="modebtn' + (editor.mode === 'pen' ? ' on' : '') + '" data-mode="pen">✏️ 펜</button>' +
      '<button class="modebtn' + (editor.mode === 'keyboard' ? ' on' : '') + '" data-mode="keyboard">⌨️ 키보드</button>' +
      '</div>' +
      '<div class="ed-sermon" id="edSermon">' +
      '<button class="sbtn" id="sRec">🎙️ 녹음·받아쓰기</button>' +
      '<button class="sbtn" id="sSum">✨ 핵심 정리</button>' +
      '<button class="sbtn" id="sShare">🔗 공유</button>' +
      '<button class="sbtn" id="sHand">✍️ 손글씨</button>' +
      '<span class="rec-badge" id="recBadge" hidden>● 녹음 0:00</span>' +
      '</div>' +
      '<div class="ed-scroll" id="edScroll">' +
      '<div class="rec-panel" id="recPanel" hidden></div>' +
      '<div class="sum-panel" id="sumPanel" hidden></div>' +
      '<div class="card">' +
      '<div class="note-meta">' +
      '<div><label class="tiny muted">날짜</label><input type="date" class="input" id="edDate" value="' + note.date + '"></div>' +
      '<div><label class="tiny muted">설교자</label><input class="input" id="edPreacher" placeholder="설교자" value="' + U.esc(note.preacher || '') + '"></div>' +
      '<div class="full"><label class="tiny muted">성경 본문 (예: 로마서 8:1-11)</label>' +
      '<div class="row"><input class="input" id="edRef" placeholder="요 3:16" value="' + U.esc(note.refText || '') + '">' +
      '<button class="btn sm ghost" id="edRefPick">고르기</button></div></div>' +
      '<div class="full"><label class="tiny muted">본문 역본</label>' +
      '<select class="input" id="edVer">' + Reader.versionsForMenu().map(function (v) {
        return '<option value="' + v.id + '"' + (note.version === v.id ? ' selected' : '') + '>' + U.esc(v.name) + '</option>';
      }).join('') + '</select></div>' +
      '</div>' +
      '<div id="edVerse"></div>' +
      '</div>' +
      '<div class="kb-panel" id="kbPanel" hidden>' +
      '<div class="kb-head"><span class="ttl">⌨️ 키보드로 설교 필기</span>' +
      '<span class="grow"></span>' +
      '<button class="kb-mini" id="kbSizeDown" title="글자 작게">가−</button>' +
      '<button class="kb-mini" id="kbSizeUp" title="글자 크게">가＋</button>' +
      '<button class="kb-mini" id="kInk" title="펜 필기 보기/접기">필기 접기</button></div>' +
      '<textarea class="kb-text" id="kbText" placeholder="설교 내용을 키보드로 적으세요.&#10;아래 [제목] [대지] [적용] 단추를 누르면 틀이 바로 들어갑니다.">' + U.esc(note.text || '') + '</textarea>' +
      '<div class="kb-foot"><span class="tiny muted" id="kbCount">0자</span><span class="grow"></span>' +
      '<span class="tiny muted">저장은 자동입니다</span></div>' +
      '</div>' +
      /* 📝 설교 텍스트 노트 — 펜 모드에서도 받아쓰기한 글이 바로 보이도록 쪽 위에 둔다 */
      '<div class="card txt-note" id="edMemoCard">' +
      '<div class="txt-note-head"><span class="ttl">📝 설교 텍스트 노트</span>' +
      '<span class="tiny muted" id="edMemoCnt"></span><span class="grow"></span>' +
      '<button class="kb-mini" id="edMemoFold" title="텍스트 노트 접기/펼치기">접기</button></div>' +
      '<textarea class="textmemo" id="edText" placeholder="받아쓰기·키보드로 적은 글이 여기에 함께 담깁니다. 설교 요점·기도제목·적용점도 이 칸에 적으세요.">' + U.esc(note.text || '') + '</textarea>' +
      '<div class="tiny muted" id="edMemoHint">🎙 받아쓰기한 글은 ‘글 자동 입력’이 켜져 있으면 바로 이 칸에 들어옵니다.</div>' +
      '</div>' +
      '<div class="pages" id="edPages"></div>' +
      '<div class="page-foot" id="edPageFoot">' +
      '<button class="kb-mini" id="edPgPrev" title="이전 쪽으로">‹ 이전 쪽</button>' +
      '<span class="tiny muted" id="edPgNum">1 / 1</span>' +
      '<button class="kb-mini" id="edPgNext" title="다음 쪽으로">다음 쪽 ›</button>' +
      '</div>' +
      '<button class="add-page-big" id="edAddPageBig" title="새 필기 페이지를 더합니다">＋ 새 페이지 추가</button>' +
      '<div style="height:96px"></div>' +
      '</div>' +
      '<div class="ed-tools">' +
      '<div class="tool-row" id="rowPens">' +
      '<button class="tool" id="tUndo" title="실행취소">↶</button>' +
      '<button class="tool" id="tRedo" title="다시실행">↷</button>' +
      '<span class="tool-sep"></span>' +
      PENS.map(function (p) {
        return '<button class="tool' + (p.id === 'pen' ? ' on' : '') + '" data-pen="' + p.id + '" title="' + p.name + '">' + p.icon + '</button>';
      }).join('') +
      '<span class="tool-sep"></span>' +
      '<button class="tool" id="tAddPage" title="쪽 더하기">＋</button>' +
      '<button class="tool" id="tUp" title="위로 이동">▲</button>' +
      '<button class="tool" id="tDown" title="아래로 이동">▼</button>' +
      '<button class="tool wide" id="tPan" title="손가락으로 위아래 이동">✋ 이동</button>' +
      '<button class="tool wide" id="tBg" title="배경지">줄노트</button>' +
      '<button class="tool wide" id="tPenOnly" title="펜 전용">펜만</button>' +
      '<button class="tool" id="tZoom" title="확대">🔍</button>' +
      '</div>' +
      '<div class="tool-row" id="rowColors">' + COLORS.map(function (c) {
        return '<button class="swatch' + (c === COLORS[0] ? ' on' : '') + '" data-color="' + c + '" style="background:' + c + '"></button>';
      }).join('') +
      '<span style="width:10px"></span>' +
      '<span class="tiny muted">굵기</span>' +
      '<input type="range" id="tWidth" min="1" max="14" step="0.2" value="2.4" style="flex:1;min-width:70px;accent-color:var(--brand)">' +
      '<span class="tiny" id="wVal">2.4</span>' +
      '</div>' +
      '<div class="tool-row" id="rowKb" hidden>' +
      '<button class="tool wide" data-ins="t1" title="제목 틀 넣기">제목</button>' +
      '<button class="tool wide" data-ins="t2" title="대지 번호 넣기">대지</button>' +
      '<button class="tool wide" data-ins="t3" title="소제목 넣기">소제목</button>' +
      '<button class="tool wide" data-ins="ex" title="예화 넣기">예화</button>' +
      '<button class="tool wide" data-ins="ap" title="적용 넣기">적용</button>' +
      '<button class="tool wide" data-ins="pg" title="기도제목 넣기">기도</button>' +
      '<span class="tool-sep"></span>' +
      '<button class="tool" id="kAddPage" title="쪽 더하기">＋</button>' +
      '<button class="tool" id="kZoom" title="확대·쪽 넘기기">🔍</button>' +
      '<button class="tool" id="kPrint" title="A4 인쇄 / PDF">🖨️</button>' +
      '</div>' +
      '</div>';
    document.body.appendChild(el);

    /* 입력칸 연결 */
    U.$('#edTitle', el).addEventListener('input', function () { editor.note.title = this.value; editor.dirty = true; });
    U.$('#edDate', el).addEventListener('change', function () { editor.note.date = this.value; editor.dirty = true; });
    U.$('#edPreacher', el).addEventListener('input', function () { editor.note.preacher = this.value; editor.dirty = true; });
    U.$('#edText', el).addEventListener('input', function () {
      editor.note.text = this.value; editor.dirty = true;
      memoCount();
      var k = U.$('#kbText');
      if (k && k.value !== this.value) { k.value = this.value; fitKb(); kbCount(); }
    });
    U.$('#edVer', el).addEventListener('change', function () { editor.note.version = this.value; loadVerse(); });
    U.$('#edRef', el).addEventListener('change', function () {
      var r = U.parseRef(this.value);
      if (r) {
        editor.note.ref = r; editor.note.refText = U.refText(r);
        this.value = editor.note.refText;
        loadVerse();
      } else if (this.value.trim()) U.toast('"요 3:16" 처럼 적어 주세요');
    });
    U.$('#edRefPick', el).onclick = function () { pickRef(); };

    U.$('#edClose', el).onclick = closeEditor;
    U.$('#edSave', el).onclick = function () { saveNow(true); };
    U.$('#edMore', el).onclick = moreSheet;
    U.$('#sRec', el).onclick = function () { if (window.Rec) Rec.open(editor, editor.note); };
    if (editor.note.bookmarks && editor.note.bookmarks.length) {
      var rbtn = U.$('#sRec', el);
      if (rbtn) rbtn.textContent = '🎙️ 녹음·받아쓰기 · 🔖 ' + editor.note.bookmarks.length;
    }
    U.$('#sSum', el).onclick = function () { if (window.Sum) Sum.open(editor, editor.note); };
    U.$('#sShare', el).onclick = function () { if (window.Share) Share.open(editor, editor.note); };
    U.$('#sHand', el).onclick = function () { if (window.Hand) Hand.open(editor.note); };
    if (editor.note.share && editor.note.share.code) {
      var sb = U.$('#sShare', el);
      if (sb) sb.textContent = '🔗 공유 중';
    }

    U.$$('[data-pen]', el).forEach(function (b) {
      b.onclick = function () {
        editor.tool = b.getAttribute('data-pen');
        U.$$('[data-pen]', el).forEach(function (x) { x.classList.toggle('on', x === b); });
      };
    });
    U.$$('[data-color]', el).forEach(function (b) {
      b.onclick = function () {
        editor.color = b.getAttribute('data-color');
        U.$$('[data-color]', el).forEach(function (x) { x.classList.toggle('on', x === b); });
      };
    });
    U.$('#tWidth', el).oninput = function () {
      editor.width = +this.value;
      U.$('#wVal', el).textContent = (+this.value).toFixed(1);
    };
    U.$('#tUndo', el).onclick = function () { undo(); };
    U.$('#tRedo', el).onclick = function () { redo(); };
    U.$('#tBg', el).onclick = bgSheet;
    U.$('#tPenOnly', el).onclick = function () {
      editor.penOnly = !editor.penOnly;
      applyInputMode();
      this.classList.toggle('on', editor.penOnly);
      App.saveSettings('penOnly', editor.penOnly);
      U.toast(editor.penOnly ? '펜으로만 그립니다(손가락은 스크롤)' : '손가락으로도 그립니다');
    };

    /* ── 펜 / 키보드 전환 ── */
    U.$$('.modebtn', el).forEach(function (b) {
      b.onclick = function () { setMode(b.getAttribute('data-mode'), true); };
    });
    U.$('#kbSizeDown', el).onclick = function () { setKbSize(editor.kbSize - 2); };
    U.$('#kbSizeUp', el).onclick = function () { setKbSize(editor.kbSize + 2); };
    U.$('#kInk', el).onclick = function () { setInkVisible(!!editor.inkHidden); };
    U.$('#kbText', el).addEventListener('input', onKbInput);
    U.$$('#rowKb [data-ins]', el).forEach(function (b) {
      b.onclick = function () { insertSnippet(b.getAttribute('data-ins')); };
    });
    U.$('#kAddPage', el).onclick = function () { addPage(); };
    U.$('#kZoom', el).onclick = zoomSheet;
    U.$('#kPrint', el).onclick = printNote;
    U.$('#tAddPage', el).onclick = function () { addPage(); };
    U.$('#tZoom', el).onclick = zoomSheet;
    if (U.$('#edAddPageBig', el)) U.$('#edAddPageBig', el).onclick = function () { addPage(); };
    if (U.$('#tUp', el)) U.$('#tUp', el).onclick = function () { scrollPage(-1); };
    if (U.$('#tDown', el)) U.$('#tDown', el).onclick = function () { scrollPage(1); };
    if (U.$('#tPan', el)) U.$('#tPan', el).onclick = function () { togglePan(this); };
    if (U.$('#edPgPrev', el)) U.$('#edPgPrev', el).onclick = function () { gotoPage(editor.page - 1); };
    if (U.$('#edPgNext', el)) U.$('#edPgNext', el).onclick = function () { gotoPage(editor.page + 1); };
    if (U.$('#edMemoFold', el)) U.$('#edMemoFold', el).onclick = function () { foldTextNote(); };

    U.$('#tPenOnly', el).classList.toggle('on', editor.penOnly);
    var bgBtn = U.$('#tBg', el);
    bgBtn.textContent = ({ blank: '무지', line: '줄노트', grid: '모눈', cornell: '코넬' })[editor.note.pages[0].bg] || '줄노트';

    renderVerseBox();
    loadVerse();
    renderPages();
    U.$('#kbText', el).style.fontSize = editor.kbSize + 'px';
    applyModeUI();
    fitKb(); kbCount(); memoCount();
    foldTextNote(!(note.text || '').trim());     /* 빈 칸이면 접어 두고, 글이 들어오면 편다 */
  }

  /* ── 펜 / 키보드 모드 ──────────────────────────────────────────────── */
  function applyModeUI() {
    var el = U.$('.editor');
    if (!el || !editor) return;
    var kb = editor.mode === 'keyboard';
    U.$$('.modebtn', el).forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-mode') === editor.mode);
    });
    var panel = U.$('#kbPanel', el); if (panel) panel.hidden = !kb;
    ['#rowPens', '#rowColors'].forEach(function (s) { var r = U.$(s, el); if (r) r.hidden = kb; });
    var rk = U.$('#rowKb', el); if (rk) rk.hidden = !kb;
    var memo = U.$('#edMemoCard', el); if (memo) memo.style.display = kb ? 'none' : '';
    var big = U.$('#edAddPageBig', el); if (big) big.hidden = kb;
    var foot = U.$('#edPageFoot', el); if (foot) foot.hidden = kb;
    if (kb) { setInkVisible(!editor.inkHidden); }
    else { setInkVisible(true); }
    applyInputMode();
    if (kb) fitKb();
  }

  function setMode(m, focus, silent) {
    if (!editor) return;
    var mode = (m === 'keyboard') ? 'keyboard' : 'pen';
    editor.mode = mode;
    editor.note.mode = mode;
    if (!silent) {
      editor.dirty = true;
      App.saveSettings('noteMode', mode);
    }
    applyModeUI();
    if (mode === 'keyboard') {
      var ta = U.$('#kbText');
      if (ta) {
        if (ta.value !== (editor.note.text || '')) ta.value = editor.note.text || '';
        if (focus) { try { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); } catch (e) {} }
        if (el()) el().scrollTop = 0;
      }
      if (!silent) U.toast('키보드 모드 — 펜은 잠깁니다(필기는 접기/보기)');
    } else {
      if (!silent) U.toast('펜 모드 — 도구를 골라 필기하세요');
    }
  }

  function el() { return U.$('.editor'); }

  function applyInputMode() {
    var ed = editor;
    var pen = !!ed && ed.mode === 'pen';
    /* 펜 모드에서도 손가락 스크롤을 살린다 — 펜만 · ✋이동 모드 · 키보드 모드에서는
       브라우저가 직접 위아래로 밀어 주고(pan-y), 그리기 모드에서는 두 손가락으로 민다. */
    var nativeScroll = !pen || ed.penOnly || ed.pan;
    U.$$('.page-wrap').forEach(function (w) {
      w.style.touchAction = 'pan-y';
      var c = U.$('canvas', w); if (c) c.style.touchAction = nativeScroll ? 'pan-y' : 'none';
      w.classList.toggle('penonly', !!(pen && (ed.penOnly || ed.pan)));
      w.classList.toggle('panning', !!(pen && ed.pan));
      w.classList.toggle('kb-lock', !!ed && ed.mode !== 'pen');
    });
    var pages = U.$('#edPages');
    if (pages) pages.classList.toggle('pan-mode', !!(pen && ed.pan));
    var panBtn = U.$('#tPan');
    if (panBtn) panBtn.classList.toggle('on', !!(pen && ed.pan));
    var big = U.$('#edAddPageBig');
    if (big) big.hidden = !!(ed && ed.mode !== 'pen');
    var foot = U.$('#edPageFoot');
    if (foot) foot.hidden = !!(ed && ed.mode !== 'pen');
  }

  /* ▲ ▼ — 한 화면의 70%씩 부드럽게 띄운다 */
  function scrollPage(dir) {
    var b = U.$('#edScroll');
    if (!b) return;
    var dv = Math.max(180, Math.round((b.clientHeight || 600) * 0.7)) * (dir < 0 ? -1 : 1);
    try { b.scrollBy({ top: dv, behavior: 'smooth' }); }
    catch (e) { b.scrollTop += dv; }
  }

  /* ✋ 이동 — 손가락으로 바로 위아래로 밀 수 있는 모드 */
  function togglePan(btn) {
    if (!editor) return;
    editor.pan = !editor.pan;
    if (editor.pan) editor.penOnly = false;
    applyInputMode();
    App.saveSettings('penOnly', editor.penOnly);
    var pb = U.$('#tPenOnly'); if (pb) pb.classList.toggle('on', editor.penOnly);
    U.toast(editor.pan
      ? '✋ 이동 모드 — 손가락으로 위아래로 밀어 보세요 (다시 필기하려면 ✋를 한 번 더)'
      : '✏️ 그리기 모드로 돌아왔습니다 (두 손가락으로 밀어도 이동합니다)');
  }

  function memoCount() {
    var c = U.$('#edMemoCnt');
    if (!c || !editor) return;
    var t = String(editor.note.text || '').trim();
    c.textContent = t ? t.length.toLocaleString('ko-KR') + '자' : '아직 비어 있음';
  }

  function foldTextNote(force) {
    var card = U.$('#edMemoCard');
    if (!card) return;
    var fold = (typeof force === 'boolean') ? force : !card.classList.contains('folded');
    card.classList.toggle('folded', fold);
    var b = U.$('#edMemoFold');
    if (b) b.textContent = fold ? '펼치기' : '접기';
  }

  /* 받아쓰기한 글이 들어올 때 — 접혀 있으면 펼치고 잠깐 테두리를 빛낸다 */
  function flashTextNote() {
    var card = U.$('#edMemoCard');
    if (!card) return;
    foldTextNote(false);
    var ta = U.$('#edText');
    if (ta) { try { ta.scrollTop = ta.scrollHeight; } catch (e) {} }
    card.classList.remove('flash');
    void card.offsetWidth;
    card.classList.add('flash');
    setTimeout(function () { card.classList.remove('flash'); }, 1200);
  }

  function showTextNote() {
    var card = U.$('#edMemoCard');
    if (!card) return;
    foldTextNote(false);
    try { card.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
    flashTextNote();
  }

  function setKbSize(n) {
    if (!editor) return;
    editor.kbSize = U.clamp(Math.round(n), 13, 30);
    var ta = U.$('#kbText');
    if (ta) ta.style.fontSize = editor.kbSize + 'px';
    editor.note.kbSize = editor.kbSize;
    editor.dirty = true;
    App.saveSettings('noteKbSize', editor.kbSize);
    fitKb();
    U.toast('글자 ' + editor.kbSize + 'px');
  }

  function fitKb() {
    var ta = U.$('#kbText');
    if (!ta) return;
    ta.style.height = 'auto';
    var min = Math.round((window.innerHeight || 600) * 0.42);
    ta.style.height = Math.max(min, ta.scrollHeight + 2) + 'px';
  }

  function kbCount() {
    var c = U.$('#kbCount');
    if (!c || !editor) return;
    var t = editor.note.text || '';
    c.textContent = t.trim().length.toLocaleString('ko-KR') + '자' + (t.trim() ? '' : ' · 아직 비어 있음');
  }

  function onKbInput() {
    if (!editor) return;
    var ta = U.$('#kbText');
    editor.note.text = ta.value;
    editor.dirty = true;
    var m = U.$('#edText');
    if (m && m.value !== ta.value) m.value = ta.value;
    fitKb(); kbCount(); memoCount(); queueSave();
  }

  function setInkVisible(show) {
    if (!editor) return;
    editor.inkHidden = !show;
    var p = U.$('#edPages'); if (p) p.style.display = show ? '' : 'none';
    var b = U.$('#kInk'); if (b) b.textContent = show ? '필기 접기' : '필기 보기';
  }

  function insertSnippet(kind) {
    if (!editor) return;
    var ta = U.$('#kbText');
    if (!ta) return;
    var s;
    if (kind === 't2') {
      var nums = (ta.value.match(/(^|\n)\s*(\d+)\.\s/g) || []).map(function (m) { return parseInt(m.replace(/[^0-9]/g, ''), 10); });
      var next = nums.length ? Math.max.apply(null, nums) + 1 : 1;
      s = '\n' + next + '. ';
    } else s = INSERTS[kind] || '';
    var a = ta.selectionStart == null ? ta.value.length : ta.selectionStart;
    var b = ta.selectionEnd == null ? a : ta.selectionEnd;
    ta.value = ta.value.slice(0, a) + s + ta.value.slice(b);
    var pos = a + s.length;
    try { ta.setSelectionRange(pos, pos); } catch (e) {}
    ta.focus();
    onKbInput();
  }

  function renderVerseBox() {
    var box = U.$('#edVerse');
    if (!box) return;
    var n = editor.note;
    if (!n.verseText) {
      box.innerHTML = n.refText ? '<div class="small muted mt8">본문을 불러오는 중…</div>' : '<div class="small muted mt8">본문을 적으면 여기에 그 본문이 그대로 들어옵니다.</div>';
      return;
    }
    box.innerHTML = '<div class="verse-box" id="vbx">' + n.verseText + '</div>' +
      '<div class="row" style="justify-content:flex-end"><button class="linkbtn" id="vbToggle">접기/펼치기</button></div>';
    var t = U.$('#vbToggle'); if (t) t.onclick = function () {
      var b = U.$('#vbx'); if (!b) return;
      b.style.maxHeight = b.style.maxHeight ? '' : '60px';
    };
  }

  function loadVerse() {
    var n = editor.note;
    if (!n.ref || !n.ref.book) return;
    var ver = n.version || 'NKRV';
    Text.chapter(ver, n.ref.book, n.ref.ch).then(function (vs) {
      vs = vs || [];
      var a = (n.ref.v1 || 1), b = (n.ref.v2 || (n.ref.v1 ? n.ref.v1 : vs.length));
      var html = '';
      for (var i = a; i <= Math.min(b, vs.length); i++) {
        if (vs[i - 1]) html += '<span class="vn">' + i + '</span>' + U.esc(vs[i - 1]) + ' ';
      }
      n.verseText = html || '';
      n.version = ver;
      renderVerseBox();
    }, function () {
      n.verseText = '';
      renderVerseBox();
    });
  }

  function pickRef() {
    var html = '<div class="hd"><h3>본문 고르기</h3><button class="icon-btn" id="prClose">✕</button></div>' +
      '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;max-height:46vh;overflow:auto">' +
      BIBLE_BOOKS.map(function (b) {
        return '<button class="chip" data-b="' + b.id + '" style="justify-content:center">' + U.esc(b.kr) + '</button>';
      }).join('') + '</div>';
    var s = U.sheet(html);
    U.$('#prClose', s).onclick = U.closeSheet;
    U.$$('[data-b]', s).forEach(function (el) {
      el.onclick = function () {
        var bk = U.bookById(el.getAttribute('data-b'));
        var h = '<div class="hd"><h3>' + U.esc(bk.kr) + ' · 장</h3><button class="icon-btn" id="prBack">‹</button></div>' +
          '<div style="display:grid;grid-template-columns:repeat(5,1fr);gap:6px">' +
          Array.from({ length: bk.n }, function (_, i) {
            return '<button class="chip" data-c="' + (i + 1) + '" style="justify-content:center;padding:10px 0">' + (i + 1) + '</button>';
          }).join('') + '</div>';
        s.innerHTML = h;
        U.$('#prBack', s).onclick = pickRef;
        U.$$('[data-c]', s).forEach(function (c) {
          c.onclick = function () {
            var ch = +c.getAttribute('data-c');
            U.closeSheet();
            var r = { book: bk.id, ch: ch, v1: null, v2: null };
            editor.note.ref = r;
            editor.note.refText = U.refText(r);
            U.$('#edRef').value = editor.note.refText;
            loadVerse();
          };
        });
      };
    });
  }

  function bgSheet() {
    var cur = editor.note.pages[editor.page].bg;
    var s = U.sheet('<h3>배경지</h3>' + [['blank', '무지'], ['line', '줄노트'], ['grid', '모눈'], ['cornell', '코넬식']].map(function (b) {
      return '<button class="opt' + (cur === b[0] ? ' on' : '') + '" data-bg="' + b[0] + '"><i>' +
        ({ blank: '⬜', line: '📄', grid: '▦', cornell: '📝' })[b[0]] + '</i>' + b[1] + '</button>';
    }).join(''));
    U.$$('[data-bg]', s).forEach(function (el) {
      el.onclick = function () {
        editor.note.pages[editor.page].bg = el.getAttribute('data-bg');
        App.saveSettings('noteBg', el.getAttribute('data-bg'));
        U.$('#tBg').textContent = el.textContent.trim();
        U.closeSheet(); redrawAll();
      };
    });
  }

  function zoomSheet() {
    var z = Math.round(editor.zoom * 100);
    var s = U.sheet('<h3>확대 · 쪽 넘기기</h3>' +
      '<div class="row" style="gap:8px;margin-bottom:10px">' +
      '<button class="btn ghost" id="zm">−</button><span class="grow center">' + z + '%</span>' +
      '<button class="btn ghost" id="zp">＋</button></div>' +
      '<div class="row" style="gap:8px">' +
      '<button class="btn ghost grow" id="pgPrev">‹ 이전 쪽</button>' +
      '<span class="small muted">' + (editor.page + 1) + ' / ' + editor.note.pages.length + '</span>' +
      '<button class="btn ghost grow" id="pgNext">다음 쪽 ›</button></div>' +
      '<button class="btn line block mt8" id="pgDel">이 쪽 지우기</button>');
    function setZ(nz) {
      editor.zoom = U.clamp(nz, 0.6, 2.4);
      applyZoom();
      U.$('.center', s).textContent = Math.round(editor.zoom * 100) + '%';
    }
    U.$('#zm', s).onclick = function () { setZ(editor.zoom - 0.1); };
    U.$('#zp', s).onclick = function () { setZ(editor.zoom + 0.1); };
    U.$('#pgPrev', s).onclick = function () { gotoPage(editor.page - 1); U.closeSheet(); };
    U.$('#pgNext', s).onclick = function () { gotoPage(editor.page + 1); U.closeSheet(); };
    U.$('#pgDel', s).onclick = function () {
      if (editor.note.pages.length <= 1) { U.toast('쪽이 하나뿐입니다'); return; }
      if (!confirm('이 쪽의 필기를 지울까요?')) return;
      editor.note.pages.splice(editor.page, 1);
      editor.page = Math.max(0, editor.page - 1);
      U.closeSheet(); renderPages(); saveNow(false);
    };
  }

  function applyZoom() {
    U.$$('.page-wrap').forEach(function (w) {
      w.style.width = Math.round(editor.zoom * 100) + '%';
      var c = U.$('canvas', w);
      if (c) fitCanvas(c);
    });
    redrawAll();
  }

  function gotoPage(i) {
    if (!editor) return;
    editor.page = U.clamp(i, 0, editor.note.pages.length - 1);
    var wraps = U.$$('.page-wrap');
    if (wraps[editor.page]) wraps[editor.page].scrollIntoView({ block: 'center', behavior: 'smooth' });
    var bg = U.$('#tBg');
    if (bg) bg.textContent = ({ blank: '무지', line: '줄노트', grid: '모눈', cornell: '코넬' })[editor.note.pages[editor.page].bg];
    paintPageFoot();
  }

  function paintPageFoot() {
    if (!editor) return;
    var n = U.$('#edPgNum');
    if (n) n.textContent = (editor.page + 1) + ' / ' + editor.note.pages.length;
    var pv = U.$('#edPgPrev'), nx = U.$('#edPgNext');
    if (pv) pv.disabled = editor.page <= 0;
    if (nx) nx.disabled = editor.page >= editor.note.pages.length - 1;
  }

  function addPage() {
    if (!editor) return;
    var last = editor.note.pages[editor.note.pages.length - 1];
    editor.note.pages.push(newPage(last ? last.bg : undefined));
    editor.page = editor.note.pages.length - 1;
    editor.dirty = true;
    renderPages();
    var wraps = U.$$('.page-wrap');
    if (wraps[editor.page]) {
      try { wraps[editor.page].scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
    }
    queueSave();                       /* 더한 쪽이 자동 저장에서 빠지지 않게 */
    U.toast('📄 새 페이지를 더했습니다 (' + editor.note.pages.length + '쪽)');
  }

  /* ── 쪽 그리기 ──────────────────────────────────────────────────────── */
  function renderPages() {
    var box = U.$('#edPages');
    if (!box) return;
    box.innerHTML = '';
    editor.note.pages.forEach(function (pg, i) {
      var w = U.el('div', 'page-wrap' + (editor.penOnly ? ' penonly' : '') + (editor.pan ? ' panning' : ''));
      w.style.width = Math.round(editor.zoom * 100) + '%';
      var c = document.createElement('canvas');
      w.appendChild(c);
      var tag = U.el('div', 'page-tag', (i + 1) + ' / ' + editor.note.pages.length);
      w.appendChild(tag);
      box.appendChild(w);
      fitCanvas(c);
      drawPage(c, pg);
      attachPen(c, pg, i);
    });
    applyInputMode();
    paintPageFoot();
  }

  function fitCanvas(c) {
    var w = c.parentNode.clientWidth || 400;
    var dpr = Math.min(2.5, window.devicePixelRatio || 1);
    c.width = Math.round(w * dpr);
    c.height = Math.round(w * (PH / PW) * dpr);
    c.style.width = '100%';
    c.style.height = 'auto';
  }

  function drawPage(c, pg) {
    var ctx = c.getContext('2d');
    var sx = c.width / PW, sy = c.height / PH;
    ctx.setTransform(sx, 0, 0, sy, 0, 0);
    ctx.clearRect(0, 0, PW, PH);
    drawBg(ctx, pg.bg);
    (pg.strokes || []).forEach(function (st) { drawStroke(ctx, st); });
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  function drawBg(ctx, bg) {
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, PW, PH);
    ctx.strokeStyle = '#dfe6ef';
    ctx.lineWidth = 1;
    if (bg === 'line') {
      for (var y = 90; y < PH - 40; y += 42) {
        ctx.beginPath(); ctx.moveTo(40, y); ctx.lineTo(PW - 30, y); ctx.stroke();
      }
    } else if (bg === 'grid') {
      for (var y2 = 60; y2 < PH - 30; y2 += 40) {
        ctx.beginPath(); ctx.moveTo(30, y2); ctx.lineTo(PW - 30, y2); ctx.stroke();
      }
      for (var x = 30; x < PW - 30; x += 40) {
        ctx.beginPath(); ctx.moveTo(x, 40); ctx.lineTo(x, PH - 30); ctx.stroke();
      }
    } else if (bg === 'cornell') {
      ctx.strokeStyle = '#e6a6a6';
      for (var y3 = 120; y3 < PH - 40; y3 += 42) {
        ctx.beginPath(); ctx.moveTo(40, y3); ctx.lineTo(PW - 30, y3); ctx.stroke();
      }
      ctx.strokeStyle = '#d9a3a3';
      ctx.beginPath(); ctx.moveTo(0, 104); ctx.lineTo(PW, 104); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(PW * 0.32, 104); ctx.lineTo(PW * 0.32, PH); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, PH - 190); ctx.lineTo(PW, PH - 190); ctx.stroke();
    }
    ctx.restore();
  }

  function penStyle(ctx, st) {
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    if (st.t === 'pixel') { ctx.globalCompositeOperation = 'destination-out'; }
    else if (st.t === 'hl') { ctx.globalAlpha = 0.32; }
    else if (st.t === 'pencil') { ctx.globalAlpha = 0.72; }
    ctx.strokeStyle = st.c;
    ctx.lineCap = st.t === 'hl' ? 'butt' : 'round';
    ctx.lineJoin = 'round';
  }

  function drawStroke(ctx, st) {
    var p = st.p;
    if (!p || p.length < 1) return;
    penStyle(ctx, st);
    var base = st.w * (st.t === 'hl' ? 4.2 : 1);
    if (p.length === 1) {
      ctx.beginPath();
      ctx.arc(p[0][0], p[0][1], Math.max(0.6, base / 2), 0, Math.PI * 2);
      ctx.fillStyle = st.c;
      ctx.fill();
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      return;
    }
    for (var i = 1; i < p.length; i++) {
      var a = p[i - 1], b = p[i];
      var pr = (a.length > 2 ? a[2] : 1) || 1;
      var pr2 = (b.length > 2 ? b[2] : 1) || 1;
      var w;
      if (st.t === 'pen') w = base * (0.35 + 0.9 * ((pr + pr2) / 2));
      else if (st.t === 'brush') w = base * (0.5 + 1.4 * ((pr + pr2) / 2));
      else if (st.t === 'pencil') w = base * (0.6 + 0.5 * ((pr + pr2) / 2));
      else w = base;
      ctx.lineWidth = Math.max(0.4, w);
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.stroke();
    }
    if (st.t === 'pencil') {                      /* 연필 결 */
      ctx.globalAlpha = 0.16;
      ctx.lineWidth = Math.max(0.4, base * 0.6);
      for (var k = 1; k < p.length; k++) {
        ctx.beginPath();
        ctx.moveTo(p[k - 1][0] + 0.9, p[k - 1][1] + 0.7);
        ctx.lineTo(p[k][0] + 0.9, p[k][1] + 0.7);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  /* ── 펜 입력 · 두 손가락 스크롤 ─────────────────────────────────────── */
  function attachPen(c, pg, pageIdx) {
    var ctx = c.getContext('2d');
    var drawing = false, cur = null, lastT = 0, lastP = null;
    var touches = {};                       /* 손가락 위치 — 두 개가 닿으면 이동으로 바꾼다 */
    var two = false, driver = 0;

    function scroller() { return U.$('#edScroll'); }

    function toLocal(e) {
      var r = c.getBoundingClientRect();
      var x = (e.clientX - r.left) / r.width * PW;
      var y = (e.clientY - r.top) / r.height * PH;
      var pr = e.pressure;
      if (e.pointerType === 'mouse') pr = 0.5;
      if (!pr || pr <= 0) pr = 0.5;
      return [x, y, Math.round(pr * 100) / 100];
    }

    /* 아직 확정하지 않은 획을 버리고 화면을 다시 그린다 */
    function cancelStroke() {
      if (!drawing && !cur) return;
      drawing = false; cur = null; lastP = null;
      drawPage(c, pg);
    }

    function beginScroll(e) {
      two = true;
      driver = e.pointerId;
      var b = scroller();
      var t = touches[e.pointerId];
      if (t) { t.y0 = e.clientY; t.x0 = e.clientX; t.top0 = b ? b.scrollTop : 0; t.left0 = b ? b.scrollLeft : 0; }
      window.addEventListener('pointermove', onScrollMove, { passive: false });
      window.addEventListener('pointerup', onScrollEnd);
      window.addEventListener('pointercancel', onScrollEnd);
    }

    function onScrollMove(ev) {
      var t = touches[ev.pointerId];
      if (!t) return;
      t.lastY = ev.clientY; t.lastX = ev.clientX;
      if (ev.pointerId !== driver) return;
      var b = scroller();
      if (!b) return;
      if (ev.cancelable) ev.preventDefault();
      b.scrollTop = t.top0 - (ev.clientY - t.y0);
      b.scrollLeft = t.left0 - (ev.clientX - t.x0);
    }

    function onScrollEnd(ev) {
      delete touches[ev.pointerId];
      var ids = Object.keys(touches);
      if (!ids.length) { endScroll(); return; }
      if (ev.pointerId === driver) {          /* 끌던 손가락이 떨어지면 남은 손가락으로 이어 민다 */
        driver = +ids[0];
        var b = scroller(), t = touches[driver];
        if (b && t) {
          if (t.lastY != null) { t.y0 = t.lastY; t.x0 = t.lastX; }
          t.top0 = b.scrollTop; t.left0 = b.scrollLeft;
        }
      }
    }

    function endScroll() {
      two = false; driver = 0; touches = {};
      window.removeEventListener('pointermove', onScrollMove, { passive: false });
      window.removeEventListener('pointerup', onScrollEnd);
      window.removeEventListener('pointercancel', onScrollEnd);
    }

    /* 그리다가 두 손가락이 닿으면 그리기를 그만두고 그 자리에서 위아래로 민다 */
    c.addEventListener('pointerdown', function (e) {
      if (!editor || editor.mode !== 'pen' || editor.pan) return;   /* ✋이동 모드는 브라우저가 민다 */
      if (e.button && e.button !== 0) return;
      var touch = e.pointerType === 'touch';
      if (touch && !editor.penOnly) {
        touches[e.pointerId] = { y0: e.clientY, x0: e.clientX, lastY: e.clientY, lastX: e.clientX, top0: 0, left0: 0 };
        if (Object.keys(touches).length >= 2) {
          e.preventDefault();
          cancelStroke();
          beginScroll(e);
          return;
        }
      }
      if (two) return;
      if (editor.penOnly && touch) return;    /* 펜만 모드 — 손가락은 스크롤에 맡긴다 */
      e.preventDefault();
      try { c.setPointerCapture(e.pointerId); } catch (err) {}
      editor.page = pageIdx;                  /* 실행취소·배경지가 이 쪽을 보게 */
      if (editor.tool === 'eraser') {
        drawing = true; cur = { t: 'eraser', c: '#000', w: editor.width * 2.2, p: [toLocal(e)] };
        lastP = toLocal(e);
        return;
      }
      drawing = true;
      lastT = performance.now();
      cur = { t: editor.tool, c: editor.color, w: editor.width, p: [toLocal(e)] };
      lastP = cur.p[0];
      /* 점 하나 찍기 */
      var tmp = { t: cur.t, c: cur.c, w: cur.w, p: [cur.p[0]] };
      drawStroke(ctx, tmp);
    });

    c.addEventListener('pointermove', function (e) {
      if (two || !drawing) return;
      if (editor.penOnly && e.pointerType === 'touch') return;
      e.preventDefault();
      var evs = (e.getCoalescedEvents && e.getCoalescedEvents()) || [e];
      for (var i = 0; i < evs.length; i++) {
        var pt = toLocal(evs[i]);
        if (editor.tool === 'eraser') {
          cur.p.push(pt);
          eraseAt(pg, pt, cur.w, cur, c);
          lastP = pt;
          continue;
        }
        /* 너무 촘촘한 점은 버린다 */
        if (lastP && Math.abs(pt[0] - lastP[0]) < 1.1 && Math.abs(pt[1] - lastP[1]) < 1.1) continue;
        cur.p.push(pt);
        drawStroke(ctx, { t: cur.t, c: cur.c, w: cur.w, p: [lastP, pt] });
        lastP = pt;
      }
    });

    function end(e) {
      if (e && e.pointerId != null) delete touches[e.pointerId];
      if (!drawing) return;
      drawing = false;
      if (editor.tool === 'eraser') {
        if (cur && cur.p.length > 1) {
          undoStack.push({ type: 'erase', strokes: cur.removed || [] });
          redoStack = [];
        }
      } else if (cur && cur.p.length) {
        if (cur.p.length === 1) cur.p.push([cur.p[0][0] + 0.01, cur.p[0][1] + 0.01]);
        pg.strokes.push(cur);
        undoStack.push({ type: 'add', stroke: cur });
        redoStack = [];
      }
      cur = null; lastP = null;
      editor.dirty = true;
      drawPage(c, pg);
      queueSave();
    }
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('pointerleave', function (e) { if (drawing) end(e); });
  }

  function eraseAt(pg, pt, r, cur, canvas) {
    var rm = [];
    pg.strokes = (pg.strokes || []).filter(function (st) {
      if (st.t === 'pixel') return true;
      for (var i = 0; i < st.p.length; i++) {
        var dx = st.p[i][0] - pt[0], dy = st.p[i][1] - pt[1];
        if (dx * dx + dy * dy < r * r) { rm.push(st); return false; }
      }
      return true;
    });
    if (rm.length) {
      if (!cur.removed) cur.removed = [];
      cur.removed = cur.removed.concat(rm);
      if (canvas) drawPage(canvas, pg);
    }
  }

  function redrawAll() {
    var cs = U.$$('.page-wrap canvas');
    cs.forEach(function (c, i) {
      var pg = editor.note.pages[i];
      if (pg) drawPage(c, pg);
    });
  }

  /* ── 실행취소 / 다시실행 ────────────────────────────────────────────── */
  function undo() {
    var op = undoStack.pop();
    if (!op) { U.toast('되돌릴 것이 없습니다'); return; }
    var pg = editor.note.pages[editor.page];
    if (op.type === 'add') {
      var i = pg.strokes.indexOf(op.stroke);
      if (i >= 0) pg.strokes.splice(i, 1);
      redoStack.push(op);
    } else if (op.type === 'erase') {
      op.strokes.forEach(function (s) { pg.strokes.push(s); });
      redoStack.push(op);
    }
    editor.dirty = true;
    redrawAll(); queueSave();
  }
  function redo() {
    var op = redoStack.pop();
    if (!op) { U.toast('다시 할 것이 없습니다'); return; }
    var pg = editor.note.pages[editor.page];
    if (op.type === 'add') pg.strokes.push(op.stroke);
    else if (op.type === 'erase') {
      op.strokes.forEach(function (s) {
        var i = pg.strokes.indexOf(s);
        if (i >= 0) pg.strokes.splice(i, 1);
      });
    }
    undoStack.push(op);
    editor.dirty = true;
    redrawAll(); queueSave();
  }

  /* ── 저장 ───────────────────────────────────────────────────────────── */
  var saveT = null;
  function queueSave() {
    if (saveT) clearTimeout(saveT);
    saveT = setTimeout(function () { saveNow(false); }, 1400);
  }

  function saveNow(loud) {
    if (!editor) return Promise.resolve(false);
    var n = editor.note;
    /* 빈 노트는 목록에 남기지 않는다 */
    var hasInk = n.pages.some(function (p) { return (p.strokes || []).length; });
    var hasText = (n.text || '').trim() || (n.title || '').trim() || (n.preacher || '').trim();
    if (!hasInk && !hasText) {
      if (loud) U.toast('아직 적은 내용이 없습니다');
      return Promise.resolve(false);
    }
    return save(n).then(function () {
      editor.dirty = false;
      if (loud) U.toast('저장했습니다 (기기 + 시트)');
      return true;
    });
  }

  function closeEditor() {
    if (!editor) return;
    if (window.Rec) { try { Rec.close(); } catch (e) {} }
    saveNow(false).then(function () {
      if (editor && editor.el) editor.el.remove();
      var el = U.$('.editor');
      if (el) el.remove();
      editor = null;
      App.go('#/note');
    });
  }

  function moreSheet() {
    var s = U.sheet('<h3>노트</h3>' +
      '<button class="opt" data-a="print"><i>🖨️</i>A4로 인쇄 / PDF</button>' +
      '<button class="opt" data-a="png"><i>🖼️</i>PNG 그림으로 저장</button>' +
      '<button class="opt" data-a="save"><i>💾</i>지금 저장</button>' +
      '<button class="opt" data-a="del"><i>🗑️</i>이 노트 지우기</button>');
    U.$$('.opt', s).forEach(function (b) {
      b.onclick = function () {
        var a = b.getAttribute('data-a');
        U.closeSheet();
        if (a === 'print') printNote();
        else if (a === 'png') exportPng();
        else if (a === 'save') saveNow(true);
        else if (a === 'del') {
          if (!confirm('이 설교노트를 지울까요? 되돌릴 수 없습니다.')) return;
          var id = editor.note.id;
          var el = U.$('.editor');
          if (el) el.remove();
          editor = null;
          remove(id).then(function () { U.toast('지웠습니다'); App.go('#/note'); });
        }
      };
    });
  }

  function exportPng() {
    saveNow(false);
    var n = editor.note;
    setTimeout(function () {
      var imgs = textCanvases(n).concat(inkCanvases(n));
      if (!imgs.length) { U.toast('내보낼 내용이 없습니다'); return; }
      imgs.forEach(function (src, i) {
        var nm = (n.title || '설교노트') + '_' + (i + 1) + '.png';
        if (g.DeoksinBible && g.DeoksinBible.saveDataUrl) {
          try { g.DeoksinBible.saveDataUrl(src, nm); return; } catch (e) {}
        }
        var a = document.createElement('a');
        a.href = src; a.download = nm;
        document.body.appendChild(a); a.click(); a.remove();
      });
      U.toast('PNG ' + imgs.length + '장으로 저장했습니다');
    }, 200);
  }

  /* 필기 쪽 그림 — 획이 있는 쪽만(글만 있는 노트는 빈 쪽을 넣지 않는다) */
  function inkCanvases(n) {
    var cs = U.$$('.page-wrap canvas');
    var any = (n.pages || []).some(function (p) { return (p.strokes || []).length; });
    var hasText = !!(n.text || '').trim();
    var out = [];
    cs.forEach(function (c, i) {
      var pg = (n.pages || [])[i];
      var strokes = pg ? (pg.strokes || []).length : 0;
      if (any && !strokes) return;             /* 빈 쪽은 건너뛴다 */
      if (!any && hasText) return;
      out.push(c.toDataURL('image/png'));
    });
    return out;
  }

  /* 키보드로 적은 글을 A4 쪽 그림으로 그린다 */
  function textCanvases(n) {
    var txt = String(n.text || '').replace(/\r/g, '');
    if (!txt.trim()) return [];
    var S = 2, M = 74, FS = 30, LH = 46;
    var maxW = PW - M * 2;
    var out = [], cvs = null, ctx = null, y = 0;
    var FONT = '"Malgun Gothic", "Apple SD Gothic Neo", sans-serif';

    function newPage() {
      if (ctx) out.push(cvs.toDataURL('image/png'));
      cvs = document.createElement('canvas');
      cvs.width = PW * S; cvs.height = PH * S;
      ctx = cvs.getContext('2d');
      ctx.scale(S, S);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, PW, PH);
      ctx.textBaseline = 'top';
      y = M;
      ctx.fillStyle = '#6b7280'; ctx.font = '600 17px ' + FONT;
      ctx.fillText((U.fmtDate(n.date) + (n.preacher ? ' · ' + n.preacher : '')).trim(), M, y);
      y += 26;
      ctx.fillStyle = '#111827'; ctx.font = '700 33px ' + FONT;
      ctx.fillText(n.title || '설교노트', M, y, maxW);
      y += 44;
      if (n.refText) {
        ctx.fillStyle = '#2b4a6f'; ctx.font = '600 21px ' + FONT;
        ctx.fillText(n.refText, M, y);
        y += 34;
      }
      ctx.strokeStyle = '#d8dee6'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(M, y); ctx.lineTo(PW - M, y); ctx.stroke();
      y += 22;
    }

    function wrap(para) {
      var lines = [];
      if (!para) { lines.push(''); return lines; }
      var line = '';
      for (var i = 0; i < para.length; i++) {
        var ch = para.charAt(i);
        if (line && ctx.measureText(line + ch).width > maxW) { lines.push(line); line = ch; }
        else line += ch;
      }
      lines.push(line);
      return lines;
    }

    newPage();
    ctx.font = '400 ' + FS + 'px ' + FONT;
    ctx.fillStyle = '#1b1b1b';
    txt.split('\n').forEach(function (para) {
      var lines = wrap(para.replace(/\t/g, '    '));
      lines.forEach(function (ln) {
        if (y + LH > PH - M) { newPage(); ctx.font = '400 ' + FS + 'px ' + FONT; ctx.fillStyle = '#1b1b1b'; }
        if (ln) ctx.fillText(ln, M, y);
        y += LH;
      });
    });
    if (ctx) out.push(cvs.toDataURL('image/png'));
    return out;
  }

  function printNote() {
    saveNow(false);
    var n = editor.note;
    setTimeout(function () {
      var imgs = inkCanvases(n);
      var head = '<div style="margin:0 0 10px">' +
        '<div style="font-size:11px;color:#666">' + U.esc(U.fmtDate(n.date)) + ' · ' + U.esc(n.preacher || '') + '</div>' +
        '<h1 style="font-size:20px;margin:2px 0 4px">' + U.esc(n.title || '설교노트') + '</h1>' +
        '<div style="font-size:12px;color:#333">' + U.esc(n.refText || '') + '</div></div>';
      var memo = (n.text || '').trim() ? '<pre class="kbtext">' + U.esc(n.text) + '</pre>' : '';
      var pages = imgs.map(function (s, i) {
        return '<div class="pg"' + (i < imgs.length - 1 ? ' style="page-break-after:always"' : '') + '><img src="' + s + '"></div>';
      }).join('');
      var html = '<!doctype html><html><head><meta charset="utf-8"><title>' + U.esc(n.title || '설교노트') + '</title>' +
        '<style>@page{size:A4;margin:12mm}body{margin:0;font-family:\'Malgun Gothic\',\'Apple SD Gothic Neo\',sans-serif;color:#111}' +
        '.kbtext{white-space:pre-wrap;font-family:inherit;font-size:12pt;line-height:1.85;margin:0 0 10px}' +
        '.pg{page-break-inside:avoid}.pg img{width:100%;display:block}</style></head><body>' + head + memo + pages + '</body></html>';
      openPrint(html);
    }, 200);
  }

  function openPrint(html) {
    var w = window.open('', '_blank');
    if (!w) { U.toast('인쇄 창이 막혔습니다. 앱에서 열어 주세요'); return; }
    w.document.open();
    w.document.write(html);
    w.document.close();
    setTimeout(function () { try { w.focus(); w.print(); } catch (e) {} }, 500);
  }

  /* ── 원격 반영 ──────────────────────────────────────────────────────── */
  function applyRemoteNotes(docs) {
    return applyRemote(docs);
  }

  g.Notes = {
    list: list, listView: listView, newNote: newNote, openEditor: openEditor,
    remove: remove, applyRemote: applyRemoteNotes, refreshList: refreshList,
    save: save, openPrint: openPrint, autosave: queueSave, fitKb: fitKb,
    memoCount: memoCount, flashTextNote: flashTextNote, showTextNote: showTextNote,
    foldTextNote: foldTextNote, addPage: addPage
  };
})(window);
