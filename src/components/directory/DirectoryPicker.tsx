'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { clsx } from 'clsx';
import { Check, Folder, Monitor, Search, User, UsersRound, X } from 'lucide-react';
import { containerPath } from '@/lib/query/ou-tree';
import { useOus } from '@/lib/query/use-ous';
import { useDirectorySearch, type DirectoryHit, type DirectoryKind } from '@/lib/query/use-search';
import { parentDn, rdnValue } from '@/lib/utils/dn-helpers';
import Button, { IconButton } from '../ui/Button';
import OUTreeDropdown from '../ui/OUTreeDropdown';
import Spinner from '../ui/Spinner';
import { FIELD, FIELD_EDGE, FIELD_EDGE_ERROR, FIELD_ERROR, FIELD_LABEL } from '../ui/classes';
import { POPOVER_SURFACE, anchoredTo } from '../ui/useAnchoredPopover';

export type PickerKind = DirectoryKind | 'ou';

export interface DirectoryEntry {
  dn: string;
  name: string;
  kind: PickerKind;
  /** Not for an OU. */
  samAccountName?: string;
  /** DNs of the groups of a person, for copying them. */
  memberOf?: string[];
}

/** What is chosen may come from an object that knows only the DN, such as a manager. */
export type PickedEntry = Pick<DirectoryEntry, 'dn'> & Partial<DirectoryEntry>;

interface CommonProps {
  /** What can be found. `['ou']` alone gives the OU tree. */
  kinds?: readonly PickerKind[];
  label?: string;
  /** Accessible name without a visible label. */
  'aria-label'?: string;
  placeholder?: string;
  /** DNs that cannot be picked. They stay in the results with `excludeNote`, so nobody searches for them twice. */
  exclude?: readonly string[];
  excludeNote?: string | ((dn: string) => string);
  /** With `['ou']`: the domain can be chosen too, as the first line of the tree. */
  withDomain?: boolean;
  error?: string;
  disabled?: boolean;
  /** Reads like a value of the inspector until it is used. Put it into an `InlineRow`. */
  inline?: boolean;
  id?: string;
  /** Takes the focus when the dialog around it opens. */
  autoFocus?: boolean;
}

export interface SinglePickerProps extends CommonProps {
  multiple?: false;
  value: PickedEntry | null;
  onChange: (entry: DirectoryEntry | null) => void;
}

export interface MultiplePickerProps extends CommonProps {
  multiple: true;
  value: PickedEntry[];
  onChange: (entries: PickedEntry[]) => void;
  /** The caller shows what is chosen, for example the member list of a group. */
  hideChosen?: boolean;
}

export type DirectoryPickerProps = SinglePickerProps | MultiplePickerProps;

const ICONS = { user: User, group: UsersRound, computer: Monitor, ou: Folder };
const PLURAL: Record<PickerKind, string> = { user: 'users', group: 'groups', computer: 'computers', ou: 'OUs' };

const isSame = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const nameOf = (entry: PickedEntry) => entry.name || rdnValue(entry.dn);
const toEntry = ({ id, name, kind, row }: DirectoryHit): DirectoryEntry => ({
  dn: id,
  name,
  kind,
  samAccountName: row.samAccountName,
  ...(kind === 'user' && { memberOf: row.memberOf }),
});

function detailOf(hit: DirectoryHit): string {
  if (hit.kind === 'user') return [hit.row.samAccountName, hit.row.title || hit.row.department].filter(Boolean).join(' · ');
  if (hit.kind === 'group') return hit.row.description || containerPath(parentDn(hit.row.dn));
  return hit.row.operatingSystem || hit.row.dnsHostName;
}

/**
 * The one control for choosing people, groups, computers and OUs. Type, move
 * with the arrow keys, pick with Enter or a click. With `multiple` the field
 * keeps the focus, ready for the next name.
 */
export default function DirectoryPicker(props: DirectoryPickerProps) {
  if (props.kinds?.length === 1 && props.kinds[0] === 'ou') return <OuPicker {...props} />;
  return <SearchPicker {...props} />;
}

