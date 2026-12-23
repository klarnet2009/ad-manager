'use client';

import { createContext, useContext, useState, useCallback, useRef, ReactNode, useEffect } from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { CheckCircle, XCircle, AlertTriangle, Info, X } from 'lucide-react';
import { IconButton } from './Button';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface Toast {
  id: string;
  type: ToastType;
  title?: string;
  message: string;
  duration?: number;
  isPersistent?: boolean;
  /** Optional inline action (e.g. "Retry", "Undo") rendered in the toast. */
  action?: {
    label: string;
    onClick: () => void;
  };
}

interface ToastContextType {
  toasts: Toast[];
  addToast: (type: ToastType, message: string, options?: Omit<Partial<Toast>, 'id' | 'type' | 'message'>) => void;
  removeToast: (id: string) => void;
  removeAll: () => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

// Per-type default auto-dismiss: success/info are transient, warning
// lingers longer. Errors are never auto-dismissed (see `persistsByDefault`),
// so their entry here only applies when a caller opts out of persistence.
const DEFAULT_DURATION: Record<ToastType, number> = {
  success: 4000,
  info: 4000,
  warning: 5000,
  error: 6000,
};

/**
 * An error is the user's only record of what failed, and an inline action is
 * the only path to recovery — neither may expire on a timer. Callers can still
 * opt out by passing `isPersistent: false` explicitly.
 */
function persistsByDefault(type: ToastType, action?: Toast['action']): boolean {
  return type === 'error' || action !== undefined;
}

let toastIdCounter = 0;
function generateToastId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  toastIdCounter += 1;
  return `toast-${Date.now()}-${toastIdCounter}`;
}

// Hook for using toast
export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    // Return no-op if not in provider
    return {
      toasts: [],
      addToast: () => {},
      removeToast: () => {},
      removeAll: () => {},
    };
  }
  return context;
}

// Individual Toast Item
interface ToastItemProps {
  toast: Toast;
  onRemove: (id: string) => void;
}

function ToastItem({ toast, onRemove }: ToastItemProps) {
  const [isExiting, setIsExiting] = useState(false);

  const icons = {
    success: CheckCircle,
    error: XCircle,
    warning: AlertTriangle,
    info: Info,
  };

  // Tint tokens (dark-mode safe) — surface, border, icon. Text rides the
  // semantic primary/secondary tokens for guaranteed AA on the tinted surface.
  const styles = {
    success: {
      container: '[--toast-tint:var(--color-tint-success-bg)] border-[var(--color-badge-success-border)]',
      icon: 'text-[var(--color-tint-success-text)]',
    },
    error: {
      container: '[--toast-tint:var(--color-tint-error-bg)] border-[var(--color-badge-error-border)]',
      icon: 'text-[var(--color-tint-error-text)]',
    },
    warning: {
      container: '[--toast-tint:var(--color-tint-warning-bg)] border-[var(--color-badge-warning-border)]',
      icon: 'text-[var(--color-tint-warning-text)]',
    },
    info: {
      container: '[--toast-tint:var(--color-tint-info-bg)] border-[var(--color-badge-info-border)]',
      icon: 'text-[var(--color-tint-info-text)]',
    },
  };

  const Icon = icons[toast.type];
  const style = styles[toast.type];
  const duration = toast.duration ?? DEFAULT_DURATION[toast.type];

  // Handle exit animation
  const handleClose = useCallback(() => {
    setIsExiting(true);
    setTimeout(() => onRemove(toast.id), 300); // Wait for animation
  }, [onRemove, toast.id]);

  // Pause on hover / focus
  const [isPaused, setIsPaused] = useState(false);

  // Auto-dismiss. Leaving the toast after reading it starts the time again.
  useEffect(() => {
    if (toast.isPersistent || isPaused) return;
    const timer = setTimeout(handleClose, duration);
    return () => clearTimeout(timer);
  }, [duration, toast.isPersistent, handleClose, isPaused]);

  // error/warning are assertive (interruptive); success/info are polite. Use
  // role=alert for assertive types, role=status for polite. Never autofocus.
  const isAssertive = toast.type === 'error' || toast.type === 'warning';

  // TODO: swipe-to-dismiss

  return (
    <div
      className={twMerge(
        clsx(
          'pointer-events-auto w-full max-w-sm',
          'rounded-[var(--radius-lg)] border shadow-[var(--shadow-lg)]',
          // The tints are translucent in dark mode: lay them over an opaque surface, or the page shows through.
          'bg-[var(--color-bg-primary)] bg-[linear-gradient(var(--toast-tint),var(--toast-tint))]',
          'toast-surface',
          style.container
        )
      )}
      data-leaving={isExiting || undefined}
      role={isAssertive ? 'alert' : 'status'}
      aria-live={isAssertive ? 'assertive' : 'polite'}
      tabIndex={0}
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onFocus={() => setIsPaused(true)}
      onBlur={() => setIsPaused(false)}
    >
      <div className="flex items-start gap-3 p-4">
        <Icon className={clsx('h-5 w-5 flex-shrink-0 mt-0.5', style.icon)} aria-hidden="true" />

        <div className="flex-1 min-w-0">
          {toast.title && (
            <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">
              {toast.title}
            </h3>
          )}
          <p className="text-sm text-[var(--color-text-secondary)]">
            {toast.message}
          </p>
          {toast.action && (
            <button
              type="button"
              onClick={() => {
                toast.action?.onClick();
                handleClose();
              }}
              className="mt-2 inline-flex items-center text-sm font-medium text-[var(--color-text-link)] hover:text-[var(--color-text-link-hover)] rounded-[var(--radius-sm)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)]"
            >
              {toast.action.label}
            </button>
          )}
        </div>

        <IconButton
          variant="ghost"
          size="sm"
          onClick={handleClose}
          className="-me-1.5 -my-1 shrink-0 max-sm:-my-3 pointer-coarse:-my-3 text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)]"
          icon={<X className="h-4 w-4" aria-hidden="true" />}
          aria-label="Dismiss notification"
        />
      </div>
    </div>
  );
}

