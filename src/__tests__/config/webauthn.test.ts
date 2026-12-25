import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

function request(headers: Record<string, string> = {}) {
  const values = new Headers(headers);
  return { headers: { get: (name: string) => values.get(name) } };
}

describe('WebAuthn proxy configuration', () => {
  it('uses the configured public URL instead of an internal request URL', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXTAUTH_URL', 'https://ad.example.com');
    delete process.env.ALLOWED_HOSTS;
    const { getExpectedOrigin, getRpId } = await import('@/lib/config/webauthn');

    expect(getRpId(request(), 'http://ad-manager:3100/api/auth/webauthn/authenticate/options'))
      .toBe('ad.example.com');
    expect(getExpectedOrigin(request(), 'http://ad-manager:3100/api/auth/webauthn/authenticate/options'))
      .toBe('https://ad.example.com');
  });

  it('accepts localhost when the operator set it, but not an address of the container', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXTAUTH_URL', 'http://localhost:3192');
    const { getExpectedOrigin, getRpId } = await import('@/lib/config/webauthn');
    // In the image the request URL holds the address that the server listens on.
    expect(getRpId(request(), 'http://0.0.0.0:3100/options')).toBe('localhost');
    expect(getExpectedOrigin(request(), 'http://0.0.0.0:3100/options')).toBe('http://localhost:3192');
  });

  it('normalizes an allowed forwarded host with a port', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXTAUTH_URL', 'https://ad.example.com');
    vi.stubEnv('ALLOWED_HOSTS', 'ad.example.com');
    const { getExpectedOrigin, getRpId } = await import('@/lib/config/webauthn');
    const proxied = request({
      'x-forwarded-host': 'ad.example.com:443',
      'x-forwarded-proto': 'https',
    });

    expect(getRpId(proxied, 'http://ad-manager:3100/options')).toBe('ad.example.com');
    expect(getExpectedOrigin(proxied, 'http://ad-manager:3100/options')).toBe('https://ad.example.com');
  });

  it('rejects an untrusted forwarded host', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXTAUTH_URL', 'https://ad.example.com');
    vi.stubEnv('ALLOWED_HOSTS', 'ad.example.com');
    const { getExpectedOrigin, getRpId } = await import('@/lib/config/webauthn');
    const spoofed = request({
      'x-forwarded-host': 'attacker.example',
      'x-forwarded-proto': 'https',
    });

    expect(getRpId(spoofed, 'http://ad-manager:3100/options')).toBe('ad.example.com');
    expect(getExpectedOrigin(spoofed, 'http://ad-manager:3100/options')).toBe('https://ad.example.com');
  });
});
