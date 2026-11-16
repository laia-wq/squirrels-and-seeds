import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { isGliding, reducedMotion, smoothScrollTo, useAfter, useMediaQuery, useTween } from '../lib/motion';

const vars = (o: Record<string, string | number>) => o as CSSProperties;

/* ---------- small pictures of the real screens ---------- */
// They copy the look of the app (cards, rows, pills, big numbers) so visitors know what they will see.

function MockReceive({ active }: { active: boolean }) {
  const filled = useAfter(active, 500);
  const saved = useAfter(active, 2300);
  const n = useTween(filled ? 24 : 0, 1200);
  return (
    <div className="mk" aria-hidden="true">
      <p className="mk-title">Receive a donation</p>
      <div className="mk-seg">
        <span className="on">An item on our list</span>
        <span>A mixed bag or box</span>
      </div>
      <div className="mk-field">
        <span className="mk-label">Item</span>
        <div className="mk-input">
          Diapers <i>· Size 3</i>
        </div>
      </div>
      <div className="mk-field">
        <span className="mk-label">How many</span>
        <div className="mk-qtyrow">
          <span className="mk-step">{'−'}</span>
          <b className="mk-num">{Math.round(n)}</b>
          <span className="mk-step">+</span>
          <span className="mk-units">
            <span className="on">packs</span>
            <span>pieces</span>
            <span>kg</span>
          </span>
        </div>
      </div>
      <div className="mk-field">
        <span className="mk-label">Who gave it (optional)</span>
        <div className="mk-input soft">Maple Street Elementary</div>
      </div>
      <div className="mk-foot">
        <span className={`mk-btn${saved ? ' pressed' : ''}`}>Save donation</span>
        <span className={`mk-toast${saved ? ' show' : ''}`}>Saved. Diapers are now at 72.</span>
      </div>
    </div>
  );
}

type Stock = { name: string; sub?: string; unit: string; n: number; low: number; step: number };
const giveStart: Stock[] = [
  { name: 'Diapers', sub: 'Size 3', unit: 'packs', n: 66, low: 30, step: 6 },
  { name: 'Baby wipes', unit: 'packs', n: 108, low: 40, step: 12 },
  { name: 'Formula', sub: 'Stage 1', unit: 'cans', n: 14, low: 10, step: 3 },
];

function GiveRow({ item, onGive }: { item: Stock; onGive: () => void }) {
  const shown = useTween(item.n, 450);
  const pill = item.n === 0 ? { c: 'out', t: 'Out' } : item.n < item.low ? { c: 'low', t: 'Low' } : { c: 'ok', t: 'Counted' };
  return (
    <li className="mk-row">
      <div className="grow">
        <b>{item.name}</b>
        {item.sub && <span className="mute"> · {item.sub}</span>}
      </div>
      <span className={`mk-pill ${pill.c}`}>{pill.t}</span>
      <div className="mk-qty">
        {Math.round(shown)}
        <small>{item.unit}</small>
      </div>
      <button className="mk-act" onClick={onGive} disabled={item.n === 0}>
        Give out {item.step}
      </button>
    </li>
  );
}

function MockGiveOut() {
  const [items, setItems] = useState(giveStart);
  const [note, setNote] = useState('');
  const give = (i: number) => {
    const it = items[i];
    if (!it) return;
    const out = Math.min(it.n, it.step);
    setItems((list) => list.map((x, j) => (j === i ? { ...x, n: Math.max(0, x.n - out) } : x)));
    setNote(`Given out: ${out} ${it.unit} of ${it.name.toLowerCase()}. It is in the History.`);
  };
  return (
    <div className="mk">
      <p className="mk-title">Give out</p>
      <ul className="mk-list">
        {items.map((it, i) => (
          <GiveRow key={it.name} item={it} onGive={() => give(i)} />
        ))}
      </ul>
      <p className="mk-note" role="status">
        {note || 'The count drops the moment you tap.'}
      </p>
    </div>
  );
}

