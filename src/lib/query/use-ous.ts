'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchAll } from '@/lib/utils/export';
import { toOuRow, type OuContents, type OuRow, type Raw, type UserRow } from '@/lib/types/dto';
import { api } from './api';
import { queryKeys } from './keys';
import { buildOuTree } from './ou-tree';
import { fetchUsers } from './use-users';

export interface OuList {
  ous: OuRow[];
  baseDn: string;
}

/** All OUs of the domain, flat. */
export function useOus(options: { enabled?: boolean } = {}) {
  return useQuery<OuList>({
    queryKey: queryKeys.ous.tree,
    queryFn: async ({ signal }) => {
      const answer = await api<{ items: Raw[]; baseDN: string }>('/api/ous', { signal });
      return { ous: answer.items.map(toOuRow), baseDn: answer.baseDN };
    },
    staleTime: 5 * 60 * 1000,
    enabled: options.enabled,
  });
}

/** The same answer as a tree. `tree` is undefined until it is loaded. */
export function useOuTree(options?: { enabled?: boolean }) {
  const query = useOus(options);
  const tree = useMemo(() => query.data && buildOuTree(query.data.ous, query.data.baseDn), [query.data]);
  return { ...query, tree };
}

/** What lies directly in an OU or in the domain, by DN. */
export function useOuContents(dn: string | null | undefined) {
  return useQuery<OuContents>({
    queryKey: queryKeys.ous.contents(dn ?? ''),
    queryFn: ({ signal }) => api('/api/ous/contents', { params: { dn }, signal }),
    enabled: !!dn,
  });
}

/** The chart shows one screen of people, not a whole company of any size. */
const ORG_CHART_LIMIT = 5000;

/** The enabled accounts of an OU with everything below it, or of the whole domain. `limited`: not everyone is here. */
export function useOrgChart(ou = '') {
  return useQuery<{ rows: UserRow[]; limited: boolean }>({
    queryKey: queryKeys.orgChart(ou),
    queryFn: ({ signal }) =>
      fetchAll((request) => fetchUsers({ ou, enabled: true }, request), { signal, limit: ORG_CHART_LIMIT }),
  });
}
