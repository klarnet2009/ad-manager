'use client';

import { ReactNode, useId } from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
}

export interface SegmentedControlProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onValueChange: (value: T) => void;
  /** Name of the choice, for example "Theme". */
  'aria-label': string;
  size?: 'sm' | 'md';
  /** Every option gets the same width and the control fills its container. */
  fullWidth?: boolean;
  className?: string;
}

/**
 * One choice of two to four that shows at once: a view, a theme. Native radio
 * buttons, so arrow keys and names come from the browser. For sections with
 * their own content use `Tabs`.
 */
export default function SegmentedControl<T extends string>({
  options,
  value,
  onValueChange,
  'aria-label': ariaLabel,
  size = 'md',
  fullWidth = false,
  className,
}: SegmentedControlProps<T>) {
  const name = useId();
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={twMerge(
        clsx('rounded-[var(--radius-md)] bg-[var(--color-bg-tertiary)] p-0.5', fullWidth ? 'flex w-full' : 'inline-flex'),
        className
      )}
    >
      {options.map((option) => (
        <label
          key={option.value}
          className={clsx(
            'relative inline-flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[var(--radius-sm)] font-medium select-none',
            // 44px with the padding of the track, which belongs to the target too.
            'pointer-coarse:min-h-10 pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-0.5',
            'transition-colors duration-[var(--duration-fast)]',
            'has-focus-visible:outline-2 has-focus-visible:outline-[var(--color-border-focus)]',
            size === 'sm' ? 'h-6 px-2 text-xs' : 'h-7 px-2.5 text-sm',
            fullWidth && 'flex-1',
            option.value === value
              ? 'bg-[var(--color-segment)] text-[var(--color-text-primary)] shadow-[var(--shadow-ring),var(--shadow-xs)]'
              : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] active:bg-[var(--color-press)]'
          )}
        >
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={option.value === value}
            onChange={() => onValueChange(option.value)}
            className="sr-only"
          />
          {option.icon && (
            <span className="inline-flex shrink-0 [&_svg]:size-3.5" aria-hidden="true">
              {option.icon}
            </span>
          )}
          {option.label}
        </label>
      ))}
    </div>
  );
}
