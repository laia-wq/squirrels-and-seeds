import { ChangeEvent, FormEvent, useState } from 'react';
import { supabase } from '../lib/supabase';
import { download, parseCsv, toCsv, toImportRows, type ImportRow } from '../lib/csv';
import { friendlyError, rpc } from '../lib/post';
import { fmtQty, levelLabels, modeLabels, useStock, variantText } from '../lib/stock';
import type { Capability } from '../lib/org';
import type { Mode } from '../lib/types';
import { AddCategory, AddLocation } from '../components/Catalog';
import { useToast } from '../components/ui';

export function Settings() {
  return (
    <>
      <div className="head">
        <div>
          <h1>Settings</h1>
          <p className="sub">Wording, rules and your list of categories. Nothing here deletes any history.</p>
        </div>
      </div>
      <div className="grid">
        <OrgSettings />
        <Categories />
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
          <AddLocation />
          <AddCategory />
        </div>
        <ImportCard />
        <ImpactCard />
        <ExportCard />
      </div>
    </>
  );
}

function OrgSettings() {
  const { org, refresh, reloadOrg } = useStock();
  const toast = useToast();
  const [label, setLabel] = useState(org.giveOutLabel);
  const [noun, setNoun] = useState(org.recipientNoun);
  const [recheck, setRecheck] = useState('30');
  const [policy, setPolicy] = useState<'warn' | 'block'>('warn');
  const [caps, setCaps] = useState<Capability[]>(org.capabilities);
  const [hints, setHints] = useState<Record<string, string>>(org.levelHints);
  const [busy, setBusy] = useState(false);

  const toggle =(c: Capability) => setCaps((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]));

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await rpc('apply_setup', {
        org: org.organizationId,
        settings: {
          capabilities: caps,
          give_out_label: label,
          recipient_noun: noun,
          recheck_days_default: Number(recheck) || 30,
          checkout_policy: policy,
          level_hints: Object.fromEntries(Object.entries(hints).filter(([, v]) => v.trim() !== '')),
        },
      });
      await reloadOrg();
      await refresh();
      toast('Settings saved.');
    } catch (err) {
      toast(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={save}>
      <h2>Your organization</h2>
      <fieldset style={{ border: 0, padding: 0, margin: '8px 0 0' }}>
        <legend style={{ fontWeight: 600, fontSize: 13 }}>What is switched on</legend>
        {(['stock', 'giveout', 'needs', 'drives', 'supporters'] as Capability[]).map((c) => (
          <label key={c} className="sw">
            <input type="checkbox" checked={caps.includes(c)} onChange={() => toggle(c)} />
            {c === 'stock'
              ? 'Supplies: receiving and keeping track'
              : c === 'giveout'
                ? 'Giving supplies out'
                : c === 'needs'
                  ? 'Needs: what would help most'
                  : c === 'drives'
                    ? 'Drives: promises, drop-off points and progress'
                    : 'Supporters: who helped before, and reminders'}
          </label>
        ))}
        <p className="sub">Switching something off only hides it. Nothing is deleted.</p>
      </fieldset>
      <label htmlFor="s-label">What do you call handing things out?</label>
      <input id="s-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Give out" />
      <label htmlFor="s-noun">Who are things given to? (leave blank if it does not fit)</label>
      <input id="s-noun" value={noun} onChange={(e) => setNoun(e.target.value)} placeholder="family" />
      <fieldset style={{ border: 0, padding: 0, margin: '16px 0 0' }}>
        <legend style={{ fontWeight: 600, fontSize: 13 }}>What do Low, Okay and Plenty mean here? (optional)</legend>
        <p className="sub" style={{ margin: '2px 0 6px' }}>
          Write it your way so everyone judges the same, for example “Low: less than a week’s worth”. It shows under the level buttons.
        </p>
        {(['out', 'low', 'okay', 'plenty'] as const).map((k) => (
          <div key={k}>
            <label htmlFor={`lh-${k}`}>{levelLabels[k]} means</label>
            <input
              id={`lh-${k}`}
              value={hints[k] ?? ''}
              placeholder={{ out: 'None left', low: 'Under a week of supply', okay: 'About a month', plenty: 'More than we can use soon' }[k]}
              onChange={(e) => setHints((h) => ({ ...h, [k]: e.target.value }))}
            />
          </div>
        ))}
      </fieldset>
      <label htmlFor="s-recheck">Check things again after how many days?</label>
      <input id="s-recheck" inputMode="numeric" value={recheck} onChange={(e) => setRecheck(e.target.value)} />
      <label htmlFor="s-policy">If someone gives out more than the records show</label>
      <select id="s-policy" value={policy} onChange={(e) => setPolicy(e.target.value as 'warn' | 'block')}>
        <option value="warn">Allow it, ask for a reason, and flag a recount (recommended)</option>
        <option value="block">Do not allow it</option>
      </select>
      <button className="btn" style={{ marginTop: 14 }} disabled={busy}>
        Save settings
      </button>
    </form>
  );
}

