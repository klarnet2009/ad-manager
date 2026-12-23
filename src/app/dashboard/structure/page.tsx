'use client';

import { Suspense, useCallback, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Plus } from 'lucide-react';
import { Button, ErrorState, FilterButton, OUTreePanel, PageHeader } from '@/components/ui';
import { writeUrl } from '@/hooks/urlState';
import { containerPath, errorMessage, rebaseDn, useOuTree, type OuNode } from '@/lib/query';
import { parentDn, rdnValue } from '@/lib/utils/dn-helpers';
import StructureLoading from './loading';
import OuDetail from './OuDetail';
import OuTreePane from './OuTreePane';
import { DetailSkeleton, PAGE, TreeSkeleton } from './skeletons';
import { findPath } from './tree';
import { useOuActions } from './useOuActions';
import Workspace from './Workspace';

export default function StructurePage() {
  return (
    <Suspense fallback={<StructureLoading />}>
      <Structure />
    </Suspense>
  );
}

/** The OU in the address now. `useSearchParams` lags behind while a dialog finishes. */
const addressOu = () => new URLSearchParams(window.location.search).get('ou') ?? '';
/** After a dialog: the row or button that opened it may be gone. */
const focusTree = () =>
  setTimeout(() => {
    if (document.activeElement !== document.body) return;
    const main = document.getElementById('main-content');
    // A filter may have emptied the tree.
    (main?.querySelector<HTMLElement>('[role="treeitem"][tabindex="0"]') ?? main?.querySelector<HTMLElement>('input'))?.focus();
  }, 400);

function Structure() {
  const params = useSearchParams();
  const { data, tree, isLoading, isError, error, refetch } = useOuTree();
  const baseDn = data?.baseDn ?? '';
  const ou = params.get('ou') || baseDn;

  const path = tree ? findPath(tree, ou) : [];
  // An OU that was just renamed is gone from the tree a moment before the address follows.
  const [last, setLast] = useState<OuNode>();
  const found = path.at(-1) ?? (last?.id.toLowerCase() === ou.toLowerCase() ? last : undefined);
  if (found && found !== last) setLast(found);
  // A container such as CN=Users is not in the tree, but it has contents.
  const node: OuNode | undefined = found ?? (tree && { id: ou, name: rdnValue(ou), type: 'ou', children: [] });

  // The way to the chosen OU opens once for each choice, so that it can be closed again.
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [revealed, setRevealed] = useState('');
  if (node && node.id !== revealed) {
    setRevealed(node.id);
    setExpanded(new Set([...expanded, baseDn, ...path.slice(0, -1).map(({ id }) => id)]));
  }

  // Each OU is a step for Back, like a folder. The domain needs no parameter.
  const select = useCallback((dn: string) => writeUrl({ ou: dn === baseDn ? undefined : dn }, { push: true }), [baseDn]);
  const goTo = (dn: string) => writeUrl({ ou: dn === baseDn ? undefined : dn });

  const actions = useOuActions({
    onCreated: select,
    onRebased: (from, to) => {
      setExpanded((now) => new Set([...now].map((dn) => rebaseDn(dn, from, to))));
      goTo(rebaseDn(addressOu(), from, to));
      focusTree();
    },
    onDeleted: (dn) => {
      if (addressOu().toLowerCase() === dn.toLowerCase()) goTo(parentDn(dn));
      focusTree();
    },
  });

  const head = (
    <PageHeader
      title="Organizational units"
      count={data?.ous.length.toLocaleString('en')}
      actions={
        actions.canManage && (
          <Button leftIcon={<Plus className="size-4" aria-hidden="true" />} disabled={!node} onClick={() => actions.create(path.at(-1)?.id ?? baseDn)}>
            New OU
          </Button>
        )
      }
    />
  );

  if (isError && !data) {
    return (
      <>
        {head}
        <ErrorState title="Organizational units could not be loaded" message={errorMessage(error)} onRetry={() => void refetch()} />
      </>
    );
  }

  return (
    <div className={PAGE} aria-busy={isLoading || undefined}>
      {head}
      <Workspace
        tree={
          tree ? (
            <OuTreePane
              tree={tree}
              selectedId={path.at(-1)?.id}
              onSelect={select}
              expandedIds={expanded}
              onExpandedChange={setExpanded}
              rowMenu={actions.menu ?? undefined}
            />
          ) : (
            <TreeSkeleton />
          )
        }
      >
        {node && data ? (
          <>
            <div className={ou === baseDn ? '-ms-2.5 flex pt-2 md:hidden' : 'flex pt-2 md:hidden'}>
              <FilterButton label="OU" valueLabel={ou === baseDn ? undefined : containerPath(ou)} onClear={() => select(baseDn)}>
                {(close) => (
                  <OUTreePanel
                    ous={data.ous}
                    value={ou === baseDn ? '' : ou}
                    clearLabel={containerPath(baseDn)}
                    onSelect={(dn) => {
                      select(dn || baseDn);
                      close();
                    }}
                  />
                )}
              </FilterButton>
            </div>
            <OuDetail
              node={node}
              tab={params.get('tab')}
              onTabChange={(tab) => writeUrl({ tab })}
              onSelectOu={(dn) => {
                select(dn);
                // The row that was opened leaves with its table.
                focusTree();
              }}
              onReset={() => goTo(baseDn)}
              actions={(contents) => actions.buttons(node, contents)}
            />
          </>
        ) : (
          <DetailSkeleton />
        )}
      </Workspace>
      {actions.dialogs}
    </div>
  );
}
