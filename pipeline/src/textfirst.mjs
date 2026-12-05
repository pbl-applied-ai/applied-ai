// Does the description or pinned comment already hold the recipe? Then reading the video (speech, on-screen
// text) mostly repeats it and costs the user 5~30 seconds (12/5 measurements: 3 of 5 videos had it).
// Only a written list with amounts counts, because amounts are what the screen adds; a bare list of
// ingredient names still sends the video to OCR. A wrong guess is caught after structuring: a result
// without ingredients or steps reads the video after all (pipeline.mjs).

const NUM = String.raw`(?:\d+(?:[.,/]\d+)?|[½¼¾⅓⅔⅛⅙])[½¼¾⅓⅔⅛⅙]?(?:\s*[-–~]\s*\d+(?:[./]\d+)?)?`;
const UNIT = String.raw`(?:cups?|tbsps?|tbs|tablespoons?|tsps?|teaspoons?|oz|ounces?|lbs?|pounds?|kg|g|grams?|ml|l|liters?|litres?|cloves?|pinch(?:es)?|cans?|sticks?|slices?|large|medium|small|eggs?|큰술|작은술|스푼|숟가락|컵|개|알|대|줌|장|쪽)`;
const AMOUNT = new RegExp(`(?<![\\p{L}\\d])${NUM}\\s?${UNIT}(?![a-z])`, 'giu');
const AMOUNT_AT_START = new RegExp(`^\\W*${NUM}\\s?${UNIT}(?![a-z])`, 'iu');

// A heading that opens the method, e.g. "Instructions", "Here is how to make it:", "✅️ 만드는 법".
const STEP_HEAD = /^[^\p{L}\d]*(instructions?|directions?|method|steps?|how to make|here(?: is|'s|’s) how|preparation|만드는\s*(?:법|방법)|조리\s*(?:법|방법|순서))(?![a-z])/iu;
// "1. Preheat…", "2 Drizzle…", "Step 3: …", "1️⃣ 밥…". A line opening with an amount ("2 cups milk") is an ingredient.
const NUMBERED = /^(?:step\s*)?(\d{1,2})(?:[.):]|️?⃣)?\s*(?=\S)/iu;
const STEP_CHARS = 15;

const lines = (text) => (text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

export function textRecipe(...texts) {
  const all = texts.flatMap(lines);
  const amounts = all.reduce((n, l) => n + (l.match(AMOUNT)?.length ?? 0), 0);

  let expected = 1;
  for (const l of all) {
    const n = Number(NUMBERED.exec(l)?.[1]);
    if (n === expected && l.length >= STEP_CHARS && !AMOUNT_AT_START.test(l)) expected += 1;
  }
  const numbered = expected - 1;
  const head = all.findIndex((l) => STEP_HEAD.test(l));
  const afterHead = head < 0 ? 0 : all.slice(head + 1).filter((l) => l.length >= STEP_CHARS).length;
  const hasSteps = numbered >= 3 || afterHead >= 2;
  const hasAmounts = amounts >= 4;
  return { amounts, hasAmounts, hasSteps, complete: hasAmounts && hasSteps };
}
