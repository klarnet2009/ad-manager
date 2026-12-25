'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { Button, EmptyState } from '@/components/ui';
import { keyOf, managersOf, openAtFirst, type Chart, type ChartSearch, type Person } from './chart';
import { Card, hasDetail, Line } from './Line';
import type { ChartView } from './useChartView';

interface OrgChartProps {
  chart: Chart;
  /** null without a search. */
  search: ChartSearch | null;
  /** The person in the inspector. */
  openPerson: Person | undefined;
  onOpen: (person: Person) => void;
  view: ChartView;
}

/** What the chart may take: the page without its padding, which is there before the data. */
const roomNow = () => (document.getElementById('main-content')?.clientWidth || 1200) - 64;

/** Drawing thousands of names at once would stop the page. */
const FIRST_ALONE = 120;

/**
 * The reporting lines. A click opens a person, the button under a card opens or
 * closes the team. Up goes to the manager, Down into the team, Left and Right
 * to colleagues; Enter opens the person and Space the team.
 */
export default function OrgChart({ chart, search, openPerson, onOpen, view }: OrgChartProps) {
  const { scroller, content, attach } = view;
  const [openTeams, setOpenTeams] = useState<ReadonlySet<string>>(() => openAtFirst(chart.tops, roomNow()));
  /** Opened and closed by hand during one search. */
  const [byHand, setByHand] = useState<{ search: ChartSearch | null; ids: ReadonlySet<string> } | null>(null);
  const opened = !search ? openTeams : byHand?.search === search ? byHand.ids : search.opened;
  const [active, setActive] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  // Somebody from the address or the inspector may be in a closed team.
  const [revealed, setRevealed] = useState<string | null>(null);
  const openKey = openPerson ? keyOf(openPerson) : null;
  if (openKey !== revealed) {
    setRevealed(openKey);
    if (openPerson) {
      setActive(openKey);
      const above = managersOf(openPerson).map(({ user }) => user.dn);
      if (above.some((dn) => !openTeams.has(dn))) setOpenTeams(new Set([...openTeams, ...above]));
    }
  }

  const cardOf = (key: string) => scroller.current?.querySelector<HTMLElement>(`[data-person="${CSS.escape(key)}"]`);

  useLayoutEffect(attach, [attach]);
  useEffect(() => {
    if (!openKey) return;
    // The inspector has taken its room by then.
    const frame = requestAnimationFrame(() => cardOf(openKey)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }));
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openKey]);

  const reportsOf = useMemo(
    () => (person: Person) => (!search || search.matches.has(keyOf(person)) ? person.reports : person.reports.filter((report) => search.shown.has(keyOf(report)) || isBelowMatch(report, search))),
    [search]
  );
  const tops = search ? chart.tops.filter((person) => search.shown.has(keyOf(person))) : chart.tops;
  const alone = search ? chart.alone.filter((person) => search.matches.has(keyOf(person))) : chart.alone;
  const shownAlone = showAll ? alone : alone.slice(0, FIRST_ALONE);

  const toggle = (person: Person) => {
    const next = new Set(opened);
    if (!next.delete(person.user.dn)) next.add(person.user.dn);
    if (search) setByHand({ search, ids: next });
    else setOpenTeams(next);
  };

  const personOf = (target: EventTarget) => {
    const card = (target as Element).closest<HTMLElement>('[data-person], [data-team]');
    return card ? chart.people.get((card.dataset.person ?? card.dataset.team)!) : undefined;
  };

  const goTo = (person: Person | undefined) => {
    if (!person) return;
    setActive(keyOf(person));
    const card = cardOf(keyOf(person));
    card?.focus({ preventScroll: true });
    card?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    // As in a list: an open inspector follows the keys.
    if (openPerson) onOpen(person);
  };

  const onClick = (e: MouseEvent) => {
    const person = personOf(e.target);
    if (!person) return;
    setActive(keyOf(person));
    if ((e.target as Element).closest('[data-team]')) toggle(person);
    else onOpen(person);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const zoom = tops.length > 0 && { '+': view.zoomIn, '=': view.zoomIn, '-': view.zoomOut, '0': view.fit }[e.key];
    if (zoom) zoom();
    else {
      const person = (e.target as Element).matches('[data-person]') ? personOf(e.target) : undefined;
      if (!person || !walk(e.key, person)) return;
    }
    e.preventDefault();
  };

  const walk = (key: string, person: Person): boolean => {
    const siblings = person.manager ? reportsOf(person.manager) : person.reports.length > 0 ? tops : shownAlone;
    const at = siblings.indexOf(person);
    const isOpen = opened.has(person.user.dn);
    // People without a team stand in rows, so Up and Down go by what is seen.
    const inGrid = siblings.filter((other) => other.reports.length === 0);
    const place = inGrid.indexOf(person);
    const rows = inGrid.map((other) => cardOf(keyOf(other))?.offsetTop);
    const perRow = Math.max(1, rows.filter((top) => top === rows[0]).length);
    switch (key) {
      case 'ArrowRight':
        goTo(siblings[at + 1]);
        return true;
      case 'ArrowLeft':
        goTo(siblings[at - 1]);
        return true;
      case 'ArrowDown':
        if (person.reports.length === 0) goTo(inGrid[place + perRow]);
        else if (isOpen) goTo(reportsOf(person)[0]);
        else toggle(person);
        return true;
      case 'ArrowUp':
        goTo((person.reports.length === 0 && inGrid[place - perRow]) || person.manager || undefined);
        return true;
      case 'Enter':
        onOpen(person);
        return true;
      case ' ':
        if (person.reports.length > 0) toggle(person);
        else onOpen(person);
        return true;
      default:
        return false;
    }
  };

  /** One stop for Tab in the lines and one among the people below them. */
  const stopIn = (keys: (string | undefined)[], inside: (key: string) => boolean) => (active && inside(active) ? active : keys[0]);
  const isVisible = (key: string) => {
    const person = chart.people.get(key);
    return !!person && managersOf(person).every(({ user }) => opened.has(user.dn)) && (!search || search.shown.has(key) || isBelowMatch(person, search));
  };
  const lineStop = stopIn([tops[0] && keyOf(tops[0])], (key) => isVisible(key) && !chart.alone.some((person) => keyOf(person) === key));
  const aloneStop = stopIn([shownAlone[0] && keyOf(shownAlone[0])], (key) => shownAlone.some((person) => keyOf(person) === key));

  const shared = { opened, reportsOf, openKey, stop: lineStop, search };

  return (
    <div
      ref={scroller}
      {...view.canvas}
      onClick={onClick}
      onKeyDown={onKeyDown}
      className="@container/canvas relative min-h-0 flex-1 cursor-grab select-none overflow-auto overscroll-contain bg-[color-mix(in_oklab,var(--color-bg-secondary)_50%,var(--color-bg-primary))] active:cursor-grabbing max-md:pb-20"
    >
      {tops.length > 0 && (
        // `zoom`, unlike a transform, keeps the scroll area in step with the chart.
        <div ref={content} style={{ zoom: view.zoom }} className="flex w-max min-w-full">
          <div role="tree" aria-label="Reporting lines" className="mx-auto flex items-start gap-10 p-8">
            {tops.map((person, index) => (
              <Line key={person.user.dn} person={person} level={1} position={index + 1} siblings={tops.length} {...shared} />
            ))}
          </div>
        </div>
      )}
      {tops.length === 0 && !search && (
        <EmptyState
          className="pt-12 pb-6"
          title="No reporting lines yet"
          description="They come from the Manager field of each user. Open a user to set it."
        />
      )}
      {alone.length > 0 && (
        <section aria-labelledby="org-chart-alone" className="sticky start-0 w-[100cqw] px-[var(--page-x)] pt-4 pb-8">
          <h2 id="org-chart-alone" className="pb-2 text-xs font-medium text-[var(--color-text-tertiary)]">
            Without a reporting line in this chart <span className="ms-1 font-normal tabular-nums">{alone.length.toLocaleString('en')}</span>
          </h2>
          <ul className="grid cursor-default grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] rounded-[var(--radius-xl)] bg-[var(--color-bg-primary)] p-1 shadow-[var(--shadow-ring)]">
            {shownAlone.map((person) => (
              <li key={person.user.dn} className="min-w-0">
                <Card person={person} isOpen={keyOf(person) === openKey} isStop={keyOf(person) === aloneStop} isTall={shownAlone.some(hasDetail)} role="button" />
              </li>
            ))}
          </ul>
          {alone.length > shownAlone.length && (
            <div className="flex justify-center pt-3">
              <Button variant="outline" size="sm" onClick={() => setShowAll(true)}>
                Show all {alone.length.toLocaleString('en')}
              </Button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

const isBelowMatch = (person: Person, search: ChartSearch) => managersOf(person).some((above) => search.matches.has(keyOf(above)));
