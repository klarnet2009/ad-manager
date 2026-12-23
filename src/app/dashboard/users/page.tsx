'use client';

import {
  useState,
  useEffect,
  useRef,
  useCallback,
  Suspense,
  useDeferredValue,
  useMemo,
} from 'react';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import {
  Users,
  Plus,
  MoreHorizontal,
  Edit,
  Trash2,
  Power,
  Settings,
  Copy,
  KeyRound,
  FolderTree,
  Lock,
} from 'lucide-react';
import {
  Button,
  Select,
  IconButton,
  useToast,
  ConfirmModal,
  PageHeader,
  ResponsiveFilterBar,
  FILTER_ITEM,
  ListFooter,
  ListToolbar,
  SearchField,
  SelectionAction,
  SelectionBar,
  StatusBadge,
  DataTable,
  DateTime,
  type TableColumn,
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuSeparator,
  ColumnVisibilityDropdown,
  Tier0Badge,
} from '../../../components/ui';
import { useColumnVisibility, type ColumnDefinition } from '@/hooks';
import dynamic from 'next/dynamic';
import { csrfFetch } from '@/lib/utils/csrf-client';
import { usePermissions } from '@/lib/hooks/use-permissions';
import { toUserRow } from './user-row';
import type { User } from './UserEditModal';
import type { UserSavePayload } from './user-changes';
import { useInfiniteUsers, queryKeys } from '@/lib/query';
import { useQueryClient } from '@tanstack/react-query';
import { isTierZeroUser } from '@/lib/utils/tier0';
import { needsTypedName } from '@/lib/utils/confirmation';
import { beginAccountReset } from './editor-commits';
import UsersLoading from './loading';

const UserEditModal = dynamic(() => import('./UserEditModal'), { ssr: false });
import type { TabType } from './UserEditModal';
import { accountState } from '@/lib/utils/account-status';
const ResetPasswordModal = dynamic(() => import('./ResetPasswordModal'), { ssr: false });
const OUSettingsModal = dynamic(() => import('./OUSettingsModal'), { ssr: false });
const CloneGroupsModal = dynamic(() => import('./CloneGroupsModal'), { ssr: false });

const USER_AVAILABLE_COLUMNS: ColumnDefinition[] = [
  { key: 'displayName', label: 'Display name', required: true },
  { key: 'samAccountName', label: 'Username' },
  { key: 'mail', label: 'Email' },
  { key: 'enabled', label: 'Status' },
  { key: 'lastLogon', label: 'Last logon' },
  { key: 'actions', label: 'Actions', required: true },
];

// An undo offer has to outlive a glance at the table, but must not pile up.
const UNDO_TOAST = { isPersistent: false, duration: 8000 };

function UserAutoOpener({
  onUserFetch,
  onError,
}: {
  onUserFetch: (user: User) => void;
  onError: (id: string) => void;
}) {
  const searchParams = useSearchParams();
  const id = searchParams.get('id');

  useEffect(() => {
    let stale = false;
    if (id) {
      csrfFetch(`/api/users/${encodeURIComponent(id)}`)
        .then((res) => {
          if (!res.ok) throw new Error('User not found');
          return res.json();
        })
        .then((user) => {
          if (!stale && user && !user.error) {
            onUserFetch(toUserRow(user));
          }
        })
        .catch((err) => {
          if (stale) return;
          console.error('Failed to auto-open user:', err);
          onError(id);
        });
    }
    return () => {
      stale = true;
    };
  }, [id, onUserFetch, onError]);

  return null;
}

