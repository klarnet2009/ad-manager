import { NoSuchAttributeError, type Change } from 'ldapts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { disableComputer, moveComputer, updateComputer } from '@/lib/services/computer.service';
import { createOU, deleteOU, getOtherObjects, getOUContents, getOUObjectCounts, listOUs, moveOU, renameOU, updateOU } from '@/lib/services/ou.service';

const { withLdap } = vi.hoisted(() => ({ withLdap: vi.fn() }));
vi.mock('@/lib/ldap', () => ({ withLdap }));

const ou = 'OU=Staff,DC=example,DC=com';
const computer = 'CN=PC1,OU=Computers,DC=example,DC=com';

function useClient(searchEntries: Record<string, unknown>[] = [], signal = new AbortController().signal) {
  const client = {
    add: vi.fn(async (_dn: string, _attributes: Record<string, unknown>) => {}),
    modifyDN: vi.fn(async (_dn: string, _newDn: string) => {}),
    search: vi.fn(async (_base: string, _options: Record<string, unknown>) => ({ searchEntries })),
    modify: vi.fn(async (_dn: string, _changes: Change[]) => {}),
    del: vi.fn(async (_dn: string) => {}),
  };
  withLdap.mockImplementation((operation: (c: typeof client, s: AbortSignal) => unknown) => operation(client, signal));
  return client;
}

const written = (client: ReturnType<typeof useClient>) =>
  client.modify.mock.calls.map(([, changes]) =>
    changes.map((change) => [change.operation, change.modification.type, change.modification.values])
  );

