import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

type Handler = (request: NextRequest, context: { params: Promise<{ id: string }> }) => Promise<Response>;

const mocks = vi.hoisted(() => ({
  session: { user: null as Record<string, unknown> | null },
  tier0: new Set<string>(),
  audit: vi.fn(async () => undefined),
  search: vi.fn(),
  services: {
    getUser: vi.fn(),
    createUser: vi.fn(),
    updateUser: vi.fn(),
    deleteUser: vi.fn(),
    enableUser: vi.fn(),
    disableUser: vi.fn(),
    moveUser: vi.fn(),
    addUserToGroup: vi.fn(),
    removeUserFromGroup: vi.fn(),
    cloneGroupMembership: vi.fn(),
    resetUserPassword: vi.fn(),
    setUserPassword: vi.fn(),
    updateGroup: vi.fn(),
    deleteGroup: vi.fn(),
    addMember: vi.fn(),
    removeMember: vi.fn(),
    deleteOU: vi.fn(),
    updateGPO: vi.fn(),
    getGPOById: vi.fn(),
    getGPOAssignments: vi.fn(),
    linkGPOToOU: vi.fn(),
    unlinkGPOFromOU: vi.fn(),
    enableGPLink: vi.fn(),
    disableGPLink: vi.fn(),
    enforceGPLink: vi.fn(),
    unenforceGPLink: vi.fn(),
  },
  computers: {
    updateComputer: vi.fn(),
    deleteComputer: vi.fn(),
    enableComputer: vi.fn(),
    disableComputer: vi.fn(),
    moveComputer: vi.fn(),
  },
}));

vi.mock('@/lib/services', () => mocks.services);
vi.mock('@/lib/services/computer.service', () => mocks.computers);
vi.mock('@/lib/services/audit.service', () => ({ logAuditEvent: mocks.audit }));
vi.mock('@/lib/services/tier0.service', () => ({
  isTier0Dn: async (dn: string) => mocks.tier0.has(dn),
  isDomainControllerAccount: (uac: unknown) => (Number(uac) & 0x2000) !== 0,
}));
vi.mock('@/lib/services/auth.service', () => ({
  validateSession: async () => mocks.session.user,
  extractTokenFromCookieValue: (value: string) => value,
}));
vi.mock('@/lib/ldap/client', () => ({
  withLdap: (operation: (client: unknown) => unknown) => Promise.resolve(operation({ search: mocks.search })),
}));
vi.mock('@/lib/config/password-policy.config', () => ({
  validatePasswordComplexity: (password: string) =>
    password.length >= 12 ? { valid: true, errors: [] } : { valid: false, errors: ['Password is too short'] },
}));
vi.mock('@/lib/utils/csrf', () => ({ withCSRFValidation: (handler: unknown) => handler }));
vi.mock('@/lib/utils/api-protection', () => ({ withRateLimit: (handler: unknown) => handler }));

const OU = 'OU=Staff,DC=example,DC=com';
const JANE = `CN=Jane Roe,${OU}`;
const JOHN = `CN=Roe\\, John,${OU}`;
const BOSS = `CN=Boss,${OU}`;
const SALES = `CN=R&D / Sales #1,${OU}`;
const NEWS = `CN=News,${OU}`;
const ADMINS = `CN=Renamed Admins,${OU}`;
const LAPTOP = `CN=PC01,${OU}`;
const DC01 = 'CN=DC01,OU=Domain Controllers,DC=example,DC=com';

