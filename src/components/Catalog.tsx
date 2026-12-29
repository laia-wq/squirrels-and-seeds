import { FormEvent, useState } from 'react';
import { supabase } from '../lib/supabase';
import { isWeightUnit, useStock, weightUnits } from '../lib/stock';
import type { Item } from '../lib/types';
import { useToast } from './ui';

// Staff and admins add the places and categories stock lives in.

export function AddLocation(props: { firstPlace?: boolean }) {
  const { org, refresh } = useStock();
  const toast = useToast();
  const [name, setName] = useState('');
  const [giveOut, setGiveOut] = useState(true);
  const [dropOff, setDropOff] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.from('locations').insert({
      organization_id: org.organizationId,
      name: name.trim(),
      holds_stock: !dropOff,
      is_collection_point: dropOff,
      distributable: !dropOff && giveOut,
    });
    setBusy(false);
    if (error) return toast('Could not add the location. ' + error.message);
    setName('');
    await refresh();
    toast('Location added.');
  }

  return (
    <form onSubmit={submit} className="card">
      <h2>{props.firstPlace ? 'Add your first storage place' : 'Add a place'}</h2>
      <div className="split">
      <div>
      <label htmlFor="loc-name">Name (for example Storefront, Storage unit or Church lobby)</label>
      <input id="loc-name" required value={name} onChange={(e) => setName(e.target.value)} />
      {!dropOff && (
        <label className="sw">
          <input type="checkbox" checked={giveOut} onChange={(e) => setGiveOut(e.target.checked)} />
          Items here can be given out (untick for a “To sort” area)
        </label>
      )}
      </div>
      {!props.firstPlace && (
        <fieldset className="choice">
          <legend>What is this place for?</legend>
          <label className="sw">
            <input type="radio" name="loc-kind" checked={!dropOff} onChange={() => setDropOff(false)} />
            Storage: we keep supplies here
          </label>
          <label className="sw">
            <input type="radio" name="loc-kind" checked={dropOff} onChange={() => setDropOff(true)} />
            Drop-off only: people leave donations here for a drive, and we collect them later
          </label>
        </fieldset>
      )}
      </div>
      <button className="btn" style={{ marginTop: 14 }} disabled={busy || !name.trim()}>
        Add place
      </button>
    </form>
  );
}

export function AddCategory(props: { inline?: boolean }) {
  const { org, refresh } = useStock();
  const toast = useToast();
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.from('categories').insert({
      organization_id: org.organizationId,
      name: name.trim(),
      default_mode: 'exact',
      default_unit: unit.trim() || null,
    });
    setBusy(false);
    if (error) return toast('Could not add the category. ' + error.message);
    setName('');
    setUnit('');
    await refresh();
    toast('Category added.');
  }

  if (props.inline) {
    // A single row at the top of the Categories card
    return (
      <form onSubmit={submit} className="addrow">
        <div>
          <label htmlFor="cat-name">New category</label>
          <input id="cat-name" required value={name} placeholder="Diapers, Formula…" onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label htmlFor="cat-unit">Usual unit</label>
          <input id="cat-unit" value={unit} placeholder="packages, cans…" onChange={(e) => setUnit(e.target.value)} />
        </div>
        <button className="btn" disabled={busy || !name.trim()}>
          Add
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={submit} className="card">
      <h2>Add a category</h2>
      <label htmlFor="cat-name">Name (for example Diapers or Formula)</label>
      <input id="cat-name" required value={name} onChange={(e) => setName(e.target.value)} />
      <label htmlFor="cat-unit">Usual unit (for example packages or cans)</label>
      <input id="cat-unit" value={unit} onChange={(e) => setUnit(e.target.value)} />
      <button className="btn" style={{ marginTop: 14 }} disabled={busy || !name.trim()}>
        Add category
      </button>
    </form>
  );
}

// What photo or voice entry heard about a new item, used only to fill the form's starting values. Every value can be changed.
export interface NewItemHints {
  category?: string | null;
  unit?: string | null;
  minimum?: number | null;
  pieceWeight?: number | null;
  pieceUnit?: string | null;
}

