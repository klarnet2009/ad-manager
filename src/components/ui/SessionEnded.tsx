/** Instead of the error of a save, while an editor keeps its changes after the session has ended. */
export default function SessionEnded() {
  return (
    <>
      Your session ended.{' '}
      <a href="/login" target="_blank" className="inline-link font-medium underline">
        Sign in in a new tab
      </a>
      , then save again.
    </>
  );
}
