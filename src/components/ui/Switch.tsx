'use client';

import { InputHTMLAttributes, forwardRef, useId } from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export interface SwitchProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  description?: string;
  containerClassName?: string;
}

/** A setting that takes effect by itself. For a choice that is saved with a form use `Checkbox`. */
const Switch = forwardRef<HTMLInputElement, SwitchProps>(
  ({ className, label, description, containerClassName, id: providedId, checked, disabled, onChange, autoComplete = 'off', ...props }, ref) => {
    const generatedId = useId();
    const id = providedId || generatedId;
    const descriptionId = `${id}-description`;

    return (
      <div className={twMerge(clsx('inline-flex gap-2.5', description ? 'items-start' : 'items-center'), containerClassName)}>
        {/* The label around the track is the touch target; the track itself stays small. */}
        <label
          htmlFor={id}
          className={clsx(
            'relative inline-flex min-h-5 shrink-0 items-center pointer-coarse:-my-3 pointer-coarse:min-h-11 pointer-coarse:min-w-11',
            disabled ? 'cursor-not-allowed opacity-45' : 'cursor-pointer'
          )}
        >
          <input
            ref={ref}
            id={id}
            type="checkbox"
            role="switch"
            checked={checked}
            disabled={disabled}
            onChange={onChange}
            autoComplete={autoComplete}
            aria-describedby={description ? descriptionId : undefined}
            className="peer sr-only"
            {...props}
          />
          <span
            aria-hidden="true"
            className={twMerge(
              clsx(
                'inline-flex h-[1.125rem] w-[1.875rem] items-center rounded-full p-0.5',
                'transition-colors duration-[var(--duration-normal)] ease-out',
                'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--color-border-focus)]',
                checked ? 'bg-[var(--color-accent-fill)]' : 'bg-[var(--color-border-control)]',
                className
              )
            )}
          >
            <span
              className={clsx(
                'size-3.5 rounded-full bg-white shadow-[var(--shadow-sm)]',
                'transition-[translate] duration-[var(--duration-normal)] ease-[var(--ease-in-out)] motion-reduce:transition-none',
                checked && 'translate-x-3'
              )}
            />
          </span>
        </label>

        {(label || description) && (
          <div className="min-w-0">
            {label && (
              <label
                htmlFor={id}
                className={clsx(
                  'block text-sm font-medium text-[var(--color-text-primary)]',
                  disabled ? 'cursor-not-allowed text-[var(--color-text-tertiary)]' : 'cursor-pointer'
                )}
              >
                {label}
              </label>
            )}
            {description && (
              <p id={descriptionId} className="text-xs text-pretty text-[var(--color-text-secondary)]">{description}</p>
            )}
          </div>
        )}
      </div>
    );
  }
);

Switch.displayName = 'Switch';

export default Switch;
