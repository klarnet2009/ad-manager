'use client';

import { useState } from 'react';
import { ApiError } from '@/lib/query';

/**
 * A name that the directory refused because another object has it. The message
 * belongs to the field of the name, and goes as soon as `typed` changes: pass
 * everything that decides whether the name is free.
 *
 *   const taken = useTakenName(name);
 *   const group = await create.mutateAsync({ name }).catch(taken.refuse);
 *   if (!group) return;
 *   <Input label="Name" error={taken.error} />
 */
export function useTakenName(typed: string) {
  const [refused, setRefused] = useState<{ typed: string; text: string } | null>(null);
  return {
    error: refused?.typed === typed ? refused.text : undefined,
    /** Keeps this one refusal, and throws every other error on. */
    refuse: (error: unknown): undefined => {
      if (!(error instanceof ApiError) || error.code !== 'name_taken') throw error;
      // The server writes the last sentence without its full stop.
      setRefused({ typed, text: error.message.includes('. ') ? `${error.message.replace(/\.$/, '')}.` : error.message });
      return undefined;
    },
  };
}
