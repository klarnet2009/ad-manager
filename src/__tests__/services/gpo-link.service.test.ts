import { NoSuchAttributeError, type Change } from 'ldapts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildGPLinkValue,
  disableGPLink,
  getGPLinksForOU,
  linkGPOToOU,
  parseGPLink,
  setGPLinksForOU,
  unlinkGPOFromOU,
} from '@/lib/services/gpo-link.service';
import { getGPOById, updateGPO } from '@/lib/services/gpo.service';

const { withLdap, logAuditEvent } = vi.hoisted(() => ({ withLdap: vi.fn(), logAuditEvent: vi.fn() }));

vi.mock('@/lib/ldap', () => ({ withLdap }));
vi.mock('@/lib/services/audit.service', () => ({ logAuditEvent }));

const ou = 'OU=Staff,DC=example,DC=com';
const gpoDn = (name: string) => `CN={${name}},CN=Policies,CN=System,DC=example,DC=com`;
const link = (name: string, options = 0) => `[LDAP://${gpoDn(name)};${options}]`;

/** A directory with one OU. The policies are found by the GUID in the search filter. */
function useOU(gPLink: string | string[]) {
  const state = { gPLink };
  const client = {
    search: vi.fn(async (dn: string, options: { filter?: string }) => {
      const guid = /\(cn=([^)]*)\)/.exec(options.filter ?? '')?.[1];
      if (!guid) return { searchEntries: [{ dn, gPLink: state.gPLink, gPOptions: [] }] };
      const name = guid.replace(/[{}]/g, '');
      return { searchEntries: [{ dn: gpoDn(name), cn: `{${name}}`, displayName: `Policy ${name}` }] };
    }),
    // Like AD: the delete must name the current value, and the add must not meet an existing one.
    modify: vi.fn(async (_dn: string, changes: Change[]) => {
      let next: string | undefined = typeof state.gPLink === 'string' ? state.gPLink : undefined;
      for (const { operation, modification } of changes) {
        const value = modification.values[0] as string;
        expect(value).not.toBe('');
        if (operation === 'delete') {
          if (next !== value) throw new NoSuchAttributeError();
          next = undefined;
        } else {
          expect([operation, next]).toEqual(['add', undefined]);
          next = value;
        }
      }
      state.gPLink = next ?? [];
    }),
  };
  withLdap.mockImplementation((operation: (c: typeof client) => unknown) => operation(client));
  return { state, client };
}

