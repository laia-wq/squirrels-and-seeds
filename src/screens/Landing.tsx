import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import '../landing.css';
import { Logo } from '../components/Logo';
import { siteStats } from '../lib/siteStats';
import { useCountUp, usePointerVars, useReveal, useSeedTrail, useTween } from '../lib/motion';

const vars = (o: Record<string, string | number>) => o as CSSProperties;
const fmt = (n: number, decimals = 0) => n.toLocaleString('en-CA', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

/* ---------- small pieces ---------- */

function Leaf() {
  return (
    <svg viewBox="-4 6 56 66" aria-hidden="true">
      <path d="M28 70C4 64 -2 36 20 8C44 22 50 52 28 70Z" fill="currentColor" />
      <path d="M27 64C18 48 18 30 20 18" stroke="#1f3b2d" strokeOpacity=".55" strokeWidth="2.5" fill="none" strokeLinecap="round" />
    </svg>
  );
}

function Seed() {
  return (
    <svg viewBox="0 0 20 28" aria-hidden="true">
      <ellipse cx="10" cy="14" rx="7" ry="11" fill="currentColor" />
      <path d="M10 5C8 10 8 18 10 23" stroke="#1f3b2d" strokeOpacity=".4" strokeWidth="1.6" fill="none" strokeLinecap="round" />
    </svg>
  );
}

// Drifting leaves and seeds. They bob on their own and lean away from the mouse (depth = how far).
const floaters = [
  { k: 'leaf', c: 'sage', x: 4, y: 14, s: 64, depth: 26, t: 9, d: 0, r: -24 },
  { k: 'seed', c: 'gold', x: 14, y: 70, s: 26, depth: 44, t: 7, d: 1.2, r: 20 },
  { k: 'leaf', c: 'moss', x: 24, y: 36, s: 38, depth: 14, t: 11, d: 2.4, r: 40 },
  { k: 'seed', c: 'gold', x: 46, y: 8, s: 22, depth: 38, t: 8, d: 0.6, r: -30 },
  { k: 'leaf', c: 'sage', x: 52, y: 84, s: 52, depth: 30, t: 10, d: 3, r: 12 },
  { k: 'seed', c: 'sage', x: 64, y: 22, s: 30, depth: 20, t: 9, d: 1.8, r: 50 },
  { k: 'leaf', c: 'gold', x: 76, y: 6, s: 34, depth: 48, t: 12, d: 0.3, r: -50 },
  { k: 'leaf', c: 'moss', x: 90, y: 40, s: 72, depth: 18, t: 10, d: 2, r: 28 },
  { k: 'seed', c: 'gold', x: 84, y: 78, s: 24, depth: 40, t: 7, d: 2.8, r: -12 },
  { k: 'seed', c: 'moss', x: 34, y: 92, s: 28, depth: 22, t: 8, d: 1, r: 64 },
  { k: 'leaf', c: 'sage', x: 96, y: 88, s: 44, depth: 34, t: 11, d: 3.4, r: -36 },
  { k: 'leaf', c: 'gold', x: 2, y: 52, s: 30, depth: 42, t: 9, d: 0.9, r: 58 },
] as const;

/** A button or link that leans toward the mouse. */
function Magnetic({ children }: { children: ReactNode }) {
  const onMove = (e: PointerEvent<HTMLSpanElement>) => {
    if (e.pointerType !== 'mouse') return;
    const el = e.currentTarget;
    const r = el.getBoundingClientRect();
    el.style.transform = `translate(${((e.clientX - (r.left + r.width / 2)) * 0.22).toFixed(1)}px, ${((e.clientY - (r.top + r.height / 2)) * 0.3).toFixed(1)}px)`;
  };
  const onLeave = (e: PointerEvent<HTMLSpanElement>) => {
    e.currentTarget.style.transform = '';
  };
  return (
    <span className="magnetic" onPointerMove={onMove} onPointerLeave={onLeave}>
      {children}
    </span>
  );
}

/** A feature tile that tilts toward the mouse and lights up under it. */
function Tile({ children, className = '' }: { children: ReactNode; className?: string }) {
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse') return;
    const el = e.currentTarget;
    const r = el.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    el.style.setProperty('--sx', `${x}px`);
    el.style.setProperty('--sy', `${y}px`);
    el.style.setProperty('--rx', `${((y / r.height - 0.5) * -7).toFixed(2)}deg`);
    el.style.setProperty('--ry', `${((x / r.width - 0.5) * 7).toFixed(2)}deg`);
  };
  const onLeave = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.style.setProperty('--rx', '0deg');
    e.currentTarget.style.setProperty('--ry', '0deg');
  };
  return (
    <div className={`tile ${className}`} onPointerMove={onMove} onPointerLeave={onLeave}>
      {children}
    </div>
  );
}

