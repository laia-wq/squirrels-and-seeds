import { useEffect, useMemo, useRef, useState } from 'react';
import { fmtQty, hasManyPlaces, isWeightUnit, parseQty, useStock, variantText } from '../lib/stock';
import { friendlyError, PostError, rpc, type PostResult } from '../lib/post';
import { LevelPill, Modal, StockPill, useToast } from '../components/ui';
import { BoxEditor, boxSummary } from '../components/Boxes';
import { useBoxes, type Box } from '../lib/boxes';

const keyOf = (itemId: string, locationId: string) => `${itemId}|${locationId}`;

export function GiveOut() {
  const { org, data, refresh, canEditCatalog } = useStock();
  const toast = useToast();
  const { boxes, reload: reloadBoxes } = useBoxes(org.organizationId);
  // The box being made or changed (null box = a new one), and how many of each box to add
  const [editingBox, setEditingBox] = useState<{ box: Box | null; lines?: { item_id: string; quantity: number }[] } | null>(null);
  const [boxCount, setBoxCount] = useState<Record<string, string>>({});
  // How many of each box are in the cart right now, for the badge on its row
  const [boxesIn, setBoxesIn] = useState<Record<string, number>>({});
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('all');
  const [cart, setCart] = useState<Record<string, string>>({});
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [needReason, setNeedReason] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const requestId = useRef(crypto.randomUUID());
  // An empty cart has no boxes in it
  useEffect(() => {
    if (Object.keys(cart).length === 0) setBoxesIn({});
  }, [cart]);

  const giveLabel = org.giveOutLabel;
  const distributable = new Set(data.locations.filter((l) => l.holds_stock && l.distributable).map((l) => l.id));
  // Exact items appear once per place they are stored. Items tracked by level or by
  // location appear once, and giving them out is recorded in the history only.
  const tiles = useMemo(() => {
    const s = q.trim().toLowerCase();
    const exactTiles = data.positions
      .filter((p) => distributable.has(p.location_id))
      .map((p) => ({ item: data.items.find((i) => i.id === p.item_id), pos: p, locationId: p.location_id }))
      .filter((t) => t.item);
    // Items with no recorded stock in a place that can be given from can still be handed out;
    // that is noted in the history without changing any count.
    const stocked = new Set(exactTiles.map((t) => t.item!.id));
    const looseTiles = data.items
      .filter((i) => !stocked.has(i.id))
      .map((i) => ({ item: i as typeof i | undefined, pos: undefined as (typeof data.positions)[number] | undefined, locationId: '' }));
    return [...exactTiles, ...looseTiles]
      .filter((t) => cat === 'all' || t.item!.category_id === cat)
      .filter((t) => `${t.item!.name} ${variantText(t.item!)}`.toLowerCase().includes(s))
      .sort(
        (a, b) =>
          Number((b.pos?.balance ?? 1) > 0) - Number((a.pos?.balance ?? 1) > 0) || a.item!.name.localeCompare(b.item!.name),
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, q, cat]);

  const manyPlaces = hasManyPlaces(data.locations);
  // With a single storage place its name is noise, so it is left out.
  const locName = (id: string) => (manyPlaces ? (data.locations.find((l) => l.id === id)?.name ?? '') : '');
  const cartLines = Object.entries(cart)
    .map(([key, qty]) => {
      const [itemId, locationId] = key.split('|');
      const pos = data.positions.find((p) => p.item_id === itemId && p.location_id === locationId);
      const item = data.items.find((i) => i.id === itemId);
      // Things sold by weight with a known piece weight are handed out in pieces and converted.
      const piece = item && isWeightUnit(item.unit) && item.piece_weight ? item.piece_weight : null;
      const n = parseQty(qty);
      const amount = n === null ? null : piece ? Math.round(n * piece * 1000) / 1000 : n;
      return { key, itemId, locationId, qty, n, piece, amount, pos, item, exact: Boolean(locationId) };
    })
    .filter((l) => l.item);
  // Things counted one by one (cans, packs, pieces) are never half given out; only weights can have a fraction
  const complete =
    cartLines.length > 0 &&
    cartLines.every((l) => (l.amount ?? 0) > 0 && (l.piece !== null || isWeightUnit(l.item!.unit) || Number.isInteger(l.n ?? 0)));
  const overLines = cartLines.filter((l) => l.exact && (l.amount ?? 0) > (l.pos?.balance ?? 0));

  function add(itemId: string, locationId: string) {
    const key = keyOf(itemId, locationId);
    const unit = data.items.find((i) => i.id === itemId)?.unit ?? '';
    const item = data.items.find((i) => i.id === itemId);
    if (isWeightUnit(unit) && !item?.piece_weight && cart[key] === undefined) {
      // By weight, "one" would mean one pound, which is almost never what was handed over.
      // Start empty and ask for the real amount.
      setCart((cur) => ({ ...cur, [key]: '' }));
      window.setTimeout(() => document.getElementById(`gq-${key}`)?.focus(), 60);
      return;
    }
    setCart((cur) => ({ ...cur, [key]: String((parseQty(cur[key] ?? '0') ?? 0) + 1) }));
  }

  // One tap puts everything in a box into the cart, times how many boxes. Each item comes from the place that has the most of it.
  function addBox(box: Box) {
    const n = Math.max(1, Math.floor(parseQty(boxCount[box.id] ?? '1') ?? 1));
    const adds = box.lines
      .map((l) => {
        const item = data.items.find((i) => i.id === l.item_id);
        if (!item) return null;
        const best = data.positions
          .filter((p) => p.item_id === item.id && distributable.has(p.location_id))
          .sort((a, b) => b.balance - a.balance)[0];
        return { key: keyOf(item.id, best?.location_id ?? ''), amount: Math.round(l.quantity * n * 1000) / 1000 };
      })
      .filter((x): x is { key: string; amount: number } => x !== null);
    setCart((cur) => {
      const next = { ...cur };
      for (const a of adds) next[a.key] = String(Math.round(((parseQty(next[a.key] ?? '0') ?? 0) + a.amount) * 1000) / 1000);
      return next;
    });
    setBoxesIn((c) => ({ ...c, [box.id]: (c[box.id] ?? 0) + n }));
    const skipped = box.lines.length - adds.length;
    toast(
      `${n > 1 ? `${n} × ` : ''}${box.name} added to the cart.${skipped > 0 ? ` ${skipped} ${skipped === 1 ? 'item is' : 'items are'} not available here and ${skipped === 1 ? 'was' : 'were'} left out.` : ''}`,
    );
  }
  // The cart, one line per item, as the start of a new box
  const cartAsBox = () => {
    const sums = new Map<string, number>();
    for (const l of cartLines) if (l.n !== null && l.n > 0) sums.set(l.itemId, (sums.get(l.itemId) ?? 0) + l.n);
    return [...sums.entries()].map(([item_id, quantity]) => ({ item_id, quantity }));
  };

  async function submit(withReason?: string) {
    setBusy(true);
    setError('');
    const lines = cartLines.map((l) => ({
      item_id: l.itemId,
      location_id: l.locationId || null,
      quantity: l.amount,
      override_reason: withReason && l.exact && (l.amount ?? 0) > (l.pos?.balance ?? 0) ? withReason : null,
    }));
    try {
      const res = await rpc<PostResult>('post_give', {
        org: org.organizationId,
        request_id: requestId.current,
        lines,
        reference: reference.trim() || null,
      });
      requestId.current = crypto.randomUUID();
      setCart({});
      setReference('');
      setNeedReason(null);
      setReason('');
      await refresh();
      toast(res.duplicate ? 'That was already saved.' : `Done. Stock is updated${res.overrides ? ' and marked for a recount' : ''}.`, {
        label: 'Undo',
        run: () => {
          void rpc('reverse_transaction', {
            org: org.organizationId,
            request_id: crypto.randomUUID(),
            txn: res.transaction_id,
            reason: 'Undone right after saving',
          })
            .then(() => refresh())
            .then(() => toast('Undone. Stock is back as it was.'))
            .catch((e) => toast(friendlyError(e)));
        },
      });
    } catch (e) {
      if (e instanceof PostError && e.code === 'SS001') {
        setNeedReason(e.message);
      } else {
        setError(friendlyError(e));
        setNeedReason(null);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="head">
        <div>
          <h1>{giveLabel}</h1>
        </div>
      </div>
      <div className="co">
        <div>
          {((boxes && boxes.length > 0) || canEditCatalog) && (
            <section className="card" style={{ marginBottom: 14 }} aria-labelledby="boxes-h">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <h2 id="boxes-h" style={{ margin: 0 }}>
                  Boxes and bags
                </h2>
                {canEditCatalog && (
                  <button className="btn alt sm" onClick={() => setEditingBox({ box: null })}>
                    New box
                  </button>
                )}
              </div>
              {(!boxes || boxes.length === 0) && (
                <p className="sub" style={{ marginBottom: 0 }}>
                  Hand out the same bag every time? Save it once, then add it with one tap. You can also fill the cart and choose “Save the cart as a box”.
                </p>
              )}
              {boxes && boxes.length > 0 && (
                <ul style={{ display: 'grid', gap: 8, marginTop: 12 }}>
                  {boxes.map((b) => {
                    const inCart = boxesIn[b.id] ?? 0;
                    const empty = b.lines.length === 0;
                    return (
                      <li key={b.id}>
                        <div
                          className={`boxrow${inCart > 0 ? ' is-in' : ''}`}
                          role="button"
                          tabIndex={0}
                          aria-disabled={empty}
                          aria-label={`Add ${b.name} to the cart`}
                          onClick={() => !empty && addBox(b)}
                          onKeyDown={(e) => {
                            if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget && !empty) {
                              e.preventDefault();
                              addBox(b);
                            }
                          }}
                        >
                          <div className="grow" style={{ minWidth: 0 }}>
                            <b>{b.name}</b>
                            <small style={{ display: 'block', color: 'var(--mute)' }}>
                              {boxSummary(b, (id) => data.items.find((i) => i.id === id)?.name) || 'Empty'}
                            </small>
                          </div>
                          {inCart > 0 && <span className="badge" aria-label={`${inCart} in the cart`}>{inCart}</span>}
                          <span className="muted" aria-hidden="true">×</span>
                          <label className="sr-only" htmlFor={`bc-${b.id}`}>
                            How many {b.name} each tap adds
                          </label>
                          <input
                            id={`bc-${b.id}`}
                            inputMode="numeric"
                            value={boxCount[b.id] ?? '1'}
                            onClick={(e) => e.stopPropagation()}
                            onKeyDown={(e) => e.stopPropagation()}
                            onChange={(e) => setBoxCount((c) => ({ ...c, [b.id]: e.target.value }))}
                          />
                          {canEditCatalog && (
                            <button
                              type="button"
                              className="subtle"
                              aria-label={`Edit ${b.name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingBox({ box: b });
                              }}
                            >
                              Edit
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
              {boxes && boxes.length > 0 && (
                <p className="sub" style={{ margin: '8px 0 0', fontSize: 13 }}>
                  Tap a box to add it. Tap again for more, or type a number first.
                </p>
              )}
            </section>
          )}
          <label className="sr-only" htmlFor="give-search">
            Search items
          </label>
          <input id="give-search" placeholder="Search items" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 12 }} />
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
          {tiles.length === 0 && (
            <p className="notice">
              Nothing to give out yet. Items appear here once they have been received or counted in a place that can be given out from.
            </p>
          )}
          <ul className="tiles">
            {tiles.map(({ item, pos, locationId }) => {
              const key = keyOf(item!.id, locationId);
              const count = cart[key];
              const level = data.levels
                .filter((l) => l.item_id === item!.id)
                .sort((a, b) => b.observed_at.localeCompare(a.observed_at))[0];
              return (
                <li key={key}>
                  <button className="tile" style={{ width: '100%' }} onClick={() => add(item!.id, locationId)}>
                    {count && <span className="badge" aria-label={`${count} in the cart`}>{count}</span>}
                    <b>{item!.name}</b>
                    <small>{[variantText(item!), locationId ? locName(locationId) : ''].filter(Boolean).join(' · ')}</small>
                    <span className="tile-foot">
                      {pos ? (
                        <>
                          <StockPill positions={[pos]} />
                          <b className="tile-qty">
                            {fmtQty(pos.balance)} {pos.unit}
                          </b>
                        </>
                      ) : level ? (
                        <>
                          <LevelPill level={level.level} />
                          <small>not counted</small>
                        </>
                      ) : (
                        <small>not counted</small>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="card sticky">
          <h2>In the cart</h2>
          {cartLines.length === 0 ? (
            <p className="sub">Nothing yet. Pick items from the left.</p>
          ) : (
            <ul>
              {cartLines.map((l) => (
                <li key={l.key} className="row" style={{ flexWrap: 'wrap' }}>
                  <div className="grow">
                    <b>{l.item!.name}</b>
                    <small>
                      {[variantText(l.item!), locName(l.locationId)].filter(Boolean).join(' · ')}
                    </small>
                    {isWeightUnit(l.item!.unit) && !l.piece && <small>Sold by weight: type how many {l.item!.unit} you are handing over</small>}
                    {l.piece && l.amount !== null && (
                      <small>
                        {fmtQty(l.amount)} {l.item!.unit} in all, at {fmtQty(l.piece)} {l.item!.unit} each
                      </small>
                    )}
                    {!l.exact &&<small>No stock is recorded for this, so it is noted in the history only</small>}
                    {l.exact && (l.amount ?? 0) > (l.pos?.balance ?? 0) && (
                      <span className="warn">Records show {fmtQty(l.pos?.balance ?? 0)}. You will be asked why.</span>
                    )}
                  </div>
                  <div className="step">
                    <button aria-label={`One fewer ${l.item!.name}`} onClick={() => setCart((c) => step(c, l.key, -1))}>
                      −
                    </button>
                    <label className="sr-only" htmlFor={`gq-${l.key}`}>
                      Quantity of {l.item!.name}
                    </label>
                    <input
                      id={`gq-${l.key}`}
                      style={{ width: 64, textAlign: 'center' }}
                      inputMode="decimal"
                      value={l.qty}
                      onChange={(e) => setCart((c) => ({ ...c, [l.key]: e.target.value }))}
                    />
                    <button aria-label={`One more ${l.item!.name}`} onClick={() => setCart((c) => step(c, l.key, 1))}>
                      +
                    </button>
                    <span className="unit-tag">{l.piece ? 'pieces' : l.item!.unit}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {canEditCatalog && cartLines.length > 0 && (
            <button type="button" className="linkbtn" onClick={() => setEditingBox({ box: null, lines: cartAsBox() })}>
              Save the cart as a box
            </button>
          )}
          <label htmlFor="give-ref">Reference (optional, such as a case number)</label>
          <input id="give-ref" value={reference} onChange={(e) => setReference(e.target.value)} />
          <p className="sub">Please do not enter names or personal details</p>
          {error && (
            <p className="notice error" role="alert">
              {error}
            </p>
          )}
          <button
            className="btn seed"
            style={{ width: '100%', marginTop: 12, minHeight: 54, fontSize: 17 }}
            disabled={!complete || busy}
            onClick={() => void submit()}
          >
            Finish
          </button>
        </div>
      </div>

      {editingBox && (
        <BoxEditor
          box={editingBox.box}
          initialLines={editingBox.lines}
          onClose={() => setEditingBox(null)}
          onSaved={() => {
            setEditingBox(null);
            void reloadBoxes();
          }}
        />
      )}

      {needReason && (
        <Modal title="More than the records show" onClose={() => setNeedReason(null)}>
          <p>
            {overLines.length === 1 ? 'One item is' : `${overLines.length} items are`} being given out beyond what is recorded. This
            can happen when stock was received but not logged. Tell us why so the next person can recount.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (reason.trim() && !busy) void submit(reason.trim());
            }}
          >
            <label htmlFor="override-reason">Reason</label>
            <input
              id="override-reason"
              value={reason}
              placeholder="More on the shelf than we recorded"
              onChange={(e) => setReason(e.target.value)}
            />
            <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
              <button className="btn" disabled={!reason.trim() || busy}>
                Continue
              </button>
              <button type="button" className="btn alt" onClick={() => setNeedReason(null)}>
                Go back
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

function step(cart: Record<string, string>, key: string, d: number): Record<string, string> {
  const next = (parseQty(cart[key] ?? '0') ?? 0) + d;
  const copy = { ...cart };
  if (next <= 0) delete copy[key];
  else copy[key] = String(next);
  return copy;
}
