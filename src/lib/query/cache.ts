/**
 * What happens to the cache after a change in the directory: the changed rows
 * are corrected at once, then everything that is on screen is read again.
 */

import { useMutation, useQueryClient, type InfiniteData, type QueryClient, type QueryKey } from '@tanstack/react-query';
import type { ListPage } from '@/lib/types/dto';
import type { ApiError } from './api';
import { queryKeys, type ListKind } from './keys';

type Row = { id: string; dn: string };
type ObjectKind = Exclude<ListKind, 'passwords'>;

/** Lists that show objects of this kind. */
const LISTS: Record<ObjectKind, readonly QueryKey[]> = {
  users: [queryKeys.users.lists, queryKeys.passwords.lists],
  groups: [queryKeys.groups.lists],
  computers: [queryKeys.computers.lists],
};

const has = (dns: string[]) => {
  const wanted = new Set(dns.map((dn) => dn.toLowerCase()));
  return (row: Row) => wanted.has(row.dn.toLowerCase());
};

/** The named fields that are set. A field that was not sent must not empty the row. */
export function pickSet<T extends object, K extends keyof T>(source: T, keys: readonly K[]): Partial<Pick<T, K>> {
  return Object.fromEntries(keys.filter((key) => source[key] !== undefined).map((key) => [key, source[key]])) as Partial<Pick<T, K>>;
}

/** Changes objects in every cached list and detail, after the server has confirmed it. */
export function patchRows<R extends Row>(client: QueryClient, kind: ObjectKind, dns: string[], change: (row: R) => R): void {
  const matches = has(dns);
  for (const queryKey of LISTS[kind]) {
    client.setQueriesData<InfiniteData<ListPage<R>>>({ queryKey }, (data) =>
      data && {
        ...data,
        pages: data.pages.map((page) =>
          page.items.some(matches) ? { ...page, items: page.items.map((row) => (matches(row) ? change(row) : row)) } : page
        ),
      }
    );
  }
  client.setQueriesData<R>({ queryKey: queryKeys[kind].details }, (row) => (row && matches(row) ? change(row) : row));
}

/** Takes deleted objects out of every cached list, and stops reading them on their own. */
export function dropRows(client: QueryClient, kind: ObjectKind, dns: string[]): void {
  const matches = has(dns);
  for (const queryKey of LISTS[kind]) {
    client.setQueriesData<InfiniteData<ListPage<Row>>>({ queryKey }, (data) => {
      if (!data) return data;
      const dropped = data.pages.flatMap((page) => page.items).filter(matches).length;
      return dropped === 0
        ? data
        : {
            ...data,
            pages: data.pages.map((page) => ({
              ...page,
              total: page.total - dropped,
              items: page.items.filter((row) => !matches(row)),
            })),
          };
    });
  }
  client.removeQueries({
    queryKey: queryKeys[kind].details,
    predicate: ({ state }) => !!state.data && matches(state.data as Row),
  });
}

/** The row of an object that some list already shows. Compare by DN or logon name with `matchesId`. */
export function findCachedRow<R extends Row>(client: QueryClient, kind: ObjectKind, matches: (row: R) => boolean): R | undefined {
  for (const queryKey of LISTS[kind]) {
    for (const [, data] of client.getQueriesData<InfiniteData<ListPage<R>>>({ queryKey })) {
      const row = data?.pages.flatMap((page) => page.items).find(matches);
      if (row) return row;
    }
  }
  return undefined;
}

/** Marks everything from the directory and the audit log as old. What is on screen is read again now. */
export function refreshDirectory(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: queryKeys.directory });
  void client.invalidateQueries({ queryKey: queryKeys.audit.all });
}

/** The link of a policy to an OU, for `about` of a message. */
export const linkName = (gpoId: string, targetDN: string) => `${gpoId} ${targetDN}`;

/** For the messages on screen (Toast.tsx): names what was changed, as DNs or as `linkName` for the link of a policy. */
function announceChange(variables: unknown, result: unknown): void {
  const { dn, dns, id, targetDN } = (variables ?? {}) as { dn?: string; dns?: string[]; id?: string; targetDN?: string };
  const { done } = (result ?? {}) as { done?: string[] };
  const names = [dn, ...(done ?? dns ?? []), id && targetDN && linkName(id, targetDN)].filter(Boolean);
  window.dispatchEvent(new CustomEvent('app:directory-changed', { detail: names }));
}

/**
 * A change in the directory. `mutateAsync` resolves when the server has
 * confirmed the change, not when all lists are read again, so the message and
 * the changed row appear together.
 */
export function useDirectoryMutation<Variables, Result>(
  mutationFn: (variables: Variables) => Promise<Result>,
  applyToCache?: (client: QueryClient, variables: Variables, result: Result) => void
) {
  const client = useQueryClient();
  return useMutation<Result, ApiError, Variables>({
    mutationFn,
    onSuccess: (result, variables) => {
      applyToCache?.(client, variables, result);
      announceChange(variables, result);
    },
    // Also after a failure: a write without an answer may have been made, and a refused one often means old data.
    onSettled: () => refreshDirectory(client),
  });
}
