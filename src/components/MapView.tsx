import { useRef, type MouseEvent as ReactMouseEvent } from 'react';
import { clearPicture, preparePicture, usePicture } from '../lib/pictures';
import type { LocationArea } from '../lib/types';

// A picture (a floor plan, or just a phone photo of the room) with named spots marked on it as labels, for maps whose
// spots were placed on the picture. Positions are stored as percentages, so they stay in place at any size.
// The loading and saving of pictures is in src/lib/pictures.ts.

export function clearMapCache(locationId?: string) {
  clearPicture(locationId ? { kind: 'place', id: locationId } : undefined);
}

// A place's own picture, loaded only when a screen needs it.
export function useMapImage(locationId: string | undefined): { image: string | null; loading: boolean } {
  return usePicture(locationId ? { kind: 'place', id: locationId } : null);
}

export const prepareMapImage = preparePicture;

export function MapView(props: {
  image: string;
  areas: LocationArea[];
  highlightId?: string | null;
  onPick?: (areaId: string) => void;
  // Placing mode: tap the picture to say where a new area goes
  placing?: boolean;
  onPlace?: (point: { x: number; y: number }) => void;
  label?: string;
}) {
  const box = useRef<HTMLDivElement>(null);

  function tap(e: ReactMouseEvent) {
    if (!props.placing || !box.current) return;
    const r = box.current.getBoundingClientRect();
    props.onPlace?.({
      x: Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)),
      y: Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100)),
    });
  }

  return (
    <div ref={box} className={`mapview${props.placing ? ' drawing' : ''}`} onClick={tap} role="group" aria-label={props.label ?? 'Map'}>
      <img src={props.image} alt="" draggable={false} />
      {props.areas.map((a) => {
        // A spot with no position on this picture has no pin
        if (a.x === null || a.y === null || a.w === null || a.h === null) return null;
        const on = props.highlightId === a.id;
        const style = { left: `${a.x + a.w / 2}%`, top: `${a.y + a.h / 2}%` };
        return props.onPick && !props.placing ? (
          <button key={a.id} type="button" className={`mappin${on ? ' on' : ''}`} style={style} aria-pressed={on} onClick={() => props.onPick?.(a.id)}>
            {a.name}
          </button>
        ) : (
          <div key={a.id} className={`mappin${on ? ' on' : ''}`} style={style}>
            {a.name}
          </div>
        );
      })}
    </div>
  );
}
