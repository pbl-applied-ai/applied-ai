import { isTransientStatus, PipelineError } from './errors.mjs';

const PLAYER_URL = 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false';

// The web watch page's caption URLs often return empty bodies without a PO token;
// the Android client's caption URLs currently do not, so it is tried first.
const CLIENTS = [
  {
    name: 'ANDROID',
    version: '20.10.38',
    userAgent: 'com.google.android.youtube/20.10.38 (Linux; U; Android 14)',
    extra: { androidSdkVersion: 34, osName: 'Android', osVersion: '14' },
  },
  {
    name: 'IOS',
    version: '20.10.4',
    userAgent: 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3 like Mac OS X)',
    extra: { deviceModel: 'iPhone16,2', osName: 'iPhone', osVersion: '18.3' },
  },
];

const ID_RE = /^[\w-]{11}$/;

export function parseVideoId(input) {
  if (ID_RE.test(input)) return input;
  let url;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m|music)\./, '');
  if (host === 'youtu.be') {
    const id = url.pathname.slice(1).split('/')[0];
    return ID_RE.test(id) ? id : null;
  }
  if (host !== 'youtube.com' && host !== 'youtube-nocookie.com') return null;
  const v = url.searchParams.get('v');
  if (v && ID_RE.test(v)) return v;
  const m = url.pathname.match(/^\/(?:shorts|embed|live|v)\/([\w-]{11})/);
  return m ? m[1] : null;
}

export function watchUrl(videoId, seconds) {
  const t = seconds == null ? '' : `&t=${Math.floor(seconds)}s`;
  return `https://www.youtube.com/watch?v=${videoId}${t}`;
}

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };

export function decodeCaptionText(raw) {
  let s = raw;
  // Caption XML is sometimes double-encoded (&amp;#39;), so decode until stable.
  for (let i = 0; i < 3; i++) {
    const next = s
      .replace(/&(amp|lt|gt|quot|#39);/g, (e) => ENTITIES[e])
      .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
    if (next === s) break;
    s = next;
  }
  return s.replace(/<[^>]+>/g, '').replace(/^\s*>>\s*/, '').replace(/\s+/g, ' ').trim();
}

export function parseCaptionXml(xml) {
  const classic = [...xml.matchAll(/<text start="([\d.]+)"(?: dur="([\d.]+)")?[^>]*>([\s\S]*?)<\/text>/g)].map((m) => ({
    startMs: Math.round(Number(m[1]) * 1000),
    durMs: Math.round(Number(m[2] || 0) * 1000),
    text: decodeCaptionText(m[3]),
  }));
  const segments = classic.length
    ? classic
    : [...xml.matchAll(/<p t="(\d+)"(?: d="(\d+)")?[^>]*>([\s\S]*?)<\/p>/g)].map((m) => ({
        startMs: Number(m[1]),
        durMs: Number(m[2] || 0),
        text: decodeCaptionText(m[3]),
      }));
  return segments.filter((s) => s.text);
}

const baseLang = (code) => String(code || '').split(/[-_]/)[0].toLowerCase();

// A video with auto-dubbed audio lists one auto caption per dubbed language ("ko.10"), so the
// preferred-language order would read a Korean translation of an English video. The original audio
// track's language caption is used before any preference. The original track ID ends in ".4" and
// dubbed ones in ".10"; YouTube may make a dub the default for the viewer's region, so the ".4" track
// wins over the default one (#88 review).
const ORIGINAL_AUDIO = /\.4$/;
export function pickTrack(tracks, preferredLangs, renderer = {}) {
  const audioTracks = renderer.audioTracks ?? [];
  const audio = audioTracks.find((t) => ORIGINAL_AUDIO.test(t.audioTrackId ?? '')) ?? audioTracks[renderer.defaultAudioTrackIndex ?? 0];
  const original = baseLang(audio?.audioTrackId?.split('.')[0]);
  if (original) {
    const same = tracks.filter((t) => baseLang(t.languageCode) === original);
    const track = same.find((t) => t.kind !== 'asr') || same[0];
    if (track) return track;
  }
  for (const lang of preferredLangs) {
    const manual = tracks.find((t) => t.languageCode === lang && t.kind !== 'asr');
    if (manual) return manual;
    const asr = tracks.find((t) => t.languageCode === lang);
    if (asr) return asr;
  }
  return tracks.find((t) => t.kind !== 'asr') || tracks[0];
}

const YOUTUBE_TIMEOUT_MS = 15_000;

// A network error or timeout is recorded like an HTTP failure so the next client still gets a try.
async function request(fetchImpl, url, init, timeoutMs) {
  try {
    return { res: await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) }) };
  } catch (err) {
    const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    return { error: timedOut ? `timed out after ${timeoutMs / 1000}s` : `network error (${err?.message ?? err})` };
  }
}

