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

// A warm first draft: it names what was given and says what it means. The date is left out on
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
  const gift = said ? `your generous gift of ${said}` : 'your generous support';
  const out = opts.used && opts.used.length > 0 ? ` Already, ${naturalList(opts.used.slice(0, 2).map(giftPhrase))} from gifts like yours has gone to someone who needed it.` : '';
  return (
    `${greeting}\n\n` +
    `Thank you so much for ${gift}. Because of people like you, the families and neighbours we serve can count on us when it matters most, and we are truly grateful you thought of us.${out}\n\n` +
    `With heartfelt thanks,\n${opts.organization}`
  );
}
