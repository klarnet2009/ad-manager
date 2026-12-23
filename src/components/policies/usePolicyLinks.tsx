'use client';

import { useEffect, useRef, useState } from 'react';
import { useToast } from '@/components/ui';
import { UNDO_TOAST } from '@/components/users/useUserBulk';
import { useConfirm } from '@/hooks';
import { containerPath, errorMessage, gpoKey, linkName, useLinkGpo, useUnlinkGpo, useUpdateGpoLink } from '@/lib/query';
import type { GpoLink, GpoRow } from '@/lib/types/dto';
import { failureTitle, linkReach, type LinkFlag } from './policy-text';

type Change = LinkFlag | 'unlink';

/** A line does not break before the slash of a path. */
const placeOf = (link: GpoLink) => containerPath(link.targetDN).replaceAll(' /', '\u00a0/');

const keyOf = (gpo: GpoRow, link: GpoLink, change: Change) => `${gpoKey(gpo.id)} ${link.targetDN} ${change}`;

function doneText(gpo: GpoRow, link: GpoLink, flag: LinkFlag, value: boolean): string {
  const place = placeOf(link);
  if (flag === 'enabled') return `Link of ${gpo.name} to ${place} ${value ? 'enabled' : 'disabled'}`;
  return `${gpo.name} is ${value ? 'enforced' : 'no longer enforced'} on ${place}`;
}

/** What a change means when it reaches the domain controllers. */
function questionOf(gpo: GpoRow, link: GpoLink, change: Change, value: boolean) {
  const place = placeOf(link);
  const whom = linkReach(link.targetDN) === 'domain' ? 'every user and computer in the domain, including the domain controllers' : 'the domain controllers';
  if (change === 'enforced') {
    return value
      ? { title: `Enforce ${gpo.name} on ${place}?`, body: `It applies to ${whom}. Its settings then win over every policy below, also where an OU blocks inheritance.`, confirmLabel: 'Enforce policy' }
      : { title: `Stop enforcing ${gpo.name} on ${place}?`, body: `It applies to ${whom}. Policies below can then override its settings, and OUs that block inheritance no longer get it.`, confirmLabel: 'Stop enforcing' };
  }
  if (change === 'enabled' && value) {
    return { title: `Enable the link to ${place}?`, body: `${gpo.name} then applies to ${whom}.`, confirmLabel: 'Enable link' };
  }
  const body = `Through this link ${gpo.name} applies to ${whom}. That ends with the next policy refresh.`;
  return change === 'enabled'
    ? { title: `Disable the link to ${place}?`, body, confirmLabel: 'Disable link' }
    : { title: `Unlink ${gpo.name} from ${place}?`, body, confirmLabel: 'Unlink policy' };
}

/**
 * The changes to the links of policies. The page shows a change at once and
 * takes it back when the directory refuses it; every change offers Undo. What
 * reaches the domain controllers asks first. Render `confirmDialog` once.
 */
export function usePolicyLinks(openId: string | null) {
  const { addToast } = useToast();
  const { confirm, confirmDialog } = useConfirm();
  const { mutateAsync: update } = useUpdateGpoLink();
  const { mutateAsync: remove } = useUnlinkGpo();
  const { mutateAsync: add } = useLinkGpo();
  const [wanted, setWanted] = useState<Record<string, { value: boolean; turn: number }>>({});
  const [failure, setFailure] = useState<{ id: string; message: string } | null>(null);
  const turns = useRef(0);
  /** One write after the other, so that the last click is also the last one that the directory hears. */
  const queue = useRef<Promise<void>>(Promise.resolve());
  const open = useRef(openId);
  useEffect(() => {
    open.current = openId;
  });

  const report = (gpo: GpoRow, error: unknown) => {
    const message = errorMessage(error);
    if (open.current && gpoKey(open.current) === gpoKey(gpo.id)) setFailure({ id: gpoKey(gpo.id), message });
    else addToast('error', message, { title: failureTitle(error, `${gpo.name} was not changed`, `${gpo.name} may have been changed`) });
  };

  const say = (about: string, text: string, warnings: string[] | undefined, undo?: () => void) => {
    const action = undo && { label: 'Undo', onClick: undo };
    if (warnings?.length) addToast('warning', warnings.join('. '), { title: text, isPersistent: true, action, about: [about] });
    else addToast('success', text, action && { ...UNDO_TOAST, action, about: [about] });
  };

  /** Shows the wish until the directory has answered, and then what the directory says. */
  const atOnce = (gpo: GpoRow, link: GpoLink, change: Change, value: boolean, work: () => Promise<void>) => {
    const key = keyOf(gpo, link, change);
    const turn = ++turns.current;
    setFailure(null);
    setWanted((now) => ({ ...now, [key]: { value, turn } }));
    queue.current = queue.current
      .then(work)
      .catch((error: unknown) => report(gpo, error))
      .finally(() =>
        setWanted((now) => {
          if (now[key]?.turn !== turn) return now;
          const { [key]: _done, ...rest } = now;
          return rest;
        })
      );
  };

  const writeFlag = async (gpo: GpoRow, link: GpoLink, flag: LinkFlag, value: boolean, isUndo = false) => {
    const { warnings } = await update({ id: gpo.id, targetDN: link.targetDN, [flag]: value });
    say(linkName(gpo.id, link.targetDN), doneText(gpo, link, flag, value), warnings, isUndo ? undefined : () => atOnce(gpo, link, flag, !value, () => writeFlag(gpo, link, flag, !value, true)));
  };

  const writeUnlink = async (gpo: GpoRow, link: GpoLink) => {
    const { targetDN, enabled, enforced, order } = link;
    const place = placeOf(link);
    const about = linkName(gpo.id, targetDN);
    await remove({ id: gpo.id, targetDN });
    say(about, `${gpo.name} unlinked from ${place}`, undefined, () => {
      setFailure(null);
      add({ id: gpo.id, targetDN, enabled, enforced, order }).then(
        ({ warnings }) => say(about, `${gpo.name} linked to ${place} again`, warnings),
        (error: unknown) => report(gpo, error)
      );
    });
  };

  const run = (gpo: GpoRow, link: GpoLink, change: Change, value: boolean) => {
    const work = () => (change === 'unlink' ? writeUnlink(gpo, link) : writeFlag(gpo, link, change, value));
    if (linkReach(link.targetDN)) {
      setFailure(null);
      void confirm({ ...questionOf(gpo, link, change, value), action: work });
    } else atOnce(gpo, link, change, value, work);
    if (change === 'unlink') {
      // The row goes, and the focus with it.
      setTimeout(() => {
        if (document.activeElement === document.body) document.querySelector<HTMLElement>('[data-inspector] h2')?.focus();
      });
    }
  };

  return {
    /** The links as the person wants them: without one that is being removed. */
    linksOf: (gpo: GpoRow) => gpo.gpoLinks?.filter((link) => !wanted[keyOf(gpo, link, 'unlink')]) ?? null,
    isOn: (gpo: GpoRow, link: GpoLink, flag: LinkFlag) => wanted[keyOf(gpo, link, flag)]?.value ?? link[flag],
    setFlag: (gpo: GpoRow, link: GpoLink, flag: LinkFlag, value: boolean) => run(gpo, link, flag, value),
    unlink: (gpo: GpoRow, link: GpoLink) => run(gpo, link, 'unlink', true),
    failure,
    confirmDialog,
  };
}

export type PolicyLinks = ReturnType<typeof usePolicyLinks>;