function Stat({ to, label, tone, active }: { to: number; label: string; tone: string; active: boolean }) {
  const v = useTween(active ? to : 0, 1100);
  return (
    <div className={`mk-stat ${tone}`}>
      <b>{Math.round(v)}</b>
      <span>{label}</span>
    </div>
  );
}

function MockHome({ active }: { active: boolean }) {
  const rows = [
    { n: 'Snowsuits', s: 'Infant', t: '6 pieces left, goal 8' },
    { n: 'Deodorant', s: '', t: '8 pieces left, goal 10' },
    { n: 'Baby food pouches', s: '', t: '16 pouches left, goal 40' },
  ];
  return (
    <div className="mk" aria-hidden="true">
      <div className="mk-stats">
        <Stat to={54} label="items looking fine" tone="" active={active} />
        <Stat to={1} label="need a recount" tone="bad" active={active} />
        <Stat to={13} label="running low" tone="warn" active={active} />
        <Stat to={69} label="items listed" tone="" active={active} />
      </div>
      <p className="mk-label strong">Needs a look</p>
      <ul className="mk-list">
        {rows.map((r, i) => (
          <li key={r.n} className={`mk-row slide${active ? ' go' : ''}`} style={vars({ '--i': i })}>
            <div className="grow">
              <b>{r.n}</b>
              {r.s && <span className="mute"> · {r.s}</span>}
              <small>{r.t}</small>
            </div>
            <span className="mk-pill low">Running low</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const stock = [
  { name: "Kids' coats", place: 'Main site', n: 14, unit: 'pieces' },
  { name: "Kids' coats", place: 'Southwood', n: 6, unit: 'pieces' },
  { name: 'Adult coats', place: 'Main site', n: 9, unit: 'pieces' },
  { name: 'Hats and mittens', place: 'Southwood', n: 38, unit: 'pieces' },
  { name: 'Baby bottles', place: 'Southwood', n: 22, unit: 'pieces' },
  { name: 'Diapers, size 3', place: 'Main site', n: 66, unit: 'packs' },
  { name: 'Rice', place: 'Pantry', n: 42, unit: 'kg' },
  { name: 'Canned soup', place: 'Pantry', n: 120, unit: 'cans' },
];

function MockFind({ active }: { active: boolean }) {
  const [q, setQ] = useState('');
  const touched = useRef(false);
  useEffect(() => {
    if (!active || touched.current) return;
    if (reducedMotion()) {
      setQ('coat');
      return;
    }
    setQ('');
    let i = 0;
    let id = 0;
    const start = window.setTimeout(() => {
      id = window.setInterval(() => {
        i += 1;
        setQ('coat'.slice(0, i));
        if (i >= 4) window.clearInterval(id);
      }, 230);
    }, 450);
    return () => {
      window.clearTimeout(start);
      window.clearInterval(id);
    };
  }, [active]);
  const needle = q.trim().toLowerCase();
  const hits = stock.filter((s) => !needle || `${s.name} ${s.place}`.toLowerCase().includes(needle)).slice(0, 5);
  return (
    <div className="mk">
      <p className="mk-title">Inventory</p>
      <input
        className="mk-search"
        type="search"
        value={q}
        placeholder="Where is it? Search items and places"
        aria-label="Search the example stock"
        onChange={(e) => {
          touched.current = true;
          setQ(e.target.value);
        }}
      />
      <ul className="mk-list">
        {hits.map((h) => (
          <li key={h.name + h.place} className="mk-row slide go">
            <div className="grow">
              <b>{h.name}</b>
              <small>{h.place}</small>
            </div>
            <div className="mk-qty">
              {h.n}
              <small>{h.unit}</small>
            </div>
          </li>
        ))}
        {hits.length === 0 && <li className="mk-empty">Nothing matches. Try “rice” or “soup”.</li>}
      </ul>
    </div>
  );
}

function MockDrive({ active }: { active: boolean }) {
  const on = useAfter(active, 400);
  const got = useAfter(active, 2500);
  const pct = useTween(on ? 68 : 0, 1300);
  return (
    <div className="mk" aria-hidden="true">
      <div className="mk-head">
        <p className="mk-title">Diaper Drive</p>
        <span className="mk-pill ok">Open</span>
      </div>
      <div className="mk-bar">
        <i style={{ width: `${pct}%` }} />
      </div>
      <p className="mk-barlabel">
        <b>{Math.round(pct * 5)}</b> of 500 packs
      </p>
      <p className="mk-label strong">Promised</p>
      <ul className="mk-list">
        <li className="mk-row">
          <div className="grow">
            <b>Maple Street Elementary</b>
            <small>Winter jackets from the school families</small>
          </div>
          <span className={`mk-pill ${got ? 'ok' : 'low'}`}>{got ? 'Received' : 'Promised'}</span>
        </li>
        <li className="mk-row">
          <div className="grow">
            <b>Sunrise Community Church</b>
            <small>Hats and mittens knitted by the church group</small>
          </div>
          <span className="mk-pill low">Promised</span>
        </li>
      </ul>
      <p className="mk-label strong">Follow-ups</p>
      <ul className="mk-list">
        <li className="mk-row">
          <div className="grow">
            <b>Thank Hartman Family Foundation</b>
            <small>Last gave 13 days ago · 7 gifts</small>
          </div>
          <span className="mk-pill low">Due this week</span>
        </li>
      </ul>
    </div>
  );
}

const weeks = [
  { l: 'Oct 5', a: 32, b: 20 },
  { l: 'Oct 12', a: 58, b: 36 },
  { l: 'Oct 19', a: 22, b: 42 },
  { l: 'Oct 26', a: 74, b: 52 },
  { l: 'Nov 2', a: 46, b: 30 },
  { l: 'Nov 9', a: 64, b: 50 },
];

function MockHistory({ active }: { active: boolean }) {
  const on = useAfter(active, 350);
  return (
    <div className="mk" aria-hidden="true">
      <p className="mk-title">History</p>
      <div className={`mk-chart${on ? ' on' : ''}`}>
        {weeks.map((w, i) => (
          <div key={w.l} className="mk-week" style={vars({ '--i': i })}>
            <div className="mk-bars">
              <i className="in" style={vars({ '--h': w.a })} />
              <i className="out" style={vars({ '--h': w.b })} />
            </div>
            <span>{w.l}</span>
          </div>
        ))}
      </div>
      <p className="mk-legend">
        <span className="in">Received</span>
        <span className="out">Given out</span>
      </p>
      <ul className="mk-list tight">
        <li className="mk-row">
          <b className="mk-delta in">+24</b>
          <span className="grow">Received, Maple Street Elementary</span>
        </li>
        <li className="mk-row">
          <b className="mk-delta out">{'−'}48</b>
          <span className="grow gone">Given out, busy week</span>
          <em>undone</em>
        </li>
        <li className="mk-row">
          <b className="mk-delta in">+48</b>
          <span className="grow">Undid “Given out, busy week”</span>
        </li>
      </ul>
    </div>
  );
}

function MockTeam({ active }: { active: boolean }) {
  const on = useAfter(active, 400);
  const people = [
    { i: 'A', r: 'Admin', t: 'Sets up the team and the settings' },
    { i: 'S', r: 'Staff', t: 'Receives, gives out and sees donors' },
    { i: 'V', r: 'Volunteer', t: 'Counts stock and gives out' },
    { i: 'T', r: 'Shared tablet', t: 'Front desk, set up with a code' },
  ];
  return (
    <div className="mk" aria-hidden="true">
      <p className="mk-title">Team</p>
      <ul className="mk-list">
        {people.map((p) => (
          <li key={p.r} className="mk-row">
            <span className="mk-av">{p.i}</span>
            <div className="grow">
              <b>{p.r}</b>
              <small>{p.t}</small>
            </div>
          </li>
        ))}
      </ul>
      <p className="mk-label strong">Tablet setup code</p>
      <div className={`mk-code${on ? ' on' : ''}`}>
        {[4, 8, 2, 9, 1, 7].map((d, i) => (
          <i key={i} style={vars({ '--i': i })}>
            {d}
          </i>
        ))}
      </div>
    </div>
  );
}

/* ---------- the tour ---------- */

type Panel = { id: string; tab: string; title: string; body: string; mock: (active: boolean) => ReactNode };

const panels: Panel[] = [
  {
    id: 'receive',
    tab: 'Receive',
    title: 'A donation arrives.',
    body: 'Pick the item, type how many, save. Count by pieces, packs or weight. Donor details are optional, so nobody has to stop and give a name.',
    mock: (a) => <MockReceive active={a} />,
  },
  {
    id: 'give',
    tab: 'Give out',
    title: 'A family comes in.',
    body: 'Tap Give out and the shelf updates straight away. There is no tally sheet to add up on Friday.',
    mock: () => <MockGiveOut />,
  },
  {
    id: 'low',
    tab: 'Low stock',
    title: 'See what needs attention.',
    body: 'The home screen shows what looks fine, what is running low and what needs a recount, before a shelf is empty.',
    mock: (a) => <MockHome active={a} />,
  },
  {
    id: 'find',
    tab: 'Find',
    title: 'Find it in seconds.',
    body: 'Search every shelf, room and site at once. Know which place has the kids’ coats without calling anyone.',
    mock: (a) => <MockFind active={a} />,
  },
  {
    id: 'drives',
    tab: 'Drives',
    title: 'Run a drive. Thank your supporters.',
    body: 'Post what you need, set a goal, track what people promise and see who is due a thank-you.',
    mock: (a) => <MockDrive active={a} />,
  },
  {
    id: 'history',
    tab: 'History',
    title: 'A record you can trust.',
    body: 'Every change is an entry. Nothing is edited or deleted, and an undo is an entry too. Charts show what came in and went out each week.',
    mock: (a) => <MockHistory active={a} />,
  },
  {
    id: 'team',
    tab: 'Team',
    title: 'No passwords. No training.',
    body: 'Staff sign in with a code sent to their email. A shared front-desk tablet needs one short setup code. Everyone gets a role.',
    mock: (a) => <MockTeam active={a} />,
  },
];

const NAV = 64; // height of the sticky menu
const STEP = 68; // how far to scroll (in screen heights, %) for each panel

/**
 * The feature tour. On a big screen it stays in place while you scroll and the panels glide past from left to right.
 * On a phone, or when the device asks for less motion, it is a row you swipe through. Either way it can be skipped.
 */
export function Tour({ onSkip }: { onSkip: () => void }) {
  const pinned = useMediaQuery('(min-width: 900px) and (min-height: 680px) and (prefers-reduced-motion: no-preference)');
  const sec = useRef<HTMLElement>(null);
  const pin = useRef<HTMLDivElement>(null);
  const view = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLElement>(null);
  const [active, setActive] = useState(0);
  const n = panels.length;

  // Where the scroll position for panel i is (pinned mode).
  const scrollFor = (i: number) => {
    const s = sec.current;
    const p = pin.current;
    if (!s || !p) return 0;
    const span = Math.max(1, s.offsetHeight - p.clientHeight);
    return window.scrollY + s.getBoundingClientRect().top - NAV + (i / (n - 1)) * span;
  };

  const go = (i: number) => {
    const k = Math.max(0, Math.min(n - 1, i));
    if (pinned) {
      smoothScrollTo(scrollFor(k));
    } else {
      const tr = track.current;
      if (tr) tr.scrollTo({ left: k * tr.clientWidth, behavior: reducedMotion() ? 'auto' : 'smooth' });
    }
  };

  // Pinned: the page scroll moves the panels sideways.
  useEffect(() => {
    if (!pinned) return;
    const s = sec.current;
    const p = pin.current;
    const v = view.current;
    const tr = track.current;
    if (!s || !p || !v || !tr) return;
    const els = Array.from(tr.children) as HTMLElement[];
    let raf = 0;
    let idle = 0;
    let last = -1;

    const progress = () => {
      const r = s.getBoundingClientRect();
      const span = Math.max(1, r.height - p.clientHeight);
      return Math.min(1, Math.max(0, (NAV - r.top) / span));
    };
    const update = () => {
      raf = 0;
      const pr = progress();
      const f = pr * (n - 1);
      tr.style.transform = `translate3d(${-Math.round(f * v.clientWidth)}px, 0, 0)`;
      els.forEach((el, i) => {
        const d = f - i;
        el.style.setProperty('--cx', `${Math.round(d * 80)}px`);
        el.style.setProperty('--mx', `${Math.round(d * -50)}px`);
        el.style.setProperty('--o', Math.max(0, 1 - Math.abs(d) * 1.25).toFixed(2));
      });
      if (bar.current) bar.current.style.transform = `scaleX(${pr})`;
      const a = Math.round(f);
      if (a !== last) {
        last = a;
        setActive(a);
      }
    };
    // When scrolling stops between two panels, settle on the nearest one.
    const settle = () => {
      if (isGliding()) return;
      const pr = progress();
      if (pr <= 0.002 || pr >= 0.998) return;
      const f = pr * (n - 1);
      if (Math.abs(f - Math.round(f)) < 0.005) return;
      smoothScrollTo(scrollFor(Math.round(f)));
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
      window.clearTimeout(idle);
      idle = window.setTimeout(settle, 180);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      window.clearTimeout(idle);
      cancelAnimationFrame(raf);
      tr.style.transform = '';
      els.forEach((el) => {
        el.style.removeProperty('--cx');
        el.style.removeProperty('--mx');
        el.style.removeProperty('--o');
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinned, n]);

  // Swipe mode: the row's own scroll position says which panel is showing.
  useEffect(() => {
    if (pinned) return;
    const tr = track.current;
    if (!tr) return;
    const onScroll = () => {
      const a = Math.round(tr.scrollLeft / Math.max(1, tr.clientWidth));
      setActive(Math.max(0, Math.min(n - 1, a)));
      if (bar.current) bar.current.style.transform = `scaleX(${(a + 1) / n})`;
    };
    onScroll();
    tr.addEventListener('scroll', onScroll, { passive: true });
    return () => tr.removeEventListener('scroll', onScroll);
  }, [pinned, n]);

  return (
    <section
      id="features"
      ref={sec}
      className={`tour${pinned ? ' tour--pinned' : ''}`}
      style={pinned ? { height: `calc(100vh - ${NAV}px + ${(n - 1) * STEP}vh)` } : undefined}
      aria-labelledby="tour-h"
    >
      <h2 id="tour-h" className="sr-only">
        What it does
      </h2>
      <div className="tour-pin" ref={pin}>
        <div className="land-wrap tour-top">
          <nav className="tour-tabs" aria-label="Feature tour">
            {panels.map((p, i) => (
              <button key={p.id} className={i === active ? 'on' : ''} aria-current={i === active ? 'step' : undefined} onClick={() => go(i)}>
                {p.tab}
              </button>
            ))}
          </nav>
          <span className="tour-count" aria-hidden="true">
            {active + 1} / {n}
          </span>
          <div className="tour-ctl">
            <button className="tour-arrow" onClick={() => go(active - 1)} disabled={active === 0} aria-label="Previous feature">
              {'←'}
            </button>
            <button className="tour-arrow" onClick={() => go(active + 1)} disabled={active === n - 1} aria-label="Next feature">
              {'→'}
            </button>
            <button className="tour-skip" onClick={onSkip}>
              Skip the tour {'↓'}
            </button>
          </div>
        </div>
        <i className="tour-line" ref={bar} aria-hidden="true" />
        <div className="tour-view" ref={view}>
          <div className="tour-track" ref={track} style={vars({ '--n': n })}>
            {panels.map((p, i) => (
              <div
                key={p.id}
                className={`tour-panel${i === active ? ' is-active' : ''}`}
                {...(pinned && i !== active ? ({ inert: '' } as Record<string, string>) : {})}
              >
                <div className="tour-in">
                  <div className="tour-copy">
                    <h3>{p.title}</h3>
                    <p>{p.body}</p>
                  </div>
                  <div className="tour-mock">{p.mock(i === active)}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
