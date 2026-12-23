'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DashboardStats } from '@/lib/types/dto';
import { api } from './api';
import { queryKeys } from './keys';

const DOMAIN_STALE_MS = 5 * 60 * 1000;

/** Numbers and last events for the home page. After a failure `error.data.domain` still names the domain. */
export function useDashboardStats() {
  return useQuery<DashboardStats>({
    queryKey: queryKeys.dashboard,
    queryFn: ({ signal }) => api('/api/dashboard/stats', { signal }),
    refetchOnWindowFocus: true,
  });
}

/** Domains that a user principal name can end with. Add the user's own one: it may not be in the list. */
export function useUpnSuffixes(options: { enabled?: boolean } = {}) {
  return useQuery<string[]>({
    queryKey: queryKeys.domain.suffixes,
    queryFn: ({ signal }) => api('/api/domains/suffixes', { signal }),
    staleTime: DOMAIN_STALE_MS,
    enabled: options.enabled,
  });
}

export interface DomainPasswordPolicy {
  /** null when passwords never expire. */
  maxAgeDays: number | null;
  minAgeDays: number;
  minLength: number;
  historyLength: number;
}

/** The default policy of the domain. Pass `data` as it is to `passwordExpiry`: undefined means unknown there. */
export function useDomainPasswordPolicy(options: { enabled?: boolean } = {}) {
  return useQuery<DomainPasswordPolicy>({
    queryKey: queryKeys.domain.passwordPolicy,
    queryFn: ({ signal }) => api('/api/domains/password-policy', { signal }),
    staleTime: DOMAIN_STALE_MS,
    enabled: options.enabled,
  });
}

/** Rules of AD Manager for passwords that are set here. The domain has its own. */
export interface PasswordRules {
  minLength: number;
  maxLength: number;
  requireUppercase: boolean;
  requireLowercase: boolean;
  requireNumbers: boolean;
  requireSpecialChars: boolean;
}

export function usePasswordRules(options: { enabled?: boolean } = {}) {
  return useQuery<PasswordRules>({
    queryKey: queryKeys.settings.passwordRules,
    queryFn: ({ signal }) => api('/api/domains/local-password-policy', { signal }),
    staleTime: DOMAIN_STALE_MS,
    enabled: options.enabled,
  });
}

/** For administrators. */
export function useSavePasswordRules() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (rules: PasswordRules) => api<void>('/api/domains/local-password-policy', { method: 'POST', json: rules }),
    onSuccess: (_answer, rules) => client.setQueryData(queryKeys.settings.passwordRules, rules),
    onSettled: () => void client.invalidateQueries({ queryKey: queryKeys.settings.passwordRules }),
  });
}

export interface ServerConfig {
  appName: string;
  version: string;
  buildDate: string | null;
  /** From here on only for administrators. */
  ldapUrl?: string | null;
  ldapBaseDN?: string | null;
  ldapBindDN?: string | null;
  setupTokenConfigured?: boolean;
  /** Names, SIDs or DNs, as they are written in the settings of the server. */
  roleGroups?: { signIn: string[]; admin: string[]; operator: string[] };
}

/** Everybody gets the version, administrators also the connection and the role groups. */
export function useServerConfig(options: { enabled?: boolean } = {}) {
  return useQuery<ServerConfig>({
    queryKey: queryKeys.settings.config,
    queryFn: ({ signal }) => api('/api/setup/validate', { signal }),
    enabled: options.enabled,
  });
}

interface SlowOperation {
  timestamp: string;
  durationMs: number;
  idempotent: boolean;
  outcome: 'ok' | 'timeout' | 'error';
}

type OperationCounts = { total: number; timeouts: number; errors: number } | null;

export interface Diagnostics {
  sinceBoot: {
    bootedAt: string;
    totalCalls: number;
    slowCalls: number;
    timeoutCalls: number;
    errorCalls: number;
    slowThresholdMs: number;
    recentOps: (SlowOperation & { errorName?: string })[];
  };
  pool: { size: number; inUse: number; healthy: number };
  persisted: {
    counts: { last1h: OperationCounts; last24h: OperationCounts; last7d: OperationCounts };
    recentSlowOperations: (SlowOperation & { id: number; errorName: string | null; requestId: string | null })[];
    retentionDays: number;
  };
}

/** For administrators. Always read again, because it describes this moment. */
export function useDiagnostics(options: { enabled?: boolean } = {}) {
  return useQuery<Diagnostics>({
    queryKey: queryKeys.settings.diagnostics,
    queryFn: ({ signal }) => api('/api/diagnostics', { signal }),
    staleTime: 0,
    enabled: options.enabled,
  });
}
