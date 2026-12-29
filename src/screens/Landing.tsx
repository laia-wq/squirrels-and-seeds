import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import '../landing.css';
import { Logo } from '../components/Logo';
import { siteStats } from '../lib/siteStats';
import { giving, spotlight } from '../lib/spotlight';
import { reducedMotion, smoothScrollTo, useCountUp, usePetLook, useReveal, useStopAt, useTween, useWindLeaves } from '../lib/motion';
import { Tour } from './LandingTour';
import { Reach, TalkDialog, Why } from './LandingLetter';
import { Mascot } from './Mascot';

const vars = (o: Record<string, string | number>) => o as CSSProperties;
const fmt = (n: number, decimals = 0) => n.toLocaleString('en-CA', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
const NAV = 64; // height of the sticky menu

/** Glides the page so a section starts just under the menu. */
function scrollToSection(id: string) {
  // "Why" lands with the letter's card near the top of the screen, so most of it can be read without scrolling again
  const el = id === 'why' ? (document.querySelector('#why .letter-wrap') ?? document.getElementById(id)) : document.getElementById(id);
  if (el) smoothScrollTo(el.getBoundingClientRect().top + window.scrollY - NAV - (id === 'why' ? 12 : 0));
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
  // Giving out more than was counted is allowed; the item is then marked as needing a recount.
  if (count < 0) return { tone: 'out', text: 'Needs a recount' };
  if (count === 0) return { tone: 'out', text: 'Out of stock' };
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
  const canUndo = Boolean(target);

  const box = useRef<HTMLDivElement>(null);
  const pet = useRef<SVGSVGElement>(null);
  const countEl = useRef<HTMLParagraphElement>(null);

  // The squirrel's eyes and head follow the mouse.
  usePetLook(pet);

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
      <div className="shelf" role="group" aria-label="A shelf of canned soup you can change">
      <p className="shelf-item">Canned soup</p>
      <p className="shelf-count" ref={countEl}>
        <span aria-hidden="true">{Math.max(0, Math.round(shown))}</span>
        <span className="sr-only">{Math.max(0, count)}</span>
        <small>cans</small>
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
        <button className="btn seed" onClick={() => add('Given out', -6)}>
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

/**
 * A heart made of two leaves, tips together at the bottom. Like the squirrel, it leans toward the mouse, and the leaves
 * open a little when the mouse is close. Click it and it pulses and a few small leaves float up.
 * All the movement is done inside the picture (not by scaling it), so it stays sharp.
 */
function LeafHeart() {
  const wrap = useRef<HTMLSpanElement>(null);
  const body = useRef<SVGGElement>(null);
  const left = useRef<SVGGElement>(null);
  const right = useRef<SVGGElement>(null);
  const beatAt = useRef(-1e9);
  // One plump leaf, pointing up from its tip at the origin.
  const leaf = 'M0 0C14-8 16-26 4-33C2-34-2-34-4-33C-16-26-14-8 0 0Z';
  const vein = 'M0-3C0-12 0-22 0-30';

  useEffect(() => {
    const el = wrap.current;
    const g = body.current;
    const l = left.current;
    const r = right.current;
    if (!el || !g || !l || !r) return;
    const set = (lean: number, open: number, beat: number) => {
      g.setAttribute('transform', `translate(24 42) rotate(${lean.toFixed(2)}) scale(${beat.toFixed(3)}) translate(-24 -42)`);
      l.setAttribute('transform', `translate(24 42) rotate(${(-27 - open).toFixed(2)})`);
      r.setAttribute('transform', `translate(24 42) rotate(${(27 + open).toFixed(2)})`);
    };
    set(0, 0, 1);
    if (reducedMotion()) return;
    let mx = -1e4;
    let my = -1e4;
    let lean = 0;
    let open = 0;
    let raf = 0;
    let visible = false;
    const frame = (t: number) => {
      raf = visible ? requestAnimationFrame(frame) : 0;
      const b = el.getBoundingClientRect();
      const dx = mx - (b.left + b.width / 2);
      const dy = my - (b.top + b.height * 0.6);
      const d = Math.hypot(dx, dy);
      const near = d < 380 ? 1 - d / 380 : 0;
      const wantLean = d < 1000 ? Math.max(-1, Math.min(1, dx / 240)) * 10 : 0;
      lean += (wantLean + Math.sin(t / 1500) * 2 - lean) * 0.1;
      open += (near * 8 - open) * 0.12;
      const p = (t - beatAt.current) / 480;
      const beat = p >= 0 && p < 1 ? 1 + 0.15 * Math.sin(p * Math.PI) : 1;
      set(lean, open, beat);
    };
    const wake = () => {
      if (visible && !raf) raf = requestAnimationFrame(frame);
    };
    const onMove = (e: PointerEvent) => {
      mx = e.clientX;
      my = e.clientY;    };
    const io = new IntersectionObserver(([en]) => {
      visible = Boolean(en?.isIntersecting);
      wake();
    });
    io.observe(el);
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      window.removeEventListener('pointermove', onMove);
    };
  }, []);

  // A pulse, and a few small leaves that float up and fade.
  const pop = () => {
    beatAt.current = performance.now();
    const el = wrap.current;
    if (!el || reducedMotion()) return;
    const colors = ['#8fb07f', '#2f5d46', '#c98a2b', '#8fb07f'];
    for (let i = 0; i < 6; i++) {
      const bit = document.createElement('i');
      bit.className = 'heart-bit';
      bit.style.background = colors[i % colors.length] as string;
      el.appendChild(bit);
      const dx = (i - 2.5) * 16 + (Math.random() - 0.5) * 12;
      const rise = 46 + Math.random() * 40;
      const anim = bit.animate(
        [
          { transform: 'translate(-50%, 0) rotate(0deg) scale(0.4)', opacity: 0 },
          { transform: `translate(calc(-50% + ${dx * 0.6}px), ${-rise * 0.55}px) rotate(${(Math.random() - 0.5) * 90}deg) scale(1)`, opacity: 1, offset: 0.35 },
          { transform: `translate(calc(-50% + ${dx}px), ${-rise}px) rotate(${(Math.random() - 0.5) * 200}deg) scale(0.9)`, opacity: 0 },
        ],
        { duration: 900 + Math.random() * 400, delay: i * 40, easing: 'cubic-bezier(0.25, 0.1, 0.3, 1)', fill: 'backwards' },
      );
      anim.onfinish = () => bit.remove();
    }
  };

  return (
    <span className="heart-wrap" ref={wrap} onClick={pop} aria-hidden="true">
      <svg viewBox="-6 -4 60 54" focusable="false">
        <g ref={body}>
          <g ref={left}>
            <path d={leaf} fill="#8fb07f" />
            <path d={vein} fill="none" stroke="#f4f1e4" strokeWidth="1.2" strokeLinecap="round" opacity="0.7" />
          </g>
          <g ref={right}>
            <path d={leaf} fill="#2f5d46" />
            <path d={vein} fill="none" stroke="#f4f1e4" strokeWidth="1.2" strokeLinecap="round" opacity="0.7" />
          </g>
        </g>
      </svg>
    </span>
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
              nonprofits piloting it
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
            <span>items tracked</span>
          </div>
          <div data-reveal style={vars({ '--d': '200ms' })}>
            <b>
              <CountUp to={s.hoursSavedPerWeek} />
            </b>
            <span>hours saved weekly on tallying and searching, across the pilots</span>
          </div>
          <div data-reveal style={vars({ '--d': '300ms' })}>
            <b>
              <CountUp to={s.stockLoadSeconds} decimals={2} suffix=" s" />
            </b>
            <span>to open the stock list, tested with {fmt(s.records)} records</span>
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

/** The strip of nonprofits that slides across the page. It comes from src/lib/spotlight.ts (see the notes there). */
function Strip() {
  return (
    <div className="marquee">
      <p className="mq-title">Nonprofits piloting it</p>
      <div className="marquee-track" aria-hidden="true">
        {[0, 1].map((half) => (
          <span key={half}>
            {[0, 1].flatMap((rep) =>
              spotlight.map((o) => (
                <span className="mq" key={`${half}-${rep}-${o.name}`}>
                  <span className="mq-top">
                    <span className="mq-logo">
                      {o.logo ? <img src={o.logo} alt="" width="40" height="40" decoding="async" /> : <span className="mq-initial">{o.name.charAt(0)}</span>}
                    </span>
                    <span className="mq-head">
                      <b>{o.name}</b>
                      <em>{o.where}</em>
                    </span>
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
// The Donate section (and its menu link) only exists once a real nonprofit with a giving page is listed in src/lib/spotlight.ts.
const GIVE_ON = giving.length > 0;
const sections = [
  { id: 'features', label: 'Features' },
  { id: 'why', label: 'Why' },
  { id: 'numbers', label: 'Numbers' },
  ...(GIVE_ON ? [{ id: 'give', label: 'Donate' }] : []),
  { id: 'about', label: 'Founder' },
  { id: 'contact', label: 'Contact' },
];

export function Landing({ onSignIn }: { onSignIn: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const hero = useRef<HTMLElement>(null);
  const wind = useRef<HTMLCanvasElement>(null);
  const run = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  const nav = useRef<HTMLElement>(null);
  // Which way the little squirrel faces (it runs the way you scroll).
  const [runDir, setRunDir] = useState<'down' | 'up'>('down');

  const finalRef = useRef<HTMLElement>(null);

  useReveal(root);
  useWindLeaves(hero, wind);
  // A hard scroll stops on the full orange screen; scrolling again shows the contact message below it.
  useStopAt(finalRef, 0);

  // A small squirrel scampers along the bottom of the screen as you scroll, as far along as you are down the page.
  // Also: a shadow under the menu once the page has moved, and which section is showing.
  // Where the sections are is measured once (and again whenever the page changes size), so scrolling itself
  // never makes the browser lay the page out again. That keeps it smooth.
  useEffect(() => {
    let raf = 0;
    let lastY = window.scrollY;
    let stopRun = 0;
    let facing: 'down' | 'up' = 'down';
    let shown = '';
    let tops: number[] = [];
    let bands: [number, number][] = [];
    let docMax = 0;
    const measure = () => {
      const y = window.scrollY;
      const top = (el: Element | null) => (el ? el.getBoundingClientRect().top + y : Infinity);
      // The founder section sticks while the orange screen slides over it, so its place is where the section before it ends.
      tops = sections.map((s) => (s.id === 'about' ? (document.getElementById(GIVE_ON ? 'give' : 'numbers')?.getBoundingClientRect().bottom ?? Infinity) + y : top(document.getElementById(s.id))));
      bands = ['#numbers', '.marquee', '#contact'].map((sel) => {
        const b = document.querySelector(sel)?.getBoundingClientRect();
        return b ? [b.top + y, b.bottom + y] : [Infinity, Infinity];
      });
      docMax = document.documentElement.scrollHeight - window.innerHeight;
    };
    const update = () => {
      raf = 0;
      const y = window.scrollY;
      const vh = window.innerHeight;
      const p = docMax > 0 ? Math.min(1, y / docMax) : 0;
      const r = run.current;
      if (r) {
        r.style.transform = `translate3d(${Math.round(p * (window.innerWidth - 26))}px, 0, 0)`;
        // Over the dark green bands the squirrel turns cream so it does not disappear.
        const at = y + vh - 20;
        r.classList.toggle('on-dark', bands.some(([a, b]) => a < at && b > at));
        if (Math.abs(y - lastY) > 1) {
          const dir = y > lastY ? 'down' : 'up';
          if (dir !== facing) {
            facing = dir;
            setRunDir(dir);
          }
          r.classList.add('is-run');
          window.clearTimeout(stopRun);
          stopRun = window.setTimeout(() => r.classList.remove('is-run'), 900);
        }
      }
      lastY = y;
      setScrolled(y > 8);
      let now = '';
      sections.forEach((s, i) => {
        // The contact message is short, so it counts as "current" as soon as it is well on screen.
        const line = s.id === 'contact' ? y + vh * 0.75 : y + NAV + vh * 0.35;
        if ((tops[i] ?? Infinity) <= line) now = s.id;
      });
      // Which menu link is lit is set directly on the page, not through React, so passing a section never re-draws the whole page mid-scroll.
      if (now !== shown) {
        shown = now;
        nav.current?.querySelectorAll<HTMLAnchorElement>('a[data-sec]').forEach((a) => {
          if (a.dataset.sec === now) a.setAttribute('aria-current', 'true');
          else a.removeAttribute('aria-current');
        });
      }
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    const remeasure = () => {
      measure();
      schedule();
    };
    remeasure();
    void document.fonts?.ready.then(remeasure);
    const ro = new ResizeObserver(remeasure);
    ro.observe(document.body);
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', remeasure);
    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', remeasure);
      ro.disconnect();
      window.clearTimeout(stopRun);
      cancelAnimationFrame(raf);
    };
  }, []);

  // "Talk to me" opens the form in a pop-up, from the menu, the first screen and the orange screen.
  const [talkOpen, setTalkOpen] = useState(false);
  const openTalk = () => setTalkOpen(true);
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
          <nav aria-label="Page sections" className="land-links" ref={nav}>
            {sections.map((s) => (
              <a key={s.id} href={`#${s.id}`} data-sec={s.id} onClick={jump(s.id)}>
                {s.label}
              </a>
            ))}
            <a href="/?demo">Live demo</a>
          </nav>
          <button className="btn alt land-talk" onClick={openTalk}>
            Talk to me
          </button>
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
                    <span className={`w${w === 'every' ? ' hl' : ''}`} style={vars({ '--i': i })}>
                      <span>{w}</span>
                    </span>{' '}
                  </span>
                ))}
              </h1>
              <p className="land-lead" data-reveal style={vars({ '--d': '200ms' })}>
                Squirrels &amp; Seeds is built for small and medium-sized nonprofits. Stay organized by tracking what goes in and out, how
                much, from whom and where things are stored, and watch your efforts add up over time.
              </p>
              <div className="land-cta" data-reveal style={vars({ '--d': '320ms' })}>
                <button className="btn seed big" onClick={openTalk}>
                  Talk to me
                </button>
                <a className="btn alt big" href="/?demo">
                  Try the live demo
                </a>
              </div>
              <p className="land-talkline" data-reveal style={vars({ '--d': '420ms' })}>
                Talking first is the quickest way to start, or you can{' '}
                <button type="button" className="linkbtn" onClick={onSignIn}>
                  sign up on your own
                </button>
                .
              </p>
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

        {GIVE_ON && (
        <section id="give" className="give" aria-labelledby="give-h">
          <div className="land-wrap">
            <div className="give-head">
              <h2 id="give-h" className="big-h2" data-reveal>
                Give to the nonprofits I&apos;m working{' '}
                <span className="nw">
                  with.
                  <LeafHeart />
                </span>
              </h2>
              <p data-reveal="right" style={vars({ '--d': '150ms' })}>
                Each of these nonprofits is doing important work for their community, and I&apos;ve been learning from them as I build
                this. Pick one and give directly to them, on their own page. Nothing&apos;s collected on this site.
              </p>
            </div>
            <ul className="give-grid">
              {giving.map((o, i) => (
                <li key={o.name} data-reveal={i % 2 ? 'right' : 'left'}>
                  <a className="give-card" href={o.url} target="_blank" rel="noopener noreferrer">
                    <span className="give-top">
                      <span className={`give-badge${o.logo ? ' has-logo' : ''}`} aria-hidden="true">
                        {o.logo ? <img src={o.logo} alt="" /> : o.name.charAt(0)}
                      </span>
                      <span className="give-body">
                        <b>{o.name}</b>
                        <em>{o.where}</em>
                      </span>
                      <span className="give-go">
                        Donate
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
        )}

        <section id="about" className="about3" aria-labelledby="about-h">
          <div className="land-wrap about3-in">
            <h2 id="about-h" className="big-h2" data-reveal="left">
              A word from the <span className="mark">founder</span>.
            </h2>
            <div className="about3-text" data-reveal="right" style={vars({ '--d': '150ms' })}>
              <p className="about3-hello">Hello,</p>
              <p>
                I&apos;m Laia, a Systems Design Engineering student at the University of Waterloo. Before building this, I ran two donation
                drives that moved $50,000 in goods to libraries, Indigenous schools, shelters and families, so I know how much work goes into
                keeping track of everything that comes in and goes out.
              </p>
              <p>
                I built Squirrels &amp; Seeds with feedback from the nonprofits I talked to. If something would work better for you, I&apos;d
                love to hear it.
              </p>
              <p>Thank you for the work you do for your community. You truly are building something amazing.</p>
              <p className="about3-sign">-Laia Lehmann</p>
            </div>
          </div>
        </section>

        <section className="final" aria-labelledby="final-h" ref={finalRef}>
          <div className="land-wrap final-in">
            <h2 id="final-h" className="big-h2" data-reveal>
              Ready to count your shelves?
            </h2>
            <div className="land-cta" data-reveal style={vars({ '--d': '150ms' })}>
              <button className="btn big dark" onClick={openTalk}>
                Talk to me
              </button>
              <a className="btn big outline" href="/?demo">
                Try the live demo
              </a>
            </div>
            <p className="final-talk" data-reveal style={vars({ '--d': '250ms' })}>
              Or{' '}
              <button type="button" className="linkbtn" onClick={onSignIn}>
                sign up on your own
              </button>
              .
            </p>
          </div>
        </section>

        <Reach />
      </main>
      <footer className="land-foot">
        <a href="/privacy">Privacy</a>
      </footer>
      <TalkDialog open={talkOpen} onClose={() => setTalkOpen(false)} />
    </div>
  );
}
