/**
 * Class lists that server components need too. Not in the component files:
 * a value exported from a 'use client' module is only a reference on the server.
 */
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'warning' | 'success' | 'ghost' | 'outline';
export type ButtonSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

// Base styles using design tokens
const BASE = `
  inline-flex items-center justify-center
  font-medium
  transition-[color,background-color,border-color,box-shadow,scale] duration-[var(--duration-slow)] ease-out active:duration-[var(--duration-fast)]
  focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2
  disabled:opacity-50 disabled:cursor-not-allowed disabled:pointer-events-none
  active:scale-[0.97]
`;

// Variant styles
const VARIANTS: Record<ButtonVariant, string> = {
  primary: `
    bg-[var(--color-primary-600)] text-white
    hover:bg-[var(--color-primary-700)]
    active:bg-[var(--color-primary-800)]
    focus-visible:ring-[var(--color-primary-500)]
    shadow-sm
  `,
  secondary: `
    bg-[var(--color-bg-tertiary)] text-[var(--color-text-primary)]
    hover:bg-[var(--color-bg-hover)]
    active:bg-[var(--color-bg-hover)]
    focus-visible:ring-[var(--color-border-focus)]
    border border-[var(--color-border-primary)]
  `,
  danger: `
    bg-[var(--color-error-600)] text-white
    hover:bg-[var(--color-error-700)]
    active:bg-[var(--color-error-700)]
    focus-visible:ring-[var(--color-error-500)]
    shadow-sm
  `,
  // warning/success start at step 700: white on 500 measures 2.15:1 and on
  // 600 measures 3.30:1, both short of the 4.5:1 a button label owes.
  // Step 700 gives 5.02:1, hover 800 gives 7.09/7.13.
  warning: `
    bg-[var(--color-warning-700)] text-white
    hover:bg-[var(--color-warning-800)]
    active:bg-[var(--color-warning-800)]
    focus-visible:ring-[var(--color-warning-500)]
    shadow-sm
  `,
  success: `
    bg-[var(--color-success-700)] text-white
    hover:bg-[var(--color-success-800)]
    active:bg-[var(--color-success-800)]
    focus-visible:ring-[var(--color-success-500)]
    shadow-sm
  `,
  ghost: `
    bg-transparent text-[var(--color-text-primary)]
    hover:bg-[var(--color-nav-hover)] hover:text-[var(--color-text-primary)]
    active:bg-[var(--color-press)]
    focus-visible:ring-[var(--color-border-focus)]
  `,
  outline: `
    bg-transparent text-[var(--color-text-primary)]
    border border-[var(--color-border-control)] hover:border-[var(--color-border-control-hover)]
    hover:bg-[var(--color-nav-hover)]
    active:bg-[var(--color-press)]
    focus-visible:ring-[var(--color-border-focus)]
  `,
};

// Size styles — heights track the density tokens (md ≈ 36px, sm ≈ 30px, lg ≈ 42px)
const SIZES: Record<ButtonSize, string> = {
  // Keep the dense desktop rhythm, but expand every interactive button
  // to the 44px touch target on phones.
  xs: 'h-7 min-h-11 sm:min-h-0 px-2.5 text-xs gap-1 rounded-[var(--radius-md)]',
  sm: 'h-[var(--control-h-sm)] min-h-11 sm:min-h-0 px-3 text-sm gap-1.5 rounded-[var(--radius-md)]',
  md: 'h-[var(--control-h)] min-h-11 sm:min-h-0 px-4 text-sm gap-2 rounded-[var(--radius-md)]',
  lg: 'h-[var(--control-h-lg)] min-h-11 sm:min-h-0 px-6 text-base gap-2 rounded-[var(--radius-lg)]',
  xl: 'h-14 px-8 text-lg gap-3 rounded-[var(--radius-xl)]',
};

/** The look of a button for elements that are not one, such as a Next `<Link>`. */
export function buttonClasses({
  variant = 'primary',
  size = 'md',
  className,
}: { variant?: ButtonVariant; size?: ButtonSize; className?: string } = {}) {
  return twMerge(clsx(BASE, VARIANTS[variant], SIZES[size], className));
}

/** The surface of a table: full width on a phone, rounded from md up. */
export const TABLE_SURFACE =
  '-mx-4 overflow-hidden border-y border-[var(--color-border-primary)] bg-[var(--color-bg-primary)] md:mx-0 md:rounded-[var(--radius-xl)] md:border-x';

/** Width of one filter: equal in every toolbar, and it shrinks before the row wraps. */
export const FILTER_ITEM = 'min-w-0 md:min-w-32 md:max-w-48 md:flex-1';
