import ListLoading from '../ListLoading';
import { USER_COLUMNS } from './columns';

export default function UsersLoading() {
  return <ListLoading title="Users" columns={USER_COLUMNS} />;
}
