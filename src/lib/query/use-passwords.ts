'use client';

import { useInfiniteList } from '@/hooks/useInfiniteList';
import { toPasswordRow, type PasswordListParams, type PasswordRow } from '@/lib/types/dto';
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
