'use client';

import { useCallback, useMemo, useState } from 'react';
import type { PickedEntry } from '@/components/directory/DirectoryPicker';
import type { GroupChanges } from '@/lib/query';
import type { GroupRow } from '@/lib/types/dto';

/** Only what the person touched. Everything else comes from the group, also after it is read again. */
interface Draft {
  description?: string;
  managedBy?: string;
  addMembers: PickedEntry[];
  removeMembers: string[];
}

const UNTOUCHED: Draft = { addMembers: [], removeMembers: [] };

const isSame = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The unsaved changes of one group. They stay while it is read again, and are gone with the next group. */
export function useGroupDraft(group: GroupRow | undefined) {
  const owner = group?.dn ?? '';
  const [state, setState] = useState({ owner, draft: UNTOUCHED });
  const draft = state.owner === owner ? state.draft : UNTOUCHED;

  const change = useCallback(
    (next: (draft: Draft) => Partial<Draft>) =>
      setState((now) => {
        const current = now.owner === owner ? now.draft : UNTOUCHED;
        return { owner, draft: { ...current, ...next(current) } };
      }),
    [owner]
  );
  const clear = useCallback(() => setState({ owner, draft: UNTOUCHED }), [owner]);

  return useMemo(() => {
    const changes: GroupChanges = {};
    const description = draft.description?.trim();
    if (group && description !== undefined && description !== group.description.trim()) changes.description = description;
    if (group && draft.managedBy !== undefined && !isSame(draft.managedBy, group.managedBy)) changes.managedBy = draft.managedBy;
    if (draft.addMembers.length > 0) changes.addMembers = draft.addMembers.map(({ dn }) => dn);
    if (draft.removeMembers.length > 0) changes.removeMembers = draft.removeMembers;
    const { addMembers = [], removeMembers = [], ...fields } = changes;
    return {
      draft,
      changes,
      count: Object.keys(fields).length + addMembers.length + removeMembers.length,
      setText: (field: 'description' | 'managedBy', value: string) => change(() => ({ [field]: value })),
      /** Adding someone who was about to leave only takes that back. */
      addMember: (member: PickedEntry) =>
        change((now) =>
          now.removeMembers.some((dn) => isSame(dn, member.dn))
            ? { removeMembers: now.removeMembers.filter((dn) => !isSame(dn, member.dn)) }
            : { addMembers: [...now.addMembers.filter(({ dn }) => !isSame(dn, member.dn)), member] }
        ),
      removeMember: (dn: string) =>
        change((now) =>
          now.addMembers.some((member) => isSame(member.dn, dn))
            ? { addMembers: now.addMembers.filter((member) => !isSame(member.dn, dn)) }
            : { removeMembers: [...now.removeMembers, dn] }
        ),
      clear,
    };
  }, [group, draft, change, clear]);
}

export type GroupDraft = ReturnType<typeof useGroupDraft>;
