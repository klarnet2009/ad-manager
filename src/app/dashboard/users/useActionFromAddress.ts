'use client';

import { useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { useToast } from '@/components/ui';
import type { UserAction, UserRights } from '@/components/users/useUserRights';
import { writeUrl } from '@/hooks/urlState';
import { useUser } from '@/lib/query';
import { takeAddressAction } from '@/lib/utils/address-action';
import type { UserRow } from '@/lib/types/dto';

const ACTIONS: readonly string[] = ['reset-password', 'unlock'] satisfies UserAction[];

/**
 * The search opens a user with `&action=reset-password` or `&action=unlock`. The
 * action runs once, on the account as it is now, and then leaves the address, so
 * that a reload does not repeat it. A link from elsewhere only opens the user.
 */
export function useActionFromAddress(id: string | null, rights: UserRights, run: (action: UserAction, user: UserRow) => void) {
  const { addToast } = useToast();
  const action = useSearchParams().get('action');
  const { data: user, isPlaceholderData, isFetching, isError } = useUser(action ? id : null);

  useEffect(() => {
    // What was read a while ago may not show a lockout, so wait for the answer of now.
    if (!action || (id && !isError && (!user || isPlaceholderData || isFetching))) return;
    // React runs effects twice in development, and the address tells whether this one is done.
    if (!new URLSearchParams(window.location.search).has('action')) return;
    writeUrl({ action: undefined });
    if (!takeAddressAction(id, action) || !user || !ACTIONS.includes(action)) return;
    const wanted = action as UserAction;
    const reason = rights.reason(wanted, user);
    if (!rights.offers(wanted)) return;
    if (reason) addToast('info', `${reason}.`);
    else if (wanted === 'unlock' && user.lockedAt === null) addToast('info', `${user.name} is not locked.`);
    else {
      // Where the focus goes back to: nothing was pressed on this page.
      document.querySelector<HTMLElement>('[data-inspector] h2')?.focus();
      run(wanted, user);
    }
  }, [action, id, user, isPlaceholderData, isFetching, isError, rights, run, addToast]);
}
