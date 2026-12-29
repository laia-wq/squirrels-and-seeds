// Measures the real photo/voice suggestion code (supabase/functions/_shared/suggest-core.ts) against the model on the Spark,
// using the test sentences and photos from tools/photo-prototype. It scores the same way the prototype did, so the numbers
// can be compared with the earlier results.
//
//   (keep the SSH tunnel to the Spark open: ssh -N -L 11434:localhost:11434 USER@SPARK)
//   node scripts/test-suggest.mjs sentences [--model qwen3.8:27b] [--file tools/photo-prototype/sentences.hard.json]
//   node scripts/test-suggest.mjs photos    [--model qwen3.8:27b]
//
// Nothing here touches Supabase or any organization's data.
import fs from 'node:fs';
import path from 'node:path';
import { suggestFromPhoto, suggestFromText } from '../supabase/functions/_shared/suggest-core.ts';

const argv = process.argv.slice(2);
const mode = argv[0];
const opt = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : fallback;
};
const model = opt('model', 'qwen3.8:27b');
const proto = path.resolve('tools/photo-prototype');
// Through the gateway instead of the SSH tunnel: --host https://ai.squirrelsandseeds.com, and put the same JSON the function
// uses in the SPARK_HEADERS environment variable of your own terminal (never on the command line).
const cfg = {
  url: opt('host', 'http://localhost:11434'),
  model,
  timeoutMs: 120_000,
  ...(process.env.SPARK_HEADERS ? { headers: JSON.parse(process.env.SPARK_HEADERS) } : {}),
};
const catalogFile = opt('catalog', path.join(proto, mode === 'photos' ? 'catalog.photos.json' : 'catalog.large.json'));
const catalog = JSON.parse(fs.readFileSync(catalogFile, 'utf8')).map((i) => ({ id: i.id, name: i.name, category: i.category, unit: i.unit }));
const pct = (a, b) => `${b ? Math.round((100 * a) / b) : 0}% (${a}/${b})`;
const median = (xs) => (xs.length ? xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)] / 1000 : NaN).toFixed(1);

if (mode === 'sentences') {
  const file = opt('file', path.join(proto, 'sentences.hard.json'));
  const sentences = JSON.parse(fs.readFileSync(file, 'utf8'));
  // The same rules the prototype used: an ambiguous or vague expected line must be flagged, never guessed
  const lineOk = (exp, got) => {
    if (exp.item_id === 'NEW') return got.some((g) => g.item_id === null && !g.needs_clarification && g.qty === exp.qty);
    if (exp.item_id === null) return got.some((g) => g.needs_clarification && g.qty === exp.qty);
    if (exp.qty === null) return got.some((g) => g.item_id === exp.item_id && g.needs_clarification);
    return got.some((g) => g.item_id === exp.item_id && g.qty === exp.qty && !g.needs_clarification);
  };
  const rows = [];
  for (const s of sentences) {
    const t0 = Date.now();
    try {
      const got = await suggestFromText(cfg, catalog, s.text);
      rows.push({ ...s, got, ms: Date.now() - t0, clean: s.expected.every((e) => lineOk(e, got)) && got.length === s.expected.length });
    } catch (e) {
      rows.push({ ...s, ms: Date.now() - t0, clean: false, error: `${e.kind ?? ''} ${e.message}` });
    }
  }
  const ok = rows.filter((r) => !r.error);
  const lines = ok.flatMap((r) => r.expected.map((e) => lineOk(e, r.got)));
  console.log(`model ${model}, ${sentences.length} sentences from ${path.basename(file)}`);
  console.log(`Whole sentence right: ${pct(rows.filter((r) => r.clean).length, rows.length)}`);
  console.log(`Lines right:          ${pct(lines.filter(Boolean).length, lines.length)}`);
  console.log(`Errors: ${rows.length - ok.length}   median ${median(ok.map((r) => r.ms))} s`);
  for (const r of rows.filter((r) => !r.clean)) {
    console.log(`"${r.text}"`);
    console.log(r.error ? `   ERROR ${r.error}` : `   got ${r.got.map((g) => `${g.item_id ?? `(${g.spoken_name})`} x ${g.qty ?? '?'}${g.needs_clarification ? ' [asks]' : ''}`).join(', ')}`);
  }
} else if (mode === 'photos') {
  const dir = opt('dir', path.join(proto, 'photos'));
  const files = fs.readdirSync(dir).filter((f) => /\.jpe?g$/i.test(f));
  const rows = [];
  for (const f of files) {
    const expected = f.split('__')[0];
    const t0 = Date.now();
    try {
      const r = await suggestFromPhoto(cfg, catalog, fs.readFileSync(path.join(dir, f)).toString('base64'));
      rows.push({ f, expected, r, ms: Date.now() - t0 });
    } catch (e) {
      rows.push({ f, expected, ms: Date.now() - t0, error: `${e.kind ?? ''} ${e.message}` });
    }
  }
  const ok = rows.filter((r) => !r.error);
  const real = ok.filter((r) => r.expected !== 'NEW');
  const newer = ok.filter((r) => r.expected === 'NEW');
  const top1 = real.filter((r) => r.r.matches[0]?.item_id === r.expected);
  const wrongHigh = real.filter((r) => r.r.matches[0] && r.r.matches[0].item_id !== r.expected && r.r.matches[0].confidence === 'high');
  console.log(`model ${model}, ${files.length} photos`);
  console.log(`First suggestion right:     ${pct(top1.length, real.length)}`);
  console.log(`Confidently wrong:          ${pct(wrongHigh.length, real.length)}`);
  console.log(`Not-on-list flagged:        ${pct(newer.filter((r) => !r.r.in_catalog).length, newer.length)}`);
  console.log(`Errors: ${rows.length - ok.length}   median ${median(ok.map((r) => r.ms))} s`);
  for (const r of real.filter((r) => !top1.includes(r))) console.log(`${r.f}: got ${r.r.matches.map((m) => `${m.item_id}(${m.confidence})`).join(', ') || 'no match'}`);
  // What it said about every photo, so a person can judge the ones the scoring cannot (new items, several things in one shot)
  for (const r of ok) console.log(`${r.f}: ${r.r.in_catalog ? 'on list' : 'NOT on list'}; ${r.r.matches.map((m) => `${m.item_id}(${m.confidence})`).join(', ') || 'no match'}${r.r.new_item ? `; suggested new item "${r.r.new_item.name}" (${r.r.new_item.category})` : ''}`);
  for (const r of rows.filter((r) => r.error)) console.log(`${r.f}: ERROR ${r.error}`);
} else {
  console.error('Usage: node scripts/test-suggest.mjs sentences|photos [--model qwen3.8:27b]');
  process.exit(1);
}
