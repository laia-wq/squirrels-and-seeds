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

export interface TextLine {
  item_id: string | null;
  spoken_name: string;
  qty: number | null;
  needs_clarification: boolean;
  reason: string;
}

export interface PhotoMatch {
  item_id: string;
  confidence: 'high' | 'medium' | 'low';
}

export interface PhotoResult {
  in_catalog: boolean;
  matches: PhotoMatch[];
  new_item: { name: string; category: string } | null;
  label_text: string;
}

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

const TEXT_SYSTEM = (catalog: string) => `You turn a volunteer's spoken or typed sentence into stock lines for a food bank's intake.
Below is the organization's own item list (id | name | category | unit).

${catalog}

Rules:
- One line per item mentioned. qty is the number of the item's own unit (cans, boxes, bags ...), as a plain number.
- Convert number words and dozens ("twelve", "two dozen" = 24). A case of N means qty N only if the sentence says how many are in it.
- If the speaker corrects themselves ("9 corn, no make that 12"), keep only the final value.
- Match to the list by meaning ("kraft dinner" is macaroni and cheese). If a word could be more than one list item (for example just "pasta"), set item_id null, needs_clarification true, and say why in reason.
- If the quantity is vague or missing ("a few", "a pallet" with no size), keep the item, set qty null and needs_clarification true.
- If the item is clearly not on the list, set item_id null, needs_clarification false, and put the item's plain name in spoken_name.
- Never guess a number or an item. Asking is better than a wrong count.`;

const PHOTO_SYSTEM = (catalog: string) => `You help a food bank volunteer record donated items by photo.
Below is the organization's own item list (id | name | category | unit). Match the photo to this list only.

${catalog}

Rules:
- "matches": up to 3 item ids from the list, best first, each with high/medium/low confidence. Empty if nothing fits.
- Choose a variant (for example spaghetti vs penne, corn vs green beans) only if the label or contents make it clear; otherwise lower the confidence and list the plausible ones.
- If the photo shows something that is not on the list, set in_catalog to false, leave "matches" empty, and suggest a short plain name and a category in "new_item". Otherwise new_item is null.
- "best_before": only if a best-before / expiry date is clearly legible, as written on the package; otherwise null.
- "brand_or_label_text": the main words you can read on the package (short).`;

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
          needs_clarification: { type: 'boolean' },
          reason: { type: 'string' },
        },
        required: ['item_id', 'spoken_name', 'qty', 'needs_clarification', 'reason'],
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
  },
  required: ['in_catalog', 'matches', 'new_item', 'best_before', 'brand_or_label_text'],
};

// One question to the model. Temperature 0 so the same input gives the same answer. A server error such as Ollama's
// "token repeat limit" is retried once, because it is usually gone on the second try.
async function ask(cfg: SparkConfig, system: string, text: string, schema: object, imageBase64?: string): Promise<unknown> {
  const body = {
    model: cfg.model,
    stream: false,
    think: false,
    format: schema,
    options: { temperature: 0 },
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

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

export async function suggestFromText(cfg: SparkConfig, items: CatalogItem[], sentence: string): Promise<TextLine[]> {
  const text = sentence.trim();
  if (text.length === 0 || text.length > 600) throw new SuggestError('too_big');
  const { text: catalog, toReal } = buildCatalog(items);
  const raw = await ask(cfg, TEXT_SYSTEM(catalog), text, TEXT_SCHEMA);
  if (!isObj(raw) || !Array.isArray(raw.lines)) throw new SuggestError('bad_answer');
  return raw.lines.slice(0, 30).map((l): TextLine => {
    const o = isObj(l) ? l : {};
    const offered = typeof o.item_id === 'string' ? toReal.get(o.item_id) : undefined;
    const q = typeof o.qty === 'number' && Number.isFinite(o.qty) && o.qty > 0 && o.qty <= 100000 ? o.qty : null;
    const spoken = typeof o.spoken_name === 'string' ? o.spoken_name.slice(0, 80) : '';
    const asked = o.needs_clarification === true;
    // An id the model made up is not trusted: the line is kept but the volunteer must choose the item
    const madeUp = typeof o.item_id === 'string' && !offered;
    return {
      item_id: offered ?? null,
      spoken_name: spoken,
      qty: q,
      needs_clarification: asked || madeUp || (offered !== undefined && q === null),
      reason: typeof o.reason === 'string' ? o.reason.slice(0, 160) : '',
    };
  });
}

export async function suggestFromPhoto(cfg: SparkConfig, items: CatalogItem[], imageBase64: string): Promise<PhotoResult> {
  // About 3 MB of text is a photo of roughly 2 MB; the app shrinks photos well below this before sending
  if (imageBase64.length < 100 || imageBase64.length > 3_000_000) throw new SuggestError('too_big');
  const { text: catalog, toReal } = buildCatalog(items);
  const raw = await ask(cfg, PHOTO_SYSTEM(catalog), 'Which item is this?', PHOTO_SCHEMA, imageBase64);
  if (!isObj(raw) || !Array.isArray(raw.matches)) throw new SuggestError('bad_answer');
  const seen = new Set<string>();
  const matches: PhotoMatch[] = [];
  for (const m of raw.matches) {
    if (!isObj(m) || typeof m.item_id !== 'string') continue;
    const real = toReal.get(m.item_id);
    if (!real || seen.has(real)) continue;
    seen.add(real);
    const c = m.confidence === 'high' || m.confidence === 'medium' ? m.confidence : 'low';
    matches.push({ item_id: real, confidence: c });
    if (matches.length === 3) break;
  }
  const ni = isObj(raw.new_item) && typeof raw.new_item.name === 'string' ? raw.new_item : null;
  return {
    in_catalog: matches.length > 0 && raw.in_catalog !== false,
    matches,
    new_item: ni ? { name: String(ni.name).slice(0, 80), category: typeof ni.category === 'string' ? ni.category.slice(0, 40) : '' } : null,
    label_text: typeof raw.brand_or_label_text === 'string' ? raw.brand_or_label_text.slice(0, 120) : '',
  };
}
