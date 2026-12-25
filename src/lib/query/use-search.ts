'use client';

import { useEffect, useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import type { ComputerRow, GroupRow, ListPage, NamedObject, Raw, UserRow } from '@/lib/types/dto';
import { toNamedObject } from '@/lib/types/dto';
import { api, type ApiError } from './api';
import { queryKeys } from './keys';
import { fetchComputers } from './use-computers';
import { fetchGroups } from './use-groups';
import type { PageRequest } from './use-objects';
import { fetchUsers } from './use-users';

export type DirectoryKind = 'user' | 'group' | 'computer';

export type DirectoryHit =
  | { kind: 'user'; id: string; name: string; row: UserRow }
  | { kind: 'group'; id: string; name: string; row: GroupRow }
  | { kind: 'computer'; id: string; name: string; row: ComputerRow };

const FETCH: Record<DirectoryKind, (params: { search: string }, request: PageRequest) => Promise<ListPage<DirectoryHit['row']>>> = {
  user: fetchUsers,
  group: fetchGroups,
  computer: fetchComputers,
};

export const SEARCH_MIN_LENGTH = 2;
const SEARCH_DELAY_MS = 200;

export interface DirectorySearch {
  /** In the order of `kinds`. While `isSearching`, they may still answer the former text. */
  hits: DirectoryHit[];
  /** Kinds of which the directory has more than `hits` holds. */
  more: DirectoryKind[];
  /** Do not act on Enter while this is true. */
  isSearching: boolean;
  /** The text is too short to search for. */
  isIdle: boolean;
  /** Kinds whose search failed. Say so: an empty list is not an answer then. */
  failed: DirectoryKind[];
  error: ApiError | null;
  retry: () => void;
}

const ALL_KINDS: readonly DirectoryKind[] = ['user', 'group', 'computer'];

/** Finds people, groups and computers by any part of a name, for every picker and for Ctrl K. */
export function useDirectorySearch(
  text: string,
  { kinds = ALL_KINDS, limit = 10 }: { kinds?: readonly DirectoryKind[]; limit?: number } = {}
): DirectorySearch {
  const wanted = text.trim().slice(0, 100);
  const [term, setTerm] = useState(wanted);
  useEffect(() => {
    const timer = setTimeout(() => setTerm(wanted), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [wanted]);

  const isIdle = wanted.length < SEARCH_MIN_LENGTH;
  return useQueries({
    queries: kinds.map((kind) => ({
      queryKey: queryKeys.search(kind, term, limit),
      queryFn: async ({ signal }: { signal: AbortSignal }): Promise<{ hits: DirectoryHit[]; hasMore: boolean }> => {
        const { items, total } = await FETCH[kind]({ search: term }, { pageSize: limit, signal });
        return { hits: items.map((row) => ({ kind, id: row.id, name: row.name, row }) as DirectoryHit), hasMore: total > items.length };
      },
      enabled: !isIdle && term.length >= SEARCH_MIN_LENGTH,
      placeholderData: (former: { hits: DirectoryHit[]; hasMore: boolean } | undefined) => former,
    })),
    combine: (results) => ({
      hits: isIdle ? [] : results.flatMap((result) => result.data?.hits ?? []),
      more: isIdle ? [] : kinds.filter((_, index) => results[index]?.data?.hasMore),
      isSearching: !isIdle && (term !== wanted || results.some((result) => result.isFetching)),
      isIdle,
      failed: kinds.filter((_, index) => results[index]?.isError),
      error: results.find((result) => result.error)?.error ?? null,
      retry: () => results.forEach((result) => result.isError && void result.refetch()),
    }),
  });
}

/** The server resolves this many DNs in one request. */
const NAMES_LIMIT = 200;

const resolveNames = async (dns: string[], signal?: AbortSignal): Promise<NamedObject[]> =>
  (await api<{ items: Raw[] }>('/api/users/resolve', { method: 'POST', json: { dns }, signal, timeoutMs: 20_000 })).items.map(toNamedObject);

/** All names at once, for an export. A DN that could not be found is missing in the answer. */
export async function fetchDirectoryNames(dns: string[]): Promise<NamedObject[]> {
  const found: NamedObject[] = [];
  for (let start = 0; start < dns.length; start += NAMES_LIMIT) {
    found.push(...(await resolveNames(dns.slice(start, start + NAMES_LIMIT))));
  }
  return found;
}

/**
 * Names for DNs, such as the members of a group. The map has lower-case DNs as
 * keys and grows while a long list loads. A DN that is missing afterwards
 * could not be found: show its common name. With `isError` nobody knows.
 */
export function useDirectoryNames(dns: string[]): { names: Map<string, NamedObject>; isLoading: boolean; isError: boolean; retry: () => void } {
  const parts = Array.from({ length: Math.ceil(dns.length / NAMES_LIMIT) }, (_, index) =>
    dns.slice(index * NAMES_LIMIT, (index + 1) * NAMES_LIMIT)
  );
  return useQueries({
    queries: parts.map((part) => ({
      queryKey: queryKeys.names(part),
      queryFn: ({ signal }: { signal: AbortSignal }) => resolveNames(part, signal),
      // After one DN more or less, the other names stay on screen.
      placeholderData: (former: NamedObject[] | undefined) => former,
    })),
    combine: (results) => ({
      names: new Map(results.flatMap((result) => result.data ?? []).map((item) => [item.dn.toLowerCase(), item])),
      isLoading: results.some((result) => result.isLoading || result.isPlaceholderData),
      isError: results.some((result) => result.isError),
      retry: () => results.forEach((result) => result.isError && void result.refetch()),
    }),
  });
}
