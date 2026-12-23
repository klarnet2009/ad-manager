'use client';

import { ReactNode, useEffect, useRef, useCallback, useId, useState } from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { X, AlertTriangle, AlertCircle, HelpCircle } from 'lucide-react';
import Button, { type ButtonVariant, IconButton } from './Button';
import Spinner from './Spinner';

// Size → max-width map. The prop union keeps `xs`/`full` for back-compat with
// callers, but the usual sizes are sm/md/lg/xl.
const SIZE_STYLES: Record<NonNullable<ModalProps['size']>, string> = {
  xs: 'sm:max-w-sm',
  sm: 'sm:max-w-md',
  md: 'sm:max-w-lg',
  lg: 'sm:max-w-2xl',
  xl: 'sm:max-w-4xl',
  full: 'sm:max-w-[95vw]',
};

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
  isLoading?: boolean;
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
  className,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy,
}: ModalProps) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const reactId = useId();
  const titleId = `modal-title-${reactId}`;
  const descId = `modal-desc-${reactId}`;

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
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      if (!dialog.open) {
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
      if (isOpen) {
        onClose();
      }
    },
    [isOpen, onClose]
  );

  // `cancel` fires before `close` on Escape. ALWAYS prevent the native close
  // and route the request through onClose instead: parents with dirty-state
  // guards (user/group editors) may veto the close, and the native dialog
  // must not close out from under React state in that case. When closing is
  // disabled (closeOnEscape=false or isLoading) we swallow the event.
  // Same nested-dialog target check as handleClose: Escape on a nested modal
  // must not count as a close request against its parent.
  const handleCancel = useCallback(
    (e: React.SyntheticEvent<HTMLDialogElement>) => {
      if (e.target !== dialogRef.current) return;
      e.preventDefault();
      if (closeOnEscape && !isLoading) {
        onClose();
      }
    },
    [closeOnEscape, isLoading, onClose]
  );

  // Light-dismiss: a click whose target is the dialog itself (not inner
  // content) lands on the backdrop area.
  const handleClick = useCallback(
    (e: React.MouseEvent<HTMLDialogElement>) => {
      if (!closeOnOverlayClick || isLoading) return;
      if (e.target === dialogRef.current) {
        onClose();
      }
    },
    [closeOnOverlayClick, isLoading, onClose]
  );

  const labelledBy = ariaLabelledBy || (title ? titleId : undefined);
  const describedBy = ariaDescribedBy || (description ? descId : undefined);

  return (
    <dialog
      ref={dialogRef}
      onClose={handleClose}
      onCancel={handleCancel}
      onClick={handleClick}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      className={twMerge(
        clsx(
          'fixed inset-0 w-full h-full max-w-full max-h-full p-0 m-0 border-0 bg-transparent items-end sm:items-center justify-center focus:outline-none'
        )
      )}
    >
      {/* Modal Panel */}
      <div
        className={twMerge(
          clsx(
            'relative w-full bg-[var(--color-bg-primary)] flex flex-col',
            'border border-[var(--color-border-primary)] shadow-[var(--shadow-xl)]',
            'max-h-[95dvh] sm:max-h-[90vh]',
            // Cards/dialogs radius (--radius-lg); square bottom on mobile sheet
            'rounded-t-[var(--radius-lg)] sm:rounded-[var(--radius-lg)]',
            SIZE_STYLES[size],
            className
          )
        )}
      >
        {/* Header */}
        {(title || showCloseButton) && (
          <div className="flex items-center justify-between gap-3 border-b border-[var(--color-border-primary)] px-4 sm:px-6 py-4 shrink-0">
            <div className="flex-1 min-w-0">
              {title && (
                <h2
                  id={titleId}
                  tabIndex={-1}
                  className="outline-none text-lg font-semibold leading-[var(--leading-tight)] text-[var(--color-text-primary)] text-balance break-words"
                >
                  {title}
                </h2>
              )}
              {description && (
                <p
                  id={descId}
                  className="mt-1 text-sm text-[var(--color-text-secondary)]"
                >
                  {description}
                </p>
              )}
            </div>
            {showCloseButton && (
              <IconButton
                variant="ghost"
                size="sm"
                onClick={onClose}
                disabled={isLoading}
                className="-me-1.5 shrink-0 text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)]"
                icon={<X className="h-4 w-4" aria-hidden="true" />}
                aria-label="Close dialog"
              />
            )}
          </div>
        )}

        {/* Body */}
        <div className="px-4 sm:px-6 py-4 overflow-y-auto flex-1 min-h-0">
          {children}
        </div>

        {/* Footer */}
        {footer && (
          <div className="flex flex-wrap justify-end gap-3 border-t border-[var(--color-border-primary)] px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-4 shrink-0 bg-[var(--color-bg-secondary)] sm:bg-[var(--color-bg-primary)] rounded-b-[var(--radius-lg)]">
            {footer}
          </div>
        )}

        {/* Loading Overlay */}
        {isLoading && (
          <div className="absolute inset-0 bg-[var(--color-overlay-backdrop)] backdrop-blur-[1px] rounded-t-[var(--radius-lg)] sm:rounded-[var(--radius-lg)] flex items-center justify-center">
            <div className="flex items-center gap-2 text-[var(--color-text-secondary)]">
              <Spinner size="sm" label="" />
              <span className="text-sm font-medium">Loading…</span>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
};

export default Modal;

// Confirmation Modal helper — the single canonical confirm dialog.
export interface ConfirmModalProps extends Omit<ModalProps, 'children' | 'footer'> {
  message: ReactNode;
  confirmText?: string;
  cancelText?: string;
  onConfirm: () => void;
  onCancel?: () => void;
  variant?: 'danger' | 'warning' | 'primary';
  isConfirmLoading?: boolean;
  /** If provided, requires typing this exact phrase before confirm is enabled (Tier-0 safeguard) */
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
  ...modalProps
}: ConfirmModalProps) => {
  const [typedValue, setTypedValue] = useState('');

  const handleCancel = () => {
    setTypedValue('');
    onCancel?.();
    onClose();
  };

  const isConfirmedDisabled = isConfirmLoading || (
    !!requireTypedConfirmation && typedValue.trim() !== requireTypedConfirmation.trim()
  );

  // Icon tile: tint token by variant (bg + text), one shape for every confirm.
  const variantStyles = {
    danger: {
      tile: 'bg-[var(--color-tint-error-bg)] text-[var(--color-tint-error-text)]',
      Icon: AlertTriangle,
    },
    warning: {
      tile: 'bg-[var(--color-tint-warning-bg)] text-[var(--color-tint-warning-text)]',
      Icon: AlertCircle,
    },
    primary: {
      tile: 'bg-[var(--color-tint-primary-bg)] text-[var(--color-tint-primary-text)]',
      Icon: HelpCircle,
    },
  };

  // ConfirmModal's variant ('danger'|'warning'|'primary') maps 1:1 onto
  // Button's variant union — same names, same intent.
  const buttonVariantMap: Record<NonNullable<ConfirmModalProps['variant']>, ButtonVariant> = {
    danger: 'danger',
    warning: 'warning',
    primary: 'primary',
  };

  const { tile, Icon } = variantStyles[variant];

  // Cancel is focused by default (the safe choice on destructive confirms).
  return (
    <Modal
      {...modalProps}
      onClose={handleCancel}
      size="sm"
      footer={
        <>
          <Button
            variant="outline"
            onClick={handleCancel}
            disabled={isConfirmLoading}
            data-autofocus={requireTypedConfirmation ? undefined : ''}
          >
            {cancelText}
          </Button>
          <Button
            variant={buttonVariantMap[variant]}
            onClick={() => {
              if (!isConfirmedDisabled) {
                setTypedValue('');
                onConfirm();
              }
            }}
            disabled={isConfirmedDisabled}
            isLoading={isConfirmLoading}
          >
            {confirmText}
          </Button>
        </>
      }
    >
      <div className="flex gap-4">
        <div
          className={clsx(
            'flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-md)]',
            tile
          )}
          aria-hidden="true"
        >
          <Icon className="h-5 w-5" />
        </div>
        <div className="pt-1 flex-1 text-sm leading-[var(--leading-normal)] text-[var(--color-text-secondary)]">
          {message}

          {requireTypedConfirmation && (
            <div className="mt-4 pt-3 border-t border-[var(--color-border-primary)] space-y-2">
              <label
                htmlFor="typed-confirm-input"
                className="block text-xs font-medium text-[var(--color-text-primary)]"
              >
                {typedConfirmationPrompt || (
                  <>
                    Type <code className="px-1.5 py-0.5 rounded bg-[var(--color-bg-tertiary)] font-mono text-[var(--color-text-primary)] font-semibold select-all">{requireTypedConfirmation}</code> to confirm:
                  </>
                )}
              </label>
              <input
                id="typed-confirm-input"
                type="text"
                value={typedValue}
                onChange={(e) => setTypedValue(e.target.value)}
                placeholder={requireTypedConfirmation}
                className="w-full px-3 py-1.5 text-xs font-mono rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-bg-primary)] text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-border-focus)] placeholder:text-[var(--color-text-tertiary)]"
                data-autofocus
              />
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
};
