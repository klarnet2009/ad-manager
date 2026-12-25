'use client';

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { clsx } from 'clsx';
import { Check, ChevronRight, Folder, Search } from 'lucide-react';
import { buildOuTree, containerPath, type OuNode } from '@/lib/query/ou-tree';
import type { OuRow } from '@/lib/types/dto';
import { parentDn } from '@/lib/utils/dn-helpers';
import { focusOnOpen } from './useAnchoredPopover';

export interface OUTreePanelProps {
  /** All OUs, flat. */
  ous: Pick<OuRow, 'dn' | 'name'>[];
  /** DN of the chosen OU. */
  value?: string;
  /** Receives '' for the row of `clearLabel`. */
  onSelect: (dn: string) => void;
  /** Adds a first row that means "no OU", such as "All OUs". */
  clearLabel?: string;
  /** The first row is a place that can be chosen, the domain, and not the absence of a filter. A search then finds it too. */
  isClearAPlace?: boolean;
  isLoading?: boolean;
  /** DNs that cannot be chosen. They stay in the tree with `excludeNote`, and what lies below them can be reached. */
  exclude?: readonly string[];
  excludeNote?: string | ((dn: string) => string);
}

interface Line {
  dn: string;
  name: string;
  level: number;
  /** Where the OU lies, while a search shows OUs from everywhere. */
  path?: string;
  hasChildren?: boolean;
}

/**
 * The OU tree to choose from: a search field over a tree that opens at the
 * chosen OU, or with nothing marked. The focus stays in the field; the arrow keys move the mark.
 */
