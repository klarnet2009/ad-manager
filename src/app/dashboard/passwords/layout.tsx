import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Password expiry' };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
