'use client';

import { useState } from 'react';
import { FormDialog, Input, useToast } from '@/components/ui';
import { useRenamePasskey, type Passkey } from '@/lib/query';
import { passkeyName } from './passkey-text';

const MAX_LENGTH = 128;

export default function RenamePasskeyDialog({ passkey, isOpen, onClose }: { passkey: Passkey; isOpen: boolean; onClose: () => void }) {
  const { addToast } = useToast();
  const rename = useRenamePasskey();
  const [name, setName] = useState(passkeyName(passkey));
  const next = name.trim();
  const isChanged = next !== passkeyName(passkey);

  return (
    <FormDialog
      isOpen={isOpen}
      onClose={onClose}
      title="Rename passkey"
      size="sm"
      submitLabel="Rename"
      isDirty={isChanged}
      canSubmit={next !== '' && isChanged}
      onSubmit={async () => {
        await rename.mutateAsync({ id: passkey.id, name: next });
        addToast('success', `Passkey renamed to ${next}`);
        onClose();
      }}
    >
      <Input
        label="Name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onFocus={(e) => e.target.select()}
        maxLength={MAX_LENGTH}
        autoComplete="off"
        helperText="Only you see it. It helps to tell your passkeys apart."
        data-autofocus
      />
    </FormDialog>
  );
}
