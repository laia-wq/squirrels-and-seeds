import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { supabase } from './supabase';
import type { OrgContext } from './org';
import type {
  Batch,
  Category,
  Drive,
  FollowUp,
  Item,
  ItemLevel,
  ItemState,
  Location,
  ItemPhoto,
  LocationArea,
  LocationNote,
  Mode,
  Need,
  Party,
  PartySummary,
  Pledge,
  Position,
  PositionStatus,
  Program,
} from './types';

export type ViewKey = 'home' | 'inventory' | 'map' | 'receive' | 'give' | 'move' | 'count' | 'needs' | 'history' | 'givelog' | 'supporters' | 'team' | 'settings';
export interface NavParams {
  itemId?: string;
  locationId?: string;
  driveId?: string;
  partyId?: string;
  // Opens Receive for a promise, with its drive and donor already chosen
  pledgeId?: string;
  tab?: 'needs' | 'drives';
}

export interface StockData {
  locations: Location[];
  categories: Category[];
  items: Item[];
  positions: Position[];
  states: ItemState[];
  levels: ItemLevel[];
  notes: LocationNote[];
  needs: Need[];
  parties: Party[];
  drives: Drive[];
  pledges: Pledge[];
  followUps: FollowUp[];
  partySummaries: PartySummary[];
  areas: LocationArea[];
  // Items with a picture of their own at a place
  photos: ItemPhoto[];
  programs: Program[];
  // Received batches with a best-before date that is close (or just passed)
  batches: Batch[];
}

// 'all' shows everything, 'none' shows only what belongs to the whole organization, anything else is a program id.
export type ProgramScope = 'all' | 'none' | string;

interface StockCtx {
  org: OrgContext;
  // What the screens show: everything, or only the chosen program's items, drives and what hangs off them
  data: StockData;
  // Every item, whatever the chosen program, for looking an item up by id
  allItems: Item[];
  programId: ProgramScope;
  setProgramId: (id: ProgramScope) => void;
  // The program that something new (an item, a drive) is added to; none when no single program is chosen
  newProgramId: string | null;
  refresh: () => Promise<void>;
  go: (view: ViewKey, params?: NavParams) => void;
  params: NavParams;
  canEditCatalog: boolean;
  reloadOrg: () => Promise<void>;
}

// Items and drives belong to a program (or to the whole organization). Everything else follows its item or drive.
function scopeToProgram(d: StockData, program: ProgramScope): StockData {
  if (program === 'all') return d;
  const inScope = (pid: string | null | undefined) => (program === 'none' ? !pid : pid === program);
  const items = d.items.filter((i) => inScope(i.program_id));
  const itemIds = new Set(items.map((i) => i.id));
  const drives = d.drives.filter((x) => inScope(x.program_id));
  const driveIds = new Set(drives.map((x) => x.id));
  const general = program === 'none';
  return {
    ...d,
    items,
    drives,
    positions: d.positions.filter((p) => itemIds.has(p.item_id)),
    states: d.states.filter((s) => itemIds.has(s.item_id)),
    levels: d.levels.filter((l) => itemIds.has(l.item_id)),
    notes: d.notes.filter((n) => itemIds.has(n.item_id)),
    batches: d.batches.filter((b) => itemIds.has(b.item_id)),
    photos: d.photos.filter((p) => itemIds.has(p.item_id)),
    needs: d.needs.filter((n) => (n.item_id ? itemIds.has(n.item_id) : general)),
    pledges: d.pledges.filter((p) => (p.drive_id ? driveIds.has(p.drive_id) : general)),
    followUps: d.followUps.filter((f) => (f.drive_id ? driveIds.has(f.drive_id) : general)),
  };
}

const programKey = (orgId: string) => `ss:program:${orgId}`;
function readProgram(orgId: string): ProgramScope {
  try {
    return localStorage.getItem(programKey(orgId)) || 'all';
  } catch {
    return 'all';
  }
}

const dayOffset = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

const Ctx = createContext<StockCtx | null>(null);

export function useStock(): StockCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useStock must be used inside StockProvider');
  return c;
}

