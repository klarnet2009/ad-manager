'use client';

import type { QueryClient } from '@tanstack/react-query';
import { useInfiniteList } from '@/hooks/useInfiniteList';
import { toUserRow, type Raw, type UserListParams, type UserRow } from '@/lib/types/dto';
import { userState } from '@/lib/utils/account-status';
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

/** One page of users, for the list, the export and "Select all". */
export const fetchUsers = (params: UserListParams, request?: PageRequest) =>
  fetchPage('/api/users', toUserRow, params, request);

export function useUserList(params: UserListParams = {}, options: { enabled?: boolean } = {}) {
  return useInfiniteList<UserRow>({
    queryKey: queryKeys.users.list(params),
    fetchPage: (page, signal) => fetchUsers(params, { page, signal }),
    enabled: options.enabled,
    isLive: params.status === 'locked',
  });
}

export const useUser = (id: string | null | undefined) => useObject('users', id, toUserRow);

/** Text fields that can be changed. An empty text clears the attribute. */
export const USER_TEXT_FIELDS = [
  'displayName',
  'givenName',
  'sn',
  'userPrincipalName',
  'description',
  'mail',
  'telephoneNumber',
  'mobile',
  'title',
  'department',
  'company',
  'manager',
  'physicalDeliveryOfficeName',
  'streetAddress',
  'l',
  'st',
  'postalCode',
  'co',
] as const;

export type UserTextField = (typeof USER_TEXT_FIELDS)[number];

/** Send only what the person changed: the audit log names every field that is sent. */
export interface UserChanges extends Partial<Record<UserTextField, string>> {
  proxyAddresses?: string[];
  /** ISO time after which the account cannot sign in. An empty text means never. */
  accountExpiresAt?: string;
  /** These two need `canManagePermissions`. */
  passwordNeverExpires?: boolean;
  mustChangePassword?: boolean;
  /** DNs. They need `canManageSecurityGroups`. */
  addGroups?: string[];
  removeGroups?: string[];
}

export interface NewUser extends Partial<Record<UserTextField, string>> {
  samAccountName: string;
  displayName: string;
  password: string;
  /** DN of the OU or container. Without it the server uses its search base for users. */
  ou?: string;
  accountExpiresAt?: string;
  enabled?: boolean;
  passwordNeverExpires?: boolean;
  mustChangePassword?: boolean;
  memberOf?: string[];
}

/** Corrects the cached rows and works out the state again. */
function patchUsers(client: QueryClient, dns: string[], patch: Partial<UserRow>): void {
  patchRows<UserRow>(client, 'users', dns, (row) => {
    const next = { ...row, ...patch };
    return { ...next, name: next.displayName || row.name, accountState: userState(next) };
  });
}

export function useCreateUser() {
  return useDirectoryMutation(async (user: NewUser): Promise<{ user: UserRow } & WriteResult> => {
    const answer = await api<Raw & { warnings?: string[] }>('/api/users', { method: 'POST', json: user });
    return { user: toUserRow(answer), ...toWriteResult(answer) };
  });
}

export function useUpdateUser() {
  return useDirectoryMutation(
    async ({ dn, changes }: { dn: string; changes: UserChanges }): Promise<WriteResult> =>
      toWriteResult(await api(objectUrl('users', dn), { method: 'PUT', json: changes })),
    // Not the groups: some of them may have failed, so they are read again.
    (client, { dn, changes }) =>
      patchUsers(client, [dn], {
        ...pickSet(changes, [...USER_TEXT_FIELDS, 'proxyAddresses', 'passwordNeverExpires', 'mustChangePassword']),
        ...(changes.accountExpiresAt === undefined ? {} : { accountExpires: changes.accountExpiresAt || null }),
      })
  );
}

/** Enable or disable one account. The audit log names it so, unlike a change of attributes. */
export function useSetUserEnabled() {
  return useDirectoryMutation(
    ({ dn, enabled, reason }: { dn: string; enabled: boolean; reason?: string }) =>
      api<void>(objectUrl('users', dn, enabled ? 'enable' : 'disable'), { method: 'POST', json: { confirm: true, reason } }),
    (client, { dn, enabled }) => patchUsers(client, [dn], { enabled })
  );
}

