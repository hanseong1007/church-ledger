/* ══════════════════════════════════════════════════════════════
   🎵 찬양콘티 — music.js
   12키 · 조옮김(코드 변환) · 키 흐름/브리지 추천 · 송폼 추천 · 초성 검색 · 유튜브
   ══════════════════════════════════════════════════════════════ */
window.PC = window.PC || {};
(function () {
  'use strict';
  const PC = window.PC;

  const KEYS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  const PC_OF = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };

  const PART_COLORS = { A: '#3b6fd8', B: '#d94a3f', C: '#f59e0b', D: '#16a34a', E: '#7c3aed', F: '#0891b2' };
  const SPECIAL = { '전주': '#0ea5e9', '간주': '#f59e0b', '후주': '#0ea5e9', '태그': '#8b5cf6', '엔딩': '#64748b', '브릿지': '#e11d48' };
  const VCH_NAME = { A: 'Verse', B: 'Chorus', C: 'Bridge', D: 'Tag', E: 'Outro', F: 'Final' };
  const VCH_SPECIAL = { '전주': 'Intro', '간주': 'Interlude', '후주': 'Outro', '태그': 'Tag', '엔딩': 'Ending', '브릿지': 'Bridge' };

  function keyIndex(k) {
    const s = String(k || '').trim();
    if (s in PC_OF) return PC_OF[s];
    const m = /^([A-G])([#b]?)$/.exec(s); if (!m) return 0;
    return PC_OF[m[1] + m[2]] != null ? PC_OF[m[1] + m[2]] : PC_OF[m[1]] || 0;
  }
  function keyName(idx, preferFlat) {
    idx = ((idx % 12) + 12) % 12;
    return preferFlat ? FLAT[idx] : SHARP[idx];
  }
  function keyPrefFlat(k) { const s = KEYS[keyIndex(k)]; return s.indexOf('b') >= 0 || s === 'F'; }
  function canonKey(k) { return KEYS[keyIndex(k)]; }

  /* ── 코드 토큰 ── */
  const CHORD_RE = /^[A-G][#b]?(?:maj|min|m|M|dim|aug|sus|add|no|°|\+)?(?:\d+)?(?:maj|sus|add|b|#|no)?(?:\d+)?(?:(?:b|#)\d+)?(?:\/[A-G][#b]?)?$/;
  function isChord(tok) {
    if (!tok) return false;
    const t = tok.replace(/^[\[\(\{'"`,|]+/, '').replace(/[\]\)\}'",|.:;]+$/, '');
    if (!t || t.length > 12) return false;
    return CHORD_RE.test(t);
  }
  function transposeChord(tok, semis, flatPref) {
    const lead = (tok.match(/^[\[\(\{'"`,|]+/) || [''])[0];
    const trail = (tok.match(/[\]\)\}'",|.:;]+$/) || [''])[0];
    let core = tok.slice(lead.length, tok.length - trail.length);
    const m = /^([A-G])([#b]?)(.*?)(?:\/([A-G][#b]?))?$/.exec(core);
    if (!m) return tok;
    const root = keyName(keyIndex(m[1] + m[2]) + semis, flatPref) + m[3];
    let bass = '';
    if (m[4]) bass = '/' + keyName(keyIndex(m[4]) + semis, flatPref);
    return lead + root + bass + trail;
  }
  /* 텍스트 코드표 전체를 조옮김 (공백 기준 토큰 단위) */
  function transposeText(text, fromKey, toKey) {
    const semis = (keyIndex(toKey) - keyIndex(fromKey) + 12) % 12;
    if (!text || semis === 0) return text || '';
    const flatPref = keyPrefFlat(toKey);
    return String(text).split(/(\s+)/).map(tok => {
      if (!tok || /^\s+$/.test(tok)) return tok;
      if (!isChord(tok)) return tok;
      return transposeChord(tok, semis, flatPref);
    }).join('');
  }

  /* ── 키 흐름 · 브리지 코드 추천 ── */
  const INTERVALS = ['같은 키', '반음 위', '온음 위(장2도)', '단3도 위', '장3도 위', '완전4도 위', '감5도 위', '완전5도 위', '단6도 위', '장6도 위', '단7도 위', '장7도 위'];
  function interval(fromKey, toKey) {
    const diff = (keyIndex(toKey) - keyIndex(fromKey) + 12) % 12;
    let label = INTERVALS[diff];
    if (diff === 5) label += ' · 5도 아래';
    if (diff === 7) label += ' · 4도 아래';
    if (diff === 10) label += ' · 온음 아래';
    return { diff, label };
  }
  function diatonic(key) {
    /* 장조 다이아토닉 7코드: I ii iii IV V vi vii° */
    const idx = keyIndex(key); const flat = keyPrefFlat(key);
    const base = [0, 2, 4, 5, 7, 9, 11];
    const semi = ['', 'm', 'm', '', '', 'm', 'dim'];
    return base.map((b, i) => ({ deg: i + 1, root: keyName(idx + b, flat), chord: keyName(idx + b, flat) + semi[i] }));
  }
  function bridgeTips(fromKey, toKey) {
    const diff = (keyIndex(toKey) - keyIndex(fromKey) + 12) % 12;
    if (diff === 0) return { diff, label: INTERVALS[0], tips: [] };
    const info = interval(fromKey, toKey);
    const flat = keyPrefFlat(toKey);
    const fName = canonKey(fromKey), tName = canonKey(toKey);
    const fromIdx = keyIndex(fromKey), toIdx = keyIndex(toKey);
    const tips = [];
    const dom7 = keyName(toIdx + 7, flat) + '7';
    if (keyName(toIdx + 7, flat) === fName) {
      tips.push(fName + ' → ' + fName + '7 → ' + tName + '  (지금 코드에 7음을 붙여 목표 키의 5도7화음으로 만들어 해결)');
    } else {
      tips.push(fName + ' → ' + dom7 + ' → ' + tName + '  (목표 키의 5도7화음을 거쳐 자연스럽게 해결)');
    }
    const vOfFromRoot = keyName(fromIdx + 7, flat);
    const v7 = vOfFromRoot + '7';
    const third = keyName(fromIdx + 7 + 4, flat);
    if (v7 + '/' + third !== dom7) tips.push(fName + ' → ' + v7 + '/' + third + ' → ' + tName + '  (5도7화음/3음 경유 — 베이스가 반음으로 내려가 부드러워요)');
    if (diff === 1) tips.push(fName + ' → ' + dom7 + ' → ' + tName + '  (반음 올림은 5도7화음이 가장 자연스러워요)');
    if (diff === 2) tips.push(fName + ' → ' + keyName(toIdx + 7, flat) + ' → ' + tName + '  (온음 올림 — 5도 코드를 먼저 밟아 보세요)');
    return { diff, label: info.label, tips };
  }

  /* ── 송폼 ── */
  function partOf(label) {
    const m = /^([A-F])(\d*)$/.exec(String(label || ''));
    return m ? { part: m[1], num: m[2] || '' } : { part: null, num: '' };
  }
  function partColor(label, song) {
    const p = partOf(label);
    if (p.part) {
      const ov = song && song.parts && song.parts[p.part];
      return (ov && ov.color) || PART_COLORS[p.part];
    }
    return SPECIAL[label] || '#64748b';
  }
  function partName(label, song) {
    const p = partOf(label);
    if (p.part && song && song.parts && song.parts[p.part] && song.parts[p.part].name) return song.parts[p.part].name;
    return '';
  }
  function dispLabel(label, song, notation) {
    const mode = notation || (song && song.notation) || (PC.state && PC.state.settings.notation) || 'ABC';
    if (mode !== 'VCH') return label;
    const p = partOf(label);
    if (p.part) {
      const base = partName(label, song) || VCH_NAME[p.part] || p.part;
      return base + (p.num ? ' ' + p.num : '');
    }
    return VCH_SPECIAL[label] || label;
  }
  function partLetters(form) {
    const out = [];
    (form || []).forEach(sl => { const p = partOf(sl.label); if (p.part && out.indexOf(p.part) < 0) out.push(p.part); });
    return out;
  }
  function suggestForm(title, artist) {
    const T = [
      ['A', 'A', 'B', 'A', 'B', 'C', 'B'],
      ['A', 'A', 'B', '간주', 'A', 'A', 'B', 'B'],
      ['A', 'B', 'A', 'B', 'C', 'B'],
      ['A', 'A', 'B', 'B', 'C', 'C', 'B', 'B'],
      ['A', 'B', 'B', 'A', 'B', 'B'],
      ['A', 'A', 'B', 'A', 'B', 'A', 'B', 'C', 'B']
    ];
    const s = String(title || '') + '|' + String(artist || '');
    let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 1000003;
    const tpl = T[h % T.length];
    const count = {}; tpl.forEach(x => { count[x] = (count[x] || 0) + 1; });
    const seen = {};
    return tpl.map(x => {
      seen[x] = (seen[x] || 0) + 1;
      /* 절(A)만 A1·A2… 번호를 붙이고, 후렴(B)·브릿지(C)는 그대로 둡니다 (실제 악보 관례) */
      if (x === 'A' && count[x] >= 2) return 'A' + seen[x];
      return x;
    });
  }
  function formLabelList(song, notation) { return (song.form || []).map(sl => dispLabel(sl.label, song, notation)); }

  /* ── 초성 검색 ── */
  const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  function chosung(str) {
    let out = '';
    for (const ch of String(str || '')) {
      const c = ch.charCodeAt(0);
      if (c >= 0xAC00 && c <= 0xD7A3) out += CHO[Math.floor((c - 0xAC00) / 588)];
      else out += ch.toLowerCase();
    }
    return out;
  }
  function matchSearch(song, q) {
    const s = String(q || '').trim().toLowerCase();
    if (!s) return true;
    const title = String(song.title || '');
    if (title.toLowerCase().indexOf(s) >= 0) return true;
    if (String(song.artist || '').toLowerCase().indexOf(s) >= 0) return true;
    if (String(song.key || '').toLowerCase() === s) return true;
    if (chosung(title).indexOf(s) >= 0) return true;
    if (song.artist && chosung(song.artist).indexOf(s) >= 0) return true;
    if (String(song.code || '').toLowerCase().indexOf(s) >= 0) return true;
    return false;
  }

  /* ── 유튜브 ── */
  function ytId(input) {
    const s = String(input || '').trim();
    if (!s) return '';
    if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
    const m = /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/|watch\/))([A-Za-z0-9_-]{11})/.exec(s);
    if (m) return m[1];
    const m2 = /[?&]v=([A-Za-z0-9_-]{11})/.exec(s);
    return m2 ? m2[1] : '';
  }

  PC.music = {
    KEYS, SHARP, FLAT, PART_COLORS, SPECIAL, VCH_NAME, VCH_SPECIAL,
    keyIndex, keyName, keyPrefFlat, canonKey,
    isChord, transposeChord, transposeText,
    interval, diatonic, bridgeTips,
    partOf, partColor, partName, dispLabel, partLetters, suggestForm, formLabelList,
    chosung, matchSearch, ytId
  };
})();
