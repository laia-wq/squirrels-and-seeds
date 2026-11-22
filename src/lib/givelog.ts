import { supabase } from './supabase';

// Who handed out what: every give-out records the signed-in person, so staff can see it afterwards.
export interface GiveEntry {
  id: string;
  at: string;
  who: string;
  reference: string | null;
  lines: { item_id: string | null; description: string | null; quantity: number | null; unit: string | null }[];
}

interface Row {
  id: string;
  created_at: string;
  created_by: string | null;
  helper_name: string | null;
  reference: string | null;
  transaction_lines: GiveEntry['lines'];
}

// The newest give-outs first, leaving out any that were undone. Pages of 500, at most `limit` in all.
export async function loadGiveLog(organizationId: string, limit = 3000): Promise<GiveEntry[]> {
  const [people, undone] = await Promise.all([
    supabase.from('memberships').select('user_id,display_name,email').eq('organization_id', organizationId),
    supabase.from('transactions').select('reverses_id').eq('organization_id', organizationId).not('reverses_id', 'is', null),
  ]);
  const name = new Map<string, string>();
  for (const m of (people.data ?? []) as { user_id: string; display_name: string | null; email: string | null }[]) {
    name.set(m.user_id, m.display_name?.trim() || m.email || 'A team member');
  }
  const reversed = new Set(((undone.data ?? []) as { reverses_id: string }[]).map((r) => r.reverses_id));

  const out: GiveEntry[] = [];
  for (let from = 0; from < limit; from += 500) {
    const { data, error } = await supabase
      .from('transactions')
      .select('id,created_at,created_by,helper_name,reference,transaction_lines(item_id,description,quantity,unit)')
      .eq('organization_id', organizationId)
      .eq('kind', 'give')
      .is('reverses_id', null)
      .order('created_at', { ascending: false })
      .range(from, from + 499);
    if (error) throw error;
    const rows = (data ?? []) as unknown as Row[];
    for (const r of rows) {
      if (reversed.has(r.id)) continue;
      out.push({
        id: r.id,
        at: r.created_at,
        who: r.helper_name?.trim() || (r.created_by ? (name.get(r.created_by) ?? 'A former team member') : 'Not recorded'),
        reference: r.reference,
        lines: r.transaction_lines ?? [],
      });
    }
    if (rows.length < 500) break;
  }
  return out;
}
