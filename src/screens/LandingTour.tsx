import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { dialogOpen, gatedWheel, isGliding, reducedMotion, smoothScrollTo, useAfter, useMediaQuery, useTween } from '../lib/motion';

const vars = (o: Record<string, string | number>) => o as CSSProperties;

/* ---------- small pictures of the real screens ---------- */
// They copy the look of the app (cards, rows, pills, big numbers) and only show things the app really does.

/** Flips through a few scenes on its own while its panel is showing. A click picks one and stops the flipping. */
function useScenes(active: boolean, count: number, ms = 4300) {
  const [scene, setScene] = useState(0);
  const [auto, setAuto] = useState(true);
  useEffect(() => {
    if (active) return;
    const t = window.setTimeout(() => {
      setScene(0);
      setAuto(true);
    }, 500);
    return () => window.clearTimeout(t);
  }, [active]);
  useEffect(() => {
    if (!active || !auto || reducedMotion()) return;
    const id = window.setInterval(() => setScene((s) => (s + 1) % count), ms);
    return () => window.clearInterval(id);
  }, [active, auto, count, ms]);
  return {
    scene,
    pick: (i: number) => {
      setScene(i);
      setAuto(false);
    },
  };
}

/** The buttons above a gallery, and the stage under them. Every scene sits in the same spot, so nothing around it moves. */
function Gallery({ names, scene, pick, label, children }: { names: string[]; scene: number; pick: (i: number) => void; label: string; children: ReactNode[] }) {
  return (
    <>
      <div className="mk-seg" role="group" aria-label={label}>
        {names.map((n, i) => (
          <button key={n} className={i === scene ? 'on' : ''} aria-pressed={i === scene} onClick={() => pick(i)}>
            {n}
          </button>
        ))}
      </div>
      <div className="mk-stage">
        {children.map((c, i) => (
          <div key={names[i]} className={`mk-scene${i === scene ? ' on' : ''}`} aria-hidden={i !== scene} {...(i !== scene ? ({ inert: '' } as Record<string, string>) : {})}>
            {c}
          </div>
        ))}
      </div>
    </>
  );
}

function Field({ label, children, soft }: { label: string; children: ReactNode; soft?: boolean }) {
  return (
    <div className="mk-field">
      <span className="mk-label">{label}</span>
      <div className={`mk-input${soft ? ' soft' : ''}`}>{children}</div>
    </div>
  );
}

// What someone might really say. The "um"s and the first number are crossed out once it has been understood.
const sayParts: { t: string; f?: boolean }[] = [
  { t: 'Um, so, uh, ', f: true },
  { t: 'fifteen… no wait, ', f: true },
  { t: 'twelve boxes of beans, ' },
  { t: 'um, ', f: true },
  { t: 'best before March 2028, from the Smith family, and a bag of quinoa' },
];
// The same checklist the app shows. One is required, and only the ones that were mentioned get ticked.
const sayChecks: { t: string; req?: boolean; on: boolean }[] = [
  { t: 'What came in and how many', req: true, on: true },
  { t: 'Who gave it', on: true },
  { t: 'Best-before date', on: true },
  { t: 'How full the stock is', on: false },
  { t: 'Which shelf or spot', on: false },
  { t: 'Category of the new item', on: true },
];
const sayLen = sayParts.reduce((a, p) => a + p.t.length, 0);

/** A drawn shelf, for the photo scene. A scan line sweeps across, then each kind of item is outlined and named. */
function PhotoShot({ on }: { on: boolean }) {
  const can = (x: number, label: string, i: number) => (
    <g key={`${label}${i}`}>
      <rect x={x} y={78} width={26} height={40} rx={4} fill="#f3efe2" stroke="#cfc6aa" />
      <rect x={x} y={90} width={26} height={16} fill={label} />
    </g>
  );
  const tags = [
    { t: 'Canned beans', x: 14, y: 44, w: 92, i: 0 },
    { t: 'Canned soup', x: 152, y: 44, w: 86, i: 1 },
    { t: 'Pasta', x: 256, y: 38, w: 48, i: 2 },
  ];
  const boxes = [
    { x: 14, y: 68, w: 130, h: 56, i: 0 },
    { x: 152, y: 68, w: 100, h: 56, i: 1 },
    { x: 256, y: 62, w: 78, h: 62, i: 2 },
  ];
  return (
    <svg className={`mk-shot${on ? ' on' : ''}`} viewBox="0 28 340 104" role="img" aria-label="A shelf with cans of beans, cans of soup and boxes of pasta, each kind outlined">
      <defs>
        <linearGradient id="mk-scan" x1="0" x2="1">
          <stop offset="0" stopColor="#c98a2b" stopOpacity="0" />
          <stop offset="1" stopColor="#c98a2b" stopOpacity="0.55" />
        </linearGradient>
      </defs>
      <rect width="340" height="150" rx="14" fill="#efe9d6" />
      <rect x="0" y="118" width="340" height="10" fill="#c9b48a" />
      <rect x="0" y="128" width="340" height="22" fill="#b79f72" opacity="0.35" />
      {[22, 52, 82, 112].map((x, i) => can(x, '#a8442c', i))}
      {[160, 190, 220].map((x, i) => can(x, '#d9a13b', i))}
      {[262, 298].map((x) => (
        <g key={x}>
          <rect x={x} y={72} width={32} height={46} rx={3} fill="#e8c35a" stroke="#c9a23a" />
          <rect x={x + 6} y={82} width={20} height={14} rx={2} fill="#fbf3d6" />
        </g>
      ))}
      {boxes.map((b) => (
        <rect key={b.i} className="mk-box2" pathLength={1} x={b.x} y={b.y} width={b.w} height={b.h} rx={9} style={vars({ '--i': b.i })} />
      ))}
      {tags.map((g) => (
        <g key={g.i} className="mk-tag" style={vars({ '--i': g.i })}>
          <rect x={g.x} y={g.y} width={g.w} height={19} rx={9.5} fill="#1f3b2d" />
          <text x={g.x + g.w / 2} y={g.y + 13} textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#f4f1e4" fontFamily="Figtree, system-ui, sans-serif">
            {g.t}
          </text>
        </g>
      ))}
      <rect className="mk-scan" x="0" y="0" width="46" height="150" fill="url(#mk-scan)" />
    </svg>
  );
}

