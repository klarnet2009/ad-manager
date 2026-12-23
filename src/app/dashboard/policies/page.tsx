'use client';

import { useState, useEffect, useCallback, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  Edit,
  FileText,
  Link as LinkIcon,
  RefreshCw,
  MoreHorizontal,
} from 'lucide-react';
import {
  IconButton,
  Select,
  Badge,
  DataTable,
  type TableColumn,
  PageHeader,
  DropdownMenu,
  DropdownMenuItem,
  Tooltip,
  useToast,
  Button,
  SearchField,
} from '@/components/ui';
import dynamic from 'next/dynamic';
import DateTime from '@/components/ui/DateTime';
import { csrfFetch } from '@/lib/utils/csrf-client';
import { usePermissions } from '@/lib/hooks/use-permissions';

const GPOLinkModal = dynamic(() => import('@/components/policies/GPOLinkModal'), { ssr: false });


type GPOStatus = 'All Enabled' | 'User Disabled' | 'Computer Disabled' | 'All Disabled';

interface GPLink {
  targetDN: string;
  targetName: string;
  enabled: boolean;
  enforced: boolean;
  order: number;
}

interface GPO {
  id: string;
  name: string;
  distinguishedName: string;
  description: string;
  status: GPOStatus;
  version: number;
  created: string;
  modified: string;
  domain: string;
  owner: string;
  /** null when the links could not be read */
  gpoLinks: GPLink[] | null;
}

function GPOAutoOpener({ onGPOFetch }: { onGPOFetch: (gpo: GPO) => void }) {
  const searchParams = useSearchParams();
  const id = searchParams.get('id');

  useEffect(() => {
    if (!id) return;
    csrfFetch(`/api/gpo/${encodeURIComponent(id)}`)
      .then((res) => {
        if (!res.ok) throw new Error('GPO not found');
        return res.json();
      })
      .then((gpo) => {
        if (gpo && !gpo.error) onGPOFetch(gpo);
      })
      .catch((err) => {
        console.error('Failed to auto-open GPO:', err);
      });
  }, [id, onGPOFetch]);

  return null;
}

const STATUS_LABELS: Record<GPOStatus, string> = {
  'All Enabled': 'All enabled',
  'User Disabled': 'User settings disabled',
  'Computer Disabled': 'Computer settings disabled',
  'All Disabled': 'All settings disabled',
};

/** Only an exception gets a badge. */
function StatusText({ status }: { status: GPOStatus }) {
  return status === 'All Enabled' ? (
    <span className="whitespace-nowrap text-sm text-[var(--color-text-secondary)]">{STATUS_LABELS[status]}</span>
  ) : (
    <Badge variant="warning" size="sm">{STATUS_LABELS[status]}</Badge>
  );
}

