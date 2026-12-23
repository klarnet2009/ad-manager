/**
 * An address may name an action (`?id=jane&action=unlock`), but anybody can write
 * an address. Only an action that was chosen in this window just before may run;
 * for any other address the page opens the object and does nothing.
 */
let allowed: string | null = null;

const key = (id: string, action: string) => `${action} ${id.toLowerCase()}`;

export function allowAddressAction(id: string, action: string): void {
  allowed = key(id, action);
}

/** True once for the action that was allowed last. */
export function takeAddressAction(id: string | null, action: string): boolean {
  const isAllowed = id !== null && allowed === key(id, action);
  allowed = null;
  return isAllowed;
}
