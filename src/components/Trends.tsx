import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { fmtQty, isWeightUnit } from '../lib/stock';

// Three pictures of how things are going. Only things counted one by one (cans, packs, pieces) are drawn,
// because weights and counts cannot share one axis. All of them follow the "Find an item" box and the
// category list above them, and the "How far back" choice at the top of the page.
//   1. How much is on hand over time (one line, or one line per category)
//   2. What came in (up) and went out (down), week by week or month by month
//   3. What is given out most

export interface TrendRow {
  id: string;
  kind: string;
  created_at: string;
  reverses_id: string | null;
  transaction_lines: { item_id: string | null; quantity: number | null; unit: string | null }[];
}
interface TrendItem { id: string; name: string; category_id: string | null; unit: string }
interface Move { item_id: string; quantity_delta: number; unit: string; created_at: string }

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
const DAY = 86400000;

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

function Frame(props: { title: string; sub?: string; children: React.ReactNode; read: string }) {
  return (
    <div className="tr-card">
      <h3>{props.title}</h3>
      {props.sub && <p className="tr-sub">{props.sub}</p>}
      {props.children}
      <p className="tr-read" aria-live="polite">{props.read}</p>
    </div>
  );
}

export function Trends(props: {
  orgId: string;
  rows: TrendRow[];
  undone: Set<string>;
  items: TrendItem[];
  categories: { id: string; name: string }[];
  needle: string;
  start: Date | null;
  // Only given to staff when the Value feature is on: the estimated worth received between two dates
  valueFor?: (since: Date, until: Date) => Promise<{ currency: string; total: number; lines: number }[]>;
}) {
  const { orgId, rows, undone, items, categories, needle, start, valueFor } = props;
  const [cat, setCat] = useState('');
  const [split, setSplit] = useState(false);
  const [moves, setMoves] = useState<Move[] | null>(null);
  const [hoverA, setHoverA] = useState<number | null>(null);
  const [hoverB, setHoverB] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      const all: Move[] = [];
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await supabase
          .from('movements')
          .select('item_id, quantity_delta, unit, created_at')
          .eq('organization_id', orgId)
          .order('created_at', { ascending: true })
          .range(offset, offset + 999);
        if (error || !data) break;
        all.push(...(data as Move[]));
        if (data.length < 1000) break;
      }
      if (live) setMoves(all);
    })();
    return () => {
      live = false;
    };
  }, [orgId]);

  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const catName = (id: string | null) => categories.find((c) => c.id === id)?.name ?? 'Other';
  const allowed = (itemId: string | null, unit: string | null) => {
    if (!itemId || !unit || isWeightUnit(unit)) return false;
    const it = itemById.get(itemId);
    if (!it) return false;
    if (cat && it.category_id !== cat) return false;
    return needle === '' || it.name.toLowerCase().includes(needle);
  };

  // The span drawn: from the chosen start (or the first thing that happened) until now
  const range = useMemo(() => {
    const times: number[] = [];
    for (const t of rows) times.push(new Date(t.created_at).getTime());
    for (const m of moves ?? []) times.push(new Date(m.created_at).getTime());
    const first = start ? start.getTime() : times.length ? Math.min(...times) : Date.now();
    const lo = Math.max(first, times.length ? Math.min(...times) : first);
    const bucket: Bucket = (Date.now() - lo) / DAY / 7 <= 26 ? 'week' : 'month';
    const keys: number[] = [];
    for (let t = bucketOf(lo, bucket); t <= Date.now(); t = nextBucket(t, bucket)) keys.push(t);
    return { bucket, keys, from: start ? start.getTime() : -Infinity };
  }, [rows, moves, start]);
  const { bucket, keys } = range;

  // ---- 1. On hand over time
  const hand = useMemo(() => {
    if (!moves) return null;
    const idx = new Map(keys.map((k, i) => [k, i]));
    const perCat = new Map<string, number[]>(); // category id -> delta per bucket
    const before = new Map<string, number>();
    for (const m of moves) {
      if (!allowed(m.item_id, m.unit)) continue;
      const cid = itemById.get(m.item_id)?.category_id ?? 'none';
      const t = bucketOf(new Date(m.created_at).getTime(), bucket);
      if (t < keys[0]) {
        before.set(cid, (before.get(cid) ?? 0) + m.quantity_delta);
        continue;
      }
      const i = idx.get(t);
      if (i === undefined) continue;
      const arr = perCat.get(cid) ?? new Array(keys.length).fill(0);
      arr[i] += m.quantity_delta;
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
  }, [moves, keys, bucket, cat, needle, itemById]);

  // ---- 2. In and out
  const flow = useMemo(() => {
    const idx = new Map(keys.map((k, i) => [k, i]));
    const inn = new Array(keys.length).fill(0);
    const out = new Array(keys.length).fill(0);
    for (const t of rows) {
      if (t.reverses_id || undone.has(t.id) || (t.kind !== 'receive' && t.kind !== 'give')) continue;
      const i = idx.get(bucketOf(new Date(t.created_at).getTime(), bucket));
      if (i === undefined) continue;
      for (const l of t.transaction_lines) {
        if (l.quantity === null || !allowed(l.item_id, l.unit)) continue;
        if (t.kind === 'receive') inn[i] += l.quantity;
        else out[i] += l.quantity;
      }
    }
    return { inn, out };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, undone, keys, bucket, cat, needle, itemById]);

  // ---- 3. Given out most
  const top = useMemo(() => {
    const map = new Map<string, { name: string; unit: string; qty: number }>();
    for (const t of rows) {
      if (t.reverses_id || undone.has(t.id) || t.kind !== 'give') continue;
      for (const l of t.transaction_lines) {
        if (l.quantity === null || !allowed(l.item_id, l.unit)) continue;
        const name = itemById.get(l.item_id as string)?.name ?? 'Items';
        const key = `${name}|${l.unit}`;
        const cur = map.get(key) ?? { name, unit: l.unit as string, qty: 0 };
        cur.qty += l.quantity;
        map.set(key, cur);
      }
    }
    return [...map.values()].sort((a, b) => b.qty - a.qty).slice(0, 6);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, undone, cat, needle, itemById]);

  // ---- 4. Still on the shelf, given out least (items with stock, fewest given out in this period)
  const least = useMemo(() => {
    if (!moves) return [] as { name: string; unit: string; onHand: number; out: number }[];
    const bal = new Map<string, number>();
    for (const m of moves) {
      if (!allowed(m.item_id, m.unit)) continue;
      bal.set(m.item_id, (bal.get(m.item_id) ?? 0) + m.quantity_delta);
    }
    const map = new Map<string, { name: string; unit: string; onHand: number; out: number }>();
    for (const [id, b] of bal) {
      const it = itemById.get(id);
      if (!it || b <= 0) continue;
      const key = `${it.name}|${it.unit}`;
      const cur = map.get(key) ?? { name: it.name, unit: it.unit, onHand: 0, out: 0 };
      cur.onHand += b;
      map.set(key, cur);
    }
    for (const t of rows) {
      if (t.reverses_id || undone.has(t.id) || t.kind !== 'give') continue;
      for (const l of t.transaction_lines) {
        if (l.quantity === null || !allowed(l.item_id, l.unit)) continue;
        const it = itemById.get(l.item_id as string);
        const cur = it ? map.get(`${it.name}|${it.unit}`) : undefined;
        if (cur) cur.out += l.quantity;
      }
    }
    return [...map.values()].sort((a, b) => a.out - b.out || b.onHand - a.onHand).slice(0, 6);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moves, rows, undone, cat, needle, itemById]);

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
  const x = (i: number) => L + (n <= 1 ? (W - L - R) / 2 : ((W - L - R) * i) / (n - 1));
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
      ? `${when}: ${hand.split.map((s) => `${s.name} ${fmtQty(s.values[j])}`).join(' · ')}`
      : `${when}: ${fmtQty(hand.total[j])} on hand`;
  };
  const flowRead = (i: number | null) =>
    i === null ? `Whole period: ${fmtQty(flow.inn.reduce((a, b) => a + b, 0))} received, ${fmtQty(flow.out.reduce((a, b) => a + b, 0))} given out` : `${wordsOf(keys[i], bucket)}: ${fmtQty(flow.inn[i])} received, ${fmtQty(flow.out[i])} given out`;

  const noData = n === 0;

  return (
    <section className="card" aria-labelledby="h-trends">
      <h2 id="h-trends">How’s it going</h2>
      <p className="sub">
        Things counted one by one (cans, packs, pieces); weights are not drawn here. {filterWords ? `Showing: ${filterWords}.` : 'Showing everything.'}
      </p>
      <div className="tr-controls">
        <label htmlFor="tr-cat" className="sr-only">Category</label>
        <select id="tr-cat" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <div className="chips" role="group" aria-label="How to draw what is on hand">
          <button className="chip" aria-pressed={!split} onClick={() => setSplit(false)}>One line</button>
          <button className="chip" aria-pressed={split} onClick={() => setSplit(true)} disabled={!!cat}>By category</button>
        </div>
      </div>

      <div className="tr-grid">
        <div className="tr-col">
        <Frame title="On hand" sub={`At the end of each ${bucket}`} read={noData || !hand ? '' : hoverA === null ? handRead(null) : handRead(hoverA)}>
          {hand === null ? (
            <p className="sub">Loading…</p>
          ) : noData || hand.total.every((v) => v === 0) ? (
            <p className="sub">Nothing on hand yet for this selection.</p>
          ) : (
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="tr-svg"
              role="img"
              aria-label={`Line of how much is on hand, ${bucket} by ${bucket}. ${handRead(null)}`}
              onMouseMove={(e) => setHoverA(near(e.clientX, e.currentTarget, x))}
              onMouseLeave={() => setHoverA(null)}
            >
              {[0, 0.5, 1].map((f) => (
                <g key={f}>
                  <line x1={L} x2={W - R - (split ? 70 : 0)} y1={ly(lineMax * f)} y2={ly(lineMax * f)} className="tr-grid-line" />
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
              {ends.map(({ s, y }) => (
                <text key={s.name} x={W - R - 66} y={y + 4} className="tr-name">{s.name.length > 11 ? s.name.slice(0, 10) + '…' : s.name}</text>
              ))}
            </svg>
          )}
        </Frame>

        <Frame title="In and out" sub={`What came in (up) and went out (down) each ${bucket}`} read={noData ? '' : hoverB === null ? flowRead(null) : flowRead(hoverB)}>
          {noData || (flow.inn.every((v) => v === 0) && flow.out.every((v) => v === 0)) ? (
            <p className="sub">Nothing received or given out in this period.</p>
          ) : (
            <>
              <div className="tr-legend" aria-hidden="true">
                <span><i style={{ background: IN }} /> Received</span>
                <span><i style={{ background: OUT }} /> Given out</span>
              </div>
              <svg
                viewBox={`0 0 ${W} ${H}`}
                className="tr-svg"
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
          )}
        </Frame>

        {valueFor && worth && worth.some((w) => w.total > 0) && (
          <Frame
            title="Estimated worth received"
            sub="Staff only. All donations with a worth noted, each month"
            read={hoverW !== null && worth[hoverW] ? `${labelOf(worth[hoverW].key, 'month')}: ${cur === 'USD' || cur === 'CAD' || cur === '' ? '$' : cur + ' '}${Math.round(worth[hoverW].total).toLocaleString()}` : ' '}
          >
            {(() => {
              const wmax = niceMax(Math.max(0, ...worth.map((w) => w.total)));
              const wn = worth.length;
              const wslot = (W - L - R) / wn;
              const wy = (v: number) => T + (H - T - B) * (1 - v / wmax);
              const wbw = Math.min(wslot * 0.6, 40);
              return (
                <svg
                  viewBox={`0 0 ${W} ${H}`}
                  className="tr-svg"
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
            })()}
          </Frame>
        )}
        </div>

        <div className="tr-col">
        <Frame title="Given out most" sub="In this period" read="">
          {top.length === 0 ? (
            <p className="sub">Nothing given out in this period.</p>
          ) : (
            <ul className="tr-rank">
              {top.map((t) => (
                <li key={`${t.name}|${t.unit}`}>
                  <span className="tr-rank-name">{t.name}</span>
                  <span className="tr-rank-bar" aria-hidden="true"><i style={{ width: `${(t.qty / top[0].qty) * 100}%` }} /></span>
                  <span><b>{fmtQty(t.qty)}</b><small>{t.unit}</small></span>
                </li>
              ))}
            </ul>
          )}
        </Frame>

        <Frame title="Sitting on the shelf" sub="Things in stock that were given out least in this period" read="">
          {least.length === 0 ? (
            <p className="sub">Nothing in stock to compare.</p>
          ) : (
            <ul className="tr-rank">
              {least.map((t) => (
                <li key={`${t.name}|${t.unit}`}>
                  <span className="tr-rank-name">{t.name}</span>
                  <span className="tr-rank-bar" aria-hidden="true"><i className="alt" style={{ width: `${Math.min(100, (t.onHand / Math.max(...least.map((x) => x.onHand))) * 100)}%` }} /></span>
                  <span><b>{fmtQty(t.onHand)}</b><small>on hand · {t.out === 0 ? 'none out' : `${fmtQty(t.out)} out`}</small></span>
                </li>
              ))}
            </ul>
          )}
        </Frame>
        </div>
      </div>
    </section>
  );
}

