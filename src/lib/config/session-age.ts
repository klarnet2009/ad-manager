/** Session length in milliseconds. A session can last 8 hours at most, however it is set. */
const DEFAULT_MS = 60 * 60 * 1000;
const SHORTEST_MS = 60 * 1000;
const LONGEST_MS = 8 * 60 * 60 * 1000;

/** SESSION_MAX_AGE: the default when it is not set, null when its value is not usable. */
export function parseSessionMaxAge(env: NodeJS.ProcessEnv = process.env): number | null {
  const value = env.SESSION_MAX_AGE?.trim();
  if (!value) return DEFAULT_MS;
  return /^\d+$/.test(value) && Number(value) >= SHORTEST_MS ? Math.min(Number(value), LONGEST_MS) : null;
}

/** For use while running. A value that the start check only warned about counts as the default. */
export const sessionMaxAge = (): number => parseSessionMaxAge() ?? DEFAULT_MS;
