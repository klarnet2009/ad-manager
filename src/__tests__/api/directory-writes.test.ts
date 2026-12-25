import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { DirectoryError } from '@/lib/ldap/errors';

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
    unlockUser: vi.fn(),
    addUserToGroup: vi.fn(),
    removeUserFromGroup: vi.fn(),
    cloneGroupMembership: vi.fn(),
    resetUserPassword: vi.fn(),
    setUserPassword: vi.fn(),
    createGroup: vi.fn(),
    updateGroup: vi.fn(),
    deleteGroup: vi.fn(),
    addMember: vi.fn(),
    removeMember: vi.fn(),
    deleteOU: vi.fn(),
    updateOU: vi.fn(),
    updateGPO: vi.fn(),
    getGPOById: vi.fn(),
    getGPOAssignments: vi.fn(),
    linkGPOToOU: vi.fn(),
    unlinkGPOFromOU: vi.fn(),
    enableGPLink: vi.fn(),
    disableGPLink: vi.fn(),
    enforceGPLink: vi.fn(),
    unenforceGPLink: vi.fn(),
    resolveGpoNameForAudit: vi.fn(async (id: string): Promise<{ name: string; objectDn?: string }> => ({ name: id })),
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
vi.mock('@/lib/services/audit.service', () => ({
  logAuditEvent: mocks.audit,
  auditActor: (user: { samAccountName: string; displayName: string }) => `${user.samAccountName} (${user.displayName})`,
}));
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
const SCANNER = `CN=Scanner,${OU}`;
const SALES = `CN=R&D / Sales #1,${OU}`;
const NEWS = `CN=News,${OU}`;
const ADMINS = `CN=Renamed Admins,${OU}`;
const LAPTOP = `CN=PC01,${OU}`;
const DISABLED = `CN=Gone,${OU}`;
const EXPIRED = `CN=Old,${OU}`;
const LOCKED = `CN=Locked,${OU}`;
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
  // In AD a computer has the object class user too.
  { dn: `CN=JANE,${OU}`, objectClass: 'user', cn: 'JANE', sAMAccountName: 'JANE$' },
  { dn: `CN=RECEPTION,${OU}`, objectClass: 'user', cn: 'RECEPTION', sAMAccountName: 'RECEPTION$' },
  { dn: SCANNER, objectClass: 'user', cn: 'Scanner', sAMAccountName: 'scanner', userAccountControl: '66048' },
  { dn: OU, objectClass: 'organizationalUnit', ou: 'Staff', description: 'Everybody' },
  { dn: DISABLED, objectClass: 'user', cn: 'Gone', sAMAccountName: 'gone', userAccountControl: '514' },
  { dn: EXPIRED, objectClass: 'user', cn: 'Old', sAMAccountName: 'old', userAccountControl: '512', accountExpires: '132000000000000000' },
  {
    dn: LOCKED, objectClass: 'user', cn: 'Locked', sAMAccountName: 'locked', userAccountControl: '512',
    lockoutTime: '134000000000000000', 'msDS-User-Account-Control-Computed': '16',
  },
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
      relatedDn: options.relatedDn,
      changes: options.changes,
      ...options,
      success: options.success !== false,
    })
  );

beforeEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  mocks.tier0.clear();
  mocks.tier0.add(BOSS).add(ADMINS).add(DC01);
  mocks.search.mockImplementation(async (base: string, options: { scope: string; filter: string }) => {
    // The check of a target container names several classes.
    const wantedClass = [...options.filter.matchAll(/\(objectClass=(\w+)\)/g)].map((match) => match[1]);
    const filter = options.filter.toLowerCase();
    return {
      searchEntries: DIRECTORY.filter(
        (entry) =>
          wantedClass.includes(entry.objectClass) &&
          (options.scope === 'base'
            ? entry.dn.toLowerCase() === base.toLowerCase()
            : filter.includes(`(samaccountname=${entry.sAMAccountName?.toLowerCase()})`) ||
              filter.includes(`(cn=${entry.cn?.toLowerCase()})`))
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

  it('records enabling and disabling as its own event beside the other changes', async () => {
    mocks.services.getUser.mockResolvedValue({ dn: JANE, title: 'Clerk', enabled: true, accountExpires: null, memberOf: [] });

    await put(JANE, { enabled: false });
    await put(JANE, { enabled: false, title: 'Leaver', accountExpiresAt: '2027-01-31T22:00:00Z' });
    await put(JANE, { enabled: true, title: 'Clerk' });

    expect(mocks.services.updateUser).toHaveBeenCalledTimes(3);
    expect(auditRows().map(({ action, changes }) => [action, changes])).toEqual([
      ['user_disabled', { enabled: { old: true, new: false } }],
      ['user_disabled', { enabled: { old: true, new: false } }],
      ['user_modified', { title: { old: 'Clerk', new: 'Leaver' }, accountExpiresAt: { old: undefined, new: '2027-01-31T22:00:00Z' } }],
      // Nothing was different, so nobody was enabled.
      ['user_modified', {}],
    ]);
  });

  it('records a refused disable as a failed disable', async () => {
    signIn('admin');
    mocks.services.updateUser.mockRejectedValue(new Error('refused'));
    expect((await put(JANE, { enabled: false })).status).toBe(400);
    expect(auditRows()).toEqual([expect.objectContaining({ action: 'user_disabled', success: false })]);
  });

  it('takes an end date only as an instant or as empty, and never the echoed accountExpires', async () => {
    for (const accountExpiresAt of ['tomorrow', '2027-01-31', '1960-01-01T00:00:00Z', null]) {
      expect((await put(JANE, { accountExpiresAt })).status, String(accountExpiresAt)).toBe(400);
    }
    expect((await put(JANE, { accountExpires: '2027-01-31T22:00:00Z' })).status).toBe(200);
    expect(mocks.services.updateUser).not.toHaveBeenCalled();
    expect((await put(JANE, { accountExpiresAt: '' })).status).toBe(200);
    expect(mocks.services.updateUser).toHaveBeenCalledWith(JANE, { accountExpiresAt: '' });
  });

  it('lets nobody but an administrator change the end date of their own account', async () => {
    signIn('operator');
    expect((await put(JOHN, { accountExpiresAt: '' })).status).toBe(200);
    mocks.session.user = { ...user('operator'), samAccountName: 'JOHN' };
    expect((await put(JOHN, { accountExpiresAt: '' })).status).toBe(403);
    mocks.session.user = { ...user('admin'), samAccountName: 'john' };
    expect((await put(JOHN, { accountExpiresAt: '' })).status).toBe(200);
    expect(mocks.services.updateUser).toHaveBeenCalledTimes(2);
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

  it('keeps an operator from giving a user the sign-in name of another account', async () => {
    vi.stubEnv('LDAP_BIND_DN', 'svc-adm@example.com');
    mocks.services.getUser.mockImplementation(async (dn: string) => ({ dn, userPrincipalName: 'jane.roe@example.com' }));
    signIn('operator');
    const upn = (userPrincipalName: string) => put(JANE, { userPrincipalName });

    for (const taken of ['SVC-ADM@example.com', 'boss@example.com', 'Boss@other.example', 'boss', 'reception@example.com']) {
      expect((await upn(taken)).status, taken).toBe(403);
    }
    mocks.search.mockImplementationOnce(mocks.search.getMockImplementation()!).mockRejectedValueOnce(new Error('timeout'));
    expect((await upn('free@example.com')).status).toBe(400);
    expect(mocks.services.updateUser).not.toHaveBeenCalled();

    // The own current name, the name generated from the own sAMAccountName, a free one, and no name.
    for (const allowed of ['Jane.Roe@example.com', 'jane@example.com', 'free@example.com', '']) {
      expect((await upn(allowed)).status, allowed).toBe(200);
    }
    signIn('admin');
    expect((await upn('boss@example.com')).status).toBe(200);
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

  it('keeps an operator from creating a user with the sign-in name of another account', async () => {
    signIn('operator');
    expect((await post({ ...NEW_USER, userPrincipalName: 'boss@example.com' })).status).toBe(403);
    expect(mocks.services.createUser).not.toHaveBeenCalled();
    expect((await post({ ...NEW_USER, userPrincipalName: 'reception@example.com' })).status).toBe(403);
    expect(mocks.services.createUser).not.toHaveBeenCalled();
    expect((await post(NEW_USER)).status).toBe(201);
    // The own logon name is allowed although a computer is called RECEPTION$.
    expect((await post({ ...NEW_USER, samAccountName: 'reception', userPrincipalName: 'Reception@example.com' })).status).toBe(201);
  });

  it('creates in the chosen OU, with the rules of a move', async () => {
    signIn('operator');
    expect((await post({ ...NEW_USER, ou: 'OU=Domain Controllers,DC=example,DC=com' })).status).toBe(403);
    expect((await post({ ...NEW_USER, ou: 'CN=System,DC=example,DC=com' })).status).toBe(400);
    expect((await post({ ...NEW_USER, ou: 'OU=Gone,DC=example,DC=com' })).status).toBe(404);
    expect((await post({ ...NEW_USER, displayName: 'x'.repeat(65) })).body.error).toContain('at most 64 characters');
    expect(mocks.services.createUser).not.toHaveBeenCalled();

    expect((await post({ ...NEW_USER, ou: OU })).status).toBe(201);
    expect(mocks.services.createUser).toHaveBeenCalledWith(expect.objectContaining({ ou: OU, displayName: 'New User' }), NEW_USER.password);
  });

  it('answers 409 with the reason when a name is taken', async () => {
    mocks.services.createUser.mockRejectedValue(new DirectoryError('The logon name new.user is already in use', { code: 'name_taken' }));
    expect(await post(NEW_USER)).toMatchObject({
      status: 409, body: { code: 'name_taken', error: 'The logon name new.user is already in use' },
    });
  });

  it('names the field that has to change', async () => {
    mocks.services.createUser.mockRejectedValue(new DirectoryError('In use', { code: 'name_taken', field: 'userPrincipalName' }));
    expect(await post(NEW_USER)).toMatchObject({ status: 409, body: { field: 'userPrincipalName' } });
    for (const [field, value] of [['department', 'x'.repeat(65)], ['samAccountName', 'ends.']]) {
      expect(await post({ ...NEW_USER, [field]: value })).toMatchObject({ status: 400, body: { code: 'invalid', field } });
    }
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
    expect(result.body).toMatchObject({ unlocked: false, warnings: [] });
    expect(JSON.stringify(mocks.audit.mock.calls)).not.toContain('Generated-1234');
  });

  it('does not force or report a password change that AD would ignore', async () => {
    const { POST } = await import('@/app/api/users/[id]/reset-password/route');
    mocks.services.resetUserPassword.mockResolvedValue('Generated-1234');

    const generated = await call(POST, 'scanner', { confirmed: true });
    const chosen = await call(POST, 'scanner', { confirmed: true, newPassword: 'Long-Enough-1' });

    expect(mocks.services.resetUserPassword).toHaveBeenCalledWith(SCANNER, false);
    expect(mocks.services.setUserPassword).toHaveBeenCalledWith(SCANNER, 'Long-Enough-1', false);
    expect([generated.body, chosen.body]).toEqual([
      expect.objectContaining({ forceChangeOnNextLogin: false }),
      expect.objectContaining({ forceChangeOnNextLogin: false }),
    ]);
    expect(JSON.stringify(auditRows())).not.toContain('force change');
  });

  it('records each copied group as a membership, beside the copy itself', async () => {
    const { POST } = await import('@/app/api/users/[id]/clone-groups/route');
    mocks.services.cloneGroupMembership.mockResolvedValue({ added: [SALES], skipped: [NEWS], failed: [] });
    await call(POST, 'john', { sourceUserSamAccountName: 'jane' });
    expect(auditRows().map(({ action, objectDn, relatedDn }) => [action, objectDn, relatedDn])).toEqual([
      ['group_member_added', JOHN, SALES],
      ['groups_cloned', JOHN, JANE],
    ]);
  });

  describe('unlock', () => {
    const unlock = async (id: string, body: unknown = {}) =>
      call((await import('@/app/api/users/[id]/unlock/route')).POST, id, body);

    it('is open to operators, but not for privileged users, and is recorded', async () => {
      signIn('read_only');
      expect((await unlock(LOCKED)).status).toBe(403);
      signIn('operator');
      expect((await unlock(BOSS)).status).toBe(403);
      expect((await unlock(LAPTOP)).status).toBe(404);
      expect((await unlock(LOCKED, { lockoutTime: 5 })).status).toBe(400);
      expect(mocks.services.unlockUser).not.toHaveBeenCalled();
      mocks.audit.mockClear();

      expect((await unlock('locked', { reason: 'Called' })).body).toEqual({ success: true, wasLocked: true });
      expect(mocks.services.unlockUser.mock.calls).toEqual([[LOCKED]]);
      expect(auditRows()).toEqual([
        expect.objectContaining({
          action: 'user_unlocked', objectDn: LOCKED, success: true, reason: 'Called',
          changes: { lockedAt: { old: expect.stringMatching(/^2025-/), new: null } },
        }),
      ]);
    });
  });

  describe('password reset of an account that cannot sign in', () => {
    const reset = async (id: string, body: object = {}) => {
      mocks.services.resetUserPassword.mockResolvedValue('Generated-1234');
      return call((await import('@/app/api/users/[id]/reset-password/route')).POST, id, { confirm: true, ...body });
    };

    it.each([
      [DISABLED, /disabled/],
      [EXPIRED, /expired/],
      [LOCKED, /still locked/],
    ])('says so: %s', async (dn, warning) => {
      const { status, body } = await reset(dn);
      expect(status).toBe(200);
      expect(body).toMatchObject({ newPassword: 'Generated-1234', unlocked: false, warnings: [expect.stringMatching(warning)] });
      expect(mocks.services.unlockUser).not.toHaveBeenCalled();
    });

    it('unlocks it when asked, as its own event', async () => {
      expect((await reset(LOCKED, { unlock: true })).body).toMatchObject({ unlocked: true, warnings: [] });
      expect(mocks.services.unlockUser).toHaveBeenCalledWith(LOCKED);
      expect(auditRows().map(({ action, success }) => [action, success])).toEqual([
        ['user_password_reset', true],
        ['user_unlocked', true],
      ]);
    });

    it('still returns the new password when only the unlock is refused', async () => {
      mocks.services.unlockUser.mockRejectedValue(new DirectoryError('Insufficient access rights to perform this operation'));
      const { status, body } = await reset(LOCKED, { unlock: true });
      expect(status).toBe(200);
      expect(body).toMatchObject({ newPassword: 'Generated-1234', unlocked: false });
      expect(body.warnings).toEqual([expect.stringContaining('Insufficient access rights'), expect.stringContaining('still locked')]);
      expect(auditRows()[1]).toMatchObject({ action: 'user_unlocked', success: false });
    });

    it('does not unlock a privileged user for an operator', async () => {
      signIn('operator');
      expect((await reset(BOSS, { unlock: true })).status).toBe(403);
      expect(mocks.services.unlockUser).not.toHaveBeenCalled();
    });
  });

  describe('move', () => {
    const DC_OU = 'OU=Domain Controllers,DC=example,DC=com';
    const move = async (id: string, newParentDn: string) =>
      call((await import('@/app/api/users/[id]/move/route')).POST, id, { newParentDn });

    it('follows the rules for computers', async () => {
      signIn('read_only');
      expect((await move(JANE, OU)).status).toBe(403);
      signIn('operator');
      expect((await move(BOSS, OU)).status).toBe(403);
      expect((await move(JANE, DC_OU)).status).toBe(403);
      expect((await move(JANE, 'CN=System,DC=example,DC=com')).status).toBe(400);
      expect((await move(LAPTOP, OU)).status).toBe(404);
      // A place that does not exist, and an object that is no container.
      expect(await move(JANE, 'OU=Gone,DC=example,DC=com')).toMatchObject({ status: 404, body: { code: 'not_found' } });
      expect((await move(JANE, JOHN)).status).toBe(404);
      expect(mocks.services.moveUser).not.toHaveBeenCalled();
    });

    it('returns the new DN and records both places', async () => {
      mocks.services.moveUser.mockResolvedValue(`CN=Roe\\, John,${OU}`);
      expect((await move(JOHN, OU)).body).toEqual({ success: true, newDn: `CN=Roe\\, John,${OU}` });
      expect(auditRows()).toEqual([
        expect.objectContaining({
          action: 'object_moved', objectDn: JOHN, relatedDn: `CN=Roe\\, John,${OU}`, changes: { parent: { old: OU, new: OU } },
        }),
      ]);
    });

    it('answers 409 when the name is taken there', async () => {
      mocks.services.moveUser.mockRejectedValue(new DirectoryError('Staff already contains it', { code: 'name_taken' }));
      expect(await move(JANE, OU)).toMatchObject({ status: 409, body: { code: 'name_taken', error: 'Staff already contains it' } });
    });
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
      [JANE, true, 'operator1 (Test operator)'],
      [BOSS, false, 'operator1 (Test operator)'],
      [LAPTOP, false, 'operator1 (Test operator)'],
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
  it('lets an operator create a group only with a name that no other group has', async () => {
    const { POST } = await import('@/app/api/groups/route');
    const create = (samAccountName: string, cn: string) =>
      call(POST, '', { samAccountName, cn, groupType: -2147483646, groupScope: 2 });
    mocks.services.createGroup.mockResolvedValue({ dn: `CN=new,${OU}` });
    signIn('operator');

    // The cn of this group differs from its sAMAccountName, which AD keeps unique.
    expect((await create('renamed admins', 'renamed admins')).status).toBe(409);
    expect((await create('new', 'Renamed Admins')).status).toBe(409);
    expect(mocks.services.createGroup).not.toHaveBeenCalled();
    expect((await create('new', 'new')).status).toBe(201);

    signIn('admin');
    expect((await create('Renamed Admins', 'Renamed Admins')).status).toBe(201);
  });

  it('creates a group in the chosen OU, when it exists and the person may put it there', async () => {
    const { POST } = await import('@/app/api/groups/route');
    const create = (ou: string) => call(POST, '', { samAccountName: 'new', cn: 'new', groupType: -2147483646, groupScope: 2, ou });
    mocks.services.createGroup.mockResolvedValue({ dn: `CN=new,${OU}` });
    signIn('operator');

    expect((await create('OU=Domain Controllers,DC=example,DC=com')).status).toBe(403);
    expect((await create('CN=System,DC=example,DC=com')).status).toBe(400);
    expect((await create('OU=Gone,DC=example,DC=com')).status).toBe(404);
    expect(mocks.services.createGroup).not.toHaveBeenCalled();
    expect((await create(OU)).status).toBe(201);
    expect(mocks.services.createGroup).toHaveBeenCalledWith(expect.objectContaining({ ou: OU }));
  });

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

  describe('members in one request', () => {
    const put = async (id: string, body: unknown) =>
      call((await import('@/app/api/groups/[id]/route')).PUT, id, body, { method: 'PUT' });

    it('writes and records each member, and warns about the ones that failed', async () => {
      mocks.services.addMember.mockImplementation(async (_group: string, member: string) => {
        if (member === BOSS) throw new Error('refused');
      });
      const result = await put(SALES, { description: 'New', addMembers: [JANE, BOSS], removeMembers: [JOHN] });

      expect(result).toMatchObject({ status: 200, body: { success: true, warnings: [expect.stringContaining('Add member Boss')] } });
      expect(mocks.services.updateGroup).toHaveBeenCalledWith(SALES, { description: 'New' });
      expect(auditRows().map(({ action, objectDn, relatedDn, success }) => [action, objectDn, relatedDn, success])).toEqual([
        ['group_modified', SALES, undefined, true],
        ['group_member_added', SALES, JANE, true],
        ['group_member_added', SALES, BOSS, false],
        ['group_member_removed', SALES, JOHN, true],
      ]);
      expect(auditRows()[0].changes).toEqual({ description: { old: '', new: 'New' } });
    });

    it('is an error when no member was changed', async () => {
      mocks.services.addMember.mockRejectedValue(new Error('refused'));
      expect(await put(SALES, { addMembers: [JANE] })).toMatchObject({ status: 400, body: { code: 'refused' } });
      expect(mocks.services.updateGroup).not.toHaveBeenCalled();
    });

    it('needs the permission for group membership, and members inside the scope', async () => {
      expect((await put(SALES, { addMembers: ['CN=x,CN=System,DC=example,DC=com'] })).status).toBe(400);
      signIn('operator');
      expect((await put(SALES, { description: 'x', addMembers: [JANE] })).status).toBe(403);
      expect(mocks.services.updateGroup).not.toHaveBeenCalled();
      expect(mocks.services.addMember).not.toHaveBeenCalled();
    });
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

  it('names the reason when accounts have the group as their primary group, also in bulk', async () => {
    const message = 'Accounts have this group as their primary group. Give them another primary group first';
    mocks.services.deleteGroup.mockRejectedValue(new DirectoryError(message, { code: 'refused', cause: Object.assign(new Error('exists'), { name: 'AlreadyExistsError', code: 68 }) }));
    const { DELETE } = await import('@/app/api/groups/[id]/route');
    expect(await call(DELETE, SALES, { confirm: true }, { method: 'DELETE' })).toMatchObject({ status: 400, body: { error: message, code: 'refused' } });
    const { POST } = await import('@/app/api/groups/bulk/route');
    const { body } = await call(POST, '', { action: 'delete', ids: [SALES, NEWS], confirm: true });
    expect(body.results[0]).toEqual({ group: SALES, success: false, error: message, code: 'refused' });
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
  it('keep a description and a location of one line', async () => {
    const { PUT } = await import('@/app/api/computers/[id]/route');
    const body = { description: 'one \r\n\n two', location: 'L1\nL2' };
    expect((await call(PUT, LAPTOP, body, { method: 'PUT' })).status).toBe(200);
    expect(mocks.computers.updateComputer).toHaveBeenCalledWith(LAPTOP, { description: 'one two', location: 'L1 L2' });
  });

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

  describe('in bulk', () => {
    const bulk = async (body: unknown) => call((await import('@/app/api/computers/bulk/route')).POST, '', body);

    it('checks and audits every item, and keeps operators away from domain controllers', async () => {
      signIn('operator');
      const result = await bulk({ action: 'disable', ids: [LAPTOP, DC01, JANE] });
      expect(result.status).toBe(200);
      expect(result.body.summary).toEqual({ total: 3, success: 1, failed: 2 });
      expect(result.body.results[0]).toEqual({ computer: LAPTOP, success: true });
      expect(mocks.computers.disableComputer.mock.calls).toEqual([[LAPTOP]]);
      expect(auditRows().map(({ action, objectDn, success }) => [action, objectDn, success])).toEqual([
        ['computer_disabled', LAPTOP, true],
        ['computer_disabled', DC01, false],
        ['computer_disabled', JANE, false],
      ]);
    });

    it('moves only to a place that exists, and records it', async () => {
      expect((await bulk({ action: 'move', ids: [LAPTOP] })).status).toBe(400);
      expect((await bulk({ action: 'move', ids: [LAPTOP], targetOU: 'OU=Gone,DC=example,DC=com' })).status).toBe(404);
      signIn('operator');
      expect((await bulk({ action: 'move', ids: [LAPTOP], targetOU: 'OU=Domain Controllers,DC=example,DC=com' })).status).toBe(403);
      expect(mocks.computers.moveComputer).not.toHaveBeenCalled();
      expect((await bulk({ action: 'move', ids: [LAPTOP], targetOU: OU })).body.summary.success).toBe(1);
      expect(mocks.computers.moveComputer).toHaveBeenCalledWith(LAPTOP, OU);
    });

    it('deletes for administrators only, after confirmation, and never a domain controller', async () => {
      expect((await bulk({ action: 'delete', ids: [LAPTOP] })).status).toBe(400);
      const result = await bulk({ action: 'delete', ids: [LAPTOP, DC01], confirm: true });
      expect(result.body.summary).toEqual({ total: 2, success: 1, failed: 1 });
      expect(mocks.computers.deleteComputer.mock.calls).toEqual([[LAPTOP]]);
      signIn('operator');
      expect((await bulk({ action: 'delete', ids: [LAPTOP], confirm: true })).status).toBe(403);
    });
  });
});

describe('organizational units', () => {
  it('records the old and the new description', async () => {
    const { PUT } = await import('@/app/api/ous/[id]/route');
    mocks.services.updateOU.mockResolvedValue(undefined);
    expect((await call(PUT, OU, { description: 'Office' }, { method: 'PUT' })).status).toBe(200);
    expect(auditRows()[0]).toMatchObject({ action: 'ou_modified', changes: { description: { old: 'Everybody', new: 'Office' } } });
  });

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
    expect(mocks.services.linkGPOToOU).toHaveBeenCalledWith(GPO_ID, OU, { order: 1 }, 'admin1 (Test admin)');
    expect(auditRows()).toEqual([
      expect.objectContaining({ action: 'gpo_linked', performedBy: 'admin1 (Test admin)', success: false }),
    ]);
  });

  it('names the policy in the log when it cannot be unlinked, and tells a link that is gone from another failure', async () => {
    const { DELETE } = await import('@/app/api/gpo/[id]/links/route');
    const { DirectoryError } = await import('@/lib/ldap/errors');
    mocks.services.resolveGpoNameForAudit.mockResolvedValueOnce({ name: 'Baseline', objectDn: `CN=${GPO_ID}` });
    mocks.services.unlinkGPOFromOU.mockRejectedValueOnce(new DirectoryError('GPO link not found on this OU', { code: 'not_linked' }));

    expect(await call(DELETE, GPO_ID, undefined, { method: 'DELETE', query: `?targetDN=${encodeURIComponent(OU)}` })).toMatchObject({ status: 400, body: { code: 'not_linked' } });
    expect(mocks.audit).toHaveBeenCalledWith('gpo_unlinked', 'gpo', 'Baseline', expect.anything(), expect.objectContaining({ objectDn: `CN=${GPO_ID}`, relatedDn: OU, success: false }));
  });

  it('passes `onlyNew` on and tells that the link exists already', async () => {
    const { POST } = await import('@/app/api/gpo/[id]/links/route');
    const { DirectoryError } = await import('@/lib/ldap/errors');
    mocks.services.linkGPOToOU.mockRejectedValueOnce(new DirectoryError('This policy is already linked there, so nothing was changed', { code: 'conflict' }));

    expect(await call(POST, GPO_ID, { targetDN: OU, enabled: false, onlyNew: true })).toMatchObject({
      status: 400,
      body: { code: 'conflict', error: 'This policy is already linked there, so nothing was changed' },
    });
    expect(mocks.services.linkGPOToOU).toHaveBeenCalledWith(GPO_ID, OU, { enabled: false, onlyNew: true }, 'admin1 (Test admin)');
    expect((await call(POST, GPO_ID, { targetDN: OU, onlyNew: false })).status).toBe(400);
  });

  it('reports a saved change as saved when the new state cannot be read', async () => {
    const { POST, PATCH } = await import('@/app/api/gpo/[id]/links/route');
    const { PUT } = await import('@/app/api/gpo/[id]/route');
    const saved = { success: true, data: null, warnings: [expect.stringContaining('could not be read again')] };
    mocks.services.getGPOAssignments.mockRejectedValue(new Error('timeout'));

    expect(await call(POST, GPO_ID, { targetDN: OU })).toEqual({ status: 201, body: saved });

    mocks.services.getGPOById.mockResolvedValueOnce({ id: GPO_ID, cn: GPO_ID, dn: `CN=${GPO_ID}` });
    expect(await call(PATCH, GPO_ID, { targetDN: OU, enabled: false }, { method: 'PATCH' })).toEqual({ status: 200, body: saved });
    expect(mocks.services.disableGPLink).toHaveBeenCalledWith(OU, GPO_ID, 'admin1 (Test admin)');

    mocks.services.getGPOById.mockRejectedValueOnce(new Error('timeout'));
    expect(await call(PUT, GPO_ID, { description: 'x' }, { method: 'PUT' })).toEqual({ status: 200, body: saved });
  });
});
