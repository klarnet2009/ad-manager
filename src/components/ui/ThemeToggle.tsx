'use client';

import { useTheme } from './ThemeContext';
import { Sun, Moon, Monitor } from 'lucide-react';
import { clsx } from 'clsx';

export default function ThemeToggle() {
  const { theme, setTheme } = useTheme();

  const themes: { value: 'light' | 'dark' | 'system'; icon: React.ElementType; label: string }[] = [
    { value: 'light', icon: Sun, label: 'Light' },
    { value: 'dark', icon: Moon, label: 'Dark' },
    { value: 'system', icon: Monitor, label: 'System' },
  ];

  return (
    <div
      className="inline-flex items-center rounded-lg bg-[var(--color-bg-tertiary)] p-1"
      role="radiogroup"
      aria-label="Theme selection"
    >
      {themes.map(({ value, icon: Icon, label }) => (
        <button
          key={value}
          onClick={() => setTheme(value)}
          className={clsx(
            'flex items-center justify-center rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
            'min-w-[44px] min-h-[36px]',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)] focus-visible:ring-offset-2',
            theme === value
              ? 'bg-[var(--color-bg-primary)] text-[var(--color-text-primary)] shadow-sm'
              : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
          )}
          role="radio"
          aria-checked={theme === value}
          aria-label={label}
          title={label}
        >
          <Icon className="h-4 w-4" />
          <span className="sr-only">{label}</span>
        </button>
      ))}
    </div>
  );
}
