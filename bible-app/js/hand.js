/* ============================================================================
   hand.js — ✍️ 손글씨 → 글자 (무료)
   ----------------------------------------------------------------------------
   · 브라우저에 손글씨 인식 기능(navigator.createHandwritingRecognizer)이 있으면
     화면에 쓴 획을 바로 글자로 바꿔 줍니다.
   · 없으면(대부분의 폰) 삼성 키보드·Gboard 의 '손글씨 입력'을 쓰는 방법을
     한 화면으로 알려 줍니다 — 이것도 돈이 들지 않고 정확합니다.
   ========================================================================== */
(function (g) {
  'use strict';

  function supported() {
    return typeof navigator !== 'undefined' && typeof navigator.createHandwritingRecognizer === 'function';
  }

  function guide() {
    var b = U.sheet('<h3>✍️ 손글씨로 적기</h3>' +
      '<div class="hw-guide">' +
      '<p class="small">이 기기 브라우저에는 손글씨 자동 변환 기능이 없습니다. 대신 <b>키보드의 손글씨 입력</b>을 쓰면 무료로, 아주 정확하게 글자로 바뀝니다.</p>' +
      '<div class="hw-step"><b>1</b><div><b>삼성 키보드</b><br>키보드 위쪽 도구줄의 <b>손글씨 아이콘(✍️)</b>을 누르거나, 키보드 설정 → <b>손글씨 입력</b>을 켭니다. 글 쓰는 칸에 손가락이나 S펜으로 쓰면 글자가 들어갑니다.</div></div>' +
      '<div class="hw-step"><b>2</b><div><b>Gboard(구글 키보드)</b><br>키보드 위쪽 도구줄에서 <b>펜 모양</b>을 고르거나, 설정 → <b>손글씨</b>를 켭니다. 쓰는 즉시 글자로 바뀝니다.</div></div>' +
      '<div class="hw-step"><b>3</b><div><b>전용 앱(성경노트 APK)</b><br>앱에서도 위와 똑같이 키보드의 손글씨 입력을 쓸 수 있습니다. 펜으로 그린 필기는 <b>노트에 그림 그대로</b> 남습니다.</div></div>' +
      '<p class="tiny muted">펜 필기는 지금처럼 노트에 그대로 저장되고, 인쇄·PNG·공유에도 그림으로 들어갑니다. 글자로 바꿔 검색·핵심 정리에 쓰고 싶을 때만 위 방법을 쓰시면 됩니다.</p>' +
      '</div>' +
      '<button class="btn block mt8" id="hwKb">⌨️ 키보드 모드로 가서 적기</button>');
    U.$('#hwKb', b).onclick = function () {
      U.closeSheet();
      var btn = U.$('.modebtn[data-mode="keyboard"]');
      if (btn) btn.click();
      setTimeout(function () { var t = U.$('#kbText'); if (t) t.focus(); }, 250);
    };
  }

  function open(note) {
    if (!supported()) { guide(); return; }
    var b = U.sheet('<h3>✍️ 손글씨 → 글자</h3>' +
      '<div class="small muted" style="margin:-4px 0 6px">아래 칸에 손가락·펜으로 크게 쓰고 <b>글자로 바꾸기</b>를 누르세요.</div>' +
      '<div class="hw-pad"><canvas id="hwCanvas" width="700" height="320"></canvas></div>' +
      '<div class="row" style="gap:6px;margin-top:8px">' +
      '<button class="btn sm ghost" id="hwClear">지우기</button>' +
      '<button class="btn sm" id="hwGo">글자로 바꾸기</button>' +
      '<span class="grow"></span><button class="btn sm line" id="hwIns" disabled>노트에 넣기</button></div>' +
      '<div class="hw-out" id="hwOut"></div>');
    var c = U.$('#hwCanvas', b), ctx = c.getContext('2d');
    var strokes = [], cur = null, drawing = false, picked = '';
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = '#111827'; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    function pt(e) {
      var r = c.getBoundingClientRect();
      return [(e.clientX - r.left) / r.width * c.width, (e.clientY - r.top) / r.height * c.height];
    }
    c.addEventListener('pointerdown', function (e) {
      e.preventDefault(); drawing = true; cur = [pt(e)]; strokes.push(cur);
      try { c.setPointerCapture(e.pointerId); } catch (err) {}
      ctx.beginPath(); ctx.moveTo(cur[0][0], cur[0][1]);
    });
    c.addEventListener('pointermove', function (e) {
      if (!drawing) return;
      e.preventDefault();
      var p = pt(e); cur.push(p);
      ctx.lineTo(p[0], p[1]); ctx.stroke();
    });
    function end() { drawing = false; cur = null; }
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    U.$('#hwClear', b).onclick = function () {
      strokes = []; picked = '';
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.strokeStyle = '#111827'; ctx.lineWidth = 3;
      var o = U.$('#hwOut', b); if (o) o.textContent = '';
      var ib = U.$('#hwIns', b); if (ib) ib.disabled = true;
    };
    U.$('#hwGo', b).onclick = function () {
      if (!strokes.length) { U.toast('먼저 글씨를 써 주세요'); return; }
      var out = U.$('#hwOut', b);
      out.textContent = '글자로 바꾸는 중…';
      navigator.createHandwritingRecognizer({ languages: ['ko'] }).then(function (rec) {
        var dr = rec.startDrawing({ recognitionType: 'text', inputType: 'mouse', alternatives: 5 });
        strokes.forEach(function (st) {
          if (dr.addStroke) dr.addStroke(st.map(function (p) { return { x: p[0], y: p[1] }; }));
          else st.forEach(function (p) { dr.addPoint({ x: p[0], y: p[1] }); });
        });
        return Promise.resolve(dr.getPrediction()).then(function (res) {
          try { if (dr.finish) dr.finish(); } catch (e) {}
          try { if (rec.finish) rec.finish(); } catch (e) {}
          var list = (res || []).map(function (r) { return r.text || ''; }).filter(Boolean);
          if (!list.length) { out.textContent = '글자를 알아보지 못했습니다. 조금 크게 다시 써 보세요.'; return; }
          picked = list[0];
          out.innerHTML = '<div class="tiny muted">알아본 글자 (눌러서 고르기)</div><div class="sum-tags" style="margin-top:4px">' +
            list.map(function (t, i) { return '<button class="sum-tag' + (i === 0 ? ' on' : '') + '" data-t="' + U.esc(t) + '">' + U.esc(t) + '</button>'; }).join('') +
            '</div>';
          var ib = U.$('#hwIns', b); if (ib) ib.disabled = false;
          U.$$('.sum-tag', out).forEach(function (x) {
            x.onclick = function () {
              picked = x.getAttribute('data-t');
              U.$$('.sum-tag', out).forEach(function (y) { y.classList.toggle('on', y === x); });
            };
          });
        });
      }).catch(function () {
        out.textContent = '';
        U.closeSheet();
        guide();
      });
    };
    U.$('#hwIns', b).onclick = function () {
      if (!picked) return;
      var ta = U.$('#kbText');
      var note2 = note || null;
      if (!note2) return;
      var cur2 = note2.text || '';
      note2.text = cur2 + (/[\s\n]$/.test(cur2) || !cur2 ? '' : ' ') + picked;
      if (ta) ta.value = note2.text;
      var m = U.$('#edText'); if (m) m.value = note2.text;
      Notes.autosave();
      U.closeSheet();
      U.toast('노트에 넣었습니다: ' + picked);
    };
  }

  g.Hand = { open: open, supported: supported, guide: guide };
})(window);
