import { useState } from 'react';
import { useStock } from '../lib/stock';
import { Needs } from './Needs';
import { Drives } from './Drives';

// One place, two tabs. Each tab appears only when the organization uses it.
export function NeedsDrives() {
  const { org, params } = useStock();
  const hasNeeds = org.capabilities.includes('needs');
  const hasDrives = org.capabilities.includes('drives');
  const [tab, setTab] = useState<'needs' | 'drives'>(
    params.tab && (params.tab === 'needs' ? hasNeeds : hasDrives) ? params.tab : hasNeeds ? 'needs' : 'drives',
  );

  return (
    <>
      {hasNeeds && hasDrives && (
        <div className="chips" role="tablist" aria-label="Needs and drives" style={{ marginBottom: 18 }}>
          <button className="chip" role="tab" aria-selected={tab === 'needs'} aria-pressed={tab === 'needs'} onClick={() => setTab('needs')}>
            Needs
          </button>
          <button className="chip" role="tab" aria-selected={tab === 'drives'} aria-pressed={tab === 'drives'} onClick={() => setTab('drives')}>
            Drives
          </button>
        </div>
      )}
      {tab === 'needs' && hasNeeds ? <Needs /> : <Drives />}
    </>
  );
}
