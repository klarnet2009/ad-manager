/**
 * A message that belongs to the page, dialog or inspector it stands in. A
 * failed action in a dialog is shown here, above its footer; `Toast` is for
 * finished work.
 */

import { ReactNode } from 'react';
import {
  Info,
  CheckCircle2,
  AlertTriangle,
  CircleAlert,
  X,
  type LucideIcon,
} from 'lucide-react';
import { twMerge } from 'tailwind-merge';
import { IconButton } from './Button';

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
  success: { icon: CheckCircle2, role: 'status' },
  warning: { icon: AlertTriangle, role: 'alert' },
  error: { icon: CircleAlert, role: 'alert' },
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

  const tintText = `var(--color-tint-${variant}-text)`;

  return (
    <div
      role={role}
      className={twMerge('flex items-start gap-2.5 rounded-[var(--radius-md)] px-3 py-2.5 text-sm', className)}
      style={{ backgroundColor: `var(--color-tint-${variant}-bg)` }}
    >
      {icon !== null && (
        <span className="mt-0.5 shrink-0 [&_svg]:size-4" style={{ color: tintText }} aria-hidden="true">
          {icon ?? <DefaultIcon />}
        </span>
      )}

      <div className="min-w-0 flex-1 text-pretty">
        {title && (
          <p className="font-medium" style={{ color: tintText }}>
            {title}
          </p>
        )}
        {description && <p className="text-[var(--color-text-secondary)]">{description}</p>}
        {!title && !description && children && <div style={{ color: tintText }}>{children}</div>}
        {action && <div className="mt-2">{action}</div>}
      </div>

      {onDismiss && (
        <IconButton variant="ghost" size="xs" className="-my-0.5 -me-1" onClick={onDismiss} aria-label={dismissLabel} icon={<X aria-hidden="true" />} />
      )}
    </div>
  );
}
