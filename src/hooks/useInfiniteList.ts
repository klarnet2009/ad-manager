'use client';

import { useCallback, useEffect, useMemo } from 'react';
import { keepPreviousData, useInfiniteQuery, type QueryKey } from '@tanstack/react-query';
import type { ApiError } from '@/lib/query/api';
import type { ListPage } from '@/lib/types/dto';

/** Rows per request. Large, because every loaded page is read again after a change. */
export const LIST_PAGE_SIZE = 100;

/** How far before the end of the loaded rows the next page is requested. */
const LOAD_AHEAD = '800px';

export interface InfiniteListOptions<Row, Page extends ListPage<Row> = ListPage<Row>> {
  queryKey: QueryKey;
  fetchPage: (page: number, signal: AbortSignal) => Promise<Page>;
  enabled?: boolean;
  /** The list says how something is at this moment: it is read again whenever it opens, and an old "nothing" is not shown meanwhile. */
  isLive?: boolean;
}

export interface InfiniteList<Row, Page extends ListPage<Row> = ListPage<Row>> {
  /** All loaded rows. */
  rows: Row[];
  /** undefined until the first answer. */
  total: number | undefined;
  /** `total` is only what the server has read so far: write "At least 300". */
  totalIsEstimate: boolean;
  /** The server stops at its maximum: write "First 10,000". */
  limited: boolean;
  /** `total` as the page head shows it: "72", "At least 300", "First 10,000". */
  countLabel: string | undefined;
  /** The newest answer, for lists whose pages say more. */
  lastPage: Page | undefined;
  /** Nothing to show yet: draw the skeleton. */
  isLoading: boolean;
  /** `rows` still answer the former filter or sort: dim them. */
  isUpdating: boolean;
  isLoadingMore: boolean;
  hasMore: boolean;
  error: ApiError | null;
  /** What `error` is about: nothing could be loaded, the shown rows may be old, or the next page is missing. */
  failed: 'list' | 'refresh' | 'more' | null;
  /** Repeats what failed. */
  retry: () => void;
  loadMore: () => void;
  /** Put this on an element after the last row. It loads the next page when it comes near. */
  sentinel: (node: Element | null) => (() => void) | undefined;
}

export function useInfiniteList<Row extends { id: string }, Page extends ListPage<Row> = ListPage<Row>>({
  queryKey,
  fetchPage,
  enabled = true,
  isLive = false,
}: InfiniteListOptions<Row, Page>): InfiniteList<Row, Page> {
  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam, signal }) => fetchPage(pageParam, signal),
    initialPageParam: 1,
    getNextPageParam: (last: Page) => (last.page < last.totalPages ? last.page + 1 : undefined),
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: true,
    enabled,
    ...(isLive && { staleTime: 0 }),
  });
  const { data, fetchNextPage, refetch, hasNextPage, isFetching, isError, isFetchNextPageError, isPlaceholderData } = query;

  // A row that moved to the next page between two requests comes twice.
  const rows = useMemo(
    () => [...new Map(data?.pages.flatMap((page) => page.items).map((row) => [row.id, row])).values()],
    [data]
  );
  const lastPage = data?.pages.at(-1);
  const total = lastPage?.total;
  const totalIsEstimate = lastPage?.totalIsEstimate === true;
  const limited = lastPage?.limited === true;
  const countPrefix = limited ? 'First ' : totalIsEstimate ? 'At least ' : '';

  // After a failure the person decides: an automatic repeat would loop.
  const canLoadMore = hasNextPage && !isFetching && !isError && !isPlaceholderData;
  const loadMore = useCallback(() => {
    if (canLoadMore) void fetchNextPage();
  }, [canLoadMore, fetchNextPage]);

  // One more page holds everything the server knows of, and then the total is exact.
  const oneFromExact = totalIsEstimate && total !== undefined && total - rows.length < LIST_PAGE_SIZE;
  useEffect(() => {
    if (oneFromExact) loadMore();
  }, [oneFromExact, loadMore]);

  // `loadMore` changes with every page, so the observer starts again and reports an element that is still in view.
  const sentinel = useCallback(
    (node: Element | null) => {
      if (!node) return undefined;
      const observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) loadMore();
        },
        // The list scrolls inside the page panel, where only `scrollMargin` counts. TypeScript does not know it yet.
        { rootMargin: LOAD_AHEAD, scrollMargin: LOAD_AHEAD } as IntersectionObserverInit
      );
      observer.observe(node);
      return () => observer.disconnect();
    },
    [loadMore]
  );

  return {
    rows,
    total,
    totalIsEstimate,
    limited,
    countLabel: total === undefined ? undefined : `${countPrefix}${total.toLocaleString('en')}`,
    lastPage,
    isLoading: query.isLoading || (isLive && rows.length === 0 && query.isFetching && !query.isFetchedAfterMount),
    isUpdating: isPlaceholderData,
    isLoadingMore: query.isFetchingNextPage,
    hasMore: hasNextPage,
    error: query.error,
    failed: !isError ? null : !data ? 'list' : isFetchNextPageError ? 'more' : 'refresh',
    retry: () => void (isFetchNextPageError ? fetchNextPage() : refetch()),
    loadMore,
    sentinel,
  };
}
