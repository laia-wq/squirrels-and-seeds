import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { supabase } from '../lib/supabase';
import type { LocationArea } from '../lib/types';

// A place's picture (a floor plan, or just a phone photo of the room) with named areas marked on
// it. Areas are boxes stored as percentages, so they stay in place at any size.

const imageCache = new Map<string, string | null>();

export function clearMapCache(locationId?: string) {
  if (locationId) imageCache.delete(locationId);
  else imageCache.clear();
}

// Pictures are loaded only when a screen needs one, because they are the heaviest thing stored.
export function useMapImage(locationId: string | undefined): { image: string | null; loading: boolean } {
  const [image, setImage] = useState<string | null>(locationId ? (imageCache.get(locationId) ?? null) : null);
  const [loading, setLoading] = useState(Boolean(locationId) && !imageCache.has(locationId ?? ''));
  useEffect(() => {
    if (!locationId) return;
    if (imageCache.has(locationId)) {
      setImage(imageCache.get(locationId) ?? null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void supabase
      .from('locations')
      .select('map_image')
      .eq('id', locationId)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return;
        const img = (data?.map_image as string | null | undefined) ?? null;
        imageCache.set(locationId, img);
        setImage(img);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [locationId]);
  return { image, loading };
}

// Shrinks a chosen picture so it stays small enough to store with the place.
export async function prepareMapImage(file: File, maxSide = 1400): Promise<string> {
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

export function MapView(props: {
  image: string;
  areas: LocationArea[];
  highlightId?: string | null;
  onPick?: (areaId: string) => void;
  // Placing mode: tap the picture for a standard-size area, or drag across it for a bigger one
  drawing?: boolean;
  onDraw?: (box: { x: number; y: number; w: number; h: number }) => void;
  label?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);

  const point = (e: ReactPointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return {
      x: Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)),
      y: Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100)),
    };
  };

  function down(e: ReactPointerEvent) {
    if (!props.drawing) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    start.current = point(e);
    setDraft({ ...start.current, w: 0, h: 0 });
  }
  function move(e: ReactPointerEvent) {
    if (!props.drawing || !start.current) return;
    const p = point(e);
    setDraft({
      x: Math.min(start.current.x, p.x),
      y: Math.min(start.current.y, p.y),
      w: Math.abs(p.x - start.current.x),
      h: Math.abs(p.y - start.current.y),
    });
  }
  function up() {
    if (!props.drawing || !start.current) return;
    const from = start.current;
    start.current = null;
    if (draft && draft.w > 2 && draft.h > 2) props.onDraw?.(draft);
    else {
      // A tap rather than a drag: a standard-size box centred where it was tapped, kept inside the picture
      const w = 16;
      const h = 12;
      props.onDraw?.({ x: Math.min(100 - w, Math.max(0, from.x - w / 2)), y: Math.min(100 - h, Math.max(0, from.y - h / 2)), w, h });
    }
    setDraft(null);
  }

  return (
    <div
      ref={box}
      className={`mapview${props.drawing ? ' drawing' : ''}`}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      role="group"
      aria-label={props.label ?? 'Map'}
    >
      <img src={props.image} alt="" draggable={false} />
      {props.areas.map((a) => {
        const on = props.highlightId === a.id;
        const style = { left: `${a.x}%`, top: `${a.y}%`, width: `${a.w}%`, height: `${a.h}%` };
        return props.onPick && !props.drawing ? (
          <button key={a.id} type="button" className={`maparea${on ? ' on' : ''}`} style={style} aria-pressed={on} onClick={() => props.onPick?.(a.id)}>
            <span>{a.name}</span>
          </button>
        ) : (
          <div key={a.id} className={`maparea${on ? ' on' : ''}`} style={style}>
            <span>{a.name}</span>
          </div>
        );
      })}
      {draft && <div className="maparea draft" style={{ left: `${draft.x}%`, top: `${draft.y}%`, width: `${draft.w}%`, height: `${draft.h}%` }} />}
    </div>
  );
}
