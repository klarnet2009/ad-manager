import { Shield } from 'lucide-react';

export default function BrandMark() {
  return (
    <span className="flex size-7 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-accent-fill)] text-white">
      <Shield className="size-4" aria-hidden="true" />
    </span>
  );
}
