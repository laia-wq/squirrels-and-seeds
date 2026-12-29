export type Mode = 'not_tracked' | 'location_only' | 'approximate' | 'exact';

export interface Location {
  id: string;
  name: string;
  holds_stock: boolean;
  is_collection_point: boolean;
  distributable: boolean;
  visibility: 'all' | 'restricted';
  // The place has a picture of its own (the picture itself is loaded only when it is shown)
  has_map?: boolean;
}

export interface Category {
  id: string;
  name: string;
  default_mode: Mode;
  default_unit: string | null;
  recheck_days: number | null;
  // The details this category cares about, such as brand, size or type
  attribute_names: string[];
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
  // For items counted by weight: how much one piece weighs, so give-outs can be entered in pieces.
  piece_weight: number | null;
  piece_weight_unit: string | null;
  // What one is worth in CAD, set once when the item is added (staff only use it)
  unit_value?: number | null;
  // The program this item belongs to; none means the whole organization
  program_id?: string | null;
  // Long-term stock (frozen food, shelf-stable goods) sits for a while; everyday stock comes in and goes out all the time
  stock_kind?: 'everyday' | 'longterm';
}

// A program run from the same places. Its stock and drives stay separate from the others.
export interface Program {
  id: string;
  name: string;
  note: string | null;
}

// A received batch with a best-before date, and when it was frozen if it was
export interface Batch {
  line_id: string;
  item_id: string;
  location_id: string | null;
  quantity: number;
  unit: string | null;
  expires_on: string;
  frozen_on: string | null;
  received_at: string;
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
  // Something was received or given out with no number since the last count.
  unknown_amount: boolean;
}

export interface ItemLevel {
  item_id: string;
  location_id: string;
  level: Level;
  observed_at: string;
  source: string | null;
}

// A spot inside a place: a shelf, a table, a bin. A spot can be inside another spot, and any spot can have a picture.
export interface LocationArea {
  id: string;
  location_id: string;
  // The spot it is inside; null when it is directly inside the place
  parent_id: string | null;
  name: string;
  // It has a picture of its own (the picture is loaded only when it is shown)
  has_image: boolean;
  // Older maps mark a spot as a box on the place's picture, as percentages of its width and height. New spots have none.
  x: number | null;
  y: number | null;
  w: number | null;
  h: number | null;
}

export interface LocationNote {
  item_id: string;
  location_id: string;
  note: string;
  area_id: string | null;
  // Show the picture from the map (the spot's, or the place's) with this item
  show_picture?: boolean;
  observed_at: string;
}

// An item has its own picture at a place (the picture is loaded only when it is shown)
export interface ItemPhoto {
  item_id: string;
  location_id: string;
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

export interface Party {
  id: string;
  name: string;
  type: 'donor' | 'organizer' | 'partner';
  tags: string[];
  external_ref: string | null;
}

export interface PartySummary {
  party_id: string;
  last_gift_at: string | null;
  gifts: number;
  drives_organized: number;
  open_promises: number;
  next_follow_up: string | null;
  has_contact: boolean;
}

export interface Drive {
  id: string;
  series_id: string;
  name: string;
  organizer_id: string | null;
  starts_on: string | null;
  ends_on: string | null;
  status: 'planned' | 'open' | 'closed';
  note: string | null;
  // Where people can donate or sign up
  link: string | null;
  // The program this drive is for; none means the whole organization
  program_id?: string | null;
}

export interface Pledge {
  id: string;
  drive_id: string | null;
  party_id: string;
  description: string;
  quantity: number | null;
  unit: string | null;
  quantity_approximate: boolean;
  expected_on: string | null;
  status: 'promised' | 'fulfilled' | 'cancelled';
}

export interface FollowUp {
  id: string;
  party_id: string | null;
  drive_id: string | null;
  due_on: string;
  body: string;
  status: 'open' | 'done' | 'dismissed';
  origin: 'manual' | 'suggested';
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
  helper_name?: string | null;
  transaction_lines: TxnLine[];
}
