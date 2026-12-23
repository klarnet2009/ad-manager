'use client';

/**
 * Policies by OU (OU-centric Group Policy overview).
 *
 * The mirror image of /dashboard/policies: instead of listing policies and the
 * OUs each is linked to, this lists OUs (and the domain) and the policies linked
 * to each — answering "what applies to this OU?" at a glance.
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { RefreshCw, FolderTree, Building2 } from 'lucide-react';
import {
  Badge,
  Card,
  CardHeader,
  CardBody,
  EmptyState,
  ErrorState,
  SkeletonText,
  PageHeader,
  Button,
  SearchField,
} from '@/components/ui';
import { csrfFetch } from '@/lib/utils/csrf-client';

interface OUGpoLink {
  gpoId: string;
  gpoName: string;
  enabled: boolean;
  enforced: boolean;
  order: number;
}

interface OUGpoOverview {
  targetDN: string;
  targetName: string;
  targetType: 'domain' | 'ou' | 'unknown';
  links: OUGpoLink[];
}

export default function PoliciesByOUPage() {
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [overview, setOverview] = useState<OUGpoOverview[]>([]);
  const [searchTerm, setSearchTerm] = useState('');

  const loadOverview = useCallback(async () => {
    try {
      setIsLoading(true);
      setLoadError(null);
      const response = await csrfFetch('/api/ous/gpo-overview');
      if (!response.ok) throw new Error('Failed to fetch policy overview');
      const body = await response.json();
      if (!body?.success) throw new Error(body?.error || 'Failed to fetch policy overview');
      setOverview(Array.isArray(body.data) ? body.data : []);
    } catch (error) {
      console.error('Failed to load policy overview:', error);
      setLoadError(error instanceof Error ? error.message : 'Failed to load policy overview');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const filtered = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    if (!term) return overview;
    return overview.filter(
      (ou) =>
        ou.targetName?.toLowerCase().includes(term) ||
        ou.targetDN?.toLowerCase().includes(term)
    );
  }, [overview, searchTerm]);

  const loadedOnce = overview.length > 0;
  const hasDomain = overview.some((t) => t.targetType === 'domain');
  const ouCount = overview.filter((t) => t.targetType !== 'domain').length;
  const subtitle =
    isLoading && !loadedOnce
      ? 'Loading…'
      : loadError
        ? undefined
        : `${ouCount} organizational ${ouCount === 1 ? 'unit' : 'units'}${
            hasDomain ? ' and the domain' : ''
          } with linked policies`;

  return (
    <div>
      <PageHeader
        title="Policies by OU"
        subtitle={subtitle}
        actions={
            <Button
              variant="outline"
              leftIcon={<RefreshCw className="h-4 w-4" />}
              isLoading={isLoading && loadedOnce}
              onClick={loadOverview}
            >
              Refresh
            </Button>
        }
      />

      <div className="mb-3 mt-6">
        <SearchField label="Search OUs" value={searchTerm} onChange={setSearchTerm} className="md:w-72" />
      </div>

      {/* Body states */}
      {isLoading && !loadedOnce ? (
        <Card padding="md">
          <SkeletonText lines={5} width={[45, 70, 60, 50, 55]} />
        </Card>
      ) : loadError ? (
        <ErrorState message={loadError} onRetry={loadOverview} />
      ) : overview.length === 0 ? (
        <EmptyState
          title="No linked policies"
          description="Link a policy to an OU from Group Policies to see it here."
          variant="card"
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No OUs match"
          description={`Nothing matched "${searchTerm}". Try a different OU name or DN.`}
          variant="card"
          secondaryAction={{ label: 'Clear search', onClick: () => setSearchTerm('') }}
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((ou) => (
            <OUCard key={ou.targetDN} ou={ou} />
          ))}
        </div>
      )}
    </div>
  );
}

function OUCard({ ou }: { ou: OUGpoOverview }) {
  const isDomain = ou.targetType === 'domain';
  const count = ou.links.length;

  return (
    <Card padding="none">
      <CardHeader className="justify-start">
        {isDomain ? (
          <Building2 className="h-4 w-4 flex-shrink-0 text-[var(--color-text-tertiary)]" aria-hidden="true" />
        ) : (
          <FolderTree className="h-4 w-4 flex-shrink-0 text-[var(--color-text-tertiary)]" aria-hidden="true" />
        )}
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-[var(--color-text-primary)] break-words">
            {ou.targetName}
            {isDomain && <span className="font-normal text-[var(--color-text-secondary)]"> (domain)</span>}
          </h2>
          <p className="font-mono text-xs text-[var(--color-text-tertiary)] break-all">{ou.targetDN}</p>
        </div>
        <span className="flex-shrink-0 text-xs tabular-nums text-[var(--color-text-secondary)]">
          {count} {count === 1 ? 'policy' : 'policies'}
        </span>
      </CardHeader>
      <CardBody className="p-0">
        <ul className="divide-y divide-[var(--color-border-primary)]">
          {ou.links.map((link) => (
            <li
              key={`${link.gpoId}-${link.order}`}
              className="flex flex-wrap items-center gap-2 px-4 py-2.5"
            >
              <Link
                href={`/dashboard/policies/${encodeURIComponent(link.gpoId)}`}
                className="flex min-w-0 flex-1 items-center py-1 text-sm font-medium text-[var(--color-text-primary)] hover:text-[var(--color-text-link)] hover:underline"
              >
                <span className="truncate">{link.gpoName}</span>
              </Link>
              {!link.enabled && <Badge variant="warning" size="xs">Link disabled</Badge>}
              {link.enforced && <Badge variant="warning" size="xs">Enforced</Badge>}
              <span className="ms-1 text-xs tabular-nums text-[var(--color-text-tertiary)]">
                Link order {link.order}
              </span>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}
