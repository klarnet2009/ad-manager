'use client';

import { useState, type KeyboardEvent } from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { Check } from 'lucide-react';
import { Button, FilterButton } from '@/components/ui';
import { FIELD, FIELD_EDGE, FIELD_ERROR } from '@/components/ui/classes';
import { focusOnOpen } from '@/components/ui/useAnchoredPopover';
import type { ListParams } from '@/hooks/useListParams';
import { useDirectorySearch } from '@/lib/query';
import type { AuditEvent } from '@/lib/types/dto';
import { rdnValue } from '@/lib/utils/dn-helpers';
import { isPerson, splitPerson } from './audit-text';
import ChoicePanel, { type Choice } from './ChoicePanel';
import {
  FILTERS,
  NOBODY,
  OBJECTS,
  RESULTS,
  SEVERITIES,
  actionChoice,
  actionGroups,
  actorLabel,
  chosenDays,
  isDefaultPeriod,
  periodChoices,
  periodLabel,
  type AuditFilters as Filters,
} from './filters';

interface Props {
  list: ListParams<typeof FILTERS>;
  /** The loaded events, for the people in them. */
  events: AuditEvent[];
  retentionDays?: number;
}

const has = (text: string, part: string) => text.toLowerCase().includes(part.trim().toLowerCase());

/** The filters above the audit log. The server applies all of them. */
export default function AuditFilters({ list, events, retentionDays }: Props) {
  const { filters, setFilter } = list;
  const setPeriod = (period: Pick<Filters, 'range' | 'from' | 'to'>) => {
    for (const key of ['range', 'from', 'to'] as const) setFilter(key, period[key]);
  };
  const isDefault = isDefaultPeriod(filters);
  // Every sign-in is about a person.
  const types = filters.view === 'sign-ins' ? [] : OBJECTS;
  const label = periodLabel(filters, retentionDays);

  return (
    <>
      <FilterButton
        label={isDefault ? label : 'Period'}
        valueLabel={isDefault ? undefined : label}
        onClear={() => setPeriod({})}
      >
        {(close) => (
          <PeriodPanel
            filters={filters}
            retentionDays={retentionDays}
            onChange={(period) => {
              setPeriod(period);
              close();
            }}
          />
        )}
      </FilterButton>
      <FilterButton label="Action" valueLabel={actionChoice(filters.action)?.label} onClear={() => setFilter('action', undefined)}>
        {(close) => (
          <ActionPanel
            filters={filters}
            onSelect={(value) => {
              setFilter('action', value);
              close();
            }}
          />
        )}
      </FilterButton>
      <FilterButton label="Actor" valueLabel={filters.actor && actorLabel(filters.actor)} onClear={() => setFilter('actor', undefined)}>
        {(close) => (
          <ActorPanel
            value={filters.actor}
            events={events}
            onSelect={(value) => {
              setFilter('actor', value);
              close();
            }}
          />
        )}
      </FilterButton>
      <FilterButton
        label="Object"
        valueLabel={filters.dn ? rdnValue(filters.dn) || filters.dn : types.find(({ value }) => value === filters.object)?.label}
        onClear={() => {
          setFilter('dn', undefined);
          setFilter('object', undefined);
        }}
      >
        {(close) => (
          <ObjectPanel
            types={types}
            value={filters.dn ?? filters.object}
            onSelect={(value) => {
              const type = OBJECTS.find((option) => option.value === value)?.value;
              setFilter('object', type);
              setFilter('dn', type ? undefined : value);
              close();
            }}
          />
        )}
      </FilterButton>
      <FilterButton label="Severity" options={SEVERITIES} value={filters.severity} onChange={(value) => setFilter('severity', value)} />
      <FilterButton label="Result" options={RESULTS} value={filters.result} onChange={(value) => setFilter('result', value)} />
    </>
  );
}

function ActionPanel({ filters, onSelect }: { filters: Filters; onSelect: (value: string) => void }) {
  const [search, setSearch] = useState('');
  const groups = actionGroups(filters.view).map(({ label, options }) => ({ label, options: options.filter((option) => has(option.label, search)) }));
  return (
    <ChoicePanel
      label="Actions"
      placeholder="Find an action"
      search={search}
      onSearch={setSearch}
      groups={groups}
      value={actionChoice(filters.action)?.value}
      onSelect={onSelect}
      note={groups.every(({ options }) => options.length === 0) && 'No action has this name.'}
    />
  );
}

/** The people of the loaded events, or any text: a deleted account cannot be found in the directory. */
function ActorPanel({ value, events, onSelect }: { value?: string; events: AuditEvent[]; onSelect: (value: string) => void }) {
  const [search, setSearch] = useState('');
  const text = search.trim();
  const people = [...new Set(events.map((event) => event.performedBy).filter(isPerson))]
    .sort((a, b) => a.localeCompare(b))
    .map((person) => {
      const { logonName, name } = splitPerson(person);
      return { value: person, label: name, detail: name === logonName ? undefined : logonName };
    });
  return (
    <ChoicePanel
      label="Actors"
      placeholder="Name or username"
      search={search}
      onSearch={setSearch}
      groups={[
        { label: 'In the loaded events', options: people.filter((person) => has(person.value, text)) },
        { label: 'Nobody known', options: NOBODY.filter((nobody) => has(nobody.label, text)) },
        ...(text ? [{ label: 'In the whole log', options: [{ value: text.slice(0, 100), label: `Name contains “${text}”` }] }] : []),
      ]}
      value={value}
      onSelect={onSelect}
    />
  );
}

