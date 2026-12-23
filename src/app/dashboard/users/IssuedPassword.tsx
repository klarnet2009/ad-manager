'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Button } from '@/components/ui';

/** The only time a generated password is shown: it stays until the person dismisses the dialog. */
export default function IssuedPassword({ account, password }: { account: string; password: string }) {
  const [copy, setCopy] = useState<'idle' | 'done' | 'failed'>('idle');
  const buttonRef = useRef<HTMLButtonElement>(null);
  const valueRef = useRef<HTMLElement>(null);

  useEffect(() => buttonRef.current?.focus(), []);

  const handleCopy = async () => {
    // navigator.clipboard is undefined over plain HTTP, so the call itself can throw.
    try {
      await navigator.clipboard.writeText(password);
      setCopy('done');
    } catch {
      if (valueRef.current) window.getSelection()?.selectAllChildren(valueRef.current);
      setCopy('failed');
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-[var(--color-text-secondary)]">
        New password for <strong className="font-mono font-medium text-[var(--color-text-primary)]">{account}</strong>.
        It is not shown again after you close this window.
      </p>
      <div className="flex flex-wrap items-center gap-3 rounded-[var(--radius-lg)] bg-[var(--color-bg-tertiary)] p-3 ps-4">
        <code
          ref={valueRef}
          className="min-w-0 flex-1 select-all break-all font-mono text-lg text-[var(--color-text-primary)] max-sm:basis-full"
        >
          {password}
        </code>
        <Button
          ref={buttonRef}
          leftIcon={copy === 'done' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          onClick={handleCopy}
          className="min-w-40 max-sm:w-full"
        >
          {copy === 'done' ? 'Copied' : 'Copy password'}
        </Button>
      </div>
      <p role="status" className="text-sm text-[var(--color-text-secondary)]">
        {copy === 'failed' && 'The browser blocked copying. The password is selected: press Ctrl+C.'}
        {copy === 'done' && <span className="sr-only">Password copied</span>}
      </p>
    </div>
  );
}
