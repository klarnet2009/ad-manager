'use client';

import Link from 'next/link';
import { X } from 'lucide-react';
import { ErrorState, IconButton, Switch, Tooltip } from '@/components/ui';
import { containerPath } from '@/lib/query';
import type { GpoLink, GpoRow } from '@/lib/types/dto';
import { linkReach, NO_LINKS_READ, type LinkFlag } from './policy-text';
import type { PolicyLinks } from './usePolicyLinks';

const FLAGS = [
  { flag: 'enabled', label: 'Enabled' },
  { flag: 'enforced', label: 'Enforced' },
] as const satisfies { flag: LinkFlag; label: string }[];

const REACH = { domain: 'Whole domain', controllers: 'Domain controllers' };

interface PolicyLinksSectionProps {
  gpo: GpoRow;
  links: PolicyLinks;
  canManage: boolean;
  onRetry: () => void;
}

/** Where a policy is linked. The switches take effect by themselves, each with Undo. */
export default function PolicyLinksSection({ gpo, links, canManage, onRetry }: PolicyLinksSectionProps) {
  const rows = links.linksOf(gpo);
  if (!rows) {
    return <ErrorState variant="compact" title={NO_LINKS_READ} message="This policy may be linked. Try again to see where." onRetry={onRetry} />;
  }
  if (rows.length === 0) return <p className="py-1 text-[var(--color-text-secondary)]">Not linked to the domain or an OU. Links to sites are not shown here.</p>;

  const grid = `grid items-center gap-x-1 ${canManage ? 'grid-cols-[minmax(0,1fr)_3.75rem_3.75rem_1.75rem] pointer-coarse:grid-cols-[minmax(0,1fr)_3.75rem_3.75rem_2.75rem]' : 'grid-cols-[minmax(0,1fr)_3.75rem_3.75rem]'}`;
  return (
    <div className="-mx-2">
      {gpo.status === 'All Disabled' && (
        <p className="px-2 pb-2 text-pretty text-[var(--color-text-secondary)]">All settings of this policy are disabled, so its links have no effect.</p>
      )}
      <div className={`${grid} h-7 ps-2 pe-1 text-xs text-[var(--color-text-tertiary)]`} aria-hidden="true">
        <span>Linked to</span>
        {FLAGS.map(({ flag, label }) => (
          <span key={flag} className="text-center">{label}</span>
        ))}
      </div>
      <ul>
        {rows.map((link) => (
          <LinkRow key={link.targetDN} gpo={gpo} link={link} links={links} canManage={canManage} className={grid} />
        ))}
      </ul>
    </div>
  );
}

function LinkRow({ gpo, link, links, canManage, className }: { gpo: GpoRow; link: GpoLink; links: PolicyLinks; canManage: boolean; className: string }) {
  const place = containerPath(link.targetDN);
  const reach = linkReach(link.targetDN);
  const isEnabled = links.isOn(gpo, link, 'enabled');
  return (
    <li className={`group/item ${className} min-h-12 rounded-[var(--radius-sm)] py-1.5 ps-2 pe-1 hover:bg-[var(--color-bg-hover)]`}>
      <div className="min-w-0">
        <Link
          href={`/dashboard/structure?ou=${encodeURIComponent(link.targetDN)}`}
          title={link.targetDN}
          className={`inline-link block w-fit max-w-full truncate font-medium hover:underline ${isEnabled ? '' : 'text-[var(--color-text-secondary)]'}`}
        >
          {place}
        </Link>
        <p className="truncate text-xs text-[var(--color-text-tertiary)] tabular-nums" title="Link order 1 has the highest precedence">
          {reach && `${REACH[reach]} · `}Link order {link.order}
        </p>
      </div>
      {FLAGS.map(({ flag, label }) => {
        const on = links.isOn(gpo, link, flag);
        return (
          <span key={flag} className="flex justify-center">
            {canManage ? (
              <Switch aria-label={`${label}: link to ${place}`} checked={on} onChange={(e) => links.setFlag(gpo, link, flag, e.target.checked)} />
            ) : (
              <span className={on ? undefined : 'text-[var(--color-text-tertiary)]'}>
                <span className="sr-only">{label}: </span>
                {on ? 'Yes' : 'No'}
              </span>
            )}
          </span>
        );
      })}
      {canManage && (
        <Tooltip content="Unlink">
          <IconButton
            variant="ghost"
            size="xs"
            icon={<X aria-hidden="true" />}
            aria-label={`Unlink from ${place}`}
            onClick={() => links.unlink(gpo, link)}
            className="opacity-0 group-hover/item:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
          />
        </Tooltip>
      )}
    </li>
  );
}

