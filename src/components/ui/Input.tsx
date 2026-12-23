'use client';

import { InputHTMLAttributes, forwardRef, useId, useState, ReactNode, TextareaHTMLAttributes } from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { Eye, EyeOff } from 'lucide-react';
import Spinner from './Spinner';
import { FIELD, FIELD_EDGE, FIELD_EDGE_ERROR, FIELD_ERROR, FIELD_HELP, FIELD_LABEL } from './classes';

// A value that cannot be changed here reads as text on a quiet fill, not as an empty promise of a field.
const READ_ONLY =
  'read-only:cursor-default read-only:border-transparent read-only:bg-[var(--color-bg-disabled)] read-only:enabled:hover:border-transparent read-only:focus:border-[var(--color-border-focus)]';

function FieldLabel({ htmlFor, required, children }: { htmlFor: string; required?: boolean; children: ReactNode }) {
  return (
    <label htmlFor={htmlFor} className={FIELD_LABEL}>
      {children}
      {required && (
        <span className="ms-0.5 text-[var(--color-text-tertiary)]" aria-hidden="true">
          *
        </span>
      )}
    </label>
  );
}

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
    const describedBy = clsx(ariaDescribedBy, error ? errorId : helperText && helperId) || undefined;
    const hasEnd = !!rightIcon || isLoading || isPassword;

    return (
      <div className={twMerge('w-full', containerClassName)}>
        {label && <FieldLabel htmlFor={id} required={required}>{label}</FieldLabel>}

        <div className="relative">
          {leftIcon && (
            <span className="pointer-events-none absolute inset-y-0 start-0 flex items-center ps-2.5 text-[var(--color-text-tertiary)] [&_svg]:size-4">
              {leftIcon}
            </span>
          )}
          <input
            ref={ref}
            id={id}
            autoComplete={autoComplete}
            className={twMerge(
              clsx(
                FIELD,
                READ_ONLY,
                'h-[var(--control-h)] pointer-coarse:min-h-11',
                leftIcon ? 'ps-8' : 'ps-2.5',
                hasEnd ? (isPassword && (rightIcon || isLoading) ? 'pe-14' : 'pe-9') : 'pe-2.5',
                error ? FIELD_EDGE_ERROR : FIELD_EDGE,
                className
              )
            )}
            type={isPassword && show ? 'text' : type}
            disabled={disabled}
            required={required}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            {...props}
          />
          {hasEnd && (
            <span className="absolute inset-y-0 end-0 flex items-center gap-1 pe-2 text-[var(--color-text-tertiary)] [&_svg]:size-4">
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
                  disabled={disabled}
                  className="inline-flex size-6 items-center justify-center rounded-[var(--radius-sm)] transition-colors duration-[var(--duration-fast)] hover:text-[var(--color-text-primary)] active:bg-[var(--color-press)] disabled:cursor-not-allowed pointer-coarse:-me-2"
                >
                  {show ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                </button>
              )}
            </span>
          )}
          {isPassword && (
            <span id={toggleWarnId} className="sr-only">
              Warning: this will display your password on the screen.
            </span>
          )}
        </div>

        {error ? (
          <p id={errorId} className={FIELD_ERROR}>{error}</p>
        ) : (
          helperText && <p id={helperId} className={FIELD_HELP}>{helperText}</p>
        )}
      </div>
    );
  }
);

Input.displayName = 'Input';

export default Input;

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  helperText?: string;
  containerClassName?: string;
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

    return (
      <div className={twMerge('w-full', containerClassName)}>
        {label && <FieldLabel htmlFor={id} required={required}>{label}</FieldLabel>}
        <textarea
          ref={ref}
          id={id}
          rows={rows}
          className={twMerge(clsx(FIELD, READ_ONLY, 'min-h-16 resize-y px-2.5 py-1.5', error ? FIELD_EDGE_ERROR : FIELD_EDGE, className))}
          disabled={disabled}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={clsx(ariaDescribedBy, error ? errorId : helperText && helperId) || undefined}
          {...props}
        />
        {error ? (
          <p id={errorId} className={FIELD_ERROR}>{error}</p>
        ) : (
          helperText && <p id={helperId} className={FIELD_HELP}>{helperText}</p>
        )}
      </div>
    );
  }
);

Textarea.displayName = 'Textarea';
