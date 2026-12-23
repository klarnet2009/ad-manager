// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('@/lib/utils/env-writer', () => ({ applyStoredConfig: vi.fn(), ensureAuthSecret: vi.fn() }));
vi.mock('@/lib/utils/setup-token', () => ({ announceSetupToken: vi.fn() }));
vi.mock('@/lib/config/env-validator', () => ({
  runEnvValidation: () => {
    throw new Error('Environment validation failed');
  },
}));

beforeEach(() => vi.resetModules());
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function start(nodeEnv: string) {
  vi.stubEnv('NODE_ENV', nodeEnv);
  const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
  const { registerNodeRuntime } = await import('@/lib/runtime/node-runtime');
  await expect(registerNodeRuntime()).rejects.toThrow('Environment validation failed');
  return exit;
}

it('ends the process in production when the configuration is unsafe', async () => {
  expect(await start('production')).toHaveBeenCalledWith(1);
});

it('only reports the problem in development', async () => {
  expect(await start('development')).not.toHaveBeenCalled();
});
