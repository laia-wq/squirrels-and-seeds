import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { OrgContext } from '../lib/org';
import { supabase } from '../lib/supabase';
import { StockProvider, type NavParams, type ViewKey } from '../lib/stock';
import { en } from '../i18n/en';
import { Logo } from './Logo';
import { ToastProvider } from './ui';
import { Home } from '../screens/Home';
import { Inventory } from '../screens/Inventory';
import { Receive } from '../screens/Receive';
import { GiveOut } from '../screens/GiveOut';
import { Move } from '../screens/Move';
import { Count } from '../screens/Count';
import { NeedsDrives } from '../screens/NeedsDrives';
import { Supporters } from '../screens/Supporters';
import { Settings } from '../screens/Settings';
import { History } from '../screens/History';
import { MapScreen } from '../screens/MapScreen';
import { GiveLog } from '../screens/GiveLog';
import { Team } from '../screens/Team';
import { HelperBar } from './HelperBar';
import { ProgramBar } from './ProgramBar';
import { FeedbackButton } from './Feedback';

type NavKey = 'home' | 'inventory' | 'map' | 'receive' | 'give' | 'needs' | 'history' | 'givelog' | 'supporters' | 'team' | 'settings';

const icons: Record<NavKey, string> = {
  home: 'M3 11l9-8 9 8v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z',
  inventory: 'M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10',
  map: 'M9 4L3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14',
  receive: 'M12 3v12m0 0l-5-5m5 5l5-5M4 19h16',
  give: 'M12 15V3m0 0L7 8m5-5l5 5M4 19h16',
  history: 'M3 12a9 9 0 109-9 9 9 0 00-6.4 2.6L3 8M3 3v5h5M12 7v5l3 2',
  givelog: 'M8 6h12M8 12h12M8 18h12M3.5 6h.01M3.5 12h.01M3.5 18h.01',
  needs: 'M5 20C5 10 10 4 20 4c0 10-6 16-14 16zM5 20l8-8',
  supporters: 'M16 11a4 4 0 10-8 0 4 4 0 008 0zM4 21c0-4 4-6 8-6s8 2 8 6',
  team: 'M9 11a3 3 0 100-6 3 3 0 000 6zM3 20c0-3 3-5 6-5s6 2 6 5M17 11a2.5 2.5 0 100-5M18 15c2 .4 3 2 3 4',
  settings:
    'M12 15a3 3 0 100-6 3 3 0 000 6zM19 12a7 7 0 00-.1-1.2l2-1.5-2-3.4-2.3 1a7 7 0 00-2-1.2L14.2 3h-4l-.4 2.7a7 7 0 00-2 1.2l-2.3-1-2 3.4 2 1.5A7 7 0 005 12c0 .4 0 .8.1 1.2l-2 1.5 2 3.4 2.3-1a7 7 0 002 1.2l.4 2.7h4l.4-2.7a7 7 0 002-1.2l2.3 1 2-3.4-2-1.5c.1-.4.1-.8.1-1.2z',
};

function Icon({ k }: { k: NavKey }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={icons[k]} />
    </svg>
  );
}

// Navigation shows only what the organization has switched on and the role may use.
function navFor(org: OrgContext): NavKey[] {
  const has = (c: string) => org.capabilities.includes(c as never);
  const keys: NavKey[] = ['home'];
  if (has('stock')) keys.push('inventory');
  // Give out comes before Receive and Map comes after, so on a phone the first four buttons are the ones used most
  if (has('stock') && has('giveout')) keys.push('give');
  if (has('stock') || has('drives')) keys.push('receive');
  if (has('stock') && has('maps')) keys.push('map');
  if (has('needs') || has('drives')) keys.push('needs');
  if (has('stock') && (org.role === 'admin' || org.role === 'staff')) keys.push('history');
  // Who handed out what: staff and admins only
  if (has('stock') && has('giveout') && (org.role === 'admin' || org.role === 'staff')) keys.push('givelog');
  if (has('supporters') && org.role !== 'volunteer' && org.role !== 'station') keys.push('supporters');
  // A visitor of the public example sees Settings but not the team list
  if (org.role === 'admin') keys.push(...(org.readOnly ? (['settings'] as NavKey[]) : (['team', 'settings'] as NavKey[])));
  return keys;
}

// Screens that are launched from another screen highlight their parent in the menu.
const parentOf: Partial<Record<ViewKey, NavKey>> = { move: 'inventory', count: 'inventory' };

