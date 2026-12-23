'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { RefreshCw } from 'lucide-react';
import { Alert, Button, Input, Switch } from '@/components/ui';
import Modal from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { csrfFetch, parseErrorResponse } from '@/lib/utils/csrf-client';
import { clearSessionCache } from '@/lib/hooks/use-session';
import { resetPasswordSchema, type ResetPasswordFormData } from '@/lib/utils/input-validator';
import { generatePassword as generateSecurePassword } from '@/lib/utils/password-generator';
import PolicyPasswordRequirements from '@/components/users/PolicyPasswordRequirements';
import IssuedPassword from './IssuedPassword';

interface ResetPasswordModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Runs once the password is changed, before the dialog closes. */
  onSuccess?: () => void;
  user: {
    samAccountName: string;
    displayName: string;
  } | null;
}

export default function ResetPasswordModal({ isOpen, onClose, onSuccess, user }: ResetPasswordModalProps) {
  const router = useRouter();
  const { addToast } = useToast();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [generated, setGenerated] = useState('');
  // A generated password stays on screen until the person dismisses it.
  const [issuedPassword, setIssuedPassword] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    reset,
    formState: { errors, isValid },
  } = useForm<ResetPasswordFormData>({
    resolver: zodResolver(resetPasswordSchema),
    mode: 'onChange',
    defaultValues: {
      newPassword: '',
      confirmPassword: '',
      forceChangeOnNextLogin: true,
    },
  });

  const newPassword = watch('newPassword');
  const forceChange = watch('forceChangeOnNextLogin');
  const isGenerated = Boolean(generated) && newPassword === generated;

  useEffect(() => {
    if (isOpen) {
      reset({
        newPassword: '',
        confirmPassword: '',
        forceChangeOnNextLogin: true,
      });
      setError('');
      setIsLoading(false);
      setGenerated('');
      setIssuedPassword(null);
    }
  }, [isOpen, reset, user?.samAccountName]);

  // The dialog stays mounted: do not leave a password in the page once it has faded out.
  useEffect(() => {
    if (isOpen) return;
    const timer = setTimeout(() => {
      reset();
      setGenerated('');
      setIssuedPassword(null);
    }, 300);
    return () => clearTimeout(timer);
  }, [isOpen, reset]);

  // The dialog stays mounted, so autoFocus cannot do this.
  useEffect(() => {
    if (isOpen && !issuedPassword) formRef.current?.querySelector('input')?.focus();
  }, [isOpen, issuedPassword]);

  // Closing in flight would lose the one-time password or show it under another account.
  const handleClose = () => {
    if (!isLoading) onClose();
  };

  const handleGeneratePassword = () => {
    const password = generateSecurePassword(16);
    setGenerated(password);
    setValue('newPassword', password, { shouldValidate: true, shouldDirty: true });
    setValue('confirmPassword', password, { shouldValidate: true, shouldDirty: true });
  };

  const onSubmit = async (data: ResetPasswordFormData) => {
    if (!user || isLoading) return;

    setIsLoading(true);
    setError('');
    try {
      const response = await csrfFetch(`/api/users/${encodeURIComponent(user.samAccountName)}/reset-password`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          newPassword: data.newPassword,
          forceChangeOnNextLogin: data.forceChangeOnNextLogin,
          confirmed: true,
        }),
      });

      if (!response.ok) {
        const errorMsg = await parseErrorResponse(response, 'Unable to reset password. Try again.');
        if (response.status === 401) {
          clearSessionCache();
          router.push('/login');
        }
        throw new Error(errorMsg);
      }

      const result = await response.json();
      // The server leaves the change out for a password that never expires.
      if (result.forceChangeOnNextLogin === false) setValue('forceChangeOnNextLogin', false);
      onSuccess?.();

      if (data.newPassword === generated) {
        setIssuedPassword(data.newPassword);
        return;
      }

      addToast('success', `Password reset for ${user.displayName || user.samAccountName}`);
      onClose();
    } catch (error: unknown) {
      console.error('Reset password error:', error);
      setError(error instanceof Error ? error.message : 'Unable to reset password. Try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      closeOnOverlayClick={!issuedPassword}
      closeOnEscape={!issuedPassword}
      title={`${issuedPassword ? 'Password reset' : 'Reset password'} — ${user?.displayName || user?.samAccountName}`}
      size="md"
      footer={
        issuedPassword ? (
          <Button variant="outline" onClick={onClose}>
            Done
          </Button>
        ) : (
          <>
            <Button variant="outline" onClick={onClose} disabled={isLoading}>
              Cancel
            </Button>
            <Button type="submit" form="reset-password-form" disabled={!isValid} isLoading={isLoading}>
              Reset password
            </Button>
          </>
        )
      }
    >
      {issuedPassword ? (
        <>
          <IssuedPassword account={user?.samAccountName ?? ''} password={issuedPassword} />
          {forceChange && (
            <p className="text-sm text-[var(--color-text-secondary)]">
              The user must choose a new password at the next logon.
            </p>
          )}
        </>
      ) : (
        <form ref={formRef} id="reset-password-form" onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          {error && <Alert variant="error">{error}</Alert>}

          <p className="text-sm text-[var(--color-text-secondary)]">
            The current password of{' '}
            <span className="font-mono text-[var(--color-text-primary)]">{user?.samAccountName}</span> stops working at
            once. Pass the new one on over a secure channel.
          </p>

          <div className="flex items-end gap-2 max-sm:flex-col max-sm:items-stretch">
            <Input
              label="New password"
              // A generated password has to be read out or checked, so it is not masked.
              type={isGenerated ? 'text' : 'password'}
              className={isGenerated ? 'font-mono' : undefined}
              autoComplete="new-password"
              spellCheck={false}
              autoCapitalize="none"
              autoCorrect="off"
              aria-invalid={errors.newPassword ? true : undefined}
              aria-describedby={errors.newPassword ? 'reset-password-error' : undefined}
              {...register('newPassword')}
            />
            <Button
              type="button"
              variant="outline"
              leftIcon={<RefreshCw className="h-4 w-4" />}
              onClick={handleGeneratePassword}
              className="shrink-0"
              aria-label={isGenerated ? undefined : 'Generate strong password'}
            >
              {isGenerated ? 'Generate again' : 'Generate'}
            </Button>
          </div>
          {errors.newPassword?.message && newPassword && (
            <p id="reset-password-error" className="-mt-2 text-sm text-[var(--color-tint-error-text)]">
              {errors.newPassword.message}
            </p>
          )}

          {!isGenerated && (
            <>
              <Input
                label="Confirm password"
                type="password"
                autoComplete="new-password"
                spellCheck={false}
                autoCapitalize="none"
                autoCorrect="off"
                error={errors.confirmPassword?.message}
                {...register('confirmPassword')}
              />
              {newPassword && <PolicyPasswordRequirements password={newPassword} />}
            </>
          )}

          <Switch
            label="User must change password at next logon"
            checked={forceChange}
            onChange={(e) => setValue('forceChangeOnNextLogin', e.target.checked, { shouldDirty: true })}
          />
        </form>
      )}
    </Modal>
  );
}
