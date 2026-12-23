'use client';

import Link from 'next/link';
import DirectoryStatusLine from '@/components/home/DirectoryStatusLine';
import { useDirectoryState } from '@/components/home/useDirectoryState';
import LoadFailure from '@/components/layout/LoadFailure';
import { Button, CopyButton } from '@/components/ui';
import { buttonClasses } from '@/components/ui/classes';
import { errorMessage, useServerConfig } from '@/lib/query';
import { Fact, FactList } from './FactList';
import { SettingsSection } from './SettingsSection';

/** Which directory this is, and with which account AD Manager works there. */
export default function ConnectionSection() {
  const directory = useDirectoryState();
  const { data, error, isPending, refetch } = useServerConfig();

  return (
    <SettingsSection
      title="Directory connection"
      description="Set by the setup wizard or the environment of the server."
      action={
        data?.setupTokenConfigured ? (
          <Link href="/setup?reconfigure=1" className={buttonClasses({ variant: 'outline' })}>Run setup again</Link>
        ) : (
          <Button variant="outline" disabledReason="Set SETUP_TOKEN on the server and restart it first (Docker: docker compose up -d)">Run setup again</Button>
        )
      }
    >
      <div className="space-y-3">
        <DirectoryStatusLine state={directory} />
        {directory.error && <p role="alert" className="text-sm text-[var(--color-tint-error-text)]">{errorMessage(directory.error)}</p>}
        {error ? (
          <LoadFailure text="The connection settings could not be loaded" detail={errorMessage(error)} onRetry={() => void refetch()} />
        ) : (
          <FactList>
            <Value label="Server" value={data?.ldapUrl} isLoading={isPending} />
            <Value label="Base DN" value={data?.ldapBaseDN} isLoading={isPending} />
            <Value label="Bind account" value={data?.ldapBindDN} isLoading={isPending} />
          </FactList>
        )}
      </div>
    </SettingsSection>
  );
}

function Value({ label, value, isLoading }: { label: string; value: string | null | undefined; isLoading: boolean }) {
  return (
    <Fact label={label} isLoading={isLoading}>
      {value && (
        <span className="group flex items-start gap-1">
          <span className="min-w-0 font-mono text-xs leading-5 break-all">{value}</span>
          <CopyButton
            value={value}
            label={`Copy ${label.toLowerCase()}`}
            className="-my-0.5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:-my-3 pointer-coarse:opacity-100"
          />
        </span>
      )}
    </Fact>
  );
}
