/** Longer than the exit of a dialog, which gives the focus back to an element that may be gone. */
const AFTER_DIALOG_MS = 250;

/** For the moment when what had the focus disappears: back to the list, unless the focus went somewhere by itself. */
export function returnFocusToList(): void {
  for (const delay of [0, AFTER_DIALOG_MS]) {
    setTimeout(() => {
      if (document.activeElement !== document.body) return;
      document.querySelector<HTMLElement>('#main-content [role="grid"] tr[tabindex="0"]')?.focus({ preventScroll: true });
    }, delay);
  }
}
