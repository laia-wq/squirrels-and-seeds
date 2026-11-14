import { useEffect, useMemo, useState } from 'react';
import { rpc } from '../lib/post';
import { fmtQty, isWeightUnit } from '../lib/stock';

function toPounds(qty: number, unit: string): number {
  const u = unit.trim().toLowerCase().replace(/\.$/, '');
  if (/^(kg|kgs|kilo|kilos|kilogram|kilograms)$/.test(u)) return qty * 2.20462;
  if (/^(g|gram|grams)$/.test(u)) return qty * 0.00220462;
  if (/^(oz|ounce|ounces)$/.test(u)) return qty * 0.0625;
  return qty;
}

// Three pictures of how things are going. Only things counted one by one (cans, packs, pieces) are drawn,
// because weights and counts cannot share one axis. All of them follow the "Find an item" box and the
// category list above them, and the "How far back" choice at the top of the page.
//   1. How much is on hand over time (one line, or one line per category)
//   2. What came in (up) and went out (down), week by week or month by month
//   3. What is given out most

interface TrendItem { id: string; name: string; category_id: string | null; unit: string; piece_weight: number | null; piece_weight_unit: string | null }

const IN = '#2e8b57'; // green, the same "in" as the rest of the app
const OUT = '#2f6fb5'; // blue, given out (not red: red means running out)
// One colour per category, in a fixed order, checked to stay apart for colour-blind readers
const CAT = ['#2e8b57', '#2f6fb5', '#b7791f', '#8a5fb0', '#c0503a'];
const OTHER = '#7d8478';
const W = 480;
const H = 220;
const L = 40;
const R = 12;
const T = 14;
const B = 26;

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
const nextBucket = (t: number, b: Bucket) => (b === 'week' ? new Date(new Date(t).getFullYear(), new Date(t).getMonth(), new Date(t).getDate() + 7).getTime() : new Date(new Date(t).getFullYear(), new Date(t).getMonth() + 1, 1).getTime());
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

interface Dnd {
  dragging: boolean;
  onStart: () => void;
  onEnd: () => void;
  onOver: () => void;
  onDrop: () => void;
  onMove: (dir: -1 | 1) => void;
}

function Frame(props: { title: string; sub?: string; children: React.ReactNode; read: string; editing?: boolean; onHide?: () => void; dnd?: Dnd }) {
  const d = props.dnd;
  const edit = !!props.editing;
  return (
    <div
      className={`tr-card${edit ? ' editing' : ''}${d?.dragging ? ' dragging' : ''}`}
      draggable={edit && !!d}
      onDragStart={(e) => {
        if (!edit || !d) return;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', props.title);
        d.onStart();
      }}
      onDragEnd={() => d?.onEnd()}
      onDragOver={(e) => {
        if (!edit || !d) return;
        e.preventDefault();
        d.onOver();
      }}
      onDrop={(e) => {
        if (!edit || !d) return;
        e.preventDefault();
        d.onDrop();
      }}
    >
      <div className="tr-card-head">
        <h3>{props.title}</h3>
        {edit && (
          <span className="tr-tools">
            {d && (
              <>
                <button className="tr-hide" onClick={() => d.onMove(-1)} aria-label={`Move ${props.title} earlier`} title="Move earlier">
                  ↑
                </button>
                <button className="tr-hide" onClick={() => d.onMove(1)} aria-label={`Move ${props.title} later`} title="Move later">
                  ↓
                </button>
              </>
            )}
            {props.onHide && (
              <button className="tr-hide" onClick={props.onHide} aria-label={`Hide ${props.title}`}>
                Hide
              </button>
            )}
          </span>
        )}
      </div>
      {props.sub && <p className="tr-sub">{props.sub}</p>}
      {props.children}
      <p className="tr-read" aria-live="polite">{props.read}</p>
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
  givers?: { party_id: string; n: number }[];
}
// "2026-11-09" from the database is a local calendar date: turn it into local midnight
const localDay = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
};

