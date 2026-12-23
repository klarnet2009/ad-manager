'use client';

/**
 * EntityCombobox (APG Combobox pattern with listbox popup).
 *
 * A reusable, accessible combobox for searching and selecting Active Directory entities
 * (users, managers, groups, etc.).
 */

import {
  useState,
  useEffect,
  useRef,
  useCallback,
  useId,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { Search, X } from 'lucide-react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import Input from './Input';
import { csrfFetch } from '@/lib/utils/csrf-client';
import { extractCNFromDN } from '@/lib/utils/dn-helpers';

export interface EntityComboboxOption {
  dn: string;
  displayName: string;
  description?: string;
  [key: string]: any;
}

export interface EntityComboboxProps {
  id?: string;
  label?: string;
  value: string; // The selected DN
  displayValue?: string; // Optional friendly label for the selected DN
  onChange: (dn: string, option?: EntityComboboxOption | null) => void;
  onSearch?: (query: string) => Promise<EntityComboboxOption[]>;
  searchEndpoint?: string; // Default '/api/users'
  placeholder?: string;
  clearAriaLabel?: string;
  disabled?: boolean;
  className?: string;
  autoFocus?: boolean;
  error?: string;
  helperText?: string;
}

export default function EntityCombobox({
  id = 'entity-combobox',
  label,
  value,
  displayValue,
  onChange,
  onSearch,
  searchEndpoint = '/api/users',
  placeholder = 'Search for a user or group…',
  clearAriaLabel = 'Clear selection',
  disabled = false,
  className,
  autoFocus = false,
  error,
  helperText,
}: EntityComboboxProps) {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const listboxId = `${id}-listbox-${reactId}`;
  const getOptionId = (index: number) => `${id}-option-${index}-${reactId}`;

  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState<EntityComboboxOption[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);

  const isListOpen = showDropdown && suggestions.length > 0;

  const selectOption = useCallback(
    (option: EntityComboboxOption) => {
      onChange(option.dn, option);
      setSearchQuery('');
      setShowDropdown(false);
      setSuggestions([]);
      setActiveIndex(-1);
    },
    [onChange]
  );

  const clearSelection = useCallback(() => {
    onChange('', null);
    setSearchQuery('');
    setSuggestions([]);
    setActiveIndex(-1);
  }, [onChange]);

  const closeList = useCallback(() => {
    setShowDropdown(false);
    setActiveIndex(-1);
  }, []);

  // Keyboard navigation for the combobox
  const handleKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeList();
        return;
      }
      if (!isListOpen) return;

      const last = suggestions.length - 1;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((i) => (i >= last ? 0 : i + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((i) => (i <= 0 ? last : i - 1));
      } else if (e.key === 'Home') {
        e.preventDefault();
        setActiveIndex(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setActiveIndex(last);
      } else if (e.key === 'Enter' && activeIndex >= 0 && suggestions[activeIndex]) {
        e.preventDefault();
        selectOption(suggestions[activeIndex]);
      } else if (e.key === 'Tab') {
        closeList();
      }
    },
    [isListOpen, suggestions, activeIndex, selectOption, closeList]
  );

  // Dismiss on pointer down outside
  useEffect(() => {
    if (!isListOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        closeList();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [isListOpen, closeList]);

  // Debounced search
  useEffect(() => {
    if (searchQuery.trim().length < 2) {
      setSuggestions([]);
      return;
    }

    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        if (onSearch) {
          const results = await onSearch(searchQuery.trim());
          setSuggestions(results);
        } else {
          const res = await csrfFetch(
            `${searchEndpoint}?search=${encodeURIComponent(searchQuery.trim())}&pageSize=10`
          );
          if (res.ok) {
            const data = await res.json();
            const items = (data.items || []).map((u: any) => ({
              dn: u.dn || u.distinguishedName || u.id,
              displayName: u.displayName || u.name || u.cn || u.sAMAccountName || u.id,
              description: u.department || u.mail || u.dn || u.distinguishedName,
            }));
            setSuggestions(items);
          }
        }
      } catch (error) {
        console.error('Failed to search entities:', error);
      } finally {
        setIsSearching(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [searchQuery, onSearch, searchEndpoint]);

  const resolvedDisplayName = displayValue || (value ? extractCNFromDN(value) : '');

  return (
    <div className={twMerge('relative', className)}>
      {label && (
        <label
          htmlFor={id}
          className="block text-sm font-medium text-[var(--color-text-primary)] mb-1.5"
        >
          {label}
        </label>
      )}

      {value ? (
        <div>
          <div className={clsx(
            'flex items-center gap-2 p-2 border rounded-[var(--radius-md)] bg-[var(--color-bg-secondary)]',
            error ? 'border-[var(--color-tint-error-text)]' : 'border-[var(--color-border-primary)]'
          )}>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-[var(--color-text-primary)] truncate">
                {resolvedDisplayName}
              </p>
              <p className="text-xs text-[var(--color-text-tertiary)] truncate" title={value}>
                {value}
              </p>
            </div>
            {!disabled && (
              <button
                type="button"
                aria-label={clearAriaLabel}
                onClick={clearSelection}
                className="p-1 rounded-[var(--radius-sm)] text-[var(--color-text-tertiary)] hover:text-[var(--color-tint-error-text)] hover:bg-[var(--color-tint-error-bg)] transition-[background-color,color] duration-[var(--duration-fast)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
          {error && (
            <p className="mt-1.5 text-xs text-[var(--color-tint-error-text)]" role="alert">
              {error}
            </p>
          )}
        </div>
      ) : (
        <div className="relative" ref={containerRef}>
          <Search
            className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--color-text-tertiary)] pointer-events-none z-10"
            aria-hidden="true"
          />
          <Input
            id={id}
            role="combobox"
            aria-expanded={isListOpen}
            aria-controls={listboxId}
            aria-autocomplete="list"
            aria-activedescendant={
              isListOpen && activeIndex >= 0 ? getOptionId(activeIndex) : undefined
            }
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setShowDropdown(true);
              setActiveIndex(-1);
            }}
            onFocus={() => setShowDropdown(true)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            autoComplete="off"
            spellCheck={false}
            autoCapitalize="none"
            autoCorrect="off"
            isLoading={isSearching}
            disabled={disabled}
            autoFocus={autoFocus}
            error={error}
            helperText={helperText}
            className="ps-10"
          />
          {isListOpen && (
            <ul
              id={listboxId}
              role="listbox"
              aria-label={label ? `${label} suggestions` : 'Suggestions'}
              className="absolute z-50 w-full mt-1 list-none m-0 p-0 bg-[var(--color-bg-primary)] border border-[var(--color-border-primary)] rounded-[var(--radius-lg)] shadow-[var(--shadow-lg)] max-h-48 overflow-auto"
            >
              {suggestions.map((suggestion, index) => (
                <li
                  key={suggestion.dn || index}
                  id={getOptionId(index)}
                  role="option"
                  aria-selected={index === activeIndex}
                  onMouseEnter={() => setActiveIndex(index)}
                  onPointerDown={(e) => {
                    e.preventDefault(); // Keep focus in the input
                    selectOption(suggestion);
                  }}
                  className={clsx(
                    'cursor-pointer px-3 py-2 text-sm font-medium text-[var(--color-text-primary)] transition-colors',
                    index === activeIndex
                      ? 'bg-[var(--color-tint-primary-bg)] text-[var(--color-tint-primary-text)]'
                      : 'hover:bg-[var(--color-bg-hover)]'
                  )}
                >
                  <div className="flex flex-col">
                    <span className="truncate">{suggestion.displayName}</span>
                    {suggestion.description && suggestion.description !== suggestion.displayName && (
                      <span className="text-xs text-[var(--color-text-tertiary)] truncate">
                        {suggestion.description}
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
