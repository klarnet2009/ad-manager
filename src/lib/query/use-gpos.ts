'use client';

import { useQuery, type QueryClient } from '@tanstack/react-query';
import type { AuditEvent, GpoDetail, GpoLink, GpoRow, OuPolicies } from '@/lib/types/dto';
import { GPO_STATUS_FLAGS, type GpoStatus } from '@/lib/types/dto';
import { api, objectUrl } from './api';
import { useDirectoryMutation } from './cache';
import { queryKeys } from './keys';
import { toWriteResult, type WriteResult } from './use-objects';

/** All policies with their links. The answer is not paged: search and sort it in the page. */
export function useGpos() {
  return useQuery<GpoRow[]>({
    queryKey: queryKeys.gpos.list,
    queryFn: async ({ signal }) => (await api<{ items: GpoRow[] }>('/api/gpo', { signal })).items,
  });
}

export function useGpo(id: string | null | undefined) {
  return useQuery<GpoDetail>({
    queryKey: queryKeys.gpos.detail(id ?? ''),
    queryFn: ({ signal }) => api(objectUrl('gpo', id!), { signal }),
    enabled: !!id,
    staleTime: 0,
  });
}

/** Changes made in AD Manager only. It needs `canViewAuditLogs`. */
export function useGpoHistory(id: string | null | undefined, options: { enabled?: boolean } = {}) {
  return useQuery<AuditEvent[]>({
    queryKey: queryKeys.gpos.history(id ?? ''),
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
  });
}

/** Puts the links from the answer in place at once. null: they could not be read again. */
function setLinks(client: QueryClient, id: string, links: GpoLink[] | null | undefined): void {
  if (!links) return;
  const patch = <Gpo extends GpoRow>(gpo: Gpo): Gpo => (gpo.id === id ? { ...gpo, gpoLinks: links } : gpo);
  client.setQueryData<GpoDetail>(queryKeys.gpos.detail(id), (gpo) => gpo && patch(gpo));
  client.setQueryData<GpoRow[]>(queryKeys.gpos.list, (gpos) => gpos?.map(patch));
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
      )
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

export function useLinkGpo() {
  return useDirectoryMutation(
    ({ id, ...link }: NewGpoLink) => api<LinksAnswer>(objectUrl('gpo', id, 'links'), { method: 'POST', json: link }),
    (client, { id }, answer) => setLinks(client, id, answer.data)
  );
}

/** Turns a link on or off, or changes "Enforced". `variables` of the mutation says which switch is moving. */
export function useUpdateGpoLink() {
  return useDirectoryMutation(
    ({ id, ...change }: { id: string; targetDN: string; enabled?: boolean; enforced?: boolean }) =>
      api<LinksAnswer>(objectUrl('gpo', id, 'links'), { method: 'PATCH', json: change }),
    (client, { id }, answer) => setLinks(client, id, answer.data)
  );
}

export function useUnlinkGpo() {
  return useDirectoryMutation(({ id, targetDN }: { id: string; targetDN: string }) =>
    api<void>(objectUrl('gpo', id, 'links'), { method: 'DELETE', params: { targetDN } })
  );
}
