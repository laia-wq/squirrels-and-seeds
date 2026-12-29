// The part of "photo or voice entry" that does not depend on Supabase: turn an organization's item list and a photo or a
// sentence into suggestions by asking a model that runs on our own hardware (Ollama).
//
// It uses only `fetch`, so the same file runs inside the Supabase Edge Function and in the Node test script
// (scripts/test-suggest.mjs) that measures it against the Spark. The prompts are the ones measured in tools/photo-prototype.
//
// A suggestion is never saved by this code. The volunteer sees it, corrects it, and confirms it in the app.

export interface CatalogItem {
  id: string; // the real id (a uuid in the app)
  name: string;
  variant?: string;
  category?: string;
  unit?: string;
}

export interface SparkConfig {
  url: string; // where Ollama can be reached, for example https://spark.example.org
  model: string; // for example qwen3.8:27b
  headers?: Record<string, string>; // what the gateway in front of Ollama needs (an access token)
  timeoutMs?: number;
}

export type Level = 'out' | 'low' | 'okay' | 'plenty';
export type WeightUnit = 'lb' | 'kg' | 'oz' | 'g';

export interface TextLine {
  item_id: string | null;
  spoken_name: string;
  qty: number | null; // the total. For mixed bags it is the count in one bag times the number of bags (worked out here, not by the model)
  // "Five bags, each with 4 cans of corn and 5 pasta": containers is 5 and per_container is 4 for the corn line. Both are null for
  // an ordinary line, where the bag, box or can is the item's own unit.
  containers: number | null;
  per_container: number | null;
  needs_clarification: boolean;
  reason: string;
  // Details the speaker actually said about this line. Each is null when it was not said: nothing here is ever guessed.
  donor: string | null; // as spoken, for example "the Smith family"
  best_before: string | null; // YYYY-MM-DD
  frozen_on: string | null; // YYYY-MM-DD
  level: Level | null;
  where: string | null; // a shelf, room or spot, as spoken
  weight_each: number | null; // what one piece weighs
  weight_unit: WeightUnit | null;
  value_each: number | null; // dollars
  minimum: number | null; // the lowest amount to keep (an item that is not on the list yet)
  new_category: string | null; // for an item that is not on the list
  new_unit: string | null;
  recipient: string | null; // giving out: initials or a case number, never a name
}

// What else the speaker or the app tells the model: today's date (for "best before March 2028" or "in two weeks"), and the
// items already shown in a photo, so that "twelve of these" can be understood.
export interface TextContext {
  today?: string; // YYYY-MM-DD, the volunteer's own date
  seen?: string[]; // names of the items a photo showed
  purpose?: 'receive' | 'give'; // receiving a donation (default) or giving items out
}

export interface PhotoMatch {
  item_id: string;
  confidence: 'high' | 'medium' | 'low';
}

// One kind of item seen in a photo
export interface PhotoThing {
  matches: PhotoMatch[];
  new_item: { name: string; category: string } | null;
  label_text: string;
  count: number | null; // how many are visible, only when they can be counted clearly
}

export interface PhotoResult {
  // The main item. These four fields are the same as before, so the measured prototype numbers still apply.
  in_catalog: boolean;
  matches: PhotoMatch[];
  new_item: { name: string; category: string } | null;
  label_text: string;
  // Other things visible besides the main one ("one item" mode): on the list when item_id is set
  others: { item_id: string | null; name: string }[];
  // Every kind of item seen ("everything" mode); the main item is the first
  things: PhotoThing[];
}

export type PhotoMode = 'one' | 'all';