function MockVoice({ active }: { active: boolean }) {
  // Slow beats, like the other pictures: each scene tells its story, presses the button, and rests before the next one
  const { scene, pick } = useScenes(active, 2, 12500);
  const say = active && scene === 0;
  const photo = active && scene === 1;
  const typed = useTween(say ? sayLen : 0, 4200);
  const tidy = useAfter(say, 5000);
  const found = useAfter(say, 5900);
  const aboutSay = useAfter(say, 8100); // the button dips just before it is pressed
  const autoSay = useAfter(say, 8550);
  const seen = useAfter(photo, 600);
  const listed = useAfter(photo, 4200);
  const aboutPhoto = useAfter(photo, 7300);
  const autoPhoto = useAfter(photo, 7750);
  let left = Math.round(typed);
  const shown = sayParts
    .map((p) => {
      const t = p.t.slice(0, Math.max(0, left));
      left -= p.t.length;
      return { ...p, t };
    })
    .filter((p) => p.t !== '');
  const photoRows = [
    { n: 'Canned beans', q: 4, u: 'cans' },
    { n: 'Canned soup', q: 3, u: 'cans' },
    { n: 'Pasta', q: 2, u: 'boxes' },
  ];
  // Pressing the button ticks off what was understood, right on the same screen. Each scene keeps its own state.
  const [clicked, setClicked] = useState<[boolean, boolean]>([false, false]);
  useEffect(() => {
    if (active) return;
    const t = window.setTimeout(() => setClicked([false, false]), 700);
    return () => window.clearTimeout(t);
  }, [active]);
  const press = () => {
    pick(scene); // a click stops the scenes flipping on their own
    setClicked((a) => (scene === 0 ? [true, a[1]] : [a[0], true]));
  };
  // Pressed by the picture itself, or by a visitor
  const added: [boolean, boolean] = [clicked[0] || autoSay, clicked[1] || autoPhoto];
  const dipping = scene === 0 ? aboutSay : aboutPhoto;
  return (
    <div className="mk">
      <p className="mk-title">What came in?</p>
      <Gallery names={['Say it', 'Take a photo']} scene={scene} pick={pick} label="Ways to add a donation">
        {[
          <div key="s">
            <p className={`mk-live${found ? ' done' : ''}`}>
              <i className="mk-dot" aria-hidden="true" />
              {found ? 'Understood' : 'Listening'}
            </p>
            <div className={`mk-input mk-say${added[0] ? ' dim' : ''}`}>
              {shown.map((p, i) => (
                <span key={i} className={p.f && tidy ? 'mk-um off' : 'mk-um'}>
                  {p.t}
                </span>
              ))}
            </div>
            <div className="mk-chips" aria-hidden="true">
              {sayChecks.map((c, i) => (
                <span key={c.t} className={`${found && c.on ? 'on' : ''}${c.req ? ' req' : ''}`} style={vars({ '--i': i })}>
                  {found && c.on ? '✓ ' : ''}
                  {c.t}
                  {c.req ? ' *' : ''}
                </span>
              ))}
            </div>
            <ul className="mk-list">
              <li className={`mk-row slide${found ? ' go' : ''}`} style={vars({ '--i': 0 })}>
                <span className={`mk-tick${added[0] ? ' on' : ''}`} aria-hidden="true">
                  ✓
                </span>
                <div className="grow">
                  <b>Canned beans</b>
                  <small>From the Smith family · Best before Mar 31, 2028</small>
                </div>
                <div className="mk-qty">
                  12<small>cans</small>
                </div>
              </li>
              <li className={`mk-row slide${found ? ' go' : ''}`} style={vars({ '--i': 2 })}>
                <span className="mk-tick" aria-hidden="true">
                  ✓
                </span>
                <div className="grow">
                  <b>Quinoa</b>
                  <small>Not on your list · Category: Food</small>
                </div>
                <span className="mk-pill low">{added[0] ? 'Fill in next' : 'New item'}</span>
              </li>
            </ul>
          </div>,
          <div key="p">
            <div className="mk-chips" aria-hidden="true">
              <span>1 item</span>
              <span className="on">Everything</span>
            </div>
            <PhotoShot on={seen} />
            <ul className="mk-list mk-photolist">
              {photoRows.map((r, i) => (
                <li key={r.n} className={`mk-row slide${listed ? ' go' : ''}`} style={vars({ '--i': i })}>
                  <span className={`mk-tick${added[1] ? ' on' : ''}`} style={vars({ '--i': i })} aria-hidden="true">
                    ✓
                  </span>
                  <div className="grow">
                    <b>{r.n}</b>
                  </div>
                  <div className="mk-qty">
                    {r.q}
                    <small>{r.u}</small>
                  </div>
                </li>
              ))}
            </ul>
          </div>,
        ]}
      </Gallery>
      <div className="mk-foot">
        {added[scene] ? (
          <span className="mk-btn done">Added ✓</span>
        ) : (
          <>
            <button type="button" className={`mk-btn${dipping ? ' pressed' : ''}`} onClick={press}>
              Add to the donation
            </button>
            <span className="mk-sub">Nothing is added until you’ve looked</span>
          </>
        )}
      </div>
    </div>
  );
}

