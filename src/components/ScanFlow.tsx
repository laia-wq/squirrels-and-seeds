import { ReactNode, useRef, useState } from 'react';
import { findItemByCode, linkBarcode, looksLikeCase, normalizeCode, parseUnits, suggestName, validCode } from '../lib/barcodes';
import { parseQty, useStock } from '../lib/stock';
import type { Item } from '../lib/types';
import { BarcodeScanner } from './BarcodeScanner';
import { NewItemForm } from './Catalog';
import { ItemPicker, useToast } from './ui';

// One row of the "scanned so far" list. The amount can be typed or stepped right here, so a stack of the same item is
// scanned once and the count typed, without closing the camera. `onChange` is missing when the amount cannot be edited here.
export function ScanRow(props: { name: string; unit: string; qty: string; onChange?: (qty: string) => void }) {
  const { name, unit, qty, onChange } = props;
  if (!onChange) {
    return (
      <li>
        <span>{name}</span>
        <b>{qty === '' ? 'enter the amount' : `${qty} ${unit}`}</b>
      </li>
    );
  }
  const step = (by: number) => {
    const next = Math.max(0, Math.round(((parseQty(qty) ?? 0) + by) * 1000) / 1000);
    onChange(next === 0 ? '' : String(next));
  };
  return (
    <li>
      <span>{name}</span>
      <span className="scan-qty">
        <button type="button" className="btn alt sm" aria-label={`One fewer ${name}`} onClick={() => step(-1)}>
          −
        </button>
        <input
          aria-label={`Amount of ${name}`}
          inputMode="decimal"
          placeholder="amount"
          value={qty}
          onChange={(e) => onChange(e.target.value)}
          onFocus={(e) => e.target.select()}
        />
        <button type="button" className="btn alt sm" aria-label={`One more ${name}`} onClick={() => step(1)}>
          +
        </button>
        <small>{unit}</small>
      </span>
    </li>
  );
}

// Scanning from the camera. A barcode that was linked before finds its item at once. A new barcode asks once which item
// it is (and, for a case, how many are inside), remembers the answer for the whole organization, and never asks again.
// `onItem` is told each time something is scanned, with how many of the item it stands for (1 for a package, more for a
// case), so the screen can add that many to its list.
export function ScanFlow(props: { title: string; onItem: (item: Item, units: number) => void; onClose: () => void; summary?: ReactNode }) {
  const { org, data, allItems, canEditCatalog } = useStock();
  const toast = useToast();
  const [message, setMessage] = useState('');
  const [unknown, setUnknown] = useState<{ code: string; suggested: string | null } | null>(null);
  const [newName, setNewName] = useState<string | null>(null);
  const [unitsText, setUnitsText] = useState('1');
  const known = useRef(new Map<string, { itemId: string; units: number }>());

  async function onCode(raw: string) {
    const code = normalizeCode(raw);
    if (!validCode(code)) return setMessage('That does not look like a barcode.');
    let found = known.current.get(code) ?? null;
    if (!found) {
      try {
        found = await findItemByCode(org.organizationId, code);
      } catch {
        return setMessage('Could not look that up. Check the connection and scan again.');
      }
    }
    if (found) {
      known.current.set(code, found);
      const item = data.items.find((i) => i.id === found.itemId);
      if (item) {
        props.onItem(item, found.units);
        return setMessage(found.units > 1 ? `Added ${found.units} × ${item.name}` : `Added ${item.name}`);
      }
      const other = allItems.find((i) => i.id === found.itemId);
      return setMessage(other ? `${other.name} is in another program. Switch programs to use it.` : 'That item was removed.');
    }
    setMessage('');
    // A 14-digit code is usually a case, so the count is asked for; a package code starts at one unit
    setUnitsText(looksLikeCase(code) ? '' : '1');
    setUnknown({ code, suggested: null });
    void suggestName(code).then((name) => setUnknown((u) => (u && u.code === code ? { ...u, suggested: name } : u)));
  }

  const units = parseUnits(unitsText);

  async function choose(item: Item) {
    if (!unknown || units === null) return;
    const problem = await linkBarcode(org.organizationId, item.id, unknown.code, units);
    if (problem) toast(problem);
    else known.current.set(unknown.code, { itemId: item.id, units });
    props.onItem(item, units);
    const what = units > 1 ? `${units} × ${item.name}` : item.name;
    setMessage(problem ? `Added ${what}` : `Added ${what}. Next time this barcode is automatic.`);
    setUnknown(null);
    setNewName(null);
  }

  return (
    <BarcodeScanner title={props.title} onClose={props.onClose} onCode={(c) => void onCode(c)} paused={unknown !== null} message={message}>
      {unknown && newName === null && (
        <div className="scan-new">
          <b>New barcode</b> <small style={{ color: 'var(--mute)' }}>{unknown.code}</small>
          <p className="sub" style={{ margin: '4px 0 0' }}>
            Pick its item once. After that, scanning it adds it by itself.
          </p>
          <label htmlFor="scan-units">
            {looksLikeCase(unknown.code) ? 'This looks like a case. How many are inside?' : 'How many does one scan add?'}
          </label>
          <input
            id="scan-units"
            inputMode="numeric"
            value={unitsText}
            aria-invalid={units === null}
            onChange={(e) => setUnitsText(e.target.value)}
            style={{ maxWidth: 110 }}
          />
          <p className="sub" style={{ margin: '4px 0 8px' }}>
            {units === null ? 'Enter a whole number, 1 to 1000.' : units === 1 ? 'Use 1 for a single package.' : `Each scan will add ${units}.`}
          </p>
          <ItemPicker
            label="Which item is it?"
            items={data.items}
            onPick={(it) => void choose(it)}
            onAddNew={canEditCatalog ? (n) => setNewName(n) : undefined}
          />
          {canEditCatalog && (
            <button type="button" className="linkbtn" onClick={() => setNewName(unknown.suggested ?? '')}>
              {unknown.suggested ? `Add “${unknown.suggested}” as a new item` : 'Add it as a new item'}
            </button>
          )}
          <button type="button" className="linkbtn" onClick={() => setUnknown(null)}>
            Skip
          </button>
        </div>
      )}
      {unknown && newName !== null && (
        <div className="scan-new">
          <NewItemForm initialName={newName} onCancel={() => setNewName(null)} onCreated={(item) => void choose(item)} />
        </div>
      )}
      {props.summary}
    </BarcodeScanner>
  );
}
