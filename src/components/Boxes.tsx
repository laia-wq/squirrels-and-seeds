import { useState } from 'react';
import { friendlyError } from '../lib/post';
import { removeBox, saveBox, type Box, type BoxLine } from '../lib/boxes';
import { fmtQty, isWeightUnit, parseQty, useStock, variantText } from '../lib/stock';
import { ItemPicker, Modal, useToast } from './ui';

// Make, change or remove a ready-made box (or bag, or hamper): a name and the items that go in it each time.
// Staff only. "initialLines" starts a new box from the items already in the give-out cart.
export function BoxEditor(props: { box: Box | null; initialLines?: BoxLine[]; onClose: () => void; onSaved: () => void }) {
  const { org, data } = useStock();
  const toast = useToast();
  const [name, setName] = useState(props.box?.name ?? '');
  const start = props.box?.lines ?? props.initialLines ?? [];
  // Items that are outside the program being shown stay in the box untouched
  const hidden = start.filter((l) => !data.items.some((i) => i.id === l.item_id));
  const [lines, setLines] = useState(
    start.filter((l) => data.items.some((i) => i.id === l.item_id)).map((l) => ({ item_id: l.item_id, qty: String(l.quantity) })),
  );
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const itemOf = (id: string) => data.items.find((i) => i.id === id);

  const problem = (l: { item_id: string; qty: string }) => {
    const n = parseQty(l.qty);
    if (n === null || n <= 0) return 'Enter an amount above zero';
    const item = itemOf(l.item_id);
    // Things counted one by one are not split; only weights can have a fraction (pieces are whole)
    if (!Number.isInteger(n) && !(item && isWeightUnit(item.unit) && !item.piece_weight)) return 'Use a whole number';
    return '';
  };
  const ok = name.trim() !== '' && lines.length + hidden.length > 0 && lines.every((l) => problem(l) === '');

  async function save() {
    setBusy(true);
    try {
      await saveBox(org.organizationId, props.box?.id ?? null, name, [
        ...hidden,
        ...lines.map((l) => ({ item_id: l.item_id, quantity: parseQty(l.qty) as number })),
      ]);
      toast(props.box ? 'Box saved.' : 'Box saved. Add it from the Boxes and bags list.');
      props.onSaved();
    } catch (e) {
      const msg = e instanceof Error ? e.message : friendlyError(e);
      toast(/duplicate|unique/i.test(msg) ? 'A box with that name already exists.' : 'Could not save the box. ' + msg);
      setBusy(false);
    }
  }
  async function remove() {
    if (!props.box) return;
    setBusy(true);
    try {
      await removeBox(props.box.id);
      toast('Box removed. Past give-outs are not changed.');
      props.onSaved();
    } catch (e) {
      toast(friendlyError(e));
      setBusy(false);
    }
  }

  return (
    <Modal title={props.box ? 'Edit this box' : 'New box or bag'} onClose={props.onClose}>
      <p className="sub" style={{ marginTop: 0 }}>
        What goes in it each time. When you hand one out, everything in it is added to the cart in one tap.
      </p>
      <label htmlFor="box-name">Name (for example Family hamper or Welcome bag)</label>
      <input id="box-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} />

      <h3 style={{ marginTop: 16 }}>What is in it</h3>
      {lines.length === 0 && <p className="sub">Nothing yet. Search for an item below.</p>}
      <ul>
        {lines.map((l) => {
          const item = itemOf(l.item_id);
          const p = problem(l);
          return (
            <li key={l.item_id} className="row" style={{ flexWrap: 'wrap' }}>
              <div className="grow">
                <b>{item?.name}</b>
                {item && variantText(item) && <small>{variantText(item)}</small>}
                {p && <span className="warn">{p}</span>}
              </div>
              <div className="step">
                <label className="sr-only" htmlFor={`bl-${l.item_id}`}>
                  Amount of {item?.name}
                </label>
                <input
                  id={`bl-${l.item_id}`}
                  style={{ width: 70, textAlign: 'center' }}
                  inputMode="decimal"
                  value={l.qty}
                  aria-invalid={p !== ''}
                  onChange={(e) => setLines((cur) => cur.map((x) => (x.item_id === l.item_id ? { ...x, qty: e.target.value } : x)))}
                />
                <span className="unit-tag">{item?.piece_weight && isWeightUnit(item.unit) ? 'pieces' : item?.unit}</span>
              </div>
              <button
                type="button"
                className="xbtn"
                title="Take this item out of the box"
                aria-label={`Take ${item?.name ?? 'this item'} out of the box`}
                onClick={() => setLines((cur) => cur.filter((x) => x.item_id !== l.item_id))}
              >
                ×
              </button>
            </li>
          );
        })}
      </ul>
      {hidden.length > 0 && (
        <p className="sub">
          {hidden.length} more {hidden.length === 1 ? 'item belongs' : 'items belong'} to another program and {hidden.length === 1 ? 'stays' : 'stay'} in the box.
        </p>
      )}
      <ItemPicker
        label="Add an item"
        items={data.items.filter((i) => !lines.some((l) => l.item_id === i.id))}
        onPick={(it) => setLines((cur) => [...cur, { item_id: it.id, qty: '1' }])}
      />

      <div style={{ display: 'flex', gap: 10, marginTop: 18, flexWrap: 'wrap' }}>
        <button className="btn" disabled={!ok || busy} onClick={() => void save()}>
          Save box
        </button>
        <button type="button" className="btn alt" onClick={props.onClose}>
          Cancel
        </button>
        {props.box && !confirmRemove && (
          <button type="button" className="subtle" style={{ marginLeft: 'auto', color: '#9a3a22' }} onClick={() => setConfirmRemove(true)}>
            Remove this box
          </button>
        )}
      </div>
      {confirmRemove && (
        <p className="notice" style={{ marginTop: 12 }}>
          Remove “{props.box?.name}”? The items and past give-outs are not touched.{' '}
          <button type="button" className="linkbtn danger" onClick={() => void remove()}>
            Yes, remove it
          </button>{' '}
          <button type="button" className="linkbtn" onClick={() => setConfirmRemove(false)}>
            Keep it
          </button>
        </p>
      )}
    </Modal>
  );
}

// "2 Canned soup, 1 Pasta, 3 more"
export function boxSummary(box: Box, nameOf: (id: string) => string | undefined): string {
  const parts = box.lines.map((l) => `${fmtQty(l.quantity)} ${nameOf(l.item_id) ?? 'item'}`);
  return parts.length <= 3 ? parts.join(', ') : `${parts.slice(0, 3).join(', ')}, ${parts.length - 3} more`;
}
