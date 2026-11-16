import '../landing.css';
import { Logo } from '../components/Logo';
import { siteStats } from '../lib/siteStats';

const features = [
  {
    title: 'Receive and give out',
    body: 'Record a donation coming in or a family going home with supplies in a few taps. Each entry says who, what and where.',
  },
  {
    title: 'Know what is running low',
    body: 'The home screen shows what looks fine, what is running low and what needs a recount, so nothing runs out unnoticed.',
  },
  {
    title: 'A history that cannot be changed',
    body: 'Nothing is ever deleted or edited. A mistake is undone with a new entry, so the record always adds up and can be trusted.',
  },
  {
    title: 'Shared tablets, no passwords',
    body: 'Staff sign in with a code sent to their email. A front-desk tablet can be set up once with a short code for volunteers.',
  },
  {
    title: 'Needs, drives and supporters',
    body: 'Post what you need, plan a donation drive, track who pledged what, and keep follow-ups so supporters are thanked.',
  },
  {
    title: 'Made for small teams',
    body: 'Works on a phone or a laptop. Admins, staff and volunteers each see only what they need.',
  },
];

export function Landing({ onSignIn }: { onSignIn: () => void }) {
  const s = siteStats;
  return (
    <div className="landing">
      <a className="skip-link" href="#top">
        Skip to content
      </a>
      <header className="land-bar">
        <div className="land-wrap land-bar-in">
          <span className="land-brand">
            <Logo size={34} />
            <b>Squirrels &amp; Seeds</b>
          </span>
          <nav aria-label="Page sections" className="land-links">
            <a href="#what">What it does</a>
            <a href="#numbers">By the numbers</a>
            <a href="#about">About</a>
            <a href="/?demo">Live demo</a>
          </nav>
          <button className="btn land-signin" onClick={onSignIn}>
            Sign in
          </button>
        </div>
      </header>

      <main id="top">
        <section className="land-hero">
          <div className="land-wrap">
            <p className="land-eyebrow">For food banks and community nonprofits</p>
            <h1>Know what you have, what went out and what is running low.</h1>
            <p className="land-lead">
              Squirrels &amp; Seeds is a simple inventory tool for small nonprofits. It replaces the spreadsheet and the
              paper tally sheet with something that works on a phone and does not need training.
            </p>
            <div className="land-cta">
              <button className="btn seed" onClick={onSignIn}>
                Sign in or sign up
              </button>
              <a className="btn alt" href="/?demo">
                Try the live demo
              </a>
            </div>
            <p className="land-note">No password. We email you a code. The demo needs no sign-in and nothing you do in it is saved.</p>
          </div>
        </section>

        <section id="what" className="land-section" aria-labelledby="what-h">
          <div className="land-wrap">
            <h2 id="what-h">What it does</h2>
            <ul className="land-cards">
              {features.map((f) => (
                <li key={f.title} className="card">
                  <h3>{f.title}</h3>
                  <p>{f.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="numbers" className="land-section alt" aria-labelledby="numbers-h">
          <div className="land-wrap">
            <h2 id="numbers-h">By the numbers</h2>
            <p className="land-sub">
              Squirrels &amp; Seeds is new, so these are honest numbers about how it is built and how far it has got, as of{' '}
              {s.asOf}.
            </p>
            <ul className="land-stats">
              <li className="card stat">
                <b>
                  {s.loadTest.stockBefore} <span aria-label="down to">→</span> {s.loadTest.stockAfter}
                </b>
                <span>Time to load the full stock list on a test with {s.loadTest.extraRecords} extra records, before and after tuning.</span>
              </li>
              <li className="card stat">
                <b>
                  {s.loadTest.chartBefore} <span aria-label="down to">→</span> {s.loadTest.chartAfter}
                </b>
                <span>Time to build the history charts on the same data.</span>
              </li>
              <li className="card stat">
                <b>{s.nonprofitsSetUp}</b>
                <span>Local nonprofits with an organization set up to try it, using example stock while they decide.</span>
              </li>
              <li className="card stat">
                <b>0</b>
                <span>Passwords to remember. Sign-in is a code sent to your email.</span>
              </li>
            </ul>
          </div>
        </section>

        <section id="about" className="land-section" aria-labelledby="about-h">
          <div className="land-wrap land-about">
            <h2 id="about-h">About</h2>
            <p>
              Squirrels &amp; Seeds is built by Laia Lehmann. It started from conversations with small nonprofits in
              Kitchener-Waterloo who were counting donations on paper and in spreadsheets, and wanted something simpler
              than the software made for large warehouses.
            </p>
            <p>
              It is a working app, not a mock-up: a React and TypeScript front end on a Postgres database with row-level
              security, so each organization only ever sees its own records.
            </p>
            <div className="land-cta">
              <button className="btn" onClick={onSignIn}>
                Sign in or sign up
              </button>
              <a className="btn alt" href="/?demo">
                Try the live demo
              </a>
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
