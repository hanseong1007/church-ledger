/* 덕신교회 찬양 · 악보 전조 엔진
   - 코드 이름 하나/한 줄을 반음 단위로 옮긴다.
   - 분수 코드(D/F#), 텐션(Em7, Gadd9, Dsus4, Cmaj7, Am7b5)을 그대로 살린다.
   - 키에 맞춰 샵(#)/플랫(♭) 표기를 고르고, 카포 운지키를 계산한다. */
(function (global) {
  'use strict';

  var SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  var FLAT  = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  var PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

  /* 코드 뒤에 붙는 품질·텐션 이름들 (이 글자들로만 이루어져야 코드로 본다) */
  var QUALITY = /^(maj|min|dim|aug|sus|add|no|alt|m|M|ø|°|o|\+|-|\^|\(|\)|#|b|[0-9])*$/;

  var FLAT_KEYS_PC = [5, 10, 3, 8, 1, 6];   /* F Bb Eb Ab Db Gb */

  function pcOf(name) {
    if (!name) return null;
    var m = /^([A-G])([#b]?)$/.exec(name);
    if (!m) return null;
    var v = PC[m[1]];
    if (m[2] === '#') v += 1;
    if (m[2] === 'b') v -= 1;
    return ((v % 12) + 12) % 12;
  }

  function noteAt(pc, mode) {
    var arr = (mode === 'flat') ? FLAT : SHARP;
    return arr[((pc % 12) + 12) % 12];
  }

  /* 키 이름 → {pc, minor, name} ; "G", "Am", "Bb", "F#m" */
  function parseKey(name) {
    var s = String(name == null ? '' : name).trim().replace(/♯/g, '#').replace(/♭/g, 'b');
    var m = /^([A-G])([#b]?)\s*(m|min|minor)?$/i.exec(s);
    if (!m) return null;
    var pc = pcOf(m[1].toUpperCase() + m[2]);
    var minor = !!m[3];
    var mode = FLAT_KEYS_PC.indexOf(pc) >= 0 ? 'flat' : 'sharp';
    if (m[2] === 'b') mode = 'flat';
    if (m[2] === '#') mode = 'sharp';
    return {
      pc: pc, minor: minor, mode: mode,
      name: noteAt(pc, mode) + (minor ? 'm' : '')
    };
  }

  /* 코드 하나 옮기기. 코드가 아니면 그대로 돌려준다.
     mode: 'sharp' | 'flat' | 'auto'(원래 코드의 ♯/♭ 성향을 살리고, 없으면 keyMode 를 따른다) */
  function transposeChord(token, semis, mode, keyMode) {
    if (!token) return token;
    var s = String(token).replace(/♯/g, '#').replace(/♭/g, 'b');
    /* 앞뒤 꾸밈표시(괄호·쉼표·마디선)는 그대로 두고 알맹이만 옮긴다 */
    var pre = '', post = '';
    var m0 = /^([(\[{|]*)([\s\S]*?)([)\]}|,;:.]*)$/.exec(s);
    pre = m0[1]; post = m0[3]; s = m0[2];
    if (!s) return token;
    var m = /^([A-G])([#b]?)([^\/]*)(?:\/([A-G])([#b]?))?$/.exec(s);
    if (!m) return token;
    var rest = m[3] || '';
    if (rest && !QUALITY.test(rest)) return token;        /* 'Verse', 'N.C.' 같은 글자는 건드리지 않는다 */
    /* '자동'은 목표 키의 조표를 따른다 (샵 키면 ♯, 플랫 키면 ♭) */
    var useMode = (mode === 'auto') ? (keyMode === 'flat' ? 'flat' : 'sharp') : mode;
    var root = ((pcOf(m[1] + m[2]) + semis) % 12 + 12) % 12;
    var out = noteAt(root, useMode) + rest;
    if (m[4]) {
      var bass = ((pcOf(m[4] + (m[5] || '')) + semis) % 12 + 12) % 12;
      out += '/' + noteAt(bass, useMode);
    }
    return pre + out + post;
  }

  /* 코드가 한 줄에 여럿 있을 때("G  D/F# | Em") 낱말 단위로 옮긴다 */
  function transposeLine(line, semis, mode, keyMode) {
    if (!line) return line;
    return String(line).replace(/\S+/g, function (tok) { return transposeChord(tok, semis, mode, keyMode); });
  }

  function keyOffset(fromKey, toKey) {
    var a = parseKey(fromKey), b = parseKey(toKey);
    if (!a || !b) return 0;
    var d = (b.pc - a.pc + 12) % 12;
    return d > 6 ? d - 12 : d;            /* -6 … +6 으로 가장 가까운 쪽 */
  }

  function keyAt(fromKey, semis) {
    var a = parseKey(fromKey);
    if (!a) return '';
    var pc = ((a.pc + semis) % 12 + 12) % 12;
    var mode = a.mode;
    return noteAt(pc, mode) + (a.minor ? 'm' : '');
  }

  /* 카포: 목표 키에서 카포를 n칸 끼면 n반음 내려 잡는다 */
  function capoPlayKey(targetKey, capo) {
    return keyAt(targetKey, -Math.abs(capo || 0));
  }

  /* 키 목록 — 목표 키 고르기 상자에 쓴다 */
  var MAJOR_KEYS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  var MINOR_KEYS = ['Am', 'Bbm', 'Bm', 'Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m'];

  global.Chords = {
    SHARP: SHARP, FLAT: FLAT, MAJOR_KEYS: MAJOR_KEYS, MINOR_KEYS: MINOR_KEYS,
    pcOf: pcOf, noteAt: noteAt, parseKey: parseKey,
    transposeChord: transposeChord, transposeLine: transposeLine,
    keyOffset: keyOffset, keyAt: keyAt, capoPlayKey: capoPlayKey
  };
})(typeof window !== 'undefined' ? window : globalThis);
