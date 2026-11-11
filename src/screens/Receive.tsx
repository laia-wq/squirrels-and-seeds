import { useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { fmtQty, getLastLocation, hasManyPlaces, isWeightUnit, levelLabels, parseQty, setLastLocation, storagePlaces, useStock, variantText, weightUnits } from '../lib/stock';
import { friendlyError, rpc, type PostResult } from '../lib/post';
import type { Item } from '../lib/types';
import type { FieldMode } from '../lib/org';
import { AddLocation, NewItemForm } from '../components/Catalog';
import { PartyPicker } from '../components/PartyPicker';
import { ThankYouModal } from '../components/ThankYou';
import type { GiftItem } from '../lib/thankYou';
import { ItemPicker, useToast } from '../components/ui';

// One list of lines. A line is either a listed item or a mixed bag that has not been
// sorted. Each line may name its own donor, so people dropping off at the same time can
// be entered in one go; lines without their own donor use the donation's donor.
interface Line {
  key: string;
  kind: 'item' | 'bag';
  itemId: string;
  qty: string;
  locationId: string;
  unknown: boolean;
  // How much one piece weighs (optional for bags and boxes, needed for things counted by weight)
  eachWeight: string;
  eachUnit: string;
  // Details that belong to the item rather than this donation. Required ones always show; the rest
  // open from a small "+ Add" link, which is remembered here.
  shown: string[];
  level: string;
  note: string;
  areaId: string;
  minimum: string;
  // Estimated worth of this line (staff only, when the Value feature is on)
  value: string;
  description: string;
  unit: string;
  categoryId: string;
  ownDonor: boolean;
  donorId: string;
  // Name, email and phone typed for this line's own donor, saved when the donation is
  donorDraft: DonorDraft;
}

interface DonorDraft {
  name: string;
  email: string;
  phone: string;
}
const noDraft: DonorDraft = { name: '', email: '', phone: '' };
const tagOf = (mode: FieldMode) => (mode === 'optional' ? ' (optional)' : '');
const hasDraft = (d: DonorDraft) => d.name.trim() !== '' || d.email.trim() !== '' || d.phone.trim() !== '';

export function Receive() {
  const { org, data, refresh, go, params, canEditCatalog } = useStock();
  const toast = useToast();
  const stockLocations = storagePlaces(data.locations);
  const manyPlaces = hasManyPlaces(data.locations);
  const hasDrives = org.capabilities.includes('drives');
  const hasStock = org.capabilities.includes('stock');
  const rf = org.receiveFields;
  const [donorId, setDonorId] = useState('');
  const [donorDraft, setDonorDraft] = useState<DonorDraft>(noDraft);
  // Changes after each saved donation, so the donor box starts empty again
  const [round, setRound] = useState(0);
  const [driveId, setDriveId] = useState(params.driveId ?? '');
  const [pledgeId, setPledgeId] = useState('');
  const [completes, setCompletes] = useState(false);
  const openDrives = data.drives.filter((d) => d.status !== 'closed');
  const pledgeChoices = data.pledges.filter(
    (p) => (!driveId || p.drive_id === driveId) && (!donorId || p.party_id === donorId),
  );

  const defaultLoc = () => {
    const last = getLastLocation();
    return stockLocations.find((l) => l.id === last)?.id ?? stockLocations[0]?.id ?? '';
  };
  const itemById = (id: string) => data.items.find((i) => i.id === id);

  const [lines, setLines] = useState<Line[]>([]);
  const [adding, setAdding] = useState<'item' | 'bag'>(hasStock ? 'item' : 'bag');
  const [newName, setNewName] = useState<string | null>(null);
  const [bagText, setBagText] = useState('');
  const [bagQty, setBagQty] = useState('');
  const [bagUnit, setBagUnit] = useState('bags');
  const [bagWeight, setBagWeight] = useState('');
  const [bagWeightUnit, setBagWeightUnit] = useState('lb');
  const [bagSize, setBagSize] = useState('');
  const [bagCat, setBagCat] = useState(canEditCatalog ? (data.categories[0]?.id ?? '') : '');
  // Details given up front, before the bag is added to the donation (staff)
  const [bagLevel, setBagLevel] = useState('');
  const [bagNote, setBagNote] = useState('');
  const [bagMin, setBagMin] = useState('');
  const [bagValue, setBagValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // After saving a donation made for a drive, offer a way back to that drive
  const [saved, setSaved] = useState<{ driveId: string | null; donor: string; partyId: string; gifts: GiftItem[] } | null>(null);
  const [thanking, setThanking] = useState(false);
  const onHand = (itemId: string) => data.positions.filter((p) => p.item_id === itemId).reduce((s, p) => s + p.balance, 0);
  // One request id per donor group, so a retry after a partial failure is never doubled.
  const requestIds = useRef<Record<string, string>>({});
  const qtyRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const needsPlace = hasStock && stockLocations.length === 0;

  function patch(key: string, change: Partial<Line>) {
    setLines((cur) => cur.map((x) => (x.key === key ? { ...x, ...change } : x)));
  }

  function addItem(item: Item, qty = '', each?: { weight: string; unit: string }, extra?: Partial<Line>) {
    const key = crypto.randomUUID();
    setLines((cur) => [
      ...cur,
      {
        key,
        kind: 'item',
        itemId: item.id,
        qty,
        locationId: defaultLoc(),
        unknown: false,
        eachWeight: each && each.weight.trim() !== '' ? each.weight : item.piece_weight ? String(item.piece_weight) : '',
        eachUnit: each && each.weight.trim() !== '' ? each.unit : (item.piece_weight_unit ?? (isWeightUnit(item.unit) ? item.unit : 'lb')),
        shown: [],
        level: '',
        note: '',
        areaId: '',
        value: '',
        minimum: item.minimum === null ? '' : String(item.minimum),
        description: '',
        unit: item.unit,
        categoryId: '',
        ownDonor: false,
        donorId: '',
        donorDraft: noDraft,
        ...extra,
      },
    ]);
    if (qty === '') window.setTimeout(() => qtyRefs.current[key]?.focus(), 30);
  }

  // Staff keep a mixed bag the same way as anything else: a named item counted in bags (or
  // boxes, or pounds), so it can be given out, counted and shown on the inventory without
  // any extra steps. Volunteers cannot add items, so theirs is written in the history only.
  async function addBag() {
    const name = bagText.trim();
    if (!name) return;
    if (!canEditCatalog) {
      setLines((cur) => [
        ...cur,
        {
          key: crypto.randomUUID(),
          kind: 'bag',
          itemId: '',
          qty: bagQty,
          locationId: '',
          unknown: false,
          eachWeight: '',
          eachUnit: 'lb',
          shown: [],
          level: '',
          note: '',
          areaId: '',
          value: '',
          minimum: '',
          description: name,
          unit: bagUnit.trim(),
          categoryId: bagCat,
          ownDonor: false,
          donorId: '',
          donorDraft: noDraft,
        },
      ]);
      setBagText('');
      setBagQty('');
      return;
    }
    const categoryId = bagCat || data.categories[0]?.id;
    if (!categoryId) return setError('Add a category first (Inventory, then Add a place or category).');
    const unit = bagUnit.trim() || 'bags';
    const variant = ['Mixed', bagSize.trim()].filter(Boolean).join(', ');
    const existing = data.items.find(
      (i) => i.category_id === categoryId && i.name.toLowerCase() === name.toLowerCase() && i.unit === unit && variantText(i) === variant,
    );
    const weight = Number(bagWeight.replace(',', '.'));
    const hasWeight = bagWeight.trim() !== '' && Number.isFinite(weight) && weight > 0;
    let item = existing;
    if (!item) {
      const { data: created, error: err } = await supabase
        .from('items')
        .insert({
          organization_id: org.organizationId,
          category_id: categoryId,
          name,
          unit,
          attributes: { variant },
          piece_weight: hasWeight ? weight : null,
          piece_weight_unit: hasWeight ? (isWeightUnit(unit) ? unit : bagWeightUnit) : null,
        })
        .select('id,category_id,name,attributes,unit,mode_override,is_kit,minimum,piece_weight,piece_weight_unit')
        .single();
      if (err || !created) return setError('Could not add it. ' + (err?.message ?? ''));
      item = created as Item;
      await refresh();
    }
    addItem(
      item,
      bagQty,
      { weight: bagWeight, unit: isWeightUnit(unit) ? unit : bagWeightUnit },
      { level: bagLevel, note: bagNote, value: bagValue, ...(bagMin.trim() !== '' ? { minimum: bagMin } : {}) },
    );
    setBagText('');
    setBagQty('');
    setBagWeight('');
    setBagSize('');
    setBagLevel('');
    setBagNote('');
    setBagMin('');
    setBagValue('');
  }

  // Every line needs a number. When it really is not known, say so: the item is then flagged for a
  // count instead of its total quietly missing this donation.
  function problem(l: Line): string {
    // Details the organization has made required in Settings
    let extra = '';
    if (l.kind === 'item') {
      if (rf.level === 'required' && !l.level) extra = 'Choose how full.';
      else if (rf.where === 'required' && !l.note.trim() && !l.areaId) extra = 'Say which shelf or spot.';
      else if (rf.minimum === 'required' && canEditCatalog && l.minimum.trim() === '') extra = 'Say the lowest amount to keep.';
    }
    if (l.unknown) return extra;
    const n = parseQty(l.qty);
    if (l.qty.trim() === '') return 'Enter how many, or tick Don’t know how many.';
    if (n === null || n <= 0) return 'Enter a number above zero.';
    if (l.kind === 'item' && n !== null && !l.locationId) return 'Choose where it is stored.';
    if (l.kind === 'item' && canEditCatalog && isWeightUnit(itemById(l.itemId)?.unit ?? '') && !(Number(l.eachWeight.replace(',', '.')) > 0))
      return 'Say how much one piece weighs.';
    if (l.kind === 'bag' && n !== null && !l.unit.trim()) return 'Say what it is counted in.';
    return extra;
  }
  const incomplete = lines.filter((l) => problem(l) !== '').length;
  // When a donor is required, every line needs one: the donation's donor, or its own
  const missingDonor =
    rf.donor === 'required' &&
    lines.some((l) => (l.ownDonor ? !l.donorId && !hasDraft(l.donorDraft) : !donorId && !hasDraft(donorDraft)));
  const canSave = lines.length > 0 && incomplete === 0 && !missingDonor && !busy;

  const showValue = canEditCatalog && org.capabilities.includes('value');
  // An optional estimate of what this line is worth, kept private to staff
  const valueOf = (l: Line) => {
    const amount = Number(l.value.replace(',', '.'));
    return showValue && l.value.trim() !== '' && amount >= 0
      ? { value: { status: 'estimated', amount, currency: 'CAD', method: 'staff_estimate' } }
      : {};
  };

  async function save() {
    setBusy(true);
    setError('');
    const saved: PostResult[] = [];
    const savedKeys = new Set<string>();
    const groups = new Map<string, Line[]>();
    try {
      // Anyone with a name, email or phone typed in is saved as a donor, with no extra button. Typing
      // nothing saves nothing, and the donation is anonymous.
      const createDonor = async (d: DonorDraft) =>
        (
          await rpc<{ party_id: string }>('save_donor', {
            org: org.organizationId,
            donor_name: d.name.trim() || null,
            donor_email: d.email.trim() || null,
            donor_phone: d.phone.trim() || null,
            party_kind: 'donor',
          })
        ).party_id;
      let mainId = donorId;
      let mainName = donorName(donorId) ?? '';
      if (!mainId && hasDraft(donorDraft)) {
        mainId = await createDonor(donorDraft);
        mainName = donorDraft.name.trim();
      }
      // Group the lines by who gave them.
      for (const l of lines) {
        let who = l.ownDonor ? l.donorId : mainId;
        if (l.ownDonor && !who && hasDraft(l.donorDraft)) who = await createDonor(l.donorDraft);
        groups.set(who, [...(groups.get(who) ?? []), l]);
      }
      // Remember what one piece weighs (an average when more of it arrives at a different weight),
      // and any item details typed on the line, so the next donation is already filled in.
      if (canEditCatalog) {
        for (const l of lines) {
          const item = l.kind === 'item' ? itemById(l.itemId) : undefined;
          if (!item) continue;
          const patchItem: Record<string, unknown> = {};
          const w = Number(l.eachWeight.replace(',', '.'));
          if (w > 0) {
            const u = isWeightUnit(item.unit) ? item.unit : l.eachUnit;
            const next = blendedWeight(item, w, u, l.unknown ? null : parseQty(l.qty), onHand(item.id));
            if (item.piece_weight !== next || item.piece_weight_unit !== u) Object.assign(patchItem, { piece_weight: next, piece_weight_unit: u });
          }
          const min = l.minimum.trim() === '' ? null : Number(l.minimum.replace(',', '.'));
          if (min !== null && Number.isFinite(min) && min >= 0 && min !== item.minimum) patchItem.minimum = min;
          if (Object.keys(patchItem).length > 0) {
            const { error: wErr } = await supabase.from('items').update(patchItem).eq('id', item.id);
            if (wErr) throw wErr;
          }
        }
      }      for (const [who, group] of groups) {
        const gid = who || 'anonymous';
        requestIds.current[gid] ??= crypto.randomUUID();
        const res = await rpc<PostResult>('post_receive', {
          org: org.organizationId,
          request_id: requestIds.current[gid],
          lines: group.map((l) => {
            const n = l.unknown ? null : parseQty(l.qty);
            if (l.kind === 'bag') {
              return {
                category_id: l.categoryId || null,
                description: l.description,
                quantity: n,
                unit: n === null ? null : l.unit.trim(),
                unsorted: true,
                ...valueOf(l),
              };
            }
            return { item_id: l.itemId, quantity: n, location_id: n === null ? null : l.locationId || null, ...valueOf(l) };
          }),
          party: who || null,
          drive: driveId || null,
          pledge: pledgeId || null,
          complete_pledge: Boolean(pledgeId) && completes,
        });
        saved.push(res);
        group.forEach((l) => savedKeys.add(l.key));
        delete requestIds.current[gid];
      }
      // Levels and location notes typed on a line are saved as observations of that item.
      const observations = lines.flatMap((l) => {
        const loc = l.locationId || defaultLoc();
        if (l.kind !== 'item' || !loc) return [];
        return [
          ...(l.level ? [{ item_id: l.itemId, location_id: loc, kind: 'level', level: l.level }] : []),
          ...(l.note.trim() || l.areaId ? [{ item_id: l.itemId, location_id: loc, kind: 'where', note: l.note.trim(), area_id: l.areaId || null }] : []),
        ];
      });
      if (observations.length > 0) await rpc('post_observation', { org: org.organizationId, request_id: crypto.randomUUID(), observations });
      const lastItem = [...lines].reverse().find((l) => l.kind === 'item' && l.locationId);
      if (lastItem) setLastLocation(lastItem.locationId);
      setSaved({
        driveId: driveId || null,
        donor: mainName,
        partyId: mainId,
        gifts: lines.map((l) => ({
          name: l.kind === 'item' ? (itemById(l.itemId)?.name ?? 'items') : l.description,
          qty: l.unknown ? null : parseQty(l.qty),
          unit: l.kind === 'item' ? (itemById(l.itemId)?.unit ?? null) : l.unit,
        })),
      });      setLines([]);
      setDonorId('');
      setDonorDraft(noDraft);
      setRound((r) => r + 1);
      setPledgeId('');
      setCompletes(false);
      await refresh();
      toast(saved.every((s) => s.duplicate) ? 'That donation was already saved.' : 'Donation saved. Thank you!', {
        label: 'Undo',
        run: () => {
          void Promise.all(
            saved.map((s) =>
              rpc('reverse_transaction', {
                org: org.organizationId,
                request_id: crypto.randomUUID(),
                txn: s.transaction_id,
                reason: 'Undone right after saving',
              }),
            ),
          )
            .then(() => refresh())
            .then(() => toast('Donation undone.'))
            .catch((e) => toast(friendlyError(e)));
        },
      });
    } catch (e) {
      // Keep only what did not save, so nothing is entered twice.
      setLines((cur) => cur.filter((l) => !savedKeys.has(l.key)));
      if (savedKeys.size > 0) {
        await refresh();
        setError(`Part of this donation was saved (${savedKeys.size} ${savedKeys.size === 1 ? 'line' : 'lines'}). ${friendlyError(e)}`);
      } else {
        setError(friendlyError(e));
      }
    } finally {
      setBusy(false);
    }
  }

  const donorName = (id: string) => data.parties.find((p) => p.id === id)?.name;

  // The details of an item that are not about how many: how full, which shelf, the lowest amount to keep
  // and what it is worth. Required ones are always shown. The others start as small "+ Add" links, like
  // "+ Add what one weighs", and open in place. A detail set to "Do not ask" is never shown.
  function renderDetails(l: Line, item: Item) {
    const areas = data.areas.filter((a) => a.location_id === (l.locationId || defaultLoc()));
    const all = l.shown.includes('all');
    const tag = tagOf;
    const minMode: FieldMode = canEditCatalog ? rf.minimum : 'off';
    const valueMode: FieldMode = showValue ? 'optional' : 'off';
    const minGiven = l.minimum.trim() !== '' && l.minimum !== (item.minimum === null ? '' : String(item.minimum));
    const open = (mode: FieldMode, given: boolean) => mode !== 'off' && (mode === 'required' || all || given);
    const showLevel = open(rf.level, l.level !== '');
    const showWhere = open(rf.where, l.note !== '' || l.areaId !== '');
    const showMin = open(minMode, minGiven);
    const showWorth = open(valueMode, l.value !== '');
    // One link opens every detail that has not been given yet
    const hasHidden = (!showLevel && rf.level !== 'off') || (!showWhere && rf.where !== 'off') || (!showMin && minMode !== 'off') || (!showWorth && valueMode !== 'off');
    return (
      <>
        {(showLevel || showWhere || showMin || showWorth) && (
          <div className="more-box" style={{ marginTop: 10 }}>
            {showLevel && (
              <div role="group" aria-label={`How full is ${item.name}${rf.level === 'required' ? ', required' : ''}`}>
                <span style={{ display: 'block', fontWeight: 600, fontSize: 13, marginBottom: 6 }}>How full{tag(rf.level)}</span>
                <div className="chips">
                  {(['out', 'low', 'okay', 'plenty'] as const).map((lv) => (
                    <button key={lv} type="button" className="chip" aria-pressed={l.level === lv} onClick={() => patch(l.key, { level: l.level === lv ? '' : lv })}>
                      {levelLabels[lv]}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {showWhere && (
              <>
                {areas.length > 0 && (
                  <>
                    <label htmlFor={`a-${l.key}`}>Area on the map{tag(rf.where)}</label>
                    <select id={`a-${l.key}`} value={l.areaId} onChange={(e) => patch(l.key, { areaId: e.target.value })}>
                      <option value="">Not on the map</option>
                      {areas.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </>
                )}
                <label htmlFor={`n-${l.key}`}>Which shelf or spot{tag(rf.where)}</label>
                <input id={`n-${l.key}`} value={l.note} placeholder="Closet B, shelf 2" onChange={(e) => patch(l.key, { note: e.target.value })} />
              </>
            )}
            {showMin && (
              <>
                <label htmlFor={`m-${l.key}`}>Lowest amount to keep ({item.unit}){tag(minMode)}</label>
                <input id={`m-${l.key}`} inputMode="decimal" value={l.minimum} onChange={(e) => patch(l.key, { minimum: e.target.value })} />
              </>
            )}
            {showWorth && (
              <>
                <label htmlFor={`v-${l.key}`}>Worth about (CAD, optional)</label>
                <input id={`v-${l.key}`} inputMode="decimal" value={l.value} onChange={(e) => patch(l.key, { value: e.target.value })} />
              </>
            )}
          </div>
        )}
        {hasHidden && (
          <div style={{ marginTop: 6 }}>
            <button type="button" className="linkbtn" onClick={() => patch(l.key, { shown: ['all'] })}>
              + Add more details
            </button>
          </div>
        )}
      </>
    );
  }

  return (
    <>
      <div className="head">
        <div>
          <h1>Receive a donation</h1>
        </div>
      </div>

      {needsPlace && (
        <div className="grid" style={{ marginBottom: 16 }}>
          <p className="notice">
            Counted items need a place to be kept. Add one now, or just describe a mixed bag below, which needs no place.
          </p>
          <AddLocation firstPlace />
        </div>
      )}

      {saved && lines.length === 0 && (
        <div className="notice done-banner" role="status">
          <span>
            Saved{saved.driveId ? ` to ${data.drives.find((d) => d.id === saved.driveId)?.name ?? 'the drive'}` : ''}
          </span>
          <span className="banner-actions">
            {saved.driveId && (
              <button className="btn sm" onClick={() => go('needs', { tab: 'drives', driveId: saved.driveId as string })}>
                Back to the drive
              </button>
            )}
            <button className="btn alt sm" onClick={() => setThanking(true)}>
              Thank the donor
            </button>
            <button className="btn alt sm" onClick={() => setSaved(null)}>
              Add another
            </button>
          </span>
        </div>
      )}
      {thanking && saved && (
        <ThankYouModal
          organization={org.organizationName}
          donor={saved.donor}
          gifts={saved.gifts}
          partyId={canEditCatalog ? saved.partyId || undefined : undefined}
          onClose={() => setThanking(false)}
        />
      )}

      <div className="co">
        <div>
          <section className="addpanel" aria-labelledby="add-h">
            <h2 id="add-h">Add to this donation</h2>
            {hasStock && (
              <div className="seg" role="group" aria-label="What are you adding?">
                <button type="button" aria-pressed={adding === 'item'} onClick={() => setAdding('item')}>
                  An item on our list
                </button>
                <button type="button" aria-pressed={adding === 'bag'} onClick={() => setAdding('bag')}>
                  A mixed bag or box
                </button>
              </div>
            )}
            {adding === 'item' && hasStock ? (
              newName !== null ? (
                <NewItemForm
                  initialName={newName}
                  onCancel={() => setNewName(null)}
                  onCreated={(item) => {
                    setNewName(null);
                    addItem(item);
                  }}
                />
              ) : (
                <ItemPicker label="Search for the item" items={data.items} onPick={addItem} onAddNew={(n) => setNewName(n)} />
              )
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  addBag();
                }}
              >
                <label htmlFor="bag-text">What is in it?</label>
                <input id="bag-text" value={bagText} placeholder="Baby clothes" onChange={(e) => setBagText(e.target.value)} />
                <div className="bagrow">
                  <div>
                    <label htmlFor="bag-qty">How many</label>
                    <input id="bag-qty" inputMode="decimal" value={bagQty} onChange={(e) => setBagQty(e.target.value)} />
                  </div>
                  <div>
                    <label htmlFor="bag-unit">Counted in</label>
                    <input id="bag-unit" list="bag-units" value={bagUnit} onChange={(e) => setBagUnit(e.target.value)} />
                    <datalist id="bag-units">
                      {['bags', 'boxes', 'pieces', 'lb', 'kg'].map((u) => (
                        <option key={u} value={u} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label htmlFor="bag-cat">Category{canEditCatalog ? '' : ' (optional)'}</label>
                    <select id="bag-cat" value={bagCat} onChange={(e) => setBagCat(e.target.value)}>
                      {!canEditCatalog && <option value="">Not sure</option>}
                      {data.categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                {canEditCatalog && (
                  <div className="bagrow" style={{ marginTop: 10 }}>
                    <div>
                      <label htmlFor="bag-size">Bag size (optional)</label>
                      <input id="bag-size" value={bagSize} placeholder="Large, grocery bag…" onChange={(e) => setBagSize(e.target.value)} />
                    </div>
                    <div>
                      <label htmlFor="bag-weight">Each weighs (optional)</label>
                      <input id="bag-weight" inputMode="decimal" value={bagWeight} onChange={(e) => setBagWeight(e.target.value)} />
                    </div>
                    <div>
                      <label htmlFor="bag-weight-unit">Weight unit</label>
                      <select id="bag-weight-unit" value={bagWeightUnit} onChange={(e) => setBagWeightUnit(e.target.value)}>
                        {weightUnits.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
                {canEditCatalog && (rf.level !== 'off' || rf.where !== 'off' || rf.minimum !== 'off' || showValue) && (
                  <div style={{ marginTop: 10 }}>
                    {rf.level !== 'off' && (
                      <div role="group" aria-label={`How full${rf.level === 'required' ? ', required' : ''}`}>
                        <span style={{ display: 'block', fontWeight: 600, fontSize: 13, marginBottom: 6 }}>How full{tagOf(rf.level)}</span>
                        <div className="chips">
                          {(['out', 'low', 'okay', 'plenty'] as const).map((lv) => (
                            <button key={lv} type="button" className="chip" aria-pressed={bagLevel === lv} onClick={() => setBagLevel(bagLevel === lv ? '' : lv)}>
                              {levelLabels[lv]}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    <div className="bagrow" style={{ marginTop: 10 }}>
                      {rf.where !== 'off' && (
                        <div>
                          <label htmlFor="bag-note">Which shelf or spot{tagOf(rf.where)}</label>
                          <input id="bag-note" value={bagNote} placeholder="Closet B, shelf 2" onChange={(e) => setBagNote(e.target.value)} />
                        </div>
                      )}
                      {rf.minimum !== 'off' && (
                        <div>
                          <label htmlFor="bag-min">Lowest amount to keep{tagOf(rf.minimum)}</label>
                          <input id="bag-min" inputMode="decimal" value={bagMin} onChange={(e) => setBagMin(e.target.value)} />
                        </div>
                      )}
                      {showValue && (
                        <div>
                          <label htmlFor="bag-value">Worth about (CAD, optional)</label>
                          <input id="bag-value" inputMode="decimal" value={bagValue} onChange={(e) => setBagValue(e.target.value)} />
                        </div>
                      )}
                    </div>
                  </div>
                )}
                <button className="btn sm" style={{ marginTop: 12 }} disabled={!bagText.trim()}>
                  Add to donation
                </button>
                <p className="sub" style={{ marginBottom: 0 }}>
                  {canEditCatalog
                    ? 'Saved like any other item, so it shows in the inventory and can be given out. Next time, search for it by name'
                    : 'A staff member can turn this into a regular item later. Until then it is kept in the donation history.'}
                </p>
              </form>
            )}
          </section>

          <section className="card" aria-labelledby="lines-h" style={{ marginTop: 14 }}>
            <h2 id="lines-h">In this donation ({lines.length})</h2>
            {lines.length === 0 && <p className="sub">Nothing added yet. Use the box above.</p>}
            <ul>
              {lines.map((l) => {
                const item = itemById(l.itemId);
                const p = problem(l);
                const n = parseQty(l.qty);
                return (
                  <li key={l.key} className="line">
                    <div>
                      <b>{l.kind === 'item' ? item?.name : l.description}</b>
                      {l.kind === 'item' && item && variantText(item) && (
                        <small style={{ color: 'var(--mute)', display: 'block' }}>{variantText(item)}</small>
                      )}
                      {l.kind === 'bag' && <small style={{ color: 'var(--mute)', display: 'block' }}>Mixed bag, not sorted</small>}
                    </div>
                    <div>
                      <label htmlFor={`q-${l.key}`}>How many ({l.kind === 'item' ? item?.unit : l.unit || 'units'})</label>
                      <input
                        id={`q-${l.key}`}
                        ref={(el) => {
                          qtyRefs.current[l.key] = el;
                        }}
                        inputMode="decimal"
                        value={l.qty}
                        disabled={l.unknown}
                        aria-invalid={p !== ''}
                        onChange={(e) => patch(l.key, { qty: e.target.value })}
                      />
                    </div>
                    <div className="wide">
                      {l.kind === 'item' && item && (
                        <EachWeight
                          item={item}
                          weight={l.eachWeight}
                          unit={l.eachUnit}
                          pieces={isWeightUnit(item.unit) && n !== null && Number(l.eachWeight.replace(',', '.')) > 0 ? Math.floor(n / Number(l.eachWeight.replace(',', '.'))) : null}
                          onChange={(w, u) => patch(l.key, { eachWeight: w, eachUnit: u })}
                          idKey={l.key}
                          canEdit={canEditCatalog}
                        />
                      )}
                      {l.kind === 'item' && item && renderDetails(l, item)}                      {l.kind === 'item' && manyPlaces && n !== null && (
                        <>
                          <label htmlFor={`l-${l.key}`}>Stored at</label>
                          <select id={`l-${l.key}`} value={l.locationId} onChange={(e) => patch(l.key, { locationId: e.target.value })}>
                            {stockLocations.map((x) => (
                              <option key={x.id} value={x.id}>
                                {x.name}
                              </option>
                            ))}
                          </select>
                        </>
                      )}
                      <label className="sw">
                        <input
                          type="checkbox"
                          checked={l.unknown}
                          onChange={(e) => patch(l.key, { unknown: e.target.checked, qty: e.target.checked ? '' : l.qty })}
                        />
                        Don’t know how many
                      </label>
                      {l.unknown && (
                        <small style={{ color: 'var(--mute)', display: 'block' }}>
                          Saved without a number. The item is flagged until it is counted.
                        </small>
                      )}
                      {p && (
                        <span className="warn" role="alert">
                          {p}
                        </span>
                      )}
                      <div className="line-actions">
                        {!l.ownDonor ? (
                          <button
                            type="button"
                            className="linkbtn"
                            onClick={() => patch(l.key, { ownDonor: true, donorId: '' })}
                          >
                            Someone else gave this
                          </button>
                        ) : (
                          <div className="own-donor">
                            <PartyPicker
                              label="Donor for this line"
                              value={l.donorId}
                              onChange={(id) => patch(l.key, { donorId: id })}
                              autoSave
                              onDraft={(d) => patch(l.key, { donorDraft: d })}
                              optional={rf.donor !== 'required'}
                              help={rf.donor === 'required' ? 'Type a name, email or phone' : 'Type a name, or leave blank for anonymous'}
                            />
                            <button type="button" className="linkbtn" onClick={() => patch(l.key, { ownDonor: false, donorId: '' })}>
                              Same donor as the donation
                            </button>
                          </div>
                        )}
                        <button type="button" className="linkbtn danger" onClick={() => setLines((cur) => cur.filter((x) => x.key !== l.key))}>
                          Remove
                        </button>
                      </div>
                      {!l.ownDonor && donorId && (
                        <small style={{ color: 'var(--mute)' }}>From {donorName(donorId)}</small>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>

        <div className="card sticky">
          <h2>Where it came from</h2>
          <PartyPicker
            key={round}
            label="Donor"
            value={donorId}
            onChange={setDonorId}
            optional={rf.donor !== 'required'}
            help={rf.donor === 'required' ? 'Type a name, email or phone' : 'Type a name, or leave blank for anonymous'}
            autoOpenContact={lines.length > 0}
            autoSave
            onDraft={setDonorDraft}
          />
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
          {lines.length > 0 && (
            <p className="sub">
              {lines.length} {lines.length === 1 ? 'line' : 'lines'}
              {lines.some((l) => l.ownDonor) ? ', saved as separate donations for each donor' : ''}
              {lines.some((l) => l.qty.trim() !== '' && parseQty(l.qty) !== null)
                ? `. Total entered: ${lines
                    .filter((l) => parseQty(l.qty) !== null)
                    .map((l) => `${fmtQty(parseQty(l.qty))} ${l.kind === 'item' ? itemById(l.itemId)?.unit : l.unit}`)
                    .slice(0, 4)
                    .join(', ')}${lines.filter((l) => parseQty(l.qty) !== null).length > 4 ? '…' : ''}`
                : ''}
              .
            </p>
          )}
          {incomplete > 0 && <p className="warn">{incomplete === 1 ? 'One line needs' : `${incomplete} lines need`} attention above.</p>}
          {missingDonor && <p className="warn">Say who gave this before saving.</p>}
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

// "Each weighs": optional for things counted in bags or boxes, needed for things counted by weight so
// a quantity in pounds can be turned into pieces.
function EachWeight(props: {
  item: Item;
  weight: string;
  unit: string;
  pieces: number | null;
  onChange: (weight: string, unit: string) => void;
  idKey: string;
  canEdit: boolean;
}) {
  const byWeight = isWeightUnit(props.item.unit);
  const [open, setOpen] = useState(props.weight !== '');
  if (!byWeight && !open) {
    return props.canEdit ? (
      <button type="button" className="linkbtn" onClick={() => setOpen(true)}>
        + Add what one weighs
      </button>
    ) : null;
  }
  if (!props.canEdit && props.weight === '') return null;
  return (
    <div className="weightrow" style={{ marginTop: 6 }}>
      <div>
        <label htmlFor={`w-${props.idKey}`}>{byWeight ? `How much does one piece weigh? (${props.item.unit})` : 'Each weighs'}</label>
        <input
          id={`w-${props.idKey}`}
          inputMode="decimal"
          value={props.weight}
          disabled={!props.canEdit}
          onChange={(e) => props.onChange(e.target.value, props.unit)}
        />
        {props.pieces !== null && <small style={{ color: 'var(--mute)' }}>That makes about {props.pieces} pieces</small>}
      </div>
      {!byWeight && (
        <div>
          <label htmlFor={`wu-${props.idKey}`}>Unit</label>
          <select id={`wu-${props.idKey}`} value={props.unit} disabled={!props.canEdit} onChange={(e) => props.onChange(props.weight, e.target.value)}>
            {weightUnits.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}
// New average piece weight when more of an item arrives at a different weight, weighted by how many
// pieces are on hand and how many are arriving.
function blendedWeight(item: Item, newWeight: number, unit: string, qty: number | null, onHandQty: number): number {
  const old = item.piece_weight;
  const round = (x: number) => Math.round(x * 100) / 100;
  if (!old || item.piece_weight_unit !== unit || qty === null || qty <= 0) return round(newWeight);
  const have = Math.max(onHandQty, 0);
  if (isWeightUnit(item.unit)) {
    const pieces = have / old + qty / newWeight;
    return pieces > 0 ? round((have + qty) / pieces) : round(newWeight);
  }
  return have + qty > 0 ? round((have * old + qty * newWeight) / (have + qty)) : round(newWeight);
}