export function Trends(props: {
  orgId: string;
  items: TrendItem[];
  categories: { id: string; name: string }[];
  needle: string;
  start: Date | null;
  // Only given to staff when the Value feature is on: the estimated worth received between two dates
  valueFor?: (since: Date, until: Date) => Promise<{ currency: string; total: number; lines: number }[]>;
  // Only given to staff: the names of donors, for the Who gave the most picture
  parties?: { id: string; name: string }[];
  // Words for the period chosen at the top of the page, for example "this month"
  periodLabel: string;
  // Changes when the stock changes, so the totals reload quietly behind the page
  refreshKey?: string;
}) {
  const { orgId, items, categories, needle, start, valueFor, parties, periodLabel, refreshKey } = props;
  const [cat, setCat] = useState('');
  // A pantry that weighs everything sees pounds from the start; one that counts sees counts
  const weighed = items.filter((i) => isWeightUnit(i.unit) || (i.piece_weight && i.piece_weight_unit)).length;
  const counted = items.filter((i) => !isWeightUnit(i.unit)).length;
  const [mode, setMode] = useState<'count' | 'weight'>(weighed > counted ? 'weight' : 'count');
  const [split, setSplit] = useState(false);
  const [data, setData] = useState<TrendData | null>(null);
  const [hoverA, setHoverA] = useState<number | null>(null);
  const [hoverB, setHoverB] = useState<number | null>(null);
  // Which pictures are hidden is remembered on this device, per organization. Nothing is lost by hiding one.
  const storeKey = `ss.trends.hidden.${orgId}`;
  const [editing, setEditing] = useState(false);
  const [hidden, setHidden] = useState<string[]>(() => {
    try {
      const v = JSON.parse(window.localStorage.getItem(storeKey) ?? '[]');
      return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });
  const orderKey = `ss.trends.order.${orgId}`;
  const [order, setOrder] = useState<string[]>(() => {
    try {
      const v = JSON.parse(window.localStorage.getItem(orderKey) ?? '[]');
      return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });
  const [dragId, setDragId] = useState<string | null>(null);
  const saveOrder = (o: string[]) => {
    setOrder(o);
    try {
      window.localStorage.setItem(orderKey, JSON.stringify(o));
    } catch {
      /* the order just is not remembered */
    }
  };
  const saveHidden = (h: string[]) => {
    setHidden(h);
    try {
      window.localStorage.setItem(storeKey, JSON.stringify(h));
    } catch {
      /* the choice just is not remembered */
    }
  };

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
  const catName = (id: string | null) => categories.find((c) => c.id === id)?.name ?? 'Other';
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

  // ---- 1. On hand over time
  const hand = useMemo(() => {
    if (!data) return null;
    const idx = new Map(keys.map((k, i) => [k, i]));
    const perCat = new Map<string, number[]>(); // category id -> change per bucket
    const before = new Map<string, number>();
    for (const m of data.before) {
      const f = factor(m.item_id, m.unit);
      if (f === null) continue;
      const cid = itemById.get(m.item_id)?.category_id ?? 'none';
      before.set(cid, (before.get(cid) ?? 0) + m.q * f);
    }
    for (const m of data.moves) {
      const f = factor(m.item_id, m.unit);
      if (f === null) continue;
      const i = idx.get(bucketOf(localDay(m.d), bucket));
      if (i === undefined) continue;
      const cid = itemById.get(m.item_id)?.category_id ?? 'none';
      const arr = perCat.get(cid) ?? new Array(keys.length).fill(0);
      arr[i] += m.q * f;
      perCat.set(cid, arr);
    }
    const ids = new Set([...perCat.keys(), ...before.keys()]);
    const lines = [...ids].map((cid) => {
      let run = before.get(cid) ?? 0;
      const d = perCat.get(cid) ?? new Array(keys.length).fill(0);
      const values = d.map((x) => (run += x));
      return { cid, name: catName(cid === 'none' ? null : cid), values };
    });
    const total = keys.map((_, i) => lines.reduce((s, l) => s + Math.max(l.values[i], 0), 0));
    // keep the five biggest categories apart and fold the rest into "Other"
    const sorted = [...lines].sort((a, b) => (b.values[b.values.length - 1] ?? 0) - (a.values[a.values.length - 1] ?? 0));
    const top = sorted.slice(0, 5);
    const rest = sorted.slice(5);
    const split = top.map((l, i) => ({ name: l.name, color: CAT[i], values: l.values.map((v) => Math.max(v, 0)) }));
    if (rest.length) split.push({ name: 'Other', color: OTHER, values: keys.map((_, i) => rest.reduce((s, l) => s + Math.max(l.values[i], 0), 0)) });
    return { total, split };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, keys, bucket, cat, needle, itemById, mode]);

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
      const cur = map.get(key) ?? { name, unit: u, qty: 0 };
      cur.qty += r.q * f;
      map.set(key, cur);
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
      const cur = map.get(key) ?? { name: it.name, unit: u, onHand: 0, out: 0 };
      cur.onHand += b;
      map.set(key, cur);
    }
    for (const r of data.flow) {
      if (r.kind !== 'give') continue;
      const f = factor(r.item_id, r.unit);
      if (f === null) continue;
      const it = itemById.get(r.item_id);
      const cur = it ? map.get(`${it.name}|${mode === 'weight' ? 'lb' : it.unit}`) : undefined;
      if (cur) cur.out += r.q * f;
    }
    return [...map.values()].sort((a, b) => a.out - b.out || b.onHand - a.onHand).slice(0, 6);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, cat, needle, itemById, mode]);

  // ---- 6. Busiest days of the week: how many donations came in and how many give-outs happened (any unit)
  const days = useMemo(() => {
    const inn = new Array(7).fill(0);
    const out = new Array(7).fill(0);
    for (const r of data?.days ?? []) {
      if (r.wd < 1 || r.wd > 7) continue;
      if (r.kind === 'receive') inn[r.wd - 1] += Number(r.n);
      else out[r.wd - 1] += Number(r.n);
    }
    // Average for a typical Monday, Tuesday and so on: the total divided by how many of that weekday the period had
    const occ = new Array(7).fill(0);
    if (data?.first) {
      const d0 = new Date(localDay(data.first));
      const today = new Date();
      for (let d = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate()); d <= today; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
        occ[(d.getDay() + 6) % 7]++;
      }
    }
    const avg = (v: number[]) => v.map((n, i) => Math.round((n / Math.max(occ[i], 1)) * 10) / 10);
    return { inn: avg(inn), out: avg(out) };
  }, [data]);
  // ---- 5. Estimated worth received, month by month (staff only, when the Value feature is on)
  const [worth, setWorth] = useState<{ key: number; total: number }[] | null>(null);
  const [cur, setCur] = useState('');
  const monthKeys = useMemo(() => {
    const out: number[] = [];
    if (keys.length === 0) return out;
    for (let t = startOfMonth(keys[0]); t <= Date.now(); t = nextBucket(t, 'month')) out.push(t);
    return out;
  }, [keys]);
  useEffect(() => {
    if (!valueFor || monthKeys.length === 0) {
      setWorth(null);
      return;
    }
    let live = true;
    Promise.all(
      monthKeys.map(async (k) => {
        const r = await valueFor(new Date(k), new Date(nextBucket(k, 'month')));
        return { key: k, byCur: r };
      }),
    )
      .then((all) => {
        if (!live) return;
        const first = all.flatMap((a) => a.byCur).find((x) => x)?.currency ?? '';
        setCur(first);
        setWorth(all.map((a) => ({ key: a.key, total: a.byCur.filter((x) => x.currency === first).reduce((s, x) => s + Number(x.total), 0) })));
      })
      .catch(() => live && setWorth(null));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monthKeys.join(','), !!valueFor]);
  const [hoverW, setHoverW] = useState<number | null>(null);

  const filterWords = [cat ? categories.find((c) => c.id === cat)?.name : '', needle ? `\u201c${needle}\u201d` : ''].filter(Boolean).join(', ');

  // ---- drawing helpers
  const n = keys.length;
  // When every category has its own line, the names are written at the right end, so the lines stop short of them
  const plotR = split ? W - R - 112 : W - R;
  const lslot = (plotR - L) / Math.max(n, 1);
  const x = (i: number) => L + (n <= 1 ? (plotR - L) / 2 : ((plotR - L) * i) / (n - 1));
  const slot = (W - L - R) / Math.max(n, 1);
  const xs = (i: number) => L + slot * i + slot / 2; // bar centres
  const near = (clientX: number, el: SVGSVGElement, centres: (i: number) => number) => {
    const r = el.getBoundingClientRect();
    const px = ((clientX - r.left) / r.width) * W;
    let best = 0;
    for (let i = 0; i < n; i++) if (Math.abs(centres(i) - px) < Math.abs(centres(best) - px)) best = i;
    return best;
  };

  // line chart scales
  const lineSeries = hand ? (split ? hand.split : [{ name: 'On hand', color: IN, values: hand.total }]) : [];
  const lineMax = niceMax(Math.max(0, ...lineSeries.flatMap((s) => s.values)));
  const ly = (v: number) => T + (H - T - B) * (1 - v / lineMax);
  // direct labels at the right end of each line, nudged apart so they never overlap
  const ends = split && hand ? hand.split.map((s) => ({ s, y: ly(s.values[n - 1] ?? 0) })).sort((a, b) => a.y - b.y) : [];
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 14) ends[i].y = ends[i - 1].y + 14;

  // in/out scales
  const maxIn = niceMax(Math.max(0, ...flow.inn));
  const maxOut = niceMax(Math.max(0, ...flow.out));
  const fTop = T;
  const fBottom = H - B;
  const mid = fTop + ((fBottom - fTop) * maxIn) / (maxIn + maxOut);
  const fy = (v: number) => (v >= 0 ? mid - ((mid - fTop) * v) / maxIn : mid + ((fBottom - mid) * -v) / maxOut);
  const bw = Math.min(slot * 0.7, 18);

  const handRead = (i: number | null) => {
    if (!hand) return '';
    const j = i ?? n - 1;
    const when = i === null ? 'Now' : wordsOf(keys[j], bucket);
    return split
      ? `${when}: ${hand.split.map((s) => `${s.name} ${lbs(s.values[j])}`).join(' · ')}`
      : `${when}: ${lbs(hand.total[j])} on hand`;
  };
  const flowRead = (i: number | null) =>
    i === null ? `Whole period: ${lbs(flow.inn.reduce((a, b) => a + b, 0))} received, ${lbs(flow.out.reduce((a, b) => a + b, 0))} given out` : `${wordsOf(keys[i], bucket)}: ${lbs(flow.inn[i])} received, ${lbs(flow.out[i])} given out`;

  const noData = n === 0;
  const loading = data === null;

  // ---- Given out by category (what goes out, by kind of thing)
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

  // ---- Who gave the most gifts (staff only)
  const giverRows = useMemo(() => {
    const names = new Map((parties ?? []).map((p) => [p.id, p.name]));
    return (data?.givers ?? []).map((g) => ({ name: names.get(g.party_id) ?? 'Someone', n: Number(g.n) })).slice(0, 6);
  }, [data, parties]);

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

  // ---- Widgets: each picture is a card that can be hidden or brought back with Edit
  const defaultOrder = ['hand', 'flow', 'top', 'worth', 'cats', 'givers', 'least', 'days'];
  const available: { id: string }[] = defaultOrder
    .filter((id) => (id === 'worth' ? !!valueFor : id === 'givers' ? !!parties : true))
    .map((id) => ({ id }));
  const names: Record<string, string> = {
    hand: 'On hand',
    flow: 'In and out',
    worth: 'Estimated worth received',
    top: 'Given out most',
    least: 'Sitting on the shelf',
    cats: 'Given out by category',
    days: 'Busiest days',
    givers: 'Who gave the most',
  };
  const hide = (id: string) => saveHidden([...hidden, id]);
  const show = (id: string) => saveHidden(hidden.filter((h) => h !== id));
  // The order is the user's own and is remembered on this device. Cards flow down the page in two balanced
  // columns, so a short card next to a tall one never leaves a gap.
  const dnd = (id: string): Dnd => ({
    dragging: dragId === id,
    onStart: () => setDragId(id),
    onEnd: () => setDragId(null),
    onOver: () => undefined,
    onDrop: () => {
      if (dragId && dragId !== id) {
        const cur = orderedIds();
        const without = cur.filter((x) => x !== dragId);
        const at = without.indexOf(id);
        without.splice(at, 0, dragId);
        saveOrder(without);
      }
      setDragId(null);
    },
    onMove: (dir) => {
      const cur = orderedIds();
      const i = cur.indexOf(id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= cur.length) return;
      [cur[i], cur[j]] = [cur[j], cur[i]];
      saveOrder(cur);
    },
  });
  const frame = (id: string, sub: string | undefined, read: string, body: React.ReactNode) => (
    <Frame key={id} title={names[id]} sub={sub} read={read} editing={editing} onHide={() => hide(id)} dnd={dnd(id)}>
      {loading ? <div className="tr-skel" aria-label="Loading" role="status" /> : body}
    </Frame>
  );
  const none = (text: string) => <p className="sub">{text}</p>;
  const rank = (items: { key: string; name: string; value: number; label: React.ReactNode; color?: string }[]) => (
    <ul className="tr-rank">
      {items.map((t) => (
        <li key={t.key}>
          <span className="tr-rank-name">{t.name}</span>
          <span className="tr-rank-bar" aria-hidden="true">
            <i className={t.color ?? ''} style={{ width: `${Math.max(3, (t.value / Math.max(...items.map((x) => x.value), 1)) * 100)}%` }} />
          </span>
          <span>{t.label}</span>
        </li>
      ))}
    </ul>
  );

  const widget = (id: string): React.ReactNode => {
    switch (id) {
      case 'hand':
        return frame(id, `At the end of each ${bucket}`, noData || !hand ? '' : handRead(hoverA), (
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
              aria-label={`Line of how much is on hand, ${bucket} by ${bucket}. ${handRead(null)}`}
              onMouseMove={(e) => setHoverA(near(e.clientX, e.currentTarget, x))}
              onMouseLeave={() => setHoverA(null)}
            >
              {hoverA !== null && <rect x={x(hoverA) - lslot / 2} y={T} width={lslot} height={H - T - B} className="tr-hover" />}
              {[0, 0.5, 1].map((f) => (
                <g key={f}>
                  <line x1={L} x2={plotR} y1={ly(lineMax * f)} y2={ly(lineMax * f)} className="tr-grid-line" />
                  <text x={L - 6} y={ly(lineMax * f) + 4} textAnchor="end" className="tr-tick">{fmtQty(lineMax * f)}</text>
                </g>
              ))}
              {tickIdx(n).map((i) => (
                <text key={i} x={x(i)} y={H - 8} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'} className="tr-tick">{labelOf(keys[i], bucket)}</text>
              ))}
              {lineSeries.map((s, k) => (
                <g key={s.name}>
                  {!split && n > 1 && (
                    <path d={`M ${x(0)} ${ly(0)} ${s.values.map((v, i) => `L ${x(i)} ${ly(v)}`).join(' ')} L ${x(n - 1)} ${ly(0)} Z`} fill={s.color} opacity={0.12} />
                  )}
                  <polyline points={s.values.map((v, i) => `${x(i)},${ly(v)}`).join(' ')} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                  {hoverA !== null && <circle cx={x(hoverA)} cy={ly(s.values[hoverA])} r={4} fill={s.color} className="tr-dot" />}
                  {hoverA === null && <circle cx={x(n - 1)} cy={ly(s.values[n - 1])} r={3.5} fill={s.color} className="tr-dot" />}
                  {split && <title>{lineSeries[k].name}</title>}
                </g>
              ))}
              {hoverA !== null && <line x1={x(hoverA)} x2={x(hoverA)} y1={T} y2={H - B} className="tr-cross" />}
              {split && <title>Lines by category</title>}
              {ends.map(({ s, y }) => (
                <g key={s.name}>
                  <rect x={plotR + 8} y={y - 6} width={6} height={6} rx={2} fill={s.color} />
                  <text x={plotR + 18} y={y + 2} className="tr-name">{s.name.length > 15 ? s.name.slice(0, 14) + '…' : s.name}</text>
                </g>
              ))}
            </svg>
            </>
          )
        ));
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
                {hoverB !== null && <rect x={xs(hoverB) - slot / 2} y={T} width={slot} height={H - T - B} className="tr-hover" />}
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
      case 'worth':
        return (
          <Frame key={id} title={names[id]} sub="Staff only. All donations with a worth noted, each month" editing={editing} onHide={() => hide(id)} dnd={dnd(id)}
            read={hoverW !== null && worth && worth[hoverW] ? `${labelOf(worth[hoverW].key, 'month')}: ${cur === 'USD' || cur === 'CAD' || cur === '' ? '$' : cur + ' '}${Math.round(worth[hoverW].total).toLocaleString()}` : ' '}>
            {worth === null ? (
              <div className="tr-skel" role="status" aria-label="Loading" />
            ) : worth.every((w) => w.total === 0) ? (
              none('No worth has been noted on donations in this period.')
            ) : (
              (() => {
                const wmax = niceMax(Math.max(0, ...worth.map((w) => w.total)));
                const wn = worth.length;
                const wslot = (W - L - R) / wn;
                const wy = (v: number) => T + (H - T - B) * (1 - v / wmax);
                const wbw = Math.min(wslot * 0.6, 40);
                return (
                  <svg
                    viewBox={`0 0 ${W} ${H}`}
                    className="tr-svg tr-live"
                    role="img"
                    aria-label={`Estimated worth received each month. ${worth.map((w) => `${labelOf(w.key, 'month')}: ${Math.round(w.total).toLocaleString()}`).join('. ')}`}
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
                    {worth.map((w, i) => (
                      <g key={w.key}>
                        {hoverW === i && <rect x={L + wslot * i} y={T} width={wslot} height={H - T - B} className="tr-hover" />}
                        <rect x={L + wslot * i + (wslot - wbw) / 2} y={wy(w.total)} width={wbw} height={Math.max(0, H - B - wy(w.total))} rx={3} fill={IN} />
                        <text x={L + wslot * i + wslot / 2} y={H - 8} textAnchor="middle" className="tr-tick">{new Date(w.key).toLocaleDateString(undefined, { month: 'short' })}</text>
                      </g>
                    ))}
                  </svg>
                );
              })()
            )}
          </Frame>
        );
      case 'top':
        return frame(id, 'In this period', '', top.length === 0 ? none('Nothing given out in this period.') : rank(top.map((t) => ({ key: `${t.name}|${t.unit}`, name: t.name, value: t.qty, label: <><b>{fmtQty(t.qty)}</b><small>{t.unit}</small></> }))));
      case 'least':
        return frame(id, 'Things in stock that were given out least in this period', '', least.length === 0 ? none('Nothing in stock to compare.') : rank(least.map((t) => ({ key: `${t.name}|${t.unit}`, name: t.name, value: t.onHand, color: 'alt', label: <><b>{fmtQty(t.onHand)}</b><small>on hand · {t.out === 0 ? 'none out' : `${fmtQty(t.out)} out`}</small></> }))));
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
                    <li key={d} title={`A typical ${d}: ${days.inn[i]} donations and ${days.out[i]} give-outs`} tabIndex={0}>
                      <span className="tr-day-num" aria-hidden="true">{Math.round((days.inn[i] + days.out[i]) * 10) / 10}</span>
                      <span className="tr-day-bars" aria-hidden="true">
                        <i style={{ height: `${(days.inn[i] / mx) * 100}%`, background: IN }} />
                        <i style={{ height: `${(days.out[i] / mx) * 100}%`, background: OUT }} />
                      </span>
                      <span className="tr-day-name">{d}</span>
                      <span className="sr-only">A typical {d}: {days.inn[i]} donations and {days.out[i]} give-outs</span>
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
        return frame(id, 'Most gifts in this period. Staff only', '', giverRows.length === 0 ? none('No donors were noted in this period.') : rank(giverRows.map((g, i) => ({ key: `${g.name}${i}`, name: g.name, value: g.n, label: <><b>{g.n}</b><small>{g.n === 1 ? 'gift' : 'gifts'}</small></> }))));
      default:
        return null;
    }
  };

  const orderedIds = () => {
    const ids = available.map((a) => a.id);
    const mine = order.filter((id) => ids.includes(id));
    return [...mine, ...ids.filter((id) => !mine.includes(id))];
  };
  const shownIds = orderedIds().filter((id) => !hidden.includes(id)).map((id) => ({ id }));
  const hiddenIds = available.filter((a) => hidden.includes(a.id));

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
        <div className="tr-tray" role="group" aria-label="Pictures you can bring back">
          {hiddenIds.length === 0 ? (
            <span className="tr-sub">Drag a card, or use the arrows, to move it. Hide removes it; it comes back from here.</span>
          ) : (
            <>
              <span className="tr-sub">Bring back:</span>
              {hiddenIds.map((a) => (
                <button key={a.id} className="chip" onClick={() => show(a.id)}>
                  + {names[a.id]}
                </button>
              ))}
            </>
          )}
        </div>
      )}

      {shownIds.length === 0 ? (
        <p className="sub" style={{ marginTop: 12 }}>All pictures are hidden. Press Edit to bring some back.</p>
      ) : (
        <div className="tr-grid">
          {shownIds.map((a) => widget(a.id))}
        </div>
      )}
    </section>
  );
}
