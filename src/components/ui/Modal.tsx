'use client';

import { ReactNode, useEffect, useLayoutEffect, useRef, useCallback, useId, useReducer, useState } from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { X } from 'lucide-react';
import Alert from './Alert';
import Button, { IconButton } from './Button';
import Frozen from './Frozen';
import Input from './Input';
import Spinner from './Spinner';
import frames from './frames.module.css';

// `sm` for questions, `md` for forms, `lg` for a form beside a list.
const SIZE_STYLES: Record<NonNullable<ModalProps['size']>, string> = {
  xs: 'sm:max-w-sm',
  sm: 'sm:max-w-md',
  md: 'sm:max-w-lg',
  lg: 'sm:max-w-2xl',
  xl: 'sm:max-w-4xl',
  full: 'sm:max-w-[95vw]',
};

/** As long as the slowest exit, --duration-sheet-out on a phone. */
const EXIT_MS = 160;

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'full';
  showCloseButton?: boolean;
  closeOnOverlayClick?: boolean;
  closeOnEscape?: boolean;
  /** Covers the content while it is loaded. */
  isLoading?: boolean;
  /** A write is running: nothing closes the dialog, and its content stays visible. */
  isBusy?: boolean;
  /** What failed. Shown above the footer, where the person is about to press again. */
  error?: ReactNode;
  className?: string;
  /** For accessibility - describes the modal purpose */
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
}

