import ListLoading from '../ListLoading';
import { GROUP_COLUMNS } from './columns';

export default function GroupsLoading() {
  return <ListLoading title="Groups" columns={GROUP_COLUMNS} />;
}