// Picks the failure to report when no client produced captions or a playable video.
// Anything temporary wins, so the worker retries instead of telling the user the video cannot be read.
function classifyFailure(failures) {
  const has = (kind) => failures.some((f) => f.kind === kind);
  if (has('caption_transient')) return { errorCode: 'retryable', reason: 'caption_transient', retry: true };
  if (has('player_transient')) return { errorCode: 'retryable', reason: 'collect_network', retry: true };
  if (has('caption_blocked')) return { errorCode: 'unavailable', reason: 'caption_blocked', retry: false };
  return { errorCode: 'unavailable', reason: 'not_playable', retry: false };
}

function videoFields(videoId, player) {
  const d = player.videoDetails || {};
  return {
    platform: 'youtube',
    videoId,
    title: d.title ?? null,
    author: d.author ?? null,
    durationMs: d.lengthSeconds ? Number(d.lengthSeconds) * 1000 : null,
    description: d.shortDescription ?? '',
  };
}

// Returns captions from the first client that has them. A playable video with no caption tracks
// returns its description with no segments, so a recipe written in the description can still be read.
export async function fetchTranscript(videoId, { languages = ['ko', 'en'], fetchImpl = fetch, timeoutMs = YOUTUBE_TIMEOUT_MS } = {}) {
  const attempts = [];
  const failures = [];
  let noCaptions = null;
  const fail = (kind, text) => {
    attempts.push(text);
    failures.push({ kind });
  };
  for (const client of CLIENTS) {
    const { res, error } = await request(fetchImpl, PLAYER_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'user-agent': client.userAgent },
      body: JSON.stringify({
        videoId,
        context: { client: { clientName: client.name, clientVersion: client.version, hl: languages[0], ...client.extra } },
      }),
    }, timeoutMs);
    if (error) {
      fail('player_transient', `${client.name}: player ${error}`);
      continue;
    }
    if (!res.ok) {
      fail(isTransientStatus(res.status) ? 'player_transient' : 'not_playable', `${client.name}: player HTTP ${res.status}`);
      continue;
    }
    const player = await res.json();
    const status = player.playabilityStatus?.status;
    const renderer = player.captions?.playerCaptionsTracklistRenderer || {};
    const tracks = renderer.captionTracks || [];
    if (!tracks.length) {
      attempts.push(`${client.name}: playability=${status}, no caption tracks`);
      if (status === 'OK') noCaptions ??= player;
      else failures.push({ kind: 'not_playable' });
      continue;
    }
    const track = pickTrack(tracks, languages, renderer);
    const caption = await request(fetchImpl, track.baseUrl, { headers: { 'user-agent': client.userAgent } }, timeoutMs);
    if (caption.error) {
      fail('caption_transient', `${client.name}: track ${track.languageCode} caption ${caption.error}`);
      continue;
    }
    if (!caption.res.ok) {
      const kind = isTransientStatus(caption.res.status) ? 'caption_transient' : 'caption_blocked';
      fail(kind, `${client.name}: track ${track.languageCode} caption HTTP ${caption.res.status}`);
      continue;
    }
    const segments = parseCaptionXml(await caption.res.text());
    if (!segments.length) {
      fail('caption_blocked', `${client.name}: track ${track.languageCode} returned no segments`);
      continue;
    }
    return {
      video: videoFields(videoId, player),
      caption: { language: track.languageCode, autoGenerated: track.kind === 'asr', client: client.name },
      segments,
    };
  }
  if (noCaptions) {
    return {
      video: videoFields(videoId, noCaptions),
      caption: { language: null, autoGenerated: null, client: null },
      segments: [],
    };
  }
  throw new PipelineError(`No usable captions for ${videoId} (${attempts.join('; ')})`, { stage: 'collect', ...classifyFailure(failures) });
}

