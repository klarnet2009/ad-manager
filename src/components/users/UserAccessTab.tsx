'use client';

import { useState, useEffect, useMemo } from 'react';
import { Copy, Plus, X, Undo, Search, Loader2 } from 'lucide-react';
import { Button, IconButton, Input, Tier0Badge } from '@/components/ui';
import { extractCN, getOUFromDN } from '@/lib/utils/dn-helpers';
import { isTierZeroGroup } from '@/lib/utils/tier0';
import { csrfFetch } from '@/lib/utils/csrf-client';

export interface GroupSearchResult {
  dn: string;
  cn: string;
  description?: string;
  ou: string;
}

const ROW = 'flex min-h-11 items-center gap-3 px-3 py-1.5';
const LIST =
  'divide-y divide-[var(--color-border-primary)] overflow-y-auto rounded-[var(--radius-lg)] border border-[var(--color-border-primary)]';

export interface UserAccessTabProps {
  memberOf: string[];
  pendingGroupAdds: string[];
  pendingGroupRemoves: string[];
  onAddGroup: (groupDn: string) => void;
  onPendingRemoveGroup: (groupDn: string) => void;
  onUndoRemoveGroup: (groupDn: string) => void;
  onCloneGroups?: () => void;
  isNew?: boolean;
  disabled?: boolean;
}

