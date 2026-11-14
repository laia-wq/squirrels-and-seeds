import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { fmtQty, isWeightUnit } from '../lib/stock';

// Two pictures of how things are going, drawn the same way so they read together: what came in and went out
// each month, and how much was on hand at the end of each month. Only things counted one by one (cans, packs,
// pieces) are drawn, because weights and counts cannot share one axis. Both follow the "Find an item" box and
// the category list above them.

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
const W = 640;
const H = 200;
const L = 44;
const R = 12;
const T = 12;
const B = 28;

const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const monthLabel = (k: string) => new Date(k + '-15').toLocaleDateString(undefined, { month: 'short', year: '2-digit' });

// A tidy top for the y axis: 10, 20, 50, 100, 200, 500...
function niceMax(v: number) {
  if (v <= 0) return 10;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 5, 10]) if (v <= m * p) return m * p;
  return 10 * p;
}

interface Bar { k: string; a: number; b?: number }

// One bar chart for both pictures: one series (a) or two (a and b) per month.
function Bars(props: { bars: Bar[]; aName: string; bName?: string; aColor: string; bColor?: string; label: string }) {
  const { bars, aName, bName, aColor, bColor, label } = props;
  const [hover, setHover] = useState<string | null>(null);
  const max = niceMax(Math.max(0, ...bars.flatMap((m) => [m.a, m.b ?? 0])));
  const n = bars.length;
  const slot = (W - L - R) / Math.max(n, 1);
  const y = (v: number) => T + (H - T - B) * (1 - v / max);
  const gw = Math.min(slot * 0.7, bName ? 90 : 56);
  const hv = bars.find((m) => m.k === hover);
  const words = (m: Bar) => (bName ? `${monthLabel(m.k)}: ${fmtQty(m.a)} ${aName.toLowerCase()}, ${fmtQty(m.b ?? 0)} ${bName.toLowerCase()}` : `${monthLabel(m.k)}: ${fmtQty(m.a)} ${aName.toLowerCase()}`);
  return (
    <>
      <div className="tr-legend" aria-hidden="true">
        <span><i style={{ background: aColor }} /> {aName}</span>
        {bName && <span><i style={{ background: bColor }} /> {bName}</span>}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="tr-svg" role="img" aria-label={`${label}. ${bars.map(words).join('. ')}`}>
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={L} x2={W - R} y1={y(max * f)} y2={y(max * f)} className="tr-grid" />
            <text x={L - 6} y={y(max * f) + 4} textAnchor="end" className="tr-tick">{fmtQty(max * f)}</text>
          </g>
        ))}
        {bars.map((m, i) => {
          const x0 = L + slot * i + (slot - gw) / 2;
          const w = bName ? (gw - 2) / 2 : gw;
          return (
            <g key={m.k} tabIndex={0} onMouseEnter={() => setHover(m.k)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(m.k)} onBlur={() => setHover(null)}>
              <rect x={L + slot * i} y={T} width={slot} height={H - T - B} fill="transparent" />
              <rect x={x0} y={y(m.a)} width={w} height={Math.max(0, H - B - y(m.a))} rx={3} fill={aColor} />
              {bName && <rect x={x0 + w + 2} y={y(m.b ?? 0)} width={w} height={Math.max(0, H - B - y(m.b ?? 0))} rx={3} fill={bColor} />}
              <text x={L + slot * i + slot / 2} y={H - 8} textAnchor="middle" className="tr-tick">{monthLabel(m.k)}</text>
            </g>
          );
        })}
      </svg>
      <p className="tr-read" aria-live="polite">{hv ? words(hv) : 'Point at a month to see the numbers.'}</p>
    </>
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
}) {
  const { orgId, rows, undone, items, categories, needle, start } = props;
  const [cat, setCat] = useState('');
  const [moves, setMoves] = useState<Move[] | null>(null);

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
  const allowed = (itemId: string | null, unit: string | null) => {
    if (!itemId || !unit || isWeightUnit(unit)) return false;
    const it = itemById.get(itemId);
    if (!it) return false;
    if (cat && it.category_id !== cat) return false;
    return needle === '' || it.name.toLowerCase().includes(needle);
  };

  // What came in and went out each month
  const flow = useMemo<Bar[]>(() => {
    const map = new Map<string, Bar>();
    for (const t of rows) {
      if (t.reverses_id || undone.has(t.id) || (t.kind !== 'receive' && t.kind !== 'give')) continue;
      for (const l of t.transaction_lines) {
        if (l.quantity === null || !allowed(l.item_id, l.unit)) continue;
        const k = monthKey(new Date(t.created_at));
        const cur = map.get(k) ?? { k, a: 0, b: 0 };
        if (t.kind === 'receive') cur.a += l.quantity;
        else cur.b = (cur.b ?? 0) + l.quantity;
        map.set(k, cur);
      }
    }
    return [...map.values()].sort((x, y) => x.k.localeCompare(y.k));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, undone, cat, needle, itemById]);

  // How much was on hand at the end of each month (the current month shows what is on hand now)
  const onHand = useMemo<Bar[] | null>(() => {
    if (!moves) return null;
    const delta = new Map<string, number>();
    let firstKey = '';
    for (const m of moves) {
      if (!allowed(m.item_id, m.unit)) continue;
      const k = monthKey(new Date(m.created_at));
      delta.set(k, (delta.get(k) ?? 0) + m.quantity_delta);
      if (!firstKey || k < firstKey) firstKey = k;
    }
    if (!firstKey) return [];
    const now = new Date();
    const lastKey = monthKey(now);
    let from = firstKey;
    if (start && monthKey(start) > from) from = monthKey(start);
    const out: Bar[] = [];
    let run = 0;
    const [fy, fm] = firstKey.split('-').map(Number);
    for (let d = new Date(fy, fm - 1, 1); monthKey(d) <= lastKey; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
      const k = monthKey(d);
      run += delta.get(k) ?? 0;
      if (k >= from) out.push({ k, a: Math.max(run, 0) });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moves, start, cat, needle, itemById]);

  const filterWords = [cat ? categories.find((c) => c.id === cat)?.name : '', needle ? `“${needle}”` : ''].filter(Boolean).join(', ');

  return (
    <section className="card" aria-labelledby="h-trends">
      <h2 id="h-trends">How it is going</h2>
      <p className="sub">
        Things counted one by one (cans, packs, pieces). Weights are not drawn here. {filterWords ? `Showing: ${filterWords}.` : 'Showing everything.'}
      </p>
      <label htmlFor="tr-cat" className="sr-only">Category</label>
      <select id="tr-cat" value={cat} onChange={(e) => setCat(e.target.value)} style={{ maxWidth: 280 }}>
        <option value="">All categories</option>
        {categories.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>

      <h3 style={{ margin: '18px 0 2px' }}>Coming in and going out</h3>
      {flow.length === 0 ? (
        <p className="sub">Nothing received or given out in this period.</p>
      ) : (
        <Bars bars={flow} aName="Received" bName="Given out" aColor={IN} bColor={OUT} label="Bars of what was received and given out each month" />
      )}

      <h3 style={{ margin: '18px 0 2px' }}>On hand at the end of each month</h3>
      {onHand === null ? (
        <p className="sub">Loading…</p>
      ) : onHand.length === 0 ? (
        <p className="sub">Nothing on hand yet for this selection.</p>
      ) : (
        <Bars bars={onHand} aName="On hand" aColor={IN} label="Bars of how much was on hand at the end of each month" />
      )}
    </section>
  );
}
