import { ChangeEvent, FormEvent, useState } from 'react';
import { supabase } from '../lib/supabase';
import { download, parseCsv, toCsv, toImportRows, type ImportRow } from '../lib/csv';
import { friendlyError, rpc } from '../lib/post';
import { levelLabels, useStock, variantText } from '../lib/stock';
import { defaultReceiveFields, type Capability, type FieldMode, type ReceiveFields } from '../lib/org';
import { AddCategory, AddLocation } from '../components/Catalog';
import { useToast } from '../components/ui';
import { FeedbackInbox } from '../components/Feedback';
import { rangeStart, type RangeKey } from '../lib/range';

export function Settings() {
  const [setup, setSetup] = useState(false);
  return (
    <>
      <div className="head">
        <div>
          <h1>Settings</h1>
          <p className="sub">Reports and your data come first. Set-up options are below and rarely need changing.</p>
        </div>
      </div>
      <div className="grid">
        <ImportCard />
        <ExportCard />
        <ReceiveFieldsCard />
        <ProgramsCard />
        <FeedbackInbox />

        <section className="card" aria-labelledby="svc-h">
          <h2 id="svc-h">Personalized map service</h2>
          <p className="sub" style={{ fontSize: 15 }}>
            We can turn photos or a sketch of your space into a clean, labeled map for you, so new volunteers find things fast. Just ask.
          </p>
        </section>

        <section className="card setup" aria-labelledby="setup-h">
          <div className="setup-head">
            <div>
              <h2 id="setup-h">Set-up</h2>
              <p className="sub" style={{ marginTop: 2 }}>
                What is switched on, wording, categories and places. Usually done once. Nothing here deletes any history.
              </p>
            </div>
            <button className="btn alt sm" aria-expanded={setup} aria-controls="setup-body" onClick={() => setSetup((s) => !s)}>
              {setup ? 'Show less' : 'Show more'}
            </button>
          </div>
          {setup && (
            <div id="setup-body" className="grid" style={{ marginTop: 14 }}>
              <OrgSettings />
              <Categories />
              <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
                <AddLocation />
                <AddCategory />
              </div>
            </div>
          )}
        </section>
      </div>
    </>
  );
}

const receiveFieldRows: { key: keyof ReceiveFields; label: string; hint: string; canHide: boolean }[] = [
  { key: 'donor', label: 'Donor', hint: 'Who gave the donation. Used for thank-yous and donor history. Anonymous is allowed unless this is required.', canHide: false },
  { key: 'level', label: 'How full', hint: 'Out, low, okay or plenty. Helpful for things you do not count exactly.', canHide: true },
  { key: 'where', label: 'Which shelf or spot', hint: 'A shelf, or a spot on the map, inside the place the item is kept.', canHide: true },
  { key: 'minimum', label: 'Lowest amount to keep', hint: 'The number below which an item shows as running low. Asked only when an item is first added. Staff only.', canHide: true },
  { key: 'expiry', label: 'Best-before date (food)', hint: 'The date on the batch. Batches close to their date show up on the home screen so they get used or checked.', canHide: true },
  { key: 'frozen', label: 'Frozen on (food)', hint: 'The day food went into the freezer, since freezing gives it a new life. Pair it with a freezer as a place.', canHide: true },
];

