'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Alert, Button, Checkbox, Input, useToast } from '@/components/ui';
import { useQuestionFocus, useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import { errorMessage, useSavePasswordRules, type PasswordRules } from '@/lib/query';

export const CHARACTERS = [
  { field: 'requireUppercase', label: 'Uppercase letters', example: 'A–Z' },
  { field: 'requireLowercase', label: 'Lowercase letters', example: 'a–z' },
  { field: 'requireNumbers', label: 'Numbers', example: '0–9' },
  { field: 'requireSpecialChars', label: 'Special characters', example: '! @ # $' },
] as const satisfies readonly { field: keyof PasswordRules; label: string; example: string }[];

/** Only what was touched. An empty number stays empty while it is typed again. */
type Draft = Partial<Omit<PasswordRules, 'minLength' | 'maxLength'> & { minLength: string; maxLength: string }>;

const lengthProblem = (text: string) => (/^\d+$/.test(text) && Number(text) >= 1 && Number(text) <= 256 ? undefined : 'Enter a number from 1 to 256');

export default function PasswordRulesForm({ saved }: { saved: PasswordRules }) {
  const { addToast } = useToast();
  const save = useSavePasswordRules();
  const [draft, setDraft] = useState<Draft>({});
  const formRef = useRef<HTMLFormElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  // A failure takes room above the buttons and could push them out of the window.
  useEffect(() => {
    if (save.isError) footerRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [save.isError]);

  const min = draft.minLength ?? String(saved.minLength);
  const max = draft.maxLength ?? String(saved.maxLength);
  const minError = lengthProblem(min);
  const maxError = lengthProblem(max) ?? (!minError && Number(max) < Number(min) ? 'Cannot be less than the minimum' : undefined);
  const changes = Object.entries(draft).filter(([field, value]) => String(value) !== String(saved[field as keyof PasswordRules])).length;

  const discard = () => {
    setDraft({});
    save.reset();
  };
  const guard = useUnsavedGuard({ dirty: changes > 0, busy: save.isPending, onDiscard: discard });
  const { keepRef, keep, onFocus } = useQuestionFocus(guard, save.isPending);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (changes === 0 || save.isPending) return;
    if (minError || maxError) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid]')?.focus();
      return;
    }
    save.mutate(
      { ...saved, ...draft, minLength: Number(min), maxLength: Number(max) },
      {
        onSuccess: () => {
          setDraft({});
          addToast('success', 'Password rules saved');
        },
      }
    );
  };

  return (
    <form ref={formRef} onSubmit={submit} noValidate>
      <div inert={save.isPending} onFocus={onFocus} className="space-y-5 border-t border-[var(--color-border-primary)] pt-4">
        <fieldset className="grid max-w-md grid-cols-2 gap-4">
          <legend className="sr-only">Length</legend>
          <Input
            label="Minimum length"
            type="text"
            inputMode="numeric"
            value={min}
            error={minError}
            onChange={(e) => setDraft((touched) => ({ ...touched, minLength: e.target.value.trim() }))}
          />
          <Input
            label="Maximum length"
            type="text"
            inputMode="numeric"
            value={max}
            error={maxError}
            onChange={(e) => setDraft((touched) => ({ ...touched, maxLength: e.target.value.trim() }))}
          />
        </fieldset>
        <fieldset>
          <legend className="mb-2 text-sm font-medium text-[var(--color-text-primary)]">Must contain</legend>
          <div className="grid justify-items-start gap-2.5 pointer-coarse:gap-0">
            {CHARACTERS.map(({ field, label, example }) => (
              <span key={field} className="flex items-center gap-2">
                <Checkbox label={label} checked={draft[field] ?? saved[field]} onChange={(e) => setDraft((touched) => ({ ...touched, [field]: e.target.checked }))} />
                <span aria-hidden="true" className="text-xs text-[var(--color-text-tertiary)]">{example}</span>
              </span>
            ))}
          </div>
        </fieldset>
      </div>

      {save.error && <Alert variant="error" className="mt-4" title="The rules were not saved" description={errorMessage(save.error)} />}
      {/* Its room is kept, so nothing moves with the first change. */}
      <div ref={footerRef} className="mt-4 flex min-h-8 scroll-mb-24 items-center gap-2 pointer-coarse:min-h-11 md:scroll-mb-4">
        {changes > 0 && (
          <>
            <span role="status" className="me-auto min-w-0 truncate text-sm font-medium text-[var(--color-text-primary)]">
              {guard.asking ? 'Discard your changes?' : save.isPending ? 'Saving…' : `${changes} unsaved ${changes === 1 ? 'change' : 'changes'}`}
            </span>
            {guard.asking ? (
              <>
                <Button key="keep" ref={keepRef} variant="outline" onClick={keep}>Keep editing</Button>
                <Button key="leave" onClick={guard.discard}>Discard</Button>
              </>
            ) : (
              <>
                <Button key="discard" variant="ghost" onClick={discard} disabled={save.isPending}>Discard</Button>
                <Button key="save" type="submit" isLoading={save.isPending}>Save</Button>
              </>
            )}
          </>
        )}
      </div>
    </form>
  );
}
