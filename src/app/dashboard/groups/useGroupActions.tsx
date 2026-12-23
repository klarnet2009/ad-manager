'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useToast } from '@/components/ui';
import type { GroupAction } from '@/components/groups/useGroupRights';
import { requestLeave, useConfirm } from '@/hooks';
import { errorMessage, fetchGroupMembers, useDeleteGroup, useExport } from '@/lib/query';
import type { GroupRow } from '@/lib/types/dto';
import { memberExportColumns } from '@/lib/utils/export';
import { isTierZeroGroup } from '@/lib/utils/tier0';

/** What can be done with one group, from its row and the inspector. Render `dialogs` once. */
export function useGroupActions({ openDn, baseDn, onAddMembers, onDeleted }: {
  openDn: string | undefined;
  /** The part of the directory that the server reads. */
  baseDn: string | undefined;
  onAddMembers: (group: GroupRow) => void;
  onDeleted: (group: GroupRow) => void;
}) {
  const { addToast } = useToast();
  const { confirm, confirmDialog } = useConfirm();
  const remove = useDeleteGroup();
  const { exportCsv } = useExport('members');
  const [running, setRunning] = useState<{ dn: string; action: GroupAction } | null>(null);

  const exportMembers = async (group: GroupRow) => {
    setRunning({ dn: group.dn, action: 'export-members' });
    try {
      const { count } = await exportCsv({ columns: memberExportColumns, rows: await fetchGroupMembers(group.dn, baseDn), groupDn: group.dn });
      addToast('success', `${count.toLocaleString('en')} ${count === 1 ? 'member' : 'members'} of ${group.name} exported`);
    } catch (error) {
      addToast('error', errorMessage(error), { title: 'No file was written' });
    } finally {
      setRunning(null);
    }
  };

  const askToDelete = async (group: GroupRow) => {
    const isTier0 = isTierZeroGroup(group.dn);
    const isDone = await confirm({
      title: `Delete ${group.name}?`,
      body: (
        <>
          {isTier0 && 'This is a Tier-0 group: its members control the domain. '}
          {group.groupType === 'Security'
            ? 'Its members stay, but lose every permission that they have through this group. A new group with the same name does not bring them back.'
            : 'Its members stay, but mail to this group does not reach them any more. This cannot be undone.'}
        </>
      ),
      confirmLabel: 'Delete group',
      tone: 'danger',
      name: group.samAccountName,
      typed: isTier0,
      action: async (confirmName) => {
        await remove.mutateAsync({ dn: group.dn, confirmName });
        onDeleted(group);
      },
    });
    if (isDone) addToast('success', `${group.name} deleted`);
  };

  const perform = (action: GroupAction, group: GroupRow) => {
    switch (action) {
      case 'add-members':
        return onAddMembers(group);
      case 'export-members':
        return void exportMembers(group);
      case 'delete':
        // Unsaved changes of the open group would go with it.
        return group.dn === openDn ? requestLeave(() => void askToDelete(group)) : void askToDelete(group);
    }
  };
  const latest = useRef(perform);
  useEffect(() => {
    latest.current = perform;
  });
  /** Stable, so that the rows of the list are not drawn again. */
  const run = useCallback((action: GroupAction, group: GroupRow) => latest.current(action, group), []);

  return { run, running, dialogs: confirmDialog };
}
