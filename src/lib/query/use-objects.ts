/**
 * What users, groups and computers share: one paged read for lists, export and
 * "Select all", and one read of a single object.
 */

import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { matchesId, type ListPage, type Raw } from '@/lib/types/dto';
import { api, objectUrl, type ApiError } from './api';
import { findCachedRow } from './cache';
import { queryKeys } from './keys';

export interface PageRequest {
  page?: number;
  pageSize?: number;
  signal?: AbortSignal;
}

/** Reads one page of a list and gives its rows their final shape. */
export async function fetchPage<Row>(
  url: string,
  toRow: (raw: Raw) => Row,
  params: object,
  { page = 1, pageSize = 100, signal }: PageRequest = {}
): Promise<ListPage<Row>> {
  const answer = await api<ListPage<Raw>>(url, { params: { ...params, page, pageSize }, signal });
  return { ...answer, items: answer.items.map(toRow) };
}

/** The first answers of `useUser`, `useGroup` and `useComputer` may be the row of a list. */
export type ObjectQuery<Row> = UseQueryResult<Row, ApiError>;

/**
 * One object by DN or logon name. It shows the row that a list has loaded until
 * the object itself is read: `isPlaceholderData` is true for that time, and
 * nothing should be edited before it is false.
 */
export function useObject<Row extends { id: string; dn: string; samAccountName: string }>(
  kind: 'users' | 'groups' | 'computers',
  id: string | null | undefined,
  toRow: (raw: Raw) => Row
): ObjectQuery<Row> {
  const client = useQueryClient();
  return useQuery<Row>({
    queryKey: queryKeys[kind].detail(id ?? ''),
    queryFn: async ({ signal }) => toRow(await api<Raw>(objectUrl(kind, id!), { signal })),
    enabled: !!id,
    staleTime: 0,
    refetchOnWindowFocus: true,
    placeholderData: () => findCachedRow<Row>(client, kind, (row) => matchesId(row, id)) as never,
  });
}

/** What a delete needs. `confirmName` only after the server has answered `name_required`, or for a known Tier-0 object. */
export interface DeleteRequest {
  dn: string;
  confirmName?: string;
  reason?: string;
}

export interface WriteResult {
  /** Changes that failed beside a saved one. Show them: the action is not complete. */
  warnings: string[];
}

export const toWriteResult = (answer: { warnings?: string[] } | undefined): WriteResult => ({
  warnings: answer?.warnings ?? [],
});

export interface BulkResult {
  /** DNs that were changed. */
  done: string[];
  failed: { dn: string; error: string; code?: string }[];
}

/** The server takes this many objects in one request. */
const BULK_LIMIT = 200;

/**
 * Runs a bulk action of any size. When a request itself fails after others
 * have run, its objects and the remaining ones are reported as failed, so the
 * finished part is never lost.
 */
export async function runBulk(url: string, dns: string[], body: object): Promise<BulkResult> {
  const result: BulkResult = { done: [], failed: [] };
  for (let start = 0; start < dns.length; start += BULK_LIMIT) {
    const ids = dns.slice(start, start + BULK_LIMIT);
    try {
      const { results } = await api<{ results: { user?: string; group?: string; computer?: string; success: boolean; error?: string; code?: string }[] }>(url, {
        method: 'POST',
        json: { ...body, ids },
        // Two hundred objects take longer than any fixed limit, and the server goes on after an abort.
        timeoutMs: 0,
      });
      for (const { user, group, computer, success, error, code } of results) {
        const dn = user ?? group ?? computer ?? '';
        if (success) result.done.push(dn);
        else result.failed.push({ dn, error: error ?? 'Not changed', code });
      }
    } catch (error) {
      if (start === 0) throw error;
      const { message, code } = error as ApiError;
      ids.forEach((dn) => result.failed.push({ dn, error: message, code }));
      dns.slice(start + BULK_LIMIT).forEach((dn) => result.failed.push({ dn, error: 'Not started, because an earlier request failed' }));
      break;
    }
  }
  return result;
}
