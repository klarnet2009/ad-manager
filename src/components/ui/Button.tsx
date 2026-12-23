'use client';

import { ButtonHTMLAttributes, forwardRef, ReactNode } from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import Spinner from './Spinner';
import { buttonClasses, type ButtonSize, type ButtonVariant } from './classes';

export type { ButtonVariant, ButtonSize };

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
  loadingText?: string;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  fullWidth?: boolean;
  isActive?: boolean;
}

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
      disabled,
      children,
      type = 'button',
      onClick,
      ...props
    },
    ref
  ) => {
    // Active state modifier
    const activeStyles = isActive ? 'ring-2 ring-offset-2 ring-[var(--color-primary-500)]' : '';

    // Full width modifier
    const widthStyles = fullWidth ? 'w-full' : '';

    // Loading state
    const reallyDisabled = disabled && !isLoading;

    const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
      if (isLoading) {
        e.preventDefault();
        return;
      }
      onClick?.(e);
    };

    return (
      <button
        ref={ref}
        type={type}
        className={buttonClasses({ variant, size, className: clsx(activeStyles, widthStyles, className) })}
        disabled={reallyDisabled}
        aria-disabled={isLoading ? true : undefined}
        aria-busy={isLoading || undefined}
        onClick={handleClick}
        {...props}
      >
        {isLoading ? (
          <>
            <Spinner size="sm" label="" className="flex-shrink-0" />
            {loadingText ? <span>{loadingText}</span> : children}
          </>
        ) : (
          <>
            {leftIcon && <span className="flex-shrink-0">{leftIcon}</span>}
            {children}
            {rightIcon && <span className="flex-shrink-0">{rightIcon}</span>}
          </>
        )}
      </button>
    );
  }
);

Button.displayName = 'Button';

export default Button;

// Icon Button variant
export interface IconButtonProps extends Omit<ButtonProps, 'leftIcon' | 'rightIcon' | 'loadingText'> {
  icon: ReactNode;
  'aria-label': string;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  ({ icon, size = 'md', className, ...props }, ref) => {
    const iconSizes = {
      xs: 'h-7 w-7 min-h-11 min-w-11 sm:min-h-0 sm:min-w-0',
      sm: 'h-[var(--control-h-sm)] w-[var(--control-h-sm)] min-h-11 min-w-11 sm:min-h-0 sm:min-w-0',
      md: 'h-[var(--control-h)] w-[var(--control-h)] min-h-11 min-w-11 sm:min-h-0 sm:min-w-0',
      lg: 'h-[var(--control-h-lg)] w-[var(--control-h-lg)] min-h-11 min-w-11 sm:min-h-0 sm:min-w-0',
      xl: 'h-14 w-14',
    };

    const iconSizesInner = {
      xs: 'h-3.5 w-3.5',
      sm: 'h-4 w-4',
      md: 'h-4 w-4',
      lg: 'h-5 w-5',
      xl: 'h-6 w-6',
    };

    return (
      <Button
        ref={ref}
        size={size}
        className={twMerge(clsx(iconSizes[size], 'p-0', className))}
        {...props}
      >
        <span className={clsx('flex items-center justify-center', iconSizesInner[size])}>
          {icon}
        </span>
      </Button>
    );
  }
);

IconButton.displayName = 'IconButton';
