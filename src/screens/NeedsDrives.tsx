import { KeyboardEvent, useState } from 'react';
import { useStock } from '../lib/stock';
import { Needs } from './Needs';
import { Drives } from './Drives';

// One place, two tabs. Each tab appears only when the organization uses it. Arrow keys
// move between tabs, as people using a keyboard or screen reader expect.
export function NeedsDrives() {
  const { org, params } = useStock();
  const hasNeeds = org.capabilities.includes('needs');
  const hasDrives = org.capabilities.includes('drives');
  const [tab, setTab] = useState<'needs' | 'drives'>(
    params.tab && (params.tab === 'needs' ? hasNeeds : hasDrives) ? params.tab : hasNeeds ? 'needs' : 'drives',
  );

  function onKey(e: KeyboardEvent) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const next = tab === 'needs' ? 'drives' : 'needs';
    setTab(next);
    window.setTimeout(() => document.getElementById(`tab-${next}`)?.focus(), 0);
  }

  const both = hasNeeds && hasDrives;
  const active = tab === 'needs' && hasNeeds ? 'needs' : 'drives';

  return (
    <>
      {both && (
        <div className="chips" role="tablist" aria-label="Needs and drives" style={{ marginBottom: 18 }} onKeyDown={onKey}>
          <button
            className="chip"
            role="tab"
            id="tab-needs"
            aria-selected={tab === 'needs'}
            aria-controls="panel-needs-drives"
            tabIndex={tab === 'needs' ? 0 : -1}
            onClick={() => setTab('needs')}
          >
            Needs
          </button>
          <button
            className="chip"
            role="tab"
            id="tab-drives"
            aria-selected={tab === 'drives'}
            aria-controls="panel-needs-drives"
            tabIndex={tab === 'drives' ? 0 : -1}
            onClick={() => setTab('drives')}
          >
            Drives
          </button>
        </div>
      )}
      <div id="panel-needs-drives" role={both ? 'tabpanel' : undefined} aria-labelledby={both ? `tab-${active}` : undefined}>
        {active === 'needs' ? <Needs /> : <Drives />}
      </div>
    </>
  );
}
