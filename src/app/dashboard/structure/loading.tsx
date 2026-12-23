import { PageHeader, Card, SkeletonTable, SkeletonText } from '@/components/ui';

export default function StructureLoading() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Organizational units"
        subtitle="Read-only. Create, move and delete OUs in Active Directory Users and Computers (ADUC)."
      />
      <Card padding="none">
        <div className="grid grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)]">
          <div className="border-b border-[var(--color-border-primary)] p-4 lg:border-b-0 lg:border-r">
            <SkeletonText lines={8} size="sm" />
          </div>
          <div className="p-4">
            <SkeletonTable rows={6} columns={3} />
          </div>
        </div>
      </Card>
    </div>
  );
}
