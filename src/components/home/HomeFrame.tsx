'use client';

import type { ReactNode } from 'react';
import { PageHeader } from '@/components/ui';
import type { DashboardStats } from '@/lib/types/dto';
import { usePermissions } from '@/lib/hooks/use-permissions';
import DirectoryCounts from './DirectoryCounts';
import { HomeSection, HomeSkeleton } from './HomeList';

interface HomeFrameProps {
  status?: ReactNode;
  actions?: ReactNode;
  stats?: DashboardStats;
  /** Nothing is known yet: the numbers are bars. */
  isLoading?: boolean;
  attention?: ReactNode;
  activity?: ReactNode;
}

/**
 * The layout of the home page. Without content it is its own placeholder, so
 * nothing moves when the page comes. While something waits it stands beside the
 * past; on a day without (`data-quiet`) that is one line, and the past takes
 * the whole width.
 */
export default function HomeFrame({ status = 'Checking the directory…', actions, stats, isLoading = true, attention, activity }: HomeFrameProps) {
  const { can } = usePermissions();
  const mayReadLog = can('canViewAuditLogs');

  return (
    // The order on a phone: what waits, then the numbers, then the past.
    <div className={`group/home flex flex-col ${mayReadLog ? 'max-w-[100rem]' : 'max-w-[60rem]'}`}>
      <PageHeader title="Home" subtitle={status} actions={actions} />
      <div className="mt-5 @max-xl/workspace:order-2 @max-xl/workspace:mt-6">
        <DirectoryCounts stats={stats} isLoading={isLoading} />
      </div>
      <div className={`contents @4xl/workspace:mt-6 @4xl/workspace:grid ${mayReadLog ? '@4xl/workspace:grid-cols-[minmax(0,1fr)_minmax(18rem,26rem)] @4xl/workspace:gap-x-12 @4xl/workspace:has-data-quiet:mt-3 @4xl/workspace:has-data-quiet:grid-cols-1' : ''}`}>
        <div className="mt-5 min-w-0 @max-xl/workspace:order-1 @4xl/workspace:mt-0">
          <HomeSection id="attention" title="Needs attention">
            {attention ?? <HomeSkeleton rows={6} />}
          </HomeSection>
        </div>
        {mayReadLog && (
          <div className="mt-6 min-w-0 @max-xl/workspace:order-3 @4xl/workspace:mt-0 @4xl/workspace:group-has-data-quiet/home:mt-4">
            <HomeSection id="activity" title="Recent activity" link={{ href: '/dashboard/audit', label: 'Show all' }}>
              {activity ?? <HomeSkeleton rows={6} twoLines />}
            </HomeSection>
          </div>
        )}
      </div>
    </div>
  );
}
