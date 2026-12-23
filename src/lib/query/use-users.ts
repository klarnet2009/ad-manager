/**
 * User Query Hooks
 * React Query hooks for user data fetching with optimistic updates
 */

'use client';

import { useInfiniteQuery, useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { queryKeys } from './keys';
import { fetchWithDirectoryTimeout } from './fetch-with-timeout';
import type { ADUser, CreateUserInput, UpdateUserInput, ListUsersParams, PaginatedResponse } from '../types';
import { csrfFetch, parseErrorResponse } from '@/lib/utils/csrf-client';

async function fetchUsers(params: ListUsersParams, signal?: AbortSignal): Promise<PaginatedResponse<ADUser>> {
  const searchParams = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null) {
      searchParams.set(key, String(value));
    }
  });
  
  const response = await fetchWithDirectoryTimeout(`/api/users?${searchParams}`, { signal });
  if (!response.ok) {
    const errorMsg = await parseErrorResponse(response, 'Failed to fetch users');
    throw new Error(errorMsg);
  }
  return response.json();
}

async function fetchUser(samAccountName: string): Promise<ADUser> {
  const response = await csrfFetch(`/api/users/${encodeURIComponent(samAccountName)}`);
  if (!response.ok) {
    const errorMsg = await parseErrorResponse(response, 'Failed to fetch user');
    throw new Error(errorMsg);
  }
  return response.json();
}

async function createUser(input: CreateUserInput & { password?: string }): Promise<ADUser> {
  const response = await csrfFetch('/api/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const errorMsg = await parseErrorResponse(response, 'Failed to create user');
    throw new Error(errorMsg);
  }
  return response.json();
}

async function updateUser(samAccountName: string, input: UpdateUserInput): Promise<void> {
  const response = await csrfFetch(`/api/users/${encodeURIComponent(samAccountName)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const errorMsg = await parseErrorResponse(response, 'Failed to update user');
    throw new Error(errorMsg);
  }
}

async function toggleUserStatus(samAccountName: string, enabled: boolean): Promise<void> {
  const response = await csrfFetch(`/api/users/${encodeURIComponent(samAccountName)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
  });
  if (!response.ok) {
    const errorMsg = await parseErrorResponse(response, `Failed to ${enabled ? 'enable' : 'disable'} user`);
    throw new Error(errorMsg);
  }
}

export function useUsers(params: ListUsersParams = {}) {
  return useQuery({
    queryKey: queryKeys.users.list(params as Record<string, unknown>),
    queryFn: ({ signal }) => fetchUsers(params, signal),
  });
}

export function useUser(samAccountName: string) {
  return useQuery({
    queryKey: queryKeys.users.detail(samAccountName),
    queryFn: () => fetchUser(samAccountName),
    enabled: !!samAccountName,
  });
}

/**
 * Infinite (paginated) user list for the users table. The page filter/search
 * params form the query key, so changing a filter starts a fresh cache entry;
 * scrolling fetches the next page. Returns PaginatedResponse pages — the caller
 * flattens `pages.flatMap(p => p.items)` and applies its own row transform.
 *
 * `sortBy` / `sortOrder` are accepted via `ListUsersParams extends
 * PaginationParams`. Including them in `params` makes them part of the query
 * key (changing sort starts a fresh page-1 query) and the URLSearchParams loop
 * below serializes them — so column-header sort goes to the server, not the
 * client-side cache subset.
 */
export function useInfiniteUsers(params: Omit<ListUsersParams, 'page'> = {}) {
  return useInfiniteQuery({
    queryKey: queryKeys.users.list(params as Record<string, unknown>),
    queryFn: ({ pageParam, signal }) => fetchUsers({ ...params, page: pageParam }, signal),
    initialPageParam: 1,
    getNextPageParam: (lastPage) =>
      lastPage.page < lastPage.totalPages ? lastPage.page + 1 : undefined,
    // Keep the previous result visible while a filter/search change refetches,
    // so the page (and the search input) doesn't unmount → no focus loss.
    placeholderData: keepPreviousData,
    retry: 0,
  });
}

export function useCreateUser() {
  const queryClient = useQueryClient();
  
  return useMutation({
    mutationFn: (input: CreateUserInput & { password?: string }) => createUser(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.users.all });
    },
  });
}

export function useUpdateUser() {
  const queryClient = useQueryClient();
  
  return useMutation({
    mutationFn: ({ samAccountName, input }: { samAccountName: string; input: UpdateUserInput }) =>
      updateUser(samAccountName, input),
    onSuccess: (_, { samAccountName }) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.users.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.users.detail(samAccountName) });
    },
  });
}

export function useToggleUserStatus() {
  const queryClient = useQueryClient();
  
  return useMutation({
    mutationFn: ({ samAccountName, enabled }: { samAccountName: string; enabled: boolean }) =>
      toggleUserStatus(samAccountName, enabled),
    onMutate: async ({ samAccountName, enabled }) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.users.detail(samAccountName) });
      
      const previousUser = queryClient.getQueryData(queryKeys.users.detail(samAccountName));
      
      queryClient.setQueryData(queryKeys.users.detail(samAccountName), (old: ADUser | undefined) => {
        if (!old) return old;
        return { ...old, enabled };
      });
      
      return { previousUser };
    },
    onError: (_err, { samAccountName }, context) => {
      if (context?.previousUser) {
        queryClient.setQueryData(queryKeys.users.detail(samAccountName), context.previousUser);
      }
    },
    onSettled: (_data, _error, { samAccountName }) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.users.detail(samAccountName) });
    },
  });
}
