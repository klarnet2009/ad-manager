'use client';

import { SelectHTMLAttributes, forwardRef, ReactNode, useId } from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { ChevronDown } from 'lucide-react';
import { FIELD, FIELD_EDGE, FIELD_EDGE_ERROR, FIELD_ERROR, FIELD_HELP, FIELD_LABEL } from './classes';

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  helperText?: string;
  leftIcon?: ReactNode;
  containerClassName?: string;
}

/** A native select in a form. globals.css gives the opened list the look of the menus. */
const Select = forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, children, label, error, helperText, leftIcon, containerClassName, disabled, required, id: providedId, ...props }, ref) => {
    const reactId = useId();
    const id = providedId || `select-${reactId}`;
    const errorId = `${id}-error`;
    const helperId = `${id}-helper`;

    return (
      <div className={twMerge('w-full', containerClassName)}>
        {label && (
          <label htmlFor={id} className={FIELD_LABEL}>
            {label}
            {required && (
              <span className="ms-0.5 text-[var(--color-text-tertiary)]" aria-hidden="true">
                *
              </span>
            )}
          </label>
        )}

        <div className="relative">
          {leftIcon && (
            <span className="pointer-events-none absolute inset-y-0 start-0 z-1 flex items-center ps-2.5 text-[var(--color-text-tertiary)] [&_svg]:size-4">
              {leftIcon}
            </span>
          )}
          <select
            ref={ref}
            id={id}
            disabled={disabled}
            required={required}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : helperText ? helperId : undefined}
            className={twMerge(
              clsx(
                FIELD,
                'flex h-[var(--control-h)] items-center truncate pe-8 pointer-coarse:min-h-11',
                leftIcon ? 'ps-8' : 'ps-2.5',
                error ? FIELD_EDGE_ERROR : FIELD_EDGE,
                className
              )
            )}
            {...props}
          >
            {children}
          </select>
          <ChevronDown
            className="pointer-events-none absolute end-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[var(--color-text-tertiary)]"
            aria-hidden="true"
          />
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

Select.displayName = 'Select';

export default Select;
