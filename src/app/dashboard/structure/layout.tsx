import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Organizational units' };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