/** A big number that counts up when it scrolls into view. The real value is also in the page text for search engines and screen readers. */
function CountUp({ to, decimals = 0, suffix = '' }: { to: number; decimals?: number; suffix?: string }) {
  const [ref, v] = useCountUp(to);
  return (
    <>
      <span ref={ref} aria-hidden="true">
        {fmt(v, decimals)}
        {suffix}
      </span>
      <span className="sr-only">
        {fmt(to, decimals)}
        {suffix}
      </span>
    </>
  );
}

/* ---------- the shelf you can play with ---------- */

type Entry = { id: number; label: string; delta: number; undone?: boolean };

function statusFor(count: number) {
  if (count <= 0) return { tone: 'out', text: 'Out of stock' };
  if (count < 30) return { tone: 'low', text: 'Running low' };
  return { tone: 'ok', text: 'Looking fine' };
}

function LogList({ entries }: { entries: Entry[] }) {
  return (
    <ul className="shelf-log">
      {entries.slice(0, 4).map((e) => (
        <li key={e.id} className={e.undone ? 'undone' : ''}>
          <b className={e.delta > 0 ? 'in' : 'out'}>
            {e.delta > 0 ? '+' : '−'}
            {Math.abs(e.delta)}
          </b>
          <span>{e.label}</span>
          {e.undone && <em>undone</em>}
        </li>
      ))}
    </ul>
  );
}

function Shelf() {
  const base = 48;
  const [entries, setEntries] = useState<Entry[]>([]);
  const nextId = useRef(1);
  const count = base + entries.reduce((n, e) => n + e.delta, 0);
  const shown = useTween(count);
  const st = statusFor(count);
  const target = entries.find((e) => !e.undone && !e.label.startsWith('Undid'));
  const canUndo = Boolean(target) && count - (target?.delta ?? 0) >= 0;

  const add = (label: string, delta: number) => setEntries((es) => [{ id: nextId.current++, label, delta }, ...es]);
  const undo = () =>
    setEntries((es) => {
      const t = es.find((e) => !e.undone && !e.label.startsWith('Undid'));
      if (!t) return es;
      return [{ id: nextId.current++, label: `Undid “${t.label}”`, delta: -t.delta }, ...es.map((e) => (e.id === t.id ? { ...e, undone: true } : e))];
    });

  return (
    <div className="shelf" role="group" aria-label="Try it: a shelf of diapers">
      <p className="shelf-try">
        <span className="dot" aria-hidden="true" /> Try it. Nothing is saved.
      </p>
      <p className="shelf-item">Diapers, size 3</p>
      <p className="shelf-count">
        <span aria-hidden="true">{Math.round(shown)}</span>
        <span className="sr-only">{count}</span>
        <small>packs</small>
      </p>
      <p className={`sh-pill ${st.tone}`} role="status">
        {st.text}
      </p>
      <div className="shelf-bar" aria-hidden="true">
        <i className={st.tone} style={{ width: `${Math.max(2, Math.min(100, (shown / 72) * 100))}%` }} />
      </div>
      <div className="shelf-btns">
        <button className="btn" onClick={() => add('Received', 12)} disabled={count > 900}>
          Receive 12
        </button>
        <button className="btn seed" onClick={() => add('Given out', -6)} disabled={count < 6}>
          Give out 6
        </button>
        <button className="btn alt" onClick={undo} disabled={!canUndo}>
          Undo last
        </button>
      </div>
      {entries.length === 0 ? <p className="shelf-hint">Press a button. Every change becomes an entry, and undo adds one more instead of erasing.</p> : <LogList entries={entries} />}
    </div>
  );
}

/* ---------- scroll story ---------- */

const e1: Entry = { id: 1, label: 'Received', delta: 24 };
const e2: Entry = { id: 2, label: 'Given out', delta: -6 };
const e3: Entry = { id: 3, label: 'Given out, busy week', delta: -48 };
const e4: Entry = { id: 4, label: 'Undid “Given out, busy week”', delta: 48 };

