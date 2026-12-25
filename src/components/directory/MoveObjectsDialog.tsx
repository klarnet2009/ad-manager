'use client';

import { useState } from 'react';
import { Alert, FormDialog } from '@/components/ui';
import { PartlyUndone, type BulkMessages } from '@/hooks/useBulkRun';
import { containerPath, errorMessage, type BulkResult } from '@/lib/query';
import { parentDn, rdnOf } from '@/lib/utils/dn-helpers';
import { isSameDn } from '@/lib/utils/dn-scope';
import DirectoryPicker, { type DirectoryEntry } from './DirectoryPicker';

export interface MoveObjectsDialogProps<R extends { dn: string; name: string }> {
  isOpen: boolean;
  onClose: () => void;
  rows: R[];
  /** "WS-001", or "3 computers". */
  what: string;
  submitLabel: string;
  /** Said above the field, when the move has a consequence that people may not expect. */
  warning?: string;
  /** From `useBulkRun`. */
  run: (rows: R[], action: { action: 'move'; targetOU: string }, messages: BulkMessages<R>) => Promise<BulkResult>;
  /** After the change. `failed` holds the objects that were left where they were. */
  onDone?: (result: BulkResult) => void;
}

/** Moves one object or a selection to another OU. The message offers to move them back. */
export default function MoveObjectsDialog<R extends { dn: string; name: string }>({ isOpen, onClose, rows, what, submitLabel, warning, run, onDone }: MoveObjectsDialogProps<R>) {
  const [target, setTarget] = useState<DirectoryEntry | null>(null);
  const from = [...new Set(rows.map((row) => parentDn(row.dn)))];
  const moving = target ? rows.filter((row) => !isSameDn(parentDn(row.dn), target.dn)) : rows;

  const submit = async () => {
    if (!target) return;
    const result = await run(moving, { action: 'move', targetOU: target.dn }, {
      done: `moved to ${containerPath(target.dn)}`,
      undo: async (changed) => {
        const problems: string[] = [];
        const places = from.filter((place) => changed.some((row) => parentDn(row.dn) === place));
        // One place that refuses must not keep the others from getting their objects back.
        for (const place of places) {
          const back = changed.filter((row) => parentDn(row.dn) === place).map((row) => ({ ...row, dn: `${rdnOf(row.dn)},${target.dn}` }));
          try {
            await run(back, { action: 'move', targetOU: place }, { done: `moved back to ${containerPath(place)}` });
          } catch (error) {
            problems.push(back.length === 1 ? `${back[0].name}: ${errorMessage(error)}` : errorMessage(error));
          }
        }
        if (problems.length === 0) return;
        const text = problems.map((problem) => problem.replace(/\.$/, '')).join('. ');
        throw problems.length < places.length ? new PartlyUndone(text) : new Error(text);
      },
    });
    onDone?.(result);
    onClose();
  };

  return (
    <FormDialog
      isOpen={isOpen}
      onClose={onClose}
      size="sm"
      title={`Move ${what}`}
      description={`Now in ${from.length === 1 ? containerPath(from[0]) : `${from.length} OUs`}. Other Group Policies may apply.`}
      submitLabel={submitLabel}
      canSubmit={!!target && moving.length > 0}
      onSubmit={submit}
    >
      {warning && <Alert variant="warning" className="mb-4">{warning}</Alert>}
      <DirectoryPicker autoFocus label="Move to" kinds={['ou']} value={target} onChange={setTarget} />
      <p className="mt-1.5 min-h-4 text-xs text-[var(--color-text-secondary)]">{moving.length === 0 && 'Already there.'}</p>
    </FormDialog>
  );
}
