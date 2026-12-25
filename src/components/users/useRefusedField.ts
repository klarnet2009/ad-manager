'use client';

import { useState } from 'react';
import { ApiError } from '@/lib/query';

/** The field that the server names in its answer, by its name in the API. */
export function refusedField(error: unknown): string | undefined {
  if (!(error instanceof ApiError)) return undefined;
  if (typeof error.data.field === 'string') return error.data.field;
  // Only the text tells a logon name in the domain from an object name in the OU.
  if (error.code === 'name_taken') return /^The logon name /.test(error.message) ? 'samAccountName' : 'displayName';
  return undefined;
}

/** The server writes the last sentence without its full stop. */
export const refusalText = ({ message }: Error) => (message.includes('. ') ? `${message.replace(/\.$/, '')}.` : message);

/**
 * A value that the server refused, for a form that shows errors at its `fields`.
 * The error goes as soon as `typed` changes: pass everything that decides it.
 */
export function useRefusedField<Field extends string>(fields: readonly Field[], typed: string) {
  const [refused, setRefused] = useState<{ typed: string; field: Field; text: string } | null>(null);
  return {
    errors: (refused?.typed === typed ? { [refused.field]: refused.text } : {}) as Partial<Record<Field, string>>,
    /** Keeps an error that belongs to one of the fields, and throws every other one on. */
    refuse: (error: unknown): undefined => {
      const field = fields.find((name) => name === refusedField(error));
      if (!field) throw error;
      setRefused({ typed, field, text: refusalText(error as Error) });
      return undefined;
    },
  };
}
