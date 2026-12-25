// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.hoisted(() => {
  process.env.DATA_DIR = `${process.env.DATA_DIR}-password-rules`;
});
vi.mock('@/lib/services/auth.service', () => ({
  validateSession: async () => ({ samAccountName: 'anna', role: 'admin' }),
  readSession: async () => ({ user: { dn: 'local:anna', samAccountName: 'anna', displayName: 'Anna', role: 'admin' }, claims: { local: true } }),
  extractTokenFromCookieValue: (value: string) => value,
}));
vi.mock('@/lib/utils/csrf', () => ({ withCSRFValidation: (handler: unknown) => handler }));

import db from '@/lib/db/sqlite';
import { GET, POST } from '@/app/api/domains/local-password-policy/route';

const call = (body?: unknown) =>
  new NextRequest('https://ad.example.com/api/domains/local-password-policy', {
    headers: { cookie: '__Host-ad-manager-session=token' },
    ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
  });
const save = async (body: unknown) => {
  const response = await POST(call(body));
  return { status: response.status, body: await response.json() };
};
const saved = async () => (await GET(call())).json();
const DEFAULTS = { minLength: 12, maxLength: 256, requireUppercase: true, requireLowercase: true, requireNumbers: true, requireSpecialChars: true };

beforeEach(() => {
  for (const method of ['log', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  for (const table of ['audit_log', 'app_settings', 'rate_limit_windows']) db.prepare(`DELETE FROM ${table}`).run();
});

it.each([
  [{ minLength: 200, maxLength: 20 }, 'minLength'],
  [{ minLength: 50, maxLength: 999 }, 'maxLength'],
  [{ requireNumbers: false, minLength: 12.5 }, 'minLength'],
  // Above the minimum that stays in force.
  [{ maxLength: 8 }, 'maxLength'],
  [{ requireNumbers: 'no' }, 'requireNumbers'],
  [{ minLength: true }, 'minLength'],
  [{ maxLength: [20] }, 'maxLength'],
  [{ maxLength: '' }, 'maxLength'],
])('refuses %j and saves no part of it', async (body, field) => {
  expect(await save(body)).toMatchObject({ status: 400, body: { code: 'invalid', field } });
  expect(await saved()).toEqual(DEFAULTS);
  expect(db.prepare('SELECT COUNT(*) FROM audit_log').pluck().get()).toBe(0);
});

it('takes a length as a number or as its digits', async () => {
  expect((await save({ minLength: '14', maxLength: 64 })).status).toBe(200);
  expect(await saved()).toEqual({ ...DEFAULTS, minLength: 14, maxLength: 64 });
});

it('records who changed which rule, with the old and the new value', async () => {
  expect((await save({ ...DEFAULTS, minLength: 10, requireSpecialChars: false })).status).toBe(200);
  expect(await saved()).toEqual({ ...DEFAULTS, minLength: 10, requireSpecialChars: false });
  const rows = db.prepare('SELECT action, objectName, performedBy, metadata FROM audit_log').all() as { metadata: string }[];
  expect(rows).toEqual([expect.objectContaining({ action: 'settings_modified', objectName: 'Password rules', performedBy: 'anna (Anna)' })]);
  expect(JSON.parse(rows[0].metadata).changes).toEqual({
    minLength: { old: 12, new: 10 }, requireSpecialChars: { old: true, new: false },
  });

  // Saving the same again is no change.
  await save({ minLength: 10 });
  expect(db.prepare('SELECT COUNT(*) FROM audit_log').pluck().get()).toBe(1);
});