function UsersPageContent() {
  const { addToast } = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { can, isAdmin } = usePermissions();
  const canEdit = can('canEditUsers');
  const canResetPasswords = can('canResetPasswords');
  const canToggle = can('canEnableDisableUsers');
  const canDelete = can('canDeleteUsers');
  const canGroups = can('canManageSecurityGroups');
  const canBulk = can('canBulkOperations');
  const [searchTerm, setSearchTerm] = useState(
    () => searchParams.get('search') ?? ''
  );
  const deferredSearchTerm = useDeferredValue(searchTerm);
  const [debouncedSearch, setDebouncedSearch] = useState(
    () => searchParams.get('search') ?? ''
  );
  const [selectedUsers, setSelectedUsers] = useState<string[]>([]);
  const [filterStatus, setFilterStatus] = useState<'all' | 'enabled' | 'disabled'>(
    () => {
      const status = searchParams.get('status');
      return status === 'enabled' || status === 'disabled' ? status : 'all';
    }
  );
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editTab, setEditTab] = useState<TabType>('general');
  const [newUserModalOpen, setNewUserModalOpen] = useState(false);
  const [resetPasswordModalOpen, setResetPasswordModalOpen] = useState(false);
  const [cloneGroupsModalOpen, setCloneGroupsModalOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);

  // Confirm modal — specialized for enable/disable
  const [statusConfirm, setStatusConfirm] = useState<{
    isOpen: boolean;
    user: User | null;
    action: 'enable' | 'disable';
  }>({ isOpen: false, user: null, action: 'enable' });
  const [isConfirming, setIsConfirming] = useState(false);

  // Generic confirm (delete + bulk)
  const [genericConfirm, setGenericConfirm] = useState<{
    isOpen: boolean;
    title: string;
    message: React.ReactNode;
    variant?: 'danger' | 'warning' | 'primary';
    confirmText?: string;
    requireTypedConfirmation?: string;
    typedConfirmationPrompt?: string;
    onConfirm: () => void;
  }>({ isOpen: false, title: '', message: '', onConfirm: () => {} });

  const closeGenericConfirm = useCallback(() => {
    setGenericConfirm((c) => ({ ...c, isOpen: false, requireTypedConfirmation: undefined, typedConfirmationPrompt: undefined }));
  }, []);

  // Company/OU Filter
  const [configuredOUs, setConfiguredOUs] = useState<{ dn: string; name: string }[]>([]);
  const [selectedOU, setSelectedOU] = useState<string | undefined>(undefined);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);

  // Sorting (server-driven). DataTable wires aria-sort from these.
  const [sortBy, setSortBy] = useState<
    'displayName' | 'samAccountName' | 'department' | 'title' | 'enabled' | 'lastLogon'
  >('displayName');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  const observerRef = useRef<IntersectionObserver | null>(null);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  // Debounce search term
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(deferredSearchTerm);
    }, 300);
    return () => clearTimeout(timer);
  }, [deferredSearchTerm]);

  const usersParams = useMemo(
    () => ({
      pageSize: 50,
      sortBy,
      sortOrder,
      ...(debouncedSearch ? { search: debouncedSearch } : {}),
      ...(filterStatus !== 'all' ? { enabled: filterStatus === 'enabled' } : {}),
      ...(selectedOU ? { ou: selectedOU } : {}),
    }),
    [debouncedSearch, filterStatus, selectedOU, sortBy, sortOrder]
  );

  const {
    data,
    fetchNextPage,
    hasNextPage,
    isLoading,
    isFetchingNextPage,
    isError,
    isFetchNextPageError,
    isPlaceholderData,
    refetch,
  } = useInfiniteUsers(usersParams);

  const rawUsers = useMemo(() => data?.pages.flatMap((p) => p.items) ?? [], [data]);
  const users = useMemo<User[]>(() => rawUsers.map(toUserRow), [rawUsers]);
  // While `totalIsEstimate` is set, the total is only what the server has read so far.
  const lastPage = data?.pages[data.pages.length - 1];
  const total = lastPage?.total ?? 0;
  const totalIsEstimate = lastPage?.totalIsEstimate ?? false;

  // Load configured OUs from settings
  const loadConfiguredOUs = useCallback(async () => {
    try {
      const savedSettings = localStorage.getItem('ad-manager-settings');
      if (savedSettings) {
        const { companyOUs } = JSON.parse(savedSettings);
        if (companyOUs && companyOUs.length > 0) {
          try {
            const res = await csrfFetch('/api/ous');
            const data = await res.json();
            const allOUs = data.items || [];
            const filtered = allOUs.filter((ou: any) => companyOUs.includes(ou.dn));
            setConfiguredOUs(filtered.map((ou: any) => ({ dn: ou.dn, name: ou.name })));
          } catch (err) {
            console.error('Failed to fetch OUs details:', err);
          }
        } else {
          setConfiguredOUs([]);
        }
      } else {
        setConfiguredOUs([]);
      }
    } catch (error) {
      console.error('Failed to load settings:', error);
    }
  }, []);

  useEffect(() => {
    loadConfiguredOUs();
  }, [loadConfiguredOUs]);

  // Infinite scroll observer
  useEffect(() => {
    if (observerRef.current) {
      observerRef.current.disconnect();
    }

    observerRef.current = new IntersectionObserver(
      (entries) => {
        // After a failure the person decides: an automatic retry would loop.
        if (entries[0].isIntersecting && hasNextPage && !isFetchingNextPage && !isError) {
          fetchNextPage();
        }
      },
      { threshold: 0.1 }
    );

    if (loadMoreRef.current) {
      observerRef.current.observe(loadMoreRef.current);
    }

    return () => {
      if (observerRef.current) {
        observerRef.current.disconnect();
      }
    };
  }, [hasNextPage, isFetchingNextPage, isError, fetchNextPage]);

  // When one more page holds everything the server knows of, read it now: the count becomes exact.
  useEffect(() => {
    if (totalIsEstimate && hasNextPage && !isFetchingNextPage && !isError && total - users.length < 50) {
      fetchNextPage();
    }
  }, [totalIsEstimate, hasNextPage, isFetchingNextPage, isError, total, users.length, fetchNextPage]);

  const handleSort = (key: string, direction: 'asc' | 'desc') => {
    setSortBy(key as typeof sortBy);
    setSortOrder(direction);
  };

  const hasActiveFilters =
    Boolean(searchTerm) || filterStatus !== 'all' || Boolean(selectedOU);

  const resetFilters = useCallback(() => {
    setSearchTerm('');
    setFilterStatus('all');
    setSelectedOU(undefined);
  }, []);

  const {
    visibleKeys,
    toggleColumn,
    resetToDefault,
    filterVisibleColumns,
    columns: columnDefs,
  } = useColumnVisibility({
    storageKey: 'users-table-columns',
    columns: USER_AVAILABLE_COLUMNS,
  });

  useEffect(() => {
    setSelectedUsers([]);
  }, [searchTerm, debouncedSearch, filterStatus, selectedOU]);

  // Bulk actions act on this, so a row that is no longer listed can never be included.
  const selectedRows = useMemo(
    () => users.filter((u) => selectedUsers.includes(u.id)),
    [users, selectedUsers]
  );
  const selectedIds = useMemo(() => selectedRows.map((u) => u.id), [selectedRows]);

  const toggleUserSelection = useCallback((id: string) => {
    setSelectedUsers((prev) =>
      prev.includes(id) ? prev.filter((uid) => uid !== id) : [...prev, id]
    );
  }, []);

  const toggleSelectAll = useCallback(() => {
    setSelectedUsers((prev) =>
      users.every((u) => prev.includes(u.id)) ? [] : users.map((u) => u.id)
    );
  }, [users]);

  const toggleInvertSelection = useCallback(() => {
    setSelectedUsers((prev) => {
      const current = new Set(prev);
      return users.filter((u) => !current.has(u.id)).map((u) => u.id);
    });
  }, [users]);

  const handleEditUser = useCallback((user: User, tab: TabType = 'general') => {
    setSelectedUser(user);
    setEditTab(tab);
    setEditModalOpen(true);
  }, []);

  const openResetPassword = useCallback((user: User) => {
    setSelectedUser(user);
    setResetPasswordModalOpen(true);
  }, []);

  const clearAutoOpenId = useCallback(() => {
    if (searchParams.has('id')) {
      const params = new URLSearchParams(searchParams.toString());
      params.delete('id');
      const newQuery = params.toString() ? `?${params.toString()}` : '';
      router.replace(`${pathname}${newQuery}`, { scroll: false });
    }
  }, [searchParams, pathname, router]);

  const handleAutoOpenError = useCallback(
    (id: string) => {
      addToast('error', `Could not open user ${id}. The account may have been deleted or moved.`);
      clearAutoOpenId();
    },
    [addToast, clearAutoOpenId]
  );

  const handleToggleUserStatus = (user: User) => {
    const newStatus = !user.enabled;
    const action = newStatus ? 'enable' : 'disable';
    setStatusConfirm({ isOpen: true, user, action });
  };

  const setUserEnabled = async (user: User, enabled: boolean, isUndo = false) => {
    const action = enabled ? 'enable' : 'disable';
    try {
      const response = await csrfFetch(
        `/api/users/${encodeURIComponent(user.samAccountName)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled }),
        }
      );

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || `Failed to ${action} user`);
      }

      queryClient.invalidateQueries({ queryKey: queryKeys.users.all });
      addToast(
        'success',
        `${user.displayName || user.samAccountName} ${action}d`,
        isUndo
          ? undefined
          : { ...UNDO_TOAST, action: { label: 'Undo', onClick: () => void setUserEnabled(user, !enabled, true) } }
      );
    } catch (error) {
      console.error(`Failed to ${action} user:`, error);
      addToast(
        'error',
        `Failed to ${action} user: ${error instanceof Error ? error.message : 'Unknown error'}`
      );
    }
  };

  const executeToggleUserStatus = async () => {
    const { user, action } = statusConfirm;
    if (!user || isConfirming) return;
    setIsConfirming(true);
    await setUserEnabled(user, action === 'enable');
    setIsConfirming(false);
    setStatusConfirm((c) => ({ ...c, isOpen: false }));
  };

  const handleNewUser = () => {
    setSelectedUser(null);
    setNewUserModalOpen(true);
  };

  const handleSaveUser = async (changes: UserSavePayload, password?: string): Promise<string[]> => {
    try {
      const response = selectedUser
        ? await csrfFetch(`/api/users/${encodeURIComponent(selectedUser.samAccountName)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(changes),
          })
        : await csrfFetch('/api/users', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...changes, password }),
          });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          data.error ||
            (selectedUser ? 'Unable to update user. Try again.' : 'Unable to create user. Try again.')
        );
      }

      queryClient.invalidateQueries({ queryKey: queryKeys.users.all });
      return data.warnings ?? [];
    } catch (error: any) {
      console.error('Failed to save user:', error);
      addToast('error', `Error: ${error.message}`);
      throw error;
    }
  };

  // Bulk-action handlers via Server Batch API (/api/users/bulk).
  // Resolves to false when the server asked for a typed name and a new confirmation is open.
  const bulkRun = async (
    action: 'enable' | 'disable' | 'delete',
    ids: string[],
    done: string,
    confirmName?: string,
    onNameRequired?: () => void
  ): Promise<boolean> => {
    try {
      const res = await csrfFetch('/api/users/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ids, ...(action === 'delete' ? { confirm: true, confirmName } : {}) }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok || !result.summary) {
        addToast('error', result.error || 'Bulk operation failed');
        return true;
      }
      const failed: { user: string; error?: string }[] = (result.results ?? []).filter(
        (r: { success: boolean }) => !r.success
      );
      if (onNameRequired && needsTypedName(failed[0]?.error)) {
        onNameRequired();
        return false;
      }
      if (result.summary.failed > 0) {
        const reasons = failed
          .map((f) => `${users.find((u) => u.id === f.user)?.displayName || f.user}: ${f.error || 'failed'}`)
          .join('; ');
        addToast('error', `${done} ${result.summary.success}, failed ${result.summary.failed}. ${reasons}`);
      } else {
        // Undo covers only the accounts whose state this action changed.
        const changed = (result.results ?? [])
          .map((r: { user: string }) => r.user)
          .filter((id: string) => users.find((u) => u.id === id)?.enabled === (action === 'disable'));
        addToast(
          'success',
          `${done} ${result.summary.success} user${result.summary.success === 1 ? '' : 's'}`,
          action !== 'delete' && changed.length > 0
            ? {
                ...UNDO_TOAST,
                action: {
                  label: 'Undo',
                  onClick: () =>
                    void (action === 'enable'
                      ? bulkRun('disable', changed, 'Disabled')
                      : bulkRun('enable', changed, 'Enabled')),
                },
              }
            : undefined
        );
      }
    } catch (err: any) {
      addToast('error', err?.message || 'Bulk operation failed');
    } finally {
      queryClient.invalidateQueries({ queryKey: queryKeys.users.all });
    }
    return true;
  };

  const confirmDeleteUser = (user: User, isTier0 = isTierZeroUser(user)): void => {
    setGenericConfirm({
      isOpen: true,
      title: isTier0 ? 'Delete Tier-0 user?' : 'Delete user?',
      message: isTier0 ? (
        <div className="space-y-2">
          <p className="font-medium text-[var(--color-tint-error-text)]">
            Tier-0 account: this user holds administrative privileges in the domain.
          </p>
          <p>
            Deleting <strong>{user.displayName || user.samAccountName}</strong> revokes these credentials at once and cannot be undone.
          </p>
        </div>
      ) : (
        `${user.displayName || user.samAccountName} (${user.samAccountName}) will be permanently deleted from Active Directory. This cannot be undone.`
      ),
      variant: 'danger',
      confirmText: isTier0 ? 'Delete Tier-0 user' : 'Delete user',
      requireTypedConfirmation: isTier0 ? user.samAccountName : undefined,
      onConfirm: async () => {
        setIsConfirming(true);
        const finished = await bulkRun(
          'delete',
          [user.id],
          'Deleted',
          isTier0 ? user.samAccountName : undefined,
          isTier0 ? undefined : () => confirmDeleteUser(user, true)
        );
        setIsConfirming(false);
        // Not after a typed name was requested: that confirmation is the one now open.
        if (finished) closeGenericConfirm();
      },
    });
  };

  const confirmBulk = (
    action: 'enable' | 'disable' | 'delete',
    text: string,
    options: { title: string; variant: 'primary' | 'danger'; confirmText: string; done: string }
  ) => {
    const ids = selectedIds.slice();
    const names = selectedRows.map((u) => u.displayName || u.samAccountName);
    setGenericConfirm({
      isOpen: true,
      title: options.title,
      message: (
        <div className="space-y-2">
          <p>{text}</p>
          <ul className="max-h-40 list-disc overflow-y-auto ps-5">
            {names.map((name, i) => (
              <li key={ids[i]}>{name}</li>
            ))}
          </ul>
        </div>
      ),
      variant: options.variant,
      confirmText: options.confirmText,
      onConfirm: async () => {
        setIsConfirming(true);
        await bulkRun(action, ids, options.done);
        setIsConfirming(false);
        closeGenericConfirm();
        setSelectedUsers([]);
      },
    });
  };

  const plural = `${selectedRows.length} user${selectedRows.length === 1 ? '' : 's'}`;

  const handleBulkEnable = () =>
    confirmBulk('enable', 'These accounts will be enabled and able to sign in.', {
      title: `Enable ${plural}?`,
      variant: 'primary',
      confirmText: 'Enable',
      done: 'Enabled',
    });

  const handleBulkDisable = () =>
    confirmBulk('disable', 'These accounts will be disabled and unable to sign in until re-enabled.', {
      title: `Disable ${plural}?`,
      variant: 'danger',
      confirmText: 'Disable',
      done: 'Disabled',
    });

  const handleBulkDelete = () => {
    if (selectedRows.length === 1) return confirmDeleteUser(selectedRows[0]);
    const tier0Selected = selectedRows.filter((u) => isTierZeroUser(u));

    if (tier0Selected.length > 0) {
      addToast(
        'error',
        `Cannot delete in bulk: selection contains ${tier0Selected.length} Tier-0 protected account(s). Tier-0 accounts must be managed individually.`
      );
      return;
    }

    confirmBulk('delete', 'These users will be permanently deleted from Active Directory. This cannot be undone.', {
      title: `Delete ${plural}?`,
      variant: 'danger',
      confirmText: 'Delete users',
      done: 'Deleted',
    });
  };

  // Columns for DataTable
  const columns = useMemo<TableColumn<User>[]>(
    () => [
      {
        key: 'displayName',
        header: 'Display name',
        mobilePriority: 'primary',
        sortable: true,
        render: (_v, user) => {
          const state = accountState(user);
          return (
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                onClick={() => handleEditUser(user)}
                className="group/name min-w-0 max-w-72 rounded-[var(--radius-sm)] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)]"
              >
                <span className="block truncate text-sm font-medium text-[var(--color-text-primary)] group-hover/name:text-[var(--color-text-link-hover)] group-hover/name:underline">
                  {user.displayName || user.samAccountName}
                </span>
                {user.title && (
                  <span className="hidden truncate text-xs font-normal text-[var(--color-text-tertiary)] md:block">
                    {user.title}
                  </span>
                )}
                <span className="block truncate font-mono text-xs font-normal text-[var(--color-text-secondary)] md:hidden">
                  {user.samAccountName}
                </span>
              </button>
              {isTierZeroUser(user) && <Tier0Badge size="xs" className="shrink-0" />}
              {state !== 'active' && (
                <span className="shrink-0 md:hidden">
                  <StatusBadge status={state} />
                </span>
              )}
            </div>
          );
        },
      },
      {
        key: 'samAccountName',
        header: 'Username',
        mobilePriority: 'hidden',
        sortable: true,
        render: (_v, user) => (
          <span className="font-mono text-xs text-[var(--color-text-secondary)]">
            {user.samAccountName}
          </span>
        ),
      },
      {
        key: 'mail',
        header: 'Email',
        mobilePriority: 'hidden',
        className: 'hidden xl:table-cell',
        render: (_v, user) => (
          <span className="block truncate text-sm text-[var(--color-text-secondary)]">
            {user.mail || '—'}
          </span>
        ),
      },
      {
        key: 'enabled',
        header: 'Status',
        mobilePriority: 'hidden',
        sortable: true,
        render: (_v, user) => {
          const state = accountState(user);
          return state === 'active' ? (
            <span className="text-sm text-[var(--color-text-secondary)]">Enabled</span>
          ) : (
            <StatusBadge status={state} />
          );
        },
      },
      {
        key: 'lastLogon',
        header: 'Last logon',
        className: 'whitespace-nowrap',
        mobilePriority: 'hidden',
        sortable: true,
        numeric: true,
        render: (_v, user) => (
          <span className="whitespace-nowrap text-sm text-[var(--color-text-secondary)]">
            <DateTime value={user.lastLogon} empty="Never" />
          </span>
        ),
      },
      {
        key: 'actions',
        header: '',
        mobilePriority: 'actions',
        align: 'right',
        width: '80px',
        render: (_v, user) => (
          <div className="flex items-center justify-end gap-1 text-[var(--color-text-secondary)]">
            {canResetPasswords && (
              <IconButton
                variant="ghost"
                size="sm"
                icon={<KeyRound className="h-4 w-4" />}
                // A touch tablet has no room for a second 44px target; the menu holds the same action.
                className="hidden text-inherit md:inline-flex pointer-coarse:max-xl:hidden"
                onClick={() => openResetPassword(user)}
                title="Reset password"
                aria-label={`Reset password for ${user.displayName || user.samAccountName}`}
              />
            )}
            <DropdownMenu
              align="end"
              aria-label={`Actions for ${user.displayName || user.samAccountName}`}
              trigger={
                <IconButton
                  variant="ghost"
                  size="sm"
                  icon={<MoreHorizontal className="h-4 w-4" />}
                  className="text-inherit"
                  aria-label={`Actions for ${user.displayName || user.samAccountName}`}
                />
              }
            >
              {canResetPasswords && (
                <DropdownMenuItem
                  icon={<KeyRound className="h-4 w-4" />}
                  onSelect={() => openResetPassword(user)}
                >
                  Reset password
                </DropdownMenuItem>
              )}
              {canToggle && (
                <DropdownMenuItem
                  icon={<Power className="h-4 w-4" />}
                  onSelect={() => handleToggleUserStatus(user)}
                >
                  {user.enabled ? 'Disable' : 'Enable'}
                </DropdownMenuItem>
              )}
              {(canResetPasswords || canToggle) && <DropdownMenuSeparator />}
              <DropdownMenuItem
                icon={<Edit className="h-4 w-4" />}
                onSelect={() => handleEditUser(user, 'general')}
              >
                {canEdit ? 'Edit' : 'View'}
              </DropdownMenuItem>
              <DropdownMenuItem
                icon={<Users className="h-4 w-4" />}
                onSelect={() => handleEditUser(user, 'memberOf')}
              >
                Member of
              </DropdownMenuItem>
              <DropdownMenuItem
                icon={<Lock className="h-4 w-4" />}
                onSelect={() => handleEditUser(user, 'account')}
              >
                Account
              </DropdownMenuItem>
              {canGroups && (
                <DropdownMenuItem
                  icon={<Copy className="h-4 w-4" />}
                  onSelect={() => {
                    setSelectedUser(user);
                    setCloneGroupsModalOpen(true);
                  }}
                >
                  Clone groups
                </DropdownMenuItem>
              )}
              {canDelete && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="danger"
                    icon={<Trash2 className="h-4 w-4" />}
                    onSelect={() => confirmDeleteUser(user)}
                  >
                    Delete
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenu>
          </div>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [handleEditUser, openResetPassword, closeGenericConfirm, canEdit, canResetPasswords, canGroups, canToggle, canDelete]
  );

  const visibleColumns = useMemo(
    () => filterVisibleColumns(columns),
    [filterVisibleColumns, columns]
  );

  const plainTotal = `${total.toLocaleString('en')} user${total === 1 ? '' : 's'}`;
  const subtitle = isLoading
    ? 'Loading…'
    : isError && users.length === 0
      ? 'Directory unavailable'
      : totalIsEstimate
        ? `At least ${plainTotal}`
        : plainTotal;

  return (
    <div>
      <Suspense fallback={null}>
        <UserAutoOpener onUserFetch={handleEditUser} onError={handleAutoOpenError} />
      </Suspense>

      <PageHeader
        title="Users"
        subtitle={<span className="tabular-nums">{subtitle}</span>}
        actions={
          <>
            <ColumnVisibilityDropdown
              columns={columnDefs}
              visibleKeys={visibleKeys}
              onToggleColumn={toggleColumn}
              onResetToDefault={resetToDefault}
              className="max-md:hidden"
            />
            {can('canCreateUsers') && (
              <Button onClick={handleNewUser} leftIcon={<Plus className="h-4 w-4" />}>
                New user
              </Button>
            )}
          </>
        }
      />

      {/* Changing a filter clears the selection anyway, so the bar may take its place. */}
      <ListToolbar
        search={<SearchField label="Search users" value={searchTerm} onChange={setSearchTerm} />}
        selection={
          canBulk && selectedRows.length > 0 ? (
            <SelectionBar count={selectedRows.length} onClear={() => setSelectedUsers([])} onInvert={toggleInvertSelection}>
              {canToggle && (
                <>
                  <SelectionAction onClick={handleBulkEnable}>Enable</SelectionAction>
                  <SelectionAction onClick={handleBulkDisable}>Disable</SelectionAction>
                </>
              )}
              {canDelete && (
                <SelectionAction danger onClick={handleBulkDelete}>Delete</SelectionAction>
              )}
            </SelectionBar>
          ) : undefined
        }
      >
        <ResponsiveFilterBar activeCount={[filterStatus !== 'all', Boolean(selectedOU)].filter(Boolean).length}>
          <div className={FILTER_ITEM}>
            <label htmlFor="users-status-filter" className="sr-only">
              Filter by status
            </label>
            <Select
              id="users-status-filter"
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value as typeof filterStatus)}
              className="w-full"
            >
              <option value="all">All statuses</option>
              <option value="enabled">Enabled</option>
              <option value="disabled">Disabled</option>
            </Select>
          </div>

          {configuredOUs.length > 0 ? (
            <div className="flex items-center gap-1 md:w-72">
              <label htmlFor="users-ou-filter" className="sr-only">
                Filter by organizational unit
              </label>
              <Select
                id="users-ou-filter"
                value={selectedOU ?? ''}
                onChange={(e) => setSelectedOU(e.target.value || undefined)}
                containerClassName="min-w-0 flex-1"
                className="w-full"
              >
                <option value="">All OUs</option>
                {configuredOUs.map((ou) => (
                  <option key={ou.dn} value={ou.dn}>
                    {ou.name}
                  </option>
                ))}
              </Select>
              <IconButton
                variant="ghost"
                icon={<Settings className="h-4 w-4" />}
                onClick={() => setSettingsModalOpen(true)}
                aria-label="Choose OUs for this filter"
                title="Choose OUs"
              />
            </div>
          ) : (
            <Button
              variant="ghost"
              onClick={() => setSettingsModalOpen(true)}
              leftIcon={<FolderTree className="h-4 w-4" />}
            >
              Filter by OU…
            </Button>
          )}

          {(filterStatus !== 'all' || selectedOU) && (
            <Button variant="ghost" onClick={resetFilters}>
              Clear filters
            </Button>
          )}
        </ResponsiveFilterBar>
      </ListToolbar>

      <div
        aria-busy={isPlaceholderData || undefined}
        className={`transition-opacity duration-[var(--duration-normal)] ${isPlaceholderData ? 'opacity-60' : ''}`}
      >
        <DataTable<User>
          columns={visibleColumns}
          data={users}
          keyExtractor={(row) => row.id}
          isLoading={isLoading && users.length === 0}
          skeletonRows={8}
          error={isError && users.length === 0 ? 'Check the connection to the domain controller, then try again.' : null}
          errorTitle="Users could not be loaded"
          onRetry={() => refetch()}
          emptyMessage={hasActiveFilters ? 'No users match' : 'No users yet'}
          emptyDescription={
            hasActiveFilters
              ? 'Search looks at name, username and email. Check the spelling or clear the filters.'
              : 'Accounts from your Active Directory domain appear here.'
          }
          emptyAction={hasActiveFilters ? { label: 'Clear filters', onClick: resetFilters } : undefined}
          selectable={canBulk}
          selectedIds={selectedIds}
          onSelectRow={toggleUserSelection}
          onSelectAllRows={toggleSelectAll}
          onSort={handleSort}
          sortKey={sortBy}
          sortDirection={sortOrder}
          mobileLabel="Users"
        />
      </div>

      <ListFooter
        ref={loadMoreRef}
        isLoadingMore={isFetchingNextPage}
        error={
          isError && users.length > 0
            ? isFetchNextPageError
              ? 'More rows could not be loaded.'
              : 'The list could not be refreshed.'
            : null
        }
        onRetry={() => (isFetchNextPageError ? fetchNextPage() : refetch())}
      />

      {/* Edit User Modal */}
      <UserEditModal
        isOpen={editModalOpen}
        onClose={() => {
          setEditModalOpen(false);
          setEditTab('general');
          clearAutoOpenId();
        }}
        user={selectedUser}
        onSave={handleSaveUser}
        onCloneGroups={canGroups ? () => setCloneGroupsModalOpen(true) : undefined}
        onResetPassword={
          canResetPasswords
            ? () =>
                beginAccountReset(
                  () => {
                    setEditModalOpen(false);
                    setEditTab('general');
                    clearAutoOpenId();
                  },
                  () => setResetPasswordModalOpen(true)
                )
            : undefined
        }
        initialTab={editTab}
        readOnly={!canEdit || (!isAdmin && Boolean(selectedUser && isTierZeroUser(selectedUser)))}
        canEditGroups={canGroups}
        canEditFlags={can('canManagePermissions')}
        canToggleEnabled={canToggle}
      />

      {/* New User Modal */}
      <UserEditModal
        isOpen={newUserModalOpen}
        onClose={() => setNewUserModalOpen(false)}
        user={null}
        onSave={handleSaveUser}
        isNew
        canEditGroups={canGroups}
      />

      <CloneGroupsModal
        isOpen={cloneGroupsModalOpen}
        onClose={() => setCloneGroupsModalOpen(false)}
        targetUser={
          selectedUser
            ? {
                samAccountName: selectedUser.samAccountName,
                displayName: selectedUser.displayName,
                memberOf: selectedUser.memberOf,
              }
            : null
        }
        onSuccess={() => {
          queryClient.invalidateQueries({ queryKey: queryKeys.users.all });
          // The editor's group list is now stale; the clone result stays until Done.
          setEditModalOpen(false);
          setEditTab('general');
          clearAutoOpenId();
        }}
      />

      <ResetPasswordModal
        isOpen={resetPasswordModalOpen}
        onClose={() => setResetPasswordModalOpen(false)}
        user={selectedUser}
      />

      <OUSettingsModal
        isOpen={settingsModalOpen}
        onClose={() => setSettingsModalOpen(false)}
        onSave={() => {
          loadConfiguredOUs();
          if (selectedOU) setSelectedOU(undefined);
        }}
      />

      {/* Toggle-status confirm */}
      <ConfirmModal
        isOpen={statusConfirm.isOpen}
        // Closing in flight would look like a cancel although the request goes on.
        onClose={() => {
          if (!isConfirming) setStatusConfirm((c) => ({ ...c, isOpen: false }));
        }}
        onConfirm={executeToggleUserStatus}
        isConfirmLoading={isConfirming}
        title={statusConfirm.action === 'disable' ? 'Disable account?' : 'Enable account?'}
        message={
          statusConfirm.user ? (
            <>
              <strong>{statusConfirm.user.displayName || statusConfirm.user.samAccountName}</strong> (
              {statusConfirm.user.samAccountName}){' '}
              {statusConfirm.action === 'disable'
                ? 'cannot sign in until the account is enabled again.'
                : 'will be able to sign in again.'}
            </>
          ) : (
            ''
          )
        }
        confirmText={statusConfirm.action === 'disable' ? 'Disable' : 'Enable'}
        variant={statusConfirm.action === 'disable' ? 'danger' : 'primary'}
      />

      {/* Generic destructive / bulk confirm */}
      <ConfirmModal
        isOpen={genericConfirm.isOpen}
        onClose={() => {
          if (!isConfirming) closeGenericConfirm();
        }}
        onConfirm={genericConfirm.onConfirm}
        isConfirmLoading={isConfirming}
        title={genericConfirm.title}
        message={genericConfirm.message}
        variant={genericConfirm.variant}
        confirmText={genericConfirm.confirmText}
        requireTypedConfirmation={genericConfirm.requireTypedConfirmation}
        typedConfirmationPrompt={genericConfirm.typedConfirmationPrompt}
      />
    </div>
  );
}

export default function UsersPage() {
  return (
    <Suspense fallback={<UsersLoading />}>
      <UsersPageContent />
    </Suspense>
  );
}
