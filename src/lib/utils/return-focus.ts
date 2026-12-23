/** Longer than the exit of a dialog, which gives the focus back to an element that may be gone. */
const AFTER_DIALOG_MS = 250;

/** The row to go on from, then the search of the list, then the page itself. */
const ROW = '#main-content [role="grid"] tr[tabindex="0"]';
const SEARCH = '#main-content input[aria-keyshortcuts="/"]';
const PAGE = '#main-content';
/** There a field with the focus opens the keyboard over half of the screen. */
const isTouch = () => window.matchMedia?.('(pointer: coarse)').matches === true;

/** For the moment when what had the focus disappears: back to the list, unless the focus went somewhere by itself. */
export function returnFocusToList(): void {
  for (const delay of [0, AFTER_DIALOG_MS]) {
    setTimeout(() => {
      if (document.activeElement !== document.body) return;
      // Only the last time: until then a dialog may still give the focus back.
      for (const place of !delay ? [ROW] : isTouch() ? [ROW, PAGE] : [ROW, SEARCH, PAGE]) {
        document.querySelector<HTMLElement>(place)?.focus({ preventScroll: true });
        if (document.activeElement !== document.body) return;
      }
    }, delay);
  }
}