// Toast Provider
interface ToastProviderProps {
  children: ReactNode;
  maxToasts?: number;
}

export function ToastProvider({
  children,
  maxToasts = 5
}: ToastProviderProps) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  }, []);

  const removeAll = useCallback(() => {
    setToasts([]);
  }, []);

  const addToast = useCallback((
    type: ToastType,
    message: string,
    options?: Omit<Partial<Toast>, 'id' | 'type' | 'message'>
  ) => {
    const id = generateToastId();
    const toast: Toast = {
      id,
      type,
      message,
      duration: DEFAULT_DURATION[type],
      isPersistent: persistsByDefault(type, options?.action),
      ...options
    };

    // Screen reader live region announcement
    if (typeof document !== 'undefined') {
      const liveRegionId = (type === 'error' || type === 'warning') ? 'aria-live-assertive' : 'aria-live-polite';
      const liveRegion = document.getElementById(liveRegionId);
      if (liveRegion) {
        liveRegion.textContent = '';
        requestAnimationFrame(() => {
          liveRegion.textContent = options?.title ? `${options.title}: ${message}` : message;
        });
      }
    }

    setToasts((prev) => {
      const newToasts = [...prev, toast];
      // Keep only the most recent maxToasts
      if (newToasts.length > maxToasts) {
        return newToasts.slice(newToasts.length - maxToasts);
      }
      return newToasts;
    });
  }, [maxToasts]);

  // Global rate limit event listener (HTTP 429)
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleRateLimit = (e: Event) => {
      const customEvent = e as CustomEvent<{ retryAfter?: number; message?: string }>;
      const retryAfter = customEvent.detail?.retryAfter;
      const msg = customEvent.detail?.message || (retryAfter ? `Try again in ${retryAfter} s.` : 'Wait a moment, then try again.');
      addToast('warning', msg, {
        title: 'Too many requests',
        duration: retryAfter ? Math.max(retryAfter * 1000, 5000) : 6000,
      });
    };

    window.addEventListener('app:rate-limited', handleRateLimit);
    return () => {
      window.removeEventListener('app:rate-limited', handleRateLimit);
    };
  }, [addToast]);

  // Modals are native <dialog showModal()> elements living in the browser's
  // top layer, which paints ABOVE any z-index. The toast stack therefore runs
  // as a `popover="manual"` element: showPopover() puts it in the top layer
  // too, and later entries stack above earlier ones — so toasts stay readable
  // over an open modal. Re-raising (hide+show) on every enqueue keeps the
  // stack above dialogs opened after the first toast. Browsers without the
  // Popover API fall back to the fixed/z-index behavior.
  const containerRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof el.showPopover !== 'function') return;
    try {
      if (el.matches(':popover-open')) el.hidePopover();
      el.showPopover();
    } catch {
      /* Popover unavailable — the fixed/z-index fallback still renders. */
    }
  }, [toasts.length]);

  return (
    <ToastContext.Provider value={{ toasts, addToast, removeToast, removeAll }}>
      {children}

      {/* Toast Container — live region; mounted only while toasts exist so the
          manual popover's lifecycle simply follows the mount. */}
      {toasts.length > 0 && (
        <div
          ref={containerRef}
          popover="manual"
          role="region"
          aria-label="Notifications"
          className={twMerge(
            'fixed z-[var(--z-toast)] flex flex-col gap-2 pointer-events-none',
            // Neutralize the UA popover defaults (inset:0, margin:auto,
            // border, padding, opaque background).
            'm-0 border-0 bg-transparent overflow-visible',
            // Under the top edge on a phone, clear of the navigation; bottom right from sm up.
            'toast-stack inset-x-0 top-0 bottom-auto w-full items-center p-4',
            'sm:left-auto sm:top-auto sm:right-4 sm:bottom-4 sm:w-96 sm:items-end sm:p-0'
          )}
        >
          {toasts.map((toast) => (
            <ToastItem
              key={toast.id}
              toast={toast}
              onRemove={removeToast}
            />
          ))}
        </div>
      )}
    </ToastContext.Provider>
  );
}

export default ToastProvider;
