import { rpc } from './post';

// Estimated worth of donations, split by supporter, drive and category. Only staff and admins can ask for it.
export interface WorthRow {
  id: string | null;
  currency: string;
  total: number;
}
export interface Worth {
  by_party: WorthRow[];
  by_drive: WorthRow[];
  by_category: WorthRow[];
}

export const noWorth: Worth = { by_party: [], by_drive: [], by_category: [] };

export async function loadWorth(org: string, since: Date | null = null, until: Date | null = null, scope = 'all'): Promise<Worth> {
  const w = await rpc<Worth>('value_breakdown', {
    org,
    since: since ? since.toISOString() : null,
    until: until ? until.toISOString() : null,
    scope,
  });
  return { ...noWorth, ...w };
}

const money = (n: number) => {
  const r = Math.round(n * 100) / 100;
  return '$' + (Number.isInteger(r) ? r.toLocaleString() : r.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
};

// "$1,240" for one supporter, drive or category, or an empty text when nothing has a worth noted
export function worthText(rows: WorthRow[], id: string | null): string {
  return rows
    .filter((r) => r.id === id && r.total > 0)
    .map((r) => money(r.total) + (r.currency !== 'CAD' ? ` ${r.currency}` : ''))
    .join(' + ');
}
