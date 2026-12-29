import { useEffect, useMemo, useRef, useState } from 'react';
import { fmtQty, hasManyPlaces, isWeightUnit, parseQty, useStock, variantText } from '../lib/stock';
import { friendlyError, rpc, type PostResult } from '../lib/post';
import { LevelPill, StockPill, useToast } from '../components/ui';
import { BoxEditor, boxSummary } from '../components/Boxes';
import { ScanFlow, ScanRow } from '../components/ScanFlow';
import { useBoxes, type Box } from '../lib/boxes';
import { SuggestEntry, type SuggestedLine } from '../components/SuggestEntry';
import { suggestEnabled } from '../lib/suggest';
import type { ReceiveFields } from '../lib/org';

const keyOf = (itemId: string, locationId: string) => `${itemId}|${locationId}`;
// Giving out collects none of the receiving details
const noReceiveFields: ReceiveFields = { donor: 'off', level: 'off', where: 'off', minimum: 'off', expiry: 'off', frozen: 'off' };

export function GiveOut() {
  const { org, data, refresh, canEditCatalog } = useStock();
  const toast = useToast();
  const { boxes, reload: reloadBoxes } = useBoxes(org.organizationId);
  // The box being made or changed (null box = a new one), and how many of each box to add
  const [editingBox, setEditingBox] = useState<{ box: Box | null; lines?: { item_id: string; quantity: number }[] } | null>(null);
  // How many of each box are in the cart right now, for the badge on its row
  const [boxesIn, setBoxesIn] = useState<Record<string, number>>({});
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('all');
  const [cart, setCart] = useState<Record<string, string>>({});
  const [reference, setReference] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scanned, setScanned] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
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
  const recipientMode = org.giveFields.recipient;
  const complete =
    cartLines.length > 0 &&
    (recipientMode !== 'required' || reference.trim() !== '') &&
    cartLines.every((l) => (l.amount ?? 0) > 0 && (l.piece !== null || isWeightUnit(l.item!.unit) || Number.isInteger(l.n ?? 0)));

  function add(itemId: string, locationId: string, units = 1) {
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
    setCart((cur) => ({ ...cur, [key]: String((parseQty(cur[key] ?? '0') ?? 0) + units) }));
  }

  // Each scan of a package adds one of that item to the cart (a case adds the whole case), from the place that has the most of it
  function scanAdd(item: { id: string }, units = 1) {
    const best = data.positions
      .filter((p) => p.item_id === item.id && distributable.has(p.location_id))
      .sort((x, y) => y.balance - x.balance)[0];
    setScanned((cur) => (cur.includes(item.id) ? cur : [...cur, item.id]));
    add(item.id, best?.location_id ?? '', units);
  }

  // Photo or voice entry: each checked line goes into the cart from the place that has the most of it, like a scan does.
  // A reference said out loud (initials or a case number) fills "Given to" while it is empty or still the spoken one.
  const [suggestRound, setSuggestRound] = useState(0);
  const spokenRef = useRef('');
  function addSpoken(found: SuggestedLine[]) {
    setCart((cur) => {
      const next = { ...cur };
      for (const f of found) {
        const best = data.positions
          .filter((p) => p.item_id === f.item.id && distributable.has(p.location_id))
          .sort((x, y) => y.balance - x.balance)[0];
        const key = keyOf(f.item.id, best?.location_id ?? '');
        next[key] = String(Math.round(((parseQty(next[key] ?? '0') ?? 0) + f.qty) * 1000) / 1000);
      }
      return next;
    });
  }
  function referenceHeard(r: string) {
    if (reference.trim() === '' || reference === spokenRef.current) {
      spokenRef.current = r;
      setReference(r);
    }
  }

  // One tap puts everything in a box into the cart; the count on the row can also be typed. Each item comes from the place that has the most of it.
  function changeBox(box: Box, delta: number) {
    if (delta === 0) return;
    const adds = box.lines
      .map((l) => {
        const item = data.items.find((i) => i.id === l.item_id);
        if (!item) return null;
        const best = data.positions
          .filter((p) => p.item_id === item.id && distributable.has(p.location_id))
          .sort((x, y) => y.balance - x.balance)[0];
        return { key: keyOf(item.id, best?.location_id ?? ''), amount: Math.round(l.quantity * delta * 1000) / 1000 };
      })
      .filter((x): x is { key: string; amount: number } => x !== null);
    setCart((cur) => {
      const next = { ...cur };
      for (const a of adds) {
        const v = Math.round(((parseQty(next[a.key] ?? '0') ?? 0) + a.amount) * 1000) / 1000;
        if (v <= 0) delete next[a.key];
        else next[a.key] = String(v);
      }
      return next;
    });
    setBoxesIn((c) => ({ ...c, [box.id]: Math.max(0, (c[box.id] ?? 0) + delta) }));
    const skipped = box.lines.length - adds.length;
    if (skipped > 0) toast(`${skipped} ${skipped === 1 ? 'item is' : 'items are'} not available here and left out.`);
  }
  // The cart, one line per item, as the start of a new box
  const cartAsBox = () => {
    const sums = new Map<string, number>();
    for (const l of cartLines) if (l.n !== null && l.n > 0) sums.set(l.itemId, (sums.get(l.itemId) ?? 0) + l.n);
    return [...sums.entries()].map(([item_id, quantity]) => ({ item_id, quantity }));
  };

  async function submit() {
    setBusy(true);
    setError('');
    const lines = cartLines.map((l) => ({
      item_id: l.itemId,
      location_id: l.locationId || null,
      quantity: l.amount,
      // More than the record shows usually means more is on the shelf than was written down, so no reason is asked for
      override_reason: l.exact && (l.amount ?? 0) > (l.pos?.balance ?? 0) ? 'More on the shelf than recorded' : null,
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
      spokenRef.current = '';
      setSuggestRound((r) => r + 1);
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
      setError(friendlyError(e));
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
      <div className={suggestEnabled && data.items.length > 0 ? 'co co-voice' : 'co'}>
        <div className="co-main">
          {suggestEnabled && data.items.length > 0 && (
            <SuggestEntry
              key={suggestRound}
              mode="give"
              organizationId={org.organizationId}
              items={data.items}
              rf={noReceiveFields}
              canEditCatalog={false}
              showValue={false}
              donorKnown={false}
              recipientMode={recipientMode}
              recipientKnown={reference.trim() !== ''}
              onRecipientHeard={referenceHeard}
              onAdd={addSpoken}
            />
          )}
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
                  Save a bag you hand out often, then add it in one tap.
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
                          onClick={() => !empty && changeBox(b, 1)}
                          onKeyDown={(e) => {
                            if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget && !empty) {
                              e.preventDefault();
                              changeBox(b, 1);
                            }
                          }}
                        >
                          <div className="grow" style={{ minWidth: 0 }}>
                            <b>{b.name}</b>
                            <small style={{ display: 'block', color: 'var(--mute)' }}>
                              {boxSummary(b, (id) => data.items.find((i) => i.id === id)?.name) || 'Empty'}
                            </small>
                          </div>
                          <span className="cnt">
                            {inCart > 0 && (
                              <>
                                <label className="sr-only" htmlFor={`bc-${b.id}`}>
                                  How many {b.name} in the cart
                                </label>
                                <input
                                  id={`bc-${b.id}`}
                                  inputMode="numeric"
                                  value={inCart}
                                  onClick={(e) => e.stopPropagation()}
                                  onKeyDown={(e) => e.stopPropagation()}
                                  onChange={(e) => {
                                    const n = Math.floor(parseQty(e.target.value) ?? 0);
                                    changeBox(b, Math.max(0, n) - inCart);
                                  }}
                                />
                              </>
                            )}
                          </span>
                          <span className="ed">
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
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}
          <label className="sr-only" htmlFor="give-search">
            Search items
          </label>
          <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            <input id="give-search" placeholder="Search items" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
            <button
              type="button"
              className="btn alt"
              onClick={() => {
                setScanned([]);
                setScanning(true);
              }}
            >
              Scan
            </button>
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
                      <small>More than the {fmtQty(l.pos?.balance ?? 0)} on record</small>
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
          {recipientMode === 'off' ? (
            <>
              <label htmlFor="give-ref">Reference (optional, such as a case number)</label>
              <input id="give-ref" value={reference} onChange={(e) => setReference(e.target.value)} />
              <p className="sub">Please do not enter names or personal details</p>
            </>
          ) : (
            <>
              <label htmlFor="give-ref">
                Given to{recipientMode === 'optional' ? ' (optional)' : ''}
              </label>
              <input
                id="give-ref"
                value={reference}
                placeholder={`Initials, or a ${org.recipientNoun || 'client'} or case number`}
                required={recipientMode === 'required'}
                onChange={(e) => setReference(e.target.value)}
              />
              <p className="sub">Initials or a number, please not a full name</p>
            </>
          )}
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

      {scanning && (
        <ScanFlow
          title="Scan what is going out"
          onClose={() => setScanning(false)}
          onItem={scanAdd}
          summary={
            scanned.length > 0 ? (
              <ul className="scan-list" aria-label="Scanned so far">
                {scanned.map((id) => {
                  const item = data.items.find((i) => i.id === id);
                  const mine = cartLines.filter((l) => l.itemId === id);
                  const total = mine.reduce((s, l) => s + (l.n ?? 0), 0);
                  // One line is edited right here. An item that comes from several places is edited in the list behind.
                  return mine.length === 1 ? (
                    <ScanRow
                      key={id}
                      name={item?.name ?? ''}
                      unit={item?.unit ?? ''}
                      qty={mine[0].qty}
                      onChange={(qty) => setCart((c) => ({ ...c, [mine[0].key]: qty }))}
                    />
                  ) : (
                    <ScanRow key={id} name={item?.name ?? ''} unit={item?.unit ?? ''} qty={total > 0 ? fmtQty(total) : ''} />
                  );
                })}
              </ul>
            ) : null
          }
        />
      )}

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
