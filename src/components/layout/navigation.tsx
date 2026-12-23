'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  ClipboardList, Fingerprint, FolderTree, House, Hourglass, Monitor, Network, ScrollText, Settings, User, UsersRound,
  type LucideIcon,
} from 'lucide-react';
import { clsx } from 'clsx';
import Tooltip from '../ui/Tooltip';
import { usePermissions, type Permission } from '@/lib/hooks/use-permissions';
import { mayLeave } from './leave';

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  permission?: Permission;
}

/** Search lists these too, under "Go to". Every item has an icon of its own: the rail shows nothing else. */
export const NAV_SECTIONS: { label: string | null; items: NavItem[] }[] = [
  { label: null, items: [{ label: 'Home', href: '/dashboard', icon: House }] },
  {
    label: 'Directory',
    items: [
      { label: 'Users', href: '/dashboard/users', icon: User },
      { label: 'Groups', href: '/dashboard/groups', icon: UsersRound },
      { label: 'Computers', href: '/dashboard/computers', icon: Monitor },
      { label: 'Organizational units', href: '/dashboard/structure', icon: FolderTree },
      { label: 'Org chart', href: '/dashboard/org-chart', icon: Network },
    ],
  },
  {
    label: 'Policies',
    items: [
      { label: 'Group Policies', href: '/dashboard/policies', icon: ScrollText },
      { label: 'Password expiry', href: '/dashboard/passwords', icon: Hourglass },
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

/** The personal page behind the account button; not part of the navigation. */
export const PASSKEYS: NavItem = { label: 'Passkeys', href: '/dashboard/security', icon: Fingerprint };

export function isActive(pathname: string, href: string): boolean {
  return pathname === href || (href !== '/dashboard' && pathname.startsWith(`${href}/`));
}

/** A link of the shell. It asks an open editor first. */
export function ShellLink({ href, onNavigate, ...props }: Omit<React.ComponentProps<typeof Link>, 'href'> & { href: string; onNavigate?: () => void }) {
  const router = useRouter();
  return (
    <Link
      href={href}
      onClick={(e) => {
        // With a modifier the page opens elsewhere, and nothing here is lost.
        if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey) return;
        if (!mayLeave(() => { onNavigate?.(); router.push(href); })) e.preventDefault();
        else onNavigate?.();
      }}
      {...props}
    />
  );
}

/** `rail` shows icons only, with the names as tooltips; `sheet` has rows for a thumb. */
export function NavList({ variant, onNavigate }: { variant: 'sidebar' | 'rail' | 'sheet'; onNavigate?: () => void }) {
  const pathname = usePathname();
  const { can } = usePermissions();
  const sheet = variant === 'sheet';

  return NAV_SECTIONS.map((section, i) => (
    <div key={section.label ?? i} className={clsx(i > 0 && (sheet ? 'mt-4' : 'mt-5 max-xl:mt-3'))}>
      {section.label && (
        <p className={clsx('mb-1 px-2 text-xs font-medium text-[var(--color-text-tertiary)]', !sheet && 'max-xl:sr-only')}>{section.label}</p>
      )}
      <ul className="space-y-px">
        {section.items.filter((item) => !item.permission || can(item.permission)).map(({ label, href, icon: Icon }) => {
          const active = isActive(pathname, href);
          return (
            <li key={href}>
              <Tooltip content={label} side="right" disabled={variant !== 'rail'}>
                <ShellLink
                  href={href}
                  onNavigate={onNavigate}
                  aria-current={active ? 'page' : undefined}
                  className={clsx(
                    'flex items-center gap-2.5 rounded-[var(--radius-sm)] px-2 text-sm font-medium transition-colors duration-[var(--duration-fast)] active:bg-[var(--color-press)]',
                    sheet ? 'h-11 text-[0.9375rem]' : 'h-[1.875rem] max-xl:justify-center max-xl:px-0',
                    active
                      ? 'bg-[var(--color-nav-active)] text-[var(--color-text-primary)]'
                      : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-nav-hover)] hover:text-[var(--color-text-primary)]'
                  )}
                >
                  <Icon className={clsx('size-4 shrink-0', active ? 'text-[var(--color-accent)]' : 'text-[var(--color-text-tertiary)]')} aria-hidden="true" />
                  <span className={clsx('truncate', !sheet && 'max-xl:sr-only')}>{label}</span>
                </ShellLink>
              </Tooltip>
            </li>
          );
        })}
      </ul>
    </div>
  ));
}
