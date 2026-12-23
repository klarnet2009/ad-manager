'use client';

import { createContext, useContext, useState, useCallback, useRef, ReactNode, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { clsx } from 'clsx';
import { AlertTriangle, CheckCircle2, CircleAlert, Info, X, type LucideIcon } from 'lucide-react';
import Button, { IconButton } from './Button';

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

/** --duration-toast-out */
const EXIT_MS = 160;

/** The colour is on the icon alone: a tinted card would shout louder than the page. */
const TYPES: Record<ToastType, { icon: LucideIcon; tone: string }> = {
  success: { icon: CheckCircle2, tone: 'text-[var(--color-badge-success-dot)]' },
  error: { icon: CircleAlert, tone: 'text-[var(--color-tint-error-text)]' },
  warning: { icon: AlertTriangle, tone: 'text-[var(--color-tint-warning-text)]' },
  info: { icon: Info, tone: 'text-[var(--color-text-secondary)]' },
};

interface ToastItemProps {
  toast: Toast;
  onRemove: (id: string) => void;
}

function ToastItem({ toast, onRemove }: ToastItemProps) {
  const [isExiting, setIsExiting] = useState(false);

  const { icon: Icon, tone } = TYPES[toast.type];
  const duration = toast.duration ?? DEFAULT_DURATION[toast.type];

  const handleClose = useCallback(() => {
    setIsExiting(true);
    setTimeout(() => onRemove(toast.id), EXIT_MS);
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

  return (
    <div
      className="toast-surface pointer-events-auto flex w-full items-start gap-2.5 rounded-[var(--radius-xl)] bg-[var(--color-bg-raised)] py-2.5 ps-3.5 pe-2 text-sm shadow-[var(--shadow-menu)]"
      data-leaving={isExiting || undefined}
      role={isAssertive ? 'alert' : 'status'}
      aria-live={isAssertive ? 'assertive' : 'polite'}
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onFocus={() => setIsPaused(true)}
      onBlur={() => setIsPaused(false)}
    >
      <Icon className={clsx('mt-1 size-4 shrink-0', tone)} aria-hidden="true" />
      <div className="min-w-0 flex-1 py-0.5">
        {toast.title && <h3 className="font-medium text-[var(--color-text-primary)]">{toast.title}</h3>}
        <p className={clsx('text-pretty break-words', toast.title ? 'text-[var(--color-text-secondary)]' : 'font-medium text-[var(--color-text-primary)]')}>
          {toast.message}
        </p>
      </div>
      {toast.action && (
        <Button
          variant="secondary"
          size="xs"
          onClick={() => {
            toast.action?.onClick();
            handleClose();
          }}
        >
          {toast.action.label}
        </Button>
      )}
      <IconButton variant="ghost" size="xs" onClick={handleClose} icon={<X aria-hidden="true" />} aria-label="Dismiss notification" />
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

  // While a modal dialog is open, everything outside it is inert, also what lies
  // above it. So the stack moves into the topmost open dialog and back out when
  // that closes: its cross and its Undo always work.
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const hasToasts = toasts.length > 0;
  useEffect(() => {
    if (!hasToasts) return;
    const findHost = () => {
      const dialogs = document.querySelectorAll<HTMLElement>('dialog[open]');
      setHost(dialogs[dialogs.length - 1] ?? document.body);
    };
    findHost();
    const observer = new MutationObserver(findHost);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
    return () => observer.disconnect();
  }, [hasToasts]);

  // The top layer paints above every z-index, and later entries above earlier
  // ones: raise the stack again for every toast.
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof el.showPopover !== 'function') return;
    try {
      if (el.matches(':popover-open')) el.hidePopover();
      el.showPopover();
    } catch {
      /* Not connected any more: the next host shows it. */
    }
  }, [toasts.length, host]);

  return (
    <ToastContext.Provider value={{ toasts, addToast, removeToast, removeAll }}>
      {children}

      {hasToasts &&
        host &&
        createPortal(
          <div
            ref={containerRef}
            popover="manual"
            role="region"
            aria-label="Notifications"
            className="toast-stack pointer-events-none fixed m-0 flex flex-col gap-2 overflow-visible border-0 bg-transparent p-0 text-[var(--color-text-primary)]"
          >
            {toasts.map((toast) => (
              <ToastItem key={toast.id} toast={toast} onRemove={removeToast} />
            ))}
          </div>,
          host
        )}
    </ToastContext.Provider>
  );
}

export default ToastProvider;
