import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useColumnVisibility, type ColumnDefinition } from '@/hooks/useColumnVisibility';

describe('useColumnVisibility', () => {
  const columns: ColumnDefinition[] = [
    { key: 'name', label: 'Name', required: true },
    { key: 'email', label: 'Email' },
    { key: 'department', label: 'Department', defaultVisible: false },
    { key: 'role', label: 'Role' },
  ];

  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('initializes with default visible columns', () => {
    const { result } = renderHook(() =>
      useColumnVisibility({
        storageKey: 'test-columns',
        columns,
      })
    );

    expect(result.current.visibleKeys).toContain('name');
    expect(result.current.visibleKeys).toContain('email');
    expect(result.current.visibleKeys).toContain('role');
    expect(result.current.visibleKeys).not.toContain('department');
  });

  it('ignores stored columns that no longer exist', () => {
    localStorage.setItem('test-columns', JSON.stringify(['name', 'fax']));
    const { result } = renderHook(() => useColumnVisibility({ storageKey: 'test-columns', columns }));
    expect(result.current.visibleKeys).toEqual(['name']);
  });

  it('toggles column visibility and persists to localStorage', () => {
    const { result } = renderHook(() =>
      useColumnVisibility({
        storageKey: 'test-columns',
        columns,
      })
    );

    act(() => {
      result.current.toggleColumn('department');
    });

    expect(result.current.visibleKeys).toContain('department');
    expect(JSON.parse(localStorage.getItem('test-columns') || '[]')).toContain('department');

    act(() => {
      result.current.toggleColumn('email');
    });

    expect(result.current.visibleKeys).not.toContain('email');
    expect(JSON.parse(localStorage.getItem('test-columns') || '[]')).not.toContain('email');
  });

  it('cannot hide required columns', () => {
    const { result } = renderHook(() =>
      useColumnVisibility({
        storageKey: 'test-columns',
        columns,
      })
    );

    act(() => {
      result.current.toggleColumn('name');
    });

    expect(result.current.visibleKeys).toContain('name');
  });

  it('resets to default visibility', () => {
    const { result } = renderHook(() =>
      useColumnVisibility({
        storageKey: 'test-columns',
        columns,
      })
    );

    act(() => {
      result.current.toggleColumn('department');
      result.current.toggleColumn('email');
    });

    expect(result.current.visibleKeys).toContain('department');
    expect(result.current.visibleKeys).not.toContain('email');

    act(() => {
      result.current.resetToDefault();
    });

    expect(result.current.visibleKeys).toContain('name');
    expect(result.current.visibleKeys).toContain('email');
    expect(result.current.visibleKeys).toContain('role');
    expect(result.current.visibleKeys).not.toContain('department');
  });

  it('filters table columns based on visibleKeys', () => {
    const { result } = renderHook(() =>
      useColumnVisibility({
        storageKey: 'test-columns',
        columns,
      })
    );

    const tableColumns = [
      { key: 'name', header: 'Name' },
      { key: 'email', header: 'Email' },
      { key: 'department', header: 'Department' },
      { key: 'role', header: 'Role' },
    ];

    const filtered = result.current.filterVisibleColumns(tableColumns);
    expect(filtered.map((c) => c.key)).toEqual(['name', 'email', 'role']);
  });
});
