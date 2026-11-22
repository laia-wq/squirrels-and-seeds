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
  // The screen saves the donor itself: anything typed here (a name, an email or a phone) is saved with
  // the donation, and typing nothing saves nothing. The screen reads what was typed through onDraft.
  autoSave?: boolean;
  onDraft?: (draft: { name: string; email: string; phone: string }) => void;
  // What was typed before, so it can be restored when the screen is opened again
  initialDraft?: { name: string; email: string; phone: string };
  // A heading, then name, email, phone and the Save button side by side (for adding a supporter)
  row?: boolean;
}) {
  const { org, data, refresh } = useStock();
  const toast = useToast();
  const [q, setQ] = useState(props.initialDraft?.name ?? '');
  const [email, setEmail] = useState(props.initialDraft?.email ?? '');
  const [phone, setPhone] = useState(props.initialDraft?.phone ?? '');
  const [busy, setBusy] = useState(false);
  const id = useMemo(() => `party-${Math.random().toString(36).slice(2, 8)}`, []);
  const selected = data.parties.find((p) => p.id === props.value);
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

  if (props.row) {
    const showContact = !props.noContact && org.capabilities.includes('supporters');
    return (
      <div className="picker party-row">
        <h2 className="party-row-title">{props.label}</h2>
        <div className={`party-row-fields${showContact ? '' : ' name-only'}`}>
          <div>
            <label htmlFor={id}>Name</label>
            <input id={id} value={q} autoComplete="off" placeholder={props.help} onChange={(e) => setQ(e.target.value)} />
          </div>
          {showContact && (
            <>
              <div>
                <label htmlFor={`${id}-email`}>Email</label>
                <input id={`${id}-email`} type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              <div>
                <label htmlFor={`${id}-phone`}>Phone</label>
                <input id={`${id}-phone`} type="tel" autoComplete="off" value={phone} onChange={(e) => setPhone(e.target.value)} />
              </div>
            </>
          )}
          <button type="button" className="btn" disabled={busy || !hasDetails} onClick={() => void create()}>
            Save
          </button>
        </div>
        {q.trim() !== '' && matches.length > 0 && (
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
          </ul>
        )}
      </div>
    );
  }

  return (
    <div className="picker">
      <div className="pname">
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
      {q.trim() !== '' && (matches.length > 0 || (!exact && !props.autoSave)) && (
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
          {!exact && !props.autoSave && (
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
      </div>
      {/* Email and phone sit right under the name, no extra click. Offered only when the Supporters feature is on, since that is
          where they are used. A name alone is always enough. */}
      {!props.noContact && org.capabilities.includes('supporters') && (
        <div className="contact-grid">
          <div>
            <label htmlFor={`${id}-email`}>Email</label>
            <input id={`${id}-email`} type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div>
            <label htmlFor={`${id}-phone`}>Phone</label>
            <input id={`${id}-phone`} type="tel" autoComplete="off" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
          {!props.autoSave && (
            <button type="button" className="btn alt sm" style={{ gridColumn: '1 / -1' }} disabled={busy || !hasDetails} onClick={() => void create()}>
              Save this donor
            </button>
          )}
        </div>
      )}
    </div>
  );
}
