'use client';

import { useMemo } from 'react';
import { Link2 } from 'lucide-react';
import { DateTime, IconButton, Tooltip, type TableColumn } from '@/components/ui';
import PolicyStatus from '@/components/policies/PolicyStatus';
import { linksText, NO_LINKS_READ } from '@/components/policies/policy-text';
import type { GpoLink, GpoRow } from '@/lib/types/dto';
import { POLICY_COLUMNS } from './columns';

const quiet = (text: string, title?: string) => (
  <span title={title} className="text-[var(--color-text-tertiary)]">
    {text}
  </span>
);

function LinkedTo({ links }: { links: GpoLink[] | null }) {
  if (!links) return quiet('Unknown', NO_LINKS_READ);
  if (links.length === 0) return quiet('Not linked');
  const [first, second] = links;
  return (
    <span title={linksText(links)}>
      {[first, second].filter(Boolean).map((link, index) => (
        <span key={link.targetDN}>
          {index > 0 && ', '}
          {link.targetName}
          {!link.enabled && quiet(' (disabled)')}
        </span>
      ))}
      {links.length > 2 && ` +${links.length - 2}`}
    </span>
  );
}

/** `onLink` must be stable; without it the person may only read. */
export function usePolicyColumns(onLink?: (gpo: GpoRow) => void): TableColumn<GpoRow>[] {
  return useMemo(() => {
    const cells: Record<string, TableColumn<GpoRow>['render']> = {
      name: (_value, gpo) => (
        <span title={gpo.name} className={gpo.status === 'All Disabled' ? 'font-normal text-[var(--color-text-secondary)]' : undefined}>
          {gpo.name}
        </span>
      ),
      description: (value) => (value ? <span title={value}>{value}</span> : quiet('—')),
      links: (_value, gpo) => <LinkedTo links={gpo.gpoLinks} />,
      status: (value) => <PolicyStatus status={value} />,
      modified: (value) => <DateTime value={value} />,
      actions: (_value, gpo) => {
        const reason = gpo.gpoLinks ? undefined : NO_LINKS_READ;
        return (
          <Tooltip content={reason ?? 'Link to OU'}>
            <IconButton
              variant="ghost"
              size="sm"
              icon={<Link2 aria-hidden="true" />}
              aria-label={`Link ${gpo.name} to an OU`}
              aria-disabled={reason ? true : undefined}
              onClick={() => reason || onLink?.(gpo)}
            />
          </Tooltip>
        );
      },
    };
    return POLICY_COLUMNS.filter(({ key }) => onLink || key !== 'actions').map((column) => ({ ...column, render: cells[column.key] }));
  }, [onLink]);
}
