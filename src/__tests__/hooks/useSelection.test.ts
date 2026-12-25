import { expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useSelectedRows, useSelection } from '@/hooks/useSelection';

const NONE: { id: string; title: string }[] = [];

it('keeps a selected row that the list, read again, has not loaded any more', () => {
  const [ann, ben] = [{ id: 'ann', title: 'Old' }, { id: 'ben', title: '' }];
  const { result, rerender } = renderHook(
    ({ rows, hasMore }) => {
      const selection = useSelection();
      return { selection, selected: useSelectedRows(selection, { rows, hasMore }, NONE) };
    },
    { initialProps: { rows: [ann, ben], hasMore: true } }
  );
  act(() => result.current.selection.set(['ann', 'ben']));
  expect(result.current.selected).toEqual([ann, ben]);

  const newer = { id: 'ann', title: 'New' };
  rerender({ rows: [newer], hasMore: true });
  expect(result.current.selected).toEqual([newer, ben]);
  // With everything loaded, Ben has left the list.
  rerender({ rows: [newer], hasMore: false });
  expect(result.current.selected).toEqual([newer]);
});
