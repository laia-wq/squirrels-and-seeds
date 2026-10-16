import { FormEvent, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { friendlyError, rpc } from '../lib/post';
import { ago, useStock } from '../lib/stock';
import { Modal, Pill, useToast } from '../components/ui';

interface Member {
  id: string;
  user_id: string;
  role: 'admin' | 'staff' | 'volunteer' | 'station';
  display_name: string | null;
  email: string | null;
  allowed_location_ids: string[] | null;
  revoked_at: string | null;
}
interface Invite {
  id: string;
  email: string;
  role: 'admin' | 'staff' | 'volunteer';
  display_name: string | null;
  allowed_location_ids: string[] | null;
  expires_at: string;
}
interface Station {
  id: string;
  name: string;
  user_id: string | null;
  redeemed_at: string | null;
  revoked_at: string | null;
  code_expires_at: string | null;
  allowed_location_ids: string[] | null;
  created_at: string;
}

const roleHelp: Record<string, string> = {
  admin: 'Everything, including settings and the team.',
  staff: 'Add items and drives, see donor contact details, and correct entries.',
  volunteer: 'Receive, give out, move and count. No donor contact details.',
};

export function Team() {
  const { org, data } = useStock();
  const toast = useToast();
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [stations, setStations] = useState<Station[]>([]);
  const [placesFor, setPlacesFor] = useState<Member | null>(null);
  const [newCode, setNewCode] = useState<{ name: string; code: string } | null>(null);
  const [inviteText, setInviteText] = useState('');
  const [showRemoved, setShowRemoved] = useState(false);

  async function load() {
    const [m, i, s] = await Promise.all([
      supabase.from('memberships').select('id,user_id,role,display_name,email,allowed_location_ids,revoked_at').order('created_at'),
      supabase.from('invitations').select('id,email,role,display_name,allowed_location_ids,expires_at').eq('status', 'pending').order('created_at'),
      supabase.from('stations').select('id,name,user_id,redeemed_at,revoked_at,code_expires_at,allowed_location_ids,created_at').order('created_at'),
    ]);
    setMembers((m.data ?? []) as Member[]);
    setInvites((i.data ?? []) as Invite[]);
    setStations((s.data ?? []) as Station[]);
  }
  useEffect(() => {
    void load();
  }, []);

  const people = members.filter((m) => m.role !== 'station');
  const active = people.filter((m) => !m.revoked_at);
  const removed = people.filter((m) => m.revoked_at);
  const placeName = (ids: string[] | null) =>
    ids === null ? 'All places' : ids.map((id) => data.locations.find((l) => l.id === id)?.name).filter(Boolean).join(', ') || 'No places';

  async function changeRole(m: Member, role: string) {
    const { error } = await supabase.from('memberships').update({ role }).eq('id', m.id);
    if (error) toast(error.message);
    await load();
  }
  async function setActive(m: Member, on: boolean) {
    const { error } = await supabase.from('memberships').update({ revoked_at: on ? null : new Date().toISOString() }).eq('id', m.id);
    if (error) toast(error.message);
    else toast(on ? 'Access restored.' : 'Removed. They can no longer see anything.');
    await load();
  }
  async function savePlaces(m: Member, ids: string[] | null) {
    const { error } = await supabase.from('memberships').update({ allowed_location_ids: ids }).eq('id', m.id);
    if (error) toast(error.message);
    setPlacesFor(null);
    await load();
  }
  async function revokeInvite(i: Invite) {
    await supabase.from('invitations').update({ status: 'revoked' }).eq('id', i.id);
    await load();
  }
  async function revokeStation(s: Station) {
    try {
      await rpc('revoke_station', { org: org.organizationId, target_station: s.id });
      toast('Tablet switched off. It can no longer open anything.');
      await load();
    } catch (e) {
      toast(friendlyError(e));
    }
  }

  const message = (email: string, role: string) =>
    `You have been invited to ${org.organizationName} on Squirrels & Seeds as ${role}. Open ${window.location.origin} and sign in with ${email}. You will get a sign-in link by email, so no password is needed.`;

  return (
    <>
      <div className="head">
        <div>
          <h1>Team</h1>
          <p className="sub">Who can use {org.organizationName}, and what they can see.</p>
        </div>
      </div>

      <div className="grid">
        <div className="card">
          <h2>People</h2>
          <ul>
            {active.map((m) => (
              <li key={m.id} className="line" style={{ gridTemplateColumns: '1fr 150px' }}>
                <div>
                  <b>{m.display_name || m.email || 'Unnamed'}</b>
                  <small style={{ display: 'block', color: 'var(--mute)' }}>{m.email}</small>
                  <small style={{ display: 'block', color: 'var(--mute)' }}>{placeName(m.allowed_location_ids)}</small>
                </div>
                <div>
                  <label htmlFor={`role-${m.id}`} className="sr-only">
                    Role for {m.display_name || m.email}
                  </label>
                  <select id={`role-${m.id}`} value={m.role} onChange={(e) => void changeRole(m, e.target.value)}>
                    <option value="admin">Admin</option>
                    <option value="staff">Staff</option>
                    <option value="volunteer">Volunteer</option>
                  </select>
                </div>
                <div className="wide" style={{ display: 'flex', gap: 14 }}>
                  <button className="linkbtn" style={{ color: 'var(--forest)' }} onClick={() => setPlacesFor(m)}>
                    Places
                  </button>
                  <button className="linkbtn" onClick={() => void setActive(m, false)}>
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
          {removed.length > 0 && (
            <>
              <button className="btn alt sm" aria-expanded={showRemoved} onClick={() => setShowRemoved((s) => !s)}>
                {showRemoved ? 'Hide removed people' : `Removed people (${removed.length})`}
              </button>
              {showRemoved &&
                removed.map((m) => (
                  <div key={m.id} className="row">
                    <span className="grow">
                      <b>{m.display_name || m.email}</b>
                      <small>removed</small>
                    </span>
                    <button className="linkbtn" style={{ color: 'var(--forest)' }} onClick={() => void setActive(m, true)}>
                      Restore
                    </button>
                  </div>
                ))}
            </>
          )}
        </div>

        <InviteForm
          onInvited={async (email, role) => {
            setInviteText(message(email, role));
            await load();
          }}
        />
        {inviteText && (
          <div className="card">
            <h3>Send them this</h3>
            <p className="sub">We do not send email ourselves yet. Copy this into a message to them.</p>
            <p style={{ background: 'var(--sagel)', padding: 12, borderRadius: 12 }}>{inviteText}</p>
            <button
              className="btn alt sm"
              onClick={() => void navigator.clipboard.writeText(inviteText).then(() => toast('Copied.'))}
            >
              Copy
            </button>
          </div>
        )}

        {invites.length > 0 && (
          <div className="card">
            <h2>Waiting to join</h2>
            <ul>
              {invites.map((i) => (
                <li key={i.id} className="row" style={{ flexWrap: 'wrap' }}>
                  <span className="grow">
                    <b>{i.display_name || i.email}</b>
                    <small>
                      {i.email} · {i.role} · expires {ago(i.expires_at).replace(' ago', '')}
                    </small>
                  </span>
                  <button
                    className="linkbtn"
                    style={{ color: 'var(--forest)' }}
                    onClick={() => void navigator.clipboard.writeText(message(i.email, i.role)).then(() => toast('Message copied.'))}
                  >
                    Copy message
                  </button>
                  <button className="linkbtn" onClick={() => void revokeInvite(i)}>
                    Cancel
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="card">
          <h2>Shared tablets</h2>
          <p className="sub" style={{ marginTop: 4 }}>
            A tablet at the counter gets its own limited access from a one-time code, so nobody shares a password. It can receive, give out,
            move and count, but cannot see donor details or settings. Switch it off here at any time.
          </p>
          <ul>
            {stations.map((s) => {
              const status = s.revoked_at ? 'off' : s.user_id ? 'active' : 'waiting';
              return (
                <li key={s.id} className="row" style={{ flexWrap: 'wrap' }}>
                  <span className="grow">
                    <b>{s.name}</b>
                    <small>
                      {status === 'active' && `Set up ${ago(s.redeemed_at)}`}
                      {status === 'waiting' && 'Waiting for the setup code to be used'}
                      {status === 'off' && 'Switched off'} · {placeName(s.allowed_location_ids)}
                    </small>
                  </span>
                  <Pill tone={status === 'active' ? 'ok' : status === 'waiting' ? 'low' : 'out'} dashed={status === 'waiting'}>
                    {status === 'active' ? '● Active' : status === 'waiting' ? '◷ Waiting' : '✕ Off'}
                  </Pill>
                  {status !== 'off' && (
                    <button className="linkbtn" onClick={() => void revokeStation(s)}>
                      Switch off
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          <StationForm onCreated={(name, code) => { setNewCode({ name, code }); void load(); }} />
        </div>

        <div className="card">
          <h2>What each role can do</h2>
          <ul>
            {Object.entries(roleHelp).map(([k, v]) => (
              <li key={k} className="row">
                <span className="grow">
                  <b style={{ textTransform: 'capitalize' }}>{k}</b>
                  <small>{v}</small>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {placesFor && (
        <PlacesModal
          title={`Places for ${placesFor.display_name || placesFor.email}`}
          initial={placesFor.allowed_location_ids}
          onClose={() => setPlacesFor(null)}
          onSave={(ids) => void savePlaces(placesFor, ids)}
        />
      )}

      {newCode && (
        <Modal title={`Set up ${newCode.name}`} onClose={() => setNewCode(null)}>
          <p>On the tablet, open this address, then choose “Use a setup code”. The code works once and expires in 24 hours.</p>
          <p style={{ font: '700 28px Fraunces, serif', letterSpacing: 2, margin: '12px 0' }}>{newCode.code}</p>
          <p className="sub" style={{ wordBreak: 'break-all' }}>
            {window.location.origin}/?station={newCode.code}
          </p>
          <p className="warn">We cannot show this code again.</p>
          <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
            <button
              className="btn alt"
              onClick={() => void navigator.clipboard.writeText(`${window.location.origin}/?station=${newCode.code}`).then(() => toast('Link copied.'))}
            >
              Copy link
            </button>
            <button className="btn" onClick={() => setNewCode(null)}>
              Done
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}

function PlacesModal(props: { title: string; initial: string[] | null; onSave: (ids: string[] | null) => void; onClose: () => void }) {
  const { data } = useStock();
  const [all, setAll] = useState(props.initial === null);
  const [ids, setIds] = useState<string[]>(props.initial ?? []);
  return (
    <Modal title={props.title} onClose={props.onClose}>
      <label className="sw">
        <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
        Everywhere (except places marked private)
      </label>
      {!all &&
        data.locations.map((l) => (
          <label key={l.id} className="sw">
            <input
              type="checkbox"
              checked={ids.includes(l.id)}
              onChange={() => setIds((cur) => (cur.includes(l.id) ? cur.filter((x) => x !== l.id) : [...cur, l.id]))}
            />
            {l.name}
            {l.visibility === 'restricted' ? ' (private)' : ''}
          </label>
        ))}
      <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
        <button className="btn" onClick={() => props.onSave(all ? null : ids)}>
          Save
        </button>
        <button className="btn alt" onClick={props.onClose}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}

function InviteForm({ onInvited }: { onInvited: (email: string, role: string) => Promise<void> }) {
  const { org } = useStock();
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState('volunteer');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await rpc('invite_member', { org: org.organizationId, invitee_email: email, invitee_role: role, invitee_name: name || null });
      const sent = email.trim().toLowerCase();
      setEmail('');
      setName('');
      await onInvited(sent, role);
    } catch (err) {
      toast(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={submit}>
      <h2>Invite someone</h2>
      <label htmlFor="inv-email">Their email address</label>
      <input id="inv-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      <label htmlFor="inv-name">Their name (optional)</label>
      <input id="inv-name" value={name} onChange={(e) => setName(e.target.value)} />
      <label htmlFor="inv-role">What can they do?</label>
      <select id="inv-role" value={role} onChange={(e) => setRole(e.target.value)}>
        <option value="volunteer">Volunteer: {roleHelp.volunteer}</option>
        <option value="staff">Staff: {roleHelp.staff}</option>
        <option value="admin">Admin: {roleHelp.admin}</option>
      </select>
      <button className="btn" style={{ marginTop: 14 }} disabled={busy || !email.trim()}>
        Invite
      </button>
    </form>
  );
}

function StationForm({ onCreated }: { onCreated: (name: string, code: string) => void }) {
  const { org } = useStock();
  const toast = useToast();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await rpc<{ code: string }>('create_station', { org: org.organizationId, station_name: name });
      onCreated(name.trim(), res.code);
      setName('');
    } catch (err) {
      toast(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} style={{ marginTop: 14 }}>
      <label htmlFor="st-name">Add a tablet (for example Front counter)</label>
      <div style={{ display: 'flex', gap: 10 }}>
        <input id="st-name" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn" style={{ whiteSpace: 'nowrap' }} disabled={busy || !name.trim()}>
          Get a code
        </button>
      </div>
    </form>
  );
}
