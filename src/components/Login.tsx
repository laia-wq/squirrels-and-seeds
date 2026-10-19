import { FormEvent, useState } from 'react';
import { supabase, isConfigured } from '../lib/supabase';
import { en } from '../i18n/en';
import { Logo } from './Logo';

export function Login({ onStation }: { onStation: () => void }) {
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [message, setMessage] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setStatus('sending');
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: window.location.origin },
    });
    if (error) {
      setStatus('error');
      setMessage(error.message);
    } else {
      setStatus('sent');
    }
  }

  return (
    <main className="center">
      <div className="card">
        <Logo />
        <h1 style={{ margin: '12px 0 6px' }}>{en.login.title}</h1>
        <p className="sub">{en.login.lead}</p>
        {!isConfigured && (
          <p className="notice error" role="alert">
            Supabase is not configured. Copy .env.example to .env.local and fill in the project URL and anon key.
          </p>
        )}
        <form onSubmit={submit}>
          <label htmlFor="email">{en.login.email}</label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <button className="btn" style={{ width: '100%', marginTop: 16 }} disabled={status === 'sending'}>
            {en.login.send}
          </button>
        </form>
        <p className="sub" style={{ marginTop: 18 }}>
          Setting up a shared tablet?{' '}
          <button type="button" className="linkbtn" style={{ color: 'var(--forest)' }} onClick={onStation}>
            Use a setup code
          </button>
        </p>
        {status === 'sent' && (
          <p className="notice" role="status">
            {en.login.sent}
          </p>
        )}
        {status === 'error' && (
          <p className="notice error" role="alert">
            {message}
          </p>
        )}
      </div>
    </main>
  );
}
