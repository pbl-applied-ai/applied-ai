// Instagram reels through an outside collection API (docs/dev-plan.md, KAN-53): Apify first for the caption
// and audio, ScrapeCreators when Apify fails or finds nothing, because only its 404 says the reel is gone.
// Media links expire within about a day and a half, so they are read now and kept only in memory.
import { MAX_UPLOAD_BYTES } from './asr.mjs';
import { isTransientStatus, PipelineError } from './errors.mjs';

const APIFY_URL = 'https://api.apify.com/v2/acts/apify~instagram-scraper/run-sync-get-dataset-items';
const SCRAPECREATORS_URL = 'https://api.scrapecreators.com/v1/instagram/post';
const VENDOR_TIMEOUT_MS = 120_000;
const MEDIA_TIMEOUT_MS = 60_000;

const CODE_RE = /^\/(?:[\w.]+\/)?(?:reels?|p|tv)\/([\w-]{5,})/;

const collectError = (message, errorCode, reason, retry = false) =>
  new PipelineError(message, { stage: 'collect', errorCode, reason, retry });
const notFound = (code) => collectError(`Reel ${code} was not found`, 'unavailable', 'ig_not_found');

export function parseReelCode(input) {
  let url;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  if (url.hostname.replace(/^(www|m)\./, '') !== 'instagram.com') return null;
  return url.pathname.match(CODE_RE)?.[1] ?? null;
}

export const reelUrl = (code) => `https://www.instagram.com/reel/${code}/`;

// Without a key the worker treats Instagram as it did before the collector existed.
export const instagramEnabled = (env) => Boolean(env.APIFY_TOKEN || env.SCRAPECREATORS_API_KEY);

// The rest of the status codes, the same for both vendors. ScrapeCreators checks its 404 and 403 first.
function vendorError(label, res, body) {
  const detail = body?.error?.message ?? body?.message ?? body?.error ?? 'no body';
  const message = `${label} ${res.status}: ${detail}`;
  if (isTransientStatus(res.status) || res.status === 408) return collectError(message, 'retryable', 'vendor_transient', true);
  if (res.status === 402) return collectError(message, 'internal', 'vendor_quota');
  return collectError(message, 'internal', 'vendor_config');
}

async function callVendor(label, url, init, fetchImpl) {
  let res;
  try {
    res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(VENDOR_TIMEOUT_MS) });
  } catch (err) {
    throw collectError(`${label} request failed: ${err?.message ?? err}`, 'retryable', 'vendor_transient', true);
  }
  let body = null;
  try {
    body = await res.json();
  } catch {
    if (res.ok) throw collectError(`${label} ${res.status}: response is not JSON`, 'retryable', 'vendor_transient', true);
  }
  return { res, body };
}

// null when the run worked but returned nothing for this reel: Apify gives no reason for that.
async function askApify(code, { env, fetchImpl }) {
  const { res, body } = await callVendor('Apify', APIFY_URL, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.APIFY_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ directUrls: [reelUrl(code)], resultsType: 'posts', resultsLimit: 1, addParentData: false }),
  }, fetchImpl);
  if (!res.ok) throw vendorError('Apify', res, body);
  const item = (Array.isArray(body) ? body : []).find((i) => !i.error);
  if (!item) return null;
  return {
    vendor: 'apify',
    isVideo: item.type === 'Video' || Boolean(item.videoUrl),
    caption: item.caption ?? '',
    author: item.ownerUsername ?? null,
    durationMs: item.videoDuration != null ? Math.round(item.videoDuration * 1000) : null,
    audioUrl: item.audioUrl ?? null,
    videoUrl: item.videoUrl ?? null,
    coverUrl: item.displayUrl ?? null,
  };
}

async function askScrapeCreators(code, { env, fetchImpl }) {
  const url = `${SCRAPECREATORS_URL}?url=${encodeURIComponent(reelUrl(code))}`;
  const { res, body } = await callVendor('ScrapeCreators', url, { headers: { 'x-api-key': env.SCRAPECREATORS_API_KEY } }, fetchImpl);
  if (res.status === 404) throw notFound(code);
  if (res.status === 403) throw collectError(`Reel ${code} is restricted`, 'unavailable', 'ig_blocked');
  if (!res.ok) throw vendorError('ScrapeCreators', res, body);
  const media = body?.data?.xdt_shortcode_media;
  if (!media) throw notFound(code);
  return {
    vendor: 'scrapecreators',
    isVideo: media.is_video !== false && Boolean(media.video_url),
    caption: media.edge_media_to_caption?.edges?.[0]?.node?.text ?? '',
    author: media.owner?.username ?? null,
    durationMs: media.video_duration != null ? Math.round(media.video_duration * 1000) : null,
    audioUrl: null,
    videoUrl: media.video_url ?? null,
    coverUrl: media.display_url ?? null,
  };
}

export async function fetchReel(code, { env = process.env, fetchImpl = fetch } = {}) {
  let apifyFailure = null;
  let reel = null;
  if (env.APIFY_TOKEN) {
    try {
      reel = await askApify(code, { env, fetchImpl });
    } catch (err) {
      if (!(err instanceof PipelineError)) throw err;
      apifyFailure = err;
    }
  }
  if (!reel) {
    if (!env.SCRAPECREATORS_API_KEY) throw apifyFailure ?? notFound(code);
    reel = await askScrapeCreators(code, { env, fetchImpl });
  }
  if (!reel.isVideo) throw collectError(`Post ${code} is not a video`, 'unsupported_source', 'ig_not_video');
  return reel;
}

