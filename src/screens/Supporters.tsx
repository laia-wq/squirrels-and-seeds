import { FormEvent, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { ago, fmtQty, useStock } from '../lib/stock';
import { PartyPicker } from '../components/PartyPicker';
import { Drawer, useToast } from '../components/ui';

interface HistoryRow {
  year: number;
  unit: string | null;
  quantity: number | null;
  receipts: number;
}
interface Contact {
  email: string | null;
  phone: string | null;
  address: string | null;
  notes: string | null;
}

const typeLabel = { donor: 'Donor', organizer: 'Organizer', partner: 'Partner' } as const;
const today = () => new Date().toISOString().slice(0, 10);
const fmtDate = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

// A thin directory of the people and groups who give or organize. Contact details are
// staff-only, and this is not a CRM: it exists so history and reminders are not lost.
export function Supporters() {
  const { data, params, canEditCatalog } = useStock();
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<string | null>(params.partyId ?? null);
  const [newId, setNewId] = useState('');

  const list = data.parties.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <>
      <div className="head">
        <div>
          <h1>Supporters</h1>
          <p className="sub">Donors, organizers and partners, and what each has helped with.</p>
        </div>
      </div>
      <div className="tools">
        <div style={{ flex: 1, minWidth: 200 }}>
          <label className="sr-only" htmlFor="sup-search">
            Search supporters
          </label>
          <input id="sup-search" placeholder="Search by name" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      {canEditCatalog && (
        <div className="card" style={{ marginBottom: 16 }}>
          <PartyPicker
            label="Add a supporter"
            value={newId}
            onChange={(id) => {
              setNewId('');
              if (id) setSelected(id);
            }}
            help="Type a name to add, or to find an existing one"
          />
        </div>
      )}
      <div className="card" style={{ padding: '8px 14px' }}>
        {list.length === 0 && <p className="sub" style={{ padding: 16 }}>No supporters yet. They are added when you receive a donation or plan a drive.</p>}
        <ul>
          {list.map((p) => {
            const s = data.partySummaries.find((x) => x.party_id === p.id);
            const facts = [
              s?.last_gift_at ? `Last gave ${ago(s.last_gift_at)}` : 'No gifts recorded',
              s && s.gifts > 0 ? `${s.gifts} ${s.gifts === 1 ? 'gift' : 'gifts'}` : '',
              s && s.drives_organized > 0 ? `organized ${s.drives_organized} ${s.drives_organized === 1 ? 'drive' : 'drives'}` : '',
              s && s.open_promises > 0 ? `${s.open_promises} ${s.open_promises === 1 ? 'promise' : 'promises'} waiting` : '',
              s?.next_follow_up ? `follow up ${s.next_follow_up < today() ? 'overdue' : 'by ' + fmtDate(s.next_follow_up)}` : '',
              canEditCatalog ? (s?.has_contact ? 'contact saved' : 'no contact yet') : '',
            ].filter(Boolean);
            return (
              <li key={p.id}>
                <button className="row click" onClick={() => setSelected(p.id)}>
                  <span className="grow">
                    <b>{p.name}</b> <span className="tag">{typeLabel[p.type]}</span>
                    <small>{facts.join(' · ')}</small>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      {selected && <SupporterDrawer partyId={selected} onClose={() => setSelected(null)} />}
    </>
  );
}

function SupporterDrawer({ partyId, onClose }: { partyId: string; onClose: () => void }) {
  const { org, data, refresh, go, canEditCatalog } = useStock();
  const toast = useToast();
  const party = data.parties.find((p) => p.id === partyId);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [contact, setContact] = useState<Contact>({ email: '', phone: '', address: '', notes: '' });
  const [followBody, setFollowBody] = useState('');
  const [followDue, setFollowDue] = useState('');

  useEffect(() => {
    void supabase
      .from('party_history')
      .select('year,unit,quantity,receipts')
      .eq('party_id', partyId)
      .order('year', { ascending: false })
      .then(({ data: rows }) => setHistory((rows ?? []) as HistoryRow[]));
    if (canEditCatalog) {
      void supabase
        .from('party_contacts')
        .select('email,phone,address,notes')
        .eq('party_id', partyId)
        .maybeSingle()
        .then(({ data: c }) => c && setContact({ email: c.email ?? '', phone: c.phone ?? '', address: c.address ?? '', notes: c.notes ?? '' }));
    }
  }, [partyId, canEditCatalog, data.drives]);

  if (!party) return null;
  const organized = data.drives.filter((d) => d.organizer_id === partyId);
  const pledges = data.pledges.filter((p) => p.party_id === partyId);
  const follow = data.followUps.filter((f) => f.party_id === partyId);

  async function saveContact(e: FormEvent) {
    e.preventDefault();
    const { error } = await supabase.from('party_contacts').upsert({
      party_id: partyId,
      organization_id: org.organizationId,
      email: contact.email?.trim() || null,
      phone: contact.phone?.trim() || null,
      address: contact.address?.trim() || null,
      notes: contact.notes?.trim() || null,
    });
    toast(error ? 'Could not save. ' + error.message : 'Contact details saved.');
    if (!error) {
      await refresh();
      onClose();
    }
  }

  async function addFollowUp(e: FormEvent) {
    e.preventDefault();
    const { error } = await supabase.from('follow_ups').insert({
      organization_id: org.organizationId,
      party_id: partyId,
      due_on: followDue || today(),
      body: followBody.trim(),
      origin: 'manual',
    });
    if (error) return toast('Could not add it. ' + error.message);
    setFollowBody('');
    setFollowDue('');
    await refresh();
    toast('Reminder added.');
    onClose();
  }

  async function finish(id: string) {
    const { error } = await supabase.from('follow_ups').update({ status: 'done', done_at: new Date().toISOString() }).eq('id', id);
    if (error) return toast('Could not update it. ' + error.message);
    await refresh();
  }

  const byYear = [...new Set(history.map((h) => h.year))];

  return (
    <Drawer title={party.name} onClose={onClose}>
      <h2 style={{ fontSize: 26, margin: '18px 0 4px' }}>{party.name}</h2>
      <p className="sub" style={{ margin: 0 }}>
        {party.type}
        {party.external_ref ? ` · CRM reference ${party.external_ref}` : ''}
      </p>

      <h3 style={{ marginTop: 18 }}>What they have given</h3>
      {history.length === 0 && <p className="sub">Nothing recorded against this name yet.</p>}
      {byYear.map((y) => (
        <p key={y} style={{ margin: '4px 0' }}>
          <b>{y}:</b>{' '}
          {history
            .filter((h) => h.year === y)
            .map((h) => (h.unit ? `${fmtQty(h.quantity)} ${h.unit}` : `${h.receipts} receipts without a quantity`))
            .join(', ')}
        </p>
      ))}
      <p className="sub" style={{ marginTop: 4 }}>
        Different units are never added together.
      </p>

      {organized.length > 0 && (
        <>
          <h3 style={{ marginTop: 18 }}>Drives they organized</h3>
          <ul>
            {organized.map((d) => (
              <li key={d.id}>
                <button className="row click" onClick={() => go('needs', { tab: 'drives', driveId: d.id })}>
                  <span className="grow">
                    <b>{d.name}</b>
                    <small>{d.starts_on ? fmtDate(d.starts_on) : 'no date'}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {pledges.length > 0 && (
        <>
          <h3 style={{ marginTop: 18 }}>Waiting on</h3>
          <ul>
            {pledges.map((p) => (
              <li key={p.id} className="row">
                <span className="grow">
                  {p.description}
                  {p.quantity ? <small>{p.quantity_approximate ? 'about ' : ''}{fmtQty(p.quantity)} {p.unit}</small> : null}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      {canEditCatalog && (
        <>
          <h3 style={{ marginTop: 18 }}>Follow-ups</h3>
          {follow.length === 0 && <p className="sub">None open.</p>}
          {follow.map((f) => (
            <div key={f.id} className="hist">
              <div className="grow">
                <b>{f.body}</b>
                <small>
                  due {fmtDate(f.due_on)}
                  {f.origin === 'suggested' ? ' · suggested' : ''}
                </small>
              </div>
              <button className="linkbtn" style={{ color: 'var(--forest)' }} onClick={() => void finish(f.id)}>
                Done
              </button>
            </div>
          ))}
          <form onSubmit={addFollowUp}>
            <label htmlFor="fu-body">Add a reminder</label>
            <input id="fu-body" value={followBody} onChange={(e) => setFollowBody(e.target.value)} placeholder="Call about the spring drive" />
            <label htmlFor="fu-due">Due</label>
            <input id="fu-due" type="date" value={followDue} onChange={(e) => setFollowDue(e.target.value)} />
            <button className="btn alt sm" style={{ marginTop: 10 }} disabled={!followBody.trim()}>
              Add reminder
            </button>
          </form>

          <h3 style={{ marginTop: 18 }}>Contact details</h3>
          <p className="sub" style={{ marginTop: 4 }}>
            Only staff can see these. Keep your full records in your CRM and add only what you need here.
          </p>
          <form onSubmit={saveContact}>
            <label htmlFor="ct-email">Email</label>
            <input id="ct-email" type="email" value={contact.email ?? ''} onChange={(e) => setContact({ ...contact, email: e.target.value })} />
            <label htmlFor="ct-phone">Phone</label>
            <input id="ct-phone" value={contact.phone ?? ''} onChange={(e) => setContact({ ...contact, phone: e.target.value })} />
            <label htmlFor="ct-notes">Notes</label>
            <input id="ct-notes" value={contact.notes ?? ''} onChange={(e) => setContact({ ...contact, notes: e.target.value })} />
            <button className="btn alt sm" style={{ marginTop: 10 }}>
              Save contact details
            </button>
          </form>
        </>
      )}
    </Drawer>
  );
}
