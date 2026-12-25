/**
 * Environment Variable Validator
 * Ensures required secrets are properly configured before app starts
 */

import { parseAllowlist, isValidCidr, trustedProxyHops } from '../utils/ip-allowlist';
import { parseDn } from '../utils/dn-scope';
import { RETENTION_SETTINGS, parseRetentionDays } from './retention';
import { parseSessionMaxAge } from './session-age';
import { WELL_KNOWN_GROUP_RIDS, isSid, parseGroupSetting } from '../utils/group-setting';

interface ValidationResult {
    isValid: boolean;
    errors: string[];
    warnings: string[];
}

const PLACEHOLDER_VALUES = [
    'your-password',
    'change-me',
    // The docker-compose default that must be overridden. Listed before the
    // substring `change-me` check so the longer string is also matched.
    'change-me-in-production',
    'development-secret-key-change-me',
    'generate-a-secure-secret-here',
    'dev-secret-key-do-not-use-in-production',
];

/**
 * Check if a value looks like a placeholder
 */
function isPlaceholder(value: string): boolean {
    const lowerValue = value.toLowerCase();
    return PLACEHOLDER_VALUES.some(placeholder =>
        lowerValue.includes(placeholder.toLowerCase())
    );
}

/**
 * Validate environment variables at startup
 */
