/**
 * The two live regions of the application. Toasts write into them; keep them
 * mounted from the start, because a region that appears together with its text
 * is not announced.
 */
export function GlobalARIALiveRegions() {
  return (
    <>
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only" id="aria-live-polite" />
      <div role="alert" aria-live="assertive" aria-atomic="true" className="sr-only" id="aria-live-assertive" />
    </>
  );
}
