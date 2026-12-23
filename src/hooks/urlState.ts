/** Marks a history entry that `useOpenObject` added, so that closing can go back over it. */
const OPENED_HERE = 'adManagerOpened';

export const wasOpenedHere = (): boolean => window.history.state?.[OPENED_HERE] === true;

/**
 * Changes parameters of the current address without a request to the server;
 * Next.js passes the change on to `useSearchParams`. It starts from the address
 * itself, because `useSearchParams` lags behind when two changes come together.
 */
export function writeUrl(
  changes: Record<string, string | undefined>,
  { push = false, openedHere = false }: { push?: boolean; openedHere?: boolean } = {}
): void {
  const params = new URLSearchParams(window.location.search);
  for (const [key, value] of Object.entries(changes)) {
    if (value) params.set(key, value);
    else params.delete(key);
  }
  const query = params.toString();
  if (query === window.location.search.slice(1)) return;
  // A new object, never `history.state`: Next.js takes an entry with its own marks for one of its own.
  const state = openedHere ? { [OPENED_HERE]: true } : {};
  window.history[push ? 'pushState' : 'replaceState'](state, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
}
