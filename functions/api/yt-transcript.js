/**
 * 덕신교회 주보 · 말씀 — 유튜브 설교 자막 도우미 (Cloudflare Pages Function)
 *
 *   GET /api/yt-transcript?url=https://youtu.be/VIDEOID
 *   GET /api/yt-transcript?v=VIDEOID&meta=1
 *
 * 돌려주는 것
 *   { ok:true, videoId, title, author, description, lang, text, segments:[{start,dur,text}], source }
 *   { ok:false, videoId, reason:'NO_CAPTION'|'BLOCKED'|'NO_ID'|'NOT_FOUND', title, author, description, message }
 *
 * 원칙
 *   · 유료 API 없이 동작합니다. 유튜브가 공개하는 자막 경로만 씁니다.
 *   · 자막을 못 받아도 설명글(제목·본문·설교자)은 가능한 만큼 돌려줍니다.
 *   · 깨지는 스트림 프록시나 우회 다운로드는 넣지 않습니다.
 */

const ALLOWED_ORIGIN = /^https:\/\/([a-z0-9-]+\.)?deoksin-church\.pages\.dev$|^https:\/\/hanseong1007\.github\.io$|^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/;
function corsHeaders(request) {
  const origin = (request && request.headers.get('Origin')) || '';
  const allow = ALLOWED_ORIGIN.test(origin) ? origin : 'https://deoksin-church.pages.dev';
  return {
    'Access-Control-Allow-Origin': allow,
    'Vary': 'Origin',
    'Access-Control-Allow-Methods': 'GET,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': 'public, max-age=600'
  };
}

const UA_MOBILE = 'Mozilla/5.0 (Linux; Android 13; SM-S908N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';
const UA_DESKTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function json(obj, status = 200, request = null) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, corsHeaders(request))
  });
}

function videoId(input) {
  const s = String(input || '').trim();
  if (!s) return '';
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
  let m = s.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|live\/|shorts\/|v\/))([A-Za-z0-9_-]{11})/);
  if (m) return m[1];
  m = s.match(/[?&]v=([A-Za-z0-9_-]{11})/);
  return m ? m[1] : '';
}

async function timed(url, opt = {}, ms = 7000) {
  const ctl = new AbortController();
  const tm = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, Object.assign({ signal: ctl.signal }, opt));
  } finally {
    clearTimeout(tm);
  }
}

function decodeEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (m, d) => String.fromCharCode(Number(d)));
}

