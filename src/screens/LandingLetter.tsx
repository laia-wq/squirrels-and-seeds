import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { contact } from '../lib/contact';
import { sendInquiry } from '../lib/inquiry';
import { usePetLook } from '../lib/motion';
import { useCardVine } from '../lib/vine';
import { Mascot } from './Mascot';

const vars = (o: Record<string, string | number>) => o as CSSProperties;

/** "Why use this?", written as a short letter to a nonprofit. A squirrel sits on its edge, and a vine grows out from behind it. */
export function Why() {
  const area = useRef<HTMLElement>(null);
  const card = useRef<HTMLElement>(null);
  const leaves = useRef<HTMLCanvasElement>(null);
  const pet = useRef<SVGSVGElement>(null);
  useCardVine(area, card, leaves);
  usePetLook(pet);
  return (
    <section id="why" className="why" aria-labelledby="why-h" ref={area}>
      <canvas className="wind" ref={leaves} aria-hidden="true" />
      <div className="land-wrap why-wrap">
        <div className="letter-wrap" data-reveal="fade">
          <Mascot ref={pet} className="letter-pet" />
          <article className="letter" ref={card}>
            <h2 id="why-h">But why use this tool?</h2>
            <p>
              You may already have a system that works, or track only a little, so a new tool can sound like{' '}
              <span className="mark">extra work</span>.
            </p>
            <p>
              I made this as simple as I could. Track as much or as little as you want, and{' '}
              <span className="mark">disable any feature</span> you don&apos;t need.
            </p>
            <p>
              Getting started can feel like the hard part, so I&apos;ll <span className="mark">set up your records with you</span>. You
              won&apos;t start from scratch.
            </p>
            <p>
              It also <span className="mark">saves time</span>: a few seconds of tracking now spares you hours of digging and guessing
              later.
            </p>
            <p>
              And over time, your records become <span className="mark">something you can learn from</span>. You&apos;ll see what people
              need most and when you run low, which drives made the biggest difference, and who keeps showing up for you. That helps you
              plan ahead, ask donors for exactly what you need, and show funders what you&apos;ve done instead of asking them to take your
              word for it.
            </p>
            <p className="letter-end">
              The biggest impact will always be what you bring to the people you serve. We&apos;re just here to make that work easier.
            </p>
          </article>
        </div>
      </div>
    </section>
  );
}

type Status = 'idle' | 'sending' | 'sent' | 'error';

