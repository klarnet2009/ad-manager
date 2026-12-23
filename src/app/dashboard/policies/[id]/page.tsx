import { redirect } from 'next/navigation';

/** The former address of one policy, also in links that people have saved. */
export default async function PolicyPage({ params }: { params: Promise<{ id: string }> }) {
  const id = decodeURIComponent((await params).id).replace(/[{}]/g, '');
  redirect(id === 'new' ? '/dashboard/policies' : `/dashboard/policies?id=${encodeURIComponent(id.toLowerCase())}`);
}
