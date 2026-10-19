import { useMemo, useState } from 'react';
import { fmtQty, useStock } from '../lib/stock';
import { useToast } from './ui';

// A ready-to-post message built only from needs that someone marked "can be shared".
// It never mentions counts on hand, donors or the people served. Staff can edit it
// before copying, and nothing is published anywhere by the app.
export function ShareNeeds() {
  const { org, data } = useStock();
  const toast = useToast();

  const generated = useMemo(() => {
    const shareable = data.needs
      .filter((n) => n.shareable)
      .sort((a, b) => Number(b.urgency === 'urgent') - Number(a.urgency === 'urgent'));
    if (shareable.length === 0) return '';
    const lines = shareable.map((n) => {
      const item = n.item_id ? data.items.find((i) => i.id === n.item_id) : undefined;
      const cat = n.category_id ? data.categories.find((c) => c.id === n.category_id) : undefined;
      const what = n.title ?? item?.name ?? cat?.name ?? 'Supplies';
      return `• ${what}${n.quantity ? ` (${fmtQty(n.quantity)} ${n.unit ?? ''})`.replace(' )', ')') : ''}${n.urgency === 'urgent' ? ' (urgent)' : ''}`;
    });
    return `${org.organizationName} could use your help with:\n\n${lines.join('\n')}\n\nThank you for supporting our community!`;
  }, [data.needs, data.items, data.categories, org.organizationName]);

  const [edited, setEdited] = useState<string | null>(null);
  const text = edited ?? generated;

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toast('Copied. Paste it into your post or newsletter.');
    } catch {
      toast('Could not copy. Select the text and copy it by hand.');
    }
  }

  return (
    <div className="card">
      <h2>Ask for help</h2>
      {generated === '' ? (
        <p className="sub">
          Post a need and tick “OK to share publicly”, and a message you can paste into social media or a newsletter appears here.
        </p>
      ) : (
        <>
          <p className="sub" style={{ marginTop: 4 }}>
            Made from needs marked as shareable. It shares no counts, names or details about anyone. Edit it, then copy.
          </p>
          <label htmlFor="share-text">Message</label>
          <textarea id="share-text" rows={8} value={text} onChange={(e) => setEdited(e.target.value)} />
          <div style={{ display: 'flex', gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
            <button className="btn" onClick={() => void copy()}>
              Copy message
            </button>
            {edited !== null && (
              <button className="btn alt" onClick={() => setEdited(null)}>
                Start over
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
