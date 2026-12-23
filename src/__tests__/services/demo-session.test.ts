// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.DATA_DIR = `${process.env.DATA_DIR}-demo-session`;
  process.env.NEXTAUTH_SECRET = 'a-test-value-that-is-longer-than-32-characters';
  process.env.ENABLE_DEMO_MODE = 'true';
  process.env.DEMO_USERNAME = 'showcase';
  process.env.DEMO_PASSWORD = 'Demo-Passw0rd!x';
});

import { authenticate, validateSession } from '@/lib/services/auth.service';

afterEach(() => vi.unstubAllEnvs());

it('refuses a demo session once demo mode is off, also in production', async () => {
  const { token } = await authenticate({ username: 'showcase', password: 'Demo-Passw0rd!x' });
  expect((await validateSession(token))?.role).toBe('admin');

  vi.stubEnv('ENABLE_DEMO_MODE', 'false');
  expect(await validateSession(token)).toBeNull();

  vi.stubEnv('ENABLE_DEMO_MODE', 'true');
  vi.stubEnv('NODE_ENV', 'production');
  expect(await validateSession(token)).toBeNull();
});