// Admins and staff choose what is asked for when a donation is received, and what must be filled in.
function ReceiveFieldsCard() {
  const { org, reloadOrg } = useStock();
  const toast = useToast();
  const [fields, setFields] = useState<ReceiveFields>(org.receiveFields);
  const [busy, setBusy] = useState(false);
  if (org.role !== 'admin' && org.role !== 'staff') return null;
  const changed = JSON.stringify(fields) !== JSON.stringify(org.receiveFields);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await rpc('set_receive_fields', { org: org.organizationId, fields });
      await reloadOrg();
      toast('Saved.');
    } catch (err) {
      toast(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={save} aria-labelledby="rf-h">
      <h2 id="rf-h">What to ask when a donation comes in</h2>
      <p className="sub" style={{ fontSize: 15 }}>
        The amount and the place the items go into are always needed. For the rest, choose what is asked and what must be filled in.
        Optional details appear as small “+ Add” links on each item. Required details slow down a busy drop-off, so keep them for what you
        really use.
      </p>
      {receiveFieldRows.map((r) => (
        <div key={r.key} style={{ marginTop: 12 }}>
          <label htmlFor={`rf-${r.key}`}>{r.label}</label>
          <select
            id={`rf-${r.key}`}
            value={fields[r.key]}
            onChange={(e) => setFields((f) => ({ ...f, [r.key]: e.target.value as FieldMode }))}
          >
            {r.canHide && <option value="off">Do not ask</option>}
            <option value="optional">Ask, but it can be skipped</option>
            <option value="required">Required</option>
          </select>
          <small style={{ display: 'block', color: 'var(--mute)' }}>{r.hint}</small>
        </div>
      ))}
      <div style={{ display: 'flex', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
        <button className="btn" disabled={busy || !changed}>
          Save
        </button>
        <button type="button" className="btn alt" disabled={busy} onClick={() => setFields(defaultReceiveFields)}>
          Back to the suggested set-up
        </button>
      </div>
    </form>
  );
}

// Programs: separate pots of stock and drives inside one organization, for example when a program's food is paid for
// by its own funding and may not be given to another program. Places stay shared. The choice of program is made at the
// top of each screen; anything added while one is chosen belongs to it.
function ProgramsCard() {
  const { org, data, allItems, refresh } = useStock();
  const toast = useToast();
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  if (org.role !== 'admin' && org.role !== 'staff') return null;

  async function add(e: FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    setBusy(true);
    const { error } = await supabase.from('programs').insert({ organization_id: org.organizationId, name: n, note: note.trim() || null });
    setBusy(false);
    if (error) return toast(error.code === '23505' ? 'There is already a program with that name.' : 'Could not add it. ' + error.message);
    setName('');
    setNote('');
    await refresh();
    toast('Program added. Choose it at the top of the Inventory screen, then add its items.');
  }

  async function rename(id: string, next: string) {
    const n = next.trim();
    if (!n) return;
    const { error } = await supabase.from('programs').update({ name: n }).eq('id', id);
    if (error) return toast(error.code === '23505' ? 'There is already a program with that name.' : 'Could not rename it. ' + error.message);
    await refresh();
    toast('Renamed.');
  }

  // A program can only be removed while nothing belongs to it, so no stock or drive is ever left without a home
  async function remove(id: string) {
    const [i, d] = await Promise.all([
      supabase.from('items').select('id', { count: 'exact', head: true }).eq('program_id', id).is('archived_at', null),
      supabase.from('drives').select('id', { count: 'exact', head: true }).eq('program_id', id),
    ]);
    if ((i.count ?? 0) > 0 || (d.count ?? 0) > 0) return toast('Items or drives still belong to this program, so it cannot be removed.');
    const { error } = await supabase.from('programs').update({ archived_at: new Date().toISOString() }).eq('id', id);
    if (error) return toast('Could not remove it. ' + error.message);
    await refresh();
    toast('Program removed.');
  }

  return (
    <section className="card" aria-labelledby="prog-h">
      <h2 id="prog-h">Programs</h2>
      <p className="sub" style={{ fontSize: 15 }}>
        If one organization runs several programs from the same places, and what one program receives may not be used by another, give each
        its own program. A program has its own items, drives, needs and history, while the places stay shared. Choose a program at the top of a
        screen; anything you add there belongs to it. With no programs, nothing changes.
      </p>
      {data.programs.map((p) => (
        <div key={p.id} className="row" style={{ alignItems: 'flex-end' }}>
          <div className="grow">
            <label htmlFor={`pg-${p.id}`}>Name</label>
            <input id={`pg-${p.id}`} defaultValue={p.name} onBlur={(e) => e.target.value.trim() !== p.name && void rename(p.id, e.target.value)} />
            <small>
              {allItems.filter((i) => i.program_id === p.id).length} items{p.note ? ` · ${p.note}` : ''}
            </small>
          </div>
          <button type="button" className="btn alt sm" onClick={() => void remove(p.id)}>
            Remove
          </button>
        </div>
      ))}
      <form onSubmit={add} style={{ marginTop: 14 }}>
        <label htmlFor="pg-new">New program</label>
        <input id="pg-new" value={name} onChange={(e) => setName(e.target.value)} placeholder="Cambridge Neighborhood Table" maxLength={80} />
        <label htmlFor="pg-note">Note (optional)</label>
        <input id="pg-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Community meals. Funded separately" />
        <div style={{ marginTop: 12 }}>
          <button className="btn" disabled={busy || !name.trim()}>
            Add program
          </button>
        </div>
      </form>
    </section>
  );
}

const capabilityLabels: Record<string, string> = {
  stock: 'Supplies: receiving and keeping track',
  giveout: 'Giving supplies out',
  needs: 'Needs: what would help most',
  drives: 'Drives: promises, drop-off points and progress',
  supporters: 'Supporters: who helped before, contact details and reminders',
  value: 'Value: note what donations are worth, for your reports',
  maps: 'Map: where things are kept',
};

function OrgSettings() {
  const { org, refresh, reloadOrg } = useStock();
  const toast = useToast();
  const [label, setLabel] = useState(org.giveOutLabel);
  const [recheck, setRecheck] = useState('30');
  const [policy, setPolicy] = useState<'warn' | 'block'>('warn');
  const [caps, setCaps] = useState<Capability[]>(org.capabilities);
  const [hints, setHints] = useState<Record<string, string>>(org.levelHints);
  const [busy, setBusy] = useState(false);

  const toggle = (c: Capability) => setCaps((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]));

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await rpc('apply_setup', {
        org: org.organizationId,
        settings: {
          capabilities: caps,
          give_out_label: label,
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
        {(['stock', 'giveout', 'needs', 'drives', 'supporters', 'value', 'maps'] as Capability[]).map((c) => (
          <label key={c} className="sw">
            <input type="checkbox" checked={caps.includes(c)} onChange={() => toggle(c)} />
            <span>
              {capabilityLabels[c]}
              {c === 'value' && (
                <small style={{ display: 'block', fontWeight: 500, color: 'var(--mute)' }}>
                  Adds a “Worth about” box when staff receive a donation, and a value total in History. Volunteers never see it.
                </small>
              )}
            </span>
          </label>
        ))}
        <p className="sub">Switching something off only hides it. Nothing is deleted.</p>
      </fieldset>
      <label htmlFor="s-label">What do you call handing things out?</label>
      <input id="s-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Give out" />

      <fieldset style={{ border: 0, padding: 0, margin: '18px 0 0' }}>
        <legend style={{ fontWeight: 600, fontSize: 13 }}>What do the levels mean for you?</legend>
        <p className="sub" style={{ margin: '2px 0 8px', fontSize: 13 }}>
          Everyone who judges a level sees these words under the buttons, so they judge the same way. Change them to suit.
        </p>
        <div className="hintgrid">
          {(['out', 'low', 'okay', 'plenty'] as const).map((k) => (
            <div key={k}>
              <label htmlFor={`lh-${k}`}>{levelLabels[k]}</label>
              <input id={`lh-${k}`} value={hints[k] ?? ''} onChange={(e) => setHints((h) => ({ ...h, [k]: e.target.value }))} />
            </div>
          ))}
        </div>
      </fieldset>

      <label htmlFor="s-recheck">Call a count “old” after how many days?</label>
      <input id="s-recheck" inputMode="numeric" value={recheck} onChange={(e) => setRecheck(e.target.value)} />
      <label htmlFor="s-policy">If a give-out is more than we have on record</label>
      <select id="s-policy" value={policy} onChange={(e) => setPolicy(e.target.value as 'warn' | 'block')}>
        <option value="warn">Allow it, ask why, and flag the item for a recount (recommended)</option>
        <option value="block">Do not allow it</option>
      </select>
      <p className="sub" style={{ fontSize: 13 }}>
        This applies to everyone, not only volunteers. It usually means something was received but never written down. Allowing it keeps
        the line moving, and the reason is saved so someone can recount later
      </p>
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
      <p className="sub">Each category can ask for its own details, like brand, size or type, and can have its own count age.</p>
      <ul>
        {data.categories.map((c) => (
          <li key={c.id} className="line" style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.4fr) 140px' }}>
            <div>
              <b>{c.name}</b>
              <small style={{ display: 'block', color: 'var(--mute)' }}>
                {data.items.filter((i) => i.category_id === c.id).length} items
              </small>
              {data.items.filter((i) => i.category_id === c.id).length === 0 && (
                <button
                  type="button"
                  className="linkbtn danger"
                  onClick={() => {
                    // Hidden, not erased, so no history is lost
                    if (window.confirm(`Remove the category “${c.name}”? It has no items.`)) void update(c.id, { archived_at: new Date().toISOString() });
                  }}
                >
                  Remove
                </button>
              )}
            </div>
            <div>
              <label htmlFor={`ca-${c.id}`}>Details to record</label>
              <input
                id={`ca-${c.id}`}
                defaultValue={c.attribute_names.join(', ')}
                placeholder="brand, size, type"
                onBlur={(e) => {
                  const names = [...new Set(e.target.value.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean))];
                  if (names.join() === c.attribute_names.join()) return;
                  void update(c.id, { attribute_names: names });
                }}
              />
            </div>
            <div>
              <label htmlFor={`cr-${c.id}`}>Count is old after (days)</label>
              <input
                id={`cr-${c.id}`}
                inputMode="numeric"
                defaultValue={c.recheck_days ?? ''}
                placeholder="Org default"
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

type Cell = string | number | null;
type WhatKey = 'stock' | 'activity' | 'needs';

const kindWords: Record<string, string> = {
  receive: 'Received',
  give: 'Gave out',
  move: 'Moved',
  count: 'Counted',
  correct: 'Undone',
  assemble: 'Made',
};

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
        see, and never donor contact details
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
