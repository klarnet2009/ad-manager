'use client';

import { useState, useEffect, useRef, useCallback, useId } from 'react';
import { useRouter } from 'next/navigation';
import { Search, X, Users, UsersRound, Monitor, Clock, Loader2, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui';
import { csrfFetch } from '@/lib/utils/csrf-client';

interface SearchResult {
  id: string;
  type: 'user' | 'group' | 'computer';
  name: string;
  description: string;
  enabled?: boolean;
}

const SECTIONS: { type: SearchResult['type']; label: string; icon: LucideIcon; href: string }[] = [
  { type: 'user', label: 'Users', icon: Users, href: '/dashboard/users' },
  { type: 'group', label: 'Groups', icon: UsersRound, href: '/dashboard/groups' },
  { type: 'computer', label: 'Computers', icon: Monitor, href: '/dashboard/computers' },
];

const ACCOUNT_DISABLED = 0x0002;

interface GlobalSearchProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function GlobalSearch({ isOpen, onClose }: GlobalSearchProps) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listboxId = useId();
  const titleId = useId();
  const [searchTerm, setSearchTerm] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [attempt, setAttempt] = useState(0);

  const hasResults = results.length > 0;
  const activeOptionId = hasResults ? `${listboxId}-opt-${selectedIndex}` : undefined;

  // Native <dialog>.showModal() / .close() drives open state.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      if (!dialog.open) {
        dialog.showModal();
        setSearchTerm('');
        setResults([]);
        setSelectedIndex(0);
        setTimeout(() => inputRef.current?.focus(), 50);
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isOpen]);


  const handleDialogClose = useCallback(
    (e: React.SyntheticEvent<HTMLDialogElement>) => {
      if (e.target !== dialogRef.current) return;
      if (isOpen) {
        onClose();
      }
    },
    [isOpen, onClose]
  );

  const handleDialogCancel = useCallback(
    (e: React.SyntheticEvent<HTMLDialogElement>) => {
      if (e.target !== dialogRef.current) return;
      e.preventDefault();
      onClose();
    },
    [onClose]
  );

  const handleDialogClick = useCallback(
    (e: React.MouseEvent<HTMLDialogElement>) => {
      if (e.target === dialogRef.current) {
        onClose();
      }
    },
    [onClose]
  );

  // Load recent searches from sessionStorage (auto-purges on browser close)
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem('recentSearches');
      if (saved) {
        setRecentSearches(JSON.parse(saved));
      }
    } catch {
      // ignore parse / access errors
    }
  }, []);

  // Real API search
  useEffect(() => {
    if (searchTerm.length < 2) {
      setResults([]);
      setSearchError(null);
      setIsLoading(false);
      return;
    }

    const abortController = new AbortController();
    setIsLoading(true);

    const performSearch = async () => {
      try {
        // Search all types in parallel
        const settled = await Promise.allSettled([
          csrfFetch(`/api/users?search=${encodeURIComponent(searchTerm)}&pageSize=10`, { signal: abortController.signal }),
          csrfFetch(`/api/groups?search=${encodeURIComponent(searchTerm)}&pageSize=10`, { signal: abortController.signal }),
          csrfFetch(`/api/computers?search=${encodeURIComponent(searchTerm)}&pageSize=10`, { signal: abortController.signal })
        ]);
        if (abortController.signal.aborted) return;
        const [usersRes, groupsRes, computersRes] = settled.map((r) =>
          r.status === 'fulfilled' && r.value.ok ? r.value : null
        );
        const failed = [usersRes, groupsRes, computersRes].filter((r) => !r).length;
        setSearchError(
          failed === 0
            ? null
            : failed === 3
              ? 'Search failed. Check your connection and try again.'
              : 'Some results could not be loaded.'
        );

        const searchResults: SearchResult[] = [];

        // Parse users
        if (usersRes) {
          const usersData = await usersRes.json();
          const users = usersData.items || [];
          users.forEach((u: any) => {
            searchResults.push({
              id: u.samAccountName || u.id,
              type: 'user',
              name: u.displayName || u.cn || u.samAccountName,
              description: [u.samAccountName, u.title || u.mail].filter(Boolean).join(' · '),
              enabled: !(Number(u.userAccountControl || 0) & ACCOUNT_DISABLED)
            });
          });
        }

        // Parse groups
        if (groupsRes) {
          const groupsData = await groupsRes.json();
          const groups = groupsData.items || [];
          groups.forEach((g: any) => {
            searchResults.push({
              id: g.id || g.dn,
              type: 'group',
              name: g.name || g.cn,
              description: g.description || ''
            });
          });
        }

        // Parse computers
        if (computersRes) {
          const computersData = await computersRes.json();
          const computers = computersData.items || [];
          computers.forEach((c: any) => {
            searchResults.push({
              id: c.id || c.dn,
              type: 'computer',
              name: c.name || c.cn,
              description: c.operatingSystem || '',
              enabled: c.enabled
            });
          });
        }

        if (abortController.signal.aborted) return;
        setResults(searchResults);
        setSelectedIndex(0);
      } catch (error: any) {
        if (error.name !== 'AbortError') {
          console.error('Search error:', error);
        }
      } finally {
        // An aborted search was replaced by a newer one, which is still loading.
        if (!abortController.signal.aborted) setIsLoading(false);
      }
    };

    const timer = setTimeout(performSearch, 300);

    return () => {
      clearTimeout(timer);
      abortController.abort();
    };
  }, [searchTerm, attempt]);

  useEffect(() => {
    if (activeOptionId) document.getElementById(activeOptionId)?.scrollIntoView?.({ block: 'nearest' });
  }, [activeOptionId]);

  const handleSelect = useCallback((result: SearchResult) => {
    // Save to recent searches (sessionStorage, truncated to 32 chars to reduce PII persistence)
    const truncated = searchTerm.slice(0, 32);
    const newRecent = [truncated, ...recentSearches.filter(s => s !== truncated)].slice(0, 5);
    setRecentSearches(newRecent);
    try {
      sessionStorage.setItem('recentSearches', JSON.stringify(newRecent));
    } catch {
      // ignore storage errors
    }

    const section = SECTIONS.find((item) => item.type === result.type)!;
    router.push(`${section.href}?id=${encodeURIComponent(result.id)}`);
    onClose();
  }, [onClose, recentSearches, router, searchTerm]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex(prev => Math.min(prev + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex(prev => Math.max(prev - 1, 0));
    } else if (e.key === 'Enter' && !isLoading && results[selectedIndex]) {
      // While loading, the list still answers the previous term.
      handleSelect(results[selectedIndex]);
    }
  }, [handleSelect, isLoading, results, selectedIndex]);

  const hasQuery = searchTerm.length >= 2;

  return (
    <dialog
      ref={dialogRef}
      onClose={handleDialogClose}
      onCancel={handleDialogCancel}
      onClick={handleDialogClick}
      aria-labelledby={titleId}
      className="fixed inset-0 w-full h-full max-w-full max-h-full p-0 m-0 border-0 bg-transparent items-start justify-center pt-[12dvh] px-4 max-sm:pt-3 max-sm:px-3 focus:outline-none z-50"
    >
      <div
        role="document"
        className="relative bg-[var(--color-bg-primary)] w-full max-w-xl overflow-hidden rounded-[var(--radius-2xl)] border border-[var(--color-border-primary)] shadow-[var(--shadow-2xl)]"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id={titleId} className="sr-only">Search directory</h2>
        <search className="flex h-14 items-center gap-3 px-4">
          {isLoading ? (
            <Loader2 className="h-5 w-5 shrink-0 animate-spin text-[var(--color-text-secondary)]" aria-hidden="true" />
          ) : (
            <Search className="h-5 w-5 shrink-0 text-[var(--color-text-secondary)]" aria-hidden="true" />
          )}
          <label htmlFor="global-search" className="sr-only">Search directory</label>
          {/* The caret is the focus indicator: nothing else in this window takes typing. */}
          <input
            ref={inputRef}
            id="global-search"
            type="search"
            role="combobox"
            aria-expanded={hasResults}
            aria-controls={listboxId}
            aria-activedescendant={activeOptionId}
            aria-autocomplete="list"
            autoComplete="off"
            spellCheck={false}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search users, groups, computers"
            className="min-w-0 flex-1 bg-transparent text-base outline-none text-[var(--color-text-primary)] placeholder:text-[var(--color-text-tertiary)] sm:text-lg [&::-webkit-search-cancel-button]:hidden"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                inputRef.current?.focus();
              }}
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-md)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)]"
              aria-label="Clear search"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-7 shrink-0 items-center justify-center rounded-[var(--radius-md)] px-2 text-xs text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] max-sm:text-sm"
            aria-label="Close search"
          >
            <span className="max-sm:hidden">Esc</span>
            <span className="sm:hidden">Close</span>
          </button>
        </search>

        {searchError && hasQuery && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 border-t border-[var(--color-border-primary)] px-4 py-2 text-sm text-[var(--color-tint-error-text)]"
          >
            {searchError}
            <Button variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </Button>
          </div>
        )}

        {hasResults ? (
          <div
            role="listbox"
            id={listboxId}
            aria-label="Search results"
            aria-busy={isLoading}
            className="max-h-[60dvh] overflow-y-auto border-t border-[var(--color-border-primary)] p-2"
          >
            {SECTIONS.map(({ type, label, icon: Icon }) => {
              const items = results.map((result, index) => ({ result, index })).filter(({ result }) => result.type === type);
              if (items.length === 0) return null;
              return (
                <div key={type} role="group" aria-label={label} className="pb-2 last:pb-0">
                  <p aria-hidden="true" className="px-2 py-1.5 text-xs font-medium text-[var(--color-text-secondary)]">
                    {label}
                  </p>
                  {items.map(({ result, index }) => (
                    <button
                      type="button"
                      key={`${type}-${result.id}`}
                      id={`${listboxId}-opt-${index}`}
                      role="option"
                      aria-selected={index === selectedIndex}
                      tabIndex={-1}
                      onClick={() => handleSelect(result)}
                      onMouseMove={() => setSelectedIndex(index)}
                      className={`flex min-h-11 w-full scroll-my-2 items-center gap-3 rounded-[var(--radius-lg)] px-2 py-1.5 text-left ${
                        index === selectedIndex ? 'bg-[var(--color-nav-active)]' : ''
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0 text-[var(--color-text-secondary)]" aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-[var(--color-text-primary)]">
                          {result.name}
                        </span>
                        {result.description && (
                          <span className="block truncate text-xs text-[var(--color-text-secondary)]">
                            {result.description}
                          </span>
                        )}
                      </span>
                      {result.enabled === false && (
                        <span className="shrink-0 text-xs text-[var(--color-text-secondary)]">Disabled</span>
                      )}
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
        ) : hasQuery && !isLoading && !searchError ? (
          <p role="status" className="border-t border-[var(--color-border-primary)] px-4 py-5 text-sm text-[var(--color-text-secondary)]">
            No results for “{searchTerm}”. Try part of a name, a username or an email address.
          </p>
        ) : !hasQuery && recentSearches.length > 0 ? (
          <div className="border-t border-[var(--color-border-primary)] p-2">
            <h3 className="px-2 py-1.5 text-xs font-medium text-[var(--color-text-secondary)]">Recent searches</h3>
            {recentSearches.map((search) => (
              <button
                type="button"
                key={search}
                onClick={() => {
                  setSearchTerm(search);
                  inputRef.current?.focus();
                }}
                className="flex min-h-9 w-full items-center gap-3 rounded-[var(--radius-lg)] px-2 text-left text-sm text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)]"
              >
                <Clock className="h-4 w-4 text-[var(--color-text-secondary)]" aria-hidden="true" />
                {search}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </dialog>
  );
}
