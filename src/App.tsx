import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './lib/supabase';
import { loadOrg, type OrgContext } from './lib/org';
import { Login } from './components/Login';
import { Onboarding } from './components/Onboarding';
import { Shell } from './components/Shell';
import { StationSetup } from './components/StationSetup';

type OrgState = { status: 'loading' } | { status: 'none' } | { status: 'ready'; org: OrgContext } | { status: 'error'; message: string };

const stationCodeFromUrl = () => new URLSearchParams(window.location.search).get('station') ?? '';

export function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [orgState, setOrgState] = useState<OrgState>({ status: 'loading' });
  const [stationSetup, setStationSetup] = useState(Boolean(stationCodeFromUrl()));

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);

  const refresh = useCallback(async () => {
    setOrgState({ status: 'loading' });
    try {
      // Anyone invited by email is added to their organization the moment they sign in.
      await supabase.rpc('accept_invitations');
      const org = await loadOrg();
      setOrgState(org ? { status: 'ready', org } : { status: 'none' });
    } catch (err) {
      setOrgState({ status: 'error', message: err instanceof Error ? err.message : 'Could not load your organization.' });
    }
  }, []);

  // After settings change, pick up the new wording and menu without a loading flash.
  const reloadQuietly = useCallback(async () => {
    try {
      const org = await loadOrg();
      if (org) setOrgState({ status: 'ready', org });
    } catch {
      /* keep showing the current organization if the refresh fails */
    }
  }, []);

  const userId = session?.user.id;
  useEffect(() => {
    if (userId) void refresh();
  }, [userId, refresh]);

  if (session === undefined) return <main className="center"><p role="status">Loading…</p></main>;

  if (!session) {
    return stationSetup ? (
      <StationSetup
        initialCode={stationCodeFromUrl()}
        onDone={() => {
          // The tablet signs in anonymously first, which starts a load of its own. Load again
          // once the code has been redeemed so the new membership is picked up.
          setStationSetup(false);
          void refresh();
        }}
        onCancel={() => setStationSetup(false)}
      />
    ) : (
      <Login onStation={() => setStationSetup(true)} />
    );
  }

  // A shared tablet with no organization yet (or one that was switched off) gets the code screen,
  // never the "create an organization" screen.
  const isTablet = Boolean(session.user.is_anonymous);

  switch (orgState.status) {
    case 'loading':
      return <main className="center"><p role="status">Loading…</p></main>;
    case 'error':
      return (
        <main className="center">
          <p className="notice error" role="alert">{orgState.message}</p>
        </main>
      );
    case 'none':
      return isTablet ? (
        <StationSetup
          initialCode={stationCodeFromUrl()}
          onDone={() => void refresh()}
          onCancel={() => void supabase.auth.signOut()}
        />
      ) : (
        <Onboarding onCreated={refresh} />
      );
    case 'ready':
      return <Shell org={orgState.org} onReload={reloadQuietly} />;
  }
}
