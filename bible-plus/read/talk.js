/* ============================================================================
   말씀 묵상 나눔방 (talk.js) — 성경통독 · 성경통독노트 공통
   ----------------------------------------------------------------------------
   · 시트의 공개 자료(kind 'note', doc.type 'talk')로 오가므로 모임원끼리
     여러 기기에서 같은 나눔방을 본다. 자료는 서버에서 AES-256-GCM 으로 암호화된다.
   · 서버(Apps Script)는 'note' 종류를 공개 자료로 함께 보여 주므로
     서버 코드를 고치지 않고 그대로 쓴다. (쪽지 gmsg 와 같은 방식)
       talk      : 나눔방 메시지 (본문·큰 이모티콘·본문 태그·답장)
       tnotice   : 공지사항 (관리자가 한 개)
       talkdel   : 관리자가 남의 글을 지울 때 남기는 표시
       reaction  : 말풍선 이모지 반응 (target 'talk:<메시지 id>')
   ========================================================================== */
(function () {
  'use strict';
  var S = Store.S;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  function br() { return window.__BIBLE_TALK__ || {}; }
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); };
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function nowIso() { return new Date().toISOString(); }
  function uid(p) { return (p || 'tl') + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function toast(m, ms) { if (br().toast) br().toast(m, ms); }

  var STICKERS = [
    { k: 'amen', e: '🙏', l: '아멘!', bg: '#fff8e3' },
    { k: 'hallel', e: '🙌', l: '할렐루야!', bg: '#eaf5ea' },
    { k: 'love', e: '❤️', l: '사랑합니다', bg: '#fdecec' },
    { k: 'grace', e: '✨', l: '은혜로워요', bg: '#fdf6e0' },
    { k: 'done', e: '📖', l: '오늘 말씀 완료!', bg: '#eaf1f7' },
    { k: 'clap', e: '👏', l: '너무 잘하셨어요', bg: '#eef1fb' }
  ];
  var EMO = [
    { name: '은혜·믿음', list: ['🙏', '👏', '❤️', '🧡', '💛', '💚', '💙', '💜', '✨', '🌟', '📖', '✝️', '🕊️', '⛪', '🕯️', '🌈'] },
    { name: '표정·마음', list: ['😊', '😄', '😁', '🥰', '😍', '🤩', '😂', '😭', '👍', '🔥', '🎉', '🙌', '💪', '😇', '🤗', '🥹'] }
  ];
  var PHRASES = [
    '오늘 말씀 함께 나눠 주셔서 감사합니다 🙏',
    '말씀 안에서 평안한 하루 되세요 😊',
    '함께 읽어 주셔서 감사합니다. 은혜입니다 ✨',
    '기도로 함께하겠습니다 🙏',
    '오늘도 말씀 붙들고 힘내세요 💪',
    '할렐루야! 좋은 나눔 감사합니다 🙌',
    '마음에 남은 구절을 편하게 올려 주세요 📖',
    '오늘 통독 완료! 수고하셨어요 👏'
  ];

  var UI = { panel: '', tab: 'sticker', cat: 0, reply: null, draft: '', reactFor: '', atBottom: true, noticeOpen: false };

  function gid() { return (br().modeId && br().modeId()) || ''; }
  function roomName() { return gid() ? ((br().modeName && br().modeName()) || '모임') : '공동체'; }
  function meId() { return (S.me && S.me.id) || ''; }
  function meName() { return (S.me && S.me.name) || '성도'; }
  function isAdmin() { return !!(br().isAdmin && br().isAdmin()); }

  /* ------------------------------------------------ 시간 표시 */
  function fmtTime(iso, withDate) {
    var d = new Date(iso); if (isNaN(d.getTime())) return '';
    var h = d.getHours(), m = d.getMinutes();
    var ap = h < 12 ? '오전' : '오후';
    var h12 = h % 12; if (!h12) h12 = 12;
    var t = ap + ' ' + h12 + ':' + pad2(m);
    if (withDate) return pad2(d.getMonth() + 1) + '/' + pad2(d.getDate()) + ' ' + pad2(h) + ':' + pad2(m);
    var n = new Date();
    var same = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
    return same ? t : pad2(d.getMonth() + 1) + '/' + pad2(d.getDate()) + ' ' + t;
  }
  function dayKey(iso) { var d = new Date(iso); return isNaN(d.getTime()) ? '' : d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function dayLabel(key) {
    if (!key) return '';
    var t = new Date();
    var today = t.getFullYear() + '-' + pad2(t.getMonth() + 1) + '-' + pad2(t.getDate());
    var y = new Date(t.getTime() - 86400000);
    var yest = y.getFullYear() + '-' + pad2(y.getMonth() + 1) + '-' + pad2(y.getDate());
    if (key === today) return '오늘';
    if (key === yest) return '어제';
    var p = key.split('-');
    var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    return Number(p[0]) + '년 ' + Number(p[1]) + '월 ' + Number(p[2]) + '일 (' + '일월화수목금토'.charAt(d.getDay()) + ')';
  }
  function preview(txt, n) { var s = String(txt == null ? '' : txt).replace(/\s+/g, ' ').trim(); return s.length > (n || 60) ? s.slice(0, n || 60) + '…' : s; }
  function stickerOf(k) { for (var i = 0; i < STICKERS.length; i++) if (STICKERS[i].k === k) return STICKERS[i]; return null; }
  function initials(name) { var s = String(name || '성도').trim(); return s ? s.slice(0, 1) : '성'; }

  /* ------------------------------------------------ 자료 모으기 */
  function allNoteRows() {
    var map = {};
    Store.list('note').forEach(function (r) {
      if (!r.doc) return;
      map[r.id] = { id: r.id, doc: r.doc, mine: true };
    });
    (S.community || []).forEach(function (c) {
      if (c.kind !== 'note' || !c.doc) return;
      if (c.uid && c.uid === meId()) return;
      if (!map[c.id]) map[c.id] = { id: c.id, doc: c.doc, uid: c.uid, mine: false };
    });
    return map;
  }
  function allReactionRows() {
    var out = [];
    Store.list('reaction').forEach(function (r) { if (r.doc) out.push({ doc: r.doc, uid: meId() }); });
    (S.community || []).forEach(function (c) { if (c.kind === 'reaction' && c.doc) out.push({ doc: c.doc, uid: c.uid }); });
    return out;
  }

  function snapshot() {
    var room = gid();
    var rows = allNoteRows();
    var hidden = {}, notice = null, msgs = [];
    Object.keys(rows).forEach(function (id) {
      var d = rows[id].doc || {};
      if (d.type === 'talkdel' && d.target) hidden[d.target] = 1;
    });
    Object.keys(rows).forEach(function (id) {
      var r = rows[id], d = r.doc || {};
      if (String(d.gid || '') !== String(room)) return;
      if (d.type === 'tnotice') {
        var at = String(d.updatedAt || d.createdAt || '');
        if (!notice || at > notice.at) notice = { id: id, doc: d, mine: r.mine, at: at };
        return;
      }
      if (d.type !== 'talk') return;
      if (hidden[id]) return;
      msgs.push(r);
    });
    msgs.sort(function (a, b) {
      var c = String((a.doc && a.doc.createdAt) || '').localeCompare(String((b.doc && b.doc.createdAt) || ''));
      return c || String(a.id).localeCompare(String(b.id));
    });
    /* 반응 — target 'talk:<id>' */
    var reacts = {};
    allReactionRows().forEach(function (x) {
      var d = x.doc || {};
      var tg = String(d.target || '');
      if (tg.indexOf('talk:') !== 0) return;
      var mid = tg.slice(5), em = String(d.type || '');
      if (!mid || !em) return;
      reacts[mid] = reacts[mid] || {};
      reacts[mid][em] = reacts[mid][em] || [];
      var u = x.uid || d.uid || '';
      if (u && reacts[mid][em].indexOf(u) < 0) reacts[mid][em].push(u);
    });
    return { rows: rows, hidden: hidden, notice: notice, msgs: msgs, reacts: reacts };
  }

  /* ------------------------------------------------ 화면 뼈대 */
  function root() { return $('#view-talk'); }
  function wrap() { return $('#talkWrap'); }
  function setHeight() {
    var w = wrap(), tb = document.querySelector('.topbar');
    if (!w) return;
    var top = tb ? Math.round(tb.getBoundingClientRect().bottom) : 0;
    if (top < 0) top = 0;
    document.documentElement.style.setProperty('--talk-top', top + 'px');
    var h = Math.max(320, (window.innerHeight || 640) - top);
    w.style.height = h + 'px';
  }
  function ensureShell() {
    if (wrap()) return wrap();
    var r = root(); if (!r) return null;
    r.innerHTML =
      '<div class="talkwrap" id="talkWrap">' +
        '<div class="talk-top"><div class="tk-h" id="talkHead"></div><div id="talkNotice"></div></div>' +
        '<div class="talk-msgs" id="talkMsgs"></div>' +
        '<div id="talkPanel"></div>' +
        '<div class="talk-compose" id="talkCompose">' +
          '<div id="talkReplyBar"></div>' +
          '<div class="tk-inputbox">' +
            '<input id="talkInput" type="text" autocomplete="off" placeholder="메시지 입력" enterkeyhint="send">' +
            '<div class="tk-tools">' +
              '<button type="button" class="tk-emoji-btn" data-act="talk-emoji" title="이모티콘" aria-label="이모티콘">😊</button>' +
              '<button type="button" class="tk-chip" id="talkChip" data-act="talk-ref" title="오늘 읽은 본문 붙이기"><span>📖</span><b id="talkChipLbl"></b></button>' +
              '<span class="tk-sp"></span>' +
              '<button type="button" class="tk-send" id="talkSend" data-act="talk-send">전송</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>';
    var inp = $('#talkInput');
    if (inp) {
      inp.addEventListener('input', function () { UI.draft = inp.value; });
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
      });
    }
    var msgs = $('#talkMsgs');
    if (msgs) msgs.addEventListener('scroll', function () {
      UI.atBottom = (msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight) < 40;
    });
    window.addEventListener('resize', setHeight);
    return wrap();
  }

  /* ------------------------------------------------ 머리말 */
  function renderHead(s) {
    var box = $('#talkHead'); if (!box) return;
    var n = (br().memberCount && br().memberCount()) || 0;
    box.innerHTML =
      '<div class="tk-ava" aria-hidden="true">💬</div>' +
      '<div class="tk-t"><b>말씀 묵상 나눔방</b>' +
        '<span>👥 ' + (n ? n + '명' : '성도') + ' · ' + esc(roomName()) + '</span></div>' +
      '<div class="tk-btns">' +
        (isAdmin() ? '<button type="button" class="tk-noticebtn" data-act="talk-notice"><span aria-hidden="true">📢</span><span class="lbl">공지</span></button>' : '') +
        '<button type="button" data-act="talk-phrases"><span aria-hidden="true">✏️</span><span class="lbl">문구</span></button>' +
        '<button type="button" class="tk-refresh" data-act="talk-refresh" title="새로고침" aria-label="새로고침">🔄</button>' +
      '</div>';
  }

  function renderNotice(s) {
    var box = $('#talkNotice'); if (!box) return;
    if (!s.notice) {
      box.innerHTML = isAdmin()
        ? '<div class="tk-notice empty" data-act="talk-notice"><div class="tn-h"><b>📌 공지사항</b><span>아직 공지가 없습니다 · 눌러서 남기기</span></div></div>'
        : '';
      return;
    }
    var d = s.notice.doc || {};
    var body = String(d.body || '');
    var long = body.length > 110 || body.split('\n').length > 3;
    var cls = (long && !UI.noticeOpen) ? ' clamp' : '';
    box.innerHTML = '<div class="tk-notice">' +
      '<div class="tn-h"><b>📌 공지사항</b><span>' + esc(d.author || '관리자') + ' · ' + esc(fmtTime(d.updatedAt || d.createdAt, true)) + '</span>' +
        (isAdmin() ? '<button type="button" class="tn-edit" data-act="talk-notice">수정</button>' : '') + '</div>' +
      '<div class="tn-b' + cls + '">' + esc(body).replace(/\n/g, '<br>') + '</div>' +
      (long ? '<button type="button" class="tn-more" data-act="talk-notice-toggle">' + (UI.noticeOpen ? '접기 ▴' : '더 보기 ▾') + '</button>' : '') +
      '</div>';
  }

  /* ------------------------------------------------ 말풍선 */
  function bubbleHtml(r, s) {
    var d = r.doc || {};
    var mine = !!r.mine;
    var st = d.sticker ? stickerOf(d.sticker) : null;
    var reacts = (s.reacts && s.reacts[r.id]) || {};
    var emKeys = Object.keys(reacts).filter(function (k) { return reacts[k].length; });
    var quote = '';
    if (d.replyTo && (d.replyTo.text || d.replyTo.author)) {
      quote = '<div class="tm-quote"><b>' + esc(d.replyTo.author || '성도') + '</b>' + esc(preview(d.replyTo.text, 70)) + '</div>';
    }
    var refChip = (d.ref && d.ref.label) ? '<div class="tm-ref">📖 ' + esc(d.ref.label) + '</div>' : '';
    var inner;
    if (st) {
      inner = '<div class="tm-sticker"><span class="e">' + st.e + '</span><span class="l">' + esc(st.l) + '</span></div>';
    } else {
      inner = '<div class="tm-text">' + esc(d.body || '').replace(/\n/g, '<br>') + '</div>';
    }
    var reHtml = emKeys.length ? '<div class="tm-reacts">' + emKeys.map(function (em) {
      var on = reacts[em].indexOf(meId()) >= 0;
      return '<button type="button" class="re-chip' + (on ? ' on' : '') + '" data-act="talk-react-one" data-mid="' + esc(r.id) + '" data-em="' + esc(em) + '">' +
        esc(em) + ' <b>' + reacts[em].length + '</b></button>';
    }).join('') + '</div>' : '';
    var acts = '<div class="tm-acts">' +
      '<button type="button" data-act="talk-reply" data-mid="' + esc(r.id) + '">답장</button>' +
      (mine ? '<button type="button" data-act="talk-edit" data-mid="' + esc(r.id) + '">수정</button>' +
              '<button type="button" data-act="talk-del" data-mid="' + esc(r.id) + '">삭제</button>'
            : (isAdmin() ? '<button type="button" data-act="talk-del" data-mid="' + esc(r.id) + '">관리자 삭제</button>' : '')) +
      '<button type="button" class="tm-emo" data-act="talk-react-open" data-mid="' + esc(r.id) + '" title="이모지 반응" aria-label="이모지 반응">😊+</button>' +
      '<span class="tm-time">' + esc(fmtTime(d.createdAt)) + (d.editedAt ? ' · 고침' : '') + '</span>' +
      '</div>';
    return '<div class="tmsg' + (mine ? ' me' : '') + '" data-row="' + esc(r.id) + '">' +
      (mine ? '' : '<div class="tm-ava">' + esc(initials(d.author)) + '</div>') +
      '<div class="tm-col">' +
        (mine ? '' : '<div class="tm-name">' + esc(d.author || '성도') + '</div>') +
        '<div class="tm-bubble' + (st ? ' sticker' : '') + '">' + quote + inner + refChip + '</div>' +
        reHtml + acts +
      '</div></div>';
  }

  function renderMsgs(s) {
    var box = $('#talkMsgs'); if (!box) return;
    var atBottom = UI.atBottom;
    var prevTop = box.scrollTop;
    if (!s.msgs.length) {
      box.innerHTML = '<div class="tk-empty"><div class="e">💬</div>' +
        '<b>말씀 묵상 나눔방</b>' +
        '<p>오늘 읽은 본문에서 마음에 남은 한 구절을<br>편하게 올려 서로를 격려해 주세요.</p></div>';
      return;
    }
    var html = '', lastDay = '';
    s.msgs.forEach(function (r) {
      var k = dayKey((r.doc || {}).createdAt);
      if (k && k !== lastDay) { lastDay = k; html += '<div class="tk-day"><span>' + esc(dayLabel(k)) + '</span></div>'; }
      html += bubbleHtml(r, s);
    });
    box.innerHTML = html;
    if (atBottom) box.scrollTop = box.scrollHeight;
    else box.scrollTop = prevTop;
  }

  /* ------------------------------------------------ 이모티콘 판 */
  function renderPanel() {
    var box = $('#talkPanel'); if (!box) return;
    if (!UI.panel) { box.innerHTML = ''; return; }
    var reactMode = !!UI.reactFor;
    var tabs = reactMode
      ? '<div class="tk-panel-tabs"><button type="button" class="on">😊 반응 고르기</button>' +
        '<button type="button" class="tk-x" data-act="talk-panel-close" aria-label="닫기">✕</button></div>'
      : '<div class="tk-panel-tabs">' +
        '<button type="button" class="' + (UI.tab === 'sticker' ? 'on' : '') + '" data-act="talk-emoji-tab" data-tab="sticker">✨ 큰 이모티콘</button>' +
        '<button type="button" class="' + (UI.tab === 'emo' ? 'on' : '') + '" data-act="talk-emoji-tab" data-tab="emo">😊 공개 이모티콘</button>' +
        '<button type="button" class="tk-x" data-act="talk-panel-close" aria-label="닫기">✕</button></div>';
    var body = '';
    if (!reactMode && UI.tab === 'sticker') {
      body = '<div class="stk-grid">' + STICKERS.map(function (s) {
        return '<button type="button" class="stk" data-act="talk-sticker" data-k="' + s.k + '" style="background:' + s.bg + '">' +
          '<span class="e">' + s.e + '</span><span class="l">' + esc(s.l) + '</span></button>';
      }).join('') + '</div>';
    } else {
      body = EMO.map(function (cat, ci) {
        return '<div class="emo-cat">' + esc(cat.name) + '</div><div class="emo-grid">' + cat.list.map(function (em) {
          return '<button type="button" data-act="' + (reactMode ? 'talk-react-one' : 'talk-emoji-add') + '" data-em="' + esc(em) + '"' +
            (reactMode ? ' data-mid="' + esc(UI.reactFor) + '"' : '') + '>' + em + '</button>';
        }).join('') + '</div>';
      }).join('');
    }
    box.innerHTML = '<div class="tk-panel">' + tabs + '<div class="tk-panel-body">' + body + '</div></div>';
  }

  /* ------------------------------------------------ 입력칸 */
  function renderCompose() {
    var bar = $('#talkReplyBar');
    if (bar) {
      bar.innerHTML = UI.reply
        ? '<div class="tk-replybanner"><span class="rb">↩ ' + esc(UI.reply.author || '성도') + '</span>' +
          '<span class="rt">' + esc(preview(UI.reply.text, 46)) + '</span>' +
          '<button type="button" data-act="talk-reply-cancel" aria-label="답장 취소">✕</button></div>'
        : '';
    }
    var chip = $('#talkChip'), lbl = $('#talkChipLbl');
    var ref = (br().todayRef && br().todayRef()) || '';
    if (chip && lbl) {
      if (ref) {
        chip.classList.remove('hidden');
        lbl.textContent = UI.ref ? UI.ref : ref;
        chip.classList.toggle('on', !!UI.ref);
        chip.setAttribute('data-ref', ref);
        chip.title = UI.ref ? '본문 태그 뺄까요?' : '오늘 읽은 본문을 붙입니다';
      } else if (UI.ref) {
        chip.classList.remove('hidden');
        lbl.textContent = UI.ref;
        chip.classList.add('on');
      } else {
        chip.classList.add('hidden');
      }
    }
    var inp = $('#talkInput');
    if (inp && document.activeElement !== inp) inp.value = UI.draft || '';
  }

  /* ------------------------------------------------ 그리기 */
  function render(opts) {
    if (!ensureShell()) return;
    setHeight();
    var s = snapshot();
    renderHead(s);
    renderNotice(s);
    renderMsgs(s);
    renderPanel();
    renderCompose();
    if (opts && opts.scroll) { var box = $('#talkMsgs'); if (box) box.scrollTop = box.scrollHeight; UI.atBottom = true; }
  }

  function scrollBottom() { var box = $('#talkMsgs'); if (box) { box.scrollTop = box.scrollHeight; UI.atBottom = true; } }

  /* ------------------------------------------------ 보내기 */
  function roomDoc(extra) {
    var d = { type: 'talk', gid: gid(), author: meName(), authorId: meId(), createdAt: nowIso() };
    return Object.assign(d, extra || {});
  }
  function send() {
    var inp = $('#talkInput');
    var txt = (inp ? inp.value : UI.draft) || '';
    txt = txt.trim();
    if (!txt) { toast('메시지를 입력해 주세요'); if (inp) inp.focus(); return; }
    var extra = { body: txt };
    if (UI.ref) extra.ref = { label: UI.ref };
    if (UI.reply) extra.replyTo = { id: UI.reply.id, author: UI.reply.author, text: UI.reply.text };
    var doc = roomDoc(extra);
    Store.save('note', uid('tl'), doc, 'public');
    UI.draft = ''; UI.ref = ''; UI.reply = null; UI.panel = '';
    if (inp) inp.value = '';
    UI.atBottom = true;
    render({ scroll: true });
    toast('나눔방에 올렸습니다');
  }
  function sendSticker(k) {
    var st = stickerOf(k); if (!st) return;
    var doc = roomDoc({ body: st.l, sticker: k });
    if (UI.ref) doc.ref = { label: UI.ref };
    if (UI.reply) doc.replyTo = { id: UI.reply.id, author: UI.reply.author, text: UI.reply.text };
    Store.save('note', uid('tl'), doc, 'public');
    UI.reply = null; UI.ref = '';
    UI.panel = ''; UI.atBottom = true;
    render({ scroll: true });
    toast(st.e + ' ' + st.l);
  }

  /* ------------------------------------------------ 답장·수정·삭제 */
  function rowById(id) { return allNoteRows()[id] || null; }
  function setReply(id) {
    var r = rowById(id); if (!r) return;
    var d = r.doc || {};
    UI.reply = { id: id, author: d.author || '성도', text: d.sticker ? ((stickerOf(d.sticker) || {}).l || d.body || '') : (d.body || '') };
    renderCompose();
    var inp = $('#talkInput'); if (inp) inp.focus();
  }
  function toggleRef() {
    var ref = (br().todayRef && br().todayRef()) || '';
    if (!ref && !UI.ref) { toast('오늘 읽는 본문이 없습니다'); return; }
    UI.ref = UI.ref ? '' : ref;
    renderCompose();
    if (UI.ref) toast('본문 태그를 붙였습니다 · ' + UI.ref);
  }
  function delMsg(id) {
    var r = rowById(id); if (!r) return;
    var mine = !!r.mine;
    if (!mine && !isAdmin()) return;
    var msg = mine ? '이 글을 지울까요?' : '이 글을 관리자 권한으로 지울까요?';
    if (!confirm(msg)) return;
    if (mine) Store.del('note', id);
    else Store.save('note', 'td-' + id, { type: 'talkdel', target: id, by: meName(), at: nowIso() }, 'public');
    toast('지웠습니다');
    render();
  }
  function editMsg(id) {
    var r = rowById(id); if (!r || !r.mine) return;
    var d = r.doc || {};
    if (d.sticker) { toast('큰 이모티콘은 지우고 다시 보내 주세요'); return; }
    if (!br().openModal) return;
    br().openModal('<div class="modal-head"><h3>글 수정</h3><button class="iconbtn" data-act="talk-modal-close">✕</button></div>' +
      '<div class="row"><label class="f">내용</label><textarea id="tkEdit" placeholder="내용을 적어 주세요.">' + esc(d.body || '') + '</textarea></div>' +
      (d.ref && d.ref.label ? '<p class="muted small">📖 ' + esc(d.ref.label) + '</p>' : '') +
      '<div class="modal-foot"><button class="btn x" data-act="talk-modal-close">취소</button>' +
      '<button class="btn" data-act="talk-edit-save" data-mid="' + esc(id) + '">수정 저장</button></div>');
  }
  function editSave(id) {
    var ta = $('#tkEdit'); if (!ta) return;
    var body = ta.value.trim();
    if (!body) { toast('내용을 적어 주세요'); return; }
    var r = rowById(id); if (!r || !r.mine) return;
    var doc = Object.assign({}, r.doc, { body: body, editedAt: nowIso() });
    Store.save('note', id, doc, 'public');
    if (br().closeModal) br().closeModal();
    render();
    toast('글을 고쳤습니다');
  }

  /* ------------------------------------------------ 공지·문구 */
  function openNotice() {
    if (!isAdmin()) { toast('공지는 관리자만 남길 수 있습니다'); return; }
    if (!br().openModal) return;
    var s = snapshot();
    var cur = s.notice ? (s.notice.doc || {}).body || '' : '';
    br().openModal('<div class="modal-head"><h3>📢 공지사항 · ' + esc(roomName()) + '</h3><button class="iconbtn" data-act="talk-modal-close">✕</button></div>' +
      '<p class="muted small" style="margin-top:0">나눔방 위쪽에 고정되어 모든 성도가 봅니다.</p>' +
      '<div class="row"><label class="f">공지 내용</label><textarea id="tkNotice" placeholder="예) 이번 주는 사무엘상 말씀을 함께 읽습니다. 매일 은혜받은 한 구절을 나눠 주세요.">' + esc(cur) + '</textarea></div>' +
      '<div class="modal-foot"><button class="btn x" data-act="talk-modal-close">취소</button>' +
      '<button class="btn" data-act="talk-notice-save">' + (cur ? '공지 수정' : '공지 올리기') + '</button></div>');
  }
  function saveNotice() {
    var ta = $('#tkNotice'); if (!ta) return;
    var body = ta.value.trim();
    if (!body) { toast('공지 내용을 적어 주세요'); return; }
    var id = 'tn-' + (gid() || 'all');
    var prev = Store.get('note', id) || {};
    var doc = Object.assign({}, prev, {
      type: 'tnotice', gid: gid(), body: body, author: '관리자', authorId: meId(),
      createdAt: prev.createdAt || nowIso(), updatedAt: nowIso()
    });
    Store.save('note', id, doc, 'public');
    if (br().closeModal) br().closeModal();
    render();
    toast('공지를 올렸습니다');
  }
  function openPhrases() {
    if (!br().openModal) return;
    br().openModal('<div class="modal-head"><h3>✏️ 자주 쓰는 문구</h3><button class="iconbtn" data-act="talk-modal-close">✕</button></div>' +
      '<p class="muted small" style="margin-top:0">누르면 입력창에 들어갑니다. 고쳐서 보내도 됩니다.</p>' +
      '<div class="tk-phrases">' + PHRASES.map(function (p) {
        return '<button type="button" class="tk-phrase" data-act="talk-phrase" data-txt="' + esc(p) + '">' + esc(p) + '</button>';
      }).join('') + '</div>' +
      '<div class="modal-foot"><span></span><button class="btn x" data-act="talk-modal-close">닫기</button></div>');
  }
  function usePhrase(txt) {
    UI.draft = (UI.draft ? UI.draft.replace(/\s+$/, '') + ' ' : '') + txt;
    var inp = $('#talkInput'); if (inp) inp.value = UI.draft;
    if (br().closeModal) br().closeModal();
    renderCompose();
    if (inp) inp.focus();
  }

  /* ------------------------------------------------ 이모지 반응 */
  function reactionId(mid, u) { return 'tr-' + mid + '-' + (u || 'me'); }
  function myReaction(mid) {
    var u = meId();
    var found = null;
    allReactionRows().forEach(function (x) {
      var d = x.doc || {};
      if (String(d.target) !== 'talk:' + mid) return;
      if ((x.uid || d.uid) === u && !found) found = { id: 'tr-' + mid + '-' + u, em: String(d.type || '') };
    });
    return found;
  }
  function reactOne(mid, em) {
    if (!mid || !em) return;
    var cur = myReaction(mid);
    var rid = reactionId(mid, meId());
    if (cur && cur.em === em) {
      Store.del('reaction', rid);
      toast('반응을 뺐습니다');
    } else {
      Store.save('reaction', rid, { target: 'talk:' + mid, type: em, uid: meId(), at: nowIso() }, 'public');
      toast(em + ' 반응을 남겼습니다');
    }
    UI.reactFor = ''; UI.panel = '';
    render();
  }

  /* ------------------------------------------------ 새로고침·자동 확인 */
  function refresh(silent) {
    if (!br().sync) return;
    br().sync().then(function () {
      render();
      if (!silent) toast('새로 고쳤습니다');
    });
  }
  setInterval(function () {
    var box = root();
    if (!box || box.classList.contains('hidden')) return;
    if (document.hidden || !S.token) return;
    if (!br().sync) return;
    br().sync().then(function () { if (wrap()) render(); });
  }, 20000);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) return;
    var box = root();
    if (box && !box.classList.contains('hidden') && br().sync) br().sync().then(function () { if (wrap()) render(); });
  });

  /* ------------------------------------------------ 클릭 (이 방 안에서만) */
  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-act]');
    if (!t) return;
    var act = t.getAttribute('data-act');
    if (act.indexOf('talk-') !== 0) return;
    if (act === 'talk-refresh') { e.preventDefault(); refresh(false); return; }
    if (act === 'talk-notice') { e.preventDefault(); openNotice(); return; }
    if (act === 'talk-notice-toggle') { e.preventDefault(); UI.noticeOpen = !UI.noticeOpen; renderNotice(snapshot()); setHeight(); return; }
    if (act === 'talk-notice-save') { e.preventDefault(); saveNotice(); return; }
    if (act === 'talk-phrases') { e.preventDefault(); openPhrases(); return; }
    if (act === 'talk-phrase') { e.preventDefault(); usePhrase(t.getAttribute('data-txt') || ''); return; }
    if (act === 'talk-modal-close') { e.preventDefault(); if (br().closeModal) br().closeModal(); return; }
    if (act === 'talk-emoji') {
      e.preventDefault();
      UI.reactFor = '';
      UI.panel = UI.panel ? '' : 'on';
      renderPanel();
      return;
    }
    if (act === 'talk-panel-close') { e.preventDefault(); UI.panel = ''; UI.reactFor = ''; renderPanel(); return; }
    if (act === 'talk-emoji-tab') { e.preventDefault(); UI.tab = t.getAttribute('data-tab') || 'sticker'; renderPanel(); return; }
    if (act === 'talk-sticker') { e.preventDefault(); sendSticker(t.getAttribute('data-k')); return; }
    if (act === 'talk-emoji-add') {
      e.preventDefault();
      var em = t.getAttribute('data-em') || '';
      UI.draft = (UI.draft || '') + em;
      var inp0 = $('#talkInput'); if (inp0) { inp0.value = UI.draft; inp0.focus(); }
      return;
    }
    if (act === 'talk-react-open') {
      e.preventDefault();
      UI.reactFor = t.getAttribute('data-mid') || '';
      UI.panel = 'on';
      renderPanel();
      return;
    }
    if (act === 'talk-react-one') { e.preventDefault(); reactOne(t.getAttribute('data-mid'), t.getAttribute('data-em')); return; }
    if (act === 'talk-reply') { e.preventDefault(); setReply(t.getAttribute('data-mid')); return; }
    if (act === 'talk-reply-cancel') { e.preventDefault(); UI.reply = null; renderCompose(); return; }
    if (act === 'talk-ref') { e.preventDefault(); toggleRef(); return; }
    if (act === 'talk-send') { e.preventDefault(); send(); return; }
    if (act === 'talk-edit') { e.preventDefault(); editMsg(t.getAttribute('data-mid')); return; }
    if (act === 'talk-edit-save') { e.preventDefault(); editSave(t.getAttribute('data-mid')); return; }
    if (act === 'talk-del') { e.preventDefault(); delMsg(t.getAttribute('data-mid')); return; }
  }, true);

  window.Talk = { render: render, scrollBottom: scrollBottom, refresh: refresh, state: UI };
})();
