import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeFrameTexts, ocrEnabled, readScreenText } from '../src/ocr.mjs';
import { fetchVideoFile, pickVideoFormat, rangeUrls } from '../src/youtube.mjs';
import { playableHead, reelVideo } from '../src/instagram.mjs';
import { runPipeline } from '../src/pipeline.mjs';
import { renderForPrompt } from '../src/segments.mjs';
import { toEvidenceBundle } from '../src/team-schema.mjs';

const OCR_ENV = { OPENAI_API_KEY: 'test-key', OCR: 'on' };
const frames = (n) => ({ frames: Array.from({ length: n }, (_, i) => ({ ms: i * 1000, jpeg: new Uint8Array([i]) })), everyMs: 1000 });

// Fake vision API: answers each batch with the texts given for its frame numbers.
const vision = (texts, calls = []) => async (url, init) => {
  assert.equal(url, 'https://api.openai.com/v1/chat/completions');
  const body = JSON.parse(init.body);
  calls.push(body);
  const nums = body.messages[1].content
    .filter((c) => c.type === 'text')
    .map((c) => c.text.match(/^Frame (\d+):$/)?.[1])
    .filter(Boolean)
    .map(Number);
  return {
    ok: true,
    status: 200,
    json: async () => ({
      choices: [{ message: { content: JSON.stringify({ frames: nums.map((n) => ({ frame: n, text: texts[n - 1] ?? '' })) }) } }],
      usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 },
    }),
  };
};

test('ocr is opt-in and needs the OpenAI key', () => {
  assert.equal(ocrEnabled({ OPENAI_API_KEY: 'k' }), false);
  assert.equal(ocrEnabled({ OCR: 'on' }), false);
  assert.equal(ocrEnabled(OCR_ENV), true);
});

test('text kept on screen is one segment; a growing list keeps its earlier lines once', () => {
  const merged = mergeFrameTexts(['', 'INGREDIENTS\n2 tbsp butter', 'Ingredients\n2 tbsp butter\n1 cup cream', '1 cup cream', ''], 1000);
  assert.deepEqual(merged, [
    { startMs: 1000, endMs: 3000, text: 'INGREDIENTS' },
    { startMs: 1000, endMs: 3000, text: '2 tbsp butter' },
    { startMs: 2000, endMs: 4000, text: '1 cup cream' },
  ]);
});

test('text that comes back after a gap is a new segment', () => {
  const merged = mergeFrameTexts(['Salt', '', 'Salt'], 500);
  assert.deepEqual(merged.map((s) => [s.startMs, s.endMs]), [[0, 500], [1000, 1500]]);
});

test('readScreenText reads frames in batches and returns timed O segments', async () => {
  const calls = [];
  const texts = Array.from({ length: 20 }, (_, i) => (i < 3 ? '' : i < 18 ? '1/2 cup mozzarella' : 'Bake 15 min'));
  const out = await readScreenText({ bytes: new Uint8Array(1) }, { env: OCR_ENV, fetchImpl: vision(texts, calls), sample: async () => frames(20) });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].model, 'gpt-4.1-mini');
  assert.equal(calls[0].messages[1].content.filter((c) => c.type === 'image_url').length, 15);
  assert.deepEqual(out.segments, [
    { id: 'O01', kind: 'ocr', startMs: 3000, endMs: 18000, text: '1/2 cup mozzarella' },
    { id: 'O02', kind: 'ocr', startMs: 18000, endMs: 20000, text: 'Bake 15 min' },
  ]);
  assert.equal(out.usage.total_tokens, 24);
});

test('readScreenText sends at most 3 batches at once and keeps frame order when a later batch answers first', async () => {
  const texts = Array.from({ length: 90 }, (_, i) => (i < 15 ? 'Salt' : i < 30 ? 'Pepper' : 'Oil'));
  const answer = vision(texts);
  let open = 0;
  let most = 0;
  // The first batch answers last, so the result is only in order if it is put back by position.
  const slow = async (url, init) => {
    open += 1;
    most = Math.max(most, open);
    const first = JSON.parse(init.body).messages[1].content[0].text.startsWith('Frames 1 ');
    await new Promise((r) => setTimeout(r, first ? 30 : 5));
    open -= 1;
    return answer(url, init);
  };
  const out = await readScreenText({ bytes: new Uint8Array(1) }, { env: OCR_ENV, fetchImpl: slow, sample: async () => frames(90) });
  assert.equal(most, 3);
  assert.deepEqual(out.segments.map((s) => [s.text, s.startMs, s.endMs]), [['Salt', 0, 15000], ['Pepper', 15000, 30000], ['Oil', 30000, 90000]]);
  assert.equal(out.usage.total_tokens, 72);
});

