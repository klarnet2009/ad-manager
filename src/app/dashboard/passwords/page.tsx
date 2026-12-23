'use client';

import { useState, useEffect, useCallback, useMemo, useRef, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  Key,
  CheckCircle2,
  MoreHorizontal,
  RefreshCw,
  ExternalLink,
} from 'lucide-react';
import {
  Button,
  Select,
  Badge,
  DataTable,
  type TableColumn,
  PageHeader,
  DropdownMenu,
  DropdownMenuItem,
  Alert,
} from '@/components/ui';
import DateTime from '@/components/ui/DateTime';
import ListFooter from '@/components/ui/ListFooter';
import SearchField from '@/components/ui/SearchField';
import ResetPasswordModal from '../users/ResetPasswordModal';
import { csrfFetch } from '@/lib/utils/csrf-client';
import { useInfiniteExpiringPasswords, queryKeys } from '@/lib/query';
import { useQueryClient } from '@tanstack/react-query';
import { usePermissions } from '@/lib/hooks/use-permissions';


interface UserPasswordInfo {
  id: string;
  displayName: string;
  samAccountName: string;
  email: string;
  passwordLastSet: string;
  passwordExpires: string;
  passwordNeverExpires: boolean;
  accountLocked: boolean;
  enabled: boolean;
  daysUntilExpiry: number;
  mustChangePassword: boolean;
}

// 0 lists only passwords that have already expired.
const WINDOWS = [0, 7, 14, 30, 90] as const;
type WindowDays = (typeof WINDOWS)[number];

// Days are whole days rounded down: -1 expired within the last day, 0 expires within 24 hours.
function daysLabel(days: number): string {
  if (days < 0) return days === -1 ? 'Expired' : `Expired ${Math.abs(days)} days ago`;
  if (days === 0) return 'Expires today';
  return `${days} day${days === 1 ? '' : 's'}`;
}

// Map one server-filtered page into UserPasswordInfo
// rows. The server already applied the expiry filter and computed
// `daysUntilExpiry` / `passwordExpiresAt`; this only normalizes shapes and
// derives the UAC-flag booleans (locked) for display. The server filter
// already excludes never-expires and must-change accounts, so those flags are
// false here.
function transformPage(items: any[]): UserPasswordInfo[] {
  const LOCKOUT = 0x0010;

  return items.map((u: any) => {
    const uac = u.userAccountControl || 0;
    const accountLocked = (uac & LOCKOUT) !== 0;

    const passwordLastSet = u.pwdLastSet ? new Date(u.pwdLastSet) : null;
    const passwordExpires = u.passwordExpiresAt ? new Date(u.passwordExpiresAt) : null;
    const daysUntilExpiry = typeof u.daysUntilExpiry === 'number' ? u.daysUntilExpiry : 0;

    return {
      id: u.dn,
      displayName: u.displayName || u.cn || '',
      samAccountName: u.samAccountName || '',
      email: u.mail || u.userPrincipalName || '',
      passwordLastSet: passwordLastSet ? passwordLastSet.toISOString() : '',
      passwordExpires: passwordExpires ? passwordExpires.toISOString() : '',
      passwordNeverExpires: false,
      accountLocked,
      enabled: true,
      daysUntilExpiry,
      mustChangePassword: false,
    };
  });
}

export default function PasswordExpiryPage() {
  return (
    <Suspense fallback={null}>
      <PasswordExpiryContent />
    </Suspense>
  );
}

