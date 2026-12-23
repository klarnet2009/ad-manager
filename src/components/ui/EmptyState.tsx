import { ReactNode } from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import Button from './Button';

export interface EmptyStateProps {
  /** Leave it out: the sentence is enough. */
  icon?: ReactNode;
  /** One sentence. After a filter it names the filter: "No disabled users match “anna”." */
  title: string;
  description?: string;
  primaryAction?: { label: string; onClick: () => void; icon?: ReactNode };
  secondaryAction?: { label: string; onClick: () => void };
  children?: ReactNode;
  /** `compact` inside a section, `card` where nothing around it shows the place. */
  variant?: 'default' | 'compact' | 'card';
  className?: string;
}

/** Nothing here: why, and the next step, in one or two lines. */
export default function EmptyState({ icon, title, description, primaryAction, secondaryAction, children, variant = 'default', className }: EmptyStateProps) {
  return (
    <div
      className={twMerge(
        clsx(
          'flex flex-col items-center justify-center text-center text-sm',
          variant === 'compact' ? 'px-4 py-6' : 'px-4 py-16',
          variant === 'card' && 'rounded-[var(--radius-xl)] py-10 shadow-[var(--shadow-ring)]'
        ),
        className
      )}
    >
      {icon && (
        <span className="mb-2 text-[var(--color-text-tertiary)] [&_svg]:size-5" aria-hidden="true">
          {icon}
        </span>
      )}
      <h3 className="max-w-md font-medium text-balance text-[var(--color-text-primary)]">{title}</h3>
      {description && <p className="mt-0.5 max-w-md text-pretty text-[var(--color-text-secondary)]">{description}</p>}
      {(primaryAction || secondaryAction) && (
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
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

export interface ErrorStateProps {
  /** What could not be done: "Users could not be loaded". */
  title?: string;
  message: string;
  onRetry?: () => void;
  variant?: EmptyStateProps['variant'];
}

/** Failed loading. Never show a failure as an empty list. */
export function ErrorState({ title = 'This content could not be loaded', message, onRetry, variant }: ErrorStateProps) {
  return (
    <div role="alert">
      <EmptyState
        title={title}
        description={message}
        secondaryAction={onRetry ? { label: 'Try again', onClick: onRetry } : undefined}
        variant={variant}
      />
    </div>
  );
}
