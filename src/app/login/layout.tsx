import type { Metadata } from 'next';
import EntryFrame from '@/components/layout/EntryFrame';

export const metadata: Metadata = { title: 'Sign in' };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <EntryFrame>{children}</EntryFrame>;
}
