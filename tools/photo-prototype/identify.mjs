// Photo -> item matching accuracy test.
//
//   node identify.mjs --photos ./photos --catalog catalog.sample.json [--model claude-opus-5-6] [--dry]
//
// Name each photo after the item it shows:  corn__01.jpg, corn__02.jpg, tuna__01.jpg ...
// Use NEW__01.jpg for an item that is NOT in the catalog (the right answer is "not in the list").
// Take 3+ photos per item, different angles and lighting, the way a volunteer would at the receiving table.
import fs from 'node:fs';
import { z } from 'zod';
import { args, loadCatalog, catalogText, cost, listPhotos, pool, pct } from './common.mjs';
import { ask, isLocal } from './llm.mjs';

const a = args();
// --model claude-opus-5-6   or a local Ollama tag, e.g.  --model qwen3.8:27b [--host http://localhost:11434]
const model = a.model || 'claude-opus-5-6';
const dir = a.photos || './photos';
const catalog = loadCatalog(a.catalog || 'catalog.sample.json');

const Result = z.object({
  in_catalog: z.boolean(),
  matches: z.array(z.object({ item_id: z.string(), confidence: z.enum(['high', 'medium', 'low']) })),
  new_item: z.object({ name: z.string(), category: z.string() }).nullable(),
  best_before: z.string().nullable(),
  brand_or_label_text: z.string(),
});

const JSON_SCHEMA = {
  type: 'object',
  properties: {
    in_catalog: { type: 'boolean' },
    matches: { type: 'array', items: { type: 'object', properties: { item_id: { type: 'string' }, confidence: { type: 'string', enum: ['high', 'medium', 'low'] } }, required: ['item_id', 'confidence'] } },
    new_item: { anyOf: [{ type: 'null' }, { type: 'object', properties: { name: { type: 'string' }, category: { type: 'string' } }, required: ['name', 'category'] }] },
    best_before: { type: ['string', 'null'] },
    brand_or_label_text: { type: 'string' },
  },
  required: ['in_catalog', 'matches', 'new_item', 'best_before', 'brand_or_label_text'],
};

const SYSTEM = `You help a food bank volunteer record donated items by photo.
Below is the organization's own item list (id | name | category | unit). Match the photo to this list only.

${catalogText(catalog)}

Rules:
- "matches": up to 3 item ids from the list, best first, each with high/medium/low confidence. Empty if nothing fits.
- Choose a variant (for example spaghetti vs penne, corn vs green beans) only if the label or contents make it clear; otherwise lower the confidence and list the plausible ones.
- If the photo shows something that is not on the list, set in_catalog to false, leave "matches" empty, and suggest a short plain name and a category in "new_item". Otherwise new_item is null.
- "best_before": only if a best-before / expiry date is clearly legible, as written on the package; otherwise null.
- "brand_or_label_text": the main words you can read on the package (short).`;

const { photos, skipped } = listPhotos(dir);
if (skipped.length) console.warn(`Skipped (over 5 MB): ${skipped.join(', ')}`);
if (!photos.length) { console.error(`No photos found in ${dir}. Name them like corn__01.jpg`); process.exit(1); }
const known = new Set(catalog.map((i) => i.id));
const unknownNames = [...new Set(photos.map((p) => p.expected))].filter((n) => n !== 'NEW' && !known.has(n));
if (unknownNames.length) { console.error(`These photo prefixes are not catalog ids: ${unknownNames.join(', ')}`); process.exit(1); }
console.log(`${photos.length} photos, ${catalog.length} catalog items, model ${model}`);
if (a.dry) { console.log('Dry run: nothing sent.'); process.exit(0); }

// A local model handles one request at a time; Claude can take a few in parallel.
const rows = await pool(photos, isLocal(model) ? 1 : 4, async (p) => {
  const t0 = Date.now();
  try {
    const r = await ask({
      model, host: a.host, system: SYSTEM, text: 'Which item is this?',
      image: { mediaType: p.mediaType, base64: fs.readFileSync(p.full).toString('base64') },
      zod: Result, jsonSchema: JSON_SCHEMA,
    });
    return { ...p, ms: Date.now() - t0, usd: cost(model, r.usage), out: r.parsed };
  } catch (e) {
    return { ...p, ms: Date.now() - t0, usd: 0, error: String(e.message || e) };
  }
});

const ok = rows.filter((r) => !r.error);
const inCat = ok.filter((r) => r.expected !== 'NEW');
const nu = ok.filter((r) => r.expected === 'NEW');
const top1 = inCat.filter((r) => r.out.matches[0]?.item_id === r.expected);
const top3 = inCat.filter((r) => r.out.matches.slice(0, 3).some((m) => m.item_id === r.expected));
const confidentWrong = inCat.filter((r) => r.out.matches[0] && r.out.matches[0].item_id !== r.expected && r.out.matches[0].confidence === 'high');
const newOk = nu.filter((r) => r.out.in_catalog === false);
const dates = ok.filter((r) => r.out.best_before);
const sorted = ok.map((r) => r.ms).sort((x, y) => x - y);

console.log('\n=== Results ===');
console.log(`Right item is the first suggestion:   ${pct(top1.length, inCat.length)}`);
console.log(`Right item is in the top 3 (one tap):  ${pct(top3.length, inCat.length)}`);
console.log(`Confidently wrong (high, but wrong):   ${pct(confidentWrong.length, inCat.length)}   <- the dangerous kind`);
if (nu.length) console.log(`Not-in-list items correctly flagged:   ${pct(newOk.length, nu.length)}`);
console.log(`Photos where a best-before date was read: ${dates.length}/${ok.length}`);
console.log(`Median time per photo: ${sorted.length ? (sorted[Math.floor(sorted.length / 2)] / 1000).toFixed(1) : 'n/a'} s`);
const total = rows.reduce((s, r) => s + r.usd, 0);
console.log(isLocal(model) ? `Cost: $0 (local model ${model})` : `Cost: $${total.toFixed(3)} total, about $${(total / Math.max(ok.length, 1)).toFixed(4)} per photo (${model})`);
if (rows.length !== ok.length) console.log(`Errors: ${rows.length - ok.length}`);

console.log('\n=== Misses (first suggestion wrong) ===');
for (const r of inCat.filter((r) => !top1.includes(r))) {
  const m = r.out.matches.map((x) => `${x.item_id}(${x.confidence})`).join(', ') || 'no match';
  console.log(`${r.file}: expected ${r.expected}, got ${m}   [label: ${r.out.brand_or_label_text}]`);
}
for (const r of rows.filter((r) => r.error)) console.log(`${r.file}: ERROR ${r.error}`);

const outFile = `results-photos-${model.replace(/[^\w.-]/g, '_')}.json`;
fs.writeFileSync(outFile, JSON.stringify(rows.map(({ full, ...r }) => r), null, 2));
console.log(`\nSaved ${outFile}`);