export function StockProvider(props: {
  org: OrgContext;
  params: NavParams;
  go: (view: ViewKey, params?: NavParams) => void;
  reloadOrg: () => Promise<void>;
  children: ReactNode;
}) {
  const { org, params, go, reloadOrg, children } = props;
  const [raw, setRaw] = useState<StockData | null>(null);
  const [error, setError] = useState('');
  const [chosen, setChosen] = useState<ProgramScope>(() => readProgram(org.organizationId));
  const lastRefresh = useRef(0);

  const mapsOn = org.capabilities.includes('maps');
  const refresh = useCallback(async () => {
    lastRefresh.current = Date.now();
    try {
      const [l, c, i, p, s, lv, n, nd, pa, dr, pl, fu, ps, ar, prg, bat, locMeta, areaMeta, photoRows] = await Promise.all([
        supabase.from('locations').select('id,name,holds_stock,is_collection_point,distributable,visibility').is('archived_at', null).order('name'),
        supabase.from('categories').select('id,name,default_mode,default_unit,recheck_days,attribute_names').is('archived_at', null).order('name'),
        supabase.from('items').select('id,category_id,name,attributes,unit,mode_override,is_kit,minimum,piece_weight,piece_weight_unit,unit_value,program_id,stock_kind').is('archived_at', null).order('name'),
        supabase.from('stock_positions').select('*'),
        supabase.from('item_state').select('*'),
        supabase.from('item_levels').select('item_id,location_id,level,observed_at,source'),
        // All columns, so the "show the picture" flag comes along once the database has it
        supabase.from('location_notes').select('*'),
        supabase.from('needs').select('*').eq('status', 'open').order('created_at', { ascending: false }),
        supabase.from('parties').select('id,name,type,tags,external_ref').order('name'),
        supabase.from('drives').select('id,series_id,name,organizer_id,starts_on,ends_on,status,note,link,program_id').order('starts_on', { ascending: false, nullsFirst: true }),
        supabase.from('pledges').select('id,drive_id,party_id,description,quantity,unit,quantity_approximate,expected_on,status').eq('status', 'promised'),
        supabase.from('follow_ups').select('id,party_id,drive_id,due_on,body,status,origin').eq('status', 'open').order('due_on'),
        supabase.from('party_summary').select('party_id,last_gift_at,gifts,drives_organized,open_promises,next_follow_up,has_contact'),
        supabase.from('location_areas').select('id,location_id,name,x,y,w,h').is('archived_at', null).order('name'),
        supabase.from('programs').select('id,name,note').is('archived_at', null).order('name'),
        // Batches from two weeks ago to three months ahead: what to check soon. The item's own page lists them all.
        supabase
          .from('batch_expiry')
          .select('line_id,item_id,location_id,quantity,unit,expires_on,frozen_on,received_at')
          .gte('expires_on', dayOffset(-14))
          .lte('expires_on', dayOffset(90))
          .order('expires_on')
          .limit(400),
        // Pictures and nesting are extras read on their own: before the database has them, the rest of the app still works.
        supabase.from('locations').select('id,has_map').is('archived_at', null),
        supabase.from('location_areas').select('id,parent_id,has_image').is('archived_at', null),
        supabase.from('item_photos').select('item_id,location_id'),
      ]);
      // Programs and best-before dates are extras: if they cannot be read, the rest of the app still works.
      const failed = [l, c, i, p, s, lv, n, nd, pa, dr, pl, fu, ps, ar].find((r) => r.error);
      if (failed?.error) throw failed.error;
      const hasMap = new Map((locMeta.error ? [] : ((locMeta.data ?? []) as { id: string; has_map: boolean }[])).map((r) => [r.id, r.has_map]));
      const areaExtra = new Map((areaMeta.error ? [] : ((areaMeta.data ?? []) as { id: string; parent_id: string | null; has_image: boolean }[])).map((r) => [r.id, r]));
      const next: StockData = {
        locations: ((l.data ?? []) as Location[]).map((x) => ({ ...x, has_map: hasMap.get(x.id) ?? false })),
        categories: (c.data ?? []) as Category[],
        items: (i.data ?? []) as Item[],
        positions: (p.data ?? []) as Position[],
        states: (s.data ?? []) as ItemState[],
        levels: (lv.data ?? []) as ItemLevel[],
        notes: (n.data ?? []) as LocationNote[],
        needs: (nd.data ?? []) as Need[],
        parties: (pa.data ?? []) as Party[],
        drives: (dr.data ?? []) as Drive[],
        pledges: (pl.data ?? []) as Pledge[],
        followUps: (fu.data ?? []) as FollowUp[],
        partySummaries: (ps.data ?? []) as PartySummary[],
        // Areas only appear when the Map feature is switched on
        areas: (mapsOn ? ((ar.data ?? []) as LocationArea[]) : []).map((a) => ({
          ...a,
          parent_id: areaExtra.get(a.id)?.parent_id ?? null,
          has_image: areaExtra.get(a.id)?.has_image ?? false,
          // Older spots are boxes on the place's picture; newer ones have no position
          x: a.x === null ? null : Number(a.x),
          y: a.y === null ? null : Number(a.y),
          w: a.w === null ? null : Number(a.w),
          h: a.h === null ? null : Number(a.h),
        })),
        photos: photoRows.error ? [] : ((photoRows.data ?? []) as ItemPhoto[]),
        programs: prg.error ? [] : ((prg.data ?? []) as Program[]),
        batches: bat.error ? [] : ((bat.data ?? []) as Batch[]).map((b) => ({ ...b, quantity: Number(b.quantity) })),
      };
      // Keep every list that did not change exactly as it was, so a background check that finds nothing new
      // does not make every screen redraw (and lose its place).
      setRaw((prev) => {
        if (!prev) return next;
        const merged = { ...next } as Record<string, unknown>;
        let changed = false;
        for (const k of Object.keys(next) as (keyof StockData)[]) {
          if (JSON.stringify(prev[k]) === JSON.stringify(next[k])) merged[k] = prev[k];
          else changed = true;
        }
        return changed ? (merged as unknown as StockData) : prev;
      });
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load stock.');
    }
  }, [mapsOn]);

  useEffect(() => {
    void refresh();
    // Every minute while the page is open and in view, and when you come back to it. Coming back is checked
    // at most every 20 seconds, so switching windows during a call or screen share does not reload everything each time.
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 60000);
    const onFocus = () => {
      if (Date.now() - lastRefresh.current > 20000) void refresh();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [refresh]);

  // A program that was removed since it was chosen falls back to showing everything. So does "General" when
  // nothing is left outside the programs (the choice is not offered then).
  const programId: ProgramScope =
    (raw?.programs.length ?? 0) < 2 ? 'all' :
    chosen === 'all' ||
    (chosen === 'none' && raw?.items.some((i) => !i.program_id)) ||
    raw?.programs.some((p) => p.id === chosen)
      ? chosen
      : 'all';
  const setProgramId = useCallback(
    (id: ProgramScope) => {
      setChosen(id);
      try {
        localStorage.setItem(programKey(org.organizationId), id);
      } catch {
        /* the choice is simply not remembered */
      }
    },
    [org.organizationId],
  );
  const data = useMemo(() => (raw ? scopeToProgram(raw, programId) : null), [raw, programId]);

  const value = useMemo<StockCtx | null>(
    () =>
      data && raw
        ? {
            org,
            data,
            allItems: raw.items,
            programId,
            setProgramId,
            newProgramId: programId === 'all' || programId === 'none' ? null : programId,
            refresh,
            go,
            params,
            canEditCatalog: org.role === 'admin' || org.role === 'staff',
            reloadOrg,
          }
        : null,
    [org, data, raw, programId, setProgramId, refresh, go, params, reloadOrg],
  );

  if (!value) {
    return error ? (
      <p className="notice error" role="alert">
        {error}
      </p>
    ) : (
      <p role="status" className="sub">
        Loading…
      </p>
    );
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// ---------------------------------------------------------------------------
// Small helpers shared by the screens
// ---------------------------------------------------------------------------

export function itemMode(item: Item, categories: Category[]): Mode {
  return item.mode_override ?? categories.find((c) => c.id === item.category_id)?.default_mode ?? 'exact';
}

export const modeLabels: Record<Mode, string> = {
  exact: 'Count it exactly',
  approximate: 'Low, Okay or Plenty',
  location_only: 'Just where it is',
  not_tracked: 'Do not track',
};

export const levelLabels: Record<string, string> = {
  unknown: 'Unknown',
  out: 'Out',
  low: 'Low',
  okay: 'Okay',
  plenty: 'Plenty',
};

// Several storage places only matter when there is more than one. With a single place,
// the screens hide every "which place?" question and use it automatically.
export function storagePlaces(locations: Location[]): Location[] {
  return locations.filter((l) => l.holds_stock);
}
export const hasManyPlaces = (locations: Location[]) => storagePlaces(locations).length > 1;

// Things measured by weight are given out by typing the weight, not by tapping "one more".
export const isWeightUnit = (unit: string) =>
  /^(lb|lbs|pound|pounds|kg|kgs|kilo|kilos|kilogram|kilograms|g|gram|grams|oz|ounce|ounces)\.?$/i.test(unit.trim());

// boxes -> box, bags -> bag, packages -> package
export function singular(unit: string): string {
  const u = unit.trim();
  if (/(ches|shes|xes|sses|zes)$/i.test(u)) return u.slice(0, -2);
  return u.replace(/s$/i, '');
}

export const weightUnits = ['lb', 'kg', 'oz', 'g'];

// Units that mean the same thing compare equal: "kg" and "kgs", "can" and "cans", "lb" and "pounds"
const WEIGHT_ALIASES: Record<string, string> = {
  lb: 'lb', lbs: 'lb', pound: 'lb', pounds: 'lb',
  kg: 'kg', kgs: 'kg', kilo: 'kg', kilos: 'kg', kilogram: 'kg', kilograms: 'kg',
  g: 'g', gram: 'g', grams: 'g',
  oz: 'oz', ounce: 'oz', ounces: 'oz',
};
export function unitKey(unit: string | null | undefined): string {
  const u = (unit ?? '').trim().toLowerCase().replace(/\.$/, '');
  return WEIGHT_ALIASES[u] ?? singular(u);
}
export const sameUnit = (a: string | null | undefined, b: string | null | undefined) => unitKey(a) === unitKey(b);
// Pounds, kilograms, grams and ounces turned into one another; null when either is not a weight
const GRAMS: Record<string, number> = { g: 1, kg: 1000, lb: 453.59237, oz: 28.349523 };
export function convertWeight(qty: number, from: string, to: string): number | null {
  const a = GRAMS[unitKey(from)];
  const b = GRAMS[unitKey(to)];
  return a && b ? (qty * a) / b : null;
}

// "How many (cans)", but "How much (kg)" for anything measured by weight
export const qtyWord = (unit: string) => (isWeightUnit(unit) ? 'How much' : 'How many');

// A short phrase for what a count weighs or how many pieces it makes, when the piece weight is known.
export function weightNote(item: Item, total: number): string {
  if (!item.piece_weight || !item.piece_weight_unit || total <= 0) return '';
  if (isWeightUnit(item.unit)) return `about ${fmtQty(Math.floor(total / item.piece_weight))} pieces`;
  return `about ${fmtQty(Math.round(total * item.piece_weight * 100) / 100)} ${item.piece_weight_unit}`;
}

export function variantText(item: Item): string {
  return Object.values(item.attributes ?? {})
    .filter(Boolean)
    .join(' · ');
}

export function fmtQty(n: number | null | undefined): string {
  if (n === null || n === undefined) return '';
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

export function ago(iso: string | null): string {
  if (!iso) return 'never';
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 2) return 'just now';
  if (minutes < 60) return `${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours === 1 ? '1 hour ago' : `${hours} hours ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return 'yesterday';
  if (days < 14) return `${days} days ago`;
  const weeks = Math.round(days / 7);
  if (weeks < 9) return `${weeks} weeks ago`;
  return `${Math.round(days / 30)} months ago`;
}

export function until(iso: string): string {
  const days = Math.round((new Date(iso).getTime() - Date.now()) / 86400000);
  if (days <= 0) return 'today';
  return days === 1 ? 'tomorrow' : `in ${days} days`;
}

const rank: Record<PositionStatus, number> = { recount_needed: 3, not_verified: 2, stale: 1, fresh: 0 };

// An item's overall status is its least trustworthy position. A place that holds
// nothing and was never counted (for example after a move was undone) is ignored,
// so it does not make a counted shelf look unverified.
export function worstStatus(positions: Position[]): PositionStatus {
  const relevant = positions.filter((p) => !(p.balance === 0 && !p.counted_at));
  if (relevant.length === 0) return positions.length > 0 ? 'not_verified' : 'fresh';
  return relevant.reduce<PositionStatus>((w, p) => (rank[p.status] > rank[w] ? p.status : w), 'fresh');
}

export function getLastLocation(): string {
  try {
    return localStorage.getItem('ss:lastLocation') ?? '';
  } catch {
    return '';
  }
}

export function setLastLocation(id: string) {
  try {
    localStorage.setItem('ss:lastLocation', id);
  } catch {
    /* storage can be blocked; the default simply is not remembered */
  }
}

export function parseQty(text: string): number | null {
  const n = Number(text.replace(',', '.').trim());
  return text.trim() !== '' && Number.isFinite(n) ? n : null;
}
