import { fmtQty, levelLabels, useStock, variantText } from '../lib/stock';
import type { Batch, ItemState } from '../lib/types';
import { Pill } from './ui';

// What needs attention, in clearly separate groups:
//   Running low: the number or level says it is short, so more is needed
//   Recount: the numbers do not add up, so someone should look at the shelf
//   Best before: a batch received with a date that is a week away or has just passed
// Each row says what is wrong in plain words and opens the item without leaving the page.
export function AttentionLists(props: { onOpen: (itemId: string) => void; limit?: number }) {
  const { data } = useStock();
  const limit = props.limit ?? 6;
  const tracked = data.states.filter((s) => s.state !== 'untracked');
  const low = tracked.filter((s) => s.state === 'short');
  const recount = tracked.filter((s) => s.state === 'check');
  const itemOf = (id: string) => data.items.find((i) => i.id === id);

  // The earliest date per item, for items that still have some on the shelf. The list arrives in date order.
  const today = new Date().toISOString().slice(0, 10);
  const weekAhead = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const expiring: Batch[] = [];
  const seen = new Set<string>();
  for (const b of data.batches) {
    if (b.expires_on > weekAhead || seen.has(b.item_id)) continue;
    if (data.positions.filter((p) => p.item_id === b.item_id).reduce((sum, p) => sum + p.balance, 0) <= 0) continue;
    seen.add(b.item_id);
    expiring.push(b);
  }
  const expiryDetail = (b: Batch) =>
    [
      b.expires_on < today ? `Best before ${b.expires_on} has passed` : `Best before ${b.expires_on}`,
      b.frozen_on ? `frozen ${b.frozen_on}` : '',
      `${fmtQty(b.quantity)} ${b.unit ?? ''} received`.trim(),
    ]
      .filter(Boolean)
      .join(' · ');

  function lowDetail(s: ItemState): string {
    const parts: string[] = [];
    if (s.exact_total !== null) parts.push(`${fmtQty(s.exact_total)} ${s.unit} left`);
    if (s.minimum !== null && s.exact_total !== null) parts.push(`goal ${fmtQty(s.minimum)}`);
    if (s.lowest_level) parts.push(`level ${levelLabels[s.lowest_level].toLowerCase()}`);
    return parts.join(', ') || 'Running low';
  }
  function recountDetail(s: ItemState): string {
    if (s.unknown_amount) return 'Received without a number';
    if (s.exact_total !== null && s.exact_total < 0) return 'More went out than came in';
    if (s.exact_total !== null && s.exact_total === 0) return 'Gave out more than was recorded';
    return 'Level is out of date';
  }

  const row = (s: ItemState, kind: 'low' | 'recount') => {
    const item = itemOf(s.item_id);
    return (
      <li key={s.item_id}>
        <button className={`alert-row ${kind}`} onClick={() => props.onOpen(s.item_id)}>
          <span className="alert-main">
            <b>
              {s.name}
              {item && variantText(item) ? <span className="alert-variant"> · {variantText(item)}</span> : null}
            </b>
            <span className="alert-detail">{kind === 'low' ? lowDetail(s) : recountDetail(s)}</span>
          </span>
          {kind === 'low' ? <Pill tone="low">Running low</Pill> : <Pill tone="out">Count it</Pill>}
        </button>
      </li>
    );
  };

  const expiryRow = (b: Batch) => {
    const passed = b.expires_on < today;
    return (
      <li key={`exp-${b.item_id}`}>
        <button className={`alert-row ${passed ? 'recount' : 'low'}`} onClick={() => props.onOpen(b.item_id)}>
          <span className="alert-main">
            <b>{itemOf(b.item_id)?.name ?? 'Item'}</b>
            <span className="alert-detail">{expiryDetail(b)}</span>
          </span>
          <Pill tone={passed ? 'out' : 'low'}>{passed ? 'Past date' : 'Check date'}</Pill>
        </button>
      </li>
    );
  };

  if (low.length === 0 && recount.length === 0 && expiring.length === 0) {
    return <p className="sub">Nothing running low, and every number adds up</p>;
  }

  // One list, low items first. The coloured label on the right says why each one is here, so no
  // section headings are needed.
  const rows = [
    ...low.map((s) => ({ key: s.item_id, node: row(s, 'low') })),
    ...recount.map((s) => ({ key: s.item_id + 'r', node: row(s, 'recount') })),
    ...expiring.map((b) => ({ key: b.item_id + 'e', node: expiryRow(b) })),
  ];
  return (
    <>
      <ul className="alert-list" aria-label="Items that need attention">
        {rows.slice(0, limit).map((r) => r.node)}
      </ul>
      {rows.length > limit && <p className="sub">and {rows.length - limit} more, see Inventory</p>}
    </>
  );
}