test('readScreenText fails the stage when one batch fails', async () => {
  const answer = vision(Array(20).fill('x'));
  const failSecond = async (url, init) => (JSON.parse(init.body).messages[1].content[0].text.startsWith('Frames 16 ')
    ? { ok: false, status: 503, json: async () => ({ error: { message: 'busy' } }) }
    : answer(url, init));
  await assert.rejects(
    readScreenText({ bytes: new Uint8Array(1) }, { env: OCR_ENV, fetchImpl: failSecond, sample: async () => frames(20) }),
    (err) => err.reason === 'ocr_transient' && err.retry === true,
  );
});

test('the smallest MP4 with a short side of 360px or more is picked', () => {
  const f = (itag, width, height, mimeType = 'video/mp4; codecs="avc1"') => ({ itag, width, height, mimeType, url: `https://v/${itag}` });
  assert.equal(pickVideoFormat([f(137, 1080, 1920), f(135, 480, 854), f(134, 360, 640), f(133, 240, 426), f(243, 360, 640, 'video/webm')]).itag, 134);
  assert.equal(pickVideoFormat([f(133, 240, 426), f(160, 144, 256)]).itag, 133);
  assert.equal(pickVideoFormat([{ itag: 1, mimeType: 'video/mp4', width: 360, height: 640, signatureCipher: 'x' }]), null);
});

const upload = { id: 'u1', bytes: new Uint8Array(4), filename: 'clip.mp4', mime: 'video/mp4' };
const silentWhisper = { text: '', language: 'english', duration: 10, segments: [] };
const speechWhisper = {
  text: 'Add the mozzarella.',
  language: 'english',
  duration: 3,
  segments: [{ start: 0, end: 3, text: 'Add the mozzarella.', no_speech_prob: 0.01, avg_logprob: -0.2 }],
};
const llm = {
  not_a_recipe: false,
  title: 'Twists',
  servings: null,
  servings_evidence: [],
  ingredients: [{ name: 'mozzarella', preparation: null, is_group_header: false, amounts: [{ text: '1/2 cup', evidence: ['O01'] }], evidence: ['O01'] }],
  steps: [{ text: 'Bake.', is_group_header: false, evidence: ['O02'] }],
  tips: [],
};

// Whisper answers the upload with the given transcript, vision with the given texts.
const uploadFetch = (whisper, texts) => {
  const v = vision(texts);
  return async (url, init) =>
    url.includes('/audio/transcriptions') ? { ok: true, status: 200, json: async () => whisper } : v(url, init);
};
const log = (events) => (e) => events.push(`${e.stage}:${e.state}${e.reason ? `:${e.reason}` : ''}`);

test('an upload with only on-screen text makes a recipe from it, with ocr segments in the bundle', async () => {
  const events = [];
  const texts = ['', '1/2 cup mozzarella', '1/2 cup mozzarella', 'Bake 15 min'];
  const result = await runPipeline({
    upload,
    env: OCR_ENV,
    fetchImpl: uploadFetch(silentWhisper, texts),
    llmOutput: llm,
    ocr: { sample: async () => frames(4) },
    onStage: log(events),
  });
  assert.deepEqual(events.slice(0, 6), ['collect:started', 'collect:done', 'asr:started', 'asr:done', 'ocr:started', 'ocr:done']);
  assert.equal(result.recipe.ingredients[0].amount_status, 'confirmed');
  assert.equal(result.recipe.steps[0].start_ms, 3000);
  assert.match(renderForPrompt(result.evidence), /\[O01 00:01 on screen\] 1\/2 cup mozzarella/);
  const bundle = toEvidenceBundle(result);
  assert.deepEqual(bundle.segments.find((s) => s.id === 'ocr-0'), { id: 'ocr-0', type: 'ocr', start_ms: 1000, end_ms: 3000, text: '1/2 cup mozzarella' });
  assert.equal(bundle.run.stages.ocr.version, 'gpt-4.1-mini');
});

test('with no speech and no screen text an upload still fails as no_speech', async () => {
  await assert.rejects(
    runPipeline({ upload, env: OCR_ENV, fetchImpl: uploadFetch(silentWhisper, []), llmOutput: llm, ocr: { sample: async () => frames(2) } }),
    (err) => err.reason === 'no_speech' && err.stage === 'asr',
  );
});

