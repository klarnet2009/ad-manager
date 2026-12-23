'use client';

import { SelectHTMLAttributes, forwardRef, ReactNode, useId } from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { ChevronDown } from 'lucide-react';

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  helperText?: string;
  leftIcon?: ReactNode;
  containerClassName?: string;
}

const Select = forwardRef<HTMLSelectElement, SelectProps>(
  (
    {
      className,
      children,
      label,
      error,
      helperText,
      leftIcon,
      containerClassName,
      disabled,
      required,
      id: providedId,
      ...props
    },
    ref
  ) => {
    const reactId = useId();
    const id = providedId || `select-${reactId}`;
    const errorId = `${id}-error`;
    const helperId = `${id}-helper`;

    const describedBy = clsx(
      error && errorId,
      helperText && !error && helperId
    ) || undefined;

    return (
      <div className={twMerge('w-full', containerClassName)}>
        {/* Label */}
        {label && (
          <label
            htmlFor={id}
            className="block text-sm font-medium text-[var(--color-text-primary)] mb-1.5"
          >
            {label}
            {required && (
              <span className="text-[var(--color-tint-error-text)] ms-0.5" aria-hidden="true">
                *
              </span>
            )}
          </label>
        )}

        {/* Select Container */}
        <div className="relative">
          {leftIcon && (
            <div className="absolute inset-y-0 left-0 ps-3 flex items-center pointer-events-none text-[var(--color-text-tertiary)]">
              {leftIcon}
            </div>
          )}

          <select
            ref={ref}
            id={id}
            disabled={disabled}
            required={required}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            className={twMerge(
              clsx(
                // 16px on phones: iOS Safari zooms the page when a focused
                // control is smaller, and never zooms back out.
                'block w-full appearance-none text-base sm:text-sm',
                'rounded-[var(--radius-md)] border',
                'bg-[var(--color-bg-primary)]',
                'text-[var(--color-text-primary)]',
                'transition-[border-color,box-shadow] duration-[var(--duration-fast)] ease-in-out',
                'focus:outline-none',
                'disabled:bg-[var(--color-bg-disabled)] disabled:cursor-not-allowed disabled:opacity-60',
                // Padding
                leftIcon ? 'ps-10' : 'ps-3',
                'pe-10 py-2',
                // Dense on desktop, comfortably tappable on phones.
                'h-[var(--control-h)] min-h-11 sm:min-h-0 pointer-coarse:min-h-11',
                // Border + focus-ring states (translucent indigo / red via token shadows)
                error
                  ? 'border-[var(--color-error-500)] focus:border-[var(--color-error-500)] focus:shadow-[var(--shadow-focus-error)]'
                  : 'border-[var(--color-border-control)] hover:border-[var(--color-border-control-hover)] focus:border-[var(--color-border-focus)] focus:shadow-[var(--shadow-focus)]',
                className
              )
            )}
            {...props}
          >
            {children}
          </select>

          {/* Dropdown arrow */}
          <div className="absolute inset-y-0 right-0 flex items-center px-2 pointer-events-none text-[var(--color-text-tertiary)]">
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          </div>
        </div>

        {/* Error Message */}
        {error && (
          <p id={errorId} className="mt-1.5 text-sm text-[var(--color-tint-error-text)]">
            {error}
          </p>
        )}

        {/* Helper Text */}
        {!error && helperText && (
          <p id={helperId} className="mt-1.5 text-sm text-[var(--color-text-secondary)]">
            {helperText}
          </p>
        )}
      </div>
    );
  }
);

Select.displayName = 'Select';

export default Select;
