import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { ago, fmtQty, itemMode, useStock, variantText, worstStatus } from '../lib/stock';
import { friendlyError, rpc } from '../lib/post';
import type { Item, Location, Txn } from '../lib/types';
import { AddCategory, AddLocation } from '../components/Catalog';
import { Drawer, StatusPill, useToast } from '../components/ui';

export function Inventory() {
  const { data, go, canEditCatalog, params } = useStock();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('all');
  const [loc, setLoc] = useState('all');
  const [selected, setSelected] = useState<string | null>(params.itemId ?? null);
  const [showSetup, setShowSetup] = useState(false);

  const exactItems = useMemo(() => data.items.filter((i) => itemMode(i, data.categories) === 'exact'), [data]);
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return exactItems
      .filter((i) => cat === 'all' || i.category_id === cat)
      .filter((i) => `${i.name} ${variantText(i)}`.toLowerCase().includes(s))
      .map((i) => ({
        item: i,
        positions: data.positions.filter((p) => p.item_id === i.id && (loc === 'all' || p.location_id === loc)),
      }))
      .filter((r) => loc === 'all' || r.positions.length > 0);
  }, [exactItems, data.positions, q, cat, loc]);

  const needsSetup = data.locations.length === 0 || data.categories.length === 0;

  return (
    <>
      <div className="head">
        <div>
          <h1>Inventory</h1>
          <p className="sub">✓ counted, ? not counted yet. Tap an item to see where it is and its history.</p>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button className="btn alt" onClick={() => go('count')}>
            Stock check
          </button>
          <button className="btn alt" onClick={() => go('move')}>
            Move stock
          </button>
          <button className="btn" onClick={() => go('receive')}>
            Receive
          </button>
        </div>
      </div>

      {needsSetup && canEditCatalog && (
        <div className="grid" style={{ marginBottom: 16 }}>
          <p className="notice">Let’s set up the basics: at least one place for stock and one category.</p>
          {data.locations.length === 0 && <AddLocation />}
          {data.categories.length === 0 && <AddCategory />}
        </div>
      )}
      {needsSetup && !canEditCatalog && (
        <p className="notice">A staff member needs to add places and categories before stock can be recorded.</p>
      )}
      {!needsSetup && canEditCatalog && (
        <div style={{ marginBottom: 14 }}>
          <button className="btn alt sm" aria-expanded={showSetup} onClick={() => setShowSetup((s) => !s)}>
            {showSetup ? 'Hide' : 'Add a place or category'}
          </button>
          {showSetup && (
            <div className="grid g2" style={{ marginTop: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
              <AddLocation />
              <AddCategory />
            </div>
          )}
        </div>
      )}

      <div className="tools">
        <div style={{ flex: 1, minWidth: 200 }}>
          <label className="sr-only" htmlFor="inv-search">
            Search inventory
          </label>
          <input id="inv-search" placeholder="Search diapers, formula, jackets…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div style={{ minWidth: 160 }}>
          <label className="sr-only" htmlFor="inv-loc">
            Filter by place
          </label>
          <select id="inv-loc" value={loc} onChange={(e) => setLoc(e.target.value)}>
            <option value="all">All places</option>
            {data.locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="chips" style={{ marginBottom: 14 }} role="group" aria-label="Categories">
        <button className="chip" aria-pressed={cat === 'all'} onClick={() => setCat('all')}>
          All
        </button>
        {data.categories.map((c) => (
          <button key={c.id} className="chip" aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>
            {c.name}
          </button>
        ))}
      </div>

      <div className="card" style={{ padding: '8px 14px' }}>
        {rows.length === 0 && (
          <p className="sub" style={{ padding: 16 }}>
            {exactItems.length === 0 ? 'No items yet. Receive something to add the first one.' : 'Nothing matches. Try a shorter search.'}
          </p>
        )}
        <ul>
          {rows.map(({ item, positions }) => {
            const total = positions.reduce((sum, p) => sum + p.balance, 0);
            const low = item.minimum !== null && positions.length > 0 && total <= item.minimum;
            return (
              <li key={item.id}>
                <button className="row click" onClick={() => setSelected(item.id)}>
                  <div className="grow">
                    <b>{item.name}</b>
                    {variantText(item) && <span style={{ color: 'var(--mute)' }}> · {variantText(item)}</span>}
                    <small>
                      {categoryName(data.categories, item)} ·{' '}
                      {positions.length === 0
                        ? 'not stored anywhere yet'
                        : positions.length === 1
                          ? locationName(data.locations, positions[0].location_id)
                          : `${positions.length} places`}
                    </small>
                  </div>
                  {low && <span className="pill p-low exact">Low</span>}
                  {positions.length > 0 && <StatusPill status={worstStatus(positions)} />}
                  <div className="qty">
                    {positions.length > 0 ? fmtQty(total) : '–'}
                    <small>{item.unit}</small>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {selected && <ItemDrawer itemId={selected} onClose={() => setSelected(null)} />}
    </>
  );
}

function categoryName(categories: { id: string; name: string }[], item: Item) {
  return categories.find((c) => c.id === item.category_id)?.name ?? '';
}
function locationName(locations: Location[], id: string | null) {
  return locations.find((l) => l.id === id)?.name ?? 'a restricted place';
}

function ItemDrawer({ itemId, onClose }: { itemId: string; onClose: () => void }) {
  const { data, go, refresh, org } = useStock();
  const toast = useToast();
  const item = data.items.find((i) => i.id === itemId);
  const [history, setHistory] = useState<Txn[] | null>(null);

  async function loadHistory() {
    const { data: rows } = await supabase
      .from('transactions')
      .select(
        'id, kind, created_at, created_by, reference, note, reverses_id, transaction_lines!inner(item_id, description, quantity, unit, effect, from_location_id, to_location_id, override_reason, expected_quantity)',
      )
      .eq('transaction_lines.item_id', itemId)
      .order('created_at', { ascending: false })
      .limit(30);
    setHistory((rows ?? []) as unknown as Txn[]);
  }
  useEffect(() => {
    void loadHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemId, data.positions]);

  if (!item) return null;
  const positions = data.positions.filter((p) => p.item_id === itemId);
  const reversed = new Set((history ?? []).map((t) => t.reverses_id).filter(Boolean) as string[]);

  async function undo(txn: Txn) {
    try {
      await rpc('reverse_transaction', {
        org: org.organizationId,
        request_id: crypto.randomUUID(),
        txn: txn.id,
        reason: 'Corrected from the item history',
      });
      await refresh();
      toast('Entry undone. The original stays in the history.');
    } catch (e) {
      toast(friendlyError(e));
    }
  }

  return (
    <Drawer title={item.name} onClose={onClose}>
      <h2 style={{ fontSize: 26, margin: '18px 0 4px' }}>{item.name}</h2>
      <p className="sub" style={{ margin: '0 0 12px' }}>
        {[variantText(item), categoryName(data.categories, item)].filter(Boolean).join(' · ')} · counted in {item.unit}
      </p>

      <h3>Where it is</h3>
      <div className="card" style={{ margin: '10px 0 18px', padding: '6px 14px' }}>
        {positions.length === 0 && <p className="sub">Not stored anywhere yet.</p>}
        {positions.map((p) => (
          <div key={p.location_id} className="row">
            <div className="grow">
              <b>{locationName(data.locations, p.location_id)}</b>
              <small>
                {p.counted_at ? `Counted ${ago(p.counted_at)}` : 'Never counted'}
                {p.status === 'recount_needed' && ' · give-outs went past the recorded amount'}
              </small>
            </div>
            <StatusPill status={p.status} />
            <div className="qty">
              {fmtQty(p.balance)}
              <small>{p.unit}</small>
            </div>
          </div>
        ))}
        <div style={{ display: 'flex', gap: 10, padding: '12px 0 6px', flexWrap: 'wrap' }}>
          <button className="btn alt sm" onClick={() => go('count', { itemId })}>
            Count it
          </button>
          <button className="btn alt sm" onClick={() => go('move', { itemId })}>
            Move it
          </button>
        </div>
      </div>

      <h3>History</h3>
      {history === null && <p className="sub">Loading…</p>}
      {history?.length === 0 && <p className="sub">Nothing recorded yet.</p>}
      {history?.map((t) => (
        <div key={t.id} className="hist">
          <div className="grow">
            <b>{describe(t, itemId, data.locations)}</b>
            <small>
              {ago(t.created_at)}
              {t.reference ? ` · ref ${t.reference}` : ''}
              {t.transaction_lines.some((l) => l.override_reason) ? ` · override: ${t.transaction_lines.find((l) => l.override_reason)?.override_reason}` : ''}
              {reversed.has(t.id) ? ' · undone' : ''}
            </small>
          </div>
          {['receive', 'give', 'move', 'count'].includes(t.kind) && !reversed.has(t.id) && (
            <button className="linkbtn" onClick={() => void undo(t)}>
              Undo
            </button>
          )}
        </div>
      ))}
    </Drawer>
  );
}

function describe(t: Txn, itemId: string, locations: Location[]): string {
  const l = t.transaction_lines.find((x) => x.item_id === itemId);
  const qty = l?.quantity ?? 0;
  const unit = l?.unit ?? '';
  switch (t.kind) {
    case 'receive':
      return `Received ${fmtQty(qty)} ${unit}${l?.effect === 'history' ? ' (history only)' : ''}`;
    case 'give':
      return `Gave out ${fmtQty(qty)} ${unit}`;
    case 'move':
      return `Moved ${fmtQty(qty)} ${unit}: ${locationName(locations, l?.from_location_id ?? null)} to ${locationName(locations, l?.to_location_id ?? null)}`;
    case 'count':
      return `Counted ${fmtQty(qty)} ${unit}${l?.expected_quantity !== null && l?.expected_quantity !== undefined ? ` (expected ${fmtQty(l.expected_quantity)})` : ''}`;
    case 'correct':
      return 'Undid an earlier entry';
    default:
      return 'Recorded';
  }
}
