import type { NextRequest } from 'next/server';
import { addMember, addUserToGroup, removeMember, removeUserFromGroup } from '@/lib/services';
import type { SessionUser } from '@/lib/types';
import { rdnValue } from '@/lib/utils/dn-helpers';
import { assertMayModify, audited, errorText, type WriteEvent } from './directory-write';

export interface MembershipResult {
  changed: number;
  /** One sentence for each change that was not made, or whose result is not known. */
  warnings: string[];
}

/**
 * Change memberships one by one. A failure does not stop the others: each one is
 * audited and returned as a warning, so it is never shown as a success.
 */
async function changeMemberships(
  add: string[],
  remove: string[],
  change: (dn: string, adding: boolean) => Promise<void>,
  label: (dn: string, adding: boolean) => string
): Promise<MembershipResult> {
  const result: MembershipResult = { changed: 0, warnings: [] };
  for (const [dns, adding] of [[add, true], [remove, false]] as const) {
    for (const dn of dns) {
      try {
        await change(dn, adding);
        result.changed++;
      } catch (error) {
        // Neutral wording: after a timeout the reason says that the result is unknown.
        result.warnings.push(`${label(dn, adding)}: ${errorText(error, 'Change group membership')}`);
      }
    }
  }
  return result;
}

const action = (adding: boolean): WriteEvent['action'] => (adding ? 'group_member_added' : 'group_member_removed');

/** Change the groups of one user. */
export function changeUserGroups(
  request: NextRequest,
  currentUser: SessionUser,
  user: { dn: string; displayName: string },
  addGroups: string[],
  removeGroups: string[]
): Promise<MembershipResult> {
  return changeMemberships(
    addGroups,
    removeGroups,
    (groupDn, adding) => audited(
      request,
      currentUser,
      {
        action: action(adding),
        objectType: 'user',
        objectName: user.displayName,
        objectDn: user.dn,
        relatedDn: groupDn,
        details: adding ? `Added user to group: ${groupDn}` : `Removed user from group: ${groupDn}`,
      },
      async () => {
        await assertMayModify(currentUser, groupDn);
        await (adding ? addUserToGroup : removeUserFromGroup)(user.dn, groupDn);
      }
    ),
    (groupDn, adding) => `${adding ? 'Add to' : 'Remove from'} group ${rdnValue(groupDn)}`
  );
}

/** Change the members of one group. */
export function changeGroupMembers(
  request: NextRequest,
  currentUser: SessionUser,
  group: { dn: string; name: string },
  addMembers: string[],
  removeMembers: string[]
): Promise<MembershipResult> {
  return changeMemberships(
    addMembers,
    removeMembers,
    (memberDn, adding) => audited(
      request,
      currentUser,
      {
        action: action(adding),
        objectType: 'group',
        objectName: group.name,
        objectDn: group.dn,
        relatedDn: memberDn,
        details: adding
          ? `Added ${rdnValue(memberDn)} to group (${memberDn})`
          : `Removed ${rdnValue(memberDn)} from group (${memberDn})`,
      },
      async () => {
        await assertMayModify(currentUser, group.dn, memberDn);
        await (adding ? addMember : removeMember)(group.dn, memberDn);
      }
    ),
    (memberDn, adding) => `${adding ? 'Add' : 'Remove'} member ${rdnValue(memberDn)}`
  );
}
