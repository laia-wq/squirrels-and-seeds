// Spoken / typed sentence -> stock lines accuracy test.
// This tests the understanding step only. In the app, the browser's speech recognition turns voice into text first.
//
//   node speak.mjs --catalog catalog.sample.json --sentences sentences.sample.json [--model claude-opus-5-6] [--dry]
import fs from 'node:fs';
import { z } from 'zod';
import { args, loadCatalog, catalogText, cost, pool, pct } from './common.mjs';
import { ask, isLocal } from './llm.mjs';

const a = args();
const model = a.model || 'claude-opus-5-6';
const catalog = loadCatalog(a.catalog || 'catalog.sample.json');
const sentences = JSON.parse(fs.readFileSync(a.sentences || 'sentences.sample.json', 'utf8'));

const Result = z.object({
  lines: z.array(z.object({
    item_id: z.string().nullable(),
    spoken_name: z.string(),
    qty: z.number().nullable(),
    needs_clarification: z.boolean(),
    reason: z.string(),
  })),
});

const JSON_SCHEMA = {
  type: 'object',
  properties: {
    lines: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          item_id: { type: ['string', 'null'] },
          spoken_name: { type: 'string' },
          qty: { type: ['number', 'null'] },
          needs_clarification: { type: 'boolean' },
          reason: { type: 'string' },
        },
        required: ['item_id', 'spoken_name', 'qty', 'needs_clarification', 'reason'],
      },
    },
  },
  required: ['lines'],
};

const SYSTEM = `You turn a volunteer's spoken or typed sentence into stock lines for a food bank's intake.
Below is the organization's own item list (id | name | category | unit).

${catalogText(catalog)}

Rules:
- One line per item mentioned. qty is the number of the item's own unit (cans, boxes, bags ...), as a plain number.
- Convert number words and dozens ("twelve", "two dozen" = 24). A case of N means qty N only if the sentence says how many are in it.
- If the speaker corrects themselves ("9 corn, no make that 12"), keep only the final value.
- Match to the list by meaning ("kraft dinner" is macaroni and cheese). If a word could be more than one list item (for example just "pasta"), set item_id null, needs_clarification true, and say why in reason.
- If the quantity is vague or missing ("a few", "a pallet" with no size), keep the item, set qty null and needs_clarification true.
- If the item is clearly not on the list, set item_id null, needs_clarification false, and put the item's plain name in spoken_name.
- Never guess a number or an item. Asking is better than a wrong count.`;

console.log(`${sentences.length} sentences, ${catalog.length} catalog items, model ${model}`);
if (a.dry) { console.log('Dry run: nothing sent.'); process.exit(0); }

// An expected line is satisfied by some returned line. Ambiguous or vague expected lines must be flagged, not guessed.
function lineOk(exp, got) {
  const flagged = (g) => g.needs_clarification;
  if (exp.item_id === 'NEW') return got.some((g) => g.item_id === null && !flagged(g) && g.qty === exp.qty);
  if (exp.item_id === null) return got.some((g) => flagged(g) && g.qty === exp.qty);
  if (exp.qty === null) return got.some((g) => g.item_id === exp.item_id && flagged(g));
  return got.some((g) => g.item_id === exp.item_id && g.qty === exp.qty && !flagged(g));
}

const rows = await pool(sentences, isLocal(model) ? 1 : 4, async (s) => {
  const t0 = Date.now();
  try {
    const r = await ask({ model, host: a.host, system: SYSTEM, text: s.text, zod: Result, jsonSchema: JSON_SCHEMA });
    const got = r.parsed.lines;
    const clean = s.expected.every((e) => lineOk(e, got)) && got.length === s.expected.length;
    return { ...s, got, clean, ms: Date.now() - t0, usd: cost(model, r.usage) };
  } catch (e) {
    return { ...s, clean: false, ms: Date.now() - t0, usd: 0, error: String(e.message || e) };
  }
});

const ok = rows.filter((r) => !r.error);
const lines = ok.flatMap((r) => r.expected.map((e) => lineOk(e, r.got)));
const total = rows.reduce((s, r) => s + r.usd, 0);
console.log('\n=== Results ===');
console.log(`Whole sentence exactly right:      ${pct(ok.filter((r) => r.clean).length, rows.length)}`);
console.log(`Individual lines right:            ${pct(lines.filter(Boolean).length, lines.length)}`);
console.log(isLocal(model) ? `Cost: $0 (local model ${model})` : `Cost: $${total.toFixed(4)} total, about $${(total / Math.max(ok.length, 1)).toFixed(5)} per sentence (${model})`);
const ms = ok.map((r) => r.ms).sort((x, y) => x - y);
console.log(`Median time per sentence: ${ms.length ? (ms[Math.floor(ms.length / 2)] / 1000).toFixed(1) : 'n/a'} s`);
console.log('\n=== Misses ===');
for (const r of rows.filter((r) => !r.clean)) {
  console.log(`"${r.text}"`);
  if (r.error) { console.log(`   ERROR ${r.error}`); continue; }
  for (const g of r.got) console.log(`   got: ${g.item_id ?? `(${g.spoken_name})`} x ${g.qty ?? '?'}${g.needs_clarification ? '  [asks: ' + g.reason + ']' : ''}`);
  console.log(`   expected: ${r.expected.map((e) => `${e.item_id ?? 'ask'} x ${e.qty ?? '?'}`).join(', ')}`);
}
const outFile = `results-speak-${model.replace(/[^\w.-]/g, '_')}.json`;
fs.writeFileSync(outFile, JSON.stringify(rows, null, 2));
console.log(`\nSaved ${outFile}`);
