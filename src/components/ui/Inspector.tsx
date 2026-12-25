'use client';

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { clsx } from 'clsx';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { useSheetDrag } from '@/hooks/useSheetDrag';
import { useQuestionFocus, useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import Alert from './Alert';
import Button, { IconButton } from './Button';
import CopyButton from './CopyButton';
import Frozen from './Frozen';
import Skeleton from './Skeleton';
import Tooltip from './Tooltip';
import { sectionTab } from './classes';
import SessionEnded from './SessionEnded';
import frames from './frames.module.css';

export interface InspectorFact {
  label: string;
  /** Unknown is null and shows as a dash. Never write "Never" for something that is not known. */
  value: ReactNode;
  isLoading?: boolean;
  /** Full text of a value that may be cut off. */
  title?: string;
}

export interface InspectorSection {
  id: string;
  label: string;
  count?: number | string;
  content: ReactNode;
}

export interface InspectorProps {
  open: boolean;
  /** Called only when nothing is lost any more. */
  onClose: () => void;
  /** Id of the object. When it changes, the content is swapped without motion and read from its start. */
  objectKey?: string;

  /** Two initials, or an icon for the type. */
  icon?: ReactNode;
  title: string;
  /** Next to the name: a state that is not normal, Tier-0. */
  badge?: ReactNode;
  /** In monospace under the name, with a copy button. */
  logonName?: string;
  /** Name of that copy button, when it is not a logon name. */
  copyLabel?: string;
  /** Or a quiet line there, for an object without a logon name: the time of an event. */
  subtitle?: ReactNode;
  /** Leave one out at the end of the list, and both when there is no list. */
  onPrevious?: () => void;
  onNext?: () => void;

  /** Small outline buttons. */
  actions?: ReactNode;
  facts?: InspectorFact[];
  /** One scroll with a switch that stays on top. */
  sections?: InspectorSection[];
  /** Content without sections, or above them. */
  children?: ReactNode;

  /** Number of unsaved changes. The footer appears with the first one. */
  changes?: number;
  onSave?: () => void;
  /** Puts the form back. Needed together with `changes`. */
  onDiscard?: () => void;
  isSaving?: boolean;
  /** What failed. Shown above the save buttons. */
  error?: ReactNode;
}

const WIDE = '(min-width: 1280px)';
const subscribeWide = (onChange: () => void) => {
  const query = window.matchMedia?.(WIDE);
  query?.addEventListener('change', onChange);
  return () => query?.removeEventListener('change', onChange);
};
const isWideNow = () => window.matchMedia?.(WIDE).matches ?? true;
const never = () => () => {};

/** As long as --duration-sheet-out. */
const EXIT_MS = 160;

/** Menus that Escape closes first. Toasts and tooltips are popovers too, and do not count. */
const OPEN_MENU = ':popover-open:not(.toast-stack, .tooltip-surface)';
const TYPING = 'input, textarea, select, [contenteditable]';

/**
 * The open object beside the list. From 1280px it is a second panel and nothing
 * is modal: the list keeps its place, its focus and its keys. Below that it is a
 * sheet from the right, and on a phone from below.
 *
 * It asks about unsaved changes in its footer, whatever leaves it: its own
 * buttons, Escape, links, Back, and everything that goes through `requestLeave`.
 */
export default function Inspector(props: InspectorProps) {
  const { open, onClose, title, changes = 0, onSave, onDiscard, isSaving = false, onPrevious, onNext } = props;
  const isClient = useSyncExternalStore(never, () => true, () => false);
  const isWide = useSyncExternalStore(subscribeWide, isWideNow, () => true);
  const [isShown, setIsShown] = useState(open);
  if (open && !isShown) setIsShown(true);
  // Nothing moves on page load, also not an object that the address opens.
  const [wasOpenAtStart, setWasOpenAtStart] = useState(open);
  if (!open && wasOpenAtStart) setWasOpenAtStart(false);

  const guard = useUnsavedGuard({ dirty: open && changes > 0, busy: open && isSaving, onDiscard: () => onDiscard?.() });
  const requestClose = () => guard.leave(onClose);

  // The content lives in a node of its own that moves between panel and sheet,
  // so a window that is made narrower does not lose what was typed.
  const [host] = useState(() => {
    if (typeof document === 'undefined') return null;
    const node = document.createElement('div');
    node.style.display = 'contents';
    return node;
  });
  const attach = (element: HTMLElement | null) => {
    if (element && host && host.parentNode !== element) element.append(host);
  };

  useEffect(() => {
    if (open || !isShown) return;
    const timer = setTimeout(() => setIsShown(false), EXIT_MS);
    return () => clearTimeout(timer);
  }, [open, isShown]);

  const pressedOutside = useRef(false);
  const { sheet: sheetRef, handle } = useSheetDrag<HTMLDialogElement>(requestClose);
  useLayoutEffect(() => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    if (open && !sheet.open) {
      sheet.showModal();
      sheet.querySelector('h2')?.focus();
    } else if (!open && sheet.open) sheet.close();
  });

  // Beside the list the focus may be anywhere, so Escape is heard on the window.
  const latest = useRef(requestClose);
  useEffect(() => {
    latest.current = requestClose;
  });
  useEffect(() => {
    if (!open || !isWide) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('dialog:modal') || document.querySelector(OPEN_MENU)) return;
      e.preventDefault();
      latest.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, isWide]);

  const saveByKey = (e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'preventDefault'>) => {
    if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return false;
    e.preventDefault();
    if (changes > 0 && !isSaving) onSave?.();
    return true;
  };
  // A button that goes away with what it did, such as "Make primary", leaves the focus on the page itself.
  const latestSave = useRef(saveByKey);
  useEffect(() => {
    latestSave.current = saveByKey;
  });
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.target !== document.body || e.defaultPrevented || document.querySelector(OPEN_MENU)) return;
      if ([...document.querySelectorAll('dialog:modal')].some((dialog) => dialog !== sheetRef.current)) return;
      latestSave.current(e);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, sheetRef]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (saveByKey(e)) return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    if ((e.target as Element).closest(`${TYPING}, [popover], [role="menu"]`)) return;
    const step = { j: onNext, k: onPrevious }[e.key.toLowerCase()];
    if (!step) return;
    e.preventDefault();
    guard.leave(step);
  };

  if (!isClient || !isShown || !host) return null;

  const content = createPortal(
    <Frozen frozen={!open}>
      <Content {...props} guard={guard} onRequestClose={requestClose} onKeyDown={onKeyDown} drag={isWide ? undefined : handle} />
    </Frozen>,
    host
  );

  return createPortal(
    <>
      {isWide ? (
        <aside
          ref={attach}
          data-inspector=""
          data-leaving={!open || undefined}
          inert={!open}
          aria-label={title}
          style={wasOpenAtStart ? { transitionDuration: '0ms' } : undefined}
          className="inspector-panel relative flex min-h-0 w-[var(--inspector-width)] shrink-0 flex-col overflow-hidden rounded-[var(--radius-xl)] bg-[var(--color-bg-primary)] shadow-[var(--shadow-ring)]"
        />
      ) : (
        <dialog
          ref={(element) => {
            sheetRef.current = element;
            attach(element);
          }}
          data-inspector=""
          data-instant={wasOpenAtStart || undefined}
          aria-label={title}
          onCancel={(e) => {
            if (e.target !== e.currentTarget) return;
            e.preventDefault();
            requestClose();
          }}
          onClose={(e) => {
            // The browser closes a dialog on a second Escape even against `cancel`.
            if (e.target === e.currentTarget && open && !requestClose()) e.currentTarget.showModal();
          }}
          onPointerDown={(e) => {
            pressedOutside.current = e.target === e.currentTarget && isOutside(e);
          }}
          onClick={(e) => {
            if (pressedOutside.current && e.target === e.currentTarget && isOutside(e)) requestClose();
          }}
          className={clsx(
            'sheet fixed inset-y-0 start-auto end-0 m-0 h-dvh max-h-none w-[min(30rem,calc(100vw-3rem))] max-w-none flex-col overflow-hidden rounded-s-[var(--radius-2xl)] bg-[var(--color-bg-primary)] text-[var(--color-text-primary)] shadow-[var(--shadow-dialog)] outline-none',
            'max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:h-[92dvh] max-md:w-full max-md:rounded-none max-md:rounded-t-[var(--radius-2xl)]'
          )}
        />
      )}
      {content}
    </>,
    document.getElementById('inspector-slot') ?? document.body
  );
}

