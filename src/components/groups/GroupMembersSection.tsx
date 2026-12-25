'use client';

import { useDeferredValue, useMemo, useState } from 'react';
import { CircleHelp, Monitor, User, UsersRound } from 'lucide-react';
import DirectoryPicker from '@/components/directory/DirectoryPicker';
import MembershipItem from '@/components/directory/MembershipItem';
import { Alert, Button, SearchField, Tier0Badge } from '@/components/ui';
import { memberReach, useDirectoryNames, useOus } from '@/lib/query';
import type { GroupRow, NamedObject } from '@/lib/types/dto';
import { rdnValue } from '@/lib/utils/dn-helpers';
import { isTierZeroGroup } from '@/lib/utils/tier0';
import type { GroupDraft } from './useGroupDraft';

/** The id of the field that adds a member, for the button "Add members". */
export const ADD_MEMBER_ID = 'group-add-member';

/** So many members are drawn, and asked for by name, at once. It is what the server resolves in one request. */
const STEP = 200;
/** From here on a list is searched, not read. */
const FILTER_FROM = 20;

const ICONS = { user: <User />, group: <UsersRound />, computer: <Monitor />, unknown: <CircleHelp /> };
const REACH = { 'out of scope': 'Out of scope', 'another domain': 'Another domain' };

interface GroupMembersSectionProps {
  group: GroupRow;
  /** `group` is still the row of the list, which does not know the members by primary group. */
  isWaiting: boolean;
  edit: GroupDraft;
  canChange: boolean;
  /** Said when this person edits groups, but not their members. */
  note?: string;
  /** The address of another group, which opens in the same list. */
  hrefOf: (dn: string) => string;
}

