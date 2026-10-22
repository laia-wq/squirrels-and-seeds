import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { friendlyError } from '../lib/post';
import { fmtQty, useStock } from '../lib/stock';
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
  const [everyItem, setEveryItem] = useState<{ id: string; name: string; category_id: string }[]>([]);
  const [shown, setShown] = useState(40);
  const isStaff = org.role === 'admin' || org.role === 'staff';

  const load = useCallback(async () => {
    const { data: itemRows } = await supabase.from('items').select('id, name, category_id');
    setEveryItem(itemRows ?? []);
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
          .select('id, kind, created_at, helper_name, reference, reverses_id, transaction_lines(item_id, category_id, description, quantity, unit, effect)')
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
    } catch (e) {
      toast('Could not load the history. ' + friendlyError(e));
      setRows([]);
    }
  }, [range, from, to, org.organizationId, toast]);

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

  const counts = useMemo(() => {
    const live = (rows ?? []).filter((t) => !t.reverses_id && !undone.has(t.id));
    return {
      donations: live.filter((t) => t.kind === 'receive').length,
      giveOuts: live.filter((t) => t.kind === 'give').length,
    };
  }, [rows, undone]);

  const activity = (rows ?? []).filter((t) => (kind === 'all' ? t.kind !== 'correct' : t.kind === kind));

  function describe(t: Row): string {
    const parts = t.transaction_lines.map((l) => {
      const name = everyItem.find((i) => i.id === l.item_id)?.name ?? l.description ?? 'Items';
      return l.quantity === null ? name : `${fmtQty(l.quantity)} ${l.unit ?? ''} ${name}`.replace('  ', ' ').trim();
    });
    return parts.slice(0, 3).join(', ') + (parts.length > 3 ? `, +${parts.length - 3} more` : '');
  }

  const periodText = range === 'custom' ? `${from || 'the start'} to ${to || 'today'}` : rangeLabels[range].toLowerCase();
  const summaryText =
    `${org.organizationName}, ${periodText}\n` +
    totals.map((r) => `${r.category}: ${fmtQty(r.inQty)} ${r.unit} received, ${fmtQty(r.outQty)} ${r.unit} given out`).join('\n');

  return (
    <>
      <div className="head">
        <div>
          <h1>History</h1>
          <p className="sub">Everything that was received, given out, counted and moved. Nothing here can be changed.</p>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="bagrow">
          <div>
            <label htmlFor="h-range">Show</label>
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
      </div>

      <div className="grid g2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', alignItems: 'start' }}>
        <section className="card" aria-labelledby="h-sum">
          <h2 id="h-sum">Totals</h2>
          {rows === null ? (
            <p className="sub">Loading…</p>
          ) : totals.length === 0 ? (
            <p className="sub">Nothing with a quantity was recorded in this period.</p>
          ) : (
            <>
              <p className="sub" style={{ marginTop: 4 }}>
                {counts.donations} {counts.donations === 1 ? 'donation' : 'donations'} and {counts.giveOuts}{' '}
                {counts.giveOuts === 1 ? 'give-out' : 'give-outs'}. Different units are listed separately, never added together.
              </p>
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
                  {totals.map((r) => (
                    <tr key={`${r.category}|${r.unit}`}>
                      <th scope="row">{r.category}</th>
                      <td>
                        {fmtQty(r.inQty)} {r.unit}
                      </td>
                      <td>
                        {fmtQty(r.outQty)} {r.unit}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <button
                className="btn alt sm"
                onClick={() =>
                  void navigator.clipboard.writeText(summaryText).then(
                    () => toast('Copied. Paste it into your report.'),
                    () => toast('Could not copy.'),
                  )
                }
              >
                Copy totals as text
              </button>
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
          {rows !== null && activity.length === 0 && <p className="sub">Nothing in this period.</p>}
          <ul>
            {activity.slice(0, shown).map((t) => (
              <li key={t.id} className="row" style={{ alignItems: 'flex-start' }}>
                <div className="grow">
                  <b>
                    {kindWords[t.kind]}
                    {undone.has(t.id) ? ' (undone)' : ''}
                  </b>
                  <small>{describe(t)}</small>
                  <small>
                    {when(t.created_at)}
                    {t.helper_name ? ` · by ${t.helper_name}` : ''}
                    {isStaff && t.reference ? ` · ref ${t.reference}` : ''}
                  </small>
                </div>
                {t.kind === 'receive' && !undone.has(t.id) && <Pill tone="ok">In</Pill>}
                {t.kind === 'give' && !undone.has(t.id) && <Pill tone="low">Out</Pill>}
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
