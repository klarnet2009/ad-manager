'use client';

import { Suspense, useEffect, useRef, type ComponentType, type MouseEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { clsx } from 'clsx';
import AboutSection from '@/components/settings/AboutSection';
import AppearanceSection from '@/components/settings/AppearanceSection';
import ConnectionSection from '@/components/settings/ConnectionSection';
import DiagnosticsSection from '@/components/settings/DiagnosticsSection';
import PasswordPolicySection from '@/components/settings/PasswordPolicySection';
import RolesSection from '@/components/settings/RolesSection';
import { PageHeader } from '@/components/ui';
import { writeUrl } from '@/hooks/urlState';
import { usePermissions } from '@/lib/hooks/use-permissions';
import SettingsLoading from './loading';

/** The server gives the connection and the diagnostics only to administrators. */
const SECTIONS: { id: string; label: string; content: ComponentType; adminOnly?: boolean }[] = [
  { id: 'connection', label: 'Directory connection', content: ConnectionSection, adminOnly: true },
  { id: 'password-policy', label: 'Password policy', content: PasswordPolicySection },
  { id: 'roles', label: 'Roles', content: RolesSection },
  { id: 'appearance', label: 'Appearance', content: AppearanceSection },
  { id: 'diagnostics', label: 'Diagnostics', content: DiagnosticsSection, adminOnly: true },
  { id: 'about', label: 'About', content: AboutSection },
];

export default function SettingsPage() {
  return (
    <Suspense fallback={<SettingsLoading />}>
      <Settings />
    </Suspense>
  );
}

function Settings() {
  const { isAdmin } = usePermissions();
  const wanted = useSearchParams().get('section');
  const sections = SECTIONS.filter(({ adminOnly }) => isAdmin || !adminOnly);
  const active = sections.find(({ id }) => id === wanted) ?? sections[0];
  const Content = active.content;

  // On a phone the sections are a strip that scrolls sideways.
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    navRef.current?.querySelector('[aria-current]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [active.id]);

  // The page is here already, so only the address changes. Unsaved rules ask before this runs.
  const open = (event: MouseEvent, id: string) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    writeUrl({ section: id }, { push: true });
  };

  return (
    <>
      <PageHeader title="Settings" />
      <div className="mt-3 @3xl/workspace:mt-5 @3xl/workspace:grid @3xl/workspace:grid-cols-[11rem_minmax(0,45rem)] @3xl/workspace:gap-x-12">
        <nav
          ref={navRef}
          aria-label="Settings sections"
          className="scroll-edge-fade @max-3xl/workspace:-mx-[var(--page-x)] @max-3xl/workspace:mb-6 @max-3xl/workspace:flex @max-3xl/workspace:overflow-x-auto @max-3xl/workspace:border-b @max-3xl/workspace:border-[var(--color-border-primary)] @max-3xl/workspace:px-[calc(var(--page-x)-0.625rem)] @max-3xl/workspace:[scrollbar-width:none] @3xl/workspace:sticky @3xl/workspace:top-0 @3xl/workspace:-ms-2.5 @3xl/workspace:space-y-px @3xl/workspace:self-start"
        >
          {sections.map(({ id, label }) => {
            const isActive = id === active.id;
            return (
              <Link
                key={id}
                href={`/dashboard/settings?section=${id}`}
                prefetch={false}
                onClick={(event) => open(event, id)}
                aria-current={isActive ? 'page' : undefined}
                className={clsx(
                  'flex shrink-0 items-center px-2.5 text-sm font-medium whitespace-nowrap transition-colors duration-[var(--duration-fast)]',
                  'relative h-9 focus-visible:-outline-offset-2 @3xl/workspace:h-[1.875rem] @3xl/workspace:rounded-[var(--radius-sm)] @3xl/workspace:active:bg-[var(--color-press)]',
                  isActive
                    ? 'text-[var(--color-text-primary)] @max-3xl/workspace:after:absolute @max-3xl/workspace:after:inset-x-2.5 @max-3xl/workspace:after:bottom-0 @max-3xl/workspace:after:h-0.5 @max-3xl/workspace:after:rounded-full @max-3xl/workspace:after:bg-[var(--color-text-primary)] @3xl/workspace:bg-[var(--color-nav-active)]'
                    : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] @3xl/workspace:hover:bg-[var(--color-nav-hover)]'
                )}
              >
                {label}
              </Link>
            );
          })}
        </nav>
        <Content key={active.id} />
      </div>
    </>
  );
}
