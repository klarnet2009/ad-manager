'use client';

import { SegmentedControl } from '@/components/ui';
import { useTheme, type Theme } from '@/components/ui/ThemeContext';
import { SettingsSection } from './SettingsSection';

const THEMES: { value: Theme; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
];

export default function AppearanceSection() {
  const { theme, setTheme } = useTheme();
  return (
    <SettingsSection title="Appearance" description="For you, in this browser.">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-y border-[var(--color-border-primary)] py-3">
        <div>
          <p className="text-sm font-medium text-[var(--color-text-primary)]">Theme</p>
          <p className="text-xs text-[var(--color-text-secondary)]">System follows the setting of Windows.</p>
        </div>
        <SegmentedControl aria-label="Theme" options={THEMES} value={theme} onValueChange={setTheme} />
      </div>
    </SettingsSection>
  );
}
