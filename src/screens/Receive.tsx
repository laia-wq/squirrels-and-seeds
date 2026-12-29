import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { fmtQty, getLastLocation, hasManyPlaces, isWeightUnit, levelLabels, parseQty, qtyWord, setLastLocation, storagePlaces, useStock, variantText, weightUnits } from '../lib/stock';
import { friendlyError, rpc, type PostResult } from '../lib/post';
import type { Item } from '../lib/types';
import type { FieldMode } from '../lib/org';
import { AddLocation, NewItemForm } from '../components/Catalog';
import { PartyPicker } from '../components/PartyPicker';
import { ThankYouModal } from '../components/ThankYou';
import type { GiftItem } from '../lib/thankYou';
import { ScanFlow, ScanRow } from '../components/ScanFlow';
import { SuggestEntry, type SuggestedLine, type SuggestedNew } from '../components/SuggestEntry';
import { suggestEnabled } from '../lib/suggest';
import { ItemPicker, useToast } from '../components/ui';
import { PictureChoice, mapPictureFor } from '../components/WherePicture';
import { spotList } from '../lib/places';
import { savePicture } from '../lib/pictures';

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
  // An item added for the first time in this donation: only then is the lowest amount to keep asked
  isNew: boolean;
  level: string;
  note: string;
  areaId: string;
  // The map's picture of the spot is shown with the item (unless set to false), or a picture chosen here
  showPic?: boolean;
  ownPic?: string | null;
  minimum: string;
  // Estimated worth of this line (staff only, when the Value feature is on)
  value: string;
  // Food dates for this batch: when it is best before, and when it was frozen (both optional)
  expires: string;
  frozen: string;
  description: string;
  unit: string;
  categoryId: string;
  // Which donor gave it: '' is the donation's main donor, anything else is the key of an extra donor (see DonorGroup)
  group: string;
  // The extra details of this line (how full, shelf, dates, place) are open
  open: boolean;
}

// An extra donor in the same donation: items are added to one donor at a time, so five items from one person and
// six from another take no extra clicks per item.
interface DonorGroup {
  key: string;
  donorId: string;
  draft: DonorDraft;
}

interface DonorDraft {
  name: string;
  email: string;
  phone: string;
}
const noDraft: DonorDraft = { name: '', email: '', phone: '' };
// Shown as the "Don't know how many" box when the amount is empty, instead of a sentence
const EMPTY_QTY = 'Enter how many.';