/** It needs `canResetPasswords`. */
export function useUnlockUser() {
  return useDirectoryMutation(
    ({ dn, reason }: { dn: string; reason?: string }) =>
      api<{ wasLocked: boolean }>(objectUrl('users', dn, 'unlock'), { method: 'POST', json: { reason } }),
    (client, { dn }) => patchUsers(client, [dn], { lockedAt: null })
  );
}

export interface PasswordReset {
  dn: string;
  /** Left out: the server makes one and returns it. */
  newPassword?: string;
  forceChangeOnNextLogin: boolean;
  unlock?: boolean;
  reason?: string;
}

export interface PasswordResetResult extends WriteResult {
  /** The new password, whoever made it. */
  password: string;
  /** What the server did, which can differ from what was asked. */
  mustChangePassword: boolean;
  unlocked: boolean;
}

export function useResetPassword() {
  return useDirectoryMutation(
    async ({ dn, ...request }: PasswordReset): Promise<PasswordResetResult> => {
      const answer = await api<{
        newPassword?: string;
        forceChangeOnNextLogin?: boolean;
        unlocked?: boolean;
        warnings?: string[];
      }>(objectUrl('users', dn, 'reset-password'), { method: 'POST', json: { ...request, confirm: true } });
      return {
        password: answer.newPassword ?? request.newPassword ?? '',
        mustChangePassword: answer.forceChangeOnNextLogin === true,
        unlocked: answer.unlocked === true,
        ...toWriteResult(answer),
      };
    },
    (client, { dn }, { mustChangePassword, unlocked }) =>
      patchUsers(client, [dn], { mustChangePassword, ...(unlocked ? { lockedAt: null } : {}) })
  );
}

export function useDeleteUser() {
  return useDirectoryMutation(
    ({ dn, confirmName, reason }: DeleteRequest) =>
      api<void>(objectUrl('users', dn), { method: 'DELETE', json: { confirm: true, confirmName, reason } }),
    (client, { dn }) => dropRows(client, 'users', [dn])
  );
}

/** The DN of the account changes to `newDn`. */
export function useMoveUser() {
  return useDirectoryMutation(({ dn, targetOu }: { dn: string; targetOu: string }) =>
    api<{ newDn: string }>(objectUrl('users', dn, 'move'), { method: 'POST', json: { newParentDn: targetOu } })
  );
}

export interface CloneResult {
  /** DNs of groups. */
  added: string[];
  /** The account was a member already. */
  skipped: string[];
  failed: { dn: string; error: string }[];
}

/** Adds the target to the groups of the source, which is a DN or a logon name. */
export function useCloneGroups() {
  return useDirectoryMutation(({ dn, source }: { dn: string; source: string }) =>
    api<CloneResult>(objectUrl('users', dn, 'clone-groups'), {
      method: 'POST',
      json: { sourceUserSamAccountName: source },
      timeoutMs: 0,
    })
  );
}

export type BulkUserAction =
  | { action: 'enable' | 'disable' }
  | { action: 'delete'; confirmName?: string }
  | { action: 'addToGroup' | 'removeFromGroup'; groupDn: string }
  | { action: 'move'; targetOU: string };

/** Any number of accounts. Read `failed`: a rejected account does not reject the promise. */
export function useBulkUsers() {
  return useDirectoryMutation(
    ({ dns, ...action }: BulkUserAction & { dns: string[]; reason?: string }): Promise<BulkResult> =>
      runBulk('/api/users/bulk', dns, action.action === 'delete' ? { ...action, confirm: true } : action),
    (client, { action }, { done }) => {
      if (action === 'delete') dropRows(client, 'users', done);
      if (action === 'enable' || action === 'disable') patchUsers(client, done, { enabled: action === 'enable' });
    }
  );
}
