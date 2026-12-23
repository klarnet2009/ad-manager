'use client';

import { Suspense, useEffect, useMemo, useRef, type KeyboardEvent } from 'react';
import { Maximize, ZoomIn, ZoomOut } from 'lucide-react';
import { Alert, EmptyState, ErrorState, FilterButton, IconButton, ListToolbar, OUTreePanel, PageHeader, SearchField, Tooltip } from '@/components/ui';
import { useListParams, useOpenObject } from '@/hooks';
import { containerPath, errorMessage, useOrgChart, useOus } from '@/lib/query';
import { matchesId } from '@/lib/types/dto';
import { buildChart, searchChart, type Person } from './chart';
import OrgChartLoading from './loading';
import OrgChart from './OrgChart';
import PersonInspector from './PersonInspector';
import { CANVAS_PAGE, ChartSkeleton } from './skeletons';
import { MAX_ZOOM, MIN_ZOOM, useChartView } from './useChartView';

const FILTERS = { ou: null } as const;
const SORT = { key: 'displayName', direction: 'asc' } as const;

export default function OrgChartPage() {
  return (
    <Suspense fallback={<OrgChartLoading />}>
      <People />
    </Suspense>
  );
}

const focusedCard = () => document.querySelector<HTMLElement>('#main-content [data-person][tabindex="0"]');

function People() {
  const list = useListParams({ filters: FILTERS, defaultSort: SORT });
  const { ou } = list.filters;
  const ous = useOus();
  const people = useOrgChart(ou);
  const view = useChartView();
  const { id, open, close } = useOpenObject();

  const chart = useMemo(() => people.data && buildChart(people.data.rows), [people.data]);
  const search = useMemo(() => (chart && list.search ? searchChart(chart, list.search) : null), [chart, list.search]);
  const openPerson = useMemo(() => (chart && id ? [...chart.people.values()].find(({ user }) => matchesId(user, id)) : undefined), [chart, id]);
  const openThe = (person: Person) => open(person.user.samAccountName);

  // The inspector is gone, and the focus belongs to the card again.
  const wasOpen = useRef(id);
  useEffect(() => {
    const isClosed = wasOpen.current && !id;
    wasOpen.current = id;
    if (!isClosed) return;
    const timer = setTimeout(() => {
      if (document.activeElement === document.body || document.activeElement?.closest('[data-inspector]')) focusedCard()?.focus({ preventScroll: true });
    }, 200);
    return () => clearTimeout(timer);
  }, [id]);

  const onSearchKeyDown = (e: KeyboardEvent) => {
    const first = search && [...search.matches][0];
    if (e.key === 'Enter' && first) openThe(chart!.people.get(first)!);
    else if (e.key === 'ArrowDown') focusedCard()?.focus();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const total = chart?.people.size ?? 0;
  const users = `${total.toLocaleString('en')} enabled ${total === 1 ? 'user' : 'users'}`;
  const scope = `only ${people.data?.limited ? `the first ${total.toLocaleString('en')} ` : ''}enabled users${ou ? ` in ${containerPath(ou)}` : ''}`;
  const zoomButton = (label: string, icon: React.ReactNode, onClick: () => void, isOff = false) => (
    <Tooltip content={label}>
      <IconButton variant="ghost" icon={icon} aria-label={label} disabled={isOff || !chart?.tops.length} onClick={onClick} />
    </Tooltip>
  );

  return (
    <div className={CANVAS_PAGE} aria-busy={people.isLoading || undefined}>
      <PageHeader title="Org chart" count={chart && (search ? `${search.matches.size.toLocaleString('en')} of ${users}` : users)} />
      <ListToolbar
        search={
          <div onKeyDownCapture={onSearchKeyDown}>
            <SearchField label="Search people" placeholder="Name, title or department" value={list.searchText} onChange={list.setSearchText} />
          </div>
        }
        actions={
          // Without reporting lines there is nothing to zoom.
          chart?.tops.length !== 0 && (
            <>
              {zoomButton('Zoom out', <ZoomOut aria-hidden="true" />, view.zoomOut, view.zoom <= MIN_ZOOM)}
              <span role="status" aria-label={`Zoom ${Math.round(view.zoom * 100)}%`} className="w-9 text-center text-xs text-[var(--color-text-secondary)] tabular-nums max-sm:hidden">
                {Math.round(view.zoom * 100)}%
              </span>
              {zoomButton('Zoom in', <ZoomIn aria-hidden="true" />, view.zoomIn, view.zoom >= MAX_ZOOM)}
              {zoomButton('Fit to window', <Maximize aria-hidden="true" />, view.fit)}
            </>
          )
        }
      >
        <FilterButton label="OU" valueLabel={ou && containerPath(ou)} onClear={() => list.setFilter('ou', undefined)}>
          {(done) => (
            <OUTreePanel
              ous={ous.data?.ous ?? []}
              isLoading={ous.isLoading}
              value={ou}
              clearLabel="Whole domain"
              onSelect={(dn) => {
                list.setFilter('ou', dn || undefined);
                done();
              }}
            />
          )}
        </FilterButton>
      </ListToolbar>

      <div className="-mx-[var(--page-x)] flex min-h-0 flex-1 flex-col border-t border-[var(--color-border-primary)]">
        {people.data?.limited && (
          <Alert variant="warning" className="mx-[var(--page-x)] my-2 shrink-0">
            Only the first {total.toLocaleString('en')} enabled users are loaded, so people and reporting lines are missing. Choose {ou ? 'a smaller OU' : 'an OU'} to see its whole chart.
          </Alert>
        )}
        {people.isError && !people.data ? (
          <ErrorState title="The org chart could not be loaded" message={errorMessage(people.error)} onRetry={() => void people.refetch()} />
        ) : !chart ? (
          <ChartSkeleton />
        ) : total === 0 ? (
          <EmptyState
            title={`No enabled users in ${ou ? containerPath(ou) : 'this domain'}`}
            secondaryAction={ou ? { label: 'Show the whole domain', onClick: () => list.setFilter('ou', undefined) } : undefined}
          />
        ) : search?.matches.size === 0 ? (
          <EmptyState title={`Nobody matches “${list.search}”${ou ? ` in ${containerPath(ou)}` : ''}`} secondaryAction={{ label: 'Clear search', onClick: () => list.setSearchText('') }} />
        ) : (
          // Another OU is another chart: it starts with its own zoom and open teams.
          <OrgChart key={ou} chart={chart} search={search} openPerson={openPerson} onOpen={openThe} view={view} />
        )}
      </div>

      <PersonInspector id={chart || people.isError ? id : null} person={openPerson} scope={scope} onClose={close} onOpen={openThe} />
    </div>
  );
}
