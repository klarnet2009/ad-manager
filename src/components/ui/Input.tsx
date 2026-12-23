'use client';

import { InputHTMLAttributes, forwardRef, useId, useState, ReactNode } from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { Eye, EyeOff } from 'lucide-react';
import Spinner from './Spinner';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  isLoading?: boolean;
  containerClassName?: string;
}

const Input = forwardRef<HTMLInputElement, InputProps>(
  (
    {
      className,
      label,
      error,
      helperText,
      leftIcon,
      rightIcon,
      isLoading,
      containerClassName,
      id: providedId,
      disabled,
      required,
      type,
      'aria-describedby': ariaDescribedBy,
      autoComplete = 'off',
      ...props
    },
    ref
  ) => {
    const generatedId = useId();
    const id = providedId || generatedId;
    const errorId = `${id}-error`;
    const helperId = `${id}-helper`;
    const toggleWarnId = `${id}-pwd-warning`;

    const isPassword = type === 'password';
    const [show, setShow] = useState(false);
    const effectiveType = isPassword ? (show ? 'text' : 'password') : type;

    // Determine aria-describedby
    const describedBy = clsx(
      ariaDescribedBy,
      error && errorId,
      helperText && !error && helperId
    ) || undefined;

    const hasLeftIcon = !!leftIcon;
    const hasRightIcon = !!rightIcon || isLoading || isPassword;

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

        {/* Input Container */}
        <div className="relative">
          {/* Left Icon */}
          {hasLeftIcon && (
            <div className="absolute inset-y-0 left-0 ps-3 flex items-center pointer-events-none text-[var(--color-text-tertiary)]">
              {leftIcon}
            </div>
          )}

          {/* Input Element */}
          <input
            ref={ref}
            id={id}
            autoComplete={autoComplete}
            className={twMerge(
              clsx(
                // 16px on phones: iOS Safari zooms the page when a focused
                // control is smaller, and never zooms back out. Dense 14px
                // returns from sm: up.
                'block w-full text-base sm:text-sm',
                'rounded-[var(--radius-md)] border',
                'bg-[var(--color-bg-primary)]',
                'text-[var(--color-text-primary)]',
                'placeholder:text-[var(--color-text-tertiary)]',
                'transition-[border-color,box-shadow] duration-[var(--duration-fast)] ease-in-out',
                'focus:outline-none',
                'disabled:bg-[var(--color-bg-disabled)] disabled:cursor-not-allowed disabled:opacity-60',
                'read-only:bg-[var(--color-bg-secondary)] read-only:cursor-default',
                // Padding based on icons
                hasLeftIcon && 'ps-10',
                hasRightIcon && (isPassword && rightIcon ? 'pe-16' : 'pe-10'),
                !hasLeftIcon && 'ps-3',
                !hasRightIcon && 'pe-3',
                'py-2',
                // Keep compact desktop controls while reaching the 44px
                // mobile touch target.
                'h-[var(--control-h)] min-h-11 sm:min-h-0 pointer-coarse:min-h-11',
                // Border + focus-ring states (translucent indigo / red via token shadows)
                error
                  ? 'border-[var(--color-error-500)] focus:border-[var(--color-error-500)] focus:shadow-[var(--shadow-focus-error)]'
                  : 'border-[var(--color-border-control)] hover:border-[var(--color-border-control-hover)] focus:border-[var(--color-border-focus)] focus:shadow-[var(--shadow-focus)]',
                className
              )
            )}
            type={effectiveType}
            disabled={disabled}
            required={required}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            {...props}
          />

          {/* Right Icon / Loading */}
          {hasRightIcon && (
            <div className="absolute inset-y-0 right-0 pe-3 flex items-center gap-1 text-[var(--color-text-tertiary)]">
              {isLoading ? (
                <Spinner size="sm" label="" className="pointer-events-none" />
              ) : (
                rightIcon && <span className="pointer-events-none flex items-center">{rightIcon}</span>
              )}
              {isPassword && (
                <button
                  type="button"
                  onClick={() => setShow((s) => !s)}
                  aria-pressed={show}
                  aria-label={show ? 'Hide password' : 'Show password'}
                  aria-describedby={toggleWarnId}
                  tabIndex={disabled ? -1 : 0}
                  disabled={disabled}
                  className={twMerge(
                    clsx(
                      'inline-flex items-center justify-center',
                      'h-11 w-11 min-h-11 min-w-11 sm:h-6 sm:w-6 sm:min-h-[24px] sm:min-w-[24px] rounded',
                      'text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)]',
                      'focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)]',
                      'disabled:cursor-not-allowed disabled:opacity-60'
                    )
                  )}
                >
                  {show ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              )}
            </div>
          )}
          {isPassword && (
            <span id={toggleWarnId} className="sr-only">
              Warning: this will display your password on the screen.
            </span>
          )}
        </div>

        {/* Error Message */}
        {error && (
          <p
            id={errorId}
            className="mt-1.5 text-sm text-[var(--color-tint-error-text)] flex items-center gap-1"
          >
            <svg
              className="h-4 w-4 flex-shrink-0"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.5}
                d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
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

Input.displayName = 'Input';

export default Input;

// Textarea component based on same design
export interface TextareaProps extends InputHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  helperText?: string;
  containerClassName?: string;
  rows?: number;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  (
    {
      className,
      label,
      error,
      helperText,
      containerClassName,
      id: providedId,
      disabled,
      required,
      rows = 4,
      'aria-describedby': ariaDescribedBy,
      ...props
    },
    ref
  ) => {
    const generatedId = useId();
    const id = providedId || generatedId;
    const errorId = `${id}-error`;
    const helperId = `${id}-helper`;

    const describedBy = clsx(
      ariaDescribedBy,
      error && errorId,
      helperText && !error && helperId
    ) || undefined;

    return (
      <div className={twMerge('w-full', containerClassName)}>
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

        <textarea
          ref={ref}
          id={id}
          rows={rows}
          className={twMerge(
            clsx(
              // 16px on phones for the same iOS zoom reason as Input above.
              'block w-full text-base sm:text-sm',
              'rounded-[var(--radius-md)] border',
              'bg-[var(--color-bg-primary)]',
              'text-[var(--color-text-primary)]',
              'placeholder:text-[var(--color-text-tertiary)]',
              'transition-[border-color,box-shadow] duration-[var(--duration-fast)] ease-in-out',
              'focus:outline-none',
              'disabled:bg-[var(--color-bg-disabled)] disabled:cursor-not-allowed disabled:opacity-60',
              'read-only:bg-[var(--color-bg-secondary)] read-only:cursor-default',
              'px-3 py-2',
              'resize-y min-h-[80px]',
              error
                ? 'border-[var(--color-error-500)] focus:border-[var(--color-error-500)] focus:shadow-[var(--shadow-focus-error)]'
                : 'border-[var(--color-border-control)] hover:border-[var(--color-border-control-hover)] focus:border-[var(--color-border-focus)] focus:shadow-[var(--shadow-focus)]',
              className
            )
          )}
          disabled={disabled}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          {...props}
        />

        {error && (
          <p id={errorId} className="mt-1.5 text-sm text-[var(--color-tint-error-text)]">
            {error}
          </p>
        )}

        {!error && helperText && (
          <p id={helperId} className="mt-1.5 text-sm text-[var(--color-text-secondary)]">
            {helperText}
          </p>
        )}
      </div>
    );
  }
);

Textarea.displayName = 'Textarea';
