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
          <p className="sub">Donors, organizers and partners, and what each has helped with</p>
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
  const [thanks, setThanks] = useState<string | null>(null);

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
    if (!error) await refresh();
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
    toast('Reminder added');
  }

  async function finish(id: string) {
    const { error } = await supabase.from('follow_ups').update({ status: 'done', done_at: new Date().toISOString() }).eq('id', id);
    if (error) return toast('Could not update it. ' + error.message);
    await refresh();
  }

  // A thank-you that says what they gave and, where we can tell, how much of it has gone out since.
  async function writeThanks() {
    const since = new Date(Date.now() - 365 * 86400000).toISOString();
    const { data: gifts } = await supabase
      .from('receipt_lines')
      .select('item_id, quantity, unit, created_at')
      .eq('party_id', partyId)
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(40);
    const lines = (gifts ?? []).filter((g) => g.quantity !== null && g.unit);
    if (lines.length === 0) {
      setThanks(`Hi ${party?.name ?? 'there'},\n\nThank you for supporting ${org.organizationName}. Your help means a lot to us.\n\nWarm thanks,\n${org.organizationName}`);
      return;
    }
    const first = lines.reduce((m, g) => (g.created_at < m ? g.created_at : m), lines[0].created_at as string);
    const given = new Map<string, number>();
    const { data: outs } = await supabase
      .from('transactions')
      .select('transaction_lines(item_id, quantity, unit)')
      .eq('kind', 'give')
      .gte('created_at', first);
    for (const t of outs ?? []) {
      for (const l of (t as unknown as { transaction_lines: { item_id: string | null; quantity: number | null; unit: string | null }[] }).transaction_lines) {
        if (l.item_id && l.quantity) given.set(`${l.item_id}|${l.unit}`, (given.get(`${l.item_id}|${l.unit}`) ?? 0) + l.quantity);
      }
    }
    const gave = new Map<string, { name: string; qty: number; unit: string; out: number }>();
    for (const g of lines) {
      const item = data.items.find((i) => i.id === g.item_id);
      if (!item) continue;
      const key = `${item.id}|${g.unit}`;
      const cur = gave.get(key) ?? { name: item.name, qty: 0, unit: g.unit as string, out: Math.min(given.get(key) ?? 0, Infinity) };
      cur.qty += g.quantity as number;
      gave.set(key, cur);
    }
    const list = [...gave.values()];
    const said = list.slice(0, 3).map((g) => `${fmtQty(g.qty)} ${g.unit} of ${g.name.toLowerCase()}`);
    const used = list
      .filter((g) => g.out > 0)
      .slice(0, 2)
      .map((g) => `${fmtQty(Math.min(g.out, g.qty))} ${g.unit} of ${g.name.toLowerCase()}`);
    setThanks(
      `Hi ${party?.name ?? 'there'},\n\nThank you for donating ${said.length ? said.join(', ') : 'to us'} to ${org.organizationName}.` +
        (used.length ? ` Since then, ${used.join(' and ')} from donations like yours has already gone out to the people we serve.` : ` It will go to the people we serve.`) +
        `\n\nWarm thanks,\n${org.organizationName}`,
    );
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
      {history.length === 0 && <p className="sub">Nothing recorded against this name yet</p>}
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
        Different units are never added together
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
          {follow.length === 0 && <p className="sub">None open</p>}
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

          <h3 style={{ marginTop: 18 }}>Thank-you note</h3>
          {thanks === null ? (
            <button className="btn alt sm" onClick={() => void writeThanks()}>
              Write a thank-you
            </button>
          ) : (
            <>
              <label htmlFor="thanks-text">Edit it, then copy it or open it in your email</label>
              <textarea id="thanks-text" rows={8} value={thanks} onChange={(e) => setThanks(e.target.value)} />
              <div style={{ display: 'flex', gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
                <button
                  className="btn alt sm"
                  onClick={() =>
                    void navigator.clipboard.writeText(thanks).then(
                      () => toast('Copied'),
                      () => toast('Could not copy'),
                    )
                  }
                >
                  Copy
                </button>
                {contact.email && (
                  <a
                    className="btn alt sm"
                    href={`mailto:${encodeURIComponent(contact.email)}?subject=${encodeURIComponent(`Thank you from ${org.organizationName}`)}&body=${encodeURIComponent(thanks)}`}
                  >
                    Open in email
                  </a>
                )}
              </div>
            </>
          )}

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
