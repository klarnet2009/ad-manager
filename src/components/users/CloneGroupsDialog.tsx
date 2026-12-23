'use client';

import { useState } from 'react';
import { UsersRound } from 'lucide-react';
import DirectoryPicker, { type DirectoryEntry } from '@/components/directory/DirectoryPicker';
import { Alert, Button, FormDialog, Tier0Badge, useToast } from '@/components/ui';
import { useCloneGroups, useUpdateUser, type CloneResult } from '@/lib/query';
import type { UserRow } from '@/lib/types/dto';
import { rdnValue } from '@/lib/utils/dn-helpers';
import { isSameDn } from '@/lib/utils/dn-scope';
import { isTierZeroGroup } from '@/lib/utils/tier0';
import { UNDO_TOAST } from './useUserBulk';

const countGroups = (count: number) => `${count} ${count === 1 ? 'group' : 'groups'}`;

/** Gives an account the groups that a colleague has. Its own groups stay. */
export default function CloneGroupsDialog({ isOpen, onClose, user }: { isOpen: boolean; onClose: () => void; user: UserRow }) {
  const { addToast } = useToast();
  const clone = useCloneGroups();
  const update = useUpdateUser();
  const [source, setSource] = useState<DirectoryEntry | null>(null);
  const [result, setResult] = useState<CloneResult | null>(null);

  const theirs = [...(source?.memberOf ?? [])].sort((a, b) => rdnValue(a).localeCompare(rdnValue(b)));
  const missing = theirs.filter((dn) => !user.memberOf.some((own) => isSameDn(own, dn)));
  const shared = theirs.length - missing.length;

  const submit = async () => {
    if (!source) return;
    const answer = await clone.mutateAsync({ dn: user.dn, source: source.dn });
    if (answer.failed.length > 0) {
      setResult(answer);
      return;
    }
    const { added } = answer;
    addToast('success', `${user.name} added to ${countGroups(added.length)}`, {
      ...UNDO_TOAST,
      about: [user.dn],
      action: {
        label: 'Undo',
        onClick: () =>
          void update
            .mutateAsync({ dn: user.dn, changes: { removeGroups: added } })
            .then(({ warnings }) =>
              warnings.length > 0
                ? addToast('warning', warnings.join('. '), { title: 'Not every group was taken back', isPersistent: true })
                : addToast('success', `${user.name} removed from ${countGroups(added.length)}`)
            )
            .catch((error: Error) => addToast('error', error.message, { title: 'Undo did not work' })),
      },
    });
    onClose();
  };

  if (result) {
    return (
      <FormDialog
        isOpen={isOpen}
        onClose={onClose}
        title={`Groups of ${user.name}`}
        onSubmit={() => {}}
        submitLabel="Done"
        footer={(close) => (
          <Button key="done" onClick={close} autoFocus>
            Done
          </Button>
        )}
      >
        <Alert
          variant={result.added.length > 0 ? 'warning' : 'error'}
          title={result.added.length > 0 ? `Added to ${countGroups(result.added.length)}, ${result.failed.length} failed` : 'No group was added'}
        />
        <ul className="mt-3 space-y-2">
          {result.failed.map(({ dn, error }) => (
            <li key={dn} className="text-sm">
              <span className="block font-medium" title={dn}>{rdnValue(dn)}</span>
              <span className="block text-[var(--color-tint-error-text)]">{error}</span>
            </li>
          ))}
        </ul>
      </FormDialog>
    );
  }

  return (
    <FormDialog
      isOpen={isOpen}
      onClose={onClose}
      title={`Clone groups to ${user.name}`}
      description="Adds the groups of a colleague. Nothing is taken away."
      submitLabel={missing.length > 0 ? `Add ${countGroups(missing.length)}` : 'Add groups'}
      canSubmit={missing.length > 0}
      onSubmit={submit}
    >
      <DirectoryPicker autoFocus label="Copy from" kinds={['user']} placeholder="Search a colleague" exclude={[user.dn]} excludeNote="The same person" value={source} onChange={setSource} />
      <div className="mt-4 min-h-32 text-sm">
        {source && missing.length > 0 && (
          <>
            <h3 className="text-xs font-medium text-[var(--color-text-tertiary)]">Will be added</h3>
            <ul className="mt-1">
              {missing.map((dn) => (
                <li key={dn} title={dn} className="flex h-8 items-center gap-2.5">
                  <UsersRound className="size-4 shrink-0 text-[var(--color-text-tertiary)]" aria-hidden="true" />
                  <span className="min-w-0 truncate">{rdnValue(dn)}</span>
                  {isTierZeroGroup(dn) && <Tier0Badge />}
                </li>
              ))}
            </ul>
          </>
        )}
        {source && (
          <p className={missing.length > 0 ? 'mt-2 text-xs text-[var(--color-text-secondary)]' : 'text-[var(--color-text-secondary)]'}>
            {theirs.length === 0
              ? `${source.name} has no groups besides the primary group.`
              : missing.length === 0
                ? `${user.name} is in all groups of ${source.name} already.`
                : shared > 0 && `${countGroups(shared)} of ${source.name} ${shared === 1 ? 'is' : 'are'} there already.`}
          </p>
        )}
      </div>
    </FormDialog>
  );
}
