// Small CSV reader/writer. Handles quotes, escaped quotes, commas inside cells,
// CRLF, a leading byte-order mark, and comma, semicolon or tab separators.

export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = [',', ';', '\t'].reduce((best, d) =>
    firstLine.split(d).length > firstLine.split(best).length ? d : best,
  );
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      rows.push(row);
      row = [];
    } else cell += ch;
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

const aliases: Record<string, string[]> = {
  category: ['category', 'categories', 'type'],
  name: ['name', 'item', 'item name', 'product'],
  variant: ['variant', 'brand', 'size', 'brand/size', 'details'],
  unit: ['unit', 'units', 'counted in'],
  minimum: ['minimum', 'min', 'keep at least', 'par'],
  location: ['location', 'place', 'where', 'storage'],
  quantity: ['quantity', 'qty', 'count', 'on hand', 'amount'],
  program: ['program', 'programme', 'program name'],
};

export interface ImportRow {
  category: string;
  name: string;
  variant: string;
  unit: string;
  minimum: string;
  location: string;
  quantity: string;
  // Optional: the program the item belongs to, by name (it has to exist already)
  program: string;
}

export function toImportRows(table: string[][]): { rows: ImportRow[]; missing: string[] } {
  const header = (table[0] ?? []).map((h) => h.trim().toLowerCase());
  const col = (key: string) => header.findIndex((h) => aliases[key].includes(h));
  const idx = Object.fromEntries(Object.keys(aliases).map((k) => [k, col(k)]));
  const missing = ['category', 'name'].filter((k) => idx[k] < 0).map((k) => aliases[k][0]);
  const get = (r: string[], k: string) => (idx[k] >= 0 ? (r[idx[k]] ?? '').trim() : '');
  const rows = table.slice(1).map((r) => ({
    category: get(r, 'category'),
    name: get(r, 'name'),
    variant: get(r, 'variant'),
    unit: get(r, 'unit'),
    minimum: get(r, 'minimum'),
    location: get(r, 'location'),
    quantity: get(r, 'quantity'),
    program: get(r, 'program'),
  }));
  return { rows, missing };
}

// Spreadsheet programs run cells that start with = + @ as formulas; neutralise them.
function safe(cell: string): string {
  return /^[=+@\t\r]/.test(cell) || /^-[^0-9.]/.test(cell) ? `'${cell}` : cell;
}

export function toCsv(rows: (string | number | null | undefined)[][]): string {
  return rows
    .map((r) =>
      r
        .map((c) => {
          const text = c === null || c === undefined ? '' : typeof c === 'number' ? String(c) : safe(c);
          return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
        })
        .join(','),
    )
    .join('\r\n');
}

export function download(filename: string, csv: string) {
  const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
