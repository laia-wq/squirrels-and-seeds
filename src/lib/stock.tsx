import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { supabase } from './supabase';
import type { OrgContext } from './org';
import type {
  Category,
  Drive,
  FollowUp,
  Item,
  ItemLevel,
  ItemState,
  Location,
  LocationArea,
  LocationNote,
  Mode,
  Need,
  Party,
  PartySummary,
  Pledge,
  Position,
  PositionStatus,
} from './types';

export type ViewKey = 'home' | 'inventory' | 'map' | 'receive' | 'give' | 'move' | 'count' | 'needs' | 'history' | 'supporters' | 'team' | 'settings';
export interface NavParams {
  itemId?: string;
  locationId?: string;
  driveId?: string;
  partyId?: string;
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
}

interface StockCtx {
  org: OrgContext;
  data: StockData;
  refresh: () => Promise<void>;
  go: (view: ViewKey, params?: NavParams) => void;
  params: NavParams;
  canEditCatalog: boolean;
  reloadOrg: () => Promise<void>;
}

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
  const [data, setData] = useState<StockData | null>(null);
  const [error, setError] = useState('');

  const mapsOn = org.capabilities.includes('maps');
  const refresh = useCallback(async () => {
    try {
      const [l, c, i, p, s, lv, n, nd, pa, dr, pl, fu, ps, ar] = await Promise.all([
        supabase.from('locations').select('id,name,holds_stock,is_collection_point,distributable,visibility').is('archived_at', null).order('name'),
        supabase.from('categories').select('id,name,default_mode,default_unit,recheck_days,attribute_names').is('archived_at', null).order('name'),
        supabase.from('items').select('id,category_id,name,attributes,unit,mode_override,is_kit,minimum,piece_weight,piece_weight_unit,unit_value').is('archived_at', null).order('name'),
        supabase.from('stock_positions').select('*'),
        supabase.from('item_state').select('*'),
        supabase.from('item_levels').select('item_id,location_id,level,observed_at,source'),
        supabase.from('location_notes').select('item_id,location_id,note,area_id,observed_at'),
        supabase.from('needs').select('*').eq('status', 'open').order('created_at', { ascending: false }),
        supabase.from('parties').select('id,name,type,tags,external_ref').order('name'),
        supabase.from('drives').select('id,series_id,name,organizer_id,starts_on,ends_on,status,note,link').order('starts_on', { ascending: false, nullsFirst: true }),
        supabase.from('pledges').select('id,drive_id,party_id,description,quantity,unit,quantity_approximate,expected_on,status').eq('status', 'promised'),
        supabase.from('follow_ups').select('id,party_id,drive_id,due_on,body,status,origin').eq('status', 'open').order('due_on'),
        supabase.from('party_summary').select('party_id,last_gift_at,gifts,drives_organized,open_promises,next_follow_up,has_contact'),
        supabase.from('location_areas').select('id,location_id,name,x,y,w,h').is('archived_at', null).order('name'),
      ]);
      const failed = [l, c, i, p, s, lv, n, nd, pa, dr, pl, fu, ps, ar].find((r) => r.error);
      if (failed?.error) throw failed.error;
      const next: StockData = {
        locations: (l.data ?? []) as Location[],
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
        areas: (mapsOn ? ((ar.data ?? []) as LocationArea[]) : []).map((a) => ({ ...a, x: Number(a.x), y: Number(a.y), w: Number(a.w), h: Number(a.h) })),
      };
      // Keep every list that did not change exactly as it was, so a background check that finds nothing new
      // does not make every screen redraw (and lose its place).
      setData((prev) => {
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
    // Every minute while the page is open and in view, and when you come back to it
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 60000);
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [refresh]);

  const value = useMemo<StockCtx | null>(
    () =>
      data
        ? { org, data, refresh, go, params, canEditCatalog: org.role === 'admin' || org.role === 'staff', reloadOrg }
        : null,
    [org, data, refresh, go, params, reloadOrg],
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
