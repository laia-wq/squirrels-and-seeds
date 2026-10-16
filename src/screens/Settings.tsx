import { ChangeEvent, FormEvent, useState } from 'react';
import { supabase } from '../lib/supabase';
import { download, parseCsv, toCsv, toImportRows, type ImportRow } from '../lib/csv';
import { friendlyError, rpc } from '../lib/post';
import { itemMode, levelLabels, modeLabels, useStock, variantText } from '../lib/stock';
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
        <ExportCard />
      </div>
    </>
  );
}

function OrgSettings() {
  const { org, refresh } = useStock();
  const toast = useToast();
  const [label, setLabel] = useState(org.giveOutLabel);
  const [noun, setNoun] = useState(org.recipientNoun);
  const [recheck, setRecheck] = useState('30');
  const [policy, setPolicy] = useState<'warn' | 'block'>('warn');
  const [caps, setCaps] = useState<Capability[]>(org.capabilities);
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
          recipient_noun: noun,
          recheck_days_default: Number(recheck) || 30,
          checkout_policy: policy,
        },
      });
      toast('Settings saved. Reload the page to see new wording everywhere.');
      await refresh();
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

function ExportCard() {
  const { data, org } = useStock();
  const toast = useToast();
  const place = (id: string) => data.locations.find((l) => l.id === id)?.name ?? '';
  const cat = (id: string) => data.categories.find((c) => c.id === id)?.name ?? '';

  function exportStock() {
    const out: (string | number | null)[][] = [
      ['category', 'name', 'variant', 'unit', 'tracking', 'location', 'quantity', 'status', 'level', 'note', 'as_of'],
    ];
    for (const item of data.items) {
      const mode = itemMode(item, data.categories);
      const base = [cat(item.category_id), item.name, variantText(item), item.unit, modeLabels[mode]];
      const rows: (string | number | null)[][] = [];
      for (const p of data.positions.filter((x) => x.item_id === item.id))
        rows.push([...base, place(p.location_id), p.balance, p.status, '', '', p.counted_at ?? '']);
      for (const l of data.levels.filter((x) => x.item_id === item.id))
        rows.push([...base, place(l.location_id), '', '', levelLabels[l.level], '', l.observed_at]);
      for (const n of data.notes.filter((x) => x.item_id === item.id))
        rows.push([...base, place(n.location_id), '', '', '', n.note, n.observed_at]);
      out.push(...(rows.length ? rows : [[...base, '', '', '', '', '', '']]));
    }
    download('stock.csv', toCsv(out));
  }

  async function exportActivity() {
    const { data: txns, error } = await supabase
      .from('transactions')
      .select('id, kind, created_at, reference, note, reverses_id, transaction_lines(item_id, description, quantity, unit, effect, from_location_id, to_location_id, override_reason, expected_quantity)')
      .eq('organization_id', org.organizationId)
      .order('created_at', { ascending: false })
      .limit(5000);
    if (error) return toast('Could not export. ' + error.message);
    const out: (string | number | null)[][] = [
      ['date', 'kind', 'item', 'quantity', 'unit', 'effect', 'from', 'to', 'reference', 'override_reason', 'expected_quantity', 'reverses'],
    ];
    for (const t of txns ?? []) {
      const lines = (t as unknown as { transaction_lines: { item_id: string | null; description: string | null; quantity: number | null; unit: string | null; effect: string; from_location_id: string | null; to_location_id: string | null; override_reason: string | null; expected_quantity: number | null }[] }).transaction_lines;
      for (const l of lines)
        out.push([
          t.created_at,
          t.kind,
          data.items.find((i) => i.id === l.item_id)?.name ?? l.description ?? '',
          l.quantity,
          l.unit,
          l.effect,
          l.from_location_id ? place(l.from_location_id) : '',
          l.to_location_id ? place(l.to_location_id) : '',
          t.reference,
          l.override_reason,
          l.expected_quantity,
          t.reverses_id,
        ]);
    }
    download('activity.csv', toCsv(out));
  }

  function exportNeeds() {
    const out: (string | number | null)[][] = [['what', 'urgency', 'quantity', 'unit', 'place', 'shareable', 'added']];
    for (const n of data.needs)
      out.push([
        n.title ?? data.items.find((i) => i.id === n.item_id)?.name ?? '',
        n.urgency,
        n.quantity,
        n.unit,
        n.location_id ? place(n.location_id) : '',
        n.shareable ? 'yes' : 'no',
        n.created_at,
      ]);
    download('needs.csv', toCsv(out));
  }

  return (
    <div className="card">
      <h2>Take your data with you</h2>
      <p className="sub">Plain CSV files that open in any spreadsheet. They include only what your role can see.</p>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button className="btn alt" onClick={exportStock}>
          Stock and levels
        </button>
        <button className="btn alt" onClick={() => void exportActivity()}>
          Everything that happened
        </button>
        <button className="btn alt" onClick={exportNeeds}>
          Needs
        </button>
      </div>
    </div>
  );
}