/** The direct members of a group: people, computers and other groups. Changes wait for Save. */
export default function GroupMembersSection({ group, isWaiting, edit, canChange, note, hrefOf }: GroupMembersSectionProps) {
  const { addMembers, removeMembers } = edit.draft;
  const [view, setView] = useState({ owner: group.dn, filter: '', shown: STEP });
  const { filter, shown } = view.owner === group.dn ? view : { filter: '', shown: STEP };
  const wanted = useDeferredValue(filter.trim().toLowerCase());

  // By the name in the DN, which is always there, so that no line moves when the names arrive.
  const members = useMemo(() => {
    const byName = new Intl.Collator().compare;
    return group.members.map((dn) => ({ dn, key: dn.toLowerCase(), cn: rdnValue(dn) })).sort((a, b) => byName(a.cn, b.cn));
  }, [group.members]);
  const leaving = useMemo(() => new Set(removeMembers.map((dn) => dn.toLowerCase())), [removeMembers]);

  // Without the base of the server one member could spoil the answer for all.
  const ous = useOus();
  const baseDn = ous.data?.baseDn;
  const ours = useMemo(
    () => (ous.isLoading ? [] : members.map(({ dn }) => dn).filter((dn) => memberReach(group.dn, dn, baseDn) === 'ours')),
    [members, group.dn, baseDn, ous.isLoading]
  );
  // The filter also looks for display and logon names, so it needs the names of all.
  const { names, isError, retry, ...reading } = useDirectoryNames(wanted ? ours : ours.slice(0, shown));
  const isLoading = ous.isLoading || reading.isLoading;
  const matches = wanted
    ? members.filter(({ key, cn }) => {
        const known = names.get(key);
        return [cn, known?.name, known?.samAccountName].some((text) => text?.toLowerCase().includes(wanted));
      })
    : members;
  const visible = matches.slice(0, shown);

  return (
    <div>
      {note && <p className="pb-2 text-[var(--color-text-secondary)]">{note}</p>}
      {canChange && (
        <div className="scroll-mt-14 pb-2">
          <DirectoryPicker
            id={ADD_MEMBER_ID}
            multiple
            hideChosen
            aria-label="Add members"
            placeholder="Add people, groups or computers"
            exclude={[group.dn, ...addMembers.map(({ dn }) => dn), ...group.members.filter((dn) => !leaving.has(dn.toLowerCase()))]}
            excludeNote={(dn) => (dn.toLowerCase() === group.dn.toLowerCase() ? 'The same group' : 'In the list')}
            value={addMembers}
            onChange={(entries) => edit.addMember(entries[entries.length - 1])}
          />
        </div>
      )}
      {members.length > FILTER_FROM && (
        <div className="pb-2">
          <SearchField
            shortcut={false}
            label="Filter members"
            value={filter}
            onChange={(text) => setView({ owner: group.dn, filter: text, shown: STEP })}
          />
        </div>
      )}
      {isError && (
        <Alert variant="error" className="mb-2">
          <span className="flex items-center justify-between gap-3">
            Not all names could be read.
            <Button variant="outline" size="xs" onClick={retry}>Try again</Button>
          </span>
        </Alert>
      )}
      <ul className="-mx-2">
        {addMembers.map((member) => (
          <Member
            key={member.dn}
            dn={member.dn}
            found={{ mail: '', samAccountName: member.samAccountName ?? '', dn: member.dn, name: member.name ?? rdnValue(member.dn), kind: member.kind === 'ou' || !member.kind ? 'unknown' : member.kind }}
            groupName={group.name}
            hrefOf={hrefOf}
            canChange={canChange}
            state="added"
            onUndo={() => edit.removeMember(member.dn)}
          />
        ))}
        {visible.map(({ dn, key }) => {
          const reach = memberReach(group.dn, dn, baseDn);
          return (
            <Member
              key={dn}
              dn={dn}
              found={names.get(key)}
              missing={isLoading ? undefined : reach !== 'ours' ? REACH[reach] : isError ? '' : 'Not found'}
              groupName={group.name}
              hrefOf={hrefOf}
              canChange={canChange}
              state={leaving.has(key) ? 'removed' : undefined}
              onUndo={() => edit.addMember({ dn })}
              onRemove={canChange && reach === 'ours' ? () => edit.removeMember(dn) : undefined}
            />
          );
        })}
      </ul>
      {members.length + addMembers.length === 0 && !group.hasPrimaryMembers && !isWaiting && <p className="py-1 text-[var(--color-text-secondary)]">No members.</p>}
      {wanted && matches.length === 0 && !isError && (
        <p role="status" className="py-1 text-[var(--color-text-secondary)]">{isLoading ? 'Searching…' : `No name contains “${filter.trim()}”.`}</p>
      )}
      {matches.length > shown && (
        <p className="flex items-center gap-2 py-1 text-[var(--color-text-secondary)] tabular-nums">
          {shown.toLocaleString('en')} of {matches.length.toLocaleString('en')}
          <Button variant="ghost" size="sm" onClick={() => setView({ owner: group.dn, filter, shown: shown + STEP })}>
            Show {Math.min(STEP, matches.length - shown)} more
          </Button>
        </p>
      )}
      {group.hasPrimaryMembers && (
        <p className="py-1 text-pretty text-[var(--color-text-secondary)]">Accounts that have this group as their primary group belong to it too. AD does not list them.</p>
      )}
    </div>
  );
}

function Member({ dn, found, missing, groupName, hrefOf, canChange, ...change }: {
  dn: string;
  found?: NamedObject;
  /** What to say when there is no name for this DN. Undefined while it is read, empty when nobody knows. */
  missing?: string;
  groupName: string;
  hrefOf: (dn: string) => string;
  canChange: boolean;
  state?: 'added' | 'removed';
  onUndo: () => void;
  onRemove?: () => void;
}) {
  const name = found?.name || rdnValue(dn);
  const isForeign = /,cn=foreignsecurityprincipals,/i.test(dn);

  const href = found && {
    user: `/dashboard/users?id=${encodeURIComponent(found.samAccountName)}`,
    computer: `/dashboard/computers?id=${encodeURIComponent(dn)}`,
    group: hrefOf(dn),
    unknown: undefined,
  }[found.kind];
  const detail = isForeign ? 'Another domain' : !found ? missing : { user: found.samAccountName, group: 'Group', computer: 'Computer', unknown: 'Other object' }[found.kind];

  return (
    <MembershipItem
      dn={dn}
      name={name}
      icon={found ? ICONS[isForeign ? 'unknown' : found.kind] : missing !== undefined && ICONS.unknown}
      href={isForeign ? undefined : href}
      badge={found?.kind === 'group' && isTierZeroGroup(dn) && <Tier0Badge />}
      detail={<span className={found?.kind === 'user' && !isForeign ? 'font-mono' : undefined}>{detail}</span>}
      keepDetail
      removeText={canChange ? 'Remove from group' : undefined}
      removeLabel={`Remove ${name} from ${groupName}`}
      {...change}
    />
  );
}
