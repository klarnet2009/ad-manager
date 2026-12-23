'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';

export interface ColumnDefinition {
  key: string;
  label: string;
  defaultVisible?: boolean;
  required?: boolean; // Cannot be unchecked if true
}

export interface UseColumnVisibilityOptions {
  storageKey: string;
  columns: ColumnDefinition[];
}

export function useColumnVisibility({ storageKey, columns }: UseColumnVisibilityOptions) {
  // Compute default visible keys array
  const defaultKeys = useMemo(() => {
    return columns
      .filter((col) => col.defaultVisible !== false || col.required)
      .map((col) => col.key);
  }, [columns]);

  const [visibleKeys, setVisibleKeys] = useState<string[]>(defaultKeys);
  const [isHydrated, setIsHydrated] = useState(false);

  // Sync from localStorage after mounting
  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const requiredKeys = columns.filter((c) => c.required).map((c) => c.key);
          const merged = Array.from(new Set([...parsed, ...requiredKeys])).filter((key) =>
            columns.some((c) => c.key === key)
          );
          setVisibleKeys((current) => {
            const isSame =
              current.length === merged.length && current.every((k, i) => k === merged[i]);
            return isSame ? current : merged;
          });
        }
      }
    } catch {
      // Ignore localStorage read errors
    } finally {
      setIsHydrated(true);
    }
  }, [storageKey, columns]);

  const toggleColumn = useCallback(
    (key: string) => {
      const column = columns.find((c) => c.key === key);
      if (column?.required) return; // Prevent hiding required columns

      setVisibleKeys((current) => {
        const isVisible = current.includes(key);
        const updated = isVisible
          ? current.filter((k) => k !== key)
          : [...current, key];

        // Prevent hiding all columns
        if (updated.length === 0) return current;

        try {
          localStorage.setItem(storageKey, JSON.stringify(updated));
        } catch {
          // Ignore localStorage write errors
        }

        return updated;
      });
    },
    [columns, storageKey]
  );

  const isColumnVisible = useCallback(
    (key: string) => {
      return visibleKeys.includes(key);
    },
    [visibleKeys]
  );

  const resetToDefault = useCallback(() => {
    setVisibleKeys(defaultKeys);
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // Ignore localStorage write errors
    }
  }, [defaultKeys, storageKey]);

  const filterVisibleColumns = useCallback(
    <T extends { key: string }>(tableColumns: T[]): T[] => {
      return tableColumns.filter((col) => visibleKeys.includes(col.key));
    },
    [visibleKeys]
  );

  return {
    visibleKeys,
    isHydrated,
    isColumnVisible,
    toggleColumn,
    resetToDefault,
    filterVisibleColumns,
    columns,
  };
}
