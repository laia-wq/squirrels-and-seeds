export type RangeKey = 'today' | 'week' | 'month' | 'year' | 'custom' | 'all';

// Start of a named period in local time (weeks start on Monday). "custom" and "all" have no
// fixed start, so they return null and the caller decides.
export function rangeStart(range: RangeKey): Date | null {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  if (range === 'week') d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  else if (range === 'month') d.setDate(1);
  else if (range === 'year') d.setMonth(0, 1);
  else if (range !== 'today') return null;
  return d;
}

export const rangeLabels: Record<RangeKey, string> = {
  today: 'Today',
  week: 'This week',
  month: 'This month',
  year: 'This year',
  custom: 'Pick dates',
  all: 'Everything, from the start',
};
