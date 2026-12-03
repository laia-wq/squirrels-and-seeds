import { supabase } from './supabase';
import { demoOrgId } from './demo';

export type Role = 'admin' | 'staff' | 'volunteer' | 'station';
export type Capability = 'stock' | 'giveout' | 'needs' | 'drives' | 'supporters' | 'value' | 'kits' | 'maps';

// What is asked for when a donation is received. Quantity and place are always needed.
export type FieldMode = 'off' | 'optional' | 'required';
export type ReceiveFields = Record<'donor' | 'level' | 'where' | 'minimum' | 'expiry' | 'frozen', FieldMode>;
// Collects the data that makes the stock useful without slowing down a busy drop-off: who gave it,
// how full and where to find it are asked but can be skipped, and staff can make any of them required.
// Best-before and frozen dates are for organizations that handle food, so they start switched off.
export const defaultReceiveFields: ReceiveFields = {
  donor: 'optional',
  level: 'optional',
  where: 'optional',
  minimum: 'optional',
  expiry: 'off',
  frozen: 'off',
};

// What is asked when something is given out. "recipient" is who got it: initials, a client number or a case number,
// never a full name. It is off by default; the give-out screen then keeps its plain optional reference.
export type GiveFields = Record<'recipient', FieldMode>;
export const defaultGiveFields: GiveFields = { recipient: 'off' };

export interface OrgContext {
  organizationId: string;
  organizationName: string;
  role: Role;
  displayName: string | null;
  capabilities: Capability[];
  giveOutLabel: string;
  recipientNoun: string;
  // What the organization means by each level, in its own words (optional).
  levelHints: Record<string, string>;
  receiveFields: ReceiveFields;
  giveFields: GiveFields;
  // A read-only guest of the public example organization (see lib/demo.ts)
  readOnly: boolean;
}

// Suggested wording for the levels. Organizations can rewrite it in Settings.
export const defaultLevelHints: Record<string, string> = {
  out: 'None left',
  low: 'Under a week of supply',
  okay: 'About a month of supply',
  plenty: 'More than we can use soon',
};

// Loads the signed-in user's organization. Returns null when they have none yet.
export async function loadOrg(): Promise<OrgContext | null> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user.id;
  if (!userId) return null;
  // Members can read the whole team list, so ask for this person's own row explicitly.
  // A demo visitor goes straight to the example organization they just joined; everyone else to their oldest one.
  const demoOrg = demoOrgId();
  let query = supabase
    .from('memberships')
    .select('organization_id, role, display_name, read_only, organizations(name)')
    .eq('user_id', userId)
    .is('revoked_at', null);
  if (demoOrg) query = query.eq('organization_id', demoOrg);
  const { data: member, error } = await query.order('created_at', { ascending: true }).limit(1).maybeSingle();
  if (error) throw error;
  if (!member) return null;

  const { data: settings, error: settingsError } = await supabase
    .from('org_settings')
    // All columns, so a screen that ships before its database change (such as give_fields) still loads, with the default
    .select('*')
    .eq('organization_id', member.organization_id)
    .single();
  if (settingsError) throw settingsError;

  const org = member.organizations as unknown as { name: string } | null;
  return {
    organizationId: member.organization_id,
    organizationName: org?.name ?? '',
    role: member.role as Role,
    displayName: member.display_name,
    capabilities: settings.enabled_capabilities as Capability[],
    giveOutLabel: settings.give_out_label,
    recipientNoun: settings.recipient_noun,
    levelHints: { ...defaultLevelHints, ...((settings.level_hints ?? {}) as Record<string, string>) },
    receiveFields: { ...defaultReceiveFields, ...((settings.receive_fields ?? {}) as Partial<ReceiveFields>) },
    giveFields: { ...defaultGiveFields, ...((settings.give_fields ?? {}) as Partial<GiveFields>) },
    readOnly: Boolean(member.read_only),
  };
}

export async function createOrganization(name: string, adminName?: string): Promise<string> {
  const { data, error } = await supabase.rpc('create_organization', {
    org_name: name,
    admin_name: adminName ?? null,
  });
  if (error) throw error;
  return data as string;
}
