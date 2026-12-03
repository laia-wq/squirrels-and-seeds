import { supabase } from './supabase';

// A barcode is read as text. Stores print the same product as a 12-digit UPC-A or the 13-digit EAN-13 version of it
// with a 0 in front, and different readers report one or the other, so both are kept as the 12-digit form.
export function normalizeCode(raw: string): string {
  const code = raw.replace(/\s+/g, '');
  if (/^0\d{12}$/.test(code)) return code.slice(1);
  return code;
}

export const validCode = (code: string) => /^[0-9A-Za-z.\-]{4,64}$/.test(code);

// The item an organization linked to this barcode, if any
export async function findItemByCode(organizationId: string, code: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('item_barcodes')
    .select('item_id')
    .eq('organization_id', organizationId)
    .eq('code', code)
    .maybeSingle();
  if (error) throw error;
  return (data as { item_id: string } | null)?.item_id ?? null;
}

// Link a barcode to an item so every later scan finds it. Returns a sentence when it could not be saved.
export async function linkBarcode(organizationId: string, itemId: string, code: string): Promise<string | null> {
  const { error } = await supabase.from('item_barcodes').insert({ organization_id: organizationId, item_id: itemId, code });
  if (!error) return null;
  if (error.code === '23505') return 'That barcode is already linked to another item.';
  return 'Could not save the barcode, so it will be asked again next time.';
}

export interface ItemBarcode {
  id: string;
  code: string;
}

export async function barcodesOf(itemId: string): Promise<ItemBarcode[]> {
  const { data, error } = await supabase.from('item_barcodes').select('id,code').eq('item_id', itemId).order('created_at');
  if (error) throw error;
  return (data ?? []) as ItemBarcode[];
}

export async function unlinkBarcode(id: string): Promise<boolean> {
  const { error } = await supabase.from('item_barcodes').delete().eq('id', id);
  return !error;
}

// A first scan of a food package can suggest its name from Open Food Facts, a free public product list, so a new item
// does not have to be typed. Only the barcode number is sent. Returns null when it is not found or there is no answer.
export async function suggestName(code: string): Promise<string | null> {
  if (!/^\d{6,14}$/.test(code)) return null;
  const abort = new AbortController();
  const timer = window.setTimeout(() => abort.abort(), 4000);
  try {
    const res = await fetch(
      `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=product_name,brands`,
      { signal: abort.signal },
    );
    if (!res.ok) return null;
    const json = (await res.json()) as { status?: number; product?: { product_name?: string; brands?: string } };
    if (json.status !== 1) return null;
    const name = (json.product?.product_name ?? '').trim();
    const brand = (json.product?.brands ?? '').split(',')[0]?.trim() ?? '';
    if (!name && !brand) return null;
    const both = name && brand && !name.toLowerCase().includes(brand.toLowerCase()) ? `${brand} ${name}` : name || brand;
    return both.slice(0, 80);
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}
