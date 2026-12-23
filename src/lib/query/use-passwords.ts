'use client';

import { useInfiniteQuery, keepPreviousData } from '@tanstack/react-query';
import { useInfiniteList } from '@/hooks/useInfiniteList';
import type { ADUser, PaginatedResponse } from '@/lib/types';
import { toPasswordRow, type PasswordListParams, type PasswordRow } from '@/lib/types/dto';
import { api } from './api';
import { queryKeys } from './keys';
import { fetchPage, type PageRequest } from './use-objects';

/** One page of accounts whose password expires within `days`. */
export const fetchExpiringPasswords = (params: PasswordListParams, request?: PageRequest) =>
  fetchPage('/api/users/expiring', toPasswordRow, params, request);

export function useExpiringPasswords(params: PasswordListParams = {}, options: { enabled?: boolean } = {}) {
  return useInfiniteList<PasswordRow>({
    queryKey: queryKeys.passwords.list(params),
    fetchPage: (page, signal) => fetchExpiringPasswords(params, { page, signal }),
    enabled: options.enabled,
  });
}

/** @deprecated Unmapped row. Use `PasswordRow`. */
export type ExpiringPasswordUser = ADUser & {
  passwordExpiresAt?: string;
  daysUntilExpiry?: number;
};

/** @deprecated Unmapped rows. Use `useExpiringPasswords`. */
export function useInfiniteExpiringPasswords(params: PasswordListParams = {}) {
  return useInfiniteQuery({
    queryKey: queryKeys.passwords.rawList(params),
    queryFn: ({ pageParam, signal }) =>
      api<PaginatedResponse<ExpiringPasswordUser>>('/api/users/expiring', { params: { ...params, page: pageParam }, signal }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    placeholderData: keepPreviousData,
  });
}
