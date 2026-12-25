import type { UserRow } from '@/lib/types/dto';

export interface Person {
  user: UserRow;
  manager: Person | null;
  /** Following the managers from here leads back here: a mistake in AD. */
  inLoop?: boolean;
  /** The manager that the chart leaves out, because the line would close a loop. */
  leftOutManager?: Person;
  /** The other end of such lines. Not in `reports`, which the chart walks down to its end. */
  leftOutReports?: Person[];
  /** Sorted: people with a team of their own first, then the others, both by name. */
  reports: Person[];
}

export interface Chart {
  /** People at the top of a reporting line. */
  tops: Person[];
  /** Neither a manager nor reports among the accounts that were loaded. */
  alone: Person[];
  /** By DN in lower case. */
  people: Map<string, Person>;
}

/** The key of a person in `people` and on the page. */
export const keyOf = (person: Person) => person.user.dn.toLowerCase();
const hasTeam = (person: Person) => person.reports.length > 0;
const byTeamAndName = (a: Person, b: Person) => Number(hasTeam(b)) - Number(hasTeam(a)) || a.user.name.localeCompare(b.user.name);

/** Who reports to whom, from the manager of each account. A link that would close a loop is left out and noted, so nobody in the loop disappears. */
export function buildChart(users: UserRow[]): Chart {
  const people = new Map<string, Person>(users.map((user) => [user.dn.toLowerCase(), { user, manager: null, reports: [] }]));
  for (const person of people.values()) {
    const manager = people.get(person.user.manager.toLowerCase()) ?? null;
    let above = manager;
    while (above && above !== person) above = above.manager;
    if (!manager) continue;
    if (above) {
      person.leftOutManager = manager;
      (manager.leftOutReports ??= []).push(person);
      person.inLoop = true;
      for (let one: Person | null = manager; one && one !== person; one = one.manager) one.inLoop = true;
      continue;
    }
    person.manager = manager;
    manager.reports.push(person);
  }
  for (const person of people.values()) person.reports.sort(byTeamAndName);
  const roots = [...people.values()].filter((person) => !person.manager).sort(byTeamAndName);
  return { tops: roots.filter(hasTeam), alone: roots.filter((person) => !hasTeam(person)), people };
}

export function managersOf(person: Person): Person[] {
  return person.manager ? [person.manager, ...managersOf(person.manager)] : [];
}

/** Sizes in the chart at 100%, in px. */
export const CARD_WIDTH = 208;
export const NAME_WIDTH = 200;
export const BRANCH_GAP = 24;
/** People without a team stand in one box, up to eight below each other before it gets wider. */
export const columnsFor = (count: number) => Math.min(4, Math.ceil(count / 8));

/** The room that a manager and the open teams below take from side to side. */
export function widthOf(person: Person, open: ReadonlySet<string>): number {
  if (!open.has(person.user.dn)) return CARD_WIDTH;
  const teams = person.reports.filter(hasTeam);
  const others = person.reports.length - teams.length;
  const branches = teams.map((team) => widthOf(team, open) + BRANCH_GAP);
  if (others > 0) branches.push(columnsFor(others) * NAME_WIDTH + 8 + BRANCH_GAP);
  return Math.max(CARD_WIDTH, branches.reduce((sum, width) => sum + width, 0));
}

/**
 * Teams that are open at first: level by level, as long as the chart fits into
 * `room` px side by side, so that the names can be read without zooming. The
 * first team is always open.
 */
export function openAtFirst(tops: Person[], room: number): Set<string> {
  const open = new Set<string>();
  const total = () => tops.reduce((sum, person) => sum + widthOf(person, open) + BRANCH_GAP, 0);
  let level = tops;
  while (level.length > 0) {
    const next: Person[] = [];
    for (const person of level) {
      if (!hasTeam(person)) continue;
      open.add(person.user.dn);
      if (open.size === 1 || total() <= room) next.push(...person.reports);
      else open.delete(person.user.dn);
    }
    level = next;
  }
  return open;
}

export interface ChartSearch {
  /** Lower-case DNs. */
  matches: Set<string>;
  /** The matches and everybody above them. */
  shown: Set<string>;
  /** Teams on the way to a match. */
  opened: Set<string>;
}

export function searchChart({ people }: Chart, text: string): ChartSearch {
  const term = text.toLowerCase();
  const result: ChartSearch = { matches: new Set(), shown: new Set(), opened: new Set() };
  for (const [key, person] of people) {
    const { name, samAccountName, title, department } = person.user;
    if (![name, samAccountName, title, department].some((value) => value.toLowerCase().includes(term))) continue;
    result.matches.add(key);
    result.shown.add(key);
    for (const { user } of managersOf(person)) {
      result.shown.add(user.dn.toLowerCase());
      result.opened.add(user.dn);
    }
  }
  return result;
}
