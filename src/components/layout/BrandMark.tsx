import { Shield } from 'lucide-react';

/** `lg` stands above a page of its own, `md` beside the name in the sidebar. */
export default function BrandMark({ size = 'md' }: { size?: 'md' | 'lg' }) {
  return (
    <span
      className={`flex shrink-0 items-center justify-center bg-[var(--color-accent-fill)] text-white ${size === 'lg' ? 'size-11 rounded-[var(--radius-xl)]' : 'size-7 rounded-[var(--radius-md)]'}`}
    >
      <Shield className={size === 'lg' ? 'size-6' : 'size-4'} strokeWidth={size === 'lg' ? 1.75 : undefined} aria-hidden="true" />
    </span>
  );
}
