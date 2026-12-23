/**
 * Asks whoever holds unsaved changes before something takes them away: a link,
 * a search result, signing out.
 *
 * Dispatches a cancelable `app:leave` event on window with `detail.proceed`.
 * An editor with unsaved changes calls `preventDefault()`, asks in its footer,
 * and calls `proceed()` after Discard or a finished save.
 *
 *   if (mayLeave(go)) go();                              // anything
 *   onClick={(e) => { if (!mayLeave(go)) e.preventDefault(); }}   // a link
 */
export const LEAVE_EVENT = 'app:leave';
export interface LeaveDetail {
  proceed: () => void;
}

export function mayLeave(proceed: () => void): boolean {
  return window.dispatchEvent(new CustomEvent<LeaveDetail>(LEAVE_EVENT, { cancelable: true, detail: { proceed } }));
}
