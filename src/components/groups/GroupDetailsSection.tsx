'use client';

import { UsersRound } from 'lucide-react';
import DirectoryPicker from '@/components/directory/DirectoryPicker';
import MembershipItem from '@/components/directory/MembershipItem';
import { InlineField, InlineRow, InlineText, Tier0Badge } from '@/components/ui';
import { containerPath } from '@/lib/query';
import type { GroupRow } from '@/lib/types/dto';
import { formatDateTime } from '@/lib/utils/ad-time';
import { parentDn, rdnValue } from '@/lib/utils/dn-helpers';
import { isTierZeroGroup } from '@/lib/utils/tier0';
import type { GroupDraft } from './useGroupDraft';

interface GroupDetailsSectionProps {
  group: GroupRow;
  edit: GroupDraft;
  /** The person or group in Managed by, as people call it. */
  managerName?: string;
  readOnly: boolean;
}

/** What the group is for, who answers for it, and what identifies it. */
export default function GroupDetailsSection({ group, edit, managerName, readOnly }: GroupDetailsSectionProps) {
  const { draft, changes } = edit;
  const manager = draft.managedBy ?? group.managedBy;
  return (
    <div className="space-y-4">
      <div>
        <InlineField
          as="textarea"
          label="Description"
          maxLength={1024}
          value={draft.description ?? group.description}
          // AD keeps one line. A pasted line break becomes a space.
          onChange={(e) => edit.setText('description', e.target.value.replace(/\s*\n\s*/g, ' '))}
          changed={changes.description !== undefined}
          readOnly={readOnly}
        />
        <InlineRow label="Managed by" changed={changes.managedBy !== undefined}>
          <DirectoryPicker
            inline
            aria-label="Managed by"
            kinds={['user', 'group']}
            placeholder={readOnly ? '—' : 'Choose a person or group'}
            exclude={[group.dn]}
            excludeNote="The same group"
            disabled={readOnly}
            value={manager ? { dn: manager, name: draft.managedBy === undefined ? managerName : undefined } : null}
            onChange={(entry) => edit.setText('managedBy', entry?.dn ?? '')}
          />
        </InlineRow>
        <InlineRow label="Email">
          <InlineText>{group.mail}</InlineText>
        </InlineRow>
      </div>
      <div>
        <InlineRow label="Created">
          <InlineText>{group.whenCreated && formatDateTime(group.whenCreated)}</InlineText>
        </InlineRow>
        <InlineRow label="Last change">
          <InlineText>{group.whenChanged && formatDateTime(group.whenChanged)}</InlineText>
        </InlineRow>
        <InlineRow label="Distinguished name">
          <InlineText mono copy={{ value: group.dn, label: 'Copy distinguished name' }}>
            {group.dn}
          </InlineText>
        </InlineRow>
      </div>
    </div>
  );
}

/** The groups that this group is a member of. They are changed there, not here. */
export function GroupParentsSection({ group, hrefOf }: { group: GroupRow; hrefOf: (dn: string) => string }) {
  if (group.memberOf.length === 0) return <p className="py-1 text-[var(--color-text-secondary)]">Not a member of another group.</p>;
  return (
    <ul className="-mx-2">
      {[...group.memberOf]
        .sort((a, b) => rdnValue(a).localeCompare(rdnValue(b)))
        .map((dn) => (
          <MembershipItem
            key={dn}
            dn={dn}
            name={rdnValue(dn)}
            icon={<UsersRound />}
            href={hrefOf(dn)}
            badge={isTierZeroGroup(dn) && <Tier0Badge />}
            detail={containerPath(parentDn(dn))}
          />
        ))}
    </ul>
  );
}
