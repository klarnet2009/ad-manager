'use client';

import { useRef, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { KeyRound, Laptop, MoreHorizontal, Pencil, Plus, MonitorSmartphone, Smartphone, Trash2, Usb, type LucideIcon } from 'lucide-react';
import {
  Alert,
  Badge,
  Button,
  DateTime,
  DropdownMenu,
  DropdownMenuItem,
  EmptyState,
  ErrorState,
  IconButton,
  PageHeader,
  Skeleton,
  useToast,
} from '@/components/ui';
import { useConfirm, useDialog } from '@/hooks';
import { usePermissions } from '@/lib/hooks/use-permissions';
import { useSession } from '@/lib/hooks/use-session';
import { useDeletePasskey, usePasskeys, useRegisterPasskey, type Passkey } from '@/lib/query';
import { KIND_LABELS, passkeyBlocker, passkeyKind, passkeyName, type PasskeyKind } from './passkey-text';
import RenamePasskeyDialog from './RenamePasskeyDialog';

const ICONS: Record<PasskeyKind, LucideIcon> = { key: Usb, phone: Smartphone, synced: MonitorSmartphone, device: Laptop };
const LIST = 'mt-4 divide-y divide-[var(--color-border-subtle)] rounded-[var(--radius-xl)] shadow-[var(--shadow-ring)]';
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

  const mayRegister = can('canManagePasskeys');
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
    // The menu button went with its row.
    requestAnimationFrame(() => registerRef.current?.focus());
  };

  const registerButton = mayRegister && (
    <Button
      ref={registerRef}
      leftIcon={<Plus className="size-4" aria-hidden="true" />}
      isLoading={register.isPending}
      disabledReason={blocker ?? undefined}
      onClick={add}
    >
      Register passkey
    </Button>
  );

  return (
    <div className="max-w-[45rem]">
      <PageHeader title="Passkeys" count={rows.length > 0 ? rows.length : undefined} actions={rows.length > 0 && registerButton} />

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
            <div key={width} className="flex h-16 items-center gap-3 px-4">
              <Skeleton width={36} height={36} rounded="md" />
              <div className="space-y-2">
                <Skeleton width={width} height={12} />
                <Skeleton width={224} height={10} />
              </div>
            </div>
          ))}
        </div>
      ) : !passkeys.data ? (
        <ErrorState title="Your passkeys could not be loaded" message={passkeys.error.message} onRetry={() => void passkeys.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          variant="card"
          className="mt-4"
          title="No passkeys yet"
          description={
            mayRegister
              ? 'Sign in with your fingerprint, your face or a security key instead of typing your password.'
              : 'Your role signs in with a password. Administrators and operators can register passkeys.'
          }
        >
          {registerButton && <div className="mt-4">{registerButton}</div>}
        </EmptyState>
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
            className="text-[var(--color-text-link)] hover:text-[var(--color-text-link-hover)] hover:underline"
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
  const Icon = kind ? ICONS[kind] : KeyRound;
  return (
    <li className="flex min-h-16 items-center gap-3 px-4 py-3">
      <span
        aria-hidden="true"
        className="flex size-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-bg-tertiary)] text-[var(--color-text-secondary)] [&_svg]:size-4.5"
      >
        <Icon strokeWidth={1.75} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium" title={name}>{name}</span>
          {passkey.outdated && <Badge variant="warning" size="xs">Outdated</Badge>}
        </p>
        <p className="mt-0.5 flex flex-wrap gap-x-4 text-xs text-[var(--color-text-secondary)]">
          {kind && KIND_LABELS[kind] !== name && <span>{KIND_LABELS[kind]}</span>}
          <span>Added <DateTime value={passkey.createdAt} /></span>
          <span>{passkey.lastUsedAt ? <>Last used <DateTime value={passkey.lastUsedAt} /></> : 'Not used yet'}</span>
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
