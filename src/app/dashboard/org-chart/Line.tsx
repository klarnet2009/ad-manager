import type { HTMLAttributes, ReactNode } from 'react';
import { clsx } from 'clsx';
import { ChevronDown } from 'lucide-react';
import { BRANCH_GAP, CARD_WIDTH, columnsFor, keyOf, NAME_WIDTH, type ChartSearch, type Person } from './chart';

interface LineProps {
  person: Person;
  level: number;
  position: number;
  siblings: number;
  opened: ReadonlySet<string>;
  reportsOf: (person: Person) => Person[];
  openKey: string | null;
  stop: string | undefined;
  search: ChartSearch | null;
}

const LINE = 'bg-[var(--color-border-secondary)]';

/** A manager with the team below: people with a team of their own side by side, the others together in one box. */
export function Line(props: LineProps) {
  const { person, level, position, siblings, opened, reportsOf, openKey, stop, search } = props;
  const reports = reportsOf(person);
  const isOpen = opened.has(person.user.dn) && reports.length > 0;
  const teams = reports.filter((report) => report.reports.length > 0);
  const others = reports.filter((report) => report.reports.length === 0);
  const branches = teams.length + (others.length > 0 ? 1 : 0);
  const { name } = person.user;
  const item = (one: Person, index: number, count: number, depth: number) => ({
    role: 'treeitem',
    'aria-level': depth,
    'aria-posinset': index,
    'aria-setsize': count,
    'aria-selected': keyOf(one) === openKey,
  });

  const branch = (index: number, content: ReactNode) => (
    <div key={index} style={{ paddingInline: BRANCH_GAP / 2 }} className="relative flex flex-col items-center">
      {/* Every branch draws its half of the line, so that it ends at the outer ones. */}
      {branches > 1 && (
        <span
          aria-hidden="true"
          className={clsx('absolute top-0 h-px', LINE, index === 0 ? 'start-1/2 end-0' : index === branches - 1 ? 'start-0 end-1/2' : 'inset-x-0')}
        />
      )}
      <span aria-hidden="true" className={clsx('h-5 w-px', LINE)} />
      {content}
    </div>
  );

  return (
    <div className="flex flex-col items-center">
      <div style={{ width: CARD_WIDTH }} className="cursor-default rounded-[var(--radius-lg)] bg-[var(--color-bg-primary)] p-1 shadow-[var(--shadow-ring)]">
        <Card
          person={person}
          isOpen={keyOf(person) === openKey}
          isStop={keyOf(person) === stop}
          isQuiet={!!search && !search.matches.has(keyOf(person))}
          aria-expanded={isOpen}
          {...item(person, position, siblings, level)}
        />
      </div>
      <span aria-hidden="true" className={clsx('h-2 w-px', LINE)} />
      <button
        type="button"
        data-team={keyOf(person)}
        tabIndex={-1}
        aria-label={`${isOpen ? 'Close' : 'Open'} the team of ${name}, ${person.reports.length}`}
        className="flex h-5 min-h-0 cursor-default items-center gap-0.5 rounded-full bg-[var(--color-bg-primary)] ps-2 pe-1.5 text-xs text-[var(--color-text-secondary)] tabular-nums shadow-[var(--shadow-ring)] hover:text-[var(--color-text-primary)] active:bg-[var(--color-press)] pointer-coarse:h-9 pointer-coarse:px-3"
      >
        {person.reports.length}
        <ChevronDown className={clsx('size-3', !isOpen && '-rotate-90')} aria-hidden="true" />
      </button>
      {isOpen && (
        <>
          <span aria-hidden="true" className={clsx('h-3 w-px', LINE)} />
          <div className="flex items-start">
            {teams.map((team, index) => branch(index, <Line {...props} person={team} level={level + 1} position={index + 1} siblings={reports.length} />))}
            {others.length > 0 &&
              branch(
                teams.length,
                <div
                  style={{ gridTemplateColumns: `repeat(${columnsFor(others.length)}, ${NAME_WIDTH}px)` }}
                  className="grid cursor-default rounded-[var(--radius-lg)] bg-[var(--color-bg-primary)] p-1 shadow-[var(--shadow-ring)]"
                >
                  {others.map((one, index) => (
                    <Card
                      key={one.user.dn}
                      person={one}
                      isOpen={keyOf(one) === openKey}
                      isStop={keyOf(one) === stop}
                      isTall={others.some(hasDetail)}
                      {...item(one, teams.length + index + 1, reports.length, level + 1)}
                    />
                  ))}
                </div>
              )}
          </div>
        </>
      )}
    </div>
  );
}

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  person: Person;
  isOpen: boolean;
  isStop: boolean;
  /** On the way to a match, but no match. */
  isQuiet?: boolean;
  /** Somebody in the same grid has a second line: all names of a row then stand at one height. */
  isTall?: boolean;
}

const detailOf = ({ user }: Person) => user.title || user.department;
export const hasDetail = (person: Person) => !!detailOf(person);

export function Card({ person, isOpen, isStop, isQuiet, isTall, ...props }: CardProps) {
  const { user } = person;
  const detail = detailOf(person);
  return (
    <div
      {...props}
      data-person={user.dn.toLowerCase()}
      tabIndex={isStop ? 0 : -1}
      aria-label={[user.name, detail].filter(Boolean).join(', ')}
      title={[user.name, user.title, user.department].filter(Boolean).join('\n')}
      className={clsx(
        'flex min-w-0 scroll-m-6 flex-col rounded-[var(--radius-sm)] px-2.5 text-start text-sm leading-4.5 select-none -outline-offset-2 pointer-coarse:h-11',
        detail || isTall ? 'h-11' : 'h-9',
        !detail && isTall ? 'pt-[5px]' : 'justify-center',
        isOpen ? 'bg-[var(--color-accent-tint)]' : 'hover:bg-[var(--color-bg-hover)] active:bg-[var(--color-press)]'
      )}
    >
      <span className={clsx('truncate', isQuiet ? 'text-[var(--color-text-secondary)]' : 'font-medium')}>{user.name}</span>
      {detail && <span className="truncate text-xs text-[var(--color-text-secondary)]">{detail}</span>}
    </div>
  );
}
