import { ShieldAlert } from 'lucide-react';
import Badge from './Badge';
import Tooltip from './Tooltip';

export interface Tier0BadgeProps {
  size?: 'xs' | 'sm';
  /** Icon only, for a narrow column. The name stays for screen readers. */
  showLabel?: boolean;
  className?: string;
}

/** Marks an object that controls the domain: Domain Admins, domain controllers, krbtgt and the like. */
export default function Tier0Badge({ size = 'xs', showLabel = true, className }: Tier0BadgeProps) {
  return (
    <Tooltip content="Controls the domain or a domain controller">
      <span className="inline-flex shrink-0">
        <Badge variant="warning" size={size} icon={<ShieldAlert />} className={className}>
          <span className={showLabel ? undefined : 'sr-only'}>Tier-0</span>
        </Badge>
      </span>
    </Tooltip>
  );
}
