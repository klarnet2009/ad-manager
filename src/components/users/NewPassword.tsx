'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, RefreshCw } from 'lucide-react';
import { Button, IconButton, Input, PasswordRequirements, Tooltip } from '@/components/ui';
import { useDomainPasswordPolicy, usePasswordRules } from '@/lib/query';
import { checkPasswordRequirements, DEFAULT_MIN_LENGTH, generatePassword, SHORTEST_GENERATED, type PasswordRuleSet } from '@/lib/utils/password-generator';

const LENGTH = 16;

/** A password that is ready at once. The person may write another one over it. */
export function useNewPassword() {
  const saved = usePasswordRules().data;
  const domainMinimum = useDomainPasswordPolicy().data?.minLength ?? 0;
  // The domain checks the password too, so the larger minimum counts.
  const minLength = Math.max(saved?.minLength ?? DEFAULT_MIN_LENGTH, domainMinimum);
  const maxLength = saved?.maxLength ?? Infinity;
  const rules: PasswordRuleSet = { ...saved, minLength, maxLength };
  const length = Math.max(SHORTEST_GENERATED, Math.min(maxLength, Math.max(LENGTH, minLength)));

  const [state, setState] = useState(() => ({ value: generatePassword(length), isGenerated: true }));
  // The rules of the server came later and ask for another length. When no length can meet both, one new password is enough.
  const fits = state.value.length >= minLength && state.value.length <= maxLength;
  if (state.isGenerated && !fits && state.value.length !== length) setState({ value: generatePassword(length), isGenerated: true });
  return {
    ...state,
    rules,
    isValid: checkPasswordRequirements(state.value, rules).isValid,
    change: (value: string) => setState({ value, isGenerated: false }),
    generate: () => setState({ value: generatePassword(length), isGenerated: true }),
  };
}

export type NewPassword = ReturnType<typeof useNewPassword>;

/** The field for a new password. Not masked: it has to be passed on, and it is new for everyone. */
export function NewPasswordField({ password, label = 'New password', error }: { password: NewPassword; label?: string; error?: string }) {
  return (
    <div>
      <div className="relative">
        <Input
          label={label}
          value={password.value}
          onChange={(e) => password.change(e.target.value)}
          onFocus={(e) => e.target.select()}
          autoComplete="new-password"
          autoCapitalize="none"
          spellCheck={false}
          error={error}
          className="pe-10 font-mono"
        />
        {/* Placed from the top, because an error may stand under the field. */}
        <div className="absolute end-1 top-[1.875rem] pointer-coarse:end-0 pointer-coarse:top-[1.625rem]">
          <Tooltip content="Generate another">
            <IconButton variant="ghost" size="xs" icon={<RefreshCw aria-hidden="true" />} aria-label="Generate another password" onClick={password.generate} />
          </Tooltip>
        </div>
      </div>
      {password.isGenerated && password.isValid ? (
        <p className="mt-1.5 text-xs text-[var(--color-text-secondary)]">Generated. You can type your own over it.</p>
      ) : (
        <PasswordRequirements password={password.value} {...password.rules} className="mt-1.5" />
      )}
    </div>
  );
}

/** Puts the password on the clipboard and remembers whether the person has it. */
export function useCopiedPassword() {
  const [state, setState] = useState<'waiting' | 'copied' | 'blocked'>('waiting');
  const copy = useCallback(async (password: string) => {
    // Over plain HTTP there is no clipboard, and the call itself throws.
    try {
      await navigator.clipboard.writeText(password);
      setState('copied');
    } catch {
      setState('blocked');
    }
  }, []);
  return { state, copy, markCopied: useCallback(() => setState('copied'), []) };
}

/** The new password on a result page: the only time it is shown. */
export function IssuedPassword({ password, copied }: { password: string; copied: ReturnType<typeof useCopiedPassword> }) {
  const valueRef = useRef<HTMLElement>(null);
  const isBlocked = copied.state === 'blocked';
  useEffect(() => {
    if (isBlocked && valueRef.current) window.getSelection()?.selectAllChildren(valueRef.current);
  }, [isBlocked]);

  return (
    <div>
      <div className="flex items-center gap-3 rounded-[var(--radius-lg)] bg-[var(--color-bg-tertiary)] py-2 ps-4 pe-2">
        <code
          ref={valueRef}
          tabIndex={0}
          aria-label="New password"
          onCopy={copied.markCopied}
          className="min-w-0 flex-1 rounded-[var(--radius-sm)] py-1 font-mono text-lg leading-6 break-all select-all"
        >
          {password}
        </code>
        <Button
          variant="outline"
          leftIcon={copied.state === 'copied' ? <Check className="size-4 text-[var(--color-tint-success-text)]" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
          onClick={() => void copied.copy(password)}
          className="min-w-24"
        >
          {copied.state === 'copied' ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <p role="status" className="mt-1.5 text-xs text-[var(--color-text-secondary)]">
        {isBlocked ? 'The browser did not allow copying. The password is selected: press Ctrl+C.' : 'It is not shown again after you close this window.'}
      </p>
    </div>
  );
}

export const LEAVE_WITHOUT_COPY = { text: 'Close without copying the password?', stay: 'Go back', leave: 'Close' };
