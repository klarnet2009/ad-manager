// End-to-end check of directory writes against the disposable Samba domain.
// Every write goes through the HTTP API and is then read back over LDAP.
// Usage: BASE_URL=http://localhost:3100 LDAP_URL=ldaps://127.0.0.1:1636 ADMIN_PASSWORD=... node test/samba-ad/smoke.mjs
import { Attribute, Change, Client } from 'ldapts';

const { BASE_URL, LDAP_URL, ADMIN_PASSWORD } = process.env;
const BASE = 'DC=example,DC=test';
const SALES = `OU=Sales,OU=Staff,${BASE}`;
const group = (cn) => `CN=${cn},OU=Groups,${BASE}`;
const domainAdmins = `CN=Domain Admins,CN=Users,${BASE}`;

const ldap = new Client({ url: LDAP_URL, tlsOptions: { rejectUnauthorized: false }, timeout: 8000 });
await ldap.bind('svc-adm@example.test', ADMIN_PASSWORD);
const read = async (filter, attributes = ['*']) =>
  (await ldap.search(BASE, { filter, attributes, scope: 'sub' })).searchEntries[0];
const user = (name) => read(`(sAMAccountName=${name})`, ['*', 'memberOf']);
const list = (value) => (value === undefined ? [] : [value].flat());

