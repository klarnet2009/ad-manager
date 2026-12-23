import type { Metadata } from 'next';

export const metadata: Metadata = {
    title: 'Setup',
};

export default function SetupLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <div className="min-h-dvh bg-[var(--color-bg-secondary)]">
            {children}
        </div>
    );
}
