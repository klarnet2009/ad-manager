'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { EventSentence } from '@/app/dashboard/audit/useAuditColumns';
import { timeLeft } from '@/app/dashboard/passwords/time-left';
import { useUserActions } from '@/app/dashboard/users/useUserActions';
import LoadFailure from '@/components/layout/LoadFailure';
import { Button, DateTime } from '@/components/ui';
import { useUserRights, type UserAction } from '@/components/users/useUserRights';
import type { InfiniteList } from '@/hooks/useInfiniteList';
import { useAuditList, useExpiringPasswords, useUserList } from '@/lib/query';
import type { UserRow } from '@/lib/types/dto';
import { formatDateTime } from '@/lib/utils/ad-time';
import { HomeRow, HomeSkeleton, QuietLink } from './HomeList';

const DAYS = 7;
const SHOWN = 5;

interface Check {
  key: string;
  title: string;
  /** Said when nothing was found. */
  clear: string;
  /** Said when the check failed. */
  failure: string;
  href: string;
  list: InfiniteList<any>;
  rows: ReactNode;
}

/**
 * What waits for a person: critical events, locked accounts and the passwords
 * that expire next, with the action that solves it in the row. "Nothing needs
 * attention" appears only when every check of this role has answered.
 */
export default function NeedsAttention({ isDirectoryDown }: { isDirectoryDown: boolean }) {
  const rights = useUserRights();
  const mayReadLog = rights.can('canViewAuditLogs');
  const { run, running, dialogs } = useUserActions({ openDn: undefined, onDeleted: () => {}, onMoved: () => {} });
  const critical = useAuditList({ days: DAYS, severity: ['critical'], source: 'app' }, { enabled: mayReadLog });
  const locked = useUserList({ status: 'locked', sortBy: 'displayName', sortOrder: 'asc' });
  const expiring = useExpiringPasswords({ days: DAYS, expired: false, sortBy: 'daysUntilExpiry', sortOrder: 'asc' });

  const action = (user: UserRow, wanted: UserAction, label: string, variant: 'outline' | 'ghost') =>
    rights.offers(wanted) && (
      <Button
        variant={variant}
        size="sm"
        // Its text ends on the edge of the page, like the link above it.
        className={variant === 'ghost' ? '-me-2.5' : undefined}
        aria-label={`${label}: ${user.name}`}
        disabledReason={rights.reason(wanted, user)}
        isLoading={running?.dn === user.dn && running.action === wanted}
        onClick={() => run(wanted, user)}
      >
        {label}
      </Button>
    );

  const checks: Check[] = [];
  if (mayReadLog) {
    checks.push({
      key: 'critical',
      title: `Critical events in the last ${DAYS} days`,
      clear: `No critical events in the last ${DAYS} days.`,
      failure: 'Critical events could not be read.',
      href: '/dashboard/audit?severity=critical',
      list: critical,
      rows: critical.rows.slice(0, SHOWN).map((event) => (
        <HomeRow key={event.id} href={`/dashboard/audit?severity=critical&id=${encodeURIComponent(event.id)}`}>
          <span className="flex items-center gap-3 text-sm text-[var(--color-text-secondary)] @max-xl/workspace:flex-col @max-xl/workspace:items-start @max-xl/workspace:gap-0 @max-xl/workspace:py-2">
            <span className="min-w-0 flex-1 truncate @max-xl/workspace:line-clamp-2 @max-xl/workspace:whitespace-normal"><EventSentence event={event} /></span>
            <span className="shrink-0 text-xs text-[var(--color-text-tertiary)]"><DateTime value={event.timestamp} /></span>
          </span>
        </HomeRow>
      )),
    });
  }
  if (!isDirectoryDown) {
    checks.push(
      {
        key: 'locked',
        title: 'Locked accounts',
        clear: 'No locked accounts.',
        failure: 'Locked accounts could not be read.',
        href: '/dashboard/users?status=locked',
        list: locked,
        rows: locked.rows.slice(0, SHOWN).map((user) => (
          <UserLine key={user.id} user={user} action={action(user, 'unlock', 'Unlock', 'outline')}>
            {user.lockedAt ? <>Locked <DateTime value={user.lockedAt} /></> : 'Locked'}
          </UserLine>
        )),
      },
      {
        key: 'expiring',
        title: 'Passwords that expire next',
        clear: `No passwords expire in the next ${DAYS} days.`,
        failure: 'Password expiry could not be checked.',
        href: `/dashboard/passwords?days=${DAYS}`,
        list: expiring,
        rows: expiring.rows.slice(0, SHOWN).map((user) => {
          const left = timeLeft(user.passwordExpiresAt);
          return (
            <UserLine key={user.id} user={user} action={action(user, 'reset-password', 'Reset password', 'ghost')}>
              <span title={formatDateTime(user.passwordExpiresAt)}>{left ? `in ${left.text}` : '—'}</span>
            </UserLine>
          );
        }),
      }
    );
  }

  const box = useFocusAfterRemoval();
  const open = checks.filter(({ list }) => list.isLoading || list.error || list.rows.length > 0);
  const isSettling = open.length > 0 && open.every(({ list }) => list.isLoading);

  const clear = checks.map((check) => check.clear).join(' ');

  return (
    <div ref={box}>
      {isSettling ? (
        <HomeSkeleton rows={6} />
      ) : checks.length > 0 && open.length === 0 ? (
        isDirectoryDown ? (
          <p className="py-3 text-sm text-[var(--color-text-secondary)]">{clear}</p>
        ) : (
          <div data-quiet="" className="flex min-h-[var(--row-h)] items-start gap-2 py-3 text-sm">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[var(--color-tint-success-text)]" aria-hidden="true" />
            <p className="text-pretty text-[var(--color-text-secondary)]">
              <span className="me-2 font-medium text-[var(--color-text-primary)]">Nothing needs attention</span>
              {clear}
            </p>
          </div>
        )
      ) : (
        <div className="space-y-4">
          {open.map(({ key, title, failure, href, list, rows }) => (
            <div key={key}>
              <div className="flex h-8 items-center justify-between gap-3 border-b border-[var(--color-border-primary)]">
                <h3 className="text-xs font-medium text-[var(--color-text-tertiary)]">
                  {title}
                  {list.countLabel && !list.isLoading && <span className="ms-1.5 font-normal tabular-nums">{list.countLabel}</span>}
                </h3>
                {(list.total ?? 0) > SHOWN && <QuietLink href={href} label="Show all" what={title} />}
              </div>
              {list.isLoading ? <HomeSkeleton rows={2} /> : <ul>{rows}</ul>}
              {list.error && <LoadFailure text={list.failed === 'list' ? failure : `${failure} This may be out of date.`} onRetry={list.retry} />}
            </div>
          ))}
        </div>
      )}
      {dialogs}
    </div>
  );
}

