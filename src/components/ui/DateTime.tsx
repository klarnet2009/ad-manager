import { formatDateTime, formatRecent, parseAdTime } from '@/lib/utils/ad-time';

/** Relative for the last 24 hours, exact after that; the exact time is always in the title. */
export default function DateTime({ value, empty = '—' }: { value?: string | Date | null; empty?: string }) {
  const date = parseAdTime(value);
  if (!date) return <>{empty}</>;
  return (
    <time dateTime={date.toISOString()} title={formatDateTime(date, empty, true)} className="tabular-nums">
      {formatRecent(date)}
    </time>
  );
}
