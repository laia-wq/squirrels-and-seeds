import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { ago, fmtQty, useStock, variantText } from '../lib/stock';
import type { Txn } from '../lib/types';
import { en } from '../i18n/en';
import { Logo } from '../components/Logo';
import { Pill } from '../components/ui';

const kindLabel: Record<Txn['kind'], string> = {
  receive: 'In',
  give: 'Out',
  move: 'Moved',
  count: 'Counted',
  correct: 'Undone',
  assemble: 'Made',
};

export function Home() {
  const { org, data, go } = useStock();
  const [recent, setRecent] = useState<Txn[]>([]);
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
  const attention = tracked.filter((s) => s.state === 'check' || s.state === 'unknown');
  const fine = tracked.filter((s) => s.state === 'ok');
  const short = tracked.filter((s) => s.state === 'short');

  const noun = org.recipientNoun.trim();
  const heroTitle = noun ? `A ${noun} is waiting at the counter?` : 'Ready to give something out?';
  const itemOf = (id: string) => data.items.find((i) => i.id === id);

  return (
    <>
      <div className="head">
        <div>
          <div className="mbrand">
            <Logo size={34} />
            <span>{en.appName}</span>
          </div>
          <h1>{en.home.greeting(org.displayName ?? '')}</h1>
          <p className="sub">{en.home.lead}</p>
        </div>
      </div>

      {hasStock && (
        <div className="hero">
          <h2 style={{ fontSize: 26 }}>{hasGiveOut ? heroTitle : 'Something just arrived?'}</h2>
          <p>
            {hasGiveOut
              ? `${org.giveOutLabel} in a few taps. Counted items update the moment you finish.`
              : 'Record what came in. Everything after the items is optional.'}
          </p>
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
            <span>items to check</span>
          </div>
          <div className="card stat">
            <b style={{ color: short.length ? 'var(--berry)' : 'inherit' }}>{short.length}</b>
            <span>running low</span>
          </div>
          <div className="card stat">
            <b>{data.locations.filter((l) => l.holds_stock).length}</b>
            <span>places holding stock</span>
          </div>
        </div>
      )}

      <div className="grid g2">
        <div className="card">
          <h2>Running low</h2>
          {short.length === 0 ? (
            <p className="sub">Nothing is short right now.</p>
          ) : (
            <ul>
              {short.slice(0, 6).map((s) => (
                <li key={s.item_id}>
                  <button className="row click" onClick={() => go('inventory', { itemId: s.item_id })}>
                    <div className="grow">
                      <b>{s.name}</b>
                      {itemOf(s.item_id) && variantText(itemOf(s.item_id)!) && <small>{variantText(itemOf(s.item_id)!)}</small>}
                    </div>
                    <Pill tone="low" dashed={s.mode !== 'exact'}>
                      {s.mode === 'exact' ? `${fmtQty(s.exact_total)} ${s.unit}` : `≈ ${s.lowest_level ?? 'low'}`}
                    </Pill>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {attention.length > 0 && (
            <p className="sub" style={{ marginTop: 10 }}>
              {attention.length} more {attention.length === 1 ? 'item needs' : 'items need'} a look before we can say.
            </p>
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
          <h2>Recent activity</h2>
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
