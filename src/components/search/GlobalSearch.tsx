'use client';

import { allowAddressAction } from '@/lib/utils/address-action';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Clock, Folder, Loader2, Mail, Search, User, UsersRound, X, type LucideIcon } from 'lucide-react';
import { clsx } from 'clsx';
import { COMPUTER_ICON } from '@/components/computers/computer-type';
import { Button, IconButton, StatusBadge } from '@/components/ui';
import { SEARCH_MIN_LENGTH, containerPath, useDirectorySearch, useOus, type DirectoryHit, type DirectoryKind } from '@/lib/query';
import { usePermissions } from '@/lib/hooks/use-permissions';
import { mayLeave } from '../layout/leave';
import { NAV_SECTIONS, PASSKEYS } from '../layout/navigation';
import type { UserRow } from '@/lib/types/dto';

interface Option {
  key: string;
  icon: LucideIcon;
  name: string;
  detail?: ReactNode;
  state?: 'locked' | 'expired' | 'disabled';
  href?: string;
  /** Set for a user: what else can be done from here. */
  user?: UserRow;
  /** A former search text instead of a place. */
  text?: string;
  /** Leads to the list with all matches, and is no match itself. */
  isMore?: boolean;
}
interface Group {
  label: string;
  options: Option[];
}

const PAGES: Record<DirectoryKind, { label: string; href: string }> = {
  user: { label: 'Users', href: '/dashboard/users' },
  group: { label: 'Groups', href: '/dashboard/groups' },
  computer: { label: 'Computers', href: '/dashboard/computers' },
};
const OU_LIMIT = 5;
const RECENT_KEY = 'recentSearches';

function toOption(hit: DirectoryHit): Option {
  const href = (id: string) => `${PAGES[hit.kind].href}?id=${encodeURIComponent(id)}`;
  const base = { key: `${hit.kind}:${hit.id}`, name: hit.name };
  if (hit.kind === 'user') {
    const { samAccountName, title, mail, accountState } = hit.row;
    return {
      ...base,
      icon: User,
      // The logon name keeps the address short; both open the same account.
      href: href(samAccountName || hit.id),
      detail: (
        <>
          <span className="font-mono">{samAccountName}</span>
          {(title || mail) && ` · ${title || mail}`}
        </>
      ),
      state: accountState === 'active' ? undefined : accountState,
      user: hit.row,
    };
  }
  if (hit.kind === 'group') {
    return { ...base, icon: hit.row.groupType === 'Distribution' ? Mail : UsersRound, href: href(hit.id), detail: hit.row.description };
  }
  return {
    ...base,
    icon: COMPUTER_ICON[hit.row.kind],
    href: href(hit.id),
    detail: hit.row.operatingSystem,
    state: hit.row.enabled ? undefined : 'disabled',
  };
}

function readRecent(): string[] {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter((item) => typeof item === 'string').slice(0, 4) : [];
  } catch {
    return [];
  }
}
/** Shortened, and only until the browser closes: a search text is often a name. */
function remember(text: string) {
  try {
    const short = text.trim().slice(0, 32);
    sessionStorage.setItem(RECENT_KEY, JSON.stringify([short, ...readRecent().filter((item) => item !== short)].slice(0, 4)));
  } catch {
    // Private windows may refuse storage; the search works without it.
  }
}

export interface GlobalSearchProps {
  isOpen: boolean;
  onClose: () => void;
}

/** Ctrl K. Opens and closes at once: it is used too often for a transition. */
export default function GlobalSearch({ isOpen, onClose }: GlobalSearchProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    // The field is the first control, so it has the focus before the next key.
    if (isOpen && !dialog.open) dialog.showModal();
    if (!isOpen && dialog.open) dialog.close();
  }, [isOpen]);

  return (
    <dialog
      ref={dialogRef}
      data-search
      data-instant
      aria-label="Search"
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="fixed inset-x-0 top-[12vh] mx-auto mt-0 max-h-[min(34rem,76dvh)] w-[calc(100%-1.5rem)] max-w-[38rem] flex-col overflow-hidden rounded-[var(--radius-2xl)] border-0 bg-[var(--color-bg-primary)] p-0 text-[var(--color-text-primary)] shadow-[var(--shadow-dialog)] max-sm:top-3 max-sm:max-h-[calc(100dvh-1.5rem)]"
    >
      {/* Mounted only while open, so every search starts empty. */}
      {isOpen && <SearchPanel onClose={onClose} />}
    </dialog>
  );
}