const KIND = { user: 'User', group: 'Group', computer: 'Computer' };

function ObjectPanel({ types, value, onSelect }: { types: readonly Choice[]; value?: string; onSelect: (value: string) => void }) {
  const [search, setSearch] = useState('');
  const found = useDirectorySearch(search);
  const hits = found.hits.map((hit) => ({ value: hit.id, label: hit.name, detail: KIND[hit.kind] }));
  return (
    <ChoicePanel
      label="Objects"
      placeholder="Find a user, group or computer"
      search={search}
      onSearch={setSearch}
      groups={found.isIdle ? [{ label: 'All events about', options: types }] : [{ options: hits }]}
      value={value}
      onSelect={(chosen) => {
        // The hits may still answer the former text.
        if (!found.isSearching) onSelect(chosen);
      }}
      note={
        found.error
          ? `The directory could not be searched: ${found.error.message}`
          : found.isIdle
            ? types.length === 0 && 'Type at least two letters of a name.'
            : hits.length === 0 && (found.isSearching ? 'Searching…' : 'Nothing found. For a deleted object, use the search of the log.')
      }
    />
  );
}

const DATE_FIELD = twMerge(FIELD, FIELD_EDGE, 'h-8 min-w-0 px-2 text-sm sm:text-sm pointer-coarse:h-11');
/** The value of a date field, in the time zone of the browser. */
const isoDay = (date: Date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-');

function PeriodPanel({
  filters,
  retentionDays,
  onChange,
}: {
  filters: Filters;
  retentionDays?: number;
  onChange: (period: Pick<Filters, 'range' | 'from' | 'to'>) => void;
}) {
  const chosen = chosenDays(filters);
  const [from, setFrom] = useState(chosen ? (filters.from ?? '') : '');
  const [to, setTo] = useState(chosen ? (filters.to ?? '') : '');
  const [today] = useState(() => new Date());
  const oldest = retentionDays && isoDay(new Date(today.getTime() - retentionDays * 86_400_000));
  const isWrong = !!from && !!to && from > to;
  const current = chosen ? null : periodLabel(filters, retentionDays);

  const onArrow = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowDown: 'nextElementSibling', ArrowUp: 'previousElementSibling' } as const;
    const next = e.key in step && (e.target as Element)[step[e.key as keyof typeof step]];
    if (!next) return;
    e.preventDefault();
    (next as HTMLElement).focus();
  };

  return (
    <div className="w-72 max-w-[calc(100vw-2rem)]">
      <div role="group" aria-label="Period" onKeyDown={onArrow} className="p-1">
        {periodChoices(retentionDays).map(({ value, days, label }) => (
          <button
            key={days}
            ref={label === current ? focusOnOpen : undefined}
            type="button"
            aria-pressed={label === current}
            onClick={() => onChange({ range: value })}
            className="flex h-8 w-full items-center justify-between gap-3 rounded-[var(--radius-sm)] px-2 text-start hover:bg-[var(--color-press)] pointer-coarse:h-11"
          >
            {label}
            {label === current && <Check className="size-4 shrink-0 text-[var(--color-accent)]" aria-hidden="true" />}
          </button>
        ))}
      </div>
      <form
        className="border-t border-[var(--color-border-primary)] p-3"
        onSubmit={(e) => {
          e.preventDefault();
          if ((from || to) && !isWrong) onChange({ from, to });
        }}
      >
        <div className="grid grid-cols-2 gap-2">
          <label className="min-w-0 text-xs text-[var(--color-text-secondary)]">
            From
            <input type="date" value={from} min={oldest} max={isoDay(today)} onChange={(e) => setFrom(e.target.value)} className={clsx(DATE_FIELD, 'mt-1')} />
          </label>
          <label className="min-w-0 text-xs text-[var(--color-text-secondary)]">
            To
            <input
              type="date"
              value={to}
              min={oldest}
              max={isoDay(today)}
              aria-invalid={isWrong || undefined}
              onChange={(e) => setTo(e.target.value)}
              className={clsx(DATE_FIELD, 'mt-1')}
            />
          </label>
        </div>
        {isWrong && (
          <p role="alert" className={FIELD_ERROR}>
            The first day is after the last one.
          </p>
        )}
        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="text-xs text-[var(--color-text-tertiary)]">{retentionDays && `The log keeps ${retentionDays} days.`}</span>
          <Button type="submit" variant="outline" size="sm" disabled={(!from && !to) || isWrong}>
            Show these days
          </Button>
        </div>
      </form>
    </div>
  );
}
