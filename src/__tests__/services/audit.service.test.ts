import { beforeEach, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ insertAuditLog: vi.fn((_row: Record<string, unknown>) => 1) }));
vi.mock('@/lib/db/sqlite', () => ({
  default: {},
  insertAuditLog: db.insertAuditLog,
  queryAuditLogs: vi.fn(),
  getAuditLogRow: vi.fn(),
  pruneAuditLogs: vi.fn(),
}));

import { describeEvent } from '@/app/dashboard/audit/audit-text';
import { auditActor, logAuditEvent } from '@/lib/services/audit.service';

beforeEach(() => {
  db.insertAuditLog.mockClear();
});

it('names a person by logon name first, whatever the display name says', () => {
  expect(auditActor({ samAccountName: 'o.operator', displayName: 'Olga Operator' })).toBe('o.operator (Olga Operator)');
  expect(auditActor({ samAccountName: 'o.operator', displayName: 'o.operator' })).toBe('o.operator');
  expect(auditActor({ samAccountName: 'o.operator', displayName: '' })).toBe('o.operator');
  expect(auditActor({ samAccountName: 'o.operator' })).toBe('o.operator');

  // The audit page shows these fixed words as "nobody".
  const performedBy = auditActor({ samAccountName: 'o.operator', displayName: 'Active Directory' });
  const event = { action: 'user_disabled', objectType: 'user', objectName: 'Bob', performedBy, failed: false };
  expect(describeEvent(event)).toMatchObject({ actor: 'o.operator (Active Directory)', text: 'disabled user Bob' });
});

it('writes one log line per event, and stores the names unchanged', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const name = 'Bob\n[AUDIT] second line\r\u2028\x1b[2K';

  await logAuditEvent('user_enabled', 'user', name, `Eve\n${name}`);

  expect(log).toHaveBeenCalledTimes(1);
  expect(log.mock.calls[0][0]).not.toMatch(/[\p{Cc}\p{Zl}\p{Zp}]/u);
  expect(log.mock.calls[0][0]).toContain('| user_enabled | user | Bob [AUDIT] second line');
  expect(db.insertAuditLog).toHaveBeenCalledWith(expect.objectContaining({ objectName: name }));
});
