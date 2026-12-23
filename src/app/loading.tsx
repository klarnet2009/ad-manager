import EntryFrame from '@/components/layout/EntryFrame';

/** The empty frame of the shell: the page appears in it, and nothing moves. */
export default function RootLoading() {
  return (
    <div aria-busy="true">
      <EntryFrame />
    </div>
  );
}