function MockReceive({ active }: { active: boolean }) {
  const { scene, pick } = useScenes(active, 3);
  const filled = useAfter(active && scene === 0, 450);
  const n = useTween(filled ? 24 : 0, 1100);
  return (
    <div className="mk">
      <p className="mk-title">Receive a donation</p>
      <Gallery names={['An item', 'A mixed bag', 'Who gave it']} scene={scene} pick={pick} label="Parts of the Receive screen">
        {[
          <div key="a">
            <Field label="Item">
              Canned beans <i>· Black</i>
            </Field>
            <div className="mk-field">
              <span className="mk-label">How many (cans)</span>
              <div className="mk-qtyrow">
                <span className="mk-step">{'−'}</span>
                <b className="mk-num">{Math.round(n)}</b>
                <span className="mk-step">+</span>
              </div>
            </div>
            <div className="mk-field">
              <span className="mk-label">How full is it?</span>
              <div className="mk-levels" aria-hidden="true">
                <span>Out</span>
                <span>Low</span>
                <span className="on">Okay</span>
                <span>Plenty</span>
              </div>
            </div>
            <div className="mk-cols">
              <Field label="Which shelf or spot" soft>
                Pantry, shelf 2
              </Field>
              <Field label="Lowest amount to keep" soft>
                20
              </Field>
            </div>
          </div>,
          <div key="b">
            <Field label="What's in it?">Winter clothes</Field>
            <div className="mk-cols">
              <Field label="How many">3</Field>
              <Field label="Counted in">bags</Field>
            </div>
            <div className="mk-cols">
              <Field label="Category">Clothing</Field>
              <Field label="Bag size (optional)" soft>
                Large
              </Field>
            </div>
            <div className="mk-cols">
              <Field label="Each weighs (optional)" soft>
                4 lb
              </Field>
              <Field label="Worth of one (CAD, optional)" soft>
                $15
              </Field>
            </div>
          </div>,
          <div key="c">
            <Field label="Donor (optional)">Maple Street Elementary</Field>
            <Field label="Part of a drive?">Winter Coat Drive</Field>
            <Field label="Is this something that was promised?" soft>
              Maple Street Elementary: Winter jackets
            </Field>
            <p className="mk-check">
              <span className="mk-box">{'✓'}</span> This completes the promise
            </p>
          </div>,
        ]}
      </Gallery>
      <div className="mk-foot">
        <span className="mk-btn">Save donation</span>
        <span className="mk-sub">2 lines in this donation</span>
      </div>
    </div>
  );
}

type Stock = { name: string; sub?: string; unit: string; n: number; low: number; step: number };
const giveStart: Stock[] = [
  { name: 'Black beans', unit: 'cans', n: 66, low: 30, step: 6 },
  { name: 'Pasta', unit: 'boxes', n: 108, low: 40, step: 12 },
  { name: 'Socks', sub: 'Adult', unit: 'pairs', n: 14, low: 10, step: 3 },
];

