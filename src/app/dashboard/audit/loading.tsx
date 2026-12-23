import ListLoading from '../ListLoading';
import { AUDIT_COLUMNS } from './columns';

export default function AuditLoading() {
  return <ListLoading title="Audit log" columns={AUDIT_COLUMNS.filter(({ key }) => key !== 'severity')} />;
}
