'use client';

/*
 * The shell: sidebar | page panel | inspector.
 *
 * CONTRACT FOR THE INSPECTOR
 * - `<div id="inspector-slot">` is always there, after the page panel in the
 *   same flex row, and React never puts anything into it. The slot has no box
 *   (display: contents), so what is portalled into it becomes a flex item of
 *   the row and gets the 8px gap by itself. Portal a <dialog> into it as well:
 *   it renders in the top layer and takes no room here.
 * - The Inspector owns its look:
 *     from 1280px  <aside className="inspector-panel flex min-h-0 w-[var(--inspector-width)] shrink-0 flex-col
 *                  overflow-hidden rounded-[var(--radius-xl)] bg-[var(--color-bg-primary)] shadow-[var(--shadow-ring)]">
 *     below        <dialog className="sheet …"> opened with showModal(). The dialog IS the panel, so set its
 *                  place, size and corners on it, not on a child.
 *   Both classes bring motion in and out (globals.css). For the exit of the
 *   aside set `data-leaving`, wait --duration-sheet-out, then unmount. The page
 *   panel takes its new width at once; it never animates.
 * - What a key opened or closed does not move: globals.css reads
 *   `<html data-input>`, which SurfaceEffects keeps. Nothing to do for it.
 *
 * CONTRACT FOR PAGES
 * - `<main id="main-content">` is the only thing that scrolls and the
 *   container `@container/workspace`. Sticky parts use `top: 0`.
 * - The side padding is --page-x (16, 20, 24px). For full width cancel it:
 *   `-mx-[var(--page-x)]`, and pad the first and last cell with --page-x.
 *
 * UNSAVED CHANGES
 * - Links of the shell, search results and Sign out in the account menu ask `mayLeave()` from
 *   ./leave first. An editor listens for that event; see there.
 *
 * SEARCH opens objects as `/dashboard/<users|groups|computers>?id=<id>` and
 * actions on a user as `&action=reset-password` or `&action=unlock`. The page
 * runs the action once and removes the parameter from the address. It runs only
 * what the search allowed before (lib/utils/address-action.ts).
 */

import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import { House, Menu, Monitor, Search, User, UsersRound, WifiOff } from 'lucide-react';
import { clsx } from 'clsx';
import Tooltip from '../ui/Tooltip';
import { useSession } from '@/lib/hooks/use-session';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { useSheetDrag } from '@/hooks/useSheetDrag';
import { dnsDomainFromBaseDn } from '@/lib/utils/dn-helpers';
import { AccountButton, AccountMenu } from './AccountMenu';
import BrandMark from './BrandMark';
import { mayGoToSignIn } from './leave';
import { NavList, ShellLink, isActive } from './navigation';
import SessionWarning, { loginAddress } from './SessionWarning';

const GlobalSearch = dynamic(() => import('../search/GlobalSearch'), { ssr: false });

const PHONE_ITEMS = [
  { label: 'Home', href: '/dashboard', icon: House },
  { label: 'Users', href: '/dashboard/users', icon: User },
  { label: 'Groups', href: '/dashboard/groups', icon: UsersRound },
  { label: 'Computers', href: '/dashboard/computers', icon: Monitor },
];

