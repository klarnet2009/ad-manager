/**
 * Retention settings in days. Deleting cannot be undone, so only a whole number
 * of 1 or more counts. 0 is not "for ever": the start check refuses it.
 */
const DEFAULT_DAYS = { AUDIT_LOG_RETENTION_DAYS: 90, DIAGNOSTICS_RETENTION_DAYS: 14 };

export type RetentionSetting = keyof typeof DEFAULT_DAYS;
export const RETENTION_SETTINGS = Object.keys(DEFAULT_DAYS) as RetentionSetting[];

const isRetentionDays = (days: number) => Number.isSafeInteger(days) && days >= 1 && days <= 36_500;

/** The days of a setting: the default when it is not set, null when its value is not usable. */
export function parseRetentionDays(name: RetentionSetting, env: NodeJS.ProcessEnv = process.env): number | null {
  const value = env[name]?.trim();
  if (!value) return DEFAULT_DAYS[name];
  return /^\d+$/.test(value) && isRetentionDays(Number(value)) ? Number(value) : null;
}

/** For use while running. A value that the start check only warned about counts as the default. */
export function retentionDays(name: RetentionSetting): number {
  return parseRetentionDays(name) ?? DEFAULT_DAYS[name];
}

/** The last check before rows are deleted. */
export function assertRetentionDays(days: number): void {
  if (!isRetentionDays(days)) throw new RangeError(`Refusing to delete old rows: ${days} is not a number of days of 1 or more`);
}
