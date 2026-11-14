import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { fmtQty, isWeightUnit } from '../lib/stock';

// Two pictures of how things are going: what came in and went out each month, and how much is on hand over
// time. Only things counted one by one (cans, packs, pieces) are drawn, because weights and counts cannot share
// one axis. Both pictures follow the "Find an item" box and the category list above them.

export interface TrendRow {
  id: string;
  kind: string;
  created_at: string;
  reverses_id: string | null;
  transaction_lines: { item_id: string | null; quantity: number | null; unit: string | null }[];
}
interface TrendItem { id: string; name: string; category_id: string | null; unit: string }

const IN = '#2e8b57'; // green, the same "in" as the rest of the app
const OUT = '#2f6fb5'; // blue, given out (not red: red means running out)
const W = 640;
const H = 210;
const L = 44;
const R = 12;
const T = 12;
const B = 28;

const monthKey = (iso: string) => iso.slice(0, 7);
const monthLabel = (k: string) => new Date(k + '-15').toLocaleDateString(undefined, { month: 'short', year: '2-digit' });
const dayLabel = (d: number) => new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const dayStart = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

// A tidy top for the y axis: 10, 20, 50, 100, 200, 500...
function niceMax(v: number) {
  if (v <= 0) return 10;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 5, 10]) if (v <= m * p) return m * p;
  return 10 * p;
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
  const [moves, setMoves] = useState<{ item_id: string; quantity_delta: number; unit: string; created_at: string }[] | null>(null);
  const [hoverBar, setHoverBar] = useState<string | null>(null);
  const [hoverDay, setHoverDay] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      const all: { item_id: string; quantity_delta: number; unit: string; created_at: string }[] = [];
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await supabase
          .from('movements')
          .select('item_id, quantity_delta, unit, created_at')
          .eq('organization_id', orgId)
          .order('created_at', { ascending: true })
          .range(offset, offset + 999);
        if (error || !data) break;
        all.push(...(data as typeof all));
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

  // ---- Each month: in and out
  const months = useMemo(() => {
    const map = new Map<string, { inn: number; out: number }>();
    for (const t of rows) {
      if (t.reverses_id || undone.has(t.id) || (t.kind !== 'receive' && t.kind !== 'give')) continue;
      for (const l of t.transaction_lines) {
        if (l.quantity === null || !allowed(l.item_id, l.unit)) continue;
        const k = monthKey(t.created_at);
        const cur = map.get(k) ?? { inn: 0, out: 0 };
        if (t.kind === 'receive') cur.inn += l.quantity;
        else cur.out += l.quantity;
        map.set(k, cur);
      }
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => ({ k, ...v }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, undone, cat, needle, itemById]);

  // ---- On hand, day by day
  const series = useMemo(() => {
    if (!moves) return null;
    const byDay = new Map<number, number>();
    let before = 0;
    const from = start ? start.getTime() : -Infinity;
    for (const m of moves) {
      if (!allowed(m.item_id, m.unit)) continue;
      const d = dayStart(m.created_at);
      if (d < from) before += m.quantity_delta;
      else byDay.set(d, (byDay.get(d) ?? 0) + m.quantity_delta);
    }
    const days = [...byDay.keys()].sort((a, b) => a - b);
    if (days.length === 0 && before === 0) return [] as { day: number; total: number }[];
    const first = start ? Math.min(start.getTime(), days[0] ?? Date.now()) : (days[0] ?? Date.now());
    const first0 = dayStart(new Date(first).toISOString());
    const last = dayStart(new Date().toISOString());
    const out: { day: number; total: number }[] = [];
    let run = before;
    for (let d = first0; d <= last; d += 86400000) {
      run += byDay.get(d) ?? 0;
      out.push({ day: d, total: run });
      // guard against daylight-saving drift
      if (out.length > 1500) break;
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moves, start, cat, needle, itemById]);

  // ---- Bars
  const barMax = niceMax(Math.max(0, ...months.flatMap((m) => [m.inn, m.out])));
  const bx = (i: number, n: number) => L + ((W - L - R) / Math.max(n, 1)) * i;
  const bw = (n: number) => (W - L - R) / Math.max(n, 1);
  const by = (v: number) => T + (H - T - B) * (1 - v / barMax);

  // ---- Line
  const lineMax = niceMax(Math.max(0, ...(series ?? []).map((s) => s.total)));
  const lx = (i: number, n: number) => L + (n <= 1 ? (W - L - R) / 2 : ((W - L - R) * i) / (n - 1));
  const ly = (v: number) => T + (H - T - B) * (1 - v / lineMax);

  const filterWords = [cat ? categories.find((c) => c.id === cat)?.name : '', needle ? `“${needle}”` : ''].filter(Boolean).join(', ');
  const hovered = months.find((m) => m.k === hoverBar);
  const hp = series && hoverDay !== null ? series.find((s) => s.day === hoverDay) : null;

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

      <h3 style={{ margin: '18px 0 2px' }}>Coming in and going out, each month</h3>
      <div className="tr-legend" aria-hidden="true">
        <span><i style={{ background: IN }} /> Received</span>
        <span><i style={{ background: OUT }} /> Given out</span>
      </div>
      {months.length === 0 ? (
        <p className="sub">Nothing received or given out in this period.</p>
      ) : (
        <>
          <svg viewBox={`0 0 ${W} ${H}`} className="tr-svg" role="img" aria-label={`Bars of what was received and given out each month. ${months.map((m) => `${monthLabel(m.k)}: ${fmtQty(m.inn)} received, ${fmtQty(m.out)} given out`).join('. ')}`}>
            {[0, 0.5, 1].map((f) => (
              <g key={f}>
                <line x1={L} x2={W - R} y1={by(barMax * f)} y2={by(barMax * f)} className="tr-grid" />
                <text x={L - 6} y={by(barMax * f) + 4} textAnchor="end" className="tr-tick">{fmtQty(barMax * f)}</text>
              </g>
            ))}
            {months.map((m, i) => {
              const n = months.length;
              const gw = Math.min(bw(n) * 0.7, 90);
              const x0 = bx(i, n) + (bw(n) - gw) / 2;
              const half = (gw - 2) / 2;
              return (
                <g key={m.k} onMouseEnter={() => setHoverBar(m.k)} onMouseLeave={() => setHoverBar(null)} onFocus={() => setHoverBar(m.k)} onBlur={() => setHoverBar(null)} tabIndex={0}>
                  <rect x={bx(i, n)} y={T} width={bw(n)} height={H - T - B} fill="transparent" />
                  <rect x={x0} y={by(m.inn)} width={half} height={Math.max(0, H - B - by(m.inn))} rx={3} fill={IN} />
                  <rect x={x0 + half + 2} y={by(m.out)} width={half} height={Math.max(0, H - B - by(m.out))} rx={3} fill={OUT} />
                  <text x={bx(i, n) + bw(n) / 2} y={H - 8} textAnchor="middle" className="tr-tick">{monthLabel(m.k)}</text>
                </g>
              );
            })}
          </svg>
          <p className="tr-read" aria-live="polite">
            {hovered ? `${monthLabel(hovered.k)}: ${fmtQty(hovered.inn)} received, ${fmtQty(hovered.out)} given out` : 'Point at a month to see the numbers.'}
          </p>
        </>
      )}

      <h3 style={{ margin: '18px 0 2px' }}>How much is on hand</h3>
      {series === null ? (
        <p className="sub">Loading…</p>
      ) : series.length === 0 ? (
        <p className="sub">Nothing on hand yet for this selection.</p>
      ) : (
        <>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="tr-svg"
            role="img"
            aria-label={`Line of the total on hand, from ${fmtQty(series[0].total)} on ${dayLabel(series[0].day)} to ${fmtQty(series[series.length - 1].total)} on ${dayLabel(series[series.length - 1].day)}`}
            onMouseMove={(e) => {
              const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
              const x = ((e.clientX - r.left) / r.width) * W;
              const i = Math.round(((x - L) / (W - L - R)) * (series.length - 1));
              setHoverDay(series[Math.min(series.length - 1, Math.max(0, i))].day);
            }}
            onMouseLeave={() => setHoverDay(null)}
          >
            {[0, 0.5, 1].map((f) => (
              <g key={f}>
                <line x1={L} x2={W - R} y1={ly(lineMax * f)} y2={ly(lineMax * f)} className="tr-grid" />
                <text x={L - 6} y={ly(lineMax * f) + 4} textAnchor="end" className="tr-tick">{fmtQty(lineMax * f)}</text>
              </g>
            ))}
            {series.length > 1 && (
              <>
                <path d={`M ${lx(0, series.length)} ${H - B} ${series.map((s, i) => `L ${lx(i, series.length)} ${ly(s.total)}`).join(' ')} L ${lx(series.length - 1, series.length)} ${H - B} Z`} fill={IN} opacity={0.12} />
                <polyline points={series.map((s, i) => `${lx(i, series.length)},${ly(s.total)}`).join(' ')} fill="none" stroke={IN} strokeWidth={2} strokeLinejoin="round" />
              </>
            )}
            <text x={L} y={H - 8} className="tr-tick">{dayLabel(series[0].day)}</text>
            <text x={W - R} y={H - 8} textAnchor="end" className="tr-tick">{dayLabel(series[series.length - 1].day)}</text>
            {hp && (
              <g>
                <line x1={lx(series.indexOf(hp), series.length)} x2={lx(series.indexOf(hp), series.length)} y1={T} y2={H - B} className="tr-cross" />
                <circle cx={lx(series.indexOf(hp), series.length)} cy={ly(hp.total)} r={5} fill={IN} className="tr-dot" />
              </g>
            )}
            {!hp && <circle cx={lx(series.length - 1, series.length)} cy={ly(series[series.length - 1].total)} r={5} fill={IN} className="tr-dot" />}
          </svg>
          <p className="tr-read" aria-live="polite">
            {hp ? `${dayLabel(hp.day)}: ${fmtQty(hp.total)} on hand` : `Now: ${fmtQty(series[series.length - 1].total)} on hand${series.length === 1 ? '. The line fills in as days go by.' : ''}`}
          </p>
        </>
      )}
    </section>
  );
}
