import type { LocationArea, LocationNote } from './types';

// Places hold spots, and spots hold spots (a room, a shelf in it, a bin on the shelf). These helpers read that tree.

/** The spots directly inside a place (parent null) or inside another spot, in name order. */
export function spotsIn(areas: LocationArea[], placeId: string, parentId: string | null): LocationArea[] {
  return areas.filter((a) => a.location_id === placeId && (a.parent_id ?? null) === parentId).sort((a, b) => a.name.localeCompare(b.name));
}

/** From the top down: the spots that lead to this one, ending with the spot itself. */
export function spotPath(areas: LocationArea[], spotId: string | null): LocationArea[] {
  const byId = new Map(areas.map((a) => [a.id, a]));
  const out: LocationArea[] = [];
  let cur = spotId ? byId.get(spotId) : undefined;
  while (cur && out.length < 12) {
    out.unshift(cur);
    cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
  }
  return out;
}

/** A spot and every spot inside it, however deep. */
export function withinSpot(areas: LocationArea[], spotId: string): LocationArea[] {
  const out: LocationArea[] = [];
  const seen = new Set<string>();
  const queue = [spotId];
  while (queue.length > 0) {
    const id = queue.shift() as string;
    if (seen.has(id)) continue;
    seen.add(id);
    const a = areas.find((x) => x.id === id);
    if (a) out.push(a);
    for (const c of areas) if (c.parent_id === id) queue.push(c.id);
  }
  return out;
}

/** "Shelf B › Top bin": how a spot is named when it is picked from a list. */
export function spotLabel(areas: LocationArea[], spotId: string): string {
  return spotPath(areas, spotId)
    .map((a) => a.name)
    .join(' › ');
}

/** Every spot in a place as one list, each parent followed by what is inside it, with the label to show. */
export function spotList(areas: LocationArea[], placeId: string): { area: LocationArea; label: string; depth: number }[] {
  const out: { area: LocationArea; label: string; depth: number }[] = [];
  const walk = (parentId: string | null, depth: number) => {
    for (const a of spotsIn(areas, placeId, parentId)) {
      out.push({ area: a, label: spotLabel(areas, a.id), depth });
      if (depth < 12) walk(a.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

/** How many items are kept in a spot itself, and how many in the spots inside it. */
export function itemCounts(areas: LocationArea[], notes: LocationNote[], spotId: string): { here: number; total: number } {
  const ids = new Set(withinSpot(areas, spotId).map((a) => a.id));
  const here = new Set(notes.filter((n) => n.area_id === spotId).map((n) => n.item_id));
  const total = new Set(notes.filter((n) => n.area_id && ids.has(n.area_id)).map((n) => n.item_id));
  return { here: here.size, total: total.size };
}

/** The nearest spot at or above this one that has a picture; null when none does (the place's own picture may still apply). */
export function pictureSpot(areas: LocationArea[], spotId: string | null): LocationArea | null {
  const path = spotPath(areas, spotId);
  for (let i = path.length - 1; i >= 0; i--) if (path[i].has_image) return path[i];
  return null;
}
