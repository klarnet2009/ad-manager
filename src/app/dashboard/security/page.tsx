'use client';

import { useRef, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { Fingerprint, Laptop, MoreHorizontal, Pencil, Plus, MonitorSmartphone, Smartphone, Trash2, Usb, type LucideIcon } from 'lucide-react';
import {
  Alert,
  Badge,
  Button,
  DateTime,
  DropdownMenu,
  DropdownMenuItem,
  IconButton,
  LINK,
  PageHeader,
  Skeleton,
  useToast,
} from '@/components/ui';
import LoadFailure from '@/components/layout/LoadFailure';
import { useConfirm, useDialog } from '@/hooks';
import { usePermissions } from '@/lib/hooks/use-permissions';
import { useSession } from '@/lib/hooks/use-session';
import { useDeletePasskey, usePasskeys, useRegisterPasskey, type Passkey } from '@/lib/query';
import { KIND_LABELS, passkeyBlocker, passkeyKind, passkeyName, type PasskeyKind } from './passkey-text';
import RenamePasskeyDialog from './RenamePasskeyDialog';

const ICONS: Record<PasskeyKind, LucideIcon> = { key: Usb, phone: Smartphone, synced: MonitorSmartphone, device: Laptop };
const LIST = 'mt-4 divide-y divide-[var(--color-border-subtle)] border-y border-[var(--color-border-primary)]';
const never = () => () => {};

/** The passkeys of the signed-in person. It opens from the account button. */
export default function PasskeysPage() {
  const { addToast } = useToast();
  const { user } = useSession();
  const { can } = usePermissions();
  const passkeys = usePasskeys();
  const register = useRegisterPasskey();
  const remove = useDeletePasskey();
  const rename = useDialog<Passkey>();
  const { confirm, confirmDialog } = useConfirm();
  const registerRef = useRef<HTMLButtonElement>(null);
  const blocker = useSyncExternalStore(never, passkeyBlocker, () => null);

  // A passkey belongs to an AD account, and the local administrator has none.
  const isLocal = !!user?.dn?.startsWith('local:');
  const mayRegister = can('canManagePasskeys') && !isLocal;
  const rows = passkeys.data ?? [];

  const add = () =>
    register.mutate(undefined, {
      // false is the person's own cancel, and needs no word.
      onSuccess: (isRegistered) => isRegistered && addToast('success', 'Passkey registered. You can sign in with it now.'),
    });

  const askToDelete = async (passkey: Passkey) => {
    const isDeleted = await confirm({
      title: `Delete passkey “${passkeyName(passkey)}”?`,
      body: 'You can no longer sign in with it. Your password and your other passkeys keep working.',
      confirmLabel: 'Delete passkey',
      tone: 'danger',
      action: () => remove.mutateAsync(passkey),
    });
    if (!isDeleted) return;
    addToast('success', 'Passkey deleted');
    // The menu button went with its row. Until the dialog has left, it holds the focus.
    setTimeout(() => {
      const active = document.activeElement;
      if (active === document.body || active?.id === 'main-content') registerRef.current?.focus();
    }, 300);
  };

  return (
    <div className="max-w-[45rem]">
      <PageHeader
        title="Passkeys"
        count={rows.length > 0 ? rows.length : undefined}
        actions={
          mayRegister && (
            // Always here, so that it keeps the focus while the list below changes.
            <Button
              ref={registerRef}
              leftIcon={<Plus className="size-4" aria-hidden="true" />}
              isLoading={register.isPending}
              disabledReason={blocker ?? undefined}
              onClick={add}
            >
              Register passkey
            </Button>
          )
        }
      />

      {mayRegister && blocker && <Alert variant="warning" className="mt-4">{blocker}</Alert>}
      {register.error && (
        <Alert variant="error" className="mt-4" title="The passkey was not registered" description={register.error.message} onDismiss={register.reset} />
      )}
      {passkeys.isError && passkeys.data && (
        <Alert variant="warning" className="mt-4">The list could not be read again. It may be out of date.</Alert>
      )}

      {passkeys.isPending ? (
        <div aria-busy="true" className={LIST}>
          {[128, 96].map((width) => (
            <div key={width} className="flex h-16 items-center gap-3">
              <Skeleton width={16} height={16} />
              <div className="space-y-2">
                <Skeleton width={width} height={12} />
                <Skeleton width={224} height={10} />
              </div>
            </div>
          ))}
        </div>
      ) : !passkeys.data ? (
        <div className="mt-4">
          <LoadFailure text="Your passkeys could not be loaded" detail={passkeys.error.message} onRetry={() => void passkeys.refetch()} />
        </div>
      ) : rows.length === 0 ? (
        <div className="mt-4 border-y border-[var(--color-border-primary)] py-4 text-sm">
          <p className="font-medium text-[var(--color-text-primary)]">No passkeys yet</p>
          <p className="mt-0.5 text-pretty text-[var(--color-text-secondary)]">
            {isLocal
              ? 'The local administrator signs in with a password. Passkeys are for Active Directory accounts.'
              : mayRegister
                ? 'Sign in with your fingerprint, your face or a security key instead of typing your password.'
                : 'Your role signs in with a password. Administrators and operators can register passkeys.'}
          </p>
        </div>
      ) : (
        <ul aria-label="Your passkeys" className={LIST}>
          {rows.map((passkey) => (
            <PasskeyItem key={passkey.id} passkey={passkey} onRename={() => rename.open(passkey)} onDelete={() => void askToDelete(passkey)} />
          ))}
        </ul>
      )}

      {can('canViewAuditLogs') && user && (
        <p className="mt-4 text-[var(--color-text-secondary)]">
          Every sign-in is in the audit log.{' '}
          <Link
            href={`/dashboard/audit?view=sign-ins&search=${encodeURIComponent(user.samAccountName)}`}
            className={LINK}
          >
            Show my sign-ins
          </Link>
        </p>
      )}

      {confirmDialog}
      {rename.item && <RenamePasskeyDialog key={rename.key} isOpen={rename.isOpen} onClose={rename.close} passkey={rename.item} />}
    </div>
  );
}

function PasskeyItem({ passkey, onRename, onDelete }: { passkey: Passkey; onRename: () => void; onDelete: () => void }) {
  const kind = passkeyKind(passkey);
  const name = passkeyName(passkey);
  const Icon = kind ? ICONS[kind] : Fingerprint;
  return (
    <li className="flex min-h-16 items-start gap-3 py-3">
      <Icon className="mt-0.5 size-4 shrink-0 text-[var(--color-text-secondary)]" strokeWidth={1.75} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium" title={name}>{name}</span>
          {passkey.outdated && <Badge variant="warning" size="xs">Outdated</Badge>}
        </p>
        <p className="mt-0.5 text-xs text-[var(--color-text-secondary)]">
          {kind && KIND_LABELS[kind] !== name && `${KIND_LABELS[kind]} · `}
          Added <DateTime value={passkey.createdAt} /> · {passkey.lastUsedAt ? <>Last used <DateTime value={passkey.lastUsedAt} /></> : 'Not used yet'}
        </p>
        {passkey.outdated && (
          <p className="mt-1 text-xs text-pretty text-[var(--color-tint-warning-text)]">
            It no longer signs you in, because a passkey ends when the password changes. Delete it and register a new one.
          </p>
        )}
      </div>
      <DropdownMenu
        align="end"
        aria-label={`Actions for ${name}`}
        trigger={<IconButton variant="ghost" size="sm" icon={<MoreHorizontal aria-hidden="true" />} aria-label={`Actions for ${name}`} />}
      >
        <DropdownMenuItem icon={<Pencil aria-hidden="true" />} onSelect={onRename}>Rename</DropdownMenuItem>
        <DropdownMenuItem icon={<Trash2 aria-hidden="true" />} variant="danger" onSelect={onDelete}>Delete</DropdownMenuItem>
      </DropdownMenu>
    </li>
  );
}
