'use client';

import { Suspense, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Alert, Button, DataTable, FilterButton, ListToolbar, PageHeader, SearchField, SegmentedControl } from '@/components/ui';
import LinkPolicyDialog from '@/components/policies/LinkPolicyDialog';
import PolicyInspector from '@/components/policies/PolicyInspector';
import { matchesPolicy, POLICY_STATUS_OPTIONS } from '@/components/policies/policy-text';
import { requestLeave, useDialog, useListParams, useOpenObject, type SortState } from '@/hooks';
import { writeUrl } from '@/hooks/urlState';
import { usePermissions } from '@/lib/hooks/use-permissions';
import { errorMessage, gpoKey, useGpos } from '@/lib/query';
import { GPO_STATUS_FLAGS, type GpoRow, type GpoStatus } from '@/lib/types/dto';
import PoliciesLoading from './loading';
import PoliciesByOu from './PoliciesByOu';
import { usePoliciesByOu, type OuLinkRow } from './usePoliciesByOu';
import { usePolicyColumns } from './usePolicyColumns';

const FILTERS = { status: Object.keys(GPO_STATUS_FLAGS) as GpoStatus[] } as const;
const DEFAULT_SORT = { key: 'name', direction: 'asc' } as const;
const VIEWS = [
  { value: 'policy', label: 'By policy' },
  { value: 'ou', label: 'By OU' },
] as const;

export default function PoliciesPage() {
  return (
    <Suspense fallback={<PoliciesLoading />}>
      <Policies />
    </Suspense>
  );
}

/** Links that could not be read come last: their number is not zero. */
function sortPolicies(gpos: GpoRow[], { key, direction }: SortState): GpoRow[] {
  const sign = direction === 'desc' ? -1 : 1;
  const byName = (a: GpoRow, b: GpoRow) => a.name.localeCompare(b.name);
  return [...gpos].sort((a, b) => {
    if (key === 'links') {
      if (!a.gpoLinks || !b.gpoLinks) return Number(!a.gpoLinks) - Number(!b.gpoLinks) || byName(a, b);
      return sign * (a.gpoLinks.length - b.gpoLinks.length) || byName(a, b);
    }
    if (key === 'modified') return sign * (a.modified ?? '').localeCompare(b.modified ?? '') || byName(a, b);
    if (key === 'status') return sign * (GPO_STATUS_FLAGS[a.status] - GPO_STATUS_FLAGS[b.status]) || byName(a, b);
    return sign * byName(a, b);
  });
}

