'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Badge, CopyButton, DateTime, EmptyState, ErrorState, LINK, Skeleton, Tabs, Tooltip } from '@/components/ui';
import { useDirectoryNames, useOuContents, usePoliciesByOu, type OuContents, type OuNode } from '@/lib/query';
import type { OuRow } from '@/lib/types/dto';
import { rdnType, rdnValue } from '@/lib/utils/dn-helpers';
import OuTable, { type OuTab } from './OuTable';

const TABS: { value: OuTab; label: string }[] = [
  { value: 'ous', label: 'Child OUs' },
  { value: 'users', label: 'Users' },
  { value: 'groups', label: 'Groups' },
  { value: 'computers', label: 'Computers' },
  { value: 'policies', label: 'Policies' },
];
const NO_POLICIES: OuRow['linkedPolicies'] = [];
/** Objects without a tab are named, up to so many. */
const OTHERS_SHOWN = 5;
/** What people call the classes that Active Directory Users and Computers can create. */
const KINDS: Record<string, string> = { printQueue: 'printer', volume: 'shared folder' };
const isTab = (value: string | null): value is OuTab => TABS.some((tab) => tab.value === value);

interface OuDetailProps {
  node: OuNode;
  /** From the address. */
  tab: string | null;
  onTabChange: (tab: OuTab) => void;
  onSelectOu: (dn: string) => void;
  /** Buttons for this OU. They get what is in it, or undefined while that is unknown. */
  actions?: (contents: OuContents | undefined) => ReactNode;
  /** Way out of an address that leads nowhere. */
  onReset: () => void;
}