const Modal = ({
  isOpen,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  showCloseButton = true,
  closeOnOverlayClick = true,
  closeOnEscape = true,
  isLoading = false,
  isBusy = false,
  error,
  className,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy,
}: ModalProps) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const reactId = useId();
  const titleId = `modal-title-${reactId}`;
  const descId = `modal-desc-${reactId}`;
  const isLocked = isLoading || isBusy;
  const pressedOnScrim = useRef(false);
  const [, syncAgain] = useReducer((count: number) => count + 1, 0);
  // Only for the exit: a password that was on screen must not stay in the page.
  const [isLeaving, setIsLeaving] = useState(false);
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    setIsLeaving(!isOpen);
  }
  useEffect(() => {
    if (!isLeaving) return;
    const timer = setTimeout(() => setIsLeaving(false), EXIT_MS);
    return () => clearTimeout(timer);
  }, [isLeaving]);

  // Native <dialog>.showModal() / .close() drives
  // open state. The browser handles focus trap, background inert, focus
  // restoration, and the modal scrim for free.
  //
  // No dependency array on purpose: the native dialog is re-synced with
  // `isOpen` on EVERY render. If the browser force-closes the dialog while
  // the parent still considers it open (e.g. a close request that bypassed
  // our `cancel` preventDefault, or a parent that vetoed a close via an
  // unsaved-changes confirm), the next render re-opens it instead of leaving
  // an invisible-but-"open" modal behind.
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      if (!dialog.open) {
        dialog.classList.toggle(frames.stacked, !!document.querySelector('dialog[open]'));
        dialog.showModal();
        // React runs `autoFocus` at mount, which is too early for a dialog that stays mounted.
        // Without a marked element the title gets the focus: on the cross, Enter would close it.
        (dialog.querySelector<HTMLElement>('[data-autofocus]') ?? dialog.querySelector('h2'))?.focus();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  });

  // Browser fires `close` for Escape, programmatic close, and light-dismiss.
  //
  // Target check first: React re-dispatches `close`/`cancel` events from
  // NESTED <dialog>s up through the COMPONENT tree even though the native
  // events don't bubble (verified in real Chromium). Without it, a nested
  // modal closing (e.g. AddMemberModal inside GroupEditModal) fires the
  // parent modal's onClose too, and the whole editor closes by itself.
  //
  // Forward to onClose ONLY while the parent still considers the modal open —
  // a `close` arriving when isOpen is already false is just the echo of our
  // own programmatic dialog.close() above, and forwarding it would re-run
  // parent close handlers (e.g. unsaved-changes checks) with stale state.
  const handleClose = useCallback(
    (e: React.SyntheticEvent<HTMLDialogElement>) => {
      if (e.target !== dialogRef.current) return;
      if (!isOpen) return;
      // The browser closes a dialog on a second Escape even against `cancel`.
      if (isLocked) dialogRef.current?.showModal();
      else onClose();
      // The parent may refuse without a change of its own; then the dialog opens again.
      syncAgain();
    },
    [isOpen, isLocked, onClose]
  );

  // `cancel` fires before `close` on Escape. ALWAYS prevent the native close
  // and route the request through onClose instead: parents with dirty-state
  // guards (user/group editors) may veto the close, and the native dialog
  // must not close out from under React state in that case. When closing is
  // disabled (closeOnEscape=false, loading or a running write) we swallow the event.
  // Same nested-dialog target check as handleClose: Escape on a nested modal
  // must not count as a close request against its parent.
  const handleCancel = useCallback(
    (e: React.SyntheticEvent<HTMLDialogElement>) => {
      if (e.target !== dialogRef.current) return;
      e.preventDefault();
      if (closeOnEscape && !isLocked) {
        onClose();
      }
    },
    [closeOnEscape, isLocked, onClose]
  );

  // Light-dismiss: a click whose target is the dialog itself (not inner
  // content) lands on the backdrop area. It must also begin there: selecting
  // text in a field often ends outside the panel.
  const handleClick = useCallback(
    (e: React.MouseEvent<HTMLDialogElement>) => {
      if (!closeOnOverlayClick || isLocked || !pressedOnScrim.current) return;
      if (e.target === dialogRef.current) {
        onClose();
      }
    },
    [closeOnOverlayClick, isLocked, onClose]
  );

  const labelledBy = ariaLabelledBy || (title ? titleId : undefined);
  const describedBy = ariaDescribedBy || (description ? descId : undefined);

  return (
    <dialog
      ref={dialogRef}
      onClose={handleClose}
      onCancel={handleCancel}
      onPointerDown={(e) => {
        pressedOnScrim.current = e.target === dialogRef.current;
      }}
      onClick={handleClick}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      aria-busy={isBusy || undefined}
      className={clsx(
        frames.dialog,
        // The top edge is fixed, so the header stays put when the content grows.
        'fixed inset-0 m-0 h-full max-h-full w-full max-w-full items-end justify-center border-0 bg-transparent p-0 text-[var(--color-text-primary)] focus:outline-none sm:items-start sm:px-4 sm:pt-[12vh]'
      )}
    >
      <Frozen frozen={isLeaving}>
        <div
          className={twMerge(
            clsx(
              frames.scope,
              'relative flex max-h-[92dvh] w-full flex-col overflow-hidden bg-[var(--color-bg-primary)] shadow-[var(--shadow-dialog)] sm:max-h-[calc(88dvh-1.5rem)]',
              'rounded-t-[var(--radius-2xl)] sm:rounded-[var(--radius-2xl)]',
              SIZE_STYLES[size],
              className
            )
          )}
        >
          {(title || showCloseButton) && (
            <div className={clsx(frames.topEdge, 'relative z-10 flex shrink-0 items-start gap-3 px-5 pt-5 pb-3 sm:px-6')}>
              <div className="min-w-0 flex-1">
                {title && (
                  <h2 id={titleId} tabIndex={-1} className="text-lg leading-6 font-semibold text-balance break-words outline-none">
                    {title}
                  </h2>
                )}
                {description && (
                  <p id={descId} className="mt-1 text-sm text-pretty text-[var(--color-text-secondary)]">
                    {description}
                  </p>
                )}
              </div>
              {showCloseButton && (
                <IconButton
                  variant="ghost"
                  size="sm"
                  onClick={onClose}
                  disabled={isLocked}
                  className="-me-1.5 -mt-0.5 shrink-0 text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] pointer-coarse:-me-3 pointer-coarse:-mt-2.5"
                  icon={<X className="h-4 w-4" aria-hidden="true" />}
                  aria-label="Close dialog"
                />
              )}
            </div>
          )}

          <div className={clsx(frames.body, 'min-h-0 flex-1 overflow-y-auto px-5 pt-1 pb-5 sm:px-6')}>{children}</div>

          {(footer || error) && (
            <div className={clsx(frames.bottomEdge, 'relative z-10 shrink-0 px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-5')}>
              {error && (
                <Alert variant="error" className={footer ? 'mb-3' : undefined}>
                  {error}
                </Alert>
              )}
              {footer && <div className="flex flex-wrap items-center justify-end gap-2">{footer}</div>}
            </div>
          )}

          {isLoading && (
            <div className="absolute inset-0 z-20 flex items-center justify-center gap-2 bg-[var(--color-bg-primary)] text-sm text-[var(--color-text-secondary)]">
              <Spinner size="sm" label="" />
              Loading…
            </div>
          )}
        </div>
      </Frozen>
    </dialog>
  );
};