export default function UserAccessTab({
  memberOf = [],
  pendingGroupAdds = [],
  pendingGroupRemoves = [],
  onAddGroup,
  onPendingRemoveGroup,
  onUndoRemoveGroup,
  onCloneGroups,
  isNew = false,
  disabled = false,
}: UserAccessTabProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState<GroupSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const query = searchTerm.trim();

  // Debounced search for groups
  useEffect(() => {
    setSearchFailed(false);
    if (!query) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    let stale = false;
    setIsSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await csrfFetch(`/api/groups?search=${encodeURIComponent(query)}&pageSize=50`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (stale) return;
        setSearchResults(
          (data.items || []).map((g: any) => {
            const dn = g.dn || g.distinguishedName || g.id || '';
            return { dn, cn: g.cn || g.name || extractCN(dn), description: g.description, ou: getOUFromDN(dn) };
          })
        );
      } catch (err) {
        if (stale) return;
        console.error('Failed to search groups:', err);
        setSearchResults([]);
        setSearchFailed(true);
      } finally {
        if (!stale) setIsSearching(false);
      }
    }, 250);

    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [query, attempt]);

  // Staged removals stay in the list until the save, so they can be undone.
  const groups = useMemo(
    () =>
      [...new Set([...memberOf, ...pendingGroupAdds])]
        .map((dn) => ({ dn, cn: extractCN(dn) || dn, ou: getOUFromDN(dn) }))
        .sort((a, b) => a.cn.localeCompare(b.cn)),
    [memberOf, pendingGroupAdds]
  );

  const pending = [
    pendingGroupAdds.length > 0 && `${pendingGroupAdds.length} to add`,
    pendingGroupRemoves.length > 0 && `${pendingGroupRemoves.length} to remove`,
  ].filter(Boolean);

  return (
    <div className="space-y-5">
      {!disabled && (
        <div className="space-y-2">
            <Input
              aria-label="Search groups to add"
              placeholder="Search groups to add"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              leftIcon={<Search className="h-4 w-4" />}
              isLoading={isSearching}
              rightIcon={
                searchTerm ? (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    aria-label="Clear group search"
                    className="pointer-events-auto inline-flex items-center justify-center hover:text-[var(--color-text-primary)]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                ) : undefined
              }
            />

          {query &&
            (searchFailed ? (
              <p role="alert" className="flex items-center gap-3 py-2 text-sm text-[var(--color-tint-error-text)]">
                Groups could not be searched.
                <Button variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
                  Try again
                </Button>
              </p>
            ) : searchResults.length > 0 ? (
              <ul aria-label="Search results" aria-busy={isSearching} className={`${LIST} max-h-56 bg-[var(--color-bg-secondary)]`}>
                {searchResults.map((group) => {
                  const isStaged = pendingGroupAdds.includes(group.dn);
                  const isAssigned =
                    isStaged || (memberOf.includes(group.dn) && !pendingGroupRemoves.includes(group.dn));

                  return (
                    <li key={group.dn} className={ROW}>
                      <GroupName cn={group.cn} dn={group.dn} note={group.description || group.ou} />
                      {isAssigned ? (
                        <span className="shrink-0 text-xs text-[var(--color-text-secondary)]">
                          {isStaged ? 'Staged' : 'Already a member'}
                        </span>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => onAddGroup(group.dn)}
                          leftIcon={<Plus className="h-4 w-4" />}
                          className="shrink-0"
                        >
                          Add
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="flex min-h-11 items-center gap-2 text-sm text-[var(--color-text-secondary)]">
                {isSearching ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Searching…
                  </>
                ) : (
                  `No group matches “${query}”.`
                )}
              </p>
            ))}
        </div>
      )}

      <section aria-labelledby="section-groups-heading">
        <div className="mb-2 flex min-h-8 items-center justify-between gap-3">
          <div>
            <h3 id="section-groups-heading" className="text-sm font-semibold text-[var(--color-text-primary)]">
              {isNew ? 'Groups to join' : 'Current groups'}
            </h3>
            <p role="status" className="text-sm tabular-nums text-[var(--color-text-secondary)] empty:hidden">
              {pending.length > 0 ? `${pending.join(', ')} on save` : null}
            </p>
          </div>
          {!disabled && !isNew && onCloneGroups && (
            <Button
              variant="outline"
              size="sm"
              onClick={onCloneGroups}
              leftIcon={<Copy className="h-4 w-4" />}
              className="shrink-0"
            >
              Clone from user…
            </Button>
          )}
        </div>

        {groups.length > 0 ? (
          <ul className={`${LIST} max-h-80`}>
            {groups.map(({ dn, cn, ou }) => {
              const isAdd = pendingGroupAdds.includes(dn);
              const isRemove = pendingGroupRemoves.includes(dn);
              const isPrimary = cn.toLowerCase() === 'domain users';

              return (
                <li key={dn} className={`${ROW} ${isAdd ? 'row-enter bg-[var(--color-tint-primary-bg)]' : ''}`}>
                  <GroupName
                    cn={cn}
                    dn={dn}
                    isStruck={isRemove}
                    note={isAdd ? 'Staged to add on save' : isRemove ? 'Staged to remove on save' : ou}
                  />
                  {isPrimary && (
                    <span className="shrink-0 text-xs text-[var(--color-text-secondary)]">Primary group</span>
                  )}
                  {!disabled &&
                    (isRemove ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onUndoRemoveGroup(dn)}
                        leftIcon={<Undo className="h-4 w-4" />}
                        className="shrink-0"
                        aria-label={`Undo removing ${cn}`}
                      >
                        Undo
                      </Button>
                    ) : (
                      !isPrimary && (
                        <IconButton
                          variant="ghost"
                          size="sm"
                          onClick={() => onPendingRemoveGroup(dn)}
                          icon={<X className="h-4 w-4" />}
                          className="shrink-0 text-[var(--color-text-secondary)]"
                          title={isAdd ? 'Cancel' : 'Remove'}
                          aria-label={isAdd ? `Cancel adding ${cn}` : `Remove from ${cn}`}
                        />
                      )
                    ))}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-[var(--color-text-secondary)]">
            {disabled ? 'No groups besides the primary group.' : 'No groups besides the primary group. Search above to add one.'}
          </p>
        )}
      </section>
    </div>
  );
}

function GroupName({ cn, dn, note, isStruck }: { cn: string; dn: string; note?: string; isStruck?: boolean }) {
  return (
    <div className="min-w-0 flex-1" title={dn}>
      <div className="flex items-center gap-2">
        <span
          className={`truncate text-sm ${
            isStruck
              ? 'text-[var(--color-text-tertiary)] line-through'
              : 'font-medium text-[var(--color-text-primary)]'
          }`}
        >
          {cn}
        </span>
        {isTierZeroGroup(cn) && <Tier0Badge size="xs" className="shrink-0" />}
      </div>
      {note && <p className="truncate text-xs text-[var(--color-text-secondary)]">{note}</p>}
    </div>
  );
}
