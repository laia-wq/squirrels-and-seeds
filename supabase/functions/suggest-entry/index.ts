// Photo and voice entry: suggests which items and how many a volunteer is describing. It only suggests. Nothing is saved
// here; the app shows the suggestion, the volunteer fixes it, and saving goes through the same checks as typed entry.
//
// Who may call it: a signed-in person (including a shared tablet) who can see the organization's items. The item list is read
// with that person's own permissions, so nobody can ask about another organization's items.
//
// Where the model runs: SPARK_URL, our own hardware (Ollama). If it is not set, or it is off, the app gets "unavailable" and
// falls back to typing or scanning. Secrets are set with `supabase secrets set` and are never in the repository.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { SuggestError, suggestFromPhoto, suggestFromText, warmUp, type CatalogItem, type SparkConfig } from '../_shared/suggest-core.ts';

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ITEMS = 400;
const MAX_BODY = 4_500_000;

// A best-effort brake per person. Each function instance keeps its own count, so this stops a stuck button, not an attack;
// the model itself handles one request at a time, which is the real limit.
const recent = new Map<string, number[]>();
function tooMany(user: string): boolean {
  const now = Date.now();
  const list = (recent.get(user) ?? []).filter((t) => now - t < 60_000);
  list.push(now);
  recent.set(user, list);
  return list.length > 30;
}

function sparkConfig(): SparkConfig | null {
  const url = Deno.env.get('SPARK_URL');
  if (!url) return null;
  let headers: Record<string, string> = {};
  try {
    headers = JSON.parse(Deno.env.get('SPARK_HEADERS') ?? '{}');
  } catch {
    headers = {};
  }
  return { url, model: Deno.env.get('SPARK_MODEL') ?? 'qwen3.8:27b', headers };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ ok: false, error: 'bad_request' }, 405);
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return json({ ok: false, error: 'too_big' }, 413);

  const auth = req.headers.get('authorization') ?? '';
  const token = auth.replace(/^Bearer\s+/i, '');
  if (!token) return json({ ok: false, error: 'not_signed_in' }, 401);

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false },
  });
  const { data: who, error: whoErr } = await supabase.auth.getUser(token);
  if (whoErr || !who.user) return json({ ok: false, error: 'not_signed_in' }, 401);
  if (tooMany(who.user.id)) return json({ ok: false, error: 'slow_down' }, 429);

  let body: {
    organization_id?: unknown;
    item_ids?: unknown;
    sentence?: unknown;
    image_base64?: unknown;
    mode?: unknown; // photos: 'one' (the main item, and what else is visible) or 'all' (every kind of item)
    today?: unknown; // the volunteer's own date, YYYY-MM-DD, so "March 2028" or "in two weeks" mean the right day
    seen_item_ids?: unknown; // items a photo already showed, so "twelve of these" can be understood
    warm?: unknown; // true: only load the model
    purpose?: unknown; // 'give' when giving items out; anything else means receiving a donation
  };
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: 'bad_request' }, 400);
  }
  // "Get ready": loads the model so the first real request is quick. Needs no item list. The app does not wait for it.
  if (body.warm === true) {
    const warmCfg = sparkConfig();
    if (!warmCfg) return json({ ok: false, error: 'unavailable' });
    await warmUp(warmCfg);
    return json({ ok: true, kind: 'warm' });
  }
  const org = body.organization_id;
  const ids = Array.isArray(body.item_ids) ? body.item_ids.filter((x): x is string => typeof x === 'string' && UUID.test(x)).slice(0, MAX_ITEMS) : [];
  const sentence = typeof body.sentence === 'string' ? body.sentence : null;
  const image = typeof body.image_base64 === 'string' ? body.image_base64 : null;
  if (typeof org !== 'string' || !UUID.test(org) || ids.length === 0 || (sentence === null) === (image === null)) {
    return json({ ok: false, error: 'bad_request' }, 400);
  }

  const cfg = sparkConfig();
  if (!cfg) return json({ ok: false, error: 'unavailable' });

  // The item list, read with the caller's own permissions
  const [itemsRes, catsRes] = await Promise.all([
    supabase.from('items').select('id,name,unit,attributes,category_id').eq('organization_id', org).in('id', ids),
    supabase.from('categories').select('id,name').eq('organization_id', org),
  ]);
  if (itemsRes.error || catsRes.error) return json({ ok: false, error: 'unavailable' });
  const cats = new Map((catsRes.data ?? []).map((c: { id: string; name: string }) => [c.id, c.name]));
  const items: CatalogItem[] = (itemsRes.data ?? []).map(
    (i: { id: string; name: string; unit: string; attributes: Record<string, string> | null; category_id: string }) => ({
      id: i.id,
      name: i.name,
      variant: Object.values(i.attributes ?? {}).filter(Boolean).join(', ') || undefined,
      category: cats.get(i.category_id),
      unit: i.unit,
    }),
  );
  if (items.length === 0) return json({ ok: false, error: 'bad_request' }, 400);

  const started = Date.now();
  try {
    if (sentence !== null) {
      const today = typeof body.today === 'string' ? body.today : undefined;
      const seenIds = new Set(Array.isArray(body.seen_item_ids) ? body.seen_item_ids.filter((x): x is string => typeof x === 'string' && UUID.test(x)).slice(0, 10) : []);
      const seen = (itemsRes.data ?? []).filter((i: { id: string }) => seenIds.has(i.id)).map((i: { name: string }) => i.name);
      const lines = await suggestFromText(cfg, items, sentence, { today, seen, purpose: body.purpose === 'give' ? 'give' : 'receive' });
      return json({ ok: true, kind: 'text', model: cfg.model, ms: Date.now() - started, lines });
    }
    const result = await suggestFromPhoto(cfg, items, image!, body.mode === 'all' ? 'all' : 'one');
    return json({ ok: true, kind: 'photo', model: cfg.model, ms: Date.now() - started, result });
  } catch (e) {
    const kind = e instanceof SuggestError ? e.kind : 'unavailable';
    // The detail (which can name the Spark's address) stays in the function's own log
    console.error('suggest-entry failed', kind, e instanceof Error ? e.message : e);
    return json({ ok: false, error: kind });
  }
});
