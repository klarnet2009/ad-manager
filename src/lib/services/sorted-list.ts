/**
 * One page of a sorted directory list. The pages of one list are separate
 * requests, so all of them must come from the same order: a row that stands on
 * page 2 in one order and on page 1 in the other is in no answer at all.
 * The directory therefore sorts in both ways to read, the paused search and the
 * full read. Only a directory that refuses to sort gets an order made here, and
 * then for every page. A change in the directory can still move rows between two
 * requests, so each page carries marks that tell whether it follows the last one.
 */

import { createHash } from 'node:crypto';
import { ServerSideSortingRequestControl } from 'ldapts';
import { fetchProgressive, getCachedList, withLdap } from '../ldap';
import { classifyLdapError } from '../ldap/errors';
import { extractEntryData } from '../ldap/utils';
import { LDAPSearchLimits, PaginationDefaults } from '../config';
import type { PaginatedResponse } from '../types';

export interface SortedListQuery<T> {
  /** Names the list in the caches, with everything that `keep` depends on. */
  key: string;
  searchBase: string;
  filter: string;
  attributes: string[];
  parse: (entry: Record<string, any>) => T;
  /** Leaves out what the filter cannot express. */
  keep?: (row: T) => boolean;
  /** The list says how something is now: its first page is not older than this, and full reads are not cached. */
  maxAgeMs?: number;
  /** The attribute by which the directory can sort. Without it the order is made here. */
  sortAttribute?: string;
  sortOrder: 'asc' | 'desc';
  /** The ascending order, for what is sorted here. */
  compare: (a: T, b: T) => number;
  /** Gives the name by which rows without `sortAttribute` stand among the others, not at the end as the directory leaves them. */
  placeEmpty?: (row: T) => string;
  page?: number;
  pageSize?: number;
}

/** The first rows of the list, and whether these are all. */
interface Prefix<T> {
  items: T[];
  done: boolean;
  limited?: boolean;
}

const collator = new Intl.Collator('en');

/**
 * Ascending by a value, like the directory does it: a missing one counts as the
 * largest (RFC 2891). The name and the DN decide between equal values.
 */
export function compareBy<T extends { dn: string }>(valueOf: (row: T) => unknown, nameOf: (row: T) => string): (a: T, b: T) => number {
  const isMissing = (value: unknown) => value === undefined || value === null || value === '';
  return (a, b) => {
    const [x, y] = [valueOf(a), valueOf(b)].map((value) => (value instanceof Date ? value.getTime() : value));
    if (isMissing(x) !== isMissing(y)) return isMissing(x) ? 1 : -1;
    const order = typeof x === 'number' && typeof y === 'number' ? x - y : collator.compare(String(x ?? ''), String(y ?? ''));
    return order || collator.compare(nameOf(a), nameOf(b)) || collator.compare(a.dn, b.dn);
  };
}

const inOrder = <T>({ sortOrder, compare }: SortedListQuery<T>) =>
  (a: T, b: T) => (sortOrder === 'desc' ? compare(b, a) : compare(a, b));

/** Everything that matches, up to the limit of the server; in the order of the directory when `sortAttribute` is given. */
async function readAll<T>(query: SortedListQuery<T>, filter: string, sortAttribute?: string): Promise<Prefix<T>> {
  const { searchBase, attributes, parse, keep, maxAgeMs, sortOrder } = query;
  const load = () =>
    withLdap(async (client) => {
      const { searchEntries } = await client.search(
        searchBase,
        {
          filter,
          scope: 'sub',
          attributes,
          paged: { pageSize: LDAPSearchLimits.serverPageSize },
          sizeLimit: LDAPSearchLimits.maxResults,
        },
        sortAttribute
          ? new ServerSideSortingRequestControl({
              critical: true,
              value: { attributeType: sortAttribute, orderingRule: '', reverseOrder: sortOrder === 'desc' },
            })
          : undefined,
      );
      // Not every server applies the size limit to a search with pages.
      return searchEntries.slice(0, LDAPSearchLimits.maxResults).map((entry) => parse(extractEntryData(entry)));
    }, { idempotent: true });
  const order = sortAttribute ? `${sortAttribute}|${sortOrder}` : '';
  const rows = maxAgeMs === undefined
    ? await getCachedList(`${query.key}|${searchBase}|${filter}|${order}`, load)
    : await load();
  return { items: keep ? rows.filter(keep) : rows, done: true, limited: rows.length >= LDAPSearchLimits.maxResults };
}

/** The directory answered that it will not do it. A lost connection is no refusal. */
const isRefusal = (error: unknown): boolean =>
  typeof (error as { code?: unknown } | null)?.code === 'number' && classifyLdapError(error) === 'data';

