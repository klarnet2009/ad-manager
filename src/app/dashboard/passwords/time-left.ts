const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export type Urgency = 'expired' | 'today' | 'soon' | 'later';

/** The headings of the list while it is sorted by time. */
export const URGENCY_LABEL: Record<Urgency, string> = {
  expired: 'Expired',
  today: 'Next 24 hours',
  soon: 'Next 7 days',
  later: 'Later',
};

const count = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;

/** How long a password still works, or since when it does not. Rounded down, so nobody is promised time that is not there. */
export function timeLeft(expiresAt: string | null, now = Date.now()): { text: string; urgency: Urgency } | null {
  if (!expiresAt) return null;
  const left = Date.parse(expiresAt) - now;
  const size = Math.abs(left);
  const text = size < HOUR ? 'under an hour' : size < DAY ? count(Math.floor(size / HOUR), 'hour') : count(Math.floor(size / DAY), 'day');
  if (left <= 0) return { text: `${text} ago`, urgency: 'expired' };
  return { text, urgency: left < DAY ? 'today' : left < 7 * DAY ? 'soon' : 'later' };
}
