'use client';

import { useInfiniteQuery, keepPreviousData } from '@tanstack/react-query';
import { useInfiniteList } from '@/hooks/useInfiniteList';
import { GroupScope, GroupType, type ADGroup, type ListGroupsParams, type PaginatedResponse } from '@/lib/types';
import { toGroupRow, type GroupListParams, type GroupRow, type Raw } from '@/lib/types/dto';
import { api, objectUrl } from './api';
import { dropRows, patchRows, pickSet, useDirectoryMutation } from './cache';
import { queryKeys } from './keys';
import {
  fetchPage,
  runBulk,
  toWriteResult,
  useObject,
  type BulkResult,
  type DeleteRequest,
  type PageRequest,
  type WriteResult,
} from './use-objects';

/** One page of groups, for the list, the export and "Select all". */
export const fetchGroups = (params: GroupListParams, request?: PageRequest) =>
  fetchPage('/api/groups', toGroupRow, params, request);

export function useGroupList(params: GroupListParams = {}, options: { enabled?: boolean } = {}) {
  return useInfiniteList<GroupRow>({
    queryKey: queryKeys.groups.list(params),
    fetchPage: (page, signal) => fetchGroups(params, { page, signal }),
    enabled: options.enabled,
  });
}

/** Unlike a list row, it holds all members. */
export const useGroup = (id: string | null | undefined) => useObject('groups', id, toGroupRow);

export interface NewGroup {
  /** Common name and logon name of the group. */
  name: string;
  description?: string;
  groupType: GroupRow['groupType'];
  groupScope: GroupRow['groupScope'];
  /** DN */
  managedBy?: string;
}

const SCOPE_FLAGS: Record<GroupRow['groupScope'], GroupScope> = {
  Global: GroupScope.GLOBAL,
  DomainLocal: GroupScope.DOMAIN_LOCAL,
  Universal: GroupScope.UNIVERSAL,
};

export function useCreateGroup() {
  return useDirectoryMutation(
    async ({ name, groupType, groupScope, ...rest }: NewGroup): Promise<{ group: GroupRow } & WriteResult> => {
      const scope = SCOPE_FLAGS[groupScope];
      const answer = await api<Raw & { warnings?: string[] }>('/api/groups', {
        method: 'POST',
        json: {
          ...rest,
          cn: name,
          samAccountName: name,
          groupType: groupType === 'Security' ? GroupType.SECURITY | scope : scope,
          groupScope: scope,
        },
      });
      return { group: toGroupRow(answer), ...toWriteResult(answer) };
    }
  );
}

export interface GroupChanges {
  description?: string;
  /** DN. An empty text clears it. */
  managedBy?: string;
  /** DNs, at most 500 each. They need `canManageSecurityGroups`. */
  addMembers?: string[];
  removeMembers?: string[];
}

export function useUpdateGroup() {
  return useDirectoryMutation(
    async ({ dn, changes }: { dn: string; changes: GroupChanges }): Promise<WriteResult> =>
      toWriteResult(await api(objectUrl('groups', dn), { method: 'PUT', json: changes, timeoutMs: 0 })),
    // Not the members: some of them may have failed, so they are read again.
    (client, { dn, changes }) =>
      patchRows<GroupRow>(client, 'groups', [dn], (row) => ({ ...row, ...pickSet(changes, ['description', 'managedBy']) }))
  );
}

export function useDeleteGroup() {
  return useDirectoryMutation(
    ({ dn, confirmName, reason }: DeleteRequest) =>
      api<void>(objectUrl('groups', dn), { method: 'DELETE', json: { confirm: true, confirmName, reason } }),
    (client, { dn }) => dropRows(client, 'groups', [dn])
  );
}

/** Any number of groups. Read `failed`: a rejected group does not reject the promise. */
export function useBulkDeleteGroups() {
  return useDirectoryMutation(
    ({ dns, reason }: { dns: string[]; reason?: string }): Promise<BulkResult> =>
      runBulk('/api/groups/bulk', dns, { action: 'delete', confirm: true, reason }),
    (client, _variables, { done }) => dropRows(client, 'groups', done)
  );
}

/** @deprecated Unmapped rows. Use `useGroupList`. */
export function useInfiniteGroups(params: Omit<ListGroupsParams, 'page'> = {}) {
  return useInfiniteQuery({
    queryKey: queryKeys.groups.rawList(params),
    queryFn: ({ pageParam, signal }) =>
      api<PaginatedResponse<ADGroup>>('/api/groups', { params: { ...params, page: pageParam }, signal }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    placeholderData: keepPreviousData,
  });
}
