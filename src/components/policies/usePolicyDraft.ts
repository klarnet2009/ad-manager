'use client';

import { useMemo, useState } from 'react';
import { gpoKey, type GpoChanges } from '@/lib/query';
import type { GpoRow } from '@/lib/types/dto';

/** Only what the person touched; the rest comes from the policy, also after it is read again. */
type Draft = Required<GpoChanges>;

const FIELDS = ['displayName', 'description', 'status'] as const;

/** The unsaved changes of one policy. They are gone with the next policy. */
export function usePolicyDraft(gpo: GpoRow | undefined) {
  const owner = gpo ? gpoKey(gpo.id) : '';
  const [state, setState] = useState<{ owner: string; draft: Partial<Draft> }>({ owner, draft: {} });
  const draft = state.owner === owner ? state.draft : undefined;

  return useMemo(() => {
    const saved: Draft = { displayName: gpo?.name ?? '', description: gpo?.description ?? '', status: gpo?.status ?? 'All Enabled' };
    const values: Draft = { ...saved, ...draft };
    const changes: GpoChanges = Object.fromEntries(
      FIELDS.map((field) => [field, values[field].trim()]).filter(([field, value]) => value !== saved[field as keyof Draft].trim())
    );
    return {
      values,
      changes,
      count: Object.keys(changes).length,
      error: changes.displayName === '' ? 'Enter a name' : undefined,
      set: (change: Partial<Draft>) => setState((now) => ({ owner, draft: { ...(now.owner === owner && now.draft), ...change } })),
      clear: () => setState({ owner, draft: {} }),
    };
  }, [gpo?.name, gpo?.description, gpo?.status, draft, owner]);
}

export type PolicyDraft = ReturnType<typeof usePolicyDraft>;