export function NewItemForm(props: { initialName: string; hints?: NewItemHints; onCreated: (item: Item) => void; onCancel: () => void }) {
  const { org, data, refresh, canEditCatalog, newProgramId } = useStock();
  const toast = useToast();
  const hints = props.hints;
  const hintedCategory = hints?.category ? data.categories.find((c) => c.name.trim().toLowerCase() === hints.category?.trim().toLowerCase()) : undefined;
  const startCategory = hintedCategory ?? data.categories[0];
  const [name, setName] = useState(props.initialName);
  const [categoryId, setCategoryId] = useState(startCategory?.id ?? '');
  const [unit, setUnit] = useState(hints?.unit?.trim() || (startCategory?.default_unit ?? ''));
  const [attrs, setAttrs] = useState<Record<string, string>>({});
  const [minimum, setMinimum] = useState(hints?.minimum ? String(hints.minimum) : '');
  const [pieceWeight, setPieceWeight] = useState(hints?.pieceWeight ? String(hints.pieceWeight) : '');
  const [pieceUnit, setPieceUnit] = useState(hints?.pieceUnit ?? 'lb');
  const [stockKind, setStockKind] = useState<'everyday' | 'longterm'>('everyday');
  const [programChoice, setProgramChoice] = useState(newProgramId ?? '');
  const [busy, setBusy] = useState(false);

  const byWeight = isWeightUnit(unit);
  const pw = Number(pieceWeight.replace(',', '.'));
  const weightOk = pieceWeight.trim() === '' ? !byWeight : Number.isFinite(pw) && pw > 0;

  if (!canEditCatalog) {
    return (
      <div className="card">
        <p>New items are added by staff. Ask a staff member to add “{props.initialName}”, then try again.</p>
        <button className="btn alt" onClick={props.onCancel}>
          OK
        </button>
      </div>
    );
  }
  if (data.categories.length === 0) {
    return (
      <div className="card">
        <p>Add a category first, then you can add items to it</p>
        <AddCategory />
        <button className="btn alt" style={{ marginTop: 12 }} onClick={props.onCancel}>
          Cancel
        </button>
      </div>
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const min = minimum.trim() === '' ? null : Number(minimum);
    if (byWeight && !weightOk) {
      setBusy(false);
      return toast('Say how much one piece weighs.');
    }
    const { data: created, error } = await supabase
      .from('items')
      .insert({
        organization_id: org.organizationId,
        category_id: categoryId,
        name: name.trim(),
        unit: unit.trim(),
        attributes: cleanAttributes(attrs),
        minimum: min !== null && Number.isFinite(min) && min >= 0 ? min : null,
        piece_weight: pieceWeight.trim() === '' ? null : Number(pieceWeight.replace(',', '.')),
        piece_weight_unit: pieceWeight.trim() === '' ? null : byWeight ? unit.trim() : pieceUnit,
        // An item added while one program is chosen belongs to that program
        program_id: programChoice || null,
        stock_kind: stockKind,
      })
      .select('id,category_id,name,attributes,unit,mode_override,is_kit,minimum,piece_weight,piece_weight_unit,program_id,stock_kind')
      .single();
    setBusy(false);
    if (error || !created) return toast('Could not add the item. ' + (error?.message ?? ''));
    await refresh();
    props.onCreated(created as Item);
  }

  return (
    <form onSubmit={submit} className="card">
      <h2>Add a new item</h2>
      <label htmlFor="ni-name">Name</label>
      <input id="ni-name" required value={name} onChange={(e) => setName(e.target.value)} />
      <label htmlFor="ni-cat">Category</label>
      <select
        id="ni-cat"
        value={categoryId}
        onChange={(e) => {
          setCategoryId(e.target.value);
          setUnit(data.categories.find((c) => c.id === e.target.value)?.default_unit ?? unit);
        }}
      >
        {data.categories.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <AttributeFields names={data.categories.find((c) => c.id === categoryId)?.attribute_names ?? []} values={attrs} onChange={setAttrs} idPrefix="ni" />
      <label htmlFor="ni-unit">Counted in (unit)</label>
      <input id="ni-unit" required list="unit-presets" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="packages, lb, kg…" />
      <datalist id="unit-presets">
        {['pieces', 'packages', 'boxes', 'cans', 'bottles', 'bags', 'lb', 'kg'].map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>
      <p className="sub" style={{ margin: '4px 0 0' }}>
        Counted by weight? Choose lb or kg
      </p>
      <div className="weightrow">
        <div>
          <label htmlFor="ni-pw">
            {byWeight ? `How much does one piece weigh? (${unit})` : 'Weight of one (optional)'}
          </label>
          <input id="ni-pw" required={byWeight} inputMode="decimal" value={pieceWeight} onChange={(e) => setPieceWeight(e.target.value)} />
        </div>
        {!byWeight && (
          <div>
            <label htmlFor="ni-pu">Unit</label>
            <select id="ni-pu" value={pieceUnit} onChange={(e) => setPieceUnit(e.target.value)}>
              {weightUnits.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      <p className="sub" style={{ margin: '4px 0 0' }}>
        {byWeight
          ? 'Needed so a give-out can be counted in pieces instead of weight'
          : 'Counted in bags or boxes? Add what one weighs and the total weight shows next to the count'}
      </p>
      <label htmlFor="ni-min">Keep at least (optional)</label>
      <input id="ni-min" inputMode="decimal" value={minimum} onChange={(e) => setMinimum(e.target.value)} />
      {data.programs.length > 0 && (
        <>
          <label htmlFor="ni-prog">Program</label>
          <select id="ni-prog" value={programChoice} onChange={(e) => setProgramChoice(e.target.value)}>
            <option value="">None</option>
            {data.programs.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </>
      )}
      <span style={{ display: 'block', fontWeight: 600, fontSize: 13, margin: '12px 0 6px' }}>Kind of stock</span>
      <div className="chips" role="group" aria-label="Kind of stock">
        <button type="button" className="chip" aria-pressed={stockKind === 'everyday'} onClick={() => setStockKind('everyday')}>
          Everyday
        </button>
        <button type="button" className="chip" aria-pressed={stockKind === 'longterm'} onClick={() => setStockKind('longterm')}>
          Long-term
        </button>
      </div>
      <p className="sub" style={{ margin: '4px 0 0' }}>
        Long-term is for frozen food and shelf-stable goods that sit a while. It is listed apart from things that go in and out all the time
      </p>
      <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
        <button className="btn" disabled={busy || !name.trim() || !unit.trim() || !weightOk}>
          Add item
        </button>
        <button type="button" className="btn alt" onClick={props.onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

const prettyName = (n: string) => (n === 'variant' ? 'Details' : n.charAt(0).toUpperCase() + n.slice(1));

// Drops empty values so only what was filled in is stored
export function cleanAttributes(values: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v !== ''));
}

// Brand, size, type and so on: whatever details this category cares about. A category with none
// listed gets a single free-text field, so any organization can add a detail without setup.
export function AttributeFields(props: {
  names: string[];
  values: Record<string, string>;
  onChange: (values: Record<string, string>) => void;
  idPrefix: string;
}) {
  const names = props.names.length > 0 ? props.names : ['variant'];
  // Keep any detail already on the item even if the category no longer lists it
  const extra = Object.keys(props.values).filter((k) => !names.includes(k));
  const all = [...names, ...extra];
  return (
    <div className="bagrow" style={{ marginTop: 4 }}>
      {all.map((n) => (
        <div key={n}>
          <label htmlFor={`${props.idPrefix}-attr-${n}`}>{n === 'variant' ? 'Brand, size or type (optional)' : `${prettyName(n)} (optional)`}</label>
          <input
            id={`${props.idPrefix}-attr-${n}`}
            value={props.values[n] ?? ''}
            placeholder={n === 'size' ? 'Size 3' : n === 'brand' ? 'Pampers' : ''}
            onChange={(e) => props.onChange({ ...props.values, [n]: e.target.value })}
          />
        </div>
      ))}
    </div>
  );
}