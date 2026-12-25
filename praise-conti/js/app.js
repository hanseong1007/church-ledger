/* ══════════════════════════════════════════════════════════════
   🎵 찬양콘티 — app.js
   라우터 · 홈(다가오는 예배) · 보관함 · 설정 · JSON 백업/복원 · 스냅샷 불러오기 · 시작
   ══════════════════════════════════════════════════════════════ */
window.PC = window.PC || {};
(function () {
  'use strict';
  const PC = window.PC, u = PC.util, M = PC.music;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const screen = () => document.getElementById('screen');

  /* ── 라우터 ── */
  function parseHash() {
    let h = location.hash || '#/home';
    if (h.indexOf('#s=') === 0) return { name: 'snapshot' };
    if (h.indexOf('#/') === 0) h = h.slice(2); else h = h.replace(/^#\/?/, '');
    const p = h.split('/').filter(Boolean);
    if (p[0] === 'song' && p[1]) return { name: 'song', id: p[1] };
    if (p[0] === 'conti' && p[1]) return { name: 'conti', id: p[1] };
    if (p[0] === 'pdf' && p.length > 1) return { name: 'pdf', id: p.slice(1).join('/') };
    if (p[0] === 'worship' && p[1]) return { name: 'worship', id: p[1], mirror: p[2] === 'm' };
    if (p[0] === 'songs') return { name: 'songs' };
    if (p[0] === 'library') return { name: 'library' };
    if (p[0] === 'settings') return { name: 'settings' };
    if (p[0] === 'login') return { name: 'login' };
    if (p[0] === 'team') return { name: 'team' };
    return { name: 'home' };
  }
  const ui = PC.ui = {
    route: null,
    go(name, id) {
      const hash = '#/' + name + (id ? '/' + id : '');
      const doGo = function () { if (location.hash === hash) { PC.render(); return; } location.hash = hash; };
      /* 모달을 닫으며 되돌리는 기록(back)이 아직 처리 중이면, 그 뒤에 이동해야 화면이 되돌아가지 않아요 */
      if (PC.hist && PC.hist.pendingBack) PC.hist.after(function () { setTimeout(doGo, 0); });
      else doGo();
    },
    back(fallback) { if (history.length > 1) history.back(); else ui.go(fallback || 'home'); }
  };

  let lastScroll = 0;
  PC.render = function () {
    const r = parseHash();
    /* v1.3.0: 화면이 다시 그려지거나 다른 화면으로 이동하면 화면 안 유튜브(네이티브 자식 WebView 포함)를 닫는다 */
    try { if (PC.ytInline && PC.ytInline.isOpen && PC.ytInline.isOpen()) PC.ytInline.close(); } catch (e) { }
    /* v2.0.0: 마지막 화면 기억(앱이 다시 열려도 이 화면으로 복귀) · 방금 넘어온 순간 표시 */
    try { localStorage.setItem(PC.LAST_ROUTE_KEY, location.hash || '#/home'); } catch (e) { }
    ui.lastNavAt = Date.now();
    /* v2.0.0: 로그인 전에는 어느 주소로 들어와도 로그인 화면 (기존 곡·콘티 데이터는 그대로 남아 있음) */
    if (!PC.team.loggedIn()) {
      if (PC.worship.isOpen()) PC.worship.close(true);
      const tb0 = document.getElementById('tabbar'); tb0.hidden = true;
      const scr0 = screen(); scr0.innerHTML = PC.screens.login(); PC.bindLogin();
      ui.route = { name: 'login' }; window.scrollTo(0, 0);
      return;
    }
    if (r.name === 'login') { ui.go('home'); return; }
    if (r.name === 'worship') {
      /* 해시로 바로 들어온 미러링 창 */
      if (!PC.worship.isOpen() || PC.worship.contiId !== r.id) PC.worship.open(r.id, { mirror: !!r.mirror, noPush: true });
      return;
    }
    if (PC.worship.isOpen()) PC.worship.close(true);
    const prev = ui.route; ui.route = r;
    const same = prev && prev.name === r.name && prev.id === r.id;
    const keepY = same ? window.scrollY : 0;
    const tabbar = document.getElementById('tabbar');
    tabbar.hidden = ['home', 'songs', 'library', 'settings'].indexOf(r.name) < 0;
    $$('.tb', tabbar).forEach(b => b.classList.toggle('on', b.dataset.tab === r.name));
    const scr = screen();
    if (r.name === 'song') PC.screens.song(r.id);
    else if (r.name === 'conti') PC.screens.conti(r.id);
    else if (r.name === 'pdf') PC.screens.pdf(r.id);
    else if (r.name === 'songs') { scr.innerHTML = PC.screens.songs(); PC.bindSongs(); }
    else if (r.name === 'library') { scr.innerHTML = PC.screens.library(); PC.bindLibrary(); }
    else if (r.name === 'settings') { scr.innerHTML = PC.screens.settings(); PC.bindSettings(); }
    else if (r.name === 'team') { scr.innerHTML = PC.screens.team(); PC.bindTeam(); }
    else { scr.innerHTML = PC.screens.home(); PC.bindHome(); }
    if (same) window.scrollTo(0, keepY); else window.scrollTo(0, 0);
  };

  /* v2.0.0: 안드로이드 뒤로가기 — 로딩 중·모달·하위 화면에서 처음 화면이나 종료로 튕기지 않게 JS가 결정한다.
     반환값: 'handled' (JS가 처리함) · 'exit' (앱 종료 허용) · '' (Java 기본 동작) */
  PC.onBackPress = function () {
    try { if (PC.ytInline && PC.ytInline.isOpen && PC.ytInline.isOpen()) { PC.ytInline.close(); return 'handled'; } } catch (e) { }
    if (PC.modal.open) { PC.modal.close(); return 'handled'; }
    if (PC.worship.isOpen() && !PC.worship.mirror) { PC.worship.close(false); return 'handled'; }
    /* 화면을 막 넘어온·그리는 중(짧은 순간)의 뒤로가기는 무시 */
    if (ui.lastNavAt && (Date.now() - ui.lastNavAt) < 400) return 'handled';
    const r = parseHash();
    if (!PC.team.loggedIn() || r.name === 'home' || r.name === 'login') {
      const now = Date.now();
      if (ui._lastBackAt && (now - ui._lastBackAt) < 2000) { ui._lastBackAt = 0; return 'exit'; }
      ui._lastBackAt = now; PC.toast('한 번 더 누르면 종료');
      return 'handled';
    }
    if (history.length > 1) { history.back(); return 'handled'; }
    ui.go('home'); return 'handled';
  };

  function refreshSyncDots() {
    $$('.sync-dot').forEach(d => { d.hidden = !PC.sync.configured(); });
  }

  /* ══════════════════ 홈 ══════════════════ */
  PC.screens.home = function () {
    const st = PC.state; const today = u.todayISO();
    const upcoming = st.contis.filter(c => (c.date || '') >= today).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const next = upcoming[0] || null;
    const others = st.contis.filter(c => c.id !== (next && next.id)).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    let h = '';
    h += '<div class="brand"><div class="logo">🎵</div><div style="flex:1"><h1>찬양콘티</h1><p>예배 찬양 콘티 · 송폼 · 악보 · 예배 모드</p></div><span class="sync-dot" id="syncDot" hidden title="구글 시트 동기화"></span></div>';

    /* v2.0.0: 내 계정·역할 · 참여코드 · 승인 대기 배지 */
    const accMe = PC.team.me();
    if (accMe) {
      const pendN = PC.team.pendingList().length;
      h += '<div class="home-acct" id="homeAcct">' +
        '<button type="button" class="acct-chip" id="homeAcctBtn" title="팀·계정 관리"><span class="role-badge r-' + u.att(accMe.role) + '">' + PC.team.ROLE_EMOJI(accMe.role) + ' ' + PC.team.ROLE_LABEL(accMe.role) + '</span><b>' + u.esc(accMe.name) + '</b></button>' +
        '<span class="spacer"></span>' +
        '<button type="button" class="btn sm ghost" id="homeJoinCode">🔑 참여코드</button>' +
        (PC.team.can('approve') ? '<button type="button" class="btn sm ' + (pendN ? 'amber' : 'ghost') + '" id="homeApproveBtn">승인 대기 (' + pendN + ')</button>' : '') +
        '</div>';
    }

    if (next) {
      const cnt = next.items.length;
      h += '<section class="hero" id="nextHero">' +
        '<div class="hero-top"><span>⏱ 다가오는 예배 · ' + u.esc(u.dateLabel(next.date)) + '</span><span class="dday" id="heroDday">' + u.esc(u.dday(next.date)) + '</span></div>' +
        '<h2 id="heroTitle">' + u.esc(next.title) + '</h2>' +
        '<div class="hero-songs" id="heroSongs">' + (cnt ? next.items.map((it, i) => {
          const s = PC.findSong(it.songId); if (!s) return '';
          return '<div class="hs" data-hs="' + s.id + '"><i>' + (i + 1) + '</i><b>' + u.esc(s.title) + '</b><span class="k">' + u.esc(PC.contiKey(it, s)) + '</span></div>';
        }).join('') : '<div class="hs"><b class="muted" style="font-weight:600">아직 담은 곡이 없어요</b></div>') + '</div>' +
        '<div class="quick">' +
        '<button type="button" class="qb dark" data-quick="open"><span class="qi">☰</span>콘티 열기</button>' +
        '<button type="button" class="qb" data-quick="worship"><span class="qi">▶</span>예배 모드</button>' +
        '<button type="button" class="qb" data-quick="pdf"><span class="qi">📄</span>PDF</button>' +
        '<button type="button" class="qb" data-quick="talk"><span class="qi">💬</span>단톡방</button>' +
        '</div></section>' +
        '<div class="home-import"><button type="button" class="hero-more" id="homeNewConti">＋ 콘티 하나 더 만들기</button>' +
        '<button type="button" class="btn sm ghost" id="homeCode">🔑 코드로 불러오기</button>' +
        '<button type="button" class="btn sm ghost" id="homePconti">📦 파일 불러오기</button></div>';
      if (others.length) {
        h += '<div class="sec-h"><h2>다른 콘티</h2><button type="button" class="more" data-golib="1">보관함 ›</button></div>';
        h += others.slice(0, 3).map(c => '<button type="button" class="songitem" data-conti="' + c.id + '"><div class="si-main"><div class="si-title">' + u.esc(c.title) + '</div><div class="si-sub"><span>' + u.esc(u.dateLabel(c.date)) + '</span><span>' + c.items.length + '곡</span></div></div><span class="chip">' + u.esc(u.dday(c.date)) + '</span></button>').join('');
      }
    } else {
      h += '<section class="hero" id="nextHero"><div class="hero-top"><span>⏱ 다가오는 예배</span></div>' +
        '<h2>아직 콘티가 없어요</h2>' +
        '<p class="small" style="margin:0 0 12px;color:#44506a">콘티를 만들고 곡을 담아 보세요. 체험용 샘플 콘티(샘플 곡 2곡 · 자체 제작 악보)로 바로 써 볼 수도 있어요.</p>' +
        '<div class="grid2"><button type="button" class="btn primary" id="homeNewConti">＋ 콘티 만들기</button><button type="button" class="btn ghost" id="homeSample">✨ 샘플 콘티 넣기</button></div></section>';
    }

    h += '<div class="tipcard" id="homeTip"><b>💡 알려 드릴 한계</b><ul>' +
      '<li><b>실시간 예배 연동</b>은 <b>구글 시트(/exec)로 무료 연결</b>돼요 (약 1~2초 간격) — 인도자가 곡·사인을 바꾸면 팀원 화면이 예배 모드 상단 <b>📡 인도자 따라가기</b>로 따라와요.</li>' +
      '<li><b>오프라인</b>일 때는 <b>같은 기기·같은 브라우저의 다른 창(탭)</b> 안에서만 즉시 연동돼요.</li>' +
      '<li><b>스냅샷 링크/QR · 이미지 카드 · 텍스트</b>는 단톡방 전송용이에요 (그 순간의 내용이라 자동으로 넘어가진 않아요).</li></ul></div>';
    return h;
  };

  PC.bindHome = function () {
    const scr = screen(); const st = PC.state;
    const today = u.todayISO();
    const upcoming = st.contis.filter(c => (c.date || '') >= today).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const next = upcoming[0] || null;
    refreshSyncDots();
    if (next) {
      $$('[data-quick]', scr).forEach(b => b.onclick = () => {
        const q = b.dataset.quick;
        if (q === 'open') ui.go('conti', next.id);
        else if (q === 'worship') PC.worship.open(next.id);
        else if (q === 'pdf') ui.go('pdf', next.id);
        else PC.openShareContiModal(next);
      });
      $$('#heroSongs [data-hs]', scr).forEach(el => el.onclick = () => ui.go('song', el.dataset.hs));
    }
    const nc = $('#homeNewConti', scr); if (nc) nc.onclick = () => PC.openNewContiModal();
    const ab = $('#homeAcctBtn', scr); if (ab) ab.onclick = () => ui.go('team');
    const hj = $('#homeJoinCode', scr); if (hj) hj.onclick = () => PC.openJoinCodeModal();
    const ha = $('#homeApproveBtn', scr); if (ha) ha.onclick = () => ui.go('team');
    const hc = $('#homeCode', scr); if (hc) hc.onclick = () => PC.openContiCodeModal();
    const hp = $('#homePconti', scr); if (hp) hp.onclick = () => document.getElementById('globalFilePconti').click();
    const hs = $('#homeSample', scr); if (hs) hs.onclick = async function () { const ct = await PC.samples.addSampleConti(); ui.go('conti', ct.id); };
    $$('[data-conti]', scr).forEach(b => b.onclick = () => ui.go('conti', b.dataset.conti));
    $$('[data-golib]', scr).forEach(b => b.onclick = () => ui.go('library'));
  };

  /* ══════════════════ 보관함 ══════════════════ */
  PC.screens.library = function () {
    const st = PC.state;
    const contis = st.contis.slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    let h = '<div class="topbar"><div class="ttl"><h1>보관함</h1><p>콘티 · 안내 · 백업</p></div>' +
      '<button type="button" class="btn primary sm" id="libNewConti">＋ 새 콘티</button></div>';
    h += '<div class="sec-h"><h2>콘티 보관함 · ' + contis.length + '개</h2></div>';
    if (!contis.length) h += '<div class="card empty"><span class="big-ico">📚</span>콘티가 없어요. <b>＋ 새 콘티</b>로 만들어 보세요.</div>';
    h += '<div class="row wrap" style="gap:6px;margin-bottom:10px"><button type="button" class="btn sm ghost" id="libCode">🔑 코드로 콘티 불러오기</button>' +
      '<button type="button" class="btn sm ghost" id="libPconti">📦 콘티 파일(.pconti) 불러오기</button></div>';
    h += contis.map(c => '<div class="songitem" style="cursor:default">' +
      '<button type="button" class="si-main" data-libconti="' + c.id + '" style="border:none;background:transparent;text-align:left;padding:0;color:inherit;flex:1;min-width:0">' +
      '<div class="si-title">' + u.esc(c.title) + '</div><div class="si-sub"><span>' + u.esc(u.dateLabel(c.date)) + '</span><span>' + c.items.length + '곡</span><span>' + u.esc(u.dday(c.date)) + '</span></div></button>' +
      '<button type="button" class="iconbtn sm" data-libdel="' + c.id + '" title="콘티 삭제" aria-label="콘티 삭제">🗑</button></div>').join('');

    h += '<div class="sec-h"><h2>곡 보관함</h2><button type="button" class="more" data-gosongs="1">Song List 열기 ›</button></div>';
    h += '<div class="card tight"><div class="row"><span class="chip blue">전체 ' + st.songs.length + '곡</span><span class="chip green">✓ 완료 ' + st.songs.filter(s => s.status === 'ok').length + '</span><span class="chip amber">⚠ 검토 ' + st.songs.filter(s => s.status === 'check').length + '</span><span class="chip gray">악보 없음 ' + st.songs.filter(s => !s.sheets.length && !s.code).length + '</span></div></div>';

    h += '<div class="sec-h"><h2>사용 안내</h2></div>';
    h += '<div class="card"><div class="stack">' +
      '<details><summary style="font-weight:800">▶ 예배 모드에서 함께 보기는 어떻게 되나요?</summary><p class="fine" style="margin:8px 0 0">① <b>다른 기기(폰·아이폰·태블릿)</b>: 같은 콘티 참여코드로 들어와 예배 모드 상단의 <b>📡 인도자 따라가기</b>를 켜면(기본 켜짐) 인도자가 바꿔 곡·사인을 <b>약 1~2초 간격</b>으로 따라가요(구글 시트 /exec 무료 연결 · 암호화). ② <b>오프라인·같은 기기</b>: 같은 브라우저의 다른 창(탭)끼리는 즉시 연동돼요(BroadcastChannel). ③ 화면의 QR·링크 스냅샷·이미지 카드·텍스트는 그 순간의 콘티 내용을 단톡방으로 보내는 용도예요.</p></details>' +
      '<details><summary style="font-weight:800">▶ 악보에 파트를 찍고 필기하려면?</summary><p class="fine" style="margin:8px 0 0">곡 상세의 <b>파트 찍기</b>에서 파트를 고르고 악보를 탭하면 핀이 찍혀요. 핀은 끌어 옮길 수 있고, 예배 모드에서 현재 파트 핀만 크게 빛나요. <b>필기</b>에서는 펜·형광펜·지우개로 쓰고 되돌리기/다시가 돼요. 필기는 PDF에 ‘필기 포함’으로 함께 들어가요.</p></details>' +
      '<details><summary style="font-weight:800">▶ 키를 바꾸면 악보도 바뀌나요?</summary><p class="fine" style="margin:8px 0 0">악보 사진 안의 코드는 자동으로 바뀌지 않아요. 대신 <b>텍스트 코드·가사 메모</b>에 코드를 적어 두면 ＋ 전조에서 키를 바꿀 때 그 코드표가 자동으로 변환되고, 키 흐름·브리지 코드 추천도 바뀐 키 기준으로 계산돼요.</p></details>' +
      '<details><summary style="font-weight:800">▶ 찬양반주기 앱과 함께 쓰려면?</summary><p class="fine" style="margin:8px 0 0">곡 상세의 <b>텍스트 코드·가사 메모</b>를 적어 두고, 곡 공유의 <b>🎹 찬양반주기용 코드 복사</b>를 누르면 반주기 앱 코드 입력 칸에 그대로 붙여넣을 수 있어요.</p></details>' +
      '</div></div>';
    return h;
  };
  PC.bindLibrary = function () {
    const scr = screen();
    $('#libNewConti', scr).onclick = () => PC.openNewContiModal();
    $('#libCode', scr).onclick = () => PC.openContiCodeModal();
    $('#libPconti', scr).onclick = () => document.getElementById('globalFilePconti').click();
    $$('[data-libconti]', scr).forEach(b => b.onclick = () => ui.go('conti', b.dataset.libconti));
    $$('[data-gosongs]', scr).forEach(b => b.onclick = () => ui.go('songs'));
    $$('[data-libdel]', scr).forEach(b => b.onclick = async function () {
      const i = PC.state.contis.findIndex(c => c.id === b.dataset.libdel); if (i < 0) return;
      const c = PC.state.contis[i];
      const ok = await PC.confirm('콘티 삭제', '"' + c.title + '" 콘티를 삭제할까요?\n(곡 보관함의 곡들은 그대로 남아요)', '삭제', true);
      if (!ok) return;
      PC.state.contis.splice(i, 1); PC.saveState(); PC.render();
      PC.undoToast('콘티를 삭제했어요', function () { PC.state.contis.splice(i, 0, c); PC.saveState(); PC.render(); });
    });
  };

  /* ══════════════════ 설정 ══════════════════ */
  PC.screens.settings = function () {
    const st = PC.state, s = st.settings;
    let h = '<div class="topbar"><div class="ttl"><h1>설정</h1><p>계정 · 표기 · 백업 · 동기화 · 안내</p></div><span class="sync-dot" id="syncDot" hidden></span></div>';

    /* v2.0.0: 내 계정 · 팀 카드 */
    const accMe = PC.team.me();
    if (accMe) {
      const pendN = PC.team.pendingList().length;
      h += '<div class="card" id="acctCard"><div class="row"><b>👥 내 계정 · 팀</b><span class="spacer"></span><span class="role-badge r-' + u.att(accMe.role) + '">' + PC.team.ROLE_EMOJI(accMe.role) + ' ' + PC.team.ROLE_LABEL(accMe.role) + '</span></div>' +
        '<div class="row" style="margin-top:4px"><b style="font-size:15px">' + u.esc(accMe.name) + '</b><span class="small muted">· 팀 ' + u.esc(PC.team.teamName()) + ' · 초대코드 ' + u.esc(PC.team.teamCode()) + '</span></div>' +
        '<div class="grid2" style="margin-top:8px">' +
        (PC.team.can('approve') ? '<button type="button" class="btn ghost" id="setTeam">팀·계정 관리' + (pendN ? ' (' + pendN + ')' : '') + '</button>' : '<button type="button" class="btn ghost" id="setTeam">내 계정</button>') +
        (PC.team.can('invite') ? '<button type="button" class="btn primary" id="setInvite">✉️ 초대 · 앱 보내기</button>' : '<button type="button" class="btn ghost" id="setLogout">로그아웃</button>') +
        '</div></div>';
    }

    h += '<div class="card"><div class="row" style="margin-bottom:8px"><b>🎼 송폼 표기 방식</b></div>' +
      '<div class="grid2"><button type="button" class="pill' + (s.notation === 'ABC' ? ' on' : '') + '" id="setNotABC">A · B · C</button>' +
      '<button type="button" class="pill' + (s.notation === 'VCH' ? ' on' : '') + '" id="setNotVCH">Verse · Chorus</button></div>' +
      '<p class="fine" style="margin:8px 0 0">새로 만드는 곡의 기본 표기예요. 곡마다 곡 화면에서도 바꿀 수 있어요.</p>' +
      '<label class="fld" style="margin:12px 0 0"><span>👥 팀 이름 (콘티 공유 카드에 표시)</span><input type="text" id="setTeamName" maxlength="20" value="' + u.att(s.teamName || '덕신') + '"></label></div>';

    h += PC.sync.sectionHtml();

    h += '<div class="card"><div class="row" style="margin-bottom:8px"><b>💾 백업 · 복원</b></div>' +
      '<div class="grid2"><button type="button" class="btn ghost" id="setBackup">JSON 백업 저장</button>' +
      '<button type="button" class="btn ghost" id="setRestore">JSON 복원</button></div>' +
      '<p class="fine" style="margin:8px 0 0">백업 파일에는 곡·콘티·송폼·필기·악보 사진이 모두 들어가요. 다른 기기에서 <b>JSON 복원</b>으로 그대로 되살릴 수 있어요.</p>' +
      '<div class="grid2" style="margin-top:8px"><button type="button" class="btn ghost" id="setSample">✨ 샘플 콘티 다시 넣기</button>' +
      '<button type="button" class="btn ghost" id="setReaccum">🎹 찬양반주기용 코드 복사</button></div>' +
      '<div class="hr"></div>' +
      '<button type="button" class="btn danger big" id="setReset">🗑 전체 데이터 초기화</button></div>';

    h += '<div class="card"><div class="row" style="margin-bottom:8px"><b>ℹ️ 앱 정보</b></div><ul class="info-list fine" style="margin:0;padding-left:18px;line-height:1.7">' +
      '<li>버전 <b>' + PC.VERSION + '</b> · 100% 기기 안 처리(IndexedDB·localStorage) · 오프라인 동작</li>' +
      '<li>악보 사진·필기·콘티는 이 기기에만 저장돼요. 외부 서버로 보내지 않아요(구글 시트 동기화를 직접 켠 경우만 예외, 암호화).</li>' +
      '<li>글꼴: 기기 기본 글꼴 · 라이브러리: pdf-lib(MIT), pako(MIT), qrcode-generator(MIT) — 모두 앱 안에 포함</li>' +
      '<li>패키지: com.suho.praiseconti · 단독 APK</li>' +
      '</ul></div>';
    return h;
  };
  PC.bindSettings = function () {
    const scr = screen(); const s = PC.state.settings;
    $('#setNotABC', scr).onclick = () => { s.notation = 'ABC'; PC.saveState(); PC.render(); };
    $('#setNotVCH', scr).onclick = () => { s.notation = 'VCH'; PC.saveState(); PC.render(); };
    const tnInp = $('#setTeamName', scr);
    if (tnInp) tnInp.onchange = () => { s.teamName = tnInp.value.trim() || '덕신'; if (PC.state.team) PC.state.team.name = s.teamName; PC.saveState(); PC.toast('팀 이름을 "' + s.teamName + '"로 저장했어요'); try { if (PC.team && PC.team.syncTeamMeta) PC.team.syncTeamMeta(true).catch(function () { }); } catch (e) { } };
    const stBtn = $('#setTeam', scr); if (stBtn) stBtn.onclick = () => ui.go('team');
    const siBtn = $('#setInvite', scr); if (siBtn) siBtn.onclick = () => PC.openInviteModal(null);
    const slBtn = $('#setLogout', scr);
    if (slBtn) slBtn.onclick = async function () {
      const ok = await PC.confirm('로그아웃', '이 기기에서 로그아웃할까요?\n(기기에 있는 곡·콘티·악보는 그대로 남아요)', '로그아웃');
      if (!ok) return; PC.team.logout(); ui.go('home'); PC.render();
    };
    PC.sync.bind(scr);
    refreshSyncDots();
    $('#setBackup', scr).onclick = () => exportBackup();
    $('#setRestore', scr).onclick = () => document.getElementById('globalFileJson').click();
    $('#setSample', scr).onclick = async function () { const ct = await PC.samples.addSampleConti(); PC.toast('샘플 콘티를 넣었어요', 'ok'); ui.go('conti', ct.id); };
    $('#setReaccum', scr).onclick = () => copyCodeForBand();
    $('#setReset', scr).onclick = async function () {
      const ok = await PC.confirm('전체 초기화', '이 기기의 곡·콘티·악보·필기를 모두 지울까요?\n되돌릴 수 없어요. (먼저 JSON 백업을 권해요)', '모두 지우기', true);
      if (!ok) return;
      const old = JSON.stringify(PC.state);
      PC.state = PC.defaultState(); PC.saveState(true); PC.blobs.cache.clear(); PC.img.clear();
      PC.toast('초기화했어요', 'ok'); PC.render();
    };
  };

  /* 찬양반주기용 코드 복사 (최근 콘티 또는 최신 곡) */
  function copyCodeForBand() {
    const st = PC.state;
    if (!st.songs.length) { PC.toast('복사할 곡이 없어요', 'err'); return; }
    const pick = (st.contis[0] && st.contis[0].items.length ? st.contis[0].items.map(it => { const s = PC.findSong(it.songId); return s ? { s, k: PC.contiKey(it, s) } : null; }).filter(Boolean) : st.songs.map(s => ({ s, k: s.newKey || s.key })));
    const txt = pick.map(x => { const code = M.transposeText(x.s.code || '', x.s.key, x.k); return '[' + x.s.title + ' · ' + x.k + ']\n' + (code || '(텍스트 코드가 없어요 — 곡 화면의 텍스트 코드·가사 메모에 적어 주세요)'); }).join('\n\n');
    PC.plat.copy(txt);
  }

  /* ══════════════════ JSON 백업 · 복원 ══════════════════ */
  async function exportBackup() {
    try {
      const st = PC.state;
      const images = {};
      for (const s of st.songs) for (const sh of (s.sheets || [])) { if (images[sh.id]) continue; const d = await PC.blobs.get(sh.id); if (d) images[sh.id] = d; }
      const doc = { app: 'praise-conti', version: 1, exportedAt: new Date().toISOString(), state: st, images };
      const json = JSON.stringify(doc);
      const d = new Date();
      const name = '찬양콘티_백업_' + d.getFullYear() + u.pad2(d.getMonth() + 1) + u.pad2(d.getDate()) + '_' + u.pad2(d.getHours()) + u.pad2(d.getMinutes()) + '.json';
      await PC.plat.saveFile(name, 'application/json', new Blob([json], { type: 'application/json' }));
      PC.toast('JSON 백업을 저장했어요 (' + Math.round(json.length / 1024) + 'KB)', 'ok');
      return doc;
    } catch (e) { PC.toast('백업하지 못했어요: ' + (e.message || e), 'err'); return null; }
  }
  PC.exportBackup = exportBackup;

  async function importBackupFile(file) {
    try {
      const text = await file.text();
      const doc = JSON.parse(text);
      if (!doc || doc.app !== 'praise-conti' || !doc.state) throw new Error('찬양콘티 백업 파일이 아니에요');
      const sc = doc.state.songs || [], cc = doc.state.contis || [];
      const ok = await PC.confirm('JSON 복원', '백업의 곡 ' + sc.length + '곡 · 콘티 ' + cc.length + '개로 바꿀까요?\n지금 이 기기의 자료는 백업 내용으로 대체돼요.', '복원');
      if (!ok) return false;
      const ns = PC.defaultState(); ns.settings = Object.assign(PC.defaultSettings(), doc.state.settings || {});
      ns.songs = sc; ns.contis = cc; ns.updatedAt = u.now(); ns.createdAt = doc.state.createdAt || u.now();
      /* v2.0.0: 백업에 계정·팀이 있으면 함께 살리고, 없으면 지금 기기의 계정·팀을 유지한다 */
      if (Array.isArray(doc.state.accounts) && doc.state.accounts.length) ns.accounts = doc.state.accounts;
      else ns.accounts = PC.state.accounts || [];
      if (doc.state.team && doc.state.team.code) ns.team = doc.state.team; else ns.team = PC.state.team || null;
      ns.songs.forEach(PC.normSong); ns.contis.forEach(PC.normConti);
      if (PC.team && PC.team.ensureJoinCodes) PC.team.ensureJoinCodes(ns);
      /* v1.3.0: 백업 images{ID: dataURL} → IndexedDB(image store)로 옮기고 sheets[].id 를 새 참조(idb:img_…)로 바꾼다 */
      try { await PC.imgStore.importImages(doc.images || {}, ns.songs); } catch (e) { }
      try { await PC.imgStore.migrateState(ns); } catch (e) { }
      PC.state = ns; PC.saveState(true); PC.img.clear();
      PC.toast('백업을 복원했어요 (곡 ' + sc.length + ' · 콘티 ' + cc.length + ')', 'ok', 3200);
      ui.go('home'); if (parseHash().name === 'home') PC.render();
      return true;
    } catch (e) { PC.toast('복원하지 못했어요: ' + (e.message || e), 'err'); return false; }
  }
  PC.importBackupFile = importBackupFile;

  /* ══════════════════ 콘티 파일(.pconti) 불러오기 · 안드로이드에서 열어 준 파일 받기 ══════════════════ */
  async function importPcontiText(text, quiet) {
    try {
      let doc; try { doc = JSON.parse(String(text || '')); } catch (e) { doc = null; }
      if (!doc || doc.type !== 'pconti') {
        /* .pconti JSON 이 아니고 PCONTI1: 코드라면 코드로 불러온다 */
        if (String(text || '').indexOf('PCONTI1:') >= 0) {
          const ct0 = PC.importContiCode(text);
          PC.toast('콘티를 불러왔어요 (' + ct0.items.length + '곡)', 'ok');
          ui.go('conti', ct0.id);
          return true;
        }
        throw new Error('찬양콘티 .pconti 파일이 아니에요');
      }
      const songs = (doc.songs || []).length;
      const ok = quiet ? true : await PC.confirm('콘티 파일 불러오기', '"' + (doc.conti.title || '콘티') + '" · ' + songs + '곡' + (doc.images && Object.keys(doc.images).length ? ' · 악보 사진 ' + Object.keys(doc.images).length + '장' : '') + '\n내 보관함에 새 콘티로 추가할까요?', '불러오기');
      if (!ok) return false;
      const ct = await PC.importPconti(text);
      PC.toast('콘티 파일을 불러왔어요 (' + ct.items.length + '곡)', 'ok');
      ui.go('conti', ct.id);
      return true;
    } catch (e) { PC.toast((e && e.message) || '콘티 파일을 불러오지 못했어요', 'err'); return false; }
  }
  /* 안드로이드에서 .pconti 를 열었을 때 MainActivity 가 호출 */
  PC.onIncomingFile = function (payload) {
    try {
      const text = (payload && typeof payload === 'object') ? payload.text : String(payload || '');
      if (!text) { PC.toast('열 파일이 비어 있어요', 'err'); return; }
      if (PC.modal.open) PC.modal.close(true);
      setTimeout(() => importPcontiText(text, false), 60);
    } catch (e) { PC.toast('파일을 열지 못했어요', 'err'); }
  };

  /* ══════════════════ 스냅샷(#s=) 불러오기 ══════════════════ */
  async function handleSnapshotHash() {
    const enc = location.hash.slice(3);
    try {
      /* PC.importSnapshot 은 conti.js 에서 정의, decode 는 내부 함수라 여기서 직접 푼다 */
      const bytes = (function (s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const bin = atob(s); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; })(enc.slice(1));
      const docj = JSON.parse(pako.inflateRaw(bytes, { to: 'string' }));
      history.replaceState(null, '', location.pathname + location.search + '#/home');
      ui.route = { name: 'home' }; PC.render();
      const ok = await PC.confirm('공유받은 콘티', '"' + docj.t + '" (' + u.dateLabel(docj.d) + ' · ' + (docj.s || []).length + '곡)을 내 콘티로 불러올까요?', '불러오기');
      if (ok) { const ct = PC.importSnapshot(docj); PC.toast('콘티를 불러왔어요', 'ok'); ui.go('conti', ct.id); }
    } catch (e) { PC.toast('스냅샷 링크를 읽지 못했어요', 'err'); history.replaceState(null, '', location.pathname + location.search + '#/home'); PC.render(); }
  }

  /* ══════════════════ 전역 이벤트 · 시작 ══════════════════ */
  function bindGlobal() {
    const tabbar = document.getElementById('tabbar');
    $$('.tb', tabbar).forEach(b => b.onclick = () => ui.go(b.dataset.tab));
    document.getElementById('fabAdd').onclick = () => PC.openAddMenu();

    window.addEventListener('hashchange', function () {
      if (PC.modal.open) PC.modal.close(true);
      if (PC.worship.isOpen() && parseHash().name !== 'worship') PC.worship.close(true);
      if (parseHash().name !== 'snapshot') PC.render();
    });
    window.addEventListener('popstate', function (e) {
      if (PC.hist && PC.hist.pendingBack) { PC.hist.pendingBack = false; PC.hist.flush(); return; }  /* 우리가 닫으며 되돌린 기록 */
      if (PC.modal.open) { PC.modal.close(true); return; }                                          /* 뒤로가기 → 모달 닫기 */
      if (PC.worship.isOpen() && !PC.worship.mirror) { PC.worship.close(true); return; }           /* 뒤로가기 → 예배 모드 닫기 */
      if (parseHash().name !== 'snapshot') PC.render();
    });
    window.addEventListener('pc:restore', function () { PC.modal.close(true); PC.render(); });

    const fj = document.getElementById('globalFileJson');
    fj.onchange = function () { const f = fj.files && fj.files[0]; fj.value = ''; if (f) importBackupFile(f); };
    const fp = document.getElementById('globalFilePconti');
    if (fp) fp.onchange = async function () {
      const f = fp.files && fp.files[0]; fp.value = ''; if (!f) return;
      try { const text = await f.text(); await importPcontiText(text, false); } catch (e) { PC.toast('콘티 파일을 읽지 못했어요', 'err'); }
    }; }

  /* 앱으로 돌아왔을 때/다시 열렸을 때: 임시저장된 곡 추가 화면 복원 */
  function draftResume() {
    try {
      if (PC.restoreSongDraftIfAny) PC.restoreSongDraftIfAny();
    } catch (e) { }
  }

  async function init() {
    PC.loadState();
    try { await PC.blobs.init(); } catch (e) { }
    /* v1.3.0: v1.2.0 이하 state(localStorage) 안에 박혀 있던 data:image/... 악보를
       IndexedDB `praise_conti_img_db` 로 자동 이전 — state 에는 idb:img_xxxx 참조만 남긴다 (데이터 100% 보존) */
    try {
      const rep = await PC.imgStore.migrateState(PC.state);
      if (rep && rep.changed) {
        PC.saveState(true);
        try { console.log('[PC] 악보 이미지 자동 이전: inline=' + rep.inline + ' remapped=' + rep.remapped + ' state ' + rep.bytesBefore + 'B → ' + rep.bytesAfter + 'B'); } catch (e) { }
      }
    } catch (e) { }
    /* v2.0.0: 계정·팀 시작 — 로그인 유지 · 승인 대기 확인 · 팀 동기화 · 참여코드 */
    try { if (PC.team && PC.team.init) PC.team.init(); } catch (e) { }
    try { await PC.samples.seedIfEmpty(); } catch (e) { }
    try { if (PC.team && PC.team.ensureJoinCodes) PC.team.ensureJoinCodes(PC.state); } catch (e) { }
    PC.sync.init();
    bindGlobal();
    bindPwa();
    if (location.hash.indexOf('#s=') === 0) { handleSnapshotHash(); return; }
    /* v2.0.0: 앱이 다시 열렸는데 주소에 화면이 없으면 마지막 화면(pc_last_route)으로 복귀 */
    if (!location.hash || location.hash === '#' || location.hash === '#/') {
      try {
        const saved = localStorage.getItem(PC.LAST_ROUTE_KEY);
        if (saved && saved.indexOf('#/') === 0 && saved.indexOf('#/worship') !== 0 && saved.length < 200) {
          history.replaceState(null, '', location.pathname + location.search + saved);
        }
      } catch (e) { }
    }
    PC.render();
    if (location.hash.indexOf('#/worship/') === 0) PC.render();
    PC.emit('ready');
    /* 브라우저·유튜브에 다녀오느라 앱이 다시 열렸는데 곡 추가 임시저장이 있으면 그 화면을 그대로 다시 연다 */
    setTimeout(draftResume, 350);
    window.addEventListener('pageshow', function () { setTimeout(draftResume, 120); });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) setTimeout(draftResume, 120); });
    /* 안드로이드가 파일을 넘겨준 경우(onPageFinished 이전에 들어왔을 수도 있음) */
    if (window.__pcIncoming) { const p = window.__pcIncoming; window.__pcIncoming = null; setTimeout(() => PC.onIncomingFile(p), 200); }
  }

  /* v2.0.0: 아이폰(PWA) 안내 배너 · 서비스워커 (배포된 https 사이트에서만) */
  function bindPwa() {
    try {
      const ua = navigator.userAgent || '';
      const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      const standalone = (window.navigator && window.navigator.standalone === true) || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
      const dismissed = localStorage.getItem('pc_ios_banner_dismissed') === '1';
      const banner = document.getElementById('iosBanner');
      if (banner) {
        banner.hidden = !(isIOS && !standalone && !dismissed);
        const bx = document.getElementById('iosBannerClose');
        if (bx) bx.onclick = function () { banner.hidden = true; try { localStorage.setItem('pc_ios_banner_dismissed', '1'); } catch (e) { } };
      }
    } catch (e) { }
    try {
      const hn = location.hostname || '';
      const pwaHost = location.protocol === 'https:' && (/(^|\.)pages\.dev$/.test(hn) || /(^|\.)github\.io$/.test(hn));
      if (pwaHost && 'serviceWorker' in navigator) {
        navigator.serviceWorker.register('sw.js').catch(function () { });
      }
    } catch (e) { }
  }
  PC.bindPwa = bindPwa;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
