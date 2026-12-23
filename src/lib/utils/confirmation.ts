/**
 * Confirmation Schema and Utilities for Sensitive AD Operations
 *
 * Provides schemas and helpers to validate confirmation and audit reasons
 * for destructive/sensitive operations (password resets, deletions, enabling/disabling accounts).
 */

import { z } from 'zod';

/**
 * Confirmation schema for sensitive operations.
 * Validates that confirmation was provided and parses optional reason.
 */
export const confirmationSchema = z.object({
  confirm: z.union([z.boolean(), z.literal('true'), z.literal('1')]).optional(),
  confirmed: z.union([z.boolean(), z.literal('true'), z.literal('1')]).optional(),
  reason: z.string().max(500, 'Reason cannot exceed 500 characters').optional(),
  confirmName: z.string().max(256).optional(),
});

/** Its message is written for the person, so routes may return it as is. */
export class ConfirmationError extends Error {
  readonly name = 'ConfirmationError';
}

export type ConfirmationInput = z.infer<typeof confirmationSchema>;

/**
 * Strict confirmation schema for cases requiring mandatory reason and explicit confirm: true.
 */
export const strictConfirmationSchema = z.object({
  confirm: z.literal(true, {
    message: 'Confirmation is required',
  }),
  reason: z.string().min(5, 'Please provide a reason with at least 5 characters').max(500, 'Reason cannot exceed 500 characters'),
});

export type StrictConfirmationInput = z.infer<typeof strictConfirmationSchema>;

/**
 * Requires an explicit `confirm: true` (or `confirmed: true`) in the raw request
 * body and returns the audit reason (the default when none was given).
 * With `typedNames`, `confirmName` must also be one of these names.
 */
export function validateConfirmation(
  body: unknown,
  defaultReason: string = 'Administrative action',
  typedNames?: string[]
): { confirmed: true; reason: string } {
  const parsed = confirmationSchema.safeParse(body ?? {});
  if (!parsed.success) {
    throw new ConfirmationError(parsed.error.issues[0].message);
  }

  const { confirm, confirmed, reason, confirmName } = parsed.data;
  const isYes = (value: unknown) => value === true || value === 'true' || value === '1';
  if (confirm === false || confirmed === false || !(isYes(confirm) || isYes(confirmed))) {
    throw new ConfirmationError('Operation requires explicit confirmation.');
  }
  const typed = confirmName?.trim().toLowerCase();
  if (typedNames && !typedNames.some((name) => name && name.toLowerCase() === typed)) {
    throw new ConfirmationError(`${PRIVILEGED_OBJECT} Type its name (${typedNames[0]}) to confirm.`);
  }

  return { confirmed: true, reason: reason?.trim() || defaultReason };
}

const PRIVILEGED_OBJECT = 'This is a privileged object.';

/** True for the error above. The server finds Tier-0 objects that the name check in the pages misses. */
export function needsTypedName(error: string | undefined): boolean {
  return !!error?.startsWith(PRIVILEGED_OBJECT);
}
