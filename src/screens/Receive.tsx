import { useRef, useState } from 'react';
import { fmtQty, getLastLocation, itemMode, parseQty, setLastLocation, useStock, variantText } from '../lib/stock';
import { friendlyError, rpc, type PostResult } from '../lib/post';
import type { Item } from '../lib/types';
import { AddLocation, NewItemForm } from '../components/Catalog';
import { PartyPicker } from '../components/PartyPicker';
import { ItemPicker, useToast } from '../components/ui';

interface Row {
  key: string;
  itemId: string;
  qty: string;
  locationId: string;
}
interface Bag {
  key: string;
  categoryId: string;
  description: string;
  qty: string;
  unit: string;
}

export function Receive() {
  const { org, data, refresh, go, params } = useStock();
  const toast = useToast();
  const stockLocations = data.locations.filter((l) => l.holds_stock);
  const hasDrives = org.capabilities.includes('drives');
  const [donorId, setDonorId] = useState('');
  const [driveId, setDriveId] = useState(params.driveId ?? '');
  const [pledgeId, setPledgeId] = useState('');
  const [completes, setCompletes] = useState(false);
  const openDrives = data.drives.filter((d) => d.status !== 'closed');
  const pledgeChoices = data.pledges.filter(
    (p) => (!driveId || p.drive_id === driveId) && (!donorId || p.party_id === donorId),
  );
  const isExact = (id: string) => {
    const it = data.items.find((i) => i.id === id);
    return it ? itemMode(it, data.categories) === 'exact' : true;
  };

  const defaultLoc = () => {
    const last = getLastLocation();
    return stockLocations.find((l) => l.id === last)?.id ?? stockLocations[0]?.id ?? '';
  };

  const [rows, setRows] = useState<Row[]>([]);
  const [bags, setBags] = useState<Bag[]>([]);
  const [newName, setNewName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef(crypto.randomUUID());
  const qtyRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const hasStock = org.capabilities.includes('stock');
  // Counted items need a place to be stored; mixed bags and uncounted items do not.
  const needsPlace = hasStock && stockLocations.length === 0;

  function addItem(item: Item) {
    const key = crypto.randomUUID();
    setRows((cur) => [...cur, { key, itemId: item.id, qty: '', locationId: isExact(item.id) ? defaultLoc() : '' }]);
    window.setTimeout(() => qtyRefs.current[key]?.focus(), 30);
  }

  const itemById = (id: string) => data.items.find((i) => i.id === id);
  const validRows = rows.filter((r) => (parseQty(r.qty) ?? 0) > 0 && (r.locationId || !isExact(r.itemId)));
  const validBags = bags.filter((b) => b.description.trim() && (parseQty(b.qty) ?? 0) > 0 && b.unit.trim());
  const incomplete = rows.length - validRows.length + (bags.length - validBags.length);
  const canSave = validRows.length + validBags.length > 0 && incomplete === 0 && !busy;

  async function save() {
    setBusy(true);
    setError('');
    const lines = [
      ...validRows.map((r) => ({ item_id: r.itemId, quantity: parseQty(r.qty), location_id: r.locationId || null })),
      ...validBags.map((b) => ({
        category_id: b.categoryId || null,
        description: b.description.trim(),
        quantity: parseQty(b.qty),
        unit: b.unit.trim(),
        unsorted: true,
      })),
    ];
    try {
      const res = await rpc<PostResult>('post_receive', {
        org: org.organizationId,
        request_id: requestId.current,
        lines,
        party: donorId || null,
        drive: driveId || null,
        pledge: pledgeId || null,
        complete_pledge: Boolean(pledgeId) && completes,
      });
      const lastRow = validRows[validRows.length - 1];
      if (lastRow) setLastLocation(lastRow.locationId);
      requestId.current = crypto.randomUUID();
      setRows([]);
      setBags([]);
      setDonorId('');
      setPledgeId('');
      setCompletes(false);
      await refresh();
      toast(res.duplicate ? 'That donation was already saved.' : 'Donation saved. Thank you!', {
        label: 'Undo',
        run: () => {
          void rpc('reverse_transaction', {
            org: org.organizationId,
            request_id: crypto.randomUUID(),
            txn: res.transaction_id,
            reason: 'Undone right after saving',
          })
            .then(() => refresh())
            .then(() => toast('Donation undone.'))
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
          <h1>Receive a donation</h1>
          <p className="sub">Add what came in. Everything after the items is optional.</p>
        </div>
      </div>

      {needsPlace && (
        <div className="grid" style={{ marginBottom: 16 }}>
          <p className="notice">
            Counted items need a place to be kept. Add one now, or just describe a mixed bag below, which needs no place.
          </p>
          <AddLocation />
        </div>
      )}

      <div className="co">
        <div className="card">
          {!hasStock ? (
            <p className="sub" style={{ marginTop: 0 }}>
              Describe what came in. Nothing is counted, so this is kept as a record of the donation.
            </p>
          ) : newName !== null ? (
            <NewItemForm
              initialName={newName}
              onCancel={() => setNewName(null)}
              onCreated={(item) => {
                setNewName(null);
                addItem(item);
              }}
            />
          ) : (
            <ItemPicker label="Add an item" items={data.items} onPick={addItem} onAddNew={(n) => setNewName(n)} />
          )}

          {rows.map((r) => {
            const item = itemById(r.itemId);
            if (!item) return null;
            const qty = parseQty(r.qty);
            return (
              <div className="line" key={r.key}>
                <div>
                  <b>{item.name}</b>
                  {variantText(item) && <small style={{ color: 'var(--mute)', display: 'block' }}>{variantText(item)}</small>}
                </div>
                <div>
                  <label htmlFor={`q-${r.key}`}>How many ({item.unit})</label>
                  <input
                    id={`q-${r.key}`}
                    ref={(el) => {
                      qtyRefs.current[r.key] = el;
                    }}
                    inputMode="decimal"
                    value={r.qty}
                    aria-invalid={r.qty !== '' && (qty === null || qty <= 0)}
                    onChange={(e) => setRows((cur) => cur.map((x) => (x.key === r.key ? { ...x, qty: e.target.value } : x)))}
                  />
                </div>
                <div className="wide" style={{ display: 'flex', gap: 10, alignItems: 'end' }}>
                  <div style={{ flex: 1 }}>
                    <label htmlFor={`l-${r.key}`}>Stored at</label>
                    <select
                      id={`l-${r.key}`}
                      value={r.locationId}
                      onChange={(e) => setRows((cur) => cur.map((x) => (x.key === r.key ? { ...x, locationId: e.target.value } : x)))}
                    >
                      {!isExact(r.itemId) && <option value="">No particular place</option>}
                      {stockLocations.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                    </select>
                    {!isExact(r.itemId) && (
                      <small style={{ color: 'var(--mute)', display: 'block', marginTop: 4 }}>
                        This item is not counted, so this is kept in the history only. Its level does not change.
                      </small>
                    )}
                  </div>
                  <button className="linkbtn" onClick={() => setRows((cur) => cur.filter((x) => x.key !== r.key))}>
                    Remove
                  </button>
                </div>
              </div>
            );
          })}

          {bags.map((b) => (
            <div className="line" key={b.key}>
              <div>
                <label htmlFor={`bd-${b.key}`}>Mixed bag or box: what is it?</label>
                <input
                  id={`bd-${b.key}`}
                  value={b.description}
                  placeholder="Mixed baby clothes"
                  onChange={(e) => setBags((cur) => cur.map((x) => (x.key === b.key ? { ...x, description: e.target.value } : x)))}
                />
              </div>
              <div>
                <label htmlFor={`bq-${b.key}`}>How many</label>
                <input
                  id={`bq-${b.key}`}
                  inputMode="decimal"
                  value={b.qty}
                  onChange={(e) => setBags((cur) => cur.map((x) => (x.key === b.key ? { ...x, qty: e.target.value } : x)))}
                />
              </div>
              <div className="wide" style={{ display: 'flex', gap: 10, alignItems: 'end' }}>
                <div style={{ flex: 1 }}>
                  <label htmlFor={`bu-${b.key}`}>Counted in</label>
                  <input
                    id={`bu-${b.key}`}
                    value={b.unit}
                    onChange={(e) => setBags((cur) => cur.map((x) => (x.key === b.key ? { ...x, unit: e.target.value } : x)))}
                  />
                </div>
                <div style={{ flex: 1 }}>
                  <label htmlFor={`bc-${b.key}`}>Category (optional)</label>
                  <select
                    id={`bc-${b.key}`}
                    value={b.categoryId}
                    onChange={(e) => setBags((cur) => cur.map((x) => (x.key === b.key ? { ...x, categoryId: e.target.value } : x)))}
                  >
                    <option value="">Not sure</option>
                    {data.categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <button className="linkbtn" onClick={() => setBags((cur) => cur.filter((x) => x.key !== b.key))}>
                  Remove
                </button>
              </div>
            </div>
          ))}

          <button
            className="btn alt sm"
            style={{ marginTop: 14 }}
            onClick={() =>
              setBags((cur) => [...cur, { key: crypto.randomUUID(), categoryId: '', description: '', qty: '1', unit: 'bags' }])
            }
          >
            {hasStock ? '+ A mixed bag I have not sorted' : '+ Add what came in'}
          </button>
          <p className="sub">
            {hasStock
              ? 'Unsorted bags are written in the donation history only. They do not add to any item’s count.'
              : 'Each line is kept in the donation history and counts toward drive progress when the unit matches.'}
          </p>
        </div>

        <div className="card sticky">
          <h2>This donation</h2>
          {rows.length + bags.length === 0 ? (
            <p className="sub">Nothing added yet. Search for an item on the left.</p>
          ) : (
            <ul>
              {validRows.map((r) => (
                <li key={r.key} className="row">
                  <span className="grow">{itemById(r.itemId)?.name}</span>
                  <b>
                    {fmtQty(parseQty(r.qty))} {itemById(r.itemId)?.unit}
                  </b>
                </li>
              ))}
              {validBags.map((b) => (
                <li key={b.key} className="row">
                  <span className="grow">{b.description} (unsorted)</span>
                  <b>
                    {fmtQty(parseQty(b.qty))} {b.unit}
                  </b>
                </li>
              ))}
            </ul>
          )}
          <h3 style={{ marginTop: 16 }}>Where it came from</h3>
          <PartyPicker label="Donor" value={donorId} onChange={setDonorId} optional help="Type a name, or leave blank for anonymous" />
          {hasDrives && openDrives.length > 0 && (
            <>
              <label htmlFor="r-drive">Part of a drive?</label>
              <select
                id="r-drive"
                value={driveId}
                onChange={(e) => {
                  setDriveId(e.target.value);
                  setPledgeId('');
                }}
              >
                <option value="">No drive</option>
                {openDrives.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </>
          )}
          {hasDrives && pledgeChoices.length > 0 && (
            <>
              <label htmlFor="r-pledge">Is this something that was promised?</label>
              <select id="r-pledge" value={pledgeId} onChange={(e) => setPledgeId(e.target.value)}>
                <option value="">Not a promise</option>
                {pledgeChoices.map((p) => (
                  <option key={p.id} value={p.id}>
                    {data.parties.find((x) => x.id === p.party_id)?.name}: {p.description}
                  </option>
                ))}
              </select>
              {pledgeId && (
                <label className="sw">
                  <input type="checkbox" checked={completes} onChange={(e) => setCompletes(e.target.checked)} />
                  This completes the promise
                </label>
              )}
            </>
          )}
          {incomplete > 0 && <p className="warn">Fill in a quantity for every line, or remove the line.</p>}
          {error && (
            <p className="notice error" role="alert">
              {error}
            </p>
          )}
          <button className="btn seed" style={{ width: '100%', marginTop: 14, minHeight: 54, fontSize: 17 }} disabled={!canSave} onClick={() => void save()}>
            Save donation
          </button>
          <button className="btn alt" style={{ width: '100%', marginTop: 10 }} onClick={() => go('inventory')}>
            Back to inventory
          </button>
        </div>
      </div>
    </>
  );
}