function GiveRow({ item, onGive, tapping }: { item: Stock; onGive: () => void; tapping?: boolean }) {
  const shown = useTween(item.n, 450);
  // Giving out more than was counted is allowed; the item is then marked as needing a recount.
  const pill = item.n < 0 ? { c: 'out', t: 'Recount' } : item.n === 0 ? { c: 'out', t: 'Out' } : item.n < item.low ? { c: 'low', t: 'Low' } : { c: 'ok', t: 'Counted' };
  return (
    <li className="mk-row">
      <div className="grow">
        <b>{item.name}</b>
        {item.sub && <span className="mute"> · {item.sub}</span>}
      </div>
      <span className={`mk-pill ${pill.c}`}>{pill.t}</span>
      <div className="mk-qty">
        {Math.max(0, Math.round(shown))}
        <small>{item.unit}</small>
      </div>
      <button className={`mk-act${tapping ? ' pressed' : ''}`} onClick={onGive}>
        Give out {item.step}
      </button>
    </li>
  );
}

// Taps for the picture to make on its own while it is showing: [row, when it is pressed, in ms]. A visitor's own tap stops them.
const giveTaps: [number, number][] = [
  [0, 1800],
  [1, 4200],
  [2, 6600],
  [2, 9000],
];
const giveCycle = 13500;

