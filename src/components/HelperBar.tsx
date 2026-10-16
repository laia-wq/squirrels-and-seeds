import { FormEvent, useEffect, useState } from 'react';
import { getHelperName, getRecentHelpers, setHelperName } from '../lib/helper';
import { Modal } from './ui';

// Shown only on shared tablets. Whoever is at the counter says who they are, so the
// history can show "Sam gave out 3 packages". It is a label, not a login.
export function HelperBar() {
  const [name, setName] = useState(getHelperName());
  const [open, setOpen] = useState(!getHelperName());
  const [draft, setDraft] = useState('');

  useEffect(() => {
    if (open) setDraft('');
  }, [open]);

  function choose(n: string) {
    setHelperName(n);
    setName(n.trim());
    setOpen(false);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (draft.trim()) choose(draft);
  }

  return (
    <>
      <div className="helper-bar">
        <span>Helping today:</span>
        <button className="chip" onClick={() => setOpen(true)} aria-label={name ? `Helping today: ${name}. Change` : 'Choose who is helping'}>
          {name || 'Choose your name'}
        </button>
      </div>
      {open && (
        <Modal title="Who is helping today?" onClose={() => (name ? setOpen(false) : choose(''))}>
          <p className="sub" style={{ marginTop: 0 }}>
            Your name goes in the history next to what you record. You do not need to sign in.
          </p>
          {getRecentHelpers().length > 0 && (
            <div className="chips" style={{ marginBottom: 12 }}>
              {getRecentHelpers().map((n) => (
                <button key={n} className="chip" onClick={() => choose(n)}>
                  {n}
                </button>
              ))}
            </div>
          )}
          <form onSubmit={submit}>
            <label htmlFor="helper-name">Your first name</label>
            <input id="helper-name" value={draft} autoComplete="off" onChange={(e) => setDraft(e.target.value)} />
            <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
              <button className="btn" disabled={!draft.trim()}>
                That is me
              </button>
              <button type="button" className="btn alt" onClick={() => choose('')}>
                Skip
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
