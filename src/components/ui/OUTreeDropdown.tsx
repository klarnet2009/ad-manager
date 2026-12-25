'use client';

import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { ChevronDown, Folder } from 'lucide-react';
import { containerPath } from '@/lib/query/ou-tree';
import { FIELD, FIELD_EDGE, FIELD_EDGE_ERROR, FIELD_LABEL } from './classes';
import OUTreePanel, { type OUTreePanelProps } from './OUTreePanel';
import { POPOVER_SURFACE, useAnchoredPopover } from './useAnchoredPopover';

export interface OUTreeDropdownProps extends Omit<OUTreePanelProps, 'onSelect' | 'clearLabel' | 'isClearAPlace' | 'value'> {
  value: string;
  onChange: (dn: string) => void;
  label?: string;
  /** Text while nothing is chosen. */
  placeholder?: string;
  /** DN of the domain, when it can be chosen too: it is the first line. */
  root?: string;
  /** The place that a page shows, not a field of a form: as quiet as the search above a list. The label is only for screen readers. */
  quiet?: boolean;
  disabled?: boolean;
  /** Id of the element that says what is wrong with the choice. */
  errorId?: string;
  /** Takes the focus when the dialog around it opens. */
  autoFocus?: boolean;
}

/** In the tree '' is the line of the domain. This is no line, so nothing is marked. */
const NOTHING = 'none';

/** A form field for one OU. For a filter above a list, put `OUTreePanel` into a `FilterButton`. */
export default function OUTreeDropdown({
  value,
  onChange,
  label,
  placeholder = 'Choose an OU',
  root,
  quiet = false,
  disabled,
  errorId,
  autoFocus = false,
  exclude = [],
  ...tree
}: OUTreeDropdownProps) {
  const { isOpen, close, trigger, panel } = useAnchoredPopover();
  const path = value ? containerPath(value) : '';
  const isRootOff = !!root && exclude.some((dn) => dn.toLowerCase() === root.toLowerCase());
  const labelId = `${panel.id}-label`;

  return (
    <div className="w-full">
      {label && (
        <span id={labelId} className={quiet ? 'sr-only' : FIELD_LABEL}>
          {label}
        </span>
      )}
      <button
        type="button"
        id={`${panel.id}-value`}
        {...trigger}
        aria-haspopup="tree"
        data-autofocus={autoFocus ? '' : undefined}
        aria-labelledby={label ? `${labelId} ${panel.id}-value` : undefined}
        disabled={disabled}
        aria-invalid={errorId ? true : undefined}
        aria-describedby={errorId}
        title={path || undefined}
        className={twMerge(
          FIELD,
          errorId ? FIELD_EDGE_ERROR : FIELD_EDGE,
          quiet && 'border-[var(--color-border-primary)] bg-[var(--color-nav-hover)] enabled:hover:border-[var(--color-border-secondary)] active:bg-[var(--color-press)] text-[0.875rem] font-medium',
          'flex h-[var(--control-h)] items-center gap-2 px-2.5 text-start aria-expanded:border-[var(--color-border-focus)]'
        )}
      >
        <Folder className="size-4 shrink-0 text-[var(--color-text-tertiary)]" aria-hidden="true" />
        <span className={clsx('min-w-0 flex-1 truncate', !value && 'text-[var(--color-text-tertiary)]')}>{path || placeholder}</span>
        <ChevronDown className="size-4 shrink-0 text-[var(--color-text-tertiary)]" aria-hidden="true" />
      </button>
      <div {...panel} className={clsx(POPOVER_SURFACE, 'overflow-hidden p-0')}>
        {isOpen && (
          <OUTreePanel
            {...tree}
            value={value === root ? '' : value || NOTHING}
            clearLabel={root && containerPath(root)}
            isClearAPlace
            // In the tree the domain is ''.
            exclude={isRootOff ? [...exclude, ''] : exclude}
            onSelect={(dn) => {
              onChange(dn || root || '');
              close();
            }}
          />
        )}
      </div>
    </div>
  );
}
