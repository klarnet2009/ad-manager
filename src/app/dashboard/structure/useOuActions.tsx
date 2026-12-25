'use client';

import { useRef } from 'react';
import { FolderInput, FolderPlus, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { Button, DropdownMenu, DropdownMenuItem, DropdownMenuSeparator, IconButton, useToast } from '@/components/ui';
import { UNDO_TOAST } from '@/components/users/useUserBulk';
import { useConfirm, useDialog } from '@/hooks';
import { usePermissions } from '@/lib/hooks/use-permissions';
import { containerPath, errorMessage, rebaseDn, useDeleteOu, useMoveOu, useRenameOu, type OuContents, type OuNode } from '@/lib/query';
import type { OuRow } from '@/lib/types/dto';
import { parentDn } from '@/lib/utils/dn-helpers';
import { EditOuDialog, MoveOuDialog, NewOuDialog } from './OuDialogs';

/** The name of an OU, not a place in it. Active Directory keeps this one where it is. */
const isBuiltIn = (dn: string) => /^OU=Domain Controllers,DC=/i.test(dn);
const BUILT_IN = 'Active Directory needs this OU as it is';

interface OuActionsOptions {
  onCreated: (dn: string) => void;
  /** The DN of the OU and of everything in it has changed. */
  onRebased: (from: string, to: string) => void;
  onDeleted: (dn: string) => void;
}

/** Create, edit, move and delete, for administrators. Render `dialogs` once. Everything else is null for the other roles. */
export function useOuActions({ onCreated, onRebased, onDeleted }: OuActionsOptions) {
  const canManage = usePermissions().can('canManageOUs');
  const { addToast } = useToast();
  const { confirm, confirmDialog } = useConfirm();
  const rename = useRenameOu();
  const move = useMoveOu();
  const remove = useDeleteOu();
  const create = useDialog<string>();
  const edit = useDialog<OuRow>();
  const relocate = useDialog<OuRow>();

  /** Every change of a DN, oldest first, because "Undo" may come after another change. */
  const trail = useRef<{ from: string; to: string }[]>([]);
  const rebased = (from: string, to: string) => {
    trail.current.push({ from, to });
    onRebased(from, to);
  };

  /** The change is done already; this tells about it and offers the way back. `now` gives the present DN of an older one. */
  const report = (text: string, from: string, to: string, takeBack: (now: (dn: string) => string) => Promise<{ newDn: string }>, done: string) => {
    rebased(from, to);
    const since = trail.current.length;
    const undo = async () => {
      const now = (dn: string) => trail.current.slice(since).reduce((current, step) => rebaseDn(current, step.from, step.to), dn);
      try {
        const { newDn } = await takeBack(now);
        rebased(now(to), newDn);
        addToast('success', done);
      } catch (error) {
        addToast('error', errorMessage(error), { title: 'Undo did not work' });
      }
    };
    addToast('success', text, { ...UNDO_TOAST, about: [to], action: { label: 'Undo', onClick: () => void undo() } });
  };

  const askToDelete = async (ou: OuRow) => {
    const isDone = await confirm({
      title: `Delete ${ou.name}?`,
      body: (
        <>
          The organizational unit <strong className="font-medium text-[var(--color-text-primary)]">{containerPath(ou.dn)}</strong> and its policy links are deleted from Active Directory. This cannot be undone. An OU that still holds objects is not deleted.
        </>
      ),
      confirmLabel: 'Delete OU',
      tone: 'danger',
      action: async () => {
        await remove.mutateAsync({ dn: ou.dn });
        onDeleted(ou.dn);
      },
    });
    if (isDone) addToast('success', `${ou.name} deleted`);
  };

  const whyNotDelete = ({ id, children }: OuNode, contents?: OuContents) => {
    if (isBuiltIn(id)) return BUILT_IN;
    const inside = children.length + (contents ? contents.users.length + contents.groups.length + contents.computers.length + (contents.others?.length ?? 0) : 0);
    return inside > 0 ? `Not empty. Move or delete the ${inside === 1 ? 'object' : `${inside.toLocaleString('en')} objects`} in it first` : undefined;
  };

  /** Menu items for a node of the tree. `more` leaves out what the head of the OU has as buttons. */
  const menu = (node: OuNode, { contents, more = false }: { contents?: OuContents; more?: boolean } = {}) => {
    if (!canManage) return null;
    const { ou } = node;
    const fixed = isBuiltIn(node.id) ? BUILT_IN : undefined;
    return (
      <>
        <DropdownMenuItem icon={<FolderPlus />} onSelect={() => create.open(node.id)}>New OU here</DropdownMenuItem>
        {ou && !more && (
          <>
            <DropdownMenuItem icon={<Pencil />} disabledReason={fixed} onSelect={() => edit.open(ou)}>Edit</DropdownMenuItem>
            <DropdownMenuItem icon={<FolderInput />} disabledReason={fixed} onSelect={() => relocate.open(ou)}>Move</DropdownMenuItem>
          </>
        )}
        {ou && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="danger" icon={<Trash2 />} disabledReason={whyNotDelete(node, contents)} onSelect={() => void askToDelete(ou)}>Delete</DropdownMenuItem>
          </>
        )}
      </>
    );
  };

  const buttons = (node: OuNode, contents: OuContents | undefined) => {
    const { ou } = node;
    if (!canManage || !ou) return null;
    const fixed = isBuiltIn(ou.dn) ? BUILT_IN : undefined;
    return (
      <>
        <Button variant="outline" size="sm" disabledReason={fixed} onClick={() => edit.open(ou)}>Edit</Button>
        <Button variant="outline" size="sm" disabledReason={fixed} onClick={() => relocate.open(ou)}>Move</Button>
        <DropdownMenu
          align="end"
          aria-label="More actions"
          trigger={<IconButton variant="outline" size="sm" icon={<MoreHorizontal aria-hidden="true" />} aria-label="More actions" />}
        >
          {menu(node, { contents, more: true })}
        </DropdownMenu>
      </>
    );
  };

  const dialogs = (
    <>
      {confirmDialog}
      {create.item && (
        <NewOuDialog
          key={`new-${create.key}`}
          isOpen={create.isOpen}
          onClose={create.close}
          parent={create.item}
          onCreated={(ou, warnings) => {
            onCreated(ou.dn);
            if (warnings.length > 0) addToast('warning', warnings.join('. '), { title: `${ou.name} created`, isPersistent: true });
            else addToast('success', `${ou.name} created`);
          }}
        />
      )}
      {edit.item && (
        <EditOuDialog
          key={`edit-${edit.key}`}
          isOpen={edit.isOpen}
          onClose={edit.close}
          ou={edit.item}
          onDescribed={() => addToast('success', `${edit.item!.name} saved`)}
          onRenamed={(newDn, name) => {
            const { dn, name: before } = edit.item!;
            report(`${before} renamed to ${name}`, dn, newDn, (now) => rename.mutateAsync({ dn: now(newDn), name: before }), `Renamed back to ${before}`);
          }}
        />
      )}
      {relocate.item && (
        <MoveOuDialog
          key={`move-${relocate.key}`}
          isOpen={relocate.isOpen}
          onClose={relocate.close}
          ou={relocate.item}
          onMoved={(newDn) => {
            const { dn, name } = relocate.item!;
            const from = parentDn(dn);
            report(`${name} moved to ${containerPath(parentDn(newDn))}`, dn, newDn, (now) => move.mutateAsync({ dn: now(newDn), parentDn: now(from) }), `${name} moved back to ${containerPath(from)}`);
          }}
        />
      )}
    </>
  );

  return { canManage, create: create.open, menu: canManage ? menu : null, buttons, dialogs };
}