test('a failed OCR request skips the stage, marks the run, and keeps the other evidence', async () => {
  const events = [];
  const fetchImpl = async (url) =>
    url.includes('/audio/transcriptions')
      ? { ok: true, status: 200, json: async () => speechWhisper }
      : { ok: false, status: 503, json: async () => ({ error: { message: 'busy' } }) };
  const result = await runPipeline({
    upload,
    env: OCR_ENV,
    fetchImpl,
    llmOutput: { ...llm, ingredients: [], steps: [] },
    ocr: { sample: async () => frames(2) },
    onStage: log(events),
  });
  assert.ok(events.includes('ocr:skipped:ocr_transient'), events.join(' '));
  assert.equal(result.meta.ocr_lost, true);
  assert.equal(result.evidence.filter((e) => e.kind === 'ocr').length, 0);
  assert.ok(result.evidence.some((e) => e.kind === 'speech'));
});

test('a reply of JSON null skips OCR as ocr_transient instead of failing the job', async () => {
  const events = [];
  const fetchImpl = async (url) =>
    url.includes('/audio/transcriptions')
      ? { ok: true, status: 200, json: async () => speechWhisper }
      : { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'null' } }] }) };
  const result = await runPipeline({ upload, env: OCR_ENV, fetchImpl, llmOutput: llm, ocr: { sample: async () => frames(2) }, onStage: log(events) });
  assert.ok(events.includes('ocr:skipped:ocr_transient'), events.join(' '));
  assert.equal(result.meta.ocr_lost, true);
});

test('an unexpected error inside OCR skips the stage and marks the run', async () => {
  const events = [];
  const result = await runPipeline({
    upload,
    env: OCR_ENV,
    fetchImpl: uploadFetch(speechWhisper, []),
    llmOutput: llm,
    ocr: { sample: async () => { throw new TypeError('boom'); } },
    onStage: log(events),
  });
  assert.ok(events.includes('ocr:skipped:ocr_transient'), events.join(' '));
  assert.equal(result.meta.ocr_lost, true);
});

// Fake YouTube: the player answers with one MP4 format, then the file request gets file().
const youtube = (file, format = {}) => async (url) =>
  url.includes('/player')
    ? { ok: true, status: 200, json: async () => ({ streamingData: { formats: [{ url: 'https://v.example/f.mp4', mimeType: 'video/mp4', width: 360, height: 640, ...format }] } }) }
    : file();

test('a YouTube video cut off midway is no_video and lost, not a failed job', async () => {
  const cut = async () => ({ ok: true, status: 200, arrayBuffer: async () => { throw new TypeError('terminated'); } });
  assert.deepEqual(await fetchVideoFile('AbCdEfGhIj0', { fetchImpl: youtube(cut) }), { video: null, reason: 'no_video', lost: true });
  const timedOut = async () => { throw Object.assign(new Error('t'), { name: 'TimeoutError' }); };
  assert.deepEqual(await fetchVideoFile('AbCdEfGhIj0', { fetchImpl: youtube(timedOut) }), { video: null, reason: 'no_video', lost: true });
});

test('a YouTube video without a size is checked after the download', async () => {
  const big = async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(11) });
  assert.deepEqual(await fetchVideoFile('AbCdEfGhIj0', { fetchImpl: youtube(big), maxBytes: 10 }), { video: null, reason: 'video_too_large' });
  const ok = await fetchVideoFile('AbCdEfGhIj0', { fetchImpl: youtube(big), maxBytes: 11 });
  assert.equal(ok.video.bytes.byteLength, 11);
});

test('a YouTube video with a known size is asked for with range queries and put back together', async () => {
  assert.deepEqual(rangeUrls('https://v.example/f.mp4?a=1', 25 * 1024 * 1024), [
    'https://v.example/f.mp4?a=1&range=0-10485759',
    'https://v.example/f.mp4?a=1&range=10485760-20971519',
    'https://v.example/f.mp4?a=1&range=20971520-26214399',
  ]);
  const asked = [];
  const file = async () => {
    throw new Error('unused');
  };
  const fetchImpl = async (url, init) => {
    if (url.includes('/player')) return youtube(file, { contentLength: '6' })(url, init);
    asked.push(url);
    const [a, b] = url.match(/range=(\d+)-(\d+)/).slice(1).map(Number);
    return { ok: true, status: 200, arrayBuffer: async () => Uint8Array.from({ length: b - a + 1 }, (_, i) => a + i).buffer };
  };
  const out = await fetchVideoFile('AbCdEfGhIj0', { fetchImpl });
  assert.deepEqual(asked, ['https://v.example/f.mp4?range=0-5']);
  assert.deepEqual([...out.video.bytes], [0, 1, 2, 3, 4, 5]);
});

