import { Input, PasswordRequirements } from '@/components/ui';
import { LOCAL_ADMIN_MIN_LENGTH } from '@/lib/utils/input-validator';
import { PLAIN } from './SetupGroup';
import type { Setup } from './useSetup';

/** The one account outside AD, for the day when AD does not answer. */
export default function LocalAdminStep({ setup }: { setup: Setup }) {
  const { register, watch, formState: { errors } } = setup.form;
  return (
    <>
      <Input
        id="setup-local-username"
        label="Username"
        aria-required="true"
        {...PLAIN}
        autoComplete="username"
        error={errors.localAdminUsername?.message}
        helperText="It signs in on the normal page when AD does not answer, or when AD has no account with this name."
        {...register('localAdminUsername')}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          id="setup-local-password"
          label="Password"
          type="password"
          aria-required="true"
          autoComplete="new-password"
          error={errors.localAdminPassword?.message}
          {...register('localAdminPassword')}
        />
        <Input
          id="setup-local-confirm"
          label="Confirm password"
          type="password"
          aria-required="true"
          autoComplete="new-password"
          error={errors.localAdminConfirm?.message}
          {...register('localAdminConfirm')}
        />
      </div>
      <PasswordRequirements password={watch('localAdminPassword') ?? ''} minLength={LOCAL_ADMIN_MIN_LENGTH} />
      <p className="text-sm text-pretty text-[var(--color-text-secondary)]">
        This is the only local account: saving replaces an earlier one. Only the hash of the password is stored.
      </p>
    </>
  );
}
