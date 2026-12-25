import { expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useSelectedRows, useSelection } from '@/hooks/useSelection';

type Row = { id: string; title: string };
const NONE: Row[] = [];
const [ann, ben, cid] = ['ann', 'ben', 'cid'].map((id) => ({ id, title: 'Old' }));

function select(initialProps: { rows: Row[]; hasMore: boolean; fetched: Row[] }, ids: string[]) {
  const hook = renderHook(
    ({ rows, hasMore, fetched }) => {
      const selection = useSelection();
      return { selection, selected: useSelectedRows(selection, { rows, hasMore }, fetched) };
    },
    { initialProps }
  );
  act(() => hook.result.current.selection.set(ids));
  return hook;
}

it('leaves out a row that is not in the list any more, also when there is more to load', () => {
  const { result, rerender } = select({ rows: [ann, ben], hasMore: true, fetched: NONE }, ['ann', 'ben']);
  expect(result.current.selected).toEqual([ann, ben]);

  const newer = { id: 'ann', title: 'New' };
  // Ben may not match the filter now, and Delete must not reach him.
  rerender({ rows: [newer], hasMore: true, fetched: NONE });
  expect(result.current.selected).toEqual([newer]);
});

it('keeps what "Select all" has read until the list shows that it is gone', () => {
  const all = [ann, ben, cid];
  const { result, rerender } = select({ rows: [ann, ben], hasMore: true, fetched: all }, ['ann', 'ben', 'cid']);
  expect(result.current.selected).toEqual(all);
  // Ben was in the list. Cid is not loaded yet.
  rerender({ rows: [ann], hasMore: true, fetched: all });
  expect(result.current.selected).toEqual([ann, cid]);
  // Everything is loaded, and Cid is not there.
  rerender({ rows: [ann], hasMore: false, fetched: all });
  expect(result.current.selected).toEqual([ann]);
});
