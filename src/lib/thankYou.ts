import { fmtQty } from './stock';

export interface GiftItem {
  name: string;
  qty: number | null;
  unit: string | null;
}

// "a, b and c"
export function naturalList(parts: string[]): string {
  if (parts.length <= 1) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

const countable = /^(pieces?|items?)$/i;

// "40 lb of rice", "12 cans of beans", "9 winter coats"
export function giftPhrase(g: GiftItem): string {
  const name = g.name.toLowerCase();
  if (g.qty === null || !g.unit) return name;
  return countable.test(g.unit) ? `${fmtQty(g.qty)} ${name}` : `${fmtQty(g.qty)} ${g.unit} of ${name}`;
}

// A polite first draft: it names what was given and says thanks plainly. The date is left out on
// purpose. Staff edit it before it goes anywhere.
export function thankYouText(opts: {
  organization: string;
  donor: string;
  gifts: GiftItem[];
  // Things from their gift that have already gone out to someone
  used?: GiftItem[];
}): string {
  const greeting = opts.donor.trim() ? `Dear ${opts.donor.trim()},` : 'Hello,';
  const said = naturalList(opts.gifts.slice(0, 4).map(giftPhrase));
  const gift = said ? `your donation of ${said}` : 'your support';
  const out = opts.used && opts.used.length > 0 ? ` Some of it, ${naturalList(opts.used.slice(0, 2).map(giftPhrase))}, has already gone to someone who needed it.` : '';
  return (
    `${greeting}\n\n` +
    `Thank you for ${gift}. It will help the people we serve.${out}\n\n` +
    `Kind regards,\n${opts.organization}`
  );
}
