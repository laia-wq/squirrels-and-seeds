import { FormEvent, useState } from 'react';
import { createOrganization } from '../lib/org';
import { en } from '../i18n/en';
import { Logo } from './Logo';

// Phase 0: just names the organization. The goal-based presets arrive in Phase 2.
export function Onboarding({ onCreated }: { onCreated: () => void }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await createOrganization(name.trim());
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
      setBusy(false);
    }
  }

  return (
    <div className="center">
      <div className="card">
        <Logo />
        <h1 style={{ margin: '12px 0 6px' }}>{en.onboarding.title}</h1>
        <p className="sub">{en.onboarding.lead}</p>
        <form onSubmit={submit}>
          <label htmlFor="org-name">{en.onboarding.name}</label>
          <input id="org-name" required value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn" style={{ width: '100%', marginTop: 16 }} disabled={busy || !name.trim()}>
            {en.onboarding.create}
          </button>
        </form>
        {error && (
          <p className="notice error" role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
