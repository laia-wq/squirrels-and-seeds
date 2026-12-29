import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { supabase } from '../lib/supabase';
import { ago, fmtQty, hasManyPlaces, itemMode, levelLabels, singular, useStock, variantText, weightNote, weightUnits, isWeightUnit } from '../lib/stock';
import { friendlyError, rpc } from '../lib/post';
import type { Batch, Item, Level, Location, Txn } from '../lib/types';
import { AddCategory, AddLocation, AttributeFields, cleanAttributes } from '../components/Catalog';
import { Drawer, LevelPill, Modal, Pill, StockPill, useToast } from '../components/ui';
import { MapView, useMapImage } from '../components/MapView';
import { ItemPicture, PictureChoice, mapPictureFor } from '../components/WherePicture';
import { spotList } from '../lib/places';
import { savePicture } from '../lib/pictures';
import { BarcodeScanner } from '../components/BarcodeScanner';
import { barcodesOf, linkBarcode, normalizeCode, parseUnits, unlinkBarcode, validCode, type ItemBarcode } from '../lib/barcodes';

/** A section title. Anything that needs explaining sits behind a small "?" so the page stays quiet. */
function Head({ title, hint, first }: { title: string; hint?: ReactNode; first?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="inv-head" style={{ marginTop: first ? 6 : 20 }}>
        <h3>{title}</h3>
        {hint && (
          <button type="button" className="sg-help" aria-expanded={open} aria-label={`About: ${title}`} onClick={() => setOpen((o) => !o)}>
            ?
          </button>
        )}
      </div>
      {open && (
        <div className="sg-helptext" role="note">
          {hint}
        </div>
      )}
    </>
  );
}

