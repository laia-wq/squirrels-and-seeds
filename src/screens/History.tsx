import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { friendlyError, rpc } from '../lib/post';
import { fmtQty, isWeightUnit, useStock } from '../lib/stock';
import { rangeLabels, rangeStart, type RangeKey } from '../lib/range';
import { loadWorth, noWorth, worthText, type Worth } from '../lib/worth';
import type { Txn } from '../lib/types';
import { Pill, useToast } from '../components/ui';
import { Trends } from '../components/Trends';

type KindFilter = 'all' | 'receive' | 'give' | 'count' | 'move';

const kindWords: Record<Txn['kind'], string> = {
  receive: 'Received',
  give: 'Gave out',
  move: 'Moved',
  count: 'Counted',
  correct: 'Undone',
  assemble: 'Made',
};

// A big number shrinks as it gets longer, so even six digits stay on one line inside the tile
const bigNumber = (text: string): { fontSize: number } => {
  const n = text.length;
  return { fontSize: n <= 5 ? 44 : n <= 6 ? 36 : n <= 7 ? 31 : n <= 8 ? 27 : n <= 9 ? 24 : n <= 10 ? 21 : 18 };
};

// The most entries the totals and the list below are worked out from; the charts are not limited by this
const ROW_CAP = 20000;

const isImport =(t: { kind: string; note: string | null }) => t.kind === 'count' && !!t.note?.startsWith('Opening count');

interface Row {
  id: string;
  kind: Txn['kind'];
  created_at: string;
  helper_name: string | null;
  reference: string | null;
  note: string | null;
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
  const { data, org, programId } = useStock();
  const toast = useToast();
  const [range, setRange] = useState<RangeKey>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [kind, setKind] = useState<KindFilter>('all');
  const [rowsAll, setRows] = useState<Row[] | null>(null);
  // Deleted items still appear in the history under their own name, so look up every item.
  const [everyItemAll, setEveryItem] = useState<EveryItem[]>([]);
  // With a program chosen, only that program's items count: its lines, its totals and its charts
  const everyItem = useMemo(
    () => (programId === 'all' ? everyItemAll : everyItemAll.filter((i) => (programId === 'none' ? !i.program_id : i.program_id === programId))),
    [everyItemAll, programId],
  );
  const rows = useMemo(() => {
    if (rowsAll === null || programId === 'all') return rowsAll;
    const ids = new Set(everyItem.map((i) => i.id));
    const general = programId === 'none';
    const scoped = rowsAll.map((t) => ({ ...t, transaction_lines: t.transaction_lines.filter((l) => (l.item_id ? ids.has(l.item_id) : general)) }));
    const kept = new Set(scoped.filter((t) => !t.reverses_id && t.transaction_lines.length > 0).map((t) => t.id));
    // An undo stays only when the entry it undid is shown
    return scoped.filter((t) => (t.reverses_id ? kept.has(t.reverses_id) : t.transaction_lines.length > 0));
  }, [rowsAll, everyItem, programId]);
  // Estimated worth of donations, for staff only and only when the Value feature is on
  const [values, setValues] = useState<{ currency: string; total: number; lines: number }[]>([]);
  // The same worth split by category, for the By category table and the text for a report
  const [worth, setWorth] = useState<Worth>(noWorth);
  const [shown, setShown] = useState(40);
  const [capped, setCapped] = useState(false);
  const isStaff = org.role === 'admin' || org.role === 'staff';

  const load = useCallback(async () => {
    const { data: itemRows } = await supabase.from('items').select('id, name, category_id, unit, piece_weight, piece_weight_unit, program_id');
    setEveryItem((itemRows ?? []) as EveryItem[]);
    let start = rangeStart(range);
    let end: Date | null = null;
    if (range === 'custom') {
      start = from ? new Date(from + 'T00:00:00') : null;
      end = to ? new Date(to + 'T23:59:59') : null;
    }
    const all: Row[] = [];
    setCapped(false);
    try {
      for (let offset = 0; ; offset += 1000) {
        let q = supabase
          .from('transactions')
          .select('id, kind, created_at, helper_name, reference, note, reverses_id, transaction_lines(item_id, category_id, description, quantity, unit, effect, from_location_id, to_location_id)')
          .eq('organization_id', org.organizationId)
          .order('created_at', { ascending: false })
          .range(offset, offset + 999);
        if (start) q = q.gte('created_at', start.toISOString());
        if (end) q = q.lte('created_at', end.toISOString());
        const { data: page, error } = await q;
        if (error) throw error;
        all.push(...((page ?? []) as unknown as Row[]));
        if ((page ?? []).length < 1000) break;
        // A very long period is cut off here so the page stays quick; the notice below says so
        if (all.length >= ROW_CAP) {
          setCapped(true);
          break;
        }
      }
      setRows(all);
      if (isStaff && org.capabilities.includes('value')) {
        const v = await rpc<{ currency: string; total: number; lines: number }[]>('value_summary', {
          org: org.organizationId,
          since: start ? start.toISOString() : null,
          until: end ? end.toISOString() : null,
          scope: programId,
        });
        setValues(v);
        setWorth(await loadWorth(org.organizationId, start, end, programId));
      }
    } catch (e) {
      toast('Could not load the history. ' + friendlyError(e));
      setRows([]);
    }
  }, [range, from, to, org.organizationId, org.capabilities, isStaff, toast, programId]);

