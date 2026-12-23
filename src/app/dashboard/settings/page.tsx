'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { Wrench, RefreshCw } from 'lucide-react';
import {
  Button,
  Input,
  Select,
  Card,
  ErrorState,
  Tabs,
  PageHeader,
  Badge,
  Switch,
  DataTable,
  useToast,
  type TableColumn,
} from '@/components/ui';
import DateTime from '@/components/ui/DateTime';
import { csrfFetch } from '@/lib/utils/csrf-client';
import { useSession } from '@/lib/hooks/use-session';
import { useTheme } from '@/components/ui/ThemeContext';

// Connection details and the password policy are admin-only on the server.
const ADMIN_TABS = [
  { value: 'ldap', label: 'Directory connection' },
  { value: 'password-policy', label: 'Password policy' },
  { value: 'appearance', label: 'Appearance' },
  { value: 'about', label: 'About' },
  { value: 'diagnostics', label: 'Diagnostics' },
];
const BASE_TABS = ADMIN_TABS.filter((t) => t.value === 'appearance' || t.value === 'about');

interface PublicConfig {
  appName?: string;
  version?: string;
  buildDate?: string;
  ldapUrl?: string;
  ldapBaseDN?: string;
  ldapBindDN?: string;
  setupTokenConfigured?: boolean;
}

function maskDN(dn?: string): string {
  if (!dn) return '—';
  // Mask the CN= portion at the start
  return dn.replace(/^(CN=)([^,]+)/i, (_full, prefix) => `${prefix}••••••`);
}

function Fact({ label, wide, children }: { label: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className={wide ? 'min-w-0 md:col-span-2' : 'min-w-0'}>
      <dt className="text-xs text-[var(--color-text-tertiary)]">{label}</dt>
      <dd className="mt-0.5 text-sm break-words text-[var(--color-text-primary)]">{children}</dd>
    </div>
  );
}

const sectionTitle = 'text-sm font-semibold text-[var(--color-text-primary)]';

