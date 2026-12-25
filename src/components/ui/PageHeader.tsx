import { ReactNode } from 'react';
import { twMerge } from 'tailwind-merge';

export interface PageHeaderProps {
  /** The visible h1. */
  title: ReactNode;
  /** Beside the title: how many there are. Leave it out while that is unknown. */
  count?: ReactNode;
  /** One line under the title, when the page needs it. A count belongs into `count`. */
  subtitle?: ReactNode;
  /** Only on pages below a page of the navigation. */
  breadcrumb?: ReactNode;
  /** On the right: the one primary button, before it at most two quiet ones. */
  actions?: ReactNode;
  /** Under the head: tabs or a segmented control. */
  children?: ReactNode;
  className?: string;
}

/** The top of every page: title and count on the left, actions on the right, in one 32px row. */
export default function PageHeader({ title, count, subtitle, breadcrumb, actions, children, className }: PageHeaderProps) {
  return (
    <div className={twMerge('w-full', className)}>
      {breadcrumb && <div className="mb-1">{breadcrumb}</div>}
      {/* On a coarse pointer as high as an action, so that the title stands at one height on every page. */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pointer-coarse:min-h-11">
        <div className="flex min-h-8 min-w-0 flex-1 basis-40 items-baseline gap-2">
          <h1 className="min-w-0 text-xl leading-8 font-semibold text-balance break-words text-[var(--color-text-primary)]">{title}</h1>
          {count != null && <span className="shrink-0 text-sm tabular-nums text-[var(--color-text-tertiary)]">{count}</span>}
        </div>
        {actions && <div className="print:hidden flex min-w-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {subtitle && <div className="text-sm text-pretty text-[var(--color-text-secondary)]">{subtitle}</div>}
      {children && <div className="mt-3">{children}</div>}
    </div>
  );
}