/** What is known about one OU or the domain, and what lies directly in it. */
export default function OuDetail({ node, tab, onTabChange, onSelectOu, actions, onReset }: OuDetailProps) {
  const { ou } = node;
  const isDomain = node.type === 'domain';
  const contents = useOuContents(node.id);
  const byOu = usePoliciesByOu({ enabled: isDomain });
  // The list of OUs does not hold the domain itself, and nothing can be linked to a container such as CN=Users.
  const policies = isDomain
    ? byOu.data ? (byOu.data.find((place) => place.targetDN.toLowerCase() === node.id.toLowerCase())?.links ?? []) : byOu.isError ? null : undefined
    : ou?.linkedPolicies ?? (rdnType(node.id) === 'CN' ? NO_POLICIES : null);

  const counts: Record<OuTab, number | undefined> = {
    ous: node.children.length,
    users: contents.data?.users.length,
    groups: contents.data?.groups.length,
    computers: contents.data?.computers.length,
    policies: policies?.length,
  };
  // The tab stays from OU to OU. Where it is empty, the first one with content opens, unless somebody chose it here.
  const [chosenHere, setChosenHere] = useState<string | null>(null);
  const wanted = isTab(tab) ? tab : undefined;
  // Not known yet is not empty: a last OU opens on its users while they load.
  const filled = TABS.find(({ value }) => counts[value] !== 0)?.value;
  const current = (wanted && (counts[wanted] !== 0 || chosenHere === node.id) ? wanted : filled) ?? wanted ?? 'ous';
  const chooseTab = (next: OuTab) => {
    setChosenHere(node.id);
    onTabChange(next);
  };

  if (contents.error?.code === 'not_found') {
    return (
      <div role="alert">
        <EmptyState title="This OU was not found" description="It may have been deleted, renamed or moved." secondaryAction={{ label: 'Show the domain', onClick: onReset }} />
      </div>
    );
  }

  // The domain always holds containers of the system. Nobody deletes it, so there they are not news.
  const others = isDomain ? [] : (contents.data?.others ?? []);

  const isWaiting = (value: OuTab) => (value === 'policies' ? policies === undefined : contents.isPending);
  const failure = current === 'policies' ? (policies === null ? 'The linked policies are not known.' : null) : current !== 'ous' && contents.isError ? contents.error.message : null;
  const { label: currentLabel } = TABS.find(({ value }) => value === current)!;
  const retry = current === 'policies' ? (isDomain ? () => void byOu.refetch() : undefined) : () => void contents.refetch();

  return (
    <div className="@container/detail">
      <header className="pt-4 pb-4">
        <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
          <div className="min-w-0 flex-1 basis-56">
            <div className="flex min-h-7 items-center gap-2">
              <h2 title={node.name} className="min-w-0 truncate text-lg font-semibold">
                {node.name}
              </h2>
              {ou?.blocksInheritance && (
                <Tooltip content="Policies linked above do not apply here, except enforced ones">
                  <span tabIndex={0} className="shrink-0 rounded-full">
                    <Badge>Blocks inheritance</Badge>
                  </span>
                </Tooltip>
              )}
            </div>
            <div className="group/copy flex min-h-5 items-start gap-0.5 text-[var(--color-text-secondary)]">
              <span className="py-0.5 font-mono text-xs break-all">{node.id}</span>
              <CopyButton value={node.id} label="Copy DN" className="-my-0.5 opacity-0 group-hover/copy:opacity-100 focus-visible:opacity-100 pointer-coarse:-my-3 pointer-coarse:opacity-100" />
            </div>
          </div>
          {actions && <div className="print:hidden flex shrink-0 items-center gap-1.5">{actions(contents.data)}</div>}
        </div>
        {ou && (
          <>
            <p className={`mt-2 max-w-[75ch] text-sm break-words ${ou.description ? '' : 'text-[var(--color-text-tertiary)]'}`}>{ou.description || 'No description'}</p>
            <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 text-sm @2xl/detail:grid-cols-[repeat(4,minmax(0,1fr))]">
              <Fact label="Managed by">{ou.managedBy ? <Manager dn={ou.managedBy} /> : '—'}</Fact>
              <Fact label="Linked policies" title={ou.linkedPolicies.map((policy) => policy.gpoName).join(', ')}>
                {ou.linkedPolicies.length === 0 ? 'None' : (
                  <button type="button" onClick={() => chooseTab('policies')} className={`${LINK} max-w-full truncate`}>
                    {ou.linkedPolicies.map((policy) => policy.gpoName).join(', ')}
                  </button>
                )}
              </Fact>
              <Fact label="Created"><DateTime value={ou.whenCreated} /></Fact>
              <Fact label="Last change"><DateTime value={ou.whenChanged} /></Fact>
            </dl>
          </>
        )}
      </header>

      <div className="sticky -top-4 z-10 -mx-[var(--page-x)] bg-[var(--color-bg-primary)] md:top-0">
        <Tabs
          // The line under the tabs runs from edge to edge, like the lines of the table.
          className="[&>div]:px-[var(--page-x)]"
          aria-label="Contents"
          tabs={TABS.map(({ value, label }) => ({ value, label, badge: counts[value]?.toLocaleString('en') ?? (isWaiting(value) && <Skeleton width={8} height={8} />) }))}
          value={current}
          onValueChange={(value) => chooseTab(value as OuTab)}
        />
      </div>
      {others.length > 0 && (
        <p className="pt-3 text-pretty break-words text-[var(--color-text-secondary)]">
          This OU also holds {others.length === 1 ? '1 other object' : `${others.length.toLocaleString('en')} other objects`}:{' '}
          {others.slice(0, OTHERS_SHOWN).map(({ name, objectClass }) => `${name} (${KINDS[objectClass] ?? objectClass})`).join(', ')}
          {others.length > OTHERS_SHOWN && ` and ${(others.length - OTHERS_SHOWN).toLocaleString('en')} more`}. Move or delete {others.length === 1 ? 'it' : 'them'} in Active Directory Users and Computers.
        </p>
      )}
      <div role="tabpanel" aria-label={currentLabel}>
        {failure ? (
          <ErrorState title={`${currentLabel} could not be loaded`} message={failure} onRetry={retry} />
        ) : (
          <OuTable
            key={`${node.id} ${current}`}
            tab={current}
            ou={isDomain ? undefined : node.id}
            ous={node.children}
            contents={contents.data}
            policies={policies}
            onSelectOu={onSelectOu}
          />
        )}
      </div>
    </div>
  );
}

function Fact({ label, title, children }: { label: string; title?: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-[var(--color-text-tertiary)]">{label}</dt>
      <dd title={title} className="mt-0.5 truncate">
        {children}
      </dd>
    </div>
  );
}

const PAGES = { user: 'users', group: 'groups', computer: 'computers' } as const;

function Manager({ dn }: { dn: string }) {
  const { names } = useDirectoryNames([dn]);
  const found = names.get(dn.toLowerCase());
  const page = found && PAGES[found.kind as keyof typeof PAGES];
  if (!page) return <span title={dn}>{found?.name || rdnValue(dn)}</span>;
  return (
    <Link
      href={`/dashboard/${page}?id=${encodeURIComponent(found.kind === 'user' ? found.samAccountName : dn)}`}
      className={LINK}
    >
      {found.name}
    </Link>
  );
}
