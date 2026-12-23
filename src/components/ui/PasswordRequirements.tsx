'use client';

import { Check, Circle } from 'lucide-react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { checkPasswordRequirements } from '@/lib/utils/password-generator';

export interface PasswordRequirementsProps {
  password?: string;
  minLength?: number;
  className?: string;
}

/**
 * What the password still needs. No strength meter: it can only repeat this
 * list, and a word like "Good" beside a missing rule would be wrong.
 */
export default function PasswordRequirements({ password = '', minLength = 12, className }: PasswordRequirementsProps) {
  const reqs = checkPasswordRequirements(password, minLength);
  const items = [
    { label: `${minLength} characters`, met: reqs.minLength },
    { label: 'Uppercase letter', met: reqs.hasUpper },
    { label: 'Lowercase letter', met: reqs.hasLower },
    { label: 'Number', met: reqs.hasNumber },
    { label: 'Special character', met: reqs.hasSpecial },
  ];

  return (
    <ul aria-label="Password requirements" aria-live="polite" className={twMerge('flex flex-wrap gap-x-4 gap-y-1 text-xs', className)}>
      {items.map(({ label, met }) => (
        <li
          key={label}
          className={clsx('inline-flex items-center gap-1.5', met ? 'text-[var(--color-tint-success-text)]' : 'text-[var(--color-text-secondary)]')}
        >
          {met ? (
            <Check className="size-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <Circle className="mx-1 size-1.5 shrink-0 fill-current text-[var(--color-border-control)]" aria-hidden="true" />
          )}
          {label}
          <span className="sr-only">{met ? ', met' : ', missing'}</span>
        </li>
      ))}
    </ul>
  );
}
