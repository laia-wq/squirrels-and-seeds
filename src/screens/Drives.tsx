import { FormEvent, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { friendlyError, rpc } from '../lib/post';
import { fmtQty, useStock, variantText } from '../lib/stock';
import type { Drive, Pledge } from '../lib/types';
import { PartyPicker } from '../components/PartyPicker';
import { Modal, Pill, useToast } from '../components/ui';

const fmtDate = (d: string | null) =>
  d ? new Date(d + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'no date yet';

// A goal follows what was collected (a category or one item), in whatever unit it came in.
// The amount is optional: without one, the goal simply tracks that the item or category came in.
interface TargetRow {
  target_id: string;
  category_id: string | null;
  item_id: string | null;
  target_quantity: number | null;
  unit: string | null;
  // In the goal's unit, counting conversions through the item's piece weight when it is known
  received_quantity: number;
  received_lines: number;
  // Everything received for this goal, by the unit it came in
  by_unit: { unit: string; quantity: number }[];
}
interface ReceivedLine {
  item_id: string | null;
  category_id: string | null;
  quantity: number | null;
  unit: string | null;
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// The month a drive starts in, 0 to 11, or null when it has no date yet
const monthOf = (d: Drive) => (d.starts_on ? Number(d.starts_on.slice(5, 7)) - 1 : null);

export function Drives() {
  const { data, params, canEditCatalog } = useStock();
  const [selected, setSelected] = useState<string | null>(params.driveId ?? null);
  const [adding, setAdding] = useState(false);
  const [month, setMonth] = useState<number | null>(null);

  if (selected && data.drives.some((d) => d.id === selected)) {
    return <DriveDetail driveId={selected} onBack={() => setSelected(null)} onOpen={setSelected} />;
  }

  const inMonth = (d: Drive) => month === null || monthOf(d) === month;
  const current = data.drives.filter((d) => d.status !== 'closed').filter(inMonth);
  const past = data.drives.filter((d) => d.status === 'closed').filter(inMonth);
  const organizer = (d: Drive) => data.parties.find((p) => p.id === d.organizer_id)?.name;

  // Months that have at least one drive, so "how many drives in April" is one tap
  const usedMonths = [...new Set(data.drives.map(monthOf).filter((m): m is number => m !== null))].sort((a, b) => a - b);

  // Who runs drives for us, how often, and when they usually do
  const regulars = data.parties
    .map((p) => {
      const mine = data.drives.filter((d) => d.organizer_id === p.id);
      const months = [...new Set(mine.map(monthOf).filter((m): m is number => m !== null))].sort((a, b) => a - b);
      const last = mine.map((d) => d.starts_on).filter((s): s is string => !!s).sort().pop() ?? null;
      return { party: p, count: mine.length, months, last };
    })
    .filter((r) => r.count > 0)
    .sort((a, b) => b.count - a.count || a.party.name.localeCompare(b.party.name));

  return (
    <>
      <div className="head">
        <div>
          <h1>Drives</h1>
        </div>
        {canEditCatalog && (
          <button className="btn" aria-expanded={adding} onClick={() => setAdding((a) => !a)}>
            {adding ? 'Close' : 'New drive'}
          </button>
        )}
      </div>

      {adding && <NewDrive onDone={(id) => { setAdding(false); if (id) setSelected(id); }} />}

      {usedMonths.length > 1 && (
        <div role="group" aria-label="Show drives from" className="chips" style={{ marginBottom: 16 }}>
          <button type="button" className="chip" aria-pressed={month === null} onClick={() => setMonth(null)}>
            All year
          </button>
          {usedMonths.map((m) => (
            <button key={m} type="button" className="chip" aria-pressed={month === m} onClick={() => setMonth(month === m ? null : m)}>
              {MONTH_NAMES[m]}
            </button>
          ))}
        </div>
      )}

      <div className="card" style={{ marginBottom: 16 }}>
        <h2>Coming up and open</h2>
        {current.length === 0 && <p className="sub">{month === null ? 'No drives planned' : `No open drives starting in ${MONTH_NAMES[month]}`}</p>}
        <ul>
          {current.map((d) => (
            <li key={d.id}>
              <button className="row click" onClick={() => setSelected(d.id)}>
                <span className="grow">
                  <b>{d.name}</b>
                  <small>
                    {fmtDate(d.starts_on)}
                    {organizer(d) ? ` · ${organizer(d)}` : ''}
                    {data.pledges.filter((p) => p.drive_id === d.id).length > 0
                      ? ` · ${data.pledges.filter((p) => p.drive_id === d.id).length} promised`
                      : ''}
                  </small>
                </span>
                <Pill tone={d.status === 'open' ? 'ok' : 'low'} dashed={d.status === 'planned'}>
                  {d.status === 'open' ? 'Open' : 'Planned'}
                </Pill>
              </button>
            </li>
          ))}
        </ul>
      </div>

      {past.length === 0 && month !== null && (
        <div className="card" style={{ marginBottom: 16 }}>
          <h2>Finished</h2>
          <p className="sub">No finished drives from {MONTH_NAMES[month]}</p>
        </div>
      )}

      {past.length > 0 && (
        <div className="card" style={{ marginBottom: 16 }}>
          <h2>Finished</h2>
          <ul>
            {past.map((d) => (
              <li key={d.id}>
                <button className="row click" onClick={() => setSelected(d.id)}>
                  <span className="grow">
                    <b>{d.name}</b>
                    <small>
                      {fmtDate(d.ends_on ?? d.starts_on)}
                      {organizer(d) ? ` · ${organizer(d)}` : ''}
                    </small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {regulars.length > 0 && (
        <div className="card">
          <h2>Who organizes drives</h2>
          <p className="sub" style={{ marginTop: 4 }}>
            A reminder of who to contact ahead of the busy months
          </p>
          <ul>
            {regulars.map((r) => (
              <li key={r.party.id} className="row">
                <span className="grow">
                  <b>{r.party.name}</b>
                  <small>
                    {r.count} {r.count === 1 ? 'drive' : 'drives'}
                    {r.months.length > 0 ? ` · ${r.count > 1 ? 'usually' : 'in'} ${r.months.map((m) => MONTH_NAMES[m]).join(', ')}` : ''}
                    {r.last ? ` · last ${fmtDate(r.last)}` : ''}
                  </small>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

// A goal row: what is being collected (a whole category or one item), how much, in what unit.
interface DraftTarget {
  key: string;
  ref: string; // "c:<category id>" or "i:<item id>"
  qty: string;
  unit: string;
}
const newRow = (): DraftTarget => ({ key: crypto.randomUUID(), ref: '', qty: '', unit: '' });
// A goal needs something to follow. The amount is optional, but an amount comes with a unit.
const rowValid = (r: DraftTarget) => r.ref !== '' && (r.qty.trim() === '' || (Number(r.qty) > 0 && r.unit.trim() !== ''));
const rowIsBlank = (r: DraftTarget) => r.ref === '' && r.qty.trim() === '' && r.unit.trim() === '';

function TargetRows({ rows, setRows }: { rows: DraftTarget[]; setRows: (r: DraftTarget[]) => void }) {
  const { data } = useStock();
  const patch = (key: string, change: Partial<DraftTarget>) => setRows(rows.map((r) => (r.key === key ? { ...r, ...change } : r)));
  function pick(key: string, ref: string) {
    const unit = ref.startsWith('c:')
      ? (data.categories.find((c) => c.id === ref.slice(2))?.default_unit ?? '')
      : (data.items.find((i) => i.id === ref.slice(2))?.unit ?? '');
    patch(key, { ref, unit: rows.find((r) => r.key === key)?.unit || unit });
  }
  return (
    <div>
      <datalist id="goal-units">
        {['pieces', 'packages', 'boxes', 'cans', 'bottles', 'bags', 'lb', 'kg'].map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>
      {rows.map((r, i) => (
        <div key={r.key} className="goalrow">
          <div>
            <label htmlFor={`g-ref-${r.key}`}>What{rows.length > 1 ? ` (goal ${i + 1})` : ''}</label>
            <select id={`g-ref-${r.key}`} value={r.ref} onChange={(e) => pick(r.key, e.target.value)}>
              <option value="">Choose…</option>
              <optgroup label="A whole category">
                {data.categories.map((c) => (
                  <option key={c.id} value={`c:${c.id}`}>
                    {c.name}
                  </option>
                ))}
              </optgroup>
              {data.items.length > 0 && (
                <optgroup label="One item">
                  {data.items.map((it) => (
                    <option key={it.id} value={`i:${it.id}`}>
                      {[it.name, variantText(it)].filter(Boolean).join(' · ')}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>
          <div>
            <label htmlFor={`g-qty-${r.key}`}>Amount (optional)</label>
            <input id={`g-qty-${r.key}`} inputMode="decimal" value={r.qty} onChange={(e) => patch(r.key, { qty: e.target.value })} />
          </div>
          <div>
            <label htmlFor={`g-unit-${r.key}`}>Counted in</label>
            <input id={`g-unit-${r.key}`} list="goal-units" value={r.unit} placeholder="kg, cans…" onChange={(e) => patch(r.key, { unit: e.target.value })} />
          </div>
          {rows.length > 1 && (
            <button type="button" className="linkbtn danger" onClick={() => setRows(rows.filter((x) => x.key !== r.key))}>
              Remove
            </button>
          )}
        </div>
      ))}
      <button type="button" className="linkbtn" onClick={() => setRows([...rows, newRow()])}>
        + Add another goal
      </button>
    </div>
  );
}

const targetInsert = (org: string, drive: string, r: DraftTarget) => ({
  organization_id: org,
  drive_id: drive,
  category_id: r.ref.startsWith('c:') ? r.ref.slice(2) : null,
  item_id: r.ref.startsWith('i:') ? r.ref.slice(2) : null,
  quantity: r.qty.trim() === '' ? null : Number(r.qty),
  unit: r.qty.trim() === '' ? null : r.unit.trim(),
});

function NewDrive({ onDone }: { onDone: (id?: string) => void }) {
  const { org, data, refresh, newProgramId } = useStock();
  const toast = useToast();
  const [name, setName] = useState('');
  const [organizerId, setOrganizerId] = useState('');
  const [starts, setStarts] = useState('');
  const [ends, setEnds] = useState('');
  const [link, setLink] = useState('');
  const [points, setPoints] = useState<string[]>([]);
  const [goals, setGoals] = useState<DraftTarget[]>([newRow()]);
  const [busy, setBusy] = useState(false);
  const dropOffs = data.locations.filter((l) => l.is_collection_point);
  const goalsOk = goals.every((r) => rowIsBlank(r) || rowValid(r));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { data: created, error } = await supabase
      .from('drives')
      .insert({
        organization_id: org.organizationId,
        name: name.trim(),
        organizer_id: organizerId || null,
        starts_on: starts || null,
        ends_on: ends || null,
        link: link.trim() || null,
        status: 'planned',
        // A drive made while one program is chosen belongs to that program
        program_id: newProgramId,
      })
      .select('id')
      .single();
    if (error || !created) {
      setBusy(false);
      return toast('Could not create the drive. ' + (error?.message ?? ''));
    }
    if (points.length > 0) {
      await supabase
        .from('drive_locations')
        .insert(points.map((p) => ({ drive_id: created.id, location_id: p, organization_id: org.organizationId })));
    }
    const wanted = goals.filter(rowValid);
    if (wanted.length > 0) {
      const { error: goalError } = await supabase.from('drive_targets').insert(wanted.map((r) => targetInsert(org.organizationId, created.id, r)));
      if (goalError) toast('The drive was created, but the goals could not be saved. ' + goalError.message);
    }
    setBusy(false);
    await refresh();
    toast('Drive created.');
    onDone(created.id);
  }

  return (
    <form className="card" style={{ marginBottom: 16 }} onSubmit={submit}>
      <h2>New drive</h2>
      <label htmlFor="d-name">Name</label>
      <input id="d-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Harvest Diaper Drive" />
      <PartyPicker label="Who is organizing it?" value={organizerId} onChange={setOrganizerId} type="organizer" optional help="Search or add an organizer" noContact />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <div>
          <label htmlFor="d-start">Starts</label>
          <input id="d-start" type="date" value={starts} onChange={(e) => setStarts(e.target.value)} />
        </div>
        <div>
          <label htmlFor="d-end">Ends</label>
          <input id="d-end" type="date" value={ends} min={starts || undefined} onChange={(e) => setEnds(e.target.value)} />
        </div>
      </div>
      <label htmlFor="d-link">Link to donate or sign up (optional)</label>
      <input id="d-link" type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" />
      {dropOffs.length > 0 && (
        <fieldset style={{ border: 0, padding: 0, margin: '8px 0 0' }}>
          <legend style={{ fontWeight: 600, fontSize: 13 }}>Drop-off points</legend>
          {dropOffs.map((l) => (
            <label key={l.id} className="sw">
              <input
                type="checkbox"
                checked={points.includes(l.id)}
                onChange={() => setPoints((p) => (p.includes(l.id) ? p.filter((x) => x !== l.id) : [...p, l.id]))}
              />
              {l.name}
            </label>
          ))}
        </fieldset>
      )}
      <h3 style={{ marginTop: 18 }}>What are you hoping to collect? (optional)</h3>
      <p className="sub" style={{ marginTop: 4 }}>
        A goal lets you watch progress. You can add or change goals later with Edit details.
      </p>
      <TargetRows rows={goals} setRows={setGoals} />
      <button className="btn" style={{ marginTop: 14 }} disabled={busy || !name.trim() || !goalsOk}>
        Create drive
      </button>
    </form>
  );
}

function DriveDetail({ driveId, onBack, onOpen }: { driveId: string; onBack: () => void; onOpen: (id: string) => void }) {
  const { org, data, refresh, go, canEditCatalog } = useStock();
  const toast = useToast();
  const drive = data.drives.find((d) => d.id === driveId)!;
  const [targets, setTargets] = useState<TargetRow[]>([]);
  const [unmatched, setUnmatched] = useState<{ unit: string | null; quantity: number; lines: number }[]>([]);
  const [points, setPoints] = useState<string[]>([]);
  const [copying, setCopying] = useState(false);
  const [closing, setClosing] = useState(false);
  const [editing, setEditing] = useState(false);

  async function load() {
    const [t, p, tx] = await Promise.all([
      supabase.from('drive_targets').select('id,category_id,item_id,quantity,unit').eq('drive_id', driveId),
      supabase.from('drive_locations').select('location_id').eq('drive_id', driveId),
      supabase
        .from('transactions')
        .select('id, transaction_lines(item_id, category_id, quantity, unit)')
        .eq('drive_id', driveId)
        .eq('kind', 'receive'),
    ]);
    setPoints((p.data ?? []).map((x) => x.location_id as string));

    // Leave out donations that were undone
    const ids = (tx.data ?? []).map((x) => x.id as string);
    const undone = new Set<string>();
    if (ids.length > 0) {
      const { data: rev } = await supabase.from('transactions').select('reverses_id').in('reverses_id', ids);
      (rev ?? []).forEach((r) => undone.add(r.reverses_id as string));
    }
    const lines: ReceivedLine[] = (tx.data ?? [])
      .filter((x) => !undone.has(x.id as string))
      .flatMap((x) => (x as unknown as { transaction_lines: ReceivedLine[] }).transaction_lines);

    const categoryOf = (l: ReceivedLine) => data.items.find((i) => i.id === l.item_id)?.category_id ?? l.category_id;
    const rows = (t.data ?? []).map((g) => {
      const mine = lines.filter((l) => (g.item_id ? l.item_id === g.item_id : categoryOf(l) === g.category_id));
      const byUnit = new Map<string, number>();
      let converted = 0;
      for (const l of mine) {
        if (l.quantity === null || !l.unit) continue;
        byUnit.set(l.unit, (byUnit.get(l.unit) ?? 0) + l.quantity);
        if (!g.unit) continue;
        if (l.unit === g.unit) converted += l.quantity;
        else {
          // Pounds into pieces, or pieces into pounds, when the item says what one piece weighs
          const item = data.items.find((i) => i.id === l.item_id);
          const w = item?.piece_weight;
          if (w && item?.piece_weight_unit === l.unit && item.unit === g.unit) converted += l.quantity / w;
          else if (w && item?.piece_weight_unit === g.unit && item.unit === l.unit) converted += l.quantity * w;
        }
      }
      return {
        target_id: g.id as string,
        category_id: g.category_id as string | null,
        item_id: g.item_id as string | null,
        target_quantity: g.quantity === null ? null : Number(g.quantity),
        unit: g.unit as string | null,
        received_quantity: Math.round(converted * 100) / 100,
        received_lines: mine.length,
        by_unit: [...byUnit.entries()].map(([unit, quantity]) => ({ unit, quantity })),
      } satisfies TargetRow;
    });
    setTargets(rows);

    // Things received that no goal covers
    const covered = (l: ReceivedLine) =>
      rows.some((g) => (g.item_id ? l.item_id === g.item_id : categoryOf(l) === g.category_id));
    const rest = new Map<string, { unit: string | null; quantity: number; lines: number }>();
    for (const l of lines.filter((x) => !covered(x))) {
      const key = l.unit ?? '';
      const cur = rest.get(key) ?? { unit: l.unit, quantity: 0, lines: 0 };
      cur.quantity += l.quantity ?? 0;
      cur.lines += 1;
      rest.set(key, cur);
    }
    setUnmatched([...rest.values()]);
  }
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driveId, data.pledges, data.positions]);
  const organizer = data.parties.find((p) => p.id === drive.organizer_id);
  const pledges = data.pledges.filter((p) => p.drive_id === driveId);
  const series = data.drives.filter((d) => d.series_id === drive.series_id && d.id !== driveId);
  const targetName = (t: TargetRow) => {
    const item = t.item_id ? data.items.find((i) => i.id === t.item_id) : undefined;
    return item ? [item.name, variantText(item)].filter(Boolean).join(' · ') : data.categories.find((c) => c.id === t.category_id)?.name;
  };

  // Plain text for a social media post or an email: what the drive is, what is wanted, where to drop
  // it off and where to donate. Nothing about donors is included.
  function copyPost() {
    const wanted = targets
      .map((t) => [t.target_quantity ? fmtQty(t.target_quantity) : '', t.unit ?? '', targetName(t) ?? ''].filter(Boolean).join(' '))
      .filter(Boolean);
    const dates = drive.starts_on ? `${fmtDate(drive.starts_on)}${drive.ends_on ? ` to ${fmtDate(drive.ends_on)}` : ''}` : '';
    const dropOff = points.map((id) => data.locations.find((l) => l.id === id)?.name).filter(Boolean);
    const text = [
      `${drive.name}${dates ? ` (${dates})` : ''}`,
      wanted.length > 0 ? `We are collecting: ${wanted.join(', ')}.` : '',
      dropOff.length > 0 ? `Drop off at: ${dropOff.join(', ')}.` : '',
      drive.link ? `Donate or sign up: ${drive.link}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    void navigator.clipboard.writeText(text).then(
      () => toast('Copied. Paste it into your post.'),
      () => toast('Could not copy'),
    );
  }

  async function setStatus(status: Drive['status']) {
    const { error } = await supabase.from('drives').update({ status }).eq('id', driveId);
    if (error) return toast('Could not update it. ' + error.message);
    await refresh();
  }

  async function pledgeStatus(p: Pledge, status: 'fulfilled' | 'cancelled') {
    const { error } = await supabase.from('pledges').update({ status }).eq('id', p.id);
    if (error) return toast('Could not update it. ' + error.message);
    await refresh();
  }

  async function close() {
    try {
      const res = await rpc<{ follow_ups_created: number }>('close_drive', { org: org.organizationId, target_drive: driveId });
      setClosing(false);
      await refresh();
      toast(res.follow_ups_created ? `Drive closed. ${res.follow_ups_created} follow-ups suggested.` : 'Drive closed.');
    } catch (e) {
      toast(friendlyError(e));
    }
  }

  return (
    <>
      <button className="btn alt sm" onClick={onBack}>
        ← All drives
      </button>
      <div className="head" style={{ marginTop: 14 }}>
        <div>
          <h1>{drive.name}</h1>
          <p className="sub">
            {fmtDate(drive.starts_on)}
            {drive.ends_on ? ` to ${fmtDate(drive.ends_on)}` : ''}
            {organizer ? ` · organized by ${organizer.name}` : ''}
          </p>
          {points.length > 0 && (
            <p className="sub" style={{ marginTop: 2 }}>
              Drop-off: {points.map((id) => data.locations.find((l) => l.id === id)?.name).filter(Boolean).join(', ')}
            </p>
          )}
          {drive.link && (
            <p className="sub" style={{ marginTop: 2, overflowWrap: 'anywhere' }}>
              Donate or sign up:{' '}
              {/^https?:\/\//i.test(drive.link) ? (
                <a href={drive.link} target="_blank" rel="noopener noreferrer">
                  {drive.link}
                </a>
              ) : (
                drive.link
              )}
            </p>
          )}
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {drive.status !== 'closed' && (
            <button className="btn seed" onClick={() => go('receive', { driveId })}>
              Receive for this drive
            </button>
          )}
          {canEditCatalog && drive.status === 'planned' && (
            <button className="btn alt" onClick={() => void setStatus('open')}>
              Open it
            </button>
          )}
          {canEditCatalog && drive.status !== 'closed' && (
            <button className="btn alt" onClick={() => setClosing(true)}>
              Close drive
            </button>
          )}
          {drive.status !== 'closed' && (
            <button className="btn alt" onClick={copyPost}>
              Copy a post to share
            </button>
          )}
          {canEditCatalog && drive.status !== 'closed' && (
            <button className="btn alt" onClick={() => setEditing(true)}>
              Edit details
            </button>
          )}
          {canEditCatalog && (
            <button className="btn alt" onClick={() => setCopying(true)}>
              Copy for next year
            </button>
          )}
        </div>
      </div>

      <div className="grid g2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' }}>
        <div className="card">
          <h2>Progress</h2>
          {targets.length === 0 ? (
            <p className="sub">
              No goal set yet.{canEditCatalog && drive.status !== 'closed' ? ' Use Edit details to add one and watch it fill up.' : ''}
            </p>
          ) : (
            <p className="sub" style={{ marginTop: 4 }}>
              Counts only what has actually been received. Promises are never added in.
            </p>
          )}
          {targets.map((t) => {
            const hasAmount = t.target_quantity !== null && t.target_quantity > 0 && t.unit;
            const pct = hasAmount ? Math.min(100, Math.round((t.received_quantity / (t.target_quantity as number)) * 100)) : null;
            const extra = t.by_unit.filter((u) => u.unit !== t.unit);
            return (
              <div key={t.target_id} style={{ margin: '14px 0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <b>{targetName(t)}</b>
                  {hasAmount ? (
                    <span>
                      {fmtQty(t.received_quantity)} of {fmtQty(t.target_quantity)} {t.unit} <span style={{ color: 'var(--mute)' }}>({pct}%)</span>
                    </span>
                  ) : (
                    <span>
                      {t.received_lines === 0
                        ? 'none yet'
                        : t.by_unit.length > 0
                          ? t.by_unit.map((u) => `${fmtQty(u.quantity)} ${u.unit}`).join(', ')
                          : `${t.received_lines} received`}
                    </span>
                  )}
                </div>
                {hasAmount && (
                  <div className="bar" role="img" aria-label={`${fmtQty(t.received_quantity)} of ${fmtQty(t.target_quantity)} ${t.unit} received`} style={{ marginTop: 6 }}>
                    <i style={{ width: `${pct}%` }} />
                  </div>
                )}
                {hasAmount && extra.length > 0 && (
                  <small style={{ color: 'var(--mute)' }}>
                    Also came in as {extra.map((u) => `${fmtQty(u.quantity)} ${u.unit}`).join(', ')}
                    {t.received_quantity === 0 ? '. Say what one piece weighs on the item to count it toward the goal' : ''}
                  </small>
                )}
              </div>
            );
          })}
          {unmatched.length > 0 && (
            <>
              <h3 style={{ marginTop: 16 }}>{targets.length > 0 ? 'Also received' : 'Received so far'}</h3>
              <ul>
                {unmatched.map((u) => (
                  <li key={u.unit ?? 'none'} className="row">
                    <span className="grow">
                      {u.unit ? `${fmtQty(u.quantity)} ${u.unit}` : `${u.lines} ${u.lines === 1 ? 'entry' : 'entries'} with no number`}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {targets.length === 0 && unmatched.length === 0 && <p className="sub">Nothing received for this drive yet</p>}
        </div>
        <div className="card">
          <h2>Promised</h2>
          <p className="sub" style={{ marginTop: 4 }}>
            What people said they would give. When it arrives, tap Received here, or pick the promise when you receive the donation.
          </p>
          {pledges.length === 0 && <p className="sub">No outstanding promises</p>}
          <ul>
            {pledges.map((p) => (
              <li key={p.id} className="row" style={{ flexWrap: 'wrap' }}>
                <span className="grow">
                  <b>{data.parties.find((x) => x.id === p.party_id)?.name}</b>
                  <small>
                    {p.description}
                    {p.quantity ? ` · ${p.quantity_approximate ? 'about ' : ''}${fmtQty(p.quantity)} ${p.unit}` : ''}
                    {p.expected_on ? ` · expected ${fmtDate(p.expected_on)}` : ''}
                  </small>
                </span>
                {canEditCatalog && (
                  <>
                    <button className="linkbtn" onClick={() => void pledgeStatus(p, 'fulfilled')}>
                      Received
                    </button>
                    <button className="linkbtn danger" onClick={() => void pledgeStatus(p, 'cancelled')}>
                      Won’t come
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
          {canEditCatalog && drive.status !== 'closed' && <AddPledge driveId={driveId} />}
        </div>
      </div>

      {series.length > 0 && (
        <div className="card" style={{ marginTop: 16 }}>
          <h2>Earlier and later drives in this series</h2>
          <ul>
            {series.map((d) => (
              <li key={d.id}>
                <button className="row click" onClick={() => onOpen(d.id)}>
                  <span className="grow">
                    <b>{d.name}</b>
                    <small>{fmtDate(d.starts_on)}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {closing && (
        <Modal title="Close this drive?" onClose={() => setClosing(false)}>
          <p>Closing stops new receipts being linked to it. We will suggest a thank-you and a reminder to plan next year. Nothing is sent to anyone.</p>
          <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
            <button className="btn" onClick={() => void close()}>
              Close drive
            </button>
            <button className="btn alt" onClick={() => setClosing(false)}>
              Not yet
            </button>
          </div>
        </Modal>
      )}
      {editing && (
        <EditDrive
          drive={drive}
          targets={targets}
          points={points}
          targetName={targetName}
          onClose={() => setEditing(false)}
          onSaved={async () => {
            setEditing(false);
            await refresh();
            await load();
          }}
        />
      )}
      {copying && <CopyDrive drive={drive} onClose={() => setCopying(false)} onCreated={(id) => { setCopying(false); onOpen(id); }} />}
    </>
  );
}

function EditDrive(props: {
  drive: Drive;
  targets: TargetRow[];
  points: string[];
  targetName: (t: TargetRow) => string | undefined;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { org, data } = useStock();
  const toast = useToast();
  const { drive } = props;
  const [name, setName] = useState(drive.name);
  const [organizerId, setOrganizerId] = useState(drive.organizer_id ?? '');
  const [starts, setStarts] = useState(drive.starts_on ?? '');
  const [ends, setEnds] = useState(drive.ends_on ?? '');
  const [link, setLink] = useState(drive.link ?? '');
  const [points, setPoints] = useState<string[]>(props.points);
  const [removed, setRemoved] = useState<string[]>([]);
  const [fresh, setFresh] = useState<DraftTarget[]>([newRow()]);
  const [busy, setBusy] = useState(false);
  const dropOffs = data.locations.filter((l) => l.is_collection_point);
  const kept = props.targets.filter((t) => !removed.includes(t.target_id));
  const freshOk = fresh.every((r) => rowIsBlank(r) || rowValid(r));

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const upd = await supabase
        .from('drives')
        .update({ name: name.trim(), organizer_id: organizerId || null, starts_on: starts || null, ends_on: ends || null, link: link.trim() || null })
        .eq('id', drive.id);
      if (upd.error) throw upd.error;
      if (points.slice().sort().join() !== props.points.slice().sort().join()) {
        const del = await supabase.from('drive_locations').delete().eq('drive_id', drive.id);
        if (del.error) throw del.error;
        if (points.length > 0) {
          const ins = await supabase
            .from('drive_locations')
            .insert(points.map((p) => ({ drive_id: drive.id, location_id: p, organization_id: org.organizationId })));
          if (ins.error) throw ins.error;
        }
      }
      if (removed.length > 0) {
        const del = await supabase.from('drive_targets').delete().in('id', removed);
        if (del.error) throw del.error;
      }
      const wanted = fresh.filter(rowValid);
      if (wanted.length > 0) {
        const ins = await supabase.from('drive_targets').insert(wanted.map((r) => targetInsert(org.organizationId, drive.id, r)));
        if (ins.error) throw ins.error;
      }
      toast('Drive updated.');
      await props.onSaved();
    } catch (err) {
      toast('Could not save. ' + (err instanceof Error ? err.message : friendlyError(err)));
      setBusy(false);
    }
  }

  return (
    <Modal title="Edit drive details" onClose={props.onClose}>
      <form onSubmit={save}>
        <label htmlFor="ed-name">Name</label>
        <input id="ed-name" required value={name} onChange={(e) => setName(e.target.value)} />
        <PartyPicker label="Who is organizing it?" value={organizerId} onChange={setOrganizerId} type="organizer" optional help="Search or add an organizer" noContact />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div>
            <label htmlFor="ed-start">Starts</label>
            <input id="ed-start" type="date" value={starts} onChange={(e) => setStarts(e.target.value)} />
          </div>
          <div>
            <label htmlFor="ed-end">Ends</label>
            <input id="ed-end" type="date" value={ends} min={starts || undefined} onChange={(e) => setEnds(e.target.value)} />
          </div>
        </div>
        <label htmlFor="ed-link">Link to donate or sign up (optional)</label>
        <input id="ed-link" type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" />
        {dropOffs.length > 0 && (
          <fieldset style={{ border: 0, padding: 0, margin: '8px 0 0' }}>
            <legend style={{ fontWeight: 600, fontSize: 13 }}>Drop-off points</legend>
            {dropOffs.map((l) => (
              <label key={l.id} className="sw">
                <input
                  type="checkbox"
                  checked={points.includes(l.id)}
                  onChange={() => setPoints((p) => (p.includes(l.id) ? p.filter((x) => x !== l.id) : [...p, l.id]))}
                />
                {l.name}
              </label>
            ))}
          </fieldset>
        )}
        <h3 style={{ marginTop: 18 }}>Goals</h3>
        {kept.length === 0 && <p className="sub">No goals yet</p>}
        <ul>
          {kept.map((t) => (
            <li key={t.target_id} className="row">
              <span className="grow">
                <b>{props.targetName(t)}</b>
                <small>
                  {fmtQty(t.target_quantity)} {t.unit}
                </small>
              </span>
              <button type="button" className="linkbtn danger" onClick={() => setRemoved((r) => [...r, t.target_id])}>
                Remove
              </button>
            </li>
          ))}
        </ul>
        <TargetRows rows={fresh} setRows={setFresh} />
        <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
          <button className="btn" disabled={busy || !name.trim() || !freshOk}>
            Save changes
          </button>
          <button type="button" className="btn alt" onClick={props.onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}

function AddPledge({ driveId }: { driveId: string }) {
  const { org, refresh } = useStock();
  const toast = useToast();
  const [partyId, setPartyId] = useState('');
  const [description, setDescription] = useState('');
  const [qty, setQty] = useState('');
  const [unit, setUnit] = useState('');
  // Promised amounts are usually a guess, so "rough" starts ticked and can be unticked.
  const [approx, setApprox] = useState(true);
  const [open, setOpen] = useState(false);
  const n = qty.trim() === '' ? null : Number(qty);
  const valid = partyId && description.trim() && (n === null || (Number.isFinite(n) && n > 0 && unit.trim()));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const { error } = await supabase.from('pledges').insert({
      organization_id: org.organizationId,
      drive_id: driveId,
      party_id: partyId,
      description: description.trim(),
      quantity: n,
      unit: n === null ? null : unit.trim(),
      quantity_approximate: approx,
    });
    if (error) return toast('Could not record it. ' + error.message);
    setPartyId('');
    setDescription('');
    setQty('');
    setUnit('');
    setApprox(true);
    setOpen(false);
    await refresh();
    toast('Promise recorded.');
  }

  if (!open) {
    return (
      <button className="btn alt sm" style={{ marginTop: 14 }} onClick={() => setOpen(true)}>
        Record a promise
      </button>
    );
  }

  return (
    <form onSubmit={submit} style={{ marginTop: 14 }}>
      <h3>Record a promise</h3>
      <PartyPicker label="Who promised?" value={partyId} onChange={setPartyId} help="Search or add a name" />
      <label htmlFor="pl-desc">What did they promise to give? (for example Toiletries, or Winter coats)</label>
      <input id="pl-desc" value={description} onChange={(e) => setDescription(e.target.value)} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <div>
          <label htmlFor="pl-qty">How many (optional)</label>
          <input id="pl-qty" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} />
        </div>
        <div>
          <label htmlFor="pl-unit">Counted in</label>
          <input id="pl-unit" value={unit} onChange={(e) => setUnit(e.target.value)} />
        </div>
      </div>
      <label className="sw">
        <input type="checkbox" checked={approx} onChange={(e) => setApprox(e.target.checked)} />
        Rough number (untick if it is exact)
      </label>
      <div style={{ display: 'flex', gap: 10, marginTop: 10 }}>
        <button className="btn alt sm" disabled={!valid}>
          Record promise
        </button>
        <button type="button" className="btn alt sm" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function CopyDrive(props: { drive: Drive; onClose: () => void; onCreated: (id: string) => void }) {
  const { org, refresh } = useStock();
  const toast = useToast();
  const nextYear = (d: string | null) => (d ? `${Number(d.slice(0, 4)) + 1}${d.slice(4)}` : '');
  const [name, setName] = useState(props.drive.name.replace(/\b(19|20)\d{2}\b/, (y) => String(Number(y) + 1)));
  const [starts, setStarts] = useState(nextYear(props.drive.starts_on));
  const [ends, setEnds] = useState(nextYear(props.drive.ends_on));
  const [busy, setBusy] = useState(false);

  const body = useMemo(() => ({ name, starts, ends }), [name, starts, ends]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const id = await rpc<string>('duplicate_drive', {
        org: org.organizationId,
        source: props.drive.id,
        new_name: body.name,
        new_starts: body.starts || null,
        new_ends: body.ends || null,
      });
      // The copy stays in the same program as the drive it came from
      if (props.drive.program_id) await supabase.from('drives').update({ program_id: props.drive.program_id }).eq('id', id);
      await refresh();
      toast('Next year’s drive is ready.');
      props.onCreated(id);
    } catch (err) {
      toast(friendlyError(err));
      setBusy(false);
    }
  }

  return (
    <Modal title="Copy for next year" onClose={props.onClose}>
      <p className="sub">The organizer, drop-off points and targets come along. Promises and receipts do not.</p>
      <form onSubmit={submit}>
        <label htmlFor="cp-name">Name</label>
        <input id="cp-name" required value={name} onChange={(e) => setName(e.target.value)} />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div>
            <label htmlFor="cp-start">Starts</label>
            <input id="cp-start" type="date" value={starts} onChange={(e) => setStarts(e.target.value)} />
          </div>
          <div>
            <label htmlFor="cp-end">Ends</label>
            <input id="cp-end" type="date" value={ends} min={starts || undefined} onChange={(e) => setEnds(e.target.value)} />
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
          <button className="btn" disabled={busy || !name.trim()}>
            Create copy
          </button>
          <button type="button" className="btn alt" onClick={props.onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}
