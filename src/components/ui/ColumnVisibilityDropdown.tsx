'use client';

/**
 * ColumnVisibilityDropdown
 *
 * Allows users to toggle table column visibility with persistent storage.
 * Built on native Popover API (`popover="auto"`) with CSS anchor positioning.
 */

import { useId, useRef, useEffect, useState } from 'react';
import { Columns3, RotateCcw, Lock } from 'lucide-react';
import Button from './Button';
import Checkbox from './Checkbox';
import { ColumnDefinition } from '@/hooks/useColumnVisibility';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export interface ColumnVisibilityDropdownProps {
  columns: ColumnDefinition[];
  visibleKeys: string[];
  onToggleColumn: (key: string) => void;
  onResetToDefault: () => void;
  className?: string;
  buttonSize?: 'sm' | 'md' | 'lg';
}

export function ColumnVisibilityDropdown({
  columns,
  visibleKeys,
  onToggleColumn,
  onResetToDefault,
  className,
  buttonSize = 'md',
}: ColumnVisibilityDropdownProps) {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const popoverId = `col-popover-${reactId}`;
  const anchorName = `--col-anchor-${reactId}`;
  const popoverRef = useRef<HTMLDivElement>(null);
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    const el = popoverRef.current;
    if (!el) return;

    const handleToggle = (e: Event) => {
      const toggleEvent = e as ToggleEvent;
      setIsOpen(toggleEvent.newState === 'open');
    };

    el.addEventListener('toggle', handleToggle);
    return () => el.removeEventListener('toggle', handleToggle);
  }, []);

  const totalOptionalColumns = columns.filter((c) => !c.required).length;
  const visibleOptionalColumns = columns.filter(
    (c) => !c.required && visibleKeys.includes(c.key)
  ).length;

  return (
    <div className={twMerge('relative inline-flex', className)}>
      <Button
        variant="outline"
        size={buttonSize}
        popoverTarget={popoverId}
        style={{ anchorName } as React.CSSProperties}
        leftIcon={<Columns3 className="h-4 w-4" />}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-controls={popoverId}
        className="gap-1.5"
      >
        <span>Columns</span>
        {/* Only when something is hidden: that is what the person needs to know. */}
        {visibleOptionalColumns < totalOptionalColumns && (
          <span className="ms-1 rounded-full bg-[var(--color-bg-tertiary)] px-1.5 text-[0.6875rem] tabular-nums text-[var(--color-text-secondary)]">
            {visibleOptionalColumns}/{totalOptionalColumns}
          </span>
        )}
      </Button>

      <div
        ref={popoverRef}
        id={popoverId}
        popover="auto"
        style={
          {
            positionAnchor: anchorName,
            positionTryFallbacks: 'flip-block, flip-inline',
            top: 'anchor(bottom)',
            left: 'anchor(start)',
            marginTop: '0.375rem',
          } as React.CSSProperties
        }
        className={twMerge(
          'm-0 p-0 fixed border border-[var(--color-border-secondary)] bg-[var(--color-bg-raised)]',
          'rounded-[var(--radius-lg)] shadow-[var(--shadow-lg)] w-64 text-sm z-[var(--z-popover)]',
          'outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)]'
        )}
      >
        <div className="flex items-center justify-between border-b border-[var(--color-border-primary)] px-3 py-2">
          <span className="font-semibold text-xs text-[var(--color-text-primary)]">
            Columns
          </span>
          <button
            type="button"
            onClick={onResetToDefault}
            className="flex items-center gap-1 text-xs text-[var(--color-text-tertiary)] hover:text-[var(--color-text-link)] transition-colors"
            title="Reset to default columns"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Reset</span>
          </button>
        </div>

        <div className="max-h-60 overflow-y-auto p-2 space-y-1">
          {columns.map((col) => {
            const isVisible = visibleKeys.includes(col.key);
            const isRequired = Boolean(col.required);

            return (
              <label
                key={col.key}
                className={clsx(
                  'flex items-center justify-between gap-2 px-2 py-1.5 rounded-md select-none transition-colors text-xs',
                  isRequired
                    ? 'cursor-not-allowed'
                    : 'cursor-pointer hover:bg-[var(--color-nav-hover)]'
                )}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Checkbox
                    checked={isVisible}
                    disabled={isRequired}
                    onChange={() => onToggleColumn(col.key)}
                    aria-label={`Toggle ${col.label} column`}
                  />
                  <span
                    className={clsx(
                      'truncate font-medium',
                      isVisible
                        ? 'text-[var(--color-text-primary)]'
                        : 'text-[var(--color-text-secondary)]'
                    )}
                  >
                    {col.label}
                  </span>
                </div>
                {isRequired && (
                  <Lock
                    className="h-3 w-3 shrink-0 text-[var(--color-text-tertiary)]"
                    aria-label="Required column"
                  />
                )}
              </label>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default ColumnVisibilityDropdown;
