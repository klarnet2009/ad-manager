'use client';

import { useState, useEffect, use, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  FileText,
  Edit,
  Trash2,
  Link as LinkIcon,
  Copy,
  MoreHorizontal,
  Plus,
} from 'lucide-react';
import DateTime from '@/components/ui/DateTime';
import {
  Button,
  IconButton,
  Badge,
  Card,
  CardBody,
  Tabs,
  PageHeader,
  Breadcrumb,
  DropdownMenu,
  DropdownMenuItem,
  ConfirmModal,
  EmptyState,
  ErrorState,
  Alert,
  Switch,
  SkeletonText,
  SkeletonField,
  useToast,
} from '@/components/ui';
import dynamic from 'next/dynamic';
import { csrfFetch } from '@/lib/utils/csrf-client';
import { usePermissions } from '@/lib/hooks/use-permissions';

const GPOLinkModal = dynamic(() => import('@/components/policies/GPOLinkModal'), { ssr: false });


type GPOStatus = 'All Enabled' | 'User Disabled' | 'Computer Disabled' | 'All Disabled';

interface GPLink {
  targetDN: string;
  targetName: string;
  targetType?: 'domain' | 'ou' | 'unknown';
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
  sysvolPath: string;
  machineSettings?: string[];
  userSettings?: string[];
  /** null when the links could not be read */
  gpoLinks: GPLink[] | null;
}

const DETAIL_TABS = [
  { value: 'general', label: 'General' },
  { value: 'settings', label: 'Settings' },
  { value: 'linked-ous', label: 'Linked OUs' },
  { value: 'history', label: 'History' },
];

const HISTORY_ACTION_LABELS: Record<string, string> = {
  gpo_created: 'Created',
  gpo_modified: 'Modified',
  gpo_deleted: 'Deleted',
  gpo_linked: 'Linked',
  gpo_unlinked: 'Unlinked',
  gpo_link_modified: 'Link changed',
};

const STATUS_LABELS: Record<GPOStatus, string> = {
  'All Enabled': 'All enabled',
  'User Disabled': 'User settings disabled',
  'Computer Disabled': 'Computer settings disabled',
  'All Disabled': 'All settings disabled',
};

function Fact({ label, wide, children }: { label: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className={wide ? 'min-w-0 md:col-span-2' : 'min-w-0'}>
      <dt className="text-xs text-[var(--color-text-tertiary)]">{label}</dt>
      <dd className="mt-0.5 text-sm break-words text-[var(--color-text-primary)]">{children}</dd>
    </div>
  );
}

const noteClass = 'text-sm text-[var(--color-text-secondary)] max-w-prose';

