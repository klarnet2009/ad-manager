/**
 * Computer Query Hooks
 * React Query hooks for computer data fetching.
 */

'use client';

import { useInfiniteQuery, keepPreviousData } from '@tanstack/react-query';
import { queryKeys } from './keys';
import { fetchWithDirectoryTimeout } from './fetch-with-timeout';
import type { PaginatedResponse } from '../types';
import { parseErrorResponse } from '@/lib/utils/csrf-client';

export interface ListComputersParams {
  page?: number;
  pageSize?: number;
  search?: string;
  enabled?: boolean;
  operatingSystem?: string;
  // Server-side sort: when these are part of the params memo they
  // become part of the query key, so changing sort starts a fresh page-1
  // query that asks the backend for the truly-first N rows by that field.
  // The fetch loop serializes any defined param into the URL, so no
  // additional wiring is needed beyond accepting them here.
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

async function fetchComputers(params: ListComputersParams, signal?: AbortSignal): Promise<PaginatedResponse<Record<string, unknown>>> {
  const searchParams = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null) {
      searchParams.set(key, String(value));
    }
  });

  const response = await fetchWithDirectoryTimeout(`/api/computers?${searchParams}`, { signal });
  if (!response.ok) {
    const errorMsg = await parseErrorResponse(response, 'Failed to fetch computers');
    throw new Error(errorMsg);
  }
  return response.json();
}

/**
 * Infinite (paginated) computer list. Filter/search params form the query key;
 * scrolling fetches the next page. Returns PaginatedResponse pages — the caller
 * flattens `pages.flatMap(p => p.items)` and applies its own row transform.
 */
export function useInfiniteComputers(params: Omit<ListComputersParams, 'page'> = {}) {
  return useInfiniteQuery({
    queryKey: queryKeys.computers.list(params as Record<string, unknown>),
    queryFn: ({ pageParam, signal }) => fetchComputers({ ...params, page: pageParam }, signal),
    initialPageParam: 1,
    getNextPageParam: (lastPage) =>
      lastPage.page < lastPage.totalPages ? lastPage.page + 1 : undefined,
    // Keep the previous result visible while a filter/search change refetches,
    // so the page (and the search input) doesn't unmount → no focus loss.
    placeholderData: keepPreviousData,
    retry: 0,
  });
}
