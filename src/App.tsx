import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './lib/supabase';
import { loadOrg, type OrgContext } from './lib/org';
import { demoRequest, enterDemo } from './lib/demo';
import { Login } from './components/Login';
import { Onboarding } from './components/Onboarding';
import { StationSetup } from './components/StationSetup';

// The public home page and the app are separate downloads, so someone using the app does not load (or parse) the
// home page's animation code, and visitors to the home page do not load the app.
const loadLanding = () => import('./screens/Landing').then((m) => ({ default: m.Landing }));
const loadShell = () => import('./components/Shell').then((m) => ({ default: m.Shell }));
const Privacy = lazy(() => import('./screens/Privacy').then((m) => ({ default: m.Privacy })));
const Landing = lazy(loadLanding);
const Shell = lazy(loadShell);
// Start fetching the right half straight away, before the sign-in check finishes: a saved sign-in or the demo means the
// app, anything else means the home page.
try {
  const heading = demoRequest() !== null || Object.keys(localStorage).some((k) => /^sb-.*-auth-token$/.test(k));
  void (heading ? loadShell() : loadLanding());
} catch {
  /* storage can be blocked; the page then loads what it needs a moment later */
}
const pageLoading = (
  <main className="center">
    <p role="status">Loading…</p>
  </main>
);

type OrgState = { status: 'loading' } | { status: 'none' } | { status: 'ready'; org: OrgContext } | { status: 'error'; message: string };

const stationCodeFromUrl = () => new URLSearchParams(window.location.search).get('station') ?? '';

export function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [orgState, setOrgState] = useState<OrgState>({ status: 'loading' });
  const [stationSetup, setStationSetup] = useState(Boolean(stationCodeFromUrl()));

  // The public demo (?demo=…) opens without signing in. It is skipped for anyone already signed in to a real account.
  const wantsDemo = useRef(demoRequest() !== null);
  const demoPending = useRef(wantsDemo.current);
  const [demoBusy, setDemoBusy] = useState(wantsDemo.current);
  const [demoError, setDemoError] = useState('');

  // Visitors who are not signed in see the public home page first; "Sign in" opens the sign-in form.
  // A sign-in link that failed sends people back with an error in the address, which also shows the form.
  const wantsSignIn = () => new URLSearchParams(window.location.search).has('signin') || /error(_code)?=/.test(window.location.hash);
  const [showLogin, setShowLogin] = useState(wantsSignIn);
  useEffect(() => {
    const onPop = () => setShowLogin(wantsSignIn());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const openSignIn = () => {
    window.history.pushState(null, '', '/?signin');
    setShowLogin(true);
    window.scrollTo(0, 0);
  };
  const closeSignIn = () => {
    window.history.pushState(null, '', '/');
    setShowLogin(false);
    window.scrollTo(0, 0);
  };

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);

  // Only the newest load may update the screen, so a slow earlier one cannot undo a later one.
  const loadId = useRef(0);
  const refresh = useCallback(async () => {
    const mine = ++loadId.current;
    setOrgState({ status: 'loading' });
    try {
      // Anyone invited by email is added to their organization the moment they sign in.
      await supabase.rpc('accept_invitations');
      const org = await loadOrg();
      if (mine === loadId.current) setOrgState(org ? { status: 'ready', org } : { status: 'none' });
    } catch (err) {
      if (mine === loadId.current) {
        setOrgState({ status: 'error', message: err instanceof Error ? err.message : 'Could not load your organization.' });
      }
    }
  }, []);

  const demoStarted = useRef(false);
  useEffect(() => {
    if (!wantsDemo.current || session === undefined || demoStarted.current) return;
    demoStarted.current = true;
    if (session && !session.user.is_anonymous) {
      // A real account asked for the demo link: carry on as that account.
      demoPending.current = false;
      setDemoBusy(false);
      void refresh();
      return;
    }
    enterDemo()
      .then(() => {
        demoPending.current = false;
        return refresh();
      })
      .catch(() => setDemoError('The demo could not be opened right now. Please try again in a moment.'))
      .finally(() => setDemoBusy(false));
  }, [session, refresh]);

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
    if (userId && !demoPending.current) void refresh();
  }, [userId, refresh]);

  // A demo guest who comes back to the plain home address (for example with the Back button) is
  // signed out, so they see the public home page instead of being stuck in the demo.
  const leftDemo = useRef(false);
  useEffect(() => {
    if (leftDemo.current || wantsDemo.current || stationCodeFromUrl()) return;
    if (session?.user.is_anonymous && orgState.status === 'ready' && orgState.org.readOnly) {
      leftDemo.current = true;
      void supabase.auth.signOut();
    }
  }, [session, orgState]);

  // The privacy page is public: it opens for anyone, signed in or not
  if (window.location.pathname.replace(/\/+$/, '') === '/privacy') {
    return (
      <Suspense fallback={pageLoading}>
        <Privacy />
      </Suspense>
    );
  }

  if (session === undefined || demoBusy) return <main className="center"><p role="status">Loading…</p></main>;

  if (demoError) {
    return (
      <main className="center">
        <p className="notice error" role="alert">{demoError}</p>
      </main>
    );
  }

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
    ) : showLogin ? (
      <Login onStation={() => setStationSetup(true)} onBack={closeSignIn} />
    ) : (
      <Suspense fallback={pageLoading}>
        <Landing onSignIn={openSignIn} />
      </Suspense>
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
      return (
        <Suspense fallback={pageLoading}>
          <Shell org={orgState.org} onReload={reloadQuietly} />
        </Suspense>
      );
  }
}
