'use client';

import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { IconButton } from './Button';
import Tooltip from './Tooltip';

/** Copies a value. Name it by what is copied: "Copy username". */
export default function CopyButton({ value, label, className }: { value: string; label: string; className?: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');

  useEffect(() => {
    if (state === 'idle') return;
    const timer = setTimeout(() => setState('idle'), 1500);
    return () => clearTimeout(timer);
  }, [state]);

  const copy = async () => {
    // Over plain HTTP there is no clipboard, and the call itself throws.
    try {
      await navigator.clipboard.writeText(value);
      setState('done');
    } catch {
      setState('failed');
    }
  };

  return (
    <>
      <Tooltip content={label}>
        <IconButton
          variant="ghost"
          size="xs"
          icon={state === 'done' ? <Check className="text-[var(--color-tint-success-text)]" aria-hidden="true" /> : <Copy aria-hidden="true" />}
          aria-label={label}
          onClick={copy}
          className={className}
        />
      </Tooltip>
      <span role="status" className={state === 'failed' ? 'text-xs text-[var(--color-tint-error-text)]' : 'sr-only'}>
        {state === 'done' ? 'Copied' : state === 'failed' ? 'The browser blocked copying' : ''}
      </span>
    </>
  );
}
