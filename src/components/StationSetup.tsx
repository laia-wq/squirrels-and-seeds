import { FormEvent, useState } from 'react';
import { supabase } from '../lib/supabase';
import { friendlyError, rpc } from '../lib/post';
import { Logo } from './Logo';

// A shared tablet signs in anonymously, then trades a one-time code from an admin for a
// restricted "station" membership. There is no shared password to leak, and an admin can
// switch the tablet off at any time.
export function StationSetup(props: { initialCode?: string; onDone: () => void; onCancel: () => void }) {
  const [code, setCode] = useState(props.initialCode ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { data } = await supabase.auth.getSession();
      if (!data.session) {
        const { error: signInError } = await supabase.auth.signInAnonymously();
        if (signInError) throw signInError;
      }
      await rpc('redeem_station_code', { code });
      window.history.replaceState({}, '', window.location.pathname);
      props.onDone();
    } catch (err) {
      setError(friendlyError(err));
      setBusy(false);
    }
  }

  return (
    <main className="center">
      <form className="card" onSubmit={submit}>
        <Logo />
        <h1 style={{ margin: '12px 0 6px' }}>Set up a shared tablet</h1>
        <p className="sub">Ask an administrator for a setup code. It works once and expires after a day.</p>
        <label htmlFor="station-code">Setup code</label>
        <input
          id="station-code"
          required
          autoComplete="off"
          autoCapitalize="none"
          inputMode="text"
          placeholder="1a2b-3c4d-5e6f"
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <button className="btn" style={{ width: '100%', marginTop: 16 }} disabled={busy || !code.trim()}>
          Set up this tablet
        </button>
        <button type="button" className="btn alt" style={{ width: '100%', marginTop: 10 }} onClick={props.onCancel}>
          Back
        </button>
        {error && (
          <p className="notice error" role="alert">
            {error}
          </p>
        )}
      </form>
    </main>
  );
}
