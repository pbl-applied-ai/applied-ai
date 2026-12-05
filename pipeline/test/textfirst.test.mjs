import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { textRecipe } from '../src/textfirst.mjs';
import { runPipeline } from '../src/pipeline.mjs';

const fixture = (name) => new URL(`./fixtures/${name}`, import.meta.url);
const llmFixture = JSON.parse(readFileSync(fixture('sample-gochujang-bowl.llm.json'), 'utf8'));
const transcript = JSON.parse(readFileSync(fixture('sample-gochujang-bowl.transcript.json'), 'utf8'));

const RECIPE = [
  'INGREDIENTS:',
  '2 tbsp gochujang',
  '1 cup cooked rice',
  '200 g pork neck',
  '1 tbsp sesame oil',
  'Here is how to make it:',
  '1. Sear the pork neck until golden on both sides',
  '2. Add the gochujang sauce and toss well',
  '3. Serve over the rice with a fried egg',
].join('\n');

test('a written list with amounts and a method is a whole recipe', () => {
  assert.equal(textRecipe(RECIPE).complete, true);
  // Korean heading and keycap numbers, amounts like ⅔~1스푼.
  const ko = ['✅️ 준비물', '밥 100g (반 공기)', '계란 2개', '✅️ 양념장', '간장 ⅔~1스푼', '고추장 0.5스푼', '✅️ 만드는 법', '1️⃣ 밥 100g에 양념장 넣고 섞어주세요', '2️⃣ 계란 2개 까주고 노른자를 꼭 터트려 주세요', '3️⃣ 참기름/들기름 취향껏 뿌려주면 완성!'].join('\n');
  assert.equal(textRecipe(ko).complete, true);
  // The method may sit in the pinned comment and the list in the description.
  assert.equal(textRecipe('2 tbsp gochujang\n1 cup rice\n200 g pork\n1 tbsp oil', 'Method:\nSear the pork until golden brown.\nToss with the sauce and serve.').complete, true);
});

test('names without amounts, a list without a method, or a DM bait caption are not enough', () => {
  const names = textRecipe('Ingredients:\n- Parsley\n- Onion\n- Tomatoes\n- Lemons\nStep 1: Prep the ingredients\nWash the parsley really well in cold water\nDice the onion and tomatoes finely');
  assert.deepEqual([names.hasAmounts, names.hasSteps, names.complete], [false, true, false]);
  // Numbered ingredient lines ("1 tsp MSG", "3 large eggs") are not steps.
  const list = textRecipe('1 large spring onion sliced\n2 Fresno chilis diced\n3 large cloves of garlic\n3 tbsp peanut oil\n4 cups cold, cooked rice\n4 tbsp soy sauce\n1 tsp MSG');
  assert.deepEqual([list.hasAmounts, list.hasSteps], [true, false]);
  assert.equal(textRecipe('SPICY STEAK SALAD 🌶️\nComment SALAD and I will dm you the full recipe').complete, false);
  assert.equal(textRecipe('', null).complete, false);
});

// --- Instagram -------------------------------------------------------------------------------------

