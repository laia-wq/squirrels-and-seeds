import { useEffect, useMemo, useState } from 'react';
import { friendlyError } from '../lib/post';
import { loadGiveLog, type GiveEntry } from '../lib/givelog';
import { fmtQty, useStock, variantText } from '../lib/stock';
import { useToast } from '../components/ui';

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// Staff and admins: every give-out, who handed it out, and how much. Anyone can be picked to see only their give-outs.
export function GiveLog() {
  const { org, allItems } = useStock();
  const toast = useToast();
  const [entries, setEntries] = useState<GiveEntry[] | null>(null);
  const [who, setWho] = useState('all');
  const [q, setQ] = useState('');

  useEffect(() => {
    let live = true;
    loadGiveLog(org.organizationId)
      .then((rows) => live && setEntries(rows))
      .catch((e) => {
        toast(friendlyError(e));
        if (live) setEntries([]);
      });
    return () => {
      live = false;
    };
  }, [org.organizationId, toast]);

  const itemName = (id: string | null, description: string | null) => {
    const it = allItems.find((i) => i.id === id);
    return it ? [it.name, variantText(it)].filter(Boolean).join(' · ') : (description ?? 'An item');
  };
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (entries ?? []).filter(
      (e) => (who === 'all' || e.who === who) && (!s || e.lines.some((l) => itemName(l.item_id, l.description).toLowerCase().includes(s))),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, who, q, allItems]);
  // Per person: how many give-outs and how many pieces
  const totals = useMemo(() => {
    const m = new Map<string, { n: number; pieces: number }>();
    for (const e of entries ?? []) {
      const t = m.get(e.who) ?? { n: 0, pieces: 0 };
      t.n += 1;
      t.pieces += e.lines.reduce((s, l) => s + (l.quantity ?? 0), 0);
      m.set(e.who, t);
    }
    return [...m.entries()].sort((a, b) => b[1].n - a[1].n);
  }, [entries]);

  return (
    <>
      <div className="head">
        <div>
          <h1>Give-out log</h1>
        </div>
      </div>

      {entries === null && <p className="sub">Loading…</p>}
      {entries !== null && entries.length === 0 && (
        <div className="card">
          <p className="sub" style={{ margin: 0 }}>
            No give-outs yet. Each one is saved here with the name of the person who handed it out.
          </p>
        </div>
      )}

      {entries !== null && entries.length > 0 && (
        <>
          <div className="chips" style={{ marginBottom: 14 }} role="group" aria-label="Person">
            <button className="chip" aria-pressed={who === 'all'} onClick={() => setWho('all')}>
              Everyone
            </button>
            {totals.map(([name, t]) => (
              <button key={name} className="chip" aria-pressed={who === name} onClick={() => setWho(who === name ? 'all' : name)}>
                {name} <b style={{ marginLeft: 6 }}>{t.n}</b>
              </button>
            ))}
          </div>
          <div className="tools">
            <div style={{ flex: 1, minWidth: 200 }}>
              <label className="sr-only" htmlFor="gl-q">
                Search items
              </label>
              <input id="gl-q" placeholder="Search items" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          </div>
          <div className="card" style={{ padding: '6px 14px' }}>
            {shown.length === 0 && <p className="sub" style={{ padding: 12 }}>Nothing matches</p>}
            <ul>
              {shown.map((e) => (
                <li key={e.id} className="row" style={{ alignItems: 'flex-start' }}>
                  <div className="grow">
                    {e.lines.map((l, i) => (
                      <div key={i}>
                        <b>{l.quantity === null ? '?' : fmtQty(l.quantity)}</b> {l.unit ?? ''} {itemName(l.item_id, l.description)}
                      </div>
                    ))}
                    {e.reference && <small>{org.giveFields.recipient === 'off' ? 'Ref' : 'Given to'} {e.reference}</small>}
                  </div>
                  <div style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <b>{e.who}</b>
                    <small>{when(e.at)}</small>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </>
  );
}
