/**
 * Configuration saved by the setup wizard.
 *
 * It lives in the data directory, next to the SQLite database, so that it
 * survives a container rebuild. The format is JSON because every character of
 * a password round-trips; a dotenv file truncates at `#` and expands `$`.
 */

import fs from 'fs';
import path from 'path';
import { randomBytes } from 'crypto';

/**
 * DATA_DIR env (absolute or relative) is the operator override for
 * hosts where the default `<cwd>/data` isn't writable.
 */
export function resolveDataDir(): string {
  // Without the ignore comments the build traces this run-time path and copies the whole repository into the image.
  return path.resolve(/* turbopackIgnore: true */ process.env.DATA_DIR?.trim() || path.join(/* turbopackIgnore: true */ process.cwd(), 'data'));
}

export function resolveConfigFilePath(): string {
  return path.join(resolveDataDir(), 'ad-manager.config.json');
}

export function readStoredConfig(): Record<string, string> {
  const file = resolveConfigFilePath();
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8'));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw new Error(`Cannot read ${file}: ${err instanceof Error ? err.message : err}`);
  }
}

/** Merge values into the stored configuration. Synchronous, so it can run inside a SQLite transaction. */
export function writeStoredConfig(values: Record<string, string>): void {
  const file = resolveConfigFilePath();
  const content = JSON.stringify({ ...readStoredConfig(), ...values }, null, 2);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  // `mode` applies only to a file that is created, so a leftover must go first.
  fs.rmSync(temporary, { force: true });
  fs.writeFileSync(temporary, content, { encoding: 'utf-8', mode: 0o600 });
  fs.renameSync(temporary, file);
}

/** Fill in stored values at boot. A real environment variable wins; an empty one counts as unset. */
export function applyStoredConfig(): void {
  for (const [key, value] of Object.entries(readStoredConfig())) {
    if (!process.env[key]) process.env[key] = value;
  }
}

/** Names whose value comes from the server environment and would override the new one after a restart. */
export function findPinnedKeys(values: Record<string, string>): string[] {
  const stored = readStoredConfig();
  return Object.keys(values).filter((key) => {
    const current = process.env[key];
    return !!current && current !== stored[key] && current !== values[key];
  });
}

/** Generate and store the session signing key on the first start, so a new install needs no preparation. */
export function ensureAuthSecret(): void {
  if (process.env.NEXTAUTH_SECRET) return;
  const secret = randomBytes(32).toString('hex');
  try {
    writeStoredConfig({ NEXTAUTH_SECRET: secret });
  } catch (err) {
    // Without storage a new key at every start would end all sessions, so leave it to the validator.
    console.error('[SETUP] Could not store a generated NEXTAUTH_SECRET:', err instanceof Error ? err.message : err);
    return;
  }
  process.env.NEXTAUTH_SECRET = secret;
}
