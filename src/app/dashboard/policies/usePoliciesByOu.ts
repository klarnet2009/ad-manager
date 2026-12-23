'use client';

import { useMemo } from 'react';
import { matchesPolicy } from '@/components/policies/policy-text';
import { containerPath, gpoKey, useOus, type useGpos, usePoliciesByOu as useOuPolicies } from '@/lib/query';
import type { GpoRow, GpoStatus } from '@/lib/types/dto';

/** One link, in the group of the OU that it is on. */
export interface OuLinkRow {
  key: string;
  gpoId: string;
  gpoName: string;
  /** undefined: the policy is not in the list of this domain. */
  gpo?: GpoRow;
  targetDN: string;
  /** "Staff / Sales" */
  path: string;
  /** The OU takes only enforced policies from above. */
  isBlocked: boolean;
  order: number;
  enabled: boolean;
  enforced: boolean;
}

const byText = (a: string, b: string) => a.localeCompare(b);

/** The rows of the view by OU, and what the search finds that has no row: OUs and policies without a link. */
export function usePoliciesByOu({ gpos, search, status, enabled }: { gpos: ReturnType<typeof useGpos>; search: string; status?: GpoStatus; enabled: boolean }) {
  const query = useOuPolicies({ enabled });
  const ous = useOus({ enabled });
  const term = search.trim().toLowerCase();

  const found = useMemo<OuLinkRow[]>(() => {
    const byId = new Map(gpos.data?.map((gpo) => [gpoKey(gpo.id), gpo]));
    const blocked = new Set(ous.data?.ous.filter((ou) => ou.blocksInheritance).map((ou) => ou.dn.toLowerCase()));
    return (query.data ?? [])
      .map((target) => ({ ...target, path: containerPath(target.targetDN) }))
      .sort((a, b) => Number(b.targetType === 'domain') - Number(a.targetType === 'domain') || byText(a.path, b.path))
      .flatMap(({ targetDN, path, links }) =>
        links
          .map((link) => ({
            ...link,
            gpo: byId.get(gpoKey(link.gpoId)),
            key: `${targetDN} ${gpoKey(link.gpoId)}`,
            targetDN,
            path,
            isBlocked: blocked.has(targetDN.toLowerCase()),
          }))
          .filter(({ gpo, gpoName }) => !term || path.toLowerCase().includes(term) || (gpo ? matchesPolicy(gpo, term) : gpoName.toLowerCase().includes(term)))
      );
  }, [query.data, ous.data, gpos.data, term]);
  const rows = useMemo(() => found.filter(({ gpo }) => !status || gpo?.status === status), [found, status]);

  const withoutLinks = useMemo(() => {
    if (!term || !query.data) return { ous: [], policies: [] };
    const linked = new Set(query.data.map((target) => target.targetDN.toLowerCase()));
    return {
      ous: (ous.data?.ous ?? [])
        .filter((ou) => !linked.has(ou.dn.toLowerCase()))
        .map((ou) => containerPath(ou.dn))
        .filter((path) => path.toLowerCase().includes(term))
        .sort(byText),
      policies: (gpos.data ?? [])
        .filter((gpo) => gpo.gpoLinks?.length === 0 && (!status || gpo.status === status) && matchesPolicy(gpo, term))
        .map((gpo) => gpo.name)
        .sort(byText),
    };
  }, [query.data, ous.data, gpos.data, status, term]);

  // The status is known only from the list of policies, and the search also needs what has no link.
  const needsPolicies = !!status || !!term;
  const failed = [query, ...(status ? [gpos] : [])].find((one) => one.isError && !one.data);
  return {
    query,
    rows,
    /** Links that the search finds and the status filter takes away. */
    hiddenByStatus: found.length - rows.length,
    withoutLinks,
    ous,
    failed,
    isLoading: query.isLoading || (needsPolicies && gpos.isLoading) || (!!term && ous.isLoading),
  };
}
