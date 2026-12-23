'use client';

import type { KeyboardEvent, ReactNode } from 'react';
import { clsx } from 'clsx';
import { Check, ChevronDown, X } from 'lucide-react';
import { POPOVER_SURFACE, focusOnOpen, useAnchoredPopover } from './useAnchoredPopover';

export interface FilterOption<Value extends string = string> {
  value: Value;
  label: string;
}

interface CommonProps {
  /** What is filtered: "Status". */
  label: string;
  align?: 'start' | 'end';
}

interface MenuProps<Value extends string> extends CommonProps {
  options: readonly FilterOption<Value>[];
  /** undefined or '' when the filter is not set. */
  value: Value | '' | undefined;
  onChange: (value: Value | undefined) => void;
  /** What applies while nothing is set, for a filter that always has a value. The quiet button names it. */
  defaultValue?: Value;
}

interface PanelProps extends CommonProps {
  /** Text of the choice, for a filter whose panel is not a menu. Empty when it is not set. */
  valueLabel: string | undefined;
  onClear: () => void;
  /** The panel, for example an `OUTreePanel`. Call `close` after a choice. */
  children: (close: () => void) => ReactNode;
}

export type FilterButtonProps<Value extends string = string> = MenuProps<Value> | PanelProps;

/**
 * One filter above a list. Quiet while it is not set; once set it reads
 * "Status: Disabled" in the accent colour and has a cross of its own.
 */
export default function FilterButton<Value extends string = string>(props: FilterButtonProps<Value>) {
  const { label, align } = props;
  const { isOpen, close, trigger, panel } = useAnchoredPopover(align);
  const isMenu = 'options' in props;
  const fallback = isMenu ? props.options.find((option) => option.value === props.defaultValue)?.label : undefined;
  const chosen = isMenu ? props.options.find((option) => option.value === props.value)?.label : props.valueLabel;
  const clear = () => (isMenu ? props.onChange(undefined) : props.onClear());

  const onMenuKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: -1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    items.at(to % items.length)?.focus();
  };

  return (
    <div
      data-set={!!chosen || undefined}
      className={clsx(
        'flex h-[var(--toolbar-h)] shrink-0 items-center rounded-[var(--radius-md)] pointer-coarse:h-11',
        chosen && 'bg-[var(--color-accent-tint)] text-[var(--color-tint-primary-text)]'
      )}
    >
      <button
        type="button"
        {...trigger}
        aria-haspopup={isMenu ? 'menu' : 'dialog'}
        aria-label={!chosen && fallback ? `${label}: ${fallback}` : undefined}
        className={clsx(
          'flex h-full items-center gap-1 rounded-[var(--radius-md)] text-sm font-medium whitespace-nowrap transition-colors duration-[var(--duration-fast)] active:bg-[var(--color-press)]',
          chosen
            ? 'ps-2.5 pe-1 hover:bg-[var(--color-accent-tint)]'
            : 'ps-2.5 pe-2 text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] hover:text-[var(--color-text-primary)] aria-expanded:bg-[var(--color-press)] aria-expanded:text-[var(--color-text-primary)]'
        )}
      >
        {chosen ? (
          <span className="max-w-56 truncate" title={chosen}>
            {label}: {chosen}
          </span>
        ) : (
          <>
            {fallback ?? label}
            <ChevronDown className="size-3.5 text-[var(--color-text-tertiary)]" aria-hidden="true" />
          </>
        )}
      </button>
      {chosen && (
        <button
          type="button"
          onClick={(e) => {
            // This button goes with the filter, and the focus would be lost with it.
            (e.currentTarget.previousElementSibling as HTMLElement | null)?.focus();
            clear();
          }}
          aria-label={`Clear filter ${label}`}
          className="flex h-full items-center rounded-[var(--radius-md)] ps-1 pe-2 transition-colors duration-[var(--duration-fast)] hover:bg-[var(--color-accent-tint)] active:bg-[var(--color-accent-tint-hover)] pointer-coarse:justify-center"
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      )}

      <div
        {...panel}
        role={isMenu ? 'menu' : undefined}
        aria-label={label}
        onKeyDown={isMenu ? onMenuKeyDown : undefined}
        className={clsx(POPOVER_SURFACE, isMenu ? 'min-w-44 p-1' : 'overflow-hidden p-0')}
      >
        {isOpen &&
          (isMenu
            ? props.options.map((option, index) => {
                const isChosen = option.value === (props.value || props.defaultValue);
                return (
                  <button
                    key={option.value}
                    ref={isChosen || (!chosen && !fallback && index === 0) ? focusOnOpen : undefined}
                    type="button"
                    role="menuitemradio"
                    aria-checked={isChosen}
                    onClick={() => {
                      props.onChange(isChosen ? undefined : option.value);
                      close();
                    }}
                    onPointerMove={(e) => e.currentTarget.focus({ preventScroll: true })}
                    className="flex h-8 w-full items-center gap-3 rounded-[var(--radius-sm)] px-2 text-start text-sm outline-none focus:bg-[var(--color-press)] pointer-coarse:h-11"
                  >
                    <span className="min-w-0 flex-1 truncate">{option.label}</span>
                    {isChosen && <Check className="size-4 shrink-0 text-[var(--color-accent)]" aria-hidden="true" />}
                  </button>
                );
              })
            : props.children(close))}
      </div>
    </div>
  );
}
