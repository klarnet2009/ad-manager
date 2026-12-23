'use client';

import { InputHTMLAttributes, forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { Check, Minus } from 'lucide-react';

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: string;
  indeterminate?: boolean;
}

/** Without a visible `label` it needs an `aria-label` that names the object, not the row number. */
const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(
  ({ className, label, indeterminate, id, autoComplete = 'off', ...props }, ref) => {
    const innerRef = useRef<HTMLInputElement>(null);
    useImperativeHandle(ref, () => innerRef.current as HTMLInputElement);

    useEffect(() => {
      if (innerRef.current) innerRef.current.indeterminate = !!indeterminate;
    }, [indeterminate]);

    return (
      <label
        className={twMerge(
          clsx(
            'inline-flex items-center gap-2 select-none pointer-coarse:min-h-11 pointer-coarse:min-w-11',
            !label && 'justify-center',
            props.disabled ? 'cursor-not-allowed' : 'cursor-pointer'
          ),
          className
        )}
      >
        <input ref={innerRef} type="checkbox" id={id} autoComplete={autoComplete} className="peer sr-only" {...props} />
        <span
          aria-hidden="true"
          className={clsx(
            'flex size-4 shrink-0 items-center justify-center rounded-[4px] border border-[var(--color-border-control)] bg-[var(--color-bg-primary)] text-white',
            'transition-[background-color,border-color] duration-[var(--duration-fast)] ease-out',
            'peer-enabled:hover:border-[var(--color-border-control-hover)]',
            'peer-checked:border-transparent peer-checked:bg-[var(--color-accent-fill)] peer-indeterminate:border-transparent peer-indeterminate:bg-[var(--color-accent-fill)]',
            'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--color-border-focus)]',
            'peer-disabled:opacity-45',
            '[&_svg]:hidden peer-checked:[&_[data-check]]:block peer-indeterminate:[&_[data-check]]:hidden peer-indeterminate:[&_[data-minus]]:block'
          )}
        >
          <Minus data-minus className="size-3" style={{ strokeWidth: 3 }} />
          <Check data-check className="size-3" style={{ strokeWidth: 3 }} />
        </span>
        {label && (
          <span className={clsx('text-sm', props.disabled ? 'text-[var(--color-text-tertiary)]' : 'text-[var(--color-text-primary)]')}>{label}</span>
        )}
      </label>
    );
  }
);

Checkbox.displayName = 'Checkbox';

export default Checkbox;
