import { supabase } from './supabase';

// Photo and voice entry is switched on with VITE_ENTRY_SUGGEST=1 at build time, so it stays hidden until the model behind
// it has been set up and tested. Without it the app is exactly as before.
export const suggestEnabled = import.meta.env.VITE_ENTRY_SUGGEST === '1';

export type Level = 'out' | 'low' | 'okay' | 'plenty';
export type WeightUnit = 'lb' | 'kg' | 'oz' | 'g';

export interface TextLine {
  item_id: string | null;
  spoken_name: string;
  qty: number | null;
  // Mixed bags ("five bags, each with 4 of this and 5 of that"): qty is already the total. An older server leaves these out.
  containers?: number | null;
  per_container?: number | null;
  needs_clarification: boolean;
  reason: string;
  // Details the speaker said for this line; null when they did not say it
  donor: string | null;
  best_before: string | null;
  frozen_on: string | null;
  level: Level | null;
  where: string | null;
  weight_each: number | null;
  weight_unit: WeightUnit | null;
  value_each: number | null;
  minimum: number | null;
  new_category: string | null;
  new_unit: string | null;
  recipient?: string | null;
}

export type Confidence = 'high' | 'medium' | 'low';
export interface PhotoThing {
  matches: { item_id: string; confidence: Confidence }[];
  new_item: { name: string; category: string } | null;
  label_text: string;
  count: number | null;
}

export interface PhotoResult {
  in_catalog: boolean;
  matches: { item_id: string; confidence: Confidence }[];
  new_item: { name: string; category: string } | null;
  label_text: string;
  others: { item_id: string | null; name: string }[];
  things: PhotoThing[];
}

export type PhotoMode = 'one' | 'all';

// The volunteer's own date (not the server's), so "best before March 2028" and "in two weeks" mean the right day
export const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export type SuggestFailure = 'unavailable' | 'timeout' | 'bad_answer' | 'too_big' | 'slow_down' | 'not_signed_in' | 'bad_request' | 'bad_photo';

export type Suggested<T> = { ok: true; value: T; model: string; ms: number } | { ok: false; error: SuggestFailure };

// One call, with its own time limit, so a slow or switched-off model never leaves a volunteer waiting on a spinner.
async function call<T>(body: Record<string, unknown>, pick: (data: Record<string, unknown>) => T | undefined): Promise<Suggested<T>> {
  const limit = new Promise<'timeout'>((resolve) => window.setTimeout(() => resolve('timeout'), 60_000));
  try {
    const sent = supabase.functions.invoke('suggest-entry', { body });
    const first = await Promise.race([sent, limit]);
    if (first === 'timeout') return { ok: false, error: 'timeout' };
    if (first.error) {
      // Too many requests, or a photo that was too large, come back as errors with a body we can read
      const status = (first.error as { context?: Response }).context?.status;
      if (status === 429) return { ok: false, error: 'slow_down' };
      if (status === 413) return { ok: false, error: 'too_big' };
      if (status === 401) return { ok: false, error: 'not_signed_in' };
      return { ok: false, error: 'unavailable' };
    }
    const data = first.data as Record<string, unknown> | null;
    if (!data || data.ok !== true) return { ok: false, error: ((data?.error as SuggestFailure) ?? 'unavailable') };
    const value = pick(data);
    if (value === undefined) return { ok: false, error: 'bad_answer' };
    return { ok: true, value, model: String(data.model ?? ''), ms: Number(data.ms ?? 0) };
  } catch {
    return { ok: false, error: 'unavailable' };
  }
}

// Asks the server to load the model now, for when someone is about to speak or take a photo. Fire and forget, at most once
// every few minutes per page; a failure is ignored because the real request reports any problem.
let lastWarm = 0;
export function warmModel() {
  if (Date.now() - lastWarm < 240_000) return;
  lastWarm = Date.now();
  void supabase.functions.invoke('suggest-entry', { body: { warm: true } }).catch(() => undefined);
}

export function suggestFromText(organizationId: string, itemIds: string[], sentence: string, seenItemIds: string[] = [], purpose: 'receive' | 'give' = 'receive') {
  return call<TextLine[]>(
    { organization_id: organizationId, item_ids: itemIds, sentence, today: localToday(), purpose, ...(seenItemIds.length > 0 ? { seen_item_ids: seenItemIds.slice(0, 10) } : {}) },
    (d) => (Array.isArray(d.lines) ? (d.lines as TextLine[]) : undefined),
  );
}

export function suggestFromPhoto(organizationId: string, itemIds: string[], imageBase64: string, mode: PhotoMode = 'one') {
  return call<PhotoResult>({ organization_id: organizationId, item_ids: itemIds, image_base64: imageBase64, mode }, (d) => (d.result ? (d.result as PhotoResult) : undefined));
}

// A phone photo is several megabytes. It is turned into a JPEG about 1280 pixels across (the size the model was tested on),
// which is a few hundred kilobytes. Returns it as base64 without the "data:" prefix.
export async function shrinkPhoto(file: File, longEdge = 1280): Promise<string> {
  // Some browsers cannot give the bitmap directly (or refuse the orientation option); an image element is the fallback
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      bitmap = await createImageBitmap(img);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const scale = Math.min(1, longEdge / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob: Blob = await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('no image'))), 'image/jpeg', 0.82));
  const url: string = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
  return url.slice(url.indexOf(',') + 1);
}

export const failureText: Record<SuggestFailure, string> = {
  unavailable: 'Photo and voice entry is not available right now. You can still type the item or scan its barcode.',
  timeout: 'That took too long. Try again, or type the item or scan its barcode.',
  bad_answer: 'Could not make sense of that. Try again, or type the item.',
  too_big: 'That was too much to read at once. Try one photo or a shorter sentence.',
  slow_down: 'A lot of requests at once. Wait a moment and try again.',
  not_signed_in: 'Sign in again to use this.',
  bad_request: 'Could not use that. Try again, or type the item.',
  bad_photo: 'This browser can’t open that photo. iPhone HEIC files often fail: choose a JPEG or PNG, or take the photo with the camera.',
};

// The browser's own speech recognition, where there is one. The browser's speech service (Google or Microsoft, depending on
// the browser) turns the voice into text; our server only ever receives the text.
interface SpeechResultLike {
  isFinal: boolean;
  0: { transcript: string };
}
interface RecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: { resultIndex: number; results: ArrayLike<SpeechResultLike> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start: () => void;
  stop: () => void;
}
export function makeRecognition(): RecognitionLike | null {
  const w = window as unknown as { SpeechRecognition?: new () => RecognitionLike; webkitSpeechRecognition?: new () => RecognitionLike };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return Ctor ? new Ctor() : null;
}
