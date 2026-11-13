import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { friendlyError, rpc } from '../lib/post';
import { fmtQty, hasManyPlaces, isWeightUnit, useStock } from '../lib/stock';
import { rangeLabels, rangeStart, type RangeKey } from '../lib/range';
import type { Txn } from '../lib/types';
import { Pill, useToast } from '../components/ui';

type KindFilter = 'all' | 'receive' | 'give' | 'count' | 'move';

const kindWords: Record<Txn['kind'], string> = {
  receive: 'Received',
  give: 'Gave out',
  move: 'Moved',
  count: 'Counted',
  correct: 'Undone',
  assemble: 'Made',
};

interface Row {
  id: string;
  kind: Txn['kind'];
  created_at: string;
  helper_name: string | null;
  reference: string | null;
  reverses_id: string | null;
  transaction_lines: {
    item_id: string | null;
    category_id: string | null;
    description: string | null;
    quantity: number | null;
    unit: string | null;
    effect: string;
    from_location_id: string | null;
    to_location_id: string | null;
  }[];
}

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// Everything that happened, with totals on top. Totals leave out anything that was undone and
// never list names or references, so the summary is safe to paste into a report.
export function History() {
  const { data, org } = useStock();
  const toast = useToast();
  const [range, setRange] = useState<RangeKey>('month');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [kind, setKind] = useState<KindFilter>('all');
  const [rows, setRows] = useState<Row[] | null>(null);
  // Deleted items still appear in the history under their own name, so look up every item.
  const [everyItem, setEveryItem] = useState<EveryItem[]>([]);
  // Estimated worth of donations, for staff only and only when the Value feature is on
  const [values, setValues] = useState<{ currency: string; total: number; lines: number }[]>([]);
  const [shown, setShown] = useState(40);
  const isStaff = org.role === 'admin' || org.role === 'staff';

  const load = useCallback(async () => {
    const { data: itemRows } = await supabase.from('items').select('id, name, category_id, unit, piece_weight, piece_weight_unit');
    setEveryItem((itemRows ?? []) as EveryItem[]);
    let start = rangeStart(range);
    let end: Date | null = null;
    if (range === 'custom') {
      start = from ? new Date(from + 'T00:00:00') : null;
      end = to ? new Date(to + 'T23:59:59') : null;
    }
    const all: Row[] = [];
    try {
      for (let offset = 0; ; offset += 1000) {
        let q = supabase
          .from('transactions')
          .select('id, kind, created_at, helper_name, reference, reverses_id, transaction_lines(item_id, category_id, description, quantity, unit, effect, from_location_id, to_location_id)')
          .eq('organization_id', org.organizationId)
          .order('created_at', { ascending: false })
          .range(offset, offset + 999);
        if (start) q = q.gte('created_at', start.toISOString());
        if (end) q = q.lte('created_at', end.toISOString());
        const { data: page, error } = await q;
        if (error) throw error;
        all.push(...((page ?? []) as unknown as Row[]));
        if ((page ?? []).length < 1000) break;
      }
      setRows(all);
      if (isStaff && org.capabilities.includes('value')) {
        const v = await rpc<{ currency: string; total: number; lines: number }[]>('value_summary', {
          org: org.organizationId,
          since: start ? start.toISOString() : null,
          until: end ? end.toISOString() : null,
        });
        setValues(v);
      }
    } catch (e) {
      toast('Could not load the history. ' + friendlyError(e));
      setRows([]);
    }
  }, [range, from, to, org.organizationId, org.capabilities, isStaff, toast]);

  useEffect(() => {
    setRows(null);
    setShown(40);
    void load();
  }, [load, data.positions]);

  const undone = useMemo(() => new Set((rows ?? []).map((r) => r.reverses_id).filter(Boolean) as string[]), [rows]);

  const totals = useMemo(() => {
    const map = new Map<string, { category: string; unit: string; inQty: number; outQty: number }>();
    for (const t of rows ?? []) {
      if (t.reverses_id || undone.has(t.id) || (t.kind !== 'receive' && t.kind !== 'give')) continue;
      for (const l of t.transaction_lines) {
        if (l.quantity === null || !l.unit) continue;
        const item = everyItem.find((i) => i.id === l.item_id);
        const catId = item?.category_id ?? l.category_id;
        const category = data.categories.find((c) => c.id === catId)?.name ?? 'Not sorted yet';
        const key = `${category}|${l.unit}`;
        const cur = map.get(key) ?? { category, unit: l.unit, inQty: 0, outQty: 0 };
        if (t.kind === 'receive') cur.inQty += l.quantity;
        else cur.outQty += l.quantity;
        map.set(key, cur);
      }
    }
    return [...map.values()].sort((a, b) => a.category.localeCompare(b.category));
  }, [rows, undone, everyItem, data.categories]);

  // Grouped by category, with each unit on its own line, so one category reads as one row
  const byCategory = useMemo(() => {
    const map = new Map<string, { category: string; inn: string[]; out: string[] }>();
    for (const r of totals) {
      const cur = map.get(r.category) ?? { category: r.category, inn: [], out: [] };
      if (r.inQty > 0) cur.inn.push(`${fmtQty(r.inQty)} ${r.unit}`);
      if (r.outQty > 0) cur.out.push(`${fmtQty(r.outQty)} ${r.unit}`);
      map.set(r.category, cur);
    }
    return [...map.values()];
  }, [totals]);
  // Total weight in pounds, for items whose weight is known: counted by weight, or in pieces with a
  // known piece weight. Other items are left out rather than guessed.
  const weights = useMemo(() => {
    let inLb = 0;
    let outLb = 0;
    for (const t of rows ?? []) {
      if (t.reverses_id || undone.has(t.id) || (t.kind !== 'receive' && t.kind !== 'give')) continue;
      for (const l of t.transaction_lines) {
        if (l.quantity === null || !l.unit) continue;
        const item = everyItem.find((i) => i.id === l.item_id);
        let lb: number | null = null;
        if (isWeightUnit(l.unit)) lb = toPounds(l.quantity, l.unit);
        else if (item?.piece_weight && item.piece_weight_unit && item.unit === l.unit && isWeightUnit(item.piece_weight_unit))
          lb = toPounds(l.quantity * item.piece_weight, item.piece_weight_unit);
        if (lb === null) continue;
        if (t.kind === 'receive') inLb += lb;
        else outLb += lb;
      }
    }
    return { inLb: Math.round(inLb), outLb: Math.round(outLb) };
  }, [rows, undone, everyItem]);

  const counts = useMemo(() => {
    const live = (rows ?? []).filter((t) => !t.reverses_id && !undone.has(t.id));
    return {
      donations: live.filter((t) => t.kind === 'receive').length,
      giveOuts: live.filter((t) => t.kind === 'give').length,
    };
  }, [rows, undone]);

  const activity = (rows ?? []).filter((t) => (kind === 'all' ? t.kind !== 'correct' : t.kind === kind));

  // Every line of an entry, one per row, with the place when there is more than one
  const manyPlaces = hasManyPlaces(data.locations);
  const placeName = (id: string | null) => data.locations.find((l) => l.id === id)?.name;
  function describe(t: Row): string[] {
    return t.transaction_lines.map((l) => {
      const name = everyItem.find((i) => i.id === l.item_id)?.name ?? l.description ?? 'Items';
      const base = l.quantity === null ? name : `${fmtQty(l.quantity)} ${l.unit ?? ''} ${name}`.replace('  ', ' ').trim();
      if (!manyPlaces) return base;
      const at =
        t.kind === 'move'
          ? [placeName(l.from_location_id), placeName(l.to_location_id)].filter(Boolean).join(' → ')
          : (t.kind === 'give' ? placeName(l.from_location_id) : placeName(l.to_location_id) ?? placeName(l.from_location_id)) ?? '';
      return at ? `${base} · ${at}` : base;
    });
  }

  const periodText = range === 'custom' ? `${from || 'the start'} to ${to || 'today'}` : rangeLabels[range].toLowerCase();
  const summaryText =
    `${org.organizationName}, ${periodText}\n` +
    (weights.inLb > 0 || weights.outLb > 0 ? `About ${fmtQty(weights.inLb)} lb received and ${fmtQty(weights.outLb)} lb given out (items with a known weight)\n` : '') +
    totals.map((r) => `${r.category}: ${fmtQty(r.inQty)} ${r.unit} received, ${fmtQty(r.outQty)} ${r.unit} given out`).join('\n');

  return (
    <>
      <div className="head">
        <div>
          <h1>History</h1>
          <p className="sub">Everything received, given out, counted and moved</p>
        </div>
      </div>

      <div className="bagrow" style={{ marginBottom: 20, maxWidth: 640 }}>
          <div>
            <label className="sr-only" htmlFor="h-range">How far back</label>
            <select id="h-range" value={range} onChange={(e) => setRange(e.target.value as RangeKey)}>
              {(Object.keys(rangeLabels) as RangeKey[]).map((k) => (
                <option key={k} value={k}>
                  {rangeLabels[k]}
                </option>
              ))}
            </select>
          </div>
          {range === 'custom' && (
            <>
              <div>
                <label htmlFor="h-from">From</label>
                <input id="h-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
              </div>
              <div>
                <label htmlFor="h-to">To</label>
                <input id="h-to" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
              </div>
            </>
          )}
      </div>

      <div className="grid">
        <section aria-labelledby="h-sum">
          <h2 id="h-sum" className="sr-only">
            Totals
          </h2>
          {rows === null ? (
            <p className="sub">Loading…</p>
          ) : totals.length === 0 && counts.donations === 0 && counts.giveOuts === 0 ? (
            <div className="card">
              <p className="sub" style={{ margin: 0 }}>
                Nothing was recorded in this period
              </p>
            </div>
          ) : (
            <>
              <div className="impact">
                <div className="card stat">
                  <b>{counts.donations}</b>
                  <span>{counts.donations === 1 ? 'donation' : 'donations'} received</span>
                </div>
                <div className="card stat">
                  <b>{counts.giveOuts}</b>
                  <span>{counts.giveOuts === 1 ? 'give-out' : 'give-outs'} to people</span>
                </div>
                {(weights.inLb > 0 || weights.outLb > 0) && (
                  <>
                    <div className="card stat">
                      <b>
                        {fmtQty(weights.inLb)}
                        <small> lb</small>
                      </b>
                      <span>came in</span>
                    </div>
                    <div className="card stat">
                      <b>
                        {fmtQty(weights.outLb)}
                        <small> lb</small>
                      </b>
                      <span>went out</span>
                    </div>
                  </>
                )}
                {values.length > 0 && (
                  <div className="card stat">
                    <b>{values.map((v) => `$${Math.round(v.total).toLocaleString()}`).join(' + ')}</b>
                    <span>estimated worth, staff only</span>
                  </div>
                )}
              </div>
              {(weights.inLb > 0 || weights.outLb > 0) && (
                <p className="sub" style={{ marginTop: 8 }}>
                  Pounds count items whose weight is known
                </p>
              )}

              {byCategory.length > 0 && (
                <div className="card" style={{ marginTop: 16 }}>
                  <h2>By category</h2>
                  <table className="plain">
                    <caption className="sr-only">Received and given out by category</caption>
                    <thead>
                      <tr>
                        <th scope="col">Category</th>
                        <th scope="col">Received</th>
                        <th scope="col">Given out</th>
                      </tr>
                    </thead>
                    <tbody>
                      {byCategory.map((c) => (
                        <tr key={c.category}>
                          <th scope="row">{c.category}</th>
                          <td>
                            {c.inn.length === 0 ? <span className="muted">none</span> : c.inn.map((u) => <div key={u}>{u}</div>)}
                          </td>
                          <td>
                            {c.out.length === 0 ? <span className="muted">none</span> : c.out.map((u) => <div key={u}>{u}</div>)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="sub" style={{ marginTop: 6 }}>
                    Different units, like cans and pounds, are kept apart so nothing is counted twice
                  </p>
                  <button
                    className="btn alt sm"
                    style={{ marginTop: 6 }}
                    onClick={() =>
                      void navigator.clipboard.writeText(summaryText).then(
                        () => toast('Copied. Paste it into your report'),
                        () => toast('Could not copy'),
                      )
                    }
                  >
                    Copy as text for a report
                  </button>
                </div>
              )}
            </>
          )}
        </section>

        <section className="card" aria-labelledby="h-act">
          <h2 id="h-act">What happened</h2>
          <div className="chips" role="group" aria-label="Type of activity" style={{ margin: '8px 0' }}>
            {(
              [
                ['all', 'All'],
                ['receive', 'Received'],
                ['give', 'Gave out'],
                ['count', 'Counted'],
                ['move', 'Moved'],
              ] as [KindFilter, string][]
            ).map(([k, label]) => (
              <button key={k} className="chip" aria-pressed={kind === k} onClick={() => { setKind(k); setShown(40); }}>
                {label}
              </button>
            ))}
          </div>
          {rows === null && <p className="sub">Loading…</p>}
          {rows !== null && activity.length === 0 && <p className="sub">Nothing in this period</p>}
          <ul>
            {activity.slice(0, shown).map((t) => (
              <li key={t.id} className="row" style={{ alignItems: 'flex-start' }}>
                <div className="grow">
                  <b>
                    {kindWords[t.kind]}
                    {undone.has(t.id) ? ' (undone)' : ''}
                  </b>
                  {describe(t).map((line, i) => (
                    <small key={i}>{line}</small>
                  ))}
                  <small>
                    {when(t.created_at)}
                    {t.helper_name ? ` · by ${t.helper_name}` : ''}
                    {isStaff && t.reference ? ` · ref ${t.reference}` : ''}
                  </small>
                </div>
                {t.kind === 'receive' && !undone.has(t.id) && <Pill tone="ok">In</Pill>}
                {t.kind === 'give' && !undone.has(t.id) && <Pill tone="out">Out</Pill>}
                {t.kind === 'count' && !undone.has(t.id) && <Pill tone="ok">Counted</Pill>}
                {t.kind === 'move' && !undone.has(t.id) && <Pill tone="ok">Moved</Pill>}
              </li>
            ))}
          </ul>
          {activity.length > shown && (
            <button className="btn alt sm" style={{ marginTop: 10 }} onClick={() => setShown((n) => n + 40)}>
              Show more ({activity.length - shown} left)
            </button>
          )}
        </section>
      </div>
    </>
  );
}

interface EveryItem {
  id: string;
  name: string;
  category_id: string;
  unit: string;
  piece_weight: number | null;
  piece_weight_unit: string | null;
}

function toPounds(qty: number, unit: string): number {
  const u = unit.trim().toLowerCase().replace(/\.$/, '');
  if (/^(kg|kgs|kilo|kilos|kilogram|kilograms)$/.test(u)) return qty * 2.20462;
  if (/^(g|gram|grams)$/.test(u)) return qty / 453.592;
  if (/^(oz|ounce|ounces)$/.test(u)) return qty / 16;
  return qty;
}