// Video file for reading on-screen text (KAN-51), or null with why not. The Android client's formats come
// with plain URLs, so no signature step is needed. The smallest MP4 whose short side is at least 360px is
// enough to read overlaid text; a video-only stream is fine since OCR needs no sound.
export const MAX_VIDEO_BYTES = 60 * 1024 * 1024;
const VIDEO_TIMEOUT_MS = 60_000;

export function pickVideoFormat(formats) {
  const mp4 = (formats || []).filter((f) => f.url && /^video\/mp4/.test(f.mimeType || '') && f.width && f.height);
  const side = (f) => Math.min(f.width, f.height);
  const enough = mp4.filter((f) => side(f) >= 360).sort((a, b) => side(a) - side(b) || (a.bitrate ?? 0) - (b.bitrate ?? 0));
  return enough[0] ?? mp4.sort((a, b) => side(b) - side(a))[0] ?? null;
}

const RANGE_BYTES = 10 * 1024 * 1024;

// The file's URL with a range query for each part of at most RANGE_BYTES.
export function rangeUrls(url, size) {
  const out = [];
  for (let start = 0; start < size; start += RANGE_BYTES) {
    out.push(`${url}${url.includes('?') ? '&' : '?'}range=${start}-${Math.min(size, start + RANGE_BYTES) - 1}`);
  }
  return out;
}

function concat(chunks) {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.byteLength, 0));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

// { video } or { video: null, reason, lost }. lost: a download failed midway, so a later run may get it.
export async function fetchVideoFile(videoId, { fetchImpl = fetch, timeoutMs = YOUTUBE_TIMEOUT_MS, maxBytes = MAX_VIDEO_BYTES } = {}) {
  let lost = false;
  for (const client of CLIENTS) {
    const { res } = await request(fetchImpl, PLAYER_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'user-agent': client.userAgent },
      body: JSON.stringify({ videoId, context: { client: { clientName: client.name, clientVersion: client.version, hl: 'en', ...client.extra } } }),
    }, timeoutMs);
    if (!res?.ok) continue;
    let player;
    try {
      player = await res.json();
    } catch {
      continue;
    }
    const sd = player.streamingData;
    const format = pickVideoFormat([...(sd?.formats || []), ...(sd?.adaptiveFormats || [])]);
    if (!format) continue;
    const size = Number(format.contentLength) || 0;
    if (size > maxBytes) return { video: null, reason: 'video_too_large' };
    // A plain request is served slowly (a 2.4 MB short took 30 s); the same file asked for with a range
    // query comes in under a second. Ranges are capped, so a big file is asked for in parts, all at once.
    const parts = size ? rangeUrls(format.url, size) : [format.url];
    const got = await Promise.all(parts.map(async (url) => {
      const file = await request(fetchImpl, url, { headers: { 'user-agent': client.userAgent } }, VIDEO_TIMEOUT_MS);
      if (!file.res?.ok) return { error: Boolean(file.error) };
      try {
        return { bytes: new Uint8Array(await file.res.arrayBuffer()) };
      } catch {
        return { error: true };
      }
    }));
    if (got.some((g) => g.error)) lost = true;
    if (got.some((g) => !g.bytes)) continue;
    const bytes = got.length === 1 ? got[0].bytes : concat(got.map((g) => g.bytes));
    if (bytes.byteLength > maxBytes) return { video: null, reason: 'video_too_large' };
    if (!bytes.byteLength) continue;
    return { video: { bytes, filename: 'video.mp4', mime: 'video/mp4', height: format.height, width: format.width } };
  }
  return { video: null, reason: 'no_video', ...(lost && { lost: true }) };
}
