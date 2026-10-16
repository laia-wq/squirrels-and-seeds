export type Mode = 'not_tracked' | 'location_only' | 'approximate' | 'exact';

export interface Location {
  id: string;
  name: string;
  holds_stock: boolean;
  distributable: boolean;
  visibility: 'all' | 'restricted';
}

export interface Category {
  id: string;
  name: string;
  default_mode: Mode;
  default_unit: string | null;
  recheck_days: number | null;
}

export interface Item {
  id: string;
  category_id: string;
  name: string;
  attributes: Record<string, string>;
  unit: string;
  mode_override: Mode | null;
  is_kit: boolean;
  minimum: number | null;
}

export type PositionStatus = 'not_verified' | 'recount_needed' | 'stale' | 'fresh';

export interface Position {
  organization_id: string;
  item_id: string;
  location_id: string;
  unit: string;
  balance: number;
  movement_count: number;
  last_movement_at: string | null;
  counted_at: string | null;
  counted_quantity: number | null;
  recheck_days: number;
  status: PositionStatus;
}

export type Level = 'unknown' | 'out' | 'low' | 'okay' | 'plenty';
export type ItemStateName = 'short' | 'check' | 'ok' | 'unknown' | 'untracked';

export interface ItemState {
  organization_id: string;
  item_id: string;
  category_id: string;
  name: string;
  unit: string;
  mode: Mode;
  minimum: number | null;
  target: number | null;
  recheck_days: number;
  exact_total: number | null;
  lowest_level: Exclude<Level, 'unknown'> | null;
  last_observed_at: string | null;
  state: ItemStateName;
  shortfall: number | null;
}

export interface ItemLevel {
  item_id: string;
  location_id: string;
  level: Level;
  observed_at: string;
  source: string | null;
}

export interface LocationNote {
  item_id: string;
  location_id: string;
  note: string;
  observed_at: string;
}

export interface Need {
  id: string;
  item_id: string | null;
  category_id: string | null;
  location_id: string | null;
  title: string | null;
  urgency: 'low' | 'normal' | 'urgent';
  quantity: number | null;
  unit: string | null;
  origin: 'manual' | 'suggested';
  shareable: boolean;
  status: 'open' | 'resolved' | 'dismissed';
  note: string | null;
  created_at: string;
}

export interface TxnLine {
  item_id: string | null;
  description: string | null;
  quantity: number | null;
  unit: string | null;
  effect: string;
  from_location_id: string | null;
  to_location_id: string | null;
  override_reason: string | null;
  expected_quantity: number | null;
}

export interface Txn {
  id: string;
  kind: 'receive' | 'give' | 'move' | 'count' | 'correct' | 'assemble';
  created_at: string;
  created_by: string | null;
  reference: string | null;
  note: string | null;
  reverses_id: string | null;
  transaction_lines: TxnLine[];
}
