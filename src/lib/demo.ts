import { supabase } from './supabase';

// The public demo opens without signing in: https://…/?demo=UWPM
// The visitor gets an anonymous session and becomes a read-only guest of the example organization.
// The name after "demo=" is only used in the greeting on the home screen.

let preferredOrg: string | null = null;

/** The example organization this visitor joined, so it is chosen over any older copy. */
export const demoOrgId = () => preferredOrg;

/** Whether the address asks for the demo, and the name to greet (empty when none was given). */
export function demoRequest(): { label: string } | null {
  const raw = new URLSearchParams(window.location.search).get('demo');
  if (raw === null) return null;
  const clean = raw.replace(/[^\p{L}\p{N} &.'-]/gu, '').trim().slice(0, 40);
  // Short all-letter names are usually acronyms (UWPM), so they are shown in capitals.
  const label = /^[a-z]{2,5}$/i.test(clean) ? clean.toUpperCase() : clean;
  return { label };
}

/** Starts (or resumes) an anonymous session and joins the demo organization. */
export async function enterDemo(): Promise<void> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) {
    const { error } = await supabase.auth.signInAnonymously();
    if (error) throw error;
  }
  const { data: org, error } = await supabase.rpc('join_demo');
  if (error) throw error;
  preferredOrg = org as string;
}
