// End-to-end check of directory writes against the disposable Samba domain.
// Every write goes through the HTTP API and is then read back over LDAP.
// Usage: BASE_URL=http://localhost:3100 LDAP_URL=ldaps://127.0.0.1:1636 ADMIN_PASSWORD=... node test/samba-ad/smoke.mjs
import { Client } from 'ldapts';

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
await check('sign-in: a user outside the allowed groups is refused', async () => want((await session('s.obrien')).login, 401, 403));
await check('sign-in: a disabled account is refused', async () => want((await session('d.disabled')).login, 401, 403));

await check('users: list shows names with commas and non-ASCII letters', async () => {
  const r = await admin('GET', '/api/users?pageSize=100');
  const names = (r.json.items ?? []).map((u) => u.displayName);
  return want(r, 200) ?? ((names.includes('Last, First') && names.some((n) => n.includes('Bērziņš'))) || names.slice(0, 5));
});

const SMOKE = 'smoke.user';
const old = await user(SMOKE);
if (old) await ldap.del(old.dn);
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
await check('user create: placed in CN=Users, not in the domain root', () => dn === `CN=${SMOKE},CN=Users,${BASE}` || dn);
await check('user create: the new password works', async () => {
  const c = new Client({ url: LDAP_URL, tlsOptions: { rejectUnauthorized: false } });
  try { await c.bind(`${SMOKE}@example.test`, 'Sm0ke!Passw0rd-x'); } finally { await c.unbind().catch(() => {}); }
});
await check('user create: a duplicate is refused', async () => want(await admin('POST', '/api/users', {
  samAccountName: SMOKE, displayName: 'Smoke, Test', password: 'Sm0ke!Passw0rd-x' }), 400, 409));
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
await check('user delete', async () => {
  const r = await admin('DELETE', `/api/users/${id((await user(SMOKE)).dn)}`, { confirm: true });
  return want(r, 200) ?? !(await user(SMOKE));
});

await ldap.unbind();
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