function isOutside(e: React.MouseEvent<HTMLElement>) {
  const box = e.currentTarget.getBoundingClientRect();
  return e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom;
}

interface ContentProps extends InspectorProps {
  guard: ReturnType<typeof useUnsavedGuard>;
  onRequestClose: () => void;
  onKeyDown: (e: KeyboardEvent) => void;
  /** Set for the sheet. The handle shows on a phone only. */
  drag?: ReturnType<typeof useSheetDrag>['handle'];
}

function Content({
  objectKey,
  icon,
  title,
  badge,
  logonName,
  copyLabel = 'Copy logon name',
  subtitle,
  onPrevious,
  onNext,
  actions,
  facts,
  sections,
  children,
  changes = 0,
  onSave,
  isSaving = false,
  onDiscard,
  error,
  guard,
  onRequestClose,
  onKeyDown,
  drag,
}: ContentProps) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const switchRef = useRef<HTMLElement>(null);
  const { keepRef, keep, onFocus } = useQuestionFocus(guard, isSaving);
  const [chosen, setCurrent] = useState<string>();
  // The sections may come later than the frame.
  const current = chosen ?? sections?.[0]?.id;
  /** A jump that this component made itself; the scroll it causes says nothing new. */
  const jumpedTo = useRef<number | null>(null);
  const canSave = !!onSave;
  const hasFooter = canSave && (changes > 0 || isSaving);
  // While it is saved again nobody knows yet whether it fails again.
  const problem = isSaving ? undefined : guard.sessionEnded ? <SessionEnded /> : error;

  // The footer comes with the first typed character and must not cover the field.
  const hasProblem = !!problem;
  useEffect(() => {
    const focused = document.activeElement;
    if ((hasFooter || hasProblem) && focused && focused !== bodyRef.current && bodyRef.current?.contains(focused)) {
      focused.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
    }
  }, [hasFooter, hasProblem]);

  const switchHeight = () => switchRef.current?.offsetHeight ?? 0;
  const jumpTo = (id: string) => {
    const body = bodyRef.current;
    const section = body?.querySelector<HTMLElement>(`[data-section="${CSS.escape(id)}"]`);
    if (!body || !section) return;
    const isFirst = id === sections?.[0]?.id;
    // One pixel less than the switch is high: its line covers the line of the section.
    body.scrollTo({ top: isFirst ? 0 : section.offsetTop - switchHeight() + 1, behavior: 'instant' });
    jumpedTo.current = body.scrollTop;
    setCurrent(id);
  };

  // The next object opens at the section that is being read.
  const jump = useRef(jumpTo);
  useEffect(() => {
    jump.current = jumpTo;
  });
  const shownKey = useRef(objectKey);
  useLayoutEffect(() => {
    if (shownKey.current === objectKey) return;
    shownKey.current = objectKey;
    if (current && current !== sections?.[0]?.id) jump.current(current);
    else bodyRef.current?.scrollTo?.({ top: 0, behavior: 'instant' });
  }, [objectKey, current, sections]);

  const onScroll = () => {
    const body = bodyRef.current;
    if (!body || !sections || sections.length < 2) return;
    if (jumpedTo.current !== null && Math.abs(jumpedTo.current - body.scrollTop) < 2) return;
    jumpedTo.current = null;
    const atEnd = body.scrollTop + body.clientHeight >= body.scrollHeight - 2;
    const passed = [...body.querySelectorAll<HTMLElement>('[data-section]')].filter((s) => s.offsetTop - switchHeight() - 16 <= body.scrollTop);
    setCurrent(atEnd ? sections.at(-1)?.id : (passed.at(-1)?.dataset.section ?? sections[0].id));
  };

  return (
    <div onKeyDown={onKeyDown} className={clsx(frames.scope, 'relative flex min-h-0 flex-1 flex-col text-sm')}>
      <header
        {...drag}
        className={clsx(frames.topEdge, 'relative z-20 shrink-0 bg-[var(--color-bg-primary)] px-5 pt-4 pb-3', drag && 'max-md:touch-none max-md:pt-0')}
      >
        {drag && (
          <div className="flex h-5 cursor-grab items-center justify-center md:hidden" aria-hidden="true">
            <span className="h-1 w-9 rounded-full bg-[var(--color-press)]" />
          </div>
        )}
        <div className="flex items-start gap-3">
          {icon && (
            <span
              aria-hidden="true"
              className="flex size-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-bg-tertiary)] text-sm font-medium text-[var(--color-text-secondary)] [&_svg]:size-4.5"
            >
              {icon}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              <h2 tabIndex={-1} title={title} className="min-w-0 truncate text-lg leading-5.5 font-semibold outline-none">
                {title}
              </h2>
              {badge && <span className="flex shrink-0 items-center gap-1">{badge}</span>}
            </div>
            {subtitle && <div className="flex h-5 items-center truncate text-[var(--color-text-secondary)] tabular-nums">{subtitle}</div>}
            {logonName && (
              <div className="group/copy flex h-5 items-center gap-0.5 text-[var(--color-text-secondary)]">
                <span className="truncate font-mono text-xs">{logonName}</span>
                <CopyButton
                  value={logonName}
                  label={copyLabel}
                  className="opacity-0 group-hover/copy:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
                />
              </div>
            )}
          </div>
          <div className="-me-1.5 -mt-0.5 flex shrink-0 items-center">
            {(onPrevious || onNext) && (
              // On a phone the sheet covers the list, and the name needs the room.
              <span className="flex items-center max-md:hidden">
                <Tooltip content="Previous (K)">
                  <IconButton variant="ghost" size="sm" icon={<ChevronUp aria-hidden="true" />} aria-label="Previous" disabled={!onPrevious} onClick={() => onPrevious && guard.leave(onPrevious)} />
                </Tooltip>
                <Tooltip content="Next (J)">
                  <IconButton variant="ghost" size="sm" icon={<ChevronDown aria-hidden="true" />} aria-label="Next" disabled={!onNext} onClick={() => onNext && guard.leave(onNext)} />
                </Tooltip>
              </span>
            )}
            <Tooltip content="Close (Esc)">
              <IconButton variant="ghost" size="sm" icon={<X aria-hidden="true" />} aria-label="Close" onClick={onRequestClose} />
            </Tooltip>
          </div>
        </div>
      </header>

      <div
        ref={bodyRef}
        onScroll={onScroll}
        onFocus={onFocus}
        // What is typed or taken back now would not be part of the save.
        inert={isSaving}
        className={clsx(frames.body, 'relative min-h-0 flex-1 overflow-y-auto px-5', canSave ? (problem ? 'scroll-pb-40 pb-40' : 'scroll-pb-20 pb-20') : 'pb-6')}
      >
        {actions && <div className="scroll-edge-fade flex flex-wrap items-center gap-1.5 pt-1 pb-4 max-md:-mx-5 max-md:flex-nowrap max-md:overflow-x-auto max-md:px-5 max-md:[scrollbar-width:none]">{actions}</div>}
        {facts && facts.length > 0 && (
          <dl className="-mx-5 grid grid-cols-2 gap-x-6 gap-y-3 border-t border-[var(--color-border-primary)] px-5 py-4">
            {facts.map((fact) => (
              <div key={fact.label} className="min-w-0">
                <dt className="text-xs text-[var(--color-text-tertiary)]">{fact.label}</dt>
                <dd className="mt-0.5 truncate tabular-nums" title={fact.title}>
                  {fact.isLoading ? <Skeleton width={96} height={12} rounded="sm" className="my-1" /> : (fact.value ?? '—')}
                </dd>
              </div>
            ))}
          </dl>
        )}
        {children}
        {sections && sections.length > 1 && (
          // It looks like `Tabs`. It is a navigation, because all sections are in one scroll.
          <nav
            ref={switchRef}
            aria-label="Sections"
            className="sticky top-0 z-10 -mx-5 flex items-stretch border-y border-[var(--color-border-primary)] bg-[var(--color-bg-primary)] px-2.5"
          >
            {sections.map((section) => (
              <button
                key={section.id}
                type="button"
                aria-current={section.id === current ? 'true' : undefined}
                onClick={() => jumpTo(section.id)}
                className={clsx(sectionTab(section.id === current), '-mb-px h-9')}
              >
                {section.label}
                {section.count !== undefined && (
                  <span className="text-xs font-normal text-[var(--color-text-tertiary)] tabular-nums">{section.count}</span>
                )}
              </button>
            ))}
          </nav>
        )}
        {sections?.map((section, index) => (
          <section
            key={section.id}
            data-section={section.id}
            aria-label={section.label}
            className={clsx('-mx-5 scroll-mt-9 px-5 py-4', index > 0 && 'border-t border-[var(--color-border-primary)]')}
          >
            {index > 0 && <h3 className="mb-2 font-semibold">{section.label}</h3>}
            {section.content}
          </section>
        ))}
      </div>

      {(hasFooter || problem) && (
        <footer
          className={clsx(
            frames.footer,
            'absolute inset-x-0 bottom-0 z-20 border-t border-[var(--color-border-primary)] bg-[var(--color-bg-primary)] px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]'
          )}
        >
          {problem && <Alert variant="error" className={hasFooter ? 'mb-3' : undefined}>{problem}</Alert>}
          {hasFooter && (
            <div className="flex items-center gap-2">
              <span role="status" className="me-auto min-w-0 truncate font-medium">
                {guard.asking
                  ? 'Discard your changes?'
                  : isSaving
                    ? 'Saving…'
                    : `${changes} unsaved change${changes === 1 ? '' : 's'}`}
              </span>
              {guard.asking ? (
                <>
                  <Button key="keep" ref={keepRef} variant="outline" onClick={keep}>Keep editing</Button>
                  <Button key="leave" onClick={guard.discard}>Discard</Button>
                </>
              ) : (
                <>
                  <Button key="discard" variant="ghost" onClick={onDiscard} disabled={isSaving}>Discard</Button>
                  <Button key="save" onClick={onSave} isLoading={isSaving}>Save</Button>
                </>
              )}
            </div>
          )}
        </footer>
      )}
    </div>
  );
}
