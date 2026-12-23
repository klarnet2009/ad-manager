'use client';

import { Search, X } from 'lucide-react';
import Input from './Input';

export interface SearchFieldProps {
  value: string;
  onChange: (value: string) => void;
  /** Accessible name; also the placeholder unless one is given. */
  label: string;
  placeholder?: string;
  id?: string;
  className?: string;
}

/** The search field above a list. Escape and the cross both clear it. */
export default function SearchField({ value, onChange, label, placeholder = label, id, className }: SearchFieldProps) {
  return (
    <Input
      id={id}
      placeholder={placeholder}
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onChange('');
      }}
      leftIcon={<Search className="h-4 w-4" />}
      rightIcon={
        value ? (
          <button
            type="button"
            onClick={() => onChange('')}
            aria-label="Clear search"
            className="pointer-events-auto inline-flex items-center justify-center text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] pointer-coarse:-me-3"
          >
            <X className="h-4 w-4" />
          </button>
        ) : undefined
      }
      containerClassName={className}
    />
  );
}
