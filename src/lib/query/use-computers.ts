'use client';

import { useInfiniteList } from '@/hooks/useInfiniteList';
import { toComputerRow, type ComputerListParams, type ComputerRow } from '@/lib/types/dto';
import { api, objectUrl } from './api';
import { dropRows, patchRows, pickSet, useDirectoryMutation } from './cache';
import { queryKeys } from './keys';
import { fetchPage, runBulk, toWriteResult, useObject, type BulkResult, type DeleteRequest, type PageRequest, type WriteResult } from './use-objects';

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

export type BulkComputerAction = { action: 'enable' | 'disable' | 'delete' } | { action: 'move'; targetOU: string };

/** Any number of computers. Read `failed`: a rejected account does not reject the promise. */
export function useBulkComputers() {
  return useDirectoryMutation(
    ({ dns, ...action }: BulkComputerAction & { dns: string[] }): Promise<BulkResult> =>
      runBulk('/api/computers/bulk', dns, action.action === 'delete' ? { ...action, confirm: true } : action),
    (client, { action }, { done }) => {
      if (action === 'delete') dropRows(client, 'computers', done);
      if (action === 'enable' || action === 'disable') {
        patchRows<ComputerRow>(client, 'computers', done, (row) => ({ ...row, enabled: action === 'enable' }));
      }
    }
  );
}
