import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReceiveFields } from '../lib/org';
import { isWeightUnit, levelLabels, parseQty, variantText } from '../lib/stock';
import {
  failureText,
  makeRecognition,
  shrinkPhoto,
  warmModel,
  suggestFromPhoto,
  suggestFromText,
  type Level,
  type PhotoMode,
  type PhotoResult,
  type SuggestFailure,
  type TextLine,
  type WeightUnit,
} from '../lib/suggest';
import type { Item } from '../lib/types';
import { ItemPicker } from './ui';

// What was heard or seen about one line, besides the item and the amount. Nothing is added until the volunteer has looked at it.
interface Details {
  donor?: string;
  // Giving out: initials or a case number for who it went to (never a name)
  recipient?: string;
  bestBefore?: string;
  frozenOn?: string;
  level?: Level;
  where?: string;
  weight?: { each: number; unit: WeightUnit };
  value?: number;
  minimum?: number;
  newCategory?: string;
  newUnit?: string;
}

interface Row {
  key: string;
  src: 'text' | 'photo';
  item: Item | null;
  // Other items it might be, one tap away
  others: Item[];
  // The name that was heard or read, shown when no list item was chosen
  heard: string;
  // Heard or seen, but the organization's list has nothing like it
  notOnList: boolean;
  note: string;
  qty: string;
  // Heard as "five bags, each with 4 of this": shown as "5 × 4" beside the total, until the volunteer changes the total
  bags?: { n: number; each: number };
  d: Details;
}

// What the volunteer changed by hand. It is kept when the model reads the words again, so a correction is never undone.
interface Edit {
  qty?: string;
  item?: Item;
  removed?: boolean;
  dropped?: (keyof Details)[];
}

export interface SuggestedLine {
  item: Item;
  qty: number;
  recipient?: string;
  donor?: string;
  expires?: string;
  frozen?: string;
  level?: string;
  where?: string;
  each?: { weight: string; unit: string };
  value?: string;
}

// An item the list does not have: staff add it, and these are the starting values for the form and for the line afterwards
export interface SuggestedNew {
  name: string;
  qty: string;
  donor?: string;
  expires?: string;
  frozen?: string;
  level?: string;
  where?: string;
  value?: string;
  hints: { category?: string | null; unit?: string | null; minimum?: number | null; pieceWeight?: number | null; pieceUnit?: string | null };
}

