import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import '../landing.css';
import { Logo } from '../components/Logo';
import { siteStats } from '../lib/siteStats';
import { spotlight } from '../lib/spotlight';
import { smoothScrollTo, useCountUp, useReveal, useTween, useWindLeaves } from '../lib/motion';
import { Tour } from './LandingTour';

const vars = (o: Record<string, string | number>) => o as CSSProperties;
const fmt = (n: number, decimals = 0) => n.toLocaleString('en-CA', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
const NAV = 64; // height of the sticky menu

/** Glides the page so a section starts just under the menu. */
function scrollToSection(id: string) {
  const el = document.getElementById(id);
  if (el) smoothScrollTo(el.getBoundingClientRect().top + window.scrollY - NAV);
}

/* ---------- small pieces ---------- */

/** A button or link that leans toward the mouse. Moves in whole pixels so the text stays sharp. */
function Magnetic({ children }: { children: ReactNode }) {
  const onMove = (e: PointerEvent<HTMLSpanElement>) => {
    if (e.pointerType !== 'mouse') return;
    const el = e.currentTarget;
    const r = el.getBoundingClientRect();
    el.style.transform = `translate(${Math.round((e.clientX - (r.left + r.width / 2)) * 0.18)}px, ${Math.round((e.clientY - (r.top + r.height / 2)) * 0.24)}px)`;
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

/** A big number that counts up when it scrolls into view. The real value is also in the page text for search engines and screen readers. */
function CountUp({ to, decimals = 0, prefix = '', suffix = '' }: { to: number; decimals?: number; prefix?: string; suffix?: string }) {
  const [ref, v] = useCountUp(to);
  return (
    <>
      <span ref={ref} aria-hidden="true">
        {prefix}
        {fmt(v, decimals)}
        {suffix}
      </span>
      <span className="sr-only">
        {prefix}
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
    <div className="shelf" role="group" aria-label="A shelf of diapers you can change">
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
      {entries.length === 0 ? (
        <p className="shelf-hint">Every change becomes an entry, and undo adds one more instead of erasing.</p>
      ) : (
        <ul className="shelf-log">
          {entries.slice(0, 3).map((e) => (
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
      )}
    </div>
  );
}

/* ---------- numbers ---------- */

function Numbers() {
  const s = siteStats;
  return (
    <section id="numbers" className="nums" aria-labelledby="numbers-h">
      <div className="land-wrap">
        <h2 id="numbers-h" className="sr-only">
          Squirrels &amp; Seeds in numbers
        </h2>
        <div className="nums-top">
          <div data-reveal="left">
            <p className="bignum">
              <CountUp to={s.interviewed} />
            </p>
            <p className="bignum-label">nonprofits interviewed about how they keep track of donations</p>
          </div>
          <div data-reveal="right" style={vars({ '--d': '150ms' })}>
            <p className="bignum gold">
              <CountUp to={s.piloting} />
            </p>
            <p className="bignum-label">piloting Squirrels &amp; Seeds with their teams</p>
          </div>
        </div>
        <p className="nums-serves" data-reveal>
          Pilot organizations include {s.serves}.
        </p>
        <div className="nums-grid">
          <div data-reveal>
            <b>
              <CountUp to={s.goodsMoved} prefix="$" />
            </b>
            <span>in donated goods moved through the donation drives this tool grew out of</span>
          </div>
          <div data-reveal style={vars({ '--d': '100ms' })}>
            <b>
              <CountUp to={s.records} />
            </b>
            <span>records handled, and the stock list still opens in {fmt(s.stockLoadSeconds, 2)} seconds</span>
          </div>
          <div data-reveal style={vars({ '--d': '200ms' })}>
            <b>
              <CountUp to={s.feedbackRounds} />
            </b>
            <span>rounds of pilot feedback already built in, from counting by weight to weekly giving charts</span>
          </div>
          <div data-reveal style={vars({ '--d': '300ms' })}>
            <b>
              <CountUp to={s.passwords} />
            </b>
            <span>passwords to remember. Signing in takes a code sent to your email</span>
          </div>
        </div>
        <div className="nums-track" data-reveal>
          <span>The pilots track</span>
          <ul>
            {s.tracked.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

/* ---------- the page ---------- */

const marquee = ['Donations in', 'Supplies out', 'Low-stock warnings', 'Counted by weight', 'Drives and pledges', 'Thank-you reminders', 'Weekly giving charts', 'Shared front-desk tablets', 'Export to a spreadsheet'];
const headline = ['Know', "what's", 'on', 'every', 'shelf.'];
const sections = [
  { id: 'features', label: 'Features' },
  { id: 'numbers', label: 'Numbers' },
  { id: 'give', label: 'Give' },
  { id: 'about', label: 'About' },
];

export function Landing({ onSignIn }: { onSignIn: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const hero = useRef<HTMLElement>(null);
  const wind = useRef<HTMLCanvasElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  const [current, setCurrent] = useState('');

  useReveal(root);
  useWindLeaves(hero, wind);

  // Thin progress line under the menu, a shadow once the page has moved, and which section is showing.
  useEffect(() => {
    let raf = 0;
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const max = document.documentElement.scrollHeight - window.innerHeight;
        if (bar.current) bar.current.style.transform = `scaleX(${max > 0 ? Math.min(1, window.scrollY / max) : 0})`;
        setScrolled(window.scrollY > 8);
        let now = '';
        for (const s of sections) {
          const el = document.getElementById(s.id);
          if (el && el.getBoundingClientRect().top <= NAV + window.innerHeight * 0.35) now = s.id;
        }
        setCurrent(now);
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

  const jump = (id: string) => (e: MouseEvent) => {
    e.preventDefault();
    scrollToSection(id);
  };

  return (
    <div className="landing" ref={root}>
      <a className="skip-link" href="#top">
        Skip to content
      </a>
      <header className={`land-bar${scrolled ? ' is-scrolled' : ''}`}>
        <div className="land-wrap land-bar-in">
          <a
            className="land-brand"
            href="/"
            onClick={(e) => {
              e.preventDefault();
              smoothScrollTo(0);
            }}
          >
            <Logo size={34} />
            <b>Squirrels &amp; Seeds</b>
          </a>
          <nav aria-label="Page sections" className="land-links">
            {sections.map((s) => (
              <a key={s.id} href={`#${s.id}`} onClick={jump(s.id)} aria-current={current === s.id ? 'true' : undefined}>
                {s.label}
              </a>
            ))}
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
          <canvas className="wind" ref={wind} aria-hidden="true" />
          <div className="land-wrap hero2-grid">
            <div className="hero2-copy">
              <h1 className="big-h">
                {headline.map((w, i) => (
                  <span key={w}>
                    <span className={`w${i === headline.length - 1 ? ' hl' : ''}`} style={vars({ '--i': i })}>
                      <span>{w}</span>
                    </span>{' '}
                  </span>
                ))}
              </h1>
              <p className="land-lead" data-reveal style={vars({ '--d': '200ms' })}>
                Squirrels &amp; Seeds replaces the spreadsheet and the paper tally sheet with one simple tool for small nonprofits. It works on
                any phone, keeps a record of every change, and needs no training.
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
            </div>
            <div data-reveal="scale" style={vars({ '--d': '250ms' })}>
              <Shelf />
            </div>
          </div>
        </section>

        <div className="marquee" aria-hidden="true">
          <div className="marquee-track">
            {[0, 1].map((n) => (
              <span key={n}>
                {marquee.map((m, i) => (
                  <b key={m + n} className={i % 2 ? 'alt' : ''}>
                    {m}
                  </b>
                ))}
              </span>
            ))}
          </div>
        </div>

        <Tour onSkip={() => scrollToSection('numbers')} />
        <Numbers />

        <section id="give" className="give" aria-labelledby="give-h">
          <div className="land-wrap">
            <div className="give-head">
              <h2 id="give-h" className="big-h2" data-reveal>
                Give to the nonprofits using it.
              </h2>
              <p data-reveal="right" style={vars({ '--d': '150ms' })}>
                Many of them are small and easy to miss. Pick one and give straight to them, on their own page. Nothing is collected on this
                site.
              </p>
            </div>
            <ul className="give-grid">
              {spotlight.map((o, i) => (
                <li key={o.name} data-reveal={i % 2 ? 'right' : 'left'}>
                  <a className="give-card" href={o.url} target="_blank" rel="noopener noreferrer">
                    <span className="give-badge" aria-hidden="true">
                      {o.name.charAt(0)}
                    </span>
                    <span className="give-body">
                      <b>{o.name}</b>
                      <em>{o.where}</em>
                      <span>{o.what}</span>
                    </span>
                    <span className="give-go">
                      Give {'↗'}
                      <span className="sr-only"> (opens their website)</span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="about" className="about3" aria-labelledby="about-h">
          <div className="land-wrap about3-in">
            <h2 id="about-h" className="big-h2" data-reveal="left">
              Built by <span className="mark">Laia Lehmann</span>.
            </h2>
            <div className="about3-text" data-reveal="right" style={vars({ '--d': '150ms' })}>
              <p>
                I study Systems Design Engineering at the University of Waterloo. Before that, I ran two donation drives that moved{' '}
                ${fmt(siteStats.goodsMoved)} in goods to libraries, Indigenous schools, shelters and families, so I know how much work it is to
                keep track of what comes in and goes out.
              </p>
              <p>
                I interviewed {siteStats.interviewed} local nonprofits about how they do it today and built Squirrels &amp; Seeds around what
                they asked for. It is a working app, not a mock-up, and each organization only ever sees its own records.
              </p>
            </div>
          </div>
        </section>

        <section className="final" aria-labelledby="final-h">
          <div className="land-wrap final-in">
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
          <footer className="land-foot">
            <div className="land-wrap">
              <span>Squirrels &amp; Seeds, built by Laia Lehmann</span>
              <button className="linkbtn" onClick={onSignIn}>
                Sign in
              </button>
            </div>
          </footer>
        </section>
      </main>
    </div>
  );
}
