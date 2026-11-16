import { FormEvent, useEffect, useState } from 'react';
import { supabase, isConfigured } from '../lib/supabase';
import { en } from '../i18n/en';
import { Logo } from './Logo';

export function Login({ onStation }: { onStation: () => void }) {
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [message, setMessage] = useState('');
  const [code, setCode] = useState('');
  const [checking, setChecking] = useState(false);
  const [codeError, setCodeError] = useState('');

  // Some email systems (universities, companies) open links automatically to scan them, which uses
  // up the one-time link. When that happens Supabase sends the person back here with an error, so say
  // what happened and offer the code from the same email instead.
  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    if (params.get('error_code') || params.get('error')) {
      setStatus('error');
      setMessage(
        'That sign-in link was already used or has expired. Some email systems open links automatically, which uses them up. Request a new link, then type the code from the email instead.',
      );
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, []);

  async function checkCode(e: FormEvent) {
    e.preventDefault();
    setChecking(true);
    setCodeError('');
    const token = code.replace(/\s+/g, '');
    // A brand-new address is confirmed as a sign-up, an existing one as a magic link; try each.
    let lastMessage = '';
    for (const type of ['email', 'signup', 'magiclink'] as const) {
      const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token, type });
      if (!error) return; // signed in; the app takes over
      lastMessage = error.message;
    }
    setChecking(false);
    setCodeError(
      `That code did not work (${lastMessage}). Use the newest email only, and type all of the digits. Each time you press Send, older codes stop working.`,
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setStatus('sending');
    setCodeError('');
    setCode('');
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
          <>
            <p className="notice" role="status">
              {en.login.sent}
            </p>
            <form onSubmit={checkCode}>
              <label htmlFor="code">Code from the email</label>
              <input id="code" inputMode="numeric" autoComplete="one-time-code" maxLength={10} value={code} onChange={(e) => setCode(e.target.value)} />
              <button className="btn alt" style={{ width: '100%', marginTop: 12 }} disabled={checking || code.trim().length < 6}>
                Sign in with the code
              </button>
              {codeError && (
                <p className="notice error" role="alert">
                  {codeError}
                </p>
              )}
            </form>
          </>
        )}
        {status === 'error' && (
          <p className="notice error" role="alert">
            {message}
          </p>
        )}
        <section className="about" aria-label="About Squirrels & Seeds">
          <h2>About Squirrels &amp; Seeds</h2>
          <p>
            A simple inventory tool for food banks and community nonprofits: see what came in, what went out and what
            is running low. Built by Laia Lehmann.
          </p>
          <a className="btn alt" href="/?demo">
            Try the live demo
          </a>
        </section>
      </div>
    </main>
  );
}
