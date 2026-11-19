import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { rpc } from '../lib/post';
import { fmtQty, isWeightUnit } from '../lib/stock';

function toPounds(qty: number, unit: string): number {
  const u = unit.trim().toLowerCase().replace(/\.$/, '');
  if (/^(kg|kgs|kilo|kilos|kilogram|kilograms)$/.test(u)) return qty * 2.20462;
  if (/^(g|gram|grams)$/.test(u)) return qty * 0.00220462;
  if (/^(oz|ounce|ounces)$/.test(u)) return qty * 0.0625;
  return qty;
}

// How's it going: pictures of what came in, went out and is on hand. Only things counted one by one (cans, packs,
// pieces) are drawn in count mode, because weights and counts cannot share one axis; weight mode draws pounds.
// Every picture is a card. In Edit mode cards can be dragged (the others move out of the way as you go), made wider
// or narrower with the corner grip, hidden, or brought back. The arrangement is remembered on this device.

interface TrendItem { id: string; name: string; category_id: string | null; unit: string; piece_weight: number | null; piece_weight_unit: string | null }

const IN = '#2e8b57'; // green, the same "in" as the rest of the app
const OUT = '#2f6fb5'; // blue, given out (not red: red means running out)
// One colour per category, assigned by the category's place in the list so a category keeps its colour in every picture
// Green and blue are kept for received and given out, so they are not used here (checked to stay apart for colour-blind readers)
const CAT = ['#c0503a', '#8a5fb0', '#b7791f', '#c75c9d', '#00897b'];
const ONE = '#b7791f'; // the single On hand line
const OTHER = '#7d8478';
const SIZES = [2, 3, 4, 6]; // how many of the 6 columns a card can take: a third, half, two thirds, the full width
const DEFAULT_SIZE = 3;
const W = 480;
const H = 220;
const L = 40;
const R = 12;
const T = 14;
const B = 26;
const ROW = 8; // the page is laid out on an 8px grid so cards of any height pack together without gaps
const GAP = 14;

type Bucket = 'week' | 'month';
const startOfWeek = (t: number) => {
  const d = new Date(t);
  const back = (d.getDay() + 6) % 7; // Monday
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back).getTime();
};
const startOfMonth = (t: number) => {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
};
const nextBucket = (t: number, b: Bucket) =>
  b === 'week'
    ? new Date(new Date(t).getFullYear(), new Date(t).getMonth(), new Date(t).getDate() + 7).getTime()
    : new Date(new Date(t).getFullYear(), new Date(t).getMonth() + 1, 1).getTime();
const bucketOf = (t: number, b: Bucket) => (b === 'week' ? startOfWeek(t) : startOfMonth(t));
const labelOf = (t: number, b: Bucket) =>
  b === 'week'
    ? new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    : new Date(t).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
const wordsOf = (t: number, b: Bucket) => (b === 'week' ? `Week of ${labelOf(t, b)}` : labelOf(t, b));

// A tidy top for an axis: 10, 20, 50, 100, 200, 500...
function niceMax(v: number) {
  if (v <= 0) return 10;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 5, 10]) if (v <= m * p) return m * p;
  return 10 * p;
}

// Evenly spaced labels along the bottom, never more than about five
function tickIdx(n: number) {
  if (n <= 5) return Array.from({ length: n }, (_, i) => i);
  const step = Math.ceil((n - 1) / 4);
  const out: number[] = [];
  for (let i = 0; i < n; i += step) out.push(i);
  return out;
}

function Frame(props: { title: string; badge?: string; children: React.ReactNode; read?: React.ReactNode; editing?: boolean; onHide?: () => void }) {
  return (
    <div className={`tr-card${props.editing ? ' editing' : ''}`}>
      <div className="tr-card-head">
        <h3>
          {props.title}
          {props.badge && <span className="tr-badge">{props.badge}</span>}
        </h3>
        {props.editing && props.onHide && (
          <button className="tr-hide" onClick={props.onHide} aria-label={`Hide ${props.title}`}>
            Hide
          </button>
        )}
      </div>
      {props.children}
      {props.read !== undefined && (
        <p className="tr-read" aria-live="polite">
          {props.read}
        </p>
      )}
    </div>
  );
}

interface TrendData {
  bucket: Bucket;
  first: string | null;
  flow: { d: string; item_id: string; kind: string; unit: string; q: number }[];
  moves: { d: string; item_id: string; unit: string; q: number }[];
  before: { item_id: string; unit: string; q: number }[];
  days: { wd: number; kind: string; n: number }[];
  givers?: { party_id: string; cat: string | null; n: number }[];
  worth?: { d: string; cat: string | null; item_id: string | null; cur: string; amt: number; n: number; valued: number }[];
}
// "2026-11-09" from the database is a local calendar date: turn it into local midnight
const localDay = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
};
const money = (v: number, cur: string) => `${cur === 'CAD' || cur === 'USD' || cur === '' ? '$' : cur + ' '}${Math.round(v).toLocaleString()}`;

const NAMES: Record<string, string> = {
  hand: 'On hand',
  flow: 'In and out',
  worth: 'Estimated worth received',
  top: 'Given out most',
  least: 'Given out least',
  cats: 'Given out by category',
  days: 'An average week',
  givers: 'Who gave the most',
};
const DEFAULT_ORDER = ['hand', 'flow', 'top', 'worth', 'cats', 'givers', 'least', 'days'];