function OuPicker(props: DirectoryPickerProps) {
  const ous = useOus();
  const errorId = useId();
  if (props.multiple) throw new Error('DirectoryPicker picks one OU at a time.');
  const { value, onChange, label, placeholder, error, disabled, exclude, excludeNote, withDomain } = props;
  const failure = error ?? (ous.isError ? 'The OUs could not be loaded.' : undefined);
  return (
    <div>
      <OUTreeDropdown
        ous={ous.data?.ous ?? []}
        isLoading={ous.isLoading}
        root={withDomain ? ous.data?.baseDn : undefined}
        value={value?.dn ?? ''}
        onChange={(dn) => onChange(dn ? { dn, name: rdnValue(dn), kind: 'ou' } : null)}
        label={label}
        placeholder={placeholder}
        disabled={disabled}
        errorId={failure && errorId}
        autoFocus={props.autoFocus}
        exclude={exclude}
        excludeNote={excludeNote}
      />
      {failure && (
        <p id={errorId} role="alert" className={FIELD_ERROR}>
          {failure}{' '}
          {!error && (
            <button type="button" className="inline-link font-medium underline" onClick={() => void ous.refetch()}>
              Try again
            </button>
          )}
        </p>
      )}
    </div>
  );
}

const SEARCHED: readonly DirectoryKind[] = ['user', 'group', 'computer'];

