import { fmtQty, levelLabels, useStock, variantText } from '../lib/stock';
import type { ItemState } from '../lib/types';
import { Pill } from './ui';

// What needs attention, in two clearly separate groups:
//   Running low: the number or level says it is short, so more is needed
//   Recount: the numbers do not add up, so someone should look at the shelf
// Each row says what is wrong in plain words and opens the item without leaving the page.
export function AttentionLists(props: { onOpen: (itemId: string) => void; limit?: number }) {
  const { data } = useStock();
  const limit = props.limit ?? 6;
  const tracked = data.states.filter((s) => s.state !== 'untracked');
  const low = tracked.filter((s) => s.state === 'short');
  const recount = tracked.filter((s) => s.state === 'check');
  const itemOf = (id: string) => data.items.find((i) => i.id === id);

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

  if (low.length === 0 && recount.length === 0) {
    return <p className="sub">Nothing running low, and every number adds up</p>;
  }

  return (
    <div className="alert-lists">
      {low.length > 0 && (
        <section aria-labelledby="al-low">
          <h3 id="al-low" className="alert-head">
            Running low <span className="alert-count">{low.length}</span>
          </h3>
          <ul className="alert-list">{low.slice(0, limit).map((s) => row(s, 'low'))}</ul>
          {low.length > limit && <p className="sub">and {low.length - limit} more in Inventory</p>}
        </section>
      )}
      {recount.length > 0 && (
        <section aria-labelledby="al-recount">
          <h3 id="al-recount" className="alert-head">
            Worth a recount <span className="alert-count">{recount.length}</span>
          </h3>
          <ul className="alert-list">{recount.slice(0, limit).map((s) => row(s, 'recount'))}</ul>
          {recount.length > limit && <p className="sub">and {recount.length - limit} more in Inventory</p>}
        </section>
      )}
    </div>
  );
}
