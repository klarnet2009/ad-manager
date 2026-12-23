// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.DATA_DIR = `${process.env.DATA_DIR}-retention`;
});

import db, { insertAuditLog, pruneAuditLogs } from '@/lib/db/sqlite';
import { pruneOldSlowOperations } from '@/lib/db/diagnostics';
import { AuditLogConfig, DiagnosticsConfig } from '@/lib/config/app.config';

const rows = () => db.prepare('SELECT COUNT(*) FROM audit_log').pluck().get();
const addRow = (daysAgo: number) =>
  insertAuditLog({
    timestamp: new Date(Date.now() - daysAgo * 86_400_000).toISOString(),
    action: 'user_modified', objectType: 'user', objectName: 'Jane', performedBy: 'Anna', severity: 'info', success: true,
  });

beforeEach(() => {
  db.prepare('DELETE FROM audit_log').run();
  addRow(0);
  addRow(100);
});
afterEach(() => vi.unstubAllEnvs());

it.each(['0', '-1', 'never'])('a retention of "%s" never deletes more than the default does', (value) => {
  vi.stubEnv('AUDIT_LOG_RETENTION_DAYS', value);
  vi.stubEnv('DIAGNOSTICS_RETENTION_DAYS', value);
  expect([AuditLogConfig.retentionDays, DiagnosticsConfig.retentionDays]).toEqual([90, 14]);
});

it.each([0, -1, NaN, 1.5])('refuses to delete rows for %s days', (days) => {
  expect(() => pruneAuditLogs(days)).toThrow(RangeError);
  expect(() => pruneOldSlowOperations(days)).toThrow(RangeError);
  expect(rows()).toBe(2);
});

it('deletes only the rows that are older than the setting', () => {
  vi.stubEnv('AUDIT_LOG_RETENTION_DAYS', '30');
  expect(pruneAuditLogs(AuditLogConfig.retentionDays)).toBe(1);
  expect(rows()).toBe(1);
});
