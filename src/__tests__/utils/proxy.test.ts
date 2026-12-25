// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { proxy } from '@/proxy';
import { isValidCidr, peerAddressHeader } from '@/lib/utils/ip-allowlist';
import { redact } from '@/lib/utils/redact';
import { getClientIP } from '@/lib/utils/request';
import { withRateLimit } from '@/lib/utils/api-protection';
import { getRequestId } from '@/lib/utils/request-context';

function request(path: string, headers: Record<string, string> = {}, peer = '10.0.0.7', method = 'GET'): NextRequest {
  return new NextRequest(`https://ad.example.com${path}`, { method, headers: { ...headers, [peerAddressHeader()]: peer } });
}

beforeEach(() => {
  vi.stubEnv('LDAP_URL', 'ldaps://dc1.example.com:636');
  vi.stubEnv('IP_ALLOWLIST', '');
  vi.stubEnv('TRUSTED_PROXY_HOPS', '');
  for (const method of ['log', 'warn'] as const) vi.spyOn(console, method).mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('client address', () => {
  const forged = { 'x-forwarded-for': '127.0.0.1', 'x-real-ip': '127.0.0.1' };

  it.each(['', '0', 'yes'])('ignores forwarded headers when TRUSTED_PROXY_HOPS is "%s"', (hops) => {
    vi.stubEnv('TRUSTED_PROXY_HOPS', hops);
    expect(getClientIP(request('/', forged))).toBe('10.0.0.7');
  });

  it('takes the entry that the trusted proxy added', () => {
    const chain = { 'x-forwarded-for': '127.0.0.1, 203.0.113.9, 10.0.0.2' };
    vi.stubEnv('TRUSTED_PROXY_HOPS', '1');
    expect(getClientIP(request('/', chain))).toBe('10.0.0.2');
    vi.stubEnv('TRUSTED_PROXY_HOPS', '2');
    expect(getClientIP(request('/', chain))).toBe('203.0.113.9');
  });

  it('uses the peer when the list is shorter than the number of proxies', () => {
    vi.stubEnv('TRUSTED_PROXY_HOPS', '2');
    expect(getClientIP(request('/', forged))).toBe('10.0.0.7');
  });

  it('shortens an IPv4 address on an IPv6 socket', () => {
    expect(getClientIP(request('/', {}, '::ffff:192.0.2.4'))).toBe('192.0.2.4');
  });
});

describe('IP allowlist', () => {
  it('does not let a forged loopback address in', () => {
    vi.stubEnv('IP_ALLOWLIST', '192.168.10.0/24');
    const headers = { 'x-forwarded-for': '127.0.0.1', 'x-real-ip': '192.168.10.5' };
    expect(proxy(request('/login', headers)).status).toBe(403);
    vi.stubEnv('TRUSTED_PROXY_HOPS', '1');
    expect(proxy(request('/login', { 'x-forwarded-for': '127.0.0.1' })).status).toBe(403);
    expect(proxy(request('/login', { 'x-forwarded-for': '127.0.0.1, 192.168.10.5' })).status).toBe(200);
    expect(proxy(request('/api/health')).status).toBe(200);
  });

  it('matches nothing with an entry that has no proper prefix', () => {
    for (const entry of ['192.168.10.0/', '10.0.0.0/0x8']) {
      expect(isValidCidr(entry)).toBe(false);
      vi.stubEnv('IP_ALLOWLIST', entry);
      expect(proxy(request('/login', {}, '10.0.0.7')).status).toBe(403);
    }
    expect(isValidCidr('10.0.0.0/8')).toBe(true);
    expect(isValidCidr('::/0')).toBe(true);
    vi.stubEnv('IP_ALLOWLIST', '10.0.0.0/8');
    expect(proxy(request('/login', {}, '10.0.0.7')).status).toBe(200);
  });
});

describe('requests from another site', () => {
  const send = (path: string, site?: string, method = 'POST') =>
    proxy(request(path, site ? { 'sec-fetch-site': site } : {}, undefined, method));
  const paths = [
    '/api/auth/login', '/api/auth/logout', '/api/auth/webauthn/authenticate/verify', '/api/setup', '/api/setup/validate',
  ];

  it.each(paths)('cannot change anything through %s', (path) => {
    for (const ldapUrl of ['ldaps://dc1.example.com:636', '']) {
      vi.stubEnv('LDAP_URL', ldapUrl);
      expect(send(path, 'cross-site').status).toBe(403);
      expect(send(path, 'same-site').status).toBe(403);
    }
  });

  it.each(paths)('are not confused with the own pages, or with a proxy that drops the header, on %s', (path) => {
    for (const site of ['same-origin', 'none', undefined]) expect(send(path, site).status).toBe(200);
  });

  it('does not stop the setup wizard before the first configuration', () => {
    vi.stubEnv('LDAP_URL', '');
    for (const site of ['same-origin', undefined]) {
      expect(send('/api/setup/validate', site).headers.get('location')).toBeNull();
      expect(send('/api/setup', site).status).toBe(200);
    }
  });

  it('still allows links, the health probe and browser reports', () => {
    expect(send('/login', 'cross-site', 'GET').status).toBe(200);
    expect(send('/api/health', 'cross-site', 'GET').status).toBe(200);
    expect(send('/api/security/csp-report', 'cross-site').status).toBe(200);
  });
});

describe('request log', () => {
  it.each(['', '192.168.10.0/24'])('handles a very long path quickly with IP_ALLOWLIST "%s"', (allowlist) => {
    vi.stubEnv('IP_ALLOWLIST', allowlist);
    const long = request(`/api/${'a'.repeat(16000)}`);
    const start = performance.now();
    proxy(long);
    expect(performance.now() - start).toBeLessThan(100);
  });

  it('hides mail addresses and names', () => {
    proxy(request('/api/users/jane@example.com'));
    expect(vi.mocked(console.log).mock.calls.join()).toContain('/api/users/[email]');
    expect(redact(new Error('bind failed for CN=Jane,DC=example'))).toBe('bind failed for CN=[redacted],DC=example');
  });
});

describe('routing', () => {
  const cookie = { cookie: '__Host-ad-manager-session=expired' };

  it('does not trap a browser that holds an expired session cookie', () => {
    expect(proxy(request('/login', cookie)).headers.get('location')).toBeNull();
    expect(proxy(request('/', cookie)).headers.get('location')).toBe('https://ad.example.com/dashboard');
  });

  it('keeps the query of a link that is opened without a session', () => {
    const id = encodeURIComponent('CN=Doe\\, Jane,OU=R&D 100%,DC=example,DC=com');
    const target = new URL(proxy(request(`/dashboard/users?id=${id}&sort=title`)).headers.get('location')!);
    expect(target.pathname).toBe('/login');
    expect(target.searchParams.get('redirect')).toBe(`/dashboard/users?id=${id}&sort=title`);
  });

  it('opens login as soon as the LDAP settings are in the process, and answers the health probe before that', () => {
    vi.stubEnv('LDAP_URL', '');
    expect(proxy(request('/login')).headers.get('location')).toBe('https://ad.example.com/setup');
    expect(proxy(request('/api/health')).headers.get('location')).toBeNull();
    vi.stubEnv('LDAP_URL', 'ldaps://dc1.example.com:636');
    expect(proxy(request('/login')).headers.get('location')).toBeNull();
  });
});

describe('request ID', () => {
  it('keeps a well-formed ID and replaces any other', () => {
    expect(proxy(request('/login', { 'x-request-id': 'abc-123' })).headers.get('x-request-id')).toBe('abc-123');
    const replaced = proxy(request('/login', { 'x-request-id': 'x req=forged [AUTH] ok' }));
    expect(replaced.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/);
    expect(replaced.headers.get('x-middleware-request-x-request-id')).toBe(replaced.headers.get('x-request-id'));
  });

  it('is available while the route handler runs', async () => {
    const handler = withRateLimit(async () => NextResponse.json({ id: getRequestId() }));
    const response = await handler(request('/api/users', { 'x-request-id': 'abc-123' }));
    expect(await response.json()).toEqual({ id: 'abc-123' });
  });
});
