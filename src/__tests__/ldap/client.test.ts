import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InvalidCredentialsError } from 'ldapts';

const connection = vi.hoisted(() => ({ bind: vi.fn(), unbind: vi.fn() }));
vi.mock('ldapts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('ldapts')>()),
  Client: class {
    bind = connection.bind;
    unbind = connection.unbind;
  },
}));

import { verifyCredentials } from '@/lib/ldap/client';

const check = () => verifyCredentials('CN=Alice,DC=example,DC=com', 'secret');

beforeEach(() => {
  connection.bind.mockReset().mockResolvedValue(undefined);
  connection.unbind.mockReset().mockResolvedValue(undefined);
  vi.stubEnv('LDAP_URL', 'ldaps://dc1.example.com:636');
  vi.stubEnv('LDAP_BIND_DN', 'svc@example.com');
  vi.stubEnv('LDAP_BIND_PASSWORD', 'bind-value');
  for (const method of ['log', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
});

describe('verifyCredentials', () => {
  it('accepts a good password, also when the connection breaks while it is closed', async () => {
    connection.unbind.mockRejectedValue(new Error('socket closed'));
    await expect(check()).resolves.toBe(true);
  });

  it('returns false only when the directory refuses the password', async () => {
    connection.bind.mockRejectedValue(new InvalidCredentialsError());
    await expect(check()).resolves.toBe(false);
  });

  it('throws when the directory cannot answer', async () => {
    const outage = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
    connection.bind.mockRejectedValue(outage);
    await expect(check()).rejects.toBe(outage);
    expect(connection.unbind).toHaveBeenCalled();
  });
});