// What went wrong, in words the app can act on. The raw model error is never sent to the browser.
export type SuggestErrorKind = 'unavailable' | 'timeout' | 'bad_answer' | 'too_big';
export class SuggestError extends Error {
  kind: SuggestErrorKind;
  constructor(kind: SuggestErrorKind, detail = '') {
    super(detail || kind);
    this.kind = kind;
  }
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'item';

// The model is shown short readable ids (the same kind measured in the prototype) rather than 36-character uuids, which
// it can miscopy. The ids are turned back into real ones here, and an id that was not offered is never accepted.
export function buildCatalog(items: CatalogItem[]) {
  const toReal = new Map<string, string>();
  const used = new Set<string>();
  const lines: string[] = [];
  for (const it of items) {
    const base = slug([it.name, it.variant].filter(Boolean).join(' '));
    let short = base;
    for (let n = 2; used.has(short); n++) short = `${base}-${n}`;
    used.add(short);
    toReal.set(short, it.id);
    const shownName = [it.name, it.variant].filter(Boolean).join(' (') + (it.variant ? ')' : '');
    lines.push(`${short} | ${shownName} | ${it.category ?? ''} | counted in ${it.unit ?? 'units'}`);
  }
  return { text: lines.join('\n'), toReal };
}

const RECEIVE_DETAILS = (today: string) => `Details. For each line, fill a detail only when the speaker said it for that item. Otherwise it is null. Never guess a detail.
- donor: who gave it, as spoken ("the Smith family", "Sam from the church"). It applies to the items said after it until another donor is named, and to the items before it in a sentence like "From Sam: ...". Null when no donor was named.
- best_before: a best-before or expiry date as YYYY-MM-DD. Today is ${today}. With only a month and year ("March 2028") use the last day of that month. "In two weeks" counts from today.
- frozen_on: the date it was frozen, as YYYY-MM-DD, with the same rules.
- level: how full the stock of that item is ("nearly out", "plenty left"): one of out, low, okay, plenty.
- where: the shelf, room or spot it goes to ("shelf B", "the freezer", "back room"), as spoken and short.
- weight_each and weight_unit: what ONE piece weighs ("each bag is two pounds" is 2 and lb). Units are lb, kg, oz or g. Do not put the weight of the whole line here.
- value_each: what one is worth in dollars ("about three dollars each" is 3).
- minimum: the lowest amount to keep, only if said.
- new_category and new_unit: only for an item that is not on the list: the plain category it belongs to (like "Canned food") and what it is counted in (like "cans").`;

// Giving out: only the items and amounts, and who they went to as a short reference. Names of people are not kept.
const GIVE_DETAILS = `Details. Fill a detail only when the speaker said it. Otherwise it is null.
- recipient: a short reference for who it went to: initials ("J.G."), or a case, client or ticket number ("case 4821"). It applies to every line. If the speaker only gave a person's name, leave it null: names are not recorded. Do not repeat a name, even partly.
- Leave donor, best_before, frozen_on, level, where, weight_each, weight_unit, value_each, minimum, new_category and new_unit null.`;

const TEXT_SYSTEM = (catalog: string, ctx: { today: string; seen: string[]; purpose: 'receive' | 'give' }) => `You turn a volunteer's spoken or typed sentence into stock lines for ${ctx.purpose === 'give' ? "a food bank's give-out (items handed out)" : "a food bank's intake"}.
Below is the organization's own item list (id | name | category | unit).

${catalog}

Rules:
- One line per item mentioned. qty is the number of the item's own unit (cans, boxes, bags ...), as a plain number.
- Convert number words and dozens ("twelve", "two dozen" = 24). A case of N means qty N only if the sentence says how many are in it.
- Mixed bags or boxes: when the speaker says several identical bags, boxes or crates that each hold a mix ("five bags, each with 4 cans of corn and 5 pasta", "3 boxes of 10 rice and 2 beans"), write one line per item. qty is how many of that item are in ONE bag or box, and containers is how many bags or boxes there are (5, 3). Do not multiply yourself. Example: "five bags, each with 4 cans of corn and 5 boxes of pasta" gives corn qty 4 containers 5, and pasta qty 5 containers 5, for any item and in any order. Every line has a containers value: a number only for this kind of sentence, otherwise null. Use this only when the speaker says each, every, per, or "N bags of ...". A plain "three bags of rice" is qty 3 with containers null, because the bag is the item's own unit. If the sentence lists items with a bag count but does not say each, treat the numbers as totals and leave containers null. A multiplier for the whole list works the same way, wherever it is said ("do 2 of each", "two sets of", "times 3", "make it 4 of everything", "I got 2 of these"): when a count is given for the group as a whole and then the items are listed with their own amounts, containers is that count on every line and qty is the amount listed for one set. Example: "Do 2 of each. Umm, 10 baby bottles and five baby wipes" gives bottles qty 10 containers 2, wipes qty 5 containers 2 (20 and 10 in all). The multiplier can also come last: "10 pasta and 5 corn, two of each" or "10 pasta and 5 corn, times 3" gives pasta qty 10 containers 2 (or 3), corn qty 5 containers 2 (or 3). Another: "three sets of 6 cans of soup and 2 loaves of bread" gives soup qty 6 containers 3, bread qty 2 containers 3. But "two bags of rice and ten cans of beans" has no multiplier: rice qty 2, beans qty 10, containers null on both. Ignore filler words like "umm" and "uh".
- If the speaker corrects themselves ("9 corn, no make that 12"), keep only the final value.
- Match to the list by meaning ("kraft dinner" is macaroni and cheese). If a word could be more than one list item (for example just "pasta"), set item_id null, needs_clarification true, and say why in reason.
- If the quantity is vague or missing ("a few", "a pallet" with no size), keep the item, set qty null and needs_clarification true.
- If the item is clearly not on the list, set item_id null, needs_clarification false, and put the item's plain name in spoken_name.
- Never guess a number or an item. Asking is better than a wrong count.

${ctx.purpose === 'give' ? GIVE_DETAILS : RECEIVE_DETAILS(ctx.today)}${
  ctx.seen.length > 0
    ? `\n\nThe volunteer also took a photo. It shows: ${ctx.seen.join('; ')}. If the sentence says "these", "those", "this" or "it" without naming an item, it means those items.`
    : ''
}`;

const PHOTO_SYSTEM = (catalog: string) => `You help a food bank volunteer record donated items by photo.
Below is the organization's own item list (id | name | category | unit). Match the photo to this list only.

${catalog}

Rules:
- "matches": up to 3 item ids from the list, best first, each with high/medium/low confidence. Empty if nothing fits.
- Choose a variant (for example spaghetti vs penne, corn vs green beans) only if the label or contents make it clear; otherwise lower the confidence and list the plausible ones.
- If the photo shows something that is not on the list, set in_catalog to false, leave "matches" empty, and suggest a short plain name and a category in "new_item". Otherwise new_item is null.
- "best_before": only if a best-before / expiry date is clearly legible, as written on the package; otherwise null.
- "brand_or_label_text": the main words you can read on the package (short).
- "also_visible": other distinct items clearly visible besides the main one, at most 5, each with a short plain name, and its list id if it is on the list, otherwise null. People, walls, floors and furniture the items sit on are not items. Empty when only the main item is visible.`;

const PHOTO_ALL_SYSTEM = (catalog: string) => `You help a volunteer record everything in a photo of donated items.
Below is the organization's own item list (id | name | category | unit).

${catalog}

Rules:
- "things": one entry for each distinct kind of item in the photo, at most 10. Skip people, walls, floors, shelves, tables and other background.
- "matches": up to 3 item ids from the list, best first, each with high/medium/low confidence. Empty if nothing on the list fits.
- Choose a variant only if the label or contents make it clear; otherwise lower the confidence.
- "new_item": when the thing is not on the list, a short plain name and a category. Otherwise null.
- "count": how many of that thing you can see, only if they can be counted clearly. Otherwise null. Never guess a count.
- "label_text": the main words you can read on it (short).`;

const TEXT_SCHEMA = {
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
          containers: { type: ['number', 'null'] },
          needs_clarification: { type: 'boolean' },
          reason: { type: 'string' },
          donor: { type: ['string', 'null'] },
          best_before: { type: ['string', 'null'] },
          frozen_on: { type: ['string', 'null'] },
          level: { type: ['string', 'null'], enum: ['out', 'low', 'okay', 'plenty', null] },
          where: { type: ['string', 'null'] },
          weight_each: { type: ['number', 'null'] },
          weight_unit: { type: ['string', 'null'], enum: ['lb', 'kg', 'oz', 'g', null] },
          value_each: { type: ['number', 'null'] },
          minimum: { type: ['number', 'null'] },
          new_category: { type: ['string', 'null'] },
          new_unit: { type: ['string', 'null'] },
          recipient: { type: ['string', 'null'] },
        },
        // The detail fields are left out when nothing was said, which keeps the answer short and so quicker
        // containers is always answered (a number or null), so "five bags, each with ..." is never skipped
        required: ['item_id', 'spoken_name', 'qty', 'containers', 'needs_clarification', 'reason'],
      },
    },
  },
  required: ['lines'],
};

