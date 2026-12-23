'use client';

import { useState } from 'react';
import { Check } from 'lucide-react';
import { Alert, Button, Checkbox, FormDialog } from '@/components/ui';
import { useResetPassword, type PasswordResetResult } from '@/lib/query';
import type { UserRow } from '@/lib/types/dto';
import { accountEndText } from '@/lib/utils/account-status';
import { formatDateTime } from '@/lib/utils/ad-time';
import { isTierZeroUser } from '@/lib/utils/tier0';
import { IssuedPassword, LEAVE_WITHOUT_COPY, NewPasswordField, useCopiedPassword, useNewPassword } from './NewPassword';

export interface ResetPasswordDialogProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserRow;
}

/**
 * A new password for one account, ready to be copied. Mount it with `useDialog`,
 * so that no password stays behind.
 */
export default function ResetPasswordDialog({ isOpen, onClose, user }: ResetPasswordDialogProps) {
  const reset = useResetPassword();
  const password = useNewPassword();
  const copied = useCopiedPassword();
  const [tried, setTried] = useState(false);
  const [mustChange, setMustChange] = useState(!user.passwordNeverExpires);
  const [unlock, setUnlock] = useState(!!user.lockedAt);
  const [result, setResult] = useState<PasswordResetResult | null>(null);

  const submit = async () => {
    setTried(true);
    if (!password.isValid) return;
    const answer = await reset.mutateAsync({ dn: user.dn, newPassword: password.value, forceChangeOnNextLogin: mustChange, unlock });
    setResult(answer);
    await copied.copy(answer.password);
  };

  const isLocked = !!user.lockedAt;
  const obstacle = !user.enabled
    ? 'This account is disabled. The person cannot sign in before it is enabled.'
    : user.accountState === 'expired'
      ? `This account has expired (${accountEndText(user.accountExpires)}). The person cannot sign in before its end is changed.`
      : undefined;

  if (result) {
    const facts = [
      result.unlocked && 'The account is unlocked',
      result.mustChangePassword && 'The password must be changed at the next logon',
    ].filter(Boolean);
    return (
      <FormDialog
        isOpen={isOpen}
        onClose={onClose}
        title="Password reset"
        description={`${user.name} · ${user.samAccountName}`}
        isDirty={copied.state !== 'copied'}
        question={LEAVE_WITHOUT_COPY}
        onSubmit={() => {}}
        submitLabel="Done"
        footer={(close) => (
          <Button key="done" onClick={close} autoFocus>
            Done
          </Button>
        )}
      >
        <div className="space-y-4">
          <IssuedPassword password={result.password} copied={copied} />
          {result.warnings.map((warning) => (
            <Alert key={warning} variant="warning">
              {warning}
            </Alert>
          ))}
          {facts.length > 0 && (
            <ul className="space-y-1.5 text-sm">
              {facts.map((fact) => (
                <li key={String(fact)} className="flex items-center gap-2">
                  <Check className="size-4 shrink-0 text-[var(--color-tint-success-text)]" aria-hidden="true" />
                  {fact}
                </li>
              ))}
            </ul>
          )}
        </div>
      </FormDialog>
    );
  }

  return (
    <FormDialog
      isOpen={isOpen}
      onClose={onClose}
      title={`Reset password for ${user.name}`}
      description={`The current password of ${user.samAccountName} stops working at once.`}
      // Without an answer the password on screen may be the new one already.
      isDirty={!password.isGenerated || !!reset.error?.outcomeUnknown}
      onSubmit={submit}
      submitLabel="Reset and copy"
      focusSubmit
    >
      <div className="space-y-4">
        {obstacle && <Alert variant="warning">{obstacle}</Alert>}
        {isTierZeroUser(user) && (
          <Alert variant="warning">This is a Tier-0 account: it controls the domain. Services that sign in with it stop working.</Alert>
        )}
        <NewPasswordField password={password} error={tried && !password.isValid ? 'The password does not meet the rules below' : undefined} />
        <div className="space-y-2.5">
          {user.lockedAt !== null && (
            <div>
              <Checkbox label={isLocked ? 'Unlock the account' : 'Also unlock the account, if it is locked'} checked={unlock} onChange={(e) => setUnlock(e.target.checked)} />
              {isLocked && <p className="ps-6 text-xs text-[var(--color-text-secondary)]">Locked since {formatDateTime(user.lockedAt)}</p>}
            </div>
          )}
          <div>
            <Checkbox
              label="Must be changed at the next logon"
              checked={mustChange}
              disabled={user.passwordNeverExpires}
              onChange={(e) => setMustChange(e.target.checked)}
            />
            {user.passwordNeverExpires && (
              <p className="ps-6 text-xs text-[var(--color-text-secondary)]">Not possible, because the password of this account never expires.</p>
            )}
          </div>
        </div>
      </div>
    </FormDialog>
  );
}