/** At least `needed` rows in the order of the directory, or null when it refuses to sort. */
async function readSorted<T>(query: SortedListQuery<T>, filter: string, sortAttribute: string, needed: number): Promise<Prefix<T> | null> {
  const { key, searchBase, attributes, parse, keep, maxAgeMs, sortOrder, page = 1 } = query;
  try {
    return await fetchProgressive<T>(`${key}|${searchBase}|${filter}|${sortAttribute}|${sortOrder}`, needed, {
      searchBase,
      filter,
      attributes,
      sortAttribute,
      sortDescending: sortOrder === 'desc',
      parse: (entry) => parse(extractEntryData(entry)),
      keep,
      ...(maxAgeMs !== undefined && page <= 1 && { maxAgeMs }),
    });
  } catch (error) {
    console.log(`[LDAP] Paused search for "${key}" unavailable (${error instanceof Error ? error.message : error}), reading the whole list`);
    if (isRefusal(error)) return null;
  }
  try {
    return await readAll(query, filter, sortAttribute);
  } catch (error) {
    // Anything else fails the request: another order for this one page would lose rows.
    if (!isRefusal(error)) throw error;
    return null;
  }
}

/**
 * Whether the directory puts names with marked letters after Z, as Samba does,
 * or beside the plain letter. Undefined until a list has shown it. All pages
 * need the same answer, so it is kept: only the first list that shows it can
 * change its order, and is then read again.
 */
let marksAfterZ: boolean | undefined;

const ASCII_LETTER = /^[a-z]/i;
const MARKED_LETTER = /^[a-z]\p{M}/iu;

/** Learns `marksAfterZ` from the names of rows that the directory has sorted. */
function learnOrder(names: string[], isDescending: boolean): void {
  for (let i = 1; i < names.length; i++) {
    const [first, second] = isDescending ? [names[i], names[i - 1]] : [names[i - 1], names[i]];
    const [isFirstMarked, isSecondMarked] = [first, second].map((name) => MARKED_LETTER.test(name.normalize('NFD')));
    if (isFirstMarked === isSecondMarked || ![first, second].some((name) => ASCII_LETTER.test(name))) continue;
    // Plain before marked fits both orders, unless the alphabet has them the other way round.
    if (isFirstMarked) marksAfterZ = false;
    else if (collator.compare(first, second) > 0) marksAfterZ = true;
    else continue;
    return;
  }
}

const byCharacter = (a: string, b: string): number => {
  const [x, y] = [a.toUpperCase(), b.toUpperCase()];
  return x < y ? -1 : x > y ? 1 : 0;
};

/**
 * Put rows without a sort value among the others. Each stands before the first
 * row that comes after it, so its place does not depend on how much was read.
 */
function mergeEmpty<T>(sorted: Prefix<T>, empty: Prefix<T>, query: SortedListQuery<T>, nameOf: (row: T) => string): Prefix<T> {
  learnOrder(sorted.items.map(nameOf), query.sortOrder === 'desc');
  const compare = inOrder({
    ...query,
    compare: (a, b) => (marksAfterZ ? byCharacter(nameOf(a), nameOf(b)) : 0) || query.compare(a, b),
  });
  const waiting = [...empty.items].sort(compare);
  const items: T[] = [];
  let next = 0;
  for (const row of sorted.items) {
    while (next < waiting.length && compare(waiting[next], row) < 0) items.push(waiting[next++]);
    items.push(row);
  }
  if (sorted.done && !sorted.limited) items.push(...waiting.slice(next));
  const max = LDAPSearchLimits.maxResults;
  return {
    items: items.slice(0, max),
    done: sorted.done || items.length >= max,
    limited: sorted.limited || empty.limited || items.length > max || (!sorted.done && items.length === max),
  };
}

async function readPrefix<T>(query: SortedListQuery<T>, needed: number): Promise<Prefix<T>> {
  const { filter, sortAttribute, placeEmpty } = query;
  if (sortAttribute) {
    const [sorted, empty] = await Promise.all([
      readSorted(query, placeEmpty ? `(&${filter}(${sortAttribute}=*))` : filter, sortAttribute, needed),
      placeEmpty ? readAll(query, `(&${filter}(!(${sortAttribute}=*)))`) : null,
    ]);
    if (sorted) return empty ? mergeEmpty(sorted, empty, query, placeEmpty!) : sorted;
  }
  const all = await readAll(query, filter);
  // A copy, because the cached array is shared across requests.
  return { ...all, items: [...all.items].sort(inOrder(query)) };
}

/** Two reads give the same mark only when they have the same objects in the same order. */
const markOf = (rows: { dn: string }[]): string =>
  createHash('sha256').update(rows.map((row) => row.dn).join('\n')).digest('base64url');

export async function readSortedPage<T extends { dn: string }>(query: SortedListQuery<T>): Promise<PaginatedResponse<T>> {
  const pageSize = Math.min(Math.max(1, query.pageSize ?? PaginationDefaults.pageSize), PaginationDefaults.maxSearchResults);
  const page = Math.max(1, query.page ?? 1);
  const end = page * pageSize;
  // One more tells whether there is a next page.
  const { items, done, limited } = await readPrefix(query, end + 1);
  return {
    items: items.slice(end - pageSize, end),
    total: items.length,
    page,
    pageSize,
    totalPages: done ? Math.ceil(items.length / pageSize) : page + 1,
    totalIsEstimate: !done,
    ...(limited && { limited }),
    order: { before: markOf(items.slice(0, end - pageSize)), after: markOf(items.slice(0, end)) },
  };
}
