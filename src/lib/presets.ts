import type { Capability } from './org';
import type { Mode } from './types';

// Onboarding asks what an organization wants to do and turns the answers into a starting
// configuration. Everything here can be changed later in Settings.

export interface Goal {
  id: string;
  label: string;
  help: string;
  capabilities: Capability[];
  available: boolean;
}

export const goals: Goal[] = [
  { id: 'count', label: 'Track what supplies we have', help: 'Exact counts for the things you want to be sure of.', capabilities: ['stock'], available: true },
  { id: 'give', label: 'Give supplies out', help: 'A quick screen for handing items out.', capabilities: ['stock', 'giveout'], available: true },
  { id: 'find', label: 'Find supplies across places', help: 'Where things are kept, and roughly how much.', capabilities: ['stock'], available: true },
  { id: 'needs', label: 'Manage changing supply needs', help: 'A list of what is running low or wanted.', capabilities: ['needs'], available: true },
  { id: 'record', label: 'Record donations without tracking stock', help: 'Keep a history of what came in, nothing more.', capabilities: ['stock'], available: true },
  { id: 'drives', label: 'Organize donation drives', help: 'Pledges, drop-off points and progress.', capabilities: ['drives'], available: true },
  { id: 'donors', label: 'Keep track of recurring donors and partners', help: 'Who helped before, and reminders.', capabilities: ['supporters'], available: true },
];

export interface Template {
  id: string;
  name: string;
  unit: string;
  attributes: string[];
}

export const templates: Template[] = [
  { id: 'food', name: 'Food', unit: 'items', attributes: ['brand', 'type'] },
  { id: 'clothing', name: 'Clothing', unit: 'pieces', attributes: ['size'] },
  { id: 'household', name: 'Household goods', unit: 'items', attributes: [] },
  { id: 'hygiene', name: 'Hygiene supplies', unit: 'packs', attributes: ['brand'] },
  { id: 'baby', name: 'Baby supplies', unit: 'packages', attributes: ['brand', 'size'] },
  { id: 'diapers', name: 'Diapers', unit: 'packages', attributes: ['brand', 'size'] },
  { id: 'formula', name: 'Formula', unit: 'cans', attributes: ['brand', 'type', 'stage'] },
  { id: 'animal', name: 'Animal care', unit: 'items', attributes: ['type'] },
  { id: 'meals', name: 'Prepared meals', unit: 'portions', attributes: ['type'] },
];

// The default way to track a category depends on what the organization said it wants.
export function defaultModeFor(selected: string[]): Mode {
  if (selected.includes('count') || selected.includes('give')) return 'exact';
  if (selected.includes('find')) return 'approximate';
  if (selected.includes('record')) return 'not_tracked';
  return 'exact';
}

export function capabilitiesFor(selected: string[]): Capability[] {
  const caps = new Set<Capability>();
  for (const g of goals) if (g.available && selected.includes(g.id)) g.capabilities.forEach((c) => caps.add(c));
  if (caps.size === 0) caps.add('stock');
  return [...caps];
}

export function homeCardsFor(selected: string[]): string[] {
  const cards = ['actions', 'attention', 'activity'];
  if (selected.includes('needs')) cards.splice(2, 0, 'needs');
  return cards;
}