const story = [
  {
    title: 'A donation arrives.',
    body: 'Someone drops off 24 packs of diapers. Tap Receive, pick the item, type 24. The shelf count goes up, and the entry keeps the date and who recorded it.',
    count: 72,
    banner: { tone: 'ok', text: 'Looking fine' },
    log: [e1],
  },
  {
    title: 'A family comes in.',
    body: 'Tap Give out and type what they took. The count drops straight away. There is no tally sheet to add up at the end of the week.',
    count: 66,
    banner: { tone: 'ok', text: 'Looking fine' },
    log: [e2, e1],
  },
  {
    title: 'The shelf runs low.',
    body: 'After a busy week the home screen flags what is running low, so you can ask for more before the day it is empty.',
    count: 18,
    banner: { tone: 'low', text: 'Running low: time to ask for donations' },
    log: [e3, e2, e1],
  },
  {
    title: 'Typed the wrong number?',
    body: 'Entries cannot be edited or deleted, so the record stays honest. You undo one, and the undo is its own entry that anyone can see.',
    count: 66,
    banner: { tone: 'ok', text: 'Back to normal' },
    log: [e4, { ...e3, undone: true }, e2, e1],
  },
] as const;

function StoryCard({ step }: { step: number }) {
  const s = story[step] ?? story[0];
  const shown = useTween(s.count);
  const st = statusFor(s.count);
  return (
    <div className="scard">
      <div className="scard-head">
        <span className="dots">
          <i />
          <i />
          <i />
        </span>
        <span>Diapers, size 3</span>
      </div>
      <p className="scard-count">
        {Math.round(shown)}
        <small>packs</small>
      </p>
      <div className="shelf-bar">
        <i className={st.tone} style={{ width: `${Math.max(2, Math.min(100, (shown / 72) * 100))}%` }} />
      </div>
      <p key={step} className={`scard-banner ${s.banner.tone}`}>
        {s.banner.text}
      </p>
      <LogList entries={[...s.log]} />
    </div>
  );
}

