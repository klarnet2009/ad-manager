import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Sign in' };

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-[var(--color-bg-secondary)]">{children}</div>
  );
}
