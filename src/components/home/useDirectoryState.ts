'use client';

import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys, useDashboardStats } from '@/lib/query';

const RECHECK_MS = 3 * 60_000;
/** Two missed checks: from then on nobody knows how the directory is now. */
const STALE_MS = 2 * RECHECK_MS + 30_000;

export type DirectoryStatus = 'checking' | 'reachable' | 'unreachable' | 'unknown' | 'stale';

/**
 * Is the directory answering, and since when is that known? While the page is
 * visible everything on it is read again every few minutes, and a check that
 * is too old is not shown as good news.
 */
export function useDirectoryState() {
  const client = useQueryClient();
  const stats = useDashboardStats();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const readAgain = setInterval(() => {
      if (document.hidden) return;
      void client.invalidateQueries({ queryKey: queryKeys.directory });
      void client.invalidateQueries({ queryKey: queryKeys.audit.all });
    }, RECHECK_MS);
    const tick = setInterval(() => setNow(Date.now()), 30_000);
    const onVisible = () => setNow(Date.now());
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(readAgain);
      clearInterval(tick);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [client]);

  const { data, error } = stats;
  const checkedAt = Math.max(stats.dataUpdatedAt, stats.errorUpdatedAt);
  let status: DirectoryStatus = 'checking';
  if (checkedAt > 0) {
    if (now - checkedAt > STALE_MS) status = 'stale';
    else if (error) status = error.data.directoryReachable === false ? 'unreachable' : 'unknown';
    else status = 'reachable';
  }

  return {
    status,
    checkedAt: checkedAt > 0 ? new Date(checkedAt) : null,
    domain: data?.domain ?? (typeof error?.data.domain === 'string' ? error.data.domain : null),
    /** Only what the last check said. After a failure nothing is known. */
    stats: error ? undefined : data,
    isLoading: checkedAt === 0,
    error,
    isChecking: stats.isFetching,
    checkAgain: () => {
      void client.invalidateQueries({ queryKey: queryKeys.directory });
      void client.invalidateQueries({ queryKey: queryKeys.audit.all });
    },
  };
}

export type DirectoryState = ReturnType<typeof useDirectoryState>;
