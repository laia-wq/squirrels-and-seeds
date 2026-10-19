import { FormEvent, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { friendlyError, rpc } from '../lib/post';
import { fmtQty, useStock, variantText } from '../lib/stock';
import type { Drive, Pledge } from '../lib/types';
import { PartyPicker } from '../components/PartyPicker';
import { Modal, Pill, useToast } from '../components/ui';

const fmtDate = (d: string | null) =>
  d ? new Date(d + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'no date yet';

interface TargetRow {
  target_id: string;
  category_id: string | null;
  item_id: string | null;
  target_quantity: number;
  unit: string;
  received_quantity: number;
  received_lines: number;
}
interface UnitRow {
  unit: string | null;
  quantity: number | null;
  lines: number;
  unitemized_lines: number;
  receipts: number;
}

export function Drives() {
  const { data, params, canEditCatalog } = useStock();
  const [selected, setSelected] = useState<string | null>(params.driveId ?? null);
  const [adding, setAdding] = useState(false);

  if (selected && data.drives.some((d) => d.id === selected)) {
    return <DriveDetail driveId={selected} onBack={() => setSelected(null)} onOpen={setSelected} />;
  }

  const current = data.drives.filter((d) => d.status !== 'closed');
  const past = data.drives.filter((d) => d.status === 'closed');
  const organizer = (d: Drive) => data.parties.find((p) => p.id === d.organizer_id)?.name;

  return (
    <>
      <div className="head">
        <div>
          <h1>Drives</h1>
          <p className="sub">Plan a drive, record promises, and see how much has really come in.</p>
        </div>
        {canEditCatalog && (
          <button className="btn" aria-expanded={adding} onClick={() => setAdding((a) => !a)}>
            {adding ? 'Close' : 'New drive'}
          </button>
        )}
      </div>

      {adding && <NewDrive onDone={(id) => { setAdding(false); if (id) setSelected(id); }} />}

      <div className="card" style={{ marginBottom: 16 }}>
        <h2>Coming up and open</h2>
        {current.length === 0 && <p className="sub">No drives planned.</p>}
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
                  {d.status === 'open' ? '● Open' : '◷ Planned'}
                </Pill>
              </button>
            </li>
          ))}
        </ul>
      </div>

      {past.length > 0 && (
        <div className="card">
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
    </>
  );
}

function NewDrive({ onDone }: { onDone: (id?: string) => void }) {
  const { org, data, refresh } = useStock();
  const toast = useToast();
  const [name, setName] = useState('');
  const [organizerId, setOrganizerId] = useState('');
  const [starts, setStarts] = useState('');
  const [ends, setEnds] = useState('');
  const [points, setPoints] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const dropOffs = data.locations.filter((l) => l.is_collection_point);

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
        status: 'planned',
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
      <PartyPicker label="Who is organizing it?" value={organizerId} onChange={setOrganizerId} type="organizer" optional help="Search or add an organizer" />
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
      <button className="btn" style={{ marginTop: 14 }} disabled={busy || !name.trim()}>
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
  const [units, setUnits] = useState<UnitRow[]>([]);
  const [points, setPoints] = useState<string[]>([]);
  const [copying, setCopying] = useState(false);
  const [closing, setClosing] = useState(false);

  async function load() {
    const [t, u, p] = await Promise.all([
      supabase.from('drive_target_progress').select('*').eq('drive_id', driveId),
      supabase.from('drive_received_by_unit').select('unit,quantity,lines,unitemized_lines,receipts').eq('drive_id', driveId),
      supabase.from('drive_locations').select('location_id').eq('drive_id', driveId),
    ]);
    setTargets((t.data ?? []) as TargetRow[]);
    setUnits((u.data ?? []) as UnitRow[]);
    setPoints((p.data ?? []).map((x) => x.location_id as string));
  }
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driveId, data.pledges, data.positions]);

  const organizer = data.parties.find((p) => p.id === drive.organizer_id);
  const pledges = data.pledges.filter((p) => p.drive_id === driveId);
  const series = data.drives.filter((d) => d.series_id === drive.series_id && d.id !== driveId);
  const targetUnits = new Set(targets.map((t) => t.unit));
  const otherUnits = units.filter((u) => !u.unit || !targetUnits.has(u.unit));
  const targetName = (t: TargetRow) => {
    const item = t.item_id ? data.items.find((i) => i.id === t.item_id) : undefined;
    return item ? [item.name, variantText(item)].filter(Boolean).join(' · ') : data.categories.find((c) => c.id === t.category_id)?.name;
  };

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
          {canEditCatalog && (
            <button className="btn alt" onClick={() => setCopying(true)}>
              Copy for next year
            </button>
          )}
        </div>
      </div>

      <div className="grid g2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' }}>
        <div className="card">
          <h2>What has come in</h2>
          <p className="sub" style={{ marginTop: 4 }}>
            Only things actually received. Promises are listed separately and are never added in.
          </p>
          {targets.length === 0 && <p className="sub">No targets yet. Add one to see progress.</p>}
          {targets.map((t) => (
            <div key={t.target_id} style={{ margin: '12px 0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <b>{targetName(t)}</b>
                <span>
                  {fmtQty(t.received_quantity)} of {fmtQty(t.target_quantity)} {t.unit}
                </span>
              </div>
              <div className="bar" role="img" aria-label={`${fmtQty(t.received_quantity)} of ${fmtQty(t.target_quantity)} ${t.unit} received`} style={{ marginTop: 6 }}>
                <i style={{ width: `${Math.min(100, (t.received_quantity / t.target_quantity) * 100)}%` }} />
              </div>
            </div>
          ))}
          {otherUnits.length > 0 && (
            <>
              <h3 style={{ marginTop: 16 }}>Also received, counted differently</h3>
              <p className="sub" style={{ marginTop: 4 }}>
                These use units that no target measures, so they are not turned into the target’s unit.
              </p>
              <ul>
                {otherUnits.map((u) => (
                  <li key={u.unit ?? 'none'} className="row">
                    <span className="grow">
                      {u.unit ? `${fmtQty(u.quantity)} ${u.unit}` : `${u.lines} lines with no quantity`}
                      <small>
                        {u.receipts} {u.receipts === 1 ? 'receipt' : 'receipts'}
                        {u.unitemized_lines ? ` · ${u.unitemized_lines} not itemized` : ''}
                      </small>
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {canEditCatalog && drive.status !== 'closed' && <AddTarget driveId={driveId} onDone={load} />}
        </div>

        <div className="card">
          <h2>Promised</h2>
          <p className="sub" style={{ marginTop: 4 }}>
            A promise is not a donation. It stays here until something is received for it.
          </p>
          {pledges.length === 0 && <p className="sub">No outstanding promises.</p>}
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
                    <button className="linkbtn" style={{ color: 'var(--forest)' }} onClick={() => void pledgeStatus(p, 'fulfilled')}>
                      Done
                    </button>
                    <button className="linkbtn" onClick={() => void pledgeStatus(p, 'cancelled')}>
                      Cancel
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
          {canEditCatalog && drive.status !== 'closed' && <AddPledge driveId={driveId} />}

          <h3 style={{ marginTop: 18 }}>Drop-off points</h3>
          {points.length === 0 ? (
            <p className="sub">None chosen.</p>
          ) : (
            <p>{points.map((id) => data.locations.find((l) => l.id === id)?.name).filter(Boolean).join(', ')}</p>
          )}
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
      {copying && <CopyDrive drive={drive} onClose={() => setCopying(false)} onCreated={(id) => { setCopying(false); onOpen(id); }} />}
    </>
  );
}

function AddTarget({ driveId, onDone }: { driveId: string; onDone: () => Promise<void> }) {
  const { org, data } = useStock();
  const toast = useToast();
  const [kind, setKind] = useState<'category' | 'item'>('category');
  const [refId, setRefId] = useState('');
  const [qty, setQty] = useState('');
  const [unit, setUnit] = useState('');
  const n = Number(qty);
  const valid = refId && Number.isFinite(n) && n > 0 && unit.trim();

  async function submit(e: FormEvent) {
    e.preventDefault();
    const { error } = await supabase.from('drive_targets').insert({
      organization_id: org.organizationId,
      drive_id: driveId,
      category_id: kind === 'category' ? refId : null,
      item_id: kind === 'item' ? refId : null,
      quantity: n,
      unit: unit.trim(),
    });
    if (error) return toast('Could not add it. ' + error.message);
    setRefId('');
    setQty('');
    await onDone();
  }

  return (
    <form onSubmit={submit} style={{ marginTop: 14 }}>
      <h3>Add a target</h3>
      <div className="chips" role="group" aria-label="Target applies to" style={{ margin: '8px 0' }}>
        <button type="button" className="chip" aria-pressed={kind === 'category'} onClick={() => { setKind('category'); setRefId(''); }}>
          A category
        </button>
        <button type="button" className="chip" aria-pressed={kind === 'item'} onClick={() => { setKind('item'); setRefId(''); }}>
          One item
        </button>
      </div>
      <label htmlFor="tg-ref">{kind === 'category' ? 'Category' : 'Item'}</label>
      <select id="tg-ref" value={refId} onChange={(e) => setRefId(e.target.value)}>
        <option value="">Choose…</option>
        {kind === 'category'
          ? data.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))
          : data.items.map((i) => (
              <option key={i.id} value={i.id}>
                {[i.name, variantText(i)].filter(Boolean).join(' · ')}
              </option>
            ))}
      </select>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <div>
          <label htmlFor="tg-qty">Goal</label>
          <input id="tg-qty" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} />
        </div>
        <div>
          <label htmlFor="tg-unit">Counted in</label>
          <input id="tg-unit" value={unit} placeholder="kg, packages…" onChange={(e) => setUnit(e.target.value)} />
        </div>
      </div>
      <button className="btn alt sm" style={{ marginTop: 10 }} disabled={!valid}>
        Add target
      </button>
    </form>
  );
}

function AddPledge({ driveId }: { driveId: string }) {
  const { org, refresh } = useStock();
  const toast = useToast();
  const [partyId, setPartyId] = useState('');
  const [description, setDescription] = useState('');
  const [qty, setQty] = useState('');
  const [unit, setUnit] = useState('');
  const [approx, setApprox] = useState(false);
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
    setApprox(false);
    await refresh();
    toast('Promise recorded.');
  }

  return (
    <form onSubmit={submit} style={{ marginTop: 14 }}>
      <h3>Record a promise</h3>
      <PartyPicker label="Who promised?" value={partyId} onChange={setPartyId} help="Search or add a name" />
      <label htmlFor="pl-desc">What did they say? (for example About 200 items, mostly toiletries)</label>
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
        This is only a rough number
      </label>
      <button className="btn alt sm" style={{ marginTop: 10 }} disabled={!valid}>
        Record promise
      </button>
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