const PHOTO_SCHEMA = {
  type: 'object',
  properties: {
    in_catalog: { type: 'boolean' },
    matches: {
      type: 'array',
      items: {
        type: 'object',
        properties: { item_id: { type: 'string' }, confidence: { type: 'string', enum: ['high', 'medium', 'low'] } },
        required: ['item_id', 'confidence'],
      },
    },
    new_item: {
      anyOf: [
        { type: 'null' },
        { type: 'object', properties: { name: { type: 'string' }, category: { type: 'string' } }, required: ['name', 'category'] },
      ],
    },
    best_before: { type: ['string', 'null'] },
    brand_or_label_text: { type: 'string' },
    also_visible: {
      type: 'array',
      items: { type: 'object', properties: { item_id: { type: ['string', 'null'] }, name: { type: 'string' } }, required: ['item_id', 'name'] },
    },
  },
  required: ['in_catalog', 'matches', 'new_item', 'best_before', 'brand_or_label_text', 'also_visible'],
};

const PHOTO_ALL_SCHEMA = {
  type: 'object',
  properties: {
    things: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          matches: {
            type: 'array',
            items: {
              type: 'object',
              properties: { item_id: { type: 'string' }, confidence: { type: 'string', enum: ['high', 'medium', 'low'] } },
              required: ['item_id', 'confidence'],
            },
          },
          new_item: {
            anyOf: [
              { type: 'null' },
              { type: 'object', properties: { name: { type: 'string' }, category: { type: 'string' } }, required: ['name', 'category'] },
            ],
          },
          count: { type: ['number', 'null'] },
          label_text: { type: 'string' },
        },
        required: ['matches', 'new_item', 'count', 'label_text'],
      },
    },
  },
  required: ['things'],
};