export default function SettingsPage() {
  const { addToast } = useToast();
  const { user, loading: isLoadingSession } = useSession();
  const { theme, setTheme } = useTheme();

  const router = useRouter();
  const isAdmin = user?.role === 'admin';
  const [chosenTab, setActiveTab] = useState<string | null>(null);
  const activeTab = chosenTab ?? (isAdmin ? 'ldap' : 'appearance');

  // ── Public configuration ──────────────────────────────────
  const [publicConfig, setPublicConfig] = useState<PublicConfig | null>(null);
  const [isLoadingConfig, setIsLoadingConfig] = useState(true);
  const [configError, setConfigError] = useState<string | null>(null);

  const fetchPublicConfig = useCallback(async () => {
    setIsLoadingConfig(true);
    setConfigError(null);
    try {
      const res = await csrfFetch('/api/setup/validate', { cache: 'no-store' });
      if (!res.ok) throw new Error('Unable to load configuration. Check your connection and try again.');
      const data = await res.json();
      setPublicConfig({
        appName: data.appName,
        version: data.version,
        buildDate: data.buildDate,
        ldapUrl: data.ldapUrl,
        ldapBaseDN: data.ldapBaseDN,
        ldapBindDN: data.ldapBindDN,
        setupTokenConfigured: data.setupTokenConfigured,
      });
    } catch (error) {
      console.error('Failed to load public config:', error);
      setConfigError(error instanceof Error ? error.message : 'Unable to load configuration. Check your connection and try again.');
    } finally {
      setIsLoadingConfig(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) fetchPublicConfig();
  }, [isAdmin, fetchPublicConfig]);

  // ── Local password complexity policy (admin only) ─────────────────────────
  // '' while a field is being retyped, so clearing it does not jump back to a default.
  const [policyMinLength, setPolicyMinLength] = useState<number | ''>(12);
  const [policyMaxLength, setPolicyMaxLength] = useState<number | ''>(256);
  const [policyLoadError, setPolicyLoadError] = useState<string | null>(null);
  const [policyRequireUppercase, setPolicyRequireUppercase] = useState(true);
  const [policyRequireLowercase, setPolicyRequireLowercase] = useState(true);
  const [policyRequireNumbers, setPolicyRequireNumbers] = useState(true);
  const [policyRequireSpecial, setPolicyRequireSpecial] = useState(true);
  const [isSavingPolicy, setIsSavingPolicy] = useState(false);
  const [isLoadingPolicy, setIsLoadingPolicy] = useState(true);

  const fetchLocalPolicy = useCallback(async () => {
    try {
      setIsLoadingPolicy(true);
      setPolicyLoadError(null);
      const res = await csrfFetch('/api/domains/local-password-policy');
      // Showing defaults after a failed load would let Save overwrite the real policy.
      if (!res.ok) throw new Error('Unable to load the password policy. Try again.');
      const data = await res.json();
      setPolicyMinLength(data.minLength ?? 12);
      setPolicyMaxLength(data.maxLength ?? 256);
      setPolicyRequireUppercase(data.requireUppercase ?? true);
      setPolicyRequireLowercase(data.requireLowercase ?? true);
      setPolicyRequireNumbers(data.requireNumbers ?? true);
      setPolicyRequireSpecial(data.requireSpecialChars ?? true);
    } catch (error) {
      console.error('Failed to fetch local password policy:', error);
      setPolicyLoadError('Unable to load the password policy. Try again.');
    } finally {
      setIsLoadingPolicy(false);
    }
  }, []);

  useEffect(() => {
    if (user?.role === 'admin') {
      fetchLocalPolicy();
    }
  }, [user, fetchLocalPolicy]);

  const lengthError = (value: number | '') =>
    value === '' || value < 1 || value > 256 ? 'Enter a number from 1 to 256' : undefined;
  const minError = lengthError(policyMinLength);
  const maxError =
    lengthError(policyMaxLength) ??
    (Number(policyMaxLength) < Number(policyMinLength) ? 'Cannot be less than the minimum' : undefined);

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (minError || maxError) return;
    try {
      setIsSavingPolicy(true);
      const res = await csrfFetch('/api/domains/local-password-policy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          minLength: policyMinLength,
          maxLength: policyMaxLength,
          requireUppercase: policyRequireUppercase,
          requireLowercase: policyRequireLowercase,
          requireNumbers: policyRequireNumbers,
          requireSpecialChars: policyRequireSpecial,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Unable to update password policy. Try again.');
      }
      addToast('success', 'Password policy updated');
    } catch (error) {
      console.error('Save policy error:', error);
      addToast(
        'error',
        error instanceof Error ? error.message : 'Unable to update password policy. Try again.'
      );
    } finally {
      setIsSavingPolicy(false);
    }
  };

  // ── Diagnostics (admin only) ───────────────────────────────────────────────
  // Recent slow / timed-out / errored LDAP operations, in-process call
  // counters since boot, and a persisted trend that survives restarts.
  interface DiagnosticsData {
    sinceBoot: {
      bootedAt: string;
      totalCalls: number;
      slowCalls: number;
      timeoutCalls: number;
      errorCalls: number;
      slowThresholdMs: number;
      recentOps: Array<{
        timestamp: string;
        durationMs: number;
        idempotent: boolean;
        outcome: 'ok' | 'timeout' | 'error';
        errorName?: string;
      }>;
    };
    pool: { size: number; inUse: number; healthy: number };
    persisted: {
      counts: {
        last1h: { total: number; timeouts: number; errors: number } | null;
        last24h: { total: number; timeouts: number; errors: number } | null;
        last7d: { total: number; timeouts: number; errors: number } | null;
      };
      recentSlowOperations: Array<{
        id: number;
        timestamp: string;
        durationMs: number;
        idempotent: boolean;
        outcome: 'ok' | 'timeout' | 'error';
        errorName: string | null;
        requestId: string | null;
      }>;
      retentionDays: number;
    };
  }

  const [diagnostics, setDiagnostics] = useState<DiagnosticsData | null>(null);
  const [isLoadingDiagnostics, setIsLoadingDiagnostics] = useState(false);
  const [diagnosticsError, setDiagnosticsError] = useState<string | null>(null);

  const fetchDiagnostics = useCallback(async () => {
    setIsLoadingDiagnostics(true);
    setDiagnosticsError(null);
    try {
      const res = await csrfFetch('/api/diagnostics', { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(res.status === 403 ? 'Admin access required' : 'Unable to load diagnostics. Check your connection and try again.');
      }
      setDiagnostics(await res.json());
    } catch (error) {
      setDiagnosticsError(error instanceof Error ? error.message : 'Unable to load diagnostics. Check your connection and try again.');
    } finally {
      setIsLoadingDiagnostics(false);
    }
  }, []);

  useEffect(() => {
    if (user?.role === 'admin' && activeTab === 'diagnostics') {
      fetchDiagnostics();
    }
  }, [user, activeTab, fetchDiagnostics]);

  const outcomeBadge = (outcome: 'ok' | 'timeout' | 'error') => {
    if (outcome === 'timeout') return <Badge variant="error">Timeout</Badge>;
    if (outcome === 'error') return <Badge variant="warning">Error</Badge>;
    return 'Slow';
  };

  const recentOpsColumns: TableColumn<DiagnosticsData['persisted']['recentSlowOperations'][number]>[] = [
    {
      key: 'timestamp',
      header: 'Time',
      render: (v: string) => <DateTime value={v} />,
    },
    {
      key: 'durationMs',
      header: 'Duration',
      numeric: true,
      render: (v: number) => `${v.toLocaleString('en-GB')} ms`,
    },
    {
      key: 'outcome',
      header: 'Outcome',
      render: (v: 'ok' | 'timeout' | 'error') => outcomeBadge(v),
    },
    {
      key: 'idempotent',
      header: 'Type',
      render: (v: boolean) => (v ? 'Read' : 'Write'),
    },
    {
      key: 'errorName',
      header: 'Error',
      render: (v: string | null) => v || '—',
    },
  ];

  // Diagnostics reveals recent-operation timing/error data that,
  // while not as sensitive as /api/ldap-debug's raw bind DN / URL, is still
  // ops-internal — admin only, same gating tier as the password policy.
  const tabs = isAdmin ? ADMIN_TABS : BASE_TABS;

  return (
    <div>
      <PageHeader title="Settings" subtitle={isAdmin ? 'Directory connection, password rules and appearance' : 'Appearance and version'} />

      {/* Tabs depend on the role, so wait for it instead of switching under the person. */}
      {!isLoadingSession && <Tabs
        className="mt-6 [&>[role=tablist]]:overflow-x-auto [&_[role=tab]]:flex-none"
        tabs={tabs}
        value={activeTab}
        onValueChange={setActiveTab}
        aria-label="Settings sections"
      >
        {/* ──────────────────────── Directory connection ──────────────────────── */}
        {activeTab === 'ldap' && isAdmin && (
          <div className="mt-3 space-y-3">
            {configError ? (
              <ErrorState message={configError} onRetry={fetchPublicConfig} />
            ) : (
              <Card padding="md">
                <dl className="grid grid-cols-1 gap-x-6 gap-y-4 md:grid-cols-2">
                  <Fact label="LDAP URL">
                    <span className="font-mono break-all">{isLoadingConfig ? '…' : publicConfig?.ldapUrl || '—'}</span>
                  </Fact>
                  <Fact label="Base DN">
                    <span className="font-mono break-all">{isLoadingConfig ? '…' : publicConfig?.ldapBaseDN || '—'}</span>
                  </Fact>
                  <Fact label="Bind account" wide>
                    <span className="font-mono break-all">{isLoadingConfig ? '…' : maskDN(publicConfig?.ldapBindDN)}</span>
                  </Fact>
                </dl>
              </Card>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="max-w-prose text-sm text-[var(--color-text-secondary)]">
                Read-only. These values come from the server environment or the setup wizard. To run
                the wizard again, set SETUP_TOKEN on the server and restart.
              </p>
              {publicConfig?.setupTokenConfigured && (
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<Wrench className="h-4 w-4" />}
                  onClick={() => router.push('/setup?reconfigure=1')}
                >
                  Re-run setup
                </Button>
              )}
            </div>
          </div>
        )}

        {/* ──────────────────────── Password policy (admin only) ──────────────────────── */}
        {activeTab === 'password-policy' && isAdmin && (
          <div className="mt-3 max-w-xl">
            {policyLoadError ? (
              <ErrorState message={policyLoadError} onRetry={fetchLocalPolicy} />
            ) : (
              <Card padding="md">
                {isLoadingPolicy ? (
                  <p className="text-sm text-[var(--color-text-tertiary)]">Loading policy…</p>
                ) : (
                  <form onSubmit={handleSavePolicy} className="space-y-6" noValidate>
                    <p className="text-sm text-[var(--color-text-secondary)]">
                      Applies to passwords set through this application, in addition to the domain
                      policy.
                    </p>
                    <fieldset className="grid grid-cols-2 gap-4">
                      <legend className="sr-only">Length requirements</legend>
                      <Input
                        id="policy-min-length"
                        label="Minimum length"
                        type="number"
                        min={1}
                        max={256}
                        value={policyMinLength}
                        error={minError}
                        onChange={(e) =>
                          setPolicyMinLength(e.target.value === '' ? '' : parseInt(e.target.value, 10))
                        }
                      />
                      <Input
                        id="policy-max-length"
                        label="Maximum length"
                        type="number"
                        min={1}
                        max={256}
                        value={policyMaxLength}
                        error={maxError}
                        onChange={(e) =>
                          setPolicyMaxLength(e.target.value === '' ? '' : parseInt(e.target.value, 10))
                        }
                      />
                    </fieldset>

                    <fieldset className="flex flex-col items-start gap-3">
                      <legend className="mb-3 text-sm font-medium text-[var(--color-text-primary)]">
                        Complexity
                      </legend>

                      <Switch
                        id="policy-require-uppercase"
                        label="Require uppercase (A–Z)"
                        checked={policyRequireUppercase}
                        onChange={(e) => setPolicyRequireUppercase(e.target.checked)}
                      />
                      <Switch
                        id="policy-require-lowercase"
                        label="Require lowercase (a–z)"
                        checked={policyRequireLowercase}
                        onChange={(e) => setPolicyRequireLowercase(e.target.checked)}
                      />
                      <Switch
                        id="policy-require-numbers"
                        label="Require numbers (0–9)"
                        checked={policyRequireNumbers}
                        onChange={(e) => setPolicyRequireNumbers(e.target.checked)}
                      />
                      <Switch
                        id="policy-require-special"
                        label="Require special characters (!@#$ …)"
                        checked={policyRequireSpecial}
                        onChange={(e) => setPolicyRequireSpecial(e.target.checked)}
                      />
                    </fieldset>

                    <div className="flex justify-end">
                      <Button type="submit" isLoading={isSavingPolicy}>
                        Save policy
                      </Button>
                    </div>
                  </form>
                )}
              </Card>
            )}
          </div>
        )}

        {/* ──────────────────────── Appearance ──────────────────────── */}
        {activeTab === 'appearance' && (
          <Card padding="md" className="mt-3">
            <Select
              id="settings-theme"
              label="Color theme"
              value={theme}
              onChange={(e) => setTheme(e.target.value as 'light' | 'dark' | 'system')}
              helperText="System follows your operating system."
              containerClassName="max-w-xs"
            >
              <option value="system">System</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </Select>
          </Card>
        )}

        {/* ──────────────────────── About ──────────────────────── */}
        {activeTab === 'about' && (
          <Card padding="md" className="mt-3">
            <dl className="grid grid-cols-1 gap-x-6 gap-y-4 md:grid-cols-2">
              <Fact label="Application">{publicConfig?.appName || 'AD Manager'}</Fact>
              {publicConfig?.version && (
                <Fact label="Version">
                  <span className="tabular-nums">{publicConfig.version}</span>
                </Fact>
              )}
              {publicConfig?.buildDate && (
                <Fact label="Build date">
                  <DateTime value={publicConfig.buildDate} />
                </Fact>
              )}
              <Fact label="License">MIT</Fact>
              <Fact label="Support" wide>Contact your IT administrator.</Fact>
            </dl>
          </Card>
        )}

        {/* ──────────────────────── Diagnostics (admin only) ──────────────────────── */}
        {activeTab === 'diagnostics' && isAdmin && (
          <div className="mt-3 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <p className="max-w-prose text-sm text-[var(--color-text-secondary)]">
                Slow, timed-out and failed LDAP calls. Counters since start reset on redeploy; the
                history survives restarts.
              </p>
              <Button
                variant="outline"
                size="sm"
                className="flex-none"
                leftIcon={<RefreshCw className="h-4 w-4" />}
                onClick={fetchDiagnostics}
                isLoading={isLoadingDiagnostics}
              >
                Refresh
              </Button>
            </div>

            {diagnosticsError && (
              <ErrorState message={diagnosticsError} onRetry={fetchDiagnostics} />
            )}

            {diagnostics && !diagnosticsError && (
              <>
                <Card padding="md">
                  <h2 className={sectionTitle}>Since start</h2>
                  <dl className="mt-3 grid grid-cols-2 gap-4 md:grid-cols-4">
                    <Fact label="LDAP calls"><span className="tabular-nums">{diagnostics.sinceBoot.totalCalls}</span></Fact>
                    <Fact label={`Slow (≥ ${diagnostics.sinceBoot.slowThresholdMs} ms)`}><span className="tabular-nums">{diagnostics.sinceBoot.slowCalls}</span></Fact>
                    <Fact label="Timeouts"><span className="tabular-nums">{diagnostics.sinceBoot.timeoutCalls}</span></Fact>
                    <Fact label="Errors"><span className="tabular-nums">{diagnostics.sinceBoot.errorCalls}</span></Fact>
                  </dl>
                  <h2 className={`${sectionTitle} mt-6`}>Connection pool</h2>
                  <dl className="mt-3 grid grid-cols-3 gap-4">
                    <Fact label="Size"><span className="tabular-nums">{diagnostics.pool.size}</span></Fact>
                    <Fact label="Healthy"><span className="tabular-nums">{diagnostics.pool.healthy}</span></Fact>
                    <Fact label="In use"><span className="tabular-nums">{diagnostics.pool.inUse}</span></Fact>
                  </dl>
                  <h2 className={`${sectionTitle} mt-6`}>History</h2>
                  <dl className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-3">
                    {([
                      ['last1h', 'Last hour'],
                      ['last24h', 'Last 24 hours'],
                      ['last7d', 'Last 7 days'],
                    ] as const).map(([key, label]) => {
                      const c = diagnostics.persisted.counts[key];
                      return (
                        <Fact key={key} label={label}>
                          <span className="tabular-nums">
                            {c ? `${c.total} slow, ${c.timeouts} timeouts, ${c.errors} errors` : '—'}
                          </span>
                        </Fact>
                      );
                    })}
                  </dl>
                </Card>

                <h2 className={`${sectionTitle} pt-3`}>Recent slow or failed operations</h2>
                {diagnostics.persisted.recentSlowOperations.length > 0 ? (
                  <DataTable
                    columns={recentOpsColumns}
                    data={diagnostics.persisted.recentSlowOperations}
                    keyExtractor={(row) => String(row.id)}
                  />
                ) : (
                  <p className="text-sm text-[var(--color-text-secondary)]">
                    None in the last {diagnostics.persisted.retentionDays} days.
                  </p>
                )}
              </>
            )}
          </div>
        )}
      </Tabs>}
    </div>
  );
}
