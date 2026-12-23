'use client';

import { clsx } from 'clsx';
import { Columns3 } from 'lucide-react';
import type { ColumnDefinition } from '@/hooks/useColumnVisibility';
import { IconButton } from './Button';
import Checkbox from './Checkbox';
import Tooltip from './Tooltip';
import { POPOVER_SURFACE, useAnchoredPopover } from './useAnchoredPopover';

export interface ColumnVisibilityDropdownProps {
  columns: ColumnDefinition[];
  visibleKeys: string[];
  onToggleColumn: (key: string) => void;
  onResetToDefault: () => void;
  className?: string;
  /** @deprecated One size. */
  buttonSize?: 'sm' | 'md' | 'lg';
}

/** Which columns a table shows. Columns that are always there are not offered. */
export function ColumnVisibilityDropdown({ columns, visibleKeys, onToggleColumn, onResetToDefault, className }: ColumnVisibilityDropdownProps) {
  const { trigger, panel } = useAnchoredPopover('end');
  const optional = columns.filter((column) => !column.required);
  const isDefault = optional.every((column) => visibleKeys.includes(column.key) === (column.defaultVisible !== false));

  return (
    <div className={clsx('inline-flex', className)}>
      <Tooltip content="Columns">
        <IconButton {...trigger} variant="ghost" icon={<Columns3 aria-hidden="true" />} aria-label="Columns" aria-haspopup="dialog" />
      </Tooltip>

      <div {...panel} role="group" aria-label="Columns" className={clsx(POPOVER_SURFACE, 'w-52 p-1')}>
        {optional.map((column) => (
          <label
            key={column.key}
            className="flex h-8 cursor-default items-center rounded-[var(--radius-sm)] px-2 select-none hover:bg-[var(--color-bg-hover)] active:bg-[var(--color-press)] pointer-coarse:h-11"
          >
            <span className="flex-1 truncate">{column.label}</span>
            <Checkbox checked={visibleKeys.includes(column.key)} onChange={() => onToggleColumn(column.key)} aria-label={`Show ${column.label}`} />
          </label>
        ))}
        {!isDefault && (
          <button
            type="button"
            onClick={onResetToDefault}
            className="mt-1 flex h-8 w-full items-center rounded-[var(--radius-sm)] px-2 text-start text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] hover:text-[var(--color-text-primary)] active:bg-[var(--color-press)] pointer-coarse:h-11"
          >
            Reset to default
          </button>
        )}
      </div>
    </div>
  );
}

export default ColumnVisibilityDropdown;
