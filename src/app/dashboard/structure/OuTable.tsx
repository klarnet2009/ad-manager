'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button, StatusBadge, Table, type TableColumn } from '@/components/ui';
import type { OuContents, OuNode } from '@/lib/query';
import type { OuRow } from '@/lib/types/dto';

export type OuTab = 'ous' | 'users' | 'groups' | 'computers' | 'policies';
type Policy = OuRow['linkedPolicies'][number];

interface OuTableProps {
  tab: OuTab;
  /** DN of the place, for the filter of the page that an object opens on. undefined for the domain. */
  ou?: string;
  ous: OuNode[];
  /** undefined while it loads. */
  contents: OuContents | undefined;
  /** null: they could not be read. */
  policies: Policy[] | null | undefined;
  onSelectOu: (dn: string) => void;
}

/** Drawing thousands of rows at once would stop the page. */
const FIRST_ROWS = 200;

const EMPTY: Record<OuTab, string> = {
  ous: 'No child OUs',
  users: 'No users directly here',
  groups: 'No groups directly here',
  computers: 'No computers directly here',
  policies: 'No policies are linked here',
};

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
const quiet = (text: string) => <span className="text-[var(--color-text-tertiary)]">{text}</span>;
/** A dash holds the place in a column. On a phone there is none. */
const NONE = <span className="text-[var(--color-text-tertiary)] max-md:hidden">—</span>;

/** One tab of an OU. Child OUs open here, everything else on its own page with the list of this OU around it. */
export default function OuTable({ tab, ou, ous, contents, policies, onSelectOu }: OuTableProps) {
  const router = useRouter();
  const address = (page: 'users' | 'groups' | 'computers', id: string) =>
    `/dashboard/${page}?${new URLSearchParams({ ...(ou && { ou }), id })}`;
  /** The row is what Tab and Enter reach; the link is for a new browser tab. */
  const link = (href: string, name: string, isQuiet = false) => (
    <Link href={href} tabIndex={-1} title={name} className={isQuiet ? 'inline-link font-normal text-[var(--color-text-secondary)]' : 'inline-link'}>
      {name}
    </Link>
  );
  const state: TableColumn<{ enabled: boolean }> = {
    key: 'state',
    header: 'Status',
    width: '7.5rem',
    mobile: 'trailing',
    render: (_value, row) => <StatusBadge status={row.enabled ? 'active' : 'disabled'} />,
  };

  switch (tab) {
    case 'ous':
      return (
        <Rows
          label="Child OUs"
          rows={ous}
          keyOf={(node) => node.id}
          onOpen={(node) => onSelectOu(node.id)}
          empty={EMPTY.ous}
          columns={[
            { key: 'name', header: 'Name', mobile: 'title', width: '40%' },
            {
              key: 'description',
              header: 'Description',
              mobile: 'subtitle',
              render: (_value, { ou: row }) => (row?.description ? <span title={row.description}>{row.description}</span> : NONE),
            },
          ]}
        />
      );
    case 'users':
      return (
        <Rows
          label="Users"
          rows={contents?.users.toSorted((a, b) => byName(a.displayName, b.displayName))}
          keyOf={(user) => user.id}
          onOpen={(user) => router.push(address('users', user.samAccountName))}
          empty={EMPTY.users}
          columns={[
            { key: 'displayName', header: 'Name', mobile: 'title', render: (name, user) => link(address('users', user.samAccountName), name || user.samAccountName, !user.enabled) },
            { key: 'samAccountName', header: 'Username', width: '34%', mobile: 'subtitle', render: (name) => <span className="font-mono text-xs">{name}</span> },
            { ...state, render: (_value, user) => <StatusBadge status={user.accountState} /> },
          ]}
        />
      );
    case 'groups':
      return (
        <Rows
          label="Groups"
          rows={contents?.groups.toSorted((a, b) => byName(a.name, b.name))}
          keyOf={(group) => group.id}
          onOpen={(group) => router.push(address('groups', group.id))}
          empty={EMPTY.groups}
          columns={[
            { key: 'name', header: 'Name', mobile: 'title', render: (name, group) => link(address('groups', group.id), name) },
            { key: 'groupType', header: 'Type', width: '34%', mobile: 'trailing' },
          ]}
        />
      );
    case 'computers':
      return (
        <Rows
          label="Computers"
          rows={contents?.computers.toSorted((a, b) => byName(a.name, b.name))}
          keyOf={(computer) => computer.id}
          onOpen={(computer) => router.push(address('computers', computer.id))}
          empty={EMPTY.computers}
          columns={[
            { key: 'name', header: 'Name', mobile: 'title', render: (name, computer) => link(address('computers', computer.id), name, !computer.enabled) },
            state as TableColumn<OuContents['computers'][number]>,
          ]}
        />
      );
    case 'policies':
      return (
        <Rows
          label="Linked policies"
          rows={policies ?? undefined}
          keyOf={(policy) => policy.gpoId}
          onOpen={(policy) => router.push(`/dashboard/policies/${encodeURIComponent(policy.gpoId)}`)}
          empty={EMPTY.policies}
          columns={[
            {
              key: 'gpoName',
              header: 'Policy',
              mobile: 'title',
              render: (name, policy) => link(`/dashboard/policies/${encodeURIComponent(policy.gpoId)}`, name, !policy.enabled),
            },
            { key: 'order', header: 'Link order', width: '6.5rem', numeric: true, mobile: 'hidden' },
            { key: 'enforced', header: 'Enforcement', width: '7.5rem', mobile: 'subtitle', render: (enforced) => (enforced ? 'Enforced' : quiet('Not enforced')) },
            { key: 'enabled', header: 'Link', width: '7.5rem', mobile: 'trailing', render: (enabled) => <StatusBadge status={enabled ? 'active' : 'disabled'} /> },
          ]}
        />
      );
  }
}

function Rows<Row>({ label, rows, keyOf, onOpen, empty, columns }: {
  label: string;
  rows: Row[] | undefined;
  keyOf: (row: Row) => string;
  onOpen: (row: Row) => void;
  empty: string;
  columns: TableColumn<Row>[];
}) {
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? rows : rows?.slice(0, FIRST_ROWS);
  return (
    <>
      <Table
        label={label}
        columns={columns}
        data={shown ?? []}
        keyExtractor={keyOf}
        onRowClick={onOpen}
        isLoading={!rows}
        skeletonRows={8}
        emptyMessage={empty}
        // The header stays under the tabs, and names stand under the title of the OU.
        className="[--edge-pad:var(--page-x)] [--head-top:2.25rem]"
      />
      {rows && shown && rows.length > shown.length && (
        <div className="flex justify-center py-3">
          <Button variant="outline" size="sm" onClick={() => setShowAll(true)}>
            Show all {rows.length.toLocaleString('en')}
          </Button>
        </div>
      )}
    </>
  );
}
