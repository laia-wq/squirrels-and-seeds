import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './lib/supabase';
import { loadOrg, type OrgContext } from './lib/org';
import { Login } from './components/Login';
import { Onboarding } from './components/Onboarding';
import { Shell } from './components/Shell';

type OrgState = { status: 'loading' } | { status: 'none' } | { status: 'ready'; org: OrgContext } | { status: 'error'; message: string };

export function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [orgState, setOrgState] = useState<OrgState>({ status: 'loading' });

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);

  const refresh = useCallback(async () => {
    setOrgState({ status: 'loading' });
    try {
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

  if (session === undefined) return <div className="center" role="status">Loading…</div>;
  if (!session) return <Login />;

  switch (orgState.status) {
    case 'loading':
      return <div className="center" role="status">Loading…</div>;
    case 'error':
      return (
        <div className="center">
          <p className="notice error" role="alert">{orgState.message}</p>
        </div>
      );
    case 'none':
      return <Onboarding onCreated={refresh} />;
    case 'ready':
      return <Shell org={orgState.org} onReload={reloadQuietly} />;
  }
}
