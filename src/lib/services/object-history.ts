/**
 * The names of one object over time. An event keeps the DN that the object had
 * then, so its history and its page now are found by following the moves and
 * renames that this app has recorded, also those of the OUs above it.
 */

import { parentDn, rdnOf } from '../utils/dn-helpers';
import { parseDn } from '../utils/dn-scope';

/** A recorded change that began or ended the use of a DN. */
export interface DnStep {
  id: number;
  at: string;
  /** Not set when the object was created. */
  from?: string;
  /** Not set when the object was deleted. */
  to?: string;
}

/** One DN of the object, and the time in which it was the DN of this object and not of another one. */
export interface DnPeriod {
  dn: string;
  since?: string;
  until?: string;
}

/** Keys of a DN and of everything above it, leaf first. Every spelling of a DN has the same key. */
function keysOf(dn: string): string[] {
  const names = parseDn(dn)?.map(({ type, name }) => JSON.stringify([type, name]));
  return names ? names.map((_, i) => names.slice(i).join()) : [dn.toLowerCase()];
}
export const dnKey = (dn: string): string => keysOf(dn)[0];

const isSame = (dn: string, other: string | undefined): boolean => !!other && dnKey(dn) === dnKey(other);

/** `dn` after `from` became `to`, when it is that object or lies below it; else null. */
function follow(dn: string, from: string | undefined, to: string | undefined): string | null {
  if (!from || !to) return null;
  const above = keysOf(dn).indexOf(dnKey(from));
  if (above < 0) return null;
  const names: string[] = [];
  let rest = dn;
  for (let i = 0; i < above; i++) {
    names.push(rdnOf(rest));
    rest = parentDn(rest);
  }
  return [...names, to].join(',');
}

export class DnTimeline {
  /** The steps that name a DN, by its key. */
  private readonly byKey = new Map<string, number[]>();
  private readonly steps: DnStep[] = [];

  /** `steps`: oldest first. */
  constructor(steps: DnStep[]) {
    this.add(steps);
  }

  /** Add later steps, oldest first. Returns false and adds nothing when one is older than a step already here. */
  add(steps: DnStep[]): boolean {
    const last = this.steps.at(-1);
    if (last && steps.length > 0 && steps[0].at < last.at) return false;
    for (const step of steps) {
      const index = this.steps.push(step) - 1;
      for (const dn of [step.from, step.to]) {
        if (!dn) continue;
        const key = dnKey(dn);
        const known = this.byKey.get(key);
        if (known) known.push(index);
        else this.byKey.set(key, [index]);
      }
    }
    return true;
  }

  /** The steps that name this DN or an OU above it, oldest first. */
  private touching(dn: string): number[] {
    return [...new Set(keysOf(dn).flatMap((key) => this.byKey.get(key) ?? []))].sort((a, b) => a - b);
  }

  /** Where an object is that had `dn` just before step `start`, with every DN on the way. `end` is null when it was deleted. */
  private forward(dn: string, start: number): { periods: DnPeriod[]; end: string | null } {
    const periods: DnPeriod[] = [];
    let current: DnPeriod = { dn };
    let candidates = this.touching(dn).filter((index) => index >= start);
    while (candidates.length > 0) {
      const index = candidates.shift()!;
      const step = this.steps[index];
      const next = follow(current.dn, step.from, step.to);
      if (next) {
        current.until = step.at;
        current = { dn: next, since: step.at };
        periods.push(current);
        candidates = this.touching(next).filter((other) => other > index);
      } else if (isSame(current.dn, step.from) || isSame(current.dn, step.to)) {
        // Deleted here, or unnoticed before: now another object has this DN.
        current.until = step.at;
        return { periods, end: null };
      }
    }
    return { periods, end: current.dn };
  }

  /** The DNs that the object had before step `end`, when it had `dn` then. */
  private backward(dn: string, end: number): DnPeriod[] {
    const periods: DnPeriod[] = [];
    let current: DnPeriod = { dn };
    let candidates = this.touching(dn).filter((index) => index < end);
    while (candidates.length > 0) {
      const index = candidates.pop()!;
      const step = this.steps[index];
      const previous = follow(current.dn, step.to, step.from);
      if (previous) {
        current.since = step.at;
        current = { dn: previous, until: step.at };
        periods.push(current);
        candidates = this.touching(previous).filter((other) => other < index);
      } else if (isSame(current.dn, step.to) || isSame(current.dn, step.from) || follow(current.dn, step.from, step.to)) {
        // Created here, or the DN belonged to an object that left it here.
        current.since = step.at;
        break;
      }
    }
    return periods;
  }

  /**
   * All DNs of the object that has `dn` now, or that had it last. The DN itself
   * comes first and without limits, so that nothing recorded under it is hidden.
   */
  history(dn: string): DnPeriod[] {
    const leaves = ({ from, to }: DnStep) => !!follow(dn, from, to) || (!to && isSame(dn, from));
    const enters = ({ from, to }: DnStep) => !!follow(dn, to, from) || (!from && isSame(dn, to));
    const last = this.touching(dn).findLast((index) => leaves(this.steps[index]) || enters(this.steps[index]));
    if (last === undefined) return [{ dn }];
    return leaves(this.steps[last])
      ? [{ dn }, ...this.backward(dn, last), ...this.forward(dn, last).periods]
      : [{ dn }, ...this.backward(dn, last + 1)];
  }

  /** The DN now of an object that had `dn` right after the event with this time and number. Null when it was deleted since. */
  currentDn(dn: string, event: { timestamp: string; id: string }): string | null {
    const start = this.touching(dn).find((index) => {
      const { at, id } = this.steps[index];
      return at > event.timestamp || (at === event.timestamp && id > Number(event.id));
    });
    return start === undefined ? dn : this.forward(dn, start).end;
  }
}
