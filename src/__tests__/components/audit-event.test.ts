import { describe, expect, it } from 'vitest';
import { changeValues, eventNote, logText, objectLink } from '@/app/dashboard/audit/event';
import { actionChoice, auditParams, emptyText, filterText, periodChoices, periodLabel } from '@/app/dashboard/audit/filters';
import { dayLabel } from '@/app/dashboard/audit/useAuditColumns';
import type { AuditEvent } from '@/lib/types/dto';

const DN = 'CN=Jane,OU=Staff,DC=example,DC=com';
const event = (fields: Partial<AuditEvent>): AuditEvent => ({
  id: '1', timestamp: '2026-12-23T10:00:00Z', action: 'user_modified', objectType: 'user', objectName: 'Jane', objectDn: DN,
  performedBy: 'anna (Anna)', severity: 'info', success: true, ...fields,
});

describe('link to the object', () => {
  const href = (fields: Partial<AuditEvent>) => objectLink(event(fields))?.href ?? null;
  it('leads to where the object is now', () => {
    expect(href({})).toBe(`/dashboard/users?id=${encodeURIComponent(DN)}`);
    const newDn = 'CN=Jane,OU=New,DC=example,DC=com';
    expect(href({ action: 'object_moved', newDn, currentDn: newDn })).toBe(`/dashboard/users?id=${encodeURIComponent(newDn)}`);
    expect(href({ action: 'object_moved', newDn, success: false })).toBe(`/dashboard/users?id=${encodeURIComponent(DN)}`);
    expect(href({ action: 'gpo_linked', objectType: 'gpo', objectDn: 'CN={31B2},CN=Policies,CN=System,DC=example,DC=com' })).toBe('/dashboard/policies?id=31b2');
    expect(href({ action: 'login', objectType: 'system' })).toBe(`/dashboard/users?id=${encodeURIComponent(DN)}`);
  });
  it('follows an object that was moved or deleted after the event', () => {
    const currentDn = 'CN=Jane,OU=IT,DC=example,DC=com';
    expect(href({ currentDn })).toBe(`/dashboard/users?id=${encodeURIComponent(currentDn)}`);
    expect(href({ currentDn: null })).toBeNull();
    // Moved away and back: the server names no other DN.
    expect(href({ action: 'object_moved', newDn: currentDn })).toBe(`/dashboard/users?id=${encodeURIComponent(DN)}`);
  });
  it('is missing when there is nothing to open', () => {
    expect(href({ action: 'user_deleted' })).toBeNull();
    expect(href({ action: 'user_deleted', success: false })).not.toBeNull();
    expect(href({ action: 'user_created', success: false })).toBeNull();
    expect(href({ objectDn: undefined })).toBeNull();
    expect(href({ action: 'system_created', objectType: 'system' })).toBeNull();
  });
});

describe('what an event says', () => {
  it('shows values for reading, with the whole value beside them', () => {
    expect(changeValues([DN, 'x'])).toEqual([{ text: 'Jane', full: DN }, { text: 'x', full: 'x' }]);
    expect(changeValues(false)).toEqual([{ text: 'No', full: 'false' }]);
    for (const nothing of [null, undefined, '', []]) expect(changeValues(nothing)).toEqual([]);
  });
  it('does not take the default text of the server for a reason', () => {
    expect(eventNote(event({ action: 'user_disabled', reason: 'Administrative action: user disable' }))).toBeUndefined();
    expect(eventNote(event({ action: 'user_disabled', reason: 'Ticket 7' }))).toBe('Ticket 7');
    expect(eventNote(event({ changes: { title: { old: 'a', new: 'b' } } }))).toBe('title');
    // The name in AD, and not the one of a field of this server.
    expect(eventNote(event({ changes: { accountExpiresAt: { old: null, new: 'x' } } }))).toBe('accountExpires');
    expect(eventNote(event({ success: false, errorMessage: 'No' }))).toBe('No');
    expect(logText(event({ details: 'Disabled user account (Reason: Ticket 7)' }))).toBe('Disabled user account');
  });
  it('names the day in the time zone of the reader', () => {
    const at = (day: number) => event({ timestamp: new Date(2026, 11, day, 0, 30).toISOString() });
    const now = new Date(2026, 11, 23, 9);
    expect([23, 22, 21].map((day) => dayLabel(at(day), now))).toEqual([
      'Today, Wednesday 23 December 2026', 'Yesterday, Tuesday 22 December 2026', 'Monday 21 December 2026',
    ]);
  });
});

describe('filters of the address', () => {
  it('builds the periods from what the log keeps', () => {
    expect(periodChoices(30).map(({ label }) => label)).toEqual(['Last 24 hours', 'Last 7 days', 'All 30 days']);
    expect(periodChoices(5).map(({ label }) => label)).toEqual(['Last 24 hours', 'All 5 days']);
    expect(periodLabel({}, 5)).toBe('All 5 days');
    expect(periodLabel({ from: '2026-12-01', to: '2026-12-01' })).toBe('1 Dec 2026');
  });
  it('drops days that make no sense', () => {
    expect(auditParams({ from: '2026-12-05', to: '2026-12-01' }, '')).toMatchObject({ days: 7 });
    expect(auditParams({ from: 'yesterday' }, '').from).toBeUndefined();
    expect(auditParams({ to: '2026-12-01' }, '')).toMatchObject({ days: 3650, to: new Date('2026-12-01T23:59:59.999').toISOString() });
  });
  it('never hides the sign-ins behind a type, because they have none', () => {
    expect(auditParams({ view: 'sign-ins', object: 'user' }, '').objectType).toBeUndefined();
    expect(auditParams({ view: 'sign-ins', dn: DN }, '').dn).toBe(DN);
    expect(filterText({ view: 'sign-ins', object: 'user' }, '')).toBe('Sign-ins');
  });
  it('says in one sentence what was not found', () => {
    expect(emptyText({ severity: 'critical' }, 'zzzz')).toBe('No critical events match “zzzz” in the last 7 days');
    expect(emptyText({}, '')).toBe('No events in the last 7 days');
    expect(emptyText({ range: 'all', actor: 'a.admin (Anna Admin)', result: 'failed' }, '')).toBe('No failed events by Anna Admin in the whole log');
    expect(emptyText({ view: 'sign-ins', dn: DN, from: '2026-12-01', to: '2026-12-01' }, '')).toBe('No sign-ins for Jane on 1 Dec 2026');
    expect(emptyText({ action: 'user_password_reset', object: 'user', from: '2026-12-01' }, '')).toBe('No events with the action “Password reset” for users since 1 Dec 2026');
    expect(emptyText({ action: 'user_deleted', object: 'user', severity: 'error', result: 'failed' }, 'zzzz')).toBe('No events match “zzzz” with these 4 filters in the last 7 days');
  });
  it('finds an action by any of its codes, and one object over its type', () => {
    expect(actionChoice('password_reset')?.label).toBe('Password reset');
    expect(actionChoice('gpo_created')).toMatchObject({ label: 'GPO created', codes: ['gpo_created'] });
    expect(actionChoice('DROP TABLE')).toBeUndefined();
    expect(auditParams({ object: 'group', dn: DN }, '')).toMatchObject({ dn: DN, objectType: undefined });
  });
});
