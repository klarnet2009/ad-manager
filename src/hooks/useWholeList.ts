'use client';

import { useMemo, useState } from 'react';
import { useToast } from '@/components/ui/Toast';
import { errorMessage, useExport, type ExportList, type PageRequest } from '@/lib/query';
import type { ListPage } from '@/lib/types/dto';
import { fetchAll, type ExportColumn } from '@/lib/utils/export';
import type { Selection } from './useSelection';

interface WholeListOptions<Row> {
  list: ExportList;
  /** "user", "users". */
  what: [one: string, many: string];
  selection: Selection;
  /** What the page has loaded. */
  rows: Row[];
  /** One page of the current filter. */
  fetchPage: (request: PageRequest) => Promise<ListPage<Row>>;
  columns: ExportColumn[];
  /** The filters as the person sees them, for the audit log: "Status: Disabled". */
  filter: string;
}

/**
 * "Select all" and the CSV file of a list that loads on scroll: both mean
 * everything that matches the filter, also the rows that are not loaded.
 */
export function useWholeList<Row extends { id: string }>({ list, what, selection, rows, fetchPage, columns, filter }: WholeListOptions<Row>) {
  const { addToast } = useToast();
  const [fetched, setFetched] = useState<Row[]>([]);
  const [isSelectingAll, setIsSelectingAll] = useState(false);
  const { exportCsv, isExporting, progress } = useExport(list);

  const selected = useMemo(() => {
    if (selection.count === 0) return [];
    const known = new Map([...fetched, ...rows].map((row) => [row.id, row]));
    return [...selection.ids].flatMap((id) => known.get(id) ?? []);
  }, [selection.ids, selection.count, fetched, rows]);

  const selectAll = async () => {
    setIsSelectingAll(true);
    try {
      const all = await fetchAll(fetchPage);
      setFetched(all.rows);
      selection.set(all.rows.map((row) => row.id));
    } catch (error) {
      addToast('error', errorMessage(error), { title: `Not all ${what[1]} could be selected` });
    } finally {
      setIsSelectingAll(false);
    }
  };

  const save = async (only?: Row[]) => {
    try {
      const { count, limited } = await exportCsv({
        columns,
        filter: only ? `Selection. ${filter}` : filter,
        ...(only ? { rows: only } : { fetchPage }),
      });
      addToast('success', `${limited ? 'The first ' : ''}${count.toLocaleString('en')} ${what[count === 1 ? 0 : 1]} exported`);
    } catch (error) {
      addToast('error', errorMessage(error), { title: 'No file was written' });
    }
  };

  return {
    selected,
    selectAll: () => void selectAll(),
    isSelectingAll,
    exportAll: () => void save(),
    exportSelected: () => void save(selected),
    isExporting,
    /** For the tooltip of the button. */
    exportLabel: progress ? `${progress.loaded.toLocaleString('en')} of ${progress.total.toLocaleString('en')}` : 'Export CSV',
  };
}
