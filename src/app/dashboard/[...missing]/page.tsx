import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

export const metadata: Metadata = { title: 'Page not found' };

/** Without this route an unknown address below /dashboard would leave the shell. */
export default function MissingPage() {
  notFound();
}
