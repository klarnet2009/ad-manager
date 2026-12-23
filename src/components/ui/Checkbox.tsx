'use client';

import { InputHTMLAttributes, forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { Check, Minus } from 'lucide-react';

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: string;
  indeterminate?: boolean;
}

const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(
  ({ className, label, indeterminate, id, autoComplete = 'off', ...props }, ref) => {
    const innerRef = useRef<HTMLInputElement>(null);
    useImperativeHandle(ref, () => innerRef.current as HTMLInputElement);

    useEffect(() => {
      if (innerRef.current) {
        innerRef.current.indeterminate = !!indeterminate;
      }
    }, [indeterminate]);

    return (
      <label
        className={twMerge(
          clsx('inline-flex items-center gap-2 cursor-pointer select-none', {
            'opacity-50 cursor-not-allowed': props.disabled,
          }),
          className
        )}
      >
        <span className="relative flex items-center justify-center">
          <input
            ref={innerRef}
            type="checkbox"
            id={id}
            autoComplete={autoComplete}
            className="sr-only peer"
            {...props}
          />
          <span
            className={clsx(
              'h-4 w-4 rounded-[var(--radius-sm)] border-2 flex items-center justify-center transition-colors duration-[var(--duration-fast)] ease-in-out',
              'border-[var(--color-border-control)] bg-[var(--color-bg-primary)] hover:border-[var(--color-text-tertiary)]',
              'peer-checked:bg-[var(--color-primary-600)] peer-checked:border-[var(--color-primary-600)]',
              'peer-indeterminate:bg-[var(--color-primary-600)] peer-indeterminate:border-[var(--color-primary-600)]',
              'peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--color-border-focus)] peer-focus-visible:ring-offset-2',
              'peer-disabled:border-[var(--color-border-secondary)] peer-disabled:bg-[var(--color-bg-disabled)] peer-checked:peer-disabled:border-transparent peer-checked:peer-disabled:bg-[var(--color-text-tertiary)]',
              'peer-checked:[&_[data-check-icon]]:block',
              'peer-indeterminate:[&_[data-check-icon]]:hidden',
              'peer-indeterminate:[&_[data-indeterminate-icon]]:block'
            )}
          >
            <Minus
              data-indeterminate-icon
              className="hidden h-3 w-3 text-white"
              style={{ strokeWidth: 3 }}
            />
            <Check
              data-check-icon
              className="hidden h-3 w-3 text-white"
              style={{ strokeWidth: 3 }}
            />
          </span>
        </span>
        {label && (
          <span className="text-sm text-[var(--color-text-primary)]">{label}</span>
        )}
      </label>
    );
  }
);

Checkbox.displayName = 'Checkbox';

export default Checkbox;
