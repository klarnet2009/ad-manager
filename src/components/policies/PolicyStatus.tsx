import { StatusBadge } from '@/components/ui';
import type { GpoStatus } from '@/lib/types/dto';
import { POLICY_STATUS } from './policy-text';

export default function PolicyStatus({ status }: { status: GpoStatus }) {
  return <StatusBadge status={status === 'All Enabled' ? 'active' : 'disabled'} text={POLICY_STATUS[status]} />;
}
