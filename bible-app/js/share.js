/* ============================================================================
   share.js — 🔗 내가 고른 설교노트만 선택 공유 (기본은 모두 비공개)
   ----------------------------------------------------------------------------
   · 공유를 켠 노트만 서버(시트 「공유」)에 암호문으로 한 벌 올라간다.
   · 링크(?share=코드)를 받은 사람은 로그인 없이 그 노트만 열어 보고
     '내 노트로 복사'로 자기 노트에 담을 수 있다.
   · 공유를 끄면 시트에서 그 줄이 바로 지워진다(링크도 그 즉시 열리지 않는다).
   ========================================================================== */
(function (g) {
  'use strict';

  function baseUrl() {
    var u = location.origin + location.pathname;
    return u.replace(/index\.html$/, '');
  }
  function link(code) { return baseUrl() + '?share=' + encodeURIComponent(code); }
  function queryCode() {
    try { return (new URLSearchParams(location.search).get('share') || '').trim(); } catch (e) { return ''; }
  }

  function docFrom(note, ink) {
    var d = {
      v: 1, noteId: note.id, title: note.title || '', date: note.date || '',
      preacher: note.preacher || '', refText: note.refText || '', version: note.version || 'NKRV',
      text: note.text || '', summary: note.summary || null, ink: !!ink, at: new Date().toISOString()
    };
    if (ink) {
      d.pages = (note.pages || []).map(function (p) { return { bg: p.bg || 'line', strokes: (p.strokes || []).map(function (s) {
        return { t: s.t, c: s.c, w: s.w, p: (s.p || []).map(function (q) { return [Math.round(q[0] * 10) / 10, Math.round(q[1] * 10) / 10, q[2] || 1]; }) };
      }) }; });
    }
    return d;
  }

  /* ── 공유 켜기 / 끄기 ─────────────────────────────────────────────────── */
  function enable(note, ink) {
    if (!Sync.token()) return Promise.resolve({ ok: false, message: '로그인해 주세요' });
    var doc = docFrom(note, ink);
    return Sync.shareSave(doc, (note.share && note.share.code) || '').then(function (j) {
      if (!j || !j.ok) return j || { ok: false, message: '공유하지 못했습니다' };
      note.share = { code: j.code, at: new Date().toISOString(), ink: !!ink };
      return Notes.save(note).then(function () { return { ok: true, code: j.code }; });
    });
  }

  function disable(note) {
    var code = note.share && note.share.code;
    if (!code) { note.share = null; return Promise.resolve({ ok: true }); }
    return Sync.shareDelete(code).then(function (j) {
      if (j && j.ok) { note.share = null; return Notes.save(note).then(function () { return j; }); }
      return j || { ok: false, message: '공유를 끄지 못했습니다' };
    });
  }

  function sheet(note) {
    var on = !!(note.share && note.share.code);
    var lk = on ? link(note.share.code) : '';
    var h = ['<h3>🔗 설교노트 공유</h3>',
      '<div class="tiny muted" style="margin:-4px 0 10px">설교노트는 기본이 <b>비공개</b>입니다. 공유를 켠 노트만 링크로 열립니다.</div>'];
    if (on) {
      h.push('<div class="share-box"><div class="tiny muted">공유 주소</div>' +
        '<div class="share-link" id="shLink">' + U.esc(lk) + '</div>' +
        '<div class="tiny muted mt8">' + (note.share.ink ? '글 · 핵심정리 · 필기 그림' : '글 · 핵심정리') +
        '을 함께 공유 중' + (note.share.at ? ' · ' + U.fmtTime(note.share.at) : '') + '</div></div>');
      h.push('<div class="row wrap" style="gap:6px;margin-top:10px">' +
        '<button class="btn sm" id="shCopy">주소 복사</button>' +
        '<button class="btn sm ghost" id="shSend">카톡·문자로 보내기</button>' +
        '<button class="btn sm line" id="shOpen">미리 보기</button></div>');
      h.push('<button class="btn block line mt14" id="shOff" style="color:#b4472e">공유 끄기 (링크 즉시 삭제)</button>');
    } else {
      h.push('<label class="opt" style="gap:8px"><input type="checkbox" id="shInk"> <span>필기 그림(손글씨)도 함께 공유</span></label>');
      h.push('<div class="tiny muted" style="margin:0 0 10px 10px">끄면 글·핵심 정리만 공유합니다(가볍고 빠릅니다).</div>');
      h.push('<button class="btn block" id="shOn">🔗 공유 켜기</button>');
    }
    var b = U.sheet(h.join(''));
    if (on) {
      U.$('#shCopy', b).onclick = function () { copy(lk); };
      U.$('#shSend', b).onclick = function () { send(lk, note); };
      U.$('#shOpen', b).onclick = function () { U.closeSheet(); viewer(note.share.code); };
      U.$('#shOff', b).onclick = function () {
        if (!confirm('공유를 끌까요? 링크가 곧바로 열리지 않고 시트의 공유본도 지워집니다.')) return;
        disable(note).then(function (j) {
          U.closeSheet();
          U.toast(j && j.ok ? '공유를 껐습니다(링크 삭제)' : ((j && j.message) || '공유를 끄지 못했습니다'));
          Notes.refreshList();
        });
      };
    } else {
      U.$('#shOn', b).onclick = function () {
        var ink = !!U.$('#shInk', b).checked;
        this.disabled = true; this.textContent = '공유 준비 중…';
        enable(note, ink).then(function (j) {
          U.closeSheet();
          if (j && j.ok) { U.toast('공유를 켰습니다'); sheet(note); }
          else U.toast((j && j.message) || '공유하지 못했습니다');
          Notes.refreshList();
        });
      };
    }
  }

  function copy(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { U.toast('주소를 복사했습니다'); },
        function () { U.toast('복사하지 못했습니다. 주소를 길게 눌러 복사해 주세요'); });
      return;
    }
    try {
      var t = document.createElement('textarea');
      t.value = text; t.style.position = 'fixed'; t.style.opacity = '0';
      document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove();
      U.toast('주소를 복사했습니다');
    } catch (e) { U.toast('복사하지 못했습니다'); }
  }

  function send(lk, note) {
    var txt = (note.title || '설교노트') + (note.date ? ' · ' + U.fmtDate(note.date) : '') + '\n' + lk;
    if (navigator.share) {
      navigator.share({ title: note.title || '설교노트', text: txt, url: lk }).catch(function () {});
    } else { copy(txt); }
  }

  /* ── 공유 노트 열람 (로그인 없이) ────────────────────────────────────── */
  function viewer(code, opt) {
    opt = opt || {};
    code = String(code || '').trim();
    var v = U.$('#view');
    var tb = U.$('#tabbar');
    if (tb) tb.hidden = true;
    var back = U.$('#btnBack');
    if (back) back.hidden = false;
    if (U.$('#app').hidden) { U.$('#gate').hidden = true; U.$('#app').hidden = false; }
    App.setTitle('공유된 설교노트');
    App.setActs('');
    if (back) back.onclick = function () {
      if (opt.public) { location.href = baseUrl(); }
      else if (history.length > 1) history.back();
      else location.hash = '#/note';
    };
    v.innerHTML = '<div class="wrap"><div class="card center"><div class="muted">공유 노트를 불러오는 중…</div></div></div>';
    Sync.shareGet(code).then(function (j) {
      if (!j || !j.ok) {
        v.innerHTML = '<div class="wrap"><div class="card center"><div style="font-size:34px">🔒</div>' +
          '<b>' + U.esc((j && j.error === 'notfound') ? '이 공유는 닫혔거나 주소가 맞지 않습니다' : '공유 노트를 열지 못했습니다') + '</b>' +
          '<p class="small muted">' + U.esc((j && j.message) || '공유를 끄면 링크가 바로 닫힙니다.') + '</p>' +
          (opt.public ? '<a class="btn block mt14" href="' + U.esc(baseUrl()) + '">성경노트 앱 열기</a>' : '') +
          '</div></div>';
        return;
      }
      draw(j.doc, j.owner || '', code, opt, j);
    }).catch(function () {
      v.innerHTML = '<div class="wrap"><div class="card center muted">서버에 연결하지 못했습니다. 인터넷을 확인해 주세요.</div></div>';
    });
  }

  function draw(doc, ownerName, code, opt, meta) {
    doc = doc || {};
    var v = U.$('#view');
    var ink = (doc.ink && doc.pages && doc.pages.length) ? pagesHtml(doc.pages) : '';
    /* 글 안에 이미 핵심 정리를 넣어 두었으면 위에 또 보여 주지 않는다 */
    var hasBlock = /【\s*✨\s*핵심 정리/.test(doc.text || '');
    var sum = (!hasBlock && doc.summary && doc.summary.picks && doc.summary.picks.length) ?
      '<div class="sum-sec"><b>✨ 핵심 정리</b><ol class="sum-list">' +
      doc.summary.picks.map(function (t) { return '<li>' + U.esc(t) + '</li>'; }).join('') + '</ol>' +
      (doc.summary.keywords && doc.summary.keywords.length ?
        '<div class="sum-tags">' + doc.summary.keywords.slice(0, 10).map(function (w) { return '<span class="sum-tag">' + U.esc(w) + '</span>'; }).join('') + '</div>' : '') +
      '</div>' : '';
    var body = (doc.text || '').trim();
    v.innerHTML = '<div class="wrap">' +
      '<div class="card">' +
      '<div class="tiny muted">' + U.esc(ownerName || '성도') + ' 님이 공유한 설교노트' +
      (meta && meta.views ? ' · ' + meta.views + '번 열람' : '') + '</div>' +
      '<h2 class="sh-title">' + U.esc(doc.title || '(제목 없음)') + '</h2>' +
      '<div class="small muted">' + U.esc(U.fmtDate(doc.date)) + (doc.preacher ? ' · ' + U.esc(doc.preacher) : '') +
      (doc.refText ? ' · ' + U.esc(doc.refText) : '') + '</div>' +
      (doc.refText ? '<button class="linkbtn" id="shRef">본문 읽기 ›</button>' : '') +
      '</div>' +
      (sum ? '<div class="card">' + sum + '</div>' : '') +
      (body ? '<div class="card"><div class="sh-body">' + U.esc(body).replace(/\n/g, '<br>') + '</div></div>' : '') +
      (ink ? '<div class="card"><div class="tiny muted" style="margin-bottom:6px">손글씨 필기</div>' + ink + '</div>' : '') +
      '<div class="card">' +
      '<button class="btn block" id="shCopyNote">📥 내 노트로 복사</button>' +
      '<div class="extra-row" style="margin-top:8px">' +
      '<button class="btn sm ghost" id="shLinkCopy">주소 복사</button>' +
      '<button class="btn sm ghost" id="shShare">카톡·문자로 보내기</button>' +
      (opt.public ? '' : '<button class="btn sm line" id="shBack">‹ 돌아가기</button>') +
      '</div>' +
      '<div class="tiny muted" style="margin-top:8px">공유자는 언제든 공유를 끌 수 있고, 끄면 이 화면도 바로 닫힙니다.</div>' +
      '</div></div>';

    if (U.$('#shRef')) U.$('#shRef').onclick = function () {
      var r = U.parseRef(doc.refText);
      if (r) App.go('#/read/' + r.book + '/' + r.ch);
    };
    U.$('#shCopyNote').onclick = function () { copyToMyNotes(code, doc).then(function () { draw(doc, ownerName, code, opt, meta); }); };
    U.$('#shLinkCopy').onclick = function () { copy(link(code)); };
    U.$('#shShare').onclick = function () { send(link(code), doc); };
    if (U.$('#shBack')) U.$('#shBack').onclick = function () { App.go('#/note'); };
    /* 공유받은 필기를 그림으로 그린다 */
    var cs = U.$$('.sh-page canvas', v);
    cs.forEach(function (c, i) {
      var pg = doc.pages[i] || { strokes: [] };
      var ctx = c.getContext('2d');
      var sx = c.width / 1000, sy = c.height / 1414;
      ctx.setTransform(sx, 0, 0, sy, 0, 0);
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 1000, 1414);
      ctx.strokeStyle = '#dfe6ef'; ctx.lineWidth = 1;
      for (var y = 90; y < 1380; y += 42) { ctx.beginPath(); ctx.moveTo(40, y); ctx.lineTo(970, y); ctx.stroke(); }
      (pg.strokes || []).forEach(function (st) {
        ctx.globalCompositeOperation = st.t === 'pixel' ? 'destination-out' : 'source-over';
        ctx.globalAlpha = st.t === 'hl' ? 0.32 : (st.t === 'pencil' ? 0.72 : 1);
        ctx.strokeStyle = st.c || '#111'; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        var base = (st.w || 2) * (st.t === 'hl' ? 4.2 : 1);
        var p = st.p || [];
        if (p.length === 1) {
          ctx.beginPath(); ctx.arc(p[0][0], p[0][1], Math.max(0.6, base / 2), 0, Math.PI * 2);
          ctx.fillStyle = st.c || '#111'; ctx.fill();
        } else {
          for (var i = 1; i < p.length; i++) {
            ctx.lineWidth = Math.max(0.4, base);
            ctx.beginPath(); ctx.moveTo(p[i - 1][0], p[i - 1][1]); ctx.lineTo(p[i][0], p[i][1]); ctx.stroke();
          }
        }
      });
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    });
  }

  function pagesHtml(pages) {
    return '<div class="sh-pages">' + pages.map(function () {
      return '<div class="sh-page"><canvas width="500" height="707"></canvas></div>';
    }).join('') + '</div>';
  }

  /* ── 내 노트로 복사 ─────────────────────────────────────────────────── */
  function copyToMyNotes(code, doc) {
    if (!Sync.token()) {
      try { sessionStorage.setItem('ba.copyShare', code); } catch (e) {}
      var b = U.sheet('<h3>내 노트로 복사</h3><p class="small muted">복사하려면 성경노트에 로그인해 주세요. 로그인하면 이 노트가 자동으로 내 설교노트에 담깁니다.</p>' +
        '<button class="btn block" id="shLogin">로그인하고 복사하기</button>');
      U.$('#shLogin', b).onclick = function () {
        U.closeSheet();
        if (App.showLogin) App.showLogin('로그인하면 공유 노트가 내 설교노트로 복사됩니다');
      };
      return Promise.resolve(false);
    }
    if (!doc) return Promise.resolve(false);
    var id = U.uid('n_');
    var note = {
      id: id, date: doc.date || U.today(), title: (doc.title || '공유된 설교노트'),
      preacher: doc.preacher || '', ref: U.parseRef(doc.refText || ''), refText: doc.refText || '',
      version: doc.version || (App.settings().ver || 'NKRV'), verseText: '',
      text: (doc.text || ''),
      pages: (doc.ink && doc.pages && doc.pages.length) ? doc.pages.map(function (p) {
        return { bg: p.bg || 'line', strokes: (p.strokes || []).map(function (s) {
          return { t: s.t, c: s.c, w: s.w, p: (s.p || []).map(function (q) { return [q[0], q[1], q[2] || 1]; }) };
        }) };
      }) : [{ bg: (App.settings().noteBg || 'line'), strokes: [] }],
      summary: doc.summary || null,
      mode: (doc.text || '').trim() ? 'keyboard' : 'pen',
      sharedFrom: { code: code, at: new Date().toISOString() },
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    };
    return Notes.save(note).then(function () {
      U.toast('내 설교노트로 복사했습니다');
      Notes.refreshList();
      setTimeout(function () { App.go('#/note/' + id); }, 250);
      return true;
    });
  }

  function resumePendingCopy() {
    var code = '';
    try { code = sessionStorage.getItem('ba.copyShare') || ''; } catch (e) {}
    if (!code) return;
    try { sessionStorage.removeItem('ba.copyShare'); } catch (e) {}
    viewer(code);
  }

  function open(editor, note) {
    if (!note) return;
    if (!Sync.token()) { U.toast('로그인한 뒤에 공유할 수 있습니다'); return; }
    Notes.save(note).then(function () { sheet(note); });
  }

  g.Share = {
    open: open, sheet: sheet, viewer: viewer, enable: enable, disable: disable,
    link: link, queryCode: queryCode, copyToMyNotes: copyToMyNotes, resumePendingCopy: resumePendingCopy
  };
})(window);
