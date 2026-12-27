import { useEffect, useRef, useState } from 'react';
import { parseQty, variantText } from '../lib/stock';
import { failureText, makeRecognition, shrinkPhoto, suggestFromPhoto, suggestFromText, type SuggestFailure } from '../lib/suggest';
import type { Item } from '../lib/types';
import { ItemPicker, Modal } from './ui';

// One thing the model thinks was described. Nothing is added until the volunteer has looked at it and pressed the button:
// the item can be changed, the amount is always typed or confirmed by a person, and a line the model was unsure about says so.
interface Row {
  key: string;
  item: Item | null;
  qty: string;
  note: string;
  // The name that was heard or read, shown when no list item was chosen
  heard: string;
  // Other items the photo might be, one tap away
  others: Item[];
  // Something the model could not match to the list at all
  notOnList: boolean;
}

export interface SuggestedLine {
  item: Item;
  qty: number;
}

// Take a photo of an item, or say or type what came in, and get suggested lines to check. It only suggests; saving goes
// through the same screen and checks as typing.
export function SuggestEntry(props: {
  organizationId: string;
  items: Item[];
  onAdd: (lines: SuggestedLine[]) => void;
  // The volunteer wants an item the list does not have: the screen opens its "new item" form with this name
  onNewItem: (name: string) => void;
  onClose: () => void;
}) {
  const { organizationId, items, onAdd, onNewItem, onClose } = props;
  const [tab, setTab] = useState<'photo' | 'say'>('photo');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<SuggestFailure | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [text, setText] = useState('');
  const [listening, setListening] = useState(false);
  const rec = useRef<ReturnType<typeof makeRecognition>>(null);
  const [canListen] = useState(() => makeRecognition() !== null);
  const itemIds = items.map((i) => i.id);
  const byId = (id: string | null) => (id ? (items.find((i) => i.id === id) ?? null) : null);

  useEffect(() => () => rec.current?.stop(), []);

  function reset() {
    setRows(null);
    setFailure(null);
  }

  async function onPhoto(file: File | undefined) {
    if (!file) return;
    reset();
    setBusy(true);
    try {
      const image = await shrinkPhoto(file);
      const res = await suggestFromPhoto(organizationId, itemIds, image);
      if (!res.ok) return setFailure(res.error);
      const r = res.value;
      const found = r.matches.map((m) => ({ item: byId(m.item_id), confidence: m.confidence })).filter((m): m is { item: Item; confidence: 'high' | 'medium' | 'low' } => m.item !== null);
      if (found.length === 0) {
        setRows([{ key: crypto.randomUUID(), item: null, qty: '', note: '', heard: r.new_item?.name ?? r.label_text, others: [], notOnList: true }]);
      } else {
        const best = found[0];
        setRows([
          {
            key: crypto.randomUUID(),
            item: best.item,
            qty: '',
            note: best.confidence === 'high' ? '' : 'Not sure about this one. Check it, or pick another below.',
            heard: r.label_text,
            others: found.slice(1).map((f) => f.item),
            notOnList: false,
          },
        ]);
      }
    } catch {
      setFailure('bad_request');
    } finally {
      setBusy(false);
    }
  }

  async function onSentence() {
    const sentence = text.trim();
    if (!sentence) return;
    rec.current?.stop();
    reset();
    setBusy(true);
    try {
      const res = await suggestFromText(organizationId, itemIds, sentence);
      if (!res.ok) return setFailure(res.error);
      setRows(
        res.value.map((l) => {
          const item = byId(l.item_id);
          return {
            key: crypto.randomUUID(),
            item,
            qty: l.qty === null ? '' : String(l.qty),
            note: l.needs_clarification ? l.reason || 'Not sure about this one. Check it.' : '',
            heard: l.spoken_name,
            others: [],
            notOnList: item === null && !l.needs_clarification,
          };
        }),
      );
    } finally {
      setBusy(false);
    }
  }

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
    r.interimResults = false;
    r.onresult = (e) => {
      let said = '';
      for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) said += e.results[i][0].transcript + ' ';
      if (said) setText((cur) => `${cur}${cur && !cur.endsWith(' ') ? ' ' : ''}${said}`.trimStart());
    };
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    setListening(true);
    r.start();
  }

  const patch = (key: string, change: Partial<Row>) => setRows((cur) => cur && cur.map((r) => (r.key === key ? { ...r, ...change } : r)));
  const remove = (key: string) => setRows((cur) => cur && cur.filter((r) => r.key !== key));
  const qtyOk = (r: Row) => {
    const n = parseQty(r.qty);
    return n !== null && n > 0;
  };
  const ready = (rows ?? []).filter((r) => r.item && qtyOk(r));
  const waiting = (rows ?? []).length - ready.length;

  function add() {
    onAdd(ready.map((r) => ({ item: r.item as Item, qty: parseQty(r.qty) as number })));
    onClose();
  }

  return (
    <Modal title="Photo or voice" onClose={onClose}>
      <div className="seg" role="group" aria-label="How do you want to add it?">
        <button type="button" aria-pressed={tab === 'photo'} onClick={() => { setTab('photo'); reset(); }}>
          Take a photo
        </button>
        <button type="button" aria-pressed={tab === 'say'} onClick={() => { setTab('say'); reset(); }}>
          Say or type it
        </button>
      </div>

      {tab === 'photo' && rows === null && (
        <div style={{ marginTop: 12 }}>
          <p className="sub">Take a photo of one item with its label showing. You will check the suggestion before anything is added.</p>
          <label className="btn" style={{ display: 'block', textAlign: 'center' }}>
            {busy ? 'Looking…' : 'Take or choose a photo'}
            <input
              type="file"
              accept="image/*"
              capture="environment"
              disabled={busy}
              style={{ position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden' }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                void onPhoto(f);
              }}
            />
          </label>
        </div>
      )}

      {tab === 'say' && rows === null && (
        <div style={{ marginTop: 12 }}>
          <label htmlFor="sg-text">What came in?</label>
          <textarea
            id="sg-text"
            rows={3}
            value={text}
            maxLength={600}
            placeholder="Twelve cans of corn and two boxes of cereal"
            onChange={(e) => setText(e.target.value)}
          />
          <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
            {canListen && (
              <button type="button" className="btn alt" aria-pressed={listening} onClick={toggleListening}>
                {listening ? '● Listening. Tap to stop' : 'Speak'}
              </button>
            )}
            <button type="button" className="btn" disabled={busy || text.trim() === ''} onClick={() => void onSentence()}>
              {busy ? 'Looking…' : 'Find the items'}
            </button>
          </div>
          <p className="sub" style={{ marginTop: 8 }}>
            {canListen
              ? 'Check the words before you continue. Your browser’s speech service turns your voice into text; only the text is sent on.'
              : 'Type what came in. This browser cannot listen.'}
          </p>
        </div>
      )}

      {failure && (
        <p className="notice error" role="alert" style={{ marginTop: 12 }}>
          {failureText[failure]}
        </p>
      )}

      {rows !== null && (
        <div style={{ marginTop: 12 }}>
          {rows.length === 0 && <p className="sub">Nothing was found. Try again or type the item.</p>}
          <ul className="sg-list" aria-label="Suggested items">
            {rows.map((r) => (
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
                  <button type="button" className="xbtn" aria-label="Remove this line" onClick={() => remove(r.key)}>
                    ×
                  </button>
                </div>
                {r.note && <p className="warn" style={{ margin: '4px 0' }}>{r.note}</p>}
                {r.others.length > 0 && (
                  <div className="chips" style={{ marginTop: 6 }} role="group" aria-label="Other possible items">
                    {r.others.map((o) => (
                      <button key={o.id} type="button" className="chip" onClick={() => patch(r.key, { item: o, others: [r.item, ...r.others.filter((x) => x.id !== o.id)].filter((x): x is Item => x !== null), note: '' })}>
                        {o.name}
                        {variantText(o) ? ` · ${variantText(o)}` : ''}
                      </button>
                    ))}
                  </div>
                )}
                {!r.item && (
                  <ItemPicker label="Pick the item" items={items} onPick={(it) => patch(r.key, { item: it, note: '', notOnList: false })} onAddNew={(n) => onNewItem(n)} />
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
                      onChange={(e) => patch(r.key, { qty: e.target.value })}
                      style={{ maxWidth: 120 }}
                    />
                    <small>{r.item.unit}</small>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {waiting > 0 && rows.length > 0 && (
            <p className="sub">
              {waiting === 1 ? 'One line still needs' : `${waiting} lines still need`} an item or an amount. It is left out until you fill it in, or you can remove it.
            </p>
          )}
          <button type="button" className="btn seed" style={{ width: '100%', marginTop: 10 }} disabled={ready.length === 0} onClick={add}>
            {ready.length > 1 ? `Add ${ready.length} items to the donation` : 'Add to the donation'}
          </button>
          <button type="button" className="linkbtn" onClick={reset}>
            Start over
          </button>
        </div>
      )}

      <button type="button" className="btn alt" style={{ marginTop: 14, width: '100%' }} onClick={onClose}>
        Close
      </button>
    </Modal>
  );
}
