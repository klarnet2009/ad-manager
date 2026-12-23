'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  Plus,
  Trash2,
  MoreHorizontal,
  Pencil,
  RefreshCw,
} from 'lucide-react';
import {
  Button,
  IconButton,
  Badge,
  Tabs,
  PageHeader,
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuSeparator,
  ConfirmModal,
  Alert,
  EmptyState,
  ErrorState,
  DataTable,
  type TableColumn,
  Modal,
  Input,
  useToast,
} from '@/components/ui';
import DateTime from '@/components/ui/DateTime';
import { csrfFetch } from '@/lib/utils/csrf-client';
import { usePermissions } from '@/lib/hooks/use-permissions';

interface Passkey {
  id: string;
  deviceType: string;
  createdAt: string;
  lastUsedAt: string | null;
  transports: string | null;
  aaguid?: string | null;
  providerName?: string | null;
  webAuthnUserId?: string;
}

interface ActivityEvent {
  id: string;
  timestamp: string;
  action: string;
  severity?: string;
  performedBy?: string;
  objectName?: string;
  ipAddress?: string;
  details?: Record<string, unknown> | null;
}

const AUTH_ACTIONS = ['login', 'login_success', 'login_failed', 'logout', 'account_locked'];

const TABS = [
  { value: 'passkeys', label: 'Passkeys' },
  { value: 'activity', label: 'Activity' },
];

const ACTION_LABELS: Record<string, string> = {
  login: 'Signed in',
  login_success: 'Signed in',
  login_failed: 'Sign-in failed',
  logout: 'Signed out',
  account_locked: 'Account locked',
};

function deviceLabel(p: Passkey): string {
  if (p.providerName) return p.providerName;
  return p.deviceType === 'singleDevice' ? 'Device-bound passkey' : 'Cross-platform passkey';
}

function parseTransports(value: string | null): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed.map(String);
  } catch {
    /* fall through */
  }
  return value
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
}

