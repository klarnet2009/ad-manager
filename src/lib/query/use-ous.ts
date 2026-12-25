'use client';

import { useMemo } from 'react';
import { useQuery, type QueryClient } from '@tanstack/react-query';
import { fetchAll } from '@/lib/utils/export';
import { toOuRow, type OuContents as ListedContents, type OuRow, type Raw, type UserRow } from '@/lib/types/dto';
import { isDnUnderBase, isSameDn } from '@/lib/utils/dn-scope';
import { api, objectUrl } from './api';
import { useDirectoryMutation } from './cache';
import { queryKeys } from './keys';
import { buildOuTree } from './ou-tree';
import { toWriteResult, type WriteResult } from './use-objects';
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

export interface OuContents extends ListedContents {
  /** Objects of every other class, such as contacts. They have no page here, but the OU cannot be deleted while it holds them. */
  others?: { dn: string; name: string; objectClass: string }[];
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

/** The DN of an object after the OU at or above it was renamed or moved from `from` to `to`. */
export const rebaseDn = (dn: string, from: string, to: string): string =>
  isDnUnderBase(dn, from) ? dn.slice(0, dn.length - from.length) + to : dn;

/** Corrects the cached tree at once, so that the page can go to the new DN without losing it for a moment. */
function patchOus(client: QueryClient, change: (ous: OuRow[]) => OuRow[]): void {
  client.setQueryData<OuList>(queryKeys.ous.tree, (list) => list && { ...list, ous: change(list.ous) });
}

export interface NewOu {
  name: string;
  /** An OU or the domain itself. */
  parentDn: string;
  description?: string;
}

export function useCreateOu() {
  return useDirectoryMutation(
    async (ou: NewOu): Promise<{ ou: OuRow } & WriteResult> => {
      const answer = await api<Raw & { warnings?: string[] }>('/api/ous', { method: 'POST', json: ou });
      return { ou: toOuRow(answer), ...toWriteResult(answer) };
    },
    (client, _variables, { ou }) => patchOus(client, (ous) => [...ous.filter((other) => !isSameDn(other.dn, ou.dn)), ou])
  );
}

export function useDescribeOu() {
  return useDirectoryMutation(
    ({ dn, description }: { dn: string; description: string }) =>
      api<void>(objectUrl('ous', dn), { method: 'PUT', json: { description } }),
    (client, { dn, description }) =>
      patchOus(client, (ous) => ous.map((ou) => (isSameDn(ou.dn, dn) ? { ...ou, description } : ou)))
  );
}

const rebaseAll = (client: QueryClient, from: string, to: string, name?: string) =>
  patchOus(client, (ous) =>
    ous.map((ou) => {
      const dn = rebaseDn(ou.dn, from, to);
      return dn === ou.dn && !name ? ou : { ...ou, id: dn, dn, ...(name && isSameDn(ou.dn, from) && { name }) };
    })
  );

/** The DN of the OU and of everything in it changes. */
export function useRenameOu() {
  return useDirectoryMutation(
    ({ dn, name }: { dn: string; name: string }) =>
      api<{ newDn: string }>(objectUrl('ous', dn, 'rename'), { method: 'POST', json: { newName: name } }),
    (client, { dn, name }, { newDn }) => rebaseAll(client, dn, newDn, name)
  );
}

/** The DN of the OU and of everything in it changes. */
export function useMoveOu() {
  return useDirectoryMutation(
    ({ dn, parentDn }: { dn: string; parentDn: string }) =>
      api<{ newDn: string }>(objectUrl('ous', dn, 'move'), { method: 'POST', json: { newParentDn: parentDn } }),
    (client, { dn }, { newDn }) => rebaseAll(client, dn, newDn)
  );
}

/** The server refuses an OU that is not empty. */
export function useDeleteOu() {
  return useDirectoryMutation(
    ({ dn }: { dn: string }) => api<void>(objectUrl('ous', dn), { method: 'DELETE', json: { confirm: true } }),
    (client, { dn }) => patchOus(client, (ous) => ous.filter((ou) => !isSameDn(ou.dn, dn)))
  );
}