// One question to the model. Temperature 0 so the same input gives the same answer. A server error such as Ollama's
// "token repeat limit" is retried once, because it is usually gone on the second try.
async function ask(cfg: SparkConfig, system: string, text: string, schema: object, imageBase64?: string): Promise<unknown> {
  const body = {
    model: cfg.model,
    stream: false,
    think: false,
    format: schema,
    // keep_alive: the model stays loaded between requests, so the first one after a quiet spell is not the slow one
    keep_alive: '1h',
    options: { temperature: 0, num_predict: 1200 },
    messages: [
      { role: 'system', content: `${system}\n\nReply with JSON only, matching the requested format.` },
      { role: 'user', content: text, ...(imageBase64 ? { images: [imageBase64] } : {}) },
    ],
  };
  const url = `${cfg.url.replace(/\/+$/, '')}/api/chat`;
  const timeoutMs = cfg.timeoutMs ?? 45_000;
  const call = async (b: unknown) => {
    try {
      return await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(cfg.headers ?? {}) },
        body: JSON.stringify(b),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      if (e instanceof DOMException && (e.name === 'TimeoutError' || e.name === 'AbortError')) throw new SuggestError('timeout');
      throw new SuggestError('unavailable', String(e));
    }
  };
  let res = await call(body);
  if (res.status === 400) {
    // Some models do not accept `think`; ask again without it
    const { think: _unused, ...rest } = body;
    const retry = await call(rest);
    if (retry.ok) res = retry;
  }
  if (res.status >= 500) res = await call(body);
  if (!res.ok) throw new SuggestError('unavailable', `status ${res.status}`);
  try {
    const j = (await res.json()) as { message?: { content?: string } };
    return JSON.parse(j.message?.content ?? '');
  } catch {
    throw new SuggestError('bad_answer');
  }
}

