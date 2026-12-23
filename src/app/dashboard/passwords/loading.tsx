import ListLoading from '../ListLoading';
import { FIRST_COLUMNS } from './columns';

export default function PasswordsLoading() {
  return <ListLoading title="Password expiry" columns={FIRST_COLUMNS} />;
}
