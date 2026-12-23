'use client';

import { useRef, type ReactNode } from 'react';
import Link from 'next/link';
import { X } from 'lucide-react';
import { clsx } from 'clsx';
import { Button, IconButton, Tooltip } from '@/components/ui';

export interface MembershipItemProps {
  dn: string;
  name: string;
  /** 16px, or nothing while the kind is not known. */
  icon: ReactNode;
  /** Left out when there is no page for this object. */
  href?: string;
  /** After the name: Tier-0. */
  badge?: ReactNode;
  /** At the end of the line, quiet: the logon name, the OU. */
  detail?: ReactNode;
  /** The detail tells what this is, so a long name is cut off before it. */
  keepDetail?: boolean;
  /** Not saved yet. */
  state?: 'added' | 'removed';
  onUndo?: () => void;
  /** Leave it out when the person may not remove it. */
  onRemove?: () => void;
  /** With `onRemove`: "Remove from group". Without it, the line keeps the room of a cross that is always there on touch, so that all lines end alike. */
  removeText?: string;
  /** With `onRemove`: "Remove from Sales Team". */
  removeLabel?: string;
}

/** One line of a membership: a group of a person, or a member of a group. Changes wait for Save and can be taken back until then. */
export default function MembershipItem({ dn, name, icon, href, badge, detail, keepDetail = false, state, onUndo, onRemove, removeText, removeLabel = '' }: MembershipItemProps) {
  const ref = useRef<HTMLLIElement>(null);

  /** The pressed button gives way to another one, or goes with its line. The focus stays near. */
  const change = (action?: () => void) => {
    const field = ref.current?.closest('[data-section]')?.querySelector('input');
    action?.();
    setTimeout(() => {
      if (document.activeElement !== document.body) return;
      (ref.current?.querySelector('button') ?? field)?.focus({ preventScroll: true });
    });
  };

  const look = clsx('min-w-0 truncate font-medium', state === 'removed' && 'text-[var(--color-text-secondary)] line-through');
  return (
    <li
      ref={ref}
      className={clsx(
        'group/item relative flex h-9 items-center gap-2.5 rounded-[var(--radius-sm)] px-2 pointer-coarse:h-12',
        state ? 'bg-[var(--color-accent-tint)]' : 'hover:bg-[var(--color-bg-hover)]'
      )}
    >
      <span className="size-4 shrink-0 text-[var(--color-text-tertiary)] [&_svg]:size-4" aria-hidden="true">
        {icon}
      </span>
      {href ? (
        <Link href={href} scroll={false} title={dn} className={clsx('inline-link hover:underline', look)}>
          {name}
        </Link>
      ) : (
        <span title={dn} className={look}>
          {name}
        </span>
      )}
      {badge}
      {state ? (
        <>
          <span className="ms-auto shrink-0 text-xs text-[var(--color-text-secondary)]">{state === 'added' ? 'Will be added' : 'Will be removed'}</span>
          <Button variant="ghost" size="xs" onClick={() => change(onUndo)} aria-label={`Undo: ${name} ${state === 'added' ? 'will be added' : 'will be removed'}`}>
            Undo
          </Button>
        </>
      ) : (
        <>
          <span
            className={clsx(
              'ms-auto truncate text-xs text-[var(--color-text-tertiary)]',
              keepDetail ? 'shrink-0' : 'min-w-0 shrink-[3]',
              // It ends where the fields above end, and gives its place to the cross while that shows.
              onRemove && 'group-hover/item:opacity-0 group-has-[button:focus-visible]/item:opacity-0 pointer-coarse:opacity-100!'
            )}
          >
            {detail}
          </span>
          {!onRemove && removeText && <span className="hidden size-11 shrink-0 pointer-coarse:block" />}
          {onRemove && (
            <Tooltip content={removeText}>
              <IconButton
                variant="ghost"
                size="xs"
                icon={<X aria-hidden="true" />}
                aria-label={removeLabel}
                onClick={() => change(onRemove)}
                className="absolute end-1 opacity-0 group-hover/item:opacity-100 focus-visible:opacity-100 pointer-coarse:static pointer-coarse:opacity-100"
              />
            </Tooltip>
          )}
        </>
      )}
    </li>
  );
}