// Loads the model into memory ahead of the first real request (an empty chat does exactly that), so the person who has just
// pressed Speak does not wait for it. Nothing is asked and nothing is returned.
export async function warmUp(cfg: SparkConfig): Promise<void> {
  try {
    await fetch(`${cfg.url.replace(/\/+$/, '')}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(cfg.headers ?? {}) },
      body: JSON.stringify({ model: cfg.model, messages: [], stream: false, keep_alive: '1h' }),
      signal: AbortSignal.timeout(cfg.timeoutMs ?? 45_000),
    });
  } catch {
    // the real request reports any problem
  }
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

// Small checks on what the model says about a detail. A detail that does not make sense is dropped (null), never repaired:
// the volunteer sees what is left and can type the rest.
const shortText = (v: unknown, max = 60): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.replace(/\s+/g, ' ').trim().slice(0, max);
  return t === '' ? null : t;
};
// A reference is initials ("J.G.", "JG") or contains a digit ("case 4821", "#12"). A word that could be a person's name is not kept.
const reference = (v: unknown): string | null => {
  const t = shortText(v, 30);
  if (!t) return null;
  if (/\d/.test(t)) return t;
  // "J.G." or "J G" or "JG" (capitals only, so "Tom" is not initials)
  if (/^(?:[A-Za-z]\.\s?){1,4}$/.test(t) || /^(?:[A-Z]\s){1,3}[A-Z]$/.test(t) || /^[A-Z]{2,4}$/.test(t)) return t;
  return null;
};
const positive = (v: unknown, max: number): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= max ? v : null);
const isoDate = (v: unknown, today: string, kind: 'future' | 'past'): string | null => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const t = Date.parse(`${v}T00:00:00Z`);
  if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== v) return null;
  const now = Date.parse(`${today}T00:00:00Z`);
  const days = (t - now) / 86_400_000;
  // A best-before date is within about 15 years of today; a frozen date is not in the future and not decades ago
  if (kind === 'future') return days > -3650 && days < 5500 ? v : null;
  return days <= 0 && days > -3650 ? v : null;
};
const todayOk = (v: unknown): string => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(`${v}T00:00:00Z`)) ? v : new Date().toISOString().slice(0, 10));

export async function suggestFromText(cfg: SparkConfig, items: CatalogItem[], sentence: string, ctx: TextContext = {}): Promise<TextLine[]> {
  const text = sentence.trim();
  if (text.length === 0 || text.length > 1200) throw new SuggestError('too_big');
  const today = todayOk(ctx.today);
  const seen = (ctx.seen ?? []).map((s) => s.slice(0, 80)).slice(0, 10);
  const { text: catalog, toReal } = buildCatalog(items);
  const purpose = ctx.purpose === 'give' ? 'give' : 'receive';
  const raw = await ask(cfg, TEXT_SYSTEM(catalog, { today, seen, purpose }), text, TEXT_SCHEMA);
  if (!isObj(raw) || !Array.isArray(raw.lines)) throw new SuggestError('bad_answer');
  return raw.lines.slice(0, 30).map((l): TextLine => {
    const o = isObj(l) ? l : {};
    const offered = typeof o.item_id === 'string' ? toReal.get(o.item_id) : undefined;
    const each = typeof o.qty === 'number' && Number.isFinite(o.qty) && o.qty > 0 && o.qty <= 100000 ? o.qty : null;
    // Mixed bags: the model says how many bags and how many are in one; the multiplying is done here, where it cannot slip
    const bags = typeof o.containers === 'number' && Number.isInteger(o.containers) && o.containers > 1 && o.containers <= 1000 ? o.containers : null;
    const total = each !== null && bags !== null ? each * bags : each;
    const q = total !== null && total <= 100000 ? total : null;
    const mixed = q !== null && bags !== null && each !== null;
    const spoken = typeof o.spoken_name === 'string' ? o.spoken_name.slice(0, 80) : '';
    const asked = o.needs_clarification === true;
    // An id the model made up is not trusted: the line is kept but the volunteer must choose the item
    const madeUp = typeof o.item_id === 'string' && !offered;
    const level = o.level === 'out' || o.level === 'low' || o.level === 'okay' || o.level === 'plenty' ? o.level : null;
    const weightEach = positive(o.weight_each, 100000);
    const unit = o.weight_unit === 'lb' || o.weight_unit === 'kg' || o.weight_unit === 'oz' || o.weight_unit === 'g' ? o.weight_unit : null;
    const isNew = offered === undefined;
    return {
      item_id: offered ?? null,
      spoken_name: spoken,
      qty: q,
      containers: mixed ? bags : null,
      per_container: mixed ? each : null,
      needs_clarification: asked || madeUp || (offered !== undefined && q === null),
      reason: typeof o.reason === 'string' ? o.reason.slice(0, 160) : '',
      donor: shortText(o.donor),
      best_before: isoDate(o.best_before, today, 'future'),
      frozen_on: isoDate(o.frozen_on, today, 'past'),
      level,
      where: shortText(o.where),
      // A weight needs its unit, and a unit means nothing without a weight
      weight_each: weightEach !== null && unit !== null ? weightEach : null,
      weight_unit: weightEach !== null && unit !== null ? unit : null,
      value_each: typeof o.value_each === 'number' && Number.isFinite(o.value_each) && o.value_each >= 0 && o.value_each <= 1_000_000 ? o.value_each : null,
      minimum: isNew ? positive(o.minimum, 1_000_000) : null,
      new_category: isNew ? shortText(o.new_category, 40) : null,
      new_unit: isNew ? shortText(o.new_unit, 20) : null,
      // Only a short reference is kept: initials or a number. Anything that reads as a name is dropped.
      recipient: purpose === 'give' ? reference(o.recipient) : null,
    };
  });
}

// The model's matches, kept only if they are ids it was actually offered, each at most once
function cleanMatches(raw: unknown, toReal: Map<string, string>): PhotoMatch[] {
  const seen = new Set<string>();
  const matches: PhotoMatch[] = [];
  if (!Array.isArray(raw)) return matches;
  for (const m of raw) {
    if (!isObj(m) || typeof m.item_id !== 'string') continue;
    const real = toReal.get(m.item_id);
    if (!real || seen.has(real)) continue;
    seen.add(real);
    const c = m.confidence === 'high' || m.confidence === 'medium' ? m.confidence : 'low';
    matches.push({ item_id: real, confidence: c });
    if (matches.length === 3) break;
  }
  return matches;
}

function cleanNewItem(raw: unknown): { name: string; category: string } | null {
  if (!isObj(raw) || typeof raw.name !== 'string' || raw.name.trim() === '') return null;
  return { name: raw.name.trim().slice(0, 80), category: typeof raw.category === 'string' ? raw.category.slice(0, 40) : '' };
}

// "one" (the default) finds the main item, the way it was measured, and lists anything else it can see so the volunteer can
// add that too. "all" lists every kind of item in the photo.
export async function suggestFromPhoto(cfg: SparkConfig, items: CatalogItem[], imageBase64: string, mode: PhotoMode = 'one'): Promise<PhotoResult> {
  // About 3 MB of text is a photo of roughly 2 MB; the app shrinks photos well below this before sending
  if (imageBase64.length < 100 || imageBase64.length > 3_000_000) throw new SuggestError('too_big');
  const { text: catalog, toReal } = buildCatalog(items);

  if (mode === 'all') {
    const raw = await ask(cfg, PHOTO_ALL_SYSTEM(catalog), 'What items are in this photo?', PHOTO_ALL_SCHEMA, imageBase64);
    if (!isObj(raw) || !Array.isArray(raw.things)) throw new SuggestError('bad_answer');
    const things = raw.things.slice(0, 10).map((t): PhotoThing => {
      const o = isObj(t) ? t : {};
      return {
        matches: cleanMatches(o.matches, toReal),
        new_item: cleanNewItem(o.new_item),
        label_text: typeof o.label_text === 'string' ? o.label_text.slice(0, 120) : '',
        count: positive(o.count, 100000),
      };
    });
    const first = things[0];
    return {
      in_catalog: !!first && first.matches.length > 0,
      matches: first?.matches ?? [],
      new_item: first?.new_item ?? null,
      label_text: first?.label_text ?? '',
      others: [],
      things,
    };
  }

  const raw = await ask(cfg, PHOTO_SYSTEM(catalog), 'Which item is this?', PHOTO_SCHEMA, imageBase64);
  if (!isObj(raw) || !Array.isArray(raw.matches)) throw new SuggestError('bad_answer');
  const matches = cleanMatches(raw.matches, toReal);
  const newItem = cleanNewItem(raw.new_item);
  const label = typeof raw.brand_or_label_text === 'string' ? raw.brand_or_label_text.slice(0, 120) : '';
  const others: PhotoResult['others'] = [];
  if (Array.isArray(raw.also_visible)) {
    const mainIds = new Set(matches.map((m) => m.item_id));
    for (const a of raw.also_visible.slice(0, 5)) {
      if (!isObj(a)) continue;
      const name = shortText(a.name, 80);
      if (!name) continue;
      const real = typeof a.item_id === 'string' ? (toReal.get(a.item_id) ?? null) : null;
      if (real && mainIds.has(real)) continue;
      others.push({ item_id: real, name });
    }
  }
  return {
    in_catalog: matches.length > 0 && raw.in_catalog !== false,
    matches,
    new_item: newItem,
    label_text: label,
    others,
    things: [{ matches, new_item: newItem, label_text: label, count: null }],
  };
}
