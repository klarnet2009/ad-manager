import { NextRequest, NextResponse } from 'next/server';
import { Client } from 'ldapts';
import { validateSetupToken } from '@/lib/utils/setup-token';
import { getCurrentUser } from '@/lib/utils/rbac';
import { AppMetadata } from '@/lib/config/app.config';
import { getSafeErrorMessage } from '@/lib/utils/error-handler';
import { isSameDn } from '@/lib/utils/dn-scope';
import { signInGroups } from '@/lib/services/auth.service';
import { roleGroups } from '@/lib/utils/role-groups';
import { buildLdapUrl, domainToBaseDn, refusePlaintextLdap, setupTokenError, validateRequestSchema } from '../connection';
import { withRequestContext } from '@/lib/utils/request-context';

/** The domain controller answered, but the wizard must not continue with these values. */
class SetupProblem extends Error {}

/**
 * What the operator can do about a failed test. Only a caller with the setup
 * token gets here. A wrong username and a wrong password are not told apart.
 */
function explainFailure(err: { code?: unknown; name?: string; message?: string }, server: string): string {
    const code = String(err?.code ?? '');
    if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
        return `The name ${server} could not be found. Check the spelling, and that the machine or container that runs AD Manager uses the DNS of your domain.`;
    }
    if (code === 'ERR_TLS_CERT_ALTNAME_INVALID') {
        return `The certificate of the domain controller is not issued for ${server}. Enter the full host name that is in the certificate, not an IP address.`;
    }
    if (code === 'CERT_HAS_EXPIRED') {
        return 'The certificate of the domain controller has expired. Renew it on the domain controller.';
    }
    if (/CERT|UNABLE_TO_VERIFY/.test(code)) {
        return 'The certificate of the directory server could not be verified. Add its CA certificate to the server with NODE_EXTRA_CA_CERTS, or turn off certificate verification.';
    }
    if (code === 'ECONNRESET' || /^ERR_SSL|^EPROTO/.test(code)) {
        return `${server} answered, but not with a secure connection. Check that the port is the LDAPS port (636) and that the domain controller has a certificate.`;
    }
    if (/^(ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT)$/.test(code) || /timeout/i.test(String(err?.message))) {
        return `No connection to ${server}. Check the port, and that a firewall lets the machine or container that runs AD Manager reach it.`;
    }
    if (err?.name === 'InvalidCredentialsError') {
        return 'The domain controller refused the bind account. Check the username, the password and the domain name, and that the account is enabled and not locked.';
    }
    return 'The connection failed. The server log holds the reason.';
}

/**
 * Bind, then make sure that the directory is the one the wizard will save. A
 * bind also succeeds with the NetBIOS name or another UPN suffix, but the
 * search base is built from the domain name, so every page would stay empty.
 */
async function testDirectory(client: Client, bindDN: string, password: string, domain: string): Promise<void> {
    await client.bind(bindDN, password);

    const { searchEntries: [root] } = await client.search('', { scope: 'base', attributes: ['defaultNamingContext'] });
    const actualBase = String(root?.defaultNamingContext ?? '');
    if (!actualBase) throw new SetupProblem('This server does not answer like an Active Directory domain controller.');
    if (!isSameDn(actualBase, domainToBaseDn(domain))) {
        const name = actualBase.split(',').map((part) => part.replace(/^DC=/i, '')).join('.');
        throw new SetupProblem(`This domain controller serves the domain ${name}. Enter ${name} as the domain name.`);
    }

    const { searchEntries } = await client.search(actualBase, { scope: 'base', attributes: ['distinguishedName'] });
    if (searchEntries.length === 0) {
        throw new SetupProblem('The bind account can sign in but cannot read the domain. Give it read access.');
    }
}

/**
 * Config snapshot for the settings page. Everybody who is signed in may see the
 * version, for a problem report. The other values reveal the internal directory
 * topology, so they are for administrators only. Without a session the answer
 * is 404, to keep the endpoint unobservable.
 */
export const GET = withRequestContext(async (request: NextRequest) => {
    const user = await getCurrentUser(request);
    if (!user) {
        return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }
    return NextResponse.json({
        appName: process.env.NEXT_PUBLIC_APP_NAME || 'AD Manager',
        version: process.env.NEXT_PUBLIC_APP_VERSION || AppMetadata.version,
        buildDate: process.env.NEXT_PUBLIC_BUILD_DATE || null,
        ...(user.role === 'admin' && {
            ldapUrl: process.env.LDAP_URL || null,
            ldapBaseDN: process.env.LDAP_BASE_DN || null,
            ldapBindDN: process.env.LDAP_BIND_DN || null,
            setupTokenConfigured: Boolean(process.env.SETUP_TOKEN),
            roleGroups: roleGroups(),
        }),
    });
});

/**
 * This makes the server bind to an address that the caller chooses, so it is
 * gated by the same setup-token check as setup/route.ts (see
 * validateSetupToken), against SSRF and credential probing.
 * Raw errors stay in the server log; see explainFailure.
 *
 * CSRF exempt: initial setup validation runs before any session/CSRF token exists.
 */
export const POST = withRequestContext(async (request: NextRequest) => {
    try {
        const rawBody = await request.json();

        let parsed;
        try {
            parsed = validateRequestSchema.parse(rawBody);
        } catch (err: any) {
            return NextResponse.json(
                { error: err?.issues?.[0]?.message || 'Invalid validation request' },
                { status: 400 }
            );
        }

        const { domain, server, username, password, useSSL, verifyCertificate, setupToken } = parsed;

        // Re-use the setup token gate so post-setup callers can't hit this
        // endpoint anonymously.
        if (!validateSetupToken(setupToken)) {
            console.warn('[SECURITY] Unauthorized setup validate attempt blocked');
            return setupTokenError();
        }

        const plaintextError = refusePlaintextLdap(useSSL);
        if (plaintextError) return plaintextError;

        const bindDN = `${username}@${domain}`;

        const client = new Client({
            url: buildLdapUrl(server, useSSL),
            tlsOptions: { rejectUnauthorized: verifyCertificate },
            timeout: 5000,
            connectTimeout: 5000,
        });

        try {
            await testDirectory(client, bindDN, password, domain);
            await client.unbind();
            return NextResponse.json({ success: true, message: 'Connection successful', signInGroups: signInGroups() });
        } catch (err: any) {
            try { await client.unbind(); } catch { }
            console.error('[SETUP-VALIDATE] Connection test failed:', err?.message || err);
            return NextResponse.json(
                { error: err instanceof SetupProblem ? err.message : explainFailure(err, server) },
                { status: 400 }
            );
        }

    } catch (error: any) {
        console.error('Validation error:', error);
        return NextResponse.json(
            { error: getSafeErrorMessage(error, 'Setup validate') },
            { status: 500 }
        );
    }
});
