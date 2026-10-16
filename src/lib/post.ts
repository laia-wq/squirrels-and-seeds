import { supabase } from './supabase';

// Error codes raised by the posting functions (see the posting migration).
export class PostError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new PostError(error.code ?? 'unknown', error.message);
  return data as T;
}

// Words a volunteer can act on. Nothing was saved when any of these appear.
export function friendlyError(e: unknown): string {
  if (e instanceof PostError) {
    if (e.code === '42501') return 'You do not have access to do that.';
    if (e.code === '23514' || e.code === 'SS001' || e.code === 'SS002' || e.code === 'SS003') return e.message;
  }
  return 'Something went wrong and nothing was saved. Please try again.';
}

export interface PostResult {
  transaction_id: string;
  duplicate: boolean;
  overrides?: number;
  variances?: { item_id: string; expected: number; counted: number; difference: number }[];
}