function UserLine({ user, action, children }: { user: UserRow; action: ReactNode; children: ReactNode }) {
  return (
    <HomeRow href={`/dashboard/users?id=${encodeURIComponent(user.samAccountName)}`} action={action}>
      <span className="grid items-baseline gap-x-3 text-sm @xl/workspace:grid-cols-[minmax(0,1fr)_9.5rem] @max-xl/workspace:py-2">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="truncate font-medium text-[var(--color-text-primary)]">{user.name}</span>
          <span className="truncate font-mono text-xs text-[var(--color-text-tertiary)] @max-xl/workspace:hidden">{user.samAccountName}</span>
        </span>
        <span className="truncate tabular-nums text-[var(--color-text-secondary)] @max-xl/workspace:text-xs">{children}</span>
      </span>
    </HomeRow>
  );
}

/** An account that was unlocked or got a new password leaves the list, and the button that was pressed goes with it: the next one gets the focus. */
function useFocusAfterRemoval() {
  const box = useRef<HTMLDivElement>(null);
  const last = useRef<{ element: HTMLElement; index: number } | null>(null);
  useEffect(() => {
    const node = box.current;
    if (!node) return;
    const buttons = () => [...node.querySelectorAll<HTMLElement>('li button')];
    const onFocus = (event: FocusEvent) => {
      const element = event.target as HTMLElement;
      // A dialog was opened from a row, and that row is where the focus belongs afterwards.
      if (element.closest('dialog')) return;
      last.current = { element, index: buttons().indexOf(element) };
    };
    const moveOn = () => {
      const active = document.activeElement;
      const isLost = !active || active === document.body || active.closest('dialog:not([open])') !== null;
      if (!isLost || !last.current || last.current.element.isConnected) return;
      const { index } = last.current;
      last.current = null;
      const next = buttons();
      (next[Math.min(Math.max(index, 0), next.length - 1)] ?? node.closest('section')?.querySelector<HTMLElement>('h2'))?.focus();
    };
    const observer = new MutationObserver(moveOn);
    node.addEventListener('focusin', onFocus);
    observer.observe(node, { childList: true, subtree: true });
    // The row can go while a dialog is open. The event does not bubble, so it is caught on its way down.
    document.addEventListener('close', moveOn, true);
    return () => {
      node.removeEventListener('focusin', onFocus);
      observer.disconnect();
      document.removeEventListener('close', moveOn, true);
    };
  }, []);
  return box;
}