function Categories() {
  const { data, refresh } = useStock();
  const toast = useToast();
  if (data.categories.length === 0) return null;

  async function update(id: string, patch: Record<string, unknown>) {
    const { error } = await supabase.from('categories').update(patch).eq('id', id);
    if (error) return toast('Could not save. ' + error.message);
    await refresh();
    toast('Saved.');
  }

  return (
    <div className="card">
      <h2>Categories</h2>
      <p className="sub">The tracking mode here is the default for every item in the category. An item can still be set differently.</p>
      <ul>
        {data.categories.map((c) => (
          <li key={c.id} className="line" style={{ gridTemplateColumns: '1fr 1fr 110px' }}>
            <div>
              <b>{c.name}</b>
              <small style={{ display: 'block', color: 'var(--mute)' }}>
                {data.items.filter((i) => i.category_id === c.id).length} items
              </small>
            </div>
            <div>
              <label htmlFor={`cm-${c.id}`}>Tracking</label>
              <select id={`cm-${c.id}`} value={c.default_mode} onChange={(e) => void update(c.id, { default_mode: e.target.value as Mode })}>
                {(Object.keys(modeLabels) as Mode[]).map((m) => (
                  <option key={m} value={m}>
                    {modeLabels[m]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={`cr-${c.id}`}>Check after (days)</label>
              <input
                id={`cr-${c.id}`}
                inputMode="numeric"
                defaultValue={c.recheck_days ?? ''}
                placeholder="default"
                onBlur={(e) => {
                  const v = e.target.value.trim() === '' ? null : Number(e.target.value);
                  if (v === c.recheck_days) return;
                  if (v !== null && (!Number.isFinite(v) || v <= 0)) return toast('Enter a whole number of days.');
                  void update(c.id, { recheck_days: v });
                }}
              />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ImportCard() {
  const { org, refresh } = useStock();
  const toast = useToast();
  const [rows, setRows] = useState<ImportRow[] | null>(null);
  const [fileName, setFileName] = useState('');
  const [problems, setProblems] = useState<{ row: number; message: string }[]>([]);
  const [busy, setBusy] = useState(false);

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setProblems([]);
    setRows(null);
    if (!file) return;
    setFileName(file.name);
    const { rows: parsed, missing } = toImportRows(parseCsv(await file.text()));
    if (missing.length > 0) {
      setProblems([{ row: 1, message: `The first row needs these columns: ${missing.join(', ')}` }]);
      return;
    }
    setRows(parsed);
  }

  async function run() {
    if (!rows) return;
    setBusy(true);
    try {
      const res = await rpc<{
        ok: boolean;
        errors?: { row: number; message: string }[];
        items_created?: number;
        items_existing?: number;
        categories_created?: number;
        counted?: number;
      }>('import_items', { org: org.organizationId, rows });
      if (!res.ok) {
        setProblems(res.errors ?? []);
        return;
      }
      setRows(null);
      setFileName('');
      await refresh();
      toast(
        `Imported: ${res.items_created} new items, ${res.items_existing} already there, ${res.counted} opening counts.`,
      );
    } catch (err) {
      toast(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <h2>Bring in a spreadsheet</h2>
      <p className="sub">
        Save your sheet as CSV. Columns: <b>category</b>, <b>name</b>, and optionally variant, unit, minimum, location and quantity. A
        quantity is an opening count for that place. Leave it empty if you do not know: unknown is not zero.
      </p>
      <button
        className="btn alt sm"
        onClick={() =>
          download(
            'squirrels-and-seeds-import-template.csv',
            toCsv([
              ['category', 'name', 'variant', 'unit', 'minimum', 'location', 'quantity'],
              ['Diapers', 'Pampers', 'Size 3', 'packages', '10', 'Storefront', '24'],
              ['Formula', 'Enfamil', 'Stage 1', 'containers', '', '', ''],
            ]),
          )
        }
      >
        Download an example
      </button>
      <label htmlFor="csv-file">Choose a CSV file</label>
      <input id="csv-file" type="file" accept=".csv,text/csv" onChange={(e) => void onFile(e)} />
      {rows && (
        <p className="notice">
          {fileName}: {rows.length} rows ready. Nothing is saved until you import, and nothing is saved at all if any row has a problem.
        </p>
      )}
      {problems.length > 0 && (
        <div className="notice error" role="alert">
          <b>Nothing was imported. Please fix these and try again:</b>
          <ul style={{ margin: '6px 0 0 18px', listStyle: 'disc' }}>
            {problems.slice(0, 25).map((p, i) => (
              <li key={i}>
                Row {p.row}: {p.message}
              </li>
            ))}
          </ul>
          {problems.length > 25 && <p>…and {problems.length - 25} more.</p>}
        </div>
      )}
      <button className="btn" style={{ marginTop: 12 }} disabled={!rows || busy} onClick={() => void run()}>
        Import
      </button>
    </div>
  );
}

// Totals only: what came in and what went out, by category and unit. It never lists
// donors, references, notes or anything that could point to a person or household.
// Different units are never added together.
function ImpactCard() {
  const { data, org } = useStock();
  const toast = useToast();
  const [range, setRange] = useState<RangeKey>('year');
  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState<{ category: string; unit: string; inQty: number; outQty: number }[] | null>(null);

  async function build() {
    setBusy(true);
    try {
      const start = rangeStart(range);
      const totals = new Map<string, { category: string; unit: string; inQty: number; outQty: number }>();
      const reversed = new Set<string>();
      const found: { id: string; kind: string; lines: { item_id: string | null; category_id: string | null; quantity: number | null; unit: string | null }[] }[] = [];
      for (let offset = 0; ; offset += 1000) {
        let q = supabase
          .from('transactions')
          .select('id, kind, reverses_id, transaction_lines(item_id, category_id, quantity, unit)')
          .eq('organization_id', org.organizationId)
          .in('kind', ['receive', 'give', 'correct'])
          .order('created_at', { ascending: false })
          .range(offset, offset + 999);
        if (start) q = q.gte('created_at', start.toISOString());
        const { data: page, error } = await q;
        if (error) throw error;
        for (const t of page ?? []) {
          const row = t as unknown as { id: string; kind: string; reverses_id: string | null; transaction_lines: (typeof found)[number]['lines'] };
          if (row.reverses_id) reversed.add(row.reverses_id);
          else found.push({ id: row.id, kind: row.kind, lines: row.transaction_lines });
        }
        if ((page ?? []).length < 1000) break;
      }
      for (const t of found) {
        if (reversed.has(t.id)) continue;
        for (const l of t.lines) {
          if (l.quantity === null || !l.unit) continue;
          const item = data.items.find((i) => i.id === l.item_id);
          const catId = item?.category_id ?? l.category_id;
          const category = data.categories.find((c) => c.id === catId)?.name ?? 'Not sorted yet';
          const key = `${category}|${l.unit}`;
          const cur = totals.get(key) ?? { category, unit: l.unit, inQty: 0, outQty: 0 };
          if (t.kind === 'receive') cur.inQty += l.quantity;
          else cur.outQty += l.quantity;
          totals.set(key, cur);
        }
      }
      setRows([...totals.values()].sort((a, b) => a.category.localeCompare(b.category)));
    } catch (e) {
      toast('Could not build the summary. ' + friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  const label = { today: 'today', week: 'this week', month: 'this month', year: 'this year', custom: '', all: 'since the start' }[range];
  const text = rows
    ? `${org.organizationName}: ${label}\n` +
      rows
        .map((r) => `${r.category}: ${fmtQty(r.inQty)} ${r.unit} received, ${fmtQty(r.outQty)} ${r.unit} given out`)
        .join('\n')
    : '';

  return (
    <div className="card">
      <h2>Impact summary</h2>
      <p className="sub">
        Totals for a report or a thank-you. It shows only amounts by category: no donor names, no references, nothing about the people
        you serve. Counts in different units (cans, pounds) are listed separately and never added together.
      </p>
      <label htmlFor="im-range">Which period?</label>
      <select id="im-range" value={range} onChange={(e) => { setRange(e.target.value as RangeKey); setRows(null); }}>
        <option value="month">This month</option>
        <option value="year">This year</option>
        <option value="all">Everything, from the start</option>
      </select>
      <button className="btn" style={{ marginTop: 12 }} disabled={busy} onClick={() => void build()}>
        {busy ? 'Working…' : 'Build summary'}
      </button>
      {rows && (
        <>
          {rows.length === 0 ? (
            <p className="sub">Nothing with a quantity was recorded in this period.</p>
          ) : (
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
                {rows.map((r) => (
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
          )}
          {rows.length > 0 && (
            <button
              className="btn alt sm"
              onClick={() => {
                void navigator.clipboard.writeText(text).then(
                  () => toast('Copied.'),
                  () => toast('Could not copy.'),
                );
              }}
            >
              Copy as text
            </button>
          )}
        </>
      )}
    </div>
  );
}
type Cell = string | number | null;
type RangeKey = 'today' | 'week' | 'month' | 'year' | 'custom' | 'all';
type WhatKey = 'stock' | 'activity' | 'needs';

const kindWords: Record<string, string> = {
  receive: 'Received',
  give: 'Gave out',
  move: 'Moved',
  count: 'Counted',
  correct: 'Undone',
  assemble: 'Made',
};

function rangeStart(range: RangeKey): Date | null {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  if (range === 'week') d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // Monday
  else if (range === 'month') d.setDate(1);
  else if (range === 'year') d.setMonth(0, 1);
  else if (range !== 'today') return null;
  return d;
}

function ExportCard() {
  const { data, org } = useStock();
  const toast = useToast();
  const [what, setWhat] = useState<WhatKey>('stock');
  const [range, setRange] = useState<RangeKey>('month');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const place = (id: string) => data.locations.find((l) => l.id === id)?.name ?? '';
  const cat = (id: string) => data.categories.find((c) => c.id === id)?.name ?? '';
  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : '');
  const manyPlaces = data.locations.filter((l) => l.holds_stock).length > 1;

  function exportStock() {
    const head = ['Category', 'Item', 'Brand, size or type', 'Counted in', ...(manyPlaces ? ['Place'] : []), 'How many', 'Count status', 'Level', 'Where to find it', 'Last checked'];
    const out: Cell[][] = [head];
    const status: Record<string, string> = {
      fresh: 'Counted recently',
      stale: 'Count is old',
      not_verified: 'Not counted yet',
      recount_needed: 'Recount needed',
    };
    for (const item of data.items) {
      const base: Cell[] = [cat(item.category_id), item.name, variantText(item), item.unit];
      const rows: Cell[][] = [];
      const placeCell = (id: string): Cell[] => (manyPlaces ? [place(id)] : []);
      for (const p of data.positions.filter((x) => x.item_id === item.id))
        rows.push([...base, ...placeCell(p.location_id), p.balance, status[p.status] ?? p.status, '', '', when(p.counted_at)]);
      for (const l of data.levels.filter((x) => x.item_id === item.id))
        rows.push([...base, ...placeCell(l.location_id), '', '', levelLabels[l.level], '', when(l.observed_at)]);
      for (const n of data.notes.filter((x) => x.item_id === item.id))
        rows.push([...base, ...placeCell(n.location_id), '', '', '', n.note, when(n.observed_at)]);
      out.push(...(rows.length ? rows : [[...base, ...(manyPlaces ? [''] : []), '', '', '', '', '']]));
    }
    download('stock-and-levels.csv', toCsv(out));
  }

  async function exportActivity() {
    let start = rangeStart(range);
    let end: Date | null = null;
    if (range === 'custom') {
      start = from ? new Date(from + 'T00:00:00') : null;
      end = to ? new Date(to + 'T23:59:59') : null;
    }
    const out: Cell[][] = [
      ['Date and time', 'What happened', 'Item or description', 'How many', 'Counted in', 'Added to the count?', ...(manyPlaces ? ['From', 'To'] : []), 'Reference', 'Reason for giving out extra', 'Expected before the count', 'Undoes an earlier entry?'],
    ];
    // Fetch in pages so large histories are never silently cut off.
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      let query = supabase
        .from('transactions')
        .select('id, kind, created_at, reference, note, reverses_id, transaction_lines(item_id, description, quantity, unit, effect, from_location_id, to_location_id, override_reason, expected_quantity)')
        .eq('organization_id', org.organizationId)
        .order('created_at', { ascending: false })
        .range(offset, offset + pageSize - 1);
      if (start) query = query.gte('created_at', start.toISOString());
      if (end) query = query.lte('created_at', end.toISOString());
      const { data: txns, error } = await query;
      if (error) throw error;
      for (const t of txns ?? []) {
        const lines = (t as unknown as { transaction_lines: { item_id: string | null; description: string | null; quantity: number | null; unit: string | null; effect: string; from_location_id: string | null; to_location_id: string | null; override_reason: string | null; expected_quantity: number | null }[] }).transaction_lines;
        for (const l of lines)
          out.push([
            when(t.created_at),
            kindWords[t.kind] ?? t.kind,
            data.items.find((i) => i.id === l.item_id)?.name ?? l.description ?? '',
            l.quantity,
            l.unit,
            l.effect === 'ledger' ? 'Yes' : 'No, history only',
            ...(manyPlaces ? [l.from_location_id ? place(l.from_location_id) : '', l.to_location_id ? place(l.to_location_id) : ''] : []),
            t.reference,
            l.override_reason,
            l.expected_quantity,
            t.reverses_id ? 'Yes' : '',
          ]);
      }
      if ((txns ?? []).length < pageSize) break;
    }
    download('what-happened.csv', toCsv(out));
  }

  function exportNeeds() {
    const out: Cell[][] = [['What', 'How urgent', 'How many', 'Counted in', ...(manyPlaces ? ['Place'] : []), 'OK to share publicly?', 'Added']];
    for (const n of data.needs)
      out.push([
        n.title ?? data.items.find((i) => i.id === n.item_id)?.name ?? '',
        n.urgency === 'urgent' ? 'Urgent' : n.urgency === 'low' ? 'Low' : 'Normal',
        n.quantity,
        n.unit,
        ...(manyPlaces ? [n.location_id ? place(n.location_id) : ''] : []),
        n.shareable ? 'Yes' : 'No',
        when(n.created_at),
      ]);
    download('needs.csv', toCsv(out));
  }

  async function run() {
    setBusy(true);
    try {
      if (what === 'stock') exportStock();
      else if (what === 'needs') exportNeeds();
      else await exportActivity();
    } catch (e) {
      toast('Could not export. ' + friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <h2>Take your data with you</h2>
      <p className="sub">
        Downloads a spreadsheet file (CSV) that opens in Excel, Numbers or Google Sheets. It includes only what your role is allowed to
        see, and never donor contact details.
      </p>
      <label htmlFor="ex-what">What do you want?</label>
      <select id="ex-what" value={what} onChange={(e) => setWhat(e.target.value as WhatKey)}>
        <option value="stock">What we have now: every item, its count and its level</option>
        <option value="activity">What happened: donations, give-outs, moves and counts</option>
        <option value="needs">The needs list</option>
      </select>
      {what === 'activity' && (
        <>
          <label htmlFor="ex-range">Which dates?</label>
          <select id="ex-range" value={range} onChange={(e) => setRange(e.target.value as RangeKey)}>
            <option value="today">Today</option>
            <option value="week">This week</option>
            <option value="month">This month</option>
            <option value="year">This year</option>
            <option value="custom">Pick dates</option>
            <option value="all">Everything, from the start</option>
          </select>
          {range === 'custom' && (
            <div className="bagrow">
              <div>
                <label htmlFor="ex-from">From</label>
                <input id="ex-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
              </div>
              <div>
                <label htmlFor="ex-to">To</label>
                <input id="ex-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
              </div>
            </div>
          )}
        </>
      )}
      <button className="btn" style={{ marginTop: 14 }} disabled={busy} onClick={() => void run()}>
        {busy ? 'Preparing…' : 'Download'}
      </button>
    </div>
  );
}
