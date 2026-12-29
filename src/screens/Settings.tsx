import { ChangeEvent, FormEvent, KeyboardEvent, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { download, parseCsv, toCsv, toImportRows, type ImportRow } from '../lib/csv';
import { friendlyError, rpc } from '../lib/post';
import { loadGiveLog } from '../lib/givelog';
import { levelLabels, useStock, variantText } from '../lib/stock';
import { defaultReceiveFields, type Capability, type FieldMode, type ReceiveFields } from '../lib/org';
import { AddCategory, AddLocation } from '../components/Catalog';
import { useToast } from '../components/ui';
import { FeedbackInbox } from '../components/Feedback';
import { rangeStart, type RangeKey } from '../lib/range';

type TabId = 'ask' | 'alerts' | 'org' | 'data';

// Four tabs instead of one long page: what is asked at the counter, alerts, how the organization is set up, and data in and out.
// A tab appears only for people who can use it. Arrow keys move between tabs.
export function Settings() {
  const { org } = useStock();
  const staff = org.role === 'admin' || org.role === 'staff';
  const admin = org.role === 'admin' && !org.readOnly;
  const tabs: { id: TabId; label: string }[] = [
    ...(staff ? [{ id: 'ask' as const, label: 'What to ask' }] : []),
    ...(admin ? [{ id: 'alerts' as const, label: 'Alerts' }] : []),
    { id: 'org', label: 'Organization' },
    { id: 'data', label: 'Data' },
  ];
  const [tab, setTab] = useState<TabId>(tabs[0].id);

  function onKey(e: KeyboardEvent) {
    const at = tabs.findIndex((t) => t.id === tab);
    const to = e.key === 'ArrowRight' ? at + 1 : e.key === 'ArrowLeft' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    const next = tabs[(to + tabs.length) % tabs.length].id;
    setTab(next);
    window.setTimeout(() => document.getElementById(`st-${next}`)?.focus(), 0);
  }

  return (
    <>
      <div className="head">
        <div>
          <h1>Settings</h1>
        </div>
      </div>
      <div className="chips" role="tablist" aria-label="Settings" style={{ marginBottom: 18 }} onKeyDown={onKey}>
        {tabs.map((t) => (
          <button
            key={t.id}
            className="chip"
            role="tab"
            id={`st-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls="st-panel"
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div id="st-panel" role="tabpanel" aria-labelledby={`st-${tab}`} className="grid">
        {tab === 'ask' && <AskCard />}
        {tab === 'alerts' && <AlertsCard />}
        {tab === 'org' && (
          <>
            <OrgSettings />
            <ProgramsCard />
            <AddLocation />
            <Categories />
            {!org.readOnly && <FeedbackInbox />}
            <p className="sub" style={{ fontSize: 14 }}>
              Want your space on the map? Send us scans or videos and we’ll turn them into a labeled 2D map. Just ask.
            </p>
          </>
        )}
        {tab === 'data' && (
          <>
            <ImportCard />
            <ExportCard />
          </>
        )}
      </div>
    </>
  );
}

const receiveFieldRows: { key: keyof ReceiveFields; label: string; hint: string; canHide: boolean }[] = [
  { key: 'donor', label: 'Who gave it', hint: 'Used for thank-yous and donor history.', canHide: false },
  { key: 'level', label: 'How full', hint: 'Out, low, okay or plenty.', canHide: true },
  { key: 'where', label: 'Which shelf or spot', hint: 'A shelf, or a spot on the map, inside the place.', canHide: true },
  { key: 'minimum', label: 'Lowest amount to keep', hint: 'Shows as low below this. Asked once, when an item is first added. Staff only.', canHide: true },
  { key: 'expiry', label: 'Best-before date', hint: 'Batches near their date show on the home screen.', canHide: true },
  { key: 'frozen', label: 'Date frozen', hint: 'The day food went into the freezer.', canHide: true },
];

function AskRow(props: { id: string; label: string; hint: string; value: FieldMode; canHide: boolean; onChange: (v: FieldMode) => void }) {
  return (
    <div className="askrow">
      <div>
        <label htmlFor={props.id}>{props.label}</label>
        <small>{props.hint}</small>
      </div>
      <select id={props.id} value={props.value} onChange={(e) => props.onChange(e.target.value as FieldMode)}>
        {props.canHide && <option value="off">Don’t ask</option>}
        <option value="optional">Ask, can skip</option>
        <option value="required">Required</option>
      </select>
    </div>
  );
}

// What is asked when a donation comes in and when something is given out, and what must be filled in. One card, one Save.
function AskCard() {
  const { org, reloadOrg } = useStock();
  const toast = useToast();
  const [fields, setFields] = useState<ReceiveFields>(org.receiveFields);
  const [recipient, setRecipient] = useState<FieldMode>(org.giveFields.recipient);
  const [busy, setBusy] = useState(false);
  if (org.role !== 'admin' && org.role !== 'staff') return null;
  const receiveChanged = JSON.stringify(fields) !== JSON.stringify(org.receiveFields);
  const giveChanged = recipient !== org.giveFields.recipient;

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (receiveChanged) await rpc('set_receive_fields', { org: org.organizationId, fields });
      if (giveChanged) await rpc('set_give_fields', { org: org.organizationId, fields: { recipient } });
      await reloadOrg();
      toast('Saved.');
    } catch (err) {
      toast(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={save} aria-labelledby="ask-h">
      <h2 id="ask-h">What to ask</h2>
      <h3 className="askhead">When a donation comes in</h3>
      <p className="sub" style={{ margin: '0 0 4px', fontSize: 14 }}>The item, amount and place are always asked.</p>
      {receiveFieldRows.map((r) => (
        <AskRow
          key={r.key}
          id={`rf-${r.key}`}
          label={r.label}
          hint={r.hint}
          canHide={r.canHide}
          value={fields[r.key]}
          onChange={(v) => setFields((f) => ({ ...f, [r.key]: v }))}
        />
      ))}
      <h3 className="askhead">When giving out</h3>
      <AskRow
        id="gf-recipient"
        label="Who received it"
        hint="Initials or a case number, not full names. Shows in the give-out log."
        canHide
        value={recipient}
        onChange={setRecipient}
      />
      <div style={{ display: 'flex', gap: 12, marginTop: 16, flexWrap: 'wrap', alignItems: 'center' }}>
        <button className="btn" disabled={busy || (!receiveChanged && !giveChanged)}>
          Save
        </button>
        <button type="button" className="linkbtn" disabled={busy} onClick={() => setFields(defaultReceiveFields)}>
          Use the suggested set-up
        </button>
      </div>
    </form>
  );
}

// Running-low alerts: an email, and optionally a Microsoft Teams message, when something becomes low
function AlertsCard() {
  const { org } = useStock();
  const toast = useToast();
  const [loaded, setLoaded] = useState(false);
  const [emails, setEmails] = useState('');
  const [hook, setHook] = useState('');
  const [saved, setSaved] = useState({ emails: '', hook: '' });
  const [busy, setBusy] = useState(false);
  const admin = org.role === 'admin' && !org.readOnly;

  useEffect(() => {
    if (!admin) return;
    let live = true;
    void supabase
      .from('org_alerts')
      .select('emails,teams_webhook')
      .eq('organization_id', org.organizationId)
      .maybeSingle()
      .then(({ data: row }) => {
        if (!live) return;
        const r = row as { emails: string[]; teams_webhook: string | null } | null;
        const state = { emails: (r?.emails ?? []).join('\n'), hook: r?.teams_webhook ?? '' };
        setEmails(state.emails);
        setHook(state.hook);
        setSaved(state);
        setLoaded(true);
      });
    return () => {
      live = false;
    };
  }, [admin, org.organizationId]);

  if (!admin) return null;
  const changed = emails !== saved.emails || hook !== saved.hook;

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const list = emails.split(/[\s,;]+/).filter(Boolean);
      await rpc('set_stock_alerts', { org: org.organizationId, emails: list, teams_webhook: hook.trim() || null });
      setSaved({ emails: list.join('\n'), hook: hook.trim() });
      setEmails(list.join('\n'));
      toast('Saved.');
    } catch (err) {
      toast(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    setBusy(true);
    try {
      const ok = await rpc<boolean>('send_test_stock_alert', { org: org.organizationId });
      toast(ok ? 'Test sent. It can take a minute to arrive.' : 'Nothing could be sent. Check the addresses and try again.');
    } catch (err) {
      toast(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={save} aria-labelledby="al-h">
      <h2 id="al-h">Running-low alerts</h2>
      <p className="sub" style={{ fontSize: 15 }}>
        When something drops to its lowest amount, we send one message listing everything that is low. It repeats once a week while it stays low, and is only sent in the daytime.
      </p>
      <label htmlFor="al-emails">Email addresses (one per line)</label>
      <textarea id="al-emails" rows={3} disabled={!loaded} value={emails} onChange={(e) => setEmails(e.target.value)} />
      <label htmlFor="al-hook">Microsoft Teams address (optional)</label>
      <input
        id="al-hook"
        type="url"
        disabled={!loaded}
        value={hook}
        placeholder="https://…logic.azure.com/…"
        onChange={(e) => setHook(e.target.value)}
      />
      <small style={{ display: 'block', color: 'var(--mute)' }}>
        In Teams, open the channel’s menu, choose Workflows, and pick “Post to a channel when a webhook request is received”. Paste the address it gives you.
      </small>
      <div style={{ display: 'flex', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
        <button className="btn" disabled={busy || !loaded || !changed}>
          Save
        </button>
        <button
          type="button"
          className="btn alt"
          disabled={busy || !loaded || changed || (emails.trim() === '' && hook.trim() === '')}
          onClick={() => void test()}
        >
          Send a test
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
      <p className="sub" style={{ fontSize: 15 }}>Each program has its own items, drives, needs and history. Places are shared.</p>
      {data.programs.map((p) => (
        <div key={p.id} className="row" style={{ alignItems: 'center', gap: 12 }}>
          <label className="sr-only" htmlFor={`pg-${p.id}`}>
            Program name
          </label>
          <input
            id={`pg-${p.id}`}
            className="grow"
            defaultValue={p.name}
            onBlur={(e) => e.target.value.trim() !== p.name && void rename(p.id, e.target.value)}
          />
          <small style={{ whiteSpace: 'nowrap' }}>{allItems.filter((i) => i.program_id === p.id).length} items</small>
          <button type="button" className="subtle" style={{ color: '#9a3a22' }} onClick={() => void remove(p.id)}>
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
      <h2>Features</h2>
      <fieldset style={{ border: 0, padding: 0, margin: '8px 0 0' }}>
        <legend style={{ fontWeight: 600, fontSize: 13 }}>What is switched on</legend>
        {(['stock', 'giveout', 'needs', 'drives', 'supporters', 'value', 'maps'] as Capability[]).map((c) => (
          <label key={c} className="sw">
            <input type="checkbox" checked={caps.includes(c)} onChange={() => toggle(c)} />
            <span>
              {capabilityLabels[c]}
              {c === 'value' && (
                <small style={{ display: 'block', fontWeight: 500, color: 'var(--mute)' }}>
                  Staff only. Adds a worth to donations and a total in History.
                </small>
              )}
            </span>
          </label>
        ))}
      </fieldset>
      <label htmlFor="s-label">What do you call handing things out?</label>
      <input id="s-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Give out" />

      {/* Rarely changed, so it stays folded away until someone wants it */}
      <details className="more">
        <summary>Counting and wording</summary>
        <label htmlFor="s-recheck">Call a count “old” after how many days?</label>
        <input id="s-recheck" inputMode="numeric" value={recheck} onChange={(e) => setRecheck(e.target.value)} />
        <label htmlFor="s-policy">If a give-out is more than we have on record</label>
        <select id="s-policy" value={policy} onChange={(e) => setPolicy(e.target.value as 'warn' | 'block')}>
          <option value="warn">Allow it, ask why, and flag it for a recount (recommended)</option>
          <option value="block">Do not allow it</option>
        </select>
        <fieldset style={{ border: 0, padding: 0, margin: '18px 0 0' }}>
          <legend style={{ fontWeight: 600, fontSize: 13 }}>What do the levels mean for you?</legend>
          <p className="sub" style={{ margin: '2px 0 8px', fontSize: 13 }}>Shown under the level buttons.</p>
          <div className="hintgrid">
            {(['out', 'low', 'okay', 'plenty'] as const).map((k) => (
              <div key={k}>
                <label htmlFor={`lh-${k}`}>{levelLabels[k]}</label>
                <input id={`lh-${k}`} value={hints[k] ?? ''} onChange={(e) => setHints((h) => ({ ...h, [k]: e.target.value }))} />
              </div>
            ))}
          </div>
        </fieldset>
      </details>
      <button className="btn" style={{ marginTop: 16 }} disabled={busy}>
        Save
      </button>
    </form>
  );
}

function Categories() {
  const { data, refresh } = useStock();
  const toast = useToast();
  if (data.categories.length === 0) return <AddCategory />;

  async function update(id: string, patch: Record<string, unknown>) {
    const { error } = await supabase.from('categories').update(patch).eq('id', id);
    if (error) return toast('Could not save. ' + error.message);
    await refresh();
    toast('Saved.');
  }

  return (
    <div className="card">
      <h2>Categories</h2>
      <AddCategory inline />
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
        A CSV with <b>category</b> and <b>name</b>, and optionally variant, unit, minimum, location, quantity and program.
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
          {fileName}: {rows.length} rows ready.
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
type WhatKey = 'stock' | 'activity' | 'needs' | 'givelog';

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

  // One row per item handed out: when, who handed it out, what and how much
  async function exportGiveLog() {
    const entries = await loadGiveLog(org.organizationId, 10000);
    const out: Cell[][] = [['Date and time', 'Who gave it out', 'Item', 'Brand, size or type', 'How many', 'Counted in', org.giveFields.recipient === 'off' ? 'Reference' : 'Given to']];
    for (const e of entries)
      for (const l of e.lines) {
        const item = data.items.find((i) => i.id === l.item_id);
        out.push([when(e.at), e.who, item?.name ?? l.description ?? '', item ? variantText(item) : '', l.quantity, l.unit, e.reference]);
      }
    download('who-gave-out-what.csv', toCsv(out));
  }

  async function run() {
    setBusy(true);
    try {
      if (what === 'givelog') await exportGiveLog();
      else if (what === 'stock') exportStock();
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
      <h2>Export your data</h2>
      <label htmlFor="ex-what">Export</label>
      <select id="ex-what" value={what} onChange={(e) => setWhat(e.target.value as WhatKey)}>
        <option value="stock">Current stock</option>
        <option value="activity">Donations, give-outs, moves and counts</option>
        <option value="needs">Needs list</option>
        {org.role !== 'volunteer' && org.role !== 'station' && <option value="givelog">Who gave out what</option>}
      </select>
      {what === 'activity' && (
        <>
          <label htmlFor="ex-range">Dates</label>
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