const CODE = 'Smpl0Reel01';
const SOURCE = `https://www.instagram.com/reel/${CODE}/`;
const ENV = { OPENAI_API_KEY: 'test-key', APIFY_TOKEN: 'apify', LLM_PROVIDER: 'openai' };
const json = (status, body) => ({ ok: status >= 200 && status < 300, status, headers: new Headers(), json: async () => body });
const file = () => ({ ok: true, status: 200, headers: new Headers(), arrayBuffer: async () => new ArrayBuffer(3) });
const whisper = { language: 'korean', duration: 39, segments: transcript.segments.map((s) => ({ start: s.startMs / 1000, end: (s.startMs + s.durMs) / 1000, text: s.text })) };
const item = (caption) => ({ shortCode: CODE, type: 'Video', caption, ownerUsername: 'cook', videoDuration: 39, audioUrl: 'https://cdn/a', videoUrl: 'https://cdn/v' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const reelNet = ({ caption, recipes = [], asrDelay = 0, log = [] }) => {
  const seen = [];
  let structured = 0;
  const fetchImpl = async (url, init) => {
    const u = String(url);
    seen.push(u);
    if (u.includes('apify.com')) return json(201, [item(caption)]);
    if (u.startsWith('https://cdn/')) return file();
    if (u.includes('audio/transcriptions')) {
      await sleep(asrDelay);
      log.push('asr reply');
      return json(200, whisper);
    }
    if (u.includes('/embeddings')) throw new Error('no few-shot index in tests');
    if (u.includes('chat/completions')) {
      const body = JSON.parse(init.body);
      if (JSON.stringify(body.messages).includes('image_url')) {
        log.push('ocr reply');
        return json(200, { choices: [{ message: { content: JSON.stringify({ frames: [{ frame: 1, text: 'GOCHUJANG 2 TBSP' }] }) } }] });
      }
      if (body.response_format?.json_schema?.name === 'suggest_amounts') {
        return json(200, { choices: [{ message: { content: JSON.stringify({ ingredients: [] }) } }] });
      }
      const data = recipes[Math.min(structured, recipes.length - 1)];
      structured += 1;
      return json(200, { choices: [{ message: { content: JSON.stringify(data) } }], usage: { total_tokens: 1 } });
    }
    throw new Error(`unexpected ${u}`);
  };
  return { fetchImpl, seen, structures: () => structured };
};
const stagesOf = (events) => events.map((e) => `${e.stage}:${e.state}${e.reason ? `:${e.reason}` : ''}`);

test('a reel whose caption holds the recipe skips the media download, speech and on-screen text', async () => {
  const n = reelNet({ caption: RECIPE });
  const events = [];
  const out = await runPipeline({ url: SOURCE, env: { ...ENV, OCR: 'on' }, fetchImpl: n.fetchImpl, llmOutput: llmFixture, onStage: (e) => events.push(e) });
  assert.ok(!n.seen.some((u) => u.startsWith('https://cdn/a') || u.startsWith('https://cdn/v')), 'no audio or video download');
  assert.ok(!n.seen.some((u) => u.includes('audio/transcriptions')));
  assert.ok(stagesOf(events).includes('asr:skipped:text_recipe'));
  assert.ok(stagesOf(events).includes('ocr:skipped:text_recipe'));
  assert.equal(out.meta.text_first, 'text_only');
  assert.ok(out.evidence.every((e) => e.kind === 'description'));
});

test('when the caption does not make a whole recipe, the reel is read after all and structured again', async () => {
  const noSteps = { ...llmFixture, steps: [] };
  const n = reelNet({ caption: RECIPE, recipes: [noSteps, llmFixture] });
  const events = [];
  const out = await runPipeline({ url: SOURCE, env: ENV, fetchImpl: n.fetchImpl, onStage: (e) => events.push(e) });
  assert.equal(n.structures(), 2);
  assert.ok(n.seen.includes('https://cdn/a'), 'the audio is fetched for the second try');
  assert.ok(out.evidence.some((e) => e.kind === 'speech'));
  assert.ok(out.recipe.steps.length > 0);
  assert.equal(out.meta.text_first, 'fell_back');
  assert.deepEqual(stagesOf(events).filter((s) => s.startsWith('structure:done')).length, 2);
});

test('textFirst: false reads the reel even when the caption holds the recipe', async () => {
  const n = reelNet({ caption: RECIPE });
  const out = await runPipeline({ url: SOURCE, env: ENV, fetchImpl: n.fetchImpl, llmOutput: llmFixture, textFirst: false });
  assert.ok(n.seen.some((u) => u.includes('audio/transcriptions')));
  assert.equal(out.meta.text_first, undefined);
});

test('without a written recipe, speech and on-screen text of a reel run side by side', async () => {
  const log = [];
  const n = reelNet({ caption: '고추장 2큰술', asrDelay: 80, log });
  const events = [];
  const one = { frames: [{ ms: 0, jpeg: new Uint8Array([1]) }], everyMs: 1000 };
  const out = await runPipeline({
    url: SOURCE, env: { ...ENV, OCR: 'on' }, fetchImpl: n.fetchImpl, llmOutput: llmFixture,
    ocr: { sample: async () => one }, onStage: (e) => events.push(e),
  });
  assert.deepEqual(log, ['ocr reply', 'asr reply'], 'on-screen text finished while speech was still running');
  const order = stagesOf(events);
  assert.ok(order.indexOf('ocr:started') < order.indexOf('asr:done'));
  assert.ok(out.evidence.some((e) => e.kind === 'speech') && out.evidence.some((e) => e.kind === 'ocr'));
});

test('a speech failure is raised only after on-screen text has settled', async () => {
  const events = [];
  const base = reelNet({ caption: '' });
  const fetchImpl = async (url, init) => {
    if (String(url).includes('audio/transcriptions')) return json(401, { error: { message: 'bad key' } });
    if (String(url).includes('chat/completions')) {
      await sleep(40);
      return json(200, { choices: [{ message: { content: JSON.stringify({ frames: [{ frame: 1, text: 'x' }] }) } }] });
    }
    return base.fetchImpl(url, init);
  };
  const one = { frames: [{ ms: 0, jpeg: new Uint8Array([1]) }], everyMs: 1000 };
  await assert.rejects(
    runPipeline({ url: SOURCE, env: { ...ENV, OCR: 'on' }, fetchImpl, llmOutput: llmFixture, ocr: { sample: async () => one }, onStage: (e) => events.push(e) }),
    (err) => err.stage === 'asr',
  );
  assert.ok(stagesOf(events).includes('ocr:done'), 'OCR was not left running');
});

// --- YouTube ---------------------------------------------------------------------------------------

const withDescription = (description, segments = transcript.segments) => {
  const path = join(mkdtempSync(join(tmpdir(), 'textfirst-')), 't.json');
  writeFileSync(path, JSON.stringify({ ...transcript, segments, video: { ...transcript.video, description } }));
  return path;
};

test('a YouTube description with amounts skips on-screen text when captions give the steps', async () => {
  const events = [];
  const out = await runPipeline({ transcriptFile: withDescription('2 tbsp gochujang\n1 cup rice\n200 g pork neck\n1 tbsp sesame oil'), llmOutput: llmFixture, env: { OCR: 'on', OPENAI_API_KEY: 'k' }, onStage: (e) => events.push(e) });
  assert.ok(stagesOf(events).includes('ocr:skipped:text_recipe'));
  assert.equal(out.meta.text_first, 'text_only');
});

test('without captions a YouTube description needs a method too before on-screen text is skipped', async () => {
  const events = [];
  await runPipeline({ transcriptFile: withDescription('2 tbsp gochujang\n1 cup rice\n200 g pork neck\n1 tbsp sesame oil', []), llmOutput: llmFixture, env: { OCR: 'on', OPENAI_API_KEY: 'k' }, onStage: (e) => events.push(e) });
  assert.ok(!stagesOf(events).includes('ocr:skipped:text_recipe'));
});