  // Choosing another period starts fresh. A change in the stock itself (the app checks every half minute and when
  // you return to the window) only reloads quietly behind the page, so your place and what you are looking at stay put.
  const stockSig = data.positions.reduce((s, p) => s + Number(p.movement_count), 0) + ':' + data.positions.length;
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    setRows(null);
    setShown(40);
    void load();
  }, [load]);
  const firstSig = useRef(true);
  useEffect(() => {
    if (firstSig.current) {
      firstSig.current = false;
      return;
    }
    void loadRef.current();
  }, [stockSig]);

  const undone = useMemo(() => new Set((rows ?? []).map((r) => r.reverses_id).filter(Boolean) as string[]), [rows]);

  const totals = useMemo(() => {
    const map = new Map<string, { category: string; unit: string; inQty: number; outQty: number; countQty: number }>();
    // Counts and imports are what was found on the shelf. Only the latest count of each item at each place is
    // used, so counting the same shelf twice does not double it. (Newest entries come first.)
    const seenCounts = new Set<string>();
    for (const t of rows ?? []) {
      if (t.reverses_id || undone.has(t.id) || (t.kind !== 'receive' && t.kind !== 'give' && t.kind !== 'count')) continue;
      for (const l of t.transaction_lines) {
        if (l.quantity === null || !l.unit) continue;
        if (t.kind === 'count') {
          const once = `${l.item_id}|${l.to_location_id ?? l.from_location_id ?? ''}`;
          if (seenCounts.has(once)) continue;
          seenCounts.add(once);
        }
        const item = everyItem.find((i) => i.id === l.item_id);
        const catId = item?.category_id ?? l.category_id;
        const category = data.categories.find((c) => c.id === catId)?.name ?? 'Not sorted yet';
        const key = `${category}|${l.unit}`;
        const cur = map.get(key) ?? { category, unit: l.unit, inQty: 0, outQty: 0, countQty: 0 };
        if (t.kind === 'receive') cur.inQty += l.quantity;
        else if (t.kind === 'give') cur.outQty += l.quantity;
        else cur.countQty += l.quantity;
        map.set(key, cur);
      }
    }
    return [...map.values()].sort((a, b) => a.category.localeCompare(b.category));
  }, [rows, undone, everyItem, data.categories]);

  // Grouped by category, with each unit on its own line, so one category reads as one row
  const byCategory = useMemo(() => {
    const map = new Map<string, { category: string; inn: string[]; out: string[]; counted: string[] }>();
    for (const r of totals) {
      const cur = map.get(r.category) ?? { category: r.category, inn: [], out: [], counted: [] };
      if (r.inQty > 0) cur.inn.push(`${fmtQty(r.inQty)} ${r.unit}`);
      if (r.outQty > 0) cur.out.push(`${fmtQty(r.outQty)} ${r.unit}`);
      if (r.countQty > 0) cur.counted.push(`${fmtQty(r.countQty)} ${r.unit}`);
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
    // Items counted or imported: each item once, however many places or counts
    const countedItems = new Set(live.filter((t) => t.kind === 'count').flatMap((t) => t.transaction_lines.map((l) => l.item_id).filter(Boolean)));
    return {
      counted: countedItems.size,
      donations: live.filter((t) => t.kind === 'receive').length,
      giveOuts: live.filter((t) => t.kind === 'give').length,
    };
  }, [rows, undone]);

  // Look up one item across the whole period, for example how much rice came in this year
  const [find, setFind] = useState('');
  const needle = find.trim().toLowerCase();
  const matches = (t: Row) =>
    needle === '' ||
    t.transaction_lines.some((l) => (everyItem.find((i) => i.id === l.item_id)?.name ?? l.description ?? '').toLowerCase().includes(needle));
  const activity = (rows ?? []).filter((t) => (kind === 'all' ? t.kind !== 'correct' : t.kind === kind) && matches(t));
  // Total of the matching item over the chosen period, in each unit
  const findTotals = useMemo(() => {
    if (needle === '') return [] as string[];
    const sums = new Map<string, { inn: number; out: number }>();
    for (const t of rows ?? []) {
      if (t.reverses_id || undone.has(t.id) || (t.kind !== 'receive' && t.kind !== 'give')) continue;
      for (const l of t.transaction_lines) {
        const name = (everyItem.find((i) => i.id === l.item_id)?.name ?? l.description ?? '').toLowerCase();
        if (!name.includes(needle) || l.quantity === null) continue;
        const u = l.unit ?? '';
        const cur = sums.get(u) ?? { inn: 0, out: 0 };
        if (t.kind === 'receive') cur.inn += l.quantity;
        else cur.out += l.quantity;
        sums.set(u, cur);
      }
    }
    return [...sums.entries()].map(([u, s]) => `${fmtQty(s.inn)} ${u} received, ${fmtQty(s.out)} ${u} given out`);
  }, [needle, rows, everyItem, undone]);

  function describe(t: Row): string {
    // A count that sets something to zero is not worth a line when other items were counted too
    const shownLines =
      t.kind === 'count' && t.transaction_lines.some((l) => (l.quantity ?? 0) > 0)
        ? t.transaction_lines.filter((l) => (l.quantity ?? 0) > 0)
        : t.transaction_lines;
    const parts = shownLines.map((l) => {
      const name = everyItem.find((i) => i.id === l.item_id)?.name ?? l.description ?? 'Items';
      return l.quantity === null ? name : `${fmtQty(l.quantity)} ${l.unit ?? ''} ${name}`.replace('  ', ' ').trim();
    });
    return parts.slice(0, 3).join(', ') + (parts.length > 3 ? `, +${parts.length - 3} more` : '') || kindWords[t.kind];
  }

  // The estimated worth of each category, by the category's name, as it reads in the table
  const worthByCategory = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of data.categories) {
      const t = worthText(worth.by_category, c.id);
      if (t) m.set(c.name, t);
    }
    return m;
  }, [worth, data.categories]);

  const periodText = range === 'custom' ? `${from || 'the start'} to ${to || 'today'}` : rangeLabels[range].toLowerCase();
  const summaryText =
    `${org.organizationName}, ${periodText}\n` +
    (weights.inLb > 0 || weights.outLb > 0 ? `About ${fmtQty(weights.inLb)} lb received and ${fmtQty(weights.outLb)} lb given out (items with a known weight)\n` : '') +
    totals
      .map(
        (r) =>
          `${r.category}: ${fmtQty(r.inQty)} ${r.unit} received, ${fmtQty(r.outQty)} ${r.unit} given out` +
          (r.countQty > 0 ? `, ${fmtQty(r.countQty)} ${r.unit} counted or imported` : ''),
      )
      .join('\n') +
    (values.length > 0 ? `\nEstimated worth received: ${values.map((v) => worthText([{ id: null, currency: v.currency, total: v.total }], null)).join(' + ')}` : '') +
    [...worthByCategory.entries()].map(([name, t]) => `\n${name}, estimated worth: ${t}`).join('');

  return (
    <>
      <div className="head">
        <div>
          <h1>History</h1>
          <p className="sub">Everything received, given out, counted and moved</p>
        </div>
      </div>

      {capped && (
        <p className="notice" role="status">
          This period has more than {ROW_CAP.toLocaleString()} entries, so the totals and the list below only cover the most recent
          ones. Choose a shorter period for exact totals. The charts cover the whole period.
        </p>
      )}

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
          ) : totals.length === 0 && counts.donations === 0 && counts.giveOuts === 0 && counts.counted === 0 ? (
            <div className="card">
              <p className="sub" style={{ margin: 0 }}>
                Nothing was recorded in this period
              </p>
            </div>
          ) : (
            <>
              <div className="impact">
                <div className="card stat">
                  <b style={bigNumber(counts.donations.toLocaleString())}>{counts.donations.toLocaleString()}</b>
                  <span>{counts.donations === 1 ? 'donation' : 'donations'} received</span>
                </div>
                <div className="card stat">
                  <b style={bigNumber(counts.giveOuts.toLocaleString())}>{counts.giveOuts.toLocaleString()}</b>
                  <span>{counts.giveOuts === 1 ? 'give-out' : 'give-outs'} to people</span>
                </div>
                {counts.counted > 0 && (
                  <div className="card stat">
                    <b style={bigNumber(counts.counted.toLocaleString())}>{counts.counted.toLocaleString()}</b>
                    <span>{counts.counted === 1 ? 'item' : 'items'} counted or imported</span>
                  </div>
                )}
                {(weights.inLb > 0 || weights.outLb > 0) && (
                  <>
                    <div className="card stat">
                      <b style={bigNumber(`${Math.round(weights.inLb).toLocaleString()} lb`)}>
                        {Math.round(weights.inLb).toLocaleString()}
                        <small> lb</small>
                      </b>
                      <span>came in</span>
                    </div>
                    <div className="card stat">
                      <b style={bigNumber(`${Math.round(weights.outLb).toLocaleString()} lb`)}>
                        {Math.round(weights.outLb).toLocaleString()}
                        <small> lb</small>
                      </b>
                      <span>went out</span>
                    </div>
                  </>
                )}
                {values.length > 0 && (
                  <div className="card stat">
                    <b style={bigNumber(values.map((v) => `$${Math.round(v.total).toLocaleString()}`).join(' + '))}>
                      {values.map((v) => `$${Math.round(v.total).toLocaleString()}`).join(' + ')}
                    </b>
                    <span>estimated worth, staff only</span>
                  </div>
                )}
              </div>
              {(weights.inLb > 0 || weights.outLb > 0) && (
                <p className="sub" style={{ marginTop: 8 }}>
                  Pounds count items whose weight is known
                </p>
              )}

              <div style={{ marginTop: 16 }}>
                <Trends
                  orgId={org.organizationId}
                  items={everyItem.map((i) => ({ id: i.id, name: i.name, category_id: i.category_id, unit: i.unit, piece_weight: i.piece_weight ?? null, piece_weight_unit: i.piece_weight_unit ?? null }))}
                  categories={data.categories.map((c) => ({ id: c.id, name: c.name }))}
                  needle={needle}
                  periodLabel={periodText}
                  refreshKey={stockSig}
                  parties={isStaff ? data.parties.map((p) => ({ id: p.id, name: p.name })) : undefined}
                  start={range === 'custom' ? (from ? new Date(from + 'T00:00:00') : null) : rangeStart(range)}
                  worthOn={isStaff && org.capabilities.includes('value')}
                />
              </div>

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
                        <th scope="col">Counted or imported</th>
                        {worthByCategory.size > 0 && <th scope="col">Worth received</th>}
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
                          <td>
                            {c.counted.length === 0 ? <span className="muted">none</span> : c.counted.map((u) => <div key={u}>{u}</div>)}
                          </td>
                          {worthByCategory.size > 0 && <td>{worthByCategory.get(c.category) ?? <span className="muted">none</span>}</td>}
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
          <label htmlFor="h-find" className="sr-only">Find an item</label>
          <input id="h-find" type="search" placeholder="Find an item, for example Pampers" value={find} onChange={(e) => { setFind(e.target.value); setShown(40); }} />
          {findTotals.length > 0 && <p className="notice">In this period: {findTotals.join(' · ')}</p>}
          {rows === null && <p className="sub">Loading…</p>}
          {rows !== null && activity.length === 0 && <p className="sub">Nothing in this period</p>}
          <ul>
            {activity.slice(0, shown).map((t) => (
              <li key={t.id} className="row" style={{ alignItems: 'flex-start' }}>
                <div className="grow">
                  {/* The words on the right say what kind of thing it was; the line here says what it was about */}
                  <b>
                    {describe(t)}
                    {undone.has(t.id) ? ' (undone)' : ''}
                  </b>
                  <small>
                    {when(t.created_at)}
                    {t.helper_name ? ` · by ${t.helper_name}` : ''}
                    {isStaff && t.reference ? ` · ref ${t.reference}` : ''}
                  </small>
                </div>
                {t.kind === 'receive' && !undone.has(t.id) && <Pill tone="ok">In</Pill>}
                {t.kind === 'give' && !undone.has(t.id) && <Pill tone="info">Out</Pill>}
                {t.kind === 'count' && !undone.has(t.id) && <Pill tone="ok">{isImport(t) ? 'Imported' : 'Counted'}</Pill>}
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
  program_id?: string | null;
}

function toPounds(qty: number, unit: string): number {
  const u = unit.trim().toLowerCase().replace(/\.$/, '');
  if (/^(kg|kgs|kilo|kilos|kilogram|kilograms)$/.test(u)) return qty * 2.20462;
  if (/^(g|gram|grams)$/.test(u)) return qty / 453.592;
  if (/^(oz|ounce|ounces)$/.test(u)) return qty / 16;
  return qty;
}
