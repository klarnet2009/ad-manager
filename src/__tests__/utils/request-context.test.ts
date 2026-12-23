// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { getRequestId, requestContext, withRequestContext } from '@/lib/utils/request-context';
import { peerAddressHeader } from '@/lib/utils/ip-allowlist';
import { logAuditEvent } from '@/lib/services/audit.service';

vi.hoisted(() => {
  process.env.DATA_DIR = `${process.env.DATA_DIR}-request-context`;
});

it('gives a handler the ID of its request, and keeps the context of an outer wrapper', async () => {
  const seen: string[] = [];
  const handler = async () => {
    await Promise.resolve();
    seen.push(getRequestId());
    return NextResponse.json({});
  };
  const request = (id: string) => new NextRequest('https://ad.example.com/api', { headers: { 'x-request-id': id } });

  await Promise.all([withRequestContext(handler)(request('a')), withRequestContext(handler)(request('b'))]);
  await withRequestContext(() => withRequestContext(handler)(request('inner')))(request('outer'));

  expect(seen.sort()).toEqual(['a', 'b', 'outer']);
  expect(getRequestId()).toBe('-');
});

it('completes an audit record with the client address, and with the DN only of the person it names', async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const request = new NextRequest('https://ad.example.com/api', { headers: { [peerAddressHeader()]: '192.0.2.4' } });
  await withRequestContext(async () => {
    Object.assign(requestContext.getStore()!, { performedBy: 'Alice', performedByDn: 'CN=Alice,DC=example,DC=com' });
    const own = await logAuditEvent('gpo_modified', 'gpo', 'Policy', 'Alice');
    expect(own).toMatchObject({ ipAddress: '192.0.2.4', performedByDn: 'CN=Alice,DC=example,DC=com' });
    const other = await logAuditEvent('account_locked', 'user', 'bob', 'SYSTEM');
    expect(other.performedByDn).toBeUndefined();
    return NextResponse.json({});
  })(request);
  expect.assertions(2);
});