function readList(key: string): string[] {
  try {
    const v = JSON.parse(window.localStorage.getItem(key) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
function readSizes(key: string): Record<string, number> {
  try {
    const v = JSON.parse(window.localStorage.getItem(key) ?? '{}');
    const out: Record<string, number> = {};
    if (v && typeof v === 'object') for (const [k, n] of Object.entries(v)) if (SIZES.includes(n as number)) out[k] = n as number;
    return out;
  } catch {
    return {};
  }
}
function writeList(key: string, v: string[] | Record<string, number>) {
  try {
    window.localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* the choice just is not remembered */
  }
}

export function Trends(props: {
  orgId: string;
  items: TrendItem[];
  categories: { id: string; name: string }[];
  needle: string;
  start: Date | null;
  // True for staff when the Value feature is on: shows the estimated worth picture
  worthOn?: boolean;
  // Only given to staff: the names of donors, for the Who gave the most picture
  parties?: { id: string; name: string }[];
  // Words for the period chosen at the top of the page, for example "this month"
  periodLabel: string;
  // Changes when the stock changes, so the totals reload quietly behind the page
  refreshKey?: string;
}) {
  const { orgId, items, categories, needle, start, worthOn, parties, periodLabel, refreshKey } = props;
  const [cat, setCat] = useState('');
  // A pantry that weighs everything sees pounds from the start; one that counts sees counts
  const weighed = items.filter((i) => isWeightUnit(i.unit) || (i.piece_weight && i.piece_weight_unit)).length;
  const counted = items.filter((i) => !isWeightUnit(i.unit)).length;
  const [mode, setMode] = useState<'count' | 'weight'>(weighed > counted ? 'weight' : 'count');
  const [split, setSplit] = useState(false);
  const [data, setData] = useState<TrendData | null>(null);
  const [hoverA, setHoverA] = useState<number | null>(null);
  const [hoverK, setHoverK] = useState<number | null>(null);
  const [hoverB, setHoverB] = useState<number | null>(null);
  const [hoverW, setHoverW] = useState<number | null>(null);

  // ---- Arrangement: hidden pictures, their order, which are wide. Remembered per organization on this device.
  const hiddenKey = `ss.trends.hidden.${orgId}`;
  const orderKey = `ss.trends.order.${orgId}`;
  const sizeKey = `ss.trends.size.${orgId}`;
  const [editing, setEditing] = useState(false);
  const [hidden, setHidden] = useState<string[]>(() => readList(hiddenKey));
  const [order, setOrder] = useState<string[]>(() => readList(orderKey));
  const [sizes, setSizes] = useState<Record<string, number>>(() => readSizes(sizeKey));
  const [dragId, setDragId] = useState<string | null>(null);
  const [spans, setSpans] = useState<Record<string, number>>({});
  const saveHidden = (h: string[]) => {
    setHidden(h);
    writeList(hiddenKey, h);
  };
  const saveOrder = (o: string[]) => {
    setOrder(o);
    writeList(orderKey, o);
  };
  const saveSizes = (s: Record<string, number>) => {
    setSizes(s);
    writeList(sizeKey, s);
  };
  const sizeOf = (id: string) => sizes[id] ?? DEFAULT_SIZE;

  // The database adds everything up; only totals per week or month and item come back, however long the history is
  const startMs = start ? start.getTime() : null;
  useEffect(() => {
    setData(null); // a different period: show the loading placeholder
  }, [orgId, startMs]);
  useEffect(() => {
    let live = true;
    rpc<TrendData>('trend_data', {
      org: orgId,
      since: startMs === null ? null : new Date(startMs).toISOString(),
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    })
      .then((d) => live && setData(d))
      .catch(() => live && setData({ bucket: 'week', first: null, flow: [], moves: [], before: [], days: [] }));
    return () => {
      live = false;
    };
  }, [orgId, startMs, refreshKey]);

  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const catIndex = useMemo(() => new Map(categories.map((c, i) => [c.id, i])), [categories]);
  const catName = (id: string | null) => categories.find((c) => c.id === id)?.name ?? 'Other';
  const catColor = (id: string | null) => {
    const i = id ? catIndex.get(id) : undefined;
    return i !== undefined && i < CAT.length ? CAT[i] : OTHER;
  };
  // Count mode draws things counted one by one. Weight mode draws everything in pounds: things sold by weight, and
  // things counted by the piece when one piece's weight is known. The factor turns a quantity into what is drawn.
  const factor = (itemId: string | null, unit: string | null): number | null => {
    if (!itemId || !unit) return null;
    const it = itemById.get(itemId);
    if (!it) return null;
    if (cat && it.category_id !== cat) return null;
    if (needle !== '' && !it.name.toLowerCase().includes(needle)) return null;
    if (mode === 'count') return isWeightUnit(unit) ? null : 1;
    if (isWeightUnit(unit)) return toPounds(1, unit);
    if (it.piece_weight && it.piece_weight_unit && isWeightUnit(it.piece_weight_unit)) return toPounds(it.piece_weight, it.piece_weight_unit);
    return null;
  };
  const lbs = (v: number) => fmtQty(v) + (mode === 'weight' ? ' lb' : '');

  // The span drawn: from the chosen start (or the first thing that happened) until now
  const range = useMemo(() => {
    const bucket: Bucket = data?.bucket ?? 'week';
    const keys: number[] = [];
    if (data?.first) for (let t = bucketOf(localDay(data.first), bucket); t <= Date.now(); t = nextBucket(t, bucket)) keys.push(t);
    return { bucket, keys };
  }, [data]);
  const { bucket, keys } = range;
  const n = keys.length;

  // ---- 1. On hand over time
  const hand = useMemo(() => {
    if (!data) return null;
    const idx = new Map(keys.map((k, i) => [k, i]));
    const perCat = new Map<string, number[]>(); // category id (or 'other') -> change per bucket
    const before = new Map<string, number>();
    const slot = (cid: string | null) => {
      const i = cid ? catIndex.get(cid) : undefined;
      return cid && i !== undefined && i < CAT.length ? cid : 'other';
    };
    for (const m of data.before) {
      const f = factor(m.item_id, m.unit);
      if (f === null) continue;
      const k = slot(itemById.get(m.item_id)?.category_id ?? null);
      before.set(k, (before.get(k) ?? 0) + m.q * f);
    }
    for (const m of data.moves) {
      const f = factor(m.item_id, m.unit);
      if (f === null) continue;
      const i = idx.get(bucketOf(localDay(m.d), bucket));
      if (i === undefined) continue;
      const k = slot(itemById.get(m.item_id)?.category_id ?? null);
      const arr = perCat.get(k) ?? new Array(keys.length).fill(0);
      arr[i] += m.q * f;
      perCat.set(k, arr);
    }
    const ids = new Set([...perCat.keys(), ...before.keys()]);
    const lines = [...ids].map((k) => {
      let run = before.get(k) ?? 0;
      const d = perCat.get(k) ?? new Array(keys.length).fill(0);
      const values = d.map((x) => Math.max((run += x), 0));
      return { id: k, name: k === 'other' ? 'Other' : catName(k), color: k === 'other' ? OTHER : catColor(k), values };
    });
    lines.sort((a, b) => (catIndex.get(a.id) ?? 99) - (catIndex.get(b.id) ?? 99));
    const total = keys.map((_, i) => lines.reduce((s, l) => s + l.values[i], 0));
    return { total, split: lines };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, keys, bucket, cat, needle, itemById, mode, catIndex]);

  // ---- 2. In and out
  const flow = useMemo(() => {
    const idx = new Map(keys.map((k, i) => [k, i]));
    const inn = new Array(keys.length).fill(0);
    const out = new Array(keys.length).fill(0);
    for (const r of data?.flow ?? []) {
      const f = factor(r.item_id, r.unit);
      if (f === null) continue;
      const i = idx.get(bucketOf(localDay(r.d), bucket));
      if (i === undefined) continue;
      if (r.kind === 'receive') inn[i] += r.q * f;
      else out[i] += r.q * f;
    }
    return { inn, out };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, keys, bucket, cat, needle, itemById, mode]);

  // ---- 3. Given out most
  const top = useMemo(() => {
    const map = new Map<string, { name: string; unit: string; qty: number }>();
    for (const r of data?.flow ?? []) {
      if (r.kind !== 'give') continue;
      const f = factor(r.item_id, r.unit);
      if (f === null) continue;
      const name = itemById.get(r.item_id)?.name ?? 'Items';
      const u = mode === 'weight' ? 'lb' : r.unit;
      const key = `${name}|${u}`;
      const c = map.get(key) ?? { name, unit: u, qty: 0 };
      c.qty += r.q * f;
      map.set(key, c);
    }
    return [...map.values()].sort((a, b) => b.qty - a.qty).slice(0, 6);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, cat, needle, itemById, mode]);

  // ---- 4. Still on the shelf, given out least (items with stock, fewest given out in this period)
  const least = useMemo(() => {
    if (!data) return [] as { name: string; unit: string; onHand: number; out: number }[];
    const bal = new Map<string, number>();
    for (const m of [...data.before, ...data.moves]) {
      const f = factor(m.item_id, m.unit);
      if (f === null) continue;
      bal.set(m.item_id, (bal.get(m.item_id) ?? 0) + m.q * f);
    }
    const map = new Map<string, { name: string; unit: string; onHand: number; out: number }>();
    for (const [id, b] of bal) {
      const it = itemById.get(id);
      if (!it || b <= 0) continue;
      const u = mode === 'weight' ? 'lb' : it.unit;
      const key = `${it.name}|${u}`;
      const c = map.get(key) ?? { name: it.name, unit: u, onHand: 0, out: 0 };
      c.onHand += b;
      map.set(key, c);
    }
    for (const r of data.flow) {
      if (r.kind !== 'give') continue;
      const f = factor(r.item_id, r.unit);
      if (f === null) continue;
      const it = itemById.get(r.item_id);
      const c = it ? map.get(`${it.name}|${mode === 'weight' ? 'lb' : it.unit}`) : undefined;
      if (c) c.out += r.q * f;
    }
    return [...map.values()].sort((a, b) => a.out - b.out || b.onHand - a.onHand).slice(0, 6);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, cat, needle, itemById, mode]);

  // ---- 5. Busiest days of the week: a typical Monday, Tuesday and so on (any unit)
  const days = useMemo(() => {
    const inn = new Array(7).fill(0);
    const out = new Array(7).fill(0);
    for (const r of data?.days ?? []) {
      if (r.wd < 1 || r.wd > 7) continue;
      if (r.kind === 'receive') inn[r.wd - 1] += Number(r.n);
      else out[r.wd - 1] += Number(r.n);
    }
    // The total divided by how many of that weekday the period had
    const occ = new Array(7).fill(0);
    if (data?.first) {
      const d0 = new Date(localDay(data.first));
      const today = new Date();
      for (let d = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate()); d <= today; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
        occ[(d.getDay() + 6) % 7]++;
      }
    }
    const avg = (v: number[]) => v.map((x, i) => Math.round((x / Math.max(occ[i], 1)) * 10) / 10);
    return { inn: avg(inn), out: avg(out) };
  }, [data]);

  // ---- 6. Given out by category
  const byCat = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of data?.flow ?? []) {
      if (r.kind !== 'give') continue;
      const f = factor(r.item_id, r.unit);
      if (f === null) continue;
      const c = catName(itemById.get(r.item_id)?.category_id ?? null);
      map.set(c, (map.get(c) ?? 0) + r.q * f);
    }
    return [...map.entries()].map(([name, qty]) => ({ name, qty })).sort((a, b) => b.qty - a.qty).slice(0, 6);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, cat, needle, itemById, mode]);

  // ---- 7. Who gave the most gifts (staff only)
  const giverRows = useMemo(() => {
    const nm = new Map((parties ?? []).map((p) => [p.id, p.name]));
    // With a category chosen, only the gifts that included that category are counted
    return (data?.givers ?? [])
      .filter((g) => (cat ? g.cat === cat : g.cat === null))
      .map((g) => ({ name: nm.get(g.party_id) ?? 'Someone', n: Number(g.n) }))
      .sort((a, b) => b.n - a.n)
      .slice(0, 6);
  }, [data, parties, cat]);

  // ---- 8. Estimated worth received (staff only): month by month, split by category
  const worth = useMemo(() => {
    // Follows the category chosen above, and the item search
    const rows = (data?.worth ?? []).filter((r) => {
      // Only the items this screen was given count (with a program chosen, that program's items)
      if (r.item_id && !itemById.has(r.item_id)) return false;
      if (cat && r.cat !== cat) return false;
      if (needle !== '') {
        const it = r.item_id ? itemById.get(r.item_id) : undefined;
        if (!it || !it.name.toLowerCase().includes(needle)) return false;
      }
      return true;
    });
    if (rows.length === 0) return null;
    const byCur = new Map<string, number>();
    for (const r of rows) byCur.set(r.cur, (byCur.get(r.cur) ?? 0) + Number(r.amt));
    const cur = [...byCur.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'CAD';
    const monthSet = new Set<number>();
    for (const r of rows) monthSet.add(localDay(r.d));
    const months = [...monthSet].sort((a, b) => a - b);
    // fill any month with nothing so the bars are evenly spaced
    const all: number[] = [];
    if (months.length) for (let t = months[0]; t <= months[months.length - 1]; t = nextBucket(t, 'month')) all.push(t);
    const catIds = [...new Set(rows.map((r) => r.cat ?? 'none'))];
    const slotOf = (id: string) => (id !== 'none' && (catIndex.get(id) ?? 99) < CAT.length ? id : 'other');
    const slots = [...new Set(catIds.map(slotOf))].sort((a, b) => (catIndex.get(a) ?? 99) - (catIndex.get(b) ?? 99));
    const grid = all.map((m) => {
      const parts: Record<string, number> = {};
      for (const r of rows) if (r.cur === cur && localDay(r.d) === m) parts[slotOf(r.cat ?? 'none')] = (parts[slotOf(r.cat ?? 'none')] ?? 0) + Number(r.amt);
      return { m, parts, total: Object.values(parts).reduce((a, b) => a + b, 0) };
    });
    const totalAll = grid.reduce((s, g) => s + g.total, 0);
    const valued = rows.reduce((s, r) => s + Number(r.valued), 0);
    const lines = rows.reduce((s, r) => s + Number(r.n), 0);
    const perSlot = slots
      .map((k) => ({ k, name: k === 'other' ? 'Other' : catName(k), color: k === 'other' ? OTHER : catColor(k), total: grid.reduce((s, g) => s + (g.parts[k] ?? 0), 0) }))
      .sort((a, b) => b.total - a.total);
    return { cur, grid, slots, totalAll, valued, lines, perSlot };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, catIndex, cat, needle, itemById]);

  // ---- Things that have data but are not drawn because of the chosen way of measuring
  const notDrawn = useMemo(() => {
    const seen = new Set<string>();
    for (const r of [...(data?.flow ?? []), ...(data?.moves ?? [])]) {
      const it = itemById.get(r.item_id);
      if (!it || (cat && it.category_id !== cat) || (needle !== '' && !it.name.toLowerCase().includes(needle))) continue;
      if (factor(r.item_id, r.unit) === null) seen.add(it.name);
    }
    return seen.size;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, cat, needle, itemById, mode]);

  const filterWords = [cat ? categories.find((c) => c.id === cat)?.name : '', needle ? `“${needle}”` : ''].filter(Boolean).join(', ');
  const noData = n === 0;
  const loading = data === null;

  // ---- drawing helpers
  const slotW = (W - L - R) / Math.max(n, 1);
  const x = (i: number) => L + (n <= 1 ? (W - L - R) / 2 : ((W - L - R) * i) / (n - 1));
  const xs = (i: number) => L + slotW * i + slotW / 2; // bar centres
  const near = (clientX: number, el: SVGSVGElement, centres: (i: number) => number) => {
    const r = el.getBoundingClientRect();
    const px = ((clientX - r.left) / r.width) * W;
    let best = 0;
    for (let i = 0; i < n; i++) if (Math.abs(centres(i) - px) < Math.abs(centres(best) - px)) best = i;
    return best;
  };

  // line chart scales
  const lineSeries = hand ? (split ? hand.split : [{ id: 'all', name: 'On hand', color: ONE, values: hand.total }]) : [];
  const lineMax = niceMax(Math.max(0, ...lineSeries.flatMap((s) => s.values)));
  const ly = (v: number) => T + (H - T - B) * (1 - v / lineMax);

  // in/out scales
  const maxIn = niceMax(Math.max(0, ...flow.inn));
  const maxOut = niceMax(Math.max(0, ...flow.out));
  const mid = T + ((H - B - T) * maxIn) / (maxIn + maxOut);
  const fy = (v: number) => (v >= 0 ? mid - ((mid - T) * v) / maxIn : mid + ((H - B - mid) * -v) / maxOut);
  const bw = Math.min(slotW * 0.7, 18);

  const handRead = (i: number | null, k: number | null): React.ReactNode => {
    if (!hand) return '';
    const j = i ?? n - 1;
    const when = i === null ? 'Now' : wordsOf(keys[j], bucket);
    if (!split) return `${when}: ${lbs(hand.total[j])} on hand`;
    if (i !== null && k !== null && hand.split[k]) return `${when}: ${hand.split[k].name} ${lbs(hand.split[k].values[j])}`;
    return (
      <>
        {when}:{' '}
        {hand.split.map((s) => (
          <span key={s.id} className="tr-key">
            <i style={{ background: s.color }} /> {s.name} {lbs(s.values[j])}
          </span>
        ))}
      </>
    );
  };
  const handLabel = () => {
    if (!hand) return '';
    const j = n - 1;
    return split ? `Now: ${hand.split.map((s) => `${s.name} ${lbs(s.values[j])}`).join(', ')}` : `Now: ${lbs(hand.total[j])} on hand`;
  };
  const flowRead = (i: number | null) =>
    i === null
      ? `Whole period: ${lbs(flow.inn.reduce((a, b) => a + b, 0))} received, ${lbs(flow.out.reduce((a, b) => a + b, 0))} given out`
      : `${wordsOf(keys[i], bucket)}: ${lbs(flow.inn[i])} received, ${lbs(flow.out[i])} given out`;

  // ---- Widgets
  const available = DEFAULT_ORDER.filter((id) => (id === 'worth' ? !!worthOn : id === 'givers' ? !!parties : true));
  const orderedIds = () => {
    const mine = order.filter((id) => available.includes(id));
    return [...mine, ...available.filter((id) => !mine.includes(id))];
  };
  const shownIds = orderedIds().filter((id) => !hidden.includes(id));
  const hiddenIds = available.filter((id) => hidden.includes(id));
  const hide = (id: string) => saveHidden([...hidden, id]);
  const show = (id: string) => saveHidden(hidden.filter((h) => h !== id));

  const frame = (id: string, _sub: string | undefined, read: React.ReactNode, body: React.ReactNode) => (
    <Frame title={NAMES[id]} badge={id === 'worth' || id === 'givers' ? 'Staff only' : undefined} read={read} editing={editing} onHide={() => hide(id)}>
      {loading ? <div className="tr-skel" aria-label="Loading" role="status" /> : body}
    </Frame>
  );
  const none = (text: string) => <p className="sub">{text}</p>;
  const rank = (rows: { key: string; name: string; value: number; label: React.ReactNode; color?: string }[]) => (
    <ul className="tr-rank">
      {rows.map((t) => (
        <li key={t.key}>
          <span className="tr-rank-name">{t.name}</span>
          <span className="tr-rank-bar" aria-hidden="true">
            <i className={t.color ?? ''} style={{ width: `${Math.max(3, (t.value / Math.max(...rows.map((r) => r.value), 1)) * 100)}%` }} />
          </span>
          <span>{t.label}</span>
        </li>
      ))}
    </ul>
  );

  const widget = (id: string): React.ReactNode => {
    switch (id) {
      case 'hand': {
        const hs = hoverA !== null && hoverK !== null ? lineSeries[hoverK] : null;
        const tipX = hoverA !== null ? x(hoverA) : 0;
        const tipRight = tipX > W * 0.62;
        return frame(id, `At the end of each ${bucket}`, noData || !hand ? '' : hoverA === null ? handLabel() : handRead(hoverA, null), (
          noData || !hand || hand.total.every((v) => v === 0) ? (
            none('Nothing on hand yet for this selection.')
          ) : (
            <>
              <div className="chips tr-inline" role="group" aria-label="How to draw what is on hand">
                <button className="chip" aria-pressed={!split} onClick={() => setSplit(false)}>One line</button>
                <button className="chip" aria-pressed={split} onClick={() => setSplit(true)} disabled={!!cat} title={cat ? 'Choose All categories to compare them' : undefined}>By category</button>
              </div>
              <svg
                viewBox={`0 0 ${W} ${H}`}
                className="tr-svg tr-live"
                role="img"
                aria-label={`Line of how much is on hand, ${bucket} by ${bucket}. ${handLabel()}`}
                onMouseMove={(e) => {
                  const el = e.currentTarget;
                  const i = near(e.clientX, el, x);
                  setHoverA(i);
                  if (split) {
                    // the line closest to the pointer
                    const r = el.getBoundingClientRect();
                    const py = ((e.clientY - r.top) / r.height) * H;
                    let best = 0;
                    lineSeries.forEach((s, k) => {
                      if (Math.abs(ly(s.values[i]) - py) < Math.abs(ly(lineSeries[best].values[i]) - py)) best = k;
                    });
                    setHoverK(best);
                  } else setHoverK(0);
                }}
                onMouseLeave={() => {
                  setHoverA(null);
                  setHoverK(null);
                }}
              >
                {hoverA !== null && <rect x={x(hoverA) - slotW / 2} y={T} width={slotW} height={H - T - B} className="tr-hover" />}
                {[0, 0.5, 1].map((f) => (
                  <g key={f}>
                    <line x1={L} x2={W - R} y1={ly(lineMax * f)} y2={ly(lineMax * f)} className="tr-grid-line" />
                    <text x={L - 6} y={ly(lineMax * f) + 4} textAnchor="end" className="tr-tick">{fmtQty(lineMax * f)}</text>
                  </g>
                ))}
                {tickIdx(n).map((i) => (
                  <text key={i} x={x(i)} y={H - 8} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'} className="tr-tick">{labelOf(keys[i], bucket)}</text>
                ))}
                {!split && n > 1 && (
                  <path d={`M ${x(0)} ${ly(0)} ${lineSeries[0].values.map((v, i) => `L ${x(i)} ${ly(v)}`).join(' ')} L ${x(n - 1)} ${ly(0)} Z`} fill={ONE} opacity={0.14} />
                )}
                {lineSeries.map((s, k) => (
                  <polyline
                    key={s.id}
                    points={s.values.map((v, i) => `${x(i)},${ly(v)}`).join(' ')}
                    fill="none"
                    stroke={s.color}
                    strokeWidth={hs && k === hoverK ? 3.2 : 2}
                    opacity={split && hs && k !== hoverK ? 0.28 : 1}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                ))}
                {hoverA !== null && <line x1={x(hoverA)} x2={x(hoverA)} y1={T} y2={H - B} className="tr-cross" />}
                {lineSeries.map((s, k) => {
                  const show = hoverA === null ? true : !split || k === hoverK;
                  const i = hoverA ?? n - 1;
                  return show ? <circle key={s.id} cx={x(i)} cy={ly(s.values[i])} r={hoverA !== null ? 4.5 : 3.5} fill={s.color} className="tr-dot" /> : null;
                })}
                {hs && hoverA !== null && (
                  <g pointerEvents="none">
                    <text x={tipX + (tipRight ? -10 : 10)} y={Math.max(T + 10, ly(hs.values[hoverA]) - 10)} textAnchor={tipRight ? 'end' : 'start'} className="tr-tip">
                      {split ? `${hs.name} · ${lbs(hs.values[hoverA])}` : lbs(hs.values[hoverA])}
                    </text>
                  </g>
                )}
              </svg>
            </>
          )
        ));
      }
      case 'flow':
        return frame(id, `What came in (up) and went out (down) each ${bucket}`, noData ? '' : flowRead(hoverB), (
          noData || (flow.inn.every((v) => v === 0) && flow.out.every((v) => v === 0)) ? (
            none('Nothing received or given out in this period.')
          ) : (
            <>
              <div className="tr-legend" aria-hidden="true">
                <span><i style={{ background: IN }} /> Received</span>
                <span><i style={{ background: OUT }} /> Given out</span>
              </div>
              <svg
                viewBox={`0 0 ${W} ${H}`}
                className="tr-svg tr-live"
                role="img"
                aria-label={`Bars of what was received and given out, ${bucket} by ${bucket}. ${flowRead(null)}`}
                onMouseMove={(e) => setHoverB(near(e.clientX, e.currentTarget, xs))}
                onMouseLeave={() => setHoverB(null)}
              >
                <line x1={L} x2={W - R} y1={fy(maxIn)} y2={fy(maxIn)} className="tr-grid-line" />
                <line x1={L} x2={W - R} y1={fy(-maxOut)} y2={fy(-maxOut)} className="tr-grid-line" />
                <text x={L - 6} y={fy(maxIn) + 4} textAnchor="end" className="tr-tick">{fmtQty(maxIn)}</text>
                <text x={L - 6} y={fy(-maxOut) + 4} textAnchor="end" className="tr-tick">{fmtQty(maxOut)}</text>
                {hoverB !== null && <rect x={xs(hoverB) - slotW / 2} y={T} width={slotW} height={H - T - B} className="tr-hover" />}
                {keys.map((k, i) => (
                  <g key={k}>
                    {flow.inn[i] > 0 && <rect x={xs(i) - bw / 2} y={fy(flow.inn[i])} width={bw} height={Math.max(1, mid - fy(flow.inn[i]))} rx={3} fill={IN} />}
                    {flow.out[i] > 0 && <rect x={xs(i) - bw / 2} y={mid + 1} width={bw} height={Math.max(1, fy(-flow.out[i]) - mid)} rx={3} fill={OUT} />}
                  </g>
                ))}
                <line x1={L} x2={W - R} y1={mid} y2={mid} className="tr-zero" />
                {tickIdx(n).map((i) => (
                  <text key={i} x={xs(i)} y={H - 8} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'} className="tr-tick">{labelOf(keys[i], bucket)}</text>
                ))}
              </svg>
            </>
          )
        ));
      case 'worth': {
        const wk = worth;
        const hw = wk && hoverW !== null ? wk.grid[hoverW] : null;
        return frame(
          id,
          'Staff only. What the donations that came in were worth, as estimated when they were received',
          wk && hw
            ? `${labelOf(hw.m, 'month')}: ${money(hw.total, wk.cur)}${wk.perSlot.filter((p) => (hw.parts[p.k] ?? 0) > 0).map((p) => ` · ${p.name} ${money(hw.parts[p.k] ?? 0, wk.cur)}`).join('')}`
            : wk
              ? `Whole period: ${money(wk.totalAll, wk.cur)}`
              : '',
          !wk || wk.totalAll === 0 ? (
            none('No worth has been noted on donations in this period.')
          ) : (
            (() => {
              const wmax = niceMax(Math.max(0, ...wk.grid.map((g) => g.total)));
              const wn = wk.grid.length;
              const wslot = (W - L - R) / wn;
              const wy = (v: number) => T + (H - T - B) * (1 - v / wmax);
              const wbw = Math.min(wslot * 0.62, 44);
              const share = wk.lines ? Math.round((wk.valued / wk.lines) * 100) : 0;
              return (
                <>
                  <div className="tr-stats">
                    <div>
                      <b>{money(wk.totalAll, wk.cur)}</b>
                      <span>in total</span>
                    </div>
                    <div>
                      <b>{money(wk.totalAll / Math.max(wn, 1), wk.cur)}</b>
                      <span>a month, on average</span>
                    </div>
                    <div>
                      <b>{share}%</b>
                      <span>of items have a worth noted</span>
                    </div>
                  </div>
                  <svg
                    viewBox={`0 0 ${W} ${H}`}
                    className="tr-svg tr-live"
                    role="img"
                    aria-label={`Estimated worth received each month, split by category. ${wk.grid.map((g) => `${labelOf(g.m, 'month')}: ${money(g.total, wk.cur)}`).join('. ')}`}
                    onMouseMove={(e) => {
                      const r = e.currentTarget.getBoundingClientRect();
                      const px = ((e.clientX - r.left) / r.width) * W;
                      setHoverW(Math.min(wn - 1, Math.max(0, Math.floor((px - L) / wslot))));
                    }}
                    onMouseLeave={() => setHoverW(null)}
                  >
                    {[0, 0.5, 1].map((f) => (
                      <g key={f}>
                        <line x1={L} x2={W - R} y1={wy(wmax * f)} y2={wy(wmax * f)} className="tr-grid-line" />
                        <text x={L - 6} y={wy(wmax * f) + 4} textAnchor="end" className="tr-tick">{'$' + fmtQty(wmax * f)}</text>
                      </g>
                    ))}
                    {wk.grid.map((g, i) => {
                      let acc = 0;
                      return (
                        <g key={g.m}>
                          {hoverW === i && <rect x={L + wslot * i} y={T} width={wslot} height={H - T - B} className="tr-hover" />}
                          {wk.slots.map((k) => {
                            const v = g.parts[k] ?? 0;
                            if (v <= 0) return null;
                            const y0 = wy(acc + v);
                            const h = Math.max(0, wy(acc) - y0 - 1.5);
                            acc += v;
                            return <rect key={k} x={L + wslot * i + (wslot - wbw) / 2} y={y0} width={wbw} height={h} rx={2} fill={k === 'other' ? OTHER : catColor(k)} />;
                          })}
                          <text x={L + wslot * i + wslot / 2} y={H - 8} textAnchor="middle" className="tr-tick">{new Date(g.m).toLocaleDateString(undefined, { month: 'short' })}</text>
                        </g>
                      );
                    })}
                  </svg>
                  <ul className="tr-parts">
                    {wk.perSlot.map((p) => (
                      <li key={p.k}>
                        <i style={{ background: p.color }} />
                        <span>{p.name}</span>
                        <b>{money(p.total, wk.cur)}</b>
                        <small>{Math.round((p.total / Math.max(wk.totalAll, 1)) * 100)}%</small>
                      </li>
                    ))}
                  </ul>
                </>
              );
            })()
          ),
        );
      }
      case 'top':
        return frame(id, 'In this period', '', top.length === 0 ? none('Nothing given out in this period.') : rank(top.map((t) => ({ key: `${t.name}|${t.unit}`, name: t.name, value: t.qty, label: <><b>{fmtQty(t.qty)}</b><small>{t.unit}</small></> }))));
      case 'least':
        return frame(id, 'Things in stock that were given out least in this period', '', least.length === 0 ? none('Nothing in stock to compare.') : rank(least.map((t) => ({ key: `${t.name}|${t.unit}`, name: t.name, value: t.onHand, color: 'alt', label: <><b>{fmtQty(t.onHand)}</b>{t.out > 0 && <small>{fmtQty(t.out)} out</small>}</> }))));
      case 'cats':
        return frame(id, 'What kinds of things go out, in this period', '', byCat.length === 0 ? none('Nothing given out in this period.') : rank(byCat.map((c) => ({ key: c.name, name: c.name, value: c.qty, label: <b>{lbs(c.qty)}</b> }))));
      case 'days':
        return frame(id, `On a typical day of the week, how many donations came in and give-outs happened. Averaged over ${periodLabel}`, '', (
          days.inn.some((v) => v > 0) || days.out.some((v) => v > 0) ? (
            <>
              <ul className="tr-days">
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, i) => {
                  const mx = Math.max(0.1, ...days.inn, ...days.out);
                  return (
                    <li key={d} title={`${d}: ${days.inn[i]} donations and ${days.out[i]} give-outs`} tabIndex={0}>
                      <span className="tr-day-num" aria-hidden="true">{Math.round((days.inn[i] + days.out[i]) * 10) / 10}</span>
                      <span className="tr-day-bars" aria-hidden="true">
                        <i style={{ height: `${(days.inn[i] / mx) * 100}%`, background: IN }} />
                        <i style={{ height: `${(days.out[i] / mx) * 100}%`, background: OUT }} />
                      </span>
                      <span className="tr-day-name">{d}</span>
                      <span className="sr-only">{d}: {days.inn[i]} donations and {days.out[i]} give-outs</span>
                    </li>
                  );
                })}
              </ul>
              <div className="tr-legend" aria-hidden="true">
                <span><i style={{ background: IN }} /> Donations</span>
                <span><i style={{ background: OUT }} /> Give-outs</span>
              </div>
            </>
          ) : (
            none('Nothing received or given out in this period.')
          )
        ));
      case 'givers':
        return frame(id, 'Most gifts in this period. Staff only', '', giverRows.length === 0 ? none('No donors were noted in this period.') : rank(giverRows.map((g, i) => ({ key: `${g.name}${i}`, name: g.name, value: g.n, label: <b>{g.n}</b> }))));
      default:
        return null;
    }
  };

  // ---- Dragging a card: it follows the pointer and the others move out of the way as you go
  const gridRef = useRef<HTMLDivElement>(null);
  const cells = useRef(new Map<string, HTMLDivElement>());
  const drag = useRef<{ id: string; ox: number; oy: number } | null>(null);
  const pt = useRef({ x: 0, y: 0 });
  const prevPos = useRef(new Map<string, { x: number; y: number }>());

  const placeDragged = () => {
    const d = drag.current;
    const grid = gridRef.current;
    const el = d ? cells.current.get(d.id) : null;
    if (!d || !grid || !el) return;
    const gr = grid.getBoundingClientRect();
    el.style.transition = 'none';
    el.style.transform = `translate(${pt.current.x - gr.left - d.ox - el.offsetLeft}px, ${pt.current.y - gr.top - d.oy - el.offsetTop}px)`;
  };

  const layoutKey = `${shownIds.join()}|${JSON.stringify(sizes)}|${JSON.stringify(spans)}|${dragId}|${editing}|${loading}`;
  useLayoutEffect(() => {
    // Slide every other card from where it was to where it now is, so changes of order and size are easy to follow
    const next = new Map<string, { x: number; y: number }>();
    cells.current.forEach((el, id) => {
      const x0 = el.offsetLeft;
      const y0 = el.offsetTop;
      next.set(id, { x: x0, y: y0 });
      if (drag.current?.id === id) return;
      const p = prevPos.current.get(id);
      if (p && (p.x !== x0 || p.y !== y0)) {
        el.style.transition = 'none';
        el.style.transform = `translate(${p.x - x0}px, ${p.y - y0}px)`;
        requestAnimationFrame(() => {
          el.style.transition = 'transform 0.2s ease';
          el.style.transform = '';
        });
      }
    });
    prevPos.current = next;
    placeDragged();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutKey]);

  // Card heights are measured so the page packs cards in without gaps, whatever their size
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      setSpans((prev) => {
        let next = prev;
        for (const e of entries) {
          const id = (e.target.parentElement as HTMLElement | null)?.dataset.id;
          if (!id) continue;
          const s = Math.ceil((e.target.getBoundingClientRect().height + GAP) / ROW);
          if (prev[id] !== s) {
            if (next === prev) next = { ...prev };
            next[id] = s;
          }
        }
        return next;
      });
    });
    cells.current.forEach((el) => {
      if (el.firstElementChild) ro.observe(el.firstElementChild);
    });
    return () => ro.disconnect();
  }, [shownIds.join()]);

  const move = (id: string, dir: -1 | 1) => {
    const cur = orderedIds();
    const i = cur.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= cur.length) return;
    [cur[i], cur[j]] = [cur[j], cur[i]];
    saveOrder(cur);
  };
  // Sizes step through a third, a half, two thirds and the full width
  const sizesNow = useRef(sizes);
  sizesNow.current = sizes;
  const setSize = (id: string, span: number) => {
    if ((sizesNow.current[id] ?? DEFAULT_SIZE) === span) return;
    const next = { ...sizesNow.current };
    if (span === DEFAULT_SIZE) delete next[id];
    else next[id] = span;
    sizesNow.current = next;
    saveSizes(next);
  };
  const stepSize = (id: string, dir: -1 | 1) => {
    const i = SIZES.indexOf(sizesNow.current[id] ?? DEFAULT_SIZE);
    const j = Math.min(SIZES.length - 1, Math.max(0, i + dir));
    setSize(id, SIZES[j]);
  };

  const onCellDown = (e: React.PointerEvent<HTMLDivElement>, id: string) => {
    if (!editing || e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button, select, input, a, .tr-resize')) return;
    const el = cells.current.get(id);
    if (!el) return;
    const r = el.getBoundingClientRect();
    drag.current = { id, ox: e.clientX - r.left, oy: e.clientY - r.top };
    pt.current = { x: e.clientX, y: e.clientY };
    el.setPointerCapture(e.pointerId);
    setDragId(id);
  };
  const onCellMove = (e: React.PointerEvent<HTMLDivElement>, id: string) => {
    const d = drag.current;
    const grid = gridRef.current;
    if (!d || d.id !== id || !grid) return;
    pt.current = { x: e.clientX, y: e.clientY };
    placeDragged();
    // scroll the page when the card is held near its top or bottom edge
    if (e.clientY < 90) window.scrollBy(0, -14);
    else if (e.clientY > window.innerHeight - 90) window.scrollBy(0, 14);
    const el = cells.current.get(id);
    if (!el) return;
    const gr = grid.getBoundingClientRect();
    const cx = e.clientX - gr.left - d.ox + el.offsetWidth / 2;
    const cy = e.clientY - gr.top - d.oy + el.offsetHeight / 2;
    for (const other of shownIds) {
      if (other === id) continue;
      const oe = cells.current.get(other);
      if (!oe) continue;
      const l = oe.offsetLeft;
      const t = oe.offsetTop;
      const w = oe.offsetWidth;
      const h = oe.offsetHeight;
      if (cx > l + w * 0.25 && cx < l + w * 0.75 && cy > t + h * 0.25 && cy < t + h * 0.75) {
        const cur = orderedIds();
        const fi = cur.indexOf(id);
        const ti = cur.indexOf(other);
        cur.splice(fi, 1);
        cur.splice(ti, 0, id);
        saveOrder(cur);
        break;
      }
    }
  };
  const onCellUp = (id: string) => {
    if (drag.current?.id !== id) return;
    const el = cells.current.get(id);
    if (el) {
      el.style.transition = 'transform 0.18s ease';
      el.style.transform = '';
    }
    drag.current = null;
    setDragId(null);
  };
  const onResizeDown = (e: React.PointerEvent<HTMLElement>, id: string) => {
    e.stopPropagation();
    e.preventDefault();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    // The card's right edge follows the pointer, snapping to the nearest of the four widths
    const mv = (ev: PointerEvent) => {
      const grid = gridRef.current;
      const cell = cells.current.get(id);
      if (!grid || !cell) return;
      const gw = grid.getBoundingClientRect().width;
      const colW = (gw - 5 * GAP) / 6;
      const want = (ev.clientX - cell.getBoundingClientRect().left + GAP) / (colW + GAP);
      let best = SIZES[0];
      for (const s of SIZES) if (Math.abs(s - want) < Math.abs(best - want)) best = s;
      setSize(id, best);
    };
    const up = () => {
      target.removeEventListener('pointermove', mv);
      target.removeEventListener('pointerup', up);
    };
    target.addEventListener('pointermove', mv);
    target.addEventListener('pointerup', up);
  };

  const shownSet = shownIds.length > 0;
  const resized = Object.keys(sizes).length > 0;
  const rearranged = order.length > 0 || resized;

  return (
    <section className="card" aria-labelledby="h-trends">
      <div className="tr-head">
        <h2 id="h-trends">How’s it going</h2>
        <button className="tr-edit" aria-pressed={editing} onClick={() => setEditing((v) => !v)}>
          {editing ? 'Done' : 'Edit'}
        </button>
      </div>
      <p className="sub">
        {mode === 'weight'
          ? 'Everything in pounds: things sold by weight, and things counted by the piece when one piece’s weight is known.'
          : 'Things counted one by one (cans, packs, pieces).'}{' '}
        {filterWords ? `Showing: ${filterWords}.` : 'Showing everything.'}
      </p>
      <div className="tr-controls">
        {weighed > 0 && counted > 0 && (
          <div className="chips" role="group" aria-label="What to measure">
            <button className="chip" aria-pressed={mode === 'count'} onClick={() => setMode('count')}>By count</button>
            <button className="chip" aria-pressed={mode === 'weight'} onClick={() => setMode('weight')}>By weight</button>
          </div>
        )}
        <label htmlFor="tr-cat" className="sr-only">Category</label>
        <select id="tr-cat" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      {notDrawn > 0 && (
        <p className="tr-note">
          {notDrawn} {notDrawn === 1 ? 'item is' : 'items are'} not drawn here because {notDrawn === 1 ? 'it is' : 'they are'}{' '}
          {mode === 'count' ? 'measured by weight. Switch to “By weight” to include them.' : 'counted by the piece with no weight recorded. Add a weight per piece to include them.'}
        </p>
      )}

      {editing && (
        <div className="tr-tray" role="group" aria-label="Arranging the pictures">
          <span className="tr-sub">Drag a card to move it; the others make room. Drag its corner to choose its width.</span>
          {rearranged && (
            <>
              {resized && (
                <button className="chip" onClick={() => saveSizes({})}>
                  Reset sizes
                </button>
              )}
              {order.length > 0 && (
                <button className="chip" onClick={() => saveOrder([])}>
                  Reset order
                </button>
              )}
            </>
          )}
          {hiddenIds.length > 0 && <span className="tr-sub">Bring back:</span>}
          {hiddenIds.map((id) => (
            <button key={id} className="chip" onClick={() => show(id)}>
              + {NAMES[id]}
            </button>
          ))}
        </div>
      )}

      {!shownSet ? (
        <p className="sub" style={{ marginTop: 12 }}>All pictures are hidden. Press Edit to bring some back.</p>
      ) : (
        <div className={`tr-grid${editing ? ' arranging' : ''}`} ref={gridRef}>
          {shownIds.map((id) => (
            <div
              key={id}
              data-id={id}
              ref={(el) => {
                if (el) cells.current.set(id, el);
                else cells.current.delete(id);
              }}
              className={`tr-cell${dragId === id ? ' lifting' : ''}`}
              style={{ gridRowEnd: `span ${spans[id] ?? 36}`, gridColumn: `span ${sizeOf(id)}` }}
              tabIndex={editing ? 0 : undefined}
              aria-label={editing ? `${NAMES[id]}. Press an arrow key to move it, plus or minus to change its width.` : undefined}
              onPointerDown={(e) => onCellDown(e, id)}
              onPointerMove={(e) => onCellMove(e, id)}
              onPointerUp={() => onCellUp(id)}
              onPointerCancel={() => onCellUp(id)}
              onKeyDown={(e) => {
                if (!editing || e.target !== e.currentTarget) return;
                if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
                  e.preventDefault();
                  move(id, -1);
                } else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
                  e.preventDefault();
                  move(id, 1);
                } else if (e.key === '+' || e.key === '=') {
                  e.preventDefault();
                  stepSize(id, 1);
                } else if (e.key === '-') {
                  e.preventDefault();
                  stepSize(id, -1);
                }
              }}
            >
              {widget(id)}
              {editing && (
                <span
                  className="tr-resize"
                  title="Drag sideways to change the width. Double-click for the next size."
                  onPointerDown={(e) => onResizeDown(e, id)}
                  onDoubleClick={() => setSize(id, SIZES[(SIZES.indexOf(sizeOf(id)) + 1) % SIZES.length])}
                />
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
