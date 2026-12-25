'use client';

import { Check, Circle } from 'lucide-react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { checkPasswordRequirements, DEFAULT_MIN_LENGTH, type PasswordRuleSet } from '@/lib/utils/password-generator';

export interface PasswordRequirementsProps extends PasswordRuleSet {
  password?: string;
  className?: string;
}

/**
 * What the password still needs; a rule that is switched off is not in the list,
 * and the maximum only when it is exceeded. No strength meter: it can only repeat this
 * list, and a word like "Good" beside a missing rule would be wrong.
 */
export default function PasswordRequirements({ password = '', className, ...rules }: PasswordRequirementsProps) {
  const reqs = checkPasswordRequirements(password, rules);
  const { minLength = DEFAULT_MIN_LENGTH, maxLength } = rules;
  const items = [
    { label: `${minLength} character${minLength === 1 ? '' : 's'}`, met: reqs.minLength },
    { label: `At most ${maxLength} characters`, met: reqs.maxLength, isHidden: reqs.maxLength },
    { label: 'Uppercase letter', met: reqs.hasUpper, isHidden: rules.requireUppercase === false },
    { label: 'Lowercase letter', met: reqs.hasLower, isHidden: rules.requireLowercase === false },
    { label: 'Number', met: reqs.hasNumber, isHidden: rules.requireNumbers === false },
    { label: 'Special character', met: reqs.hasSpecial, isHidden: rules.requireSpecialChars === false },
  ].filter((item) => !item.isHidden);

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