function SearchPanel({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const { can } = usePermissions();
  const inputRef = useRef<HTMLInputElement>(null);
  const listboxId = useId();
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const [recent] = useState(readRecent);
  const { hits, more, isSearching, isIdle, failed, retry } = useDirectorySearch(text, { limit: 8 });
  const { data: ouList } = useOus({ enabled: !isIdle });
  const term = text.trim().toLowerCase();

  const groups = useMemo<Group[]>(() => {
    const pages = [...NAV_SECTIONS.flatMap((section) => section.items), PASSKEYS]
      .filter((page) => (!page.permission || can(page.permission)) && page.label.toLowerCase().includes(isIdle ? '' : term))
      .map((page): Option => ({ key: page.href, icon: page.icon, name: page.label, href: page.href }));
    if (isIdle) {
      return [
        { label: 'Recent searches', options: recent.map((item): Option => ({ key: `recent:${item}`, icon: Clock, name: item, text: item })) },
        { label: 'Go to', options: pages },
      ].filter((group) => group.options.length > 0);
    }
    const ous = (ouList?.ous ?? [])
      .filter((ou) => ou.name.toLowerCase().includes(term))
      .slice(0, OU_LIMIT)
      .map((ou): Option => ({
        key: `ou:${ou.id}`,
        icon: Folder,
        name: ou.name,
        detail: containerPath(ou.dn),
        href: `/dashboard/structure?ou=${encodeURIComponent(ou.dn)}`,
      }));
    return [
      ...(Object.keys(PAGES) as DirectoryKind[]).map((kind) => ({
        label: PAGES[kind].label,
        options: [
          ...hits.filter((hit) => hit.kind === kind).map(toOption),
          ...(more.includes(kind)
            ? [{
                key: `${kind}:more`,
                icon: ArrowRight,
                name: `Show all ${PAGES[kind].label.toLowerCase()} that match`,
                href: `${PAGES[kind].href}?search=${encodeURIComponent(text.trim())}`,
                isMore: true,
              }]
            : []),
        ],
      })),
      { label: 'Organizational units', options: ous },
      { label: 'Go to', options: pages },
    ].filter((group) => group.options.length > 0);
  }, [can, hits, isIdle, more, ouList, recent, term, text]);

  const options = groups.flatMap((group) => group.options);
  const resultCount = options.filter((option) => !option.isMore).length;
  const index = Math.min(active, options.length - 1);
  const current: Option | undefined = options[index];
  const optionId = (i: number) => `${listboxId}-opt-${i}`;
  // Until the answer is there, the list still shows the hits of the former text.
  const isStale = isSearching && !!current && /^(user|group|computer):/.test(current.key);

  useEffect(() => {
    document.getElementById(`${listboxId}-opt-${index}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [index, listboxId]);

  const changeText = (next: string) => {
    setText(next);
    setActive(0);
  };

  const choose = (option: Option, action?: 'reset-password' | 'unlock') => {
    if (option.text !== undefined) {
      changeText(option.text);
      inputRef.current?.focus();
      return;
    }
    if (!isIdle) remember(text);
    onClose();
    const go = () => {
      if (!action) return router.push(option.href!);
      allowAddressAction(new URLSearchParams(option.href!.split('?')[1]).get('id')!, action);
      router.push(`${option.href}&action=${action}`);
    };
    if (mayLeave(go)) go();
  };

  const actions = current?.user && !isStale
    ? [
        { id: 'reset-password' as const, label: 'Reset password', keys: 'Ctrl ↵', shortcut: 'Control+Enter', show: can('canResetPasswords') },
        { id: 'unlock' as const, label: 'Unlock', keys: 'Alt ↵', shortcut: 'Alt+Enter', show: current.state === 'locked' && can('canResetPasswords') },
      ].filter((action) => action.show)
    : [];

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    const last = options.length - 1;
    const moves: Record<string, number> = { ArrowDown: index >= last ? 0 : index + 1, ArrowUp: index <= 0 ? last : index - 1, PageDown: last, PageUp: 0 };
    if (e.key in moves && last >= 0) {
      e.preventDefault();
      setActive(moves[e.key]);
    } else if (e.key === 'Enter' && current && !isStale) {
      e.preventDefault();
      const wanted = e.ctrlKey || e.metaKey ? 'reset-password' : e.altKey ? 'unlock' : null;
      if (!wanted) choose(current);
      else if (actions.some((action) => action.id === wanted)) choose(current, wanted);
    }
  };

  let position = -1;
  return (
    <>
      <search className="flex h-13 shrink-0 items-center gap-3 ps-4 pe-2.5">
        {isSearching ? (
          <Loader2 className="size-4 shrink-0 animate-spin text-[var(--color-text-tertiary)]" aria-hidden="true" />
        ) : (
          <Search className="size-4 shrink-0 text-[var(--color-text-tertiary)]" aria-hidden="true" />
        )}
        {/* The caret shows the focus: nothing else in this window takes text. */}
        <input
          ref={inputRef}
          id="global-search"
          type="text"
          role="combobox"
          aria-label="Search"
          aria-expanded={options.length > 0}
          aria-controls={listboxId}
          aria-activedescendant={current ? optionId(index) : undefined}
          aria-autocomplete="list"
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="go"
          value={text}
          onChange={(e) => changeText(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Search the directory"
          className="h-full min-w-0 flex-1 bg-transparent text-base text-[var(--color-text-primary)] outline-none placeholder:text-[var(--color-text-tertiary)]"
        />
        {text && (
          <IconButton
            variant="ghost"
            size="sm"
            aria-label="Clear search"
            icon={<X aria-hidden="true" />}
            onClick={() => {
              changeText('');
              inputRef.current?.focus();
            }}
          />
        )}
        <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close search" className="sm:hidden">
          Close
        </Button>
      </search>

      {failed.length > 0 && (
        <div role="alert" className="flex shrink-0 items-center justify-between gap-3 border-t border-[var(--color-border-primary)] py-1.5 ps-4 pe-2.5 text-sm text-[var(--color-tint-error-text)]">
          {failed.length === Object.keys(PAGES).length
            ? 'Search failed. Check your connection and try again.'
            : `${failed.map((kind) => PAGES[kind].label).join(' and ')} could not be searched.`}
          <Button variant="ghost" size="sm" onClick={retry}>Try again</Button>
        </div>
      )}

      <div
        role="listbox"
        id={listboxId}
        aria-label="Search results"
        aria-busy={isSearching}
        className={clsx('min-h-0 flex-1 overflow-y-auto overscroll-contain px-2', options.length > 0 && 'border-t border-[var(--color-border-primary)] pb-2')}
      >
        {groups.map((group) => (
          <div key={group.label} role="group" aria-label={group.label}>
            <p aria-hidden="true" className="px-2 pt-3 pb-1 text-xs font-medium text-[var(--color-text-tertiary)]">{group.label}</p>
            {group.options.map((option) => {
              position += 1;
              const i = position;
              const Icon = option.icon;
              return (
                <div
                  key={option.key}
                  id={optionId(i)}
                  role="option"
                  aria-selected={i === index}
                  onClick={() => choose(option)}
                  // Not onMouseEnter: rows that scroll under a resting pointer must not take the selection.
                  onMouseMove={() => i !== index && setActive(i)}
                  className={clsx(
                    'flex h-9 cursor-default scroll-my-2 items-center gap-2.5 rounded-[var(--radius-sm)] px-2 text-sm pointer-coarse:h-11',
                    i === index && 'bg-[var(--color-nav-active)]'
                  )}
                >
                  <Icon className={clsx('size-4 shrink-0', i === index ? 'text-[var(--color-text-primary)]' : 'text-[var(--color-text-tertiary)]')} aria-hidden="true" />
                  <span className={clsx('min-w-0 flex-none truncate font-medium', option.detail && 'max-w-[60%]', option.state === 'disabled' && 'text-[var(--color-text-secondary)]')}>{option.name}</span>
                  <span className={clsx('min-w-0 flex-1 truncate', i === index ? 'text-[var(--color-text-secondary)]' : 'text-[var(--color-text-tertiary)]')}>{option.detail}</span>
                  {option.state && <StatusBadge status={option.state} size="xs" />}
                </div>
              );
            })}
          </div>
        ))}
      </div>

      {!isIdle && !isSearching && options.length === 0 && failed.length === 0 && (
        <p role="status" className="shrink-0 border-t border-[var(--color-border-primary)] px-4 py-5 text-sm text-[var(--color-text-secondary)]">
          No results for “{text.trim()}”. Try part of a name, a username or an email address.
        </p>
      )}
      <p role="status" className="sr-only">
        {!isIdle && !isSearching && options.length > 0 ? `${resultCount} ${resultCount === 1 ? 'result' : 'results'}${more.length > 0 ? ', and there are more' : ''}` : ''}
      </p>

      {/* What Enter does with the marked row. Always there, so the list does not change its height. */}
      <div className="flex h-10 shrink-0 items-center justify-end gap-1 border-t border-[var(--color-border-primary)] px-2 pointer-coarse:h-13">
        {text.length > 0 && text.trim().length < SEARCH_MIN_LENGTH && (
          <span className="me-auto ps-2 text-xs text-[var(--color-text-tertiary)]">Type at least {SEARCH_MIN_LENGTH} characters</span>
        )}
        {actions.map((action) => (
          <Button key={action.id} variant="ghost" size="xs" aria-keyshortcuts={action.shortcut} onClick={() => choose(current!, action.id)}>
            {action.label} <Key>{action.keys}</Key>
          </Button>
        ))}
        {current && (
          <Button variant="ghost" size="xs" onClick={() => !isStale && choose(current)}>
            {current.text !== undefined ? 'Search' : 'Open'} <Key>↵</Key>
          </Button>
        )}
      </div>
    </>
  );
}

function Key({ children }: { children: string }) {
  return (
    <kbd aria-hidden="true" className="font-sans text-xs font-normal text-[var(--color-text-tertiary)] pointer-coarse:hidden">{children}</kbd>
  );
}
