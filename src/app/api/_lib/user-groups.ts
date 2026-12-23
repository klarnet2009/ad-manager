import type { NextRequest } from 'next/server';
import { addUserToGroup, removeUserFromGroup } from '@/lib/services';
import type { SessionUser } from '@/lib/types';
import { rdnValue } from '@/lib/utils/dn-helpers';
import { assertMayModify, audited, errorText } from './directory-write';

/**
 * Change a user's groups one by one. A failure does not stop the others: each
 * one is audited and returned as a warning, so it is never shown as a success.
 */
export async function changeUserGroups(
  request: NextRequest,
  currentUser: SessionUser,
  user: { dn: string; displayName: string },
  addGroups: string[],
  removeGroups: string[]
): Promise<{ changed: number; warnings: string[] }> {
  const warnings: string[] = [];
  let changed = 0;

  const change = async (groupDn: string, add: boolean) => {
    try {
      await audited(
        request,
        currentUser,
        {
          action: add ? 'group_member_added' : 'group_member_removed',
          objectType: 'user',
          objectName: user.displayName,
          objectDn: user.dn,
          details: add ? `Added user to group: ${groupDn}` : `Removed user from group: ${groupDn}`,
        },
        async () => {
          await assertMayModify(currentUser, groupDn);
          await (add ? addUserToGroup : removeUserFromGroup)(user.dn, groupDn);
        }
      );
      changed++;
    } catch (error) {
      const name = rdnValue(groupDn);
      // Neutral wording: after a timeout the reason says that the result is unknown.
      warnings.push(
        `${add ? 'Add to' : 'Remove from'} group ${name}: ${errorText(error, 'Change group membership')}`
      );
    }
  };

  for (const groupDn of addGroups) await change(groupDn, true);
  for (const groupDn of removeGroups) await change(groupDn, false);
  return { changed, warnings };
}
