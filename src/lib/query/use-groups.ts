/**
 * Group Query Hooks
 * React Query hooks for group data fetching with optimistic updates
 */

'use client';

import { useInfiniteQuery, useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { queryKeys } from './keys';
import { fetchWithDirectoryTimeout } from './fetch-with-timeout';
import type { ADGroup, CreateGroupInput, UpdateGroupInput, ListGroupsParams, PaginatedResponse } from '../types';
import { csrfFetch, parseErrorResponse } from '@/lib/utils/csrf-client';

async function fetchGroups(params: ListGroupsParams, signal?: AbortSignal): Promise<PaginatedResponse<ADGroup>> {
  const searchParams = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null) {
      searchParams.set(key, String(value));
    }
  });
  
  const response = await fetchWithDirectoryTimeout(`/api/groups?${searchParams}`, { signal });
  if (!response.ok) {
    const errorMsg = await parseErrorResponse(response, 'Failed to fetch groups');
    throw new Error(errorMsg);
  }
  return response.json();
}

async function fetchGroup(samAccountName: string): Promise<ADGroup> {
  const response = await csrfFetch(`/api/groups/${encodeURIComponent(samAccountName)}`);
  if (!response.ok) {
    const errorMsg = await parseErrorResponse(response, 'Failed to fetch group');
    throw new Error(errorMsg);
  }
  return response.json();
}

async function createGroup(input: CreateGroupInput): Promise<ADGroup> {
  const response = await csrfFetch('/api/groups', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const errorMsg = await parseErrorResponse(response, 'Failed to create group');
    throw new Error(errorMsg);
  }
  return response.json();
}

async function updateGroup(samAccountName: string, input: UpdateGroupInput): Promise<void> {
  const response = await csrfFetch(`/api/groups/${encodeURIComponent(samAccountName)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const errorMsg = await parseErrorResponse(response, 'Failed to update group');
    throw new Error(errorMsg);
  }
}

export function useGroups(params: ListGroupsParams = {}) {
  return useQuery({
    queryKey: queryKeys.groups.list(params as Record<string, unknown>),
    queryFn: ({ signal }) => fetchGroups(params, signal),
  });
}

export function useGroup(samAccountName: string) {
  return useQuery({
    queryKey: queryKeys.groups.detail(samAccountName),
    queryFn: () => fetchGroup(samAccountName),
    enabled: !!samAccountName,
  });
}

/**
 * Infinite (paginated) group list for the groups table. Filter/search params
 * form the query key; scrolling fetches the next page. Returns PaginatedResponse
 * pages — the caller flattens `pages.flatMap(p => p.items)` and transforms rows.
 *
 * `sortBy` / `sortOrder` are accepted via `ListGroupsParams extends
 * PaginationParams`. Including them in `params` makes them part of the query
 * key (changing sort starts a fresh page-1 query) and the URLSearchParams loop
 * serializes them — so column-header sort goes to the server, not the
 * client-side cache subset.
 */
export function useInfiniteGroups(params: Omit<ListGroupsParams, 'page'> = {}) {
  return useInfiniteQuery({
    queryKey: queryKeys.groups.list(params as Record<string, unknown>),
    queryFn: ({ pageParam, signal }) => fetchGroups({ ...params, page: pageParam }, signal),
    initialPageParam: 1,
    getNextPageParam: (lastPage) =>
      lastPage.page < lastPage.totalPages ? lastPage.page + 1 : undefined,
    // Keep the previous result visible while a filter/search change refetches,
    // so the page (and the search input) doesn't unmount → no focus loss.
    placeholderData: keepPreviousData,
    retry: 0,
  });
}

export function useCreateGroup() {
  const queryClient = useQueryClient();
  
  return useMutation({
    mutationFn: (input: CreateGroupInput) => createGroup(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.groups.all });
    },
  });
}

export function useUpdateGroup() {
  const queryClient = useQueryClient();
  
  return useMutation({
    mutationFn: ({ samAccountName, input }: { samAccountName: string; input: UpdateGroupInput }) =>
      updateGroup(samAccountName, input),
    onSuccess: (_, { samAccountName }) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.groups.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.groups.detail(samAccountName) });
    },
  });
}
