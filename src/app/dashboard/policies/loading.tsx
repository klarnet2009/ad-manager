import ListLoading from '../ListLoading';
import { POLICY_COLUMNS } from './columns';

export default function PoliciesLoading() {
  return <ListLoading title="Group Policies" columns={POLICY_COLUMNS} />;
}