function Policies() {
  const { can } = usePermissions();
  const canManage = can('canManageGroupPolicies');
  const byOu = useSearchParams().get('view') === 'ou';
  const list = useListParams({ filters: FILTERS, defaultSort: DEFAULT_SORT });
  const { status } = list.filters;
  const { id, open, close } = useOpenObject();
  const linkDialog = useDialog<GpoRow>();

  const gpos = useGpos();
  const rows = useMemo(
    () => sortPolicies((gpos.data ?? []).filter((gpo) => (!status || gpo.status === status) && matchesPolicy(gpo, list.search)), list.sort),
    [gpos.data, status, list.search, list.sort]
  );
  const ouView = usePoliciesByOu({ gpos, search: list.search, status, enabled: byOu });
  const columns = usePolicyColumns(canManage ? linkDialog.open : undefined);

  // The open policy. By OU it can be in several rows, and the one that was pressed is the open one.
  const [pressedKey, setPressedKey] = useState<string | null>(null);
  const isOpen = (gpoId: string) => !!id && gpoKey(gpoId) === gpoKey(id);
  const openPolicy = (gpoId: string, then?: () => void) =>
    requestLeave(() => {
      then?.();
      open(gpoKey(gpoId));
    });
  const openLink = (row: OuLinkRow) => (isOpen(row.gpoId) ? setPressedKey(row.key) : openPolicy(row.gpoId, () => setPressedKey(row.key)));
  const openLinkRow = ouView.rows.find((row) => row.key === pressedKey && isOpen(row.gpoId)) ?? ouView.rows.find((row) => isOpen(row.gpoId));
  const index = byOu ? ouView.rows.findIndex((row) => row === openLinkRow) : rows.findIndex((gpo) => isOpen(gpo.id));
  const step = (by: 1 | -1) => {
    const to = index + by;
    if (index < 0 || to < 0 || to >= (byOu ? ouView.rows : rows).length) return undefined;
    return () => (byOu ? openLink(ouView.rows[to]) : openPolicy(rows[to].id));
  };

  const statusLabel = POLICY_STATUS_OPTIONS.find((option) => option.value === status)?.label.toLowerCase();
  const what = `policy${statusLabel ? ` with the status “${statusLabel}”` : ''}`;
  const onClear = list.isFiltered ? list.clear : undefined;
  const count = byOu ? ouView.query.data && `${ouView.rows.length.toLocaleString('en')} ${ouView.rows.length === 1 ? 'link' : 'links'}` : gpos.data && rows.length.toLocaleString('en');
  const stale = byOu ? ouView.query : gpos;

  return (
    <>
      <PageHeader
        title="Group Policies"
        count={count}
        actions={<SegmentedControl aria-label="View" options={[...VIEWS]} value={byOu ? 'ou' : 'policy'} onValueChange={(view) => writeUrl({ view: view === 'ou' ? 'ou' : undefined })} />}
      />
      <ListToolbar
        search={
          <SearchField
            label={byOu ? 'Search OUs and policies' : 'Search policies'}
            placeholder={byOu ? 'OU or policy' : 'Name, description or ID'}
            value={list.searchText}
            onChange={list.setSearchText}
          />
        }
      >
        <FilterButton label="Status" options={POLICY_STATUS_OPTIONS} value={status} onChange={(value) => list.setFilter('status', value)} />
      </ListToolbar>

      {stale.isError && stale.data && (
        <Alert variant="warning" className="mb-2" action={<Button variant="outline" size="xs" onClick={() => void stale.refetch()}>Try again</Button>}>
          This list may be out of date: {errorMessage(stale.error)}
        </Alert>
      )}
      {byOu ? (
        <PoliciesByOu view={ouView} openKey={openLinkRow?.key ?? null} onOpen={openLink} search={list.search} statusLabel={statusLabel} onClear={onClear} />
      ) : (
        <DataTable
          label="Group Policies"
          columns={columns}
          data={rows}
          keyExtractor={(gpo) => gpo.id}
          openId={rows[index]?.id ?? null}
          onRowClick={(gpo) => openPolicy(gpo.id)}
          onSort={list.setSort}
          sortKey={list.sort.key}
          sortDirection={list.sort.direction}
          isLoading={gpos.isLoading}
          error={gpos.isError && !gpos.data ? errorMessage(gpos.error) : null}
          errorTitle="Group Policies could not be loaded"
          onRetry={() => void gpos.refetch()}
          emptyMessage={`No ${what}${list.search ? ` matches “${list.search}”` : ''}`}
          emptyDescription={list.isFiltered ? undefined : 'Policies are created in the Group Policy Management Console.'}
          emptyAction={onClear && { label: 'Clear filters', onClick: onClear }}
        />
      )}

      <PolicyInspector
        id={id}
        row={gpos.data?.find((gpo) => isOpen(gpo.id))}
        onClose={close}
        onPrevious={step(-1)}
        onNext={step(1)}
        canManage={canManage}
        canSeeHistory={can('canViewAuditLogs')}
        onLink={linkDialog.open}
      />
      {linkDialog.item && <LinkPolicyDialog key={linkDialog.key} isOpen={linkDialog.isOpen} onClose={linkDialog.close} gpo={linkDialog.item} />}
    </>
  );
}
