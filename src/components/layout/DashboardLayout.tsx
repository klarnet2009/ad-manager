'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
    Shield, Users, UsersRound, Monitor, FolderTree,
    LayoutDashboard, ClipboardList, LogOut, Search, Clock, Network, Menu, X, Settings, ShieldCheck, ChevronDown, Palette, Lock, AlertTriangle
} from 'lucide-react';
import { useState, useEffect, useRef, useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import ThemeToggle from '../ui/ThemeToggle';
import { Button, Modal, useToast } from '../ui';
import { csrfFetch, resetCsrfToken } from '@/lib/utils/csrf-client';
import { useSession, clearSessionCache } from '@/lib/hooks/use-session';
import { usePermissions, type Permission } from '@/lib/hooks/use-permissions';
import { useFocusTrap, useEscapeKey, useNetworkStatus } from '@/hooks';

const GlobalSearch = dynamic(() => import('../search/GlobalSearch'), { ssr: false });


// Navigation is grouped into labeled sections rather than a flat list.
const navSections: { label: string | null; items: { label: string; href: string; icon: typeof Users; permission?: Permission }[] }[] = [
    {
        label: null, // Overview — no header, the product's home
        items: [{ label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard }],
    },
    {
        label: 'Directory',
        items: [
            { label: 'Users', href: '/dashboard/users', icon: Users },
            { label: 'Groups', href: '/dashboard/groups', icon: UsersRound },
            { label: 'Computers', href: '/dashboard/computers', icon: Monitor },
            { label: 'Organizational units', href: '/dashboard/structure', icon: FolderTree },
            { label: 'Org chart', href: '/dashboard/org-chart', icon: Network },
        ],
    },
    {
        label: 'Governance',
        items: [
            { label: 'Group Policies', href: '/dashboard/policies', icon: ShieldCheck },
            { label: 'Policies by OU', href: '/dashboard/policies/by-ou', icon: FolderTree },
            { label: 'Password expiry', href: '/dashboard/passwords', icon: Clock },
            { label: 'Security', href: '/dashboard/security', icon: Lock },
        ],
    },
    {
        label: 'System',
        items: [
            { label: 'Audit log', href: '/dashboard/audit', icon: ClipboardList, permission: 'canViewAuditLogs' },
            { label: 'Settings', href: '/dashboard/settings', icon: Settings },
        ],
    },
];

const mobilePrimaryItems = [
    { label: 'Home', href: '/dashboard', icon: LayoutDashboard },
    { label: 'Users', href: '/dashboard/users', icon: Users },
    { label: 'Groups', href: '/dashboard/groups', icon: UsersRound },
    { label: 'Computers', href: '/dashboard/computers', icon: Monitor },
];

interface DashboardLayoutProps {
    children: React.ReactNode;
    pageTitle?: string;
}

const ROLE_LABELS: Record<string, string> = { admin: 'Administrator', operator: 'Operator', read_only: 'Read-only' };

// The longest match wins, so "Policies by OU" does not also light up "Group Policies".
function activeHref(pathname: string): string | undefined {
    return navSections
        .flatMap((section) => section.items.map((item) => item.href))
        .filter((href) => pathname === href || (href !== '/dashboard' && pathname.startsWith(`${href}/`)))
        .sort((a, b) => b.length - a.length)[0];
}

const noSubscription = () => () => {};
const isApplePlatform = () => /Mac|iPhone|iPad/.test(navigator.platform);

const desktopNavigationQuery = '(min-width: 768px)';

function subscribeToDesktopNavigation(onStoreChange: () => void) {
    const mediaQuery = window.matchMedia(desktopNavigationQuery);
    mediaQuery.addEventListener('change', onStoreChange);
    return () => mediaQuery.removeEventListener('change', onStoreChange);
}

function getDesktopNavigationSnapshot() {
    return window.matchMedia(desktopNavigationQuery).matches;
}

export default function DashboardLayout({ children, pageTitle }: DashboardLayoutProps) {
    const pathname = usePathname();
    const router = useRouter();
    const { addToast } = useToast();
    const { user, loading: sessionLoading, error: sessionError, expiresAt: sessionExpiresAt } = useSession();
    const { can } = usePermissions();
    const [isSearchOpen, setIsSearchOpen] = useState(false);
    const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
    const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
    const isDesktopNavigation = useSyncExternalStore(
        subscribeToDesktopNavigation,
        getDesktopNavigationSnapshot,
        () => false
    );
    const isNavigationInteractive = isDesktopNavigation || isMobileMenuOpen;
    const usesCommandKey = useSyncExternalStore(noSubscription, isApplePlatform, () => false);
    const currentHref = activeHref(pathname);
    const roleLabel = ROLE_LABELS[user?.role ?? ''] ?? 'User';

    // Trap focus inside the mobile drawer while open. The hook also
    // restores focus to whatever was focused before opening (the hamburger),
    // satisfying the "focus returns to trigger" requirement.
    const mobileDrawerRef = useFocusTrap(isMobileMenuOpen) as React.RefObject<HTMLElement | null>;
    // Escape key closes the drawer.
    useEscapeKey(() => setIsMobileMenuOpen(false), isMobileMenuOpen);

    // HttpOnly cookie is the source of truth. If /api/auth/session
    // returns no user (401), redirect to /login.
    useEffect(() => {
        // A failed request is not a sign-out: only an answer without a user is.
        if (sessionLoading || sessionError) return;
        if (!user) {
            router.push('/login');
        }
    }, [sessionLoading, sessionError, user, router]);

    // Keyboard shortcut for search
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
                e.preventDefault();
                setIsSearchOpen(true);
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, []);

    // Network status monitoring
    const isOnline = useNetworkStatus();

    // Proactive Session Expiration Warning
    const [extendedExpiresAt, setExtendedExpiresAt] = useState<number | null>(null);
    const expiresAt = Math.max(sessionExpiresAt ?? 0, extendedExpiresAt ?? 0) || null;
    const warningDismissed = useRef(false);
    const [showSessionWarning, setShowSessionWarning] = useState(false);
    const [isExtendingSession, setIsExtendingSession] = useState(false);
    const [remainingSeconds, setRemainingSeconds] = useState<number>(0);

    useEffect(() => {
        if (!expiresAt || !user) return;

        const interval = setInterval(() => {
            const now = Date.now();
            const remainingMs = expiresAt - now;
            const remainingSec = Math.max(0, Math.floor(remainingMs / 1000));
            setRemainingSeconds(remainingSec);

            // Warning at <= 120 seconds (2 minutes)
            if (remainingMs <= 120000 && remainingMs > 0) {
                if (!warningDismissed.current) setShowSessionWarning(true);
            } else if (remainingMs <= 0) {
                setShowSessionWarning(false);
                clearSessionCache();
                router.push('/login?redirect=' + encodeURIComponent(pathname));
            }
        }, 1000);

        return () => clearInterval(interval);
    }, [expiresAt, user, pathname, router]);

    const handleExtendSession = async () => {
        setIsExtendingSession(true);
        try {
            const res = await csrfFetch('/api/auth/session', { method: 'POST' });
            if (res.ok) {
                const data = await res.json();
                clearSessionCache();
                const newExpiry = new Date(data.expiresAt).getTime();
                setExtendedExpiresAt(newExpiry);
                // At the maximum session length the end does not move, so do not warn again.
                warningDismissed.current = newExpiry - Date.now() <= 120000;
                setShowSessionWarning(false);
            } else if (res.status === 401) {
                clearSessionCache();
                router.push('/login?redirect=' + encodeURIComponent(pathname));
            } else {
                // For example 503: the directory cannot be asked, but the session is still valid.
                addToast('error', 'The session could not be extended. Try again.');
            }
        } catch {
            addToast('error', 'The session could not be extended. Check your connection and try again.');
        } finally {
            setIsExtendingSession(false);
        }
    };

    const handleLogout = async () => {
        try {
            await csrfFetch('/api/auth/logout', { method: 'POST' });
            resetCsrfToken();
            clearSessionCache();
            router.push('/login');
        } catch (error) {
            console.error('Logout error:', error);
        }
    };

    return (
        <div className="flex h-screen bg-[var(--color-bg-secondary)]">
            {/* Mobile Sidebar Overlay */}
            <div
                className={`fixed inset-0 z-40 bg-[var(--color-overlay-backdrop)] transition-opacity duration-[var(--duration-sheet)] ease-[var(--ease-spring)] md:hidden ${isMobileMenuOpen ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
                onClick={() => setIsMobileMenuOpen(false)}
                aria-hidden="true"
            />

            {/* Sidebar - Hidden on mobile by default */}
            <aside
                ref={mobileDrawerRef as React.RefObject<HTMLElement>}
                inert={!isNavigationInteractive || undefined}
                aria-hidden={!isNavigationInteractive || undefined}
                className={`
                    fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] flex-col rounded-t-[var(--radius-2xl)] bg-[var(--color-bg-primary)] shadow-[var(--shadow-2xl)] transition-transform duration-[var(--duration-sheet)] ease-[var(--ease-spring)] motion-reduce:transition-none
                    md:static md:max-h-none md:w-[var(--sidebar-collapsed-width)] md:translate-y-0 md:rounded-none md:border-r md:border-[var(--color-border-primary)] md:bg-[var(--color-sidebar)] md:shadow-none md:transition-none xl:w-[var(--sidebar-width)]
                    ${isMobileMenuOpen ? 'translate-y-0' : 'translate-y-full'}
                `}
            >
                <div className="flex h-14 shrink-0 items-center justify-between px-4 md:px-2 xl:px-4">
                    <Link
                        href="/dashboard"
                        onClick={() => setIsMobileMenuOpen(false)}
                        aria-label="AD Manager home"
                        className="flex items-center gap-2.5 md:w-full md:justify-center xl:w-auto xl:justify-start"
                    >
                        <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--color-primary-600)]">
                            <Shield className="h-4 w-4 text-white" aria-hidden="true" />
                        </div>
                        <span className="text-base font-semibold tracking-tight text-[var(--color-text-primary)] md:hidden xl:inline">AD Manager</span>
                    </Link>
                    {/* Close button for mobile */}
                    <button
                        onClick={() => setIsMobileMenuOpen(false)}
                        className="inline-flex min-h-11 min-w-11 items-center justify-center p-2 text-[var(--color-text-tertiary)] hover:bg-[var(--color-nav-hover)] rounded-lg md:hidden"
                        aria-label="Close navigation menu"
                    >
                        <X className="h-5 w-5" aria-hidden="true" />
                    </button>
                </div>

                <nav id="main-navigation" aria-label="Main" className="flex-1 space-y-5 overflow-y-auto px-3 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))] md:px-2 xl:px-3">
                    {navSections.map((section, si) => (
                        <div key={section.label ?? `section-${si}`}>
                            {section.label && (
                                <p className="mb-1 px-3 text-xs font-medium text-[var(--color-text-tertiary)] md:hidden xl:block">
                                    {section.label}
                                </p>
                            )}
                            <ul className="space-y-0.5">
                                {section.items.filter((item) => !item.permission || can(item.permission)).map((item) => {
                                    const Icon = item.icon;
                                    const isActive = item.href === currentHref;

                                    return (
                                        <li key={item.href}>
                                            <Link
                                                href={item.href}
                                                onClick={() => setIsMobileMenuOpen(false)}
                                                aria-current={isActive ? 'page' : undefined}
                                                aria-label={item.label}
                                                title={item.label}
                                                className={`relative flex min-h-11 items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors md:justify-center md:px-2 xl:min-h-0 xl:justify-start xl:px-3 ${isActive
                                                    ? 'bg-[var(--color-nav-active)] font-semibold text-[var(--color-tint-primary-text)]'
                                                    : 'font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-nav-hover)] hover:text-[var(--color-text-primary)] active:bg-[var(--color-nav-active)]'
                                                    }`}
                                            >
                                                <Icon className="h-[18px] w-[18px] flex-shrink-0" aria-hidden="true" />
                                                <span className="md:hidden xl:inline">{item.label}</span>
                                            </Link>
                                        </li>
                                    );
                                })}
                            </ul>
                        </div>
                    ))}
                </nav>

            </aside>

            {/* Main content - marked inert while mobile drawer is open so
                focus and AT cannot reach the background. React 19 supports the
                native `inert` attribute; cast to any to satisfy older TS lib.dom. */}
            <div
                className="workspace relative flex w-full flex-1 flex-col overflow-hidden"
                {...({ inert: isMobileMenuOpen ? '' : undefined } as any)}
                aria-hidden={isMobileMenuOpen}
            >
                {/* Offline Persistent Banner */}
                {!isOnline && (
                    <div
                        role="status"
                        aria-live="polite"
                        className="bg-[var(--color-tint-warning-bg)] border-b border-[var(--color-badge-warning-border)] px-4 py-2 text-center text-sm font-medium text-[var(--color-tint-warning-text)] flex items-center justify-center gap-2"
                    >
                        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>You are currently offline. Changes will not be saved.</span>
                    </div>
                )}

                {/* No layout height of its own: the workspace scrolls underneath it. */}
                <header className="chrome-header relative z-30 -mb-14 flex h-14 shrink-0 items-center justify-between px-3 md:px-5 xl:px-6">

                    <button
                        onClick={() => setIsSearchOpen(true)}
                        className="flex h-9 min-w-0 max-w-sm flex-1 items-center gap-2 rounded-[var(--radius-lg)] bg-[var(--color-nav-hover)] px-3 text-sm text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-nav-active)] max-md:min-h-11 xl:max-w-md"
                        aria-label={`Open global search (${usesCommandKey ? 'Command' : 'Control'}+K)`}
                    >
                        <Search className="h-4 w-4" aria-hidden="true" />
                        <span className="hidden sm:inline">Global search…</span>
                        <span className="sm:hidden">Search…</span>
                        <kbd aria-hidden="true" className="ms-auto hidden font-sans text-xs text-[var(--color-text-tertiary)] sm:inline">
                            {usesCommandKey ? '⌘K' : 'Ctrl K'}
                        </kbd>
                    </button>
                    
                    {user && (
                        <div className="ms-4">
                            <button
                                type="button"
                                popoverTarget="account-menu"
                                style={{ anchorName: '--account-menu' } as React.CSSProperties}
                                aria-expanded={isAccountMenuOpen}
                                aria-controls="account-menu"
                                aria-label={`Account menu for ${user.displayName}`}
                                className="flex min-h-11 min-w-11 items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-[var(--color-nav-hover)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)]"
                            >
                                <div className="h-8 w-8 rounded-full bg-[var(--color-tint-primary-bg)] flex items-center justify-center flex-shrink-0">
                                    <span className="text-sm font-medium text-[var(--color-tint-primary-text)]">
                                        {user.displayName.split(' ').map(n => n[0]).join('').slice(0, 2)}
                                    </span>
                                </div>
                                <div className="hidden md:block text-left">
                                    <p className="text-sm font-medium text-[var(--color-text-primary)] leading-tight">{user.displayName}</p>
                                    <p className="text-xs text-[var(--color-text-secondary)] leading-tight">{roleLabel}</p>
                                </div>
                                <ChevronDown className="h-4 w-4 text-[var(--color-text-tertiary)]" aria-hidden="true" />
                            </button>

                            {/* Not a `role="menu"`: this panel mixes a profile
                                block, a theme control and navigation, and an
                                ARIA menu would promise arrow-key navigation
                                between menuitems that this content cannot
                                honour. It is a plain popover panel — Tab moves
                                between its controls, Escape and light-dismiss
                                come from `popover="auto"`. */}
                            <div
                                id="account-menu"
                                popover="auto"
                                aria-label={`Account: ${user.displayName}`}
                                onToggle={(e) => setIsAccountMenuOpen((e as unknown as ToggleEvent).newState === 'open')}
                                className="anchored-popover material-panel min-w-[14rem] rounded-[var(--radius-xl)] border border-[var(--color-border-secondary)] p-0 shadow-[var(--shadow-xl)]"
                                style={{
                                    positionAnchor: '--account-menu',
                                    insetBlockStart: 'anchor(end)',
                                    insetInlineStart: 'auto',
                                    insetInlineEnd: 'anchor(end)',
                                    positionTryFallbacks: 'flip-block',
                                } as React.CSSProperties}
                            >
                                <div className="px-4 py-3 flex items-center gap-3 border-b border-[var(--color-border-primary)]">
                                    <div className="h-9 w-9 rounded-full bg-[var(--color-tint-primary-bg)] flex items-center justify-center flex-shrink-0" aria-hidden="true">
                                        <span className="text-sm font-medium text-[var(--color-tint-primary-text)]">
                                            {user.displayName.split(' ').map(n => n[0]).join('').slice(0, 2)}
                                        </span>
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-sm font-medium text-[var(--color-text-primary)] truncate">{user.displayName}</p>
                                        <p className="text-xs text-[var(--color-text-secondary)] truncate">
                                            {roleLabel}
                                        </p>
                                    </div>
                                </div>
                                <div className="px-4 py-3 border-b border-[var(--color-border-primary)]">
                                    <div className="flex items-center gap-2 mb-2 text-xs font-medium text-[var(--color-text-secondary)]">
                                        <Palette className="h-3.5 w-3.5" aria-hidden="true" />
                                        Theme
                                    </div>
                                    <ThemeToggle />
                                </div>
                                <Link
                                    href="/dashboard/settings"
                                    onClick={() => document.getElementById('account-menu')?.hidePopover()}
                                    className="flex w-full items-center gap-2 px-4 py-2 text-sm text-[var(--color-text-primary)] hover:bg-[var(--color-nav-hover)]"
                                >
                                    <Settings className="h-4 w-4" aria-hidden="true" />
                                    Settings
                                </Link>
                                <div className="border-t border-[var(--color-border-primary)] mt-1 pt-1">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            document.getElementById('account-menu')?.hidePopover();
                                            handleLogout();
                                        }}
                                        className="flex w-full items-center gap-2 px-4 py-2 text-sm text-[var(--color-tint-error-text)] hover:bg-[var(--color-nav-hover)]"
                                    >
                                        <LogOut className="h-4 w-4" aria-hidden="true" />
                                        Sign out
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}
                </header>
                
                <main
                    id="main-content"
                    className="workspace-scroll flex-1 scroll-pt-16 overflow-y-auto px-4 pt-18 pb-24 @container/workspace md:px-5 md:pb-8 xl:px-6 xl:pt-20"
                    tabIndex={-1}
                >
                    {pageTitle && <h1 className="sr-only">{pageTitle}</h1>}
                    {children}
                </main>

                <nav
                    aria-label="Mobile primary"
                    className="material-chrome fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 px-1 pb-[max(4px,env(safe-area-inset-bottom))] pt-1 shadow-[0_-1px_0_var(--material-edge)] md:hidden"
                >
                    {mobilePrimaryItems.map((item) => {
                        const Icon = item.icon;
                        const isActive = item.href === currentHref;
                        return (
                            <Link
                                key={item.href}
                                href={item.href}
                                aria-current={isActive ? 'page' : undefined}
                                className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-[var(--radius-md)] px-1 text-[0.6875rem] font-medium ${isActive
                                    ? 'text-[var(--color-tint-primary-text)]'
                                    : 'text-[var(--color-text-tertiary)]'
                                    }`}
                            >
                                <Icon className="h-5 w-5" aria-hidden="true" />
                                <span>{item.label}</span>
                            </Link>
                        );
                    })}
                    <button
                        type="button"
                        onClick={() => setIsMobileMenuOpen(true)}
                        // Lit when the current page is only reachable through this button.
                        className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-[var(--radius-md)] px-1 text-[0.6875rem] font-medium ${mobilePrimaryItems.some((item) => item.href === currentHref)
                            ? 'text-[var(--color-text-tertiary)]'
                            : 'text-[var(--color-tint-primary-text)]'
                            }`}
                        aria-label="Open all navigation"
                        aria-expanded={isMobileMenuOpen}
                        aria-controls="main-navigation"
                    >
                        <Menu className="h-5 w-5" aria-hidden="true" />
                        <span>More</span>
                    </button>
                </nav>
            </div>

            {/* Global Search Modal */}
            <GlobalSearch isOpen={isSearchOpen} onClose={() => setIsSearchOpen(false)} />

            {/* Session Expiration Warning Modal */}
            <Modal
                isOpen={showSessionWarning}
                onClose={() => {
                    warningDismissed.current = true;
                    setShowSessionWarning(false);
                }}
                title="Session expires soon"
                description="Unsaved changes are lost when it ends."
                size="sm"
                footer={
                    <>
                        <Button variant="ghost" onClick={handleLogout}>
                            Sign out
                        </Button>
                        <Button
                            variant="primary"
                            onClick={handleExtendSession}
                            isLoading={isExtendingSession}
                        >
                            Stay signed in
                        </Button>
                    </>
                }
            >
                <div className="space-y-3 py-2">
                    <p className="text-sm text-[var(--color-text-secondary)]">
                        For security reasons, your session will automatically end in{' '}
                        <span className="font-semibold text-[var(--color-text-primary)] tabular-nums">
                            {Math.floor(remainingSeconds / 60)}:{(remainingSeconds % 60).toString().padStart(2, '0')}
                        </span>
                        .
                    </p>
                </div>
            </Modal>
        </div>
    );
}
