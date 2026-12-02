/* Gemini AI — 악보에서 코드 위치·가사 읽기
   · 키는 이 기기의 localStorage 에만 저장한다(동기화·화면 표시 없음).
   · x-goog-api-key 헤더로 먼저 보내고, 거절되면 ?key= 로 한 번 더 시도한다. */
(function (global) {
  'use strict';

  var LSK = 'worship.gemini.v1';
  var API = 'https://generativelanguage.googleapis.com/v1beta/models/';

  function load() {
    try { return JSON.parse(localStorage.getItem(LSK) || '{}') || {}; } catch (e) { return {}; }
  }
  function save(cfg) {
    try { localStorage.setItem(LSK, JSON.stringify(cfg)); } catch (e) {}
  }
  function getKey() { return String(load().key || ''); }
  function getModel() { return String(load().model || 'gemini-2.5-flash'); }
  function setKey(k) { var c = load(); c.key = String(k || '').trim(); save(c); }
  function setModel(m) { var c = load(); c.model = String(m || 'gemini-2.5-flash'); save(c); }
  function hasKey() { return !!getKey(); }

  function stripDataUrl(u) {
    var i = String(u || '').indexOf(',');
    return { mime: /^data:([^;]+)/.exec(u || '') ? /^data:([^;]+)/.exec(u)[1] : 'image/jpeg', b64: i >= 0 ? u.slice(i + 1) : u };
  }

  /* 보내기 전에 긴 쪽 1600px 로 줄인다 (토큰·전송량을 줄이고 좌표는 이 크기 기준) */
  function shrink(dataUrl, maxSide) {
    return new Promise(function (res) {
      var img = new Image();
      img.onload = function () {
        var w = img.naturalWidth, h = img.naturalHeight;
        var k = Math.min(1, (maxSide || 1600) / Math.max(w, h));
        if (k >= 0.999) return res({ dataUrl: dataUrl, w: w, h: h });
        var cv = document.createElement('canvas');
        cv.width = Math.round(w * k); cv.height = Math.round(h * k);
        var cx = cv.getContext('2d');
        cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
        cx.drawImage(img, 0, 0, cv.width, cv.height);
        res({ dataUrl: cv.toDataURL('image/jpeg', 0.9), w: cv.width, h: cv.height });
      };
      img.onerror = function () { res({ dataUrl: dataUrl, w: 0, h: 0 }); };
      img.src = dataUrl;
    });
  }

  var SCHEMA_TEXT = [
    '너는 교회 찬양 악보를 읽는 도우미다. 사진 속 악보를 보고 아래 JSON 만 정확히 돌려준다.',
    '{',
    '  "title": "곡 제목(모르면 빈 문자열)",',
    '  "key": "조성. 예: G, D, Bb, Am",',
    '  "capo": 0,',
    '  "chords": [ { "text": "D/F#", "x": 120, "y": 240, "w": 52, "h": 24 } ],',
    '  "sections": [ { "tag": "1절", "lines": ["가사 한 줄", "..."] } ]',
    '}',
    '규칙',
    '- chords 는 악보 위에 인쇄된 코드 이름 하나마다 하나씩. x,y,w,h 는 보낸 사진의 픽셀 좌표(왼쪽 위 기준).',
    '- 코드 글자를 감싸는 상자를 실제 글자 크기에 가깝게 잡고, 줄이면 안 되는 코드는 그대로 적는다.',
    '- 코드가 위에 두 줄로 겹쳐 있으면 낱개 코드마다 따로 적는다.',
    '- sections 는 절·후렴·브릿지·엔딩으로 나눈 가사. 태그는 "1절","2절","후렴","브릿지","엔딩" 처럼 쓴다. 태그를 모르면 "1절" 하나로 둔다.',
    '- 가사는 들리는 대로 정확히, 줄바꿈을 살린다.',
    '- 설명·인사말 없이 JSON 객체만 출력한다.'
  ].join('\n');

  function endpoint(model, useQueryKey, key) {
    var base = API + encodeURIComponent(model) + ':generateContent';
    return useQueryKey ? (base + '?key=' + encodeURIComponent(key)) : base;
  }

  async function callOnce(model, key, body, useQueryKey) {
    var headers = { 'Content-Type': 'application/json' };
    if (!useQueryKey) headers['x-goog-api-key'] = key;
    var r = await fetch(endpoint(model, useQueryKey, key), {
      method: 'POST', headers: headers, body: JSON.stringify(body)
    });
    var txt = await r.text();
    var j = null;
    try { j = JSON.parse(txt); } catch (e) {}
    return { ok: r.ok, status: r.status, json: j, text: txt };
  }

  function msgOf(res) {
    var j = res.json;
    if (j && j.error && j.error.message) return j.error.message;
    if (!res.ok) return 'AI 서버 응답 ' + res.status;
    return 'AI 응답을 읽지 못했습니다';
  }

  async function generate(body) {
    var key = getKey();
    if (!key) throw new Error('설정에서 Gemini API 키를 먼저 넣어 주세요');
    var model = getModel();
    var res = await callOnce(model, key, body, false);
    if (!res.ok && (res.status === 401 || res.status === 403 || res.status === 400)) {
      /* 헤더 방식을 받지 않는 키(AQ.…)를 위해 ?key= 로 다시 */
      res = await callOnce(model, key, body, true);
    }
    if (!res.ok) throw new Error(msgOf(res));
    var cands = (res.json && res.json.candidates) || [];
    var parts = (cands[0] && cands[0].content && cands[0].content.parts) || [];
    var text = parts.map(function (p) { return p.text || ''; }).join('\n').trim();
    if (!text) {
      var blk = (res.json && res.json.promptFeedback && res.json.promptFeedback.blockReason);
      throw new Error(blk ? ('AI가 이 사진을 읽지 못했습니다 (' + blk + ')') : 'AI가 빈 응답을 보냈습니다');
    }
    return text;
  }

  function parseJson(text) {
    var t = String(text).trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    var a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a < 0 || b < 0) throw new Error('AI 응답에서 JSON 을 찾지 못했습니다');
    var raw = t.slice(a, b + 1)
      .replace(/[\u201c\u201d]/g, '"')
      .replace(/,\s*([}\]])/g, '$1');
    return JSON.parse(raw);
  }

  /* 악보 한 장 읽기 */
  async function readScore(dataUrl, opts) {
    opts = opts || {};
    var small = await shrink(dataUrl, 1600);
    var d = stripDataUrl(small.dataUrl);
    var intro = '이 사진은 찬양 악보' + (opts.pageCount > 1 ? (' ' + (opts.pageIndex + 1) + '/' + opts.pageCount + '쪽') : '') + '이다. 코드와 가사를 읽어 JSON 으로만 답해라.';
    var body = {
      contents: [{ role: 'user', parts: [
        { text: intro + '\n\n' + SCHEMA_TEXT },
        { inline_data: { mime_type: d.mime, data: d.b64 } }
      ] }],
      generationConfig: { temperature: 0.1, responseMimeType: 'application/json', maxOutputTokens: 8192 }
    };
    var text = await generate(body);
    var data = parseJson(text);
    var out = {
      title: String(data.title || '').trim(),
      key: String(data.key || '').trim(),
      capo: Number(data.capo) || 0,
      chords: [], sections: [], lyrics: '', w: small.w, h: small.h
    };
    (Array.isArray(data.chords) ? data.chords : []).forEach(function (c) {
      var t = String(c && c.text || '').trim();
      if (!t) return;
      var x = Number(c.x), y = Number(c.y), w = Number(c.w), h = Number(c.h);
      if (!(w > 0) || !(h > 0)) return;
      out.chords.push({ text: t, x: x, y: y, w: w, h: h });
    });
    var secs = Array.isArray(data.sections) ? data.sections : [];
    if (secs.length) {
      out.sections = secs.map(function (s) {
        return { tag: String(s.tag || '1절'), lines: (s.lines || []).map(function (l) { return String(l); }) };
      });
      out.lyrics = out.sections.map(function (s) { return '#' + s.tag + '\n' + s.lines.join('\n'); }).join('\n\n');
    } else if (data.lyrics) {
      out.lyrics = String(data.lyrics);
    }
    return out;
  }

  /* 키가 살아 있는지 확인 */
  async function test() {
    var body = { contents: [{ role: 'user', parts: [{ text: '연결 확인. "확인" 이라고만 답해라.' }] }], generationConfig: { maxOutputTokens: 16 } };
    var t = await generate(body);
    return t;
  }

  global.WorshipAI = {
    getKey: getKey, setKey: setKey, hasKey: hasKey, getModel: getModel, setModel: setModel,
    readScore: readScore, test: test
  };
})(window);
