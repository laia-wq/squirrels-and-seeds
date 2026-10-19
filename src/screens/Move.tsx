import { useRef, useState } from 'react';
import { fmtQty, itemMode, parseQty, useStock, variantText } from '../lib/stock';
import { friendlyError, PostError, rpc, type PostResult } from '../lib/post';
import { Modal, useToast } from '../components/ui';

interface Row {
  key: string;
  itemId: string;
  fromId: string;
  toId: string;
  qty: string;
}

export function Move() {
  const { org, data, refresh, go, params } = useStock();
  const toast = useToast();
  const stockLocs = data.locations.filter((l) => l.holds_stock);
  const exactItems = data.items.filter((i) => itemMode(i, data.categories) === 'exact');

  const [rows, setRows] = useState<Row[]>(() => {
    if (!params.itemId) return [];
    const from = data.positions.find((p) => p.item_id === params.itemId)?.location_id ?? stockLocs[0]?.id ?? '';
    return [{ key: crypto.randomUUID(), itemId: params.itemId, fromId: from, toId: stockLocs.find((l) => l.id !== from)?.id ?? '', qty: '' }];
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [needReason, setNeedReason] = useState(false);
  const [reason, setReason] = useState('');
  const requestId = useRef(crypto.randomUUID());

  const patch = (key: string, p: Partial<Row>) => setRows((cur) => cur.map((r) => (r.key === key ? { ...r, ...p } : r)));
  const valid = rows.length > 0 && rows.every((r) => r.itemId && r.fromId && r.toId && r.fromId !== r.toId && (parseQty(r.qty) ?? 0) > 0);
  const balanceAt = (itemId: string, locId: string) =>
    data.positions.find((p) => p.item_id === itemId && p.location_id === locId)?.balance ?? 0;

  async function submit(withReason?: string) {
    setBusy(true);
    setError('');
    const lines = rows.map((r) => ({
      item_id: r.itemId,
      quantity: parseQty(r.qty),
      from_location_id: r.fromId,
      to_location_id: r.toId,
      override_reason: withReason && (parseQty(r.qty) ?? 0) > balanceAt(r.itemId, r.fromId) ? withReason : null,
    }));
    try {
      const res = await rpc<PostResult>('post_move', { org: org.organizationId, request_id: requestId.current, lines });
      requestId.current = crypto.randomUUID();
      setRows([]);
      setNeedReason(false);
      setReason('');
      await refresh();
      toast('Stock moved.', {
        label: 'Undo',
        run: () => {
          void rpc('reverse_transaction', {
            org: org.organizationId,
            request_id: crypto.randomUUID(),
            txn: res.transaction_id,
            reason: 'Undone right after saving',
          })
            .then(() => refresh())
            .then(() => toast('Move undone.'))
            .catch((e) => toast(friendlyError(e)));
        },
      });
    } catch (e) {
      if (e instanceof PostError && e.code === 'SS001') setNeedReason(true);
      else {
        setNeedReason(false);
        setError(friendlyError(e));
      }
    } finally {
      setBusy(false);
    }
  }

  function addItem(itemId: string) {
    const from = data.positions.find((p) => p.item_id === itemId && p.balance > 0)?.location_id ?? stockLocs[0]?.id ?? '';
    setRows((cur) => [
      ...cur,
      { key: crypto.randomUUID(), itemId, fromId: from, toId: stockLocs.find((l) => l.id !== from)?.id ?? '', qty: '' },
    ]);
  }

  return (
    <>
      <div className="head">
        <div>
          <h1>Move stock</h1>
          <p className="sub">Moving stock between places is not a donation and does not change the total.</p>
        </div>
      </div>
      {stockLocs.length < 2 ? (
        <p className="notice">You need at least two places to move stock between. Add another on the Inventory screen.</p>
      ) : (
        <div className="card">
          <label htmlFor="move-add">Add an item to move</label>
          <select
            id="move-add"
            value=""
            onChange={(e) => {
              if (e.target.value) addItem(e.target.value);
            }}
          >
            <option value="">Choose an item…</option>
            {exactItems.map((i) => (
              <option key={i.id} value={i.id}>
                {[i.name, variantText(i)].filter(Boolean).join(' · ')}
              </option>
            ))}
          </select>

          {rows.map((r) => {
            const item = data.items.find((i) => i.id === r.itemId);
            if (!item) return null;
            return (
              <div className="line" key={r.key}>
                <div>
                  <b>{item.name}</b>
                  {variantText(item) && <small style={{ color: 'var(--mute)', display: 'block' }}>{variantText(item)}</small>}
                </div>
                <div>
                  <label htmlFor={`mq-${r.key}`}>How many ({item.unit})</label>
                  <input id={`mq-${r.key}`} inputMode="decimal" value={r.qty} onChange={(e) => patch(r.key, { qty: e.target.value })} />
                </div>
                <div className="wide" style={{ display: 'flex', gap: 10, alignItems: 'end', flexWrap: 'wrap' }}>
                  <div style={{ flex: 1, minWidth: 140 }}>
                    <label htmlFor={`mf-${r.key}`}>From</label>
                    <select id={`mf-${r.key}`} value={r.fromId} onChange={(e) => patch(r.key, { fromId: e.target.value })}>
                      {stockLocs.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name} ({fmtQty(balanceAt(r.itemId, l.id))})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div style={{ flex: 1, minWidth: 140 }}>
                    <label htmlFor={`mt-${r.key}`}>To</label>
                    <select id={`mt-${r.key}`} value={r.toId} onChange={(e) => patch(r.key, { toId: e.target.value })}>
                      {stockLocs
                        .filter((l) => l.id !== r.fromId)
                        .map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.name}
                          </option>
                        ))}
                    </select>
                  </div>
                  <button className="linkbtn" onClick={() => setRows((cur) => cur.filter((x) => x.key !== r.key))}>
                    Remove
                  </button>
                </div>
              </div>
            );
          })}

          {error && (
            <p className="notice error" role="alert">
              {error}
            </p>
          )}
          <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
            <button className="btn seed" disabled={!valid || busy} onClick={() => void submit()}>
              Move stock
            </button>
            <button className="btn alt" onClick={() => go('inventory')}>
              Back to inventory
            </button>
          </div>
        </div>
      )}

      {needReason && (
        <Modal title="More than the records show" onClose={() => setNeedReason(false)}>
          <p>You are moving more than is recorded at the source. Tell us why so it can be recounted.</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (reason.trim() && !busy) void submit(reason.trim());
            }}
          >
            <label htmlFor="move-reason">Reason</label>
            <input id="move-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="More on the shelf than recorded" />
            <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
              <button className="btn" disabled={!reason.trim() || busy}>
                Continue
              </button>
              <button type="button" className="btn alt" onClick={() => setNeedReason(false)}>
                Go back
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