const DIRECTORY = [
  { dn: JANE, objectClass: 'user', cn: 'Jane Roe', sAMAccountName: 'jane' },
  { dn: JOHN, objectClass: 'user', cn: 'Roe, John', sAMAccountName: 'john' },
  { dn: BOSS, objectClass: 'user', cn: 'Boss', sAMAccountName: 'boss' },
  { dn: SALES, objectClass: 'group', cn: 'R&D / Sales #1', sAMAccountName: 'sales' },
  { dn: NEWS, objectClass: 'group', cn: 'News', sAMAccountName: 'news' },
  { dn: ADMINS, objectClass: 'group', cn: 'Renamed Admins', sAMAccountName: 'renamed' },
  { dn: LAPTOP, objectClass: 'computer', cn: 'PC01', sAMAccountName: 'PC01$', userAccountControl: '4096' },
  { dn: DC01, objectClass: 'computer', cn: 'DC01', sAMAccountName: 'DC01$', userAccountControl: '532480' },
  { dn: OU, objectClass: 'organizationalUnit', ou: 'Staff' },
];

const user = (role: string) => ({
  dn: `CN=${role},${OU}`,
  samAccountName: `${role}1`,
  displayName: `Test ${role}`,
  email: `${role}@example.com`,
  role,
  permissions: [],
});

function signIn(role: 'admin' | 'operator' | 'read_only') {
  mocks.session.user = user(role);
}

