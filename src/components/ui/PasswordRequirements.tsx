'use client';

import { Check, X } from 'lucide-react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import {
  checkPasswordRequirements,
  calculatePasswordStrength,
} from '@/lib/utils/password-generator';

export interface PasswordRequirementsProps {
  password?: string;
  minLength?: number;
  className?: string;
  showStrengthBar?: boolean;
}

export default function PasswordRequirements({
  password = '',
  minLength = 12,
  className,
  showStrengthBar = true,
}: PasswordRequirementsProps) {
  const reqs = checkPasswordRequirements(password, minLength);
  const strength = calculatePasswordStrength(password, minLength);

  const items = [
    { label: `At least ${minLength} characters`, met: reqs.minLength },
    { label: 'Uppercase letter (A-Z)', met: reqs.hasUpper },
    { label: 'Lowercase letter (a-z)', met: reqs.hasLower },
    { label: 'Number (0-9)', met: reqs.hasNumber },
    { label: 'Special character (!@#$%…)', met: reqs.hasSpecial },
  ];

  const getStrengthBarColor = () => {
    switch (strength.score) {
      case 1:
        return 'bg-[var(--color-error-500)]';
      case 2:
        return 'bg-[var(--color-warning-500)]';
      case 3:
        return 'bg-[var(--color-primary-500)]';
      case 4:
        return 'bg-[var(--color-success-500)]';
      default:
        return 'bg-[var(--color-border-primary)]';
    }
  };

  return (
    <div
      className={twMerge(
        'rounded-lg border border-[var(--color-border-primary)] bg-[var(--color-bg-secondary)] p-3 text-xs',
        className
      )}
      aria-live="polite"
      aria-atomic="true"
    >
      {showStrengthBar && password.length > 0 && (
        <div className="mb-3 space-y-1">
          <div className="flex items-center justify-between text-[var(--color-text-secondary)]">
            <span className="font-medium">Password strength:</span>
            <span
              className={clsx(
                'font-semibold',
                strength.score <= 1 && 'text-[var(--color-tint-error-text)]',
                strength.score === 2 && 'text-[var(--color-warning-500)]',
                strength.score === 3 && 'text-[var(--color-tint-primary-text)]',
                strength.score >= 4 && 'text-[var(--color-tint-success-text)]'
              )}
            >
              {strength.label}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-bg-tertiary)]">
            <div
              className={clsx('h-full transition-all duration-300', getStrengthBarColor())}
              style={{ width: `${strength.percent}%` }}
            />
          </div>
        </div>
      )}

      <div className="space-y-1.5">
        <p className="font-medium text-[var(--color-text-secondary)] mb-1">
          Password requirements:
        </p>
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          {items.map((item) => (
            <li
              key={item.label}
              className={clsx(
                'flex items-center gap-1.5 text-xs transition-colors',
                item.met
                  ? 'text-[var(--color-tint-success-text)] font-medium'
                  : 'text-[var(--color-text-tertiary)]'
              )}
            >
              {item.met ? (
                <Check className="h-3.5 w-3.5 flex-shrink-0 text-[var(--color-success-500)]" aria-hidden="true" />
              ) : (
                <X className="h-3.5 w-3.5 flex-shrink-0 text-[var(--color-text-tertiary)]" aria-hidden="true" />
              )}
              <span>{item.label}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
