'use client';

import { useId } from 'react';
import { Plus, Star, X } from 'lucide-react';
import { IconButton, Tooltip } from '@/components/ui';
import { addAlias, addressOf, aliasError, aliasType, isMailAlias, isPrimary, makePrimary, removeAlias, type AliasChange } from './aliases';

interface AliasListProps {
  aliases: string[];
  onChange: (change: AliasChange) => void;
  /** The text of the field that adds one. The caller keeps it, so that it is saved even when nobody pressed Enter. */
  text: string;
  onTextChange: (text: string) => void;
  error?: string;
  readOnly: boolean;
}

const QUIET = 'opacity-0 group-hover/alias:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100';

/** The proxy addresses of a mailbox, as the value of an inspector row. */
export default function AliasList({ aliases, onChange, text, onTextChange, error, readOnly }: AliasListProps) {
  const errorId = useId();
  const add = () => {
    const address = text.trim();
    // A bad address stays in the field, where the error is shown.
    if (!address || aliasError(aliases, address)) return;
    onChange(addAlias(aliases, address));
    onTextChange('');
  };

  if (readOnly && aliases.length === 0) {
    return <span className="px-2 text-base sm:text-[0.875rem] text-[var(--color-text-tertiary)]">—</span>;
  }
  return (
    <div>
      <ul>
        {aliases.map((entry) => {
          const address = addressOf(entry);
          return (
            <li key={entry} className="group/alias flex min-h-8 items-center gap-0.5 ps-2 text-base sm:text-[0.875rem] pointer-coarse:min-h-11">
              {/* On a phone the buttons leave little room, and an address that is cut cannot be checked. */}
              <span className="min-w-0 max-sm:py-1 max-sm:leading-5 max-sm:break-all sm:truncate" title={entry}>{address}</span>
              {isPrimary(entry) && <span className="ms-1.5 shrink-0 text-xs text-[var(--color-text-tertiary)]">Primary</span>}
              {!isMailAlias(entry) && <span className="ms-1.5 shrink-0 text-xs text-[var(--color-text-tertiary)]">{aliasType(entry)}</span>}
              {!readOnly && (
                <span className="ms-auto flex shrink-0 items-center">
                  {isMailAlias(entry) && !isPrimary(entry) && (
                    <Tooltip content="Make primary">
                      <IconButton variant="ghost" size="xs" className={QUIET} icon={<Star aria-hidden="true" />} aria-label={`Make ${address} the primary address`} onClick={() => onChange(makePrimary(aliases, entry))} />
                    </Tooltip>
                  )}
                  <Tooltip content="Remove">
                    <IconButton variant="ghost" size="xs" className={QUIET} icon={<X aria-hidden="true" />} aria-label={`Remove ${address}`} onClick={() => onChange(removeAlias(aliases, entry))} />
                  </Tooltip>
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {!readOnly && (
        <div className="relative">
          <input
            type="text"
            inputMode="email"
            aria-label="Add an alias"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            placeholder="Add an alias"
            autoComplete="off"
            spellCheck={false}
            value={text}
            onChange={(e) => onTextChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
                e.preventDefault();
                add();
              } else if (e.key === 'Escape' && text) {
                e.preventDefault();
                onTextChange('');
              }
            }}
            className={`block h-8 w-full rounded-[var(--radius-sm)] border bg-transparent px-[calc(0.5rem-1px)] pe-8 text-[0.875rem] outline-none placeholder:text-[var(--color-text-tertiary)] hover:bg-[var(--color-bg-hover)] focus:border-[var(--color-border-focus)] focus:bg-transparent focus:shadow-[var(--shadow-focus)] max-sm:text-base pointer-coarse:h-11 ${error ? 'border-[var(--color-error-500)]' : 'border-transparent'}`}
          />
          {text.trim() && (
            <IconButton variant="ghost" size="xs" className="absolute end-1 top-1 pointer-coarse:end-0 pointer-coarse:top-0" icon={<Plus aria-hidden="true" />} aria-label="Add alias" onClick={add} />
          )}
        </div>
      )}
      {error && <p id={errorId} className="px-2 pt-1 text-xs text-[var(--color-tint-error-text)]">{error}</p>}
    </div>
  );
}
