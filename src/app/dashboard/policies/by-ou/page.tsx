import { redirect } from 'next/navigation';

/** The former address of the view by OU. */
export default function PoliciesByOuPage() {
  redirect('/dashboard/policies?view=ou');
}
