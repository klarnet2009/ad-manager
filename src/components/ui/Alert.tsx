/**
 * Alert / Banner.

 *
 * Inline, page-level message — e.g. the read-only OU notice, a partial-failure
 * warning, a setup-success panel. This is distinct from `Toast` (transient,
 * stacked notifications): an Alert lives in the page flow.
 *
 * Variants info / success / warning / error, each using the semantic tint
 * tokens (`--color-tint-{variant}-bg` / `-text`) plus the badge border token
 * (`--color-badge-{variant}-border`) so it stays readable and on-brand in both
 * light and dark mode. A leading lucide icon reinforces the variant (never
 * color-alone).
 *
 * A11y: info/success use `role="status"` (polite), warning/error use
 * `role="alert"` (assertive). An optional dismiss button is a labelled icon
 * button; an optional `action` slot hosts a CTA.
 */

import { ReactNode } from 'react';
import {
  Info,
  CheckCircle,
  AlertTriangle,
  XCircle,
  X,
  type LucideIcon,
} from 'lucide-react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export type AlertVariant = 'info' | 'success' | 'warning' | 'error';

export interface AlertProps {
  /** Feedback variant. */
  variant?: AlertVariant;
  /** Bold leading title. */
  title?: ReactNode;
  /** Optional supporting description below the title. */
  description?: ReactNode;
  /** Short-form: when no title/description is passed, children are the body. */
  children?: ReactNode;
  /** Optional action slot (e.g. a Retry <Button>), shown below the text. */
  action?: ReactNode;
  /** Show a dismiss (X) button and wire its click. */
  onDismiss?: () => void;
  /** Accessible label for the dismiss button. */
  dismissLabel?: string;
  /** Replace the default variant icon. Pass `null` to hide it. */
  icon?: ReactNode | null;
  className?: string;
}

const variantConfig: Record<
  AlertVariant,
  { icon: LucideIcon; role: 'status' | 'alert' }
> = {
  info: { icon: Info, role: 'status' },
  success: { icon: CheckCircle, role: 'status' },
  warning: { icon: AlertTriangle, role: 'alert' },
  error: { icon: XCircle, role: 'alert' },
};

export default function Alert({
  variant = 'info',
  title,
  description,
  children,
  action,
  onDismiss,
  dismissLabel = 'Dismiss',
  icon,
  className,
}: AlertProps) {
  const { icon: DefaultIcon, role } = variantConfig[variant];

  const tintBg = `var(--color-tint-${variant}-bg)`;
  const tintText = `var(--color-tint-${variant}-text)`;
  const borderColor = `var(--color-badge-${variant}-border)`;

  const showIcon = icon !== null;

  return (
    <div
      role={role}
      className={twMerge(
        clsx(
          'flex items-start gap-3 rounded-[var(--radius-lg)] border p-3 text-sm',
          className
        )
      )}
      style={{
        backgroundColor: tintBg,
        borderColor,
      }}
    >
      {showIcon && (
        <span
          className="mt-px flex-shrink-0"
          style={{ color: tintText }}
          aria-hidden="true"
        >
          {icon ?? <DefaultIcon className="h-4 w-4" />}
        </span>
      )}

      <div className="min-w-0 flex-1">
        {title && (
          <p className="font-semibold" style={{ color: tintText }}>
            {title}
          </p>
        )}
        {description && (
          <p
            className={clsx('text-pretty text-[var(--color-text-secondary)]', title && 'mt-0.5')}
          >
            {description}
          </p>
        )}
        {!title && !description && children && (
          <div style={{ color: tintText }}>{children}</div>
        )}
        {action && <div className="mt-2.5">{action}</div>}
      </div>

      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label={dismissLabel}
          className={clsx(
            'flex-shrink-0 rounded-[var(--radius-sm)] p-0.5 transition-colors duration-[var(--duration-fast)]',
            'hover:bg-[var(--color-bg-hover)]',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)]'
          )}
          style={{ color: tintText }}
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
