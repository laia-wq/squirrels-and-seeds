import { useEffect, useMemo, useState } from 'react';
import { friendlyError, rpc } from '../lib/post';
import { useStock } from '../lib/stock';
import type { Party } from '../lib/types';
import { useToast } from './ui';

// Pick an existing donor or organizer, or add one. A name is optional: an email or phone
// number alone is enough to remember someone. An exact-name or same-email match is reused
// by the database, so adding someone twice never creates a duplicate. Contact details are
// only ever readable by staff and admins.
export function PartyPicker(props: {
  label: string;
  value: string;
  onChange: (partyId: string) => void;
  type?: Party['type'];
  optional?: boolean;
  help?: string;
  noContact?: boolean;
  // Opens the email and phone fields on its own, for example once something has been added to a donation
  autoOpenContact?: boolean;
  // The screen saves the donor itself: anything typed here (a name, an email or a phone) is saved with
  // the donation, and typing nothing saves nothing. The screen reads what was typed through onDraft.
  autoSave?: boolean;
  onDraft?: (draft: { name: string; email: string; phone: string }) => void;
  // What was typed before, so it can be restored when the screen is opened again
  initialDraft?: { name: string; email: string; phone: string };
}) {
  const { org, data, refresh } = useStock();
  const toast = useToast();
  const [q, setQ] = useState(props.initialDraft?.name ?? '');
  const [email, setEmail] = useState(props.initialDraft?.email ?? '');
  const [phone, setPhone] = useState(props.initialDraft?.phone ?? '');
  const [contact, setContact] = useState(Boolean(props.initialDraft?.email || props.initialDraft?.phone));
  const [busy, setBusy] = useState(false);
  const id = useMemo(() => `party-${Math.random().toString(36).slice(2, 8)}`, []);
  const selected = data.parties.find((p) => p.id === props.value);
  useEffect(() => {
    if (props.autoOpenContact) setContact(true);
  }, [props.autoOpenContact]);
  useEffect(() => {
    props.onDraft?.({ name: q, email, phone });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, email, phone]);

  const matches = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? data.parties.filter((p) => p.name.toLowerCase().includes(s)).slice(0, 6) : [];
  }, [q, data.parties]);
  const exact = data.parties.some((p) => p.name.toLowerCase() === q.trim().toLowerCase());
  const hasDetails = q.trim() !== '' || email.trim() !== '' || phone.trim() !== '';

  async function create() {
    setBusy(true);
    try {
      const res = await rpc<{ party_id: string; created: boolean }>('save_donor', {
        org: org.organizationId,
        donor_name: q.trim() || null,
        donor_email: email.trim() || null,
        donor_phone: phone.trim() || null,
        party_kind: props.type ?? 'donor',
      });
      await refresh();
      props.onChange(res.party_id);
      setQ('');
      setEmail('');
      setPhone('');
      setContact(false);
      if (!res.created) toast('We already had them, so we used that record.');
    } catch (e) {
      toast(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  if (selected) {
    return (
      <div>
        <label>{props.label}</label>
        <div className="row" style={{ border: '1.5px solid var(--line)', borderRadius: 12, padding: '6px 12px' }}>
          <span className="grow">
            <b>{selected.name}</b>
          </span>
          <button type="button" className="linkbtn" onClick={() => props.onChange('')}>
            Change
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="picker">
      <label htmlFor={id}>
        {props.label}
        {props.optional ? ' (optional)' : ''}
      </label>
      <input
        id={id}
        value={q}
        autoComplete="off"
        placeholder={props.help ?? 'Type a name, or leave blank for anonymous'}
        onChange={(e) => setQ(e.target.value)}
      />
      {q.trim() !== '' && (
        <ul className="picker-list" aria-label="Matching names">
          {matches.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className="row click"
                onClick={() => {
                  props.onChange(p.id);
                  setQ('');
                }}
              >
                <span className="grow">
                  <b>{p.name}</b>
                  <small>{p.type}</small>
                </span>
              </button>
            </li>
          ))}
          {!exact && !contact && !props.autoSave && (
            <li>
              <button type="button" className="row click" disabled={busy} onClick={() => void create()}>
                <span className="grow">
                  <b>+ Add “{q.trim()}” as new</b>
                </span>
              </button>
            </li>
          )}
        </ul>
      )}
      {/* Contact details are only offered when the Supporters feature is on, since that is where
          they are used. A name alone is always enough. */}
      {!props.noContact && org.capabilities.includes('supporters') && (
        <>
          <button type="button" className="linkbtn" style={{ marginTop: 8 }} aria-expanded={contact} onClick={() => setContact((c) => !c)}>
            {contact ? 'Hide contact details' : 'Add an email or phone (a name is not needed)'}
          </button>
          {contact && (
            <div className="contact-box">
              <label htmlFor={`${id}-email`}>Email (optional)</label>
              <input id={`${id}-email`} type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
              <label htmlFor={`${id}-phone`}>Phone (optional)</label>
              <input id={`${id}-phone`} type="tel" autoComplete="off" value={phone} onChange={(e) => setPhone(e.target.value)} />
              <p className="sub" style={{ margin: '6px 0' }}>
                Only staff can see contact details. Use them only for thanking and following up, as the donor expects.
              </p>
              {!props.autoSave && (
                <button type="button" className="btn alt sm" disabled={busy || !hasDetails} onClick={() => void create()}>
                  Save this donor
                </button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