describe('GPO links', () => {
  beforeEach(() => vi.clearAllMocks());

  it('treats the last entry of the attribute as link order 1, and writes it back unchanged', () => {
    const raw = link('low', 1) + link('high', 2);

    const { links } = parseGPLink(raw);

    expect(links).toMatchObject([
      { gpoGuid: '{high}', order: 0, enabled: true, enforced: true },
      { gpoGuid: '{low}', order: 1, enabled: false, enforced: false },
    ]);
    expect(buildGPLinkValue(links)).toBe(raw);
  });

  it('links a policy to an OU that has no links', async () => {
    const { state } = useOU([]);

    await linkGPOToOU('one', ou);

    expect(state.gPLink).toBe(link('one'));
  });

  it('gives a new link the lowest precedence, or the requested order', async () => {
    const { state } = useOU(link('two') + link('one'));

    await linkGPOToOU('three', ou);
    expect(state.gPLink).toBe(link('three') + link('two') + link('one'));

    await linkGPOToOU('four', ou, { order: 1 });
    expect(state.gPLink).toBe(link('three') + link('two') + link('one') + link('four'));
  });

  it('moves an existing link and keeps the options that were not given', async () => {
    const { state } = useOU(link('two', 3) + link('one'));

    await linkGPOToOU('two', ou, { order: 1 });

    expect(state.gPLink).toBe(link('one') + link('two', 3));
  });

  it('leaves an existing link alone when only a new one is wanted', async () => {
    const { state, client } = useOU(link('two', 3) + link('one'));

    await expect(linkGPOToOU('two', ou, { enabled: true, enforced: false, onlyNew: true })).rejects.toMatchObject({ code: 'conflict' });

    expect(state.gPLink).toBe(link('two', 3) + link('one'));
    expect(client.modify).not.toHaveBeenCalled();
    await linkGPOToOU('three', ou, { onlyNew: true });
    expect(state.gPLink).toBe(link('three') + link('two', 3) + link('one'));
  });

  it('removes the attribute with the last link', async () => {
    const { state } = useOU(link('one'));

    await unlinkGPOFromOU('one', ou);

    expect(state.gPLink).toEqual([]);
  });

  it('does not report success for a link that does not exist', async () => {
    const { client } = useOU(link('one'));

    await expect(unlinkGPOFromOU('two', ou)).rejects.toThrow('GPO link not found on this OU');

    expect(client.modify).not.toHaveBeenCalled();
    expect(logAuditEvent).not.toHaveBeenCalled();
  });

  it('keeps a link that someone else adds at the same time', async () => {
    const { state, client } = useOU(link('one'));
    client.modify.mockImplementationOnce(async () => {
      state.gPLink = link('two') + link('one');
      throw new NoSuchAttributeError();
    });

    await disableGPLink(ou, '{one}');

    expect(state.gPLink).toBe(link('two') + link('one', 1));
  });

  it('refuses to replace the list when it has changed since it was read', async () => {
    const { state } = useOU(link('one'));
    const { links, raw } = await getGPLinksForOU(ou);
    state.gPLink = link('two') + link('one');

    await expect(setGPLinksForOU(ou, links, raw)).rejects.toThrow('changed by someone else');

    expect(state.gPLink).toBe(link('two') + link('one'));
  });

  it('does not overwrite a change made between its own read and write', async () => {
    const { state, client } = useOU(link('one'));
    client.modify.mockImplementationOnce(async () => {
      state.gPLink = link('two') + link('one');
      throw new NoSuchAttributeError();
    });

    await expect(setGPLinksForOU(ou, [])).rejects.toThrow('changed by someone else');

    expect(state.gPLink).toBe(link('two') + link('one'));
  });

  it('records who made the change', async () => {
    useOU(link('one'));

    await disableGPLink(ou, '{one}', 'Alice Admin');
    await linkGPOToOU('two', ou, {}, 'Alice Admin');
    await unlinkGPOFromOU('two', ou, 'Alice Admin');

    expect(logAuditEvent.mock.calls.map(([action, type, name, by]) => [action, type, name, by])).toEqual([
      ['gpo_link_modified', 'gpo', 'Policy one', 'Alice Admin'],
      ['gpo_linked', 'gpo', 'Policy two', 'Alice Admin'],
      ['gpo_unlinked', 'gpo', 'Policy two', 'Alice Admin'],
    ]);
  });
});

describe('getGPOById', () => {
  it.each(['{AB-12}', 'AB-12'])('searches only by GUID, never by display name: %s', async (id) => {
    const { client } = useOU([]);

    await getGPOById(id);

    expect(client.search.mock.calls[0][1].filter).toBe('(&(objectClass=groupPolicyContainer)(cn={AB-12}))');
  });
});

describe('updateGPO', () => {
  it('clears the description and records who did it', async () => {
    vi.clearAllMocks();
    const { client } = useOU([]);
    client.modify.mockResolvedValueOnce(undefined);

    await updateGPO('one', { description: '' }, 'Alice Admin');

    const [dn, changes] = client.modify.mock.calls[0];
    expect(dn).toBe(gpoDn('one'));
    expect(changes).toMatchObject([{ operation: 'replace', modification: { type: 'description', values: [] } }]);
    expect(logAuditEvent).toHaveBeenCalledWith('gpo_modified', 'gpo', 'Policy one', 'Alice Admin', expect.anything());
  });
});
