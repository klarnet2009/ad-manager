'use client';

import { InputHTMLAttributes, forwardRef, useId } from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export interface SwitchProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  description?: string;
  containerClassName?: string;
}

const Switch = forwardRef<HTMLInputElement, SwitchProps>(
  (
    {
      className,
      label,
      description,
      containerClassName,
      id: providedId,
      checked,
      disabled,
      onChange,
      autoComplete = 'off',
      ...props
    },
    ref
  ) => {
    const generatedId = useId();
    const id = providedId || generatedId;

    return (
      <div className={twMerge('inline-flex items-center gap-3', containerClassName)}>
        {/* Hit target stays 44px on coarse pointers; the pill itself stays 24×44. */}
        <div className="relative inline-flex min-h-11 min-w-11 items-center justify-center sm:min-h-0 sm:min-w-0">
          <input
            ref={ref}
            id={id}
            type="checkbox"
            role="switch"
            checked={checked}
            disabled={disabled}
            onChange={onChange}
            autoComplete={autoComplete}
            className="sr-only peer"
            {...props}
          />
          
          {/* Switch Track */}
          <label
            htmlFor={id}
            className={twMerge(
              clsx(
                'relative inline-flex h-6 w-11 shrink-0 items-center cursor-pointer rounded-full',
                'transition-colors duration-[var(--duration-fast)] ease-in-out',
                'peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--color-border-focus)] peer-focus-visible:ring-offset-2',
                // Checked state
                checked
                  ? 'bg-[var(--color-primary-600)]'
                  : 'bg-[var(--color-bg-tertiary)] ring-1 ring-inset ring-[var(--color-border-control)]',
                // Disabled state
                disabled && 'cursor-not-allowed opacity-60',
                // Hover states
                !disabled && !checked && 'hover:bg-[var(--color-border-secondary)]',
                !disabled && checked && 'hover:bg-[var(--color-primary-700)]',
                className
              )
            )}
          >
            {/* Switch Thumb */}
            <span
              className={clsx(
                'pointer-events-none inline-block h-5 w-5',
                'rounded-full bg-white shadow-sm',
                'transform transition duration-[var(--duration-fast)] ease-in-out',
                'translate-y-0',
                checked ? 'translate-x-6' : 'translate-x-0.5'
              )}
              aria-hidden="true"
            />
          </label>
        </div>

        {/* Label and Description */}
        {(label || description) && (
          <div className="flex flex-col">
            {label && (
              <label
                htmlFor={id}
                className={clsx(
                  'text-sm font-medium text-[var(--color-text-primary)]',
                  !disabled && 'cursor-pointer',
                  disabled && 'cursor-not-allowed opacity-60'
                )}
              >
                {label}
              </label>
            )}
            {description && (
              <p className={clsx(
                'text-sm text-[var(--color-text-secondary)]',
                disabled && 'opacity-60'
              )}>
                {description}
              </p>
            )}
          </div>
        )}
      </div>
    );
  }
);

Switch.displayName = 'Switch';

export default Switch;
