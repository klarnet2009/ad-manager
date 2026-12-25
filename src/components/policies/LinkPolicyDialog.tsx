'use client';

import { useState } from 'react';
import DirectoryPicker, { type DirectoryEntry } from '@/components/directory/DirectoryPicker';
import { Alert, Checkbox, FormDialog, Select, useToast } from '@/components/ui';
import { UNDO_TOAST } from '@/components/users/useUserBulk';
import { containerPath, errorMessage, gpoKey, linkName, useGpo, useLinkGpo, useOus, usePoliciesByOu, useUnlinkGpo } from '@/lib/query';
import type { GpoRow } from '@/lib/types/dto';
import { isSameDn } from '@/lib/utils/dn-scope';
import { failureTitle, linkReach } from './policy-text';

interface LinkPolicyDialogProps {
  isOpen: boolean;
  onClose: () => void;
  gpo: GpoRow;
}

/** Links a policy to the domain or to one more OU. Existing links are shown and cannot be chosen: they are changed in the policy. */
export default function LinkPolicyDialog({ isOpen, onClose, gpo }: LinkPolicyDialogProps) {
  const { addToast } = useToast();
  const { mutateAsync: link } = useLinkGpo();
  const { mutateAsync: unlink } = useUnlinkGpo();
  const ous = useOus();
  const linked = (useGpo(gpo.id).data?.gpoLinks ?? gpo.gpoLinks ?? []).map(({ targetDN }) => targetDN);
  const [ou, setOu] = useState<DirectoryEntry | null>(null);
  /** '' is the last place, so a new link overrides nothing that applies already. */
  const [order, setOrder] = useState('');
  const [enforced, setEnforced] = useState(false);
  const [enabled, setEnabled] = useState(true);

  const reach = ou && linkReach(ou.dn);
  // The list of OUs does not hold the domain itself.
  const byOu = usePoliciesByOu({ enabled: reach === 'domain' });
  const linkedThere = !ou
    ? []
    : reach === 'domain'
      ? byOu.data && (byOu.data.find(({ targetDN }) => isSameDn(targetDN, ou.dn))?.links ?? [])
      : ous.data?.ous.find(({ dn }) => isSameDn(dn, ou.dn))?.linkedPolicies;
  /** undefined: not known, so the dialog does not claim that this is the only policy there. */
  const others = linkedThere?.filter(({ gpoId }) => gpoKey(gpoId) !== gpoKey(gpo.id));

  const submit = async () => {
    if (!ou) return;
    const place = containerPath(ou.dn);
    const { warnings } = await link({ id: gpo.id, targetDN: ou.dn, enabled, enforced, ...(order && { order: Number(order) }) });
    const action = {
      label: 'Undo',
      onClick: () =>
        void unlink({ id: gpo.id, targetDN: ou.dn }).then(
          () => addToast('success', `${gpo.name} unlinked from ${place}`),
          (error: unknown) => addToast('error', errorMessage(error), { title: failureTitle(error, `${gpo.name} is still linked to ${place}`, `${gpo.name} may still be linked to ${place}`) })
        ),
    };
    const about = [linkName(gpo.id, ou.dn)];
    if (warnings?.length) addToast('warning', warnings.join('. '), { title: `${gpo.name} linked to ${place}`, isPersistent: true, action, about });
    else addToast('success', `${gpo.name} linked to ${place}`, { ...UNDO_TOAST, action, about });
    onClose();
  };

  return (
    <FormDialog
      isOpen={isOpen}
      onClose={onClose}
      size="sm"
      title={`Link ${gpo.name}`}
      submitLabel="Link policy"
      canSubmit={!!ou && !linked.some((dn) => isSameDn(dn, ou.dn))}
      onSubmit={submit}
    >
      <div className="space-y-4">
        <div>
          <DirectoryPicker
            autoFocus
            label="Domain or OU"
            placeholder="Choose the domain or an OU"
            kinds={['ou']}
            withDomain
            exclude={linked}
            excludeNote="Linked"
            value={ou}
            onChange={(entry) => {
              setOu(entry);
              setOrder('');
            }}
          />
          {reach && (
            <Alert variant="warning" className="mt-2">
              {reach === 'domain'
                ? 'The policy will apply to every user and computer in the domain, including the domain controllers.'
                : 'This OU holds the domain controllers. The policy will apply to them.'}
            </Alert>
          )}
        </div>
        <Select
          label="Link order"
          value={order}
          onChange={(e) => setOrder(e.target.value)}
          disabled={!others?.length}
          helperText="1 has the highest precedence. Existing links move down."
        >
          <option value="">{!ou || !others ? 'Last' : others.length === 0 ? '1, the only policy here' : `${others.length + 1}, last`}</option>
          {others?.map(({ gpoId, gpoName }, index) => (
            <option key={gpoId} value={index + 1}>{`${index + 1}, before ${gpoName}`}</option>
          ))}
        </Select>
        <div className="space-y-2.5">
          <Option
            label="Enforced"
            help="Wins over policies of OUs below, also where inheritance is blocked."
            checked={enforced}
            onChange={setEnforced}
          />
          <Option label="Link enabled" help="Without it the policy is linked but does not apply." checked={enabled} onChange={setEnabled} />
        </div>
      </div>
    </FormDialog>
  );
}

function Option({ label, help, checked, onChange }: { label: string; help: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <div>
      <Checkbox label={label} checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <p className="ps-6 text-xs pointer-coarse:-mt-2.5 text-pretty text-[var(--color-text-secondary)]">{help}</p>
    </div>
  );
}
