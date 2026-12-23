'use client';

import { useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useQuestionFocus, useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import Button from './Button';
import Modal, { type ModalProps } from './Modal';
import SessionEnded from './SessionEnded';

export interface FormDialogProps {
  isOpen: boolean;
  /** Called only when nothing is lost any more. */
  onClose: () => void;
  title: string;
  description?: string;
  size?: ModalProps['size'];
  /**
   * Runs on submit, on Enter in a field and on Ctrl+Enter. The dialog shows
   * progress until the promise ends. Close the dialog here after success; a
   * rejection is shown above the buttons and keeps what was typed.
   * With react-hook-form: `form.handleSubmit(save)`.
   */
  onSubmit: (event: FormEvent<HTMLFormElement>) => unknown;
  /** Verb and object: "Create user". */
  submitLabel: string;
  /** The button has the focus on opening, for a form that is filled in already. */
  focusSubmit?: boolean;
  canSubmit?: boolean;
  /** Something was typed: closing asks first. */
  isDirty?: boolean;
  /** Nothing may close the dialog now, for example while it shows a password that is not copied. */
  isBusy?: boolean;
  /** A failure that the caller found itself. */
  error?: ReactNode;
  /** Left of the buttons, such as where an account will be created. */
  note?: ReactNode;
  /** Instead of the form buttons, for a result page. Close with `requestClose`, so that the question is asked. */
  footer?: (requestClose: () => void) => ReactNode;
  /** What closing asks while `isDirty`. */
  question?: { text: string; stay: string; leave: string };
  children: ReactNode;
}

const DISCARD = { text: 'Discard what you entered?', stay: 'Keep editing', leave: 'Discard' };

/** A centred dialog with one form. Mount it with a `key` per object, so that it starts with fresh values. */
export default function FormDialog({
  isOpen,
  onClose,
  title,
  description,
  size,
  onSubmit,
  submitLabel,
  focusSubmit = false,
  canSubmit = true,
  isDirty = false,
  isBusy = false,
  error,
  note,
  footer,
  question = DISCARD,
  children,
}: FormDialogProps) {
  const formId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const isLocked = isRunning || isBusy;
  const guard = useUnsavedGuard({ dirty: isOpen && isDirty, busy: isOpen && isLocked, onDiscard: onClose });
  const { keepRef, keep, onFocus } = useQuestionFocus(guard, isRunning);
  // After "Discard" the guard closes the dialog itself.
  const requestClose = () => {
    if (guard.leave(() => {})) onClose();
  };
  if (!isOpen && failure) setFailure(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // A form in a dialog that this one opened is a child in React, but not on the page.
    event.stopPropagation();
    if (isLocked || !canSubmit) return;
    setFailure(null);
    setIsRunning(true);
    try {
      await onSubmit(event);
    } catch (problem) {
      setFailure(problem instanceof Error && problem.message ? problem.message : 'It did not work. Try again.');
    } finally {
      setIsRunning(false);
    }
    // After a check that failed, go where the first mistake is.
    requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    formRef.current?.requestSubmit();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={requestClose}
      title={title}
      description={description}
      size={size}
      isBusy={isLocked}
      // While it is sent again nobody knows yet whether it fails again.
      error={isRunning ? undefined : guard.sessionEnded ? <SessionEnded /> : error || failure}
      footer={
        guard.asking ? (
          <>
            <span role="status" className="me-auto text-sm font-medium">{question.text}</span>
            <Button key="keep" ref={keepRef} variant="outline" onClick={keep}>{question.stay}</Button>
            <Button key="discard" onClick={guard.discard}>{question.leave}</Button>
          </>
        ) : footer ? (
          footer(requestClose)
        ) : (
          <>
            {note && <span className="me-auto min-w-0 text-xs text-[var(--color-text-secondary)] max-sm:basis-full">{note}</span>}
            <Button key="cancel" variant="outline" onClick={requestClose} disabled={isLocked}>Cancel</Button>
            <Button key="submit" type="submit" form={formId} data-autofocus={focusSubmit ? '' : undefined} disabled={!canSubmit} isLoading={isRunning}>{submitLabel}</Button>
          </>
        )
      }
    >
      <form ref={formRef} id={formId} onSubmit={submit} onKeyDown={onKeyDown} onFocus={onFocus} inert={isRunning} noValidate>
        {children}
      </form>
    </Modal>
  );
}
