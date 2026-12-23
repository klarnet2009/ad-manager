/** Where this administrator created the last object of a kind, in this browser. */
const key = (kind: 'user' | 'group') => `ad-manager-new-${kind}-ou`;

export function lastOu(kind: 'user' | 'group'): string {
  try {
    return localStorage.getItem(key(kind)) ?? '';
  } catch {
    return '';
  }
}

export function rememberOu(kind: 'user' | 'group', dn: string): void {
  try {
    localStorage.setItem(key(kind), dn);
  } catch {
    /* The place is not remembered then. */
  }
}
