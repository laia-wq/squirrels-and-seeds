import { createClient } from '@supabase/supabase-js';
import { helperHeaderValue } from './helper';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isConfigured = Boolean(url && anonKey);

// Placeholders keep the app renderable (showing a setup message) when .env.local is missing.
// Every request carries the shared-tablet helper name, when one is set, so the database
// can stamp it on new history entries.
export const supabase = createClient(url ?? 'http://127.0.0.1:54321', anonKey ?? 'missing-anon-key', {
  global: {
    fetch: (input, init) => {
      const name = helperHeaderValue();
      if (!name) return fetch(input, init);
      const headers = new Headers(init?.headers);
      headers.set('x-helper-b64', name);
      return fetch(input, { ...init, headers });
    },
  },
});