async function call(handler: unknown, id: string, body?: unknown, options: { method?: string; query?: string } = {}) {
  const request = new NextRequest(`https://ad.example.com/api/test${options.query ?? ''}`, {
    method: options.method ?? 'POST',
    headers: { cookie: '__Host-ad-manager-session=token', 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const response = await (handler as Handler)(request, { params: Promise.resolve({ id }) });
  return { status: response.status, body: await response.json() };
}

/** Audit rows as { action, objectDn, success, performedBy, ... }. */
const auditRows = () =>
  (mocks.audit.mock.calls as unknown as [string, string, string, string, Record<string, unknown>][]).map(
    ([action, objectType, objectName, performedBy, options]) => ({
      action,
      objectType,
      objectName,
      performedBy,
      objectDn: options.objectDn,
      ...options,
      success: options.success !== false,
    })
  );

beforeEach(() => {
  vi.resetAllMocks();
  mocks.tier0.clear();
  mocks.tier0.add(BOSS).add(ADMINS).add(DC01);
  mocks.search.mockImplementation(async (base: string, options: { scope: string; filter: string }) => {
    const wantedClass = /\(objectClass=(\w+)\)/.exec(options.filter)?.[1];
    const filter = options.filter.toLowerCase();
    return {
      searchEntries: DIRECTORY.filter(
        (entry) =>
          entry.objectClass === wantedClass &&
          (options.scope === 'base'
            ? entry.dn.toLowerCase() === base.toLowerCase()
            : filter.includes(`(samaccountname=${entry.sAMAccountName?.toLowerCase()})`))
      ),
    };
  });
  mocks.services.getUser.mockImplementation(async (dn: string) => ({ dn, displayName: 'Jane Roe', memberOf: [NEWS] }));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  signIn('admin');
});

describe('PUT /api/users/[id]', () => {
  const put = async (id: string, body: unknown) =>
    call((await import('@/app/api/users/[id]/route')).PUT, id, body, { method: 'PUT' });

  it('applies only the group deltas and keeps groups that were added meanwhile', async () => {
    const result = await put(JANE, { addGroups: [SALES], memberOf: [] });

    expect(result.status).toBe(200);
    expect(mocks.services.addUserToGroup.mock.calls).toEqual([[JANE, SALES]]);
    expect(mocks.services.removeUserFromGroup).not.toHaveBeenCalled();
    expect(mocks.services.updateUser).not.toHaveBeenCalled();
  });

  it('compares a legacy memberOf list by meaning, not by spelling', async () => {
    const result = await put(JANE, { memberOf: [NEWS.toLowerCase().replace(/,/g, ', ')] });

    expect(result.status).toBe(200);
    expect(mocks.services.addUserToGroup).not.toHaveBeenCalled();
    expect(mocks.services.removeUserFromGroup).not.toHaveBeenCalled();
  });

  it('returns a warning and a failed audit row when a group could not be removed', async () => {
    mocks.services.removeUserFromGroup.mockRejectedValue(new Error('refused'));

    const result = await put(JANE, { title: 'Clerk', removeGroups: [NEWS] });

    expect(result.status).toBe(200);
    expect(result.body.warnings).toHaveLength(1);
    expect(result.body.warnings[0]).toContain('Remove from group News');
    expect(auditRows()).toEqual([
      expect.objectContaining({ action: 'user_modified', objectDn: JANE, success: true }),
      expect.objectContaining({ action: 'group_member_removed', objectDn: JANE, success: false, errorMessage: 'refused' }),
    ]);
  });

  it('is an error when nothing at all was saved', async () => {
    mocks.services.addUserToGroup.mockRejectedValue(new Error('refused'));

    const result = await put(JANE, { addGroups: [SALES] });

    expect(result.status).toBe(400);
    expect(result.body.error).toContain('R&D / Sales #1');
  });

  it('clears a field only when an empty string was sent', async () => {
    await put('jane', { manager: '', title: 'Clerk' });
    expect(mocks.services.updateUser).toHaveBeenLastCalledWith(JANE, { manager: '', title: 'Clerk' });

    await put('jane', { title: 'Clerk' });
    expect(mocks.services.updateUser).toHaveBeenLastCalledWith(JANE, { title: 'Clerk' });
  });

  it('answers 404 for an unknown name and for an object of another class', async () => {
    expect((await put('nobody', { title: 'x' })).status).toBe(404);
    expect((await put(LAPTOP, { title: 'x' })).status).toBe(404);
    expect(mocks.services.updateUser).not.toHaveBeenCalled();
  });

  it('lets an operator edit plain fields, but not groups, account flags or privileged users', async () => {
    signIn('operator');
    expect((await put(JOHN, { title: 'Clerk' })).status).toBe(200);
    expect(mocks.services.updateUser).toHaveBeenCalledTimes(1);

    expect((await put(JOHN, { addGroups: [SALES] })).status).toBe(403);
    expect((await put(JOHN, { passwordNeverExpires: true })).status).toBe(403);
    expect((await put(BOSS, { title: 'Clerk' })).status).toBe(403);
    expect((await put(BOSS, { enabled: false })).status).toBe(403);
    expect(mocks.services.updateUser).toHaveBeenCalledTimes(1);
  });
});

describe('POST /api/users', () => {
  const NEW_USER = {
    samAccountName: 'new.user',
    userPrincipalName: 'new.user@example.com',
    displayName: 'New User',
    givenName: 'New',
    sn: 'User',
    mail: '',
    manager: '',
    description: 'Temp',
    memberOf: [] as string[],
    enabled: true,
    passwordNeverExpires: false,
    mustChangePassword: false,
    password: 'Long-Enough-1',
  };
  const NEW_DN = `CN=new.user,${OU}`;
  const post = async (body: unknown) => call((await import('@/app/api/users/route')).POST, '', body);

  beforeEach(() => {
    mocks.services.createUser.mockResolvedValue({ dn: NEW_DN, displayName: 'New User' });
  });

  it('reports and audits each group that could not be assigned', async () => {
    mocks.services.addUserToGroup.mockImplementation(async (_dn: string, group: string) => {
      if (group === NEWS) throw new Error('refused');
    });

    const result = await post({ ...NEW_USER, memberOf: [SALES, NEWS] });

    expect(result.status).toBe(201);
    expect(result.body.warnings).toEqual([expect.stringContaining('Add to group News')]);
    expect(auditRows()).toEqual([
      expect.objectContaining({ action: 'user_created', objectDn: NEW_DN, success: true }),
      expect.objectContaining({ action: 'group_member_added', success: true }),
      expect.objectContaining({ action: 'group_member_added', success: false }),
    ]);
  });

  it('keeps the warning of an account that could not be read back', async () => {
    mocks.services.createUser.mockResolvedValue({ dn: NEW_DN, displayName: 'New User', warnings: ['not read back'] });
    mocks.services.addUserToGroup.mockRejectedValue(new Error('refused'));

    const result = await post({ ...NEW_USER, memberOf: [NEWS] });

    expect(result.status).toBe(201);
    expect(result.body.warnings).toEqual(['not read back', expect.stringContaining('News')]);
  });

  it('passes the account options and description on, and audits a failed creation', async () => {
    mocks.services.createUser.mockRejectedValue(new Error('refused'));

    expect((await post({ ...NEW_USER, enabled: false })).status).toBe(400);
    expect(mocks.services.createUser).toHaveBeenCalledWith(
      expect.objectContaining({ description: 'Temp', enabled: false, mustChangePassword: false }),
      NEW_USER.password
    );
    expect(auditRows()).toEqual([expect.objectContaining({ action: 'user_created', success: false })]);
  });

  it.each([
    ['an unknown attribute', { unicodePwd: 'x' }],
    ['a manager outside the base', { manager: 'CN=x,DC=other,DC=test' }],
    ['a group in the System container', { memberOf: ['CN=x,CN=System,DC=example,DC=com'] }],
    ['a value of the wrong type', { title: { a: 1 } }],
    ['a weak password', { password: 'short' }],
  ])('refuses %s', async (_name, extra) => {
    expect((await post({ ...NEW_USER, ...extra })).status).toBe(400);
    expect(mocks.services.createUser).not.toHaveBeenCalled();
  });
});

describe('single user actions', () => {
  it('needs an explicit confirmation to delete, and deletes the resolved DN', async () => {
    const { DELETE } = await import('@/app/api/users/[id]/route');
    expect((await call(DELETE, 'jane', undefined, { method: 'DELETE' })).status).toBe(400);
    expect((await call(DELETE, 'jane', {}, { method: 'DELETE' })).status).toBe(400);
    expect((await call(DELETE, 'nobody', { confirm: true }, { method: 'DELETE' })).status).toBe(404);
    expect(mocks.services.deleteUser).not.toHaveBeenCalled();

    expect((await call(DELETE, 'jane', { confirm: true }, { method: 'DELETE' })).status).toBe(200);
    expect(mocks.services.deleteUser).toHaveBeenCalledWith(JANE);
  });

  it('needs the typed name to delete a privileged user', async () => {
    const { DELETE } = await import('@/app/api/users/[id]/route');
    expect((await call(DELETE, BOSS, { confirm: true }, { method: 'DELETE' })).status).toBe(400);
    expect(mocks.services.deleteUser).not.toHaveBeenCalled();
    expect((await call(DELETE, BOSS, { confirm: true, confirmName: 'Boss' }, { method: 'DELETE' })).status).toBe(200);
  });

  it.each(['enable', 'disable'] as const)('%s refuses privileged users and computers for operators', async (verb) => {
    const { POST } = verb === 'enable'
      ? await import('@/app/api/users/[id]/enable/route')
      : await import('@/app/api/users/[id]/disable/route');
    const service = mocks.services[`${verb}User`];
    signIn('operator');

    expect((await call(POST, BOSS, { confirm: true })).status).toBe(403);
    expect((await call(POST, DC01, { confirm: true })).status).toBe(404);
    expect((await call(POST, 'jane')).status).toBe(400);
    expect(service).not.toHaveBeenCalled();
    expect(auditRows()).toEqual([expect.objectContaining({ objectDn: BOSS, success: false })]);

    expect((await call(POST, 'jane', { confirm: true })).status).toBe(200);
    expect(service).toHaveBeenCalledWith(JANE);
  });

  it('does not let an operator reset the password of a privileged user', async () => {
    const { POST } = await import('@/app/api/users/[id]/reset-password/route');
    mocks.services.resetUserPassword.mockResolvedValue('Generated-1234');
    signIn('operator');

    expect((await call(POST, 'boss', { confirmed: true })).status).toBe(403);
    expect((await call(POST, 'jane', { newPassword: 'Long-Enough-1' })).status).toBe(400);
    expect(mocks.services.resetUserPassword).not.toHaveBeenCalled();

    const result = await call(POST, 'jane', { confirmed: true });
    expect(result.body.newPassword).toBe('Generated-1234');
    expect(mocks.services.resetUserPassword).toHaveBeenCalledWith(JANE, true);
    expect(JSON.stringify(mocks.audit.mock.calls)).not.toContain('Generated-1234');
  });

  it('allows cloning groups only to roles that manage group membership', async () => {
    const { POST } = await import('@/app/api/users/[id]/clone-groups/route');
    signIn('operator');
    expect((await call(POST, 'john', { sourceUserSamAccountName: 'jane' })).status).toBe(403);
    expect(mocks.services.cloneGroupMembership).not.toHaveBeenCalled();

    signIn('admin');
    mocks.services.cloneGroupMembership.mockResolvedValue({
      added: [],
      skipped: [],
      failed: [{ dn: NEWS, error: 'refused' }],
    });
    await call(POST, 'john', { sourceUserSamAccountName: 'jane' });
    expect(mocks.services.cloneGroupMembership).toHaveBeenCalledWith(JANE, JOHN);
    expect(auditRows()).toEqual([
      expect.objectContaining({ action: 'groups_cloned', objectDn: JOHN, success: false }),
    ]);
  });
});

describe('POST /api/users/bulk', () => {
  const bulk = async (body: unknown) => call((await import('@/app/api/users/bulk/route')).POST, '', body);

  it('checks and audits every item with its DN', async () => {
    signIn('operator');
    const result = await bulk({ action: 'disable', ids: [JANE, BOSS, LAPTOP] });

    expect(result.status).toBe(200);
    expect(result.body.summary).toEqual({ total: 3, success: 1, failed: 2 });
    expect(mocks.services.disableUser.mock.calls).toEqual([[JANE]]);
    expect(auditRows().map(({ objectDn, success, performedBy }) => [objectDn, success, performedBy])).toEqual([
      [JANE, true, 'Test operator'],
      [BOSS, false, 'Test operator'],
      [LAPTOP, false, 'Test operator'],
    ]);
  });

  it('needs confirmation to delete, and never deletes privileged users in bulk', async () => {
    expect((await bulk({ action: 'delete', ids: [JANE] })).status).toBe(400);

    const result = await bulk({ action: 'delete', ids: [JANE, BOSS], confirm: true });
    expect(result.body.summary).toEqual({ total: 2, success: 1, failed: 1 });
    expect(mocks.services.deleteUser.mock.calls).toEqual([[JANE]]);
  });

  it('does not let an operator change group membership or fill Domain Controllers', async () => {
    signIn('operator');
    expect((await bulk({ action: 'addToGroup', ids: [JANE], groupDn: SALES })).status).toBe(403);
    expect(
      (await bulk({ action: 'move', ids: [JANE], targetOU: 'OU=Domain Controllers,DC=example,DC=com' })).status
    ).toBe(403);
    expect(mocks.services.addUserToGroup).not.toHaveBeenCalled();
    expect(mocks.services.moveUser).not.toHaveBeenCalled();
  });

  it('obeys ENABLE_BULK_OPERATIONS, but still allows a single item', async () => {
    const { FeatureFlags } = await import('@/lib/config');
    FeatureFlags.enableBulkOperations = false;
    try {
      expect((await bulk({ action: 'disable', ids: [JANE, JOHN] })).status).toBe(403);
      expect((await bulk({ action: 'disable', ids: [JANE] })).status).toBe(200);
    } finally {
      FeatureFlags.enableBulkOperations = true;
    }
  });
});

describe('groups', () => {
  it('updates only groups, and privileged groups only for admins', async () => {
    const { PUT } = await import('@/app/api/groups/[id]/route');
    const put = (id: string, body: unknown) => call(PUT, id, body, { method: 'PUT' });
    signIn('operator');

    expect((await put(ADMINS, { description: 'x' })).status).toBe(403);
    expect((await put(DC01, { managedBy: JANE })).status).toBe(404);
    expect((await put('CN=x,CN=System,DC=example,DC=com', { description: 'x' })).status).toBe(403);
    expect((await put(SALES, { managedBy: 'not a dn' })).status).toBe(400);
    expect(mocks.services.updateGroup).not.toHaveBeenCalled();

    expect((await put(SALES, { managedBy: '' })).status).toBe(200);
    expect(mocks.services.updateGroup).toHaveBeenCalledWith(SALES, { managedBy: '' });
  });

  it('needs confirmation to delete, and the typed name for a privileged group', async () => {
    const { DELETE } = await import('@/app/api/groups/[id]/route');
    const remove = (id: string, body?: unknown) => call(DELETE, id, body, { method: 'DELETE' });

    expect((await remove(SALES)).status).toBe(400);
    expect((await remove(ADMINS, { confirm: true })).status).toBe(400);
    expect(mocks.services.deleteGroup).not.toHaveBeenCalled();
    expect((await remove('sales', { confirm: true })).status).toBe(200);
    expect(mocks.services.deleteGroup).toHaveBeenCalledWith(SALES);
  });

  it('refuses a bulk delete without confirmation and skips privileged groups', async () => {
    const { POST } = await import('@/app/api/groups/bulk/route');
    expect((await call(POST, '', { action: 'delete', ids: [SALES] })).status).toBe(400);

    const result = await call(POST, '', { action: 'delete', ids: [SALES, ADMINS], confirm: true });
    expect(result.body.summary).toEqual({ total: 2, success: 1, failed: 1 });
    expect(auditRows().map(({ objectDn, success }) => [objectDn, success])).toEqual([
      [SALES, true],
      [ADMINS, false],
    ]);
  });

  it('audits a member change that failed', async () => {
    const { POST, DELETE } = await import('@/app/api/groups/[id]/members/route');
    mocks.services.addMember.mockRejectedValue(new Error('refused'));

    expect((await call(POST, SALES, { memberDn: JOHN })).status).toBe(400);
    expect(auditRows()).toEqual([
      expect.objectContaining({ action: 'group_member_added', objectDn: SALES, success: false }),
    ]);

    const query = `?memberDn=${encodeURIComponent(JOHN)}`;
    expect((await call(DELETE, SALES, undefined, { method: 'DELETE', query })).status).toBe(200);
    expect(mocks.services.removeMember).toHaveBeenCalledWith(SALES, JOHN);
  });
});

describe('computers', () => {
  it('keeps operators away from domain controllers on every write', async () => {
    signIn('operator');
    const [{ PUT }, { POST: enable }, { POST: disable }, { POST: move }] = await Promise.all([
      import('@/app/api/computers/[id]/route'),
      import('@/app/api/computers/[id]/enable/route'),
      import('@/app/api/computers/[id]/disable/route'),
      import('@/app/api/computers/[id]/move/route'),
    ]);

    expect((await call(PUT, DC01, { managedBy: JANE }, { method: 'PUT' })).status).toBe(403);
    expect((await call(enable, 'DC01$')).status).toBe(403);
    expect((await call(disable, DC01)).status).toBe(403);
    expect((await call(move, DC01, { newParentDn: OU })).status).toBe(403);
    expect((await call(move, LAPTOP, { newParentDn: 'OU=Domain Controllers,DC=example,DC=com' })).status).toBe(403);
    for (const write of Object.values(mocks.computers)) expect(write).not.toHaveBeenCalled();

    expect((await call(disable, LAPTOP)).status).toBe(200);
    expect(mocks.computers.disableComputer).toHaveBeenCalledWith(LAPTOP);
  });

  it('deletes a computer after confirmation, but never a domain controller', async () => {
    const { DELETE } = await import('@/app/api/computers/[id]/route');
    const remove = (id: string, body?: unknown) => call(DELETE, id, body, { method: 'DELETE' });

    expect((await remove(DC01, { confirm: true, confirmName: 'DC01$' })).status).toBe(403);
    expect((await remove(LAPTOP)).status).toBe(400);
    expect(mocks.computers.deleteComputer).not.toHaveBeenCalled();
    expect((await remove(LAPTOP, { confirm: true })).status).toBe(200);
  });
});

describe('organizational units', () => {
  it('deletes only OUs, and only after confirmation', async () => {
    const { DELETE } = await import('@/app/api/ous/[id]/route');
    const remove = (id: string, body?: unknown) => call(DELETE, id, body, { method: 'DELETE' });

    expect((await remove(OU)).status).toBe(400);
    expect((await remove(JANE, { confirm: true })).status).toBe(404);
    expect(mocks.services.deleteOU).not.toHaveBeenCalled();
    expect((await remove(OU, { confirm: true })).status).toBe(200);
  });
});

describe('group policies', () => {
  const GPO_ID = '{11111111-2222-3333-4444-555555555555}';

  it('answers 501 for create and delete, and 403 for operators', async () => {
    const { POST } = await import('@/app/api/gpo/route');
    const { DELETE } = await import('@/app/api/gpo/[id]/route');

    const created = await call(POST, '', { name: 'Test' });
    expect(created.status).toBe(501);
    expect(created.body.error).toContain('Group Policy Management Console');
    expect((await call(DELETE, GPO_ID, undefined, { method: 'DELETE' })).status).toBe(501);

    signIn('operator');
    const { POST: link } = await import('@/app/api/gpo/[id]/links/route');
    expect((await call(POST, '', { name: 'Test' })).status).toBe(403);
    expect((await call(link, GPO_ID, { targetDN: 'DC=example,DC=com' })).status).toBe(403);
    expect(mocks.services.linkGPOToOU).not.toHaveBeenCalled();
  });

  it('passes the acting user on and audits a failure', async () => {
    const { POST } = await import('@/app/api/gpo/[id]/links/route');
    mocks.services.linkGPOToOU.mockRejectedValueOnce(new Error('refused'));

    expect((await call(POST, GPO_ID, { targetDN: OU, order: 1 })).status).toBe(400);
    expect(mocks.services.linkGPOToOU).toHaveBeenCalledWith(GPO_ID, OU, { order: 1 }, 'Test admin');
    expect(auditRows()).toEqual([
      expect.objectContaining({ action: 'gpo_linked', performedBy: 'Test admin', success: false }),
    ]);
  });

  it('reports a saved change as saved when the new state cannot be read', async () => {
    const { POST, PATCH } = await import('@/app/api/gpo/[id]/links/route');
    const { PUT } = await import('@/app/api/gpo/[id]/route');
    const saved = { success: true, data: null, warnings: [expect.stringContaining('could not be read again')] };
    mocks.services.getGPOAssignments.mockRejectedValue(new Error('timeout'));

    expect(await call(POST, GPO_ID, { targetDN: OU })).toEqual({ status: 201, body: saved });

    mocks.services.getGPOById.mockResolvedValueOnce({ id: GPO_ID, cn: GPO_ID, dn: `CN=${GPO_ID}` });
    expect(await call(PATCH, GPO_ID, { targetDN: OU, enabled: false }, { method: 'PATCH' })).toEqual({ status: 200, body: saved });
    expect(mocks.services.disableGPLink).toHaveBeenCalledWith(OU, GPO_ID, 'Test admin');

    mocks.services.getGPOById.mockRejectedValueOnce(new Error('timeout'));
    expect(await call(PUT, GPO_ID, { description: 'x' }, { method: 'PUT' })).toEqual({ status: 200, body: saved });
  });
});