// What has been typed on this screen is kept while someone looks at another screen and comes back, so
// a half-entered donation is not lost. It is cleared by saving, or with the Clear button.
const drafts = new Map<string, unknown>();
function useDraft<T>(key: string, initial: T): [T, (next: T | ((cur: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => (drafts.has(key) ? (drafts.get(key) as T) : initial));
  const set = useCallback(
    (next: T | ((cur: T) => T)) =>
      setValue((cur) => {
        const v = typeof next === 'function' ? (next as (c: T) => T)(cur) : next;
        drafts.set(key, v);
        return v;
      }),
    [key],
  );
  return [value, set];
}
const tagOf = (mode: FieldMode) => (mode === 'optional' ? ' (optional)' : '');
const hasDraft = (d: DonorDraft) => d.name.trim() !== '' || d.email.trim() !== '' || d.phone.trim() !== '';

export function Receive() {
  const { org, data, refresh, go, params, canEditCatalog, newProgramId } = useStock();
  const toast = useToast();
  const stockLocations = storagePlaces(data.locations);
  const manyPlaces = hasManyPlaces(data.locations);
  const hasDrives = org.capabilities.includes('drives');
  const hasStock = org.capabilities.includes('stock');
  const rf = org.receiveFields;
  const dk = (name: string) => `${org.organizationId}:${name}`;
  const [donorId, setDonorId] = useDraft(dk('donorId'), '');
  const [donorDraft, setDonorDraft] = useDraft<DonorDraft>(dk('donorDraft'), noDraft);
  const [groups, setGroups] = useDraft<DonorGroup[]>(dk('groups'), []);
  const [activeKey, setActiveKey] = useDraft(dk('activeGroup'), '');
  // New items go to this donor (the main donor when the chosen extra donor is gone)
  const active = groups.some((g) => g.key === activeKey) ? activeKey : '';
  // Changes after each saved donation, so the donor box starts empty again
  const [round, setRound] = useState(0);
  // Changes when a donor named out loud is put into the donor box, so the box starts again showing that name
  const [donorBoxKey, setDonorBoxKey] = useState(0);
  const [driveId, setDriveId] = useDraft(dk('driveId'), params.driveId ?? '');
  useEffect(() => {
    // Arriving from a drive's "Receive for this drive" button chooses that drive
    if (params.driveId) setDriveId(params.driveId);
  }, [params.driveId, setDriveId]);
  const [pledgeId, setPledgeId] = useDraft(dk('pledgeId'), '');
  const [completes, setCompletes] = useDraft(dk('completes'), false);
  useEffect(() => {
    // Arriving from a promise's "Received" button chooses its drive and donor, and completes it
    const p = params.pledgeId ? data.pledges.find((x) => x.id === params.pledgeId) : undefined;
    if (!p) return;
    setPledgeId(p.id);
    setCompletes(true);
    if (p.drive_id) setDriveId(p.drive_id);
    if (p.party_id) setDonorId(p.party_id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.pledgeId]);
  const openDrives = data.drives.filter((d) => d.status !== 'closed');
  // The goal list of the chosen drive: what it is collecting, so those items are one tap away
  const [goals, setGoals] = useState<{ id: string; item_id: string | null; category_id: string | null; quantity: number | null; unit: string | null }[]>([]);
  // A category goal ("any Food") narrows the item search to that category
  const [catFilter, setCatFilter] = useState('');
  useEffect(() => {
    setCatFilter('');
    if (!driveId) return setGoals([]);
    let live = true;
    void supabase
      .from('drive_targets')
      .select('id,item_id,category_id,quantity,unit')
      .eq('drive_id', driveId)
      .then(({ data: rows }) => {
        if (live) setGoals((rows ?? []) as typeof goals);
      });
    return () => {
      live = false;
    };
  }, [driveId]);
  const pledgeChoices = data.pledges.filter(
    (p) => (!driveId || p.drive_id === driveId) && (!donorId || p.party_id === donorId),
  );

  const defaultLoc = () => {
    const last = getLastLocation();
    return stockLocations.find((l) => l.id === last)?.id ?? stockLocations[0]?.id ?? '';
  };
  const itemById = (id: string) => data.items.find((i) => i.id === id);

  const [lines, setLines] = useDraft<Line[]>(dk('lines'), []);
  // Switching to another program drops lines for items outside it, so stock never lands in the wrong program
  useEffect(() => {
    setLines((cur) => {
      const keep = cur.filter((l) => l.kind !== 'item' || data.items.some((i) => i.id === l.itemId));
      return keep.length === cur.length ? cur : keep;
    });
  }, [data.items, setLines]);
  const [adding, setAdding] = useDraft<'item' | 'bag'>(dk('adding'), hasStock ? 'item' : 'bag');
  const [newName, setNewName] = useState<string | null>(null);
  const [bagText, setBagText] = useDraft(dk('bagText'), '');
  const [bagQty, setBagQty] = useDraft(dk('bagQty'), '');
  const [bagUnit, setBagUnit] = useDraft(dk('bagUnit'), 'bags');
  const [bagWeight, setBagWeight] = useDraft(dk('bagWeight'), '');
  const [bagWeightUnit, setBagWeightUnit] = useDraft(dk('bagWeightUnit'), 'lb');
  const [bagSize, setBagSize] = useDraft(dk('bagSize'), '');
  const [bagCat, setBagCat] = useDraft(dk('bagCat'), canEditCatalog ? (data.categories[0]?.id ?? '') : '');
  // Details given up front, before the bag is added to the donation (staff)
  const [bagLevel, setBagLevel] = useDraft(dk('bagLevel'), '');
  const [bagNote, setBagNote] = useDraft(dk('bagNote'), '');
  const [bagMin, setBagMin] = useDraft(dk('bagMin'), '');
  const [bagValue, setBagValue] = useDraft(dk('bagValue'), '');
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

  // The chosen drive's goals: items to suggest, and categories that narrow the search
  const goalItems = goals
    .filter((g) => g.item_id)
    .map((g) => ({ g, item: data.items.find((i) => i.id === g.item_id) }))
    .filter((x): x is { g: (typeof goals)[number]; item: Item } => !!x.item);
  const goalCats = goals.filter((g) => g.category_id && !g.item_id);
  // Does this item count toward one of the drive's goals? The same name, size and category counts too.
  const norm = (s: string) => s.trim().toLowerCase();
  const countsToward = (it: Item | undefined) =>
    !!it &&
    goals.some((g) => {
      if (!g.item_id) return it.category_id === g.category_id;
      const goalItem = data.items.find((i) => i.id === g.item_id);
      return (
        g.item_id === it.id ||
        (!!goalItem && goalItem.category_id === it.category_id && norm(goalItem.name) === norm(it.name) && norm(variantText(goalItem)) === norm(variantText(it)))
      );
    });

  function patch(key: string, change: Partial<Line>) {
    setLines((cur) => cur.map((x) => (x.key === key ? { ...x, ...change } : x)));
  }

  // An item chosen in the green box, with its details filled in there before it is added to the donation
  const [staged, setStaged] = useState<{ item: Item; isNew: boolean } | null>(null);
  const [stQty, setStQty] = useState('');
  const [stLevel, setStLevel] = useState('');
  const [stNote, setStNote] = useState('');
  const [stArea, setStArea] = useState('');
  const [stValue, setStValue] = useState('');
  function stage(item: Item, isNew = false) {
    setStaged({ item, isNew });
    setStQty('');
    setStLevel('');
    setStNote('');
    setStArea('');
    setStValue('');
    setStExtra({ expires: '', frozen: '', group: '' });
  }
  function addStaged() {
    if (!staged) return;
    addItem(staged.item, stQty, undefined, {
      isNew: staged.isNew,
      level: stLevel,
      note: stNote,
      areaId: stArea,
      ...(staged.isNew ? { value: stValue } : {}),
      ...(stExtra.expires ? { expires: stExtra.expires } : {}),
      ...(stExtra.frozen ? { frozen: stExtra.frozen } : {}),
      ...(stExtra.group ? { group: stExtra.group } : {}),
    });
    setStaged(null);
  }

  // Start over: empties everything typed on this screen
  function clearAll() {
    setStaged(null);
    setLines([]);
    setDonorId('');
    setDonorDraft(noDraft);
    setGroups([]);
    setActiveKey('');
    setDriveId('');
    setPledgeId('');
    setCompletes(false);
    setBagText('');
    setBagQty('');
    setBagWeight('');
    setBagSize('');
    setBagLevel('');
    setBagNote('');
    setBagMin('');
    setBagValue('');
    setNewName(null);
    setPendingNew(null);
    setNewQueue([]);
    setError('');
    setSaved(null);
    setRound((r) => r + 1);
  }
  const anythingEntered =
    lines.length > 0 || donorId !== '' || hasDraft(donorDraft) || bagText.trim() !== '' || driveId !== '';

  function makeLine(item: Item, qty = '', each?: { weight: string; unit: string }, extra?: Partial<Line>): Line {
    return {
      key: crypto.randomUUID(),
      kind: 'item',
      itemId: item.id,
      qty,
      locationId: defaultLoc(),
      unknown: false,
      eachWeight: each && each.weight.trim() !== '' ? each.weight : item.piece_weight ? String(item.piece_weight) : '',
      eachUnit: each && each.weight.trim() !== '' ? each.unit : (item.piece_weight_unit ?? (isWeightUnit(item.unit) ? item.unit : 'lb')),
      shown: [],
      isNew: false,
      level: '',
      note: '',
      areaId: '',
      value: '',
      expires: '',
      frozen: '',
      minimum: item.minimum === null ? '' : String(item.minimum),
      description: '',
      unit: item.unit,
      categoryId: '',
      group: active,
      open: false,
      ...extra,
    };
  }

  function addItem(item: Item, qty = '', each?: { weight: string; unit: string }, extra?: Partial<Line>) {
    const line = makeLine(item, qty, each, extra);
    setLines((cur) => [...cur, line]);
    if (qty === '') window.setTimeout(() => qtyRefs.current[line.key]?.focus(), 30);
  }

  // Scanning: each scan of a package adds one more of that item to the donor's line, and each scan of a case adds the
  // whole case. Things counted by weight get a line with no amount, since "one" would mean one pound.
  const [scanning, setScanning] = useState(false);
  const [scanned, setScanned] = useState<string[]>([]);
  function scanAdd(item: Item, units = 1) {
    const byWeight = isWeightUnit(item.unit) && !item.piece_weight;
    setScanned((cur) => (cur.includes(item.id) ? cur : [...cur, item.id]));
    setLines((cur) => {
      const at = cur.findIndex((l) => l.kind === 'item' && l.itemId === item.id && l.group === active);
      if (at < 0) return [...cur, makeLine(item, byWeight ? '' : String(units))];
      if (byWeight) return cur;
      const next = [...cur];
      next[at] = { ...cur[at], qty: String((parseQty(cur[at].qty) ?? 0) + units), unknown: false };
      return next;
    });
  }

  // Photo or voice entry: the volunteer has checked each suggested line, so each is added like a typed one. An item that is
  // already in the donation gets the amount added to it.
  //
  // A donor who was named out loud is matched here, in the browser, against the organization's own donors (the model never
  // sees them). A name that matches nobody is kept as a new donor's name, which is saved with the donation like a typed one.
  // The first donor named becomes the main donor when there is none yet; any other becomes an extra donor.
  const [pendingNew, setPendingNew] = useState<SuggestedNew | null>(null);
  const [stExtra, setStExtra] = useState<{ expires: string; frozen: string; group: string }>({ expires: '', frozen: '', group: '' });
  function placeDonors(names: (string | undefined)[]): Map<string, string> {
    const squash = (s: string) => s.toLowerCase().replace(/\b(the|family|mr|mrs|ms|dr)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
    const same = (a: string, b: string) => {
      const x = squash(a);
      const y = squash(b);
      return x !== '' && y !== '' && (x === y || (Math.min(x.length, y.length) >= 4 && (x.includes(y) || y.includes(x))));
    };
    const out = new Map<string, string>();
    let mainId = donorId;
    let mainDraft = donorDraft;
    let gs = groups;
    let mainChanged = false;
    let groupsChanged = false;
    for (const raw of names) {
      const name = raw?.trim();
      if (!name || out.has(name)) continue;
      const hits = data.parties.filter((p) => same(p.name, name));
      const party = hits.length === 1 ? hits[0] : undefined;
      const mainName = (mainId && data.parties.find((p) => p.id === mainId)?.name) || mainDraft.name;
      if ((party && mainId === party.id) || (mainName && same(mainName, name))) {
        out.set(name, '');
        continue;
      }
      const hit = gs.find((g) => (party && g.donorId === party.id) || same(data.parties.find((p) => p.id === g.donorId)?.name ?? g.draft.name, name));
      if (hit) {
        out.set(name, hit.key);
        continue;
      }
      if (!mainId && !hasDraft(mainDraft)) {
        if (party) mainId = party.id;
        else mainDraft = { ...noDraft, name };
        mainChanged = true;
        out.set(name, '');
        continue;
      }
      const key = crypto.randomUUID();
      gs = [...gs, { key, donorId: party?.id ?? '', draft: party ? noDraft : { ...noDraft, name } }];
      groupsChanged = true;
      out.set(name, key);
    }
    if (mainChanged) {
      setDonorId(mainId);
      setDonorDraft(mainDraft);
      // The donor box shows its draft only when it starts, so it starts again
      setDonorBoxKey((k) => k + 1);
    }
    if (groupsChanged) setGroups(gs);
    return out;
  }

  // The donor named while talking goes into the donor box at once. If the speaker then corrects the name, the box follows,
  // but a donor someone typed or picked is never replaced.
  const voiceDonor = useRef('');
  function donorHeard(name: string) {
    const current = (donorId && data.parties.find((p) => p.id === donorId)?.name) || donorDraft.name;
    const empty = !donorId && !hasDraft(donorDraft);
    if (empty) {
      voiceDonor.current = name;
      placeDonors([name]);
    } else if (voiceDonor.current && !donorId && current === voiceDonor.current && !donorDraft.email && !donorDraft.phone) {
      voiceDonor.current = name;
      const match = data.parties.filter((p) => p.name.trim().toLowerCase() === name.trim().toLowerCase());
      if (match.length === 1) {
        setDonorId(match[0].id);
        setDonorDraft(noDraft);
      } else setDonorDraft({ ...noDraft, name });
      setDonorBoxKey((k) => k + 1);
    }
  }

  function addSuggested(found: SuggestedLine[]) {
    const where = placeDonors(found.map((f) => f.donor));
    setLines((cur) => {
      let next = cur;
      for (const f of found) {
        const group = f.donor ? (where.get(f.donor.trim()) ?? active) : active;
        const extra: Partial<Line> = {
          ...(f.expires ? { expires: f.expires } : {}),
          ...(f.frozen ? { frozen: f.frozen } : {}),
          ...(f.level ? { level: f.level } : {}),
          ...(f.where ? { note: f.where } : {}),
          group,
        };
        const at = next.findIndex((l) => l.kind === 'item' && l.itemId === f.item.id && l.group === group);
        if (at < 0) next = [...next, makeLine(f.item, String(f.qty), f.each, extra)];
        else {
          // The amount is added; a detail that was said fills in where the line has none yet
          const was = next[at];
          next = [...next];
          next[at] = {
            ...was,
            qty: String((parseQty(was.qty) ?? 0) + f.qty),
            unknown: false,
            expires: was.expires || f.expires || '',
            frozen: was.frozen || f.frozen || '',
            level: was.level || f.level || '',
            note: was.note || f.where || '',
          };
        }
      }
      return next;
    });
  }

  // An item the list does not have: the new-item form opens with what was heard filled in, then the green box does
  // Several can arrive at once. They wait in line, and the next one opens as soon as the one before it has been added
  // to the donation, cancelled or put aside, so none is forgotten.
  const [newQueue, setNewQueue] = useState<SuggestedNew[]>([]);
  function startNewFromSuggestion(n: SuggestedNew) {
    setNewQueue((q) => [...q, n]);
  }
  useEffect(() => {
    if (newQueue.length === 0 || pendingNew || newName !== null || staged) return;
    const [next, ...rest] = newQueue;
    setNewQueue(rest);
    setPendingNew(next);
    setAdding('item');
    setNewName(next.name);
    // On a phone the form is further down the page, so bring it into view
    window.setTimeout(() => document.getElementById('add-h')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  }, [newQueue, pendingNew, newName, staged]);
  function newItemCreated(item: Item) {
    setNewName(null);
    stage(item, true);
    const n = pendingNew;
    setPendingNew(null);
    if (!n) return;
    const where = placeDonors([n.donor]);
    setStQty(n.qty);
    setStLevel(n.level ?? '');
    setStNote(n.where ?? '');
    setStValue(n.value ?? '');
    setStExtra({ expires: n.expires ?? '', frozen: n.frozen ?? '', group: n.donor ? (where.get(n.donor.trim()) ?? active) : active });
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
          isNew: false,
          level: '',
          note: '',
          areaId: '',
          value: '',
          expires: '',
          frozen: '',
          minimum: '',
          description: name,
          unit: bagUnit.trim(),
          categoryId: bagCat,
          group: active,
          open: false,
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
          program_id: newProgramId,
        })
        .select('id,category_id,name,attributes,unit,mode_override,is_kit,minimum,piece_weight,piece_weight_unit,program_id')
        .single();
      if (err || !created) return setError('Could not add it. ' + (err?.message ?? ''));
      item = created as Item;
      await refresh();
    }
    addItem(
      item,
      bagQty,
      { weight: bagWeight, unit: isWeightUnit(unit) ? unit : bagWeightUnit },
      // The lowest amount to keep is only used when the item is new; an existing item keeps its own
      { isNew: !existing, level: bagLevel, note: bagNote, ...(!existing ? { value: bagValue } : {}), ...(!existing && bagMin.trim() !== '' ? { minimum: bagMin } : {}) },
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
      else if (rf.minimum === 'required' && canEditCatalog && l.isNew && l.minimum.trim() === '') extra = 'Say the lowest amount to keep.';
      else if (rf.expiry === 'required' && !l.expires) extra = 'Add the best-before date.';
      else if (rf.frozen === 'required' && !l.frozen) extra = 'Add the date it was frozen.';
    }
    if (l.frozen && l.frozen > new Date().toISOString().slice(0, 10)) extra = 'The frozen date cannot be in the future.';
    if (l.unknown) return extra;
    const n = parseQty(l.qty);
    if (l.qty.trim() === '') return EMPTY_QTY;
    if (n === null || n <= 0) return 'Enter a number above zero.';
    // Things counted in whole units (jars, cans, boxes) are not split; only weights can have a fraction
    if (!Number.isInteger(n) && !isWeightUnit(l.kind === 'item' ? (itemById(l.itemId)?.unit ?? '') : l.unit)) return 'Use a whole number.';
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
    lines.some((l) => {
      const g = groups.find((x) => x.key === l.group);
      return g ? !g.donorId && !hasDraft(g.draft) : !donorId && !hasDraft(donorDraft);
    });
  const canSave = lines.length > 0 && incomplete === 0 && !missingDonor && !busy;

  const showValue = canEditCatalog && org.capabilities.includes('value');
  // What one of an item is worth is set once, when the item is first added, and kept on the item. Every
  // donation of it is then valued from that, so nobody types a value each time. Kept private to staff.
  const valueOf = (l: Line) => {
    if (!showValue || l.kind !== 'item') return {};
    const typed = l.isNew && l.value.trim() !== '' ? Number(l.value.replace(',', '.')) : null;
    const each = typed ?? itemById(l.itemId)?.unit_value ?? null;
    const n = l.unknown ? null : parseQty(l.qty);
    if (each === null || !Number.isFinite(each) || each < 0 || n === null) return {};
    return { value: { status: 'estimated', amount: Math.round(each * n * 100) / 100, currency: 'CAD', method: 'staff_estimate' } };
  };

  async function save() {
    setBusy(true);
    setError('');
    const saved: PostResult[] = [];
    const savedKeys = new Set<string>();
    const byDonor = new Map<string, Line[]>();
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
      const madeFor = new Map<string, string>();
      let mainId = donorId;
      let mainName = donorName(donorId) ?? '';
      if (!mainId && hasDraft(donorDraft)) {
        mainId = await createDonor(donorDraft);
        mainName = donorDraft.name.trim();
      }
      // Group the lines by who gave them.
      for (const l of lines) {
        const g = groups.find((x) => x.key === l.group);
        let who = g ? g.donorId : mainId;
        if (g && !who && hasDraft(g.draft)) {
          who = madeFor.get(g.key) ?? (await createDonor(g.draft));
          madeFor.set(g.key, who);
        }
        byDonor.set(who, [...(byDonor.get(who) ?? []), l]);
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
          const each = showValue && l.isNew && l.value.trim() !== '' ? Number(l.value.replace(',', '.')) : null;
          if (each !== null && Number.isFinite(each) && each >= 0 && each !== item.unit_value) patchItem.unit_value = each;
          if (Object.keys(patchItem).length > 0) {
            const { error: wErr } = await supabase.from('items').update(patchItem).eq('id', item.id);
            if (wErr) throw wErr;
          }
        }
      }      for (const [who, group] of byDonor) {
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
            return {
              item_id: l.itemId,
              quantity: n,
              location_id: n === null ? null : l.locationId || null,
              expires_on: l.expires || null,
              frozen_on: l.frozen || null,
              ...valueOf(l),
            };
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
        const mapPic = l.areaId ? mapPictureFor(data.locations, data.areas, loc, l.areaId) : null;
        const showPic = Boolean(mapPic) && l.showPic !== false && !l.ownPic;
        return [
          ...(l.level ? [{ item_id: l.itemId, location_id: loc, kind: 'level', level: l.level }] : []),
          ...(l.note.trim() || l.areaId
            ? [{ item_id: l.itemId, location_id: loc, kind: 'where', note: l.note.trim(), area_id: l.areaId || null, ...(showPic ? { show_picture: true } : {}) }]
            : []),
        ];
      });
      if (observations.length > 0) await rpc('post_observation', { org: org.organizationId, request_id: crypto.randomUUID(), observations });
      // A picture chosen for an item's spot is saved as the item's own picture there
      for (const l of lines) {
        const loc = l.locationId || defaultLoc();
        if (l.kind === 'item' && loc && l.ownPic) await savePicture(org.organizationId, { kind: 'item', itemId: l.itemId, placeId: loc }, l.ownPic);
      }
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
      setGroups([]);
      setActiveKey('');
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
  // "18 now, 43 with this, goal 40": how much there is, and how much there will be after this donation
  function stockContext(l: Line, item: Item): string {
    return stockText(item, l.unknown ? '' : l.qty);
  }
  function stockText(item: Item, qty: string): string {
    const have = onHand(item.id);
    const adding = qty.trim() === '' ? null : parseQty(qty);
    const parts = [`${fmtQty(have)} now`];
    if (adding !== null && adding > 0) parts.push(`${fmtQty(have + adding)} with this`);
    if (item.minimum !== null) parts.push(`goal ${fmtQty(item.minimum)}`);
    return ` · ${parts.join(', ')}`;
  }

  function renderDetails(l: Line, item: Item) {
    const spots = spotList(data.areas, l.locationId || defaultLoc());
    const all = l.shown.includes('all');
    const tag = tagOf;
    // The lowest amount to keep belongs to the item, so it is only asked when the item is first added
    const minMode: FieldMode = canEditCatalog && l.isNew ? rf.minimum : 'off';
    // What one is worth also belongs to the item: asked only when it is first added
    const valueMode: FieldMode = showValue && l.isNew ? 'optional' : 'off';
    const minGiven = l.minimum.trim() !== '' && l.minimum !== (item.minimum === null ? '' : String(item.minimum));
    const open = (mode: FieldMode, given: boolean) => mode !== 'off' && (mode === 'required' || all || given);
    const showLevel = open(rf.level, l.level !== '');
    const showWhere = open(rf.where, l.note !== '' || l.areaId !== '');
    const showMin = open(minMode, minGiven);
    const showWorth = open(valueMode, l.value !== '');
    // Food dates belong to this batch, not to the item, so they are asked on every donation of it
    const showExpiry = open(rf.expiry, l.expires !== '');
    const showFrozen = open(rf.frozen, l.frozen !== '');
    return (
      <>
        {(showLevel || showWhere || showMin || showWorth || showExpiry || showFrozen) && (
          <div className="more-box" style={{ marginTop: 10 }}>
            {(showExpiry || showFrozen) && (
              <div className="date-pair">
                {showExpiry && (
                  <div>
                    <label htmlFor={`e-${l.key}`}>Best before{tag(rf.expiry)}</label>
                    <input id={`e-${l.key}`} type="date" value={l.expires} onChange={(e) => patch(l.key, { expires: e.target.value })} />
                  </div>
                )}
                {showFrozen && (
                  <div>
                    <label htmlFor={`f-${l.key}`}>Frozen on{tag(rf.frozen)}</label>
                    <input
                      id={`f-${l.key}`}
                      type="date"
                      max={new Date().toISOString().slice(0, 10)}
                      value={l.frozen}
                      onChange={(e) => patch(l.key, { frozen: e.target.value })}
                    />
                  </div>
                )}
              </div>
            )}
            {showLevel && (
              <div role="group" aria-label={`How full is ${item.name}${rf.level === 'required' ? ', required' : ''}`}>
                <span style={{ display: 'block', fontWeight: 600, fontSize: 13, marginBottom: 6 }}>
                  How full{tag(rf.level)}
                  <span style={{ fontWeight: 500, color: 'var(--mute)' }}>{stockContext(l, item)}</span>
                </span>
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
                {spots.length > 0 && (
                  <>
                    <label htmlFor={`a-${l.key}`}>Spot{tag(rf.where)}</label>
                    <select id={`a-${l.key}`} value={l.areaId} onChange={(e) => patch(l.key, { areaId: e.target.value, ownPic: null })}>
                      <option value="">Anywhere</option>
                      {spots.map((s) => (
                        <option key={s.area.id} value={s.area.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </>
                )}
                {(spots.length === 0 || l.areaId || l.note) && (
                  <>
                    <label htmlFor={`n-${l.key}`}>{spots.length > 0 ? 'More detail' : 'Which shelf or spot'}{tag(rf.where)}</label>
                    <input id={`n-${l.key}`} value={l.note} placeholder="Closet B, shelf 2" onChange={(e) => patch(l.key, { note: e.target.value })} />
                  </>
                )}
                {/* Where the map has a picture of this spot, it can be shown with the item, or the item can have its own */}
                {l.kind === 'item' && (
                  <PictureChoice
                    mapPic={l.areaId ? mapPictureFor(data.locations, data.areas, l.locationId || defaultLoc(), l.areaId) : null}
                    show={l.showPic !== false}
                    onShow={(v) => patch(l.key, { showPic: v })}
                    ownSaved={false}
                    placeId={l.locationId || defaultLoc()}
                    ownNew={l.ownPic ?? null}
                    onOwn={(p) => patch(l.key, { ownPic: p })}
                    onError={toast}
                  />
                )}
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
                <label htmlFor={`v-${l.key}`}>Worth of one (CAD, optional)</label>
                <input id={`v-${l.key}`} inputMode="decimal" value={l.value} onChange={(e) => patch(l.key, { value: e.target.value })} />
              </>
            )}
          </div>
        )}
      </>
    );
  }

  const groupName = (key: string) => {
    if (key === '') return donorName(donorId) || donorDraft.name.trim() || 'Main donor';
    const i = groups.findIndex((x) => x.key === key);
    const g = groups[i];
    return (g && (donorName(g.donorId) || g.draft.name.trim())) || `Donor ${i + 2}`;
  };
  function addGroup() {
    const key = crypto.randomUUID();
    setGroups((cur) => [...cur, { key, donorId: '', draft: noDraft }]);
    setActiveKey(key);
  }
  function removeGroup(key: string) {
    // Its items go back to the main donor
    setLines((cur) => cur.map((l) => (l.group === key ? { ...l, group: '' } : l)));
    setGroups((cur) => cur.filter((x) => x.key !== key));
    setActiveKey('');
  }

  // Details that must be filled in (set in Settings) open on their own
  const detailProblems = ['Choose how full.', 'Say which shelf or spot.', 'Say the lowest amount to keep.', 'Add the best-before date.', 'Add the date it was frozen.', 'The frozen date cannot be in the future.', 'Choose where it is stored.'];
  const renderLine = (l: Line) => {
    const item = itemById(l.itemId);
    const p = problem(l);
    const n = parseQty(l.qty);
    const unit = l.kind === 'item' ? (item?.unit ?? '') : l.unit;
    const more = l.open || detailProblems.includes(p);
    const goalNote =
      driveId && goals.length > 0
        ? l.kind === 'bag'
          ? 'Does not count toward a goal'
          : countsToward(item)
            ? '✓ Counts toward the goal'
            : 'Not a goal item'
        : '';
    return (
      <li key={l.key} className="rline">
        <div className="rline-main">
          <div className="rline-name">
            <b>{l.kind === 'item' ? item?.name : l.description}</b>
            {l.kind === 'item' && item && variantText(item) && <small>{variantText(item)}</small>}
            {l.kind === 'bag' && <small>Mixed bag, not sorted</small>}
            {goalNote && <small className={goalNote.startsWith('✓') ? 'good' : ''}>{goalNote}</small>}
          </div>
          <div className="rline-qty">
            {/* Only offered while there is no amount: once a number is entered the amount is known */}
            {(l.unknown || l.qty.trim() === '') && (
              <label className={`unk${p === EMPTY_QTY ? ' need' : ''}`} title="Saved without a number. The item is flagged until it is counted.">
                <input
                  type="checkbox"
                  checked={l.unknown}
                  onChange={(e) => patch(l.key, { unknown: e.target.checked, qty: e.target.checked ? '' : l.qty })}
                />
                Don’t know how many
              </label>
            )}
            <label className="sr-only" htmlFor={`q-${l.key}`}>
              {qtyWord(unit)} ({unit})
            </label>
            <input
              id={`q-${l.key}`}
              ref={(el) => {
                qtyRefs.current[l.key] = el;
              }}
              inputMode="decimal"
              placeholder={l.unknown ? '?' : qtyWord(unit)}
              value={l.qty}
              disabled={l.unknown}
              aria-invalid={p !== '' && p !== EMPTY_QTY && !detailProblems.includes(p)}
              onChange={(e) => patch(l.key, { qty: e.target.value })}
            />
            <span className="unit-tag">{unit || 'units'}</span>
          </div>
          <button
            type="button"
            className="subtle"
            aria-expanded={more}
            onClick={() => patch(l.key, { open: !more, shown: more ? [] : ['all'] })}
          >
            {more ? 'Less' : 'More'}
          </button>
          <button
            type="button"
            className="xbtn"
            title="Remove this item"
            aria-label={`Remove ${l.kind === 'item' ? (item?.name ?? 'this item') : l.description}`}
            onClick={() => setLines((cur) => cur.filter((x) => x.key !== l.key))}
          >
            ×
          </button>
        </div>
        {p && p !== EMPTY_QTY && (
          <span className="warn" role="alert">
            {p}
          </span>
        )}
        {l.kind === 'item' && item && isWeightUnit(item.unit) && (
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
        {more && (
          <div className="rline-more">
            {l.kind === 'item' && item && renderDetails(l, item)}
            {l.kind === 'item' && manyPlaces && n !== null && (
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
            {groups.length > 0 && (
              <>
                <label htmlFor={`g-${l.key}`}>From donor</label>
                <select id={`g-${l.key}`} value={l.group} onChange={(e) => patch(l.key, { group: e.target.value })}>
                  <option value="">{groupName('')}</option>
                  {groups.map((g) => (
                    <option key={g.key} value={g.key}>
                      {groupName(g.key)}
                    </option>
                  ))}
                </select>
              </>
            )}
          </div>
        )}
      </li>
    );
  };

  // Photo and voice entry is the main way in, so the donation is shown as a short summary of everything entered
  const suggestMode = suggestEnabled && hasStock;
  const [editDonor, setEditDonor] = useState<string | null>(null);
  const [editLine, setEditLine] = useState<string | null>(null);
  const shortDate = (iso: string) => {
    const d = new Date(`${iso}T00:00:00`);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' });
  };
  const summaryLine = (l: Line) => {
    if (editLine === l.key) {
      return (
        <div key={l.key} className="tb-edit">
          <ul>{renderLine(l)}</ul>
          <button type="button" className="linkbtn" onClick={() => setEditLine(null)}>
            Done
          </button>
        </div>
      );
    }
    const item = itemById(l.itemId);
    const unit = l.kind === 'item' ? (item?.unit ?? '') : l.unit;
    const p = problem(l);
    const n = parseQty(l.qty);
    const chips = [
      l.expires && `Best before ${shortDate(l.expires)}`,
      l.frozen && `Frozen ${shortDate(l.frozen)}`,
      l.level && `${levelLabels[l.level] ?? l.level}`,
      l.note.trim() && `In ${l.note.trim()}`,
      l.value.trim() && `$${l.value.trim()} each`,
      l.eachWeight.trim() && l.kind === 'item' && item && isWeightUnit(item.unit) && `${l.eachWeight} ${l.eachUnit} each`,
    ].filter(Boolean) as string[];
    return (
      <li key={l.key} className="tb-row">
        <div className="tb-main">
          <b className="tb-name">{l.kind === 'item' ? item?.name : l.description}</b>
          <span className={`tb-qty${n === null && !l.unknown ? ' need' : ''}`}>{l.unknown ? 'unknown' : n === null ? 'how many?' : `${fmtQty(n)} ${unit}`}</span>
          <button type="button" className="linkbtn" onClick={() => setEditLine(l.key)}>
            Edit
          </button>
          <button type="button" className="xbtn" aria-label={`Remove ${l.kind === 'item' ? (item?.name ?? 'this item') : l.description}`} onClick={() => setLines((cur) => cur.filter((x) => x.key !== l.key))}>
            ×
          </button>
        </div>
        {chips.length > 0 && (
          <div className="tb-chips">
            {chips.map((c) => (
              <span key={c}>{c}</span>
            ))}
          </div>
        )}
        {p && p !== EMPTY_QTY && <span className="warn">{p}</span>}
      </li>
    );
  };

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

      <div className={suggestEnabled && hasStock && data.items.length > 0 ? 'co co-voice' : 'co'}>
        <div className="co-main">
          {suggestEnabled && hasStock && data.items.length > 0 && (
            <SuggestEntry
              key={round}
              organizationId={org.organizationId}
              items={data.items}
              rf={rf}
              canEditCatalog={canEditCatalog}
              showValue={showValue}
              donorKnown={donorId !== '' || hasDraft(donorDraft)}
              onDonorHeard={donorHeard}
              onAdd={addSuggested}
              onNewItem={startNewFromSuggestion}
            />
          )}
          <section className={suggestEnabled && hasStock ? 'addpanel plain' : 'addpanel'} aria-labelledby="add-h">
            <h2 id="add-h">{suggestEnabled && hasStock ? 'Or type, search or scan' : 'Add to this donation'}</h2>
            {!suggestMode && (lines.length > 0 || groups.length > 0) && (
              <div className="donor-switch" role="group" aria-label="Who gave these items">
                {groups.length > 0 && <span className="muted">Adding for</span>}
                {groups.length > 0 &&
                  [{ key: '' }, ...groups].map((s) => (
                    <button key={s.key || 'main'} type="button" className="chip" aria-pressed={active === s.key} onClick={() => setActiveKey(s.key)}>
                      {groupName(s.key)}
                    </button>
                  ))}
                <button type="button" className="linkbtn" onClick={addGroup}>
                  + Another donor
                </button>
              </div>
            )}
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
                <>
                {newQueue.length > 0 && <p className="sub" style={{ margin: '0 0 8px' }}>{newQueue.length} more new {newQueue.length === 1 ? 'item' : 'items'} after this one</p>}
                <NewItemForm
                  initialName={newName}
                  hints={pendingNew?.hints}
                  onCancel={() => {
                    setNewName(null);
                    setPendingNew(null);
                  }}
                  onCreated={newItemCreated}
                />
                </>
              ) : staged ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    addStaged();
                  }}
                >
                  <div className="row" style={{ border: '1.5px solid var(--line)', borderRadius: 12, padding: '6px 12px', background: 'var(--bg)' }}>
                    <span className="grow">
                      <b>{staged.item.name}</b>
                      {variantText(staged.item) && <small>{variantText(staged.item)}</small>}
                    </span>
                    <button type="button" className="linkbtn" onClick={() => setStaged(null)}>
                      Change
                    </button>
                  </div>
                  <label htmlFor="st-qty">{qtyWord(staged.item.unit)} ({staged.item.unit})</label>
                  <input id="st-qty" autoFocus inputMode="decimal" value={stQty} onChange={(e) => setStQty(e.target.value)} />
                  {rf.level !== 'off' && (
                    <div role="group" aria-label={`How full is ${staged.item.name}${rf.level === 'required' ? ', required' : ''}`} style={{ marginTop: 10 }}>
                      <span style={{ display: 'block', fontWeight: 600, fontSize: 13, marginBottom: 6 }}>
                        How full{tagOf(rf.level)}
                        <span style={{ fontWeight: 500, color: 'var(--mute)' }}>{stockText(staged.item, stQty)}</span>
                      </span>
                      <div className="chips">
                        {(['out', 'low', 'okay', 'plenty'] as const).map((lv) => (
                          <button key={lv} type="button" className="chip" aria-pressed={stLevel === lv} onClick={() => setStLevel(stLevel === lv ? '' : lv)}>
                            {levelLabels[lv]}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {rf.where !== 'off' && (
                    <>
                      {data.areas.some((a) => a.location_id === defaultLoc()) && (
                        <>
                          <label htmlFor="st-area">Spot{tagOf(rf.where)}</label>
                          <select id="st-area" value={stArea} onChange={(e) => setStArea(e.target.value)}>
                            <option value="">Anywhere</option>
                            {spotList(data.areas, defaultLoc()).map((s) => (
                              <option key={s.area.id} value={s.area.id}>
                                {s.label}
                              </option>
                            ))}
                          </select>
                        </>
                      )}
                      {(!data.areas.some((a) => a.location_id === defaultLoc()) || stArea || stNote) && (
                        <>
                          <label htmlFor="st-note">{stArea || data.areas.some((a) => a.location_id === defaultLoc()) ? 'More detail' : 'Which shelf or spot'}{tagOf(rf.where)}</label>
                          <input id="st-note" value={stNote} placeholder="Closet B, shelf 2" onChange={(e) => setStNote(e.target.value)} />
                        </>
                      )}
                    </>
                  )}
                  {showValue && staged.isNew && (
                    <>
                      <label htmlFor="st-value">Worth of one (CAD, optional)</label>
                      <input id="st-value" inputMode="decimal" value={stValue} onChange={(e) => setStValue(e.target.value)} />
                    </>
                  )}
                  <button className="btn sm" style={{ marginTop: 12 }}>
                    Add to donation
                  </button>
                </form>
              ) : (
                <>
                  {(goalItems.length > 0 || goalCats.length > 0) && (
                    <div style={{ marginBottom: 12 }}>
                      <span style={{ display: 'block', fontWeight: 600, fontSize: 13, marginBottom: 6 }}>
                        Goal items
                      </span>
                      <div className="chips">
                        {goalItems.map(({ g, item }) => {
                          const added = lines.some((l) => l.kind === 'item' && l.itemId === item.id);
                          return (
                            <button
                              key={g.id}
                              type="button"
                              className="chip"
                              aria-pressed={added}
                              title={g.quantity ? `Goal: ${fmtQty(g.quantity)} ${g.unit ?? ''}` : undefined}
                              onClick={() => stage(item)}
                            >
                              {added ? '✓ ' : ''}
                              {[item.name, variantText(item)].filter(Boolean).join(' · ')}
                            </button>
                          );
                        })}
                        {goalCats.map((g) => (
                          <button
                            key={g.id}
                            type="button"
                            className="chip"
                            aria-pressed={catFilter === g.category_id}
                            onClick={() => setCatFilter(catFilter === g.category_id ? '' : (g.category_id as string))}
                          >
                            Any {data.categories.find((c) => c.id === g.category_id)?.name ?? 'item'}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <div style={{ marginBottom: 12 }}>
                    <button
                      type="button"
                      className="btn alt sm"
                      onClick={() => {
                        setScanned([]);
                        setScanning(true);
                      }}
                    >
                      Scan barcodes
                    </button>
                  </div>
                  <ItemPicker
                    label={catFilter ? `Search ${data.categories.find((c) => c.id === catFilter)?.name ?? 'the category'}` : 'Search for the item'}
                    items={catFilter ? data.items.filter((i) => i.category_id === catFilter) : data.items}
                    onPick={(it) => stage(it)}
                    onAddNew={(n) => setNewName(n)}
                  />
                  {catFilter && (
                    <button type="button" className="linkbtn" onClick={() => setCatFilter('')}>
                      Show every item
                    </button>
                  )}
                </>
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
                    <label htmlFor="bag-qty">{qtyWord(bagUnit)}</label>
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
                          <label htmlFor="bag-value">Worth of one (CAD, optional)</label>
                          <input id="bag-value" inputMode="decimal" value={bagValue} onChange={(e) => setBagValue(e.target.value)} />
                        </div>
                      )}
                    </div>
                  </div>
                )}
                <button className="btn sm" style={{ marginTop: 12 }} disabled={!bagText.trim()}>
                  Add to donation
                </button>

              </form>
            )}
          </section>

          {!suggestMode && (
          <section className="card" aria-labelledby="lines-h" style={{ marginTop: 14 }}>
            <h2 id="lines-h">In this donation ({lines.length})</h2>
            {lines.length === 0 && <p className="sub">Nothing added yet</p>}
            {(groups.length > 0 ? [{ key: '' }, ...groups] : [{ key: '' }]).map((sec) => {
              const g = groups.find((x) => x.key === sec.key);
              const mine = lines.filter((l) => (groups.some((x) => x.key === l.group) ? l.group : '') === sec.key);
              const many = groups.length > 0;
              return (
                <div
                  key={sec.key || 'main'}
                  className={many ? `dg${active === sec.key ? ' on' : ''}` : undefined}
                  // Tapping anywhere in a donor's box makes it the one items are added to
                  onClick={many ? () => setActiveKey(sec.key) : undefined}
                >
                  {many && (
                    <div className="dg-head">
                      <h3>{groupName(sec.key)}</h3>
                      <span className="dg-count">
                        {mine.length} {mine.length === 1 ? 'item' : 'items'}
                      </span>
                      {active === sec.key && <span className="dg-adding">Adding here</span>}
                      {g && (
                        <button type="button" className="xbtn" title="Remove this donor" aria-label="Remove this donor" onClick={() => removeGroup(g.key)}>
                          ×
                        </button>
                      )}
                    </div>
                  )}
                  {many && g && (
                    <PartyPicker
                      label="Donor"
                      value={g.donorId}
                      initialDraft={g.draft}
                      onChange={(id) => setGroups((cur) => cur.map((x) => (x.key === g.key ? { ...x, donorId: id } : x)))}
                      autoSave
                      onDraft={(d) => setGroups((cur) => cur.map((x) => (x.key === g.key ? { ...x, draft: d } : x)))}
                      optional={rf.donor !== 'required'}
                      help={rf.donor === 'required' ? 'Name, email or phone' : 'Name, or leave blank'}
                    />
                  )}
                  {many && !g && <p className="dg-note">Set on the right under Where it came from</p>}
                  {many && mine.length === 0 && <p className="dg-note">No items yet</p>}
                  <ul>{mine.map(renderLine)}</ul>
                </div>
              );
            })}
          </section>
          )}
        </div>

        <div className="card sticky">
          {suggestMode ? (
            <>
              <h2>This donation{lines.length > 0 ? ` · ${lines.length}` : ''}</h2>
              {lines.length === 0 && groups.length === 0 && rf.donor === 'off' && <p className="sub">Nothing added yet</p>}
              {(groups.length > 0 ? [{ key: '' }, ...groups] : [{ key: '' }]).map((sec) => {
                const g = groups.find((x) => x.key === sec.key);
                const mine = lines.filter((l) => (groups.some((x) => x.key === l.group) ? l.group : '') === sec.key);
                const many = groups.length > 0;
                const nm = sec.key === '' ? donorName(donorId) || donorDraft.name.trim() : g ? donorName(g.donorId) || g.draft.name.trim() : '';
                const editing = editDonor === sec.key;
                if (rf.donor === 'off' && !many) return <ul key="main" className="tb-list">{mine.map(summaryLine)}</ul>;
                // A donor belongs to a donation: nothing to say who gave it until something has been entered (or a donor was heard)
                if (!many && !nm && lines.length === 0) return null;
                return (
                  <div key={sec.key || 'main'} className={`tb-sec${many && active === sec.key ? ' on' : ''}`} onClick={many ? () => setActiveKey(sec.key) : undefined}>
                    {(nm || rf.donor === 'required' || editing || g) && (
                      <div className="tb-head">
                        {nm ? (
                          <h3>
                            <span>From</span> {nm}
                          </h3>
                        ) : (
                          <h3 className="none">{rf.donor === 'required' ? 'Who gave it? (required)' : 'Donor'}</h3>
                        )}
                        <button type="button" className="linkbtn" onClick={() => setEditDonor(editing ? null : sec.key)}>
                          {editing ? 'Done' : nm ? 'Change' : 'Add donor'}
                        </button>
                        {g && (
                          <button type="button" className="xbtn" title="Remove this donor" aria-label="Remove this donor" onClick={() => removeGroup(g.key)}>
                            ×
                          </button>
                        )}
                      </div>
                    )}
                    {editing &&
                      (sec.key === '' ? (
                        <PartyPicker
                          key={`${round}-${donorBoxKey}`}
                          label="Donor"
                          value={donorId}
                          initialDraft={donorDraft}
                          onChange={setDonorId}
                          optional={rf.donor !== 'required'}
                          help={rf.donor === 'required' ? 'Name, email or phone' : 'Name, or leave blank'}
                          autoSave
                          onDraft={setDonorDraft}
                        />
                      ) : g ? (
                        <PartyPicker
                          label="Donor"
                          value={g.donorId}
                          initialDraft={g.draft}
                          onChange={(id) => setGroups((cur) => cur.map((x) => (x.key === g.key ? { ...x, donorId: id } : x)))}
                          autoSave
                          onDraft={(d) => setGroups((cur) => cur.map((x) => (x.key === g.key ? { ...x, draft: d } : x)))}
                          optional={rf.donor !== 'required'}
                          help={rf.donor === 'required' ? 'Name, email or phone' : 'Name, or leave blank'}
                        />
                      ) : null)}
                    {mine.length === 0 ? <p className="tb-empty">{many ? 'No items yet' : 'Nothing added yet'}</p> : <ul className="tb-list">{mine.map(summaryLine)}</ul>}
                    {/* Not mentioned means no donor; a small link is there only for anyone who does want to name one */}
                    {!nm && !many && !editing && rf.donor !== 'required' && mine.length > 0 && (
                      <button type="button" className="tb-quiet" onClick={() => setEditDonor(sec.key)}>
                        Add donor
                      </button>
                    )}
                  </div>
                );
              })}
            </>
          ) : (
            <>
              <h2>Where it came from</h2>
              <PartyPicker
                key={`${round}-${donorBoxKey}`}
                label="Donor"
                value={donorId}
                initialDraft={donorDraft}
                onChange={setDonorId}
                optional={rf.donor !== 'required'}
                help={rf.donor === 'required' ? 'Name, email or phone' : 'Name, or leave blank'}
                autoSave
                onDraft={setDonorDraft}
              />
            </>
          )}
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
              {pledgeId && (() => {
                const p = data.pledges.find((x) => x.id === pledgeId);
                return p ? (
                  <p className="sub">
                    Promised: {p.description}
                    {p.quantity ? ` · ${p.quantity_approximate ? 'about ' : ''}${fmtQty(p.quantity)} ${p.unit ?? ''}` : ''}
                  </p>
                ) : null;
              })()}
              {pledgeId && (
                <label className="sw">
                  <input type="checkbox" checked={completes} onChange={(e) => setCompletes(e.target.checked)} />
                  This completes the promise
                </label>
              )}
            </>
          )}
          {!suggestMode && lines.length > 0 && (
            <p className="sub">
              {lines.length} {lines.length === 1 ? 'line' : 'lines'}
              {groups.length > 0 ? ', saved as one donation for each donor' : ''}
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
          {anythingEntered && (
            <button className="btn alt" style={{ width: '100%', marginTop: 10 }} onClick={clearAll}>
              Clear everything
            </button>
          )}
          <button className="btn alt" style={{ width: '100%', marginTop: 10 }} onClick={() => go('inventory')}>
            Back to inventory
          </button>
        </div>
      </div>
      {scanning && (
        <ScanFlow
          title="Scan what came in"
          onClose={() => setScanning(false)}
          onItem={scanAdd}
          summary={
            scanned.length > 0 ? (
              <ul className="scan-list" aria-label="Scanned so far">
                {scanned.map((id) => {
                  const line = lines.find((l) => l.kind === 'item' && l.itemId === id && l.group === active);
                  const item = itemById(id);
                  return (
                    <ScanRow
                      key={id}
                      name={item?.name ?? ''}
                      unit={item?.unit ?? ''}
                      qty={line?.qty ?? ''}
                      onChange={line ? (qty) => patch(line.key, { qty, unknown: false }) : undefined}
                    />
                  );
                })}
              </ul>
            ) : null
          }
        />
      )}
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
