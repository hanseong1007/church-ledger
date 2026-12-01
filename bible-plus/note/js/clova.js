/* ============================================================================
   clova.js — 무료 '클로바노트' 기능 모음 (성경노트 · 덕신 성경통독노트)
   ----------------------------------------------------------------------------
   ① 설교 용어 교정  : 받아쓰기에서 자주 틀리는 신앙·성경 낱말을 바로잡는다
   ② 문단 자동 정리  : 줄바꿈이 뒤죽박죽인 글을 읽기 좋은 문단으로 나눈다
   ③ 구간 북마크     : 녹음·재생 중 현재 시간(03:15)과 한 줄 메모를 찍는다
   ④ 1탭 AI 보내기   : 본문 + 설교 정리 프롬프트를 복사하고 ChatGPT/Gemini 를 연다
   ⑤ Gemini 무료 키  : 이 기기(localStorage)에만 두고 앱 안에서 바로 정리한다

   · 돈이 드는 서버는 두지 않는다. API 키는 절대 코드에 넣지 않고,
     사용자가 설정 화면에서 넣은 값을 이 브라우저에만 저장한다.
   · 이 파일은 다른 앱(AI 보이스노트)에서도 그대로 쓴다. U·DB 같은 앱 도우미에
     기대지 않고 스스로 동작한다.
   ========================================================================== */
