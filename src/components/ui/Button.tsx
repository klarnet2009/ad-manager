'use client';

import { ButtonHTMLAttributes, forwardRef, ReactNode } from 'react';
import { clsx } from 'clsx';
import Spinner from './Spinner';
import Tooltip from './Tooltip';
import { buttonClasses, type ButtonSize, type ButtonVariant } from './classes';

export type { ButtonVariant, ButtonSize };

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Shows progress in place. The button keeps its width and the focus, and ignores clicks. */
  isLoading?: boolean;
  loadingText?: string;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  fullWidth?: boolean;
  /** Switched on: a set filter, an open panel. Tinted with the accent. */
  isActive?: boolean;
  /** Disables the button and says why in a tooltip, on hover, focus and tap. It stays reachable by keyboard, so the reason is too. */
  disabledReason?: string;
}

const ACTIVE = 'bg-[var(--color-accent-tint)] text-[var(--color-tint-primary-text)] hover:bg-[var(--color-accent-tint-hover)] hover:text-[var(--color-tint-primary-text)]';

const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = 'primary',
      size = 'md',
      isLoading = false,
      loadingText,
      leftIcon,
      rightIcon,
      fullWidth = false,
      isActive = false,
      disabledReason,
      disabled,
      children,
      type = 'button',
      onClick,
      ...props
    },
    ref
  ) => {
    const blocked = isLoading || !!disabledReason;
    const spinner = <Spinner size="sm" label="" />;

    const button = (
      <button
        ref={ref}
        type={type}
        className={buttonClasses({
          variant,
          size,
          className: clsx(isActive && ACTIVE, fullWidth && 'w-full', isLoading && 'aria-disabled:opacity-100', className),
        })}
        // A native `disabled` would throw the focus away and hide the reason.
        disabled={disabled && !blocked}
        aria-disabled={blocked || undefined}
        aria-busy={isLoading || undefined}
        {...props}
        onClick={(e) => {
          if (blocked) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          onClick?.(e);
        }}
      >
        {isLoading && loadingText ? (
          <>
            {spinner}
            {loadingText}
          </>
        ) : isLoading && !leftIcon ? (
          <>
            <span className="absolute inset-0 flex items-center justify-center">{spinner}</span>
            <span className="inline-flex items-center gap-[inherit] opacity-0">
              {children}
              {rightIcon}
            </span>
          </>
        ) : (
          <>
            {isLoading ? spinner : leftIcon}
            {children}
            {rightIcon}
          </>
        )}
      </button>
    );

    return disabledReason ? <Tooltip content={disabledReason} openOnClick>{button}</Tooltip> : button;
  }
);

Button.displayName = 'Button';

export default Button;

export interface IconButtonProps extends Omit<ButtonProps, 'leftIcon' | 'rightIcon' | 'loadingText'> {
  icon: ReactNode;
  'aria-label': string;
}

const ICON_ONLY: Record<ButtonSize, string> = {
  xs: 'w-6 [&_svg]:size-3.5',
  sm: 'w-[var(--control-h-sm)] [&_svg]:size-4',
  md: 'w-[var(--control-h)] [&_svg]:size-4',
  lg: 'w-[var(--control-h-lg)] [&_svg]:size-4',
  xl: 'w-11 [&_svg]:size-5',
};

/** Put it into a `Tooltip` with the same text as its name. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(({ icon, size = 'md', className, ...props }, ref) => (
  <Button ref={ref} size={size} className={clsx(ICON_ONLY[size], 'px-0', className)} {...props}>
    {icon}
  </Button>
));

IconButton.displayName = 'IconButton';
