// Shared helpers for the photo / spoken-sentence accuracy tests.
// Nothing here touches the app, the database or any real organization's data.
import fs from 'node:fs';
import path from 'node:path';
import Anthropic from '@anthropic-ai/sdk';

// $ per million tokens (input, output). Haiku is for prompts under 100K tokens.
export const PRICES = {
  'claude-opus-5-6': [4, 20],
  'claude-sonnet-5-6': [2, 10],
  'claude-haiku-5-5': [0.1, 0.5],
};

export function args() {
  const out = {};
  const a = process.argv.slice(2);
  for (let i = 0; i < a.length; i++) {
    if (!a[i].startsWith('--')) continue;
    const k = a[i].slice(2);
    const next = a[i + 1];
    if (next === undefined || next.startsWith('--')) out[k] = true;
    else { out[k] = next; i++; }
  }
  return out;
}

export function loadCatalog(file) {
  const items = JSON.parse(fs.readFileSync(file, 'utf8'));
  const bad = items.filter((i) => !i.id || !i.name);
  if (bad.length) throw new Error(`${bad.length} catalog items are missing id or name`);
  return items;
}

// One line per item keeps the prompt small and easy for the model to scan.
export function catalogText(items) {
  return items
    .map((i) => `${i.id} | ${i.name} | ${i.category ?? ''} | counted in ${i.unit ?? 'units'}`)
    .join('\n');
}

export function cost(model, usage) {
  const p = PRICES[model];
  if (!p || !usage) return 0;
  return (usage.input_tokens * p[0] + usage.output_tokens * p[1]) / 1e6;
}

export function client() {
  // Resolves credentials from the environment or an `ant auth login` profile.
  return new Anthropic();
}

export const IMAGE_TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif' };

export function listPhotos(dir) {
  const photos = [];
  const skipped = [];
  for (const f of fs.readdirSync(dir)) {
    const ext = path.extname(f).toLowerCase();
    if (!IMAGE_TYPES[ext]) continue;
    const full = path.join(dir, f);
    // The API rejects images over 5 MB. In the app we'd shrink photos before sending.
    if (fs.statSync(full).size > 5 * 1024 * 1024) { skipped.push(f); continue; }
    photos.push({ file: f, full, mediaType: IMAGE_TYPES[ext], expected: f.split('__')[0] });
  }
  return { photos, skipped };
}

// Run async jobs a few at a time.
export async function pool(items, size, fn) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await fn(items[i], i);
      }
    }),
  );
  return results;
}

export function pct(n, d) {
  return d === 0 ? 'n/a' : `${((100 * n) / d).toFixed(0)}% (${n}/${d})`;
}
