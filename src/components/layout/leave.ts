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

/** Dispatched on window when the server knows no session any more. An editor with unsaved changes calls `preventDefault()` and says so itself. */
export const SESSION_ENDED_EVENT = 'app:session-expired';

/** Ask before the page goes to the sign-in, because typed text would be lost on the way. */
export const mayGoToSignIn = (): boolean => window.dispatchEvent(new Event(SESSION_ENDED_EVENT, { cancelable: true }));

export function mayLeave(proceed: () => void): boolean {
  return window.dispatchEvent(new CustomEvent<LeaveDetail>(LEAVE_EVENT, { cancelable: true, detail: { proceed } }));
}
