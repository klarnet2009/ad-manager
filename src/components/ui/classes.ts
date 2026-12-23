/**
 * Class lists that server components need too. Not in the component files:
 * a value exported from a 'use client' module is only a reference on the server.
 */
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
export type ButtonSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

/** Press feedback of everything that is pressed as a whole. Rows and menu items darken instead. */
export const PRESS =
  'duration-[var(--duration-press-out)] ease-out active:scale-[var(--press-scale)] active:duration-[var(--duration-press-in)]';

const BASE = clsx(
  'relative inline-flex shrink-0 items-center justify-center whitespace-nowrap font-medium select-none [&_svg]:shrink-0',
  'transition-[color,background-color,box-shadow,opacity,scale]',
  PRESS,
  'disabled:cursor-not-allowed disabled:opacity-45 disabled:active:scale-100',
  'aria-disabled:cursor-not-allowed aria-disabled:opacity-45 aria-disabled:active:scale-100'
);

const VARIANTS: Record<ButtonVariant, string> = {
  // The one main action of a page or dialog.
  primary: 'bg-[var(--color-ink)] text-[var(--color-on-ink)] hover:bg-[var(--color-ink-hover)]',
  secondary: 'bg-[var(--color-bg-tertiary)] text-[var(--color-text-primary)] hover:bg-[var(--color-press)]',
  outline:
    'bg-[var(--color-bg-primary)] text-[var(--color-text-primary)] shadow-[inset_0_0_0_1px_var(--color-border-secondary),var(--shadow-xs)] hover:bg-[image:linear-gradient(var(--color-nav-hover),var(--color-nav-hover))]',
  ghost:
    'bg-transparent text-[var(--color-text-secondary)] hover:bg-[var(--color-nav-hover)] hover:text-[var(--color-text-primary)] active:bg-[var(--color-press)] aria-expanded:bg-[var(--color-press)] aria-expanded:text-[var(--color-text-primary)]',
  // Deletion, and nothing else.
  danger: 'bg-[var(--color-error-600)] text-white hover:bg-[var(--color-error-700)]',
};

// On a coarse pointer globals.css raises every button to 44px.
const SIZES: Record<ButtonSize, string> = {
  xs: 'h-6 gap-1 rounded-[var(--radius-sm)] px-2 text-xs',
  sm: 'h-[var(--control-h-sm)] gap-1.5 rounded-[var(--radius-sm)] px-2.5 text-sm',
  md: 'h-[var(--control-h)] gap-1.5 rounded-[var(--radius-md)] px-3 text-sm',
  lg: 'h-[var(--control-h-lg)] gap-2 rounded-[var(--radius-md)] px-4 text-sm',
  xl: 'h-11 gap-2 rounded-[var(--radius-lg)] px-5 text-[0.875rem]',
};

/** The look of a button for elements that are not one, such as a Next `<Link>`. */
export function buttonClasses({
  variant = 'primary',
  size = 'md',
  className,
}: { variant?: ButtonVariant; size?: ButtonSize; className?: string } = {}) {
  return twMerge(clsx(BASE, VARIANTS[variant], SIZES[size], className));
}

/**
 * The one look of a link that stands alone as a value: in a fact, a detail row
 * or a sentence. The name in a line of a list (member, group, linked OU) stays
 * ink and is underlined on hover, because there every line is a link.
 */
export const LINK = 'inline-link text-[var(--color-text-link)] hover:text-[var(--color-text-link-hover)] hover:underline';

/** Sections of an object or a page, in `Tabs` and in the inspector: text with a line under the open one. The fill under the finger is lower than the strip. */
export const sectionTab = (isOpen: boolean) =>
  clsx(
    'relative isolate inline-flex flex-none items-center justify-center gap-1.5 px-2.5 font-medium whitespace-nowrap',
    'before:absolute before:inset-x-0 before:inset-y-1 before:-z-1 before:rounded-[var(--radius-sm)] active:before:bg-[var(--color-press)]',
    'focus-visible:rounded-[var(--radius-sm)] focus-visible:outline-offset-[-3px]',
    isOpen
      ? 'text-[var(--color-text-primary)] after:absolute after:inset-x-2.5 after:bottom-0 after:h-0.5 after:rounded-full after:bg-[var(--color-text-primary)]'
      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] active:text-[var(--color-text-primary)]'
  );

/** Shared by Input, Textarea and Select. 16px on a phone, because iOS zooms the page on a smaller field. */
export const FIELD = clsx(
  'block w-full rounded-[var(--radius-md)] border bg-[var(--color-bg-primary)]',
  'text-base sm:text-[0.875rem] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-tertiary)]',
  'transition-[border-color,box-shadow] duration-[var(--duration-fast)] ease-out outline-none',
  'disabled:cursor-not-allowed disabled:bg-[var(--color-bg-disabled)] disabled:text-[var(--color-text-secondary)] disabled:border-[var(--color-border-secondary)]'
);
export const FIELD_EDGE =
  'border-[var(--color-border-control)] enabled:hover:border-[var(--color-border-control-hover)] focus:border-[var(--color-border-focus)] enabled:focus:border-[var(--color-border-focus)] focus:shadow-[var(--shadow-focus)]';
export const FIELD_EDGE_ERROR =
  'border-[var(--color-error-500)] focus:shadow-[var(--shadow-focus-error)]';
export const FIELD_LABEL = 'mb-1.5 block text-sm font-medium text-[var(--color-text-primary)]';
export const FIELD_HELP = 'mt-1.5 text-xs text-pretty text-[var(--color-text-secondary)]';
export const FIELD_ERROR = 'mt-1.5 text-xs text-pretty text-[var(--color-tint-error-text)]';

/** A table lies on the page panel from edge to edge. Its first and last cell bring --page-x back as padding. */
export const TABLE_SURFACE = '-mx-[var(--page-x)]';

/** Width of one filter: equal in every toolbar, and it shrinks before the row wraps. */
export const FILTER_ITEM = 'min-w-0 md:min-w-32 md:max-w-48 md:flex-1';