export default function SecurityPage() {
  const { addToast } = useToast();
  const { can } = usePermissions();
  const tabs = TABS.filter((t) => t.value !== 'activity' || can('canViewAuditLogs'));
  const [activeTab, setActiveTab] = useState<'passkeys' | 'activity'>('passkeys');

  // ── Passkeys state ─────────────────────────────────────────────────────────
  const [passkeys, setPasskeys] = useState<Passkey[]>([]);
  const [isLoadingPasskeys, setIsLoadingPasskeys] = useState(true);
  const [passkeyError, setPasskeyError] = useState<string | null>(null);
  const [isRegistering, setIsRegistering] = useState(false);
  const [passkeyBlocker, setPasskeyBlocker] = useState<null | 'ip-host' | 'unsupported'>(null);
  const [renamePasskey, setRenamePasskey] = useState<Passkey | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [isRenaming, setIsRenaming] = useState(false);

  // ── Activity state ─────────────────────────────────────────────────────────
  // null until the first load finishes, so nothing claims "no activity" early.
  const [activity, setActivity] = useState<ActivityEvent[] | null>(null);
  const [isLoadingActivity, setIsLoadingActivity] = useState(false);
  const [activityError, setActivityError] = useState<string | null>(null);

  // ── Confirm modal ──────────────────────────────────────────────────────────
  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    variant?: 'danger' | 'warning' | 'primary';
    confirmText?: string;
    onConfirm: () => void | Promise<void>;
  }>({ isOpen: false, title: '', message: '', onConfirm: () => {} });
  const closeConfirmModal = () => setConfirmModal((c) => ({ ...c, isOpen: false }));

  // ── Passkey detection ──────────────────────────────────────────────────────
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const hostname = window.location.hostname;
    const isIPv4 = /^\d+\.\d+\.\d+\.\d+$/.test(hostname);
    const hasWebAuthn = typeof window.PublicKeyCredential !== 'undefined';
    if (isIPv4) setPasskeyBlocker('ip-host');
    else if (!hasWebAuthn) setPasskeyBlocker('unsupported');
    else setPasskeyBlocker(null);
  }, []);

  const fetchPasskeys = useCallback(async () => {
    try {
      setIsLoadingPasskeys(true);
      setPasskeyError(null);
      const res = await csrfFetch('/api/auth/webauthn/passkeys');
      if (!res.ok) throw new Error('Unable to load passkeys. Check your connection and try again.');
      const data = await res.json();
      setPasskeys(data.passkeys || []);
    } catch (error) {
      console.error('Failed to fetch passkeys:', error);
      setPasskeyError(error instanceof Error ? error.message : 'Unable to load passkeys. Check your connection and try again.');
    } finally {
      setIsLoadingPasskeys(false);
    }
  }, []);

  useEffect(() => {
    fetchPasskeys();
  }, [fetchPasskeys]);

  const fetchActivity = useCallback(async () => {
    try {
      setIsLoadingActivity(true);
      setActivityError(null);
      // The app's own log: the WinRM events route is unavailable on a default install.
      const res = await csrfFetch('/api/audit?days=30&source=ldap');
      if (!res.ok) throw new Error('Unable to load activity. Check your connection and try again.');
      const data = await res.json();
      const items: ActivityEvent[] = Array.isArray(data) ? data : (data.items ?? []);
      setActivity(items.filter((e) => AUTH_ACTIONS.includes(e.action)).slice(0, 50));
    } catch (error) {
      console.error('Failed to load activity:', error);
      setActivityError(error instanceof Error ? error.message : 'Unable to load activity. Check your connection and try again.');
    } finally {
      setIsLoadingActivity(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'activity' && !activity?.length && !isLoadingActivity) {
      fetchActivity();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  const handleRegisterPasskey = async () => {
    try {
      setIsRegistering(true);
      const optionsRes = await csrfFetch('/api/auth/webauthn/register/options', {
        method: 'POST',
      });
      if (!optionsRes.ok) throw new Error('Unable to get registration options. Check your connection and try again.');
      const options = await optionsRes.json();
      if (options.error) throw new Error(options.error);

      const PKC = PublicKeyCredential as any;
      if (typeof PKC.parseCreationOptionsFromJSON !== 'function') {
        throw new Error('This browser does not support the required WebAuthn APIs.');
      }
      let attResp: any;
      try {
        const publicKey = PKC.parseCreationOptionsFromJSON(options);
        const cred = (await navigator.credentials.create({ publicKey })) as PublicKeyCredential | null;
        if (!cred) throw new Error('User cancelled passkey registration');
        attResp = cred.toJSON();
      } catch (err: any) {
        if (err?.name === 'NotAllowedError') {
          throw new Error('Passkey registration was cancelled.');
        } else if (err?.name === 'InvalidStateError') {
          throw new Error('This authenticator is already registered.');
        }
        throw err;
      }

      const verifyRes = await csrfFetch('/api/auth/webauthn/register/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(attResp),
      });
      const verification = await verifyRes.json();

      if (verifyRes.ok && verification.verified) {
        addToast('success', 'Passkey registered. You can now use it to sign in.');
        fetchPasskeys();
      } else {
        throw new Error(verification.error || 'Unable to verify passkey on server. Try again.');
      }
    } catch (error) {
      console.error('Passkey registration error:', error);
      addToast(
        'error',
        error instanceof Error ? error.message : 'Passkey registration failed'
      );
    } finally {
      setIsRegistering(false);
    }
  };

  const handleDeletePasskey = (passkey: Passkey) => {
    setConfirmModal({
      isOpen: true,
      title: 'Delete passkey',
      message:
        'You will no longer be able to use this passkey to sign in. This action cannot be undone.',
      variant: 'danger',
      confirmText: 'Delete passkey',
      onConfirm: async () => {
        try {
          const res = await csrfFetch(`/api/auth/webauthn/passkeys/${passkey.id}`, {
            method: 'DELETE',
          });
          if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            throw new Error(data.error || 'Unable to delete passkey. Try again.');
          }

          // Best-effort credential signal (prunes OS autofill)
          const remaining = passkeys.filter((p) => p.id !== passkey.id);
          if (
            passkey.webAuthnUserId &&
            typeof PublicKeyCredential !== 'undefined' &&
            'signalAllAcceptedCredentials' in PublicKeyCredential
          ) {
            try {
              await (PublicKeyCredential as any).signalAllAcceptedCredentials({
                rpId: location.hostname,
                userId: passkey.webAuthnUserId,
                allAcceptedCredentialIds: remaining.map((p) => p.id),
              });
            } catch (signalErr) {
              console.debug('signalAllAcceptedCredentials skipped:', signalErr);
            }
          }

          addToast('success', 'Passkey deleted');
          fetchPasskeys();
        } catch (error) {
          console.error('Delete passkey error:', error);
          addToast(
            'error',
            error instanceof Error ? error.message : 'Unable to delete passkey. Try again.'
          );
        }
        closeConfirmModal();
      },
    });
  };

  const handleStartRename = (passkey: Passkey) => {
    setRenamePasskey(passkey);
    setRenameValue(deviceLabel(passkey));
  };

  const handleSubmitRename = async () => {
    if (!renamePasskey) return;
    try {
      setIsRenaming(true);
      const res = await csrfFetch(
        `/api/auth/webauthn/passkeys/${renamePasskey.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: renameValue.trim() }),
        }
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Unable to rename passkey. Try again.');
      }
      addToast('success', 'Passkey renamed');
      setRenamePasskey(null);
      fetchPasskeys();
    } catch (error) {
      console.error('Rename passkey error:', error);
      addToast(
        'error',
        error instanceof Error ? error.message : 'Unable to rename passkey. Try again.'
      );
    } finally {
      setIsRenaming(false);
    }
  };

  // ── Passkeys table columns ─────────────────────────────────────────────────
  const dateCell = (value: string | null, empty?: string) => (
    <span className="text-sm tabular-nums text-[var(--color-text-secondary)]">
      <DateTime value={value} empty={empty} />
    </span>
  );

  const passkeyColumns: TableColumn<Passkey>[] = [
    {
      key: 'name',
      header: 'Name',
      render: (_v, p) => (
        <span className="text-sm font-medium break-words text-[var(--color-text-primary)]">
          {deviceLabel(p)}
        </span>
      ),
    },
    {
      key: 'transports',
      header: 'Connects by',
      mobilePriority: 'hidden',
      render: (_v, p) => (
        <span className="text-sm text-[var(--color-text-secondary)]">
          {parseTransports(p.transports).join(', ') || '—'}
        </span>
      ),
    },
    { key: 'createdAt', header: 'Added', numeric: true, render: (_v, p) => dateCell(p.createdAt) },
    { key: 'lastUsedAt', header: 'Last used', numeric: true, render: (_v, p) => dateCell(p.lastUsedAt, 'Never') },
    {
      key: 'actions',
      header: '',
      align: 'right',
      width: '48px',
      render: (_v, p) => (
        <div className="flex justify-end">
          <DropdownMenu
            align="end"
            aria-label={`Actions for ${deviceLabel(p)}`}
            trigger={
              <IconButton
                variant="ghost"
                size="sm"
                icon={<MoreHorizontal className="h-4 w-4" />}
                aria-label={`Actions for ${deviceLabel(p)}`}
              />
            }
          >
            <DropdownMenuItem
              icon={<Pencil className="h-4 w-4" />}
              onSelect={() => handleStartRename(p)}
            >
              Rename
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              icon={<Trash2 className="h-4 w-4" />}
              variant="danger"
              onSelect={() => handleDeletePasskey(p)}
            >
              Delete
            </DropdownMenuItem>
          </DropdownMenu>
        </div>
      ),
    },
  ];

  // A lockout is performed by SYSTEM; the account is the object.
  const accountOf = (ev: ActivityEvent) =>
    (ev.action === 'account_locked' || ev.action === 'login_failed' ? ev.objectName : ev.performedBy) || '—';

  // ── Activity columns ───────────────────────────────────────────────────────
  const activityColumns: TableColumn<ActivityEvent>[] = [
    {
      key: 'action',
      header: 'Action',
      render: (_v, ev) => {
        const severity = (ev.severity || '').toLowerCase();
        const bad = severity === 'error' || severity === 'critical';
        return (
          <span className="inline-flex flex-wrap items-center gap-x-2">
            <span className="text-sm font-medium text-[var(--color-text-primary)]">
              {ACTION_LABELS[ev.action] ?? ev.action}
            </span>
            {(bad || severity === 'warning') && (
              <Badge variant={bad ? 'error' : 'warning'} size="xs">
                {bad ? 'Critical' : 'Warning'}
              </Badge>
            )}
            <span className="basis-full font-normal text-[var(--color-text-secondary)] md:hidden">
              {accountOf(ev)} · <DateTime value={ev.timestamp} />
            </span>
          </span>
        );
      },
    },
    {
      key: 'performedBy',
      mobilePriority: 'hidden',
      header: 'Account',
      render: (_v, ev) => (
        <span className="text-sm break-words text-[var(--color-text-secondary)]">
          {accountOf(ev)}
        </span>
      ),
    },
    {
      key: 'ipAddress',
      mobilePriority: 'hidden',
      header: 'Source IP',
      render: (_v, ev) => (
        <span className="text-sm font-mono text-[var(--color-text-secondary)]">
          {ev.ipAddress || <span className="font-sans">—</span>}
        </span>
      ),
    },
    { key: 'timestamp', header: 'Time', mobilePriority: 'hidden', numeric: true, render: (_v, ev) => dateCell(ev.timestamp) },
  ];

  const registerButton = !passkeyBlocker && (
    <Button
      leftIcon={<Plus className="h-4 w-4" />}
      onClick={handleRegisterPasskey}
      isLoading={isRegistering}
    >
      Register passkey
    </Button>
  );

  return (
    <div>
      <PageHeader title="Security" subtitle="Passkeys and sign-in activity" />

      <Tabs
        className="mt-6"
        tabs={tabs}
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as typeof activeTab)}
        aria-label="Security sections"
      >
        {activeTab === 'passkeys' && (
          <div className="mt-3 space-y-3">
            {passkeyBlocker && (
              <Alert
                variant="warning"
                title="Passkeys unavailable"
                description={
                  passkeyBlocker === 'ip-host'
                    ? 'Passkeys require an HTTPS hostname (not an IP address). Configure DNS first.'
                    : 'This browser does not support passkeys (WebAuthn). Use an up-to-date browser to register one.'
                }
              />
            )}

            {passkeyError ? (
              <ErrorState message={passkeyError} onRetry={fetchPasskeys} />
            ) : passkeys.length === 0 && !isLoadingPasskeys ? (
              <EmptyState
                title="No passkeys yet"
                description="A passkey lets you sign in with Windows Hello, Touch ID or a security key instead of your password."
                variant="card"
              >
                {registerButton && <div className="mt-5">{registerButton}</div>}
              </EmptyState>
            ) : (
              <>
                {passkeys.length > 0 && registerButton && (
                  <div className="flex justify-end">{registerButton}</div>
                )}
                <DataTable<Passkey>
                  columns={passkeyColumns}
                  data={passkeys}
                  keyExtractor={(p) => p.id}
                  isLoading={isLoadingPasskeys && passkeys.length === 0}
                  mobileLabel="Registered passkeys"
                />
              </>
            )}
          </div>
        )}

        {activeTab === 'activity' && (
          <div className="mt-3 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-[var(--color-text-secondary)]">
                The 50 most recent sign-ins, sign-outs and lockouts, going back up to 30 days.
              </p>
              <Button
                variant="outline"
                size="sm"
                className="flex-none"
                leftIcon={<RefreshCw className="h-4 w-4" />}
                onClick={fetchActivity}
                isLoading={isLoadingActivity && activity !== null}
              >
                Refresh
              </Button>
            </div>
            <DataTable<ActivityEvent>
              columns={activityColumns}
              data={activity ?? []}
              keyExtractor={(ev) => ev.id}
              isLoading={activity === null && !activityError}
              error={activityError}
              onRetry={fetchActivity}
              emptyMessage="No recent sign-in activity"
              emptyDescription="Events recorded by this application appear here."
              mobileLabel="Security activity"
            />
          </div>
        )}
      </Tabs>

      <Modal
        isOpen={!!renamePasskey}
        onClose={() => setRenamePasskey(null)}
        title="Rename passkey"
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setRenamePasskey(null)}>
              Cancel
            </Button>
            <Button onClick={handleSubmitRename} isLoading={isRenaming}>
              Save
            </Button>
          </>
        }
      >
        <Input
          id="passkey-rename"
          label="Name"
          value={renameValue}
          onChange={(e) => setRenameValue(e.target.value)}
          autoComplete="off"
          required
        />
      </Modal>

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