function SearchPicker(props: DirectoryPickerProps) {
  const { label, exclude = [], excludeNote = 'Already added', error, disabled = false, inline = false } = props;
  const kinds = (props.kinds?.filter((kind): kind is DirectoryKind => kind !== 'ou') ?? SEARCHED) as readonly DirectoryKind[];
  const what = kinds.length === 1 ? PLURAL[kinds[0]] : 'directory';
  const placeholder = props.placeholder ?? (kinds.length === 1 ? `Search ${what}` : `Search ${kinds.map((kind) => PLURAL[kind]).join(', ')}`);

  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const id = props.id ?? `picker-${uid}`;
  const listId = `${id}-list`;
  const anchor = `--picker-${uid}`;
  const inputRef = useRef<HTMLInputElement>(null);
  const valueRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const [text, setText] = useState('');
  const [isListWanted, setIsListWanted] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  /** The value is there, and the person is looking for another one. */
  const [isReplacing, setIsReplacing] = useState(false);
  /** Where the focus goes after the control has changed its shape. */
  const nextFocus = useRef<'input' | 'value' | null>(null);

  const search = useDirectorySearch(text, { kinds });
  const chosen: PickedEntry[] = props.multiple ? props.value : props.value ? [props.value] : [];
  const single = props.multiple ? null : props.value;
  const showsValue = !!single && !isReplacing;
  const isExcluded = (hit: DirectoryHit) => exclude.some((dn) => isSame(dn, hit.id));
  const isChosen = (hit: DirectoryHit) => chosen.some((entry) => isSame(entry.dn, hit.id));
  const isOpen = isListWanted && !search.isIdle && !disabled;
  // At first the first one that can be picked, so that Enter always does something.
  const chosenIndex = search.hits.findIndex((hit) => hit.id === activeId);
  const activeIndex = chosenIndex >= 0 ? chosenIndex : Math.max(0, search.hits.findIndex((hit) => !isExcluded(hit)));
  const active = isOpen ? search.hits[activeIndex] : undefined;

  useEffect(() => {
    const list = listRef.current;
    if (!isOpen || !list) return;
    list.showPopover?.();
    return () => list.hidePopover?.();
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) listRef.current?.querySelector('[data-active]')?.scrollIntoView?.({ block: 'nearest' });
  }, [isOpen, activeIndex]);

  useEffect(() => {
    if (nextFocus.current === 'input') inputRef.current?.focus();
    if (nextFocus.current === 'value') valueRef.current?.focus();
    nextFocus.current = null;
  }, [showsValue]);

  const reset = () => {
    setText('');
    setActiveId(null);
    setIsListWanted(false);
  };

  const pick = (hit: DirectoryHit) => {
    if (isExcluded(hit)) return;
    if (props.multiple) {
      props.onChange(isChosen(hit) ? props.value.filter((entry) => !isSame(entry.dn, hit.id)) : [...props.value, toEntry(hit)]);
    } else {
      nextFocus.current = 'value';
      setIsReplacing(false);
      props.onChange(toEntry(hit));
    }
    reset();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      if (!isOpen && !text && !isReplacing) return;
      e.preventDefault();
      if (isOpen) setIsListWanted(false);
      else if (text) reset();
      else {
        nextFocus.current = 'value';
        setIsReplacing(false);
      }
      return;
    }
    if (e.key === 'Backspace' && !text && props.multiple && !props.hideChosen && props.value.length > 0) {
      props.onChange(props.value.slice(0, -1));
      return;
    }
    if (e.key === 'ArrowDown' && !isOpen && text) {
      e.preventDefault();
      setIsListWanted(true);
      return;
    }
    if (!isOpen || e.ctrlKey || e.metaKey) return;
    const move = (to: number) => {
      e.preventDefault();
      const { hits } = search;
      if (hits.length > 0) setActiveId(hits[(to + hits.length) % hits.length].id);
    };
    if (e.key === 'ArrowDown') move(activeIndex + 1);
    else if (e.key === 'ArrowUp') move(activeIndex - 1);
    else if (e.key === 'Enter') {
      // The list still answers the former text, or there is nothing to pick. Never submit the form instead.
      e.preventDefault();
      if (active && !search.isSearching) pick(active);
    }
  };

  const failedKinds = search.failed.map((kind) => PLURAL[kind]).join(' and ');
  const edge = error ? FIELD_EDGE_ERROR : FIELD_EDGE;
  const inlineLook =
    'block h-8 w-full rounded-[var(--radius-sm)] border border-transparent bg-transparent text-[0.875rem] outline-none placeholder:text-[var(--color-text-tertiary)] max-sm:text-base pointer-coarse:h-11';

  let status: ReactNode = null;
  if (search.hits.length === 0) {
    if (search.isSearching) status = 'Searching…';
    else if (search.failed.length === 0) status = `Nothing matches “${text.trim()}”.`;
  }

  return (
    <div className="w-full min-w-0">
      {label && (
        <label htmlFor={showsValue ? `${id}-value` : id} className={FIELD_LABEL}>
          {label}
        </label>
      )}

      {showsValue ? (
        <div className={clsx('group/value flex items-center', inline ? 'gap-0.5' : clsx(FIELD, edge, 'h-[var(--control-h)] focus-within:border-[var(--color-border-focus)] pointer-coarse:h-11'))}>
          <button
            ref={valueRef}
            type="button"
            id={`${id}-value`}
            disabled={disabled}
            title={single.dn}
            aria-label={`${props['aria-label'] ?? label ?? 'Chosen'}: ${nameOf(single)}. Change`}
            onClick={() => {
              nextFocus.current = 'input';
              setIsReplacing(true);
            }}
            className={clsx(
              'min-w-0 truncate text-start text-base outline-none sm:text-[0.875rem]',
              inline
                ? 'h-8 rounded-[var(--radius-sm)] px-2 enabled:hover:bg-[var(--color-bg-hover)] focus-visible:shadow-[var(--shadow-focus)] pointer-coarse:h-11'
                : 'h-full flex-1 px-2.5'
            )}
          >
            {nameOf(single)}
          </button>
          {!disabled && (
            <IconButton
              variant="ghost"
              size="xs"
              icon={<X aria-hidden="true" />}
              aria-label={`Clear ${label ?? props['aria-label'] ?? 'choice'}`}
              onClick={() => {
                nextFocus.current = 'input';
                (props as SinglePickerProps).onChange(null);
              }}
              className={inline ? 'opacity-0 group-focus-within/value:opacity-100 group-hover/value:opacity-100 pointer-coarse:opacity-100' : 'me-1'}
            />
          )}
        </div>
      ) : (
        <div className="relative" style={{ anchorName: anchor } as React.CSSProperties}>
          {!inline && (
            <Search className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-[var(--color-text-tertiary)]" aria-hidden="true" />
          )}
          <input
            ref={inputRef}
            id={id}
            type="text"
            role="combobox"
            data-autofocus={props.autoFocus ? '' : undefined}
            aria-expanded={isOpen}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={active ? `${listId}-${activeIndex}` : undefined}
            aria-label={label ? undefined : (props['aria-label'] ?? placeholder)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            disabled={disabled}
            placeholder={inline && !isReplacing && !text ? (disabled ? '—' : placeholder) : placeholder}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setActiveId(null);
              setIsListWanted(true);
            }}
            onKeyDown={onKeyDown}
            onBlur={() => {
              setIsListWanted(false);
              if (isReplacing) {
                setText('');
                setIsReplacing(false);
              }
            }}
            className={clsx(
              inline
                ? clsx(inlineLook, 'px-[calc(0.5rem-1px)] pe-8 enabled:hover:bg-[var(--color-bg-hover)] focus:border-[var(--color-border-focus)] focus:bg-transparent focus:shadow-[var(--shadow-focus)]')
                : clsx(FIELD, edge, 'h-[var(--control-h)] ps-8 pe-8 pointer-coarse:h-11')
            )}
          />
          {search.isSearching && isListWanted && (
            <Spinner size="sm" label="" className="absolute end-2.5 top-1/2 -mt-2 text-[var(--color-text-tertiary)]" />
          )}

          <div
            ref={listRef}
            popover="manual"
            style={{ ...anchoredTo(anchor), minInlineSize: 'max(18rem, anchor-size(width))' } as React.CSSProperties}
            // The focus stays in the field.
            onMouseDown={(e) => e.preventDefault()}
            className={clsx(POPOVER_SURFACE, 'max-h-72 max-w-[min(28rem,calc(100vw-1rem))] overflow-y-auto p-1')}
          >
            <div id={listId} role="listbox" aria-label={label ?? props['aria-label'] ?? placeholder} aria-multiselectable={props.multiple || undefined}>
              {isOpen &&
                search.hits.map((hit, index) => {
                  const Icon = ICONS[hit.kind];
                  const blocked = isExcluded(hit);
                  const marked = isChosen(hit);
                  return (
                    <div
                      key={hit.id}
                      id={`${listId}-${index}`}
                      role="option"
                      aria-selected={marked}
                      aria-disabled={blocked || undefined}
                      data-active={index === activeIndex || undefined}
                      onPointerMove={() => hit.id !== activeId && setActiveId(hit.id)}
                      onClick={() => pick(hit)}
                      className={clsx(
                        'flex h-10 cursor-default items-center gap-2.5 rounded-[var(--radius-sm)] px-2 select-none data-active:bg-[var(--color-press)] pointer-coarse:h-12',
                        blocked && 'text-[var(--color-text-tertiary)]'
                      )}
                    >
                      <Icon className="size-4 shrink-0 text-[var(--color-text-tertiary)]" aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate leading-4.5 font-medium">{hit.name}</span>
                        <span className="block truncate text-xs leading-4 text-[var(--color-text-secondary)]">{detailOf(hit)}</span>
                      </span>
                      {blocked ? (
                        <span className="shrink-0 text-xs">{typeof excludeNote === 'function' ? excludeNote(hit.id) : excludeNote}</span>
                      ) : (
                        marked && <Check className="size-4 shrink-0 text-[var(--color-accent)]" aria-hidden="true" />
                      )}
                    </div>
                  );
                })}
            </div>
            {isOpen && status && (
              <p role="status" className="px-2 py-2 text-[var(--color-text-secondary)]">
                {status}
              </p>
            )}
            {isOpen && search.failed.length > 0 && (
              <div role="alert" className="flex items-center justify-between gap-3 px-2 py-1 text-[var(--color-tint-error-text)]">
                The search for {failedKinds} failed.
                <Button variant="ghost" size="sm" onClick={search.retry}>
                  Try again
                </Button>
              </div>
            )}
          </div>
        </div>
      )}

      {error && (
        <p id={`${id}-error`} className={clsx(FIELD_ERROR, inline && 'px-2')}>
          {error}
        </p>
      )}

      {props.multiple && !props.hideChosen && props.value.length > 0 && (
        <ul aria-label="Chosen" className="mt-1.5">
          {props.value.map((entry) => {
            const Icon = ICONS[entry.kind ?? kinds[0]];
            return (
              <li key={entry.dn} title={entry.dn} className="flex h-8 items-center gap-2 ps-2.5 text-sm pointer-coarse:h-11">
                <Icon className="size-4 shrink-0 text-[var(--color-text-tertiary)]" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{nameOf(entry)}</span>
                <IconButton
                  variant="ghost"
                  size="xs"
                  icon={<X aria-hidden="true" />}
                  aria-label={`Remove ${nameOf(entry)}`}
                  disabled={disabled}
                  onClick={() => {
                    props.onChange(props.value.filter((other) => other.dn !== entry.dn));
                    inputRef.current?.focus();
                  }}
                />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
