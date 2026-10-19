import { FormEvent, useState } from 'react';
import { createOrganization } from '../lib/org';
import { rpc, friendlyError } from '../lib/post';
import { capabilitiesFor, defaultModeFor, goals, homeCardsFor, templates } from '../lib/presets';
import { modeLabels } from '../lib/stock';
import type { Mode } from '../lib/types';
import { en } from '../i18n/en';
import { Logo } from './Logo';

// Three short steps: name, what you want to do, and a few starter categories.
// Nothing here is permanent; Settings can change all of it later.
export function Onboarding({ onCreated }: { onCreated: () => void }) {
  const [step, setStep] = useState(1);
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<string[]>(['count', 'give']);
  const [chosenTemplates, setChosenTemplates] = useState<string[]>([]);
  const [mode, setMode] = useState<Mode | null>(null);
  const [place, setPlace] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const effectiveMode = mode ?? defaultModeFor(picked);
  // Anyone who will keep stock needs somewhere to keep it.
  const needsPlace = capabilitiesFor(picked).includes('stock');
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  async function finish(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const orgId = await createOrganization(name.trim());
      const gives = picked.includes('give');
      await rpc('apply_setup', {
        org: orgId,
        settings: {
          capabilities: capabilitiesFor(picked),
          home_cards: homeCardsFor(picked),
          // wording only matters when the organization hands things out
          ...(gives ? {} : { recipient_noun: '' }),
        },
        categories: templates
          .filter((t) => chosenTemplates.includes(t.id))
          .map((t) => ({ name: t.name, default_mode: effectiveMode, default_unit: t.unit, attribute_names: t.attributes })),
        first_location: place.trim() || null,
      });
      onCreated();
    } catch (err) {
      setError(friendlyError(err));
      setBusy(false);
    }
  }

  return (
    <main className="center">
      <form className="card" style={{ width: 'min(560px, 100%)' }} onSubmit={finish}>
        <Logo />
        <p className="sub" style={{ margin: '8px 0 0' }}>
          Step {step} of 3
        </p>

        {step === 1 && (
          <>
            <h1 style={{ margin: '6px 0' }}>{en.onboarding.title}</h1>
            <p className="sub">{en.onboarding.lead}</p>
            <label htmlFor="org-name">{en.onboarding.name}</label>
            <input id="org-name" required value={name} onChange={(e) => setName(e.target.value)} />
            <button
              type="button"
              className="btn"
              style={{ width: '100%', marginTop: 16 }}
              disabled={!name.trim()}
              onClick={() => setStep(2)}
            >
              Next
            </button>
          </>
        )}

        {step === 2 && (
          <>
            <h1 style={{ margin: '6px 0' }}>What do you mostly want to do?</h1>
            <p className="sub">Pick any that fit. This only chooses a starting layout.</p>
            <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className="sr-only">Goals</legend>
              {goals.map((g) => (
                <label key={g.id} className="sw" style={{ opacity: g.available ? 1 : 0.6 }}>
                  <input
                    type="checkbox"
                    checked={picked.includes(g.id)}
                    disabled={!g.available}
                    onChange={() => setPicked((p) => toggle(p, g.id))}
                  />
                  <span>
                    {g.label}
                    {!g.available && ' (coming soon)'}
                    <small style={{ display: 'block', fontWeight: 500, color: 'var(--mute)' }}>{g.help}</small>
                  </span>
                </label>
              ))}
            </fieldset>
            <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
              <button type="button" className="btn alt" onClick={() => setStep(1)}>
                Back
              </button>
              <button type="button" className="btn" style={{ flex: 1 }} onClick={() => setStep(3)}>
                Next
              </button>
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <h1 style={{ margin: '6px 0' }}>A few starting points</h1>
            <p className="sub">Choose categories to start with, or skip and add your own later.</p>
            <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className="sr-only">Starter categories</legend>
              <div className="chips">
                {templates.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className="chip"
                    aria-pressed={chosenTemplates.includes(t.id)}
                    onClick={() => setChosenTemplates((c) => toggle(c, t.id))}
                  >
                    {t.name}
                  </button>
                ))}
              </div>
            </fieldset>
            <label htmlFor="ob-mode">How should these be tracked to start?</label>
            <select id="ob-mode" value={effectiveMode} onChange={(e) => setMode(e.target.value as Mode)}>
              {(Object.keys(modeLabels) as Mode[]).map((m) => (
                <option key={m} value={m}>
                  {modeLabels[m]}
                </option>
              ))}
            </select>
            <p className="sub">You can change this for any category or item later.</p>
            <label htmlFor="ob-place">
              {needsPlace ? 'Where do you keep supplies?' : 'Where do you keep supplies? (optional)'}
            </label>
            <input
              id="ob-place"
              required={needsPlace}
              value={place}
              placeholder="Storefront, Storage unit, Church lobby…"
              onChange={(e) => setPlace(e.target.value)}
            />
            {needsPlace && <p className="sub">One is enough to start. You can add more places later.</p>}
            <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
              <button type="button" className="btn alt" onClick={() => setStep(2)}>
                Back
              </button>
              <button className="btn" style={{ flex: 1 }} disabled={busy || (needsPlace && !place.trim())}>
                {en.onboarding.create}
              </button>
            </div>
          </>
        )}

        {error && (
          <p className="notice error" role="alert">
            {error}
          </p>
        )}
      </form>
    </main>
  );
}
