import { toAdTimeIso } from '@/lib/utils/ad-time';
import type { User } from './UserEditModal';

/** One shape for list rows and for a single user opened by link. */
export function toUserRow(u: any, index = 0): User {
  const userAccountControl =
    typeof u.userAccountControl === 'number'
      ? u.userAccountControl
      : parseInt(String(u.userAccountControl || '0'), 10) || 0;

  return {
    id: u.dn || `${index}`,
    samAccountName: u.samAccountName || '',
    userPrincipalName: u.userPrincipalName || '',
    displayName: u.displayName || u.cn || '',
    givenName: u.givenName || '',
    sn: u.sn || '',
    mail: u.mail || '',
    proxyAddresses: u.proxyAddresses || [],
    department: u.department || '',
    title: u.title || '',
    company: u.company || '',
    manager: u.manager || '',
    telephoneNumber: u.telephoneNumber || '',
    mobile: u.mobile || '',
    streetAddress: u.streetAddress || '',
    l: u.l || '',
    st: u.st || '',
    postalCode: u.postalCode || '',
    co: u.co || '',
    memberOf: u.memberOf || [],
    enabled: !(userAccountControl & 0x0002),
    passwordNeverExpires: u.passwordNeverExpires,
    mustChangePassword: u.mustChangePassword,
    lastLogon: toAdTimeIso(u.lastLogon || u.lastLogonTimestamp),
    whenCreated: toAdTimeIso(u.whenCreated),
    pwdLastSet: toAdTimeIso(u.pwdLastSet),
    accountExpires: toAdTimeIso(u.accountExpires),
    userAccountControl,
  };
}