test('a reel video that failed for a passing reason is marked lost', async () => {
  const reel = { videoUrl: 'https://cdn.example/r.mp4' };
  const down = async () => { throw new TypeError('fetch failed'); };
  assert.deepEqual(await reelVideo(reel, { fetchImpl: down }), { video: null, reason: 'no_video', lost: true });
  const gone = async () => ({ ok: false, status: 404 });
  assert.deepEqual(await reelVideo(reel, { fetchImpl: gone }), { video: null, reason: 'no_video' });
});

test('an audio-only upload skips OCR as no_video', async () => {
  const events = [];
  await runPipeline({
    upload: { ...upload, filename: 'a.m4a', mime: 'audio/mp4' },
    env: OCR_ENV,
    llmOutput: llm,
    fetchImpl: uploadFetch(speechWhisper, []),
    onStage: log(events),
  });
  assert.ok(events.includes('ocr:skipped:no_video'), events.join(' '));
});

test('without OCR=on the stage is skipped as ocr_off and nothing is downloaded', async () => {
  const events = [];
  await runPipeline({ upload, env: { OPENAI_API_KEY: 'k' }, llmOutput: llm, fetchImpl: uploadFetch(speechWhisper, []), onStage: log(events) });
  assert.ok(events.includes('ocr:skipped:ocr_off'), events.join(' '));
});

test('readScreenText hands back a frame a quarter of the way in as the upload thumbnail', async () => {
  const out = await readScreenText({ bytes: new Uint8Array(1) }, { env: OCR_ENV, fetchImpl: vision(Array(20).fill(''), []), sample: async () => frames(20) });
  assert.deepEqual(out.cover, new Uint8Array([5]));
});

// mp4 top-level box: 4-byte size + 4-byte type + body.
const box = (type, size = 16) => {
  const b = new Uint8Array(size);
  new DataView(b.buffer).setUint32(0, size);
  b.set([...type].map((c) => c.charCodeAt(0)), 4);
  return b;
};
const glue = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.byteLength;
  }
  return out;
};
// A video link that sends the given chunks, then stalls like Instagram's paced CDN until the request is aborted.
const stalling = (chunks, total) => async (url, { signal }) => ({
  ok: true,
  status: 200,
  headers: new Headers({ 'content-length': String(total) }),
  body: (async function* () {
    for (const c of chunks) yield c;
    await new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));
  })(),
});

test('the front of an mp4 plays alone only when moov comes before mdat', () => {
  assert.equal(playableHead(glue(box('ftyp'), box('moov'), box('mdat'))), true);
  assert.equal(playableHead(glue(box('ftyp'), box('mdat'), box('moov'))), false);
  assert.equal(playableHead(new Uint8Array(4)), false);
});

test('a reel video that arrives too slowly is cut at the budget, and OCR reads the front that arrived', async () => {
  const reel = { videoUrl: 'https://cdn/v' };
  const head = glue(box('ftyp'), box('moov'), box('mdat', 68));
  const out = await reelVideo(reel, { fetchImpl: stalling([head], 1000), budgetMs: 30 });
  assert.equal(out.video.bytes.byteLength, 100);
  assert.equal(out.video.partial, 0.1);
  // The cut file is handed to frame sampling as partial, and the share is kept in the run.
  let asked = null;
  const read = await readScreenText(out.video, { env: OCR_ENV, fetchImpl: vision(['x'], []), sample: async (_, opts) => ((asked = opts), frames(1)) });
  assert.equal(asked.partial, true);
  assert.equal(read.partialVideo, 0.1);
});

test('a cut video whose index is at the end cannot be read, so it is lost for now; a whole one is not partial', async () => {
  const reel = { videoUrl: 'https://cdn/v' };
  const tail = glue(box('ftyp'), box('mdat', 84));
  assert.deepEqual(await reelVideo(reel, { fetchImpl: stalling([tail], 1000), budgetMs: 30 }), { video: null, reason: 'no_video', lost: true });
  const whole = glue(box('ftyp'), box('moov'), box('mdat'));
  const quick = async () => ({ ok: true, status: 200, headers: new Headers(), body: (async function* () { yield whole; })() });
  const out = await reelVideo(reel, { fetchImpl: quick, budgetMs: 1000 });
  assert.equal(out.video.bytes.byteLength, 48);
  assert.equal('partial' in out.video, false);
});
