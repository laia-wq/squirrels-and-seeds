import { useMemo, useState } from 'react';
import { friendlyError, rpc } from '../lib/post';
import { useStock } from '../lib/stock';
import type { Party } from '../lib/types';
import { useToast } from './ui';

// Pick an existing donor or organizer, or add one by name. An exact-name match is reused
// by the database, so typing a name that already exists never creates a duplicate.
export function PartyPicker(props: {
  label: string;
  value: string;
  onChange: (partyId: string) => void;
  type?: Party['type'];
  optional?: boolean;
  help?: string;
}) {
  const { org, data, refresh } = useStock();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const id = useMemo(() => `party-${Math.random().toString(36).slice(2, 8)}`, []);
  const selected = data.parties.find((p) => p.id === props.value);

  const matches = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? data.parties.filter((p) => p.name.toLowerCase().includes(s)).slice(0, 6) : [];
  }, [q, data.parties]);
  const exact = data.parties.some((p) => p.name.toLowerCase() === q.trim().toLowerCase());

  async function create() {
    setBusy(true);
    try {
      const res = await rpc<{ party_id: string; created: boolean }>('find_or_create_party', {
        org: org.organizationId,
        party_name: q.trim(),
        party_type: props.type ?? 'donor',
      });
      await refresh();
      props.onChange(res.party_id);
      setQ('');
      if (!res.created) toast('That name already existed, so we used it.');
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
          {!exact && (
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
  );
}
