'use client';

import { SelectionAction, SelectionBar, useToast } from '@/components/ui';
import { PRIMARY_NOT_DELETED, countGroups } from '@/components/groups/group-text';
import type { GroupRights } from '@/components/groups/useGroupRights';
import { useConfirm, type Selection } from '@/hooks';
import { useBulkDeleteGroups } from '@/lib/query';
import type { GroupRow } from '@/lib/types/dto';
import { isTierZeroGroup } from '@/lib/utils/tier0';

/** So many names are read before pressing Delete. */
const NAMES_SHOWN = 6;

/** What the members of the deleted groups lose: only security groups give permissions. */
function lossOf(groups: GroupRow[]): string {
  const security = groups.filter((group) => group.groupType === 'Security').length;
  if (security === groups.length) return 'Their members stay, but lose every permission that they have through these groups.';
  if (security === 0) return 'Their members stay, but mail to these groups does not reach them any more.';
  return 'Their members stay, but lose every permission that they have through the security groups, and mail to the distribution groups does not reach them any more.';
}

interface GroupsSelectionBarOptions {
  selection: Selection;
  groups: GroupRow[];
  total: number | undefined;
  onSelectAll: () => void;
  isSelectingAll: boolean;
  rights: GroupRights;
  onExport?: () => void;
  isExporting: boolean;
  /** The delete of a single group, which can ask for the name of a protected one. */
  onDeleteOne: (group: GroupRow) => void;
  onDeleted: (dns: string[]) => void;
}

/** What can be done with the selected groups. What failed stays selected. Render `dialogs` beside the bar, always. */
export function useGroupsSelectionBar({ selection, groups, total, onSelectAll, isSelectingAll, rights, onExport, isExporting, onDeleteOne, onDeleted }: GroupsSelectionBarOptions) {
  const { addToast } = useToast();
  const { confirm, confirmDialog } = useConfirm();
  const bulkDelete = useBulkDeleteGroups();

  const removeAll = async (targets: GroupRow[]) => {
    const { done, failed } = await bulkDelete.mutateAsync({ dns: targets.map((group) => group.dn) });
    const names = new Map(targets.map((group) => [group.dn, group.name]));
    const reasons = failed.map(({ dn, error }) => `${names.get(dn) ?? dn}: ${error}`);
    const shown = reasons.slice(0, 3).join('. ') + (reasons.length > 3 ? `. And ${reasons.length - 3} more.` : '');
    // A group that somebody else deleted cannot be deleted later either.
    const gone = failed.filter(({ code }) => code === 'not_found').map(({ dn }) => dn);
    if (gone.length > 0) selection.remove(gone);
    if (done.length === 0) throw new Error(`No group was deleted. ${shown}`);
    onDeleted(done);
    selection.set(failed.filter(({ dn }) => !gone.includes(dn)).map(({ dn }) => dn));
    if (failed.length === 0) addToast('success', `${countGroups(done.length)} deleted`);
    else addToast('warning', shown, { title: `${done.length} of ${countGroups(targets.length)} deleted`, isPersistent: true });
  };

  const deletable = groups.filter((group) => !group.hasPrimaryMembers);
  const primary = groups.length - deletable.length;

  const remove = async () => {
    if (groups.length === 1) return onDeleteOne(groups[0]);
    const targets = deletable.filter((group) => !isTierZeroGroup(group.dn));
    const skipped = deletable.length - targets.length;
    if (targets.length === 0) return addToast('info', 'Delete Tier-0 groups one at a time.');
    const more = targets.length - NAMES_SHOWN;
    await confirm({
      title: `Delete ${countGroups(targets.length)}?`,
      body: (
        <>
          <p>
            {targets.slice(0, NAMES_SHOWN).map((group) => group.name).join(', ')}
            {more > 0 && ` and ${more} more`}. {lossOf(targets)} This cannot be undone.
          </p>
          {skipped > 0 && <p className="mt-2">{skipped === 1 ? 'One Tier-0 group is' : `${skipped} Tier-0 groups are`} left out. Delete these one at a time.</p>}
          {primary > 0 && <p className="mt-2">{primary === 1 ? 'One group is' : `${primary} groups are`} left out. {PRIMARY_NOT_DELETED}.</p>}
        </>
      ),
      confirmLabel: `Delete ${countGroups(targets.length)}`,
      tone: 'danger',
      action: () => removeAll(targets),
    });
  };

  const bar = (
    <SelectionBar count={groups.length} onClear={selection.clear} total={total} onSelectAll={onSelectAll} isSelectingAll={isSelectingAll}>
      {onExport && <SelectionAction isLoading={isExporting} onClick={onExport}>Export</SelectionAction>}
      {rights.offers('delete') && <SelectionAction danger disabledReason={deletable.length === 0 ? PRIMARY_NOT_DELETED : undefined} onClick={() => void remove()}>Delete</SelectionAction>}
    </SelectionBar>
  );
  return { bar, dialogs: confirmDialog };
}
