import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

const services = vi.hoisted(() => ({
  getAllGPOs: vi.fn(),
  getGPLinksForOU: vi.fn(),
  setGPLinksForOU: vi.fn(),
}));

const logAuditEvent = vi.hoisted(() => vi.fn());

vi.mock('@/lib/services', () => services);
vi.mock('@/lib/services/audit.service', () => ({
  logAuditEvent,
  auditActor: (user: { samAccountName: string; displayName: string }) => `${user.samAccountName} (${user.displayName})`,
}));
vi.mock('@/lib/utils/csrf', () => ({
  withCSRFValidation: (handler: (...args: any[]) => unknown) => handler,
}));
vi.mock('@/lib/utils/rbac', () => ({
  getCurrentUser: vi.fn().mockResolvedValue({ samAccountName: 'admin', displayName: 'Test Admin', role: 'admin' }),
  hasPermission: vi.fn(() => true),
  forbiddenResponse: vi.fn(() => NextResponse.json({ error: 'Forbidden' }, { status: 403 })),
  unauthorizedResponse: vi.fn(() => NextResponse.json({ error: 'Unauthorized' }, { status: 401 })),
}));

describe('OU GPO links API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    services.getGPLinksForOU.mockResolvedValue({
      gPOptions: 0,
      raw: 'raw-value',
      links: [
        { gpoGuid: '{one}', gpoDn: 'CN={one},CN=Policies,DC=example,DC=com', enabled: true, enforced: false, order: 0 },
        { gpoGuid: '{two}', gpoDn: 'CN={two},CN=Policies,DC=example,DC=com', enabled: true, enforced: false, order: 1 },
      ],
    });
    services.setGPLinksForOU.mockResolvedValue(undefined);
  });

  it('persists updates and normalizes link order', async () => {
    const { PUT } = await import('@/app/api/ous/[id]/gpo-links/route');
    const request = new NextRequest('https://ad.example.com/api/ous/id/gpo-links', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([{ gpoId: 'one', enabled: false, enforced: true, priority: 2 }]),
    });

    const response = await PUT(request, {
      params: Promise.resolve({ id: 'OU=Users,DC=example,DC=com' }),
    });

    expect(response.status).toBe(200);
    expect(services.setGPLinksForOU).toHaveBeenCalledWith(
      'OU=Users,DC=example,DC=com',
      [
        expect.objectContaining({ gpoGuid: '{two}', order: 0 }),
        expect.objectContaining({ gpoGuid: '{one}', enabled: false, enforced: true, order: 1 }),
      ],
      'raw-value',
    );
    expect(logAuditEvent).toHaveBeenCalledWith(
      'gpo_link_modified',
      'gpo',
      '{one}',
      'admin (Test Admin)',
      expect.objectContaining({
        objectDn: 'CN={one},CN=Policies,DC=example,DC=com',
        details: expect.stringContaining('enabled=false, enforced=true, order=2'),
      }),
    );
    await expect(response.json()).resolves.toMatchObject({
      success: true,
      data: [{ gpoId: 'one', updated: true }],
    });
  });

  it('audits a write that the directory refused', async () => {
    services.setGPLinksForOU.mockRejectedValue(new Error('refused'));
    const { PUT } = await import('@/app/api/ous/[id]/gpo-links/route');
    const request = new NextRequest('https://ad.example.com/api/ous/id/gpo-links', {
      method: 'PUT',
      body: JSON.stringify([{ gpoId: 'one', enabled: false }]),
    });

    const response = await PUT(request, { params: Promise.resolve({ id: 'OU=Users,DC=example,DC=com' }) });

    expect(response.status).toBe(400);
    expect(logAuditEvent.mock.calls.map((call) => [call[2], call[4].success])).toEqual([['{one}', false]]);
  });
});
