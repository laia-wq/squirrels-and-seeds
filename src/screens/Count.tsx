import { useRef, useState } from 'react';
import { ago, fmtQty, getLastLocation, itemMode, parseQty, setLastLocation, useStock, variantText } from '../lib/stock';
import { friendlyError, rpc, type PostResult } from '../lib/post';
import { useToast } from '../components/ui';

// Stock check: the number found on the shelf is typed in blind. The expected amount is
// only shown afterwards, as neutral information about what was not logged.
export function Count() {
  const { org, data, refresh, go, params } = useStock();
  const toast = useToast();
  const stockLocs = data.locations.filter((l) => l.holds_stock);
  const [locationId, setLocationId] = useState(
    params.locationId ?? (stockLocs.find((l) => l.id === getLastLocation())?.id ?? stockLocs[0]?.id ?? ''),
  );
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<PostResult | null>(null);
  const requestId = useRef(crypto.randomUUID());

  const items = data.items
    // Any item can be counted. Items that already have a count stay here even if their
    // main way of tracking was later changed.
    .filter((i) => itemMode(i, data.categories) === 'exact' || data.positions.some((p) => p.item_id === i.id))
    .map((i) => ({ item: i, pos: data.positions.find((p) => p.item_id === i.id && p.location_id === locationId) }))
    .sort((a, b) => Number(!!b.pos) - Number(!!a.pos) || a.item.name.localeCompare(b.item.name));

  const filled = items.filter(({ item }) => (values[item.id] ?? '').trim() !== '');
  const invalid = filled.some(({ item }) => {
    const n = parseQty(values[item.id]);
    return n === null || n < 0;
  });

  async function submit() {
    setBusy(true);
    setError('');
    try {
      const res = await rpc<PostResult>('post_count', {
        org: org.organizationId,
        request_id: requestId.current,
        location: locationId,
        lines: filled.map(({ item }) => ({ item_id: item.id, counted_quantity: parseQty(values[item.id]) })),
      });
      setLastLocation(locationId);
      requestId.current = crypto.randomUUID();
      setValues({});
      setResult(res);
      await refresh();
      toast('Stock check saved.');
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    const variances = result.variances ?? [];
    return (
      <>
        <div className="head">
          <h1>Stock check saved</h1>
        </div>
        <div className="card">
          {variances.length === 0 ? (
            <p>Everything matched what was recorded. Those counts are now verified.</p>
          ) : (
            <>
              <p>These were different from the records. The counts are now the new numbers.</p>
              <ul>
                {variances.map((v) => {
                  const item = data.items.find((i) => i.id === v.item_id);
                  return (
                    <li key={v.item_id} className="row">
                      <span className="grow">
                        <b>{item?.name}</b>
                        {item && variantText(item) && <small>{variantText(item)}</small>}
                      </span>
                      <span>
                        expected {fmtQty(v.expected)}, found {fmtQty(v.counted)} ({v.difference > 0 ? '+' : ''}
                        {fmtQty(v.difference)})
                      </span>
                    </li>
                  );
                })}
              </ul>
              <p className="sub">A difference usually means some items went out without being logged. That is normal, and counting keeps the numbers honest.</p>
            </>
          )}
          <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
            <button className="btn" onClick={() => setResult(null)}>
              Count another place
            </button>
            <button className="btn alt" onClick={() => go('inventory')}>
              Back to inventory
            </button>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="head">
        <div>
          <h1>Stock check</h1>
          <p className="sub">Count what is on the shelf and type the number. Leave anything you did not count blank.</p>
        </div>
      </div>
      {stockLocs.length === 0 ? (
        <p className="notice">Add a place on the Inventory screen first.</p>
      ) : (
        <div className="card">
          {stockLocs.length > 1 && (
            <>
              <label htmlFor="count-loc">Where are you counting?</label>
              <select id="count-loc" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
                {stockLocs.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </>
          )}

          {items.length === 0 && <p className="sub">No items yet. Receive something first.</p>}
          <ul>
            {items.map(({ item, pos }) => (
              <li key={item.id} className="line" style={{ gridTemplateColumns: '1fr 130px' }}>
                <div>
                  <b>{item.name}</b>
                  {variantText(item) && <small style={{ color: 'var(--mute)', display: 'block' }}>{variantText(item)}</small>}
                  <small style={{ color: 'var(--mute)', display: 'block' }}>
                    {pos?.counted_at ? `Last counted ${ago(pos.counted_at)}` : 'Not counted here yet'}
                  </small>
                </div>
                <div>
                  <label htmlFor={`c-${item.id}`}>Found ({item.unit})</label>
                  <input
                    id={`c-${item.id}`}
                    inputMode="decimal"
                    value={values[item.id] ?? ''}
                    aria-invalid={(values[item.id] ?? '') !== '' && (parseQty(values[item.id]) ?? -1) < 0}
                    onChange={(e) => setValues((v) => ({ ...v, [item.id]: e.target.value }))}
                  />
                </div>
              </li>
            ))}
          </ul>
          {error && (
            <p className="notice error" role="alert">
              {error}
            </p>
          )}
          <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
            <button className="btn seed" disabled={busy || filled.length === 0 || invalid} onClick={() => void submit()}>
              Save stock check
            </button>
            <button className="btn alt" onClick={() => go('inventory')}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </>
  );
}