// { bytes } of a media link. Without bytes, transient says whether trying again later could work:
// a 5xx, 429 or dropped connection could, a dead link or a file over the speech recognition limit would not.
async function download(url, fetchImpl, maxBytes = MAX_UPLOAD_BYTES) {
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(MEDIA_TIMEOUT_MS) });
    if (!res.ok) return { transient: isTransientStatus(res.status) || res.status === 408 };
    if (Number(res.headers?.get?.('content-length')) > maxBytes) return { transient: false };
    const bytes = new Uint8Array(await res.arrayBuffer());
    return bytes.byteLength && bytes.byteLength <= maxBytes ? { bytes } : { transient: false };
  } catch {
    return { transient: true };
  }
}

// { media, transient }: the file to send to speech recognition, or null and whether that could change later.
// The audio file is far smaller, so the video is the fallback.
export async function reelMedia(reel, { fetchImpl = fetch } = {}) {
  const sources = [
    { url: reel.audioUrl, filename: 'audio.mp4', mime: 'audio/mp4' },
    { url: reel.videoUrl, filename: 'video.mp4', mime: 'video/mp4' },
  ];
  let transient = false;
  for (const { url, filename, mime } of sources) {
    if (!url) continue;
    const out = await download(url, fetchImpl);
    if (out.bytes) return { media: { bytes: out.bytes, filename, mime }, transient: false };
    transient ||= out.transient;
  }
  return { media: null, transient };
}

// The reel's video for reading on-screen text (KAN-51). Speech recognition prefers the audio file, so the
// video is read separately; when speech already fell back to the video, that file is reused.
// Instagram's CDN sends a video at about playback speed (12/5: 0.5 MB/s, 47 MB in 83 s, no faster in parallel
// ranges), so a long reel kept OCR waiting a minute or failing at the timeout. The download stops after
// OCR_VIDEO_BUDGET_MS and OCR reads the part that arrived: reels put the index (moov) first, so the front
// plays on its own. Recipes show the ingredients early, and the result is kept like any other (partial_video).
// 30 s lets reels up to about half a minute arrive whole; 20 s cut those too and saved little (12/5).
export const MAX_REEL_VIDEO_BYTES = 60 * 1024 * 1024;
export const OCR_VIDEO_BUDGET_MS = 30_000;

// Top-level mp4 boxes of the front of a file: playable alone when moov comes before the first mdat.
export function playableHead(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = 0; at + 8 <= bytes.byteLength; ) {
    const size = view.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    if (type === 'moov') return true;
    if (type === 'mdat' || size < 8) return false;
    at += size;
  }
  return false;
}

const join = (chunks, length) => {
  const out = new Uint8Array(length);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
};

// Like download, but stops at budgetMs and keeps what arrived when that front can be read: { bytes, partial }
// with partial the share of the file that arrived.
async function downloadWithin(url, fetchImpl, maxBytes, budgetMs) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), budgetMs);
  const chunks = [];
  let got = 0;
  let total = null;
  try {
    const res = await fetchImpl(url, { signal: stop.signal });
    if (!res.ok) return { transient: isTransientStatus(res.status) || res.status === 408 };
    total = Number(res.headers?.get?.('content-length')) || null;
    if (total > maxBytes) return { transient: false };
    if (!res.body) {
      const bytes = new Uint8Array(await res.arrayBuffer());
      return bytes.byteLength && bytes.byteLength <= maxBytes ? { bytes } : { transient: false };
    }
    for await (const chunk of res.body) {
      chunks.push(chunk);
      got += chunk.byteLength;
      if (got > maxBytes) return { transient: false };
    }
    return got ? { bytes: join(chunks, got) } : { transient: false };
  } catch {
    if (!stop.signal.aborted || !got) return { transient: true };
    const bytes = join(chunks, got);
    if (!playableHead(bytes)) return { transient: true };
    return { bytes, partial: total ? Math.round((got / total) * 100) / 100 : null };
  } finally {
    clearTimeout(timer);
  }
}

export async function reelVideo(reel, { media = null, fetchImpl = fetch, budgetMs = OCR_VIDEO_BUDGET_MS } = {}) {
  if (media?.filename === 'video.mp4') return { video: media };
  if (!reel.videoUrl) return { video: null, reason: 'no_video' };
  const out = await downloadWithin(reel.videoUrl, fetchImpl, MAX_REEL_VIDEO_BYTES, budgetMs);
  if (out.bytes) return { video: { bytes: out.bytes, filename: 'video.mp4', mime: 'video/mp4', ...('partial' in out && { partial: out.partial }) } };
  return { video: null, reason: 'no_video', ...(out.transient && { lost: true }) };
}

// The reel's cover image as JPEG bytes for the recipe's thumbnail, or null. The vendor's link expires,
// so the worker keeps a copy (11/24 수빈 결정). A missing cover never fails the job.
const MAX_COVER_BYTES = 2 * 1024 * 1024;
export async function reelCover(reel, { fetchImpl = fetch } = {}) {
  if (!reel?.coverUrl) return null;
  const { bytes } = await download(reel.coverUrl, fetchImpl, MAX_COVER_BYTES);
  return bytes ? { bytes, mime: 'image/jpeg' } : null;
}
