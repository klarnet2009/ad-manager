import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useListParams } from '@/hooks/useListParams';
import { useOpenObject } from '@/hooks/useOpenObject';

vi.mock('next/navigation', () => import('../helpers/navigation'));

const FILTERS = { status: ['disabled', 'locked'], ou: null } as const;
const SORT = { key: 'name', direction: 'asc' } as const;
const useList = () => useListParams({ filters: FILTERS, defaultSort: SORT });
const start = (query = '') => window.history.replaceState({}, '', `/dashboard/users${query}`);
const query = () => window.location.search;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  start();
});
afterEach(() => vi.useRealTimers());

describe('useListParams', () => {
  it('starts from the address and ignores a value that the filter does not have', () => {
    start('?search=ann&status=locked&ou=OU%3DA&sort=mail&dir=desc');
    const { result, rerender } = renderHook(useList);
    expect(result.current).toMatchObject({
      searchText: 'ann',
      search: 'ann',
      filters: { status: 'locked', ou: 'OU=A' },
      filterCount: 2,
      isFiltered: true,
      sort: { key: 'mail', direction: 'desc' },
    });
    act(() => start('?status=nonsense'));
    rerender();
    expect(result.current).toMatchObject({ filters: {}, filterCount: 0, isFiltered: false, sort: SORT, searchText: '' });
  });

  it('writes the search after a pause and adds no history entry', () => {
    const { result } = renderHook(useList);
    const entries = window.history.length;
    act(() => result.current.setSearchText('an'));
    act(() => result.current.setSearchText('ann '));
    expect(result.current).toMatchObject({ searchText: 'ann ', search: '' });
    act(() => vi.advanceTimersByTime(300));
    expect(query()).toBe('?search=ann');
    // The space stays in the field, or the next word could not be typed.
    expect(result.current).toMatchObject({ searchText: 'ann ', search: 'ann' });
    act(() => result.current.setSearchText(''));
    expect(query()).toBe('');
    expect(window.history.length).toBe(entries);
  });

  it('keeps two changes that come together, and other parameters', () => {
    start('?id=a.ann');
    const { result } = renderHook(useList);
    act(() => {
      result.current.setFilter('status', 'disabled');
      result.current.setSort('mail', 'desc');
    });
    expect(query()).toBe('?id=a.ann&status=disabled&sort=mail&dir=desc');
    act(() => {
      result.current.setFilter('status', undefined);
      result.current.setSort('name', 'asc');
    });
    expect(query()).toBe('?id=a.ann');
  });

  it('empties the field when a link takes the search off', () => {
    start('?search=ann');
    const { result } = renderHook(useList);
    act(() => start());
    expect(result.current.searchText).toBe('');
  });

  it('clears search and filters, also a search that is not written yet', () => {
    start('?status=disabled&sort=mail');
    const { result } = renderHook(useList);
    act(() => result.current.setSearchText('ann'));
    act(() => result.current.clear());
    act(() => vi.advanceTimersByTime(1000));
    expect(query()).toBe('?sort=mail');
    expect(result.current.searchText).toBe('');
  });

  it('writes nothing after the page is left', () => {
    const { result, unmount } = renderHook(useList);
    act(() => result.current.setSearchText('ann'));
    unmount();
    vi.advanceTimersByTime(1000);
    expect(query()).toBe('');
  });

  it('gives the same objects while only the open object changes', () => {
    const { result } = renderHook(useList);
    const before = result.current;
    act(() => start('?id=a.ann'));
    expect(result.current).toBe(before);
  });
});

describe('useOpenObject', () => {
  it('adds one step for Back, however many objects were shown', async () => {
    start('?search=a');
    const { result } = renderHook(() => useOpenObject());
    const entries = window.history.length;
    act(() => result.current.open('a.ann'));
    act(() => result.current.open('b.ben'));
    expect(result.current.id).toBe('b.ben');
    expect(window.history.length).toBe(entries + 1);
    act(() => result.current.close());
    await waitFor(() => expect(result.current.id).toBeNull());
    expect(query()).toBe('?search=a');
  });

  it('goes back once when it is closed twice, and again for the next object', async () => {
    const { result } = renderHook(() => useOpenObject());
    const back = vi.spyOn(window.history, 'back');
    for (const id of ['a.ann', 'b.ben']) {
      act(() => result.current.open(id));
      act(() => {
        result.current.close();
        result.current.close();
      });
      await waitFor(() => expect(result.current.id).toBeNull());
    }
    expect(back).toHaveBeenCalledTimes(2);
    back.mockRestore();
  });

  it('stays on the page when a shared link is closed', () => {
    start('?id=a.ann');
    const { result } = renderHook(() => useOpenObject());
    const back = vi.spyOn(window.history, 'back');
    act(() => result.current.close());
    expect(result.current.id).toBeNull();
    expect(back).not.toHaveBeenCalled();
    back.mockRestore();
  });

  it('keeps a filter that was changed while an object was open', () => {
    const { result } = renderHook(() => ({ list: useList(), object: useOpenObject() }));
    act(() => result.current.object.open('a.ann'));
    act(() => result.current.list.setFilter('status', 'disabled'));
    act(() => result.current.object.close());
    expect(query()).toBe('?status=disabled');
  });
});