export default function OUTreePanel({ ous, value = '', onSelect, clearLabel, isClearAPlace = false, isLoading = false, exclude = [], excludeNote }: OUTreePanelProps) {
  const uid = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState('');
  /** null: nothing is marked, so Enter cannot choose an OU that nobody looked at. '' is the row of `clearLabel`. */
  const [active, setActive] = useState<string | null>(value || (clearLabel ? '' : null));
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => {
    const above = new Set<string>();
    for (let dn = parentDn(value); dn; dn = parentDn(dn)) above.add(dn.toLowerCase());
    return above;
  });
  const roots = useMemo(() => buildOuTree(ous as OuRow[], '').children, [ous]);
  const term = search.trim().toLowerCase();

  const lines = useMemo(() => {
    if (term) {
      const found = ous
        .filter((ou) => ou.name.toLowerCase().includes(term))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((ou): Line => ({ dn: ou.dn, name: ou.name, level: 0, path: containerPath(parentDn(ou.dn)) }));
      // The domain comes last, because Enter picks the first answer.
      return isClearAPlace && clearLabel?.toLowerCase().includes(term) ? [...found, { dn: '', name: clearLabel, level: 0 }] : found;
    }
    const out: Line[] = clearLabel ? [{ dn: '', name: clearLabel, level: 0 }] : [];
    const walk = (nodes: OuNode[], level: number) => {
      for (const { id, name, children } of nodes) {
        out.push({ dn: id, name, level, hasChildren: children.length > 0 });
        if (expanded.has(id.toLowerCase())) walk(children, level + 1);
      }
    };
    walk(roots, 0);
    return out;
  }, [ous, roots, term, expanded, clearLabel, isClearAPlace]);

  const marked = lines.findIndex((line) => line.dn === active);
  // A search marks its first answer.
  const index = marked < 0 && term && lines.length > 0 ? 0 : marked;
  const lineId = (at: number) => `${uid}-${at}`;
  const isExcluded = (dn: string) => exclude.some((other) => other.toLowerCase() === dn.toLowerCase());
  const choose = (dn: string) => isExcluded(dn) || onSelect(dn);

  useEffect(() => {
    listRef.current?.querySelector('[data-active]')?.scrollIntoView?.({ block: 'nearest' });
  }, [index, lines]);

  const toggle = (dn: string, open?: boolean) =>
    setExpanded((now) => {
      const next = new Set(now);
      if (open ?? !next.has(dn.toLowerCase())) next.add(dn.toLowerCase());
      else next.delete(dn.toLowerCase());
      return next;
    });

  const onKeyDown = (e: KeyboardEvent) => {
    const line = lines.at(Math.max(index, 0));
    // Never submits the form around the field.
    if (e.key === 'Enter') e.preventDefault();
    if (!line) return;
    if (index < 0) {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      setActive(line.dn);
      return;
    }
    const isOpen = expanded.has(line.dn.toLowerCase());
    if (e.key === 'ArrowDown') setActive(lines[Math.min(index + 1, lines.length - 1)].dn);
    else if (e.key === 'ArrowUp') setActive(lines[Math.max(index - 1, 0)].dn);
    else if (e.key === 'Enter') choose(line.dn);
    // With text in the field the arrows belong to the caret.
    else if (e.key === 'ArrowRight' && !search && line.hasChildren) {
      if (isOpen) setActive(lines[index + 1].dn);
      else toggle(line.dn, true);
    } else if (e.key === 'ArrowLeft' && !search && line.dn) {
      if (isOpen) toggle(line.dn, false);
      else setActive(lines.find((other) => other.dn === parentDn(line.dn))?.dn ?? line.dn);
    } else return;
    e.preventDefault();
  };

  return (
    <div className="flex max-h-80 w-72 max-w-[calc(100vw-2rem)] flex-col">
      <div className="relative shrink-0 border-b border-[var(--color-border-primary)]">
        <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-[var(--color-text-tertiary)]" aria-hidden="true" />
        <input
          ref={focusOnOpen}
          role="combobox"
          aria-expanded="true"
          aria-controls={`${uid}-tree`}
          aria-activedescendant={index >= 0 ? lineId(index) : undefined}
          aria-label="Search organizational units"
          placeholder="Search OUs"
          autoComplete="off"
          spellCheck={false}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setActive(null);
          }}
          onKeyDown={onKeyDown}
          className="h-10 w-full bg-transparent ps-9 pe-3 text-sm outline-none placeholder:text-[var(--color-text-tertiary)] max-sm:text-base"
        />
      </div>

      <div ref={listRef} id={`${uid}-tree`} role="tree" aria-label="Organizational units" className="min-h-0 flex-1 overflow-y-auto p-1">
        {lines.map((line, at) => {
          const isOpen = expanded.has(line.dn.toLowerCase());
          const isChosen = line.dn === value;
          const isOff = isExcluded(line.dn);
          return (
            <div
              key={line.dn}
              id={lineId(at)}
              role="treeitem"
              aria-selected={isChosen}
              aria-disabled={isOff || undefined}
              aria-level={line.level + 1}
              aria-expanded={line.hasChildren ? isOpen : undefined}
              data-active={at === index || undefined}
              onPointerMove={() => line.dn !== active && setActive(line.dn)}
              // The focus stays in the search field.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(line.dn)}
              style={{ paddingInlineStart: `${line.level}rem` }}
              className={clsx(
                'flex min-h-8 cursor-default items-center gap-1 rounded-[var(--radius-sm)] pe-2 select-none data-active:bg-[var(--color-press)] pointer-coarse:min-h-11',
                isOff && 'text-[var(--color-text-tertiary)]'
              )}
            >
              {line.hasChildren ? (
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label={isOpen ? `Collapse ${line.name}` : `Expand ${line.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggle(line.dn);
                  }}
                  className="flex size-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)]"
                >
                  <ChevronRight className={clsx('size-3.5', isOpen && 'rotate-90')} aria-hidden="true" />
                </button>
              ) : (
                <span className={clsx('shrink-0', !term && line.dn ? 'w-6 pointer-coarse:w-11' : 'w-1')} />
              )}
              {line.dn && <Folder className="size-4 shrink-0 text-[var(--color-text-tertiary)]" aria-hidden="true" />}
              <span className={clsx('truncate', line.dn && 'ms-1')}>{line.name}</span>
              {line.path && <span className="min-w-0 flex-1 truncate text-end text-xs text-[var(--color-text-tertiary)] in-data-active:text-[var(--color-text-secondary)]">{line.path}</span>}
              {isOff && excludeNote && <span className={clsx('shrink-0 ps-2 text-xs', !line.path && 'ms-auto')}>{typeof excludeNote === 'function' ? excludeNote(line.dn) : excludeNote}</span>}
              {isChosen && <Check className="ms-auto size-4 shrink-0 text-[var(--color-accent)]" aria-hidden="true" />}
            </div>
          );
        })}
        {lines.length === 0 && (
          <p className="px-2 py-3 text-[var(--color-text-secondary)]">{isLoading ? 'Loading…' : term ? 'No OU with this name.' : 'No organizational units.'}</p>
        )}
      </div>
    </div>
  );
}
