'use client';

import { useEffect, useRef } from 'react';
import { Search, X } from 'lucide-react';
import { twMerge } from 'tailwind-merge';
import { FIELD, FIELD_EDGE } from './classes';

export interface SearchFieldProps {
  value: string;
  onChange: (value: string) => void;
  /** Accessible name; also the placeholder unless one is given. */
  label: string;
  /** Say what is searched: "Name, username or email". */
  placeholder?: string;
  id?: string;
  className?: string;
  /** The "/" key goes to this field. Off for a second search on the same page. */
  shortcut?: boolean;
}

const TYPING = 'input, textarea, select, [contenteditable], dialog, [popover]';

/**
 * Quieter than a field in a form: the icon and the text say what it is, and the
 * rows below it are what people came for.
 */
const QUIET = 'border-[var(--color-border-primary)] bg-[var(--color-nav-hover)] enabled:hover:border-[var(--color-border-secondary)] focus:bg-[var(--color-bg-primary)]';

/** The search field above a list. Escape and the cross both clear it; Down goes to the first row. */
export default function SearchField({ value, onChange, label, placeholder = label, id, className, shortcut = true }: SearchFieldProps) {
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!shortcut) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      if (e.target instanceof Element && e.target.closest(TYPING)) return;
      if (document.querySelector('dialog:modal')) return;
      e.preventDefault();
      ref.current?.select();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [shortcut]);

  return (
    <div className={twMerge('relative w-full', className)}>
      <Search
        className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-[var(--color-text-tertiary)]"
        aria-hidden="true"
      />
      <input
        ref={ref}
        id={id}
        type="text"
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="search"
        aria-label={label}
        aria-keyshortcuts={shortcut ? '/' : undefined}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && value) {
            e.preventDefault();
            onChange('');
          } else if (e.key === 'ArrowDown' && shortcut) {
            const row = document.querySelector<HTMLElement>('#main-content [role="grid"] tr[tabindex="0"]');
            if (row) e.preventDefault();
            row?.focus();
          }
        }}
        className={twMerge(FIELD, FIELD_EDGE, QUIET, 'peer h-[var(--toolbar-h)] ps-8 pe-8 text-ellipsis sm:text-sm pointer-coarse:h-11')}
      />
      {value ? (
        <button
          type="button"
          onClick={() => {
            onChange('');
            ref.current?.focus();
          }}
          aria-label="Clear search"
          className="absolute end-0 top-0 flex h-full w-8 items-center justify-center text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)]"
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      ) : (
        shortcut && (
          <kbd
            aria-hidden="true"
            className="pointer-events-none absolute end-2 top-1/2 flex size-4.5 -translate-y-1/2 items-center justify-center rounded-[4px] bg-[var(--color-bg-primary)] shadow-[var(--shadow-ring)] font-sans text-[0.6875rem] text-[var(--color-text-tertiary)] peer-focus:hidden pointer-coarse:hidden"
          >
            /
          </kbd>
        )
      )}
    </div>
  );
}
