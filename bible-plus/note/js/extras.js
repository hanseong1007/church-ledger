/* ============================================================================
   extras.js — 예배 자료 · 교독문 · 말씀 카드 · 예배 모드 · 낭독
   ========================================================================== */
(function (g) {
  'use strict';

  var CREEDS = [
    {
      id: 'apostles', name: '사도신경', icon: '✝️',
      text: '나는 전능하신 아버지 하나님, 천지의 창조주를 믿습니다.\n' +
        '나는 그의 유일하신 아들, 우리 주 예수 그리스도를 믿습니다.\n' +
        '이 아들은 성령으로 잉태되어 동정녀 마리아에게서 나셨으며,\n' +
        '본디오 빌라도에게 고난을 받으시고 십자가에 못 박혀 죽으시고,\n' +
        '장사된 지 사흘 만에 죽은 자 가운데서 다시 살아나셨으며,\n' +
        '하늘에 오르시어 전능하신 아버지 하나님 우편에 앉아 계시다가,\n' +
        '거기로부터 살아 있는 자와 죽은 자를 심판하러 오십니다.\n' +
        '나는 성령을 믿으며, 거룩한 공회와 성도가 서로 교통하는 것과\n' +
        '죄를 사하여 주시는 것과 몸이 다시 사는 것과 영원히 사는 것을 믿습니다. 아멘.'
    },
    {
      id: 'lords', name: '주기도문', icon: '🙏',
      text: '하늘에 계신 우리 아버지여,\n이름이 거룩히 여김을 받으시오며,\n나라가 임하시오며,\n뜻이 하늘에서 이루어진 것같이 땅에서도 이루어지이다.\n' +
        '오늘 우리에게 일용할 양식을 주시옵고,\n우리가 우리에게 죄 지은 자를 사하여 준 것같이 우리 죄를 사하여 주시옵고,\n' +
        '우리를 시험에 들게 하지 마시옵고 다만 악에서 구하시옵소서.\n' +
        '나라와 권세와 영광이 아버지께 영원히 있사옵나이다. 아멘.'
    },
    {
      id: 'ten', name: '십계명', icon: '📜',
      text: '하나님이 이 모든 말씀으로 말씀하여 이르시되\n' +
        '1. 너는 내 앞에서 다른 신들을 두지 말라.\n' +
        '2. 너를 위하여 새긴 우상을 만들지 말라.\n' +
        '3. 너는 네 하나님 여호와의 이름을 망령되게 부르지 말라.\n' +
        '4. 안식일을 기억하여 거룩하게 지키라.\n' +
        '5. 네 부모를 공경하라.\n' +
        '6. 살인하지 말라.\n' +
        '7. 간음하지 말라.\n' +
        '8. 도둑질하지 말라.\n' +
        '9. 네 이웃에 대하여 거짓 증거하지 말라.\n' +
        '10. 네 이웃의 집을 탐내지 말라.'
    },
    {
      id: 'nicene', name: '니케아 신경', icon: '🕯️',
      text: '한 분이신 하느님 아버지, 전능하신 분, 하늘과 땅과 보이는 것과 보이지 않는 모든 것의 창조주를 믿습니다.\n' +
        '한 분이신 주 예수 그리스도, 하느님의 외아들, 아버지에게서 나신 분, 하느님에게서 나신 하느님, 빛에서 나신 빛, 참 하느님에게서 나신 참 하느님, 창조되지 않고 나시어 아버지와 같은 본질을 지니신 분, 만물이 그분을 통하여 있게 되었습니다.\n' +
        '우리를 위하여, 우리의 구원을 위하여 하늘에서 내려오시어 성령으로 마리아에게서 몸을 취하시고 사람이 되셨습니다.\n' +
        '우리를 위하여 본디오 빌라도 치하에서 십자가에 못 박히시고 고난을 받으시고 묻히셨습니다.\n' +
        '성경 말씀대로 사흗날에 다시 살아나시고 하늘에 오르시어 아버지 오른편에 앉으셨습니다.\n' +
        '산 이와 죽은 이를 심판하러 영광 중에 다시 오실 것이며 그 나라에는 끝이 없습니다.\n' +
        '주님이시며 생명을 주시는 성령을 믿습니다. 성령은 아버지와 아들에게서 나오시며 아버지와 아들과 더불어 경배와 영광을 받으시고 예언자들을 통하여 말씀하셨습니다.\n' +
        '하나이고 거룩하고 보편되고 사도로부터 이어 오는 교회를 믿습니다.\n' +
        '죄를 용서하는 세례를 믿으며 죽은 이들의 부활과 내세의 삶을 기다립니다. 아멘.'
    },
    {
      id: 'benediction', name: '축도', icon: '🕊️',
      text: '주 예수 그리스도의 은혜와 하나님의 사랑과 성령의 교통하심이\n너희 무리와 함께 있을지어다. 아멘.\n\n(고린도후서 13:13)'
    }
  ];

  var PSALMS = [1, 8, 16, 23, 24, 27, 34, 42, 46, 51, 62, 63, 67, 84, 90, 91, 95, 96, 98, 100,
    103, 107, 118, 121, 122, 126, 130, 133, 139, 145, 146, 148, 150];

  /* ── 예배 자료 ──────────────────────────────────────────────────────── */
  function worshipView() {
    App.setTitle('예배 자료');
    var v = U.$('#view');
    v.innerHTML = '<div class="wrap">' +
      '<div class="list">' + CREEDS.map(function (c) {
        return '<div class="li" data-creed="' + c.id + '"><span style="font-size:20px">' + c.icon + '</span>' +
          '<div class="t"><b>' + c.name + '</b><span>예배 때 바로 펴기</span></div><span class="muted">›</span></div>';
      }).join('') + '</div>' +
      '<div class="card mt14"><h3>교독문 (시편)</h3>' +
      '<p class="small muted" style="margin:0 0 8px">시편 본문을 인도자·다같이로 번갈아 읽을 수 있게 나눠 보여 줍니다. 본문은 개역개정입니다.</p>' +
      '<div class="chips" style="flex-wrap:wrap;overflow:visible">' + PSALMS.map(function (n) {
        return '<span class="chip" data-ps="' + n + '">시 ' + n + '</span>';
      }).join('') + '</div></div>' +
      '<div class="card"><h3>말씀 카드 만들기</h3>' +
      '<p class="small muted">읽던 구절을 예쁜 그림 카드(PNG)로 만들어 저장·공유합니다. 성경 화면에서 절을 눌러도 됩니다.</p>' +
      '<button class="btn ghost block" id="mkCard">카드 만들기</button></div>' +
      '</div>';
    U.$$('[data-creed]', v).forEach(function (el) {
      el.onclick = function () {
        var c = CREEDS.filter(function (x) { return x.id === el.getAttribute('data-creed'); })[0];
        showText(c.name, c.text);
      };
    });
    U.$$('[data-ps]', v).forEach(function (el) {
      el.onclick = function () { responsive(parseInt(el.getAttribute('data-ps'), 10)); };
    });
    U.$('#mkCard').onclick = function () { verseCard({ book: Reader.S.book, ch: Reader.S.ch, v1: 1, v2: 3 }); };
  }

  function showText(title, text) {
    App.setTitle(title);
    var v = U.$('#view');
    v.innerHTML = '<div class="wrap"><button class="linkbtn" id="bk">‹ 예배 자료</button>' +
      '<div class="card"><h2 style="font-size:19px;margin:0 0 10px">' + U.esc(title) + '</h2>' +
      '<div class="lyric-box" style="font-family:var(--serif)">' + U.esc(text) + '</div></div>' +
      '<div class="row"><button class="btn ghost grow" id="big">크게 보기</button>' +
      '<button class="btn line grow" id="tts">🔊 낭독</button></div></div>';
    U.$('#bk').onclick = worshipView;
    U.$('#big').onclick = function () { bigText(title, text.replace(/\n/g, '<br>')); };
    U.$('#tts').onclick = function () { speak(text); };
  }

  function responsive(psalm) {
    App.setTitle('시편 ' + psalm + ' 교독');
    var v = U.$('#view');
    v.innerHTML = '<div class="wrap" style="max-width:760px"><button class="linkbtn" id="bk">‹ 예배 자료</button>' +
      '<div class="card"><h2 style="font-size:19px;margin:0 0 4px">시편 ' + psalm + '편 교독</h2>' +
      '<p class="tiny muted" style="margin:0 0 10px">인도자(▒)와 다같이(■)로 번갈아 읽습니다.</p>' +
      '<div id="resp" class="lyric-box">불러오는 중…</div></div>' +
      '<div class="row"><button class="btn ghost grow" id="big">크게 보기</button>' +
      '<button class="btn line grow" id="tts">🔊 낭독</button></div></div>';
    U.$('#bk').onclick = worshipView;
    Text.chapter('NKRV', 'PSA', psalm).then(function (vs) {
      var html = (vs || []).map(function (t, i) {
        var who = (i % 2 === 0) ? '<b style="color:var(--brand-2)">다같이 </b>' : '<b style="color:var(--accent)">인도자 </b>';
        return '<div style="margin:0 0 9px">' + who + '<span class="tiny muted">' + (i + 1) + '</span> ' + U.esc(t) + '</div>';
      }).join('');
      U.$('#resp').innerHTML = html;
      U.$('#big').onclick = function () { bigText('시편 ' + psalm + '편 교독', html); };
      U.$('#tts').onclick = function () { speak((vs || []).join(' ')); };
    });
  }

  function bigText(title, bodyHtml) {
    var el = U.el('div', 'worship');
    el.innerHTML = '<div class="w-ref">' + U.esc(title) + '</div>' +
      '<div class="w-body" style="font-size:24px">' + bodyHtml + '</div>' +
      '<div class="w-foot"><button class="btn grow" id="wAminus">A−</button>' +
      '<button class="btn grow" id="wNext">닫기</button>' +
      '<button class="btn grow" id="wAplus">A+</button></div>';
    document.body.appendChild(el);
    Wake.on();
    var body = U.$('.w-body', el);
    var cur = 24;
    U.$('#wAminus', el).onclick = function () { cur = Math.max(14, cur - 2); body.style.fontSize = cur + 'px'; };
    U.$('#wAplus', el).onclick = function () { cur = Math.min(64, cur + 2); body.style.fontSize = cur + 'px'; };
    U.$('#wNext', el).onclick = function () { el.remove(); Wake.off(); };
  }

  /* ── 말씀 카드 ──────────────────────────────────────────────────────── */
  function verseCard(ref) {
    var v = U.$('#view');
    var b = U.sheet('<h3>말씀 카드</h3>' +
      '<div class="field"><label>본문</label><input class="input" id="vcRef" value="' + U.esc(U.refText(ref)) + '"></div>' +
      '<div class="field"><label>배경</label><div class="chips" id="vcBg">' +
      ['노을', '새벽', '숲', '종이'].map(function (t, i) {
        return '<span class="chip' + (i === 0 ? ' on' : '') + '" data-bg="' + i + '">' + t + '</span>';
      }).join('') + '</div></div>' +
      '<button class="btn block" id="vcGo">카드 만들기</button>');
    var bgSel = 0;
    U.$$('#vcBg .chip', b).forEach(function (c) {
      c.onclick = function () {
        U.$$('#vcBg .chip', b).forEach(function (x) { x.classList.remove('on'); });
        c.classList.add('on'); bgSel = +c.getAttribute('data-bg');
      };
    });
    U.$('#vcGo', b).onclick = function () {
      var r = U.parseRef(U.$('#vcRef', b).value);
      if (!r) { U.toast('본문을 확인해 주세요'); return; }
      U.closeSheet();
      Text.chapter('NKRV', r.book, r.ch).then(function (vs) {
        var a = r.v1 || 1, e2 = r.v2 || (r.v1 || 1);
        var text = '';
        for (var i = a; i <= Math.min(e2, (vs || []).length); i++) text += (vs[i - 1] || '') + ' ';
        makeCard(text.trim(), U.refText(r), bgSel);
      });
    };
  }

  function makeCard(text, refText, bgSel) {
    var W = 1080, H = 1350;
    var c = document.createElement('canvas');
    c.width = W; c.height = H;
    var x = c.getContext('2d');
    var grads = [
      ['#2b3a55', '#8a5a44', '#e0a36b'],
      ['#101a2b', '#28405e', '#7c9fc4'],
      ['#1d3323', '#33553a', '#9dbf8a'],
      ['#f6efe1', '#eadfc8', '#d8c8a8']
    ];
    var gset = grads[bgSel] || grads[0];
    var gr = x.createLinearGradient(0, 0, W, H);
    gr.addColorStop(0, gset[0]); gr.addColorStop(0.6, gset[1]); gr.addColorStop(1, gset[2]);
    x.fillStyle = gr; x.fillRect(0, 0, W, H);
    /* 은은한 원 */
    var light = bgSel === 3 ? 'rgba(255,255,255,.5)' : 'rgba(255,255,255,.10)';
    for (var i = 0; i < 3; i++) {
      x.beginPath();
      x.arc(W * (0.2 + i * 0.3), H * (0.15 + i * 0.1), 220 - i * 40, 0, Math.PI * 2);
      x.fillStyle = light; x.fill();
    }
    var dark = bgSel === 3;
    x.fillStyle = dark ? '#2a2419' : '#ffffff';
    x.textAlign = 'center';
    /* 본문 줄바꿈 */
    var size = 52;
    if (text.length > 120) size = 42;
    if (text.length > 200) size = 36;
    x.font = '600 ' + size + 'px "Nanum Myeongjo","Batang",serif';
    var maxW = W - 180;
    var lines = [];
    var words = text.split(/\s+/);
    var cur = '';
    words.forEach(function (w) {
      var test = cur ? cur + ' ' + w : w;
      if (x.measureText(test).width > maxW && cur) { lines.push(cur); cur = w; }
      else cur = test;
    });
    if (cur) lines.push(cur);
    var lineH = size * 1.62;
    var totalH = lines.length * lineH;
    var y0 = H / 2 - totalH / 2 + 40;
    lines.forEach(function (ln, i) {
      x.fillText(ln, W / 2, y0 + i * lineH);
    });
    x.font = '600 34px "Malgun Gothic",sans-serif';
    x.globalAlpha = 0.85;
    x.fillText('— ' + refText + ' —', W / 2, y0 + totalH + 60);
    x.globalAlpha = 0.6;
    x.font = '24px "Malgun Gothic",sans-serif';
    x.fillText('성경노트', W / 2, H - 60);

    var url = c.toDataURL('image/png');
    App.setTitle('말씀 카드');
    var v = U.$('#view');
    var html = '<div class="wrap"><button class="linkbtn" id="cbk">‹ 돌아가기</button>' +
      '<img class="card-canvas" src="' + url + '">' +
      '<div class="row mt14" style="gap:8px"><button class="btn grow" id="cdl">💾 저장</button>' +
      '<button class="btn ghost grow" id="cshare">📤 공유</button></div></div>';
    var prev = v.innerHTML;
    v.innerHTML = html;
    U.$('#cbk').onclick = function () { v.innerHTML = prev; App.route(); };
    U.$('#cdl').onclick = function () {
      var nm = '말씀카드_' + refText.replace(/[^\w가-힣]/g, '') + '.png';
      if (g.DeoksinBible && g.DeoksinBible.saveDataUrl) {
        try { g.DeoksinBible.saveDataUrl(url, nm); U.toast('사진 폴더에 저장했습니다'); return; } catch (e) {}
      }
      var a = document.createElement('a');
      a.href = url; a.download = nm;
      a.click(); U.toast('저장했습니다');
    };
    U.$('#cshare').onclick = function () {
      c.toBlob(function (blob) {
        var file = new File([blob], 'verse.png', { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          navigator.share({ files: [file], text: refText }).catch(function () {});
        } else if (navigator.share) {
          navigator.share({ text: text + ' (' + refText + ')' }).catch(function () {});
        } else U.toast('이 기기에서는 공유를 쓸 수 없습니다');
      });
    };
  }

  /* ── 낭독 ───────────────────────────────────────────────────────────── */
  var speaking = false;
  function speak(text) {
    if (g.DeoksinBible && g.DeoksinBible.speak) {           /* 안드로이드 앱: 기기 음성 */
      try { g.DeoksinBible.speak(String(text).replace(/\n/g, '. '), 0.95); 
        U.toast('낭독을 시작합니다'); return; } catch (e) {}
    }
    if (!('speechSynthesis' in window)) {
      U.toast('이 기기에서는 낭독을 쓸 수 없습니다 (앱에서는 기기 음성으로 읽습니다)');
      if (g.DeoksinBible && DeoksinBible.speak) DeoksinBible.speak(text);
      return;
    }
    if (speaking) { speechSynthesis.cancel(); speaking = false; return; }
    var u = new SpeechSynthesisUtterance(String(text).replace(/\n/g, '. '));
    u.lang = 'ko-KR';
    u.rate = 0.95;
    u.onend = function () { speaking = false; };
    speechSynthesis.speak(u);
    speaking = true;
    U.toast('낭독을 시작합니다 · 다시 누르면 멈춥니다');
  }

  /* ── 화면 꺼짐 방지 ─────────────────────────────────────────────────── */
  var Wake = {
    sentinel: null,
    on: function () {
      if (g.DeoksinBible && DeoksinBible.wake) { try { DeoksinBible.wake(true); } catch (e) {} }
      if ('wakeLock' in navigator && !this.sentinel) {
        navigator.wakeLock.request('screen').then(function (s) { Wake.sentinel = s; }, function () {});
      }
    },
    off: function () {
      if (g.DeoksinBible && DeoksinBible.wake) { try { DeoksinBible.wake(false); } catch (e) {} }
      if (this.sentinel) { try { this.sentinel.release(); } catch (e) {} this.sentinel = null; }
    }
  };

  g.Extras = {
    worshipView: worshipView, showText: showText, verseCard: verseCard, speak: speak,
    bigText: bigText, Wake: Wake, CREEDS: CREEDS
  };
  g.Wake = Wake;
})(window);
