import {
  AlreadyExistsError,
  BusyError,
  InsufficientAccessError,
  OperationsError,
  UnwillingToPerformError,
} from 'ldapts';
import { describe, expect, it } from 'vitest';
import { DirectoryError, classifyLdapError } from '@/lib/ldap/errors';
import { extractEntryData, formatLDAPError, toDirectoryError } from '@/lib/ldap/utils';
import { getSafeErrorMessage } from '@/lib/utils/error-handler';

describe('LDAP error messages', () => {
  it.each([
    [new AlreadyExistsError('00000524: UpdErr'), 'An object with this name already exists'],
    [new InsufficientAccessError('00002098: SecErr'), 'Insufficient access rights to perform this operation'],
    [new BusyError('00002024: SvcErr'), 'Directory server is busy. Please try again.'],
    [
      new UnwillingToPerformError('0000052D: SvcErr: DSID-031A124C, problem 5003 (WILL_NOT_PERFORM), data 0'),
      'Active Directory rejected the password. It must meet the domain password policy and must not repeat a recent password',
    ],
  ])('%s', (error, message) => {
    expect(formatLDAPError(error)).toBe(message);
    // The message must also survive the last filter before the client.
    expect(getSafeErrorMessage(toDirectoryError(error), 'Save user')).toBe(message);
  });

  it('keeps the message of a nested service error', () => {
    const inner = new DirectoryError('GPO not found');
    expect(toDirectoryError(inner)).toBe(inner);
    expect(formatLDAPError(inner)).toBe('GPO not found');
  });

  it('does not show unknown server text', () => {
    expect(toDirectoryError(new Error('DSID-0C090447 CN=secret,DC=example,DC=com')).message).toBe('A directory error occurred');
  });
});

describe('classifyLdapError', () => {
  it('uses the numeric result code of ldapts', () => {
    expect(classifyLdapError(new BusyError())).toBe('retryable');
    expect(classifyLdapError(new AlreadyExistsError())).toBe('data');
  });

  it('treats a missing bind as a connection problem', () => {
    const error = new OperationsError(
      '000004DC: LdapErr: DSID-0C090A5C, comment: In order to perform this operation a successful bind must be completed on the connection.'
    );
    expect(classifyLdapError(error)).toBe('retryable');
  });
});

describe('extractEntryData', () => {
  it('returns values with a backslash unchanged', () => {
    const entry = {
      dn: 'CN=Smith\\, John,OU=Staff,DC=example,DC=com',
      description: 'Share \\\\files\\data\\abc',
      memberOf: ['CN=R\\+D,DC=example,DC=com', 'CN=Two,DC=example,DC=com'],
    };
    expect(extractEntryData(entry)).toEqual(entry);
  });

  it('leaves out absent attributes, which ldapts returns as an empty array', () => {
    expect(extractEntryData({ dn: 'CN=x,DC=example,DC=com', mail: [] })).toEqual({ dn: 'CN=x,DC=example,DC=com' });
  });
});
