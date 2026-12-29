import { useEffect, useState } from 'react';
import { supabase } from './supabase';

// Pictures are the heaviest thing stored, so they are loaded only when a screen shows one, and kept for the visit.
// A picture can belong to a place (a room), to a spot inside it (a shelf, a bin), or to an item at a place.

export type PictureTarget =
  | { kind: 'place'; id: string }
  | { kind: 'spot'; id: string }
  | { kind: 'item'; itemId: string; placeId: string };

const keyOf = (t: PictureTarget) => (t.kind === 'item' ? `item:${t.itemId}:${t.placeId}` : `${t.kind}:${t.id}`);

const cache = new Map<string, string | null>();
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((f) => f());

export function clearPicture(t?: PictureTarget) {
  if (t) cache.delete(keyOf(t));
  else cache.clear();
  changed();
}

async function fetchPicture(t: PictureTarget): Promise<string | null> {  if (t.kind === 'place') {
    const { data } = await supabase.from('locations').select('map_image').eq('id', t.id).maybeSingle();
    return (data?.map_image as string | null | undefined) ?? null;
  }
  if (t.kind === 'spot') {
    const { data } = await supabase.from('location_areas').select('image').eq('id', t.id).maybeSingle();
    return (data?.image as string | null | undefined) ?? null;
  }
  const { data } = await supabase.from('item_photos').select('image').eq('item_id', t.itemId).eq('location_id', t.placeId).maybeSingle();
  return (data?.image as string | null | undefined) ?? null;
}

/** A picture, loaded when first asked for. Pass null when there is nothing to show. */
export function usePicture(t: PictureTarget | null): { image: string | null; loading: boolean } {
  const key = t ? keyOf(t) : '';
  const [, bump] = useState(0);
  useEffect(() => {
    const f = () => bump((n) => n + 1);
    listeners.add(f);
    return () => {
      listeners.delete(f);
    };
  }, []);
  useEffect(() => {
    if (!t || cache.has(key)) return;
    let cancelled = false;
    void fetchPicture(t).then((img) => {
      if (cancelled) return;
      cache.set(key, img);
      changed();
    });
    return () => {
      cancelled = true;
    };
    // The target is described by its key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!t) return { image: null, loading: false };
  return { image: cache.get(key) ?? null, loading: !cache.has(key) };
}

/** Saves a picture (or removes it with null) and forgets the old copy. The caller refreshes the stock afterwards. */
export async function savePicture(orgId: string, t: PictureTarget, picture: string | null): Promise<void> {
  if (t.kind === 'place') {
    const { error } = await supabase.from('locations').update({ map_image: picture }).eq('id', t.id);
    if (error) throw error;
  } else if (t.kind === 'spot') {
    const { error } = await supabase.from('location_areas').update({ image: picture }).eq('id', t.id);
    if (error) throw error;
  } else {
    const { error } = await supabase.rpc('set_item_photo', { org: orgId, item: t.itemId, loc: t.placeId, picture: picture ?? '' });
    if (error) throw error;
  }
  clearPicture(t);
}

// Shrinks a chosen picture so it stays small enough to store.
export async function preparePicture(file: File, maxSide = 1400): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('That file could not be read as a picture'));
      el.src = url;
    });
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale) || maxSide;
    canvas.height = Math.round(img.naturalHeight * scale) || maxSide;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This browser cannot prepare the picture');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    let quality = 0.82;
    let out = canvas.toDataURL('image/jpeg', quality);
    while (out.length > 2_000_000 && quality > 0.4) {
      quality -= 0.1;
      out = canvas.toDataURL('image/jpeg', quality);
    }
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}