export function Inventory() {
  const { data, go, canEditCatalog, params } = useStock();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('all');
  const [loc, setLoc] = useState('all');
  const [kind, setKind] = useState<'all' | 'everyday' | 'longterm'>('all');
  const [selected, setSelected] = useState<string | null>(params.itemId ?? null);
  const [showSetup, setShowSetup] = useState(false);

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    // Group once by item, instead of searching every list again for every item
    const byItem = <T extends { item_id: string; location_id: string }>(list: T[]) => {
      const m = new Map<string, T[]>();
      for (const x of list) {
        if (loc !== 'all' && x.location_id !== loc) continue;
        const a = m.get(x.item_id);
        if (a) a.push(x);
        else m.set(x.item_id, [x]);
      }
      return m;
    };
    const pos = byItem(data.positions);
    const lev = byItem(data.levels);
    const nts = byItem(data.notes);
    const states = new Map(data.states.map((x) => [x.item_id, x]));
    return data.items
      .filter((i) => cat === 'all' || i.category_id === cat)
      .map((item) => {
        const mode = itemMode(item, data.categories);
        return {
          item,
          mode,
          positions: pos.get(item.id) ?? [],
          levels: lev.get(item.id) ?? [],
          notes: nts.get(item.id) ?? [],
          state: states.get(item.id),
        };
      })
      .filter((r) => {
        const hay = `${r.item.name} ${variantText(r.item)} ${r.notes.map((n) => n.note).join(' ')}`.toLowerCase();
        if (!hay.includes(s)) return false;
        if (loc === 'all') return true;
        return r.positions.length > 0 || r.levels.length > 0 || r.notes.length > 0;
      })
      // Items with nothing left stay on the list but sink to the bottom.
      .sort((a, b) => Number(isOut(a.positions)) - Number(isOut(b.positions)) || a.item.name.localeCompare(b.item.name));
  }, [data, q, cat, loc]);

  // Two inventories in one: everyday stock that comes and goes, and long-term stock (frozen, shelf-stable) that sits.
  // Shown apart as soon as any item is marked long-term.
  const hasLong = data.items.some((i) => i.stock_kind === 'longterm');
  const sections = (() => {
    if (!hasLong || kind !== 'all') {
      return [{ key: 'one', title: '', note: '', rows: hasLong ? rows.filter((r) => (r.item.stock_kind === 'longterm') === (kind === 'longterm')) : rows }];
    }
    return [
      { key: 'day', title: 'Everyday stock', note: 'Comes in and goes out all the time', rows: rows.filter((r) => r.item.stock_kind !== 'longterm') },
      { key: 'long', title: 'Long-term stock', note: 'Frozen and shelf-stable food that sits for a while', rows: rows.filter((r) => r.item.stock_kind === 'longterm') },
    ].filter((s) => s.rows.length > 0);
  })();
  const needsSetup = data.locations.length === 0 || data.categories.length === 0;
  const hasExact = data.items.length > 0;
  const manyPlaces = hasManyPlaces(data.locations);

  return (
    <>
      <div className="head">
        <div>
          <h1>Inventory</h1>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {hasExact && (
            <>
              <button className="btn alt" onClick={() => go('count')}>
                Stock check
              </button>
              {manyPlaces && (
                <button className="btn alt" onClick={() => go('move')}>
                  Move stock
                </button>
              )}
            </>
          )}
          <button className="btn" onClick={() => go('receive')}>
            Receive
          </button>
        </div>
      </div>

      {needsSetup && canEditCatalog && (
        <div className="grid" style={{ marginBottom: 16 }}>
          <p className="notice">Let’s set up the basics: at least one place for stock and one category</p>
          {data.locations.length === 0 && <AddLocation firstPlace />}
          {data.categories.length === 0 && <AddCategory />}
        </div>
      )}
      {needsSetup && !canEditCatalog && (
        <p className="notice">A staff member needs to add places and categories before stock can be recorded</p>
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
          <input id="inv-search" placeholder="Where is it? Search items and notes" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {manyPlaces && (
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
        )}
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
      {hasLong && (
        <div className="seg kind-seg" role="group" aria-label="Kind of stock">
          {(
            [
              ['all', 'All stock'],
              ['everyday', 'Everyday'],
              ['longterm', 'Long-term'],
            ] as const
          ).map(([k, label]) => (
            <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>
              {label}
            </button>
          ))}
        </div>
      )}

      <div className="card" style={{ padding: '8px 14px' }}>
        {sections.every((s) => s.rows.length === 0) && (
          <p className="sub" style={{ padding: 16 }}>
            {data.items.length === 0 ? 'No items yet. Receive something to add the first one.' : 'Nothing matches. Try a shorter search.'}
          </p>
        )}
        {sections.map((sec) => (
        <div key={sec.key}>
        {sec.title && (
          <div style={{ padding: '10px 4px 2px' }}>
            <h3 style={{ margin: 0 }}>{sec.title}</h3>
            <small style={{ color: 'var(--mute)' }}>
              {sec.rows.length} {sec.rows.length === 1 ? 'item' : 'items'}
            </small>
          </div>
        )}
        <ul className="inv-list">
          {sec.rows.map(({ item, mode, positions, levels, notes, state }) => {
            const total = positions.reduce((sum, p) => sum + p.balance, 0);
            // Say Low once: a low count and a Low level are the same message.
            const countLow = item.minimum !== null && positions.length > 0 && total > 0 && total <= item.minimum;
            const stale = state?.state === 'check';
            const lowestLevel = levels.length
              ? (['out', 'low', 'okay', 'plenty', 'unknown'] as Level[]).find((lv) => levels.some((l) => l.level === lv))
              : undefined;
            return (
              <li key={item.id}>
                <button className="row click" onClick={() => setSelected(item.id)}>
                  <div className="grow">
                    <b>{item.name}</b>
                    {variantText(item) && <span style={{ color: 'var(--mute)' }}> · {variantText(item)}</span>}
                    <small>
                      {[
                        categoryName(data.categories, item),
                        notes.length > 0 ? `${notes[0].note}${notes.length > 1 ? ` (+${notes.length - 1} more)` : ''}` : '',
                        positions.length === 0 && levels.length === 0 && notes.length === 0
                          ? mode === 'not_tracked'
                            ? 'not tracked'
                            : 'nothing recorded yet'
                          : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                      {/* With several places, how many are at each: bold numbers, with a thin line between places */}
                      {manyPlaces && positions.length > 1 && (
                        <>
                          {' · '}
                          {positions.map((p) => (
                            <span key={p.location_id} className="loc">
                              {locationName(data.locations, p.location_id)} <b>{fmtQty(p.balance)}</b>
                            </span>
                          ))}
                        </>
                      )}
                    </small>
                  </div>
                  {countLow && <Pill tone="low">Low</Pill>}
                  <StockPill positions={positions} />
                  {lowestLevel && !(lowestLevel === 'low' && countLow) ? (
                    <LevelPill level={lowestLevel} stale={stale && positions.length === 0} />
                  ) : (
                    !lowestLevel && mode === 'approximate' && positions.length === 0 && <LevelPill level="unknown" />
                  )}
                  <div className="qty">
                    {positions.length > 0 ? fmtQty(total) : '–'}
                    <small>{positions.length > 0 || mode === 'exact' ? item.unit : 'not counted'}</small>
                    {positions.length > 0 && weightNote(item, total) && <small>{weightNote(item, total)}</small>}
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
        </div>
        ))}
      </div>

      {selected && <ItemDrawer itemId={selected} onClose={() => setSelected(null)} />}
    </>
  );
}

// The best-before dates of what was received, soonest first. It only appears for items that were received with a date.
// Give-outs are not matched to a batch, so this says what came in, not exactly what is left of each batch.
// Only the batches worth a look (past their date, or within a week) and the next few are listed; the rest are one tap away.
function BatchList({ itemId, locations }: { itemId: string; locations: Location[] }) {
  const { data } = useStock();
  const [batches, setBatches] = useState<Batch[] | null>(null);
  const [showAll, setShowAll] = useState(false);
  useEffect(() => {
    let live = true;
    void supabase
      .from('batch_expiry')
      .select('line_id,item_id,location_id,quantity,unit,expires_on,frozen_on,received_at')
      .eq('item_id', itemId)
      .order('expires_on')
      .limit(60)
      .then(({ data: rows, error }) => {
        if (live) setBatches(error ? [] : ((rows ?? []) as Batch[]).map((b) => ({ ...b, quantity: Number(b.quantity) })));
      });
    return () => {
      live = false;
    };
  }, [itemId, data.positions]);
  if (!batches || batches.length === 0) return null;
  const today = new Date().toISOString().slice(0, 10);
  const weekAhead = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const look = batches.filter((b) => b.expires_on <= weekAhead);
  const later = batches.filter((b) => b.expires_on > weekAhead);
  const shown = showAll ? batches : [...look.slice(0, 4), ...(look.length > 4 ? [] : later.slice(0, look.length > 0 ? 1 : 2))];
  // The place is only worth saying when the batches are spread over more than one
  const showPlace = hasManyPlaces(locations) && new Set(batches.map((b) => b.location_id)).size > 1;
  const hidden = batches.length - shown.length;
  return (
    <>
      <Head title="Best-before dates" hint="Dates of what came in, soonest first. Give-outs aren’t matched to a batch, so check the shelf for what’s left." />
      <p className="sub" style={{ fontSize: 13, margin: '4px 0 0' }}>
        {look.length > 0 ? `${look.length} ${look.length === 1 ? 'batch needs' : 'batches need'} a look` : 'Nothing is close to its date'}
      </p>
      <div className="card" style={{ margin: '10px 0 18px', padding: '6px 14px' }}>
        {shown.map((b) => (
          <div key={b.line_id} className="row">
            <div className="grow">
              <b>{b.expires_on}</b>
              <small>
                {fmtQty(b.quantity)} {b.unit ?? ''} · {ago(b.received_at)}
                {b.frozen_on ? ` · frozen ${b.frozen_on}` : ''}
                {b.location_id && showPlace ? ` · ${locationName(locations, b.location_id)}` : ''}
              </small>
            </div>
            {b.expires_on < today ? <Pill tone="out">Past date</Pill> : b.expires_on <= weekAhead ? <Pill tone="low">Soon</Pill> : null}
          </div>
        ))}
        {(hidden > 0 || (showAll && batches.length > look.length + 2)) && (
          <div style={{ padding: '8px 0 4px' }}>
            <button type="button" className="linkbtn" onClick={() => setShowAll((s) => !s)}>
              {showAll ? 'Show fewer' : `Show ${hidden} more`}
            </button>
          </div>
        )}
      </div>
    </>
  );
}

const isOut = (positions: { balance: number }[]) => positions.length > 0 && positions.reduce((s, p) => s + p.balance, 0) <= 0;

function categoryName(categories: { id: string; name: string }[], item: Item) {
  return categories.find((c) => c.id === item.category_id)?.name ?? '';
}
function locationName(locations: Location[], id: string | null) {
  return locations.find((l) => l.id === id)?.name ?? 'a restricted place';
}

export function ItemDrawer({ itemId, onClose }: { itemId: string; onClose: () => void }) {
  const { data, go, refresh, org, canEditCatalog } = useStock();
  const toast = useToast();
  const manyPlaces = hasManyPlaces(data.locations);
  const item = data.items.find((i) => i.id === itemId);
  const [history, setHistory] = useState<Txn[] | null>(null);
  const [removing, setRemoving] = useState(false);
  const [allHistory, setAllHistory] = useState(false);
  // With several places, one is shown at a time. It starts on the first place that has this item.
  const [chosenPlace, setPlaceId] = useState('');

  async function loadHistory() {
    const { data: rows } = await supabase
      .from('transactions')
      .select(
        'id, kind, created_at, created_by, helper_name, reference, note, reverses_id, transaction_lines!inner(item_id, description, quantity, unit, effect, from_location_id, to_location_id, override_reason, expected_quantity)',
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
  const state = data.states.find((s) => s.item_id === itemId);
  const stockLocs = data.locations.filter((l) => l.holds_stock);
  const oneAtATime = manyPlaces && stockLocs.length > 1;
  const placeId = chosenPlace || positions[0]?.location_id || stockLocs[0]?.id || '';
  const shownLocs = oneAtATime ? stockLocs.filter((l) => l.id === placeId) : stockLocs;
  const shownPositions = oneAtATime ? positions.filter((p) => p.location_id === placeId) : positions;
  const totalHere = shownPositions.reduce((s, p) => s + p.balance, 0);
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

  async function remove() {
    const { error } = await supabase.from('items').update({ archived_at: new Date().toISOString() }).eq('id', itemId);
    if (error) return toast('Could not delete it. ' + error.message);
    setRemoving(false);
    await refresh();
    toast(`${item?.name ?? 'Item'} was removed. Its history is kept.`);
    onClose();
  }

  async function observe(locationId: string, kind: 'level' | 'where', value: string, areaId?: string, showPicture?: boolean) {
    try {
      await rpc('post_observation', {
        org: org.organizationId,
        request_id: crypto.randomUUID(),
        observations: [
          {
            item_id: itemId,
            location_id: locationId,
            kind,
            ...(kind === 'level' ? { level: value } : { note: value, area_id: areaId || null, ...(showPicture ? { show_picture: true } : {}) }),
          },
        ],
      });
      await refresh();
      toast(kind === 'level' ? 'Level saved' : 'Note saved');
    } catch (e) {
      toast(friendlyError(e));
    }
  }

  // The item's own picture at a place (null removes it)
  async function ownPicture(locationId: string, picture: string | null) {
    try {
      await savePicture(org.organizationId, { kind: 'item', itemId, placeId: locationId }, picture);
      await refresh();
      toast(picture ? 'Picture saved' : 'Picture removed');
    } catch (e) {
      toast(friendlyError(e));
    }
  }

  return (
    <Drawer title={item.name} onClose={onClose}>
      <h2 style={{ fontSize: 26, margin: '18px 0 4px' }}>{item.name}</h2>
      <p className="sub" style={{ margin: '0 0 12px' }}>
        {[variantText(item), categoryName(data.categories, item)].filter(Boolean).join(' · ')}
        {` · counted in ${item.unit}`}
      </p>

      {/* How many comes first: it is what people look for. With several places, a tab for each */}
      {oneAtATime && (
        <div className="chips" role="group" aria-label="Place" style={{ marginBottom: 6 }}>
          {stockLocs.map((l) => (
            <button key={l.id} className="chip" aria-pressed={placeId === l.id} onClick={() => setPlaceId(l.id)}>
              {l.name}
              <b style={{ marginLeft: 6 }}>{fmtQty(positions.find((p) => p.location_id === l.id)?.balance ?? 0)}</b>
            </button>
          ))}
        </div>
      )}

      <>
        <Head title="How many" first />
        {shownPositions.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, margin: '6px 0 4px' }}>
            <span style={{ font: '700 38px Fraunces, Georgia, serif', lineHeight: 1 }}>{fmtQty(totalHere)}</span>
            <span className="sub" style={{ margin: 0 }}>
              {item.unit}
              {oneAtATime ? ` at ${locationName(data.locations, placeId)}` : ' in stock'}
            </span>
          </div>
        )}
        <div className="card" style={{ margin: '10px 0 18px', padding: '6px 14px' }}>
          {shownPositions.length === 0 && <p className="sub">Nothing recorded yet</p>}
          {shownPositions.map((p) => (
            <div key={p.location_id} className="row">
              <div className="grow">
                <b>{manyPlaces ? locationName(data.locations, p.location_id) : 'In stock'}</b>
                <small>
                  {p.counted_at ? `Counted ${ago(p.counted_at)}` : 'Not counted yet'}
                  {p.status === 'recount_needed' && ' · recount needed'}
                </small>
              </div>
              <StockPill positions={[p]} />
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
            {manyPlaces && (
              <button className="btn alt sm" onClick={() => go('move', { itemId })}>
                Move it
              </button>
            )}
          </div>
        </div>
      </>

      <BatchList itemId={itemId} locations={data.locations} />

      <>
        <Head
          title="How full is it?"
          hint={
            Object.keys(org.levelHints).length > 0 ? (
              <ul className="hints" style={{ margin: 0 }}>
                {(['out', 'low', 'okay', 'plenty'] as Level[])
                  .filter((k) => org.levelHints[k])
                  .map((k) => (
                    <li key={k}>
                      <b>{levelLabels[k]}:</b> {org.levelHints[k]}
                    </li>
                  ))}
              </ul>
            ) : (
              'A quick look at the shelf. Tap the level that fits. It goes stale after a while, so it gets rechecked.'
            )
          }
        />
        {stockLocs.length === 0 && <p className="sub">Add a place first</p>}
        {shownLocs.map((l) => {
          const lv = data.levels.find((x) => x.item_id === itemId && x.location_id === l.id);
          const staleLevel = lv ? Date.now() - new Date(lv.observed_at).getTime() > (state?.recheck_days ?? 30) * 86400000 : false;
          return (
            <div key={l.id} className="card" style={{ margin: '10px 0', padding: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <b>{manyPlaces ? l.name : 'Right now'}</b>
                {lv ? <LevelPill level={lv.level} stale={staleLevel} /> : <LevelPill level="unknown" />}
              </div>
              <small style={{ color: 'var(--mute)' }}>{lv ? `Checked ${ago(lv.observed_at)}` : 'Not checked yet'}</small>
              <div className="chips" style={{ marginTop: 10 }} role="group" aria-label={manyPlaces ? `Level at ${l.name}` : 'Level'}>
                {(['out', 'low', 'okay', 'plenty', 'unknown'] as Level[]).map((lv2) => (
                  <button key={lv2} className="chip" aria-pressed={lv?.level === lv2 && !staleLevel} onClick={() => void observe(l.id, 'level', lv2)}>
                    {levelLabels[lv2]}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </>

      <NoteEditor key={placeId} itemId={itemId} locations={shownLocs} manyPlaces={manyPlaces} onSave={(locId, text, areaId, showPicture) => observe(locId, 'where', text, areaId, showPicture)} onPicture={ownPicture} />

      {/* Staff settings for the item stay folded away, so the page starts with what people look for */}
      {canEditCatalog && (
        <details className="more item-settings">
          <summary>Item Settings</summary>
          <DetailsEditor item={item} />
          <PieceWeightEditor item={item} />
          <StockKindEditor item={item} />
          <BarcodesEditor item={item} />
          <MinimumEditor item={item} onSaved={() => undefined} />
        </details>
      )}

      {canEditCatalog && state?.state === 'short' && <PostNeed item={item} />}

      <Head title="History" />
      {history === null && <p className="sub">Loading…</p>}
      {history?.length === 0 && <p className="sub">Nothing recorded yet</p>}
      {(allHistory ? history : history?.slice(0, 6))?.map((t) => (
        <div key={t.id} className="hist">
          <div className="grow">
            <b>{describe(t, itemId, data.locations)}</b>
            <small>
              {ago(t.created_at)}
              {t.helper_name ? ` · by ${t.helper_name}` : ''}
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

      {history && history.length > 6 && (
        <button type="button" className="linkbtn" style={{ marginTop: 8 }} onClick={() => setAllHistory((s) => !s)}>
          {allHistory ? 'Show fewer' : `Show ${history.length - 6} more`}
        </button>
      )}

      {canEditCatalog && (
        <div style={{ marginTop: 28, paddingTop: 16, borderTop: '1px solid var(--line)' }}>
          <button className="btn alt sm danger-btn" onClick={() => setRemoving(true)}>
            Delete this item
          </button>
        </div>
      )}
      {removing && (
        <Modal title={`Delete ${item.name}?`} onClose={() => setRemoving(false)}>
          <p>
            It will leave the inventory and the give-out screen.
            {positions.some((p) => p.balance > 0) ? ' It still shows stock on record, so only delete it if that is no longer true.' : ''} Past
            donations and give-outs stay in the history, so your totals do not change
          </p>
          <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
            <button className="btn" onClick={() => void remove()}>
              Delete item
            </button>
            <button className="btn alt" onClick={() => setRemoving(false)}>
              Keep it
            </button>
          </div>
        </Modal>
      )}
    </Drawer>
  );
}

function NoteEditor(props: {
  itemId: string;
  locations: Location[];
  manyPlaces: boolean;
  onSave: (locationId: string, text: string, areaId?: string, showPicture?: boolean) => Promise<void>;
  // The item's own picture at a place; null removes it
  onPicture: (locationId: string, picture: string | null) => Promise<void>;
}) {
  const { data } = useStock();
  const toast = useToast();
  const [loc, setLoc] = useState(props.locations[0]?.id ?? '');
  const [text, setText] = useState('');
  const [areaId, setAreaId] = useState('');
  // Show the map's picture of the chosen spot with this item (on unless it is ticked off), or a picture chosen here
  const [showPic, setShowPic] = useState(true);
  const [ownNew, setOwnNew] = useState<string | null>(null);
  // Only notes for the place being shown
  const notes = data.notes.filter((n) => n.item_id === props.itemId && props.locations.some((l) => l.id === n.location_id));
  const spots = spotList(data.areas, loc);
  const shown = notes[0];
  // Older maps mark spots on the place's picture: a note pointing at one still highlights it there
  const pinnedNote = shown?.area_id && data.areas.find((a) => a.id === shown.area_id)?.x != null ? shown : undefined;
  const { image } = useMapImage(pinnedNote ? pinnedNote.location_id : undefined);
  // The picture choice only comes up once a spot is chosen that has a picture on the map (its own, or its place's)
  const mapPic = areaId ? mapPictureFor(data.locations, data.areas, loc, areaId) : null;
  const ownSaved = data.photos.some((p) => p.item_id === props.itemId && p.location_id === loc);
  if (props.locations.length === 0) return null;
  return (
    <>
      <Head title="Where to find it" />
      {notes.map((n) => (
        <p key={n.location_id} style={{ margin: '6px 0' }}>
          {props.manyPlaces && props.locations.length > 1 && <b>{props.locations.find((l) => l.id === n.location_id)?.name}: </b>}
          {n.note}{' '}
          <small style={{ color: 'var(--mute)' }}>noted {ago(n.observed_at)}</small>
        </p>
      ))}
      {pinnedNote && image && (
        <div style={{ margin: '8px 0 12px' }}>
          <MapView image={image} areas={data.areas.filter((a) => a.location_id === pinnedNote.location_id)} highlightId={pinnedNote.area_id ?? undefined} label="Where it is on the map" />
        </div>
      )}
      {notes.map((n) => (
        <ItemPicture key={'pic' + n.location_id} itemId={props.itemId} placeId={n.location_id} note={n} />
      ))}
      {notes.length === 0 && ownSaved && <ItemPicture itemId={props.itemId} placeId={loc} />}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!loc || !(text.trim() || areaId)) return;
          void (async () => {
            // The item's own picture is saved first, so it shows as soon as the note does
            if (ownNew) await props.onPicture(loc, ownNew);
            await props.onSave(loc, text.trim(), areaId || undefined, Boolean(mapPic) && showPic && !ownNew && !ownSaved);
            setShowPic(true);
            setText('');
            setAreaId('');
            setOwnNew(null);
          })();
        }}
      >
        {/* The place is already chosen at the top of the panel, so it is only asked when several are shown */}
        {props.manyPlaces && props.locations.length > 1 && (
          <>
            <label className="sr-only" htmlFor="note-loc">Place</label>
            <select id="note-loc" value={loc} onChange={(e) => { setLoc(e.target.value); setAreaId(''); setOwnNew(null); }}>
              {props.locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </>
        )}
        {spots.length > 0 && (
          <>
            <label className="sr-only" htmlFor="note-area">Spot</label>
            <select id="note-area" value={areaId} style={{ marginBottom: 8 }} onChange={(e) => { setAreaId(e.target.value); setOwnNew(null); }}>
              <option value="">Spot</option>
              {spots.map((s) => (
                <option key={s.area.id} value={s.area.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </>
        )}
        {/* Offered only for a spot that has a picture on the map */}
        <PictureChoice
          mapPic={mapPic}
          show={showPic}
          onShow={setShowPic}
          ownSaved={Boolean(mapPic) && ownSaved}
          itemId={props.itemId}
          placeId={loc}
          ownNew={ownNew}
          onOwn={setOwnNew}
          onRemoveSaved={() => void props.onPicture(loc, null)}
          onError={toast}
        />
        {/* With spots on the map, more detail is only asked once a spot is picked; with none, it is the only way to say where */}
        {(spots.length === 0 || areaId) && (
          <div className="addspot">
            <label className="sr-only" htmlFor="note-text">{spots.length > 0 ? 'More detail' : 'Where exactly?'}</label>
            <input id="note-text" value={text} placeholder={spots.length > 0 ? 'More detail' : 'Closet B, shelf 2'} onChange={(e) => setText(e.target.value)} />
            <button className="btn alt sm" disabled={!text.trim() && !areaId}>
              Save
            </button>
          </div>
        )}
      </form>
    </>
  );
}
// Everyday stock comes in and goes out all the time. Long-term stock (frozen food, shelf-stable goods) sits for a while.
// Once any item is long-term, the inventory shows the two apart, like two inventories.
export function StockKindEditor({ item }: { item: Item }) {
  const { refresh } = useStock();
  const toast = useToast();
  const kind = item.stock_kind ?? 'everyday';
  async function choose(next: 'everyday' | 'longterm') {
    if (next === kind) return;
    const { error } = await supabase.from('items').update({ stock_kind: next }).eq('id', item.id);
    if (error) return toast('Could not save. ' + error.message);
    await refresh();
    toast(next === 'longterm' ? 'Moved to long-term stock.' : 'Moved to everyday stock.');
  }
  return (
    <>
      <Head title="Kind of stock" hint="Everyday stock goes in and out all the time. Long-term stock, like frozen food, stays a while. They’re listed apart." />
      <div className="chips" role="group" aria-label="Kind of stock">
        <button type="button" className="chip" aria-pressed={kind === 'everyday'} onClick={() => void choose('everyday')}>
          Everyday
        </button>
        <button type="button" className="chip" aria-pressed={kind === 'longterm'} onClick={() => void choose('longterm')}>
          Long-term
        </button>
      </div>
    </>
  );
}

// The barcodes that find this item when scanned. Every brand or size can have its own. Scanning here links a barcode
// straight to this item, so a shelf of one product is taught in a minute, and a wrong link can be removed.
function BarcodesEditor({ item }: { item: Item }) {
  const { org } = useStock();
  const toast = useToast();
  const [codes, setCodes] = useState<ItemBarcode[] | null>(null);
  const [scanning, setScanning] = useState(false);
  const [message, setMessage] = useState('');
  const [again, setAgain] = useState(0);
  const [unitsText, setUnitsText] = useState('1');
  const units = parseUnits(unitsText);

  useEffect(() => {
    let live = true;
    setCodes(null);
    barcodesOf(item.id)
      .then((list) => live && setCodes(list))
      .catch(() => live && setCodes([]));
    return () => {
      live = false;
    };
  }, [item.id, again]);

  async function onCode(raw: string) {
    const code = normalizeCode(raw);
    if (!validCode(code)) return setMessage('That does not look like a barcode.');
    if (codes?.some((c) => c.code === code)) return setMessage('That barcode is already linked to this item.');
    if (units === null) return setMessage('Enter how many one scan adds first, a whole number from 1 to 1000.');
    const problem = await linkBarcode(org.organizationId, item.id, code, units);
    if (problem) return setMessage(problem);
    setMessage(`Linked ${code}${units > 1 ? ` as a case of ${units}` : ''}. Scan another, or press Done.`);
    setAgain((n) => n + 1);
  }

  async function remove(c: ItemBarcode) {
    if (!(await unlinkBarcode(c.id))) return toast('Could not remove that barcode.');
    setAgain((n) => n + 1);
    toast('Barcode removed.');
  }

  return (
    <>
      <Head title="Barcodes" hint={`Scanning one adds ${item.name}. Each brand or size can have its own, and a case barcode adds the whole case.`} />
      {codes && codes.length > 0 && (
        <ul className="scan-list" aria-label="Linked barcodes">
          {codes.map((c) => (
            <li key={c.id}>
              <span>
                {c.code}
                {c.units > 1 && <b> · adds {c.units}</b>}
              </span>
              <button type="button" className="linkbtn" aria-label={`Remove barcode ${c.code}`} onClick={() => void remove(c)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {codes?.length === 0 && <p className="sub">None yet</p>}
      <button type="button" className="btn alt sm" style={{ marginTop: 10 }} onClick={() => setScanning(true)}>
        Scan a barcode for this item
      </button>
      {scanning && (
        <BarcodeScanner
          title={`Scan for ${item.name}`}
          onClose={() => {
            setScanning(false);
            setMessage('');
          }}
          onCode={(c) => void onCode(c)}
          message={message}
        >
          <label htmlFor="bc-units">How many does one scan add?</label>
          <input
            id="bc-units"
            inputMode="numeric"
            value={unitsText}
            aria-invalid={units === null}
            onChange={(e) => setUnitsText(e.target.value)}
            style={{ maxWidth: 110 }}
          />
          <p className="sub" style={{ margin: '4px 0 0' }}>
            1 for one package. For a case, how many are inside.
          </p>
        </BarcodeScanner>
      )}
    </>
  );
}

// A simple goal: "keep at least this many". Below it the item shows up as running low.
function MinimumEditor({ item, onSaved }: { item: Item; onSaved: () => void }) {
  const { refresh } = useStock();
  const toast = useToast();
  const [value, setValue] = useState(item.minimum === null ? '' : String(item.minimum));
  const n = value.trim() === '' ? null : Number(value.replace(',', '.'));
  const valid = n === null || (Number.isFinite(n) && n >= 0);

  async function save() {
    const { error } = await supabase.from('items').update({ minimum: n }).eq('id', item.id);
    if (error) return toast('Could not save. ' + error.message);
    await refresh();
    toast(n === null ? 'Goal removed.' : 'Goal saved.');
    onSaved();
  }

  return (
    <>
      <Head title="Goal" hint="When a fresh count falls to this number, the item shows as running low. Leave it blank for no goal." />
      <label htmlFor="min-goal">Keep at least ({item.unit})</label>
      <input id="min-goal" inputMode="decimal" value={value} aria-invalid={!valid} onChange={(e) => setValue(e.target.value)} />
      {value !== (item.minimum === null ? '' : String(item.minimum)) && (
        <button className="btn alt sm" style={{ marginTop: 10 }} disabled={!valid} onClick={() => void save()}>
          Save goal
        </button>
      )}
    </>
  );
}

// Brand, size, type and the like, for the category this item belongs to
function DetailsEditor({ item }: { item: Item }) {
  const { data, refresh } = useStock();
  const toast = useToast();
  const cat = data.categories.find((c) => c.id === item.category_id);
  const [values, setValues] = useState<Record<string, string>>(item.attributes ?? {});
  const changed = JSON.stringify(cleanAttributes(values)) !== JSON.stringify(cleanAttributes(item.attributes ?? {}));

  async function save() {
    const { error } = await supabase.from('items').update({ attributes: cleanAttributes(values) }).eq('id', item.id);
    if (error) return toast('Could not save. ' + error.message);
    await refresh();
    toast('Details saved');
  }

  return (
    <div>
      <Head title="Details" first />
      <AttributeFields names={cat?.attribute_names ?? []} values={values} onChange={setValues} idPrefix="dd" />
      {changed && (
        <button className="btn alt sm" style={{ marginTop: 10 }} onClick={() => void save()}>
          Save details
        </button>
      )}
    </div>
  );
}

// How much one piece (one bag, one box) weighs. Optional for things counted in bags or boxes, and
// needed for things counted by weight so give-outs can be entered in pieces.
function PieceWeightEditor({ item }: { item: Item }) {
  const { refresh } = useStock();
  const toast = useToast();
  const byWeight = isWeightUnit(item.unit);
  const [value, setValue] = useState(item.piece_weight === null ? '' : String(item.piece_weight));
  const [unit, setUnit] = useState(byWeight ? item.unit : (item.piece_weight_unit ?? 'lb'));
  const n = Number(value.replace(',', '.'));
  const blank = value.trim() === '';
  const valid = blank ? !byWeight : Number.isFinite(n) && n > 0;
  const savedValue = item.piece_weight === null ? '' : String(item.piece_weight);
  const changed = value !== savedValue || (!blank && unit !== (item.piece_weight_unit ?? unit));

  async function save() {
    const { error } = await supabase
      .from('items')
      .update(blank ? { piece_weight: null, piece_weight_unit: null } : { piece_weight: n, piece_weight_unit: byWeight ? item.unit : unit })
      .eq('id', item.id);
    if (error) return toast('Could not save. ' + error.message);
    await refresh();
    toast('Saved');
  }

  return (
    <>
      <Head
        title={byWeight ? 'One piece weighs' : `One ${singular(item.unit)} weighs`}
        hint={byWeight ? 'Needed so give-outs can be counted in pieces instead of weight.' : 'Optional. Shows the total weight next to the count.'}
      />
      <div className="weightrow">
        <div>
          <label htmlFor="piece-w">Weight of one</label>
          <input id="piece-w" inputMode="decimal" value={value} aria-invalid={!valid} onChange={(e) => setValue(e.target.value)} />
        </div>
        <div>
          <label htmlFor="piece-u">Unit</label>
          <select id="piece-u" value={unit} disabled={byWeight} onChange={(e) => setUnit(e.target.value)}>
            {(byWeight ? [item.unit] : weightUnits).map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </div>
      </div>
      {changed && (
        <button className="btn alt sm" style={{ marginTop: 10 }} disabled={!valid} onClick={() => void save()}>
          Save weight
        </button>
      )}
    </>
  );
}
function PostNeed({ item }: { item: Item }) {
  const { org, data, refresh } = useStock();
  const toast = useToast();
  const already = data.needs.some((n) => n.item_id === item.id);
  if (already) return <p className="notice">This item is on the Needs list</p>;
  return (
    <button
      className="btn alt sm"
      style={{ marginTop: 14 }}
      onClick={() =>
        void supabase
          .from('needs')
          .insert({ organization_id: org.organizationId, item_id: item.id, origin: 'suggested', urgency: 'normal' })
          .then(async ({ error }) => {
            if (error) return toast('Could not add it. ' + error.message);
            await refresh();
            toast('Added to Needs.');
          })
      }
    >
      Add to Needs
    </button>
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
      return `Gave out ${fmtQty(qty)} ${unit}${l?.effect === 'history' ? ' (history only)' : ''}`;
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
