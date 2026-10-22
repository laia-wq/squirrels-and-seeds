import { FormEvent, useState } from 'react';
import { supabase } from '../lib/supabase';
import { ago, fmtQty, useStock, variantText } from '../lib/stock';
import type { ItemState, Need } from '../lib/types';
import { LevelPill, Pill, useToast } from '../components/ui';
import { ShareNeeds } from '../components/ShareNeeds';
import { ItemDrawer } from './Inventory';

// Needs come from two places that are never merged into one number:
//   * derived: items whose fresh count or level says they are short
//   * posted: needs staff wrote down, which can exist with no stock record at all
export function Needs() {
  const { data, canEditCatalog, refresh } = useStock();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [peek, setPeek] = useState<string | null>(null);

  const short = data.states.filter((s) => s.state === 'short');
  const check = data.states.filter((s) => s.state === 'check');
  const itemFor = (id: string) => data.items.find((i) => i.id === id);
  const locFor = (id: string | null) => data.locations.find((l) => l.id === id)?.name;

  async function setStatus(need: Need, status: 'resolved' | 'dismissed') {
    const { error } = await supabase
      .from('needs')
      .update({ status, resolved_at: new Date().toISOString() })
      .eq('id', need.id);
    if (error) return toast('Could not update it. ' + error.message);
    await refresh();
    toast(status === 'resolved' ? 'Marked as met.' : 'Removed from the list.');
  }

  async function setUrgency(need: Need, urgency: Need['urgency']) {
    const { error } = await supabase.from('needs').update({ urgency }).eq('id', need.id);
    if (error) return toast('Could not update it. ' + error.message);
    await refresh();
  }

  return (
    <>
      <div className="head">
        <div>
          <h1>Needs</h1>
          <p className="sub">What would help most. Counts and levels stay separate, and nothing here is guessed.</p>
        </div>
        {canEditCatalog && (
          <button className="btn" onClick={() => setAdding((a) => !a)} aria-expanded={adding}>
            {adding ? 'Close' : 'Post a need'}
          </button>
        )}
      </div>

      {adding && <NeedForm onDone={() => setAdding(false)} />}

      <div className="grid g2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
        <div className="card">
          <h2>Running low</h2>
          <p className="sub" style={{ marginTop: 4 }}>
            Worked out from fresh counts and levels.
          </p>
          {short.length === 0 && <p className="sub">Nothing is short right now.</p>}
          <ul>
            {short.map((s) => (
              <li key={s.item_id}>
                <button className="row click" onClick={() => setPeek(s.item_id)}>
                  <span className="grow">
                    <b>{s.name}</b>
                    {itemFor(s.item_id) && variantText(itemFor(s.item_id)!) && <small>{variantText(itemFor(s.item_id)!)}</small>}
                  </span>
                  <ShortDetail s={s} />
                </button>
              </li>
            ))}
          </ul>
          {check.length > 0 && (
            <>
              <h3 style={{ marginTop: 16 }}>Check the shelf</h3>
              <p className="sub" style={{ marginTop: 4 }}>
                These could be short, but the numbers are old or unclear. They are not counted as shortages.
              </p>
              <ul>
                {check.slice(0, 8).map((s) => (
                  <li key={s.item_id}>
                    <button className="row click" onClick={() => setPeek(s.item_id)}>
                      <span className="grow">{s.name}</span>
                      <Pill tone="low" dashed>
                        Check again
                      </Pill>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>

        <div className="card">
          <h2>Posted needs</h2>
          <p className="sub" style={{ marginTop: 4 }}>
            Written down by staff. These do not depend on any stock record.
          </p>
          {data.needs.length === 0 && <p className="sub">No needs posted yet.</p>}
          <ul>
            {data.needs.map((n) => {
              const item = n.item_id ? itemFor(n.item_id) : undefined;
              const cat = n.category_id ? data.categories.find((c) => c.id === n.category_id) : undefined;
              return (
                <li key={n.id} className="row" style={{ flexWrap: 'wrap' }}>
                  <div className="grow">
                    <b>{n.title ?? item?.name ?? cat?.name}</b>
                    <small>
                      {[
                        n.quantity ? `${fmtQty(n.quantity)} ${n.unit}` : '',
                        locFor(n.location_id) ? `for ${locFor(n.location_id)}` : '',
                        n.shareable ? 'can be shared' : 'internal',
                        `added ${ago(n.created_at)}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </div>
                  {canEditCatalog ? (
                    <>
                      <label className="sr-only" htmlFor={`u-${n.id}`}>
                        Urgency
                      </label>
                      <select
                        id={`u-${n.id}`}
                        style={{ width: 120 }}
                        value={n.urgency}
                        onChange={(e) => void setUrgency(n, e.target.value as Need['urgency'])}
                      >
                        <option value="low">Low</option>
                        <option value="normal">Normal</option>
                        <option value="urgent">Urgent</option>
                      </select>
                      <button className="linkbtn" style={{ color: 'var(--forest)' }} onClick={() => void setStatus(n, 'resolved')}>
                        Met
                      </button>
                      <button className="linkbtn danger" onClick={() => void setStatus(n, 'dismissed')}>
                        Remove
                      </button>
                    </>
                  ) : (
                    <Pill tone={n.urgency === 'urgent' ? 'out' : 'low'}>{n.urgency === 'urgent' ? 'Urgent' : n.urgency}</Pill>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </div>
      {canEditCatalog && (
        <div style={{ marginTop: 16 }}>
          <ShareNeeds />
        </div>
      )}
      {peek && <ItemDrawer itemId={peek} onClose={() => setPeek(null)} />}
    </>
  );
}

function ShortDetail({ s }: { s: ItemState }) {
  if (s.mode === 'approximate' && s.lowest_level) {
    return (
      <LevelPill level={s.lowest_level} />
    );
  }
  return (
    <div className="qty">
      {fmtQty(s.exact_total)}
      <small>
        {s.unit}
        {s.shortfall ? `, ${fmtQty(s.shortfall)} short` : ''}
      </small>
    </div>
  );
}

function NeedForm({ onDone }: { onDone: () => void }) {
  const { org, data, refresh } = useStock();
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [itemId, setItemId] = useState('');
  const [urgency, setUrgency] = useState<Need['urgency']>('normal');
  const [qty, setQty] = useState('');
  const [unit, setUnit] = useState('');
  const [locationId, setLocationId] = useState('');
  const [shareable, setShareable] = useState(false);
  const [busy, setBusy] = useState(false);

  const n = qty.trim() === '' ? null : Number(qty);
  const valid = (title.trim() || itemId) && (n === null || (Number.isFinite(n) && n > 0 && unit.trim()));

  const chosen = data.items.find((i) => i.id === itemId);
  const q = title.trim().toLowerCase();
  const matches = q ? data.items.filter((i) => `${i.name} ${variantText(i)}`.toLowerCase().includes(q)).slice(0, 5) : [];

  async function submit(e: FormEvent) {
    e.preventDefault();
    // The same thing is only listed once, so the list stays easy to read.
    const duplicate = data.needs.some((x) =>
      itemId ? x.item_id === itemId : x.title !== null && x.title.trim().toLowerCase() === q,
    );
    if (duplicate) return toast('That is already on the list. Change its urgency there instead.');
    setBusy(true);
    const { error } = await supabase.from('needs').insert({
      organization_id: org.organizationId,
      item_id: itemId || null,
      title: itemId ? null : title.trim() || null,
      urgency,
      quantity: n,
      unit: n === null ? null : unit.trim(),
      location_id: locationId || null,
      shareable,
    });
    setBusy(false);
    if (error) return toast('Could not post it. ' + error.message);
    await refresh();
    toast('Need posted.');
    onDone();
  }

  return (
    <form className="card" style={{ marginBottom: 16 }} onSubmit={submit}>
      <h2>Post a need</h2>
      <label htmlFor="need-title">What is needed?</label>
      {chosen ? (
        <div className="row" style={{ border: '1.5px solid var(--line)', borderRadius: 12, padding: '6px 12px' }}>
          <span className="grow">
            <b>{chosen.name}</b>
            {variantText(chosen) && <small>{variantText(chosen)}</small>}
          </span>
          <button
            type="button"
            className="linkbtn"
            onClick={() => {
              setItemId('');
              setTitle('');
            }}
          >
            Change
          </button>
        </div>
      ) : (
        <>
          <input
            id="need-title"
            autoComplete="off"
            value={title}
            placeholder="Type to search your items, or write something new like Winter coats, any size"
            onChange={(e) => setTitle(e.target.value)}
          />
          {matches.length > 0 && (
            <ul className="picker-list" aria-label="Items you already have">
              {matches.map((i) => (
                <li key={i.id}>
                  <button
                    type="button"
                    className="row click"
                    onClick={() => {
                      setItemId(i.id);
                      setTitle('');
                      if (!unit) setUnit(i.unit);
                    }}
                  >
                    <span className="grow">
                      <b>{i.name}</b>
                      {variantText(i) && <small>{variantText(i)}</small>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
        <div>
          <label htmlFor="need-qty">How many (optional)</label>
          <input id="need-qty" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} />
        </div>
        <div>
          <label htmlFor="need-unit">Unit</label>
          <input id="need-unit" value={unit} onChange={(e) => setUnit(e.target.value)} />
        </div>
        <div>
          <label htmlFor="need-urgency">Urgency</label>
          <select id="need-urgency" value={urgency} onChange={(e) => setUrgency(e.target.value as Need['urgency'])}>
            <option value="low">Low</option>
            <option value="normal">Normal</option>
            <option value="urgent">Urgent</option>
          </select>
        </div>
      </div>
      {data.locations.length > 1 && (
        <>
          <label htmlFor="need-loc">For a particular place? (optional)</label>
          <select id="need-loc" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
            <option value="">Anywhere</option>
            {data.locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </>
      )}
      <label className="sw">
        <input type="checkbox" checked={shareable} onChange={(e) => setShareable(e.target.checked)} />
        OK to share publicly (only the item and urgency are shared, never stock or places)
      </label>
      <button className="btn" style={{ marginTop: 14 }} disabled={!valid || busy}>
        Post need
      </button>
    </form>
  );
}