export default function GPODetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const resolvedParams = use(params);
  const router = useRouter();
  const { addToast } = useToast();
  const { can } = usePermissions();
  const canManage = can('canManageGroupPolicies');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [gpo, setGpo] = useState<GPO | null>(null);
  const [activeTab, setActiveTab] = useState('general');
  const [linkModalOpen, setLinkModalOpen] = useState(false);

  // Which link rows are mid-mutation (keyed by targetDN) so their
  // toggles/unlink disable while the request is in flight.
  const [busyLinks, setBusyLinks] = useState<Set<string>>(new Set());

  // Change history (app-recorded audit entries for this policy).
  interface HistoryEntry {
    id: string;
    timestamp: string;
    action: string;
    performedBy: string;
    details?: string;
    severity?: string;
  }
  const [history, setHistory] = useState<HistoryEntry[] | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    variant?: 'danger' | 'warning' | 'primary';
    confirmText?: string;
    onConfirm: () => void | Promise<void>;
  }>({ isOpen: false, title: '', message: '', onConfirm: () => {} });

  const closeConfirmModal = () => setConfirmModal((c) => ({ ...c, isOpen: false }));

  const loadGPO = useCallback(async () => {
    try {
      setIsLoading(true);
      setLoadError(null);
      const response = await csrfFetch(`/api/gpo/${encodeURIComponent(resolvedParams.id)}`);
      if (!response.ok) throw new Error('Unable to load Group Policy. Check your connection and try again.');
      const data = await response.json();
      setGpo(data);
    } catch (error) {
      console.error('Failed to load GPO:', error);
      setLoadError(error instanceof Error ? error.message : 'Unable to load Group Policy. Check your connection and try again.');
    } finally {
      setIsLoading(false);
    }
  }, [resolvedParams.id]);

  useEffect(() => {
    if (resolvedParams.id === 'new') {
      router.replace('/dashboard/policies');
      return;
    }
    loadGPO();
  }, [resolvedParams.id, loadGPO, router]);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const response = await csrfFetch(`/api/gpo/${encodeURIComponent(resolvedParams.id)}/history`);
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.success === false) {
        throw new Error(data.error || 'Failed to load history');
      }
      setHistory(Array.isArray(data.data) ? data.data : []);
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : 'Failed to load history');
    } finally {
      setHistoryLoading(false);
    }
  }, [resolvedParams.id]);

  // Lazy-load history only when the tab is first opened.
  useEffect(() => {
    // historyError stops the effect from retrying a failed load for ever.
    if (activeTab === 'history' && history === null && !historyLoading && !historyError && resolvedParams.id !== 'new') {
      loadHistory();
    }
  }, [activeTab, history, historyLoading, historyError, loadHistory, resolvedParams.id]);

  const handleLinkSave = async (linkData: {
    targetDN: string;
    enabled: boolean;
    enforced: boolean;
    order?: number;
  }) => {
    if (!gpo) return;
    try {
      const response = await csrfFetch(`/api/gpo/${encodeURIComponent(gpo.id)}/links`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(linkData),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to link GPO. Try again.');
      if (data.warnings?.length > 0) {
        addToast('warning', `GPO linked, but: ${data.warnings.join('; ')}`, { isPersistent: true });
      } else {
        addToast('success', 'GPO linked successfully');
      }
      setLinkModalOpen(false);
      setHistory(null); // a new audit entry was recorded — reload on next History view
      await loadGPO();
    } catch (error) {
      console.error('Failed to link GPO:', error);
      addToast('error', error instanceof Error ? error.message : 'Unable to link GPO. Try again.');
    }
  };

  const withLinkBusy = async (targetDN: string, fn: () => Promise<void>) => {
    setBusyLinks((prev) => new Set(prev).add(targetDN));
    try {
      await fn();
    } finally {
      setBusyLinks((prev) => {
        const next = new Set(prev);
        next.delete(targetDN);
        return next;
      });
    }
  };

  // Toggle an existing link's enabled/enforced state in place.
  const handleToggleLink = (
    targetDN: string,
    change: { enabled?: boolean; enforced?: boolean },
  ) => {
    if (!gpo) return;
    void withLinkBusy(targetDN, async () => {
      try {
        const response = await csrfFetch(`/api/gpo/${encodeURIComponent(gpo.id)}/links`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ targetDN, ...change }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || data.success === false) {
          throw new Error(data.error || 'Failed to update link');
        }
        if (data.warnings?.length > 0) {
          addToast('warning', `Link updated, but: ${data.warnings.join('; ')}`, { isPersistent: true });
        }
        // The PATCH returns the fresh assignment list — apply it without a full reload.
        if (Array.isArray(data.data)) {
          setGpo((prev) => (prev ? { ...prev, gpoLinks: data.data } : prev));
        } else {
          await loadGPO();
        }
        setHistory(null); // link state changed → a new audit entry exists
      } catch (error) {
        console.error('Failed to toggle GPO link:', error);
        addToast('error', error instanceof Error ? error.message : 'Failed to update link');
        await loadGPO();
      }
    });
  };

  // Unlink the policy from one OU (with confirmation).
  const handleUnlink = (targetDN: string, targetName: string) => {
    if (!gpo) return;
    const gpoId = gpo.id;
    setConfirmModal({
      isOpen: true,
      title: 'Unlink from OU',
      message: `Remove the link between "${gpo.name}" and "${targetName}"? The policy itself is not deleted — only its link to this OU.`,
      variant: 'warning',
      confirmText: 'Unlink',
      onConfirm: async () => {
        closeConfirmModal();
        await withLinkBusy(targetDN, async () => {
          try {
            const response = await csrfFetch(
              `/api/gpo/${encodeURIComponent(gpoId)}/links?targetDN=${encodeURIComponent(targetDN)}`,
              { method: 'DELETE' },
            );
            const data = await response.json().catch(() => ({}));
            if (!response.ok || data.success === false) {
              throw new Error(data.error || 'Failed to unlink');
            }
            addToast('success', `Unlinked from "${targetName}"`);
            setHistory(null); // an unlink audit entry was recorded
            await loadGPO();
          } catch (error) {
            console.error('Failed to unlink GPO:', error);
            addToast('error', error instanceof Error ? error.message : 'Failed to unlink');
          }
        });
      },
    });
  };

  const handleCopyPath = async (path: string) => {
    if (!path) return;
    // navigator.clipboard is undefined over plain HTTP, so the call itself can throw.
    try {
      await navigator.clipboard.writeText(path);
      addToast('success', 'SYSVOL path copied');
    } catch {
      addToast('error', 'Copy failed. Select the path and copy it.');
    }
  };

  if (resolvedParams.id === 'new') return null;

  // A reload after a link change keeps the page on screen.
  if (isLoading && !gpo) {
    return (
      <div>
        <PageHeader
          title="Loading…"
          breadcrumb={
            <Breadcrumb
              items={[
                { label: 'Group Policies', href: '/dashboard/policies' },
                { label: '…' },
              ]}
            />
          }
        />
        <Card padding="lg" className="mt-6">
          <SkeletonField />
          <div className="mt-4">
            <SkeletonField />
          </div>
          <div className="mt-4">
            <SkeletonText lines={3} />
          </div>
        </Card>
      </div>
    );
  }

  if (loadError && !gpo) {
    return (
      <div>
        <PageHeader
          title="Group Policy"
          breadcrumb={
            <Breadcrumb
              items={[
                { label: 'Group Policies', href: '/dashboard/policies' },
                { label: 'Error' },
              ]}
            />
          }
        />
        <div className="mt-6">
          <ErrorState message={loadError} onRetry={loadGPO} />
        </div>
      </div>
    );
  }

  if (!gpo) {
    return (
      <div>
        <PageHeader
          title="Group Policy not found"
          breadcrumb={
            <Breadcrumb
              items={[
                { label: 'Group Policies', href: '/dashboard/policies' },
                { label: 'Not found' },
              ]}
            />
          }
        />
        <EmptyState
          icon={<FileText className="h-7 w-7" />}
          title="Group Policy not found"
          description="The requested Group Policy could not be found."
          variant="card"
          className="mt-6"
          primaryAction={{
            label: 'Back to Policies',
            onClick: () => router.push('/dashboard/policies'),
          }}
        />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title={gpo.name}
        subtitle={<span className="font-mono text-xs break-all">{gpo.distinguishedName}</span>}
        breadcrumb={
          <Breadcrumb
            items={[
              { label: 'Group Policies', href: '/dashboard/policies' },
              { label: gpo.name },
            ]}
          />
        }
        actions={
          <>
            {canManage && (
              <Button
                variant="outline"
                leftIcon={<Edit className="h-4 w-4" />}
                onClick={() =>
                  router.push(`/dashboard/policies/${encodeURIComponent(gpo.id)}/edit`)
                }
              >
                Edit
              </Button>
            )}
            <DropdownMenu
              align="end"
              aria-label="More policy actions"
              trigger={
                <IconButton
                  variant="outline"
                  size="md"
                  icon={<MoreHorizontal className="h-4 w-4" />}
                  aria-label="More actions"
                />
              }
            >
              {canManage && (
                <DropdownMenuItem
                  icon={<LinkIcon className="h-4 w-4" />}
                  // The dialog would overwrite the options of a link that it does not know.
                  disabled={gpo.gpoLinks === null}
                  onSelect={() => setLinkModalOpen(true)}
                >
                  Link to OU
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                icon={<Copy className="h-4 w-4" />}
                onSelect={() => handleCopyPath(gpo.sysvolPath)}
              >
                Copy SYSVOL path
              </DropdownMenuItem>
            </DropdownMenu>
          </>
        }
      />

      {loadError && (
        <Alert
          variant="error"
          className="mt-4"
          title="Could not reload this policy"
          description={loadError}
          action={<Button size="sm" variant="outline" onClick={loadGPO}>Try again</Button>}
        />
      )}

      <Tabs
        className="mt-6"
        tabs={DETAIL_TABS.filter((tab) => tab.value !== 'history' || can('canViewAuditLogs'))}
        value={activeTab}
        onValueChange={setActiveTab}
        aria-label="Group Policy detail"
      >
        {activeTab === 'general' && (
          <Card padding="md" className="mt-3">
            <dl className="grid grid-cols-1 gap-x-6 gap-y-4 md:grid-cols-2">
              <Fact label="Status">
                {gpo.status === 'All Enabled' ? (
                  STATUS_LABELS[gpo.status]
                ) : (
                  <Badge variant="warning" size="sm">{STATUS_LABELS[gpo.status]}</Badge>
                )}
              </Fact>
              <Fact label="Version">
                <span className="tabular-nums">{gpo.version}</span>
              </Fact>
              <Fact label="Description" wide>{gpo.description || '—'}</Fact>
              <Fact label="Created"><DateTime value={gpo.created} /></Fact>
              <Fact label="Modified"><DateTime value={gpo.modified} /></Fact>
              <Fact label="Domain">{gpo.domain || '—'}</Fact>
              {gpo.owner && <Fact label="Owner">{gpo.owner}</Fact>}
              {gpo.sysvolPath && (
                <Fact label="SYSVOL path" wide>
                  <span className="flex items-center gap-2">
                    <code className="font-mono text-xs break-all">{gpo.sysvolPath}</code>
                    <IconButton
                      variant="ghost"
                      size="sm"
                      icon={<Copy className="h-4 w-4" />}
                      aria-label="Copy SYSVOL path"
                      onClick={() => handleCopyPath(gpo.sysvolPath)}
                    />
                  </span>
                </Fact>
              )}
            </dl>
          </Card>
        )}

        {activeTab === 'settings' && (
          <div className="mt-3 space-y-3">
            <p className={noteClass}>
              Setting categories this policy configures. View and edit the values in the Group
              Policy Management Console.
            </p>
            <Card padding="none">
            <CardBody className="space-y-5">
              {(() => {
                const machine = gpo.machineSettings ?? [];
                const user = gpo.userSettings ?? [];
                if (machine.length === 0 && user.length === 0) {
                  return (
                    <EmptyState
                      title="No configured settings"
                      description="This policy configures nothing yet."
                      variant="compact"
                    />
                  );
                }
                const Section = ({ label, items }: { label: string; items: string[] }) => (
                  <div>
                    <h2 className="mb-2 text-sm font-semibold text-[var(--color-text-primary)]">
                      {label} <span className="font-normal tabular-nums text-[var(--color-text-secondary)]">({items.length})</span>
                    </h2>
                    {items.length > 0 ? (
                      <ul className="flex flex-wrap gap-2">
                        {items.map((name) => (
                          <li key={name}>
                            <Badge variant="neutral" size="sm">{name}</Badge>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-[var(--color-text-tertiary)]">None</p>
                    )}
                  </div>
                );
                return (
                  <>
                    <Section label="Computer configuration" items={machine} />
                    <Section label="User configuration" items={user} />
                  </>
                );
              })()}
            </CardBody>
            </Card>
          </div>
        )}

        {activeTab === 'linked-ous' && (
          <div className="mt-3 space-y-3">
            {canManage && (gpo.gpoLinks?.length ?? 0) > 0 && (
              <div className="flex justify-end">
                <Button
                  size="sm"
                  variant="outline"
                  leftIcon={<Plus className="h-4 w-4" />}
                  onClick={() => setLinkModalOpen(true)}
                >
                  Link to OU
                </Button>
              </div>
            )}
            {gpo.gpoLinks === null ? (
              <ErrorState
                title="The links could not be read"
                message="This policy may be linked. Try again to see where."
                onRetry={loadGPO}
              />
            ) : gpo.gpoLinks?.length > 0 ? (
              <Card padding="none">
                <ul className="divide-y divide-[var(--color-border-primary)]">
                  {gpo.gpoLinks.map((link, index) => {
                    const busy = busyLinks.has(link.targetDN);
                    return (
                      <li
                        key={`${link.targetDN}-${index}`}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium break-words text-[var(--color-text-primary)]">
                            {link.targetName}
                            <span className="ms-2 text-xs font-normal tabular-nums text-[var(--color-text-tertiary)]">
                              {link.targetType === 'domain' ? 'Domain, ' : ''}Link order {link.order}
                            </span>
                          </p>
                          <p className="font-mono text-xs break-all text-[var(--color-text-tertiary)]">
                            {link.targetDN}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-4">
                          <Switch
                            id={`enabled-${index}`}
                            label="Enabled"
                            checked={link.enabled}
                            disabled={busy || !canManage}
                            onChange={(e) =>
                              handleToggleLink(link.targetDN, { enabled: e.target.checked })
                            }
                          />
                          <Switch
                            id={`enforced-${index}`}
                            label="Enforced"
                            checked={link.enforced}
                            disabled={busy || !canManage}
                            onChange={(e) =>
                              handleToggleLink(link.targetDN, { enforced: e.target.checked })
                            }
                          />
                          {canManage && <IconButton
                            variant="ghost"
                            size="sm"
                            disabled={busy}
                            icon={<Trash2 className="h-4 w-4" />}
                            aria-label={`Unlink from ${link.targetName}`}
                            title="Unlink"
                            onClick={() => handleUnlink(link.targetDN, link.targetName)}
                          />}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </Card>
            ) : (
              <EmptyState
                title="Not linked"
                description="Link this policy to an organizational unit so it applies to the objects there."
                variant="card"
                primaryAction={
                  canManage ? { label: 'Link to OU', onClick: () => setLinkModalOpen(true) } : undefined
                }
              />
            )}
          </div>
        )}

        {activeTab === 'history' && (
          <div className="mt-3 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <p className={noteClass}>
                Changes made through this application. Changes made in GPMC or PowerShell are not
                recorded here.
              </p>
              <Button size="sm" variant="outline" className="flex-none" onClick={loadHistory} isLoading={historyLoading}>
                Refresh
              </Button>
            </div>
            {historyError ? (
              <ErrorState message={historyError} onRetry={loadHistory} />
            ) : history === null ? (
              <SkeletonText lines={4} />
            ) : history.length > 0 ? (
              <Card padding="none">
                <ul className="divide-y divide-[var(--color-border-primary)]">
                  {history.map((entry) => (
                    <li key={entry.id} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 px-4 py-3">
                      <div className="min-w-0">
                        <p className="text-sm text-[var(--color-text-primary)]">
                          <span className="font-medium">{HISTORY_ACTION_LABELS[entry.action] ?? entry.action}</span>
                          <span className="text-[var(--color-text-secondary)]"> by {entry.performedBy}</span>
                        </p>
                        {entry.details && (
                          <p className="mt-0.5 text-xs break-words text-[var(--color-text-tertiary)]">{entry.details}</p>
                        )}
                      </div>
                      <span className="text-xs whitespace-nowrap tabular-nums text-[var(--color-text-tertiary)]">
                        <DateTime value={entry.timestamp} />
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            ) : (
              <EmptyState
                title="No recorded changes"
                description="Edits and link changes made here will be listed with who made them."
                variant="card"
              />
            )}
          </div>
        )}
      </Tabs>

      <GPOLinkModal
        isOpen={linkModalOpen}
        onClose={() => setLinkModalOpen(false)}
        gpo={gpo}
        onSave={handleLinkSave}
      />

      <ConfirmModal
        isOpen={confirmModal.isOpen}
        onClose={closeConfirmModal}
        onConfirm={confirmModal.onConfirm}
        title={confirmModal.title}
        message={confirmModal.message}
        variant={confirmModal.variant}
        confirmText={confirmModal.confirmText}
      />
    </div>
  );
}
