'use client';

import LoadFailure from '@/components/layout/LoadFailure';
import { CopyButton } from '@/components/ui';
import { errorMessage, useServerConfig } from '@/lib/query';
import { formatDateTime } from '@/lib/utils/ad-time';
import { Fact, FactList } from './FactList';
import { SettingsSection } from './SettingsSection';

export default function AboutSection() {
  const { data, error, isPending, refetch } = useServerConfig();
  const built = data?.buildDate ? formatDateTime(data.buildDate) : null;
  return (
    <SettingsSection title="About" description="Name the version when you report a problem.">
      {error ? (
        <LoadFailure text="The version could not be loaded" detail={errorMessage(error)} onRetry={() => void refetch()} />
      ) : (
        <FactList>
          <Fact label="Version" isLoading={isPending}>
            {data && (
              <span className="flex items-center gap-1">
                <span className="tabular-nums">{`${data.appName} ${data.version}`}</span>
                <CopyButton value={`${data.appName} ${data.version}${built ? `, built ${built}` : ''}`} label="Copy version" className="-my-0.5 pointer-coarse:-my-3" />
              </span>
            )}
          </Fact>
          <Fact label="Built" isLoading={isPending}>{built}</Fact>
          <Fact label="License">MIT</Fact>
        </FactList>
      )}
    </SettingsSection>
  );
}
