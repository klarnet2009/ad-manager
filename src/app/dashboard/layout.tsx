import type { Metadata } from 'next';
import DashboardLayout from '../../components/layout/DashboardLayout';
import { QueryProvider } from '@/lib/query';

export const metadata: Metadata = {
    title: 'Dashboard',
};

export default function Layout({ children }: { children: React.ReactNode }) {
    return (
        <QueryProvider>
            <DashboardLayout>{children}</DashboardLayout>
        </QueryProvider>
    );
}