function PasswordExpiryContent() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState('');
  const searchParams = useSearchParams();
  const daysParam = Number(searchParams.get('days') ?? 30);
  const windowDays: WindowDays = WINDOWS.find((d) => d === daysParam) ?? 30;
  const { can } = usePermissions();
  const canResetPasswords = can('canResetPasswords');
  const [sortBy, setSortBy] = useState<
    'displayName' | 'samAccountName' | 'passwordLastSet' | 'passwordExpires' | 'daysUntilExpiry'
  >('daysUntilExpiry');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  // Reset modal
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [resetUser, setResetUser] = useState<UserPasswordInfo | null>(null);

  // Domain policy
  const [policy, setPolicy] = useState<{ maxAgeDays: number | null } | null>(null);
  const [policyKnown, setPolicyKnown] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await csrfFetch('/api/domains/password-policy');
        if (cancelled) return;
        if (r.ok) {
          const p = await r.json();
          if (p && typeof p === 'object') {
            setPolicy({ maxAgeDays: p.maxAgeDays ?? null });
            setPolicyKnown(true);
          }
        }
      } catch {
        // The age in the subtitle is optional: leave it out rather than guess.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Debounce the search box so column-server
  // round-trips aren't fired on every keystroke (the term is part of the
  // query key).
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 300);
    return () => clearTimeout(t);
  }, [searchTerm]);

  // The directory is filtered SERVER-side to
  // accounts whose passwords expire within `windowDays` — only the relevant
  // accounts page back, no full-directory scan. The window/search/sort are
  // query-key params, so changing any one starts a fresh page-1 query.
  const {
    data,
    fetchNextPage,
    hasNextPage,
    isLoading,
    isFetching,
    isPlaceholderData,
    isFetchingNextPage,
    isError,
    isFetchNextPageError,
    error,
    refetch,
  } = useInfiniteExpiringPasswords({
    days: windowDays,
    search: debouncedSearch || undefined,
    sortBy,
    sortOrder,
  });

  const users = useMemo<UserPasswordInfo[]>(() => {
    if (!data) return [];
    return data.pages.flatMap((p) => transformPage(p.items as any[]));
  }, [data]);

  const lastPage = data?.pages[data.pages.length - 1];
  const totalIsEstimate = Boolean(lastPage?.totalIsEstimate);

  const loadError = isError && users.length === 0
    ? error instanceof Error
      ? error.message
      : 'Check your connection, then try again.'
    : null;

  const refreshUsers = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: queryKeys.passwords.all });
    queryClient.invalidateQueries({ queryKey: queryKeys.users.all });
    refetch();
  }, [queryClient, refetch]);

  // Infinite-scroll sentinel — mirrors users/page.tsx.
  const observerRef = useRef<IntersectionObserver | null>(null);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (observerRef.current) {
      observerRef.current.disconnect();
    }
    observerRef.current = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && hasNextPage && !isFetchingNextPage && !isError) {
          fetchNextPage();
        }
      },
      { threshold: 0.1 }
    );
    if (loadMoreRef.current) {
      observerRef.current.observe(loadMoreRef.current);
    }
    return () => {
      if (observerRef.current) {
        observerRef.current.disconnect();
      }
    };
  }, [hasNextPage, isFetchingNextPage, isError, fetchNextPage]);

  // The server already filtered (window + search)
  // and sorted, so render the rows directly — no client-side filter/sort.
  const sortedUsers = users;

  const handleSort = (key: string, direction: 'asc' | 'desc') => {
    setSortBy(key as typeof sortBy);
    setSortOrder(direction);
  };

  const handleResetPassword = (user: UserPasswordInfo) => {
    setResetUser(user);
    setIsResetModalOpen(true);
  };

  const columns: TableColumn<UserPasswordInfo>[] = [
    {
      key: 'displayName',
      header: 'Display name',
      sortable: true,
      render: (_v, user) => (
        <Link
          href={`/dashboard/users?id=${encodeURIComponent(user.samAccountName)}`}
          className="text-sm font-medium text-[var(--color-text-primary)] hover:text-[var(--color-text-link)] hover:underline"
        >
          {user.displayName || user.samAccountName}
        </Link>
      ),
    },
    {
      key: 'samAccountName',
      header: 'Account',
      sortable: true,
      render: (_v, user) => (
        <span className="text-sm font-mono text-[var(--color-text-secondary)] tabular-nums">
          {user.samAccountName}
        </span>
      ),
    },
    {
      key: 'daysUntilExpiry',
      header: 'Time left',
      sortable: true,
      numeric: true,
      render: (_v, user) =>
        user.daysUntilExpiry <= 7 ? (
          <Badge variant="warning" size="sm">{daysLabel(user.daysUntilExpiry)}</Badge>
        ) : (
          <span className="text-sm tabular-nums text-[var(--color-text-secondary)]">
            {daysLabel(user.daysUntilExpiry)}
          </span>
        ),
    },
    {
      key: 'passwordExpires',
      header: 'Expires',
      sortable: true,
      numeric: true,
      render: (_v, user) => (
        <span className="text-sm text-[var(--color-text-secondary)] tabular-nums">
          <DateTime value={user.passwordExpires} />
        </span>
      ),
    },
    {
      key: 'passwordLastSet',
      header: 'Last set',
      sortable: true,
      numeric: true,
      mobilePriority: 'hidden',
      render: (_v, user) => (
        <span className="text-sm text-[var(--color-text-secondary)] tabular-nums">
          <DateTime value={user.passwordLastSet} />
        </span>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      width: '48px',
      render: (_v, user) => (
        <div onClick={(e) => e.stopPropagation()} className="flex justify-end">
          <DropdownMenu
            align="end"
            aria-label={`Actions for ${user.displayName}`}
            trigger={
              <button
                type="button"
                aria-label={`Actions for ${user.displayName}`}
                className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-md)] text-[var(--color-text-tertiary)] hover:bg-[var(--color-bg-hover)] hover:text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)]"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
            }
          >
            {canResetPasswords && (
              <DropdownMenuItem
                icon={<Key className="h-4 w-4" />}
                onSelect={() => handleResetPassword(user)}
              >
                Reset password
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              icon={<ExternalLink className="h-4 w-4" />}
              onSelect={() =>
                router.push(
                  `/dashboard/users?id=${encodeURIComponent(user.samAccountName)}`
                )
              }
            >
              Open user
            </DropdownMenuItem>
          </DropdownMenu>
        </div>
      ),
    },
  ];

  // Domain policy disables expiry: nothing can expire, so there is no list to show.
  const policyDisablesExpiry = policyKnown && policy?.maxAgeDays === null;

  // keepPreviousData: rows of the previous window must not be read as the new one.
  const isStale = isLoading || Boolean(isPlaceholderData);
  const total = lastPage?.total;
  const subtitle = policyDisablesExpiry
    ? undefined
    : [
        isStale
          ? 'Loading…'
          : !loadError && total !== undefined
            ? `${totalIsEstimate ? 'At least ' : ''}${total} account${total === 1 ? '' : 's'}${debouncedSearch ? ' found' : ''}`
            : null,
        policy?.maxAgeDays ? `Maximum password age ${policy.maxAgeDays} days` : null,
      ]
        .filter(Boolean)
        .join(' · ');

  const windowText =
    windowDays === 0 ? 'No passwords have expired' : `No passwords expire in the next ${windowDays} days`;

  return (
    <div>
      <PageHeader
        title="Password expiry"
        subtitle={subtitle && <span className="tabular-nums">{subtitle}</span>}
        actions={
          !policyDisablesExpiry && (
            <Button
              variant="outline"
              leftIcon={<RefreshCw className="h-4 w-4" />}
              isLoading={isFetching && !isLoading && !isFetchingNextPage}
              onClick={refreshUsers}
            >
              Refresh
            </Button>
          )
        }
      />

      {policyDisablesExpiry ? (
        <Alert
          variant="info"
          className="mt-6"
          title="Passwords never expire"
          description="The domain default password policy has no maximum password age, so no accounts have expiring passwords."
        />
      ) : (
        <>
          <div className="mb-3 mt-6 flex items-center gap-3">
            <SearchField
              label="Search accounts"
              value={searchTerm}
              onChange={setSearchTerm}
              className="min-w-0 flex-1 md:w-72 md:flex-none"
            />
            <Select
              aria-label="Expiry window"
              value={String(windowDays)}
              onChange={(e) =>
                router.replace(`/dashboard/passwords?days=${e.target.value}`, { scroll: false })
              }
              containerClassName="w-36 flex-none md:w-48"
            >
              <option value="0">Expired only</option>
              <option value="7">Next 7 days</option>
              <option value="14">Next 14 days</option>
              <option value="30">Next 30 days</option>
              <option value="90">Next 90 days</option>
            </Select>
          </div>

          <DataTable<UserPasswordInfo>
            columns={columns}
            data={sortedUsers}
            keyExtractor={(u) => u.id}
            isLoading={isStale}
            error={loadError}
            errorTitle="Expiring passwords could not be loaded"
            onRetry={() => refetch()}
            onSort={handleSort}
            sortKey={sortBy}
            sortDirection={sortOrder}
            emptyIcon={
              debouncedSearch ? undefined : (
                <CheckCircle2 className="h-6 w-6 text-[var(--color-tint-success-text)]" />
              )
            }
            emptyMessage={debouncedSearch ? 'No accounts match' : windowText}
            emptyAction={debouncedSearch ? { label: 'Clear search', onClick: () => setSearchTerm('') } : undefined}
            emptyDescription={
              debouncedSearch
                ? `Nothing matched "${debouncedSearch}" in this window.`
                : windowDays === 90
                  ? undefined
                  : 'Choose a longer window to look further ahead.'
            }
          />

          <ListFooter
            ref={loadMoreRef}
            isLoadingMore={isFetchingNextPage}
            error={
              isError && users.length > 0
                ? isFetchNextPageError
                  ? 'More rows could not be loaded.'
                  : 'The list could not be refreshed.'
                : null
            }
            onRetry={() => (isFetchNextPageError ? fetchNextPage() : refetch())}
          />
        </>
      )}

      <ResetPasswordModal
        isOpen={isResetModalOpen}
        onClose={() => setIsResetModalOpen(false)}
        user={resetUser}
        onSuccess={refreshUsers}
      />
    </div>
  );
}