/** The form: a few things I need, and the rest optional, so I can get back to them and walk them through it. */
function InquiryForm({ idPrefix = 'inq', onSent }: { idPrefix?: string; onSent?: () => void }) {
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState('');

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (status === 'sending') return;
    const fd = new FormData(e.currentTarget);
    const get = (k: string) => String(fd.get(k) ?? '').trim();
    setStatus('sending');
    setError('');
    try {
      await sendInquiry({
        name: get('name'),
        organization: get('organization'),
        email: get('email'),
        phone: get('phone'),
        what: get('what'),
        track: get('track'),
        questions: get('questions'),
        time: get('time'),
        website: get('website'),
      });
      setStatus('sent');
      onSent?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
      setStatus('error');
    }
  };

  if (status === 'sent') {
    return (
      <div className="inq inq-done" role="status">
        <h3>Thank you!</h3>
        <p>I got your message and I&apos;ll get back to you soon. I look forward to talking with you.</p>
      </div>
    );
  }

  return (
    <form className="inq" onSubmit={onSubmit}>
      <div className="inq-row">
        <label>
          <span>
            Your name <b aria-hidden="true">*</b>
          </span>
          <input id={`${idPrefix}-name`} name="name" required maxLength={120} autoComplete="name" />
        </label>
        <label>
          <span>
            Organization <b aria-hidden="true">*</b>
          </span>
          <input name="organization" required maxLength={160} autoComplete="organization" />
        </label>
      </div>
      <div className="inq-row">
        <label>
          <span>
            Email <b aria-hidden="true">*</b>
          </span>
          <input type="email" name="email" required maxLength={200} autoComplete="email" pattern="[^@\s]+@[^@\s]+\.[^@\s]+" title="An email address like name@example.org" />
        </label>
        <label>
          <span>
            Phone <i>optional</i>
          </span>
          <input type="tel" name="phone" maxLength={40} autoComplete="tel" />
        </label>
      </div>
      <label>
        <span>
          What does your organization do? <i>optional</i>
        </span>
        <textarea name="what" rows={2} maxLength={2000} />
      </label>
      <label>
        <span>
          How do you track donations today? <i>optional</i>
        </span>
        <textarea name="track" rows={2} maxLength={2000} placeholder="A spreadsheet, paper, nothing yet..." />
      </label>
      <label>
        <span>
          Questions, or anything else I should know <i>optional</i>
        </span>
        <textarea name="questions" rows={3} maxLength={3000} />
      </label>
      <label>
        <span>
          Best time to talk <i>optional</i>
        </span>
        <input name="time" maxLength={200} placeholder="For example, weekday mornings" />
      </label>
      {/* A trap for bots: people never see this field, so anything typed here means the sender is not a person. */}
      <div className="inq-hp" aria-hidden="true">
        <label>
          Website
          <input name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      <div className="inq-foot">
        <button className="btn seed big" type="submit" disabled={status === 'sending'}>
          {status === 'sending' ? 'Sending...' : 'Send'}
        </button>
        <p>I only use this to get back to you. Please omit donor and client details.</p>
      </div>
      {status === 'error' && (
        <p className="inq-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

/** The form in a pop-up, so it can be opened from the menu, the first screen and the orange screen. */
export function TalkDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  // Once the message is sent, only the thank-you is shown (the heading and intro would just repeat it).
  const [sent, setSent] = useState(false);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      // Put the cursor in the first field, not on the Close button.
      d.querySelector<HTMLInputElement>('input[name="name"]')?.focus();
    }
    if (!open && d.open) d.close();
    if (!open) setSent(false);
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="talk"
      {...(sent ? { 'aria-label': 'Message sent' } : { 'aria-labelledby': 'talk-h' })}
      onClose={onClose}
      onClick={(e) => {
        // A click on the dimmed area outside the card closes it.
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="talk-card">
        <button type="button" className="talk-x" onClick={onClose}>
          Close
        </button>
        {!sent && (
          <>
            <h2 id="talk-h">Talk to me</h2>
            <p>Tell me about your organization and I&apos;ll get back to you.</p>
          </>
        )}
        {open && <InquiryForm idPrefix="inq-talk" onSent={() => setSent(true)} />}
      </div>
    </dialog>
  );
}

/** Puts text on the clipboard (with a fallback for browsers that do not allow the modern way). */
async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
    } finally {
      ta.remove();
    }
  }
}

/** One line in the contact list. A line with `copy` copies its text when clicked (it looks the same and goes nowhere); the others are links. */
function Row({ label, value, href, external, more, copy }: { label: string; value: string; href?: string; external?: boolean; more?: boolean; copy?: boolean }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  if (copy) {
    const onCopy = async () => {
      await copyText(value);
      setCopied(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1600);
    };
    return (
      <li>
        <button type="button" className="reach-row" onClick={onCopy} aria-label={`Copy ${label.toLowerCase()}: ${value}`}>
          <span>{label}</span>
          <b>{copied ? 'Copied' : value}</b>
        </button>
        <span className="sr-only" role="status">
          {copied ? `${label} copied` : ''}
        </span>
      </li>
    );
  }
  return (
    <li>
      <a className={`reach-row${more ? ' more' : ''}`} href={href} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
        <span>{label}</span>
        <b>{value}</b>
      </a>
    </li>
  );
}

/** The message below the orange screen: the form for nonprofits who want to talk first, and other ways to reach Laia. */
export function Reach() {
  return (
    <section id="contact" className="reach" aria-labelledby="reach-h">
      <div className="land-wrap reach-grid">
        <div className="reach-intro" data-reveal="left">
          <h2 id="reach-h">Contact me directly, I love questions.</h2>
          <ul className="reach-rows">
            <Row label="Email" value={contact.email} copy />
            <Row label="Phone" value={contact.phone} copy />
            <Row label="LinkedIn" value="Laia Lehmann" href={contact.linkedin} external />
            <Row label="See what else I've made" value={contact.siteLabel} href={contact.site} external more />
          </ul>
        </div>
        <div className="reach-form" data-reveal="right" style={vars({ '--d': '150ms' })}>
          <InquiryForm />
        </div>
      </div>
    </section>
  );
}