describe('OU service', () => {
  beforeEach(() => vi.clearAllMocks());

  it('clears attributes with an empty value list', async () => {
    const client = useClient();

    await updateOU(ou, { description: '', managedBy: '' });

    expect(written(client)).toEqual([[['replace', 'description', []], ['replace', 'managedBy', []]]]);
  });

  it('pages every search that can return more than 1000 entries', async () => {
    const client = useClient();

    await listOUs();
    await getOUContents(ou);
    await getOUObjectCounts(ou);
    await getOtherObjects(ou);

    expect(client.search).toHaveBeenCalledTimes(7);
    for (const [, options] of client.search.mock.calls) {
      expect(options.paged).toEqual({ pageSize: 1000 });
    }
  });

  it('names a child OU, which has no cn', async () => {
    useClient([{ dn: `OU=Sales,${ou}`, cn: [], ou: 'Sales', objectClass: ['top', 'organizationalUnit'] }]);

    await expect(getOUContents(ou)).resolves.toMatchObject([{ name: 'Sales', type: 'ou' }]);
  });

  it('reports the real account state and group type of the objects', async () => {
    useClient([
      { dn: `CN=Off,${ou}`, objectClass: ['top', 'user'], userAccountControl: '514' },
      { dn: `CN=On,${ou}`, objectClass: ['top', 'user', 'computer'], userAccountControl: '4096' },
      { dn: `CN=Sec,${ou}`, objectClass: ['top', 'group'], groupType: '-2147483646' },
      { dn: `CN=Mail,${ou}`, objectClass: ['top', 'group'], groupType: '2' },
    ]);

    await expect(getOUContents(ou)).resolves.toMatchObject([
      { type: 'user', enabled: false },
      { type: 'computer', enabled: true },
      { type: 'group', groupType: 'Security' },
      { type: 'group', groupType: 'Distribution' },
    ]);
  });

  it('names the objects of other classes, which keep the OU from being deleted', async () => {
    const client = useClient([{ dn: `CN=Fax\\, 2nd floor,${ou}`, objectClass: ['top', 'person', 'organizationalPerson', 'contact'] }]);
    await expect(getOtherObjects(ou)).resolves.toEqual([{ dn: `CN=Fax\\, 2nd floor,${ou}`, name: 'Fax, 2nd floor', objectClass: 'contact' }]);
    expect(client.search).toHaveBeenCalledWith(ou, expect.objectContaining({
      scope: 'one',
      filter: '(!(|(objectClass=user)(objectClass=group)(objectClass=computer)(objectClass=organizationalUnit)))',
    }));
  });

  it('returns the DN of a renamed OU as the directory writes it', async () => {
    const client = useClient([{ dn: 'OU=C\\#,DC=example,DC=com', ou: 'C#' }]);
    await expect(renameOU(ou, 'C#')).resolves.toBe('OU=C\\#,DC=example,DC=com');
    expect(client.modifyDN).toHaveBeenCalledWith(ou, 'OU=C#');

    // The rename is done, so a failed read does not make it an error.
    client.search.mockRejectedValue(new Error('socket hang up'));
    await expect(renameOU(ou, 'C#')).resolves.toBe('OU=C#,DC=example,DC=com');
  });

  it('refuses to delete an OU that holds any object, and says why', async () => {
    const client = useClient([{ dn: `CN=Printer,${ou}` }]);

    await expect(deleteOU(ou)).rejects.toThrow('Cannot delete OU: it contains objects');

    expect(client.search).toHaveBeenCalledWith(ou, expect.objectContaining({ filter: '(objectClass=*)', scope: 'one' }));
    expect(client.del).not.toHaveBeenCalled();
  });

  it('deletes an empty OU', async () => {
    const client = useClient();
    await deleteOU(ou);
    expect(client.del).toHaveBeenCalledWith(ou);
  });

  it('does not delete after the attempt was given up', async () => {
    const client = useClient([], AbortSignal.abort());
    await expect(deleteOU(ou)).rejects.toThrow();
    expect(client.search).toHaveBeenCalled();
    expect(client.del).not.toHaveBeenCalled();
  });

  it('moves an OU with one request, and keeps an escaped space at the end of its name', async () => {
    const client = useClient();

    await expect(moveOU(`OU=Sales\\ ,${ou}`, 'OU=New,DC=example,DC=com')).resolves.toBe('OU=Sales\\ ,OU=New,DC=example,DC=com');

    expect(client.modifyDN).toHaveBeenCalledWith(`OU=Sales\\ ,${ou}`, 'OU=Sales\\ ,OU=New,DC=example,DC=com');
    expect(withLdap).toHaveBeenCalledTimes(1);
  });

  it('writes a backslash at the end of a name in hex, so that ldapts finds the new parent', async () => {
    const client = useClient();

    await moveOU(`OU=Sales\\\\,${ou}`, 'OU=New,DC=example,DC=com');

    expect(client.modifyDN).toHaveBeenCalledWith(`OU=Sales\\\\,${ou}`, 'OU=Sales\\5C,OU=New,DC=example,DC=com');
  });

  it('reports a created OU as created when it cannot be read back', async () => {
    const client = useClient();
    client.search.mockRejectedValue(new Error('socket hang up'));

    await expect(createOU({ name: 'Sales', parentDn: ou, description: 'Team' })).resolves.toMatchObject({
      dn: `OU=Sales,${ou}`,
      name: 'Sales',
      description: 'Team',
      warnings: [expect.stringContaining('could not be read back')],
    });
  });
});

describe('Computer service', () => {
  beforeEach(() => vi.clearAllMocks());

  it('clears attributes with an empty value list', async () => {
    const client = useClient();

    await updateComputer(computer, { description: '', location: 'Riga' });

    expect(written(client)).toEqual([[['replace', 'description', []], ['replace', 'location', ['Riga']]]]);
  });

  it('disables with a compare-and-set, and gives up after one retry', async () => {
    const client = useClient([{ dn: computer, userAccountControl: '4096' }]);
    client.modify.mockRejectedValue(new NoSuchAttributeError());

    await expect(disableComputer(computer)).rejects.toThrow('changed by someone else');

    const attempt = [['delete', 'userAccountControl', ['4096']], ['add', 'userAccountControl', ['4098']]];
    expect(written(client)).toEqual([attempt, attempt]);
  });

  it('moves with one request, so that nothing can happen after a reported timeout', async () => {
    const client = useClient();
    await moveComputer(computer, ou);
    expect(client.modifyDN).toHaveBeenCalledWith(computer, `CN=PC1,${ou}`);
    expect(withLdap).toHaveBeenCalledTimes(1);
  });

  it('does not touch a computer outside the scope', async () => {
    const client = useClient();
    await expect(disableComputer('CN=PC1,DC=other,DC=test')).rejects.toThrow('Computer not in scope');
    expect(client.search).not.toHaveBeenCalled();
  });
});
