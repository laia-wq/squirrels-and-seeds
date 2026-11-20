import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase';

// A box (or bag, or hamper): a saved list of items and amounts that is handed out the same way every time.
export interface BoxLine {
  item_id: string;
  quantity: number;
}
export interface Box {
  id: string;
  name: string;
  lines: BoxLine[];
}

export function useBoxes(organizationId: string) {
  const [boxes, setBoxes] = useState<Box[] | null>(null);
  const reload = useCallback(async () => {
    const [b, l] = await Promise.all([
      supabase.from('boxes').select('id,name').eq('organization_id', organizationId).is('archived_at', null).order('name'),
      supabase.from('box_lines').select('box_id,item_id,quantity').eq('organization_id', organizationId),
    ]);
    // Boxes are an extra: if they cannot be read, the rest of the screen still works
    if (b.error || l.error) return setBoxes([]);
    const lines = (l.data ?? []) as { box_id: string; item_id: string; quantity: number }[];
    setBoxes(
      ((b.data ?? []) as { id: string; name: string }[]).map((x) => ({
        id: x.id,
        name: x.name,
        lines: lines.filter((y) => y.box_id === x.id).map((y) => ({ item_id: y.item_id, quantity: Number(y.quantity) })),
      })),
    );
  }, [organizationId]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { boxes, reload };
}

// Saves a box: its name and exactly these lines (anything else it had is removed).
export async function saveBox(organizationId: string, id: string | null, name: string, lines: BoxLine[]): Promise<string> {
  let boxId = id;
  if (boxId) {
    const upd = await supabase.from('boxes').update({ name: name.trim() }).eq('id', boxId);
    if (upd.error) throw upd.error;
    const del = await supabase.from('box_lines').delete().eq('box_id', boxId);
    if (del.error) throw del.error;
  } else {
    const ins = await supabase.from('boxes').insert({ organization_id: organizationId, name: name.trim() }).select('id').single();
    if (ins.error || !ins.data) throw ins.error ?? new Error('Could not save the box');
    boxId = ins.data.id as string;
  }
  if (lines.length > 0) {
    const ins = await supabase
      .from('box_lines')
      .insert(lines.map((x) => ({ box_id: boxId, organization_id: organizationId, item_id: x.item_id, quantity: x.quantity })));
    if (ins.error) throw ins.error;
  }
  return boxId;
}

export async function removeBox(id: string) {
  const { error } = await supabase.from('boxes').update({ archived_at: new Date().toISOString() }).eq('id', id);
  if (error) throw error;
}
