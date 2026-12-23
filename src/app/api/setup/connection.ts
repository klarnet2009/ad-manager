/** Parts shared by the wizard's connection test and its final step. */

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { setupBodySchema, setupValidateBodySchema } from '@/lib/utils/input-validator';

const certificateChoice = { verifyCertificate: z.boolean().default(true) };

export const validateRequestSchema = setupValidateBodySchema.extend(certificateChoice);

export const setupRequestSchema = setupBodySchema.extend({
  ...certificateChoice,
  // The address the operator uses; passkeys are bound to it.
  publicUrl: z.string().max(2048)
    .refine((value) => /^https?:\/\//i.test(value) && URL.canParse(value), 'Invalid public address')
    .transform((value) => new URL(value).origin)
    .optional(),
});

export function domainToBaseDn(domain: string): string {
  return domain.split('.').map((part) => `DC=${part}`).join(',');
}

export function buildLdapUrl(server: string, useSSL: boolean): string {
  const protocol = useSSL ? 'ldaps' : 'ldap';
  // If the server already includes a port, don't add the default
  return server.includes(':') ? `${protocol}://${server}` : `${protocol}://${server}:${useSSL ? 636 : 389}`;
}

/** The app does not start in production with ldap://, and even one test bind would send the password in clear text. */
export function refusePlaintextLdap(useSSL: boolean): NextResponse | null {
  if (useSSL || process.env.NODE_ENV !== 'production') return null;
  return NextResponse.json({ error: 'LDAPS is required in production. Turn on "Use secure connection (LDAPS)".' }, { status: 400 });
}

export function setupTokenError(): NextResponse {
  return NextResponse.json(
    {
      error: 'Invalid or missing setup token. For the first setup in production it is printed in the server log. ' +
        'To change a finished setup, set SETUP_TOKEN in the server environment and restart.',
    },
    { status: 401 },
  );
}