export default Modal;

// The single canonical question before something that cannot be undone.
export interface ConfirmModalProps extends Omit<ModalProps, 'children' | 'footer' | 'isBusy'> {
  /** The consequence, in one sentence. */
  message: ReactNode;
  confirmText?: string;
  cancelText?: string;
  onConfirm: () => void;
  onCancel?: () => void;
  /** Red only for deletion. `warning` looks like `primary`. */
  variant?: 'danger' | 'warning' | 'primary';
  /** Shows progress in the button. Nothing closes the dialog meanwhile. */
  isConfirmLoading?: boolean;
  /** The name that must be typed before the button works, for Tier-0 objects. */
  requireTypedConfirmation?: string;
  typedConfirmationPrompt?: string;
}

export const ConfirmModal = ({
  message,
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  onConfirm,
  onCancel,
  onClose,
  variant = 'primary',
  isConfirmLoading,
  requireTypedConfirmation,
  typedConfirmationPrompt,
  isOpen,
  ...modalProps
}: ConfirmModalProps) => {
  const inputId = useId();
  const [typedValue, setTypedValue] = useState('');
  if (!isOpen && typedValue) setTypedValue('');

  const handleCancel = () => {
    if (isConfirmLoading) return;
    onCancel?.();
    onClose();
  };

  const isBlocked =
    isConfirmLoading || (!!requireTypedConfirmation && typedValue.trim() !== requireTypedConfirmation.trim());
  const confirm = () => {
    if (!isBlocked) onConfirm();
  };

  return (
    <Modal
      {...modalProps}
      isOpen={isOpen}
      isBusy={isConfirmLoading}
      onClose={handleCancel}
      size="sm"
      showCloseButton={false}
      footer={
        <>
          {/* The safe choice has the focus. */}
          <Button
            variant="outline"
            onClick={handleCancel}
            disabled={isConfirmLoading}
            data-autofocus={requireTypedConfirmation ? undefined : ''}
          >
            {cancelText}
          </Button>
          <Button
            variant={variant === 'danger' ? 'danger' : 'primary'}
            onClick={confirm}
            disabled={isBlocked}
            isLoading={isConfirmLoading}
          >
            {confirmText}
          </Button>
        </>
      }
    >
      <div className="text-sm leading-5 text-pretty text-[var(--color-text-secondary)] [&_strong]:font-medium [&_strong]:text-[var(--color-text-primary)]">
        {message}
      </div>
      {requireTypedConfirmation && (
        <div className="mt-4">
          <label htmlFor={inputId} className="mb-1.5 block text-sm font-medium">
            {typedConfirmationPrompt || (
              <>
                Type <span className="font-mono select-all">{requireTypedConfirmation}</span> to confirm
              </>
            )}
          </label>
          <Input
            id={inputId}
            value={typedValue}
            onChange={(e) => setTypedValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') confirm();
            }}
            placeholder={requireTypedConfirmation}
            spellCheck={false}
            className="font-mono"
            data-autofocus
            // The server may ask for the name while the dialog is open already.
            autoFocus
          />
        </div>
      )}
    </Modal>
  );
};
