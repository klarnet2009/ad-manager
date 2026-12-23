'use client';

import { UsersRound } from 'lucide-react';
import DirectoryPicker from '@/components/directory/DirectoryPicker';
import MembershipItem from '@/components/directory/MembershipItem';
import { Tier0Badge } from '@/components/ui';
import { containerPath } from '@/lib/query';
import type { UserRow } from '@/lib/types/dto';
import { parentDn, rdnValue } from '@/lib/utils/dn-helpers';
import { isSameDn } from '@/lib/utils/dn-scope';
import { isTierZeroGroup } from '@/lib/utils/tier0';
import type { UserDraft } from './useUserDraft';

/** The id of the field that adds a group, for the button "Add to group". */
export const ADD_GROUP_ID = 'user-add-group';

const byName = (a: string, b: string) => rdnValue(a).localeCompare(rdnValue(b));

interface UserGroupsSectionProps {
  user: UserRow;
  edit: UserDraft;
  canChange: boolean;
  /** Said when this person edits accounts, but not groups. */
  note?: string;
}

/** The groups of an account. What is added or taken off waits for Save and can be taken back until then. */
export default function UserGroupsSection({ user, edit, canChange, note }: UserGroupsSectionProps) {
  const { addGroups, removeGroups } = edit.draft;
  const isLeaving = (dn: string) => removeGroups.some((other) => isSameDn(other, dn));
  const groups = [...user.memberOf].sort(byName);

  return (
    <div>
      {note && <p className="pb-2 text-[var(--color-text-secondary)]">{note}</p>}
      {canChange && (
        <div className="pb-2">
          <DirectoryPicker
            id={ADD_GROUP_ID}
            multiple
            hideChosen
            aria-label="Add to a group"
            placeholder="Add to a group"
            kinds={['group']}
            exclude={user.memberOf.filter((dn) => !isLeaving(dn))}
            excludeNote="Already a member"
            value={addGroups}
            onChange={(entries) => {
              const added = entries.find(({ dn }) => !addGroups.some((group) => isSameDn(group.dn, dn)));
              const removed = addGroups.find(({ dn }) => !entries.some((entry) => isSameDn(entry.dn, dn)));
              if (added) edit.addGroup({ dn: added.dn, name: added.name ?? rdnValue(added.dn) });
              else if (removed) edit.removeGroup(removed.dn);
            }}
          />
        </div>
      )}
      {groups.length + addGroups.length === 0 ? (
        <p className="py-1 text-[var(--color-text-secondary)]">No groups besides the primary group.</p>
      ) : (
        <ul className="-mx-2">
          {addGroups.map(({ dn }) => (
            <GroupItem key={dn} dn={dn} state="added" onUndo={() => edit.removeGroup(dn)} />
          ))}
          {groups.map((dn) => (
            <GroupItem
              key={dn}
              dn={dn}
              state={isLeaving(dn) ? 'removed' : undefined}
              onUndo={() => edit.addGroup({ dn, name: rdnValue(dn) })}
              onRemove={canChange ? () => edit.removeGroup(dn) : undefined}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function GroupItem({ dn, state, onUndo, onRemove }: { dn: string; state?: 'added' | 'removed'; onUndo: () => void; onRemove?: () => void }) {
  return (
    <MembershipItem
      dn={dn}
      name={rdnValue(dn)}
      icon={<UsersRound />}
      href={`/dashboard/groups?id=${encodeURIComponent(dn)}`}
      badge={isTierZeroGroup(dn) && <Tier0Badge />}
      detail={<span className="max-sm:hidden">{containerPath(parentDn(dn))}</span>}
      state={state}
      onUndo={onUndo}
      onRemove={onRemove}
      removeText="Remove from group"
      removeLabel={`Remove from ${rdnValue(dn)}`}
    />
  );
}