/* ── 자막: 유튜브 timedtext(json3 / xml) → 조각들 ── */
function parseJson3(body) {
  const out = [];
  let data;
  try { data = JSON.parse(body); } catch (e) { return out; }
  (data.events || []).forEach((ev) => {
    if (!ev.segs) return;
    const text = ev.segs.map((s) => s.utf8 || '').join('').replace(/\n/g, ' ').trim();
    if (!text) return;
    out.push({ start: (ev.tStartMs || 0) / 1000, dur: (ev.dDurationMs || 0) / 1000, text });
  });
  return out;
}
function parseXml(body) {
  const out = [];
  const re = /<text start="([\d.]+)"(?: dur="([\d.]+)")?[^>]*>([\s\S]*?)<\/text>/g;
  let m;
  while ((m = re.exec(body))) {
    const text = decodeEntities(m[3].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    if (text) out.push({ start: Number(m[1]) || 0, dur: Number(m[2]) || 0, text });
  }
  return out;
}
function parseVtt(body) {
  const out = [];
  const blocks = String(body).split(/\n\s*\n/);
  blocks.forEach((b) => {
    const lines = b.split('\n').filter(Boolean);
    const tIdx = lines.findIndex((l) => /\d{1,2}:\d{2}:\d{2}[.,]\d{3}\s*-->/.test(l));
    if (tIdx < 0) return;
    const m = lines[tIdx].match(/(\d{1,2}):(\d{2}):(\d{2})[.,](\d{3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[.,](\d{3})/);
    if (!m) return;
    const start = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000;
    const end = Number(m[5]) * 3600 + Number(m[6]) * 60 + Number(m[7]) + Number(m[8]) / 1000;
    const text = lines.slice(tIdx + 1).join(' ').replace(/<[^>]+>/g, '').trim();
    if (text) out.push({ start, dur: Math.max(0, end - start), text });
  });
  return out;
}

/* 시간표를 이어 붙여 자연스러운 문단으로 */
function toParagraphs(segments, target = 520) {
  const out = [];
  let buf = '', len = 0, from = null;
  segments.forEach((s) => {
    if (from === null) from = s.start;
    buf += (buf ? ' ' : '') + s.text;
    len += s.text.length;
    if (len >= target && /[.?!。]$/.test(s.text)) {
      out.push(buf.trim());
      buf = ''; len = 0; from = null;
    }
  });
  if (buf.trim()) out.push(buf.trim());
  return out;
}

function pickTrack(tracks) {
  if (!tracks || !tracks.length) return null;
  const ko = tracks.filter((t) => /^ko/i.test(t.languageCode || ''));
  const manual = ko.find((t) => t.kind !== 'asr');
  const asr = ko.find((t) => t.kind === 'asr');
  return manual || asr || tracks.find((t) => t.kind !== 'asr') || tracks[0];
}

async function fromTimedText(url) {
  const withJson = url + (url.includes('?') ? '&' : '?') + 'fmt=json3';
  for (const u of [withJson, url]) {
    try {
      const r = await timed(u, { headers: { 'User-Agent': UA_DESKTOP, 'Accept-Language': 'ko-KR,ko;q=0.9' } }, 8000);
      if (!r.ok) continue;
      const body = await r.text();
      if (!body || body.length < 20) continue;
      let segs = [];
      if (body.trim().startsWith('{')) segs = parseJson3(body);
      if (!segs.length) segs = parseXml(body);
      if (!segs.length) segs = parseVtt(body);
      if (segs.length) return segs;
    } catch (e) { /* 다음 경로 */ }
  }
  return [];
}

/* ── 1) 유튜브 공개 플레이어 응답 ── */
const CLIENTS = [
  {
    name: 'WEB',
    ctx: { clientName: 'WEB', clientVersion: '2.20241202.01.00', hl: 'ko', gl: 'KR' },
    headers: { 'User-Agent': UA_DESKTOP, 'X-Youtube-Client-Name': '1', 'X-Youtube-Client-Version': '2.20241202.01.00' },
    url: 'https://www.youtube.com/youtubei/v1/player?key=AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8'
  },
  {
    name: 'MWEB',
    ctx: { clientName: 'MWEB', clientVersion: '2.20241202.01.00', hl: 'ko', gl: 'KR' },
    headers: { 'User-Agent': UA_MOBILE },
    url: 'https://www.youtube.com/youtubei/v1/player?key=AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8'
  },
  {
    name: 'TVHTML5',
    ctx: { clientName: 'TVHTML5_SIMPLY_EMBEDDED_PLAYER', clientVersion: '2.0', hl: 'ko', gl: 'KR' },
    headers: { 'User-Agent': UA_DESKTOP },
    url: 'https://www.youtube.com/youtubei/v1/player'
  }
];

async function fromPlayer(id) {
  const notes = [];
  for (const c of CLIENTS) {
    try {
      const r = await timed(c.url, {
        method: 'POST',
        headers: Object.assign({ 'Content-Type': 'application/json', 'Accept-Language': 'ko-KR,ko;q=0.9' }, c.headers),
        body: JSON.stringify({
          context: { client: c.ctx, user: { lockedSafetyMode: false }, request: { useSsl: true } },
          videoId: id, contentCheckOk: true, racyCheckOk: true
        })
      }, 8000);
      if (!r.ok) { notes.push(c.name + ':' + r.status); continue; }
      const j = await r.json();
      const st = (j.playabilityStatus || {}).status;
      if (st && st !== 'OK') { notes.push(c.name + ':' + st); continue; }
      const vd = j.basicInfo || j.videoDetails || {};
      const tracks = (((j.captions || {}).playerCaptionsTracklistRenderer || {}).captionTracks) || [];
      const out = {
        title: vd.title || '',
        author: vd.author || vd.channelTitle || '',
        description: vd.shortDescription || '',
        tracks
      };
      if (tracks.length) {
        const tr = pickTrack(tracks);
        const segs = await fromTimedText(tr.baseUrl || tr.url || '');
        if (segs.length) {
          out.segments = segs;
          out.lang = tr.languageCode;
          out.generated = tr.kind === 'asr';
          out.source = 'youtube:' + c.name;
        } else notes.push(c.name + ':track-empty');
      } else notes.push(c.name + ':no-track');
      if (out.title || out.description || out.segments) return { info: out, notes };
    } catch (e) {
      notes.push(c.name + ':' + (e && e.name === 'AbortError' ? 'timeout' : 'error'));
    }
  }
  return { info: null, notes };
}

/* ── 2) 공개 미러(인비디어스)에 자막이 남아 있는 경우 ── */
const MIRRORS = ['https://inv.nadeko.net', 'https://invidious.jing.rocks', 'https://yewtu.be'];
async function fromMirror(id) {
  for (const host of MIRRORS) {
    try {
      const r = await timed(host + '/api/v1/videos/' + id, { headers: { 'User-Agent': UA_DESKTOP } }, 7000);
      if (!r.ok) continue;
      const j = await r.json();
      const caps = j.captions || [];
      if (!caps.length) continue;
      const ko = caps.filter((c) => /^ko/i.test(c.language_code || c.languageCode || ''));
      const c = ko[0] || caps[0];
      const url = c.url && c.url.startsWith('http') ? c.url : host + (c.url || '');
      const segs = url ? await fromTimedText(url) : [];
      if (segs.length) {
        return {
          title: j.title || '', author: j.author || '', description: j.description || '',
          segments: segs, lang: c.language_code || c.languageCode || 'ko', source: 'mirror:' + host
        };
      }
    } catch (e) { /* 다음 미러 */ }
  }
  return null;
}

/* ── 3) 설명글만이라도 — 읽기 도우미(r.jina.ai) ── */
async function fromReader(id) {
  try {
    const r = await timed('https://r.jina.ai/https://www.youtube.com/watch?v=' + id, {
      headers: { 'User-Agent': UA_DESKTOP, 'Accept': 'text/plain' }
    }, 12000);
    if (!r.ok) return { error: 'status:' + r.status };
    const body = await r.text();
    if (!body || /Sign in to confirm/i.test(body)) return { error: 'bot' };
    const titleM = body.match(/^Title:\s*(.+)$/m);
    const title = titleM ? decodeEntities(titleM[1]).replace(/\s*-\s*YouTube\s*$/, '') : '';
    const descM = body.match(/설교\s*일시[\s\S]{0,400}/);
    let description = descM ? descM[0].split('\n').filter((l) => /설교|본문|제목|자\s*자|설\s*교\s*자|^\s*$/.test(l)).slice(0, 4).join(' ').trim() : '';
    if (!description) {
      const alt = body.match(/(?:설교\s*제목|본문)[^\n]{0,120}/);
      if (alt) description = alt[0];
    }
    if (!title && !description) return { error: 'empty' };
    return { title, author: '', description, segments: [], source: 'reader' };
  } catch (e) { return { error: 'err:' + (e && e.name || 'x') }; }
}

async function fromOembed(id) {
  try {
    const r = await timed('https://www.youtube.com/oembed?url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id) + '&format=json',
      { headers: { 'User-Agent': UA_DESKTOP } }, 6000);
    if (!r.ok) return null;
    const j = await r.json();
    return { title: j.title || '', author: j.author_name || '' };
  } catch (e) { return null; }
}

export async function onRequestGet(context) {
  const u = new URL(context.request.url);
  const id = videoId(u.searchParams.get('url') || u.searchParams.get('v') || u.searchParams.get('id') || '');
  if (!id) return json({ ok: false, reason: 'NO_ID', message: '유튜브 주소나 영상 ID를 넣어 주세요.' }, 400, context.request);

  const metaOnly = u.searchParams.get('meta') === '1';
  const debug = u.searchParams.get('debug') === '1';
  const notes = [];

  let info = null;
  try {
    const p = await fromPlayer(id);
    info = p.info;
    notes.push(...p.notes);
  } catch (e) { notes.push('player:error'); }

  if (!info) {
    const m = await fromMirror(id);
    if (m) { info = m; notes.push('mirror:ok'); }
  }

  const oe = await fromOembed(id);

  let title = (info && info.title) || (oe && oe.title) || '';
  let author = (info && info.author) || (oe && oe.author) || '';
  let description = (info && info.description) || '';

  if (!description && !metaOnly) {
    const rd = await fromReader(id);
    if (rd && rd.error) notes.push('reader:' + rd.error);
    if (rd && !rd.error) {
      notes.push('reader:ok');
      title = title || rd.title;
      description = rd.description || '';
    }
  }

  const segments = (info && info.segments) || [];
  if (segments.length) {
    return json({
      ok: true,
      videoId: id,
      title, author, description,
      lang: info.lang || 'ko',
      generated: !!info.generated,
      source: info.source,
      count: segments.length,
      segments,
      paragraphs: toParagraphs(segments),
      text: segments.map((s) => s.text).join(' ').replace(/\s{2,}/g, ' ').trim(),
      ...(debug ? { notes } : {})
    }, 200, context.request);
  }

  return json({
    ok: false,
    videoId: id,
    reason: info && info.tracks && !info.tracks.length ? 'NO_CAPTION' : 'BLOCKED',
    title, author, description,
    message: '이 영상의 자막을 서버에서 받아오지 못했습니다(유튜브가 봇 확인을 요구할 때가 있습니다). 영상 설명글에서 읽은 정보는 채웠으니, 설교 원고는 유튜브 앱의 [스크립트]를 붙여 넣거나 Gemini 키를 넣어 채워 주세요.',
    ...(debug ? { notes } : {})
  }, 200, context.request);
}

export async function onRequestOptions(context) {
  return new Response(null, { status: 204, headers: corsHeaders(context && context.request) });
}
