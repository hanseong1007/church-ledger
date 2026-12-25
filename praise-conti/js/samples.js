/* ══════════════════════════════════════════════════════════════
   🎵 찬양콘티 — samples.js
   체험용 샘플 콘티 · 저작권 안전 자체 제작 SVG 악보(코드 차트) 이미지
   ══════════════════════════════════════════════════════════════ */
window.PC = window.PC || {};
(function () {
  'use strict';
  const PC = window.PC;
  const FONT = "'Noto Sans CJK KR','Noto Sans KR','Malgun Gothic',sans-serif";

  const SHEET_W = 1000, SHEET_H = 1320;

  function escXml(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  /* 자체 제작 샘플 악보 (가사·멜로디 모두 이 앱을 위해 새로 만든 것) */
  function sheetSvg(cfg) {
    const rows = cfg.rows || [];
    const partCol = { A: '#3b6fd8', B: '#d94a3f', C: '#f59e0b', D: '#16a34a' };
    let s = '';
    s += '<svg xmlns="http://www.w3.org/2000/svg" width="' + SHEET_W + '" height="' + SHEET_H + '" viewBox="0 0 ' + SHEET_W + ' ' + SHEET_H + '">';
    s += '<rect width="' + SHEET_W + '" height="' + SHEET_H + '" fill="#fffdf8"/>';
    /* 제목 */
    s += '<text x="500" y="86" text-anchor="middle" font-family="' + FONT + '" font-size="46" font-weight="800" fill="#1b1f3b">' + escXml(cfg.title) + '</text>';
    if (cfg.sub) s += '<text x="500" y="124" text-anchor="middle" font-family="' + FONT + '" font-size="22" fill="#6b7086">' + escXml(cfg.sub) + '</text>';
    s += '<text x="42" y="126" font-family="' + FONT + '" font-size="22" fill="#3b405a">' + escXml(cfg.artist || '') + '</text>';
    s += '<text x="958" y="126" text-anchor="end" font-family="' + FONT + '" font-size="24" font-weight="800" fill="#1b1f3b">' + escXml(cfg.key + '키 · ♩' + cfg.bpm) + '</text>';
    if (cfg.pageLabel) s += '<text x="958" y="160" text-anchor="end" font-family="' + FONT + '" font-size="20" fill="#8a8fa6">' + escXml(cfg.pageLabel) + '</text>';

    const y0base = 200, step = 262;
    rows.forEach((row, i) => {
      const y0 = y0base + i * step;
      /* 파트 배지 */
      if (row.part) {
        const col = partCol[row.part] || '#64748b';
        s += '<rect x="10" y="' + (y0 + 4) + '" width="54" height="52" rx="14" fill="' + col + '" opacity="0.92"/>';
        s += '<text x="37" y="' + (y0 + 40) + '" text-anchor="middle" font-family="' + FONT + '" font-size="30" font-weight="800" fill="#ffffff">' + escXml(row.part) + '</text>';
      }
      /* 마디 구분선 */
      for (let b = 0; b <= 4; b++) {
        const bx = 62 + b * 228;
        s += '<line x1="' + bx + '" y1="' + (y0 + 44) + '" x2="' + bx + '" y2="' + (y0 + 104) + '" stroke="#b9bed6" stroke-width="2"/>';
      }
      /* 오선 4줄 */
      for (let ln = 0; ln < 4; ln++) {
        const ly = y0 + 54 + ln * 12;
        s += '<line x1="62" y1="' + ly + '" x2="974" y2="' + ly + '" stroke="#c8cce0" stroke-width="1.6"/>';
      }
      /* 코드 */
      (row.chords || []).forEach((ch, j) => {
        const cx = 78 + j * 228;
        s += '<text x="' + cx + '" y="' + (y0 + 36) + '" font-family="' + FONT + '" font-size="30" font-weight="800" fill="#1d4ed8">' + escXml(ch) + '</text>';
      });
      /* 음표 (장식) */
      const ny = [2, 1, 3, 0, 2, 1, 3, 2];
      for (let k = 0; k < 8; k++) {
        const nx = 96 + k * 108;
        const yy = y0 + 54 + ny[k] * 12;
        s += '<ellipse cx="' + nx + '" cy="' + yy + '" rx="10" ry="7.5" fill="#1b1f3b" transform="rotate(-18 ' + nx + ' ' + yy + ')"/>';
        s += '<line x1="' + (nx + 9) + '" y1="' + yy + '" x2="' + (nx + 9) + '" y2="' + (yy - 36) + '" stroke="#1b1f3b" stroke-width="2.6"/>';
      }
      /* 가사 */
      const ly1 = y0 + 162;
      s += '<text x="78" y="' + ly1 + '" font-family="' + FONT + '" font-size="31" font-weight="600" fill="#1b1f3b">' + escXml(row.lyric || '') + '</text>';
      if (row.lyric2) s += '<text x="78" y="' + (ly1 + 42) + '" font-family="' + FONT + '" font-size="29" fill="#4a4f68">' + escXml(row.lyric2) + '</text>';
    });

    s += '<line x1="42" y1="' + (SHEET_H - 62) + '" x2="958" y2="' + (SHEET_H - 62) + '" stroke="#e2e0ee" stroke-width="2"/>';
    s += '<text x="500" y="' + (SHEET_H - 26) + '" text-anchor="middle" font-family="' + FONT + '" font-size="20" fill="#8a8fa6">샘플 악보 · 찬양콘티에서 새로 만든 연습용 코드 차트</text>';
    s += '</svg>';
    return s;
  }

  function svgToDataUrl(svg) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = function () {
        try {
          const c = document.createElement('canvas'); c.width = SHEET_W; c.height = SHEET_H;
          const ctx = c.getContext('2d'); ctx.fillStyle = '#fffdf8'; ctx.fillRect(0, 0, SHEET_W, SHEET_H);
          ctx.drawImage(img, 0, 0, SHEET_W, SHEET_H);
          resolve(c.toDataURL('image/jpeg', 0.92));
        } catch (e) { reject(e); }
      };
      img.onerror = function () { reject(new Error('샘플 악보를 그리지 못했어요')); };
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    });
  }

  async function buildSample() {
    const u = PC.util, M = PC.music;
    const now = u.now();
    /* 1) 은혜의 샘 (샘플) — A키, 1장 */
    const s1id = PC.imgStore.newId(); const s1data = await svgToDataUrl(sheetSvg({
      title: '은혜의 샘', sub: '(샘플 곡 · 연습용)', artist: '찬양팀 샘플', key: 'A', bpm: 72, pageLabel: '1 / 1',
      rows: [
        { part: 'A', chords: ['A', 'E/G#', 'F#m7', 'D'], lyric: '새벽마다 흘러오는 맑은 샘물', lyric2: '마른 땅에 스며드는 주의 은혜' },
        { chords: ['A', 'E/G#', 'D', 'E'], lyric: '내가 서 있는 이 자리에도', lyric2: '은혜의 노래가 흐르네' },
        { chords: ['F#m7', 'C#m7', 'D', 'A/C#'], lyric: '잠잠하던 내 마음 위에', lyric2: '주님의 빛이 내려와' },
        { part: 'B', chords: ['Bm7', 'E7', 'A', 'A'], lyric: '은혜의 샘아 솟아올라', lyric2: '오늘도 주를 찬양하네' }
      ]
    }));
    await PC.imgStore.put(s1data, s1id);
    const song1 = PC.normSong({
      id: u.uid('s'), title: '은혜의 샘 (샘플)', artist: '찬양팀 샘플', key: 'A', bpm: 72, yt: '',
      form: [{ id: u.uid('sl'), label: 'A1' }, { id: u.uid('sl'), label: 'B' }, { id: u.uid('sl'), label: 'A2' }, { id: u.uid('sl'), label: 'B' }, { id: u.uid('sl'), label: 'B' }, { id: u.uid('sl'), label: 'B' }],
      sheets: [{ id: s1id, w: SHEET_W, h: SHEET_H }],
      pins: [{ id: u.uid('p'), label: 'A', sheet: 0, x: 0.012, y: 0.165 }, { id: u.uid('p'), label: 'B', sheet: 0, x: 0.012, y: 0.775 }],
      strokes: [], notes: [{ id: u.uid('n'), tab: 'leader', text: '1절 끝나고 후렴 두 번 — 마지막은 잔잔하게', at: now }],
      code: 'A  E/G#  F#m7  D\n새벽마다 흘러오는 맑은 샘물\nA  E/G#  D  E\n내가 서 있는 이 자리에도\n\nBm7  E7  A\n은혜의 샘아 솟아올라',
      status: 'check', notation: 'ABC', createdAt: now, updatedAt: now
    });
    /* 2) 빛 가운데 걷네 (샘플) — D키, 2장 */
    const s2a = PC.imgStore.newId(), s2b = PC.imgStore.newId();
    const d2a = await svgToDataUrl(sheetSvg({
      title: '빛 가운데 걷네', sub: '(샘플 곡 · 연습용)', artist: '찬양팀 샘플', key: 'D', bpm: 84, pageLabel: '1 / 2',
      rows: [
        { part: 'A', chords: ['D', 'A/C#', 'Bm7', 'G'], lyric: '우리 걸어가는 이 길 위에', lyric2: '빛이 먼저 앞서 가시네' },
        { chords: ['D', 'A/C#', 'G', 'A'], lyric: '흔들리던 발걸음마다', lyric2: '주의 손이 붙드시네' },
        { part: 'B', chords: ['G', 'A', 'F#m7', 'Bm7'], lyric: '빛 가운데 걸어가리', lyric2: '어둠은 이미 물러가' },
        { chords: ['G', 'A', 'D', 'D'], lyric: '주의 사랑 노래하며', lyric2: '오늘도 함께 걸으리' }
      ]
    }));
    const d2b = await svgToDataUrl(sheetSvg({
      title: '빛 가운데 걷네', sub: '(샘플 곡 · 연습용)', artist: '찬양팀 샘플', key: 'D', bpm: 84, pageLabel: '2 / 2',
      rows: [
        { part: 'C', chords: ['G', 'A', 'F#m7', 'Bm7'], lyric: '두려움 없는 마음으로', lyric2: '주님만 바라보며' },
        { chords: ['Em7', 'A7', 'D', 'D'], lyric: '오늘도 주를 찬양하네', lyric2: '영원히 주를 찬양하네' }
      ]
    }));
    await PC.imgStore.put(d2a, s2a); await PC.imgStore.put(d2b, s2b);
    const song2 = PC.normSong({
      id: u.uid('s'), title: '빛 가운데 걷네 (샘플)', artist: '찬양팀 샘플', key: 'D', bpm: 84, yt: '',
      form: ['A', 'A', 'B', '간주', 'A', 'A', 'B', 'B'].map(l => ({ id: u.uid('sl'), label: l === 'A' ? 'A' : l })), /* 아래에서 번호 라벨로 다시 채움 */
      sheets: [{ id: s2a, w: SHEET_W, h: SHEET_H }, { id: s2b, w: SHEET_W, h: SHEET_H }],
      pins: [{ id: u.uid('p'), label: 'A', sheet: 0, x: 0.012, y: 0.165 }, { id: u.uid('p'), label: 'B', sheet: 0, x: 0.012, y: 0.565 }, { id: u.uid('p'), label: 'C', sheet: 1, x: 0.012, y: 0.165 }],
      strokes: [], notes: [],
      code: 'D  A/C#  Bm7  G\n우리 걸어가는 이 길 위에\nG  A  F#m7  Bm7\n빛 가운데 걸어가리',
      status: 'ok', notation: 'ABC', createdAt: now, updatedAt: now
    });
    /* A는 A1, A2… 번호가 붙게 다시 라벨 */
    const seq = ['A1', 'A2', 'B', '간주', 'A3', 'A4', 'B', 'C', 'B'];
    song2.form = seq.map(l => ({ id: u.uid('sl'), label: l }));

    const conti = PC.normConti({
      id: u.uid('c'), title: '주일예배 콘티', date: u.todayISO(u.nextSunday()),
      items: [{ uid: u.uid('it'), songId: song1.id, key: '', meditation: '' }, { uid: u.uid('it'), songId: song2.id, key: '', meditation: '' }],
      teamMsg: '이번 주도 한마음으로 찬양해요 🙌', roles: ['인도', '싱어'], people: '',
      createdAt: now, updatedAt: now
    });
    return { songs: [song1, song2], contis: [conti] };
  }

  const samples = PC.samples = {
    SHEET_W, SHEET_H, sheetSvg, svgToDataUrl, buildSample,
    async seedIfEmpty() {
      if (PC.state.songs.length || PC.state.contis.length) return false;
      try {
        const b = await buildSample();
        PC.state.songs.push.apply(PC.state.songs, b.songs);
        PC.state.contis.push.apply(PC.state.contis, b.contis);
        /* v2.0.3: 처음 생성되는 샘플 상태는 updatedAt = 0 · isSampleOnly = true — 실제 시트 백업이 항상 우선 */
        PC.saveState(true, { sample: true });
        return true;
      } catch (e) { console.warn('sample seed failed', e); return false; }
    },
    async addSampleConti() {
      const wasSample = PC.isSampleOnlyState(PC.state);
      const b = await buildSample();
      PC.state.songs.push.apply(PC.state.songs, b.songs);
      PC.state.contis.push.apply(PC.state.contis, b.contis);
      /* 빈 기기·샘플 상태에서 샘플을 더 넣은 것이면 여전히 샘플 상태 (실제 사용자 곡이 있으면 일반 저장) */
      PC.saveState(true, wasSample ? { sample: true } : undefined);
      return b.contis[0];
    }
  };
})();
