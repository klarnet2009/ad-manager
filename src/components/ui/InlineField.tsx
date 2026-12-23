'use client';

import {
  Fragment,
  forwardRef,
  useEffect,
  useId,
  useRef,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { clsx } from 'clsx';
import { ChevronsUpDown } from 'lucide-react';
import CopyButton from './CopyButton';

export interface InlineRowProps {
  label: string;
  /** Id of the control, so that a click on the label goes there. */
  htmlFor?: string;
  /** Marks a value that is not saved yet. Set it on every field that can be saved: Escape goes by it. */
  changed?: boolean;
  error?: string;
  errorId?: string;
  /** A quiet line under the value. */
  hint?: ReactNode;
  children: ReactNode;
}

/** Label on the left, value on the right: the line of an inspector. For values that are not a field: text, a picker, a switch. */
export function InlineRow({ label, htmlFor, changed = false, error, errorId, hint, children }: InlineRowProps) {
  const Label = htmlFor ? 'label' : 'span';
  return (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-start gap-x-2 max-[22rem]:grid-cols-1">
      <Label htmlFor={htmlFor} className="flex min-h-8 items-center gap-1.5 py-1 text-sm text-[var(--color-text-secondary)] pointer-coarse:min-h-11">
        <span className="min-w-0 leading-4 text-balance break-words">{label}</span>
        {changed && (
          <span className="size-1.5 shrink-0 rounded-full bg-[var(--color-accent)]">
            <span className="sr-only"> (changed)</span>
          </span>
        )}
      </Label>
      <div className="flex min-h-8 min-w-0 flex-col justify-center pointer-coarse:min-h-11">
        {children}
        {error ? (
          <p id={errorId} className="px-2 pb-1 text-xs text-[var(--color-tint-error-text)]">{error}</p>
        ) : (
          hint && <p className="px-2 pb-1 text-xs text-[var(--color-text-tertiary)]">{hint}</p>
        )}
      </div>
    </div>
  );
}

/** Long DNs and network paths break between their parts, not inside a word. A backslash in a DN belongs to the character after it. */
const BreakBetweenParts = ({ text }: { text: string }) =>
  text.split(text.startsWith('\\\\') ? /(?<=[^\\]\\)/ : /(?<=[^\\],)/).map((part, index) => (
    <Fragment key={index}>
      {index > 0 && <wbr />}
      {part}
    </Fragment>
  ));

/** A value that cannot be edited, in the place where a field would be. Empty shows as a dash. */
export function InlineText({ children, mono = false, copy, title }: { children?: ReactNode; mono?: boolean; copy?: { value: string; label: string }; title?: string }) {
  const isEmpty = children === undefined || children === null || children === '';
  return (
    <span className="group/copy flex min-h-8 items-center gap-0.5 py-1.5 ps-2">
      <span title={title} className={clsx('min-w-0 leading-5', mono ? 'font-mono text-xs wrap-anywhere' : 'text-base break-words sm:text-[0.875rem]', isEmpty && 'text-[var(--color-text-tertiary)]')}>
        {isEmpty ? '—' : mono && typeof children === 'string' ? <BreakBetweenParts text={children} /> : children}
      </span>
      {copy && !isEmpty && (
        <CopyButton {...copy} className="-my-1 opacity-0 group-hover/copy:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100" />
      )}
    </span>
  );
}

interface FieldProps {
  label: string;
  error?: string;
  hint?: ReactNode;
  changed?: boolean;
  mono?: boolean;
  /** For a date: what an empty field says until it is used, such as "Never". */
  emptyText?: string;
}

export type InlineFieldProps = FieldProps &
  (
    | ({ as?: 'input' } & InputHTMLAttributes<HTMLInputElement>)
    | ({ as: 'textarea' } & TextareaHTMLAttributes<HTMLTextAreaElement>)
    | ({ as: 'select' } & SelectHTMLAttributes<HTMLSelectElement>)
  );

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

/**
 * Sets a value the way typing does, so that React and the form library hear of
 * it. In a text field the browser does it itself, and then Ctrl Z brings back
 * what was replaced.
 */
function typeInto(control: Control, value: string) {
  if (!(control instanceof HTMLSelectElement) && !('type' in control && control.type === 'date')) {
    control.select();
    if (document.execCommand?.(value ? 'insertText' : 'delete', false, value)) return;
  }
  const prototype = Object.getPrototypeOf(control) as object;
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(control, value);
  control.dispatchEvent(new Event(control instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}

/**
 * Reads like text and is a field as soon as it is used: a quiet fill under the
 * pointer, the border and glow of a field with the focus. Takes the props of the
 * native control, so `{...register('mail')}` works. Escape takes back what was
 * typed since the field got the focus (Ctrl Z brings it back), and only then closes the inspector.
 */
const InlineField = forwardRef<Control, InlineFieldProps>(function InlineField(
  { label, error, hint, changed, mono = false, emptyText, as = 'input', id: givenId, className, onFocus, onKeyDown, ...props },
  ref
) {
  const ownId = useId();
  const id = givenId ?? ownId;
  const control = useRef<Control | null>(null);
  /** What Escape goes back to. */
  const before = useRef('');
  // After a save the field still has the focus, and the saved value is the one to go back to.
  useEffect(() => {
    if (!changed && control.current) before.current = control.current.value;
  }, [changed]);
  const isReadOnly = ('readOnly' in props && props.readOnly) || props.disabled;

  const look = clsx(
    'block w-full rounded-[var(--radius-sm)] border border-transparent bg-transparent px-[calc(0.5rem-1px)] text-[0.875rem] leading-5 text-[var(--color-text-primary)] outline-none max-sm:text-base',
    'transition-[background-color,border-color,box-shadow] duration-[var(--duration-fast)]',
    'placeholder:text-[var(--color-text-tertiary)]',
    mono && 'font-mono text-[0.8125rem]',
    as === 'textarea' ? 'field-sizing-content min-h-8 resize-none py-[0.3125rem] pointer-coarse:min-h-11 pointer-coarse:py-[0.6875rem]' : 'h-8 text-ellipsis pointer-coarse:h-11',
    isReadOnly
      ? 'cursor-default'
      : 'hover:bg-[var(--color-bg-hover)] focus:bg-[var(--color-bg-primary)] focus:shadow-[var(--shadow-focus)]',
    error
      ? 'border-[var(--color-error-500)]'
      : isReadOnly
        ? 'focus-visible:border-[var(--color-border-focus)]'
        : 'focus:border-[var(--color-border-focus)]',
    className
  );

  const shared = {
    id,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? `${id}-error` : undefined,
    onFocus: (e: React.FocusEvent<any>) => {
      control.current = e.currentTarget;
      before.current = e.currentTarget.value;
      onFocus?.(e);
    },
    onKeyDown: (e: KeyboardEvent<any>) => {
      if (e.key === 'Escape' && !isReadOnly && e.currentTarget.value !== before.current) {
        e.preventDefault();
        e.stopPropagation();
        typeInto(e.currentTarget, before.current);
      }
      onKeyDown?.(e);
    },
  };

  return (
    <InlineRow label={label} htmlFor={id} changed={changed} error={error} errorId={`${id}-error`} hint={hint}>
      {as === 'textarea' ? (
        <textarea rows={1} placeholder="—" {...(props as TextareaHTMLAttributes<HTMLTextAreaElement>)} {...shared} className={look} ref={ref as Ref<HTMLTextAreaElement>} />
      ) : as === 'select' ? (
        <span className="group/select relative block">
          <select
            {...(props as SelectHTMLAttributes<HTMLSelectElement>)}
            {...shared}
            ref={ref as Ref<HTMLSelectElement>}
            className={clsx(look, 'appearance-none pe-7')}
          />
          {!isReadOnly && (
            <ChevronsUpDown
              className="pointer-events-none absolute end-2 top-1/2 size-3.5 -translate-y-1/2 text-[var(--color-text-tertiary)] opacity-0 group-focus-within/select:opacity-100 group-hover/select:opacity-100 pointer-coarse:opacity-100"
              aria-hidden="true"
            />
          )}
        </span>
      ) : (
        <span className="relative block">
          <input
            type="text"
            autoComplete="off"
            spellCheck={false}
            placeholder="—"
            {...(props as InputHTMLAttributes<HTMLInputElement>)}
            {...shared}
            className={clsx(
              look,
              emptyText && !props.value && 'peer not-focus:text-transparent',
              // The calendar shows when the field is in use, like every other edge of it.
              'type' in props && props.type === 'date' && 'not-focus:not-hover:[&::-webkit-calendar-picker-indicator]:opacity-0'
            )}
            ref={ref as Ref<HTMLInputElement>}
          />
          {emptyText && !props.value && (
            <span aria-hidden="true" className="pointer-events-none absolute start-2 top-1/2 -translate-y-1/2 text-[0.875rem] peer-focus:hidden max-sm:text-base">
              {emptyText}
            </span>
          )}
        </span>
      )}
    </InlineRow>
  );
});

export default InlineField;
