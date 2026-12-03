import { ReactNode, useRef, useState } from 'react';
import { findItemByCode, linkBarcode, normalizeCode, suggestName, validCode } from '../lib/barcodes';
import { useStock } from '../lib/stock';
import type { Item } from '../lib/types';
import { BarcodeScanner } from './BarcodeScanner';
import { NewItemForm } from './Catalog';
import { ItemPicker, useToast } from './ui';

// Scanning from the camera. A barcode that was linked before finds its item at once. A new barcode asks once which item
// it is, remembers the answer for the whole organization, and never asks again. `onItem` is told each time an item is
// scanned, so the screen can add one to its list.
export function ScanFlow(props: { title: string; onItem: (item: Item) => void; onClose: () => void; summary?: ReactNode }) {
  const { org, data, allItems, canEditCatalog } = useStock();
  const toast = useToast();
  const [message, setMessage] = useState('');
  const [unknown, setUnknown] = useState<{ code: string; suggested: string | null } | null>(null);
  const [newName, setNewName] = useState<string | null>(null);
  const known = useRef(new Map<string, string>());

  async function onCode(raw: string) {
    const code = normalizeCode(raw);
    if (!validCode(code)) return setMessage('That does not look like a barcode.');
    let itemId = known.current.get(code) ?? null;
    if (!itemId) {
      try {
        itemId = await findItemByCode(org.organizationId, code);
      } catch {
        return setMessage('Could not look that up. Check the connection and scan again.');
      }
    }
    if (itemId) {
      known.current.set(code, itemId);
      const item = data.items.find((i) => i.id === itemId);
      if (item) {
        props.onItem(item);
        return setMessage(`Added ${item.name}`);
      }
      const other = allItems.find((i) => i.id === itemId);
      return setMessage(other ? `${other.name} is in another program. Switch programs to use it.` : 'That item was removed.');
    }
    setMessage('');
    setUnknown({ code, suggested: null });
    void suggestName(code).then((name) => setUnknown((u) => (u && u.code === code ? { ...u, suggested: name } : u)));
  }

  async function choose(item: Item) {
    if (!unknown) return;
    const problem = await linkBarcode(org.organizationId, item.id, unknown.code);
    if (problem) toast(problem);
    else known.current.set(unknown.code, item.id);
    props.onItem(item);
    setMessage(problem ? `Added ${item.name}` : `Added ${item.name}. Next time this barcode is automatic.`);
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
