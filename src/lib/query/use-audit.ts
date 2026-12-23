'use client';

import { useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useInfiniteList } from '@/hooks/useInfiniteList';
import type { AuditEvent, ListPage } from '@/lib/types/dto';
import { api } from './api';
import { queryKeys } from './keys';
import type { PageRequest } from './use-objects';

export interface AuditParams {
  /** Period up to now, 1 to 3650. With `from` it is not used. */
  days?: number;
  /** ISO times. */
  from?: string;
  to?: string;
  /** Finds target, actor, details and DN. */
  search?: string;
  /** Any part of the name. */
  actor?: string;
  /** Events of one object. */
  dn?: string;
  /** Codes such as "user_disabled". */
  action?: string[];
  objectType?: AuditEvent['objectType'][];
  severity?: AuditEvent['severity'][];
  success?: boolean;
  /** "app" leaves out the changes that AD itself reports. */
  source?: 'auto' | 'winrm' | 'ldap' | 'app';
}

export interface AuditPage extends ListPage<AuditEvent> {
  /** Older events are deleted. */
  retentionDays: number;
  /** What could be read of the changes that AD itself reports. "failed" and "limited" need a note: some are missing. */
  directoryScan: 'complete' | 'limited' | 'failed' | 'skipped';
}

/** One page of events, newest first, for the list and the export. */
export const fetchAuditEvents = (params: AuditParams, { page = 1, pageSize = 100, signal }: PageRequest = {}) =>
  api<AuditPage>('/api/audit', { params: { ...params, page, pageSize }, signal });

/** It needs `canViewAuditLogs`: pass `enabled: can('canViewAuditLogs')`. The notes about the log are in `lastPage`. */
export function useAuditList(params: AuditParams = {}, options: { enabled?: boolean } = {}) {
  return useInfiniteList<AuditEvent, AuditPage>({
    queryKey: queryKeys.audit.list(params),
    fetchPage: (page, signal) => fetchAuditEvents(params, { page, signal }),
    enabled: options.enabled,
  });
}

/** One event for `?id=`. An event that comes from AD exists only while a list that shows it is loaded. */
export function useAuditEvent(id: string | null | undefined) {
  const client = useQueryClient();
  const inApp = /^\d+$/.test(id ?? '');
  const query = useQuery<AuditEvent>({
    queryKey: queryKeys.audit.detail(id ?? ''),
    queryFn: ({ signal }) => api(`/api/audit/${encodeURIComponent(id!)}`, { signal }),
    enabled: inApp,
    // An event never changes.
    staleTime: Infinity,
  });
  const listed = client
    .getQueriesData<InfiniteData<AuditPage>>({ queryKey: queryKeys.audit.lists })
    .flatMap(([, data]) => data?.pages.flatMap((page) => page.items) ?? [])
    .find((event) => event.id === id);
  return { event: query.data ?? listed, isLoading: query.isLoading && !listed, error: listed ? null : query.error, refetch: query.refetch };
}
