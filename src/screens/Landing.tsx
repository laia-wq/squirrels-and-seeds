import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import '../landing.css';
import { Logo } from '../components/Logo';
import { siteStats } from '../lib/siteStats';
import { spotlight } from '../lib/spotlight';
import { contact } from '../lib/contact';
import { reducedMotion, smoothScrollTo, useCountUp, useReveal, useTween, useWindLeaves } from '../lib/motion';
import { Tour } from './LandingTour';
import { Mascot } from './Mascot';

const vars = (o: Record<string, string | number>) => o as CSSProperties;
const fmt = (n: number, decimals = 0) => n.toLocaleString('en-CA', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
const NAV = 64; // height of the sticky menu

/** Glides the page so a section starts just under the menu. */
function scrollToSection(id: string) {
  const el = document.getElementById(id);
  if (el) smoothScrollTo(el.getBoundingClientRect().top + window.scrollY - NAV);
}

/* ---------- small pieces ---------- */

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

  const box = useRef<HTMLDivElement>(null);
  const pet = useRef<SVGSVGElement>(null);
  const countEl = useRef<HTMLParagraphElement>(null);

  // The squirrel's eyes and head follow the mouse.
  useEffect(() => {
    const el = pet.current;
    if (!el || reducedMotion() || !window.matchMedia('(pointer: fine)').matches) return;
    let raf = 0;
    const onMove = (e: globalThis.PointerEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        const dx = (e.clientX - (r.left + r.width * 0.8)) / 420;
        const dy = (e.clientY - (r.top + r.height * 0.45)) / 420;
        el.style.setProperty('--ex', Math.max(-1, Math.min(1, dx)).toFixed(2));
        el.style.setProperty('--ey', Math.max(-1, Math.min(1, dy)).toFixed(2));
      });
    };
    window.addEventListener('pointermove', onMove);
    return () => {
      window.removeEventListener('pointermove', onMove);
      cancelAnimationFrame(raf);
    };
  }, []);

  // Seeds fly between the squirrel and the count: in when you receive, out when you give out.
  const fly = (toCount: boolean, amount: number) => {
    const host = box.current;
    const a = (toCount ? pet.current : countEl.current)?.getBoundingClientRect();
    const b = (toCount ? countEl.current : pet.current)?.getBoundingClientRect();
    if (!host || !a || !b || reducedMotion()) return;
    pet.current?.animate(
      [{ transform: 'translateY(0)' }, { transform: 'translateY(-12px) rotate(-3deg)' }, { transform: 'translateY(0)' }],
      { duration: 520, easing: 'ease-out' },
    );
    const h = host.getBoundingClientRect();
    const ax = a.left + a.width * (toCount ? 0.7 : 0.25) - h.left;
    const ay = a.top + a.height * 0.5 - h.top;
    const dx = b.left + b.width * (toCount ? 0.2 : 0.7) - h.left - ax;
    const dy = b.top + b.height * 0.5 - h.top - ay;
    for (let i = 0; i < Math.min(8, Math.ceil(amount / 3)); i++) {
      const seed = document.createElement('span');
      seed.className = 'seed-fly';
      seed.style.left = `${ax}px`;
      seed.style.top = `${ay}px`;
      host.appendChild(seed);
      const jx = (Math.random() - 0.5) * 36;
      const jy = (Math.random() - 0.5) * 20;
      const anim = seed.animate(
        [
          { transform: 'translate(0, 0) rotate(0deg) scale(0.6)', opacity: 0 },
          { transform: `translate(${dx * 0.45 + jx}px, ${dy * 0.45 + jy - 46}px) rotate(150deg) scale(1)`, opacity: 1, offset: 0.5 },
          { transform: `translate(${dx}px, ${dy}px) rotate(320deg) scale(0.8)`, opacity: 0 },
        ],
        { duration: 850 + Math.random() * 250, delay: i * 80, easing: 'cubic-bezier(0.3, 0.1, 0.4, 1)', fill: 'backwards' },
      );
      anim.onfinish = () => seed.remove();
    }
  };

  const add = (label: string, delta: number) => {
    setEntries((es) => [{ id: nextId.current++, label, delta }, ...es]);
    fly(delta > 0, Math.abs(delta));
  };
  const undo = () =>
    setEntries((es) => {
      const t = es.find((e) => !e.undone && !e.label.startsWith('Undid'));
      if (!t) return es;
      return [{ id: nextId.current++, label: `Undid “${t.label}”`, delta: -t.delta }, ...es.map((e) => (e.id === t.id ? { ...e, undone: true } : e))];
    });

  return (
    <div className="shelf-wrap" ref={box}>
      <Mascot ref={pet} className="shelf-pet" />
      <div className="shelf" role="group" aria-label="A shelf of diapers you can change">
      <p className="shelf-item">Diapers, size 3</p>
      <p className="shelf-count" ref={countEl}>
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
            <p className="bignum gold">
              <CountUp to={s.piloting} />
            </p>
            <p className="bignum-label">
              nonprofits piloting it, from {s.serves}.
            </p>
          </div>
          <div className="nums-pair">
            <div data-reveal="right">
              <b>
                <CountUp to={s.itemsGivenOut} />
              </b>
              <span>items given out to the people they serve</span>
            </div>
            <div data-reveal="right" style={vars({ '--d': '150ms' })}>
              <b>
                <CountUp to={s.donationsRecorded} />
              </b>
              <span>donations recorded</span>
            </div>
          </div>
        </div>
        <div className="nums-grid">
          <div data-reveal>
            <b>
              <CountUp to={s.people} />
            </b>
            <span>staff and volunteers using it every week</span>
          </div>
          <div data-reveal style={vars({ '--d': '100ms' })}>
            <b>
              <CountUp to={s.itemsTracked} />
            </b>
            <span>different items kept track of</span>
          </div>
          <div data-reveal style={vars({ '--d': '200ms' })}>
            <b>
              <CountUp to={s.hoursSavedPerWeek} />
            </b>
            <span>hours a week saved on tallying and searching, across the pilots</span>
          </div>
          <div data-reveal style={vars({ '--d': '300ms' })}>
            <b>
              <CountUp to={s.stockLoadSeconds} decimals={2} suffix=" s" />
            </b>
            <span>to open the stock list, even with {fmt(s.records)} records</span>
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

/* ---------- why use it ---------- */

function Why() {
  return (
    <section id="why" className="why" aria-labelledby="why-h">
      <div className="land-wrap">
        <div className="why-head">
          <h2 id="why-h" className="big-h2" data-reveal="left">
            Spend your time on people, not paperwork.
          </h2>
          <p data-reveal="right" style={vars({ '--d': '150ms' })}>
            The biggest impact will always be what you bring to the people you serve. Squirrels &amp; Seeds is here to make that work a
            little easier.
          </p>
        </div>
        <div className="why-grid">
          <article className="why-card" data-reveal="left">
            <svg className="why-clock" viewBox="0 0 64 64" aria-hidden="true">
              <circle cx="32" cy="32" r="28" fill="none" stroke="currentColor" strokeWidth="4" />
              <path className="why-min" d="M32 32V12" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
              <path className="why-hr" d="M32 32L44 38" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
            </svg>
            <h3>More time for what matters</h3>
            <p>
              Counting, tracking and finding things takes a few taps instead of a few hours, so your team can stop struggling with
              organization and spend their time on the people in front of them.
            </p>
          </article>
          <article className="why-card" data-reveal="right" style={vars({ '--d': '150ms' })}>
            <div className="why-bars" aria-hidden="true">
              {[22, 30, 38, 52, 66, 86].map((h, i) => (
                <i key={i} style={vars({ '--h': h, '--i': i })} />
              ))}
            </div>
            <h3>More people reached, with proof</h3>
            <p>
              Clear numbers show everything you have done. Use them with donors, government funding and any report you write, and bring in
              the support to help even more people.
            </p>
          </article>
        </div>
      </div>
    </section>
  );
}

/* ---------- how to reach the founder ---------- */

function CopyChip({ label, value }: { label: string; value: string }) {
  const [done, setDone] = useState(false);
  const copy = () => {
    void navigator.clipboard
      ?.writeText(value)
      .then(() => {
        setDone(true);
        window.setTimeout(() => setDone(false), 1800);
      })
      .catch(() => undefined);
  };
  return (
    <button type="button" className="reach-chip" onClick={copy}>
      <span>{label}</span>
      <b>{value}</b>
      <small role="status">{done ? 'Copied' : 'Click to copy'}</small>
    </button>
  );
}

function Reach() {
  return (
    <section id="contact" className="reach" aria-labelledby="reach-h">
      <div className="land-wrap reach-in">
        <div className="reach-main" data-reveal="left">
          <h2 id="reach-h">Got any questions? Contact me directly :)</h2>
          <ul className="reach-list">
            <li>
              <a className="reach-chip" href={`mailto:${contact.email}`}>
                <span>Email</span>
                <b>{contact.email}</b>
              </a>
            </li>
            <li>
              <a className="reach-chip" href={contact.linkedin} target="_blank" rel="noopener noreferrer">
                <span>LinkedIn</span>
                <b>Laia Lehmann</b>
              </a>
            </li>
            <li>
              <CopyChip label="Discord" value={contact.discord} />
            </li>
          </ul>
        </div>
        <div className="reach-side" data-reveal="right" style={vars({ '--d': '150ms' })}>
          <p>Want to see more of what I have made?</p>
          <a className="reach-site" href={contact.site} target="_blank" rel="noopener noreferrer">
            {contact.siteLabel}
          </a>
        </div>
      </div>
    </section>
  );
}

