/**
 * Password-Expiry Query Hooks
 *
 * Infinite-paginated list of accounts whose
 * passwords expire within `days`, filtered server-side via an LDAP range
 * filter on pwdLastSet (GET /api/users/expiring). Mirrors useInfiniteUsers:
 * the filter/search/sort params form the query key, getNextPageParam walks
 * pages, and keepPreviousData avoids unmount-on-filter-change.
 */

'use client';

import { csrfFetch, parseErrorResponse } from '@/lib/utils/csrf-client';
import { useInfiniteQuery, keepPreviousData } from '@tanstack/react-query';
import { queryKeys } from './keys';
import type { ADUser, PaginatedResponse } from '../types';

export type ExpiringPasswordUser = ADUser & {
  passwordExpiresAt?: string;
  daysUntilExpiry?: number;
};

export interface ExpiringPasswordsParams {
  days?: number;
  search?: string;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  page?: number;
}

async function fetchExpiringPasswords(
  params: ExpiringPasswordsParams,
): Promise<PaginatedResponse<ExpiringPasswordUser>> {
  const searchParams = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      searchParams.set(key, String(value));
    }
  });

  const response = await csrfFetch(`/api/users/expiring?${searchParams}`);
  if (!response.ok) {
    const errorMsg = await parseErrorResponse(response, 'Failed to fetch expiring passwords');
    throw new Error(errorMsg);
  }
  return response.json();
}

export function useInfiniteExpiringPasswords(
  params: Omit<ExpiringPasswordsParams, 'page'> = {},
) {
  return useInfiniteQuery({
    queryKey: queryKeys.passwords.expiring(params as Record<string, unknown>),
    queryFn: ({ pageParam }) => fetchExpiringPasswords({ ...params, page: pageParam }),
    initialPageParam: 1,
    getNextPageParam: (lastPage) =>
      lastPage.page < lastPage.totalPages ? lastPage.page + 1 : undefined,
    placeholderData: keepPreviousData,
  });
}
