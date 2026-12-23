import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { hasAnyLocalUser } from '../db/sqlite';

// On globalThis because the instrumentation and route bundles hold separate module instances.
const GENERATED_TOKEN = Symbol.for('ad-manager.generated-setup-token');
const shared = globalThis as typeof globalThis & { [GENERATED_TOKEN]?: string };

function matches(provided: string, expected: string): boolean {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(provided), digest(expected));
}

/**
 * Authorization check shared by the setup endpoints.
 *
 * Finishing the wizard always creates a local administrator in the same
 * transaction as the configuration, so an existing one means setup is closed.
 * After that only a SETUP_TOKEN set by the operator allows a reconfiguration.
 */
export function validateSetupToken(providedToken: string | undefined): boolean {
  const provided = providedToken ?? '';
  if (process.env.SETUP_TOKEN) return matches(provided, process.env.SETUP_TOKEN);

  if (process.env.LDAP_URL) return false;
  try {
    if (hasAnyLocalUser()) return false;
  } catch (err) {
    console.error('[SETUP] Could not read the setup state; setup stays closed:', err);
    return false;
  }

  if (process.env.NODE_ENV !== 'production') return true;
  const generated = shared[GENERATED_TOKEN];
  return !!generated && matches(provided, generated);
}

/** At boot in production: create the one-time token for the first setup and print it to the server log. */
export function announceSetupToken(): void {
  if (process.env.NODE_ENV !== 'production' || process.env.SETUP_TOKEN || process.env.LDAP_URL) return;
  if (hasAnyLocalUser()) {
    console.warn('[SETUP] Setup was completed before, but no LDAP configuration is loaded. Set SETUP_TOKEN and restart to run the wizard again.');
    return;
  }
  shared[GENERATED_TOKEN] = randomBytes(24).toString('hex');
  console.warn(`[SETUP] AD Manager is not configured. Open /setup and enter this setup token: ${shared[GENERATED_TOKEN]}`);
}
