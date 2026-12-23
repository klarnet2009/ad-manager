'use client';

import { useInfiniteQuery, keepPreviousData } from '@tanstack/react-query';
import { useInfiniteList } from '@/hooks/useInfiniteList';
import type { PaginatedResponse } from '@/lib/types';
import { toComputerRow, type ComputerListParams, type ComputerRow } from '@/lib/types/dto';
import { api, objectUrl } from './api';
import { dropRows, patchRows, pickSet, useDirectoryMutation } from './cache';
import { queryKeys } from './keys';
import { fetchPage, toWriteResult, useObject, type DeleteRequest, type PageRequest, type WriteResult } from './use-objects';

/** One page of computers, for the list, the export and "Select all". */
export const fetchComputers = (params: ComputerListParams, request?: PageRequest) =>
  fetchPage('/api/computers', toComputerRow, params, request);

export function useComputerList(params: ComputerListParams = {}, options: { enabled?: boolean } = {}) {
  return useInfiniteList<ComputerRow>({
    queryKey: queryKeys.computers.list(params),
    fetchPage: (page, signal) => fetchComputers(params, { page, signal }),
    enabled: options.enabled,
  });
}

export const useComputer = (id: string | null | undefined) => useObject('computers', id, toComputerRow);

/** Send only what the person changed. An empty text clears the attribute. */
export type ComputerChanges = Partial<Record<'description' | 'location' | 'managedBy', string>>;

export function useUpdateComputer() {
  return useDirectoryMutation(
    async ({ dn, changes }: { dn: string; changes: ComputerChanges }): Promise<WriteResult> =>
      toWriteResult(await api(objectUrl('computers', dn), { method: 'PUT', json: changes })),
    (client, { dn, changes }) =>
      patchRows<ComputerRow>(client, 'computers', [dn], (row) => ({
        ...row,
        ...pickSet(changes, ['description', 'location', 'managedBy']),
      }))
  );
}

export function useSetComputerEnabled() {
  return useDirectoryMutation(
    ({ dn, enabled }: { dn: string; enabled: boolean }) =>
      api<void>(objectUrl('computers', dn, enabled ? 'enable' : 'disable'), { method: 'POST' }),
    (client, { dn, enabled }) => patchRows<ComputerRow>(client, 'computers', [dn], (row) => ({ ...row, enabled }))
  );
}

/** Needs `canDeleteUsers`. The server refuses a domain controller. */
export function useDeleteComputer() {
  return useDirectoryMutation(
    ({ dn, confirmName, reason }: DeleteRequest) =>
      api<void>(objectUrl('computers', dn), { method: 'DELETE', json: { confirm: true, confirmName, reason } }),
    (client, { dn }) => dropRows(client, 'computers', [dn])
  );
}

/** The DN of the account changes to `newDn`. */
export function useMoveComputer() {
  return useDirectoryMutation(({ dn, targetOu }: { dn: string; targetOu: string }) =>
    api<{ newDn: string }>(objectUrl('computers', dn, 'move'), { method: 'POST', json: { newParentDn: targetOu } })
  );
}

/** @deprecated Unmapped rows. Use `useComputerList`. */
export function useInfiniteComputers(params: ComputerListParams & { pageSize?: number } = {}) {
  return useInfiniteQuery({
    queryKey: queryKeys.computers.rawList(params),
    queryFn: ({ pageParam, signal }) =>
      api<PaginatedResponse<Record<string, unknown>>>('/api/computers', { params: { ...params, page: pageParam }, signal }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    placeholderData: keepPreviousData,
  });
}