function PoliciesPageContent() {
  const router = useRouter();
  const { addToast } = useToast();
  const { can } = usePermissions();
  const canManage = can('canManageGroupPolicies');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [gpos, setGpos] = useState<GPO[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | GPOStatus>('all');
  const [sortBy, setSortBy] = useState<'name' | 'status' | 'modified' | 'links'>('name');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [selectedGPO, setSelectedGPO] = useState<GPO | null>(null);

  const loadGPOs = useCallback(async () => {
    try {
      setIsLoading(true);
      setLoadError(null);
      const response = await csrfFetch('/api/gpo');
      if (!response.ok) throw new Error('Check your connection, then try again.');
      const data = await response.json();
      setGpos(data.items || []);
    } catch (error) {
      console.error('Failed to load GPOs:', error);
      setLoadError(error instanceof Error ? error.message : 'Check your connection, then try again.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadGPOs();
  }, [loadGPOs]);

  const openViaQuery = useCallback(
    (gpo: GPO) => {
      router.push(`/dashboard/policies/${encodeURIComponent(gpo.id)}`);
    },
    [router]
  );

  const handleSort = (key: string, direction: 'asc' | 'desc') => {
    setSortBy(key as typeof sortBy);
    setSortOrder(direction);
  };

  const filteredGPOs = gpos.filter((gpo) => {
    const term = searchTerm.trim().toLowerCase();
    const matchesSearch =
      !term ||
      gpo.name?.toLowerCase().includes(term) ||
      gpo.description?.toLowerCase().includes(term);
    const matchesStatus = statusFilter === 'all' || gpo.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const sortedGPOs = [...filteredGPOs].sort((a, b) => {
    let aVal: any;
    let bVal: any;
    switch (sortBy) {
      case 'name':
        aVal = a.name?.toLowerCase() || '';
        bVal = b.name?.toLowerCase() || '';
        break;
      case 'status':
        aVal = a.status;
        bVal = b.status;
        break;
      case 'modified':
        aVal = a.modified ? new Date(a.modified).getTime() : 0;
        bVal = b.modified ? new Date(b.modified).getTime() : 0;
        break;
      case 'links':
        aVal = a.gpoLinks?.length || 0;
        bVal = b.gpoLinks?.length || 0;
        break;
      default:
        return 0;
    }
    if (aVal < bVal) return sortOrder === 'asc' ? -1 : 1;
    if (aVal > bVal) return sortOrder === 'asc' ? 1 : -1;
    return 0;
  });

  const handleLinkSave = async (linkData: {
    targetDN: string;
    enabled: boolean;
    enforced: boolean;
    order?: number;
  }) => {
    if (!selectedGPO) return;
    try {
      const response = await csrfFetch(
        `/api/gpo/${encodeURIComponent(selectedGPO.id)}/links`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(linkData),
        }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to link GPO. Try again.');
      if (data.warnings?.length > 0) {
        addToast('warning', `GPO linked, but: ${data.warnings.join('; ')}`, { isPersistent: true });
      } else {
        addToast('success', 'GPO linked successfully');
      }
      setLinkModalOpen(false);
      loadGPOs();
    } catch (error) {
      console.error('Failed to link GPO:', error);
      addToast('error', error instanceof Error ? error.message : 'Unable to link GPO. Try again.');
    }
  };

  const columns: TableColumn<GPO>[] = [
    {
      key: 'name',
      header: 'Name',
      sortable: true,
      render: (_value, gpo) => (
        <div className="min-w-0">
          <Link
            href={`/dashboard/policies/${encodeURIComponent(gpo.id)}`}
            // The hit area reaches past the text, so a name of one or two lines keeps its own height.
            className="inline-link relative text-sm font-medium text-[var(--color-text-primary)] after:absolute after:-inset-y-3 after:inset-x-0 after:content-[''] hover:text-[var(--color-text-link)] hover:underline md:after:hidden"
          >
            {gpo.name}
          </Link>
          {gpo.status !== 'All Enabled' && (
            <p className="mt-1 md:hidden">
              <StatusText status={gpo.status} />
            </p>
          )}
          {gpo.description && (
            <p className="text-xs text-[var(--color-text-tertiary)] truncate max-w-md mt-0.5">
              {gpo.description}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'links',
      header: 'Linked OUs',
      sortable: true,
      render: (_value, gpo) => {
        if (gpo.gpoLinks === null) {
          return (
            <span className="text-xs text-[var(--color-text-tertiary)]" title="The links could not be read. Refresh to try again.">
              Unknown
            </span>
          );
        }
        const links = gpo.gpoLinks ?? [];
        if (links.length === 0) {
          return <span className="text-xs text-[var(--color-text-tertiary)]">Not linked</span>;
        }
        const names = links.map((l) => l.targetName);
        const shown = names.slice(0, 2);
        const extra = names.length - shown.length;
        return (
          <Tooltip content={names.join(' · ')} side="top">
            <span className="block cursor-default">
              <span className="block text-sm break-words text-[var(--color-text-secondary)] md:max-w-[320px] md:truncate">
                {shown.join(', ')}{extra > 0 ? ` +${extra}` : ''}
              </span>
            </span>
          </Tooltip>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      mobilePriority: 'hidden',
      render: (_value, gpo) => <StatusText status={gpo.status} />,
    },
    {
      key: 'modified',
      header: 'Modified',
      sortable: true,
      numeric: true,
      mobilePriority: 'hidden',
      render: (_value, gpo) => (
        <span className="text-sm text-[var(--color-text-secondary)] tabular-nums">
          <DateTime value={gpo.modified} />
        </span>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      width: '48px',
      render: (_value, gpo) => (
        <div onClick={(e) => e.stopPropagation()} className="flex justify-end">
          <DropdownMenu
            align="end"
            aria-label={`Actions for ${gpo.name}`}
            trigger={
              <IconButton
                variant="ghost"
                size="sm"
                icon={<MoreHorizontal className="h-4 w-4" />}
                aria-label={`Actions for ${gpo.name}`}
              />
            }
          >
            {canManage ? (
              <>
                <DropdownMenuItem
                  icon={<Edit className="h-4 w-4" />}
                  onSelect={() =>
                    router.push(`/dashboard/policies/${encodeURIComponent(gpo.id)}/edit`)
                  }
                >
                  Edit
                </DropdownMenuItem>
                <DropdownMenuItem
                  icon={<LinkIcon className="h-4 w-4" />}
                  // The dialog would overwrite the options of a link that it does not know.
                  disabled={gpo.gpoLinks === null}
                  onSelect={() => {
                    setSelectedGPO(gpo);
                    setLinkModalOpen(true);
                  }}
                >
                  Link to OU
                </DropdownMenuItem>
              </>
            ) : (
              <DropdownMenuItem
                icon={<FileText className="h-4 w-4" />}
                onSelect={() => openViaQuery(gpo)}
              >
                View
              </DropdownMenuItem>
            )}
          </DropdownMenu>
        </div>
      ),
    },
  ];

  const loadedOnce = gpos.length > 0;
  const hasActiveFilters = searchTerm.trim().length > 0 || statusFilter !== 'all';
  const total = `${gpos.length} ${gpos.length === 1 ? 'policy' : 'policies'}`;
  const totalLabel =
    isLoading && !loadedOnce
      ? 'Loading…'
      : loadError
        ? undefined
        : hasActiveFilters
          ? `${filteredGPOs.length} of ${total}`
          : total;

  return (
    <div>
      <Suspense fallback={null}>
        <GPOAutoOpener onGPOFetch={openViaQuery} />
      </Suspense>

      <PageHeader
        title="Group Policies"
        subtitle={totalLabel && <span className="tabular-nums">{totalLabel}</span>}
        actions={
            <Button
              variant="outline"
              leftIcon={<RefreshCw className="h-4 w-4" />}
              isLoading={isLoading && loadedOnce}
              onClick={loadGPOs}
            >
              Refresh
            </Button>
        }
      />

      <div className="mb-3 mt-6 flex items-center gap-3">
        <SearchField
          label="Search policies"
          value={searchTerm}
          onChange={setSearchTerm}
          className="min-w-0 flex-1 md:w-72 md:flex-none"
        />
        <Select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
          containerClassName="w-36 flex-none md:w-48"
        >
          <option value="all">All statuses</option>
          {Object.entries(STATUS_LABELS).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </Select>
      </div>

      <DataTable<GPO>
        columns={columns}
        data={sortedGPOs}
        keyExtractor={(gpo) => gpo.id}
        isLoading={isLoading && !loadedOnce}
        error={loadError}
        errorTitle="Group Policies could not be loaded"
        onRetry={loadGPOs}
        onSort={handleSort}
        sortKey={sortBy}
        sortDirection={sortOrder}
        emptyMessage={hasActiveFilters ? 'No policies match' : 'No Group Policies yet'}
        emptyAction={
          hasActiveFilters
            ? {
                label: 'Clear filters',
                onClick: () => {
                  setSearchTerm('');
                  setStatusFilter('all');
                },
              }
            : undefined
        }
        emptyDescription={
          hasActiveFilters
            ? 'Clear the search or choose "All statuses".'
            : 'Create policies in the Group Policy Management Console.'
        }
      />

      <GPOLinkModal
        isOpen={linkModalOpen}
        onClose={() => {
          setLinkModalOpen(false);
          setSelectedGPO(null);
        }}
        gpo={selectedGPO}
        onSave={handleLinkSave}
      />
    </div>
  );
}

export default function PoliciesPage() {
  return (
    <Suspense fallback={null}>
      <PoliciesPageContent />
    </Suspense>
  );
}
