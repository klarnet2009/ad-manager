import { ReactNode } from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { AlertTriangle } from 'lucide-react';
import Button from './Button';

export interface EmptyStateProps {
  /** Optional glyph. Leave it out when the text is enough. */
  icon?: ReactNode;
  title: string;
  description?: string;
  primaryAction?: {
    label: string;
    onClick: () => void;
    icon?: ReactNode;
  };
  secondaryAction?: {
    label: string;
    onClick: () => void;
  };
  children?: ReactNode;
  /** `card` brings its own surface; the others sit on the surface around them. */
  variant?: 'default' | 'compact' | 'card';
  className?: string;
}

/** One look for "nothing here": what it means and the next step, in one or two lines. */
export default function EmptyState({
  icon,
  title,
  description,
  primaryAction,
  secondaryAction,
  children,
  variant = 'default',
  className,
}: EmptyStateProps) {
  return (
    <div
      className={twMerge(
        clsx(
          'flex flex-col items-center justify-center text-center',
          variant === 'compact' ? 'p-4' : 'px-4 py-12',
          variant === 'card' &&
            'rounded-[var(--radius-xl)] border border-[var(--color-border-primary)] bg-[var(--color-bg-primary)]',
          className
        )
      )}
    >
      {icon && (
        <div className="mb-3 text-[var(--color-text-tertiary)]" aria-hidden="true">
          {icon}
        </div>
      )}

      <h3 className="text-base font-semibold leading-[var(--leading-tight)] text-[var(--color-text-primary)]">
        {title}
      </h3>

      {description && (
        <p className="mt-1 max-w-md text-pretty text-sm text-[var(--color-text-secondary)]">{description}</p>
      )}

      {(primaryAction || secondaryAction) && (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
          {secondaryAction && (
            <Button variant="outline" onClick={secondaryAction.onClick}>
              {secondaryAction.label}
            </Button>
          )}
          {primaryAction && (
            <Button onClick={primaryAction.onClick} leftIcon={primaryAction.icon}>
              {primaryAction.label}
            </Button>
          )}
        </div>
      )}

      {children}
    </div>
  );
}

interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
}

/** Failed loading. Never render a failure as an empty list. */
export function ErrorState({ title = 'Unable to load this content', message, onRetry }: ErrorStateProps) {
  return (
    <div role="alert">
      <EmptyState
        icon={<AlertTriangle className="h-6 w-6 text-[var(--color-tint-error-text)]" />}
        title={title}
        description={message}
        secondaryAction={onRetry ? { label: 'Try again', onClick: onRetry } : undefined}
      />
    </div>
  );
}
