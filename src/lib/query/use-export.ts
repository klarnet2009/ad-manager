'use client';

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import type { ListPage } from '@/lib/types/dto';
import { exportToCSV, fetchAll, generateFilename, type ExportColumn } from '@/lib/utils/export';
import { api, type ApiError } from './api';
import type { PageRequest } from './use-objects';

export type ExportList = 'users' | 'groups' | 'computers' | 'passwords' | 'audit' | 'members';

const FILE_NAMES: Record<ExportList, string> = {
  users: 'users',
  groups: 'groups',
  computers: 'computers',
  passwords: 'password_expiry',
  audit: 'audit_log',
  members: 'group_members',
};

type Row = { id: string };

export interface ExportRequest {
  columns: ExportColumn[];
  /** The whole filter: `(request) => fetchUsers(params, request)`. */
  fetchPage?: (request: PageRequest) => Promise<ListPage<Row>>;
  /** Or exactly these rows, for a selection. */
  rows?: object[];
  /** The filters as the person saw them, for the audit log: "Status: Disabled". */
  filter?: string;
  /** DN, for the list "members" only. */
  groupDn?: string;
}

export interface ExportResult {
  /** Rows in the file. */
  count: number;
  /** The directory holds more rows than the server reads: say so. */
  limited: boolean;
}

/**
 * Writes a CSV file of a whole list or of a selection. It rejects without a
 * file when a page cannot be read or the export cannot be recorded in the
 * audit log. It needs `canExport`.
 */
export function useExport(list: ExportList) {
  const [progress, setProgress] = useState<{ loaded: number; total: number } | null>(null);
  const mutation = useMutation<ExportResult, ApiError, ExportRequest>({
    mutationFn: async ({ columns, fetchPage, rows, filter, groupDn }) => {
      const read = rows
        ? { rows, limited: false }
        : await fetchAll(fetchPage!, { onProgress: (loaded, total) => setProgress({ loaded, total }) });
      const count = read.rows.length;
      await api('/api/audit/exports', {
        method: 'POST',
        json: { list, count, filter: filter?.slice(0, 500) || undefined, groupDn },
      });
      exportToCSV({ filename: generateFilename(FILE_NAMES[list]), columns, data: read.rows });
      return { count, limited: read.limited };
    },
    onSettled: () => setProgress(null),
  });
  return { exportCsv: mutation.mutateAsync, isExporting: mutation.isPending, progress };
}