const RAIL_QUERY = '(min-width: 768px) and (max-width: 1279.98px)';
function subscribeToRail(onChange: () => void) {
  const query = window.matchMedia(RAIL_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}
const noSubscription = () => () => {};
const isApplePlatform = () => /Mac|iPhone|iPad/.test(navigator.platform);

/** Everything of the navigation on a phone, from below. Native modal dialog: focus, Escape and scrim are the browser's. */
function NavigationSheet({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const { sheet: ref, handle } = useSheetDrag<HTMLDialogElement>(onClose);
  const [mounted, setMounted] = useState(false);
  if (isOpen && !mounted) setMounted(true);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) dialog.showModal();
    if (!isOpen && dialog.open) dialog.close();
  }, [isOpen, ref]);

  return (
    <dialog
      ref={ref}
      aria-label="All pages"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current && e.clientY < ref.current.getBoundingClientRect().top) onClose();
      }}
      className="sheet fixed inset-x-0 top-auto bottom-0 m-0 max-h-[85dvh] w-full max-w-none flex-col overflow-hidden rounded-t-[var(--radius-2xl)] bg-[var(--color-bg-primary)] text-[var(--color-text-primary)] shadow-[var(--shadow-dialog)]"
    >
      <div className="flex h-7 shrink-0 cursor-grab touch-none items-center justify-center" {...handle}>
        <span className="h-1 w-9 rounded-full bg-[var(--color-press)]" />
      </div>
      <nav aria-label="All pages" className="min-h-0 overflow-y-auto px-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {mounted && <NavList variant="sheet" onNavigate={onClose} />}
      </nav>
    </dialog>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, error, expiresAt } = useSession();
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isNavOpen, setIsNavOpen] = useState(false);
  const isRail = useSyncExternalStore(subscribeToRail, () => window.matchMedia(RAIL_QUERY).matches, () => false);
  const isApple = useSyncExternalStore(noSubscription, isApplePlatform, () => false);
  const isOnline = useNetworkStatus();
  // The local administrator has no DN in the domain, so there is nothing to show.
  const domain = user?.dn ? dnsDomainFromBaseDn(user.dn) : null;

  // The cookie is HttpOnly, so only the server knows. A failed request is not a
  // sign-out: only an answer without a user is.
  useEffect(() => {
    if (!loading && !error && !user && mayGoToSignIn()) router.push(loginAddress());
  }, [loading, error, user, router]);

  const closeSearch = useCallback(() => setIsSearchOpen(false), []);
  const closeNav = useCallback(() => setIsNavOpen(false), []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'k') return;
      e.preventDefault();
      // A centred dialog may show a password that exists only there. Sheets are
      // for reading, so the search opens over them.
      if (document.querySelector('dialog[open]:not(.sheet):not([data-search])')) return;
      setIsSearchOpen((open) => !open);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const searchShortcut = isApple ? '⌘K' : 'Ctrl K';
  const searchProps = {
    type: 'button' as const,
    onClick: () => setIsSearchOpen(true),
    'aria-label': `Open global search (${isApple ? 'Command' : 'Control'}+K)`,
  };

  return (
    <div className="flex h-dvh overflow-hidden bg-[var(--color-bg-secondary)]">
      <aside className="flex w-[var(--sidebar-width)] shrink-0 flex-col p-2 max-xl:w-[var(--sidebar-collapsed-width)] max-md:hidden">
        <ShellLink
          href="/dashboard"
          aria-label="AD Manager home"
          className="flex h-11 shrink-0 items-center gap-2.5 rounded-[var(--radius-md)] px-1.5 max-xl:justify-center max-xl:px-0"
        >
          <BrandMark />
          <span className="min-w-0 max-xl:hidden">
            <span className="block text-sm leading-4 font-semibold tracking-[-0.01em] text-[var(--color-text-primary)]">AD Manager</span>
            {/* The line keeps its place while the session loads. */}
            <span className="block h-4 truncate text-xs text-[var(--color-text-tertiary)]">{domain}</span>
          </span>
        </ShellLink>

        <Tooltip content={`Search · ${searchShortcut}`} side="right" disabled={!isRail}>
          <button
            {...searchProps}
            className="mt-2 flex h-8 shrink-0 items-center gap-2.5 rounded-[var(--radius-md)] bg-[var(--color-bg-primary)] px-2 text-sm text-[var(--color-text-tertiary)] shadow-[var(--shadow-ring)] transition-[color,scale] duration-[var(--duration-press-out)] ease-out hover:text-[var(--color-text-primary)] active:scale-[var(--press-scale)] active:duration-[var(--duration-press-in)] max-xl:justify-center max-xl:px-0"
          >
            <Search className="size-4 shrink-0" aria-hidden="true" />
            <span className="max-xl:hidden">Search</span>
            <kbd aria-hidden="true" className="ms-auto font-sans text-xs max-xl:hidden">{searchShortcut}</kbd>
          </button>
        </Tooltip>

        <nav aria-label="Main" className="-mx-2 mt-2 min-h-0 flex-1 overflow-y-auto px-2 pt-1 pb-3">
          <NavList variant={isRail ? 'rail' : 'sidebar'} />
        </nav>

        <div className="min-h-10 shrink-0">{user && <AccountButton user={user} />}</div>
      </aside>

      <div className="relative flex min-w-0 flex-1 gap-[var(--panel-gap)] overflow-hidden p-[var(--panel-gap)] ps-0 max-md:p-0">
        <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-[var(--color-bg-primary)] md:rounded-[var(--radius-xl)] md:shadow-[var(--shadow-ring)]">
          <header className="flex h-13 shrink-0 items-center gap-1 border-b border-[var(--color-border-primary)] ps-4 pe-1.5 md:hidden">
            <ShellLink href="/dashboard" aria-label="AD Manager home" className="me-auto flex items-center gap-2.5 text-sm font-semibold">
              <BrandMark />
              AD Manager
            </ShellLink>
            <button {...searchProps} className="flex size-11 items-center justify-center rounded-[var(--radius-md)] text-[var(--color-text-secondary)] active:bg-[var(--color-press)]">
              <Search className="size-5" aria-hidden="true" />
            </button>
            {user && <AccountButton user={user} compact />}
          </header>

          {!isOnline && (
            <p
              role="status"
              className="flex min-h-9 shrink-0 items-center gap-2 border-b border-[var(--color-border-primary)] bg-[var(--color-tint-warning-bg)] px-[var(--page-x)] text-sm font-medium text-[var(--color-tint-warning-text)]"
            >
              <WifiOff className="size-4 shrink-0" aria-hidden="true" />
              You are offline. Changes cannot be saved.
            </p>
          )}

          <main
            id="main-content"
            tabIndex={-1}
            // `relative` keeps what is positioned in the page, such as a hidden checkbox, inside this scroller.
            className="@container/workspace relative min-h-0 flex-1 overflow-y-auto px-[var(--page-x)] pt-4 pb-24 outline-none md:pt-5 md:pb-8"
          >
            {children}
          </main>

          <nav
            aria-label="Primary"
            className="absolute inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-[var(--color-border-primary)] bg-[var(--material-chrome)] px-1 pt-1 pb-[max(4px,env(safe-area-inset-bottom))] [backdrop-filter:var(--material-blur)] md:hidden"
          >
            {PHONE_ITEMS.map(({ label, href, icon: Icon }) => (
              <PhoneTab key={href} active={isActive(pathname, href)} label={label} icon={<Icon aria-hidden="true" />} href={href} />
            ))}
            <PhoneTab
              label="More"
              icon={<Menu aria-hidden="true" />}
              // Lit when the current page is only reachable through this button.
              active={!PHONE_ITEMS.some((item) => isActive(pathname, item.href))}
              onClick={() => setIsNavOpen(true)}
              expanded={isNavOpen}
            />
          </nav>
        </div>

        <div id="inspector-slot" className="contents" />
      </div>

      {user && <AccountMenu user={user} />}
      <NavigationSheet isOpen={isNavOpen} onClose={closeNav} />
      <GlobalSearch isOpen={isSearchOpen} onClose={closeSearch} />
      {user && <SessionWarning expiresAt={expiresAt} />}
    </div>
  );
}

function PhoneTab({ active, label, icon, href, onClick, expanded }: {
  active: boolean;
  label: string;
  icon: React.ReactNode;
  href?: string;
  onClick?: () => void;
  expanded?: boolean;
}) {
  const className = clsx(
    'flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-[var(--radius-md)] text-[0.6875rem] font-medium active:bg-[var(--color-press)] [&_svg]:size-5',
    active ? 'text-[var(--color-text-primary)] [&_svg]:text-[var(--color-accent)]' : 'text-[var(--color-text-tertiary)]'
  );
  return href ? (
    <ShellLink href={href} aria-current={active ? 'page' : undefined} className={className}>
      {icon}
      {label}
    </ShellLink>
  ) : (
    <button type="button" onClick={onClick} aria-label="More pages" aria-haspopup="dialog" aria-expanded={expanded} className={className}>
      {icon}
      {label}
    </button>
  );
}
