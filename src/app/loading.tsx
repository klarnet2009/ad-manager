/** Only the canvas, because nobody knows yet whether sign-in, the setup or the product comes on it. */
export default function RootLoading() {
  return <div aria-busy="true" className="h-dvh bg-[var(--color-bg-secondary)]" />;
}
