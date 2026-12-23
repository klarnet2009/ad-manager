'use client';

import { use, useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  Button,
  Input,
  Textarea,
  Select,
  Card,
  CardBody,
  PageHeader,
  Breadcrumb,
  Alert,
  EmptyState,
  ErrorState,
  SkeletonField,
  useToast,
} from '@/components/ui';
import { FileText } from 'lucide-react';
import { csrfFetch } from '@/lib/utils/csrf-client';
import { usePermissions } from '@/lib/hooks/use-permissions';

type GPOStatus = 'All Enabled' | 'User Disabled' | 'Computer Disabled' | 'All Disabled';

interface GPO {
  id: string;
  name: string;
  distinguishedName: string;
  description: string;
  status: GPOStatus;
}

const statusToFlag: Record<GPOStatus, number> = {
  'All Enabled': 0,
  'User Disabled': 1,
  'Computer Disabled': 2,
  'All Disabled': 3,
};

export default function EditGPOPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const resolvedParams = use(params);
  const router = useRouter();
  const { addToast } = useToast();
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [gpo, setGpo] = useState<GPO | null>(null);
  const { can } = usePermissions();
  const [formData, setFormData] = useState({
    displayName: '',
    description: '',
    status: 'All Enabled' as GPOStatus,
  });
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<'displayName', string>>>({});

  const loadGPO = useCallback(async () => {
    try {
      setIsLoading(true);
      setLoadError(null);
      const response = await csrfFetch(`/api/gpo/${encodeURIComponent(resolvedParams.id)}`);
      if (!response.ok) throw new Error('Unable to load Group Policy. Check your connection and try again.');
      const data = await response.json();
      setGpo(data);
      setFormData({
        displayName: data.name || '',
        description: data.description || '',
        status: (data.status as GPOStatus) || 'All Enabled',
      });
    } catch (error) {
      console.error('Failed to load GPO for editing:', error);
      setLoadError(error instanceof Error ? error.message : 'Unable to load Group Policy. Check your connection and try again.');
    } finally {
      setIsLoading(false);
    }
  }, [resolvedParams.id]);

  useEffect(() => {
    loadGPO();
  }, [loadGPO]);

  const validate = () => {
    const errors: Partial<Record<'displayName', string>> = {};
    if (!formData.displayName.trim()) {
      errors.displayName = 'Display name is required';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (!validate()) return;

    setIsSaving(true);
    try {
      const response = await csrfFetch(`/api/gpo/${encodeURIComponent(resolvedParams.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: formData.displayName.trim(),
          description: formData.description.trim(),
          flags: statusToFlag[formData.status],
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to update Group Policy. Try again.');

      if (data.warnings?.length > 0) {
        addToast('warning', `Group Policy updated, but: ${data.warnings.join('; ')}`, { isPersistent: true });
      } else {
        addToast('success', 'Group Policy updated');
      }
      router.push(`/dashboard/policies/${encodeURIComponent(resolvedParams.id)}`);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to update Group Policy. Try again.';
      console.error('Failed to update GPO:', error);
      setSubmitError(msg);
      addToast('error', msg);
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancel = () => {
    router.push(`/dashboard/policies/${encodeURIComponent(resolvedParams.id)}`);
  };

  if (isLoading) {
    return (
      <div className="max-w-[900px]">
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
        </Card>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="max-w-[900px]">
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
      <div className="max-w-[900px]">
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
    <div className="max-w-[900px]">
      <PageHeader
        title={`Edit ${gpo.name}`}
        breadcrumb={
          <Breadcrumb
            items={[
              { label: 'Group Policies', href: '/dashboard/policies' },
              {
                label: gpo.name,
                href: `/dashboard/policies/${encodeURIComponent(gpo.id)}`,
              },
              { label: 'Edit' },
            ]}
          />
        }
        actions={
          <>
            <Button variant="outline" onClick={handleCancel} disabled={isSaving}>
              Cancel
            </Button>
            {can('canManageGroupPolicies') && (
              <Button type="submit" form="edit-policy-form" isLoading={isSaving}>
                Save changes
              </Button>
            )}
          </>
        }
      />

        <Card padding="none" className="mt-6">
          <CardBody className="space-y-6">
            {submitError && (
              <Alert variant="error" title="Could not save policy" description={submitError} />
            )}

            <form id="edit-policy-form" onSubmit={handleSubmit} className="space-y-6" noValidate>
              <fieldset className="space-y-6">
                <legend className="sr-only">Policy details</legend>

                <Input
                  id="edit-display-name"
                  label="Display name"
                  required
                  value={formData.displayName}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, displayName: e.target.value }))
                  }
                  error={fieldErrors.displayName}
                  autoComplete="off"
                />

                <Input
                  id="edit-internal-id"
                  label="Internal ID"
                  value={gpo.id}
                  readOnly
                  helperText="Read-only identifier assigned by Active Directory."
                />

                <Select
                  id="edit-status"
                  label="Status"
                  value={formData.status}
                  onChange={(e) =>
                    setFormData((prev) => ({
                      ...prev,
                      status: e.target.value as GPOStatus,
                    }))
                  }
                >
                  <option value="All Enabled">All enabled</option>
                  <option value="User Disabled">User settings disabled</option>
                  <option value="Computer Disabled">Computer settings disabled</option>
                  <option value="All Disabled">All settings disabled</option>
                </Select>

                <Textarea
                  id="edit-description"
                  label="Description"
                  rows={4}
                  value={formData.description}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, description: e.target.value }))
                  }
                />
              </fieldset>
            </form>
          </CardBody>
        </Card>
    </div>
  );
}