export function validateEnvironment(env: NodeJS.ProcessEnv = process.env): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];
    const isProduction = env.NODE_ENV === 'production';

    // Check NEXTAUTH_SECRET
    const authSecret = env.NEXTAUTH_SECRET;
    if (!authSecret) {
        if (isProduction) {
            errors.push('NEXTAUTH_SECRET is required in production');
        } else {
            warnings.push('NEXTAUTH_SECRET is not set - using insecure default');
        }
    } else if (authSecret.length < 32) {
        if (isProduction) {
            errors.push('NEXTAUTH_SECRET must be at least 32 characters in production');
        } else {
            warnings.push('NEXTAUTH_SECRET should be at least 32 characters');
        }
    } else if (isPlaceholder(authSecret)) {
        if (isProduction) {
            errors.push('NEXTAUTH_SECRET contains placeholder value - please set a real secret');
        }
    }

    // The setup routes do not count wrong tokens, so the token itself must resist guessing.
    if (isProduction && process.env.SETUP_TOKEN && process.env.SETUP_TOKEN.length < 16) {
        errors.push('SETUP_TOKEN must be at least 16 characters in production');
    }

    // Check LDAP configuration if LDAP_URL is set
    if (env.LDAP_URL) {
        const ldapPassword = env.LDAP_BIND_PASSWORD;
        if (!ldapPassword) {
            errors.push('LDAP_BIND_PASSWORD is required when LDAP_URL is configured');
        } else if (isPlaceholder(ldapPassword) && isProduction) {
            errors.push('LDAP_BIND_PASSWORD contains placeholder value');
        }

        if (!env.LDAP_BIND_DN) {
            errors.push('LDAP_BIND_DN is required when LDAP_URL is configured');
        }

        if (!env.LDAP_BASE_DN) {
            errors.push('LDAP_BASE_DN is required when LDAP_URL is configured');
        }

        if (!env.LDAP_SEARCH_BASE) {
            errors.push('LDAP_SEARCH_BASE is required when LDAP_URL is configured');
        }

        // ldap:// sends the bind password in the clear. StartTLS is not supported.
        if (isProduction && !env.LDAP_URL.toLowerCase().startsWith('ldaps://')) {
            errors.push('LDAP_URL must start with ldaps:// in production — plaintext ldap:// is refused');
        }
    }

    // In production a forwarded host is trusted only when ALLOWED_HOSTS lists
    // it; otherwise the passkey (WebAuthn RP ID) domain comes from NEXTAUTH_URL.
    if (isProduction && env.LDAP_URL && !env.ALLOWED_HOSTS?.trim() && !env.NEXTAUTH_URL) {
        warnings.push('Neither NEXTAUTH_URL nor ALLOWED_HOSTS is set — passkeys will not work behind a reverse proxy. Set NEXTAUTH_URL to the public address.');
    }

    // Without this setting every client behind a proxy shares the proxy address.
    if (isProduction && trustedProxyHops() === 0 && env.TRUSTED_PROXY_HOPS !== '0') {
        warnings.push(
            'TRUSTED_PROXY_HOPS is not set to a number from 0 to 10 — X-Forwarded-For is ignored. Behind a reverse proxy, set it to the number ' +
            'of proxies (usually 1); otherwise all users share one sign-in limit, and IP_ALLOWLIST sees only the proxy address.'
        );
    }

    // The default names of OPERATOR_GROUPS are plain names too, so only a set value counts.
    for (const setting of ['ADMIN_GROUPS', 'OPERATOR_GROUPS', 'ALLOWED_LOGIN_GROUPS']) {
        const names = parseGroupSetting(env[setting], '')
            .filter((group) => !parseDn(group) && !isSid(group) && !WELL_KNOWN_GROUP_RIDS[group.toLowerCase()]);
        for (const name of names) {
            warnings.push(
                `${setting} names the group "${name}" by plain name. It is ignored as soon as a second group in the domain ` +
                'has that name. Use its SID or full DN.'
            );
        }
    }

    for (const setting of RETENTION_SETTINGS) {
        if (parseRetentionDays(setting, env) === null) {
            const problem = `${setting} must be a whole number of days, 1 or more; ${JSON.stringify(env[setting])} is not. To keep rows for a long time, use a large number`;
            if (isProduction) errors.push(problem);
            else warnings.push(`${problem}. The default is used.`);
        }
    }

    if (parseSessionMaxAge(env) === null) {
        const problem = `SESSION_MAX_AGE must be a whole number of milliseconds, 60000 (one minute) or more; ${JSON.stringify(env.SESSION_MAX_AGE)} is not`;
        if (isProduction) errors.push(problem);
        else warnings.push(`${problem}. The default is used.`);
    }

    // LDAP Debug mode
    if (env.LDAP_DEBUG === '1' || env.LDAP_DEBUG === 'true') {
        console.log('🔍 [ENV] LDAP_DEBUG is enabled — verbose connection logging active');
    }

    // Check TLS settings
    if (env.NODE_TLS_REJECT_UNAUTHORIZED === '0' && isProduction) {
        errors.push('NODE_TLS_REJECT_UNAUTHORIZED=0 is not allowed in production');
    }

    // Check if demo mode is explicitly enabled in production
    if (env.ENABLE_DEMO_MODE === 'true' && isProduction) {
        errors.push('ENABLE_DEMO_MODE=true is not allowed in production');
    }

    // LDAP TLS verification.
    // Many AD deployments use self-signed / internal-CA certificates that Node
    // can't validate, so this app supports `LDAP_REJECT_UNAUTHORIZED=false`.
    //
    // Outside strict mode this is a loud warning on every boot, not a refusal,
    // because a self-signed AD certificate on an internal network is common.
    // `LDAP_REQUIRE_VALID_CERT=true` is an extra-strict setting
    // that forbids the relaxed mode entirely.
    if (env.LDAP_REJECT_UNAUTHORIZED === 'false' && isProduction) {
        if (env.LDAP_REQUIRE_VALID_CERT === 'true') {
            errors.push('LDAP_REJECT_UNAUTHORIZED=false is forbidden because LDAP_REQUIRE_VALID_CERT=true');
        } else {
            warnings.push(
                'LDAP_REJECT_UNAUTHORIZED=false in production — LDAP credentials transit an UNVERIFIED TLS channel. ' +
                'Safe only on an internal network with a known/self-signed AD certificate. Fix the cert (or set ' +
                'NODE_EXTRA_CA_CERTS to a pinned CA bundle) to remove this warning.'
            );
        }
    }

    // IP allowlist sanity-check. A typo here silently locks people out (or
    // silently lets everyone in), so validate every entry at boot. An invalid
    // entry is a warning, not a hard error — the middleware treats an
    // unparseable entry as "matches nothing", so a bad entry fails closed.
    if (env.IP_ALLOWLIST && env.IP_ALLOWLIST.trim() !== '') {
        const entries: string[] = parseAllowlist(env.IP_ALLOWLIST);
        const bad = entries.filter((e) => !isValidCidr(e));
        if (bad.length > 0) {
            warnings.push(
                `IP_ALLOWLIST has ${bad.length} malformed entry/entries: ${bad.join(', ')} — ` +
                'each must be an IP or CIDR (e.g. "192.168.10.0/24", "10.0.0.0/8", "::1"). ' +
                'Malformed entries match nothing, so they will not grant access.'
            );
        } else {
            console.log(`🔒 [ENV] IP allowlist active — ${entries.length} range(s): ${entries.join(', ')}`);
        }
    }

    return {
        isValid: errors.length === 0,
        errors,
        warnings,
    };
}

/**
 * Run validation and log results
 * Call this at app startup
 */
export function runEnvValidation(): void {
    const result = validateEnvironment();

    // Log warnings
    result.warnings.forEach(warning => {
        console.warn(`⚠️  [ENV] ${warning}`);
    });

    // Log errors
    result.errors.forEach(error => {
        console.error(`❌ [ENV] ${error}`);
    });

    // In production, fail if there are errors. Throw so Next.js can log the
    // failure cleanly before the process dies (do not call process.exit here).
    if (!result.isValid && process.env.NODE_ENV === 'production') {
        console.error('\n❌ Environment validation failed. Fix the above errors before starting in production.\n');
        throw new Error(
            `Environment validation failed: ${result.errors.join('; ')}`
        );
    }

    if (result.isValid && result.warnings.length === 0) {
        console.log('✅ [ENV] Environment validation passed');
    }
}
