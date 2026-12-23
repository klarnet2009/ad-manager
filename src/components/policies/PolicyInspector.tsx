'use client';

import { useState } from 'react';
import { ScrollText } from 'lucide-react';
import { Button, DateTime, ErrorState, Inspector, Skeleton, StatusBadge, useToast, type InspectorFact } from '@/components/ui';
import { errorMessage, gpoKey, useGpo, useUpdateGpo } from '@/lib/query';
import type { GpoDetail, GpoRow } from '@/lib/types/dto';
import { formatDateTime } from '@/lib/utils/ad-time';
import { PolicyDetailsSection, PolicySettingsSection } from './PolicyDetailsSection';
import PolicyHistorySection from './PolicyHistorySection';
import PolicyLinksSection from './PolicyLinksSection';
import PolicyStatus from './PolicyStatus';
import { NO_LINKS_READ, versionText } from './policy-text';
import { usePolicyDraft } from './usePolicyDraft';
import { usePolicyLinks } from './usePolicyLinks';

export interface PolicyInspectorProps {
  /** GUID from the address in any form, or null when nothing is open. */
  id: string | null;
  /** The row of the list, shown until the policy itself is read. */
  row?: GpoRow;
  onClose: () => void;
  onPrevious?: () => void;
  onNext?: () => void;
  canManage: boolean;
  canSeeHistory: boolean;
  onLink: (gpo: GpoRow) => void;
}

const FACTS = ['Status', 'Version', 'Last change', 'Created'] as const;

/** The open policy beside the list: where it applies, what it holds, who changed it. */
export default function PolicyInspector({ id, row, onClose, onPrevious, onNext, canManage, canSeeHistory, onLink }: PolicyInspectorProps) {
  const { addToast } = useToast();
  const detail = useGpo(id);
  const gpo: (GpoRow & Partial<GpoDetail>) | undefined = detail.data ?? row;
  const isFresh = !!detail.data;
  const isWaiting = !isFresh && !detail.isError;
  const readOnly = !canManage || !isFresh;
  const links = usePolicyLinks(id);
  const edit = usePolicyDraft(detail.data);
  const update = useUpdateGpo();
  const [isSaving, setIsSaving] = useState(false);
  /** What Save said, for this policy only. */
  const [save, setSave] = useState<{ owner: string; tried?: boolean; error?: string }>({ owner: '' });
  const owner = gpoKey(id ?? '');
  const { tried, error: saveError } = save.owner === owner ? save : { tried: false, error: undefined };

  const submit = async () => {
    if (!gpo) return;
    if (edit.error) {
      setSave({ owner, tried: true });
      requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-inspector] [aria-invalid="true"]')?.focus());
      return;
    }
    setIsSaving(true);
    try {
      const { warnings } = await update.mutateAsync({ id: gpo.id, changes: edit.changes });
      // The saved values must be there before the typed ones go.
      await detail.refetch({ cancelRefetch: false });
      edit.clear();
      setSave({ owner });
      const name = edit.values.displayName;
      if (warnings.length > 0) addToast('warning', warnings.join('. '), { title: `${name} saved`, isPersistent: true });
      else addToast('success', `${name} saved`);
    } catch (problem) {
      setSave({ owner, error: errorMessage(problem) });
    } finally {
      setIsSaving(false);
    }
  };

  if (!gpo) {
    const { error } = detail;
    const isGone = error?.code === 'not_found';
    return (
      <Inspector
        open={!!id}
        onClose={onClose}
        onPrevious={onPrevious}
        onNext={onNext}
        objectKey={owner || undefined}
        icon={<ScrollText />}
        title="Group Policy"
        facts={error ? undefined : FACTS.map((label) => ({ label, value: null, isLoading: true }))}
      >
        {error ? (
          <ErrorState
            title={isGone ? 'This policy was not found' : 'This policy could not be loaded'}
            message={isGone ? 'It may have been deleted, or it belongs to another domain.' : error.message}
            onRetry={isGone ? undefined : () => void detail.refetch()}
            variant="compact"
          />
        ) : (
          <div className="-mx-5 border-t border-[var(--color-border-primary)] px-5 pt-4">
            {[96, 144, 120].map((width) => (
              <div key={width} className="flex h-12 items-center justify-between">
                <Skeleton width={width} height={10} />
                <Skeleton width={72} height={10} />
              </div>
            ))}
          </div>
        )}
      </Inspector>
    );
  }

  const facts: InspectorFact[] = [
    { label: FACTS[0], value: gpo.status === 'All Enabled' ? 'Enabled' : <PolicyStatus status={gpo.status} /> },
    { label: FACTS[1], value: versionText(gpo.version), title: 'How often the settings of each side were changed' },
    { label: FACTS[2], value: gpo.modified && <DateTime value={gpo.modified} /> },
    { label: FACTS[3], value: gpo.created && formatDateTime(gpo.created) },
  ];
  const shownLinks = links.linksOf(gpo);
  const readError = detail.isError && (
    <span className="flex items-center justify-between gap-3">
      <span>The policy could not be read again: {detail.error.message}</span>
      <Button variant="outline" size="xs" onClick={() => void detail.refetch()}>
        Try again
      </Button>
    </span>
  );

  return (
    <>
      <Inspector
        open={!!id}
        onClose={onClose}
        objectKey={owner || undefined}
        icon={<ScrollText />}
        title={gpo.name}
        logonName={gpo.id}
        copyLabel="Copy unique ID"
        badge={gpo.status === 'All Disabled' && <StatusBadge status="disabled" />}
        onPrevious={onPrevious}
        onNext={onNext}
        actions={
          canManage && (
            <Button variant="outline" size="sm" disabledReason={gpo.gpoLinks ? undefined : NO_LINKS_READ} onClick={() => onLink(gpo)}>
              Link to OU
            </Button>
          )
        }
        facts={facts}
        sections={[
          {
            id: 'links',
            label: 'Links',
            count: shownLinks?.length,
            content: (
              <div inert={isWaiting}>
                <PolicyLinksSection gpo={gpo} links={links} canManage={canManage && (isFresh || isWaiting)} onRetry={() => void detail.refetch()} />
              </div>
            ),
          },
          {
            id: 'details',
            label: 'Details',
            content: (
              <div inert={isWaiting}>
                <PolicyDetailsSection gpo={gpo} edit={isFresh ? edit : { ...edit, values: { displayName: gpo.name, description: gpo.description, status: gpo.status } }} error={tried ? edit.error : undefined} readOnly={readOnly && !(isWaiting && canManage)} />
              </div>
            ),
          },
          { id: 'settings', label: 'Settings', content: <PolicySettingsSection gpo={gpo} /> },
          ...(canSeeHistory ? [{ id: 'history', label: 'History', content: <PolicyHistorySection key={owner} id={gpo.id} /> }] : []),
        ]}
        changes={edit.count}
        onSave={canManage ? submit : undefined}
        onDiscard={() => {
          edit.clear();
          setSave({ owner });
        }}
        isSaving={isSaving}
        error={saveError || (links.failure?.id === owner && links.failure.message) || readError || undefined}
      />
      {links.confirmDialog}
    </>
  );
}