/* ---------- the page ---------- */

/** The strip of nonprofits that slides across the page. Add a nonprofit to src/lib/spotlight.ts and it appears here and in the Give section. */
function Strip() {
  return (
    <div className="marquee" aria-hidden="true">
      <div className="marquee-track">
        {[0, 1].map((half) => (
          <span key={half}>
            {[0, 1, 2, 3].flatMap((rep) =>
              spotlight.map((o) => (
                <span className="mq" key={`${half}-${rep}-${o.name}`}>
                  <span className="mq-head">
                    <b>{o.name}</b>
                    <em>{o.where}</em>
                  </span>
                  <span className="mq-does">{o.does}</span>
                  <span className="mq-stats">
                    {o.stats.map((st) => (
                      <span key={st.label}>
                        <i>{st.n}</i> {st.label}
                      </span>
                    ))}
                  </span>
                </span>
              )),
            )}
          </span>
        ))}
      </div>
    </div>
  );
}

const headline = ['Know', "what's", 'on', 'every', 'shelf.'];
const sections = [
  { id: 'features', label: 'Features' },
  { id: 'why', label: 'Why' },
  { id: 'numbers', label: 'Numbers' },
  { id: 'give', label: 'Give' },
  { id: 'about', label: 'Founder' },
];

export function Landing({ onSignIn }: { onSignIn: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const hero = useRef<HTMLElement>(null);
  const wind = useRef<HTMLCanvasElement>(null);
  const run = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  const [current, setCurrent] = useState('');
  // Which way the little squirrel faces (it runs the way you scroll).
  const [runDir, setRunDir] = useState<'down' | 'up'>('down');

  useReveal(root);
  useWindLeaves(hero, wind);

  // A small squirrel scampers along the bottom of the screen as you scroll, as far along as you are down the page.
  // Also: a shadow under the menu once the page has moved, and which section is showing.
  useEffect(() => {
    let raf = 0;
    let lastY = window.scrollY;
    let stopRun = 0;
    let facing: 'down' | 'up' = 'down';
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const max = document.documentElement.scrollHeight - window.innerHeight;
        const p = max > 0 ? Math.min(1, window.scrollY / max) : 0;
        const r = run.current;
        if (r) {
          r.style.transform = `translate3d(${Math.round(p * (window.innerWidth - 26))}px, 0, 0)`;
          // Over the dark green bands the squirrel turns cream so it does not disappear.
          const at = window.innerHeight - 20;
          r.classList.toggle(
            'on-dark',
            ['#numbers', '.marquee'].some((sel) => {
              const b = document.querySelector(sel)?.getBoundingClientRect();
              return Boolean(b && b.top < at && b.bottom > at);
            }),
          );
          if (Math.abs(window.scrollY - lastY) > 1) {
            const dir = window.scrollY > lastY ? 'down' : 'up';
            if (dir !== facing) {
              facing = dir;
              setRunDir(dir);
            }
            r.classList.add('is-run');
            window.clearTimeout(stopRun);
            stopRun = window.setTimeout(() => r.classList.remove('is-run'), 900);
          }
        }
        lastY = window.scrollY;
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
      window.clearTimeout(stopRun);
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
      </header>
      <div className="land-run" ref={run} aria-hidden="true">
        <Mascot flip={runDir === 'up'} />
      </div>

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
                Squirrels &amp; Seeds helps you stay organized by keeping track of what goes in and out, how much, from whom and where
                everything is kept, and by showing your progress over the long term. Start seeing how your efforts compound today!
              </p>
              <div className="land-cta" data-reveal style={vars({ '--d': '320ms' })}>
                <button className="btn seed big" onClick={onSignIn}>
                  Sign in or sign up
                </button>
                <a className="btn alt big" href="/?demo">
                  Try the live demo
                </a>
              </div>
            </div>
            <div data-reveal="scale" style={vars({ '--d': '250ms' })}>
              <Shelf />
            </div>
          </div>
        </section>

        <Strip />

        <Tour onSkip={() => scrollToSection('why')} />
        <Why />
        <Numbers />

        <section id="give" className="give" aria-labelledby="give-h">
          <div className="land-wrap">
            <div className="give-head">
              <h2 id="give-h" className="big-h2" data-reveal>
                Give to the nonprofits using it.
              </h2>
              <p data-reveal="right" style={vars({ '--d': '150ms' })}>
                Each of these nonprofits is doing important work for their community. Pick one and give straight to them, on their own
                page. Nothing is collected on this site.
              </p>
            </div>
            <ul className="give-grid">
              {spotlight.map((o, i) => (
                <li key={o.name} data-reveal={i % 2 ? 'right' : 'left'}>
                  <a className="give-card" href={o.url} target="_blank" rel="noopener noreferrer">
                    <span className="give-top">
                      <span className="give-badge" aria-hidden="true">
                        {o.name.charAt(0)}
                      </span>
                      <span className="give-body">
                        <b>{o.name}</b>
                        <em>{o.where}</em>
                      </span>
                      <span className="give-go">
                        Give
                        <span className="sr-only"> (opens their website)</span>
                      </span>
                    </span>
                    <span className="give-detail">{o.detail}</span>
                    <span className="give-note">{o.giveNote}</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="about" className="about3" aria-labelledby="about-h">
          <div className="land-wrap about3-in">
            <h2 id="about-h" className="big-h2" data-reveal="left">
              A word from the <span className="mark">founder</span>.
            </h2>
            <div className="about3-text" data-reveal="right" style={vars({ '--d': '150ms' })}>
              <p>
                Hi, I&apos;m Laia, a Systems Design Engineering student at the University of Waterloo. Before building this, I ran two donation
                drives that moved $50,000 in goods to libraries, Indigenous schools, shelters and families, so I know how much work goes into
                keeping track of everything that comes in and goes out.
              </p>
              <p>
                I built Squirrels &amp; Seeds with the nonprofits I talked to, and I want it to take a little weight off your team so you can
                spend more time on the people you help. If something would make it work better for you, tell me and we will build it
                together.
              </p>
              <p className="about3-sign">Laia Lehmann</p>
            </div>
          </div>
        </section>

        <section className="final" aria-labelledby="final-h">
          <div className="land-wrap final-in">
            <h2 id="final-h" className="big-h2" data-reveal>
              Ready to count your shelves?
            </h2>
            <div className="land-cta" data-reveal style={vars({ '--d': '150ms' })}>
              <button className="btn big dark" onClick={onSignIn}>
                Sign up
              </button>
              <a className="btn big outline" href="/?demo">
                Try the live demo
              </a>
            </div>
          </div>
        </section>

        <Reach />
      </main>
    </div>
  );
}
