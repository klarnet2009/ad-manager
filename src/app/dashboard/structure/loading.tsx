import { PageHeader } from '@/components/ui';
import { DetailSkeleton, PAGE, TreeSkeleton } from './skeletons';
import Workspace from './Workspace';

export default function StructureLoading() {
  return (
    <div className={PAGE} aria-busy="true">
      <PageHeader title="Organizational units" />
      <Workspace tree={<TreeSkeleton />}>
        <DetailSkeleton />
      </Workspace>
    </div>
  );
}