export function Shell({ org, onReload }: { org: OrgContext; onReload: () => Promise<void> }) {
  const keys = useMemo(() => navFor(org), [org]);
  const [view, setView] = useState<ViewKey>('home');
  const [params, setParams] = useState<NavParams>({});
  const [more, setMore] = useState(false);

  // Ends the demo guest session and returns to the public home page.
  const leaveDemo = () => {
    void supabase.auth.signOut().finally(() => window.location.assign('/'));
  };

  const go = useCallback((v: ViewKey, p: NavParams = {}) => {
    setView(v);
    setParams(p);
    setMore(false);
    window.scrollTo(0, 0);
  }, []);

  function toggleTheme() {
    const root = document.documentElement;
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  }

  const hasNeeds = org.capabilities.includes('needs');
  const hasDrives = org.capabilities.includes('drives');
  const label = (k: NavKey) =>
    k === 'give' ? org.giveOutLabel : k === 'needs' ? (hasNeeds && hasDrives ? 'Needs & drives' : hasDrives ? 'Drives' : 'Needs') : en.nav[k];
  const active: NavKey = (parentOf[view] ?? view) as NavKey;

  // After changing screens, move focus to the page content and update the tab title, so
  // keyboard and screen-reader users land at the top of the new screen.
  const first = useRef(true);
  useEffect(() => {
    const name = view === 'give' ? org.giveOutLabel : view in en.nav ? en.nav[view as keyof typeof en.nav] : view;
    document.title = `${name} · ${en.appName}`;
    if (first.current) {
      first.current = false;
      return;
    }
    document.getElementById('main')?.focus({ preventScroll: true });
  }, [view, org.giveOutLabel]);

  return (
    <ToastProvider>
      <a
        className="skip-link"
        href="#main"
        onClick={(e) => {
          // Move focus without changing the address bar.
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}
      >
        Skip to content
      </a>
      <div className="app">
        <aside aria-label="Main">
          <div className="brand">
            <Logo onDark size={50} />
            <span className="brand-text">
              <b className="brand-org">{org.organizationName}</b>
              <small className="brand-app">{en.appName}</small>
            </span>
          </div>
          <nav aria-label="Primary" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {keys.map((k) => (
              <button key={k} className="nav" aria-current={active === k ? 'page' : undefined} onClick={() => go(k)}>
                <Icon k={k} />
                {label(k)}
              </button>
            ))}
          </nav>
          <div className="pouch">
            <FeedbackButton org={org} page={view} className="pouch-link">Send feedback</FeedbackButton>
            <br />
            <button onClick={toggleTheme}>{en.theme}</button>
            <br />
            {org.readOnly ? (
              <button onClick={leaveDemo}>Back to the website</button>
            ) : (
              <button onClick={() => supabase.auth.signOut()}>{en.signOut}</button>
            )}
          </div>
        </aside>
        <div className="mainwrap">
          <StockProvider org={org} params={params} go={go} reloadOrg={onReload}>
            {view !== 'settings' && view !== 'team' && <ProgramBar />}
            <main id="main" tabIndex={-1}>
              {org.role === 'station' && <HelperBar />}
              {org.readOnly && (
                <p className="demo-bar" role="note">
                  <span>{en.home.demoBar}</span>
                  <button type="button" className="linkbtn" onClick={leaveDemo}>
                    Back to the website
                  </button>
                </p>
              )}
              <Screen view={view} />
            </main>
          </StockProvider>
        </div>
      </div>
      <nav className="bnav" aria-label="Primary mobile">
        {(keys.length > 5 ? keys.slice(0, 4) : keys).map((k) => (
          <button key={k} aria-current={active === k ? 'page' : undefined} onClick={() => go(k)}>
            <Icon k={k} />
            {k === 'needs' && hasNeeds && hasDrives ? 'Needs' : label(k)}
          </button>
        ))}
        {keys.length > 5 && (
          <button
            aria-expanded={more}
            aria-current={keys.slice(4).includes(active) ? 'page' : undefined}
            onClick={() => setMore((m) => !m)}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M5 12h.01M12 12h.01M19 12h.01" />
            </svg>
            More
          </button>
        )}
      </nav>
      {more && (
        <div className="more-sheet card" role="dialog" aria-label="More">
          {keys.slice(4).map((k) => (
            <button
              key={k}
              className="row click"
              onClick={() => {
                setMore(false);
                go(k);
              }}
            >
              <Icon k={k} />
              <span className="grow">{k === 'needs' ? 'Needs & drives' : label(k)}</span>
            </button>
          ))}
          <FeedbackButton org={org} page={view} className="row click">Send feedback</FeedbackButton>
          <button className="row click" onClick={toggleTheme}>
            <span className="grow">{en.theme}</span>
          </button>
          {!org.readOnly && (
            <button className="row click" onClick={() => supabase.auth.signOut()}>
              <span className="grow">{en.signOut}</span>
            </button>
          )}
        </div>
      )}
    </ToastProvider>
  );
}

function Screen({ view }: { view: ViewKey }): ReactNode {
  switch (view) {
    case 'home':
      return <Home />;
    case 'inventory':
      return <Inventory />;
    case 'receive':
      return <Receive />;
    case 'give':
      return <GiveOut />;
    case 'move':
      return <Move />;
    case 'count':
      return <Count />;
    case 'needs':
      return <NeedsDrives />;
    case 'history':
      return <History />;
    case 'givelog':
      return <GiveLog />;
    case 'map':
      return <MapScreen />;
    case 'supporters':
      return <Supporters />;
    case 'team':
      return <Team />;
    case 'settings':
      return <Settings />;
    default:
      return (
        <>
          <div className="head">
            <h1>{en.nav[view]}</h1>
          </div>
          <p className="notice">{en.home.comingSoon}</p>
        </>
      );
  }
}
