import { Alert, Input, Switch } from '@/components/ui';
import SetupGroup, { LDAPS_REQUIRED, PLAIN } from './SetupGroup';
import type { Setup } from './useSetup';

/** Where the domain controller is, and the account AD Manager uses there. */
export default function ConnectionStep({ setup, isReconfigure }: { setup: Setup; isReconfigure: boolean }) {
  const { form, verifyCertificate, setVerifyCertificate } = setup;
  const { register, setValue, watch, formState: { errors } } = form;
  const useSSL = watch('useSSL');

  return (
    <>
      {isReconfigure && (
        <Alert
          variant="warning"
          title="This replaces the current settings"
          description="Set SETUP_TOKEN in the server environment first, and enter it below. Saving replaces the local administrator account, and the server must be restarted afterwards."
        />
      )}
      <Input
        id="setup-token"
        label="Setup token"
        type="password"
        {...PLAIN}
        error={errors.setupToken?.message}
        helperText={
          LDAPS_REQUIRED
            ? 'Printed in the server log at startup. With Docker: docker compose logs ad-manager. If SETUP_TOKEN is set in the server environment, enter that value.'
            : 'Leave it blank in development, unless SETUP_TOKEN is set.'
        }
        {...register('setupToken')}
      />

      <SetupGroup title="Domain controller">
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            id="setup-domain"
            label="Domain name"
            placeholder="corp.example.com"
            aria-required="true"
            {...PLAIN}
            error={errors.domain?.message}
            helperText="The full DNS name of the domain, not the short name."
            {...register('domain')}
          />
          <Input
            id="setup-server"
            label="Server"
            placeholder="dc1.corp.example.com"
            aria-required="true"
            {...PLAIN}
            error={errors.server?.message}
            helperText={`The full host name, as in its certificate. Add ":port" when the port is not ${useSSL ? 636 : 389}.`}
            {...register('server')}
          />
        </div>
        <Switch
          id="setup-useSSL"
          label="Use secure connection (LDAPS)"
          description={LDAPS_REQUIRED ? 'Required in production.' : 'Required in production. Turn off only for local development.'}
          checked={useSSL}
          disabled={LDAPS_REQUIRED}
          onChange={(e) => setValue('useSSL', e.target.checked, { shouldDirty: true })}
        />
        {useSSL && (
          <Switch
            id="setup-verify-certificate"
            label="Verify the server certificate"
            description="For a private CA, add its certificate to the server with NODE_EXTRA_CA_CERTS."
            checked={verifyCertificate}
            onChange={(e) => setVerifyCertificate(e.target.checked)}
          />
        )}
        {useSSL && !verifyCertificate && (
          <Alert
            variant="warning"
            title="The server's identity will not be checked"
            description="Anyone on the network path can pose as the domain controller and capture the bind password and every password entered at sign-in."
          />
        )}
      </SetupGroup>

      <SetupGroup
        title="Bind account"
        hint="AD Manager reads and changes the directory as this account. It needs the rights for the changes your team will make. Use a separate account with delegated rights, not a Domain Admin."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            id="setup-username"
            label="Username"
            placeholder="svc-admanager"
            aria-required="true"
            {...PLAIN}
            autoComplete="username"
            error={errors.username?.message}
            helperText="Without the domain."
            {...register('username')}
          />
          <Input
            id="setup-password"
            label="Password"
            type="password"
            aria-required="true"
            {...PLAIN}
            autoComplete="current-password"
            error={errors.password?.message}
            helperText="Stored in the server's data directory. Not shown again."
            {...register('password')}
          />
        </div>
      </SetupGroup>
    </>
  );
}
