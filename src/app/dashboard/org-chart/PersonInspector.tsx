'use client';

import Link from 'next/link';
import { buttonClasses, Inspector, LINK } from '@/components/ui';
import { containerPath } from '@/lib/query';
import { parentDn, rdnValue } from '@/lib/utils/dn-helpers';
import { initials } from '@/lib/utils/person-name';
import type { Person } from './chart';

interface PersonInspectorProps {
  /** Logon name from the address. */
  id: string | null;
  person: Person | undefined;
  /** Which accounts the chart holds, for somebody who is not in it. */
  scope: string;
  onClose: () => void;
  onOpen: (person: Person) => void;
}

const userPage = (id: string) => `/dashboard/users?id=${encodeURIComponent(id)}`;

/** Who a person of the chart is, reports to and leads. Changes are made on the users page. */
export default function PersonInspector({ id, person, scope, onClose, onOpen }: PersonInspectorProps) {
  const openUser = (name: string) => (
    <Link href={userPage(name)} className={buttonClasses({ variant: 'outline', size: 'sm' })}>
      Open user
    </Link>
  );

  if (!person) {
    return (
      <Inspector open={!!id} onClose={onClose} objectKey={id ?? undefined} title={id ?? ''} actions={id && openUser(id)}>
        <p className="text-[var(--color-text-secondary)]">This account is not in the chart, which shows {scope}.</p>
      </Inspector>
    );
  }

  const { user } = person;
  const reports = [...person.reports, ...(person.leftOutReports ?? [])];
  const manager = person.manager ?? person.leftOutManager;
  const line = (one: Person) => (
    <li key={one.user.dn}>
      <button
        type="button"
        onClick={() => onOpen(one)}
        className="-mx-2 flex min-h-8 w-[calc(100%+1rem)] items-center gap-3 rounded-[var(--radius-sm)] px-2 text-start hover:bg-[var(--color-bg-hover)] active:bg-[var(--color-press)] pointer-coarse:min-h-11"
      >
        <span className="min-w-0 flex-1 truncate font-medium">{one.user.name}</span>
        <span className="max-w-[50%] shrink-0 truncate text-xs text-[var(--color-text-tertiary)]">{one.user.title || one.user.department}</span>
      </button>
    </li>
  );

  return (
    <Inspector
      open={!!id}
      onClose={onClose}
      objectKey={user.samAccountName}
      icon={initials(user.name)}
      title={user.name}
      logonName={user.samAccountName}
      actions={openUser(user.samAccountName)}
      facts={[
        { label: 'Title', value: user.title || null, title: user.title },
        { label: 'Department', value: user.department || null, title: user.department },
        {
          label: 'Email',
          title: user.mail,
          value: user.mail ? (
            // Encoded, because directory data could otherwise add headers such as `?cc=` to the address.
            <a href={`mailto:${encodeURIComponent(user.mail)}`} className={LINK}>
              {user.mail}
            </a>
          ) : null,
        },
        { label: 'OU', value: containerPath(parentDn(user.dn)), title: parentDn(user.dn) },
      ]}
    >
      <Block title="Manager">
        {manager ? (
          <>
            <ul>{line(manager)}</ul>
            {person.inLoop && (
              <p className="pt-1 text-xs text-pretty text-[var(--color-tint-warning-text)]">
                {manager === person
                  ? 'This account names itself as the manager. Correct its Manager field.'
                  : `Reports in a loop: the managers above ${user.name} lead back to ${user.name}. Correct the Manager field of one of them.`}
              </p>
            )}
          </>
        ) : user.manager ? (
          // The account is disabled, in another OU or beyond the limit: only its DN is known.
          <p className="flex min-h-8 items-center justify-between gap-3" title={user.manager}>
            <span className="truncate">{rdnValue(user.manager)}</span>
            <span className="shrink-0 text-xs text-[var(--color-text-tertiary)]">Not in this chart</span>
          </p>
        ) : (
          <p className="flex min-h-8 items-center">—</p>
        )}
      </Block>
      <Block title="Direct reports" count={reports.length}>
        {reports.length > 0 && <ul>{reports.map(line)}</ul>}
      </Block>
    </Inspector>
  );
}

function Block({ title, count, children }: { title: string; count?: number; children: React.ReactNode }) {
  return (
    <section className="-mx-5 border-t border-[var(--color-border-primary)] px-5 py-4">
      <h3 className="mb-1 font-semibold">
        {title}
        {count !== undefined && <span className="ms-2 font-normal text-[var(--color-text-tertiary)] tabular-nums">{count}</span>}
      </h3>
      {children}
    </section>
  );
}
