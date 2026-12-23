'use client';

import { Folder, Globe } from 'lucide-react';
import { Alert, Button, DataTable, StatusBadge, type TableColumn } from '@/components/ui';
import PolicyStatus from '@/components/policies/PolicyStatus';
import { errorMessage } from '@/lib/query';
import { rdnType } from '@/lib/utils/dn-helpers';
import type { OuLinkRow, usePoliciesByOu } from './usePoliciesByOu';

const NO = <span className="text-[var(--color-text-tertiary)]">No</span>;

const COLUMNS: TableColumn<OuLinkRow>[] = [
  {
    key: 'gpoName',
    header: 'Policy',
    mobile: 'title',
    render: (_value, { gpo, gpoId, gpoName, enabled }) =>
      gpo ? (
        <span title={gpo.name} className={enabled && gpo.status !== 'All Disabled' ? undefined : 'font-normal text-[var(--color-text-secondary)]'}>
          {gpo.name}
        </span>
      ) : (
        // The link is there, and the list of this domain has no such policy.
        <span title={gpoName}>{gpoName === gpoId ? <>Unknown policy <span className="font-mono text-xs font-normal">{gpoId}</span></> : gpoName}</span>
      ),
  },
  {
    key: 'order',
    header: 'Link order',
    width: '7rem',
    numeric: true,
    mobile: 'subtitle',
    // On a phone there is no header to say what the number is.
    render: (order, { enforced }) => (
      <>
        <span className="md:hidden">Link order </span>
        {order}
        {enforced && <span className="md:hidden"> · Enforced</span>}
      </>
    ),
  },
  {
    key: 'enabled',
    header: 'Link',
    width: '8rem',
    mobile: 'trailing',
    render: (enabled) => <StatusBadge status={enabled ? 'active' : 'disabled'} />,
  },
  { key: 'enforced', header: 'Enforced', width: '7rem', mobile: 'hidden', render: (enforced) => (enforced ? <span className="text-[var(--color-text-primary)]">Yes</span> : NO) },
  {
    key: 'status',
    header: 'Policy status',
    width: '14.5rem',
    hideBelow: 'md',
    mobile: 'hidden',
    render: (_value, { gpo }) => (gpo ? <PolicyStatus status={gpo.status} /> : '—'),
  },
];

const NAMED_AT_MOST = 5;
const nameSome = (names: string[]) => names.slice(0, NAMED_AT_MOST).join(', ') + (names.length > NAMED_AT_MOST ? ` and ${names.length - NAMED_AT_MOST} more` : '');

interface PoliciesByOuProps {
  view: ReturnType<typeof usePoliciesByOu>;
  openKey: string | null;
  onOpen: (row: OuLinkRow) => void;
  search: string;
  /** The filter in words, "all settings disabled". */
  statusLabel?: string;
  onClear?: () => void;
}

/** Every link in the domain, grouped by the OU that it is on. */
export default function PoliciesByOu({ view, openKey, onOpen, search, statusLabel, onClear }: PoliciesByOuProps) {
  const { rows, hiddenByStatus, withoutLinks, ous, failed, isLoading } = view;
  /** What the search finds without a link. It is there, and only its link is not. */
  const found = [
    withoutLinks.ous.length > 0 && `No policy is linked directly to ${nameSome(withoutLinks.ous)}`,
    withoutLinks.policies.length > 0 && `${nameSome(withoutLinks.policies)} ${withoutLinks.policies.length === 1 ? 'is' : 'are'} not linked to the domain or an OU`,
  ].filter((text): text is string => !!text);
  const withStatus = statusLabel ? ` with the status “${statusLabel}”` : '';

  let empty: { title: string; text?: string };
  if (hiddenByStatus > 0 && search) {
    empty = { title: `No link that matches “${search}” is to a policy${withStatus}`, text: `${hiddenByStatus} ${hiddenByStatus === 1 ? 'link matches' : 'links match'} without the status filter.` };
  } else if (found.length > 0) {
    empty = { title: found.join('. '), text: withoutLinks.ous.length > 0 ? 'Policies of the domain and of OUs above can still apply there.' : undefined };
  } else {
    empty = { title: search ? `No ${ous.data ? 'OU' : 'linked OU'} or policy matches “${search}”` : `No OU has a policy${withStatus} linked to it` };
  }

  return (
    <>
      {/* It starts where the first column starts. */}
      <p className="px-2.5 pt-1 pb-2 text-pretty text-[var(--color-text-secondary)]">
        Direct links only. Policies of the domain and of OUs above apply too, unless an OU blocks inheritance. Enforced ones apply even then.
      </p>
      {ous.isError && !ous.data && (
        <Alert variant="warning" className="mb-2" action={<Button variant="outline" size="xs" onClick={() => void ous.refetch()}>Try again</Button>}>
          The OUs could not be loaded, so blocked inheritance and OUs without a link are not shown.
        </Alert>
      )}
      <DataTable
        label="Policies by OU"
        columns={COLUMNS}
        data={rows}
        keyExtractor={(row) => row.key}
        groupLabel={(row) => row.targetDN}
        groupHeading={({ path, targetDN, isBlocked }) => {
          // The icons of the OU tree.
          const Icon = rdnType(targetDN) === 'DC' ? Globe : Folder;
          return (
            <span title={targetDN} className="flex items-center gap-2">
              <Icon className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>
                <span className="text-[var(--color-text-secondary)]">{path}</span>
                {isBlocked && ' · Inheritance blocked'}
              </span>
            </span>
          );
        }}
        openId={openKey}
        onRowClick={onOpen}
        isLoading={isLoading}
        error={failed ? errorMessage(failed.error) : null}
        errorTitle="The policy links could not be loaded"
        onRetry={() => void failed?.refetch()}
        emptyMessage={empty.title}
        emptyDescription={empty.text}
        emptyAction={onClear && { label: 'Clear filters', onClick: onClear }}
      />
      {!isLoading && !failed && rows.length > 0 && found.length > 0 && (
        <p className="px-2.5 py-4 text-pretty text-[var(--color-text-secondary)]">{found.join('. ')}.</p>
      )}
    </>
  );
}
