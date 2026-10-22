import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { ago, fmtQty, hasManyPlaces, levelLabels, useStock, variantText } from '../lib/stock';
import type { Txn } from '../lib/types';
import { en } from '../i18n/en';
import { Logo } from '../components/Logo';
import { Pill } from '../components/ui';
import { ItemDrawer } from './Inventory';

const kindLabel: Record<Txn['kind'], string> = {
  receive: 'In',
  give: 'Out',
  move: 'Moved',
  count: 'Counted',
  correct: 'Undone',
  assemble: 'Made',
};

export function Home() {
  const { org, data, go, refresh } = useStock();
  const [recent, setRecent] = useState<Txn[]>([]);
  const [peek, setPeek] = useState<string | null>(null);
  const hasStock = org.capabilities.includes('stock');
  const hasGiveOut = hasStock && org.capabilities.includes('giveout');
  const hasNeeds = org.capabilities.includes('needs');

  useEffect(() => {
    let cancelled = false;
    void supabase
      .from('transactions')
      .select('id, kind, created_at, created_by, reference, note, reverses_id, transaction_lines(item_id, description, quantity, unit, effect, from_location_id, to_location_id, override_reason, expected_quantity)')
      .order('created_at', { ascending: false })
      .limit(6)
      .then(({ data: rows }) => {
        if (!cancelled) setRecent((rows ?? []) as unknown as Txn[]);
      });
    return () => {
      cancelled = true;
    };
  }, [data.positions, data.levels]);

  const tracked = data.states.filter((s) => s.state !== 'untracked');
  const attention = tracked.filter((s) => s.state === 'check');
  const fine = tracked.filter((s) => s.state === 'ok');
  const short = tracked.filter((s) => s.state === 'short');

  const hasDrives = org.capabilities.includes('drives');
  const isStaff = org.role === 'admin' || org.role === 'staff';
  const soon = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const dueFollowUps = isStaff ? data.followUps.filter((f) => f.due_on <= soon) : [];
  const nextDrive = data.drives.filter((d) => d.status !== 'closed')[0];
  const showFollowUps = (hasDrives || org.capabilities.includes('supporters')) && isStaff;

  async function markDone(id: string) {
    await supabase.from('follow_ups').update({ status: 'done', done_at: new Date().toISOString() }).eq('id', id);
    await refresh();
  }

  const heroTitle = 'Ready to give something out?';
  const itemOf = (id: string) => data.items.find((i) => i.id === id);

  return (
    <>
      <div className="head">
        <div>
          <div className="mbrand">
            <Logo size={34} />
            <span>{org.organizationName}</span>
          </div>
          <h1>{en.home.greeting(org.displayName ?? '')}</h1>
          <p className="sub">{en.home.lead}</p>
        </div>
      </div>

      {hasStock && (
        <div className="hero">
          <h2 style={{ fontSize: 26 }}>{hasGiveOut ? heroTitle : 'Something just arrived?'}</h2>
          {!hasGiveOut && <p>Record what came in. Everything after the items is optional.</p>}
          <div className="actions">
            {hasGiveOut && (
              <button className="btn seed" onClick={() => go('give')}>
                {org.giveOutLabel}
              </button>
            )}
            <button className="btn" style={{ background: '#EDEBE0', color: '#1F3B2D' }} onClick={() => go('receive')}>
              Receive a donation
            </button>
          </div>
        </div>
      )}

      {hasStock && (
        <div className="grid g4" style={{ marginBottom: 16 }}>
          <div className="card stat">
            <b>{fine.length}</b>
            <span>items looking fine</span>
          </div>
          <div className="card stat">
            <b style={{ color: attention.length ? 'var(--berry)' : 'inherit' }}>{attention.length}</b>
            <span>need a recount</span>
          </div>
          <div className="card stat">
            <b style={{ color: short.length ? 'var(--berry)' : 'inherit' }}>{short.length}</b>
            <span>running low</span>
          </div>
          {hasManyPlaces(data.locations) ? (
            <div className="card stat">
              <b>{data.locations.filter((l) => l.holds_stock).length}</b>
              <span>storage places</span>
            </div>
          ) : (
            <div className="card stat">
              <b>{data.items.length}</b>
              <span>items listed</span>
            </div>
          )}
        </div>
      )}

      {(hasDrives || showFollowUps) && (
        <div className="grid g2" style={{ marginBottom: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
          {hasDrives && (
            <div className="card">
              <h2>Next drive</h2>
              {nextDrive ? (
                <button className="row click" onClick={() => go('needs', { tab: 'drives', driveId: nextDrive.id })}>
                  <span className="grow">
                    <b>{nextDrive.name}</b>
                    <small>
                      {nextDrive.starts_on ?? 'no date yet'}
                      {data.pledges.filter((p) => p.drive_id === nextDrive.id).length
                        ? ` · ${data.pledges.filter((p) => p.drive_id === nextDrive.id).length} promised`
                        : ''}
                    </small>
                  </span>
                </button>
              ) : (
                <p className="sub">No drive planned.</p>
              )}
            </div>
          )}
          {showFollowUps && (
            <div className="card">
              <h2>Follow-ups due</h2>
              {dueFollowUps.length === 0 && <p className="sub">Nothing due this week.</p>}
              <ul>
                {dueFollowUps.slice(0, 5).map((f) => (
                  <li key={f.id} className="row">
                    <span className="grow">
                      <b>{f.body}</b>
                      <small>{f.due_on < new Date().toISOString().slice(0, 10) ? 'overdue · ' : ''}due {f.due_on}</small>
                    </span>
                    <button className="linkbtn" style={{ color: 'var(--forest)' }} onClick={() => void markDone(f.id)}>
                      Done
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <div className="grid g2">
        <div className="card">
          <h2>Needs a look</h2>
          {short.length === 0 && attention.length === 0 ? (
            <p className="sub">Nothing is running low, and every number looks recent.</p>
          ) : (
            <>
              {short.length > 0 && (
                <>
                  <h3 style={{ marginTop: 6 }}>Running low</h3>
                  <ul>
                    {short.slice(0, 4).map((s) => (
                      <li key={s.item_id}>
                        <button className="row click" onClick={() => setPeek(s.item_id)}>
                          <div className="grow">
                            <b>{s.name}</b>
                            {itemOf(s.item_id) && variantText(itemOf(s.item_id)!) && <small>{variantText(itemOf(s.item_id)!)}</small>}
                          </div>
                          <Pill tone="low" dashed={s.exact_total === null}>
                            {[s.exact_total !== null ? `${fmtQty(s.exact_total)} ${s.unit}` : '', s.lowest_level ? levelLabels[s.lowest_level] : '']
                              .filter(Boolean)
                              .join(' · ') || 'Low'}
                          </Pill>
                        </button>
                      </li>
                    ))}
                  </ul>
                  {short.length > 4 && <p className="sub">and {short.length - 4} more</p>}
                </>
              )}
              {attention.length > 0 && (
                <>
                  <h3 style={{ marginTop: 14 }}>Worth a recount</h3>
                  <p className="sub" style={{ marginTop: 2 }}>
                    Something does not add up. A quick count will settle it.
                  </p>
                  <ul>
                    {attention.slice(0, 5).map((s) => (
                      <li key={s.item_id}>
                        <button className="row click" onClick={() => setPeek(s.item_id)}>
                          <div className="grow">
                            <b>{s.name}</b>
                            <small>{s.exact_total !== null && s.exact_total <= 0 ? 'more went out than was recorded' : 'the numbers look off, or a level is old'}</small>
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                  {attention.length > 5 && <p className="sub">and {attention.length - 5} more</p>}
                </>
              )}
            </>
          )}
          <div style={{ display: 'flex', gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
            {hasStock && (
              <button className="btn alt sm" onClick={() => go('count')}>
                Start a stock check
              </button>
            )}
            {hasNeeds && (
              <button className="btn alt sm" onClick={() => go('needs')}>
                See needs ({data.needs.length} posted)
              </button>
            )}
          </div>
        </div>
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <h2>Recent activity</h2>
            {isStaff && hasStock && (
              <button className="linkbtn" onClick={() => go('history')}>
                See all history
              </button>
            )}
          </div>
          {recent.length === 0 && <p className="sub">Nothing recorded yet.</p>}
          <ul>
            {recent.map((t) => (
              <li key={t.id} className="row">
                <span className={`pill ${t.kind === 'receive' ? 'p-ok' : 'p-low'} exact`}>{kindLabel[t.kind]}</span>
                <div className="grow">
                  <b>{summary(t, data.items.map((i) => ({ id: i.id, name: i.name })))}</b>
                  <small>{t.reference ? `ref ${t.reference}` : ''}</small>
                </div>
                <small>{ago(t.created_at)}</small>
              </li>
            ))}
          </ul>
        </div>
      </div>
      {peek && <ItemDrawer itemId={peek} onClose={() => setPeek(null)} />}
    </>
  );
}

function summary(t: Txn, items: { id: string; name: string }[]): string {
  if (t.kind === 'correct') return 'An earlier entry was undone';
  const parts = t.transaction_lines.map((l) => {
    const name = items.find((i) => i.id === l.item_id)?.name ?? l.description ?? 'Items';
    return `${fmtQty(l.quantity)} ${name}`.trim();
  });
  return parts.slice(0, 3).join(', ') + (parts.length > 3 ? `, +${parts.length - 3} more` : '');
}
