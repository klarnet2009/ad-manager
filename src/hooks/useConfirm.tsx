'use client';

import { useCallback, useRef, useState, type ReactNode } from 'react';
import { ConfirmModal } from '@/components/ui/Modal';
import { returnFocusToList } from '@/lib/utils/return-focus';

export interface ConfirmOptions {
  /** A question that names the object: "Delete Anna Bērziņa?" */
  title: string;
  /** The consequence, in one sentence. */
  body: ReactNode;
  /** Verb and object: "Delete user". */
  confirmLabel: string;
  /** `danger` only for deletion. */
  tone?: 'default' | 'danger';
  /**
   * The name of a protected object. It must be typed when `typed` is set, or once
   * the server answers `name_required`.
   */
  name?: string;
  typed?: boolean;
  /**
   * What to do. The dialog stays open and shows progress until it is done; a
   * rejection is shown in the dialog. Receives the name when it was typed.
   */
  action: (typedName?: string) => Promise<unknown> | void;
}

/**
 * A question before something that cannot be undone.
 *
 *   const { confirm, confirmDialog } = useConfirm();
 *   const done = await confirm({ title, body, confirmLabel, tone: 'danger', action: () => remove(user) });
 *
 * Render `confirmDialog` once in the component. The promise gives true when the
 * action has succeeded and false when the person cancelled.
 */
export function useConfirm() {
  const [isOpen, setIsOpen] = useState(false);
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nameRequired, setNameRequired] = useState(false);
  const answer = useRef<((done: boolean) => void) | null>(null);

  const finish = useCallback((done: boolean) => {
    setIsOpen(false);
    returnFocusToList();
    answer.current?.(done);
    answer.current = null;
  }, []);

  const confirm = useCallback((next: ConfirmOptions) => {
    answer.current?.(false);
    setOptions(next);
    setError(null);
    setNameRequired(!!next.typed && !!next.name);
    setIsOpen(true);
    return new Promise<boolean>((resolve) => {
      answer.current = resolve;
    });
  }, []);

  const run = async () => {
    if (!options) return;
    setIsRunning(true);
    setError(null);
    try {
      await options.action(nameRequired ? options.name : undefined);
      finish(true);
    } catch (failure) {
      if (!nameRequired && options.name && (failure as { code?: string } | null)?.code === 'name_required') {
        setNameRequired(true);
      } else {
        setError(failure instanceof Error && failure.message ? failure.message : 'It did not work. Try again.');
      }
    } finally {
      setIsRunning(false);
    }
  };

  const confirmDialog = (
    <ConfirmModal
      isOpen={isOpen}
      onClose={() => finish(false)}
      title={options?.title}
      message={
        <>
          {options?.body}
          {nameRequired && !options?.typed && ' This object is protected.'}
        </>
      }
      confirmText={options?.confirmLabel}
      variant={options?.tone === 'danger' ? 'danger' : 'primary'}
      isConfirmLoading={isRunning}
      requireTypedConfirmation={nameRequired ? options?.name : undefined}
      error={error}
      onConfirm={() => void run()}
    />
  );

  return { confirm, confirmDialog };
}