function MockGiveOut({ active }: { active: boolean }) {
  const [items, setItems] = useState(giveStart);
  const [note, setNote] = useState('');
  const [tap, setTap] = useState(-1);
  const [auto, setAuto] = useState(true);
  const [round, setRound] = useState(0);
  const latest = useRef(items);
  latest.current = items;

  // Back to the start soon after the picture leaves the screen
  useEffect(() => {
    if (active) return;
    const t = window.setTimeout(() => {
      setItems(giveStart);
      setNote('');
      setTap(-1);
      setAuto(true);
    }, 700);
    return () => window.clearTimeout(t);
  }, [active]);

  // The picture taps the buttons itself, then starts over
  useEffect(() => {
    if (!active || !auto || reducedMotion()) return;
    const ids: number[] = [];
    giveTaps.forEach(([row, at]) => {
      ids.push(window.setTimeout(() => setTap(row), at - 450));
      ids.push(
        window.setTimeout(() => {
          setTap(-1);
          give(row);
        }, at),
      );
    });
    ids.push(
      window.setTimeout(() => {
        setItems(giveStart);
        setNote('');
        setRound((r) => r + 1);
      }, giveCycle),
    );
    return () => ids.forEach((id) => window.clearTimeout(id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, auto, round]);

  const give = (i: number) => {
    const it = latest.current[i];
    if (!it) return;
    const short = it.step > it.n;
    setItems((list) => list.map((x, j) => (j === i ? { ...x, n: x.n - x.step } : x)));
    setNote(
      short
        ? `Given out: ${it.step} ${it.unit} of ${it.name.toLowerCase()}. Only ${Math.max(0, it.n)} were counted, so it's marked for a recount.`
        : `Given out: ${it.step} ${it.unit} of ${it.name.toLowerCase()}. Saved to the History.`,
    );
  };
  return (
    <div className="mk">
      <p className="mk-title">Give out</p>
      <ul className="mk-list">
        {items.map((it, i) => (
          <GiveRow
            key={it.name}
            item={it}
            tapping={tap === i}
            onGive={() => {
              setAuto(false);
              give(i);
            }}
          />
        ))}
      </ul>
      <p className="mk-note" role="status">
        {note || 'The count drops the moment you tap.'}
      </p>
    </div>
  );
}

function Stat({ to, label, tone, active, prefix = '' }: { to: number; label: string; tone: string; active: boolean; prefix?: string }) {
  const v = useTween(active ? to : 0, 1100);
  return (
    <div className={`mk-stat ${tone}`}>
      <b>
        {prefix}
        {Math.round(v).toLocaleString('en-CA')}
      </b>
      <span>{label}</span>
    </div>
  );
}

function MockHome({ active }: { active: boolean }) {
  const rows = [
    { n: 'Winter coats', s: 'Kids', t: '6 pieces left, goal 8' },
    { n: 'Deodorant', s: '', t: '8 pieces left, goal 10' },
    { n: 'Canned tomatoes', s: '', t: '16 cans left, goal 40' },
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
  { name: 'Blankets', place: 'Southwood', n: 22, unit: 'pieces' },
  { name: 'Shampoo', place: 'Main site', n: 66, unit: 'bottles' },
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
        <p className="mk-title">Winter Coat Drive</p>
        <span className="mk-pill ok">Open</span>
      </div>
      <div className="mk-bar">
        <i style={{ width: `${pct}%` }} />
      </div>
      <p className="mk-barlabel">
        <b>{Math.round(pct * 5)}</b> of 500 coats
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

const given = [
  { n: 'Canned soup', q: '43 cans', w: 100 },
  { n: 'Rice', q: '31 kg', w: 72 },
  { n: 'Pasta', q: '24 boxes', w: 56 },
  { n: 'Hats and mittens', q: '17 pieces', w: 40 },
  { n: 'Shampoo', q: '12 bottles', w: 28 },
];

// Heights (0 is the top, 100 the bottom) of the "on hand" line at seven moments, drawn across the full width.
const handOne = [78, 70, 74, 52, 56, 34, 22];
// One line per category, in the same colours the app uses (green and blue are kept for received and given out).
const handCats = [
  { n: 'Food', c: '#c0503a', y: [70, 66, 68, 54, 56, 44, 38] },
  { n: 'Clothing', c: '#8a5fb0', y: [84, 82, 76, 74, 66, 62, 56] },
  { n: 'Hygiene', c: '#b7791f', y: [56, 50, 58, 42, 40, 30, 20] },
  { n: 'Household', c: '#c75c9d', y: [92, 88, 90, 82, 84, 76, 72] },
  { n: 'School supplies', c: '#00897b', y: [76, 74, 80, 68, 70, 60, 58] },
];
// Estimated worth received, month by month and split by category (staff only). It adds up to the $1,160 in the totals.
const worthCats = [
  { n: 'Food', c: '#c0503a' },
  { n: 'Clothing', c: '#8a5fb0' },
  { n: 'Hygiene', c: '#b7791f' },
  { n: 'Household', c: '#c75c9d' },
];
const worthMonths = [
  { l: 'Jun', p: [50, 0, 30, 0] },
  { l: 'Jul', p: [70, 40, 0, 30] },
  { l: 'Aug', p: [60, 0, 30, 30] },
  { l: 'Sep', p: [90, 80, 40, 0] },
  { l: 'Oct', p: [120, 160, 50, 50] },
  { l: 'Nov', p: [90, 90, 30, 20] },
];
const worthMax = 380;
const linePath = (ys: number[]) => ys.map((y, i) => `${i === 0 ? 'M' : 'L'}${Math.round((i * 480) / (ys.length - 1))} ${Math.round(y * 1.2)}`).join(' ');

function MockHistory({ active }: { active: boolean }) {
  const [cat, setCat] = useState(false);
  const { scene, pick } = useScenes(active, 6, 5400);
  const on = (i: number) => active && scene === i;
  // "On hand" shows both ways of drawing it: one line first, then by category
  const onHand = on(1);
  useEffect(() => {
    const t = window.setTimeout(() => setCat(onHand), onHand ? 2600 : 600);
    return () => window.clearTimeout(t);
  }, [onHand]);
  const grown = useAfter(on(2), 250);
  const drawn = useAfter(on(1), 250);
  const worthGrown = useAfter(on(3), 250);
  const ranked = useAfter(on(4), 250);
  return (
    <div className="mk">
      <p className="mk-title">History</p>
      <Gallery names={['Totals', 'On hand', 'In and out', 'Worth', 'Most given out', 'Log']} scene={scene} pick={pick} label="Parts of the History screen">
        {[
          <div key="t" className="mk-stats">
            <Stat to={9} label="donations received" tone="" active={on(0)} />
            <Stat to={11} label="give-outs to people" tone="" active={on(0)} />
            <Stat to={68} label="items counted or imported" tone="" active={on(0)} />
            <Stat to={1160} prefix="$" label="estimated worth, staff only" tone="" active={on(0)} />
          </div>,
          <div key="h">
            <div className="mk-chips" role="group" aria-label="How to draw what's on hand">
              <button className={cat ? '' : 'on'} aria-pressed={!cat} onClick={() => setCat(false)}>
                One line
              </button>
              <button className={cat ? 'on' : ''} aria-pressed={cat} onClick={() => setCat(true)}>
                By category
              </button>
            </div>
            {cat ? (
              <p className="mk-legend">
                {handCats.map((c) => (
                  <span key={c.n} style={vars({ '--c': c.c })}>
                    {c.n}
                  </span>
                ))}
              </p>
            ) : (
              <p className="mk-barlabel">
                Now: <b>1,185</b> on hand
              </p>
            )}
            <svg key={cat ? 'cat' : 'one'} className={`mk-line${drawn ? ' on' : ''}`} viewBox="0 0 480 120" preserveAspectRatio="none" aria-hidden="true">
              {cat ? (
                handCats.map((c, i) => <path key={c.n} className="stroke" pathLength={1} d={linePath(c.y)} style={vars({ '--c': c.c, '--i': i })} />)
              ) : (
                <>
                  <path className="area" d={`${linePath(handOne)} L480 120 L0 120Z`} />
                  <path className="stroke" pathLength={1} d={linePath(handOne)} style={vars({ '--c': '#b7791f', '--i': 0 })} />
                </>
              )}
            </svg>
            <div className="mk-axis" aria-hidden="true">
              <span>Oct 26</span>
              <span>Nov 2</span>
              <span>Nov 9</span>
              <span>Now</span>
            </div>
          </div>,
          <div key="f">
            <div className={`mk-chart${grown ? ' on' : ''}`} aria-hidden="true">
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
            <p className="mk-sub">Whole period: 185 received, 94 given out</p>
          </div>,
          <div key="w">
            <div className="mk-trio" aria-hidden="true">
              <div>
                <b>$1,160</b>
                <span>in total</span>
              </div>
              <div>
                <b>$193</b>
                <span>a month, on average</span>
              </div>
              <div>
                <b>62%</b>
                <span>of items have a worth noted</span>
              </div>
            </div>
            <div className={`mk-wchart${worthGrown ? ' on' : ''}`} aria-hidden="true">
              {worthMonths.map((m, i) => (
                <div key={m.l} className="mk-wcol">
                  <div className="mk-wstack">
                    <div className="mk-wbar" style={vars({ '--i': i, '--t': Math.round((m.p.reduce((a, b) => a + b, 0) / worthMax) * 100) })}>
                      {m.p.map((v, k) => (v > 0 ? <i key={k} style={{ flexGrow: v, background: worthCats[k]?.c }} /> : null))}
                    </div>
                  </div>
                  <span>{m.l}</span>
                </div>
              ))}
            </div>
            <p className="mk-legend">
              {worthCats.map((c) => (
                <span key={c.n} style={vars({ '--c': c.c })}>
                  {c.n}
                </span>
              ))}
            </p>
            <p className="mk-sub">Estimated worth received, staff only</p>
          </div>,
          <ul key="g" className={`mk-rank${ranked ? ' on' : ''}`} aria-hidden="true">
            {given.map((g, i) => (
              <li key={g.n} style={vars({ '--i': i, '--w': g.w })}>
                <span className="r-name">{g.n}</span>
                <span className="r-bar">
                  <i />
                </span>
                <b>{g.q}</b>
              </li>
            ))}
          </ul>,
          <div key="l">
            <div className="mk-chips" aria-hidden="true">
              <span className="on">All</span>
              <span>Received</span>
              <span>Gave out</span>
              <span>Counted</span>
              <span>Moved</span>
            </div>
            <ul className="mk-list tight" aria-hidden="true">
              <li className="mk-row">
                <b className="mk-delta in">+24</b>
                <span className="grow">Canned beans</span>
                <span className="mk-pill ok">In</span>
              </li>
              <li className="mk-row">
                <b className="mk-delta out">{'−'}6</b>
                <span className="grow">Canned beans</span>
                <span className="mk-pill info">Out</span>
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
          </div>,
        ]}
      </Gallery>
    </div>
  );
}

function MockTeam({ active }: { active: boolean }) {
  const on = useAfter(active, 400);
  const people = [
    { i: 'A', r: 'Admin', t: 'Everything, including settings and the team.' },
    { i: 'S', r: 'Staff', t: 'Add items and drives, see donor contact details, and correct entries.' },
    { i: 'V', r: 'Volunteer', t: 'Receive, give out, move and count. No donor contact details.' },
    { i: 'T', r: 'Shared tablet', t: 'Receive, give out, move and count. No donor details or settings.' },
  ];
  return (
    <div className="mk" aria-hidden="true">
      <p className="mk-title">What each role can do</p>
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
        {'7f3a-92c4-1be8'.split('').map((d, i) => (
          <i key={i} className={d === '-' ? 'dash' : ''} style={vars({ '--i': i })}>
            {d === '-' ? '' : d}
          </i>
        ))}
      </div>
      <p className="mk-sub">Works once and expires in 24 hours. Switch the tablet off anytime.</p>
    </div>
  );
}

/* ---------- the tour ---------- */

/** `lead` is the highlighted start of the sentence and `rest` finishes it. */
type Panel = { id: string; tab: string; lead: string; rest: string; mock: (active: boolean) => ReactNode; fresh?: boolean };

const panels: Panel[] = [
  {
    id: 'voice',
    tab: 'Voice & photo',
    fresh: true,
    lead: 'Too lazy to type?',
    rest: ' No problem, say it or snap it instead.',
    mock: (a) => <MockVoice active={a} />,
  },
  {
    id: 'receive',
    tab: 'Receive',
    lead: 'Record every donation',
    rest: ', item by item or as a mixed bag, with how full it is, where it went and who gave it.',
    mock: (a) => <MockReceive active={a} />,
  },
  {
    id: 'give',
    tab: 'Give out',
    lead: 'Give supplies out in one tap',
    rest: ' and the count updates instantly.',
    mock: (a) => <MockGiveOut active={a} />,
  },
  {
    id: 'low',
    tab: 'Low stock',
    lead: "See what's running low",
    rest: ' before a shelf goes empty.',
    mock: (a) => <MockHome active={a} />,
  },
  {
    id: 'find',
    tab: 'Find',
    lead: 'Find anything fast',
    rest: ' by searching every shelf, room and site at once.',
    mock: (a) => <MockFind active={a} />,
  },
  {
    id: 'drives',
    tab: 'Drives',
    lead: 'Run drives',
    rest: ", track what people promise, and see who's due a thank-you.",
    mock: (a) => <MockDrive active={a} />,
  },
  {
    id: 'history',
    tab: 'History',
    lead: 'Keep a record you can trust',
    rest: ', with every change saved and totals, charts and a full log to review.',
    mock: (a) => <MockHistory active={a} />,
  },
  {
    id: 'team',
    tab: 'Team',
    lead: 'Add your team by email',
    rest: ', choose what each person can do, and set up shared tablets with a one-time code.',
    mock: (a) => <MockTeam active={a} />,
  },
];

const NAV = 64; // height of the sticky menu
const STEP = 62; // how far to scroll (in screen heights, %) for each panel

/**
 * The feature tour. On a computer it stays in place and the panels glide past from left to right. One flick of the
 * wheel (or a key press) moves exactly one feature, and a hard flick cannot skip any. On a phone, a touch screen, or when
 * the device asks for less motion, it is a row you swipe through. Either way it can be skipped.
 */
export function Tour({ onSkip }: { onSkip: () => void }) {
  const pinned = useMediaQuery('(min-width: 900px) and (min-height: 680px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
  const sec = useRef<HTMLElement>(null);
  const pin = useRef<HTMLDivElement>(null);
  const view = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const goPinned = useRef<(i: number) => void>(() => undefined);
  const [active, setActive] = useState(0);
  // The pictures only start playing once the tour is really on screen, so the first one isn't already done when you get there.
  const [onScreen, setOnScreen] = useState(false);
  useEffect(() => {
    const el = pin.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setOnScreen(true);
      return;
    }
    const io = new IntersectionObserver(([e]) => setOnScreen(e.isIntersecting), { threshold: 0.6 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const n = panels.length;

  const go =(i: number) => {
    const k = Math.max(0, Math.min(n - 1, i));
    if (pinned) {
      goPinned.current(k);
    } else {
      const tr = track.current;
      if (tr) tr.scrollTo({ left: k * tr.clientWidth, behavior: reducedMotion() ? 'auto' : 'smooth' });
    }
  };

  // Pinned: the page scroll moves the panels sideways, and wheel / keys step one panel at a time.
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

    // Where the tour is in the page, measured now and again whenever the page changes size, so that scrolling and the
    // wheel never have to measure anything (measuring in the middle of a scroll makes the browser lay the page out again).
    let top0 = 0;
    let height0 = 0;
    let pinH = 0;
    let viewW = 0;
    let vh = window.innerHeight;
    const measure = () => {
      top0 = s.getBoundingClientRect().top + window.scrollY;
      height0 = s.offsetHeight;
      pinH = p.clientHeight;
      viewW = v.clientWidth;
      vh = window.innerHeight;
    };
    measure();
    const span = () => Math.max(1, height0 - pinH);
    const relTop = () => top0 - window.scrollY;
    const progress = () => Math.min(1, Math.max(0, (NAV - relTop()) / span()));
    const scrollFor = (i: number) => top0 - NAV + (i / (n - 1)) * span();
    const current = () => Math.round(progress() * (n - 1));
    // True while the tour is fixed in place on screen.
    const inZone = () => {
      const t = relTop();
      return t <= NAV + 1 && t + height0 >= vh - 1;
    };

    const update = () => {
      raf = 0;
      const f = progress() * (n - 1);
      tr.style.transform = `translate3d(${-Math.round(f * viewW)}px, 0, 0)`;
      els.forEach((el, i) => {
        const d = f - i;
        el.style.setProperty('--cx', `${Math.round(d * 80)}px`);
        el.style.setProperty('--mx', `${Math.round(d * -50)}px`);
        el.style.setProperty('--o', Math.max(0, 1 - Math.abs(d) * 1.25).toFixed(2));
      });
      const a = Math.round(f);
      if (a !== last) {
        last = a;
        setActive(a);
      }
    };

    // Glide to a panel. Longer trips take a little longer. Further wheel movement is ignored until it is over.
    let locked = false;
    let lockTimer = 0;
    let acc = 0;
    const unlockSoon = () => {
      window.clearTimeout(lockTimer);
      lockTimer = window.setTimeout(() => {
        if (isGliding()) {
          unlockSoon();
          return;
        }
        locked = false;
        acc = 0;
      }, 90);
    };
    const to = (k: number) => {
      const trip = Math.abs(k - current());
      locked = true;
      smoothScrollTo(scrollFor(k), { ms: Math.min(1100, 520 + (trip - 1) * 150), firm: true });
      unlockSoon();
    };
    goPinned.current = to;
    // From the last feature, one flick glides on to the start of the next section, so the page never just jumps.
    // This one uses the browser's own smooth scroll, which stays smooth even when the page is busy.
    const toNext = () => {
      // Lands with the letter's card near the top of the screen, so most of it can be read without scrolling again.
      const next = document.querySelector('#why .letter-wrap') ?? document.getElementById('why');
      if (!next) return;
      locked = true;
      smoothScrollTo(next.getBoundingClientRect().top + window.scrollY - NAV - 12, { firm: true, native: true });
      unlockSoon();
    };

    // Arriving: a scroll that would carry the page into the tour (from above or from below) lands on the first (or last)
    // feature instead, and the movement still coming in for a moment after is absorbed, so a hard flick cannot fly through
    // the features. It only acts on the wheel, once, and the hold ends by itself, so going back is not held up.
    let resistUntil = 0;
    let resistEnd = 0;
    const land = (k: number, now: number) => {
      locked = true;
      smoothScrollTo(scrollFor(k), { ms: 340, firm: true });
      unlockSoon();
      resistUntil = now + 420;
      resistEnd = now + 720;
    };

    // Wheel: a gesture inside the tour moves one panel.
    let lastWheel = 0;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY) || dialogOpen()) return;
      const now = performance.now();
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * window.innerHeight : e.deltaY;
      if (now < resistUntil) {
        if (e.cancelable) e.preventDefault();
        resistUntil = Math.min(resistEnd, Math.max(resistUntil, now + 110));
        lastWheel = now;
        return;
      }
      if (locked) {
        if (e.cancelable) e.preventDefault();
        unlockSoon();
        lastWheel = now;
        return;
      }
      if (isGliding()) return;
      const rel = relTop();
      if (dy > 0 && rel > NAV + 1 && rel - NAV - dy <= 0) {
        // Coming from above and about to go past the first feature.
        if (e.cancelable) e.preventDefault();
        land(0, now);
        return;
      }
      if (dy < 0 && rel + height0 < vh - 1 && rel + height0 - dy >= vh) {
        // Coming from below and about to go past the last feature.
        if (e.cancelable) e.preventDefault();
        land(n - 1, now);
        return;
      }
      if (!inZone()) return;
      if (now - lastWheel > 160) acc = 0;
      lastWheel = now;
      const a = current();
      if (dy < 0 && a <= 0) return; // at the first feature, scrolling up: let the page carry on
      if (e.cancelable) e.preventDefault();
      acc += dy;
      if (Math.abs(acc) < 8) return;
      if (a >= n - 1 && acc > 0) toNext();
      else to(a + (acc > 0 ? 1 : -1));
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || !inZone() || dialogOpen()) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest('input, textarea, select, [contenteditable="true"]')) return;
      const down = e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === 'ArrowRight' || (e.key === ' ' && !e.shiftKey);
      const up = e.key === 'ArrowUp' || e.key === 'PageUp' || e.key === 'ArrowLeft' || (e.key === ' ' && e.shiftKey);
      if (!down && !up) return;
      if (e.key === ' ' && t?.closest('button, a')) return;
      const a = current();
      if (up && a <= 0) return;
      e.preventDefault();
      if (locked) return;
      if (down && a >= n - 1) toNext();
      else to(a + (down ? 1 : -1));
    };

    // When scrolling stops between two panels (a dragged scroll bar, for example), settle on the nearest one.
    const settle = () => {
      if (isGliding() || locked) return;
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

    // The wheel listener that can cancel scrolling is only on while the tour is on, or close to, the screen.
    const gate = gatedWheel(() => {
      if (performance.now() < resistUntil || locked) return true;
      const t = relTop();
      return t < vh * 1.8 && t + height0 > -vh * 0.8;
    }, onWheel);
    const remeasure = () => {
      measure();
      gate.sync();
      onScroll();
    };
    const ro = new ResizeObserver(remeasure);
    ro.observe(document.body);
    ro.observe(s);
    void document.fonts?.ready.then(remeasure);

    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', remeasure);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', remeasure);
      window.removeEventListener('keydown', onKey);
      gate.destroy();
      ro.disconnect();
      window.clearTimeout(idle);
      window.clearTimeout(lockTimer);
      cancelAnimationFrame(raf);
      goPinned.current = () => undefined;
      tr.style.transform = '';
      els.forEach((el) => {
        el.style.removeProperty('--cx');
        el.style.removeProperty('--mx');
        el.style.removeProperty('--o');
      });
    };
  }, [pinned, n]);

  // Swipe mode: the row's own scroll position says which panel is showing.
  useEffect(() => {
    if (pinned) return;
    const tr = track.current;
    if (!tr) return;
    const onScroll = () => {
      const a = Math.round(tr.scrollLeft / Math.max(1, tr.clientWidth));
      setActive(Math.max(0, Math.min(n - 1, a)));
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
            <button className="tour-skip" onClick={onSkip}>
              Skip the tour
            </button>
          </div>
        </div>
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
                    <h3>
                      <span className="mark">{p.lead}</span>
                      {p.rest}
                    </h3>
                    {p.fresh && (
                      <p className="tour-psst">
                        psst, this is our newest feature!
                        <svg viewBox="0 0 46 22" width="46" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M2 4c10 12 24 15 40 9M36 7l6 6-8 3" />
                        </svg>
                      </p>
                    )}
                  </div>
                  <div className="tour-mock">{p.mock(i === active && onScreen)}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
