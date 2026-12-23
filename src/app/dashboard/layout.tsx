import type { Metadata } from 'next';
import DashboardLayout from '../../components/layout/DashboardLayout';
import { QueryProvider } from '@/lib/query';
import { readInitialSession } from '@/lib/hooks/initial-session';
import { SessionProvider } from '@/lib/hooks/session-provider';

export const metadata: Metadata = {
  // Without a template here, the pages below would lose the one of the root layout.
  title: { default: 'Home', template: '%s | AD Manager' },
};

export default async function Layout({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider initial={await readInitialSession()}>
      <QueryProvider>
        <DashboardLayout>{children}</DashboardLayout>
      </QueryProvider>
    </SessionProvider>
  );
}