function Story() {
  const [active, setActive] = useState(0);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = list.current;
    if (!el || !('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.i));
      },
      { rootMargin: '-42% 0px -42% 0px' },
    );
    el.querySelectorAll('.story-step').forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, []);
  return (
    <section id="story" className="land-section story" aria-labelledby="story-h">
      <div className="land-wrap">
        <p className="land-eyebrow" data-reveal>
          How it works
        </p>
        <h2 id="story-h" className="big-h2" data-reveal>
          A day at the pantry, in four taps.
        </h2>
        <div className="story-grid">
          <div className="story-visual" aria-hidden="true">
            <StoryCard step={active} />
          </div>
          <ol className="story-steps" ref={list}>
            {story.map((s, i) => (
              <li key={s.title} data-i={i} className={`story-step${active === i ? ' on' : ''}`}>
                <span className="story-n">{i + 1}</span>
                <h3>{s.title}</h3>
                <p>{s.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

/* ---------- numbers ---------- */

function Race({ title, before, after }: { title: string; before: number; after: number }) {
  const times = Math.round(before / after);
  return (
    <div className="race" data-reveal>
      <h3>{title}</h3>
      <div className="race-row">
        <span>Before</span>
        <div className="bar bad">
          <i style={vars({ '--w': 1 })} />
        </div>
        <b>{fmt(before, before < 10 ? 1 : 0)} s</b>
      </div>
      <div className="race-row">
        <span>After</span>
        <div className="bar good">
          <i style={vars({ '--w': after / before })} />
        </div>
        <b>{fmt(after, 2)} s</b>
      </div>
      <p className="race-x">
        <CountUp to={times} suffix={'×'} /> <span>faster</span>
      </p>
    </div>
  );
}

function Numbers() {
  const s = siteStats;
  return (
    <section id="numbers" className="nums" aria-labelledby="numbers-h">
      <div className="land-wrap">
        <p className="land-eyebrow on-dark" data-reveal>
          By the numbers
        </p>
        <h2 id="numbers-h" className="sr-only">
          By the numbers
        </h2>
        <p className="bignum" data-reveal>
          <CountUp to={s.loadTest.extraRecords} />
        </p>
        <p className="bignum-label" data-reveal>
          extra records thrown at it in a load test. Then everything was rolled back, and the app was still quick.
        </p>
        <div className="races">
          <Race title="Loading the stock list" before={s.loadTest.stockBefore} after={s.loadTest.stockAfter} />
          <Race title="Building the history charts" before={s.loadTest.chartBefore} after={s.loadTest.chartAfter} />
        </div>
        <div className="mini-nums">
          <div data-reveal>
            <b>
              <CountUp to={s.nonprofitsSetUp} />
            </b>
            <span>local nonprofits set up to try it, using example stock while they decide</span>
          </div>
          <div data-reveal style={vars({ '--d': '120ms' })}>
            <b>
              <CountUp to={0} />
            </b>
            <span>passwords to remember. Sign-in is a code sent to your email</span>
          </div>
        </div>
        <p className="nums-note" data-reveal>
          Squirrels &amp; Seeds is new, so these are honest numbers about how it is built and how far it has got, as of {s.asOf}.
          Real usage numbers will go here once nonprofits start counting real stock.
        </p>
      </div>
    </section>
  );
}

/* ---------- the page ---------- */

const marquee = ['Receive', 'Give out', 'Move', 'Count', 'Undo', 'Drives', 'Supporters', 'Shared tablets', 'No passwords'];
const headline = ['Know', "what's", 'on', 'every', 'shelf.'];

export function Landing({ onSignIn }: { onSignIn: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const hero = useRef<HTMLElement>(null);
  const drops = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);

  useReveal(root);
  usePointerVars(hero);
  useSeedTrail(hero, drops);

  // Thin progress line under the menu, and a shadow once the page has moved.
  useEffect(() => {
    let raf = 0;
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const max = document.documentElement.scrollHeight - window.innerHeight;
        if (bar.current) bar.current.style.transform = `scaleX(${max > 0 ? Math.min(1, window.scrollY / max) : 0})`;
        setScrolled(window.scrollY > 8);
      });
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div className="landing" ref={root}>
      <a className="skip-link" href="#top">
        Skip to content
      </a>
      <header className={`land-bar${scrolled ? ' is-scrolled' : ''}`}>
        <div className="land-wrap land-bar-in">
          <span className="land-brand">
            <Logo size={34} />
            <b>Squirrels &amp; Seeds</b>
          </span>
          <nav aria-label="Page sections" className="land-links">
            <a href="#story">How it works</a>
            <a href="#numbers">By the numbers</a>
            <a href="#features">Features</a>
            <a href="#about">About</a>
            <a href="/?demo">Live demo</a>
          </nav>
          <button className="btn land-signin" onClick={onSignIn}>
            Sign in
          </button>
        </div>
        <div className="land-progress" ref={bar} aria-hidden="true" />
      </header>

      <main id="top">
        <section className="hero2" ref={hero}>
          <div className="hero2-glow" aria-hidden="true" />
          <div className="floaters" aria-hidden="true">
            {floaters.map((f, i) => (
              <span key={i} className={`fl ${f.c}`} style={vars({ left: `${f.x}%`, top: `${f.y}%`, width: f.s, '--depth': f.depth })}>
                <span className="fl-in" style={vars({ '--t': `${f.t}s`, '--dl': `-${f.d}s`, '--r': `${f.r}deg` })}>
                  {f.k === 'leaf' ? <Leaf /> : <Seed />}
                </span>
              </span>
            ))}
          </div>
          <div className="drops" ref={drops} aria-hidden="true" />
          <div className="land-wrap hero2-grid">
            <div className="hero2-copy">
              <p className="land-eyebrow" data-reveal>
                For food banks and community nonprofits
              </p>
              <h1 className="big-h">
                <span className="sr-only">Know what&apos;s on every shelf.</span>
                <span aria-hidden="true">
                  {headline.map((w, i) => (
                    <span key={w} className={`w${i === headline.length - 1 ? ' hl' : ''}`} style={vars({ '--i': i })}>
                      <span>{w}</span>
                    </span>
                  ))}
                </span>
              </h1>
              <p className="land-lead" data-reveal style={vars({ '--d': '200ms' })}>
                Squirrels &amp; Seeds is an inventory tool for small nonprofits. It replaces the spreadsheet and the paper tally sheet,
                works on a phone, and needs no training.
              </p>
              <div className="land-cta" data-reveal style={vars({ '--d': '320ms' })}>
                <Magnetic>
                  <button className="btn seed big" onClick={onSignIn}>
                    Sign in or sign up
                  </button>
                </Magnetic>
                <Magnetic>
                  <a className="btn alt big" href="/?demo">
                    Try the live demo
                  </a>
                </Magnetic>
              </div>
              <p className="land-note" data-reveal style={vars({ '--d': '420ms' })}>
                No password: we email you a code. The demo needs no sign-in, and nothing you do in it is saved.
              </p>
            </div>
            <div data-reveal="scale" style={vars({ '--d': '250ms' })}>
              <Shelf />
            </div>
          </div>
          <p className="scroll-cue" aria-hidden="true">
            Scroll <i />
          </p>
        </section>

        <div className="marquee" aria-hidden="true">
          <div className="marquee-track">
            {[0, 1].map((n) => (
              <span key={n}>
                {marquee.map((m) => (
                  <b key={m + n}>
                    {m} <i>{'•'}</i>{' '}
                  </b>
                ))}
              </span>
            ))}
          </div>
        </div>

        <Story />
        <Numbers />

        <section id="features" className="land-section" aria-labelledby="features-h">
          <div className="land-wrap">
            <p className="land-eyebrow" data-reveal>
              Features
            </p>
            <h2 id="features-h" className="big-h2" data-reveal>
              Made for small teams with a lot to do.
            </h2>
            <ul className="bento">
              <li className="sp4" data-reveal>
                <Tile>
                  <h3>Receive and give out</h3>
                  <p>Record a donation coming in or a family going home with supplies in a few taps. Each entry says who, what and where.</p>
                  <div className="chip-row" aria-hidden="true">
                    <span className="chip in">+24</span>
                    <span className="chip out">{'−'}6</span>
                    <span className="chip in">+12</span>
                    <span className="chip out">{'−'}3</span>
                  </div>
                </Tile>
              </li>
              <li className="sp2" data-reveal style={vars({ '--d': '100ms' })}>
                <Tile>
                  <h3>Know what is running low</h3>
                  <p>The home screen shows what looks fine, what is running low and what needs a recount.</p>
                  <span className="sh-pill low pulse" aria-hidden="true">
                    Running low
                  </span>
                </Tile>
              </li>
              <li className="sp2" data-reveal>
                <Tile>
                  <h3>A history that cannot be changed</h3>
                  <p>Nothing is deleted or edited. A mistake is undone with a new entry, so the record can be trusted.</p>
                </Tile>
              </li>
              <li className="sp2" data-reveal style={vars({ '--d': '100ms' })}>
                <Tile>
                  <h3>Shared tablets, no passwords</h3>
                  <p>Staff sign in with a code sent to their email. A front-desk tablet is set up once with a short code.</p>
                  <div className="code" aria-hidden="true">
                    {[4, 8, 2, 9, 1, 7, 3, 5].map((d, i) => (
                      <i key={i} style={vars({ '--i': i })}>
                        {d}
                      </i>
                    ))}
                  </div>
                </Tile>
              </li>
              <li className="sp2" data-reveal style={vars({ '--d': '200ms' })}>
                <Tile>
                  <h3>Needs, drives and supporters</h3>
                  <p>Post what you need, plan a drive, track pledges, and keep follow-ups so supporters get thanked.</p>
                </Tile>
              </li>
              <li className="sp6" data-reveal>
                <Tile className="wide">
                  <h3>Everyone sees only what they need</h3>
                  <p>Works on a phone or a laptop. Each person has a role, and each organization only ever sees its own records.</p>
                  <div className="chip-row roles" aria-hidden="true">
                    <span className="chip">Admin</span>
                    <span className="chip">Staff</span>
                    <span className="chip">Volunteer</span>
                    <span className="chip">Shared tablet</span>
                  </div>
                </Tile>
              </li>
            </ul>
          </div>
        </section>

        <section id="about" className="land-section about2" aria-labelledby="about-h">
          <div className="land-wrap about2-grid">
            <h2 id="about-h" className="big-h2" data-reveal>
              Built by <span className="mark">Laia Lehmann</span>.
            </h2>
            <div data-reveal style={vars({ '--d': '150ms' })}>
              <p>
                Squirrels &amp; Seeds started from conversations with local nonprofits about how they keep track of donations today, and
                what would make that easier without a week of training.
              </p>
              <p>
                It is a working app, not a mock-up: a React and TypeScript front end on a Postgres database with row-level security, so each
                organization only ever sees its own records.
              </p>
            </div>
          </div>
        </section>

        <section className="final" aria-labelledby="final-h">
          <div className="land-wrap">
            <h2 id="final-h" className="big-h2" data-reveal>
              Ready to count your shelves?
            </h2>
            <div className="land-cta" data-reveal style={vars({ '--d': '150ms' })}>
              <Magnetic>
                <button className="btn big dark" onClick={onSignIn}>
                  Sign in or sign up
                </button>
              </Magnetic>
              <Magnetic>
                <a className="btn big outline" href="/?demo">
                  Try the live demo
                </a>
              </Magnetic>
            </div>
          </div>
        </section>
      </main>

      <footer className="land-foot">
        <div className="land-wrap">
          <span>Squirrels &amp; Seeds, built by Laia Lehmann</span>
          <button className="linkbtn" onClick={onSignIn}>
            Sign in
          </button>
        </div>
      </footer>
    </div>
  );
}
