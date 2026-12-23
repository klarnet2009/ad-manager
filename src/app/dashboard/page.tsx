'use client';

import { RefreshCw } from 'lucide-react';
import { Alert, Button, IconButton, Tooltip } from '@/components/ui';
import DirectoryStatusLine from '@/components/home/DirectoryStatusLine';
import HomeFrame from '@/components/home/HomeFrame';
import NeedsAttention from '@/components/home/NeedsAttention';
import RecentActivity from '@/components/home/RecentActivity';
import { useDirectoryState } from '@/components/home/useDirectoryState';
import { errorMessage } from '@/lib/query';

/** Is the directory answering, what waits for a person, what happened last. */
export default function HomePage() {
  const directory = useDirectoryState();

  return (
    <HomeFrame
      status={<DirectoryStatusLine state={directory} />}
      actions={
        <Tooltip content="Check again">
          <IconButton
            variant="ghost"
            icon={<RefreshCw aria-hidden="true" />}
            aria-label="Check again"
            isLoading={directory.isChecking}
            onClick={directory.checkAgain}
          />
        </Tooltip>
      }
      stats={directory.stats}
      isLoading={directory.isLoading}
      attention={
        <>
          {directory.error && (
            <Alert
              variant="error"
              className="my-2"
              title={directory.status === 'unreachable' ? 'The directory is not answering' : 'The directory could not be checked'}
              description={errorMessage(directory.error)}
              action={
                <Button variant="outline" size="sm" onClick={directory.checkAgain} isLoading={directory.isChecking}>
                  Try again
                </Button>
              }
            />
          )}
          <NeedsAttention isDirectoryDown={directory.error !== null} />
        </>
      }
      activity={<RecentActivity />}
    />
  );
}
