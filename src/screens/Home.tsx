import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { ago, fmtQty, itemMode, useStock, variantText, worstStatus } from '../lib/stock';
import type { Txn } from '../lib/types';
import { en } from '../i18n/en';
import { Logo } from '../components/Logo';
import { StatusPill } from '../components/ui';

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
  }, [data.positions]);

  const exact = data.items.filter((i) => itemMode(i, data.categories) === 'exact');
  const attention = exact
    .map((item) => ({ item, positions: data.positions.filter((p) => p.item_id === item.id) }))
    .filter((r) => r.positions.length > 0 && worstStatus(r.positions) !== 'fresh');
  const counted = exact.filter((i) => {
    const ps = data.positions.filter((p) => p.item_id === i.id);
    return ps.length > 0 && worstStatus(ps) === 'fresh';
  }).length;
  const low = exact.filter((i) => {
    if (i.minimum === null) return false;
    const ps = data.positions.filter((p) => p.item_id === i.id);
    return ps.length > 0 && ps.reduce((s, p) => s + p.balance, 0) <= i.minimum;
  });

  const noun = org.recipientNoun.trim();
  const heroTitle = noun ? `A ${noun} is waiting at the counter?` : 'Ready to give something out?';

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

      <div className="hero">
        <h2 style={{ fontSize: 26 }}>{heroTitle}</h2>
        <p>Give items out in a few taps. Stock updates the moment you finish.</p>
        <div className="actions">
          <button className="btn seed" onClick={() => go('give')}>
            {org.giveOutLabel}
          </button>
          <button className="btn" style={{ background: '#EDEBE0', color: '#1F3B2D' }} onClick={() => go('receive')}>
            Receive a donation
          </button>
        </div>
      </div>

      <div className="grid g4" style={{ marginBottom: 16 }}>
        <div className="card stat">
          <b>{counted}</b>
          <span>items counted recently</span>
        </div>
        <div className="card stat">
          <b style={{ color: attention.length ? 'var(--berry)' : 'inherit' }}>{attention.length}</b>
          <span>items to check</span>
        </div>
        <div className="card stat">
          <b style={{ color: low.length ? 'var(--berry)' : 'inherit' }}>{low.length}</b>
          <span>running low</span>
        </div>
        <div className="card stat">
          <b>{data.locations.filter((l) => l.holds_stock).length}</b>
          <span>places holding stock</span>
        </div>
      </div>

      <div className="grid g2">
        <div className="card">
          <h2>Items to check</h2>
          {attention.length === 0 ? (
            <p className="sub">Everything has been counted recently.</p>
          ) : (
            <ul>
              {attention.slice(0, 6).map(({ item, positions }) => (
                <li key={item.id}>
                  <button className="row click" onClick={() => go('inventory', { itemId: item.id })}>
                    <div className="grow">
                      <b>{item.name}</b>
                      {variantText(item) && <small>{variantText(item)}</small>}
                    </div>
                    <StatusPill status={worstStatus(positions)} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button className="btn alt sm" style={{ marginTop: 10 }} onClick={() => go('count')}>
            Start a stock check
          </button>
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
