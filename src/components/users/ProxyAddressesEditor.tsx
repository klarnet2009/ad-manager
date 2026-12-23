'use client';

import { useState } from 'react';
import { Plus, Star, Trash2 } from 'lucide-react';
import { flushSync } from 'react-dom';
import { Button, IconButton, Input } from '@/components/ui';

export interface ProxyAddressesEditorProps {
  proxyAddresses: string[];
  primaryEmail: string;
  onChange: (proxyAddresses: string[], newPrimaryEmail?: string) => void;
  disabled?: boolean;
}

export default function ProxyAddressesEditor({
  proxyAddresses = [],
  onChange,
  disabled = false,
}: ProxyAddressesEditorProps) {
  const [newProxyAddress, setNewProxyAddress] = useState('');
  const [error, setError] = useState('');
  const [lastAddedProxy, setLastAddedProxy] = useState<string | null>(null);

  const handleAddProxyAddress = () => {
    if (!newProxyAddress) return;

    // Simple email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(newProxyAddress)) {
      setError('Enter a full email address, for example jane@example.com.');
      return;
    }

    const currentAddresses = proxyAddresses || [];
    const exists = currentAddresses.some(
      (addr) => addr.toLowerCase().replace('smtp:', '') === newProxyAddress.toLowerCase()
    );

    if (exists) {
      setError('This address is already in the list.');
      return;
    }

    // First address is usually primary (SMTP), others are secondary (smtp)
    const prefix = currentAddresses.length === 0 ? 'SMTP:' : 'smtp:';
    const newAddress = `${prefix}${newProxyAddress}`;
    const nextAddresses = [...currentAddresses, newAddress];

    setLastAddedProxy(newAddress);
    setNewProxyAddress('');

    // If it's the first one (Primary), also sync the primary mail attribute
    if (currentAddresses.length === 0) {
      onChange(nextAddresses, newProxyAddress);
    } else {
      onChange(nextAddresses);
    }
  };

  const handleRemoveProxyAddress = (index: number) => {
    const currentAddresses = proxyAddresses || [];
    const addressToRemove = currentAddresses[index];
    const isPrimary = addressToRemove?.startsWith('SMTP:');
    const newAddresses = currentAddresses.filter((_, i) => i !== index);

    if (isPrimary && newAddresses.length > 0) {
      newAddresses[0] = newAddresses[0].replace('smtp:', 'SMTP:');
      const newPrimaryEmail = newAddresses[0].replace('SMTP:', '');
      onChange(newAddresses, newPrimaryEmail);
    } else if (isPrimary && newAddresses.length === 0) {
      onChange(newAddresses, '');
    } else {
      onChange(newAddresses);
    }
  };

  const applyPrimaryProxyAddress = (index: number) => {
    const currentAddresses = proxyAddresses || [];
    const newAddresses = [...currentAddresses];

    // Demote current primary
    const currentPrimaryIndex = newAddresses.findIndex((a) => a.startsWith('SMTP:'));
    if (currentPrimaryIndex !== -1) {
      newAddresses[currentPrimaryIndex] = newAddresses[currentPrimaryIndex].replace(
        'SMTP:',
        'smtp:'
      );
    }

    // Promote new primary
    newAddresses[index] = newAddresses[index]
      .replace('smtp:', 'SMTP:')
      .replace('sip:', 'SMTP:');

    const newPrimaryEmail = newAddresses[index].replace('SMTP:', '');
    onChange(newAddresses, newPrimaryEmail);
  };

  const handleSetPrimaryProxyAddress = (index: number) => {
    const startTransition = (document as any).startViewTransition?.bind(document);
    if (startTransition) {
      startTransition(() => flushSync(() => applyPrimaryProxyAddress(index)));
    } else {
      applyPrimaryProxyAddress(index);
    }
  };

  return (
    <div role="group" aria-label="Email aliases (proxyAddresses)">
      <p className="mb-1.5 text-sm font-medium text-[var(--color-text-primary)]">
        Email aliases <span className="font-normal text-[var(--color-text-secondary)]">(proxyAddresses)</span>
      </p>

      {proxyAddresses.length > 0 && (
        <ul className="mb-2">
          {proxyAddresses.map((address, index) => {
            const isPrimary = address.startsWith('SMTP:');
            const email = address.substring(address.indexOf(':') + 1);

            return (
              <li
                key={index}
                className={`flex min-h-9 items-center gap-2 ${address === lastAddedProxy ? 'row-enter' : ''}`}
              >
                <span className="min-w-0 truncate text-sm text-[var(--color-text-primary)]">{email}</span>
                {isPrimary && (
                  <span
                    style={{ viewTransitionName: 'primary-alias' } as React.CSSProperties}
                    className="shrink-0 text-xs text-[var(--color-text-secondary)]"
                  >
                    Primary
                  </span>
                )}
                {!disabled && (
                  <div className="ms-auto flex shrink-0 items-center gap-1 text-[var(--color-text-secondary)]">
                    {!isPrimary && (
                      <IconButton
                        variant="ghost"
                        size="sm"
                        className="text-inherit"
                        onClick={() => handleSetPrimaryProxyAddress(index)}
                        icon={<Star className="h-4 w-4" />}
                        title="Make primary"
                        aria-label={`Make ${email} the primary address`}
                      />
                    )}
                    <IconButton
                      variant="ghost"
                      size="sm"
                      className="text-inherit"
                      onClick={() => handleRemoveProxyAddress(index)}
                      icon={<Trash2 className="h-4 w-4" />}
                      title="Remove"
                      aria-label={`Remove ${email}`}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {disabled ? (
        proxyAddresses.length === 0 && <p className="text-sm text-[var(--color-text-secondary)]">None</p>
      ) : (
        <div className="flex items-start gap-2">
          <Input
            aria-label="New proxy address"
            type="email"
            value={newProxyAddress}
            onChange={(e) => {
              setNewProxyAddress(e.target.value);
              setError('');
            }}
            placeholder="Add an alias"
            spellCheck={false}
            error={error || undefined}
            onKeyDown={(e) => {
              // Ctrl+Enter saves the whole form.
              if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
                e.preventDefault();
                handleAddProxyAddress();
              }
            }}
          />
          <Button
            variant="outline"
            onClick={handleAddProxyAddress}
            disabled={!newProxyAddress}
            leftIcon={<Plus className="h-4 w-4" />}
            className="shrink-0"
          >
            Add alias
          </Button>
        </div>
      )}
    </div>
  );
}
