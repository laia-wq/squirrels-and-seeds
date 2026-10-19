// "Who is helping today?" for shared tablets. The name is a label added to the history of
// entries made on this tablet. It is not a login and proves nothing about identity.

const KEY = 'ss:helper';
const RECENT = 'ss:helpers';

let current = '';
try {
  current = localStorage.getItem(KEY) ?? '';
} catch {
  /* storage may be blocked; the name then lasts only until the page reloads */
}

export const getHelperName = () => current;

export function setHelperName(name: string) {
  current = name.trim().slice(0, 60);
  try {
    localStorage.setItem(KEY, current);
    if (current) {
      const recent = [current, ...getRecentHelpers().filter((n) => n !== current)].slice(0, 8);
      localStorage.setItem(RECENT, JSON.stringify(recent));
    }
  } catch {
    /* see above */
  }
}

export function getRecentHelpers(): string[] {
  try {
    return JSON.parse(localStorage.getItem(RECENT) ?? '[]') as string[];
  } catch {
    return [];
  }
}

// Base64 of the UTF-8 bytes, so any name survives an HTTP header.
export function helperHeaderValue(): string | null {
  if (!current) return null;
  const bytes = new TextEncoder().encode(current);
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin);
}
