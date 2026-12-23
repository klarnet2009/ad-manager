import { Fact, FactList } from '@/components/settings/FactList';
import { Alert } from '@/components/ui';
import { formatGroups, LDAPS_REQUIRED } from './SetupGroup';
import type { Setup } from './useSetup';

/** Everything that will be saved, except the secrets. */
export default function ReviewStep({ setup }: { setup: Setup }) {
  const { form, verifyCertificate, connection } = setup;
  const review = form.getValues();
  return (
    <>
      <FactList>
        <Fact label="Domain">{review.domain}</Fact>
        <Fact label="Server">{(review.useSSL ? 'ldaps://' : 'ldap://') + review.server}</Fact>
        {review.useSSL && <Fact label="Server certificate">{verifyCertificate ? 'Verified' : 'Not verified'}</Fact>}
        <Fact label="Bind account">{`${review.username}@${review.domain}`}</Fact>
        <Fact label="Local administrator">{review.localAdminUsername.toLowerCase()}</Fact>
        <Fact label="Who can sign in">Direct members of {formatGroups(connection?.signInGroups)}</Fact>
        <Fact label="Public address">{window.location.origin}</Fact>
      </FactList>
      <p className="text-sm text-pretty text-[var(--color-text-secondary)]">
        To let other groups in, set ALLOWED_LOGIN_GROUPS and OPERATOR_GROUPS in the server environment, by SID or full DN.
        You can do that later.
      </p>
      {LDAPS_REQUIRED && window.location.hostname === 'localhost' ? (
        <Alert
          variant="warning"
          title="You opened this page at localhost"
          description="Passkeys will work only at this address. If your team uses another address, open this page there before you save."
        />
      ) : (
        <p className="text-sm text-pretty text-[var(--color-text-secondary)]">
          Passkeys work only at the public address above. If your team opens AD Manager at another address, open this page
          there before you save.
        </p>
      )}
    </>
  );
}
