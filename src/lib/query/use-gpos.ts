'use client';

import { useQuery, type QueryClient } from '@tanstack/react-query';
import type { AuditEvent, GpoDetail, GpoLink, GpoRow, OuPolicies } from '@/lib/types/dto';
import { GPO_STATUS_FLAGS, type GpoStatus } from '@/lib/types/dto';
import { api, objectUrl, type ApiError } from './api';
import { useDirectoryMutation } from './cache';
import { queryKeys } from './keys';
import { toWriteResult, type WriteResult } from './use-objects';

/** The GUID without braces, in lower case: the API writes it in three ways, and an address may hold any of them. */
export const gpoKey = (id: string): string => id.replace(/[{}]/g, '').toLowerCase();

/** All policies with their links. The answer is not paged: search and sort it in the page. */
export function useGpos() {
  return useQuery<GpoRow[]>({
    queryKey: queryKeys.gpos.list,
    queryFn: async ({ signal }) => (await api<{ items: GpoRow[] }>('/api/gpo', { signal })).items,
    // Policies are also changed in the Group Policy Management Console.
    refetchOnWindowFocus: true,
  });
}

export function useGpo(id: string | null | undefined) {
  return useQuery<GpoDetail>({
    queryKey: queryKeys.gpos.detail(gpoKey(id ?? '')),
    queryFn: ({ signal }) => api(objectUrl('gpo', id!), { signal }),
    enabled: !!id,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
}

/** Changes made in AD Manager only. It needs `canViewAuditLogs`. */
export function useGpoHistory(id: string | null | undefined, options: { enabled?: boolean } = {}) {
  return useQuery<AuditEvent[]>({
    queryKey: queryKeys.gpos.history(gpoKey(id ?? '')),
    queryFn: async ({ signal }) => (await api<{ data: AuditEvent[] }>(objectUrl('gpo', id!, 'history'), { signal })).data,
    enabled: !!id && options.enabled !== false,
  });
}

/** The OUs that have a policy linked to them, each with its links. */
export function usePoliciesByOu(options: { enabled?: boolean } = {}) {
  return useQuery<OuPolicies[]>({
    queryKey: queryKeys.gpos.byOu,
    queryFn: async ({ signal }) => (await api<{ data: OuPolicies[] }>('/api/ous/gpo-overview', { signal })).data,
    enabled: options.enabled,
    refetchOnWindowFocus: true,
  });
}

function patchGpo(client: QueryClient, id: string, change: <Gpo extends GpoRow>(gpo: Gpo) => Gpo): void {
  client.setQueryData<GpoDetail>(queryKeys.gpos.detail(gpoKey(id)), (gpo) => gpo && change(gpo));
  client.setQueryData<GpoRow[]>(queryKeys.gpos.list, (gpos) => gpos?.map((gpo) => (gpoKey(gpo.id) === gpoKey(id) ? change(gpo) : gpo)));
}

/** Changes the links of a policy wherever they are shown, before everything is read again. */
function patchLinks(client: QueryClient, id: string, change: (links: GpoLink[]) => GpoLink[]): void {
  const isIt = (other: string) => gpoKey(other) === gpoKey(id);
  patchGpo(client, id, (gpo) => (gpo.gpoLinks ? { ...gpo, gpoLinks: change(gpo.gpoLinks) } : gpo));
  client.setQueryData<OuPolicies[]>(queryKeys.gpos.byOu, (ous) =>
    ous?.map((ou) => ({
      ...ou,
      links: ou.links.flatMap((link) => {
        if (!isIt(link.gpoId)) return link;
        const [now] = change([{ ...link, targetDN: ou.targetDN, targetName: ou.targetName, targetType: ou.targetType }]).filter(
          ({ targetDN }) => targetDN === ou.targetDN
        );
        return now ? { ...link, enabled: now.enabled, enforced: now.enforced, order: now.order } : [];
      }),
    }))
  );
}

/** Send only what the person changed: another administrator may have changed the rest. */
export interface GpoChanges {
  displayName?: string;
  description?: string;
  status?: GpoStatus;
}

export function useUpdateGpo() {
  return useDirectoryMutation(
    async ({ id, changes: { status, ...rest } }: { id: string; changes: GpoChanges }): Promise<WriteResult> =>
      toWriteResult(
        await api(objectUrl('gpo', id), {
          method: 'PUT',
          json: { ...rest, ...(status ? { flags: GPO_STATUS_FLAGS[status] } : {}) },
        })
      ),
    // The saved values stay on the screen also when reading them again fails.
    (client, { id, changes: { displayName, ...rest } }) =>
      patchGpo(client, id, (gpo) => ({ ...gpo, ...rest, ...(displayName !== undefined && { name: displayName }) }))
  );
}

type LinksAnswer = { data: GpoLink[] | null; warnings?: string[] };

export interface NewGpoLink {
  id: string;
  targetDN: string;
  enabled?: boolean;
  enforced?: boolean;
  /** 1 has the highest precedence. Left out: a new link goes last, an existing one keeps its place. */
  order?: number;
}

/** Only for a new link. One that exists already, also since the page was loaded, is refused and stays as it is. */
export function useLinkGpo() {
  return useDirectoryMutation(
    ({ id, ...link }: NewGpoLink) => api<LinksAnswer>(objectUrl('gpo', id, 'links'), { method: 'POST', json: { ...link, onlyNew: true } }),
    (client, { id }, { data }) => data && patchLinks(client, id, () => data)
  );
}

/** Turns a link on or off, or changes "Enforced". `variables` of the mutation says which switch is moving. */
export function useUpdateGpoLink() {
  return useDirectoryMutation(
    ({ id, ...change }: { id: string; targetDN: string; enabled?: boolean; enforced?: boolean }) =>
      api<LinksAnswer>(objectUrl('gpo', id, 'links'), { method: 'PATCH', json: change }),
    // Without `data` the change is made all the same, and only reading it again failed.
    (client, { id, targetDN, ...change }, { data }) =>
      patchLinks(client, id, (links) => data ?? links.map((link) => (link.targetDN === targetDN ? { ...link, ...change } : link)))
  );
}

/** A link that somebody else has removed already is what was wanted, not a failure. */
export function useUnlinkGpo() {
  return useDirectoryMutation(
    ({ id, targetDN }: { id: string; targetDN: string }) =>
      api<void>(objectUrl('gpo', id, 'links'), { method: 'DELETE', params: { targetDN } }).catch((error: ApiError) => {
        if (error.code !== 'not_linked') throw error;
      }),
    (client, { id, targetDN }) => patchLinks(client, id, (links) => links.filter((link) => link.targetDN !== targetDN))
  );
}