// A quick guess at which details a sentence mentions, from key words alone, so the checklist reacts at once while the model is
// still reading. It is only shown until the model's own answer arrives, and the model's answer replaces it.
function heardWords(text: string, mode: 'receive' | 'give'): Set<string> {
  const out = new Set<string>();
  const t = text.toLowerCase();
  if (mode === 'give') {
    if (/\b(case|client|ticket|ref|reference|file|number|initials)\b|#\s?\d|\b[A-Z]\.\s?[A-Z]\./.test(text)) out.add('recipient');
    return out;
  }
  // "By Tom" counts only with a capital letter, since "by the door" is not a donor
  if (/\b(from|donated by|given by|dropped off by|donor|courtesy of)\s+(the\s+)?[a-z]/.test(t) || /\b[Bb]y\s+[A-Z]/.test(text)) out.add('donor');
  if (/best[- ]before|expir|use by|bb\b/.test(t)) out.add('expiry');
  if (/\bfroze|\bfrozen\b/.test(t)) out.add('frozen');
  if (/\b(low|nearly out|running out|out of stock|plenty|stocked up|half full)\b/.test(t)) out.add('level');
  if (/\b(shelf|aisle|bin|rack|freezer|fridge|cupboard|closet|room|pantry|cabinet|bay)\b/.test(t)) out.add('where');
  if (/\b(lbs?|pounds?|kgs?|kilos?|grams?|oz|ounces?)\b/.test(t) && /\beach\b|\bper\b|\bapiece\b/.test(t)) out.add('weight');
  if (/keep at least|lowest|minimum/.test(t)) out.add('minimum');
  if (/\$|dollars?|\bworth\b/.test(t)) out.add('value');
  return out;
}

// How long the last few readings took on this device, so the wait can be shown as "about 5 s"
const timeKey = (k: 'text' | 'photo') => `suggest-ms-${k}`;
function expectedMs(k: 'text' | 'photo'): number {
  try {
    const list = JSON.parse(localStorage.getItem(timeKey(k)) ?? '[]') as number[];
    if (list.length > 0) return Math.max(2000, Math.round(list.reduce((a, b) => a + b, 0) / list.length / 1000) * 1000);
  } catch {
    // no saved times
  }
  return k === 'text' ? 6000 : 8000;
}
function rememberMs(k: 'text' | 'photo', ms: number) {
  try {
    const list = (JSON.parse(localStorage.getItem(timeKey(k)) ?? '[]') as number[]).slice(-4);
    localStorage.setItem(timeKey(k), JSON.stringify([...list, ms]));
  } catch {
    // not saved
  }
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const fmtDate = (iso: string) => {
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' });
};

const detailLabel: Record<keyof Details, (d: Details) => string> = {
  donor: (d) => `From ${d.donor}`,
  recipient: (d) => `To ${d.recipient}`,
  bestBefore: (d) => `Best before ${fmtDate(d.bestBefore ?? '')}`,
  frozenOn: (d) => `Frozen ${fmtDate(d.frozenOn ?? '')}`,
  level: (d) => levelLabels[d.level ?? 'okay'],
  where: (d) => `In ${d.where}`,
  weight: (d) => `One weighs ${d.weight?.each} ${d.weight?.unit}`,
  value: (d) => `Worth $${d.value} each`,
  minimum: (d) => `Keep at least ${d.minimum}`,
  newCategory: (d) => `Category: ${d.newCategory}`,
  newUnit: (d) => `Counted in ${d.newUnit}`,
};

// A line from the sentence. The key stays the same when the same item is read again, so a hand-made change finds its line.
function fromText(lines: TextLine[], byId: (id: string | null) => Item | null): Row[] {
  const seen = new Map<string, number>();
  return lines.map((l) => {
    const item = byId(l.item_id);
    const base = `t:${item ? item.id : `n:${norm(l.spoken_name)}`}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    const d: Details = {};
    if (l.donor) d.donor = l.donor;
    if (l.recipient) d.recipient = l.recipient;
    if (l.best_before) d.bestBefore = l.best_before;
    if (l.frozen_on) d.frozenOn = l.frozen_on;
    if (l.level) d.level = l.level;
    if (l.where) d.where = l.where;
    if (l.weight_each && l.weight_unit) d.weight = { each: l.weight_each, unit: l.weight_unit };
    if (typeof l.value_each === 'number') d.value = l.value_each;
    if (l.minimum) d.minimum = l.minimum;
    if (l.new_category) d.newCategory = l.new_category;
    if (l.new_unit) d.newUnit = l.new_unit;
    return {
      key: n === 0 ? base : `${base}#${n}`,
      src: 'text' as const,
      item,
      others: [],
      heard: l.spoken_name,
      notOnList: item === null && !l.needs_clarification,
      note: l.needs_clarification ? l.reason || 'Not sure about this one. Check it.' : '',
      qty: l.qty === null ? '' : String(l.qty),
      bags: l.containers && l.per_container ? { n: l.containers, each: l.per_container } : undefined,
      d,
    };
  });
}

const sure = (c: 'high' | 'medium' | 'low') => (c === 'high' ? '' : 'Not sure. Check it, or pick another.');

// A photo: the main item (or every kind of item), and things that were also in view
function fromPhoto(res: PhotoResult, mode: PhotoMode, photoId: string, byId: (id: string | null) => Item | null): { rows: Row[]; also: { key: string; item: Item | null; name: string }[] } {
  // An older server answers without "things" and "others"; the main item still works
  const first = { matches: res.matches, new_item: res.new_item, label_text: res.label_text, count: null };
  const all = res.things && res.things.length > 0 ? res.things : [first];
  const things = mode === 'all' ? all : all.slice(0, 1);
  const rows = things.map((t, i): Row => {
    const found = t.matches.map((m) => ({ item: byId(m.item_id), confidence: m.confidence })).filter((m): m is { item: Item; confidence: 'high' | 'medium' | 'low' } => m.item !== null);
    if (found.length === 0) {
      return { key: `p:${photoId}:${i}`, src: 'photo', item: null, others: [], heard: t.new_item?.name ?? t.label_text, notOnList: true, note: '', qty: t.count !== null ? String(t.count) : '', d: t.new_item?.category ? { newCategory: t.new_item.category } : {} };
    }
    const best = found[0];
    return {
      key: `p:${photoId}:${i}`,
      src: 'photo',
      item: best.item,
      others: found.slice(1).map((f) => f.item),
      heard: t.label_text,
      notOnList: false,
      note: sure(best.confidence),
      qty: t.count !== null ? String(t.count) : '',
      d: {},
    };
  });
  const also = mode === 'all' ? [] : (res.others ?? []).map((o, i) => ({ key: `a:${photoId}:${i}`, item: byId(o.item_id), name: o.name }));
  return { rows, also };
}

// Take a photo, say it, or type it, all in one place. The words are read as they come in, and a list of the details an
// organization can collect ticks off as each one is mentioned. It only suggests; saving goes through the same screen and
// checks as typing.
export function SuggestEntry(props: {
  organizationId: string;
  items: Item[];
  rf: ReceiveFields;
  canEditCatalog: boolean;
  showValue: boolean;
  // The donation already has a donor, so "who gave it" counts as done
  donorKnown: boolean;
  // The first donor named, as soon as it is heard, so the donor box fills in while talking
  onDonorHeard?: (name: string) => void;
  // Giving items out instead of receiving them: only items, amounts and a short reference for who got it
  mode?: 'receive' | 'give';
  recipientMode?: 'off' | 'optional' | 'required';
  recipientKnown?: boolean;
  onRecipientHeard?: (reference: string) => void;
  onAdd: (lines: SuggestedLine[]) => void;
  onNewItem?: (n: SuggestedNew) => void;
}) {
  const { organizationId, items, rf, canEditCatalog, showValue, donorKnown, onDonorHeard, onAdd, onNewItem, onRecipientHeard } = props;
  const mode = props.mode ?? 'receive';
  const give = mode === 'give';
  const recipientMode = props.recipientMode ?? 'optional';
  const recipientKnown = props.recipientKnown ?? false;
  const [text, setText] = useState('');
  const [interim, setInterim] = useState('');
  const [listening, setListening] = useState(false);
  const [canListen] = useState(() => makeRecognition() !== null);
  const rec = useRef<ReturnType<typeof makeRecognition>>(null);
  const [textRows, setTextRows] = useState<Row[]>([]);
  const [reading, setReading] = useState(false);
  const [photoRows, setPhotoRows] = useState<Row[]>([]);
  const [also, setAlso] = useState<{ key: string; item: Item | null; name: string }[]>([]);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [help, setHelp] = useState(false);
  // The words the model last read
  const [readText, setReadText] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const photoMode = useRef<PhotoMode>('one');
  function pickPhoto(m: PhotoMode) {
    photoMode.current = m;
    fileRef.current?.click();
  }
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [failure, setFailure] = useState<SuggestFailure | null>(null);
  const itemIds = useMemo(() => items.map((i) => i.id), [items]);
  const byId = (id: string | null) => (id ? (items.find((i) => i.id === id) ?? null) : null);

  // The rows as the volunteer sees them: what was heard, with their own changes on top
  const shown = useMemo(() => {
    const apply = (r: Row): Row | null => {
      const e = edits[r.key];
      if (e?.removed) return null;
      const d = { ...r.d };
      for (const k of e?.dropped ?? []) delete d[k];
      const item = e?.item ?? r.item;
      return { ...r, item, notOnList: item ? false : r.notOnList, note: e?.item ? '' : r.note, qty: e?.qty ?? r.qty, d };
    };
    const fromWords = textRows.map(apply).filter((r): r is Row => r !== null);
    const said = new Set(fromWords.map((r) => r.item?.id).filter(Boolean));
    // What the words say about an item wins over the same item seen in the photo
    const fromPics = photoRows.map(apply).filter((r): r is Row => r !== null && !(r.item && said.has(r.item.id)));
    return [...fromPics, ...fromWords];
  }, [textRows, photoRows, edits]);

  const heardDonor = rf.donor !== 'off' ? (shown.find((r) => r.d.donor)?.d.donor ?? '') : '';
  const lastDonor = useRef('');
  useEffect(() => {
    if (heardDonor && heardDonor !== lastDonor.current) {
      lastDonor.current = heardDonor;
      onDonorHeard?.(heardDonor);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heardDonor]);

  const heardRecipient = give ? (shown.find((r) => r.d.recipient)?.d.recipient ?? '') : '';
  const lastRecipient = useRef('');
  useEffect(() => {
    if (heardRecipient && heardRecipient !== lastRecipient.current) {
      lastRecipient.current = heardRecipient;
      onRecipientHeard?.(heardRecipient);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heardRecipient]);

  const photoItemIds = useMemo(() => photoRows.map((r) => (edits[r.key]?.item ?? r.item)?.id).filter((x): x is string => !!x), [photoRows, edits]);

  // Reading the words: a moment after the words stop changing, and never two at once
  const latest = useRef({ text, photoItemIds });
  latest.current = { text, photoItemIds };
  const busy = useRef(false);
  const again = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    // Set again on every start: React runs effects twice in development
    alive.current = true;
    // Opening the panel is the sign that someone is about to use it: have the model ready
    warmModel();
    return () => {
      alive.current = false;
      rec.current?.stop();
    };
  }, []);

  async function read() {
    if (busy.current) {
      again.current = true;
      return;
    }
    busy.current = true;
    setReading(true);
    try {
      do {
        again.current = false;
        const { text: sentence, photoItemIds: seen } = latest.current;
        if (sentence.trim().length < 3) {
          if (alive.current) setTextRows([]);
          continue;
        }
        const started = Date.now();
        const res = await suggestFromText(organizationId, itemIds, sentence.trim(), seen, mode);
        if (!alive.current) return;
        if (!res.ok) {
          setFailure(res.error);
          setReadText(sentence);
        } else {
          rememberMs('text', Date.now() - started);
          setReadText(sentence);
          setFailure(null);
          setTextRows(fromText(res.value, byId));
        }
      } while (again.current);
    } finally {
      busy.current = false;
      if (alive.current) setReading(false);
    }
  }

  const seenKey = photoItemIds.join(',');
  useEffect(() => {
    if (text.trim().length < 3) {
      setTextRows([]);
      return;
    }
    const t = window.setTimeout(() => void read(), 800);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, seenKey]);

  function toggleListening() {
    if (listening) {
      rec.current?.stop();
      return;
    }
    const r = makeRecognition();
    if (!r) return;
    rec.current = r;
    r.lang = 'en-CA';
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (e) => {
      let said = '';
      let partial = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) said += e.results[i][0].transcript + ' ';
        else partial += e.results[i][0].transcript;
      }
      if (said) setText((cur) => `${cur}${cur && !cur.endsWith(' ') ? ' ' : ''}${said}`.trimStart());
      setInterim(partial);
    };
    r.onend = () => {
      setListening(false);
      setInterim('');
      // Stopped talking: read it now, without the usual short pause
      window.setTimeout(() => void read(), 150);
    };
    r.onerror = () => {
      setListening(false);
      setInterim('');
    };
    setListening(true);
    r.start();
  }

  async function onPhoto(file: File | undefined, mode: PhotoMode) {
    if (!file) return;
    setFailure(null);
    setPhotoBusy(true);
    try {
      let image: string;
      try {
        image = await shrinkPhoto(file);
      } catch {
        return setFailure('bad_photo');
      }
      const started = Date.now();
      const res = await suggestFromPhoto(organizationId, itemIds, image, mode);
      if (!res.ok) return setFailure(res.error);
      rememberMs('photo', Date.now() - started);
      const made = fromPhoto(res.value, mode, crypto.randomUUID(), byId);
      setPhotoRows((cur) => [...cur, ...made.rows]);
      setAlso((cur) => [...cur, ...made.also]);
    } catch {
      setFailure('bad_request');
    } finally {
      setPhotoBusy(false);
    }
  }

  const edit = (key: string, change: Edit) => setEdits((cur) => ({ ...cur, [key]: { ...cur[key], ...change } }));
  const drop = (key: string, field: keyof Details) => setEdits((cur) => ({ ...cur, [key]: { ...cur[key], dropped: [...(cur[key]?.dropped ?? []), field] } }));
  const qtyOk = (r: Row) => {
    const n = parseQty(r.qty);
    return n !== null && n > 0;
  };

  // Something that was also in the photo, added as its own line
  function addAlso(a: { key: string; item: Item | null; name: string }) {
    setAlso((cur) => cur.filter((x) => x.key !== a.key));
    setPhotoRows((cur) => [...cur, { key: a.key, src: 'photo', item: a.item, others: [], heard: a.name, notOnList: a.item === null, note: '', qty: '', d: {} }]);
  }

  // The details this organization collects, as a list that fills in while people talk
  const lineRows = shown;
  const byWeight = (r: Row) => !!r.item && isWeightUnit(r.item.unit) && !r.item.piece_weight;
  type Field = { id: string; label: string; mode: 'required' | 'optional'; hint: string; of: number; have: number };
  const fields: Field[] = [];
  const count = (rows: Row[], has: (r: Row) => boolean) => ({ of: rows.length, have: rows.filter(has).length });
  fields.push({ id: 'items', label: give ? 'What’s going out and how many' : 'What came in and how many', mode: 'required', hint: '“twelve cans of corn”', ...count(lineRows, (r) => !!r.item && qtyOk(r)) });
  if (give) {
    fields.push({
      id: 'recipient',
      label: recipientMode === 'off' ? 'Reference' : 'Given to',
      mode: recipientMode === 'required' ? 'required' : 'optional',
      hint: '“case 4821”',
      ...count(lineRows, (r) => recipientKnown || !!r.d.recipient),
    });
  }
  if (rf.donor !== 'off') {
    const c = count(lineRows, (r) => donorKnown || !!r.d.donor);
    fields.push({ id: 'donor', label: 'Who gave it', mode: rf.donor === 'required' ? 'required' : 'optional', hint: '“from the Smith family”', ...c });
  }
  if (rf.expiry !== 'off') fields.push({ id: 'expiry', label: 'Best-before date', mode: rf.expiry === 'required' ? 'required' : 'optional', hint: '“best before March 2028”', ...count(lineRows, (r) => !!r.d.bestBefore) });
  if (rf.frozen !== 'off') fields.push({ id: 'frozen', label: 'Date it was frozen', mode: rf.frozen === 'required' ? 'required' : 'optional', hint: '“frozen on December 1”', ...count(lineRows, (r) => !!r.d.frozenOn) });
  if (rf.level !== 'off') fields.push({ id: 'level', label: 'How full the stock is', mode: rf.level === 'required' ? 'required' : 'optional', hint: '“we’re low on this”', ...count(lineRows, (r) => !!r.d.level) });
  if (rf.where !== 'off') fields.push({ id: 'where', label: 'Which shelf or spot', mode: rf.where === 'required' ? 'required' : 'optional', hint: '“goes on shelf B”', ...count(lineRows, (r) => !!r.d.where) });
  const weighed = give ? [] : lineRows.filter(byWeight);
  if (weighed.length > 0) fields.push({ id: 'weight', label: 'What one piece weighs', mode: canEditCatalog ? 'required' : 'optional', hint: '“each bag is two pounds”', ...count(weighed, (r) => !!r.d.weight) });
  const fresh = give ? [] : lineRows.filter((r) => r.notOnList);
  if (fresh.length > 0) {
    fields.push({ id: 'category', label: 'Category of the new item', mode: 'optional', hint: '“a canned food”', ...count(fresh, (r) => !!r.d.newCategory) });
    if (rf.minimum !== 'off' && canEditCatalog) fields.push({ id: 'minimum', label: 'Lowest amount to keep', mode: rf.minimum === 'required' ? 'required' : 'optional', hint: '“keep at least 20”', ...count(fresh, (r) => !!r.d.minimum) });
    if (showValue) fields.push({ id: 'value', label: 'What one is worth', mode: 'optional', hint: '“about three dollars each”', ...count(fresh, (r) => r.d.value !== undefined) });
  }

  // For each line, the required details nobody has mentioned yet
  const missing = (r: Row): string[] => {
    const out: string[] = [];
    if (!r.item) return out;
    if (rf.expiry === 'required' && !r.d.bestBefore) out.push('best-before date');
    if (rf.frozen === 'required' && !r.d.frozenOn) out.push('date frozen');
    if (rf.level === 'required' && !r.d.level) out.push('how full');
    if (rf.where === 'required' && !r.d.where) out.push('shelf or spot');
    if (canEditCatalog && byWeight(r) && !r.d.weight) out.push('weight of one');
    return out;
  };

  const ready = shown.filter((r) => r.item && qtyOk(r));
  // Items the list does not have go to the new-item form, one after another, when staff press the main button
  const toCreate = !give && canEditCatalog ? shown.filter((r) => !r.item && r.notOnList && r.heard.trim() !== '') : [];
  const waiting = shown.length - ready.length - toCreate.length;
  const hasAnything = text.trim() !== '' || photoRows.length > 0 || shown.length > 0;

  function startOver() {
    rec.current?.stop();
    setText('');
    setInterim('');
    setTextRows([]);
    setPhotoRows([]);
    setAlso([]);
    setEdits({});
    setFailure(null);
  }

  function add() {
    const keep = (on: boolean, v: string | undefined) => (on ? v : undefined);
    if (ready.length > 0)
      onAdd(
        ready.map((r) => ({
          item: r.item as Item,
          qty: parseQty(r.qty) as number,
          recipient: give ? r.d.recipient : undefined,
          donor: keep(rf.donor !== 'off', r.d.donor),
          expires: keep(rf.expiry !== 'off', r.d.bestBefore),
          frozen: keep(rf.frozen !== 'off', r.d.frozenOn),
          level: keep(rf.level !== 'off', r.d.level),
          where: keep(rf.where !== 'off', r.d.where),
          each: r.d.weight ? { weight: String(r.d.weight.each), unit: r.d.weight.unit } : undefined,
        })),
      );
    // Items the list does not have are lined up for the new-item form, so none of them is forgotten
    for (const r of toCreate) addNew(r);
    // What is left is only what could not be added yet (an item staff has not named)
    setEdits((cur) => {
      const next = { ...cur };
      for (const r of ready) next[r.key] = { ...next[r.key], removed: true };
      return next;
    });
    setText('');
    setInterim('');
  }

  function addNew(r: Row) {
    onNewItem?.({
      name: r.heard || 'New item',
      qty: r.qty,
      donor: rf.donor !== 'off' ? r.d.donor : undefined,
      expires: rf.expiry !== 'off' ? r.d.bestBefore : undefined,
      frozen: rf.frozen !== 'off' ? r.d.frozenOn : undefined,
      level: rf.level !== 'off' ? r.d.level : undefined,
      where: rf.where !== 'off' ? r.d.where : undefined,
      value: showValue && r.d.value !== undefined ? String(r.d.value) : undefined,
      hints: { category: r.d.newCategory, unit: r.d.newUnit, minimum: r.d.minimum, pieceWeight: r.d.weight?.each, pieceUnit: r.d.weight?.unit },
    });
    edit(r.key, { removed: true });
  }

  // The words the model has not read yet: their key words tick the checklist lightly until the real answer comes in
  const unread = text.trim() !== readText.trim();
  const guessed = unread ? heardWords(text, mode) : new Set<string>();
  const status = (f: Field) => {
    if (f.of > 0 && f.have === f.of) return 'done';
    if (f.have > 0) return 'part';
    return guessed.has(f.id) ? 'heard' : 'none';
  };

  const waiting_ = reading || photoBusy;
  const expected = reading ? expectedMs('text') : expectedMs('photo');

  return (
    <section className="sg-card" aria-labelledby="sg-h">
      <div className="sg-top">
        <h2 id="sg-h">{give ? 'What’s going out?' : 'What came in?'}</h2>
        <span className="sg-legend">
          <span className="sg-star">*</span> required
        </span>
        <button type="button" className="sg-help" aria-expanded={help} aria-label="How this works" onClick={() => setHelp((h) => !h)}>
          ?
        </button>
      </div>
      {help && (
        <div className="sg-helptext" role="note">
          <p>Say it, type it or take a photo, then check the list before adding.</p>
          {give && <p>For who it went to, say initials or a case number, not a name.</p>}
          <ul>
            <li>
              <span className="sg-key heard">✓</span> Light green: heard, still checking.
            </li>
            <li>
              <span className="sg-key done">✓</span> Dark green: understood.
            </li>
            <li>
              <span className="sg-key part">◐</span> Yellow: said for some items, not all.
            </li>
            <li>
              <span className="sg-key req">*</span> Red outline: required before you can save.
            </li>
          </ul>
          <p>
            <b>1 item</b> photo: the main item, plus a “+” button for anything else it sees. <b>Everything</b> photo: every kind of item it sees, all added at once.
          </p>
          <p>
            {canListen ? 'Your browser turns speech into text.' : 'This browser can’t listen, so type it.'} Words and photos go to our own AI server and are not saved.
          </p>
        </div>
      )}

      <ul className="sg-check" aria-label="Details you can mention">
        {fields.map((f) => {
          const s = status(f);
          return (
            <li key={f.id} className={`sg-pill ${s}${f.mode === 'required' ? ' req' : ''}`}>
              <span aria-hidden="true">{s === 'done' || s === 'heard' ? '✓' : s === 'part' ? '◐' : ''}</span>
              {f.label}
              {f.mode === 'required' && <span className="sg-star" aria-hidden="true">*</span>}
              {f.of > 1 && s === 'part' && <small>{f.have}/{f.of}</small>}
              <span className="sr-only">
                {f.mode === 'required' ? ', required' : ', optional'}
                {s === 'done' ? ', done' : s === 'part' ? `, ${f.have} of ${f.of} done` : ', not mentioned yet'}
              </span>
            </li>
          );
        })}
      </ul>

      <label htmlFor="sg-text" className="sr-only">
        Say or type it
      </label>
      <textarea
        id="sg-text"
        rows={2}
        value={text}
        maxLength={1200}
        placeholder={give ? 'Three bags of rice and two milk, case 4821' : 'Twelve cans of corn, best before March 2028, from the Smith family'}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="sg-actions">
        {canListen && (
          <button type="button" className={`btn seed sg-mic${listening ? ' on' : ''}`} aria-pressed={listening} onClick={toggleListening}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <rect x="9" y="3" width="6" height="12" rx="3" />
              <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
            </svg>
            {listening ? 'Stop' : 'Speak'}
          </button>
        )}
        {(['one', 'all'] as const).map((m) => (
          <button
            key={m}
            type="button"
            className="btn alt"
            disabled={photoBusy}
            title={m === 'one' ? 'Photo of one item' : 'Photo of everything'}
            aria-label={m === 'one' ? 'Photo of one item' : 'Photo of everything'}
            onClick={() => pickPhoto(m)}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
              <circle cx="12" cy="13" r="3.5" />
            </svg>
            {m === 'one' ? '1 item' : 'Everything'}
          </button>
        ))}
        <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          void onPhoto(f, photoMode.current);
        }} />
      </div>
      {listening && (
        <p className="sg-live" aria-live="polite">
          <span className="sg-dot" aria-hidden="true" /> {interim ? `Hearing: ${interim}` : 'Listening… say it all, then tap Stop'}
        </p>
      )}
      {waiting_ && (
        <div className="sg-wait" role="status">
          <span>
            {photoBusy ? 'Looking at the photo' : 'Reading'}… about {Math.round(expected / 1000)} s
          </span>
          <span className="sg-bar" aria-hidden="true">
            <i style={{ animationDuration: `${expected}ms` }} />
          </span>
        </div>
      )}

      {failure && (
        <p className="notice error" role="alert" style={{ marginTop: 10 }}>
          {failureText[failure]}
        </p>
      )}

      {also.length > 0 && (
        <div style={{ marginTop: 10 }}>
          <span style={{ fontWeight: 600, fontSize: 13 }}>Also in the photo</span>
          <div className="chips" role="group" aria-label="Also in the photo" style={{ marginTop: 6 }}>
            {also.map((a) => (
              <button key={a.key} type="button" className="chip" onClick={() => addAlso(a)}>
                + {a.item ? a.item.name : a.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {shown.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <ul className="sg-list" aria-label="What was understood">
            {shown.map((r) => {
              const need = missing(r);
              const chips = (Object.keys(r.d) as (keyof Details)[]).filter((k) => {
                if (give) return k === 'recipient';
                if (k === 'recipient') return false;
                if (k === 'donor') return rf.donor !== 'off';
                if (k === 'bestBefore') return rf.expiry !== 'off';
                if (k === 'frozenOn') return rf.frozen !== 'off';
                if (k === 'level') return rf.level !== 'off';
                if (k === 'where') return rf.where !== 'off';
                if (k === 'value') return showValue;
                if (k === 'minimum') return rf.minimum !== 'off' && canEditCatalog;
                return true;
              });
              return (
                <li key={r.key} className="sg-row">
                  <div className="sg-head">
                    <span className="grow">
                      {r.item ? (
                        <>
                          <b>{r.item.name}</b>
                          {variantText(r.item) && <small> {variantText(r.item)}</small>}
                        </>
                      ) : (
                        <b>{r.notOnList ? `Not on your list: ${r.heard || 'unknown item'}` : r.heard ? `Which item is “${r.heard}”?` : 'Which item is it?'}</b>
                      )}
                    </span>
                    <button type="button" className="xbtn" aria-label="Remove this line" onClick={() => edit(r.key, { removed: true })}>
                      ×
                    </button>
                  </div>
                  {r.note && <p className="warn" style={{ margin: '4px 0' }}>{r.note}</p>}
                  {r.others.length > 0 && (
                    <div className="chips" style={{ marginTop: 6 }} role="group" aria-label="Other possible items">
                      {r.others.map((o) => (
                        <button key={o.id} type="button" className="chip" onClick={() => edit(r.key, { item: o })}>
                          {o.name}
                          {variantText(o) ? ` · ${variantText(o)}` : ''}
                        </button>
                      ))}
                    </div>
                  )}
                  {!r.item && (
                    <>
                      <ItemPicker label={toCreate.some((t) => t.key === r.key) ? 'Or pick one from your list' : 'Pick the item'} items={items} onPick={(it) => edit(r.key, { item: it })} onAddNew={give ? undefined : () => addNew(r)} />
                      {/* Staff: the main button below opens the new-item form for each of these, one after another */}
                      {!give && r.notOnList && !canEditCatalog && <p className="sub">Ask staff to add this item.</p>}
                    </>
                  )}
                  {r.item && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
                      <label htmlFor={`sg-q-${r.key}`} className="sr-only">
                        How many {r.item.unit}
                      </label>
                      <input
                        id={`sg-q-${r.key}`}
                        inputMode="decimal"
                        placeholder="How many"
                        value={r.qty}
                        aria-invalid={r.qty !== '' && !qtyOk(r)}
                        onChange={(e) => edit(r.key, { qty: e.target.value })}
                        style={{ maxWidth: 120 }}
                      />
                      <small>
                        {r.item.unit}
                        {r.bags && r.qty === String(r.bags.n * r.bags.each) && ` · ${r.bags.n} × ${r.bags.each}`}
                      </small>
                    </div>
                  )}
                  {chips.length > 0 && (
                    <div className="chips" style={{ marginTop: 8 }} role="group" aria-label="Details heard">
                      {chips.map((k) => (
                        <span key={k} className="chip sg-detail">
                          {detailLabel[k](r.d)}
                          <button type="button" aria-label={`Remove: ${detailLabel[k](r.d)}`} onClick={() => drop(r.key, k)}>
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  {need.length > 0 && <p className="warn" style={{ margin: '6px 0 0' }}>Still needed: {need.join(', ')}</p>}
                </li>
              );
            })}
          </ul>
          {waiting > 0 && <p className="sub">{waiting === 1 ? '1 line needs' : `${waiting} lines need`} an item or amount.</p>}
          <button type="button" className="btn seed" style={{ width: '100%', marginTop: 10 }} disabled={ready.length + toCreate.length === 0} onClick={add}>
            {ready.length + toCreate.length > 1 ? `Add ${ready.length + toCreate.length} items to the ${give ? 'cart' : 'donation'}` : `Add to the ${give ? 'cart' : 'donation'}`}
          </button>
        </div>
      )}
      {hasAnything && (
        <button type="button" className="linkbtn" onClick={startOver}>
          Start over
        </button>
      )}
    </section>
  );
}
