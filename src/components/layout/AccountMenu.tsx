'use client';

import { useState } from 'react';
import { ChevronsUpDown, LogOut, Settings } from 'lucide-react';
import { clsx } from 'clsx';
import { SegmentedControl, useToast } from '../ui';
import { useTheme, type Theme } from '../ui/ThemeContext';
import { csrfFetch } from '@/lib/utils/csrf-client';
import type { SessionUser } from '@/lib/hooks/use-session';
import { forgetOus } from '@/lib/utils/last-ou';
import { initials } from '@/lib/utils/person-name';
import { mayLeave } from './leave';
import { PASSKEYS, ShellLink } from './navigation';

const MENU_ID = 'account-menu';
const ROLE_LABELS: Record<string, string> = { admin: 'Administrator', operator: 'Operator', read_only: 'Read-only' };
const THEMES: { value: Theme; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
];
const ITEM =
  'flex h-8 w-full items-center gap-2.5 rounded-[var(--radius-sm)] px-2 text-sm font-medium text-[var(--color-text-primary)] transition-colors duration-[var(--duration-fast)] hover:bg-[var(--color-nav-hover)] active:bg-[var(--color-press)] pointer-coarse:h-11 [&_svg]:size-4 [&_svg]:text-[var(--color-text-secondary)]';

const roleLabel = (user: SessionUser) => ROLE_LABELS[user.role] ?? 'User';
const closeMenu = () => document.getElementById(MENU_ID)?.hidePopover?.();

/** Ends the session. A failure keeps the person here and says so. */
export function useSignOut() {
  const { addToast } = useToast();
  return async () => {
    try {
      const res = await csrfFetch('/api/auth/logout', { method: 'POST' });
      // 401: the session was already over.
      if (!res.ok && res.status !== 401) throw new Error(`logout ${res.status}`);
    } catch {
      addToast('error', 'Check your connection and try again.', { title: 'You are still signed in' });
      return;
    }
    // The theme and the columns belong to the browser and stay. What was searched and used belongs to the person.
    forgetOus();
    try {
      sessionStorage.clear();
    } catch {
      /* Private windows may refuse storage, and then nothing is in it. */
    }
    // A new document, not a route change: nothing that was read for this person stays in memory.
    window.location.assign('/login');
  };
}

/**
 * The account button. The sidebar and the phone's top bar each have one; CSS
 * shows one of them, so they can share the anchor name of the one menu.
 */
export function AccountButton({ user, compact = false }: { user: SessionUser; compact?: boolean }) {
  return (
    <button
      type="button"
      popoverTarget={MENU_ID}
      style={{ anchorName: `--${MENU_ID}` } as React.CSSProperties}
      aria-label={`Account menu for ${user.displayName}`}
      className={clsx(
        'flex items-center rounded-[var(--radius-md)] text-start transition-[background-color,scale] duration-[var(--duration-press-out)] ease-out hover:bg-[var(--color-nav-hover)] active:scale-[var(--press-scale)] active:duration-[var(--duration-press-in)]',
        compact ? 'size-11 justify-center' : 'w-full gap-2.5 p-1.5 max-xl:justify-center'
      )}
    >
      <span
        aria-hidden="true"
        className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[var(--color-press)] text-[0.6875rem] font-semibold text-[var(--color-text-secondary)]"
      >
        {initials(user.displayName)}
      </span>
      {!compact && (
        <>
          <span className="min-w-0 flex-1 max-xl:hidden">
            <span className="block truncate text-sm leading-4 font-medium text-[var(--color-text-primary)]">{user.displayName}</span>
            <span className="block truncate text-xs text-[var(--color-text-secondary)]">{roleLabel(user)}</span>
          </span>
          <ChevronsUpDown className="me-1 size-3.5 shrink-0 text-[var(--color-text-tertiary)] max-xl:hidden" aria-hidden="true" />
        </>
      )}
    </button>
  );
}

/**
 * Not `role="menu"`: the panel mixes links with the theme choice, and a menu
 * would promise arrow keys that this content cannot honour. Tab moves between
 * the controls, Escape and a click outside close it.
 */
export function AccountMenu({ user }: { user: SessionUser }) {
  const { theme, setTheme } = useTheme();
  const signOut = useSignOut();
  const [leaving, setLeaving] = useState(false);

  const handleSignOut = async () => {
    closeMenu();
    const go = async () => {
      setLeaving(true);
      await signOut();
      setLeaving(false);
    };
    if (mayLeave(go)) await go();
  };

  return (
    <div
      id={MENU_ID}
      popover="auto"
      aria-label={`Account: ${user.displayName}`}
      className="anchored-popover w-60 rounded-[var(--radius-lg)] border-0 bg-[var(--color-bg-raised)] p-1 text-[var(--color-text-primary)] shadow-[var(--shadow-menu)]"
      style={{
        positionAnchor: `--${MENU_ID}`,
        insetBlockEnd: 'anchor(start)',
        insetInlineStart: 'anchor(start)',
        positionTryFallbacks: 'flip-block, flip-inline, flip-block flip-inline',
      } as React.CSSProperties}
    >
      <div className="px-2 pt-1.5 pb-2">
        <p className="truncate text-sm font-medium">{user.displayName}</p>
        <p className="truncate text-xs text-[var(--color-text-tertiary)]">
          <span className="font-mono">{user.samAccountName}</span> · {roleLabel(user)}
        </p>
      </div>
      <div className="px-1 pb-1.5">
        <SegmentedControl aria-label="Theme" size="sm" fullWidth options={THEMES} value={theme} onValueChange={setTheme} />
      </div>
      <div className="mx-2 my-1 h-px bg-[var(--color-border-primary)]" />
      <ShellLink href={PASSKEYS.href} onNavigate={closeMenu} className={ITEM}>
        <PASSKEYS.icon aria-hidden="true" />
        {PASSKEYS.label}
      </ShellLink>
      <ShellLink href="/dashboard/settings" onNavigate={closeMenu} className={ITEM}>
        <Settings aria-hidden="true" />
        Settings
      </ShellLink>
      <div className="mx-2 my-1 h-px bg-[var(--color-border-primary)]" />
      <button type="button" onClick={handleSignOut} disabled={leaving} className={ITEM}>
        <LogOut aria-hidden="true" />
        Sign out
      </button>
    </div>
  );
}
