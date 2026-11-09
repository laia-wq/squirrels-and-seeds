import { FormEvent, useCallback, useEffect, useState } from 'react';
import type { OrgContext } from '../lib/org';
import { supabase } from '../lib/supabase';
import { Modal, useToast } from './ui';

type Kind = 'idea' | 'problem' | 'question' | 'praise';
const kinds: { id: Kind; label: string; hint: string }[] = [
  { id: 'idea', label: 'An idea', hint: 'Something that would make this easier' },
  { id: 'problem', label: 'Something is wrong', hint: 'A bug, a confusing screen, a wrong number' },
  { id: 'question', label: 'A question', hint: 'You are not sure how something works' },
  { id: 'praise', label: 'It works well', hint: 'Something worth keeping' },
];

// A button and a small form, available to everyone on the team. The message is saved with the
// screen it was sent from, so small details are easy to place later.
export function FeedbackButton(props: { org: OrgContext; page: string; className?: string; children?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className={props.className} onClick={() => setOpen(true)}>
        {props.children ?? 'Send feedback'}
      </button>
      {open && <FeedbackForm org={props.org} page={props.page} onClose={() => setOpen(false)} />}
    </>
  );
}

function FeedbackForm({ org, page, onClose }: { org: OrgContext; page: string; onClose: () => void }) {
  const toast = useToast();
  const [kind, setKind] = useState<Kind>('idea');
  const [audience, setAudience] = useState<'organization' | 'builder'>('organization');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function send(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase
      .from('feedback')
      .insert({ organization_id: org.organizationId, kind, audience, message: message.trim(), page, role: org.role });
    setBusy(false);
    if (error) return toast('Could not send it. ' + error.message);
    toast('Thank you, that was sent');
    onClose();
  }

  return (
    <Modal title="Send feedback" onClose={onClose}>
      <form onSubmit={send}>
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend>Who is this for?</legend>
          <label className="sw">
            <input type="radio" name="fb-audience" checked={audience === 'organization'} onChange={() => setAudience('organization')} />
            <span>
              My organization
              <small style={{ display: 'block', fontWeight: 500, color: 'var(--mute)' }}>Your admins will read it</small>
            </span>
          </label>
          <label className="sw">
            <input type="radio" name="fb-audience" checked={audience === 'builder'} onChange={() => setAudience('builder')} />
            <span>
              The app's builder
              <small style={{ display: 'block', fontWeight: 500, color: 'var(--mute)' }}>Your admins will not see it</small>
            </span>
          </label>
        </fieldset>
        <fieldset style={{ border: 0, padding: 0, margin: '12px 0 0' }}>
          <legend className="sr-only">What kind of feedback</legend>
          {kinds.map((k) => (
            <label key={k.id} className="sw">
              <input type="radio" name="fb-kind" checked={kind === k.id} onChange={() => setKind(k.id)} />
              <span>
                {k.label}
                <small style={{ display: 'block', fontWeight: 500, color: 'var(--mute)' }}>{k.hint}</small>
              </span>
            </label>
          ))}
        </fieldset>
        <label htmlFor="fb-message">What would you like to say?</label>
        <textarea id="fb-message" rows={5} required value={message} onChange={(e) => setMessage(e.target.value)} />
        <p className="sub" style={{ fontSize: 13 }}>
          Please do not include names or details about the people you serve
        </p>
        <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
          <button className="btn" disabled={busy || !message.trim()}>
            Send
          </button>
          <button type="button" className="btn alt" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface FeedbackRow {
  id: string;
  kind: Kind;
  message: string;
  page: string | null;
  role: string | null;
  status: 'new' | 'read' | 'done';
  created_at: string;
}

// Admins read what the team sent here.
export function FeedbackInbox() {
  const toast = useToast();
  const [rows, setRows] = useState<FeedbackRow[] | null>(null);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('feedback')
      .select('id,kind,message,page,role,status,created_at')
      .eq('audience', 'organization')
      .order('created_at', { ascending: false })
      .limit(200);
    setRows((data ?? []) as FeedbackRow[]);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function setStatus(id: string, status: FeedbackRow['status']) {
    const { error } = await supabase.from('feedback').update({ status }).eq('id', id);
    if (error) return toast('Could not update it. ' + error.message);
    await load();
  }

  const unread = (rows ?? []).filter((r) => r.status !== 'done').length;
  const label = (k: Kind) => kinds.find((x) => x.id === k)?.label ?? k;

  return (
    <section className="card" aria-labelledby="fb-h">
      <div className="setup-head">
        <div>
          <h2 id="fb-h">Feedback from your team</h2>
          <p className="sub" style={{ marginTop: 2 }}>
            {rows === null ? 'Loading' : rows.length === 0 ? 'Nothing yet' : `${unread} open, ${rows.length} in all`}
          </p>
        </div>
        {rows !== null && rows.length > 0 && (
          <button className="btn alt sm" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            {open ? 'Hide' : 'Read'}
          </button>
        )}
      </div>
      {open && (
        <ul style={{ marginTop: 10 }}>
          {(rows ?? []).map((r) => (
            <li key={r.id} className="row" style={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
              <div className="grow">
                <b>{label(r.kind)}</b> {r.status !== 'done' ? <span className="tag">Open</span> : <span className="tag done">Done</span>}
                <p style={{ margin: '4px 0', whiteSpace: 'pre-wrap' }}>{r.message}</p>
                <small>
                  {new Date(r.created_at).toLocaleDateString()} · {r.role ?? 'team'}
                  {r.page ? ` · from ${r.page}` : ''}
                </small>
              </div>
              {r.status !== 'done' ? (
                <button className="linkbtn" onClick={() => void setStatus(r.id, 'done')}>
                  Done
                </button>
              ) : (
                <button className="linkbtn" onClick={() => void setStatus(r.id, 'new')}>
                  Reopen
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
