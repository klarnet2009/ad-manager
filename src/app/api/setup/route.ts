import { NextResponse } from 'next/server';
import { getSafeErrorMessage } from '@/lib/utils/error-handler';
import { validateSetupToken } from '@/lib/utils/setup-token';
import { findPinnedKeys, writeStoredConfig } from '@/lib/utils/env-writer';
import { validateEnvironment } from '@/lib/config/env-validator';
import { createLocalAdmin } from '@/lib/services/local-user.service';
import { buildLdapUrl, domainToBaseDn, refusePlaintextLdap, setupRequestSchema, setupTokenError } from './connection';
import { withRequestContext } from '@/lib/utils/request-context';

// Hashing the password is asynchronous, so a second request could pass the token check in the meantime.
let setupInProgress = false;

/**
 * Finish the setup wizard: save the configuration and the local administrator
 * together, then apply the configuration to the running process.
 */
// CSRF exempt: initial setup runs before any session/CSRF token exists.
export const POST = withRequestContext(async (request: Request) => {
  try {
    // Strict whitelist parse — rejects unexpected keys (e.g.
    // attempts to override NEXTAUTH_SECRET).
    const parsed = setupRequestSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid setup request' },
        { status: 400 }
      );
    }

    const {
      domain, server, username, password, useSSL, verifyCertificate, publicUrl,
      setupToken, enableDemoMode, localAdminUsername, localAdminPassword,
    } = parsed.data;

    // Prevent enabling demo mode in production
    if (enableDemoMode && process.env.NODE_ENV === 'production') {
      return NextResponse.json(
        { error: 'Demo mode cannot be enabled in production' },
        { status: 400 }
      );
    }

    // Security check: Validate setup token
    if (!validateSetupToken(setupToken)) {
      console.warn('[SECURITY] Unauthorized setup attempt blocked');
      return setupTokenError();
    }

    const plaintextError = refusePlaintextLdap(useSSL);
    if (plaintextError) return plaintextError;

    // Auto-generate DNs
    const baseDN = domainToBaseDn(domain);
    const values: Record<string, string> = {
      LDAP_URL: buildLdapUrl(server, useSSL),
      LDAP_BASE_DN: baseDN,
      // Bind as UPN (username@domain), which is standard and easier
      LDAP_BIND_DN: `${username}@${domain}`,
      LDAP_BIND_PASSWORD: password,
      LDAP_SEARCH_BASE: baseDN,
      LDAP_REJECT_UNAUTHORIZED: String(verifyCertificate),
    };

    const pinned = findPinnedKeys(values);
    if (pinned.length > 0) {
      return NextResponse.json(
        {
          error: `These settings come from the server environment or .env.local and would override the wizard after a restart: ${pinned.join(', ')}. ` +
            'Change them there, or remove them and restart.',
        },
        { status: 409 }
      );
    }
    if (publicUrl && findPinnedKeys({ NEXTAUTH_URL: publicUrl }).length === 0) {
      values.NEXTAUTH_URL = publicUrl;
    }

    // A configuration that the boot check refuses would stop the next start.
    const { errors } = validateEnvironment({ ...process.env, ...values });
    if (errors.length > 0 && process.env.NODE_ENV === 'production') {
      return NextResponse.json({ error: errors.join('; ') }, { status: 400 });
    }

    if (setupInProgress) {
      return NextResponse.json({ error: 'Setup is already in progress' }, { status: 409 });
    }
    setupInProgress = true;
    try {
      const restartRequired = !!process.env.LDAP_URL;
      await createLocalAdmin(localAdminUsername, localAdminPassword, () => writeStoredConfig(values));
      Object.assign(process.env, values);

      console.log('[SETUP] Configuration saved successfully');
      return NextResponse.json({
        success: true,
        message: 'Configuration saved successfully',
        // The open LDAP connections still use the previous settings.
        restartRequired,
      });
    } catch (err) {
      console.error('[SETUP] Failed to save the setup:', err instanceof Error ? err.message : err);
      return NextResponse.json(
        { error: 'Unable to save the configuration and the local administrator account. Check that the data directory is writable, then try again.' },
        { status: 500 }
      );
    } finally {
      setupInProgress = false;
    }
  } catch (error) {
    console.error('Setup error:', error);
    return NextResponse.json(
      { error: getSafeErrorMessage(error, 'Setup') },
      { status: 500 }
    );
  }
});
