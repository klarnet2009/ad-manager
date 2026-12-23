'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { writeUrl } from './urlState';

const SEARCH_DELAY_MS = 300;

/** The server refuses a longer search. */
export const SEARCH_MAX_LENGTH = 100;

/** Name of each filter in the address, with the values it can have, or null for any text such as a DN. */
export type FilterSpec = Record<string, readonly string[] | null>;

export type FilterValues<Spec extends FilterSpec> = {
  [Key in keyof Spec]?: Spec[Key] extends readonly (infer Value)[] ? Value : string;
};

export interface SortState {
  key: string;
  direction: 'asc' | 'desc';
}

export interface ListParamsOptions<Spec extends FilterSpec> {
  /** A constant outside the component. */
  filters?: Spec;
  /** Not written to the address. */
  defaultSort: SortState;
}

export interface ListParams<Spec extends FilterSpec> {
  /** For the field: every keystroke. */
  searchText: string;
  setSearchText: (text: string) => void;
  /** For the query: what is in the address, 300 ms after the last keystroke. */
  search: string;
  filters: FilterValues<Spec>;
  /** `undefined` takes the filter off. */
  setFilter: <Key extends keyof Spec & string>(key: Key, value: FilterValues<Spec>[Key] | undefined) => void;
  /** Takes the search and all filters off. The sort stays. */
  clear: () => void;
  /** Number of filters that are set, without the search. */
  filterCount: number;
  /** True with a search or a filter: "No users match" instead of "No users". */
  isFiltered: boolean;
  sort: SortState;
  setSort: (key: string, direction: SortState['direction']) => void;
  /** Search, filters and sort as one text, for `useSelection`. */
  key: string;
}

/**
 * Search, filters and sort of a list, kept in the address: Back, reload and a
 * shared link show the same list. Filters replace the history entry, so Back
 * leaves the list and does not walk through every keystroke.
 */
export function useListParams<const Spec extends FilterSpec = Record<never, null>>({
  filters: spec,
  defaultSort,
}: ListParamsOptions<Spec>): ListParams<Spec> {
  const params = useSearchParams();
  const search = params.get('search') ?? '';

  const [searchText, setText] = useState(search);
  const [seen, setSeen] = useState(search);
  // Searches written here that `useSearchParams` has not shown yet.
  const [written, setWritten] = useState<string[]>([]);
  if (search !== seen) {
    setSeen(search);
    const index = written.lastIndexOf(search);
    setWritten(written.slice(index + 1));
    // Not from this field: Back, a link, or "Clear filters".
    if (index < 0) setText(search);
  }

  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const setSearchText = useCallback((text: string) => {
    setText(text);
    clearTimeout(timer.current);
    const write = () => {
      const next = text.trim().slice(0, SEARCH_MAX_LENGTH);
      if (next === (new URLSearchParams(window.location.search).get('search') ?? '')) return;
      setWritten((before) => [...before, next]);
      writeUrl({ search: next });
    };
    if (text.trim()) timer.current = setTimeout(write, SEARCH_DELAY_MS);
    else write();
  }, []);

  const setFilter = useCallback<ListParams<Spec>['setFilter']>((key, value) => writeUrl({ [key]: value as string | undefined }), []);

  const clear = useCallback(() => {
    clearTimeout(timer.current);
    setText('');
    writeUrl({ search: undefined, ...Object.fromEntries(Object.keys(spec ?? {}).map((key) => [key, undefined])) });
  }, [spec]);

  const setSort = useCallback<ListParams<Spec>['setSort']>(
    (key, direction) => {
      const isDefault = key === defaultSort.key && direction === defaultSort.direction;
      writeUrl({ sort: isDefault ? undefined : key, dir: isDefault || direction === 'asc' ? undefined : direction });
    },
    [defaultSort.key, defaultSort.direction]
  );

  // One text for all values, so that `?id=` does not make new objects.
  const names = Object.keys(spec ?? {});
  const values = names.map((name) => {
    const value = params.get(name) ?? '';
    const allowed = spec?.[name];
    return !allowed || allowed.includes(value) ? value : '';
  });
  const sortKey = params.get('sort') ?? defaultSort.key;
  const direction = params.has('sort') ? (params.get('dir') === 'desc' ? 'desc' : 'asc') : defaultSort.direction;
  const key = JSON.stringify([search, values, sortKey, direction]);

  return useMemo(
    () => {
      const set = names.map((name, index) => [name, values[index]]).filter(([, value]) => value);
      return {
        searchText,
        setSearchText,
        search,
        filters: Object.fromEntries(set) as FilterValues<Spec>,
        setFilter,
        clear,
        filterCount: set.length,
        isFiltered: search !== '' || set.length > 0,
        sort: { key: sortKey, direction },
        setSort,
        key,
      };
    },
    // `key` stands for names, values and sort.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [searchText, setSearchText, setFilter, clear, setSort, key]
  );
}