(function (g) {
  'use strict';

  var KEY_LS = 'clova.geminiKey';
  var MODEL_LS = 'clova.geminiModel';
  var KEY_URL = 'https://aistudio.google.com/apikey';

  /* ── 작은 도우미 ───────────────────────────────────────────────────── */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* 초 → 03:15 (시간이 넘으면 1:02:15) */
  function fmtClock(sec) {
    sec = +sec;
    if (!isFinite(sec) || sec < 0) sec = 0;
    sec = Math.floor(sec);
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return (h ? h + ':' + p(m) : m) + ':' + p(s);
  }

  /* '03:15' · '1:02:15' · '3분15초' → 초 */
  function parseClock(txt) {
    var s = String(txt || '').trim();
    var m = s.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/);
    if (m) {
      if (m[3] != null) return (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]);
      return (+m[1]) * 60 + (+m[2]);
    }
    m = s.match(/^(?:(\d+)\s*분)?\s*(?:(\d+)\s*초)?$/);
    if (m && (m[1] || m[2])) return (+(m[1] || 0)) * 60 + (+(m[2] || 0));
    return NaN;
  }

  /* ── ① 설교 용어 교정 ───────────────────────────────────────────────── */
  /* [잘못 들린 모양, 바른 모양] — 받아쓰기가 자주 끊어 쓰거나 틀리게 적는 것들 */
  var TERMS = [
    /* 띄어 쓴 낱말 (받아쓰기가 낱말 중간을 끊는 경우) */
    ['하나 님', '하나님'], ['하나님 아버지', '하나님 아버지'],
    ['예 수님', '예수님'], ['예 수 님', '예수님'], ['예수 님', '예수님'], ['예 수', '예수'],
    ['예수 그리스도', '예수 그리스도'], ['예수그리스도', '예수 그리스도'],
    ['그리 스도', '그리스도'], ['그리 스 도', '그리스도'],
    ['성 령', '성령'], ['성령 님', '성령님'], ['성 령님', '성령님'],
    ['말 씀', '말씀'], ['말씀씩', '말씀'], ['말씀서', '말씀'],
    ['십자 가', '십자가'], ['십자가상', '십자가'],
    ['부 활', '부활'], ['부활절', '부활절'],
    ['은 혜', '은혜'], ['은혜롭', '은혜롭'], ['감 사', '감사'], ['감사합 니다', '감사합니다'],
    ['믿 음', '믿음'], ['복 음', '복음'], ['복음서', '복음서'],
    ['구 원', '구원'], ['회 개', '회개'], ['회개하', '회개하'],
    ['축 복', '축복'], ['교 회', '교회'], ['성 도', '성도'], ['성도들', '성도들'],
    ['기 도', '기도'], ['기도합', '기도합'], ['제 자', '제자'], ['제자들', '제자들'],
    ['진 리', '진리'], ['생 명', '생명'], ['소 망', '소망'], ['사 랑', '사랑'],
    ['평 안', '평안'], ['평 강', '평강'], ['평강이', '평강이'],
    ['사명 감', '사명감'], ['사 명', '사명'],
    ['치 유', '치유'], ['회 복', '회복'], ['자 유', '자유'],
    ['보 혈', '보혈'], ['성 찬', '성찬'], ['세 례', '세례'], ['축 도', '축도'],
    ['찬 송', '찬송'], ['찬 양', '찬양'], ['봉 헌', '봉헌'], ['광 고', '광고'],
    ['기쁨', '기쁨'], ['감격', '감격'], ['눈물', '눈물'],
    ['목사 님', '목사님'], ['장로 님', '장로님'], ['집사 님', '집사님'], ['권사 님', '권사님'],
    ['전도 사', '전도사'], ['선교 사', '선교사'], ['교사 님', '교사님'],
    ['할렐루 야', '할렐루야'], ['아 멘', '아멘'], ['주 님', '주님'], ['주님 께서', '주님께서'],
    ['하나님 께서', '하나님께서'], ['하나님 의', '하나님의'], ['하나님 을', '하나님을'],
    ['예수 님의', '예수님의'], ['성령 님의', '성령님의'],
    ['말씀 을', '말씀을'], ['말씀 이', '말씀이'], ['은혜 가', '은혜가'],
    ['새벽 기도', '새벽기도'], ['새벽예배', '새벽예배'], ['주일 예배', '주일예배'],
    ['수요 예배', '수요예배'], ['금요 기도회', '금요기도회'], ['특별 새벽', '특별새벽'],
    ['성경 통독', '성경통독'], ['성경 공부', '성경공부'], ['십일조', '십일조'],
    ['헌금', '헌금'], ['감사 헌금', '감사헌금'], ['십자가의 도', '십자가의 도'],
    ['그리스도의 사랑', '그리스도의 사랑'],

    /* 자주 틀리는 낱말 */
    ['하느님', '하나님'], ['하나넘', '하나님'], ['하나미', '하나님'], ['하나니', '하나님'],
    ['예수냄', '예수님'], ['예수임', '예수님'], ['예슈', '예수'],
    ['성령님', '성령님'], ['성령해', '성령께'], ['성령께서', '성령께서'],
    ['복을', '복을'], ['복이', '복이'],
    ['십자가에서', '십자가에서'], ['십자가로', '십자가로'],
    ['부활하셨', '부활하셨'], ['부활의', '부활의'],
    ['은혜를', '은혜를'], ['은혜로', '은혜로'], ['은혜로운', '은혜로운'],
    ['말씀대로', '말씀대로'], ['말씀으로', '말씀으로'], ['말씀을', '말씀을'],
    ['기도제목', '기도제목'], ['기도 제목', '기도제목'],
    ['주의 뜻', '주의 뜻'], ['주님의 뜻', '주님의 뜻'],
    ['하나님의 나라', '하나님의 나라'], ['하나님 나라', '하나님 나라'],
    ['천국', '천국'], ['하늘나라', '하늘나라'],
    ['사도신경', '사도신경'], ['주기도문', '주기도문'], ['십계명', '십계명'],
    ['창세기', '창세기'], ['출애굽기', '출애굽기'], ['레위기', '레위기'],
    ['민수기', '민수기'], ['신명기', '신명기'], ['여호수아', '여호수아'],
    ['사사기', '사사기'], ['사무엘', '사무엘'], ['열왕기', '열왕기'],
    ['역대기', '역대기'], ['에스라', '에스라'], ['느헤미야', '느헤미야'],
    ['에스더', '에스더'], ['욥기', '욥기'], ['시편', '시편'], ['잠언', '잠언'],
    ['전도서', '전도서'], ['아가서', '아가서'], ['이사야', '이사야'],
    ['예레미야', '예레미야'], ['에스겔', '에스겔'], ['다니엘', '다니엘'],
    ['호세아', '호세아'], ['요엘', '요엘'], ['아모스', '아모스'], ['오바댜', '오바댜'],
    ['요나', '요나'], ['미가', '미가'], ['나훔', '나훔'], ['하박국', '하박국'],
    ['스바냐', '스바냐'], ['학개', '학개'], ['스가랴', '스가랴'], ['말라기', '말라기'],
    ['마태복음', '마태복음'], ['마가복음', '마가복음'], ['누가복음', '누가복음'],
    ['요한복음', '요한복음'], ['사도행전', '사도행전'], ['로마서', '로마서'],
    ['고린도전서', '고린도전서'], ['고린도후서', '고린도후서'], ['갈라디아서', '갈라디아서'],
    ['에베소서', '에베소서'], ['빌립보서', '빌립보서'], ['골로새서', '골로새서'],
    ['데살로니가전서', '데살로니가전서'], ['데살로니가후서', '데살로니가후서'],
    ['디모데전서', '디모데전서'], ['디모데후서', '디모데후서'], ['디도서', '디도서'],
    ['빌레몬서', '빌레몬서'], ['히브리서', '히브리서'], ['야고보서', '야고보서'],
    ['베드로전서', '베드로전서'], ['베드로후서', '베드로후서'], ['유다서', '유다서'],
    ['요한계시록', '요한계시록'],

    /* 붙여 쓴 것을 띄어 쓰기 */
    ['요한복음3장', '요한복음 3장'], ['하나님께로', '하나님께로'],
    ['그렇습니다', '그렇습니다']
  ];

  /* 같은 값이 또 적히면 한 번만 쓴다 */
  var TERM_MAP = (function () {
    var out = [];
    for (var i = 0; i < TERMS.length; i++) {
      var a = TERMS[i][0], b = TERMS[i][1];
      if (a === b) continue;                       /* 바뀌지 않는 것은 넣지 않는다 */
      out.push([a, b]);
    }
    /* 긴 문구부터 바꿔야 '예 수 님' → '예수님' 이 제대로 된다 */
    out.sort(function (x, y) { return y[0].length - x[0].length; });
    return out;
  })();

  /* 성경 구절 띄어쓰기 — 요한복음3장16절 / 시편 23편 1절 → 보기 좋게 */
  function fixRefs(s) {
    return s
      .replace(/([가-힣]{2,6})\s*(\d{1,3})\s*장\s*(\d{1,3})\s*절/g, function (m, b, c, v) { return b + ' ' + c + '장 ' + v + '절'; })
      .replace(/([가-힣]{2,6})\s*(\d{1,3})\s*:\s*(\d{1,3})/g, function (m, b, c, v) { return b + ' ' + c + ':' + v; })
      .replace(/([가-힣]{2,6})\s+(\d{1,3})\s*장/g, function (m, b, c) { return b + ' ' + c + '장'; });
  }

  function fixTerms(text) {
    var s = String(text == null ? '' : text);
    if (!s.trim()) return { text: s, hits: [], count: 0 };
    var hits = {}, count = 0;
    TERM_MAP.forEach(function (pair) {
      var from = pair[0], to = pair[1];
      if (s.indexOf(from) < 0) return;
      var parts = s.split(from);
      var n = parts.length - 1;
      if (!n) return;
      s = parts.join(to);
      hits[from + ' → ' + to] = (hits[from + ' → ' + to] || 0) + n;
      count += n;
    });
    s = fixRefs(s);
    /* 문장부호 앞뒤 공백·겹친 공백 정리 */
    s = s.replace(/[ \t]+/g, ' ')
      .replace(/ +([,.!?·])/g, '$1')
      .replace(/([,!?])(?=[가-힣A-Za-z0-9])/g, '$1 ')
      .replace(/ +$/gm, '');
    var list = Object.keys(hits).map(function (k) { return { pair: k, n: hits[k] }; });
    list.sort(function (a, b) { return b.n - a.n; });
    return { text: s, hits: list, count: count };
  }

  /* ── ② 문단 자동 정리 ───────────────────────────────────────────────── */
  function tidy(text) {
    var raw = String(text == null ? '' : text).replace(/\r\n?/g, '\n');
    if (!raw.trim()) return raw;
    var blocks = raw.split(/\n{2,}/);
    var out = [];
    blocks.forEach(function (block) {
      /* 한 문단 안의 줄바꿈은 한 줄로 잇는다(받아쓰기가 한 마디마다 끊어 놓은 것) */
      var joined = block.split('\n').map(function (l) { return l.trim(); })
        .filter(function (l) { return l; }).join(' ');
      if (!joined) return;
      /* 문장 단위로 나눈 뒤 3문장씩 묶어 문단으로 */
      var sents = joined.match(/[^.!?。？！]+[.!?。？！]*\s*/g) || [joined];
      sents = sents.map(function (x) { return x.trim(); }).filter(function (x) { return x; });
      var buf = [];
      sents.forEach(function (s2) {
        buf.push(s2);
        if (buf.length >= 3) { out.push(buf.join(' ')); buf = []; }
      });
      if (buf.length) out.push(buf.join(' '));
    });
    /* 설교 틀(【제목】·[대지]·①)은 저절로 한 문단이 되게 앞뒤를 띄운다 */
    return out.join('\n\n')
      .replace(/\s*(【[^】]{1,20}】)/g, '\n\n$1\n')
      .replace(/\s*(\[(?:대지|예화|적용|기도제목|제목|본문)\])/g, '\n\n$1 ')
      .replace(/^\n+/, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  /* ── ③ 북마크 ───────────────────────────────────────────────────────── */
  /* bookmarks: [{ t: 195.4, memo: '도입 예화', at: '2026-12-02T...' }] */
  function addBookmark(list, t, memo) {
    list = Array.isArray(list) ? list.slice() : [];
    var sec = +t;
    if (!isFinite(sec) || sec < 0) sec = 0;
    list.push({ t: Math.round(sec * 10) / 10, memo: String(memo == null ? '' : memo).trim(), at: new Date().toISOString() });
    list.sort(function (a, b) { return a.t - b.t; });
    return list;
  }
  function removeBookmark(list, idx) {
    if (!Array.isArray(list)) return [];
    var out = list.slice();
    out.splice(idx, 1);
    return out;
  }
  function bookmarkLabel(bm) {
    var memo = (bm && bm.memo) || '';
    return fmtClock(bm && bm.t) + (memo ? ' · ' + memo : '');
  }

  /* ── ④ 정리 프롬프트 · 1탭 보내기 ───────────────────────────────────── */
  var MODES = {
    sermon: { id: 'sermon', name: '설교', icon: '⛪', desc: '제목·본문·대지 1·2·3·핵심 적용·기도 제목' },
    meeting: { id: 'meeting', name: '회의록', icon: '💼', desc: '안건·논의·결정·할 일·다음 회의' },
    lecture: { id: 'lecture', name: '강의', icon: '🎓', desc: '주제·핵심 개념·요점·시험 포인트' },
    memo: { id: 'memo', name: '일반 메모', icon: '📝', desc: '한 줄 요약·중요 내용·할 일' }
  };
  function modeInfo(id) { return MODES[id] || MODES.memo; }

  var SHAPE = {
    sermon: '제목: (한 줄)\n본문: (성경 구절 — 원문에 없으면 "없음")\n' +
      '대지 1. \n대지 2. \n대지 3. \n핵심 요약: (3~5문장)\n' +
      '적용 포인트: (- 로 2~3가지)\n기도 제목: (- 로 2~3가지)',
    meeting: '회의 제목: (한 줄)\n일시: (원문에 있으면)\n참석: (원문에 있으면)\n' +
      '안건: (- 로)\n논의 내용: (- 로)\n결정 사항: (- 로)\n' +
      '할 일: (- 로, 담당·기한이 들리면 함께)\n다음 회의: (원문에 없으면 "미정")',
    lecture: '주제: (한 줄)\n핵심 개념: (- 로 3~5가지)\n' +
      '요점 정리: (번호로 3~5가지)\n시험에 나올 만한 것: (- 로)\n더 공부할 것: (- 로)',
    memo: '한 줄 요약: \n중요한 내용: (- 로 3~5가지)\n할 일: (- 로, 없으면 "없음")\n' +
      '다시 볼 때: (한 줄)'
  };

  function prompt(text, mode) {
    var m = modeInfo(mode);
    var body = String(text == null ? '' : text).trim();
    return '아래는 ' + m.name + ' 내용을 받아쓴 한국어 원문입니다. ' +
      '말투 그대로가 아니라 읽기 좋게 정리해 주세요.\n\n' +
      '규칙\n' +
      '1. 원문에 없는 내용은 지어내지 않습니다. 들리지 않거나 틀린 낱말은 문맥에 맞게 다듬습니다.\n' +
      '2. 신앙·성경 용어(하나님, 예수 그리스도, 성령, 말씀, 은혜 등)를 바르게 적습니다.\n' +
      '3. 아래 형식을 그대로 지켜 한국어로만 답합니다. 설명·인사말은 덧붙이지 않습니다.\n\n' +
      '형식\n' + SHAPE[m.id] + '\n\n' +
      '[원문]\n' + body;
  }

  function copy(text) {
    var s = String(text == null ? '' : text);
    if (g.navigator && navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(s).then(function () { return true; }).catch(fallback);
    }
    return Promise.resolve(fallback());
    function fallback() {
      try {
        var t = document.createElement('textarea');
        t.value = s;
        t.style.position = 'fixed'; t.style.top = '-1000px'; t.style.opacity = '0';
        document.body.appendChild(t);
        t.focus(); t.select();
        var ok = document.execCommand('copy');
        t.remove();
        return ok;
      } catch (e) { return false; }
    }
  }

  var SITES = {
    chatgpt: { name: 'ChatGPT', url: 'https://chatgpt.com/' },
    gemini: { name: 'Gemini', url: 'https://gemini.google.com/app' }
  };

  /* 본문+프롬프트를 복사하고 그 사이트를 새 창으로 연다 */
  function sendTo(which, text, mode) {
    var site = SITES[which] || SITES.chatgpt;
    var body = prompt(text, mode);
    return copy(body).then(function (ok) {
      var w = null;
      try { w = g.open(site.url, '_blank', 'noopener'); } catch (e) {}
      return { ok: ok, site: site.name, opened: !!w, chars: body.length };
    });
  }

  /* ── ⑤ Gemini 무료 키 · 앱 안 정리 ─────────────────────────────────── */
  /* 붙여넣을 때 딸려 오는 따옴표·공백·Bearer·key= 를 걷어낸다.
     AI 스튜디오 키는 예전 AIza… 에서 지금은 AQ.… 로 발급된다. 둘 다 받는다. */
  function normKey(k) {
    var s = String(k == null ? '' : k).trim();
    s = s.replace(/^["'`]+|["'`]+$/g, '');
    s = s.replace(/^(bearer|key\s*=)\s*/i, '');
    s = s.replace(/^["'`]+|["'`]+$/g, '');
    s = s.replace(/[\s\u200b-\u200d\ufeff]/g, '');
    return s;
  }
  /* 'AQ' · 'AIza' · 'other' · '' — 형식에 따라 안내를 고른다 */
  function keyKind(k) {
    k = normKey(k);
    if (!k) return '';
    if (/^AQ\./i.test(k)) return 'AQ';
    if (/^AIza/i.test(k)) return 'AIza';
    return 'other';
  }
  /* 키 모양인지: 20자 이상, 글자·숫자·. _ - 만 (AQ.… 도 AIza… 도 통과) */
  function looksLikeKey(k) {
    return /^[A-Za-z0-9_.\-]{20,300}$/.test(normKey(k));
  }
  var KEY_HINT = 'AQ.… 또는 AIza… (aistudio 에서 복사)';

  function getKey() {
    try { return normKey(localStorage.getItem(KEY_LS) || ''); } catch (e) { return ''; }
  }
  function setKey(k) {
    try {
      k = normKey(k);
      if (k) localStorage.setItem(KEY_LS, k); else localStorage.removeItem(KEY_LS);
      return true;
    } catch (e) { return false; }
  }
  function hasKey() { return !!getKey(); }
  function maskKey(k) {
    k = normKey(k || getKey());
    if (!k) return '';
    var head = keyKind(k) === 'AQ' ? 7 : 6;
    if (k.length <= head + 4) return k.slice(0, 2) + '…';
    return k.slice(0, head) + '…' + k.slice(-4);
  }

  /* 무료 등급에서 쓰는 Flash 모델 — 앞의 것부터 시도한다 */
  var MODELS = ['gemini-2.0-flash', 'gemini-2.5-flash', 'gemini-flash-latest'];
  function models() {
    var saved = '';
    try { saved = localStorage.getItem(MODEL_LS) || ''; } catch (e) {}
    var list = MODELS.slice();
    if (saved && list.indexOf(saved) < 0) list.unshift(saved);
    return list;
  }

  function httpError(status, body) {
    var msg = '';
    try {
      var j = JSON.parse(body);
      if (j && j.error && j.error.message) msg = j.error.message;
    } catch (e) { msg = String(body || '').slice(0, 120); }
    if ((status === 400 || status === 401) && /API key not valid|API_KEY_INVALID|ACCESS_TOKEN_TYPE_UNSUPPORTED|UNAUTHENTICATED/i.test(msg)) {
      return 'API 키가 올바르지 않습니다(AQ.… · AIza… 모두 됩니다). aistudio.google.com/apikey 에서 새 키를 복사해 다시 넣어 주세요.';
    }
    if (status === 403) return '이 키로는 쓸 수 없습니다(403). 키 제한·결제 설정을 확인해 주세요.';
    if (status === 404) return '모델을 찾지 못했습니다(404). 잠시 뒤 다시 시도해 주세요.';
    if (status === 429) return '무료 사용량을 다 썼습니다(429). 잠시 뒤 또는 내일 다시 시도해 주세요.';
    if (status >= 500) return '구글 서버가 잠시 응답하지 않습니다(' + status + '). 잠시 뒤 다시 시도해 주세요.';
    return 'AI 정리에 실패했습니다(' + status + ')' + (msg ? ': ' + msg : '');
  }

  /* 키는 x-goog-api-key 머리글에 넣는다 — AQ.… 키의 공식 방식이고 AIza… 키도 그대로 된다.
     (예전 ?key= 주소 방식은 AQ.… 키에서 401 로 막히는 사례가 있어 머리글을 먼저 쓴다.
      머리글이 브라우저·웹뷰에서 막히면(CORS) 주소 방식으로 한 번 더 시도한다.) */
  function callModel(model, key, body, timeoutMs) {
    var base = 'https://generativelanguage.googleapis.com/v1beta/models/' +
      encodeURIComponent(model) + ':generateContent';
    function post(viaHeader) {
      var opt = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      };
      var url = base;
      if (viaHeader) opt.headers['x-goog-api-key'] = key;
      else url += '?key=' + encodeURIComponent(key);
      var ctrl = null;
      try { ctrl = new AbortController(); } catch (e) {}
      if (ctrl) {
        opt.signal = ctrl.signal;
        setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, timeoutMs || 45000);
      }
      return fetch(url, opt);
    }
    return post(true).catch(function (e) {
      if (e && e.name === 'AbortError') throw e;
      return post(false);              /* 머리글 방식이 막히면 주소 방식으로 한 번 더 */
    }).then(function (res) {
      return res.text().then(function (t) {
        if (!res.ok) {
          var err = new Error(httpError(res.status, t));
          err.status = res.status;
          throw err;
        }
        var j;
        try { j = JSON.parse(t); } catch (e) { throw new Error('AI 응답을 읽지 못했습니다'); }
        var cand = (j.candidates && j.candidates[0]) || null;
        var parts = (cand && cand.content && cand.content.parts) || [];
        var out = parts.map(function (p) { return p.text || ''; }).join('').trim();
        if (!out) {
          var why = (j.promptFeedback && j.promptFeedback.blockReason) || (cand && cand.finishReason) || '';
          throw new Error(why ? 'AI가 답을 만들지 못했습니다(' + why + ')' : 'AI 응답이 비어 있습니다');
        }
        return out;
      });
    }, function (e) {
      if (e && e.name === 'AbortError') throw new Error('AI 응답이 너무 늦습니다. 잠시 뒤 다시 시도해 주세요.');
      throw new Error('AI 서버에 연결하지 못했습니다. 인터넷을 확인해 주세요.');
    });
  }

  /* opts: { text, mode, key, onTry(modelName) } */
  function ai(opts) {
    opts = opts || {};
    var key = (opts.key || getKey()).trim();
    if (!key) return Promise.resolve({ ok: false, code: 'nokey', error: 'Gemini API 키가 없습니다' });
    var p = prompt(opts.text, opts.mode);
    var body = {
      contents: [{ role: 'user', parts: [{ text: p }] }],
      generationConfig: { temperature: 0.25, maxOutputTokens: 2048, topP: 0.9 },
      safetySettings: [
        { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_ONLY_HIGH' },
        { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_ONLY_HIGH' },
        { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_ONLY_HIGH' },
        { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_ONLY_HIGH' }
      ]
    };
    var list = models();
    var i = 0, lastErr = null;
    function next() {
      if (i >= list.length) {
        return { ok: false, code: 'fail', error: (lastErr && lastErr.message) || 'AI 정리에 실패했습니다' };
      }
      var model = list[i++];
      if (opts.onTry) { try { opts.onTry(model); } catch (e) {} }
      return callModel(model, key, body, opts.timeoutMs).then(function (txt) {
        try { localStorage.setItem(MODEL_LS, model); } catch (e) {}
        return { ok: true, text: txt, model: model, at: new Date().toISOString() };
      }, function (err) {
        lastErr = err;
        /* 키·사용량 문제는 다른 모델로 바꿔도 같으므로 바로 알린다 */
        if (err && (err.status === 400 || err.status === 403 || err.status === 429)) {
          return { ok: false, code: 'fail', error: err.message, status: err.status };
        }
        return next();
      });
    }
    return Promise.resolve().then(next).catch(function (e) {
      return { ok: false, code: 'fail', error: (e && e.message) || 'AI 정리에 실패했습니다' };
    });
  }

  /* AI 답을 노트에 넣을 모양으로 */
  function block(text, mode, when) {
    var m = modeInfo(mode);
    var d = when ? new Date(when) : new Date();
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    var day = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
    return '\n【✨ AI 정리 · ' + day + ' · ' + m.name + '】\n' + String(text || '').trim() + '\n';
  }

  /* Gemini 가 돌려준 글을 HTML 로(제목·목록 보기 좋게) */
  function renderHtml(txt) {
    var lines = String(txt || '').split(/\n/);
    var out = [], listOpen = false;
    function closeList() { if (listOpen) { out.push('</ul>'); listOpen = false; } }
    lines.forEach(function (ln) {
      var s = ln.trim();
      if (!s) { closeList(); return; }
      var hm = s.match(/^(?:#{1,3}\s*)?([^:：]{1,20})\s*[:：]\s*(.*)$/);
      var bullet = s.match(/^[-·•*]\s*(.+)$/);
      var num = s.match(/^(\d{1,2})[.)]\s*(.+)$/);
      if (bullet) {
        if (!listOpen) { out.push('<ul class="ai-ul">'); listOpen = true; }
        out.push('<li>' + esc(bullet[1]) + '</li>');
        return;
      }
      closeList();
      if (num) { out.push('<div class="ai-num"><b>' + num[1] + '.</b> ' + esc(num[2]) + '</div>'); return; }
      if (hm && hm[1] && !/[.!?]$/.test(hm[1])) {
        out.push('<div class="ai-h"><b>' + esc(hm[1]) + '</b>' + (hm[2] ? ' ' + esc(hm[2]) : '') + '</div>');
        return;
      }
      out.push('<div class="ai-p">' + esc(s) + '</div>');
    });
    closeList();
    return out.join('');
  }

  g.Clova = {
    esc: esc,
    fmtClock: fmtClock,
    parseClock: parseClock,
    fixTerms: fixTerms,
    tidy: tidy,
    addBookmark: addBookmark,
    removeBookmark: removeBookmark,
    bookmarkLabel: bookmarkLabel,
    MODES: MODES,
    modeInfo: modeInfo,
    prompt: prompt,
    copy: copy,
    SITES: SITES,
    sendTo: sendTo,
    getKey: getKey,
    setKey: setKey,
    hasKey: hasKey,
    maskKey: maskKey,
    normKey: normKey,
    keyKind: keyKind,
    looksLikeKey: looksLikeKey,
    KEY_HINT: KEY_HINT,
    KEY_URL: KEY_URL,
    ai: ai,
    block: block,
    renderHtml: renderHtml,
    models: models
  };
})(window);
