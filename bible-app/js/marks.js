/* ============================================================================
   marks.js — 북마크 · 형광펜(5색) · 구절 메모
   한 절 = 한 문서(id `책.장.절`)로 두어 기기 사이에서도 한 줄씩 맞춰진다.
   ========================================================================== */
(function (g) {
  'use strict';
  var MEM = null;                  /* '책.장.절' → {mark, hl, memo, at} */

  function key(book, ch, v) { return book + '.' + ch + '.' + v; }

  function load() {
    if (MEM) return Promise.resolve(MEM);
    return DB.get('kv', 'marks').then(function (m) {
      MEM = m || {};
      return MEM;
    });
  }
  function persist() { return DB.put('kv', 'marks', MEM); }

  function all() { return load().then(function () { return MEM; }); }

  function get(book, ch, v) {
    return load().then(function () { return MEM[key(book, ch, v)] || null; });
  }

  function chapterMarks(book, ch) {
    return load().then(function () {
      var out = {};
      var p = book + '.' + ch + '.';
      Object.keys(MEM).forEach(function (k) {
        if (k.indexOf(p) === 0) out[k.slice(p.length)] = MEM[k];
      });
      return out;
    });
  }

  function set(book, ch, v, patch) {
    return load().then(function () {
      var k = key(book, ch, v);
      var cur = MEM[k] || { mark: false, hl: 0, memo: '' };
      Object.keys(patch).forEach(function (p) { cur[p] = patch[p]; });
      cur.at = new Date().toISOString();
      var empty = !cur.mark && !cur.hl && !(cur.memo || '').trim();
      if (empty) {
        delete MEM[k];
        Sync.save('mark', k, null, true);
      } else {
        MEM[k] = cur;
        Sync.save('mark', k, cur);
      }
      return persist().then(function () { return empty ? null : cur; });
    });
  }

  function toggleBookmark(book, ch, v) {
    return get(book, ch, v).then(function (cur) {
      return set(book, ch, v, { mark: !(cur && cur.mark) });
    });
  }

  function toggleHl(book, ch, v, color) {
    return get(book, ch, v).then(function (cur) {
      var next = (cur && cur.hl === color) ? 0 : color;
      return set(book, ch, v, { hl: next });
    });
  }

  function setMemo(book, ch, v, memo) {
    return set(book, ch, v, { memo: memo || '' });
  }

  function list(filter) {
    return load().then(function () {
      var out = [];
      Object.keys(MEM).forEach(function (k) {
        var m = MEM[k];
        if (filter === 'mark' && !m.mark) return;
        if (filter === 'hl' && !m.hl) return;
        if (filter === 'memo' && !(m.memo || '').trim()) return;
        var p = k.split('.');
        out.push({ book: p[0], ch: +p[1], v: +p[2], mark: !!m.mark, hl: m.hl || 0, memo: m.memo || '', at: m.at });
      });
      out.sort(function (a, b) {
        var ia = U.bookIndex(a.book), ib = U.bookIndex(b.book);
        if (ia !== ib) return ia - ib;
        if (a.ch !== b.ch) return a.ch - b.ch;
        return a.v - b.v;
      });
      return out;
    });
  }

  function applyRemote(docs) {
    return load().then(function () {
      docs.forEach(function (d) {
        if (d.deleted) delete MEM[d.id];
        else MEM[d.id] = d.doc;
      });
      return persist();
    });
  }

  function replace(m) {
    MEM = m || {};
    return persist();
  }

  g.Marks = {
    all: all, get: get, set: set, chapterMarks: chapterMarks, toggleBookmark: toggleBookmark,
    toggleHl: toggleHl, setMemo: setMemo, list: list, applyRemote: applyRemote, replace: replace,
    key: key
  };
})(window);
