'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Check, Search } from 'lucide-react';
import { focusOnOpen } from '@/components/ui/useAnchoredPopover';

export interface Choice {
  value: string;
  label: string;
  /** At the end of the line, quieter: a logon name. */
  detail?: string;
}

export interface ChoiceGroup {
  label?: string;
  options: readonly Choice[];
}

export interface ChoicePanelProps {
  /** Accessible name of the list and its field: "Actions". */
  label: string;
  placeholder: string;
  search: string;
  onSearch: (text: string) => void;
  /** Already filtered by `search`: the caller knows where the choices come from. */
  groups: ChoiceGroup[];
  value?: string;
  onSelect: (value: string) => void;
  /** Instead of an empty list, or below the choices. */
  note?: ReactNode;
}

/** A long list to choose from inside a `FilterButton`. The focus stays in the field; the arrow keys move the mark. */
export default function ChoicePanel({ label, placeholder, search, onSearch, groups, value, onSelect, note }: ChoicePanelProps) {
  const uid = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(value);
  const options = groups.flatMap((group) => group.options);
  const index = Math.max(0, options.findIndex((option) => option.value === active));

  useEffect(() => {
    listRef.current?.querySelector('[data-active]')?.scrollIntoView?.({ block: 'nearest' });
  }, [index, search]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (options.length === 0) return;
    if (e.key === 'ArrowDown') setActive(options[Math.min(index + 1, options.length - 1)].value);
    else if (e.key === 'ArrowUp') setActive(options[Math.max(index - 1, 0)].value);
    else if (e.key === 'Enter') onSelect(options[index].value);
    else return;
    e.preventDefault();
  };

  return (
    <div className="flex max-h-96 w-72 max-w-[calc(100vw-2rem)] flex-col">
      <div className="relative shrink-0 border-b border-[var(--color-border-primary)]">
        <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-[var(--color-text-tertiary)]" aria-hidden="true" />
        <input
          ref={focusOnOpen}
          role="combobox"
          aria-expanded="true"
          aria-controls={`${uid}-list`}
          aria-activedescendant={options.length > 0 ? `${uid}-${index}` : undefined}
          aria-label={placeholder}
          placeholder={placeholder}
          autoComplete="off"
          spellCheck={false}
          value={search}
          onChange={(e) => {
            onSearch(e.target.value);
            setActive(undefined);
          }}
          onKeyDown={onKeyDown}
          className="h-10 w-full bg-transparent ps-9 pe-3 text-sm outline-none placeholder:text-[var(--color-text-tertiary)] max-sm:text-base"
        />
      </div>
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto p-1">
        <div id={`${uid}-list`} role="listbox" aria-label={label}>
          {groups
            .filter((group) => group.options.length > 0)
            .map((group) => (
              <div key={group.label ?? ''} role="group" aria-label={group.label}>
                {group.label && (
                  <p aria-hidden="true" className="px-2 pt-2 pb-1 text-xs font-medium text-[var(--color-text-tertiary)]">
                    {group.label}
                  </p>
                )}
                {group.options.map((option) => {
                  const at = options.indexOf(option);
                  const isChosen = option.value === value;
                  return (
                    <div
                      key={option.value}
                      id={`${uid}-${at}`}
                      role="option"
                      aria-selected={isChosen}
                      data-active={at === index || undefined}
                      onPointerMove={() => at !== index && setActive(option.value)}
                      // The focus stays in the field.
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => onSelect(option.value)}
                      className="flex min-h-8 cursor-default items-center gap-3 rounded-[var(--radius-sm)] px-2 select-none data-active:bg-[var(--color-press)] pointer-coarse:min-h-11"
                    >
                      <span className="min-w-0 truncate">{option.label}</span>
                      {option.detail && <span className="min-w-0 flex-1 truncate text-end text-xs text-[var(--color-text-tertiary)]">{option.detail}</span>}
                      {isChosen && <Check className="ms-auto size-4 shrink-0 text-[var(--color-accent)]" aria-hidden="true" />}
                    </div>
                  );
                })}
              </div>
            ))}
        </div>
        {note && <p role="status" className="px-2 py-2 text-[var(--color-text-secondary)]">{note}</p>}
      </div>
    </div>
  );
}