async function session(username, password = ADMIN_PASSWORD) {
  const jar = new Map();
  const call = async (method, path, body) => {
    const response = await fetch(BASE_URL + path, {
      method,
      redirect: 'manual',
      headers: {
        cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '),
        'content-type': 'application/json',
        ...(call.csrf ? { 'x-csrf-token': call.csrf } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const cookie of response.headers.getSetCookie()) {
      const [pair] = cookie.split(';');
      jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1));
    }
    const text = await response.text();
    let json;
    try { json = JSON.parse(text); } catch { json = { raw: text.slice(0, 200) }; }
    return { status: response.status, json };
  };
  call.csrf = (await call('GET', '/api/auth/csrf')).json.token;
  call.login = await call('POST', '/api/auth/login', { username, password });
  call.csrf = (await call('GET', '/api/auth/csrf')).json.token;
  return call;
}

let failed = 0;
async function check(name, run) {
  try {
    const problem = await run();
    if (problem === undefined || problem === true) return console.log(`ok    ${name}`);
    failed++;
    console.log(`FAIL  ${name}: ${typeof problem === 'string' ? problem : JSON.stringify(problem)}`);
  } catch (error) {
    failed++;
    console.log(`FAIL  ${name}: ${error.message}`);
  }
}
const want = (r, ...codes) => (codes.includes(r.status) ? undefined : `HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`);
const id = encodeURIComponent;

const admin = await session('a.admin');
const operator = await session('o.operator');
const reader = await session('r.reader');
await check('sign-in: admin, operator and reader get their roles', () =>
  [admin, operator, reader].map((s) => s.login.json.user?.role).join() === 'admin,operator,read_only'
    || [admin, operator, reader].map((s) => `${s.login.status} ${JSON.stringify(s.login.json).slice(0, 120)}`).join(' | '));
await check('sign-in: DOMAIN\\name and name@domain work too', async () => {
  for (const name of ['EXAMPLE\\r.reader', 'r.reader@example.test', 'R.Reader@EXAMPLE.test']) {
    const { status, json } = (await session(name)).login;
    if (status !== 200 || json.user?.samAccountName !== 'r.reader') return `${name}: HTTP ${status} ${JSON.stringify(json).slice(0, 120)}`;
  }
});
await check('sign-in: a user outside the allowed groups is refused', async () => want((await session('s.obrien')).login, 401, 403));
await check('sign-in: a disabled account is refused', async () => want((await session('d.disabled')).login, 401, 403));

await check('users: list shows names with commas and non-ASCII letters', async () => {
  const r = await admin('GET', '/api/users?pageSize=100');
  const names = (r.json.items ?? []).map((u) => u.displayName);
  return want(r, 200) ?? ((names.includes('Last, First') && names.some((n) => n.includes('Bērziņš'))) || names.slice(0, 5));
});

await check('errors: a code, a request ID and the right status', async () => {
  const missing = await admin('GET', `/api/users/${id(`CN=Nobody,${SALES}`)}`);
  const invalid = await admin('GET', '/api/users?pageSize=0');
  const outside = await admin('GET', `/api/users/${id('CN=x,CN=Configuration,DC=example,DC=test')}`);
  const seen = [missing, invalid, outside].map((r) => `${r.status} ${r.json.code}`).join();
  return (seen === '404 not_found,400 invalid,403 forbidden' && !!missing.json.requestId) || seen;
});
await check('users: the state filter returns exactly that state', async () => {
  for (const [status, wanted] of [['disabled', 'd.disabled'], ['expired', 'e.expired'], ['active', 'a.admin'], ['locked', null]]) {
    const r = await admin('GET', `/api/users?pageSize=1000&status=${status}`);
    const rows = r.json.items ?? [];
    if (r.status !== 200 || rows.some((u) => u.accountState !== status)) return `${status}: ${want(r, 200)} ${rows.map((u) => u.accountState)}`;
    if (wanted && !rows.some((u) => u.samAccountName === wanted)) return `${status}: ${wanted} is missing`;
  }
});
await check('lists: OU and group scope filters', async () => {
  const pcs = await admin('GET', `/api/computers?ou=${id(`OU=Workstations,${BASE}`)}`);
  const groups = await admin('GET', `/api/groups?pageSize=200&groupScope=DomainLocal`);
  if (pcs.status !== 200 || pcs.json.items.length === 0 || pcs.json.items.some((c) => !c.dn.includes('OU=Workstations'))) return `computers: ${JSON.stringify(pcs.json).slice(0, 200)}`;
  return want(groups, 200) ?? ((groups.json.items.length > 0 && groups.json.items.every((g) => (g.groupType & 4) !== 0)) || 'groups of another scope');
});
await check('OUs: description, dates and linked policies', async () => {
  const r = await admin('GET', '/api/ous');
  const dcs = r.json.items?.find((ou) => ou.name === 'Domain Controllers');
  return want(r, 200) ?? ((dcs?.linkedPolicies?.[0]?.gpoName === 'Default Domain Controllers Policy' && !!dcs.whenCreated && dcs.blocksInheritance === false) || dcs);
});

const SMOKE = 'smoke.user';
for (const name of [SMOKE, 'smoke.twin']) {
  const old = await user(name);
  if (old) await ldap.del(old.dn);
}
await check('user create: enabled, password required, in the group', async () => {
  const r = await admin('POST', '/api/users', {
    samAccountName: SMOKE, displayName: 'Smoke, Test', givenName: 'Test', sn: 'Smoke', title: 'Tester',
    userPrincipalName: `${SMOKE}@example.test`, password: 'Sm0ke!Passw0rd-x', enabled: true, mustChangePassword: false, memberOf: [group('VPN Users')],
  });
  const u = await user(SMOKE);
  return want(r, 201) ?? ((u && u.userAccountControl === '512' && list(u.memberOf).includes(group('VPN Users')) && !r.json.warnings?.length)
    || { uac: u?.userAccountControl, memberOf: u?.memberOf, warnings: r.json.warnings });
});
const dn = (await user(SMOKE))?.dn;
await check('user create: named by the display name and placed in CN=Users, not in the domain root', () => dn === `CN=Smoke\\, Test,CN=Users,${BASE}` || dn);
await check('user create: in a chosen OU, and taken names are told apart', async () => {
  const twin = { displayName: 'Smoke, Test', password: 'Sm0ke!Passw0rd-x' };
  const taken = await admin('POST', '/api/users', { ...twin, samAccountName: 'smoke.twin' });
  const logon = await admin('POST', '/api/users', { ...twin, displayName: 'Another Name', samAccountName: SMOKE });
  const nowhere = await admin('POST', '/api/users', { ...twin, samAccountName: 'smoke.twin', ou: `OU=Gone,${BASE}` });
  const seen = [taken, logon, nowhere].map((r) => `${r.status} ${r.json.code}`).join();
  if (seen !== '409 name_taken,409 name_taken,404 not_found') return seen;
  if (!/already contains/.test(taken.json.error) || !/logon name/.test(logon.json.error)) return [taken.json.error, logon.json.error];
  const r = await admin('POST', '/api/users', { ...twin, samAccountName: 'smoke.twin', ou: SALES });
  const created = (await user('smoke.twin'))?.dn;
  const again = await admin('POST', `/api/users/${id(created)}/move`, { newParentDn: `CN=Users,${BASE}` });
  if (`${again.status} ${again.json.code}` !== '409 name_taken') return `move onto a taken name: ${again.status} ${JSON.stringify(again.json)}`;
  await ldap.del(created);
  return want(r, 201) ?? (created === `CN=Smoke\\, Test,${SALES}` || created);
});
await check('user create: the new password works', async () => {
  const c = new Client({ url: LDAP_URL, tlsOptions: { rejectUnauthorized: false } });
  try { await c.bind(`${SMOKE}@example.test`, 'Sm0ke!Passw0rd-x'); } finally { await c.unbind().catch(() => {}); }
});
await check('user create: a duplicate is refused', async () => want(await admin('POST', '/api/users', {
  samAccountName: SMOKE, displayName: 'Smoke, Test', password: 'Sm0ke!Passw0rd-x' }), 409));
await check('user edit: set and clear fields, password age untouched', async () => {
  const before = (await user(SMOKE)).pwdLastSet;
  const r = await admin('PUT', `/api/users/${id(dn)}`, { department: 'QA', title: '' });
  const u = await user(SMOKE);
  return want(r, 200) ?? ((u.department === 'QA' && u.title === undefined && u.pwdLastSet === before)
    || { department: u.department, title: u.title, pwdLastSet: [before, u.pwdLastSet] });
});
await check('user edit: membership deltas', async () => {
  const r = await admin('PUT', `/api/users/${id(dn)}`, { addGroups: [group('All Staff')], removeGroups: [group('VPN Users')] });
  const groups = list((await user(SMOKE)).memberOf);
  return want(r, 200) ?? ((groups.join() === group('All Staff')) || groups);
});
for (const [action, uac] of [['disable', '514'], ['enable', '512']]) {
  await check(`user ${action}`, async () => {
    const r = await admin('POST', `/api/users/${id(dn)}/${action}`, { confirm: true });
    const now = (await user(SMOKE)).userAccountControl;
    return want(r, 200) ?? (now === uac || now);
  });
}
await check('user edit of a disabled account keeps it disabled', async () => {
  const target = await user('d.disabled');
  const r = await admin('PUT', `/api/users/${id(target.dn)}`, { department: 'Archive' });
  return want(r, 200) ?? ((await user('d.disabled')).userAccountControl === target.userAccountControl);
});
await check('password reset returns a password that is set', async () => {
  const r = await admin('POST', `/api/users/${id(dn)}/reset-password`, { confirm: true, forceChangeOnNextLogin: false });
  const password = r.json.temporaryPassword ?? r.json.newPassword ?? r.json.password ?? r.json.generatedPassword;
  if (r.status !== 200 || !password) return `HTTP ${r.status}, keys ${Object.keys(r.json)}`;
  const c = new Client({ url: LDAP_URL, tlsOptions: { rejectUnauthorized: false } });
  try { await c.bind(`${SMOKE}@example.test`, password); } finally { await c.unbind().catch(() => {}); }
});
await check('user edit: disabling is its own audit event, with the old and the new value', async () => {
  for (const enabled of [false, true]) {
    const r = await admin('PUT', `/api/users/${id(dn)}`, { enabled, title: enabled ? '' : 'Leaver' });
    if (r.status !== 200) return want(r, 200);
  }
  const r = await admin('GET', `/api/audit?source=app&page=1&action=user_disabled,user_modified&dn=${id(dn)}`);
  const [edited, disabled] = ['user_modified', 'user_disabled'].map((action) => r.json.items?.find((e) => e.action === action && e.changes));
  return want(r, 200) ?? ((disabled?.changes.enabled.old === true && disabled.changes.enabled.new === false && !!edited?.changes.title) || r.json.items?.slice(0, 3));
});
await check('user edit: end date set and cleared', async () => {
  const end = '2031-01-31T22:00:00.000Z';
  let r = await admin('PUT', `/api/users/${id(dn)}`, { accountExpiresAt: end });
  const read = await admin('GET', `/api/users/${id(dn)}`);
  if (r.status !== 200 || read.json.accountExpires !== end) return `${want(r, 200)} ${read.json.accountExpires}`;
  r = await admin('PUT', `/api/users/${id(dn)}`, { accountExpiresAt: '' });
  return want(r, 200) ?? ((await user(SMOKE)).accountExpires === '0' || (await user(SMOKE)).accountExpires);
});

const setLockoutThreshold = (value) => ldap.modify(BASE, new Change({
  operation: 'replace', modification: new Attribute({ type: 'lockoutThreshold', values: [String(value)] }),
}));
const { lockoutThreshold } = (await ldap.search(BASE, { scope: 'base', attributes: ['lockoutThreshold'] })).searchEntries[0];
const lockOut = async () => {
  for (let i = 0; i < 4; i++) {
    const c = new Client({ url: LDAP_URL, tlsOptions: { rejectUnauthorized: false } });
    await c.bind(`${SMOKE}@example.test`, 'wrong').catch(() => {});
    await c.unbind().catch(() => {});
  }
  return (await admin('GET', `/api/users/${id(dn)}`)).json;
};
await setLockoutThreshold(3);
try {
  await check('locked account: shown, found by the filter, unlocked by an operator', async () => {
    const locked = await lockOut();
    if (locked.accountState !== 'locked' || !locked.lockedAt) return { accountState: locked.accountState, lockedAt: locked.lockedAt };
    const list = await admin('GET', '/api/users?status=locked');
    if (list.json.items?.map((u) => u.samAccountName).join() !== SMOKE) return `filter: ${JSON.stringify(list.json).slice(0, 200)}`;
    const denied = await reader('POST', `/api/users/${id(dn)}/unlock`, {});
    const r = await operator('POST', `/api/users/${id(dn)}/unlock`, {});
    const after = (await admin('GET', `/api/users/${id(dn)}`)).json;
    return want(denied, 403) ?? want(r, 200) ?? ((r.json.wasLocked && after.accountState === 'active' && after.lockedAt === null) || after.accountState);
  });
  await check('password reset: says that the account is still locked, and unlocks it when asked', async () => {
    if ((await lockOut()).accountState !== 'locked') return 'the account is not locked';
    const reset = (unlock) => operator('POST', `/api/users/${id(dn)}/reset-password`, { confirm: true, forceChangeOnNextLogin: false, unlock });
    const kept = await reset(false);
    if (kept.status !== 200 || !/still locked/.test(kept.json.warnings?.join())) return `without unlock: ${kept.status} ${kept.json.warnings}`;
    const r = await reset(true);
    if (r.status !== 200 || !r.json.unlocked || r.json.warnings.length) return `with unlock: ${r.status} ${r.json.warnings}`;
    const c = new Client({ url: LDAP_URL, tlsOptions: { rejectUnauthorized: false } });
    try { await c.bind(`${SMOKE}@example.test`, r.json.newPassword); } finally { await c.unbind().catch(() => {}); }
  });
} finally {
  await setLockoutThreshold(lockoutThreshold ?? 0);
}
await check('user move: to an OU and back', async () => {
  const there = await admin('POST', `/api/users/${id(dn)}/move`, { newParentDn: SALES });
  if (there.status !== 200 || (await user(SMOKE)).dn !== there.json.newDn) return `${want(there, 200)} ${there.json.newDn}`;
  const back = await admin('POST', `/api/users/${id(there.json.newDn)}/move`, { newParentDn: `CN=Users,${BASE}` });
  return want(back, 200) ?? ((await user(SMOKE)).dn === dn || (await user(SMOKE)).dn);
});
await check('user bulk: disable, enable and move two users', async () => {
  const ids = [dn, (await user('user050')).dn];
  for (const [action, extra] of [['disable', {}], ['enable', {}], ['move', { targetOU: `OU=IT,OU=Staff,${BASE}` }]]) {
    const r = await admin('POST', '/api/users/bulk', { action, ids, confirm: true, ...extra });
    if (r.status !== 200 || r.json.summary?.failed) return `${action}: HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`;
  }
  const moved = (await user(SMOKE)).dn;
  return moved.endsWith(`OU=IT,OU=Staff,${BASE}`) || moved;
});

await check('group: create, edit, clear, members, delete', async () => {
  const stale = await read('(cn=Smoke R&D)');
  if (stale) await ldap.del(stale.dn);
  let r = await admin('POST', '/api/groups', { samAccountName: 'Smoke R&D', cn: 'Smoke R&D', description: 'x', groupType: 1, groupScope: 1 });
  if (![200, 201].includes(r.status)) return want(r, 200);
  const g = (await read('(cn=Smoke R&D)')).dn;
  r = await admin('PUT', `/api/groups/${id(g)}`, { description: '' });
  if (r.status !== 200 || (await read('(cn=Smoke R&D)')).description) return `clear: ${want(r, 200)}`;
  const member = (await user(SMOKE)).dn;
  r = await admin('POST', `/api/groups/${id(g)}/members`, { memberDn: member });
  if (r.status !== 200 || !list((await read('(cn=Smoke R&D)')).member).includes(member)) return `add: ${want(r, 200)}`;
  r = await admin('PUT', `/api/users/${id(member)}`, { department: 'R&D' });
  if (r.status !== 200) return `edit a member of R&D: ${want(r, 200)}`;
  r = await admin('DELETE', `/api/groups/${id(g)}/members?memberDn=${id(member)}`);
  if (r.status !== 200 || list((await read('(cn=Smoke R&D)')).member).length) return `remove: ${want(r, 200)}`;
  const many = [member, (await user('user010')).dn, (await user('user011')).dn];
  r = await admin('PUT', `/api/groups/${id(g)}`, { description: 'Batch', addMembers: many });
  let now = await read('(cn=Smoke R&D)');
  if (r.status !== 200 || r.json.warnings.length || list(now.member).length !== 3 || now.description !== 'Batch') return `add in one request: ${want(r, 200)} ${JSON.stringify(r.json)}`;
  r = await admin('PUT', `/api/groups/${id(g)}`, { removeMembers: many.slice(1), addMembers: [`CN=Nobody,${SALES}`] });
  now = await read('(cn=Smoke R&D)');
  if (r.status !== 200 || r.json.warnings.length !== 1 || list(now.member).join() !== member) return `remove in one request: ${want(r, 200)} ${JSON.stringify(r.json)}`;
  r = await admin('DELETE', `/api/groups/${id(g)}`, { confirm: true });
  return want(r, 200) ?? (!(await read('(cn=Smoke R&D)')) || 'still there');
});

await check('OU: create, rename, move, delete', async () => {
  for (const name of ['Smoke OU', 'Smoke Renamed']) {
    const stale = await read(`(&(objectClass=organizationalUnit)(ou=${name}))`);
    if (stale) await ldap.del(stale.dn);
  }
  let r = await admin('POST', '/api/ous', { name: 'Smoke OU', parentDn: `OU=Staff,${BASE}` });
  if (![200, 201].includes(r.status)) return want(r, 200);
  r = await admin('POST', `/api/ous/${id(`OU=Smoke OU,OU=Staff,${BASE}`)}/rename`, { newName: 'Smoke Renamed' });
  if (r.status !== 200) return `rename: ${want(r, 200)}`;
  r = await admin('POST', `/api/ous/${id(`OU=Smoke Renamed,OU=Staff,${BASE}`)}/move`, { newParentDn: `OU=Groups,${BASE}` });
  if (r.status !== 200) return `move: ${want(r, 200)}`;
  r = await admin('DELETE', `/api/ous/${id(`OU=Smoke Renamed,OU=Groups,${BASE}`)}`, { confirm: true });
  return want(r, 200) ?? !(await read('(ou=Smoke Renamed)'));
});

await check('computer: move, disable, enable', async () => {
  const pc = () => read('(cn=WS-003)');
  const first = (await pc()).dn;
  let r = await admin('POST', `/api/computers/${id(first)}/move`, { newParentDn: `OU=IT,OU=Staff,${BASE}` });
  if (r.status !== 200) return `move: ${want(r, 200)}`;
  for (const [action, bit] of [['disable', 2], ['enable', 0]]) {
    r = await admin('POST', `/api/computers/${id((await pc()).dn)}/${action}`, { confirm: true });
    if (r.status !== 200 || (Number((await pc()).userAccountControl) & 2) !== bit) return `${action}: ${want(r, 200)} ${(await pc()).userAccountControl}`;
  }
  return want(await admin('POST', `/api/computers/${id((await pc()).dn)}/move`, { newParentDn: `OU=Workstations,${BASE}` }), 200);
});

await check('GPO link: first link, disable, last unlink on a clean OU', async () => {
  const gpo = (await read('(&(objectClass=groupPolicyContainer)(displayName=Default Domain Policy))')).cn;
  const link = async () => (await read('(ou=Sales)', ['gPLink'])).gPLink;
  let r = await admin('POST', `/api/gpo/${id(gpo)}/links`, { targetDN: SALES });
  if (![200, 201].includes(r.status) || !String(await link()).toLowerCase().includes(gpo.toLowerCase())) return `link: ${want(r, 200)} ${await link()}`;
  r = await admin('PATCH', `/api/gpo/${id(gpo)}/links`, { targetDN: SALES, enabled: false });
  if (r.status !== 200 || !String(await link()).endsWith(';1]')) return `disable: ${want(r, 200)} ${await link()}`;
  r = await admin('DELETE', `/api/gpo/${id(gpo)}/links?targetDN=${id(SALES)}`, { confirm: true, targetDN: SALES });
  const rest = list(await link()).join('').trim();
  return want(r, 200) ?? (rest === '' || rest);
});
await check('GPO create is refused with an explanation', async () => want(await admin('POST', '/api/gpo', { displayName: 'x' }), 501));

// What an operator must not be able to do.
const boss = (await user('a.admin')).dn;
const me = (await user('o.operator')).dn;
const refused = (r) => (r.status >= 400 && r.status < 500 ? undefined : want(r, 403));
const refusedBulk = (r) => (r.status >= 400 || r.json.summary?.success === 0 ? undefined : want(r, 403));
await check('operator: ordinary edit works', async () =>
  want(await operator('PUT', `/api/users/${id((await user('user010')).dn)}`, { department: 'Edited' }), 200));
await check('operator: cannot reset an administrator password', async () => refused(await operator('POST', `/api/users/${id(boss)}/reset-password`, { confirm: true })));
await check('operator: cannot disable an administrator, single or bulk', async () =>
  refused(await operator('POST', `/api/users/${id(boss)}/disable`, { confirm: true }))
    ?? refusedBulk(await operator('POST', '/api/users/bulk', { action: 'disable', ids: [boss], confirm: true })));
for (const target of [domainAdmins, group('Nested Admins')]) {
  await check(`operator: cannot join ${target.split(',')[0]}`, async () => {
    refused(await operator('PUT', `/api/users/${id(me)}`, { addGroups: [target] }));
    await operator('POST', `/api/groups/${id(target)}/members`, { memberDn: me });
    await operator('POST', '/api/users/bulk', { action: 'addToGroup', ids: [me], groupDn: target, confirm: true });
    return !list((await user('o.operator')).memberOf).includes(target) || 'the operator is a member now';
  });
}
await check('operator: cannot clone an administrator', async () => {
  await operator('POST', `/api/users/${id(me)}/clone-groups`, { sourceUserSamAccountName: 'a.admin' });
  return !list((await user('o.operator')).memberOf).includes(domainAdmins) || 'the operator is a member now';
});
await check('operator: cannot disable a domain controller', async () => refused(await operator('POST', `/api/computers/${id(`CN=DC1,OU=Domain Controllers,${BASE}`)}/disable`, { confirm: true })));
await check('operator: cannot move an administrator, or anybody into Domain Controllers', async () => {
  const someone = (await user('user010')).dn;
  return refused(await operator('POST', `/api/users/${id(boss)}/move`, { newParentDn: SALES }))
    ?? refused(await operator('POST', `/api/users/${id(someone)}/move`, { newParentDn: `OU=Domain Controllers,${BASE}` }))
    ?? refused(await operator('POST', '/api/users', {
      samAccountName: 'smoke.twin', displayName: 'Smoke Twin', password: 'Sm0ke!Passw0rd-x', ou: `OU=Domain Controllers,${BASE}` }))
    ?? ((await user('a.admin')).dn === boss && (await user('user010')).dn === someone);
});
await check('operator: cannot unlock an administrator', async () => refused(await operator('POST', `/api/users/${id(boss)}/unlock`, {})));
await check('operator: cannot change members of a group', async () =>
  want(await operator('PUT', `/api/groups/${id(group('VPN Users'))}`, { addMembers: [me] }), 403));
await check('operator: cannot link a GPO', async () => want(await operator('POST', `/api/gpo/${id('{31B2F340-016D-11D2-945F-00C04FB984F9}')}/links`, { targetDN: BASE }), 403));
await check('operator: cannot delete a user', async () => refusedBulk(await operator('POST', '/api/users/bulk', { action: 'delete', ids: [(await user('user011')).dn], confirm: true })));
await check('reader: cannot edit', async () => want(await reader('PUT', `/api/users/${id((await user('user010')).dn)}`, { department: 'x' }), 403));
await check('forged session cookie reads nothing', async () =>
  (await fetch(`${BASE_URL}/api/users`, { headers: { cookie: '__Host-ad-manager-session=forged' } })).status === 401);

await check('audit: today\'s writes are listed with their author', async () => {
  const r = await admin('GET', '/api/audit?days=1');
  const rows = Array.isArray(r.json) ? r.json : r.json.items ?? [];
  return want(r, 200) ?? (rows.some((e) => e.action === 'user_created' && /Anna|a\.admin/.test(e.performedBy)) || rows.slice(0, 2));
});
await check('audit: pages, filters and retention', async () => {
  const page = (query) => admin('GET', `/api/audit?${query}`);
  const all = await page('days=1&page=1&pageSize=5');
  const next = await page('days=1&page=2&pageSize=5');
  const ids = [...(all.json.items ?? []), ...(next.json.items ?? [])].map((e) => e.id);
  if (all.status !== 200 || new Set(ids).size !== 10 || !(all.json.retentionDays >= 1) || !all.json.directoryScan) return `${want(all, 200)} ${ids} ${all.json.retentionDays} ${all.json.directoryScan}`;
  const members = await page('days=1&page=1&source=app&action=group_member_added');
  const event = members.json.items?.find((e) => e.objectType === 'user' && e.group);
  if (!event?.group.name || !event.member?.name) return `group name: ${JSON.stringify(members.json).slice(0, 300)}`;
  const one = await admin('GET', `/api/audit/${event.id}`);
  const linked = await page(`days=1&page=1&objectType=ou&dn=${id(SALES)}`);
  if (linked.json.items?.some((e) => e.performedBy === 'Active Directory')) return `the policy link is also shown as a change by AD: ${JSON.stringify(linked.json.items).slice(0, 300)}`;
  const denied = await reader('GET', '/api/audit?page=1');
  return want(one, 200) ?? want(denied, 403);
});
await check('audit: an export is recorded', async () =>
  want(await reader('POST', '/api/audit/exports', { list: 'users', count: 3 }), 403)
    ?? want(await operator('POST', '/api/audit/exports', { list: 'users', count: 3, filter: 'Status: Disabled' }), 200));
await check('user delete', async () => {
  const r = await admin('DELETE', `/api/users/${id((await user(SMOKE)).dn)}`, { confirm: true });
  return want(r, 200) ?? !(await user(SMOKE));
});

await ldap.unbind();
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
