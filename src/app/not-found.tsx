import Link from 'next/link';
import { buttonClasses } from '@/components/ui/classes';

export default function NotFound() {
  return (
    <main id="main-content" className="flex min-h-dvh flex-col items-center justify-center px-6 text-center">
      <h1 className="text-2xl font-semibold text-[var(--color-text-primary)]">Page not found</h1>
      <p className="mt-2 max-w-md text-sm text-[var(--color-text-secondary)]">
        No page exists at this address. Check the address, or start from the dashboard.
      </p>
      <Link
        href="/dashboard"
        className={buttonClasses({ className: 'mt-6' })}
      >
        Go to the dashboard
      </Link>
    </main>
  );
}
